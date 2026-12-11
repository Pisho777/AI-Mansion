import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { EventEmitter } from 'node:events';
import type { TypedAgentEvent } from '@shared/types';
import { AdapterHost, type UtilityProcessLike } from '../../adapter-host';
import { createWorkerMessageHandler, resolveAdapterById } from '../../adapter-worker';
import { StructuredLogger } from '../../observability/structured-logger';
import { AdapterRegistry } from '../index';
import HermesAdapter, { describeHermesNetworkError } from '../hermes-adapter';
import { parseSSEStream } from '../hermes-sse';

interface RecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

class FakeHermesUtilityProcess extends EventEmitter implements UtilityProcessLike {
  pid = 4242;
  capturedEnv: Record<string, string>;
  private readonly handler: (raw: unknown) => Promise<void>;

  constructor(adapterId: string, env: Record<string, string>) {
    super();
    this.capturedEnv = env;
    const adapter = resolveAdapterById(adapterId);
    this.handler = createWorkerMessageHandler(adapter, msg => {
      this.emit('message', msg);
    });
  }

  postMessage(message: unknown): void {
    void this.handler(message);
  }

  kill(): boolean {
    return true;
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

describe('HermesAdapter & SSE Parser (Mock HTTP/SSE Server)', () => {
  let server: Server;
  let baseUrl: string;
  let requests: RecordedRequest[];
  let customHandler: (
    req: IncomingMessage,
    res: ServerResponse,
    body: string
  ) => void | Promise<void>;

  const validKey = 'hermes-test-secret-key-123';

  beforeEach(async () => {
    requests = [];
    customHandler = (req, res, body) => {
      // Real Hermes v0.23.4 /health is unauthenticated; /v1/* requires Bearer auth
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', version: '0.23.4' }));
        return;
      }

      if (req.headers.authorization !== `Bearer ${validKey}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }

      if (req.url === '/v1/capabilities') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            version: '0.23.4',
            features: {
              run_events_sse: true,
              tool_progress_events: true,
              run_approval_response: true,
              run_stop: true,
              reasoning_streaming: true,
              session_resources: true,
            },
          })
        );
        return;
      }

      if (req.method === 'POST' && req.url === '/v1/runs') {
        const parsed = JSON.parse(body) as { input?: string; session_id?: string };
        const runId = parsed.input?.includes('[conflict]') ? 'run_conflict' : 'run_test_1';
        if (runId === 'run_conflict') {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Conflict' }));
          return;
        }
        res.writeHead(202, {
          'Content-Type': 'application/json',
          'X-Hermes-Session-Key': parsed.session_id ?? 'sess-1',
        });
        res.end(JSON.stringify({ run_id: runId, status: 'started', replayed: false }));
        return;
      }

      if (req.method === 'GET' && req.url?.startsWith('/v1/runs/run_test_1/events')) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const events = [
          { event: 'run.queued', run_id: 'run_test_1', timestamp: 1000, seq: 0 },
          { event: 'unknown.future_event', run_id: 'run_test_1', timestamp: 1001, seq: 1 },
          {
            event: 'message.interim',
            run_id: 'run_test_1',
            timestamp: 1002,
            seq: 2,
            text: 'Analisando...',
            already_streamed: true,
          },
          {
            event: 'tool.started',
            run_id: 'run_test_1',
            timestamp: 1003,
            seq: 3,
            tool: 'terminal',
            preview: 'ls -la',
            tool_call_id: 'tc-1',
          },
          {
            event: 'tool.completed',
            run_id: 'run_test_1',
            timestamp: 1004,
            seq: 4,
            tool: 'terminal',
            duration: 0.12,
            error: false,
            preview: 'ok',
            tool_call_id: 'tc-1',
          },
          {
            event: 'tool.started',
            run_id: 'run_test_1',
            timestamp: 1005,
            seq: 5,
            tool: 'read_file',
            preview: 'missing.ts',
            tool_call_id: 'tc-2',
          },
          {
            event: 'tool.completed',
            run_id: 'run_test_1',
            timestamp: 1006,
            seq: 6,
            tool: 'read_file',
            duration: 0.05,
            error: true,
            preview: 'ENOENT',
            tool_call_id: 'tc-2',
          },
          {
            event: 'message.delta',
            run_id: 'run_test_1',
            timestamp: 1007,
            seq: 7,
            delta: 'Olá ',
          },
          {
            event: 'message.delta',
            run_id: 'run_test_1',
            timestamp: 1008,
            seq: 8,
            delta: 'Master!',
          },
          {
            event: 'run.completed',
            run_id: 'run_test_1',
            timestamp: 1009,
            seq: 9,
            completed: true,
            output: 'Olá Master!',
            usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
          },
        ];

        res.write(': keepalive\n\n');
        for (const ev of events) {
          res.write(`id: ${ev.seq}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev)}\n\n`);
        }
        res.end();
        return;
      }

      res.writeHead(404);
      res.end();
    };

    server = createServer((req, res) => {
      void (async () => {
        const body = await readBody(req);
        requests.push({
          method: req.method ?? 'GET',
          url: req.url ?? '/',
          headers: req.headers,
          body,
        });
        await customHandler(req, res, body);
      })();
    });

    await new Promise<void>(resolve => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind mock HTTP server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>(resolve => {
      server.close(() => resolve());
    });
  });

  it('parses fragmented SSE chunks, keepalives, and multi-line data accurately', async () => {
    const chunks = [
      ': keepalive\n\nid: 0\neve',
      'nt: message.delta\ndata: {"event":"message.delta",',
      '"delta":"hi"}\n\n',
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const c of chunks) {
          controller.enqueue(new TextEncoder().encode(c));
        }
        controller.close();
      },
    });

    const frames = [];
    for await (const frame of parseSSEStream(stream)) {
      frames.push(frame);
    }

    expect(frames).toHaveLength(1);
    expect(frames[0]).toEqual({
      id: '0',
      event: 'message.delta',
      data: '{"event":"message.delta","delta":"hi"}',
    });
  });

  it('performs handshake, health check, capabilities, HTTP 202 run, SSE mapping, and tool errors', async () => {
    const adapter = new HermesAdapter();
    await adapter.initialize({
      id: 'hermes',
      name: 'Hermes Agent',
      enabled: true,
      hermes: { baseURL: baseUrl, apiKey: validKey },
    });

    const health = await adapter.healthCheck();
    expect(health.healthy).toBe(true);
    expect(health.version).toBe('0.23.4');
    expect(adapter.capabilities.streaming).toBe(true);
    expect(adapter.capabilities.cancellation).toBe(true);

    const sessionId = await adapter.createSession({
      sessionId: 'sess-hermes-1',
      characterId: 'char-hermes',
    });

    const stream = await adapter.sendMessage(sessionId, 'Analise o projeto');
    const events: TypedAgentEvent[] = [];
    for await (const ev of stream) {
      events.push(ev);
    }

    expect(events.some(e => e.type === 'message_delta' && e.payload.alreadyStreamed)).toBe(true);
    expect(events.some(e => e.type === 'message_delta' && e.payload.text === 'Olá ')).toBe(true);
    expect(events.some(e => e.type === 'tool_start' && e.payload.tool === 'terminal')).toBe(true);
    expect(events.some(e => e.type === 'tool_complete' && e.payload.error === false)).toBe(true);
    expect(events.some(e => e.type === 'tool_error' && e.payload.tool === 'read_file')).toBe(true);
    expect(
      events.some(e => e.type === 'message_complete' && e.payload.text === 'Olá Master!')
    ).toBe(true);
    expect(events.some(e => e.type === 'turn_complete' && e.payload.status === 'completed')).toBe(
      true
    );

    const runReq = requests.find(r => r.method === 'POST' && r.url === '/v1/runs');
    expect(runReq?.headers['x-hermes-session-key']).toBe('sess-hermes-1');
    expect(JSON.parse(runReq!.body)).toMatchObject({
      input: 'Analise o projeto',
      session_id: 'sess-hermes-1',
    });

    await adapter.shutdown();
    expect((await adapter.healthCheck()).healthy || adapter.getStatus() === 'offline').toBe(true);
  });

  it('handles approval.request, resolveApproval (once/deny), and cancelTurn (/stop)', async () => {
    let approvalPayload: Record<string, unknown> | null = null;
    let stopCalled = false;

    customHandler = (req, res, body) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }
      if (req.url === '/v1/capabilities') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ features: {} }));
        return;
      }
      if (req.method === 'POST' && req.url === '/v1/runs') {
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ run_id: 'run_app_1', status: 'started', replayed: false }));
        return;
      }
      if (req.method === 'GET' && req.url?.startsWith('/v1/runs/run_app_1/events')) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const reqEv = {
          event: 'approval.request',
          run_id: 'run_app_1',
          timestamp: 2000,
          seq: 0,
          request_id: 'req-99',
          tool: 'terminal',
          description: 'Run npm test',
          choices: ['once', 'session', 'always', 'deny'],
        };
        res.write(`id: 0\nevent: approval.request\ndata: ${JSON.stringify(reqEv)}\n\n`);
        // Keep stream open until stop or approval
        const checkInterval = setInterval(() => {
          if (approvalPayload) {
            const doneEv = {
              event: 'run.completed',
              run_id: 'run_app_1',
              timestamp: 2001,
              seq: 1,
              output: 'Approved and done',
            };
            res.write(`id: 1\nevent: run.completed\ndata: ${JSON.stringify(doneEv)}\n\n`);
            res.end();
            clearInterval(checkInterval);
          } else if (stopCalled) {
            const cancelEv = {
              event: 'run.cancelled',
              run_id: 'run_app_1',
              timestamp: 2001,
              seq: 1,
            };
            res.write(`id: 1\nevent: run.cancelled\ndata: ${JSON.stringify(cancelEv)}\n\n`);
            res.end();
            clearInterval(checkInterval);
          }
        }, 15);
        return;
      }
      if (req.method === 'POST' && req.url === '/v1/runs/run_app_1/approval') {
        approvalPayload = JSON.parse(body) as Record<string, unknown>;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ resolved: 1, choice: approvalPayload.choice }));
        return;
      }
      if (req.method === 'POST' && req.url === '/v1/runs/run_app_1/stop') {
        stopCalled = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'stopping' }));
      }
    };

    const adapter = new HermesAdapter();
    await adapter.initialize({
      id: 'hermes',
      name: 'Hermes Agent',
      enabled: true,
      hermes: { baseURL: baseUrl, apiKey: validKey },
    });
    const sessionId = await adapter.createSession({
      sessionId: 'sess-app',
      characterId: 'char-1',
    });

    const stream = await adapter.sendMessage(sessionId, 'Run tests');
    const events: TypedAgentEvent[] = [];
    for await (const ev of stream) {
      events.push(ev);
      if (ev.type === 'approval_request') {
        await adapter.resolveApproval(ev.payload.approvalId, 'approve');
      }
    }

    expect(approvalPayload).toEqual({ request_id: 'req-99', choice: 'once' });
    expect(events.some(e => e.type === 'turn_complete' && e.payload.status === 'completed')).toBe(
      true
    );

    // Test cancelTurn (/stop)
    approvalPayload = null;
    const cancelStream = await adapter.sendMessage(sessionId, 'Cancel me');
    const cancelEvents: TypedAgentEvent[] = [];
    for await (const ev of cancelStream) {
      cancelEvents.push(ev);
      if (ev.type === 'approval_request') {
        await adapter.cancelTurn(sessionId);
      }
    }
    expect(stopCalled).toBe(true);
    expect(
      cancelEvents.some(e => e.type === 'turn_complete' && e.payload.status === 'cancelled')
    ).toBe(true);
  });

  it('reconnects SSE using Last-Event-ID and deduplicates seq', async () => {
    let eventAttempts = 0;
    customHandler = (req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }
      if (req.url === '/v1/capabilities') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ features: {} }));
        return;
      }
      if (req.method === 'POST' && req.url === '/v1/runs') {
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ run_id: 'run_rec_1', status: 'started' }));
        return;
      }
      if (req.method === 'GET' && req.url?.startsWith('/v1/runs/run_rec_1/events')) {
        eventAttempts++;
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (eventAttempts === 1) {
          const ev0 = {
            event: 'message.delta',
            run_id: 'run_rec_1',
            timestamp: 1,
            seq: 0,
            delta: 'A',
          };
          res.write(`id: 0\nevent: message.delta\ndata: ${JSON.stringify(ev0)}\n\n`);
          res.end(); // Premature drop before terminal event
          return;
        }
        // Reconnect replays seq 0 (should be deduplicated) + sends seq 1 + terminal
        const ev0 = {
          event: 'message.delta',
          run_id: 'run_rec_1',
          timestamp: 1,
          seq: 0,
          delta: 'A',
        };
        const ev1 = {
          event: 'message.delta',
          run_id: 'run_rec_1',
          timestamp: 2,
          seq: 1,
          delta: 'B',
        };
        const done = {
          event: 'run.completed',
          run_id: 'run_rec_1',
          timestamp: 3,
          seq: 2,
          output: 'AB',
        };
        res.write(`id: 0\nevent: message.delta\ndata: ${JSON.stringify(ev0)}\n\n`);
        res.write(`id: 1\nevent: message.delta\ndata: ${JSON.stringify(ev1)}\n\n`);
        res.write(`id: 2\nevent: run.completed\ndata: ${JSON.stringify(done)}\n\n`);
        res.end();
      }
    };

    const adapter = new HermesAdapter();
    await adapter.initialize({
      id: 'hermes',
      name: 'Hermes',
      enabled: true,
      hermes: { baseURL: baseUrl, apiKey: validKey },
    });
    const sessionId = await adapter.createSession({ sessionId: 'sess-rec', characterId: 'c1' });
    const stream = await adapter.sendMessage(sessionId, 'Reconnect');

    const deltas: string[] = [];
    for await (const ev of stream) {
      if (ev.type === 'message_delta') {
        deltas.push(ev.payload.text);
      }
    }

    expect(eventAttempts).toBe(2);
    expect(deltas).toEqual(['A', 'B']); // seq 0 was not duplicated
    const secondEventsReq = requests.filter(r => r.url.includes('/events'))[1]!;
    expect(secondEventsReq.headers['last-event-id']).toBe('0');
    expect(secondEventsReq.url).toContain('last_seq=0');
  });

  it('handles HTTP 401, 409, and 500 without leaking API_SERVER_KEY', async () => {
    const adapter = new HermesAdapter();
    await expect(
      adapter.initialize({
        id: 'hermes',
        name: 'Hermes',
        enabled: true,
        hermes: { baseURL: baseUrl, apiKey: 'wrong-secret-key' },
      })
    ).rejects.toThrow(/401/);

    await adapter.initialize({
      id: 'hermes',
      name: 'Hermes',
      enabled: true,
      hermes: { baseURL: baseUrl, apiKey: validKey },
    });
    const sessionId = await adapter.createSession({ sessionId: 's-err', characterId: 'c1' });

    await expect(adapter.sendMessage(sessionId, 'Trigger [conflict]')).rejects.toThrow(/409/);

    customHandler = (_req, res) => {
      res.writeHead(500);
      res.end('Internal Error');
    };
    await expect(adapter.sendMessage(sessionId, 'Trigger 500')).rejects.toThrow(/500/);
  });

  it('integrates with AdapterHost & AdapterRegistry without exposing secrets in env or public info', async () => {
    const logs: string[] = [];
    const logger = new StructuredLogger({
      component: 'test-hermes-registry',
      sink: line => logs.push(line),
    });

    let capturedWorkerEnv: Record<string, string> = {};
    const registry = new AdapterRegistry({
      logger,
      useUtilityProcess: true,
      forker: (_modulePath, _args, options) => {
        capturedWorkerEnv = options.env;
        return new FakeHermesUtilityProcess('hermes', options.env);
      },
    });

    await registry.initialize([
      {
        id: 'hermes',
        name: 'Hermes Agent',
        enabled: true,
        hermes: { baseURL: baseUrl, apiKey: validKey },
      },
    ]);

    expect(capturedWorkerEnv.API_SERVER_KEY).toBeUndefined();
    const publicInfo = registry.listPublicInfo();
    expect(publicInfo).toHaveLength(1);
    expect(JSON.stringify(publicInfo)).not.toContain(validKey);
    expect(logs.join('\n')).not.toContain(validKey);

    const host = registry.getAdapter('hermes');
    expect(host).toBeInstanceOf(AdapterHost);
    expect((await host!.healthCheck()).healthy).toBe(true);

    const sid = await host!.createSession({ sessionId: 'host-sess-1', characterId: 'char-h' });
    const stream = await host!.sendMessage(sid, 'Via AdapterHost');
    const evs: TypedAgentEvent[] = [];
    for await (const ev of stream) {
      evs.push(ev);
    }
    expect(evs.some(e => e.type === 'message_complete' && e.payload.text === 'Olá Master!')).toBe(
      true
    );

    await registry.shutdownAll();
  });
});

describe('HermesAdapter connection diagnostics', () => {
  it('says the service is off when nothing listens on the port', () => {
    const err = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    expect(describeHermesNetworkError(err, 'http://127.0.0.1:8642')).toMatch(
      /Serviço Hermes desligado: nada escutando em http:\/\/127\.0\.0\.1:8642/
    );
  });

  it('says the service is unreachable on timeout', () => {
    const err = Object.assign(new Error('aborted'), { name: 'AbortError' });
    expect(describeHermesNetworkError(err, 'http://127.0.0.1:8642')).toMatch(/inacessível/);
  });

  it('reports an auth failure instead of "connected" when /health is public but the key is wrong', async () => {
    const fetchFn = ((url: string) =>
      Promise.resolve(
        url.endsWith('/health')
          ? new Response(JSON.stringify({ status: 'ok', version: '0.23.4' }), { status: 200 })
          : new Response('{"error":"unauthorized"}', { status: 401 })
      )) as unknown as typeof fetch;
    const adapter = new HermesAdapter({ fetchFn });
    await expect(
      adapter.initialize({
        id: 'hermes',
        name: 'Hermes',
        enabled: true,
        hermes: { baseURL: 'http://127.0.0.1:8642', apiKey: 'wrong-key-0000000000' },
      })
    ).rejects.toThrow(/recusou a chave de API \(HTTP 401\)/);
    const health = await adapter.healthCheck();
    expect(health.healthy).toBe(false);
    expect(health.version).toBe('0.23.4');
  });
});
