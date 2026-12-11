/**
 * Anthropic Messages Adapter — AI MANSION (ADR-012)
 *
 * Uses the official Anthropic TypeScript SDK (`@anthropic-ai/sdk`): streaming Messages API,
 * Models API for discovery. The key is the account's API key (from DPAPI via AdapterConfig).
 * This is the *API* integration; Claude Code (CLI login) stays in `claude-code-adapter.ts`.
 */

import Anthropic from '@anthropic-ai/sdk';
import type { AdapterModelInfo } from '@shared/types/agent-adapter';
import type { StructuredLogger } from '../observability/structured-logger';
import {
  BaseCloudChatAdapter,
  CloudHttpError,
  sanitizeProviderMessage,
  type CloudStreamPiece,
  type CloudTurnRequest,
} from './cloud-api-common';
import type { FetchLike } from './hermes-sse';

/** Default streaming output cap (the SDK needs streaming for large values). */
const DEFAULT_MAX_TOKENS = 64_000;

export class AnthropicMessagesAdapter extends BaseCloudChatAdapter {
  readonly name = 'Anthropic API';
  readonly providerKind = 'anthropic' as const;
  protected readonly defaultBaseURL = 'https://api.anthropic.com';
  protected readonly fallbackModel = 'claude-opus-5-5';
  private client: Anthropic | null = null;

  constructor(options: { fetchFn?: FetchLike; logger?: StructuredLogger } = {}) {
    super('anthropic', options);
  }

  /** The SDK appends /v1 itself; accept a pasted ".../v1" base too. */
  protected override normalizeBaseURL(url: string): string {
    return url.replace(/\/v1$/i, '');
  }

  private getClient(): Anthropic {
    if (!this.client) {
      this.client = new Anthropic({
        apiKey: this.apiKey || 'not-required-on-loopback',
        baseURL: this.baseURL,
        timeout: this.requestTimeoutMs,
        maxRetries: 1,
        fetch: this.fetchFn,
      });
    }
    return this.client;
  }

  protected async fetchModels(signal: AbortSignal): Promise<AdapterModelInfo[]> {
    try {
      const out: AdapterModelInfo[] = [];
      for await (const m of this.getClient().models.list({ limit: 100 }, { signal })) {
        out.push({
          id: m.id,
          name: m.display_name || m.id,
          contextWindow: (m as { max_input_tokens?: number }).max_input_tokens,
        });
      }
      return out;
    } catch (error) {
      throw toCloudError(error);
    }
  }

  protected async *streamTurn(req: CloudTurnRequest): AsyncGenerator<CloudStreamPiece> {
    let stream;
    try {
      stream = this.getClient().messages.stream(
        {
          model: req.model,
          max_tokens: this.maxOutputTokens ?? DEFAULT_MAX_TOKENS,
          ...(req.system ? { system: req.system } : {}),
          messages: req.messages.map(m => ({ role: m.role, content: m.content })),
        },
        { signal: req.signal }
      );
      for await (const event of stream) {
        if (event.type === 'message_start') {
          yield { kind: 'usage', usage: { promptTokens: event.message.usage.input_tokens } };
        } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          yield { kind: 'delta', text: event.delta.text };
        } else if (event.type === 'message_delta') {
          yield { kind: 'usage', usage: { completionTokens: event.usage.output_tokens } };
          if (event.delta.stop_reason === 'refusal') {
            yield { kind: 'refusal', reason: 'stop_reason=refusal' };
          }
        }
      }
    } catch (error) {
      if (req.signal.aborted) throw error;
      throw toCloudError(error);
    }
  }
}

function toCloudError(error: unknown): Error {
  if (error instanceof Anthropic.APIError && typeof error.status === 'number') {
    return new CloudHttpError(error.status, sanitizeProviderMessage(error.message));
  }
  return error instanceof Error ? error : new Error(String(error));
}

export default AnthropicMessagesAdapter;
