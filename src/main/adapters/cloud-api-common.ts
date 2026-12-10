/**
 * Cloud API Adapter Base — AI MANSION (ADR-012)
 *
 * Shared lifecycle for the protocol-specific cloud adapters (OpenAI Chat Completions /
 * NVIDIA NIM, Anthropic Messages, Google Gemini). Each subclass owns its wire protocol;
 * this base only owns what is genuinely common:
 *   - per-account configuration (key arrives via AdapterConfig.cloud, never logged),
 *   - endpoint safety (https only, plain http only on loopback for local test servers),
 *   - per-session history kept by AI MANSION (the APIs are stateless),
 *   - real cancellation (AbortController on the in-flight HTTP request),
 *   - normalized events and HTTP error classification.
 */

import type {
  AdapterConfig,
  AgentAdapter,
  AgentCapabilities,
  AgentStatus,
  HealthCheckResult,
  MessageOptions,
  SessionConfig,
  TokenUsage,
  TypedAgentEvent,
} from '@shared/types';
import type { AdapterDiagnostics, AdapterModelInfo } from '@shared/types/agent-adapter';
import { AdapterError } from '@shared/utils';
import type { StructuredLogger } from '../observability/structured-logger';
import type { FetchLike } from './hermes-sse';

export type CloudProviderKind = 'openai' | 'anthropic' | 'google' | 'nvidia';

export interface CloudChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface CloudSessionState {
  config: SessionConfig;
  model: string;
  system?: string;
  history: CloudChatMessage[];
}

/** One normalized piece of a streamed turn, produced by the protocol-specific subclass. */
export type CloudStreamPiece =
  | { kind: 'delta'; text: string }
  | { kind: 'usage'; usage: Partial<TokenUsage> }
  | { kind: 'refusal'; reason: string };

export interface CloudTurnRequest {
  model: string;
  system?: string;
  messages: CloudChatMessage[];
  signal: AbortSignal;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** Error raised by subclasses for a non-2xx HTTP answer; classified into a stable code. */
/** Trimmed string, or undefined when empty: lets `??` treat '' as missing. */
export function nonEmpty(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export class CloudHttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'CloudHttpError';
  }
}

export function classifyCloudError(
  adapterId: string,
  error: unknown
): { code: string; message: string; recoverable: boolean } {
  const status =
    error instanceof CloudHttpError
      ? error.status
      : typeof (error as { status?: unknown }).status === 'number'
        ? (error as { status: number }).status
        : undefined;
  const raw = error instanceof Error ? error.message : String(error);
  const detail = sanitizeProviderMessage(raw);
  if (status === 401 || status === 403) {
    return {
      code: 'AUTH_FAILED',
      message: `Credencial recusada pelo provedor (HTTP ${status}). Verifique a chave desta conta.`,
      recoverable: false,
    };
  }
  if (status === 404) {
    return {
      code: 'MODEL_UNAVAILABLE',
      message: `Modelo ou rota não encontrado no provedor (HTTP 404): ${detail}`,
      recoverable: false,
    };
  }
  if (status === 429) {
    return {
      code: 'QUOTA_EXCEEDED',
      message: `Limite de uso ou de taxa atingido no provedor (HTTP 429): ${detail}`,
      recoverable: true,
    };
  }
  if (status !== undefined && status >= 500) {
    return {
      code: 'PROVIDER_UNAVAILABLE',
      message: `Provedor indisponível (HTTP ${status}): ${detail}`,
      recoverable: true,
    };
  }
  if (status !== undefined) {
    return { code: `HTTP_${status}`, message: `HTTP ${status}: ${detail}`, recoverable: false };
  }
  return {
    code: 'PROVIDER_UNREACHABLE',
    message: `Falha de rede ao falar com ${adapterId}: ${detail}`,
    recoverable: true,
  };
}

/** Strip anything that looks like a key from provider error text before it is logged/shown. */
export function sanitizeProviderMessage(text: string): string {
  return text
    .replace(/(sk-[A-Za-z0-9_-]{6})[A-Za-z0-9_-]+/g, '$1••••')
    .replace(/(nvapi-[A-Za-z0-9_-]{4})[A-Za-z0-9_-]+/g, '$1••••')
    .replace(/(AIza[A-Za-z0-9_-]{4})[A-Za-z0-9_-]+/g, '$1••••')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1••••')
    .slice(0, 500);
}

/** https anywhere; plain http only on loopback (local compatible servers used for testing). */
export function assertSafeCloudEndpoint(rawUrl: string, adapterId: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AdapterError(`URL de endpoint inválida: ${rawUrl}`, adapterId, 'INVALID_URL', false);
  }
  const loopback = LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) {
    throw new AdapterError(
      `Endpoint cloud precisa usar https (http só é aceito em loopback): ${parsed.origin}`,
      adapterId,
      'UNSAFE_ENDPOINT',
      false
    );
  }
  return parsed.toString().replace(/\/+$/, '');
}

/**
 * History handed over by AI MANSION when a conversation moves to this runtime (agent/model
 * switch or app restart). The stateless APIs need it to keep context; it comes from SQLite.
 */
export function readPriorHistory(config: SessionConfig): CloudChatMessage[] {
  const raw = config.metadata?.priorHistory;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (m): m is CloudChatMessage =>
        !!m &&
        typeof m === 'object' &&
        ((m as CloudChatMessage).role === 'user' || (m as CloudChatMessage).role === 'assistant') &&
        typeof (m as CloudChatMessage).content === 'string'
    )
    .slice(-40)
    .map(m => ({ role: m.role, content: m.content }));
}

export function isLoopbackUrl(rawUrl: string): boolean {
  try {
    return LOOPBACK_HOSTS.has(new URL(rawUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export abstract class BaseCloudChatAdapter implements AgentAdapter {
  /** Registry id of this account instance (defaults to the provider kind). */
  id: string;
  abstract readonly name: string;
  abstract readonly providerKind: CloudProviderKind;
  protected abstract readonly defaultBaseURL: string;
  protected abstract readonly fallbackModel: string;

  protected readonly fetchFn: FetchLike;
  protected readonly logger?: StructuredLogger;
  protected apiKey = '';
  protected baseURL = '';
  protected defaultModel = '';
  protected requestTimeoutMs = 120_000;
  protected maxOutputTokens: number | undefined;
  protected status: AgentStatus = 'offline';
  protected readonly sessions = new Map<string, CloudSessionState>();
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly listeners = new Set<(event: TypedAgentEvent) => void>();
  private lastDiagnostics: AdapterDiagnostics | null = null;

  constructor(defaultId: string, options: { fetchFn?: FetchLike; logger?: StructuredLogger } = {}) {
    this.id = defaultId;
    this.fetchFn = options.fetchFn ?? fetch;
    this.logger = options.logger;
  }

  /** Honest capabilities: AI MANSION does not yet run the tool round-trip for cloud APIs. */
  get capabilities(): AgentCapabilities {
    return {
      streaming: true,
      tools: false,
      approvals: false,
      fileOperations: false,
      webSearch: false,
      subagents: false,
      reasoning: false,
      sessionPersistence: false,
      cancellation: true,
    };
  }

  /** Hook for protocols whose base path differs from what users usually paste. */
  protected normalizeBaseURL(url: string): string {
    return url;
  }

  /** Protocol-specific streamed turn. Must honour `req.signal` on the real HTTP request. */
  protected abstract streamTurn(req: CloudTurnRequest): AsyncGenerator<CloudStreamPiece>;

  /** Protocol-specific model discovery. Throws CloudHttpError on HTTP failures. */
  protected abstract fetchModels(signal: AbortSignal): Promise<AdapterModelInfo[]>;

  async initialize(config: AdapterConfig): Promise<void> {
    this.setStatus('initializing');
    this.id = config.id || this.id;
    const cloud = config.cloud;
    this.baseURL = this.normalizeBaseURL(
      assertSafeCloudEndpoint(nonEmpty(cloud?.baseURL) ?? this.defaultBaseURL, this.id)
    );
    this.apiKey = (cloud?.apiKey ?? '').trim();
    this.defaultModel = nonEmpty(cloud?.defaultModel) ?? this.fallbackModel;
    this.requestTimeoutMs = cloud?.requestTimeoutMs ?? 120_000;
    this.maxOutputTokens = cloud?.maxOutputTokens;

    if (!this.apiKey && !isLoopbackUrl(this.baseURL)) {
      this.setStatus('error');
      this.lastDiagnostics = this.buildDiagnostics(
        false,
        'AUTH_MISSING',
        'Nenhuma chave cadastrada.'
      );
      throw new AdapterError(
        `${this.name}: nenhuma chave de API cadastrada para esta conta`,
        this.id,
        'AUTH_MISSING',
        false
      );
    }

    const health = await this.healthCheck();
    if (!health.healthy) {
      this.setStatus('error');
      throw new AdapterError(
        health.details ?? 'Provedor indisponível',
        this.id,
        'INIT_FAILED',
        true
      );
    }
    this.setStatus('idle');
  }

  async healthCheck(): Promise<HealthCheckResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const models = await this.fetchModels(controller.signal);
      this.lastDiagnostics = this.buildDiagnostics(true);
      return {
        healthy: true,
        details: `${this.name} autenticado (${models.length} modelos visíveis)`,
        capabilities: this.capabilities,
        checkedAt: Date.now(),
        diagnostics: this.lastDiagnostics,
      };
    } catch (error) {
      const c = classifyCloudError(this.id, error);
      this.lastDiagnostics = this.buildDiagnostics(false, c.code, c.message);
      return {
        healthy: false,
        details: c.message,
        checkedAt: Date.now(),
        diagnostics: this.lastDiagnostics,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async diagnose(): Promise<AdapterDiagnostics> {
    if (!this.lastDiagnostics) await this.healthCheck();
    return this.lastDiagnostics ?? this.buildDiagnostics(false, 'UNKNOWN');
  }

  async listModels(): Promise<AdapterModelInfo[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      return await this.fetchModels(controller.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  async shutdown(): Promise<void> {
    await Promise.resolve();
    for (const c of this.activeControllers.values()) c.abort();
    this.activeControllers.clear();
    this.sessions.clear();
    this.setStatus('offline');
  }

  async createSession(config: SessionConfig): Promise<string> {
    await Promise.resolve();
    if (this.status === 'offline') {
      throw new AdapterError(
        `${this.name} não foi inicializado`,
        this.id,
        'NOT_INITIALIZED',
        false
      );
    }
    const existing = this.sessions.get(config.sessionId);
    const model = nonEmpty(config.model) ?? this.defaultModel;
    const system = config.instructions?.trim() ? config.instructions.trim() : undefined;
    // Re-binding an existing session (model/agent switch) keeps its history.
    this.sessions.set(config.sessionId, {
      config,
      model,
      system,
      history: existing?.history ?? readPriorHistory(config),
    });
    return config.sessionId;
  }

  async getHistory(
    sessionId: string
  ): Promise<Array<{ role: string; content: string; timestamp?: number }>> {
    await Promise.resolve();
    return (this.sessions.get(sessionId)?.history ?? []).map(m => ({ ...m }));
  }

  async sendMessage(
    sessionId: string,
    message: string,
    _options?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    await Promise.resolve();
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new AdapterError(
        `Sessão não encontrada: ${sessionId}`,
        this.id,
        'SESSION_NOT_FOUND',
        true
      );
    }
    if (this.activeControllers.has(sessionId)) {
      throw new AdapterError(
        'Já existe uma execução nesta sessão',
        this.id,
        'TURN_IN_PROGRESS',
        true
      );
    }
    const controller = new AbortController();
    this.activeControllers.set(sessionId, controller);
    session.history.push({ role: 'user', content: message });
    return this.runTurn(sessionId, session, controller);
  }

  async resolveApproval(): Promise<void> {
    await Promise.resolve();
  }

  async cancelTurn(sessionId: string): Promise<void> {
    await Promise.resolve();
    // Aborts the real in-flight HTTP request, not just the UI stream.
    this.activeControllers.get(sessionId)?.abort();
  }

  onEvent(handler: (event: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  private async *runTurn(
    sessionId: string,
    session: CloudSessionState,
    controller: AbortController
  ): AsyncGenerator<TypedAgentEvent> {
    // Object, not a `let`: it is set from the timer callback, which flow analysis cannot see.
    const timeout = { fired: false };
    const timer = setTimeout(() => {
      timeout.fired = true;
      controller.abort();
    }, this.requestTimeoutMs);

    let text = '';
    const usage: TokenUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    let sawUsage = false;
    const base = { source: this.id, sessionId };

    this.setStatus('thinking');
    yield this.emit({
      type: 'status_change',
      payload: { status: 'thinking', previous: 'idle' },
      ...base,
      timestamp: Date.now(),
    });

    try {
      for await (const piece of this.streamTurn({
        model: session.model,
        system: session.system,
        messages: [...session.history],
        signal: controller.signal,
      })) {
        if (piece.kind === 'delta' && piece.text) {
          if (text.length === 0) this.setStatus('working');
          text += piece.text;
          yield this.emit({
            type: 'message_delta',
            payload: { text: piece.text, alreadyStreamed: false },
            ...base,
            timestamp: Date.now(),
          });
        } else if (piece.kind === 'usage') {
          sawUsage = true;
          if (piece.usage.promptTokens !== undefined) usage.promptTokens = piece.usage.promptTokens;
          if (piece.usage.completionTokens !== undefined)
            usage.completionTokens = piece.usage.completionTokens;
        } else if (piece.kind === 'refusal') {
          throw new AdapterError(
            `O provedor recusou a solicitação: ${piece.reason}`,
            this.id,
            'PROVIDER_REFUSAL',
            false
          );
        }
      }
      // Some SSE readers end quietly on abort instead of throwing: an aborted request is
      // never reported as a completed answer.
      if (controller.signal.aborted) throw new Error('aborted');
      usage.totalTokens = usage.promptTokens + usage.completionTokens;
      const finalUsage = sawUsage ? usage : undefined;
      session.history.push({ role: 'assistant', content: text });
      yield this.emit({
        type: 'message_complete',
        payload: { text, usage: finalUsage },
        ...base,
        timestamp: Date.now(),
      });
      this.setStatus('idle');
      yield this.emit({
        type: 'turn_complete',
        payload: { status: 'completed', usage: finalUsage },
        ...base,
        timestamp: Date.now(),
      });
    } catch (error) {
      if (controller.signal.aborted && !timeout.fired) {
        // Real cancellation: the HTTP request was aborted. Keep the partial answer in history
        // so the model sees what the user already read.
        if (text) session.history.push({ role: 'assistant', content: text });
        this.setStatus('idle');
        yield this.emit({
          type: 'turn_complete',
          payload: { status: 'cancelled' },
          ...base,
          timestamp: Date.now(),
        });
        return;
      }
      // Failed turn: drop the user message so a retry does not duplicate it.
      if (session.history.at(-1)?.role === 'user') session.history.pop();
      const c = timeout.fired
        ? {
            code: 'TIMEOUT',
            message: `Tempo limite de ${this.requestTimeoutMs} ms excedido`,
            recoverable: true,
          }
        : error instanceof AdapterError
          ? { code: error.code, message: error.message, recoverable: error.recoverable }
          : classifyCloudError(this.id, error);
      this.logger?.warn({
        action: 'cloud_turn_failed',
        agentId: this.id,
        payload: { code: c.code },
      });
      this.setStatus('error');
      yield this.emit({
        type: 'error',
        payload: { message: c.message, code: c.code, recoverable: c.recoverable },
        ...base,
        timestamp: Date.now(),
      });
      this.setStatus('idle');
      yield this.emit({
        type: 'turn_complete',
        payload: { status: 'failed' },
        ...base,
        timestamp: Date.now(),
      });
    } finally {
      clearTimeout(timer);
      this.activeControllers.delete(sessionId);
    }
  }

  protected buildDiagnostics(
    authenticated: boolean,
    errorCode?: string,
    errorMessage?: string
  ): AdapterDiagnostics {
    return {
      adapterId: this.id,
      providerKind: this.providerKind,
      installed: true,
      authenticated,
      authStatus: authenticated ? 'api_key' : this.apiKey ? 'unknown' : 'unauthenticated',
      authMethod: 'api_key',
      errorCode,
      errorMessage,
      hint: authenticated
        ? undefined
        : 'Cadastre ou corrija a chave desta conta na Central → Provedores e contas.',
      checkedAt: Date.now(),
    };
  }

  protected setStatus(next: AgentStatus): void {
    const previous = this.status;
    if (previous === next) return;
    this.status = next;
    this.emit({
      type: 'status_change',
      payload: { status: next, previous },
      source: this.id,
      timestamp: Date.now(),
    });
  }

  protected emit(event: TypedAgentEvent): TypedAgentEvent {
    for (const l of this.listeners) l(event);
    return event;
  }
}
