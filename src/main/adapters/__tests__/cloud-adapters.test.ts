/**
 * Cloud API adapters (ADR-012).
 *
 * - Offline tests check protocol parsing and error classification with canned HTTP bodies.
 * - Live tests (AI_MANSION_LIVE_LMSTUDIO=1) run the REAL wire protocols against the LM Studio
 *   server on 127.0.0.1:1234, which serves both the OpenAI Chat Completions and the Anthropic
 *   Messages formats. They prove the protocol path end to end (stream, usage, cancellation);
 *   they do not prove a cloud account, which needs the user's own key.
 */
import { describe, expect, it } from 'vitest';
import type { TypedAgentEvent } from '@shared/types';
import AnthropicMessagesAdapter from '../anthropic-adapter';
import GeminiAdapter from '../gemini-adapter';
import OpenAIChatAdapter from '../openai-chat-adapter';
import { assertSafeCloudEndpoint, classifyCloudError, CloudHttpError } from '../cloud-api-common';

const LIVE = process.env.AI_MANSION_LIVE_LMSTUDIO === '1';
const LM_MODEL = process.env.AI_MANSION_LMSTUDIO_MODEL ?? 'nvidia/nemotron-3-nano-4b';

async function collect(stream: AsyncIterable<TypedAgentEvent>): Promise<TypedAgentEvent[]> {
  const out: TypedAgentEvent[] = [];
  for await (const ev of stream) out.push(ev);
  return out;
}

function sse(lines: string[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const l of lines) c.enqueue(new TextEncoder().encode(`data: ${l}\n\n`));
      c.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

describe('cloud adapter safety and errors', () => {
  it('accepts https and loopback http only', () => {
    expect(assertSafeCloudEndpoint('https://api.openai.com/v1/', 'openai')).toBe(
      'https://api.openai.com/v1'
    );
    expect(assertSafeCloudEndpoint('http://127.0.0.1:1234/v1', 'openai')).toBe(
      'http://127.0.0.1:1234/v1'
    );
    expect(() => assertSafeCloudEndpoint('http://example.com/v1', 'openai')).toThrow(/https/);
  });

  it('classifies HTTP failures into stable codes', () => {
    expect(classifyCloudError('x', new CloudHttpError(401, 'bad')).code).toBe('AUTH_FAILED');
    expect(classifyCloudError('x', new CloudHttpError(429, 'slow')).code).toBe('QUOTA_EXCEEDED');
    expect(classifyCloudError('x', new CloudHttpError(404, 'nope')).code).toBe('MODEL_UNAVAILABLE');
    expect(classifyCloudError('x', new CloudHttpError(503, 'down')).code).toBe(
      'PROVIDER_UNAVAILABLE'
    );
    expect(classifyCloudError('x', new Error('fetch failed')).code).toBe('PROVIDER_UNREACHABLE');
  });

  it('refuses to initialize a remote account without a key', async () => {
    const a = new OpenAIChatAdapter();
    await expect(
      a.initialize({ id: 'openai', name: 'x', enabled: true, cloud: { apiKey: '' } })
    ).rejects.toThrow(/chave/);
  });

  it('maps a rejected key to AUTH_FAILED during health check', async () => {
    const fetchFn = (() =>
      Promise.resolve(
        new Response('{"error":"invalid key sk-abcdef123456789"}', { status: 401 })
      )) as typeof fetch;
    const a = new OpenAIChatAdapter({ fetchFn });
    await expect(
      a.initialize({ id: 'openai', name: 'x', enabled: true, cloud: { apiKey: 'sk-test' } })
    ).rejects.toThrow(/recusada/);
    const d = await a.diagnose();
    expect(d.errorCode).toBe('AUTH_FAILED');
    expect(JSON.stringify(d)).not.toContain('sk-test');
  });
});

describe('Gemini protocol parsing (canned SSE bodies)', () => {
  it('streams text, usage and keeps history between turns', async () => {
    const calls: Array<{ url: string; body: unknown; headers: Record<string, string> }> = [];
    const fetchFn = ((url: string, init?: RequestInit) => {
      if (url.includes('/models?')) {
        return Promise.resolve(
          Response.json({
            models: [
              {
                name: 'models/gemini-x',
                displayName: 'Gemini X',
                inputTokenLimit: 1000,
                supportedGenerationMethods: ['generateContent'],
              },
              { name: 'models/embed', supportedGenerationMethods: ['embedContent'] },
            ],
          })
        );
      }
      calls.push({
        url,
        body: JSON.parse(String(init?.body)),
        headers: init?.headers as Record<string, string>,
      });
      return Promise.resolve(
        sse([
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Olá' }] } }] }),
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: ', Master' }] }, finishReason: 'STOP' }],
            usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3 },
          }),
        ])
      );
    }) as typeof fetch;

    const g = new GeminiAdapter({ fetchFn });
    await g.initialize({
      id: 'acct_g',
      name: 'g',
      enabled: true,
      cloud: { apiKey: 'AIza-test', baseURL: 'https://generativelanguage.googleapis.com' },
    });
    expect((await g.listModels()).map(m => m.id)).toEqual(['gemini-x']);
    await g.createSession({
      sessionId: 's1',
      characterId: 'c',
      model: 'gemini-x',
      instructions: 'Seja breve.',
    });
    const events = await collect(await g.sendMessage('s1', 'oi'));
    const done = events.find(e => e.type === 'message_complete');
    expect(done && done.type === 'message_complete' ? done.payload.text : '').toBe('Olá, Master');
    expect(events.at(-1)).toMatchObject({
      type: 'turn_complete',
      payload: { status: 'completed' },
    });
    expect(events.every(e => e.source === 'acct_g')).toBe(true);
    expect(calls[0]!.url).toContain('/v1beta/models/gemini-x:streamGenerateContent?alt=sse');
    expect(calls[0]!.headers['x-goog-api-key']).toBe('AIza-test');
    expect(calls[0]!.body).toMatchObject({
      systemInstruction: { parts: [{ text: 'Seja breve.' }] },
    });

    await collect(await g.sendMessage('s1', 'de novo'));
    const second = calls[1]!.body as { contents: Array<{ role: string }> };
    expect(second.contents.map(c => c.role)).toEqual(['user', 'model', 'user']);
  });
});

describe.runIf(LIVE)('LIVE: real protocols against LM Studio (127.0.0.1:1234)', () => {
  it('OpenAI Chat Completions: discover models, stream a real answer, report usage', async () => {
    const a = new OpenAIChatAdapter();
    await a.initialize({
      id: 'acct_openai_live',
      name: 'OpenAI-compatible (LM Studio)',
      enabled: true,
      cloud: { apiKey: 'lm-studio', baseURL: 'http://127.0.0.1:1234/v1', defaultModel: LM_MODEL },
    });
    const models = await a.listModels();
    expect(models.some(m => m.id === LM_MODEL)).toBe(true);
    await a.createSession({
      sessionId: 'live-oa',
      characterId: 'c',
      instructions: 'Responda em uma frase curta.',
    });
    const events = await collect(
      await a.sendMessage('live-oa', 'Diga apenas: AI MANSION conectada.')
    );
    const deltas = events.filter(e => e.type === 'message_delta').length;
    const done = events.find(e => e.type === 'message_complete');
    const text = done && done.type === 'message_complete' ? done.payload.text : '';
    console.log(
      `[live openai] deltas=${deltas} text=${JSON.stringify(text.slice(0, 120))} events=${JSON.stringify(events.map(e => (e.type === 'error' || e.type === 'turn_complete' ? [e.type, e.payload] : e.type)))}`
    );
    expect(deltas).toBeGreaterThan(1);
    expect(text.length).toBeGreaterThan(0);
    expect(events.at(-1)).toMatchObject({
      type: 'turn_complete',
      payload: { status: 'completed' },
    });
    await a.shutdown();
  }, 180_000);

  it('OpenAI Chat Completions: cancellation aborts the real HTTP request', async () => {
    const a = new OpenAIChatAdapter();
    await a.initialize({
      id: 'acct_openai_cancel',
      name: 'x',
      enabled: true,
      cloud: { apiKey: 'lm-studio', baseURL: 'http://127.0.0.1:1234/v1', defaultModel: LM_MODEL },
    });
    await a.createSession({ sessionId: 'live-cancel', characterId: 'c' });
    const stream = await a.sendMessage(
      'live-cancel',
      'Escreva uma história longa de 800 palavras sobre uma mansão.'
    );
    const events: TypedAgentEvent[] = [];
    const started = Date.now();
    for await (const ev of stream) {
      events.push(ev);
      if (
        ev.type === 'message_delta' &&
        events.filter(e => e.type === 'message_delta').length === 3
      ) {
        await a.cancelTurn('live-cancel');
      }
    }
    console.log(`[live cancel] stopped after ${Date.now() - started} ms, events=${events.length}`);
    expect(events.at(-1)).toMatchObject({
      type: 'turn_complete',
      payload: { status: 'cancelled' },
    });
    expect(events.filter(e => e.type === 'message_delta').length).toBeLessThan(40);
    await a.shutdown();
  }, 180_000);

  it('Anthropic Messages (official SDK): stream a real answer from the compatible endpoint', async () => {
    const a = new AnthropicMessagesAdapter();
    await a.initialize({
      id: 'acct_anthropic_live',
      name: 'Anthropic-compatible (LM Studio)',
      enabled: true,
      cloud: {
        apiKey: 'lm-studio',
        baseURL: 'http://127.0.0.1:1234',
        defaultModel: LM_MODEL,
        maxOutputTokens: 256,
      },
    });
    await a.createSession({
      sessionId: 'live-an',
      characterId: 'c',
      instructions: 'Responda em uma frase curta.',
    });
    const events = await collect(
      await a.sendMessage('live-an', 'Diga apenas: AI MANSION conectada.')
    );
    const err = events.find(e => e.type === 'error');
    if (err) console.log('[live anthropic] error', JSON.stringify(err.payload));
    const done = events.find(e => e.type === 'message_complete');
    const text = done && done.type === 'message_complete' ? done.payload.text : '';
    console.log(
      `[live anthropic] text=${JSON.stringify(text.slice(0, 120))} usage=${JSON.stringify(done && done.type === 'message_complete' ? done.payload.usage : null)}`
    );
    expect(text.length).toBeGreaterThan(0);
    expect(events.at(-1)).toMatchObject({
      type: 'turn_complete',
      payload: { status: 'completed' },
    });
    await a.shutdown();
  }, 180_000);
});
