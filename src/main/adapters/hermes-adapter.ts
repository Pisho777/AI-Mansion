/**
 * Hermes Adapter — AI MANSION
 * Integrates with Hermes Agent v0.23.4+ via the Hermes Runs API (ADR-005).
 * Uses authenticated fetch + ReadableStream SSE and never exposes API keys to logs or UI.
 */

import type {
  AdapterApprovalDecision,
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
import { AdapterError } from '@shared/utils';
import type { StructuredLogger } from '../observability/structured-logger';
import { TraceContext } from '../observability/trace-context';
import {
  HermesHttpError,
  streamHermesSSE,
  type FetchLike,
  type HermesSSEEnvelope,
} from './hermes-sse';

interface HermesSessionState {
  config: SessionConfig;
  activeRunId?: string;
}

interface PendingHermesApproval {
  approvalId: string;
  runId: string;
  sessionId: string;
  tool: string;
}

export interface HermesAdapterOptions {
  fetchFn?: FetchLike;
  logger?: StructuredLogger;
}

const DEFAULT_HERMES_BASE_URL = 'http://127.0.0.1:8642';

const DEFAULT_CAPABILITIES: AgentCapabilities = {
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

function normalizeHermesRootUrl(rawUrl?: string): string {
  const trimmed = (rawUrl ?? DEFAULT_HERMES_BASE_URL).trim().replace(/\/+$/, '');
  return trimmed.replace(/\/v1$/i, '');
}

function mapUsage(rawUsage: unknown): TokenUsage | undefined {
  if (!rawUsage || typeof rawUsage !== 'object') {
    return undefined;
  }
  const u = rawUsage as Record<string, unknown>;
  const promptTokens = Number(u.input_tokens ?? u.prompt_tokens ?? 0);
  const completionTokens = Number(u.output_tokens ?? u.completion_tokens ?? 0);
  const totalTokens = Number(u.total_tokens ?? promptTokens + completionTokens);
  if (Number.isNaN(totalTokens)) {
    return undefined;
  }
  return { promptTokens, completionTokens, totalTokens };
}

export default class HermesAdapter implements AgentAdapter {
  readonly id = 'hermes';
  readonly name = 'Hermes Agent';

  private _capabilities: AgentCapabilities = { ...DEFAULT_CAPABILITIES };
  private readonly fetchFn: FetchLike;
  private readonly logger?: StructuredLogger;

  private rootUrl = DEFAULT_HERMES_BASE_URL;
  private apiKey = '';
  private status: AgentStatus = 'offline';
  private serverVersion?: string;

  private readonly sessions = new Map<string, HermesSessionState>();
  private readonly pendingApprovals = new Map<string, PendingHermesApproval>();
  private readonly activeAbortControllers = new Map<string, AbortController>();
  private readonly listeners = new Set<(event: TypedAgentEvent) => void>();

  constructor(options: HermesAdapterOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.logger = options.logger;
  }

  get capabilities(): AgentCapabilities {
    return { ...this._capabilities };
  }

  getStatus(): AgentStatus {
    return this.status;
  }

  async initialize(config: AdapterConfig): Promise<void> {
    this.setStatus('initializing');
    this.rootUrl = normalizeHermesRootUrl(config.hermes?.baseURL);
    this.apiKey = config.hermes?.apiKey ?? '';

    const health = await this.healthCheck();
    if (!health.healthy) {
      this.setStatus('error');
      throw new AdapterError(
        health.details ?? 'Hermes health check failed during initialization',
        this.id,
        'INIT_FAILED',
        true
      );
    }

    await this.refreshCapabilities();
    this.setStatus('idle');
  }

  async healthCheck(): Promise<HealthCheckResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      const response = await this.fetchFn(`${this.rootUrl}/health`, {
        method: 'GET',
        headers: this.buildHeaders(false),
        signal: controller.signal,
      });

      if (!response.ok) {
        return {
          healthy: false,
          details: `Serviço Hermes respondeu HTTP ${response.status} em ${this.rootUrl}/health`,
          checkedAt: Date.now(),
        };
      }

      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const version = typeof body.version === 'string' ? body.version : this.serverVersion;
      this.serverVersion = version;

      // /health is public on Hermes; the API key is only exercised by an authenticated route.
      // Without this probe a wrong or missing key looked "connected" until the first message.
      const auth = await this.fetchFn(`${this.rootUrl}/v1/capabilities`, {
        method: 'GET',
        headers: this.buildHeaders(false),
        signal: controller.signal,
      });
      if (auth.status === 401 || auth.status === 403) {
        return {
          healthy: false,
          details: this.apiKey
            ? `Hermes recusou a chave de API (HTTP ${auth.status}): API_SERVER_KEY diferente da cadastrada no AI MANSION`
            : `Hermes exige chave de API (HTTP ${auth.status}): cadastre a API_SERVER_KEY do Hermes nas configurações do agente`,
          version,
          checkedAt: Date.now(),
        };
      }

      return {
        healthy: true,
        details: 'Hermes gateway reachable',
        version,
        capabilities: this.capabilities,
        checkedAt: Date.now(),
      };
    } catch (error) {
      return {
        healthy: false,
        details: describeHermesNetworkError(error, this.rootUrl),
        checkedAt: Date.now(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async shutdown(): Promise<void> {
    await Promise.resolve();
    for (const controller of this.activeAbortControllers.values()) {
      controller.abort();
    }
    this.activeAbortControllers.clear();
    this.pendingApprovals.clear();
    this.sessions.clear();
    this.apiKey = '';
    this.setStatus('offline');
  }

  async createSession(config: SessionConfig): Promise<string> {
    await Promise.resolve();
    if (this.status === 'offline') {
      throw new AdapterError('HermesAdapter is not initialized', this.id, 'NOT_INITIALIZED', false);
    }
    this.sessions.set(config.sessionId, { config });
    return config.sessionId;
  }

  async sendMessage(
    sessionId: string,
    message: string,
    _options?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new AdapterError(`Session not found: ${sessionId}`, this.id, 'SESSION_NOT_FOUND', true);
    }

    const abortController = new AbortController();
    this.activeAbortControllers.set(sessionId, abortController);

    const requestBody: Record<string, unknown> = {
      input: message,
      session_id: sessionId,
      ...(session.config.model ? { model: session.config.model } : {}),
      ...(session.config.instructions ? { instructions: session.config.instructions } : {}),
    };

    const createResponse = await this.fetchFn(`${this.rootUrl}/v1/runs`, {
      method: 'POST',
      headers: {
        ...this.buildHeaders(true),
        'X-Hermes-Session-Key': sessionId,
      },
      body: JSON.stringify(requestBody),
      signal: abortController.signal,
    });

    if (!createResponse.ok) {
      this.activeAbortControllers.delete(sessionId);
      throw this.mapHttpError(createResponse.status, 'Failed to create Hermes run');
    }

    const runPayload = (await createResponse.json()) as { run_id?: string; status?: string };
    const runId = runPayload.run_id;
    if (!runId) {
      this.activeAbortControllers.delete(sessionId);
      throw new AdapterError(
        'Hermes /v1/runs response missing run_id',
        this.id,
        'INVALID_RESPONSE',
        true
      );
    }

    session.activeRunId = runId;
    return this.streamRun(sessionId, runId, abortController);
  }

  async resolveApproval(
    approvalId: string,
    decision: AdapterApprovalDecision,
    _reason?: string
  ): Promise<void> {
    const pending = this.pendingApprovals.get(approvalId);
    const runId = pending?.runId;
    if (!runId) {
      throw new AdapterError(
        `No active Hermes run found for approval "${approvalId}"`,
        this.id,
        'APPROVAL_NOT_FOUND',
        true
      );
    }

    // Security: always map internal decision to 'once' or 'deny' (never escalate to 'always' remotely)
    const choice = decision === 'approve' ? 'once' : 'deny';
    const response = await this.fetchFn(`${this.rootUrl}/v1/runs/${runId}/approval`, {
      method: 'POST',
      headers: this.buildHeaders(true),
      body: JSON.stringify({
        request_id: approvalId,
        choice,
      }),
    });

    if (!response.ok) {
      throw this.mapHttpError(response.status, 'Failed to resolve Hermes approval');
    }

    this.pendingApprovals.delete(approvalId);
  }

  async cancelTurn(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    const runId = session?.activeRunId;
    if (runId) {
      await this.fetchFn(`${this.rootUrl}/v1/runs/${runId}/stop`, {
        method: 'POST',
        headers: this.buildHeaders(true),
      }).catch(err => {
        this.logger?.warn({
          action: 'hermes_stop_failed',
          agentId: this.id,
          sessionId,
          payload: { runId, error: err instanceof Error ? err.message : 'Unknown error' },
        });
      });
    }

    const controller = this.activeAbortControllers.get(sessionId);
    controller?.abort();
    this.activeAbortControllers.delete(sessionId);
  }

  onEvent(handler: (event: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  private async *streamRun(
    sessionId: string,
    runId: string,
    abortController: AbortController
  ): AsyncGenerator<TypedAgentEvent> {
    let sawTerminal = false;
    let accumulatedText = '';

    const emit = (event: TypedAgentEvent): TypedAgentEvent => {
      this.notifyListeners(event);
      return event;
    };

    try {
      this.setStatus('thinking');
      yield emit({
        type: 'status_change',
        payload: { status: 'thinking', previous: 'idle' },
        source: this.id,
        timestamp: Date.now(),
      });

      const sseStream = streamHermesSSE({
        url: `${this.rootUrl}/v1/runs/${runId}/events`,
        apiKey: this.apiKey,
        headers: TraceContext.injectHeaders({}),
        signal: abortController.signal,
        fetchFn: this.fetchFn,
      });

      for await (const env of sseStream) {
        const mapped = this.mapHermesEvent(sessionId, runId, env, accumulatedText);
        if (env.event === 'message.delta' && typeof env.delta === 'string') {
          accumulatedText += env.delta;
        }
        for (const ev of mapped) {
          if (ev.type === 'turn_complete') {
            sawTerminal = true;
          }
          yield emit(ev);
        }
      }

      if (!sawTerminal && abortController.signal.aborted) {
        this.setStatus('idle');
        yield emit({
          type: 'turn_complete',
          payload: { status: 'cancelled' },
          source: this.id,
          timestamp: Date.now(),
        });
      }
    } catch (error) {
      if (abortController.signal.aborted) {
        this.setStatus('idle');
        yield emit({
          type: 'turn_complete',
          payload: { status: 'cancelled' },
          source: this.id,
          timestamp: Date.now(),
        });
        return;
      }

      const mappedErr =
        error instanceof HermesHttpError
          ? this.mapHttpError(error.status, error.message)
          : new AdapterError(
              error instanceof Error ? error.message : 'Hermes SSE stream error',
              this.id,
              'STREAM_ERROR',
              true
            );

      this.setStatus('error');
      yield emit({
        type: 'error',
        payload: {
          message: mappedErr.message,
          code: mappedErr.code,
          recoverable: mappedErr.recoverable,
        },
        source: this.id,
        timestamp: Date.now(),
      });
      this.setStatus('idle');
      yield emit({
        type: 'turn_complete',
        payload: { status: 'failed' },
        source: this.id,
        timestamp: Date.now(),
      });
    } finally {
      this.activeAbortControllers.delete(sessionId);
      const session = this.sessions.get(sessionId);
      if (session && session.activeRunId === runId) {
        session.activeRunId = undefined;
      }
    }
  }

  private mapHermesEvent(
    sessionId: string,
    runId: string,
    env: HermesSSEEnvelope,
    accumulatedText: string
  ): TypedAgentEvent[] {
    const ts = typeof env.timestamp === 'number' ? env.timestamp * 1000 : Date.now();
    const source = this.id;

    switch (env.event) {
      case 'message.delta': {
        const text = typeof env.delta === 'string' ? env.delta : '';
        if (!text) return [];
        return [
          {
            type: 'message_delta',
            payload: { text, alreadyStreamed: false },
            source,
            timestamp: ts,
          },
        ];
      }

      case 'message.interim': {
        const text = typeof env.text === 'string' ? env.text : '';
        if (!text) return [];
        return [
          {
            type: 'message_delta',
            payload: { text, alreadyStreamed: Boolean(env.already_streamed) },
            source,
            timestamp: ts,
          },
        ];
      }

      case 'reasoning.available': {
        this.setStatus('thinking');
        return [
          {
            type: 'status_change',
            payload: { status: 'thinking', previous: this.status },
            source,
            timestamp: ts,
          },
        ];
      }

      case 'tool.started': {
        const tool = typeof env.tool === 'string' ? env.tool : 'unknown_tool';
        const preview = typeof env.preview === 'string' ? env.preview : '';
        const toolCallId =
          typeof env.tool_call_id === 'string' ? env.tool_call_id : `${runId}-${tool}-${ts}`;
        const nextStatus: AgentStatus =
          tool.includes('web') || tool.includes('search') ? 'researching' : 'working';
        const prev = this.status;
        this.setStatus(nextStatus);
        return [
          {
            type: 'status_change',
            payload: { status: nextStatus, previous: prev },
            source,
            timestamp: ts,
          },
          { type: 'tool_start', payload: { tool, preview, toolCallId }, source, timestamp: ts },
        ];
      }

      case 'tool.completed': {
        const tool = typeof env.tool === 'string' ? env.tool : 'unknown_tool';
        const duration = typeof env.duration === 'number' ? env.duration : 0;
        const preview = typeof env.preview === 'string' ? env.preview : '';
        const isError = Boolean(env.error);
        const toolCallId =
          typeof env.tool_call_id === 'string' ? env.tool_call_id : `${runId}-${tool}`;

        const events: TypedAgentEvent[] = [];
        if (isError) {
          events.push({
            type: 'tool_error',
            payload: { tool, error: preview || 'Tool execution failed', toolCallId },
            source,
            timestamp: ts,
          });
        }
        events.push({
          type: 'tool_complete',
          payload: { tool, duration, preview, error: isError, toolCallId },
          source,
          timestamp: ts,
        });
        this.setStatus('thinking');
        return events;
      }

      case 'subagent.start': {
        const prev = this.status;
        this.setStatus('working');
        return [
          {
            type: 'status_change',
            payload: { status: 'working', previous: prev },
            source,
            timestamp: ts,
          },
        ];
      }

      case 'subagent.complete': {
        const prev = this.status;
        this.setStatus('thinking');
        return [
          {
            type: 'status_change',
            payload: { status: 'thinking', previous: prev },
            source,
            timestamp: ts,
          },
        ];
      }

      case 'approval.request': {
        const approvalId =
          typeof env.request_id === 'string'
            ? env.request_id
            : typeof env.approval_id === 'string'
              ? env.approval_id
              : `${runId}-approval`;
        const tool = typeof env.tool === 'string' ? env.tool : 'hermes_tool';
        const preview =
          typeof env.description === 'string'
            ? env.description
            : typeof env.command === 'string'
              ? env.command
              : 'Hermes tool approval requested';
        const toolCallId = typeof env.tool_call_id === 'string' ? env.tool_call_id : approvalId;

        this.pendingApprovals.set(approvalId, { approvalId, runId, sessionId, tool });
        const prev = this.status;
        this.setStatus('waiting_approval');
        return [
          {
            type: 'status_change',
            payload: { status: 'waiting_approval', previous: prev },
            source,
            timestamp: ts,
          },
          {
            type: 'approval_request',
            payload: { approvalId, tool, preview, toolCallId },
            source,
            timestamp: ts,
          },
        ];
      }

      case 'approval.responded': {
        const reqId = typeof env.request_id === 'string' ? env.request_id : undefined;
        if (reqId) {
          this.pendingApprovals.delete(reqId);
        }
        const prev = this.status;
        this.setStatus('working');
        return [
          {
            type: 'status_change',
            payload: { status: 'working', previous: prev },
            source,
            timestamp: ts,
          },
        ];
      }

      case 'run.completed': {
        const output =
          typeof env.output === 'string' && env.output.length > 0 ? env.output : accumulatedText;
        const usage = mapUsage(env.usage);
        this.setStatus('idle');
        const events: TypedAgentEvent[] = [];
        if (output) {
          events.push({
            type: 'message_complete',
            payload: { text: output, usage },
            source,
            timestamp: ts,
          });
        }
        events.push({
          type: 'turn_complete',
          payload: { status: 'completed', usage },
          source,
          timestamp: ts,
        });
        return events;
      }

      case 'run.failed': {
        const errorMessage = typeof env.error === 'string' ? env.error : 'Hermes run failed';
        this.setStatus('idle');
        return [
          {
            type: 'error',
            payload: { message: errorMessage, code: 'RUN_FAILED', recoverable: true },
            source,
            timestamp: ts,
          },
          { type: 'turn_complete', payload: { status: 'failed' }, source, timestamp: ts },
        ];
      }

      case 'run.cancelled':
      case 'run.interrupted': {
        this.setStatus('idle');
        return [{ type: 'turn_complete', payload: { status: 'cancelled' }, source, timestamp: ts }];
      }

      default:
        return [];
    }
  }

  private async refreshCapabilities(): Promise<void> {
    try {
      const response = await this.fetchFn(`${this.rootUrl}/v1/capabilities`, {
        method: 'GET',
        headers: this.buildHeaders(false),
      });
      if (response.status === 401 || response.status === 403) {
        throw this.mapHttpError(response.status, 'Hermes authentication failed');
      }
      if (!response.ok) {
        return;
      }
      const data = (await response.json()) as {
        version?: string;
        features?: Record<string, unknown>;
      };
      if (typeof data.version === 'string') {
        this.serverVersion = data.version;
      }
      const features = data.features;
      if (features && typeof features === 'object') {
        this._capabilities = {
          ...this._capabilities,
          streaming: Boolean(features.run_events_sse ?? true),
          tools: Boolean(features.tool_progress_events ?? true),
          approvals: Boolean(features.run_approval_response ?? true),
          cancellation: Boolean(features.run_stop ?? true),
          reasoning: Boolean(features.reasoning_streaming ?? true),
          sessionPersistence: Boolean(features.session_resources ?? true),
        };
      }
    } catch (error) {
      if (error instanceof AdapterError && error.code === 'AUTH_ERROR') {
        this.setStatus('error');
        throw error;
      }
      // Non-fatal for non-auth errors: keep default capabilities if /v1/capabilities is unavailable
    }
  }

  private buildHeaders(includeJsonContentType: boolean): Record<string, string> {
    const headers: Record<string, string> = {
      ...TraceContext.injectHeaders({}),
    };
    if (includeJsonContentType) {
      headers['Content-Type'] = 'application/json';
    }
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    return headers;
  }

  private mapHttpError(status: number, prefix: string): AdapterError {
    if (status === 401 || status === 403) {
      return new AdapterError(
        `${prefix}: unauthorized (HTTP ${status})`,
        this.id,
        'AUTH_ERROR',
        false
      );
    }
    if (status === 409) {
      return new AdapterError(`${prefix}: conflict (HTTP 409)`, this.id, 'CONFLICT', true);
    }
    return new AdapterError(`${prefix}: HTTP ${status}`, this.id, `HTTP_${status}`, status >= 500);
  }

  private setStatus(next: AgentStatus): void {
    const previous = this.status;
    if (previous === next) return;
    this.status = next;
    this.notifyListeners({
      type: 'status_change',
      payload: { status: next, previous },
      source: this.id,
      timestamp: Date.now(),
    });
  }

  private notifyListeners(event: TypedAgentEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}

/**
 * Turns a fetch failure into a diagnosis the user can act on: "fetch failed" alone does not
 * say whether Hermes is off, unreachable or slow.
 */
export function describeHermesNetworkError(error: unknown, rootUrl: string): string {
  const err = error as { name?: string; message?: string; cause?: { code?: string } } | null;
  const code = err?.cause?.code ?? '';
  if (err?.name === 'AbortError' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'ETIMEDOUT') {
    return `Serviço Hermes inacessível: ${rootUrl} não respondeu em 5 s`;
  }
  if (code === 'ECONNREFUSED') {
    return `Serviço Hermes desligado: nada escutando em ${rootUrl} (inicie o gateway do Hermes com o API server ativo)`;
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return `Serviço Hermes inacessível: endereço ${rootUrl} não encontrado`;
  }
  const msg = err?.message ?? 'erro desconhecido';
  return `Serviço Hermes inacessível em ${rootUrl}: ${code ? `${code} ` : ''}${msg}`;
}
