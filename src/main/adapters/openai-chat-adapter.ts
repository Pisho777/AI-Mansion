/**
 * OpenAI Chat Completions Adapter — AI MANSION (ADR-012)
 *
 * Protocol: `POST {base}/chat/completions` with `stream: true` (SSE, `data: [DONE]`),
 * `GET {base}/models`, `Authorization: Bearer <key>`.
 * Used for OpenAI (api.openai.com/v1) and NVIDIA NIM (integrate.api.nvidia.com/v1), which
 * documents the same OpenAI-compatible route. One class, two catalog defaults.
 */

import type { AdapterModelInfo } from '@shared/types/agent-adapter';
import type { StructuredLogger } from '../observability/structured-logger';
import {
  BaseCloudChatAdapter,
  CloudHttpError,
  sanitizeProviderMessage,
  type CloudStreamPiece,
  type CloudTurnRequest,
} from './cloud-api-common';
import { parseSSEStream, type FetchLike } from './hermes-sse';

interface ChatChunk {
  choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: { message?: string };
}

export class OpenAIChatAdapter extends BaseCloudChatAdapter {
  readonly name: string = 'OpenAI API';
  readonly providerKind: 'openai' | 'nvidia' = 'openai';
  protected readonly defaultBaseURL: string = 'https://api.openai.com/v1';
  protected readonly fallbackModel: string = 'gpt-5';

  constructor(options: { fetchFn?: FetchLike; logger?: StructuredLogger } = {}) {
    super('openai', options);
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) h.Authorization = `Bearer ${this.apiKey}`;
    return h;
  }

  protected async fetchModels(signal: AbortSignal): Promise<AdapterModelInfo[]> {
    const res = await this.fetchFn(`${this.baseURL}/models`, { headers: this.headers(), signal });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new CloudHttpError(res.status, sanitizeProviderMessage(body || res.statusText));
    }
    const json = (await res.json()) as { data?: Array<{ id?: string; owned_by?: string }> };
    return (json.data ?? [])
      .filter((m): m is { id: string } => typeof m.id === 'string' && m.id.length > 0)
      .map(m => ({ id: m.id, name: m.id }));
  }

  protected async *streamTurn(req: CloudTurnRequest): AsyncGenerator<CloudStreamPiece> {
    const messages = [
      ...(req.system ? [{ role: 'system', content: req.system }] : []),
      ...req.messages,
    ];
    const res = await this.fetchFn(`${this.baseURL}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        model: req.model,
        messages,
        stream: true,
        stream_options: { include_usage: true },
        ...(this.maxOutputTokens ? { max_completion_tokens: this.maxOutputTokens } : {}),
      }),
      signal: req.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new CloudHttpError(res.status, sanitizeProviderMessage(body || res.statusText));
    }
    if (!res.body) throw new CloudHttpError(502, 'Resposta sem corpo de streaming');

    for await (const frame of parseSSEStream(res.body, req.signal)) {
      const data = frame.data.trim();
      if (!data) continue;
      if (data === '[DONE]') break;
      let chunk: ChatChunk;
      try {
        chunk = JSON.parse(data) as ChatChunk;
      } catch {
        continue;
      }
      if (chunk.error?.message) {
        throw new CloudHttpError(500, sanitizeProviderMessage(chunk.error.message));
      }
      if (chunk.usage) {
        yield {
          kind: 'usage',
          usage: {
            promptTokens: chunk.usage.prompt_tokens ?? 0,
            completionTokens: chunk.usage.completion_tokens ?? 0,
          },
        };
      }
      const delta = chunk.choices?.[0]?.delta?.content;
      if (typeof delta === 'string' && delta.length > 0) yield { kind: 'delta', text: delta };
      if (chunk.choices?.[0]?.finish_reason === 'content_filter') {
        yield { kind: 'refusal', reason: 'content_filter' };
      }
    }
  }
}

/** NVIDIA NIM hosted API: same Chat Completions protocol, different endpoint and catalog. */
export class NvidiaNimAdapter extends OpenAIChatAdapter {
  override readonly name: string = 'NVIDIA NIM API';
  override readonly providerKind = 'nvidia' as const;
  protected override readonly defaultBaseURL: string = 'https://integrate.api.nvidia.com/v1';
  protected override readonly fallbackModel: string = 'nvidia/llama-3.3-nemotron-super-49b-v1';

  constructor(options: { fetchFn?: FetchLike; logger?: StructuredLogger } = {}) {
    super(options);
    this.id = 'nvidia';
  }
}

export default OpenAIChatAdapter;
