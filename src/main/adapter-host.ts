/**
 * Adapter Host — AI MANSION
 * Electron UtilityProcess wrapper isolating each AgentAdapter in a dedicated process (ADR-009).
 * Note: UtilityProcess is not treated as a standalone security sandbox; it is paired with
 * sanitized environment variables, PermissionManager, PathValidator, and ApprovalManager.
 */

import { join } from 'node:path';
import type {
  AdapterApprovalDecision,
  AdapterConfig,
  AdapterDiagnostics,
  AdapterModelInfo,
  AgentAdapter,
  AgentCapabilities,
  HealthCheckResult,
  MessageOptions,
  SessionConfig,
  TypedAgentEvent,
  WorkstationSignal,
} from '@shared/types';
import { AdapterError, generateUUID } from '@shared/utils';
import type { WorkerMethod, WorkerRequestMessage, WorkerResponseMessage } from './adapter-worker';
import type { StructuredLogger } from './observability/structured-logger';
import { TraceContext } from './observability/trace-context';

export interface UtilityProcessLike {
  pid?: number;
  postMessage(message: unknown): void;
  kill(): boolean;
  on(event: 'message', listener: (message: unknown) => void): this;
  on(event: 'exit', listener: (code: number) => void): this;
}

export type UtilityProcessForker = (
  modulePath: string,
  args: string[],
  options: {
    serviceName: string;
    stdio: Array<'pipe' | 'ignore' | 'inherit'>;
    env: Record<string, string>;
  }
) => UtilityProcessLike;

export interface AdapterHostOptions {
  adapterId: string;
  providerKind?: string;
  name: string;
  capabilities: AgentCapabilities;
  workerPath?: string;
  forker?: UtilityProcessForker;
  logger?: StructuredLogger;
  autoRestart?: boolean;
  maxRestarts?: number;
  restartBaseDelayMs?: number;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

interface StreamQueue {
  events: TypedAgentEvent[];
  ended: boolean;
  waiter: (() => void) | null;
}

const DEFAULT_CAPABILITIES: AgentCapabilities = {
  streaming: false,
  tools: false,
  approvals: false,
  fileOperations: false,
  webSearch: false,
  subagents: false,
  reasoning: false,
  sessionPersistence: false,
  cancellation: false,
};

function createSanitizedWorkerEnv(
  adapterId: string,
  providerKind?: string
): Record<string, string> {
  const safeKeys = ['PATH', 'SYSTEMROOT', 'COMSPEC', 'TEMP', 'TMP', 'NODE_ENV'];
  const kind = providerKind ?? adapterId;
  if (kind === 'codex' || kind === 'antigravity' || kind === 'claude') {
    safeKeys.push(
      'USERPROFILE',
      'HOMEDRIVE',
      'HOMEPATH',
      'APPDATA',
      'LOCALAPPDATA',
      'HOME',
      'XDG_CONFIG_HOME',
      'XDG_DATA_HOME'
    );
  }
  if (kind === 'codex') {
    safeKeys.push('CODEX_HOME');
  }
  if (kind === 'claude') {
    safeKeys.push('CLAUDE_CONFIG_DIR');
  }
  const env: Record<string, string> = {
    ADAPTER_ID: adapterId,
  };
  if (providerKind) {
    env.PROVIDER_KIND = providerKind;
  }
  for (const key of safeKeys) {
    const val = process.env[key];
    if (val !== undefined) {
      env[key] = val;
    }
  }
  return env;
}

function defaultElectronForker(): UtilityProcessForker {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const electron = require('electron') as {
    utilityProcess?: {
      fork: (
        modulePath: string,
        args?: string[],
        options?: Record<string, unknown>
      ) => UtilityProcessLike;
    };
  };
  if (!electron.utilityProcess) {
    throw new Error('Electron utilityProcess is not available in this runtime');
  }
  const up = electron.utilityProcess;
  return (modulePath, args, options) => up.fork(modulePath, args, options);
}

export class AdapterHost implements AgentAdapter {
  readonly id: string;
  readonly providerKind: string;
  readonly name: string;
  private _capabilities: AgentCapabilities;

  private readonly workerPath: string;
  private readonly forker: UtilityProcessForker;
  private readonly logger?: StructuredLogger;

  private child: UtilityProcessLike | null = null;
  private pending = new Map<string, PendingRequest>();
  private streams = new Map<string, StreamQueue>();
  private listeners = new Set<(event: TypedAgentEvent) => void>();
  private workstationListeners = new Set<(signal: WorkstationSignal) => void>();
  private resumeStates = new Map<string, Record<string, string>>();
  /** Sessions that exist in the current worker process */
  private liveSessions = new Set<string>();
  private alive = false;
  private shuttingDown = false;
  private lastConfig: AdapterConfig | null = null;
  private readonly autoRestart: boolean;
  private readonly maxRestarts: number;
  private readonly restartBaseDelayMs: number;
  private restartAttempts = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: AdapterHostOptions) {
    this.id = options.adapterId;
    this.providerKind = options.providerKind ?? options.adapterId;
    this.name = options.name;
    this._capabilities = { ...DEFAULT_CAPABILITIES, ...options.capabilities };
    this.workerPath = options.workerPath ?? join(__dirname, 'adapter-worker.js');
    this.forker = options.forker ?? defaultElectronForker();
    this.logger = options.logger;
    this.autoRestart = options.autoRestart ?? true;
    this.maxRestarts = options.maxRestarts ?? 3;
    this.restartBaseDelayMs = options.restartBaseDelayMs ?? 500;
  }

  get capabilities(): AgentCapabilities {
    return { ...this._capabilities };
  }

  isAlive(): boolean {
    return this.alive;
  }

  async initialize(config: AdapterConfig): Promise<void> {
    this.shuttingDown = false;
    this.lastConfig = config;
    this.restartAttempts = 0;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (!this.child) {
      this.spawnWorker();
    }
    await this.invoke('initialize', config);
    const health = await this.healthCheck();
    if (health.capabilities) {
      this._capabilities = { ...this._capabilities, ...health.capabilities };
    }
  }

  async healthCheck(): Promise<HealthCheckResult> {
    if (!this.alive || !this.child) {
      return {
        healthy: false,
        details: 'Adapter worker process is not running',
        checkedAt: Date.now(),
      };
    }
    return (await this.invoke('healthCheck')) as HealthCheckResult;
  }

  async diagnose(): Promise<AdapterDiagnostics> {
    if (!this.alive || !this.child) {
      return {
        adapterId: this.id,
        providerKind: this.providerKind,
        installed: false,
        authenticated: false,
        authStatus: 'unknown',
        errorCode: 'WORKER_OFFLINE',
        errorMessage: 'Adapter worker process is not running',
        checkedAt: Date.now(),
      };
    }
    return (await this.invoke('diagnose')) as AdapterDiagnostics;
  }

  async listModels(): Promise<AdapterModelInfo[]> {
    if (!this.alive || !this.child) {
      return [];
    }
    return (await this.invoke('listModels')) as AdapterModelInfo[];
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (!this.child) return;
    try {
      if (this.alive) {
        await this.invoke('shutdown');
      }
    } finally {
      this.alive = false;
      this.child.kill();
      this.child = null;
      this.liveSessions.clear();
    }
  }

  async createSession(config: SessionConfig): Promise<string> {
    const sessionId = (await this.invoke('createSession', config)) as string;
    this.liveSessions.add(sessionId);
    return sessionId;
  }

  async sendMessage(
    sessionId: string,
    message: string,
    options?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    const requestId = generateUUID();
    const queue: StreamQueue = { events: [], ended: false, waiter: null };
    this.streams.set(requestId, queue);

    await this.invokeWithId(requestId, 'sendMessage', { sessionId, message, options });

    const streamsMap = this.streams;
    async function* iterate(): AsyncGenerator<TypedAgentEvent> {
      try {
        while (!queue.ended || queue.events.length > 0) {
          if (queue.events.length > 0) {
            const nextEvent = queue.events.shift()!;
            yield nextEvent;
            continue;
          }
          await new Promise<void>(resolve => {
            queue.waiter = resolve;
          });
        }
      } finally {
        streamsMap.delete(requestId);
      }
    }

    return iterate();
  }

  async resolveApproval(
    approvalId: string,
    decision: AdapterApprovalDecision,
    reason?: string
  ): Promise<void> {
    await this.invoke('resolveApproval', { approvalId, decision, reason });
  }

  async cancelTurn(sessionId: string): Promise<void> {
    await this.invoke('cancelTurn', { sessionId });
  }

  hasSession(sessionId: string): boolean {
    return this.liveSessions.has(sessionId);
  }

  getResumeState(sessionId: string): Record<string, string> | null {
    return this.resumeStates.get(sessionId) ?? null;
  }

  onEvent(handler: (event: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  /** WS-CAP-01: signals relayed from the worker, kept out of the event stream. */
  onWorkstationSignal(handler: (signal: WorkstationSignal) => void): () => void {
    this.workstationListeners.add(handler);
    return () => {
      this.workstationListeners.delete(handler);
    };
  }

  async setWorkstationHold(
    sessionId: string,
    hold: boolean,
    reason?: string
  ): Promise<{ held: boolean; released: number }> {
    const result = (await this.invoke('setWorkstationHold', { sessionId, hold, reason })) as {
      held: boolean;
      released: number;
    } | null;
    if (!result) {
      throw new AdapterError(
        `Adapter "${this.id}" cannot pause browser actions`,
        this.id,
        'HOLD_UNSUPPORTED',
        false
      );
    }
    return result;
  }

  private spawnWorker(): void {
    this.child = this.forker(this.workerPath, [], {
      serviceName: `ai-mansion-adapter-${this.id}`,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: createSanitizedWorkerEnv(this.id, this.providerKind),
    });
    this.alive = true;

    this.child.on('message', raw => {
      this.handleWorkerMessage(raw as WorkerResponseMessage);
    });

    this.child.on('exit', code => {
      this.alive = false;
      this.child = null;
      this.liveSessions.clear();
      this.logger?.warn({
        action: 'adapter_worker_exited',
        agentId: this.id,
        payload: { exitCode: code, shuttingDown: this.shuttingDown },
      });

      const exitError = new AdapterError(
        `Adapter worker "${this.id}" exited with code ${code}`,
        this.id,
        'WORKER_EXITED',
        true
      );

      for (const req of this.pending.values()) {
        req.reject(exitError);
      }
      this.pending.clear();

      for (const stream of this.streams.values()) {
        stream.ended = true;
        stream.waiter?.();
        stream.waiter = null;
      }

      this.emitEvent({
        type: 'status_change',
        payload: { status: 'disconnected', previous: 'idle' },
        source: this.id,
        timestamp: Date.now(),
      });

      this.scheduleRestartIfNeeded();
    });
  }

  private scheduleRestartIfNeeded(): void {
    if (
      this.shuttingDown ||
      !this.autoRestart ||
      !this.lastConfig ||
      this.restartAttempts >= this.maxRestarts
    ) {
      return;
    }

    const attempt = ++this.restartAttempts;
    const delayMs = this.restartBaseDelayMs * Math.pow(2, attempt - 1);
    const configToRestore = this.lastConfig;

    this.logger?.info({
      action: 'adapter_worker_restart_scheduled',
      agentId: this.id,
      payload: { attempt, maxRestarts: this.maxRestarts, delayMs },
    });

    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.shuttingDown) return;
      this.spawnWorker();
      void this.invoke('initialize', configToRestore)
        .then(() => this.healthCheck())
        .then(health => {
          if (health.capabilities) {
            this._capabilities = { ...this._capabilities, ...health.capabilities };
          }
          this.restartAttempts = 0;
          this.emitEvent({
            type: 'status_change',
            payload: { status: 'idle', previous: 'disconnected' },
            source: this.id,
            timestamp: Date.now(),
          });
          this.logger?.info({
            action: 'adapter_worker_restarted',
            agentId: this.id,
            payload: { healthy: health.healthy },
          });
        })
        .catch(err => {
          this.alive = false;
          this.logger?.error({
            action: 'adapter_worker_restart_failed',
            agentId: this.id,
            payload: {
              attempt,
              error: err instanceof Error ? err.message : 'Unknown restart error',
            },
          });
        });
    }, delayMs);
  }

  private invoke(method: WorkerMethod, payload?: unknown): Promise<unknown> {
    return this.invokeWithId(generateUUID(), method, payload);
  }

  private invokeWithId(
    requestId: string,
    method: WorkerMethod,
    payload?: unknown
  ): Promise<unknown> {
    if (!this.child || !this.alive) {
      return Promise.reject(
        new AdapterError(`Adapter worker "${this.id}" is not running`, this.id, 'NOT_RUNNING', true)
      );
    }

    const traceId = TraceContext.current()?.traceId;
    const message: WorkerRequestMessage = {
      requestId,
      method,
      payload,
      traceId,
    };

    return new Promise((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      this.child!.postMessage(message);
    });
  }

  private handleWorkerMessage(msg: WorkerResponseMessage): void {
    if (msg.type === 'response') {
      const pending = this.pending.get(msg.requestId);
      if (!pending) return;
      this.pending.delete(msg.requestId);
      if (msg.error) {
        pending.reject(new AdapterError(msg.error, this.id, msg.code ?? 'WORKER_ERROR', true));
      } else {
        pending.resolve(msg.result);
      }
      return;
    }

    if (msg.type === 'workstation_signal') {
      for (const listener of this.workstationListeners) listener(msg.signal);
      return;
    }

    if (msg.type === 'resume_state') {
      if (msg.state) this.resumeStates.set(msg.sessionId, msg.state);
      else this.resumeStates.delete(msg.sessionId);
      return;
    }

    if (msg.type === 'stream_event') {
      const stream = this.streams.get(msg.requestId);
      if (stream) {
        stream.events.push(msg.event);
        stream.waiter?.();
        stream.waiter = null;
      }
      this.emitEvent(msg.event);
      return;
    }

    if (msg.type === 'stream_end') {
      const stream = this.streams.get(msg.requestId);
      if (stream) {
        stream.ended = true;
        stream.waiter?.();
        stream.waiter = null;
      }
      return;
    }

    this.emitEvent(msg.event);
  }

  private emitEvent(event: TypedAgentEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
