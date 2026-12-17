/**
 * Codex Adapter — AI MANSION (ADR-006)
 * Integrates OpenAI Codex App Server over bidirectional stdio JSONL.
 * Preserves separation between visual sessionId, Codex threadId, and Codex sessionId.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import type {
  AdapterApprovalDecision,
  AdapterConfig,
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
import { AdapterError, generateUUID } from '@shared/utils';
import type { StructuredLogger } from '../observability/structured-logger';
import {
  CODEX_PROTOCOL_VERSION,
  CodexJsonRpcTransport,
  createCodexProcessEnv,
  resolveCodexExecutable,
  type CodexInitializeResult,
  type CodexModelInfo,
  type CodexModelListResult,
  type CodexProcessSpawner,
  type CodexProcessStreams,
  type CodexRequestId,
  type CodexServerNotification,
  type CodexServerRequest,
  type CodexThreadItem,
  type CodexThreadStartResult,
  type CodexTokenUsageNotification,
  type CodexTurn,
  type CodexTurnStartResult,
} from './codex-protocol';
import {
  buildHistoryHandoff,
  metadataString,
  needsFreshNativeSession,
  resolveNativeCwd,
  withHistoryHandoff,
} from './native-session-common';

interface CodexSessionRecord {
  sessionId: string;
  characterId: string;
  codexThreadId: string;
  codexSessionId: string;
  model?: string;
  instructions?: string;
  cwd: string;
  /** Stored history to hand over with the next message (new native sessions only) */
  handoff?: string;
  activeTurnId?: string;
}

interface CodexTurnContext {
  key: string;
  sessionId: string;
  threadId: string;
  turnId: string;
  accumulatedText: string;
  lastUsage?: TokenUsage;
  context?: ContextUsage;
  completed: boolean;
  events: TypedAgentEvent[];
  waiter: (() => void) | null;
  pendingApprovalIds: Set<string>;
}

interface PendingCodexApproval {
  approvalId: string;
  rpcId: CodexRequestId;
  method: string;
  threadId: string;
  turnId: string;
  sessionId?: string;
  tool: string;
}

export interface CodexAdapterOptions {
  logger?: StructuredLogger;
  spawner?: CodexProcessSpawner;
  shutdownTimeoutMs?: number;
}

const DEFAULT_CODEX_CAPABILITIES: AgentCapabilities = {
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

export default class CodexAdapter implements AgentAdapter {
  readonly id = 'codex';
  readonly name = 'Codex CLI';
  private _capabilities: AgentCapabilities = { ...DEFAULT_CODEX_CAPABILITIES };

  private readonly logger?: StructuredLogger;
  private readonly spawner: CodexProcessSpawner;
  private readonly shutdownTimeoutMs: number;

  private config: AdapterConfig | null = null;
  private resolvedBinaryPath: string | null = null;
  private child: CodexProcessStreams | null = null;
  private transport: CodexJsonRpcTransport | null = null;
  private initialized = false;
  private shuttingDown = false;
  private status: AgentStatus = 'offline';
  private serverUserAgent: string | undefined;
  private knownModels: CodexModelInfo[] = [];

  private readonly listeners = new Set<(event: TypedAgentEvent) => void>();
  private readonly sessions = new Map<string, CodexSessionRecord>();
  private readonly threadToSession = new Map<string, string>();
  private readonly turns = new Map<string, CodexTurnContext>();
  private readonly bufferedNotifications = new Map<string, CodexServerNotification[]>();
  private readonly pendingApprovals = new Map<string, PendingCodexApproval>();

  constructor(options: CodexAdapterOptions = {}) {
    this.logger = options.logger;
    this.spawner = options.spawner ?? defaultSpawnCodex;
    this.shutdownTimeoutMs = options.shutdownTimeoutMs ?? 3000;
  }

  get capabilities(): AgentCapabilities {
    return { ...this._capabilities };
  }

  async initialize(config: AdapterConfig): Promise<void> {
    if (config.id !== 'codex') {
      throw new AdapterError(
        `Invalid config id "${config.id}" for CodexAdapter`,
        this.id,
        'CONFIG'
      );
    }

    this.config = config;
    this.shuttingDown = false;
    this.setStatus('initializing');

    this.resolvedBinaryPath = resolveCodexExecutable(config.codex?.binaryPath);
    await this.startAndHandshake();
  }

  async healthCheck(): Promise<HealthCheckResult> {
    const checkedAt = Date.now();
    if (!this.config || !this.initialized || !this.transport || !this.child) {
      return {
        healthy: false,
        details: 'Codex app-server process is not running',
        version: CODEX_PROTOCOL_VERSION,
        capabilities: this.capabilities,
        checkedAt,
      };
    }

    const start = Date.now();
    try {
      const modelsCount = (await this.fetchModels()).length;
      const latencyMs = Date.now() - start;
      this.logger?.debug({
        action: 'codex_health_ok',
        agentId: this.id,
        payload: { modelsCount, latencyMs },
      });
      return {
        healthy: true,
        version: this.serverUserAgent ?? CODEX_PROTOCOL_VERSION,
        details: `Codex stdio operational (${modelsCount} models, ${latencyMs}ms)`,
        capabilities: this.capabilities,
        checkedAt: Date.now(),
      };
    } catch (error) {
      return {
        healthy: false,
        version: this.serverUserAgent ?? CODEX_PROTOCOL_VERSION,
        details: error instanceof Error ? error.message : 'Codex health check failed',
        capabilities: this.capabilities,
        checkedAt: Date.now(),
      };
    }
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    await this.stopChildProcess('CodexAdapter shutdown');
    this.sessions.clear();
    this.threadToSession.clear();
    this.turns.clear();
    this.bufferedNotifications.clear();
    this.pendingApprovals.clear();
    this.setStatus('offline');
  }

  getResumeState(sessionId: string): Record<string, string> | null {
    const session = this.sessions.get(sessionId);
    return session?.codexThreadId
      ? { codexThreadId: session.codexThreadId, nativeCwd: session.cwd }
      : null;
  }

  async listModels(): Promise<AdapterModelInfo[]> {
    return (await this.fetchModels()).map(m => ({ id: m.id, name: m.displayName ?? m.id }));
  }

  async createSession(config: SessionConfig): Promise<string> {
    await this.ensureConnected();

    const model = await this.resolveModel(config.model ?? this.config?.codex?.defaultModel);
    const existing = this.sessions.get(config.sessionId);
    if (existing && !needsFreshNativeSession(config, existing.cwd)) {
      existing.model = model;
      return existing.sessionId;
    }

    const storedCwd = metadataString(config, 'nativeCwd');
    const resumeThreadId =
      existing !== undefined || needsFreshNativeSession(config, storedCwd)
        ? undefined
        : metadataString(config, 'codexThreadId');

    let cwd = resolveNativeCwd(config, this.config?.codex?.cwd, this.id);
    let threadResult: CodexThreadStartResult | null = null;
    if (resumeThreadId) {
      const resumeCwd = storedCwd && existsSync(storedCwd) ? storedCwd : cwd;
      try {
        threadResult = await this.resumeThread(resumeThreadId, resumeCwd, model);
        cwd = resumeCwd;
      } catch (error) {
        // Only an answer from Codex means the thread is gone; timeouts and crashes must surface.
        if (!(error instanceof AdapterError) || !error.code.startsWith('RPC_ERROR_')) throw error;
        this.logger?.warn({
          action: 'codex_thread_not_resumable',
          agentId: this.id,
          sessionId: config.sessionId,
          payload: { codexThreadId: resumeThreadId, error: error.message },
        });
      }
    }
    const resumed = threadResult !== null;
    threadResult ??= await this.transport!.request<CodexThreadStartResult>('thread/start', {
      model: model ?? null,
      cwd,
      approvalPolicy: this.config?.codex?.approvalPolicy ?? 'on-request',
      sandbox: this.config?.codex?.sandbox ?? 'workspace-write',
      // Adds to Codex's own base prompt instead of replacing it; Codex stores it with the thread.
      developerInstructions: config.instructions ?? null,
      ephemeral: false,
    });

    const codexThreadId = threadResult.thread.id;
    const codexSessionId = threadResult.thread.sessionId;
    const record: CodexSessionRecord = {
      sessionId: config.sessionId,
      characterId: config.characterId,
      codexThreadId,
      codexSessionId,
      model,
      instructions: config.instructions,
      cwd,
      handoff: resumed ? undefined : buildHistoryHandoff(config),
    };

    if (existing) this.threadToSession.delete(existing.codexThreadId);
    this.sessions.set(config.sessionId, record);
    this.threadToSession.set(codexThreadId, config.sessionId);

    this.logger?.info({
      action: resumed ? 'codex_thread_resumed' : 'codex_thread_started',
      agentId: this.id,
      sessionId: config.sessionId,
      payload: { codexThreadId, codexSessionId, model: threadResult.model },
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
      throw new AdapterError(`Session "${sessionId}" does not exist`, this.id, 'SESSION_NOT_FOUND');
    }
    const activeSession: CodexSessionRecord = session;

    await this.ensureConnectedAndResume(activeSession);

    this.setStatus('thinking');
    const turnResponse = await this.transport!.request<CodexTurnStartResult>('turn/start', {
      threadId: activeSession.codexThreadId,
      input: [
        {
          type: 'text',
          text: withHistoryHandoff(message, activeSession.handoff),
          text_elements: [],
        },
        ...(options?.attachments ?? []).map(att => ({
          type: 'text',
          text: `[Attachment: ${att.name} (${att.mimeType})]`,
          text_elements: [],
        })),
      ],
      model: activeSession.model ?? null,
    });

    activeSession.handoff = undefined;
    const turnId = turnResponse.turn.id;
    activeSession.activeTurnId = turnId;
    const turnKey = makeTurnKey(activeSession.codexThreadId, turnId);
    const context: CodexTurnContext = {
      key: turnKey,
      sessionId,
      threadId: activeSession.codexThreadId,
      turnId,
      accumulatedText: '',
      completed: false,
      events: [],
      waiter: null,
      pendingApprovalIds: new Set(),
    };
    this.turns.set(turnKey, context);

    // Replay any early notifications that arrived while turn/start RPC was resolving
    const early = this.bufferedNotifications.get(turnKey);
    if (early && early.length > 0) {
      this.bufferedNotifications.delete(turnKey);
      for (const notif of early) {
        this.processTurnNotification(context, notif);
      }
    }

    // Handle synchronous terminal turn result if App Server returned completed/failed immediately
    if (turnResponse.turn.status !== 'inProgress' && !context.completed) {
      this.finalizeTurn(context, turnResponse.turn);
    }

    const turnsMap = this.turns;
    async function* iterateTurn(): AsyncGenerator<TypedAgentEvent> {
      try {
        while (!context.completed || context.events.length > 0) {
          if (context.events.length > 0) {
            yield context.events.shift()!;
            continue;
          }
          await new Promise<void>(resolve => {
            context.waiter = resolve;
          });
        }
      } finally {
        turnsMap.delete(turnKey);
        if (activeSession.activeTurnId === turnId) {
          activeSession.activeTurnId = undefined;
        }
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
      throw new AdapterError(`Pending approval "${approvalId}" not found`, this.id, 'NOT_FOUND');
    }
    this.pendingApprovals.delete(approvalId);

    const turnKey = makeTurnKey(pending.threadId, pending.turnId);
    this.turns.get(turnKey)?.pendingApprovalIds.delete(approvalId);

    if (!this.transport) {
      throw new AdapterError('Codex transport is not active', this.id, 'TRANSPORT_CLOSED', true);
    }

    const mappedDecision = mapApprovalDecision(pending.method, decision);
    await this.transport.respond(pending.rpcId, mappedDecision);

    this.logger?.info({
      action: 'codex_approval_responded',
      agentId: this.id,
      sessionId: pending.sessionId,
      payload: {
        approvalId,
        method: pending.method,
        decision,
        reason,
      },
    });

    this.setStatus('working');
  }

  async cancelTurn(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session?.activeTurnId || !this.transport) {
      return;
    }

    const turnId = session.activeTurnId;
    const turnKey = makeTurnKey(session.codexThreadId, turnId);
    const turnCtx = this.turns.get(turnKey);

    // Reject any awaiting server approvals on this turn so Codex can unwind cleanly
    if (turnCtx) {
      for (const approvalId of Array.from(turnCtx.pendingApprovalIds)) {
        const pending = this.pendingApprovals.get(approvalId);
        if (pending) {
          this.pendingApprovals.delete(approvalId);
          await this.transport.respond(pending.rpcId, mapCancelDecision(pending.method));
        }
      }
      turnCtx.pendingApprovalIds.clear();
    }

    await this.transport.request('turn/interrupt', {
      threadId: session.codexThreadId,
      turnId,
    });
  }

  onEvent(handler: (event: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  /** Helper exposing current mapped Codex thread IDs (for diagnostics & tests) */
  getThreadMapping(sessionId: string): { threadId: string; codexSessionId: string } | null {
    const rec = this.sessions.get(sessionId);
    if (!rec) return null;
    return { threadId: rec.codexThreadId, codexSessionId: rec.codexSessionId };
  }

  private async startAndHandshake(): Promise<void> {
    const binary =
      this.resolvedBinaryPath ?? resolveCodexExecutable(this.config?.codex?.binaryPath);
    const args = ['app-server', '--listen', 'stdio://'];
    const env = createCodexProcessEnv(this.config?.codex?.codexHome);
    const cwd = this.config?.codex?.cwd ?? process.cwd();

    const child = this.spawner(binary, args, {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
    });

    this.child = child;
    this.transport = new CodexJsonRpcTransport(child, {
      requestTimeoutMs: this.config?.codex?.requestTimeoutMs ?? 30_000,
      maxPendingRequests: this.config?.codex?.maxPendingRequests ?? 64,
      onNotification: notif => this.handleNotification(notif),
      onServerRequest: req => this.handleServerRequest(req),
      onStderrLine: line => {
        this.logger?.debug({
          action: 'codex_stderr',
          agentId: this.id,
          payload: { line },
        });
      },
      onProtocolError: (message, rawLine) => {
        this.logger?.warn({
          action: 'codex_protocol_warning',
          agentId: this.id,
          payload: { message, rawLine },
        });
      },
    });

    child.on('error', err => {
      this.handleProcessFailure(`Codex spawn/process error: ${err.message}`);
    });

    child.on('exit', (code, signal) => {
      if (this.shuttingDown) return;
      this.handleProcessFailure(
        `Codex app-server exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'})`
      );
    });

    const initResult = await this.transport.request<CodexInitializeResult>('initialize', {
      clientInfo: {
        name: 'ai-mansion',
        title: 'AI MANSION',
        version: '0.1.0',
      },
      capabilities: null,
    });

    this.serverUserAgent = initResult.userAgent;
    await this.transport.notify('initialized');
    this.initialized = true;
    this.setStatus('idle');

    this.logger?.info({
      action: 'codex_initialized',
      agentId: this.id,
      payload: {
        protocolVersion: CODEX_PROTOCOL_VERSION,
        serverUserAgent: this.serverUserAgent,
        pid: child.pid,
      },
    });
  }

  private async ensureConnected(): Promise<void> {
    if (this.initialized && this.transport && this.child) {
      return;
    }
    if (!this.config) {
      throw new AdapterError('CodexAdapter is not initialized', this.id, 'NOT_INITIALIZED');
    }
    this.shuttingDown = false;
    await this.startAndHandshake();
  }

  private async ensureConnectedAndResume(session: CodexSessionRecord): Promise<void> {
    const wasDisconnected = !this.initialized || !this.transport || !this.child;
    await this.ensureConnected();
    if (wasDisconnected) {
      const resumed = await this.resumeThread(session.codexThreadId, session.cwd, session.model);
      session.codexThreadId = resumed.thread.id;
      session.codexSessionId = resumed.thread.sessionId;
      this.threadToSession.set(session.codexThreadId, session.sessionId);
    }
  }

  /** Codex keeps the thread's instructions and history, so neither is sent again. */
  private resumeThread(
    threadId: string,
    cwd: string,
    model: string | undefined
  ): Promise<CodexThreadStartResult> {
    return this.transport!.request<CodexThreadStartResult>('thread/resume', {
      threadId,
      model: model ?? null,
      cwd,
      approvalPolicy: this.config?.codex?.approvalPolicy ?? 'on-request',
      sandbox: this.config?.codex?.sandbox ?? 'workspace-write',
      excludeTurns: true,
    });
  }

  private async fetchModels(): Promise<CodexModelInfo[]> {
    await this.ensureConnected();
    const result = await this.transport!.request<CodexModelListResult>('model/list', {});
    this.knownModels = Array.isArray(result.data) ? result.data : [];
    return this.knownModels;
  }

  /** The offered models depend on the signed-in plan; an unavailable one falls back to the default. */
  private async resolveModel(wanted: string | undefined): Promise<string | undefined> {
    if (!wanted) return undefined;
    const models =
      this.knownModels.length > 0 ? this.knownModels : await this.fetchModels().catch(() => []);
    if (models.length === 0 || models.some(m => m.id === wanted || m.model === wanted)) {
      return wanted;
    }
    this.logger?.warn({
      action: 'codex_model_unavailable',
      agentId: this.id,
      payload: { wanted, available: models.map(m => m.id) },
    });
    return undefined;
  }

  private handleProcessFailure(reason: string): void {
    this.initialized = false;
    this.transport?.close(reason);
    this.transport = null;
    this.child = null;
    this.pendingApprovals.clear();
    this.setStatus('disconnected');

    this.logger?.error({
      action: 'codex_process_failed',
      agentId: this.id,
      payload: { reason },
    });

    for (const ctx of this.turns.values()) {
      if (ctx.completed) continue;
      this.pushTurnEvent(ctx, {
        type: 'error',
        payload: { message: reason, code: 'CODEX_EXITED', recoverable: true },
        source: this.id,
        timestamp: Date.now(),
      });
      this.pushTurnEvent(ctx, {
        type: 'turn_complete',
        payload: { status: 'failed' },
        source: this.id,
        timestamp: Date.now(),
      });
      ctx.completed = true;
      ctx.waiter?.();
      ctx.waiter = null;
    }
  }

  private async stopChildProcess(reason: string): Promise<void> {
    this.initialized = false;
    const proc = this.child;
    this.child = null;

    this.transport?.close(reason);
    this.transport = null;

    if (!proc) return;

    const waitForExit = new Promise<void>(resolve => {
      let resolved = false;
      const done = (): void => {
        if (resolved) return;
        resolved = true;
        clearTimeout(forceTimer);
        resolve();
      };
      proc.once('exit', done);
      try {
        proc.kill('SIGTERM');
      } catch {
        done();
      }
      const forceTimer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // Process already exited
        }
        done();
      }, this.shutdownTimeoutMs);
    });

    await waitForExit;
  }

  private handleNotification(notif: CodexServerNotification): void {
    const params = notif.params ?? {};
    const threadId = typeof params.threadId === 'string' ? params.threadId : undefined;
    const turnId =
      typeof params.turnId === 'string'
        ? params.turnId
        : params.turn &&
            typeof params.turn === 'object' &&
            typeof (params.turn as { id?: unknown }).id === 'string'
          ? (params.turn as { id: string }).id
          : undefined;

    if (!threadId || !turnId) {
      this.logger?.debug({
        action: 'codex_global_notification',
        agentId: this.id,
        payload: { method: notif.method },
      });
      return;
    }

    const turnKey = makeTurnKey(threadId, turnId);
    const context = this.turns.get(turnKey);
    if (!context) {
      // Buffer briefly in case notifications arrive before turn/start RPC resolves
      const list = this.bufferedNotifications.get(turnKey) ?? [];
      list.push(notif);
      if (list.length > 200) list.shift();
      this.bufferedNotifications.set(turnKey, list);
      return;
    }

    this.processTurnNotification(context, notif);
  }

  private processTurnNotification(ctx: CodexTurnContext, notif: CodexServerNotification): void {
    const params = notif.params ?? {};
    const now = Date.now();

    switch (notif.method) {
      case 'item/agentMessage/delta': {
        const delta = typeof params.delta === 'string' ? params.delta : '';
        if (delta.length === 0) return;
        ctx.accumulatedText += delta;
        this.pushTurnEvent(ctx, {
          type: 'message_delta',
          payload: { text: delta, alreadyStreamed: false },
          source: this.id,
          timestamp: now,
        });
        return;
      }

      case 'item/reasoning/textDelta':
      case 'item/reasoning/summaryTextDelta': {
        this.setStatus('thinking');
        this.pushTurnEvent(ctx, {
          type: 'status_change',
          payload: { status: 'thinking', previous: this.status },
          source: this.id,
          timestamp: now,
        });
        return;
      }

      case 'item/started': {
        const item = params.item as CodexThreadItem | undefined;
        if (!item) return;
        const toolInfo = mapToolItemStart(item);
        if (!toolInfo) return;
        const prev = this.status;
        const nextStatus: AgentStatus = toolInfo.isSearch ? 'researching' : 'working';
        this.setStatus(nextStatus);
        this.pushTurnEvent(ctx, {
          type: 'status_change',
          payload: { status: nextStatus, previous: prev },
          source: this.id,
          timestamp: now,
        });
        this.pushTurnEvent(ctx, {
          type: 'tool_start',
          payload: {
            tool: toolInfo.tool,
            preview: toolInfo.preview,
            toolCallId: item.id,
          },
          source: this.id,
          timestamp: now,
        });
        return;
      }

      case 'item/completed': {
        const item = params.item as CodexThreadItem | undefined;
        if (!item) return;
        if (item.type === 'agentMessage' && typeof item.text === 'string' && !ctx.accumulatedText) {
          ctx.accumulatedText = item.text;
        }
        const toolDone = mapToolItemCompleted(item);
        if (!toolDone) return;
        if (toolDone.failed) {
          this.pushTurnEvent(ctx, {
            type: 'tool_error',
            payload: {
              tool: toolDone.tool,
              error: toolDone.errorMessage,
              toolCallId: item.id,
            },
            source: this.id,
            timestamp: now,
          });
        } else {
          this.pushTurnEvent(ctx, {
            type: 'tool_complete',
            payload: {
              tool: toolDone.tool,
              duration: item.durationMs ?? 0,
              preview: toolDone.preview,
              toolCallId: item.id,
            },
            source: this.id,
            timestamp: now,
          });
        }
        return;
      }

      case 'thread/tokenUsage/updated': {
        const usagePayload = params as Partial<CodexTokenUsageNotification>;
        const last = usagePayload.tokenUsage?.last;
        if (last) {
          ctx.lastUsage = {
            promptTokens: last.inputTokens,
            completionTokens: last.outputTokens,
            totalTokens: last.totalTokens,
          };
          const size = usagePayload.tokenUsage?.modelContextWindow;
          if (size) ctx.context = { used: last.totalTokens, size };
        }
        return;
      }

      case 'error': {
        const errObj = params.error as { message?: string } | undefined;
        const willRetry = Boolean(params.willRetry);
        this.pushTurnEvent(ctx, {
          type: 'error',
          payload: {
            message: errObj?.message ?? 'Codex turn error',
            code: 'CODEX_TURN_ERROR',
            recoverable: willRetry,
          },
          source: this.id,
          timestamp: now,
        });
        return;
      }

      case 'turn/completed': {
        const turn = params.turn as CodexTurn | undefined;
        if (turn) {
          this.finalizeTurn(ctx, turn);
        }
      }
    }
  }

  private finalizeTurn(ctx: CodexTurnContext, turn: CodexTurn): void {
    if (ctx.completed) return;
    const now = Date.now();

    if (ctx.accumulatedText.length === 0 && Array.isArray(turn.items)) {
      const assistantTexts = turn.items
        .filter(item => item.type === 'agentMessage' && typeof item.text === 'string')
        .map(item => item.text!);
      if (assistantTexts.length > 0) {
        ctx.accumulatedText = assistantTexts.join('\n');
      }
    }

    if (turn.status === 'failed') {
      this.setStatus('error');
      this.pushTurnEvent(ctx, {
        type: 'error',
        payload: {
          message: turn.error?.message ?? 'Codex turn failed',
          code: 'TURN_FAILED',
          recoverable: true,
        },
        source: this.id,
        timestamp: now,
      });
    } else if (ctx.accumulatedText.length > 0) {
      this.pushTurnEvent(ctx, {
        type: 'message_complete',
        payload: {
          text: ctx.accumulatedText,
          usage: ctx.lastUsage,
          context: ctx.context,
        },
        source: this.id,
        timestamp: now,
      });
    }

    this.setStatus('idle');
    const finalStatus =
      turn.status === 'interrupted'
        ? 'cancelled'
        : turn.status === 'failed'
          ? 'failed'
          : 'completed';
    this.pushTurnEvent(ctx, {
      type: 'turn_complete',
      payload: {
        status: finalStatus,
        usage: ctx.lastUsage,
      },
      source: this.id,
      timestamp: now,
    });
    ctx.completed = true;
    ctx.waiter?.();
    ctx.waiter = null;
  }

  private async handleServerRequest(req: CodexServerRequest): Promise<void> {
    const params = req.params ?? {};
    const threadId = typeof params.threadId === 'string' ? params.threadId : '';
    const turnId = typeof params.turnId === 'string' ? params.turnId : '';
    const itemId = typeof params.itemId === 'string' ? params.itemId : generateUUID();

    if (
      req.method === 'item/commandExecution/requestApproval' ||
      req.method === 'item/fileChange/requestApproval' ||
      req.method === 'execCommandApproval' ||
      req.method === 'applyPatchApproval'
    ) {
      const approvalId =
        typeof params.approvalId === 'string' && params.approvalId.length > 0
          ? params.approvalId
          : `codex-${String(req.id)}-${itemId}`;

      const isCommand =
        req.method === 'item/commandExecution/requestApproval' ||
        req.method === 'execCommandApproval';
      const tool = isCommand ? 'command_exec' : 'file_write';
      const preview = isCommand
        ? typeof params.command === 'string'
          ? params.command
          : typeof params.reason === 'string'
            ? params.reason
            : 'Codex command execution approval requested'
        : typeof params.reason === 'string'
          ? params.reason
          : typeof params.grantRoot === 'string'
            ? `Write access requested: ${params.grantRoot}`
            : 'Codex file modification approval requested';

      const sessionId = threadId ? this.threadToSession.get(threadId) : undefined;
      this.pendingApprovals.set(approvalId, {
        approvalId,
        rpcId: req.id,
        method: req.method,
        threadId,
        turnId,
        sessionId,
        tool,
      });

      const prev = this.status;
      this.setStatus('waiting_approval');
      const approvalEvents: TypedAgentEvent[] = [
        {
          type: 'status_change',
          payload: { status: 'waiting_approval', previous: prev },
          source: this.id,
          timestamp: Date.now(),
        },
        {
          type: 'approval_request',
          payload: { approvalId, tool, preview, toolCallId: itemId },
          source: this.id,
          timestamp: Date.now(),
        },
      ];

      const turnCtx =
        threadId && turnId ? this.turns.get(makeTurnKey(threadId, turnId)) : undefined;
      if (turnCtx) {
        turnCtx.pendingApprovalIds.add(approvalId);
        for (const ev of approvalEvents) {
          this.pushTurnEvent(turnCtx, ev);
        }
      } else {
        for (const ev of approvalEvents) {
          this.emit(ev);
        }
      }
      return;
    }

    // ADR-006 §5.5 & §8: Never auto-approve unknown server requests
    this.logger?.warn({
      action: 'codex_unsupported_server_request',
      agentId: this.id,
      payload: { method: req.method, id: req.id },
    });
    if (this.transport) {
      await this.transport.respondError(req.id, {
        code: -32601,
        message: `Unsupported Codex server request method "${req.method}"`,
      });
    }
  }

  private pushTurnEvent(ctx: CodexTurnContext, event: TypedAgentEvent): void {
    ctx.events.push(event);
    ctx.waiter?.();
    ctx.waiter = null;
    this.emit(event);
  }

  private setStatus(next: AgentStatus): void {
    if (this.status === next) return;
    const previous = this.status;
    this.status = next;
    this.emit({
      type: 'status_change',
      payload: { status: next, previous },
      source: this.id,
      timestamp: Date.now(),
    });
  }

  private emit(event: TypedAgentEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}

function defaultSpawnCodex(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env: Record<string, string>;
    stdio: ['pipe', 'pipe', 'pipe'];
    shell: false;
  }
): CodexProcessStreams {
  return spawn(command, args, options);
}

function makeTurnKey(threadId: string, turnId: string): string {
  return `${threadId}:${turnId}`;
}

function mapToolItemStart(
  item: CodexThreadItem
): { tool: string; preview: string; isSearch: boolean } | null {
  switch (item.type) {
    case 'commandExecution':
      return {
        tool: 'command_exec',
        preview: item.command ?? 'Execute shell command',
        isSearch: false,
      };
    case 'fileChange':
      return {
        tool: 'file_change',
        preview: formatFileChangesPreview(item.changes, 'Apply file changes'),
        isSearch: false,
      };
    case 'mcpToolCall':
      return {
        tool: item.tool ?? 'mcp_tool',
        preview: item.server ? `${item.server}:${item.tool ?? 'call'}` : 'MCP tool call',
        isSearch: false,
      };
    case 'dynamicToolCall':
      return {
        tool: item.tool ?? 'dynamic_tool',
        preview: item.tool ?? 'Dynamic tool call',
        isSearch: false,
      };
    case 'webSearch':
      return {
        tool: 'web_search',
        preview: 'Web search',
        isSearch: true,
      };
    default:
      return null;
  }
}

function mapToolItemCompleted(
  item: CodexThreadItem
): { tool: string; preview: string; failed: boolean; errorMessage: string } | null {
  switch (item.type) {
    case 'commandExecution': {
      const failed =
        item.status === 'failed' || (typeof item.exitCode === 'number' && item.exitCode !== 0);
      return {
        tool: 'command_exec',
        preview: item.aggregatedOutput ?? item.command ?? 'Command finished',
        failed,
        errorMessage: item.aggregatedOutput ?? `Command exited with code ${item.exitCode ?? -1}`,
      };
    }
    case 'fileChange':
      return {
        tool: 'file_change',
        preview: formatFileChangesPreview(item.changes, 'File changes applied'),
        failed: item.status === 'failed' || item.status === 'declined',
        errorMessage: `File change ${item.status ?? 'failed'}`,
      };
    case 'mcpToolCall':
      return {
        tool: item.tool ?? 'mcp_tool',
        preview: item.server ? `${item.server}:${item.tool ?? 'call'}` : 'MCP tool finished',
        failed: item.status === 'failed' || Boolean(item.error),
        errorMessage: item.error?.message ?? 'MCP tool call failed',
      };
    case 'dynamicToolCall':
      return {
        tool: item.tool ?? 'dynamic_tool',
        preview: item.tool ?? 'Dynamic tool finished',
        failed: item.status === 'failed',
        errorMessage: 'Dynamic tool call failed',
      };
    case 'webSearch':
      return {
        tool: 'web_search',
        preview: 'Web search completed',
        failed: false,
        errorMessage: '',
      };
    default:
      return null;
  }
}

function mapApprovalDecision(method: string, decision: AdapterApprovalDecision): unknown {
  if (method === 'execCommandApproval' || method === 'applyPatchApproval') {
    return { decision: decision === 'approve' ? 'approved' : 'denied' };
  }
  return { decision: decision === 'approve' ? 'accept' : 'decline' };
}

function mapCancelDecision(method: string): unknown {
  if (method === 'execCommandApproval' || method === 'applyPatchApproval') {
    return { decision: 'abort' };
  }
  return { decision: 'cancel' };
}

function formatFileChangesPreview(
  changes: Array<{ path?: string }> | undefined,
  fallback: string
): string {
  const joined = changes
    ?.map(c => c.path)
    .filter((p): p is string => typeof p === 'string' && p.length > 0)
    .join(', ');
  return joined && joined.length > 0 ? joined : fallback;
}
