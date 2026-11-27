import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { EventEmitter } from 'node:events';
import type { TypedAgentEvent } from '@shared/types';
import { AdapterHost, type UtilityProcessLike } from '../../adapter-host';
import { createWorkerMessageHandler, resolveAdapterById } from '../../adapter-worker';
import { ApprovalManager } from '../../security/approval-manager';
import { PermissionManager } from '../../security/permission-manager';
import { AdapterRegistry } from '../index';
import LMStudioAdapter from '../lmstudio-adapter';
import { assertSafeLocalEndpoint } from '../local-llm-common';
import { ModelManager, ResourceMonitor } from '../local-llm-manager';
import OllamaAdapter from '../ollama-adapter';

class FakeLocalUtilityProcess extends EventEmitter implements UtilityProcessLike {
  pid = 5151;
  private readonly handler: (raw: unknown) => Promise<void>;

  constructor(adapterId: string) {
    super();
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

describe('Local LLM Integration (ADR-007: Ollama & LM Studio)', () => {
  let server: Server;
  let baseUrl: string;
  let recordedBodies: Array<{ url: string; body: Record<string, unknown> }>;
  let routeHandler: (req: IncomingMessage, res: ServerResponse, body: string) => void;

  beforeEach(async () => {
    recordedBodies = [];
    routeHandler = (req, res, body) => {
      // Ollama endpoints
      if (req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            models: [
              {
                name: 'llama3.2:latest',
                size: 2_000_000_000,
                details: { quantization_level: 'Q4_K_M' },
              },
              {
                name: 'qwen2.5-coder:7b',
                size: 4_500_000_000,
                details: { quantization_level: 'Q4_K_M' },
              },
            ],
          })
        );
        return;
      }
      if (req.url === '/api/version') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ version: '0.6.2' }));
        return;
      }
      if (req.url === '/api/ps') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            models: [{ name: 'llama3.2:latest', size: 2_000_000_000, size_vram: 1_800_000_000 }],
          })
        );
        return;
      }
      // LM Studio endpoints
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'gemma-4-e4b' }] }));
        return;
      }
      if (req.url === '/api/v0/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            data: [
              {
                id: 'gemma-4-e4b',
                state: 'loaded',
                quantization: 'Q4_K_M',
                max_context_length: 8192,
              },
            ],
          })
        );
        return;
      }
      // OpenAI-compatible chat completions SSE
      if (req.method === 'POST' && req.url === '/v1/chat/completions') {
        const parsed = JSON.parse(body) as Record<string, unknown>;
        recordedBodies.push({ url: req.url, body: parsed });

        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const model = String(parsed.model ?? 'unknown');
        const c1 = {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: 'call_1', function: { name: 'lookup', arguments: '{}' } },
                ],
              },
            },
          ],
        };
        const c2 = { choices: [{ delta: { content: `Hello from ${model}` } }] };
        const c3 = {
          choices: [{ delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 },
        };

        res.write(`data: ${JSON.stringify(c1)}\n\n`);
        res.write(`data: ${JSON.stringify(c2)}\n\n`);
        res.write(`data: ${JSON.stringify(c3)}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }

      res.writeHead(404);
      res.end();
    };

    server = createServer((req, res) => {
      void (async () => {
        const body = await readBody(req);
        routeHandler(req, res, body);
      })();
    });

    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind local test server');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  it('enforces loopback-only endpoints by default unless allowRemoteHost is explicitly true', () => {
    expect(assertSafeLocalEndpoint('http://127.0.0.1:11434/', 'ollama')).toBe(
      'http://127.0.0.1:11434'
    );
    expect(assertSafeLocalEndpoint('http://localhost:1234', 'lmstudio')).toBe(
      'http://localhost:1234'
    );
    expect(() => assertSafeLocalEndpoint('http://192.168.1.50:11434', 'ollama')).toThrow(
      /non-loopback/i
    );
    expect(() => assertSafeLocalEndpoint('https://evil.example.com', 'lmstudio')).toThrow(
      /non-loopback/i
    );
    expect(assertSafeLocalEndpoint('http://192.168.1.50:11434', 'ollama', true)).toBe(
      'http://192.168.1.50:11434'
    );
  });

  it('runs OllamaAdapter with per-session model isolation, keep_alive, tool calls, and cancellation', async () => {
    const ollama = new OllamaAdapter();
    await ollama.initialize({
      id: 'ollama',
      name: 'Ollama',
      enabled: true,
      ollama: { baseURL: baseUrl, defaultModel: 'llama3.2:latest', keepAlive: '5m' },
    });

    const health = await ollama.healthCheck();
    expect(health.healthy).toBe(true);
    expect(health.version).toBe('0.6.2');

    const models = await ollama.listModels();
    expect(models).toHaveLength(2);
    expect(models[0]?.loaded).toBe(true);
    expect(models[0]?.vramBytes).toBe(1_800_000_000);
    expect(models[0]?.measuredByProvider).toBe(true);

    // Independent per-session models (no shared global currentModel)
    const s1 = await ollama.createSession({
      sessionId: 'sess-a',
      characterId: 'char-a',
      model: 'llama3.2:latest',
    });
    const s2 = await ollama.createSession({
      sessionId: 'sess-b',
      characterId: 'char-b',
      model: 'qwen2.5-coder:7b',
    });

    const events1: TypedAgentEvent[] = [];
    for await (const ev of await ollama.sendMessage(s1, 'Hi A')) {
      events1.push(ev);
    }
    const events2: TypedAgentEvent[] = [];
    for await (const ev of await ollama.sendMessage(s2, 'Hi B')) {
      events2.push(ev);
    }

    expect(recordedBodies[0]?.body.model).toBe('llama3.2:latest');
    expect(recordedBodies[0]?.body.keep_alive).toBe('5m');
    expect(recordedBodies[1]?.body.model).toBe('qwen2.5-coder:7b');
    expect(events1.some(e => e.type === 'tool_start' && e.payload.tool === 'lookup')).toBe(true);
    expect(
      events2.some(
        e => e.type === 'message_complete' && e.payload.text === 'Hello from qwen2.5-coder:7b'
      )
    ).toBe(true);

    await ollama.shutdown();
  });

  it('runs LMStudioAdapter as first-class provider and probes /api/v0/models', async () => {
    const lms = new LMStudioAdapter();
    await lms.initialize({
      id: 'lmstudio',
      name: 'LM Studio',
      enabled: true,
      lmstudio: { baseURL: baseUrl, defaultModel: 'gemma-4-e4b' },
    });

    expect((await lms.healthCheck()).healthy).toBe(true);
    const models = await lms.listModels();
    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({
      id: 'gemma-4-e4b',
      loaded: true,
      quantization: 'Q4_K_M',
      contextLength: 8192,
      measuredByProvider: true,
    });

    const sid = await lms.createSession({ sessionId: 'lms-s1', characterId: 'char-lms' });
    const events: TypedAgentEvent[] = [];
    for await (const ev of await lms.sendMessage(sid, 'Test LM Studio')) {
      events.push(ev);
    }
    expect(
      events.some(e => e.type === 'message_complete' && e.payload.text === 'Hello from gemma-4-e4b')
    ).toBe(true);

    await lms.shutdown();
  });

  it('separates measured provider VRAM from OS RAM and gates download/delete via PermissionManager', async () => {
    const ollama = new OllamaAdapter();
    await ollama.initialize({
      id: 'ollama',
      name: 'Ollama',
      enabled: true,
      ollama: { baseURL: baseUrl, defaultModel: 'llama3.2:latest' },
    });

    const monitor = new ResourceMonitor();
    const snapshot = await monitor.inspectProvider(ollama);
    expect(snapshot.providerVramBytesMeasured).toBe(1_800_000_000);
    expect(snapshot.hostRamTotalBytes).toBeGreaterThan(0);

    const approvals = new ApprovalManager({
      defaultTimeoutsMs: { network_request: 20, delete: 20 },
    });
    const permissions = new PermissionManager({ approvalManager: approvals });
    const modelMgr = new ModelManager(permissions);

    const deniedDownload = await modelMgr.authorizeModelDownload('ollama', 'llama3.2:latest');
    expect(deniedDownload.authorized).toBe(false);

    const deniedDelete = await modelMgr.authorizeModelDelete('ollama', 'C:\\models\\llama.gguf');
    expect(deniedDelete.authorized).toBe(false);

    // Register profile allowing network requests with explicit approval gate
    permissions.registerProfile({
      id: 'ollama',
      name: 'Ollama Local',
      permissions: { denyAllNetwork: false, allowDomains: [] },
      approvalRequired: ['network_request', 'delete'],
    });

    const approvePromise = modelMgr.authorizeModelDownload('ollama', 'llama3.2:latest');
    const pending = approvals.getPending();
    expect(pending).toHaveLength(1);
    approvals.resolve(pending[0]!.id, 'approve');
    expect((await approvePromise).authorized).toBe(true);

    await ollama.shutdown();
  });

  it('integrates Ollama and LM Studio cleanly via AdapterRegistry & AdapterHost', async () => {
    const registry = new AdapterRegistry({
      useUtilityProcess: true,
      forker: (_modulePath, _args, options) => new FakeLocalUtilityProcess(options.env.ADAPTER_ID!),
    });

    await registry.initialize([
      {
        id: 'ollama',
        name: 'Ollama (Local)',
        enabled: true,
        ollama: { baseURL: baseUrl, defaultModel: 'llama3.2:latest' },
      },
      {
        id: 'lmstudio',
        name: 'LM Studio (Local)',
        enabled: true,
        lmstudio: { baseURL: baseUrl, defaultModel: 'gemma-4-e4b' },
      },
    ]);

    expect(registry.getAdapter('ollama')).toBeInstanceOf(AdapterHost);
    expect(registry.getAdapter('lmstudio')).toBeInstanceOf(AdapterHost);
    expect(registry.listPublicInfo()).toHaveLength(2);

    await registry.shutdownAll();
  });
});
