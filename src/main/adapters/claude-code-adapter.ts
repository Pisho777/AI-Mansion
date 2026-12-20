/**
 * Claude Code CLI Adapter — AI MANSION
 * Implements AgentAdapter over Claude Code CLI headless stdio control protocol
 * (`claude -p --output-format stream-json --verbose --input-format stream-json --permission-prompt-tool stdio --include-partial-messages`).
 */

import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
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
  WorkstationSignal,
} from '@shared/types';
import { AdapterError, generateUUID, sanitizeErrorMessage } from '@shared/utils';
import { BrowserSignalTracker } from './browser-signals';
import type { StructuredLogger } from '../observability/structured-logger';
import {
  CLAUDE_DEFAULT_MODELS,
  createClaudeProcessEnv,
  defaultRunClaudeCli,
  defaultSpawnClaude,
  parseClaudeAuthStatusOutput,
  resolveClaudeExecutable,
  type ClaudeAuthStatusPayload,
  type ClaudeCliRunner,
  type ClaudeProcessSpawner,
  type ClaudeProcessStreams,
  toTokenUsage,
  type ClaudeUsage,
} from './claude-code-protocol';
import {
  buildHistoryHandoff,
  metadataString,
  needsFreshNativeSession,
  resolveNativeCwd,
  withHistoryHandoff,
} from './native-session-common';

const DEFAULT_CLAUDE_CAPABILITIES: AgentCapabilities = {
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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MISSING_SESSION_REGEX = /no conversation found with session id/i;

function isMissingSessionResult(msg: Record<string, unknown>): boolean {
  if (msg.startup_failure_reason === 'resume_target_not_found') return true;
  return (
    msg.is_error === true &&
    Array.isArray(msg.errors) &&
    msg.errors.some(e => typeof e === 'string' && MISSING_SESSION_REGEX.test(e))
  );
}

interface ClaudeSessionRecord {
  mansionSessionId: string;
  sessionUuid: string;
  claudeSessionId?: string;
  model?: string;
  instructions?: string;
  /** Claude has stored this session, so the next turn resumes it */
  hasNativeSession: boolean;
  cwd: string;
  /** Stored history to hand over with the next message (new native sessions only) */
  handoff?: string;
  /** Same text, kept while a resume is unproven: Claude only reports a missing session on use */
  resumeFallback?: string;
}

interface PendingClaudeApproval {
  approvalId: string;
  requestId: string;
  sessionId: string;
  toolName: string;
  toolCallId: string;
  toolInput: Record<string, unknown>;
  child: ClaudeProcessStreams;
}

interface ActiveClaudeTurn {
  mansionSessionId: string;
  runId: string;
  child: ClaudeProcessStreams;
  accumulatedText: string;
  sawStreamDeltas: boolean;
  /** Tokens in context after the last call of the main conversation */
  contextTokens?: number;
  emittedToolStarts: Set<string>;
  /** toolCallId → tool name/start time, so results carry the real tool name and duration */
  toolCalls: Map<string, { name: string; startedAt: number; hasInput: boolean }>;
  completed: boolean;
  cancelled: boolean;
  events: TypedAgentEvent[];
  waiter: (() => void) | null;
}

export interface ClaudeCodeAdapterOptions {
  logger?: StructuredLogger;
  spawner?: ClaudeProcessSpawner;
  cliRunner?: ClaudeCliRunner;
}

export default class ClaudeCodeAdapter implements AgentAdapter {
  private _id = 'claude';
  readonly name = 'Claude Code CLI';
  private _capabilities: AgentCapabilities = { ...DEFAULT_CLAUDE_CAPABILITIES };

  private readonly logger?: StructuredLogger;
  private readonly spawner: ClaudeProcessSpawner;
  private readonly cliRunner: ClaudeCliRunner;

  private config: AdapterConfig | null = null;
  private resolvedBinaryPath: string | null = null;
  private detectedVersion: string | undefined;
  private authPayload: ClaudeAuthStatusPayload | null = null;
  private authenticated = false;
  private authStatus: AdapterDiagnostics['authStatus'] = 'unknown';
  private lastError: { code?: string; message?: string } = {};
  private status: AgentStatus = 'offline';
  private activeModel: string | undefined;

  private readonly listeners = new Set<(event: TypedAgentEvent) => void>();
  private readonly sessions = new Map<string, ClaudeSessionRecord>();
  private readonly activeTurns = new Map<string, ActiveClaudeTurn>();
  private readonly pendingApprovals = new Map<string, PendingClaudeApproval>();
  /** WS-CAP-01: browser screenshots/actions from MCP tool calls, and the Master's hold */
  private readonly workstationListeners = new Set<(signal: WorkstationSignal) => void>();
  private readonly browserSignals = new BrowserSignalTracker(
    () => this._id,
    signal => {
      for (const listener of this.workstationListeners) listener(signal);
    }
  );
  private holdExpiryTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: ClaudeCodeAdapterOptions = {}) {
    this.logger = options.logger;
    this.spawner = options.spawner ?? defaultSpawnClaude;
    this.cliRunner = options.cliRunner ?? defaultRunClaudeCli;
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
    this.lastError = {};
    this.setStatus('initializing');

    try {
      this.resolvedBinaryPath = resolveClaudeExecutable(config.claude?.binaryPath, this._id);
    } catch (err) {
      this.authenticated = false;
      this.authStatus = 'unknown';
      this.lastError = {
        code: err instanceof AdapterError ? err.code : 'BINARY_NOT_FOUND',
        message: err instanceof Error ? err.message : 'Claude Code CLI not found',
      };
      this.setStatus('error');
      throw err;
    }

    await this.probeVersionAndAuth();

    if (!this.authenticated) {
      const msg =
        'Claude Code não autenticado. Entre na sua conta em Configurações de IA › Visão Geral.';
      this.lastError = { code: 'AUTH_ERROR', message: msg };
      this.setStatus('error');
      throw new AdapterError(msg, this._id, 'AUTH_ERROR', false);
    }

    this.lastError = {};
    this.setStatus('idle');
  }

  async healthCheck(): Promise<HealthCheckResult> {
    const diag = await this.diagnose();
    const healthy = diag.installed && diag.authenticated && this.config !== null;

    return {
      healthy,
      details: healthy
        ? `Claude Code operacional (${diag.authMethod ?? diag.authStatus})`
        : (diag.errorMessage ?? diag.hint ?? 'Claude Code CLI indisponível'),
      version: diag.version,
      capabilities: this.capabilities,
      checkedAt: diag.checkedAt,
      diagnostics: diag,
    };
  }

  async diagnose(): Promise<AdapterDiagnostics> {
    const checkedAt = Date.now();
    let binaryPath = this.resolvedBinaryPath;
    if (!binaryPath) {
      try {
        binaryPath = resolveClaudeExecutable(this.config?.claude?.binaryPath, this._id);
        this.resolvedBinaryPath = binaryPath;
      } catch (err) {
        return {
          adapterId: this._id,
          providerKind: 'claude',
          installed: false,
          authenticated: false,
          authStatus: 'unknown',
          errorCode: err instanceof AdapterError ? err.code : 'BINARY_NOT_FOUND',
          errorMessage:
            err instanceof Error ? err.message : 'Claude Code CLI (claude) não encontrado.',
          hint: 'Instale o Claude Code CLI ou configure o caminho do executável.',
          checkedAt,
        };
      }
    }

    await this.probeVersionAndAuth();

    return {
      adapterId: this._id,
      providerKind: 'claude',
      installed: true,
      resolvedBinaryPath: binaryPath,
      version: this.detectedVersion,
      authenticated: this.authenticated,
      authStatus: this.authStatus,
      authMethod: this.hasExplicitApiKey()
        ? 'ANTHROPIC_API_KEY (SecretsManager)'
        : this.authPayload?.authMethod,
      authDetails: this.authenticated
        ? this.hasExplicitApiKey()
          ? 'Autenticado via chave protegida (DPAPI)'
          : `CLI autenticado (${this.authPayload?.authMethod ?? 'oauth'})`
        : 'Not logged in (`claude auth status` reportou loggedIn: false)',
      errorCode: this.authenticated ? undefined : (this.lastError.code ?? 'AUTH_ERROR'),
      errorMessage: this.authenticated
        ? undefined
        : (this.lastError.message ??
          'Claude Code não autenticado. Entre na sua conta em Configurações de IA › Visão Geral.'),
      hint: this.authenticated
        ? undefined
        : 'Entre na sua conta em Configurações de IA › Visão Geral.',
      checkedAt,
    };
  }

  async listModels(): Promise<AdapterModelInfo[]> {
    await Promise.resolve();
    const list = [...CLAUDE_DEFAULT_MODELS];
    const custom = this.config?.claude?.defaultModel ?? this.activeModel;
    if (custom && !list.some(m => m.id === custom)) {
      list.unshift({ id: custom, name: `${custom} (Configured)` });
    }
    return list;
  }

  getResumeState(sessionId: string): Record<string, string> | null {
    const session = this.sessions.get(sessionId);
    return session?.hasNativeSession && session.claudeSessionId
      ? { claudeSessionId: session.claudeSessionId, nativeCwd: session.cwd }
      : null;
  }

  async createSession(config: SessionConfig): Promise<string> {
    if (!this.config || !this.resolvedBinaryPath) {
      throw new AdapterError('ClaudeCodeAdapter is not initialized', this._id, 'NOT_INITIALIZED');
    }

    const existing = this.sessions.get(config.sessionId);
    const model = config.model ?? this.config.claude?.defaultModel;
    if (existing && !needsFreshNativeSession(config, existing.cwd)) {
      existing.model = model;
      existing.instructions = config.instructions ?? existing.instructions;
      return existing.mansionSessionId;
    }

    // After an app restart the runtime hands back the Claude session id stored for this
    // conversation; the next turn then uses `--resume` instead of starting a new session.
    // Claude looks sessions up by folder, so the original folder is part of the identity.
    const storedCwd = metadataString(config, 'nativeCwd');
    const storedId = metadataString(config, 'claudeSessionId');
    const resumeId =
      !existing &&
      storedId &&
      UUID_REGEX.test(storedId) &&
      !needsFreshNativeSession(config, storedCwd)
        ? storedId
        : undefined;
    const handoff = buildHistoryHandoff(config);
    const record: ClaudeSessionRecord = {
      mansionSessionId: config.sessionId,
      sessionUuid:
        !existing && UUID_REGEX.test(config.sessionId) ? config.sessionId : generateUUID(),
      claudeSessionId: resumeId,
      model,
      instructions: config.instructions,
      hasNativeSession: resumeId !== undefined,
      cwd:
        resumeId && storedCwd && existsSync(storedCwd)
          ? storedCwd
          : resolveNativeCwd(config, this.config.claude?.cwd, this._id),
      handoff: resumeId ? undefined : handoff,
      resumeFallback: resumeId ? handoff : undefined,
    };
    this.sessions.set(config.sessionId, record);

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

    return Promise.resolve(config.sessionId);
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
    if (!this.resolvedBinaryPath || !this.config) {
      throw new AdapterError('ClaudeCodeAdapter is not initialized', this._id, 'NOT_INITIALIZED');
    }

    const runId = generateUUID();
    const child = this.spawnTurnProcess(session);

    const ctx: ActiveClaudeTurn = {
      mansionSessionId: sessionId,
      runId,
      child,
      accumulatedText: '',
      sawStreamDeltas: false,
      emittedToolStarts: new Set<string>(),
      toolCalls: new Map(),
      completed: false,
      cancelled: false,
      events: [],
      waiter: null,
    };
    this.activeTurns.set(sessionId, ctx);

    this.setStatus('thinking', sessionId, runId);
    this.enqueueAndEmit(ctx, {
      type: 'execution:started',
      payload: { runId, sessionId, adapterId: this._id },
      source: this._id,
      timestamp: Date.now(),
      sessionId,
      runId,
      reliability: 'confirmed',
    });

    const attachmentNote = (options?.attachments ?? [])
      .map(att => `[Anexo: ${att.name} (${att.mimeType})]`)
      .join('\n');
    const promptText = attachmentNote ? `${message}\n\n${attachmentNote}` : message;

    this.driveTurnProcess(ctx, session, promptText);

    await Promise.resolve();
    const turnsMap = this.activeTurns;
    async function* iterateTurn(): AsyncGenerator<TypedAgentEvent> {
      try {
        while (!ctx.completed || ctx.events.length > 0) {
          if (ctx.events.length > 0) {
            yield ctx.events.shift()!;
            continue;
          }
          await new Promise<void>(resolve => {
            ctx.waiter = resolve;
          });
        }
      } finally {
        turnsMap.delete(sessionId);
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

    const allowed = decision === 'approve';
    const responsePayload = {
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: pending.requestId,
        response: allowed
          ? { behavior: 'allow', updatedInput: pending.toolInput }
          : { behavior: 'deny', message: reason ?? 'Negado pelo Master' },
      },
    };

    pending.child.stdin.write(`${JSON.stringify(responsePayload)}\n`);

    this.emitEvent({
      type: 'approval_resolved',
      payload: { approvalId, decision, reason },
      source: this._id,
      timestamp: Date.now(),
      sessionId: pending.sessionId,
      reliability: 'confirmed',
    });

    this.setStatus('working', pending.sessionId);
    await Promise.resolve();
  }

  async cancelTurn(sessionId: string): Promise<void> {
    const turn = this.activeTurns.get(sessionId);
    if (!turn || turn.completed) return;
    turn.cancelled = true;

    const interruptLine = JSON.stringify({
      type: 'control_request',
      request_id: generateUUID(),
      request: { subtype: 'interrupt' },
    });
    try {
      turn.child.stdin.write(`${interruptLine}\n`);
    } catch {
      // Child stdin may already be closed
    }

    setTimeout(() => {
      if (!turn.completed) {
        turn.child.kill('SIGTERM');
        this.cancelFinishTurn(turn);
      }
    }, 1000);

    await Promise.resolve();
  }

  async shutdown(): Promise<void> {
    if (this.holdExpiryTimer) {
      clearInterval(this.holdExpiryTimer);
      this.holdExpiryTimer = null;
    }
    for (const [approvalId] of this.pendingApprovals.entries()) {
      await this.resolveApproval(approvalId, 'reject', 'Adapter encerrado').catch(() => undefined);
    }
    for (const turn of this.activeTurns.values()) {
      if (!turn.completed) {
        turn.cancelled = true;
        turn.child.kill('SIGTERM');
        this.cancelFinishTurn(turn);
      }
    }
    this.activeTurns.clear();
    this.setStatus('offline');
  }

  onEvent(handler: (event: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  /** Out-of-band workstation signals (WS-CAP-01): never part of the agent event stream. */
  onWorkstationSignal(handler: (signal: WorkstationSignal) => void): () => void {
    this.workstationListeners.add(handler);
    return () => {
      this.workstationListeners.delete(handler);
    };
  }

  /**
   * Master takes / returns a station (WS-CTRL-01). While held, the agent's browser tool
   * permission requests wait unanswered, so the agent cannot act on the page at the same time
   * as the Master. On release they go through the normal approval path in order. Requests that
   * waited longer than MAX_HOLD_MS are refused with the reason, which the agent reads.
   */
  setWorkstationHold(
    sessionId: string,
    hold: boolean,
    reason = ''
  ): { held: boolean; released: number } {
    if (hold) {
      this.browserSignals.hold(sessionId, reason || 'O Master assumiu o controle desta estação.');
      if (!this.holdExpiryTimer) {
        this.holdExpiryTimer = setInterval(() => this.expireHeldRequests(), 30_000);
        this.holdExpiryTimer.unref();
      }
      return { held: true, released: 0 };
    }
    const queued = this.browserSignals.release(sessionId);
    const ctx = this.activeTurns.get(sessionId);
    let released = 0;
    for (const msg of queued) {
      if (ctx && !ctx.completed) {
        this.handleControlRequest(ctx, msg);
        released += 1;
      }
    }
    return { held: false, released };
  }

  private expireHeldRequests(): void {
    for (const item of this.browserSignals.takeExpired()) {
      const ctx = this.activeTurns.get(item.sessionId);
      if (!ctx || ctx.completed) continue;
      const requestId = (item.msg.request_id as string | undefined) ?? generateUUID();
      const line = JSON.stringify({
        type: 'control_response',
        response: {
          subtype: 'success',
          request_id: requestId,
          response: {
            behavior: 'deny',
            message: `${item.reason} A ação no navegador foi recusada porque o Master ainda controla a estação; tente de novo mais tarde.`,
          },
        },
      });
      try {
        ctx.child.stdin.write(`${line}\n`);
      } catch {
        // The turn process already ended
      }
    }
  }

  private hasExplicitApiKey(): boolean {
    return Boolean(this.config?.claude?.apiKey && this.config.claude.apiKey.trim().length > 0);
  }

  private async probeVersionAndAuth(): Promise<void> {
    if (!this.resolvedBinaryPath) return;
    const env = createClaudeProcessEnv(this.config?.claude?.apiKey);

    try {
      const verRes = await this.cliRunner(this.resolvedBinaryPath, ['--version'], env, 5000);
      if (verRes.exitCode === 0) {
        const line = verRes.stdout.trim().split(/\r?\n/)[0]?.trim();
        if (line) {
          this.detectedVersion = line;
        }
      }
    } catch {
      // Ignore version probe errors
    }

    try {
      const authRes = await this.cliRunner(this.resolvedBinaryPath, ['auth', 'status'], env, 5000);
      this.authPayload = parseClaudeAuthStatusOutput(authRes.stdout);
    } catch {
      this.authPayload = null;
    }

    if (this.hasExplicitApiKey()) {
      this.authenticated = true;
      this.authStatus = 'api_key';
    } else if (this.authPayload?.loggedIn) {
      this.authenticated = true;
      this.authStatus = 'authenticated';
    } else {
      this.authenticated = false;
      this.authStatus = 'unauthenticated';
    }
  }

  private spawnTurnProcess(session: ClaudeSessionRecord): ClaudeProcessStreams {
    return this.spawner(this.resolvedBinaryPath!, this.buildTurnArgs(session), {
      cwd: session.cwd,
      env: createClaudeProcessEnv(this.config?.claude?.apiKey),
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
    });
  }

  /** The stored session was deleted or expired: same turn, new session, history handed over once. */
  private restartWithoutNativeSession(
    ctx: ActiveClaudeTurn,
    session: ClaudeSessionRecord,
    promptText: string
  ): void {
    this.logger?.warn({
      action: 'claude_session_not_resumable',
      agentId: this._id,
      sessionId: session.mansionSessionId,
      payload: { claudeSessionId: session.claudeSessionId },
    });
    session.claudeSessionId = undefined;
    session.hasNativeSession = false;
    session.sessionUuid = generateUUID();
    session.handoff = session.resumeFallback;
    session.resumeFallback = undefined;
    ctx.child = this.spawnTurnProcess(session);
    this.driveTurnProcess(ctx, session, promptText);
  }

  private driveTurnProcess(
    ctx: ActiveClaudeTurn,
    session: ClaudeSessionRecord,
    promptText: string
  ): void {
    const child = ctx.child;
    this.browserSignals.processStarted(ctx.mansionSessionId, child.pid);
    const stdoutRl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const stderrLines: string[] = [];
    const stderrRl = createInterface({ input: child.stderr, crlfDelay: Infinity });
    stderrRl.on('line', line => {
      if (line.trim().length > 0) {
        stderrLines.push(line.trim());
      }
    });

    const initRequestId = `init_${generateUUID()}`;
    let userPromptSent = false;

    const sendUserTurn = (): void => {
      if (userPromptSent || ctx.completed || ctx.child !== child) return;
      userPromptSent = true;
      const content = withHistoryHandoff(promptText, session.handoff);
      session.handoff = undefined;
      const userLine = JSON.stringify({
        type: 'user',
        message: { role: 'user', content },
        parent_tool_use_id: null,
        session_id: session.claudeSessionId ?? session.sessionUuid,
      });
      child.stdin.write(`${userLine}\n`);
    };

    stdoutRl.on('line', raw => {
      const trimmed = raw.trim();
      if (!trimmed || ctx.completed || ctx.child !== child) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type as string | undefined;
      if (this.browserSignals.observe(ctx.mansionSessionId, msg) === 'held') return;

      if (type === 'control_response') {
        const resp = msg.response as Record<string, unknown> | undefined;
        if (resp?.request_id === initRequestId) {
          sendUserTurn();
        }
        return;
      }

      if (type === 'system' && msg.subtype === 'init') {
        if (typeof msg.session_id === 'string') {
          session.claudeSessionId = msg.session_id;
          session.hasNativeSession = true;
          session.resumeFallback = undefined;
        }
        if (typeof msg.model === 'string') {
          this.activeModel = msg.model;
        }
        return;
      }

      if (type === 'stream_event') {
        this.handleStreamEvent(ctx, msg.event as Record<string, unknown> | undefined);
        return;
      }

      if (type === 'assistant') {
        this.handleAssistantMessage(ctx, msg);
        return;
      }

      if (type === 'user') {
        this.handleUserToolResults(ctx, msg);
        return;
      }

      if (type === 'control_request') {
        this.handleControlRequest(ctx, msg);
        return;
      }

      if (type === 'result') {
        if (isMissingSessionResult(msg)) {
          this.restartWithoutNativeSession(ctx, session, promptText);
          return;
        }
        this.handleResultMessage(ctx, session, msg);
      }
    });

    child.on('error', err => {
      if (ctx.completed || ctx.child !== child) return;
      this.failTurn(ctx, sanitizeErrorMessage(err.message), 'PROCESS_ERROR', true);
    });

    child.on('exit', code => {
      stdoutRl.close();
      stderrRl.close();
      this.browserSignals.processExited(ctx.mansionSessionId);
      if (ctx.child !== child) return;
      this.cleanupPendingApprovalsForSession(session.mansionSessionId);
      if (ctx.completed) return;
      if (ctx.cancelled) {
        this.cancelFinishTurn(ctx);
        return;
      }
      if (session.hasNativeSession && MISSING_SESSION_REGEX.test(stderrLines.join(' '))) {
        this.restartWithoutNativeSession(ctx, session, promptText);
        return;
      }
      const errDetail =
        stderrLines.join(' | ') || `Claude Code process exited with code ${code ?? 'unknown'}`;
      this.failTurn(ctx, sanitizeErrorMessage(errDetail), 'PROCESS_EXITED', true);
    });

    // Send initialize control_request; fallback sendUserTurn shortly if runtime omits init control_response
    const initLine = JSON.stringify({
      type: 'control_request',
      request_id: initRequestId,
      request: { subtype: 'initialize' },
    });
    child.stdin.write(`${initLine}\n`);
    setTimeout(() => {
      if (!userPromptSent && !ctx.completed) {
        sendUserTurn();
      }
    }, 800);
  }

  private buildTurnArgs(session: ClaudeSessionRecord): string[] {
    const cfg = this.config?.claude;
    const args = [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--input-format',
      'stream-json',
      '--permission-prompt-tool',
      'stdio',
      '--include-partial-messages',
    ];

    if (session.hasNativeSession && session.claudeSessionId) {
      args.push('--resume', session.claudeSessionId);
    } else {
      args.push('--session-id', session.sessionUuid);
    }
    // Each turn is a new process and the flag is not stored with the session. Repeating the same
    // text keeps both the persona and the provider's prompt cache.
    if (session.instructions && session.instructions.trim().length > 0) {
      args.push('--append-system-prompt', session.instructions.trim());
    }

    if (session.model) {
      args.push('--model', session.model);
    }
    if (cfg?.permissionMode) {
      args.push('--permission-mode', cfg.permissionMode);
    }
    if (cfg?.maxTurns && cfg.maxTurns > 0) {
      args.push('--max-turns', String(cfg.maxTurns));
    }
    for (const dir of cfg?.addDirs ?? []) {
      if (dir.trim().length > 0) {
        args.push('--add-dir', dir.trim());
      }
    }
    if (cfg?.allowedTools && cfg.allowedTools.length > 0) {
      args.push('--allowedTools', cfg.allowedTools.join(','));
    }
    if (cfg?.disallowedTools && cfg.disallowedTools.length > 0) {
      args.push('--disallowedTools', cfg.disallowedTools.join(','));
    }

    return args;
  }

  private handleStreamEvent(ctx: ActiveClaudeTurn, ev: Record<string, unknown> | undefined): void {
    if (!ev) return;
    const evType = ev.type as string | undefined;

    if (evType === 'content_block_start') {
      const block = ev.content_block as Record<string, unknown> | undefined;
      if (block?.type === 'tool_use') {
        const toolCallId = (block.id as string | undefined) ?? generateUUID();
        const tool = (block.name as string | undefined) ?? 'tool';
        if (!ctx.emittedToolStarts.has(toolCallId)) {
          ctx.emittedToolStarts.add(toolCallId);
          ctx.toolCalls.set(toolCallId, { name: tool, startedAt: Date.now(), hasInput: false });
          this.setStatus('working', ctx.mansionSessionId, ctx.runId);
          this.enqueueAndEmit(ctx, {
            type: 'tool_start',
            payload: { tool, preview: tool, toolCallId },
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

    if (evType === 'content_block_delta') {
      const delta = ev.delta as Record<string, unknown> | undefined;
      if (!delta) return;
      if (delta.type === 'thinking_delta') {
        this.setStatus('thinking', ctx.mansionSessionId, ctx.runId);
        return;
      }
      if (delta.type === 'text_delta' && typeof delta.text === 'string' && delta.text.length > 0) {
        ctx.sawStreamDeltas = true;
        ctx.accumulatedText += delta.text;
        this.setStatus('working', ctx.mansionSessionId, ctx.runId);
        this.enqueueAndEmit(ctx, {
          type: 'message_delta',
          payload: { text: delta.text, alreadyStreamed: true },
          source: this._id,
          timestamp: Date.now(),
          sessionId: ctx.mansionSessionId,
          runId: ctx.runId,
          reliability: 'confirmed',
        });
      }
    }
  }

  private handleAssistantMessage(ctx: ActiveClaudeTurn, msg: Record<string, unknown>): void {
    const inner = msg.message as
      { content?: Array<Record<string, unknown>>; usage?: ClaudeUsage } | undefined;
    if (inner?.usage && !msg.parent_tool_use_id) {
      ctx.contextTokens = toTokenUsage(inner.usage).totalTokens;
    }
    const blocks = inner?.content ?? [];
    for (const block of blocks) {
      if (block.type === 'text' && typeof block.text === 'string' && !ctx.sawStreamDeltas) {
        if (block.text.length > 0) {
          ctx.accumulatedText += block.text;
          this.setStatus('working', ctx.mansionSessionId, ctx.runId);
          this.enqueueAndEmit(ctx, {
            type: 'message_delta',
            payload: { text: block.text, alreadyStreamed: true },
            source: this._id,
            timestamp: Date.now(),
            sessionId: ctx.mansionSessionId,
            runId: ctx.runId,
            reliability: 'confirmed',
          });
        }
      } else if (block.type === 'tool_use') {
        const toolCallId = (block.id as string | undefined) ?? generateUUID();
        const known = ctx.toolCalls.get(toolCallId);
        // The streamed start carries only the name; the assistant block brings the input.
        // Emit it once more (same toolCallId) so the activity timeline can enrich the entry.
        if (!ctx.emittedToolStarts.has(toolCallId) || (known && !known.hasInput && block.input)) {
          ctx.emittedToolStarts.add(toolCallId);
          const tool = (block.name as string | undefined) ?? known?.name ?? 'tool';
          ctx.toolCalls.set(toolCallId, {
            name: tool,
            startedAt: known?.startedAt ?? Date.now(),
            hasInput: Boolean(block.input),
          });
          const preview = block.input ? JSON.stringify(block.input).slice(0, 400) : tool;
          this.setStatus('working', ctx.mansionSessionId, ctx.runId);
          this.enqueueAndEmit(ctx, {
            type: 'tool_start',
            payload: { tool, preview, toolCallId },
            source: this._id,
            timestamp: Date.now(),
            sessionId: ctx.mansionSessionId,
            runId: ctx.runId,
            reliability: 'confirmed',
          });
        }
      }
    }
  }

  private handleUserToolResults(ctx: ActiveClaudeTurn, msg: Record<string, unknown>): void {
    const inner = msg.message as { content?: Array<Record<string, unknown>> } | undefined;
    const blocks = inner?.content ?? [];
    for (const block of blocks) {
      if (block.type !== 'tool_result') continue;
      const toolCallId = (block.tool_use_id as string | undefined) ?? generateUUID();
      const isErr = Boolean(block.is_error);
      const call = ctx.toolCalls.get(toolCallId);
      const toolName = call?.name ?? 'claude_tool';
      const duration = call ? Math.max(0, Date.now() - call.startedAt) : 0;
      const preview =
        typeof block.content === 'string'
          ? block.content.slice(0, 160)
          : JSON.stringify(block.content ?? '').slice(0, 160);
      if (isErr) {
        this.enqueueAndEmit(ctx, {
          type: 'tool_error',
          payload: { tool: toolName, error: preview || 'Tool execution error', toolCallId },
          source: this._id,
          timestamp: Date.now(),
          sessionId: ctx.mansionSessionId,
          runId: ctx.runId,
          reliability: 'confirmed',
        });
      } else {
        this.enqueueAndEmit(ctx, {
          type: 'tool_complete',
          payload: { tool: toolName, duration, preview: preview || 'OK', toolCallId },
          source: this._id,
          timestamp: Date.now(),
          sessionId: ctx.mansionSessionId,
          runId: ctx.runId,
          reliability: 'confirmed',
        });
      }
    }
  }

  private handleControlRequest(ctx: ActiveClaudeTurn, msg: Record<string, unknown>): void {
    const requestId = (msg.request_id as string | undefined) ?? generateUUID();
    const nested = (msg.request as Record<string, unknown> | undefined) ?? msg;
    const subtype = nested.subtype as string | undefined;
    if (subtype !== 'can_use_tool') return;

    const toolName = (nested.tool_name as string | undefined) ?? 'tool';
    const toolCallId = (nested.tool_use_id as string | undefined) ?? `tc_${generateUUID()}`;
    const rawInput = (nested.input ?? nested.tool_input ?? {}) as Record<string, unknown>;
    const approvalId = `claude_app_${generateUUID()}`;

    this.pendingApprovals.set(approvalId, {
      approvalId,
      requestId,
      sessionId: ctx.mansionSessionId,
      toolName,
      toolCallId,
      toolInput: rawInput,
      child: ctx.child,
    });

    this.setStatus('waiting_approval', ctx.mansionSessionId, ctx.runId);
    this.enqueueAndEmit(ctx, {
      type: 'approval_request',
      payload: {
        approvalId,
        tool: toolName,
        preview: JSON.stringify(rawInput).slice(0, 180) || toolName,
        toolCallId,
        input: JSON.stringify(rawInput).slice(0, 4000),
      },
      source: this._id,
      timestamp: Date.now(),
      sessionId: ctx.mansionSessionId,
      runId: ctx.runId,
      reliability: 'confirmed',
    });
  }

  private handleResultMessage(
    ctx: ActiveClaudeTurn,
    session: ClaudeSessionRecord,
    msg: Record<string, unknown>
  ): void {
    if (typeof msg.session_id === 'string') {
      session.claudeSessionId = msg.session_id;
    }

    const rawUsage = msg.usage as ClaudeUsage | undefined;
    const usage = rawUsage ? toTokenUsage(rawUsage) : undefined;
    const windows = Object.values(
      (msg.modelUsage as Record<string, { contextWindow?: number }> | undefined) ?? {}
    ).map(model => model.contextWindow ?? 0);
    const size = Math.max(0, ...windows);
    const context: ContextUsage | undefined =
      ctx.contextTokens && size > 0 ? { used: ctx.contextTokens, size } : undefined;

    if (ctx.cancelled) {
      this.cancelFinishTurn(ctx, usage);
      return;
    }

    const isError = Boolean(msg.is_error);
    if (isError) {
      const apiErr = (msg.api_error as string | undefined) ?? '';
      const resultText = typeof msg.result === 'string' ? msg.result : 'Claude Code turn failed';
      const isAuthErr =
        apiErr === 'no_credential' ||
        /not logged in|authentication|unauthorized|api key/i.test(`${apiErr} ${resultText}`);
      if (isAuthErr) {
        this.authenticated = false;
        this.authStatus = 'unauthenticated';
        this.lastError = { code: 'AUTH_ERROR', message: resultText };
      }
      this.failTurn(
        ctx,
        sanitizeErrorMessage(resultText),
        isAuthErr ? 'AUTH_ERROR' : 'CLAUDE_TURN_ERROR',
        !isAuthErr
      );
      return;
    }

    session.hasNativeSession = true;
    session.resumeFallback = undefined;
    const finalText = ctx.accumulatedText || (typeof msg.result === 'string' ? msg.result : '');

    this.enqueueAndEmit(ctx, {
      type: 'message_complete',
      payload: { text: finalText, usage, context },
      source: this._id,
      timestamp: Date.now(),
      sessionId: ctx.mansionSessionId,
      runId: ctx.runId,
      reliability: 'confirmed',
    });
    this.enqueueAndEmit(ctx, {
      type: 'execution:completed',
      payload: {
        runId: ctx.runId,
        sessionId: ctx.mansionSessionId,
        status: 'success',
        adapterId: this._id,
      },
      source: this._id,
      timestamp: Date.now(),
      sessionId: ctx.mansionSessionId,
      runId: ctx.runId,
      reliability: 'confirmed',
    });
    this.enqueueAndEmit(ctx, {
      type: 'turn_complete',
      payload: { status: 'completed', usage },
      source: this._id,
      timestamp: Date.now(),
      sessionId: ctx.mansionSessionId,
      runId: ctx.runId,
      reliability: 'confirmed',
    });

    this.setStatus('idle', ctx.mansionSessionId, ctx.runId);
    ctx.completed = true;
    ctx.waiter?.();
    ctx.waiter = null;
  }

  private failTurn(
    ctx: ActiveClaudeTurn,
    message: string,
    code: string,
    recoverable: boolean
  ): void {
    this.enqueueAndEmit(ctx, {
      type: 'error',
      payload: { message, code, recoverable },
      source: this._id,
      timestamp: Date.now(),
      sessionId: ctx.mansionSessionId,
      runId: ctx.runId,
      reliability: 'confirmed',
    });
    this.enqueueAndEmit(ctx, {
      type: 'execution:failed',
      payload: {
        runId: ctx.runId,
        sessionId: ctx.mansionSessionId,
        error: message,
        adapterId: this._id,
      },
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

    this.setStatus('error', ctx.mansionSessionId, ctx.runId);
    ctx.completed = true;
    ctx.waiter?.();
    ctx.waiter = null;
  }

  private cancelFinishTurn(ctx: ActiveClaudeTurn, usage?: TokenUsage): void {
    this.enqueueAndEmit(ctx, {
      type: 'execution:completed',
      payload: {
        runId: ctx.runId,
        sessionId: ctx.mansionSessionId,
        status: 'cancelled',
        adapterId: this._id,
      },
      source: this._id,
      timestamp: Date.now(),
      sessionId: ctx.mansionSessionId,
      runId: ctx.runId,
      reliability: 'confirmed',
    });
    this.enqueueAndEmit(ctx, {
      type: 'turn_complete',
      payload: { status: 'cancelled', usage },
      source: this._id,
      timestamp: Date.now(),
      sessionId: ctx.mansionSessionId,
      runId: ctx.runId,
      reliability: 'confirmed',
    });
    this.setStatus('idle', ctx.mansionSessionId, ctx.runId);
    ctx.completed = true;
    ctx.waiter?.();
    ctx.waiter = null;
  }

  private cleanupPendingApprovalsForSession(sessionId: string): void {
    for (const [id, pending] of this.pendingApprovals.entries()) {
      if (pending.sessionId === sessionId) {
        this.pendingApprovals.delete(id);
      }
    }
  }

  private enqueueAndEmit(ctx: ActiveClaudeTurn, event: TypedAgentEvent): void {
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
