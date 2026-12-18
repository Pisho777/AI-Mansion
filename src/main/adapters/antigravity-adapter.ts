/**
 * Google Antigravity CLI Adapter — AI MANSION
 * Implements AgentAdapter over official Antigravity ACP (`agy acp`, JSON-RPC 2.0 stdio).
 * Supports real streaming, thought chunks, tool calls, HITL approvals, cancellation, and token usage.
 */

import { existsSync } from 'node:fs';
import type {
  AdapterApprovalDecision,
  AdapterConfig,
  AdapterDiagnostics,
  AdapterModelInfo,
  AgentAdapter,
  AgentCapabilities,
  AgentStatus,
  HealthCheckResult,
  MessageOptions,
  SessionConfig,
  ContextUsage,
  TokenUsage,
  TypedAgentEvent,
} from '@shared/types';
import { AdapterError, generateUUID, sanitizeErrorMessage } from '@shared/utils';
import type { StructuredLogger } from '../observability/structured-logger';
import {
  ANTIGRAVITY_PROTOCOL_VERSION,
  AntigravityJsonRpcTransport,
  createAntigravityProcessEnv,
  defaultRunAntigravityCli,
  defaultSpawnAntigravity,
  parseAgyModelsTextOutput,
  resolveAntigravityExecutable,
  type AntigravityCliRunner,
  type AntigravityInitializeResult,
  type AntigravityProcessSpawner,
  type AntigravityProcessStreams,
  type AntigravityPromptResult,
  type AntigravityRequestId,
  type AntigravityServerNotification,
  type AntigravityServerRequest,
  type AntigravitySessionNewResult,
  type AntigravityUsage,
} from './antigravity-protocol';
import {
  buildHistoryHandoff,
  metadataString,
  needsFreshNativeSession,
  resolveNativeCwd,
  withHistoryHandoff,
} from './native-session-common';

const DEFAULT_ANTIGRAVITY_CAPABILITIES: AgentCapabilities = {
  streaming: true,
  tools: true,
  approvals: true,
  fileOperations: true,
  webSearch: true,
  subagents: true,
  reasoning: true,
  sessionPersistence: true,
  cancellation: true,
};

interface AntigravitySessionRecord {
  mansionSessionId: string;
  acpSessionId: string;
  cwd: string;
  model?: string;
  instructions?: string;
  instructionsApplied: boolean;
  /** Stored history to hand over with the next message (new native sessions only) */
  handoff?: string;
  activeTurnId?: string;
  cancelled: boolean;
}

interface PendingPermissionOption {
  optionId?: string;
  name?: string;
  kind?: string;
}

interface PendingAntigravityApproval {
  approvalId: string;
  rpcId: AntigravityRequestId;
  sessionId: string;
  acpSessionId: string;
  tool: string;
  toolCallId: string;
  options: PendingPermissionOption[];
}

interface ActiveTurnContext {
  acpSessionId: string;
  mansionSessionId: string;
  runId: string;
  accumulatedText: string;
  latestUsage?: TokenUsage;
  contextUsage?: ContextUsage;
  completed: boolean;
  cancelled: boolean;
  events: TypedAgentEvent[];
  waiter: (() => void) | null;
}

export interface AntigravityAdapterOptions {
  logger?: StructuredLogger;
  spawner?: AntigravityProcessSpawner;
  cliRunner?: AntigravityCliRunner;
  shutdownTimeoutMs?: number;
}

export default class AntigravityAdapter implements AgentAdapter {
  private _id = 'antigravity';
  readonly name = 'Google Antigravity CLI';
  private _capabilities: AgentCapabilities = { ...DEFAULT_ANTIGRAVITY_CAPABILITIES };

  private readonly logger?: StructuredLogger;
  private readonly spawner: AntigravityProcessSpawner;
  private readonly cliRunner: AntigravityCliRunner;
  private readonly shutdownTimeoutMs: number;

  private config: AdapterConfig | null = null;
  private resolvedBinaryPath: string | null = null;
  private detectedVersion: string | undefined;
  private authTier: string | undefined;
  private authStatus: AdapterDiagnostics['authStatus'] = 'unknown';
  private authenticated = false;
  private lastError: { code?: string; message?: string } = {};

  private child: AntigravityProcessStreams | null = null;
  private transport: AntigravityJsonRpcTransport | null = null;
  private initialized = false;
  private supportsResume = false;
  private supportsPromptAppend = false;
  private shuttingDown = false;
  private status: AgentStatus = 'offline';
  private cachedModels: AdapterModelInfo[] = [];

  private readonly listeners = new Set<(event: TypedAgentEvent) => void>();
  private readonly sessions = new Map<string, AntigravitySessionRecord>();
  private readonly acpToMansionSession = new Map<string, string>();
  private readonly activeTurnByAcpSession = new Map<string, ActiveTurnContext>();
  private readonly pendingApprovals = new Map<string, PendingAntigravityApproval>();

  constructor(options: AntigravityAdapterOptions = {}) {
    this.logger = options.logger;
    this.spawner = options.spawner ?? defaultSpawnAntigravity;
    this.cliRunner = options.cliRunner ?? defaultRunAntigravityCli;
    this.shutdownTimeoutMs = options.shutdownTimeoutMs ?? 3000;
  }

  get id(): string {
    return this._id;
  }

  get capabilities(): AgentCapabilities {
    return { ...this._capabilities };
  }

  getStatus(): AgentStatus {
    return this.status;
  }

  async initialize(config: AdapterConfig): Promise<void> {
    if (config.id && config.id.trim().length > 0) {
      this._id = config.id.trim();
    }
    this.config = config;
    this.shuttingDown = false;
    this.lastError = {};
    this.setStatus('initializing');

    try {
      this.resolvedBinaryPath = resolveAntigravityExecutable(
        config.antigravity?.binaryPath,
        this._id
      );
    } catch (err) {
      this.authenticated = false;
      this.authStatus = 'unknown';
      this.lastError = {
        code: err instanceof AdapterError ? err.code : 'BINARY_NOT_FOUND',
        message: err instanceof Error ? err.message : 'Antigravity binary not found',
      };
      this.setStatus('error');
      throw err;
    }

    await this.probeVersion();

    try {
      await this.startAndHandshake();
      // Verify live auth & retrieve available models via session/new probe
      const cwd = config.antigravity?.cwd ?? process.cwd();
      const probeSession = await this.transport!.request<AntigravitySessionNewResult>(
        'session/new',
        { cwd, mcpServers: [] },
        config.antigravity?.requestTimeoutMs ?? 30_000
      );
      this.authenticated = true;
      this.authStatus = 'authenticated';
      this.authTier = probeSession._meta?.antigravity?.tier?.name ?? 'Google Antigravity';
      this.absorbModelsFromSessionResult(probeSession);
      this.lastError = {};
      this.setStatus('idle');
    } catch (err) {
      const code = err instanceof AdapterError ? err.code : 'INIT_FAILED';
      const msg = err instanceof Error ? err.message : 'Antigravity initialization failed';
      if (code === 'AUTH_ERROR' || /auth|login|credential/i.test(msg)) {
        this.authenticated = false;
        this.authStatus = 'unauthenticated';
        this.lastError = {
          code: 'AUTH_ERROR',
          message:
            'Antigravity não autenticado. Entre na sua conta em Configurações de IA › Visão Geral.',
        };
      } else {
        this.lastError = { code, message: sanitizeErrorMessage(msg) };
      }
      this.setStatus('error');
      throw err;
    }
  }

  async healthCheck(): Promise<HealthCheckResult> {
    const diagnostics = await this.diagnose();
    const healthy =
      diagnostics.installed &&
      diagnostics.authenticated &&
      Boolean(this.transport && this.child && this.initialized);

    return {
      healthy,
      details: healthy
        ? `Antigravity ACP operacional (${this.authTier ?? 'Authenticated'}, ${this.cachedModels.length} modelos)`
        : (diagnostics.errorMessage ?? diagnostics.hint ?? 'Antigravity CLI indisponível'),
      version: diagnostics.version,
      capabilities: this.capabilities,
      checkedAt: diagnostics.checkedAt,
      diagnostics,
    };
  }

  async diagnose(): Promise<AdapterDiagnostics> {
    const checkedAt = Date.now();
    let binaryPath = this.resolvedBinaryPath;
    if (!binaryPath) {
      try {
        binaryPath = resolveAntigravityExecutable(this.config?.antigravity?.binaryPath, this._id);
        this.resolvedBinaryPath = binaryPath;
      } catch (err) {
        return {
          adapterId: this._id,
          providerKind: 'antigravity',
          installed: false,
          authenticated: false,
          authStatus: 'unknown',
          errorCode: err instanceof AdapterError ? err.code : 'BINARY_NOT_FOUND',
          errorMessage:
            err instanceof Error ? err.message : 'Antigravity CLI (agy) não encontrado no PATH.',
          hint: 'Instale o Antigravity CLI ou informe o caminho para agy.exe nas configurações.',
          checkedAt,
        };
      }
    }

    if (!this.detectedVersion) {
      await this.probeVersion();
    }

    const ready = Boolean(this.initialized && this.authenticated && this.transport && this.child);
    if (this.lastError.code === 'AUTH_ERROR' || (!ready && this.authStatus === 'unauthenticated')) {
      return {
        adapterId: this._id,
        providerKind: 'antigravity',
        installed: true,
        resolvedBinaryPath: binaryPath,
        version: this.detectedVersion,
        authenticated: false,
        authStatus: 'unauthenticated',
        errorCode: 'AUTH_ERROR',
        errorMessage: this.lastError.message,
        hint: 'Entre na sua conta em Configurações de IA › Visão Geral.',
        checkedAt,
      };
    }

    return {
      adapterId: this._id,
      providerKind: 'antigravity',
      installed: true,
      resolvedBinaryPath: binaryPath,
      version: this.detectedVersion,
      authenticated: this.authenticated,
      authStatus: this.authStatus,
      authMethod: this.authTier,
      authDetails: this.authenticated ? `Tier ativo: ${this.authTier ?? 'Google AI'}` : undefined,
      errorCode: ready ? undefined : (this.lastError.code ?? 'NOT_INITIALIZED'),
      errorMessage: ready ? undefined : (this.lastError.message ?? 'Servidor ACP não iniciado'),
      hint: this.authenticated
        ? undefined
        : 'Entre na sua conta em Configurações de IA › Visão Geral.',
      checkedAt,
    };
  }

  async listModels(): Promise<AdapterModelInfo[]> {
    if (this.cachedModels.length > 0) {
      return [...this.cachedModels];
    }
    if (this.resolvedBinaryPath) {
      try {
        const res = await this.cliRunner(
          this.resolvedBinaryPath,
          ['models'],
          createAntigravityProcessEnv(),
          8000
        );
        if (res.exitCode === 0) {
          const parsed = parseAgyModelsTextOutput(res.stdout);
          if (parsed.length > 0) {
            this.cachedModels = parsed;
            return parsed;
          }
        }
      } catch {
        // Ignore CLI probe errors
      }
    }
    return [];
  }

  getResumeState(sessionId: string): Record<string, string> | null {
    const session = this.sessions.get(sessionId);
    return session ? { acpSessionId: session.acpSessionId, nativeCwd: session.cwd } : null;
  }

  async createSession(config: SessionConfig): Promise<string> {
    if (!this.config || !this.initialized) {
      throw new AdapterError('AntigravityAdapter is not initialized', this._id, 'NOT_INITIALIZED');
    }

    const existing = this.sessions.get(config.sessionId);
    const desiredModel = config.model ?? this.config.antigravity?.defaultModel;
    if (existing && !needsFreshNativeSession(config, existing.cwd)) {
      if (desiredModel && desiredModel !== existing.model) {
        await this.ensureConnectedAndLoadSession(existing);
        await this.trySetConfigOption(existing.acpSessionId, 'model', desiredModel);
        existing.model = desiredModel;
      }
      return existing.mansionSessionId;
    }

    await this.ensureConnected();

    const storedCwd = metadataString(config, 'nativeCwd');
    const storedId =
      existing !== undefined || needsFreshNativeSession(config, storedCwd)
        ? undefined
        : metadataString(config, 'acpSessionId');
    let cwd = resolveNativeCwd(config, this.config.antigravity?.cwd, this._id);
    let res: AntigravitySessionNewResult | null = null;
    if (storedId) {
      const resumeCwd = storedCwd && existsSync(storedCwd) ? storedCwd : cwd;
      res = await this.reopenSession(storedId, resumeCwd);
      if (res) cwd = resumeCwd;
    }
    const resumed = res !== null;
    res ??= await this.openSession(cwd, config.instructions);
    this.absorbModelsFromSessionResult(res);

    if (desiredModel && desiredModel !== res.models?.currentModelId) {
      await this.trySetConfigOption(res.sessionId, 'model', desiredModel);
    }
    if (this.config.antigravity?.mode) {
      await this.trySetConfigOption(res.sessionId, 'mode', this.config.antigravity.mode);
    }
    if (this.config.antigravity?.thoughtLevel) {
      await this.trySetConfigOption(
        res.sessionId,
        'thought_level',
        this.config.antigravity.thoughtLevel
      );
    }

    const record: AntigravitySessionRecord = {
      mansionSessionId: config.sessionId,
      acpSessionId: res.sessionId,
      cwd,
      model: desiredModel ?? res.models?.currentModelId,
      instructions: config.instructions,
      instructionsApplied: resumed || this.supportsPromptAppend,
      handoff: resumed ? undefined : buildHistoryHandoff(config),
      cancelled: false,
    };

    if (existing) this.acpToMansionSession.delete(existing.acpSessionId);
    this.sessions.set(config.sessionId, record);
    this.acpToMansionSession.set(res.sessionId, config.sessionId);

    this.emitEvent({
      type: 'session:started',
      payload: {
        sessionId: config.sessionId,
        characterId: config.characterId,
        model: record.model,
        adapterId: this._id,
      },
      source: this._id,
      timestamp: Date.now(),
      sessionId: config.sessionId,
      reliability: 'confirmed',
    });

    return config.sessionId;
  }

  async sendMessage(
    sessionId: string,
    message: string,
    options?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new AdapterError(
        `Session "${sessionId}" does not exist`,
        this._id,
        'SESSION_NOT_FOUND'
      );
    }

    await this.ensureConnectedAndLoadSession(session);

    const runId = generateUUID();
    session.cancelled = false;
    session.activeTurnId = runId;

    const context: ActiveTurnContext = {
      acpSessionId: session.acpSessionId,
      mansionSessionId: sessionId,
      runId,
      accumulatedText: '',
      completed: false,
      cancelled: false,
      events: [],
      waiter: null,
    };
    this.activeTurnByAcpSession.set(session.acpSessionId, context);

    this.setStatus('thinking', sessionId, runId);
    this.enqueueAndEmit(context, {
      type: 'execution:started',
      payload: { runId, sessionId, adapterId: this._id },
      source: this._id,
      timestamp: Date.now(),
      sessionId,
      runId,
      reliability: 'confirmed',
    });

    let effectivePrompt = withHistoryHandoff(message, session.handoff);
    session.handoff = undefined;
    if (
      session.instructions &&
      !session.instructionsApplied &&
      session.instructions.trim().length > 0
    ) {
      effectivePrompt = `[Instruções do Sistema]\n${session.instructions.trim()}\n\n[Solicitação]\n${effectivePrompt}`;
      session.instructionsApplied = true;
    }

    const attachmentNote = (options?.attachments ?? [])
      .map(att => `[Anexo: ${att.name} (${att.mimeType})]`)
      .join('\n');
    if (attachmentNote) {
      effectivePrompt = `${effectivePrompt}\n\n${attachmentNote}`;
    }

    const promptPromise = this.transport!.request<AntigravityPromptResult>(
      'session/prompt',
      {
        sessionId: session.acpSessionId,
        prompt: [{ type: 'text', text: effectivePrompt }],
      },
      this.config?.antigravity?.requestTimeoutMs ?? 180_000
    );

    void promptPromise
      .then(result => {
        if (context.completed) return;
        const usage = normalizeAcpUsage(result.usage) ?? context.latestUsage;
        const isCancelled =
          result.stopReason === 'cancelled' || context.cancelled || session.cancelled;

        if (isCancelled) {
          this.enqueueAndEmit(context, {
            type: 'execution:completed',
            payload: { runId, sessionId, status: 'cancelled', adapterId: this._id },
            source: this._id,
            timestamp: Date.now(),
            sessionId,
            runId,
            reliability: 'confirmed',
          });
          this.enqueueAndEmit(context, {
            type: 'turn_complete',
            payload: { status: 'cancelled', usage },
            source: this._id,
            timestamp: Date.now(),
            sessionId,
            runId,
            reliability: 'confirmed',
          });
          this.setStatus('idle', sessionId, runId);
        } else {
          this.enqueueAndEmit(context, {
            type: 'message_complete',
            payload: { text: context.accumulatedText, usage, context: context.contextUsage },
            source: this._id,
            timestamp: Date.now(),
            sessionId,
            runId,
            reliability: 'confirmed',
          });
          this.enqueueAndEmit(context, {
            type: 'execution:completed',
            payload: { runId, sessionId, status: 'success', adapterId: this._id },
            source: this._id,
            timestamp: Date.now(),
            sessionId,
            runId,
            reliability: 'confirmed',
          });
          this.enqueueAndEmit(context, {
            type: 'turn_complete',
            payload: { status: 'completed', usage },
            source: this._id,
            timestamp: Date.now(),
            sessionId,
            runId,
            reliability: 'confirmed',
          });
          this.setStatus('idle', sessionId, runId);
        }
        this.finishTurn(context, session);
      })
      .catch(err => {
        if (context.completed) return;
        const rawErr = err instanceof Error ? err.message : 'Antigravity turn failed';
        const code = err instanceof AdapterError ? err.code : 'TURN_FAILED';
        const safeErr = sanitizeErrorMessage(rawErr);

        this.enqueueAndEmit(context, {
          type: 'error',
          payload: {
            message: safeErr,
            code,
            recoverable: code !== 'AUTH_ERROR' && code !== 'BINARY_NOT_FOUND',
          },
          source: this._id,
          timestamp: Date.now(),
          sessionId,
          runId,
          reliability: 'confirmed',
        });
        this.enqueueAndEmit(context, {
          type: 'execution:failed',
          payload: { runId, sessionId, error: safeErr, adapterId: this._id },
          source: this._id,
          timestamp: Date.now(),
          sessionId,
          runId,
          reliability: 'confirmed',
        });
        this.enqueueAndEmit(context, {
          type: 'turn_complete',
          payload: { status: 'failed' },
          source: this._id,
          timestamp: Date.now(),
          sessionId,
          runId,
          reliability: 'confirmed',
        });
        this.setStatus('error', sessionId, runId);
        this.finishTurn(context, session);
      });

    async function* iterateTurn(): AsyncGenerator<TypedAgentEvent> {
      while (!context.completed || context.events.length > 0) {
        if (context.events.length > 0) {
          yield context.events.shift()!;
          continue;
        }
        await new Promise<void>(resolve => {
          context.waiter = resolve;
        });
      }
    }

    return iterateTurn();
  }

  async resolveApproval(
    approvalId: string,
    decision: AdapterApprovalDecision,
    reason?: string
  ): Promise<void> {
    const pending = this.pendingApprovals.get(approvalId);
    if (!pending) {
      throw new AdapterError(`Pending approval "${approvalId}" not found`, this._id, 'NOT_FOUND');
    }
    this.pendingApprovals.delete(approvalId);

    if (!this.transport) {
      throw new AdapterError(
        'Antigravity ACP transport is not active',
        this._id,
        'TRANSPORT_CLOSED',
        true
      );
    }

    const optionId = pickAcpPermissionOption(pending.options, decision);
    await this.transport.respond(pending.rpcId, {
      outcome: {
        outcome: 'selected',
        optionId,
      },
    });

    this.emitEvent({
      type: 'approval_resolved',
      payload: { approvalId, decision, reason },
      source: this._id,
      timestamp: Date.now(),
      sessionId: pending.sessionId,
      reliability: 'confirmed',
    });

    this.setStatus('working', pending.sessionId);
  }

  async cancelTurn(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.cancelled = true;
    const ctx = this.activeTurnByAcpSession.get(session.acpSessionId);
    if (ctx) {
      ctx.cancelled = true;
    }
    if (this.transport) {
      await this.transport.notify('session/cancel', { sessionId: session.acpSessionId });
    }
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true;

    for (const [approvalId, pending] of this.pendingApprovals.entries()) {
      const rejectOption = pickAcpPermissionOption(pending.options, 'reject');
      await this.transport
        ?.respond(pending.rpcId, { outcome: { outcome: 'selected', optionId: rejectOption } })
        .catch(() => undefined);
      this.pendingApprovals.delete(approvalId);
    }

    for (const ctx of this.activeTurnByAcpSession.values()) {
      if (!ctx.completed) {
        ctx.cancelled = true;
        this.enqueueAndEmit(ctx, {
          type: 'turn_complete',
          payload: { status: 'cancelled' },
          source: this._id,
          timestamp: Date.now(),
          sessionId: ctx.mansionSessionId,
          runId: ctx.runId,
          reliability: 'confirmed',
        });
        ctx.completed = true;
        ctx.waiter?.();
        ctx.waiter = null;
      }
    }
    this.activeTurnByAcpSession.clear();

    this.initialized = false;
    this.transport?.close(
      new AdapterError('AntigravityAdapter shut down', this._id, 'SHUTDOWN', false)
    );
    this.transport = null;

    if (this.child) {
      const childRef = this.child;
      this.child = null;
      await new Promise<void>(resolve => {
        let done = false;
        const finish = (): void => {
          if (done) return;
          done = true;
          resolve();
        };
        const timer = setTimeout(() => {
          childRef.kill('SIGKILL');
          finish();
        }, this.shutdownTimeoutMs);

        childRef.once('exit', () => {
          clearTimeout(timer);
          finish();
        });
        childRef.kill('SIGTERM');
      });
    }

    this.setStatus('offline');
  }

  onEvent(handler: (event: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  private async probeVersion(): Promise<void> {
    if (!this.resolvedBinaryPath) return;
    try {
      const res = await this.cliRunner(
        this.resolvedBinaryPath,
        ['--version'],
        createAntigravityProcessEnv(),
        5000
      );
      if (res.exitCode === 0) {
        const line = res.stdout.trim().split(/\r?\n/)[0]?.trim();
        if (line) {
          this.detectedVersion = line;
        }
      }
    } catch {
      // Non-fatal; initialize handshake also returns agentInfo.version
    }
  }

  private buildAcpArgs(): string[] {
    const args = ['acp'];
    const cfg = this.config?.antigravity;
    if (cfg?.agentName && cfg.agentName.trim().length > 0) {
      args.push('--agent', cfg.agentName.trim());
    }
    if (cfg?.sandbox) {
      args.push('--sandbox');
    }
    for (const dir of cfg?.addDirs ?? []) {
      if (dir.trim().length > 0) {
        args.push('--add-dir', dir.trim());
      }
    }
    return args;
  }

  private async startAndHandshake(): Promise<void> {
    if (!this.resolvedBinaryPath || !this.config) {
      throw new AdapterError('Missing binary or configuration', this._id, 'CONFIG');
    }

    const cwd = this.config.antigravity?.cwd;
    const child = this.spawner(this.resolvedBinaryPath, this.buildAcpArgs(), {
      cwd,
      env: createAntigravityProcessEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
    });

    this.child = child;
    this.transport = new AntigravityJsonRpcTransport(child, {
      adapterId: this._id,
      requestTimeoutMs: this.config.antigravity?.requestTimeoutMs ?? 180_000,
      onNotification: notif => this.handleServerNotification(notif),
      onServerRequest: req => this.handleServerRequest(req),
      onStderrLine: line => {
        this.logger?.debug({
          action: 'antigravity_acp_stderr',
          agentId: this._id,
          payload: { line: sanitizeErrorMessage(line) },
        });
      },
      onProtocolError: msg => {
        this.logger?.warn({
          action: 'antigravity_acp_protocol_warning',
          agentId: this._id,
          payload: { message: msg },
        });
      },
    });

    child.on('exit', code => {
      this.handleProcessExit(code);
    });
    child.on('error', err => {
      this.logger?.error({
        action: 'antigravity_process_error',
        agentId: this._id,
        payload: { error: sanitizeErrorMessage(err.message) },
      });
    });

    const initResult = await this.transport.request<AntigravityInitializeResult>(
      'initialize',
      {
        protocolVersion: ANTIGRAVITY_PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
        },
      },
      20_000
    );

    if (initResult.agentInfo?.version) {
      this.detectedVersion = initResult.agentInfo.version;
    }
    const caps = initResult.agentCapabilities;
    this._capabilities = {
      ...DEFAULT_ANTIGRAVITY_CAPABILITIES,
      sessionPersistence: Boolean(caps?.loadSession ?? true),
    };
    this.supportsResume = Boolean(caps?.sessionCapabilities?.resume);
    this.supportsPromptAppend = caps?._meta?.antigravity?.systemPrompt?.append === true;
    this.initialized = true;
  }

  private handleProcessExit(code: number | null): void {
    const reason = new AdapterError(
      `Antigravity ACP exited with code ${code ?? 'unknown'}`,
      this._id,
      'PROCESS_EXITED',
      !this.shuttingDown
    );

    this.initialized = false;
    this.child = null;
    this.transport?.close(reason);
    this.transport = null;

    if (!this.shuttingDown) {
      for (const ctx of this.activeTurnByAcpSession.values()) {
        if (ctx.completed) continue;
        this.enqueueAndEmit(ctx, {
          type: 'error',
          payload: { message: reason.message, code: 'PROCESS_EXITED', recoverable: true },
          source: this._id,
          timestamp: Date.now(),
          sessionId: ctx.mansionSessionId,
          runId: ctx.runId,
          reliability: 'confirmed',
        });
        this.enqueueAndEmit(ctx, {
          type: 'turn_complete',
          payload: { status: 'failed' },
          source: this._id,
          timestamp: Date.now(),
          sessionId: ctx.mansionSessionId,
          runId: ctx.runId,
          reliability: 'confirmed',
        });
        ctx.completed = true;
        ctx.waiter?.();
        ctx.waiter = null;
      }
      this.activeTurnByAcpSession.clear();
      this.setStatus('disconnected');
    }
  }

  private async ensureConnected(): Promise<void> {
    if (this.initialized && this.transport && this.child) {
      return;
    }
    await this.startAndHandshake();
    this.setStatus('idle');
  }

  private async ensureConnectedAndLoadSession(session: AntigravitySessionRecord): Promise<void> {
    const wasReconnected = !this.initialized || !this.transport || !this.child;
    await this.ensureConnected();
    if (wasReconnected) {
      if (await this.reopenSession(session.acpSessionId, session.cwd)) return;
      const recreated = await this.openSession(session.cwd, session.instructions);
      this.acpToMansionSession.delete(session.acpSessionId);
      session.acpSessionId = recreated.sessionId;
      session.instructionsApplied = this.supportsPromptAppend;
      this.acpToMansionSession.set(recreated.sessionId, session.mansionSessionId);
    }
  }

  private openSession(cwd: string, instructions?: string): Promise<AntigravitySessionNewResult> {
    const append = instructions?.trim();
    return this.transport!.request<AntigravitySessionNewResult>('session/new', {
      cwd,
      mcpServers: [],
      ...(append && this.supportsPromptAppend
        ? { _meta: { antigravity: { systemPrompt: { append } } } }
        : {}),
    });
  }

  /**
   * Reopens a stored session, or returns null when Antigravity answers that it cannot.
   * Timeouts, crashes and sign-in errors are thrown: they do not mean the session is gone.
   */
  private async reopenSession(
    acpSessionId: string,
    cwd: string
  ): Promise<AntigravitySessionNewResult | null> {
    // session/load replays the whole transcript to the client; session/resume does not.
    const method = this.supportsResume ? 'session/resume' : 'session/load';
    try {
      const res = await this.transport!.request<Partial<AntigravitySessionNewResult> | null>(
        method,
        { sessionId: acpSessionId, cwd, mcpServers: [] }
      );
      return { ...res, sessionId: acpSessionId };
    } catch (error) {
      if (!(error instanceof AdapterError) || !error.code.startsWith('ACP_RPC_')) throw error;
      this.logger?.warn({
        action: 'antigravity_session_not_resumable',
        agentId: this._id,
        payload: { acpSessionId, error: sanitizeErrorMessage(error.message) },
      });
      return null;
    }
  }

  private async trySetConfigOption(
    acpSessionId: string,
    configId: string,
    value: unknown
  ): Promise<void> {
    if (!this.transport) return;
    try {
      await this.transport.request(
        'session/set_config_option',
        { sessionId: acpSessionId, configId, value },
        5000
      );
    } catch (error) {
      // Not every model accepts every option; the session keeps its current value.
      this.logger?.warn({
        action: 'antigravity_option_rejected',
        agentId: this._id,
        payload: {
          configId,
          value,
          error: sanitizeErrorMessage(error instanceof Error ? error.message : String(error)),
        },
      });
    }
  }

  private handleServerNotification(notif: AntigravityServerNotification): void {
    if (notif.method !== 'session/update' || !notif.params) return;

    const acpSessionId = notif.params.sessionId as string | undefined;
    const update = notif.params.update as Record<string, unknown> | undefined;
    if (!acpSessionId || !update) return;

    const ctx = this.activeTurnByAcpSession.get(acpSessionId);
    if (!ctx) return;

    const kind = update.sessionUpdate as string | undefined;
    if (!kind) return;

    if (kind === 'agent_message_chunk') {
      const content = update.content as { type?: string; text?: string } | undefined;
      const chunkText = content?.text ?? (update.text as string | undefined) ?? '';
      if (chunkText.length > 0) {
        if (this.status !== 'working') {
          this.setStatus('working', ctx.mansionSessionId, ctx.runId);
        }
        ctx.accumulatedText += chunkText;
        this.enqueueAndEmit(ctx, {
          type: 'message_delta',
          payload: { text: chunkText, alreadyStreamed: true },
          source: this._id,
          timestamp: Date.now(),
          sessionId: ctx.mansionSessionId,
          runId: ctx.runId,
          reliability: 'confirmed',
        });
      }
      return;
    }

    if (kind === 'agent_thought_chunk') {
      if (this.status !== 'thinking' && this.status !== 'working') {
        this.setStatus('thinking', ctx.mansionSessionId, ctx.runId);
      }
      return;
    }

    if (kind === 'tool_call') {
      const toolCallId = (update.toolCallId as string | undefined) ?? generateUUID();
      const tool =
        (update.kind as string | undefined) ??
        (update.title as string | undefined) ??
        (update.tool as string | undefined) ??
        'tool';
      const preview =
        (update.title as string | undefined) ??
        (typeof update.rawInput === 'string'
          ? update.rawInput
          : JSON.stringify(update.rawInput ?? '')
        ).slice(0, 160);
      this.setStatus('working', ctx.mansionSessionId, ctx.runId);
      this.enqueueAndEmit(ctx, {
        type: 'tool_start',
        payload: { tool, preview: preview || tool, toolCallId },
        source: this._id,
        timestamp: Date.now(),
        sessionId: ctx.mansionSessionId,
        runId: ctx.runId,
        reliability: 'confirmed',
      });
      return;
    }

    if (kind === 'tool_call_update') {
      const status = update.status as string | undefined;
      if (status === 'completed' || status === 'failed' || status === 'error') {
        const toolCallId = (update.toolCallId as string | undefined) ?? generateUUID();
        const tool =
          (update.title as string | undefined) ?? (update.kind as string | undefined) ?? 'tool';
        if (status === 'failed' || status === 'error') {
          this.enqueueAndEmit(ctx, {
            type: 'tool_error',
            payload: {
              tool,
              error:
                (update.error as string | undefined) ??
                'Falha na execução da ferramenta Antigravity',
              toolCallId,
            },
            source: this._id,
            timestamp: Date.now(),
            sessionId: ctx.mansionSessionId,
            runId: ctx.runId,
            reliability: 'confirmed',
          });
        } else {
          this.enqueueAndEmit(ctx, {
            type: 'tool_complete',
            payload: {
              tool,
              duration: Number(update.durationMs ?? 0),
              preview: ((update.title as string | undefined) ?? tool).slice(0, 160),
              toolCallId,
            },
            source: this._id,
            timestamp: Date.now(),
            sessionId: ctx.mansionSessionId,
            runId: ctx.runId,
            reliability: 'confirmed',
          });
        }
      }
      return;
    }

    if (kind === 'usage_update') {
      const { used, size } = update as { used?: unknown; size?: unknown };
      if (typeof used === 'number' && typeof size === 'number' && size > 0) {
        ctx.contextUsage = { used, size };
      }
      const usageRaw =
        (update.usage as AntigravityUsage | undefined) ?? (update as AntigravityUsage);
      const parsed = normalizeAcpUsage(usageRaw);
      if (parsed) {
        ctx.latestUsage = parsed;
      }
    }
  }

  private handleServerRequest(req: AntigravityServerRequest): void {
    if (req.method !== 'session/request_permission' || !req.params) {
      void this.transport?.respondError(req.id, -32601, `Method not supported: ${req.method}`);
      return;
    }

    const acpSessionId = req.params.sessionId as string | undefined;
    const mansionSessionId = acpSessionId
      ? (this.acpToMansionSession.get(acpSessionId) ?? acpSessionId)
      : 'unknown';
    const ctx = acpSessionId ? this.activeTurnByAcpSession.get(acpSessionId) : undefined;
    const toolCall = req.params.toolCall as
      { toolCallId?: string; title?: string; kind?: string; rawInput?: unknown } | undefined;
    const rawOptions = Array.isArray(req.params.options)
      ? (req.params.options as PendingPermissionOption[])
      : [];

    const approvalId = `agy_app_${generateUUID()}`;
    const tool = toolCall?.kind ?? toolCall?.title ?? 'antigravity_tool';
    const toolCallId = toolCall?.toolCallId ?? `tc_${generateUUID()}`;
    const preview =
      toolCall?.title ??
      (toolCall?.rawInput ? JSON.stringify(toolCall.rawInput).slice(0, 180) : tool);

    this.pendingApprovals.set(approvalId, {
      approvalId,
      rpcId: req.id,
      sessionId: mansionSessionId,
      acpSessionId: acpSessionId ?? '',
      tool,
      toolCallId,
      options: rawOptions,
    });

    this.setStatus('waiting_approval', mansionSessionId, ctx?.runId);

    const approvalEvent: TypedAgentEvent = {
      type: 'approval_request',
      payload: {
        approvalId,
        tool,
        preview,
        toolCallId,
        input: [toolCall?.title, toolCall?.rawInput ? JSON.stringify(toolCall.rawInput) : '']
          .filter(Boolean)
          .join('\n')
          .slice(0, 4000),
      },
      source: this._id,
      timestamp: Date.now(),
      sessionId: mansionSessionId,
      runId: ctx?.runId,
      reliability: 'confirmed',
    };

    if (ctx) {
      this.enqueueAndEmit(ctx, approvalEvent);
    } else {
      this.emitEvent(approvalEvent);
    }
  }

  private absorbModelsFromSessionResult(res: AntigravitySessionNewResult): void {
    const available = res.models?.availableModels;
    if (!Array.isArray(available) || available.length === 0) return;
    this.cachedModels = available.map(m => ({
      id: m.modelId,
      name: m.name ?? m.modelId,
    }));
  }

  private finishTurn(ctx: ActiveTurnContext, session: AntigravitySessionRecord): void {
    ctx.completed = true;
    ctx.waiter?.();
    ctx.waiter = null;
    this.activeTurnByAcpSession.delete(ctx.acpSessionId);
    if (session.activeTurnId === ctx.runId) {
      session.activeTurnId = undefined;
    }
  }

  private enqueueAndEmit(ctx: ActiveTurnContext, event: TypedAgentEvent): void {
    ctx.events.push(event);
    ctx.waiter?.();
    ctx.waiter = null;
    this.emitEvent(event);
  }

  private setStatus(next: AgentStatus, sessionId?: string, runId?: string): void {
    const previous = this.status;
    if (previous === next) return;
    this.status = next;
    this.emitEvent({
      type: 'status_change',
      payload: { status: next, previous },
      source: this._id,
      timestamp: Date.now(),
      sessionId,
      runId,
      reliability: 'confirmed',
    });
  }

  private emitEvent(event: TypedAgentEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}

function normalizeAcpUsage(raw?: AntigravityUsage): TokenUsage | undefined {
  if (!raw) return undefined;
  const promptTokens = raw.inputTokens ?? 0;
  const completionTokens = raw.outputTokens ?? 0;
  const totalTokens = raw.totalTokens ?? promptTokens + completionTokens;
  if (promptTokens === 0 && completionTokens === 0 && totalTokens === 0) {
    return undefined;
  }
  return { promptTokens, completionTokens, totalTokens };
}

function pickAcpPermissionOption(
  options: PendingPermissionOption[],
  decision: AdapterApprovalDecision
): string {
  if (decision === 'approve') {
    const exact = options.find(
      o =>
        o.kind === 'allow_once' ||
        o.optionId === 'allow_once' ||
        o.optionId === 'proceed_once' ||
        o.kind === 'allow_always'
    );
    return exact?.optionId ?? options[0]?.optionId ?? 'allow_once';
  }
  const reject = options.find(
    o =>
      o.kind === 'reject_once' ||
      o.kind === 'reject_always' ||
      o.optionId === 'reject_once' ||
      o.optionId === 'reject' ||
      o.optionId === 'cancel'
  );
  return reject?.optionId ?? 'reject_once';
}
