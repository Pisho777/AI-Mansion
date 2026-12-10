/**
 * Google Gemini API Adapter — AI MANSION (ADR-012)
 *
 * Protocol: `POST {base}/models/{model}:streamGenerateContent?alt=sse` (SSE),
 * `GET {base}/models`, header `x-goog-api-key`. Roles are `user` / `model`; the system prompt
 * travels as `systemInstruction`. This is the Gemini *API*; Antigravity (Google login, ACP)
 * stays in `antigravity-adapter.ts` per ADR-008.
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

interface GeminiChunk {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    finishReason?: string;
  }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; code?: number };
}

export class GeminiAdapter extends BaseCloudChatAdapter {
  readonly name = 'Google Gemini API';
  readonly providerKind = 'google' as const;
  protected readonly defaultBaseURL = 'https://generativelanguage.googleapis.com/v1beta';
  protected readonly fallbackModel = 'gemini-2.5-flash';

  constructor(options: { fetchFn?: FetchLike; logger?: StructuredLogger } = {}) {
    super('google', options);
  }

  /** Accepts the bare host (catalog default) or an explicit /v1 or /v1beta base. */
  protected override normalizeBaseURL(url: string): string {
    return /\/v1(beta)?$/i.test(url) ? url : `${url}/v1beta`;
  }

  private headers(): Record<string, string> {
    return { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey };
  }

  protected async fetchModels(signal: AbortSignal): Promise<AdapterModelInfo[]> {
    const res = await this.fetchFn(`${this.baseURL}/models?pageSize=1000`, {
      headers: this.headers(),
      signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new CloudHttpError(res.status, sanitizeProviderMessage(body || res.statusText));
    }
    const json = (await res.json()) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        inputTokenLimit?: number;
        supportedGenerationMethods?: string[];
      }>;
    };
    return (json.models ?? [])
      .filter(m => m.name && (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map(m => ({
        id: m.name!.replace(/^models\//, ''),
        name: m.displayName ?? m.name!,
        contextWindow: m.inputTokenLimit,
      }));
  }

  protected async *streamTurn(req: CloudTurnRequest): AsyncGenerator<CloudStreamPiece> {
    const model = encodeURIComponent(req.model.replace(/^models\//, ''));
    const res = await this.fetchFn(
      `${this.baseURL}/models/${model}:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          contents: req.messages.map(m => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          })),
          ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
          ...(this.maxOutputTokens
            ? { generationConfig: { maxOutputTokens: this.maxOutputTokens } }
            : {}),
        }),
        signal: req.signal,
      }
    );
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new CloudHttpError(res.status, sanitizeProviderMessage(body || res.statusText));
    }
    if (!res.body) throw new CloudHttpError(502, 'Resposta sem corpo de streaming');

    for await (const frame of parseSSEStream(res.body, req.signal)) {
      if (!frame.data.trim()) continue;
      let chunk: GeminiChunk;
      try {
        chunk = JSON.parse(frame.data) as GeminiChunk;
      } catch {
        continue;
      }
      if (chunk.error?.message) {
        throw new CloudHttpError(
          chunk.error.code ?? 500,
          sanitizeProviderMessage(chunk.error.message)
        );
      }
      if (chunk.promptFeedback?.blockReason) {
        yield { kind: 'refusal', reason: chunk.promptFeedback.blockReason };
      }
      for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
        if (part.text && !part.thought) yield { kind: 'delta', text: part.text };
      }
      if (chunk.usageMetadata) {
        yield {
          kind: 'usage',
          usage: {
            promptTokens: chunk.usageMetadata.promptTokenCount ?? 0,
            completionTokens: chunk.usageMetadata.candidatesTokenCount ?? 0,
          },
        };
      }
      const finish = chunk.candidates?.[0]?.finishReason;
      if (finish === 'SAFETY' || finish === 'PROHIBITED_CONTENT') {
        yield { kind: 'refusal', reason: finish };
      }
    }
  }
}

export default GeminiAdapter;
