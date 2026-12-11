/**
 * Local LLM Common Utilities — AI MANSION (ADR-007)
 * Shared loopback endpoint enforcement, OpenAI-compatible SSE streaming,
 * and per-session state management for Ollama and LM Studio.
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
import { AdapterError } from '@shared/utils';
import type { StructuredLogger } from '../observability/structured-logger';
import { parseSSEStream, type FetchLike } from './hermes-sse';

export interface LocalModelInfo {
  id: string;
  name: string;
  provider: 'ollama' | 'lmstudio';
  sizeBytes?: number;
  vramBytes?: number;
  quantization?: string;
  contextLength?: number;
  loaded?: boolean;
  measuredByProvider: boolean;
}

export interface LocalChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LocalSessionState {
  config: SessionConfig;
  model: string;
  history: LocalChatMessage[];
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/**
 * Enforces ADR-007 §7.1: local LLM endpoints must use loopback by default
 * unless allowRemoteHost is explicitly enabled in configuration.
 */
export function assertSafeLocalEndpoint(
  rawUrl: string,
  adapterId: string,
  allowRemoteHost = false
): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AdapterError(`Invalid endpoint URL: ${rawUrl}`, adapterId, 'INVALID_URL', false);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AdapterError(
      `Unsupported URL protocol "${parsed.protocol}"`,
      adapterId,
      'INVALID_URL',
      false
    );
  }

  if (!allowRemoteHost && !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new AdapterError(
      `Refusing non-loopback endpoint "${parsed.hostname}" without explicit allowRemoteHost`,
      adapterId,
      'UNSAFE_ENDPOINT',
      false
    );
  }

  return parsed.toString().replace(/\/+$/, '');
}

export interface OpenAICompatChatRequest {
  adapterId: string;
  endpointUrl: string;
  model: string;
  messages: LocalChatMessage[];
  stream: boolean;
  timeoutMs: number;
  extraBody?: Record<string, unknown>;
  signal: AbortSignal;
  fetchFn: FetchLike;
  onStatusChange: (status: AgentStatus) => void;
  onEvent: (event: TypedAgentEvent) => void;
}

interface OpenAIChunkPayload {
  choices?: Array<{
    delta?: {
      content?: string;
      reasoning_content?: string;
      tool_calls?: Array<{
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
    message?: {
      content?: string;
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

/**
 * Streams an OpenAI-compatible `/v1/chat/completions` endpoint and normalizes
 * tokens, tool calls, usage, errors, and cancellations to `TypedAgentEvent`.
 */
export async function* streamOpenAICompatChat(
  req: OpenAICompatChatRequest
): AsyncGenerator<{ event: TypedAgentEvent; assistantText: string }> {
  const emit = (event: TypedAgentEvent): TypedAgentEvent => {
    req.onEvent(event);
    return event;
  };

  req.onStatusChange('thinking');
  yield {
    event: emit({
      type: 'status_change',
      payload: { status: 'thinking', previous: 'idle' },
      source: req.adapterId,
      timestamp: Date.now(),
    }),
    assistantText: '',
  };

  const timeoutController = new AbortController();
  const onAbort = () => timeoutController.abort();
  req.signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => timeoutController.abort(), req.timeoutMs);

  let accumulated = '';
  let usage: TokenUsage | undefined;
  const seenToolCalls = new Map<number, { id: string; name: string }>();

  try {
    const response = await req.fetchFn(req.endpointUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: req.model,
        messages: req.messages,
        stream: req.stream,
        ...(req.stream ? { stream_options: { include_usage: true } } : {}),
        ...req.extraBody,
      }),
      signal: timeoutController.signal,
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new AdapterError(
        `Local LLM HTTP ${response.status}: ${errText || response.statusText}`,
        req.adapterId,
        `HTTP_${response.status}`,
        response.status >= 500
      );
    }

    if (!req.stream) {
      const json = (await response.json()) as OpenAIChunkPayload;
      accumulated = json.choices?.[0]?.message?.content ?? '';
      usage = mapOpenAIUsage(json.usage);
    } else {
      if (!response.body) {
        throw new AdapterError(
          'Response body missing for SSE stream',
          req.adapterId,
          'STREAM_ERROR',
          true
        );
      }

      for await (const frame of parseSSEStream(response.body, timeoutController.signal)) {
        if (!frame.data) continue;
        if (frame.data.trim() === '[DONE]') break;

        let chunk: OpenAIChunkPayload;
        try {
          chunk = JSON.parse(frame.data) as OpenAIChunkPayload;
        } catch {
          continue;
        }

        if (chunk.usage) {
          usage = mapOpenAIUsage(chunk.usage);
        }

        const choice = chunk.choices?.[0];
        if (!choice) continue;

        const toolCalls = choice.delta?.tool_calls;
        if (Array.isArray(toolCalls)) {
          for (const tc of toolCalls) {
            const idx = tc.index ?? 0;
            if (tc.function?.name && !seenToolCalls.has(idx)) {
              const callId = tc.id ?? `${req.adapterId}-tc-${idx}`;
              seenToolCalls.set(idx, { id: callId, name: tc.function.name });
              req.onStatusChange('working');
              yield {
                event: emit({
                  type: 'tool_start',
                  payload: {
                    tool: tc.function.name,
                    preview: tc.function.arguments ?? '',
                    toolCallId: callId,
                  },
                  source: req.adapterId,
                  timestamp: Date.now(),
                }),
                assistantText: accumulated,
              };
            }
          }
        }

        const deltaText = choice.delta?.content;
        if (typeof deltaText === 'string' && deltaText.length > 0) {
          accumulated += deltaText;
          yield {
            event: emit({
              type: 'message_delta',
              payload: { text: deltaText, alreadyStreamed: false },
              source: req.adapterId,
              timestamp: Date.now(),
            }),
            assistantText: accumulated,
          };
        }
      }
    }

    // parseSSEStream ends quietly when its signal aborts: never report that as a completed answer.
    if (req.signal.aborted) {
      throw new Error('aborted');
    }
    if (timeoutController.signal.aborted) {
      throw new AdapterError(
        `Local LLM request timed out after ${req.timeoutMs} ms`,
        req.adapterId,
        'TIMEOUT',
        true
      );
    }

    for (const tc of seenToolCalls.values()) {
      yield {
        event: emit({
          type: 'tool_complete',
          payload: { tool: tc.name, duration: 0, preview: 'Tool call emitted', toolCallId: tc.id },
          source: req.adapterId,
          timestamp: Date.now(),
        }),
        assistantText: accumulated,
      };
    }

    yield {
      event: emit({
        type: 'message_complete',
        payload: { text: accumulated, usage },
        source: req.adapterId,
        timestamp: Date.now(),
      }),
      assistantText: accumulated,
    };

    req.onStatusChange('idle');
    yield {
      event: emit({
        type: 'turn_complete',
        payload: { status: 'completed', usage },
        source: req.adapterId,
        timestamp: Date.now(),
      }),
      assistantText: accumulated,
    };
  } catch (error) {
    if (req.signal.aborted) {
      req.onStatusChange('idle');
      yield {
        event: emit({
          type: 'turn_complete',
          payload: { status: 'cancelled' },
          source: req.adapterId,
          timestamp: Date.now(),
        }),
        assistantText: accumulated,
      };
      return;
    }

    const msg = error instanceof Error ? error.message : 'Local LLM request failed';
    req.onStatusChange('error');
    yield {
      event: emit({
        type: 'error',
        payload: {
          message: msg,
          code: error instanceof AdapterError ? error.code : 'LOCAL_LLM_ERROR',
          recoverable: true,
        },
        source: req.adapterId,
        timestamp: Date.now(),
      }),
      assistantText: accumulated,
    };
    req.onStatusChange('idle');
    yield {
      event: emit({
        type: 'turn_complete',
        payload: { status: 'failed' },
        source: req.adapterId,
        timestamp: Date.now(),
      }),
      assistantText: accumulated,
    };
  } finally {
    clearTimeout(timer);
    req.signal.removeEventListener('abort', onAbort);
  }
}

function mapOpenAIUsage(raw?: OpenAIChunkPayload['usage']): TokenUsage | undefined {
  if (!raw) return undefined;
  const promptTokens = raw.prompt_tokens ?? 0;
  const completionTokens = raw.completion_tokens ?? 0;
  const totalTokens = raw.total_tokens ?? promptTokens + completionTokens;
  return { promptTokens, completionTokens, totalTokens };
}

/** Shared base behavior for local OpenAI-compatible adapters (per-session model isolation). */
export abstract class BaseLocalLLMAdapter implements AgentAdapter {
  abstract readonly id: string;
  abstract readonly name: string;

  protected _capabilities: AgentCapabilities = {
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

  protected readonly fetchFn: FetchLike;
  protected readonly logger?: StructuredLogger;
  protected baseUrl = '';
  protected defaultModel = '';
  protected requestTimeoutMs = 120_000;
  protected status: AgentStatus = 'offline';
  protected readonly sessions = new Map<string, LocalSessionState>();
  protected readonly activeAbortControllers = new Map<string, AbortController>();
  private readonly listeners = new Set<(event: TypedAgentEvent) => void>();

  constructor(options: { fetchFn?: FetchLike; logger?: StructuredLogger } = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.logger = options.logger;
  }

  get capabilities(): AgentCapabilities {
    return { ...this._capabilities };
  }

  getStatus(): AgentStatus {
    return this.status;
  }

  abstract initialize(config: AdapterConfig): Promise<void>;
  abstract healthCheck(): Promise<HealthCheckResult>;
  abstract listModels(): Promise<LocalModelInfo[]>;

  async shutdown(): Promise<void> {
    await Promise.resolve();
    for (const c of this.activeAbortControllers.values()) {
      c.abort();
    }
    this.activeAbortControllers.clear();
    this.sessions.clear();
    this.setStatus('offline');
  }

  async createSession(config: SessionConfig): Promise<string> {
    await Promise.resolve();
    if (this.status === 'offline') {
      throw new AdapterError(`${this.name} is not initialized`, this.id, 'NOT_INITIALIZED', false);
    }

    const model = config.model ?? this.defaultModel;
    const prior = Array.isArray(config.metadata?.priorHistory)
      ? (config.metadata.priorHistory as Array<{ role?: unknown; content?: unknown }>)
          .filter(
            m => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'
          )
          .slice(-40)
          .map(m => ({ role: m.role as 'user' | 'assistant', content: m.content as string }))
      : [];
    const history: LocalChatMessage[] = [
      ...(config.instructions ? [{ role: 'system' as const, content: config.instructions }] : []),
      ...prior,
    ];

    this.sessions.set(config.sessionId, { config, model, history });
    return config.sessionId;
  }

  async sendMessage(
    sessionId: string,
    message: string,
    options?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    await Promise.resolve();
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new AdapterError(`Session not found: ${sessionId}`, this.id, 'SESSION_NOT_FOUND', true);
    }

    const abortController = new AbortController();
    this.activeAbortControllers.set(sessionId, abortController);
    session.history.push({ role: 'user', content: message });

    return this.runChatTurn(sessionId, session, abortController, options);
  }

  async resolveApproval(): Promise<void> {
    await Promise.resolve();
  }

  async cancelTurn(sessionId: string): Promise<void> {
    await Promise.resolve();
    const c = this.activeAbortControllers.get(sessionId);
    c?.abort();
    this.activeAbortControllers.delete(sessionId);
  }

  onEvent(handler: (event: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  protected getExtraRequestBody(): Record<string, unknown> {
    return {};
  }

  private async *runChatTurn(
    sessionId: string,
    session: LocalSessionState,
    abortController: AbortController,
    options?: MessageOptions
  ): AsyncGenerator<TypedAgentEvent> {
    let finalAssistantText = '';
    try {
      const stream = streamOpenAICompatChat({
        adapterId: this.id,
        endpointUrl: `${this.baseUrl}/v1/chat/completions`,
        model: session.model,
        messages: [...session.history],
        stream: options?.stream ?? true,
        timeoutMs: this.requestTimeoutMs,
        extraBody: this.getExtraRequestBody(),
        signal: abortController.signal,
        fetchFn: this.fetchFn,
        onStatusChange: s => this.setStatus(s),
        onEvent: ev => this.notifyListeners(ev),
      });

      for await (const item of stream) {
        if (item.assistantText) {
          finalAssistantText = item.assistantText;
        }
        yield item.event;
      }

      if (finalAssistantText) {
        session.history.push({ role: 'assistant', content: finalAssistantText });
      }
    } finally {
      this.activeAbortControllers.delete(sessionId);
    }
  }

  protected setStatus(next: AgentStatus): void {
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

  protected notifyListeners(event: TypedAgentEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
