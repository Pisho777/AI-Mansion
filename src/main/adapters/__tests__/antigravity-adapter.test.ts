/**
 * Google Antigravity Adapter Tests — AI MANSION
 * Covers binary lookup security, mock ACP stdio streaming/approvals/cancellation/unauth,
 * AdapterHost worker isolation, AND live authenticated Antigravity CLI execution when available.
 */

import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createInterface } from 'node:readline';
import { describe, expect, it } from 'vitest';
import type { TypedAgentEvent } from '@shared/types';
import { AdapterHost, type UtilityProcessLike } from '../../adapter-host';
import { createWorkerMessageHandler } from '../../adapter-worker';
import AntigravityAdapter from '../antigravity-adapter';
import {
  parseAgyModelsTextOutput,
  resolveAntigravityExecutable,
  type AntigravityProcessStreams,
} from '../antigravity-protocol';

class FakeAcpProcess extends EventEmitter implements AntigravityProcessStreams {
  pid = 4242;
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  killed = false;

  private readonly handleLine: (line: string) => void;

  constructor(onRpc: (msg: Record<string, unknown>, proc: FakeAcpProcess) => void) {
    super();
    this.handleLine = line => {
      const trimmed = line.trim();
      if (!trimmed) return;
      onRpc(JSON.parse(trimmed) as Record<string, unknown>, this);
    };
    const rl = createInterface({ input: this.stdin });
    rl.on('line', this.handleLine);
  }

  sendJson(payload: Record<string, unknown>): void {
    this.stdout.write(`${JSON.stringify(payload)}\n`);
  }

  kill(): boolean {
    this.killed = true;
    this.emit('exit', 0, null);
    return true;
  }
}

class FakeAcpUtilityProcess extends EventEmitter implements UtilityProcessLike {
  pid = 4343;
  capturedEnv: Record<string, string>;
  private readonly handler: (raw: unknown) => Promise<void>;

  constructor(adapter: AntigravityAdapter, env: Record<string, string>) {
    super();
    this.capturedEnv = env;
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

function hasInstalledLiveAgy(): boolean {
  try {
    resolveAntigravityExecutable();
    return true;
  } catch {
    return false;
  }
}

describe('Google Antigravity ACP Adapter', () => {
  it('validates explicit binary path against shell injection and missing files, and parses agy models', () => {
    expect(() => resolveAntigravityExecutable('C:\\bad;cmd.exe', 'antigravity')).toThrow(
      /shell metacharacters/i
    );
    expect(() => resolveAntigravityExecutable('Z:\\nonexistent\\agy.exe', 'antigravity')).toThrow(
      /not found/i
    );

    const parsed = parseAgyModelsTextOutput(
      'Model ID               Name\ngemini-4-neon-high     Gemini 4 Neon High\nclaude-opus-5-5-high   Claude Opus 5.5\n'
    );
    expect(parsed.map(m => m.id)).toEqual(['gemini-4-neon-high', 'claude-opus-5-5-high']);
  });

  it('streams chunks, tool calls, HITL permission approval, and usage over ACP stdio', async () => {
    let activeProc: FakeAcpProcess | null = null;
    const adapter = new AntigravityAdapter({
      cliRunner: async () => ({ stdout: '1.5.27\n', stderr: '', exitCode: 0 }),
      spawner: () => {
        activeProc = new FakeAcpProcess((msg, proc) => {
          const method = msg.method as string | undefined;
          const id = msg.id as number | string | undefined;

          if (method === 'initialize' && id !== undefined) {
            proc.sendJson({
              jsonrpc: '2.0',
              id,
              result: {
                protocolVersion: 1,
                agentCapabilities: { loadSession: true },
                agentInfo: { name: 'Antigravity ACP Server', version: '1.5.27' },
              },
            });
            return;
          }

          if (method === 'session/new' && id !== undefined) {
            proc.sendJson({
              jsonrpc: '2.0',
              id,
              result: {
                sessionId: 'acp_sess_1',
                models: {
                  currentModelId: 'gemini-4-neon-high',
                  availableModels: [
                    { modelId: 'gemini-4-neon-high', name: 'Gemini 4 Neon High' },
                    { modelId: 'gemini-4-carbon-high', name: 'Gemini 4 Carbon High' },
                  ],
                },
                _meta: { antigravity: { tier: { id: 'g1-pro-tier', name: 'Google AI Pro' } } },
              },
            });
            return;
          }

          if (method === 'session/prompt' && id !== undefined) {
            proc.sendJson({
              jsonrpc: '2.0',
              method: 'session/update',
              params: {
                sessionId: 'acp_sess_1',
                update: {
                  sessionUpdate: 'agent_thought_chunk',
                  content: { type: 'text', text: '...' },
                },
              },
            });
            proc.sendJson({
              jsonrpc: '2.0',
              method: 'session/update',
              params: {
                sessionId: 'acp_sess_1',
                update: {
                  sessionUpdate: 'tool_call',
                  toolCallId: 'tc_1',
                  kind: 'read_file',
                  title: 'Lendo README.md',
                },
              },
            });
            // Request HITL approval mid-turn
            proc.sendJson({
              jsonrpc: '2.0',
              id: 901,
              method: 'session/request_permission',
              params: {
                sessionId: 'acp_sess_1',
                toolCall: { toolCallId: 'tc_1', kind: 'write_file', title: 'Gravar relatório' },
                options: [
                  { optionId: 'allow_once', kind: 'allow_once' },
                  { optionId: 'reject_once', kind: 'reject_once' },
                ],
              },
            });
            // Wait briefly for approval response (simplified: trigger completion on approval response)
            activeProc!.setMaxListeners(20);
            const checkApproval = (rawLine: string): void => {
              const parsed = JSON.parse(rawLine) as Record<string, unknown>;
              if (parsed.id === 901 && parsed.result) {
                proc.sendJson({
                  jsonrpc: '2.0',
                  method: 'session/update',
                  params: {
                    sessionId: 'acp_sess_1',
                    update: {
                      sessionUpdate: 'tool_call_update',
                      toolCallId: 'tc_1',
                      status: 'completed',
                      title: 'Gravado',
                    },
                  },
                });
                proc.sendJson({
                  jsonrpc: '2.0',
                  method: 'session/update',
                  params: {
                    sessionId: 'acp_sess_1',
                    update: {
                      sessionUpdate: 'agent_message_chunk',
                      content: { type: 'text', text: 'Relatório criado.' },
                    },
                  },
                });
                proc.sendJson({
                  jsonrpc: '2.0',
                  id,
                  result: {
                    stopReason: 'end_turn',
                    usage: { inputTokens: 120, outputTokens: 35, totalTokens: 155 },
                  },
                });
              }
            };
            const rl2 = createInterface({ input: proc.stdin });
            rl2.on('line', checkApproval);
          }
        });
        return activeProc;
      },
    });

    await adapter.initialize({
      id: 'antigravity-custom',
      name: 'Antigravity',
      enabled: true,
      providerKind: 'antigravity',
      antigravity: {
        binaryPath: process.execPath, // existsSync passes cleanly in test without hardcoding OS binaries
      },
    });

    const diag = await adapter.diagnose();
    expect(diag.installed).toBe(true);
    expect(diag.authenticated).toBe(true);
    expect(diag.authStatus).toBe('authenticated');
    expect(diag.version).toBe('1.5.27');

    const models = await adapter.listModels();
    expect(models.length).toBe(2);

    const sessionId = await adapter.createSession({
      sessionId: 'mansion-agy-1',
      characterId: 'hermes',
    });

    const events: TypedAgentEvent[] = [];
    for await (const ev of await adapter.sendMessage(sessionId, 'Crie o relatório')) {
      events.push(ev);
      if (ev.type === 'approval_request') {
        await adapter.resolveApproval(ev.payload.approvalId, 'approve');
      }
    }

    expect(events.some(e => e.type === 'tool_start')).toBe(true);
    expect(events.some(e => e.type === 'approval_request')).toBe(true);
    expect(events.some(e => e.type === 'tool_complete')).toBe(true);
    const complete = events.find(e => e.type === 'message_complete');
    expect(complete?.type).toBe('message_complete');
    if (complete?.type === 'message_complete') {
      expect(complete.payload.text).toBe('Relatório criado.');
      expect(complete.payload.usage?.totalTokens).toBe(155);
    }

    await adapter.shutdown();
  });

  it('reports honest AUTH_ERROR when Antigravity ACP returns JSON-RPC -32000', async () => {
    const adapter = new AntigravityAdapter({
      cliRunner: async () => ({ stdout: '1.5.27\n', stderr: '', exitCode: 0 }),
      spawner: () =>
        new FakeAcpProcess((msg, proc) => {
          if (msg.method === 'initialize') {
            proc.sendJson({
              jsonrpc: '2.0',
              id: msg.id,
              result: { protocolVersion: 1, agentInfo: { version: '1.5.27' } },
            });
            return;
          }
          if (msg.method === 'session/new') {
            proc.sendJson({
              jsonrpc: '2.0',
              id: msg.id,
              error: { code: -32000, message: 'Authentication required' },
            });
          }
        }),
    });

    await expect(
      adapter.initialize({
        id: 'antigravity',
        name: 'Antigravity',
        enabled: true,
        antigravity: { binaryPath: process.execPath },
      })
    ).rejects.toThrow(/Authentication/i);

    const diag = await adapter.diagnose();
    expect(diag.installed).toBe(true);
    expect(diag.authenticated).toBe(false);
    expect(diag.authStatus).toBe('unauthenticated');
    expect(diag.errorCode).toBe('AUTH_ERROR');
    await adapter.shutdown();
  });

  it('forwards diagnose and listModels cleanly through AdapterHost and supports cancellation', async () => {
    let activePromptId: string | number | null = null;
    const inner = new AntigravityAdapter({
      cliRunner: async () => ({ stdout: '1.5.27\n', stderr: '', exitCode: 0 }),
      spawner: () =>
        new FakeAcpProcess((msg, proc) => {
          if (msg.method === 'initialize') {
            proc.sendJson({
              jsonrpc: '2.0',
              id: msg.id,
              result: { protocolVersion: 1, agentInfo: { version: '1.5.27' } },
            });
          } else if (msg.method === 'session/new') {
            proc.sendJson({
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                sessionId: 'acp_cancel_1',
                models: { availableModels: [{ modelId: 'gemini-4-neon-high', name: 'Neon High' }] },
              },
            });
          } else if (msg.method === 'session/prompt') {
            activePromptId = msg.id as number;
          } else if (msg.method === 'session/cancel' && activePromptId !== null) {
            proc.sendJson({
              jsonrpc: '2.0',
              id: activePromptId,
              result: { stopReason: 'cancelled' },
            });
          }
        }),
    });

    const host = new AdapterHost({
      adapterId: 'antigravity-worker',
      providerKind: 'antigravity',
      name: 'Antigravity Worker',
      capabilities: inner.capabilities,
      forker: (_p, _a, opts) => new FakeAcpUtilityProcess(inner, opts.env),
    });

    await host.initialize({
      id: 'antigravity-worker',
      name: 'Antigravity Worker',
      enabled: true,
      providerKind: 'antigravity',
      antigravity: { binaryPath: process.execPath },
    });

    const diag = await host.diagnose();
    expect(diag.installed).toBe(true);
    expect(diag.authenticated).toBe(true);
    expect((await host.listModels()).length).toBe(1);

    const sid = await host.createSession({
      sessionId: 'host-agy-s1',
      characterId: 'hermes',
    });

    const stream = await host.sendMessage(sid, 'Long task');
    await host.cancelTurn(sid);
    const events: TypedAgentEvent[] = [];
    for await (const ev of stream) {
      events.push(ev);
    }
    expect(events.some(e => e.type === 'turn_complete' && e.payload.status === 'cancelled')).toBe(
      true
    );

    await host.shutdown();
  });

  // Spends the account's quota and leaves a conversation in its history: only on request.
  it.runIf(process.env.AI_MANSION_LIVE_NATIVE?.includes('antigravity') && hasInstalledLiveAgy())(
    'executes a real end-to-end turn with live authenticated Google Antigravity CLI',
    async () => {
      const adapter = new AntigravityAdapter();
      await adapter.initialize({
        id: 'antigravity',
        name: 'Google Antigravity CLI (Live)',
        enabled: true,
        antigravity: {
          mode: 'plan',
          thoughtLevel: 'low',
          requestTimeoutMs: 60_000,
        },
      });

      const health = await adapter.healthCheck();
      expect(health.healthy).toBe(true);
      expect(health.diagnostics?.installed).toBe(true);
      expect(health.diagnostics?.authenticated).toBe(true);

      const models = await adapter.listModels();
      expect(models.length).toBeGreaterThan(0);

      const sessionId = await adapter.createSession({
        sessionId: 'live-agy-test-session',
        characterId: 'hermes',
        model: models[0]?.id,
      });

      const events: TypedAgentEvent[] = [];
      for await (const ev of await adapter.sendMessage(
        sessionId,
        'Reply with exactly: MANSION_AGY_LIVE_OK'
      )) {
        events.push(ev);
      }

      const finalMsg = events.find(e => e.type === 'message_complete');
      expect(finalMsg?.type).toBe('message_complete');
      if (finalMsg?.type === 'message_complete') {
        expect(finalMsg.payload.text).toContain('MANSION_AGY_LIVE_OK');
        expect(finalMsg.payload.usage?.totalTokens).toBeGreaterThan(0);
      }

      await adapter.shutdown();
    },
    90_000
  );
});
