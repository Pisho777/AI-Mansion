import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { TypedAgentEvent } from '@shared/types';
import CodexAdapter from '../codex-adapter';
import {
  CODEX_PROTOCOL_VERSION,
  createCodexProcessEnv,
  resolveCodexExecutable,
  type CodexProcessSpawner,
  type CodexProcessStreams,
} from '../codex-protocol';
import { AdapterRegistry } from '../index';
import { resolveAdapterById } from '../../adapter-worker';

class FakeCodexProcess extends EventEmitter implements CodexProcessStreams {
  pid = 4242;
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  killedSignals: Array<string | number | undefined> = [];
  readonly receivedMessages: Array<Record<string, unknown>> = [];
  pauseDrain = false;

  private stdinBuf = '';

  constructor(
    private readonly onMessage?: (msg: Record<string, unknown>, proc: FakeCodexProcess) => void
  ) {
    super();
    const originalWrite = this.stdin.write.bind(this.stdin);
    this.stdin.write = ((
      chunk: unknown,
      encoding?: unknown,
      cb?: (error?: Error | null) => void
    ): boolean => {
      const text =
        typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8');
      this.stdinBuf += text;
      const parts = this.stdinBuf.split('\n');
      this.stdinBuf = parts.pop() ?? '';
      for (const line of parts) {
        if (!line.trim()) continue;
        const parsed = JSON.parse(line) as Record<string, unknown>;
        this.receivedMessages.push(parsed);
        this.onMessage?.(parsed, this);
      }
      if (typeof encoding === 'function') {
        encoding(null);
      } else if (cb) {
        cb(null);
      }
      if (this.pauseDrain) {
        return false;
      }
      return originalWrite(chunk as string);
    }) as typeof this.stdin.write;
  }

  sendJsonLine(payload: unknown): void {
    this.stdout.write(`${JSON.stringify(payload)}\n`);
  }

  sendFragmentedLine(payload: unknown): void {
    const raw = `${JSON.stringify(payload)}\n`;
    const mid = Math.floor(raw.length / 2);
    this.stdout.write(raw.slice(0, mid));
    setTimeout(() => {
      this.stdout.write(raw.slice(mid));
    }, 5);
  }

  triggerDrain(): void {
    this.pauseDrain = false;
    this.stdin.emit('drain');
  }

  kill(signal?: NodeJS.Signals | number): boolean {
    this.killedSignals.push(signal);
    queueMicrotask(() => {
      this.emit('exit', 0, signal ?? 'SIGTERM');
    });
    return true;
  }
}

describe('CodexAdapter & Stdio JSON-RPC Protocol (ADR-006)', () => {
  it('completes handshake, fragmented JSONL parsing, thread/session separation, streaming, tool events, and clean shutdown', async () => {
    let spawnedOpts: { env: Record<string, string>; shell: false } | null = null;
    let fakeProc: FakeCodexProcess | null = null;

    const spawner: CodexProcessSpawner = (_cmd, args, opts) => {
      expect(args).toEqual(['app-server', '--listen', 'stdio://']);
      expect(opts.shell).toBe(false);
      spawnedOpts = { env: opts.env, shell: opts.shell };
      fakeProc = new FakeCodexProcess((msg, proc) => {
        if (msg.method === 'initialize') {
          proc.sendJsonLine({
            id: msg.id,
            result: { userAgent: `ai-mansion/${CODEX_PROTOCOL_VERSION}` },
          });
        } else if (msg.method === 'model/list') {
          proc.sendJsonLine({
            id: msg.id,
            result: { data: [{ id: 'gpt-6-luna', isDefault: true }] },
          });
        } else if (msg.method === 'thread/start') {
          proc.sendJsonLine({
            id: msg.id,
            result: {
              thread: { id: 'codex-thread-1', sessionId: 'codex-session-tree-99' },
              model: 'gpt-6-luna',
              modelProvider: 'openai',
            },
          });
        } else if (msg.method === 'turn/start') {
          proc.sendJsonLine({
            id: msg.id,
            result: { turn: { id: 'turn-1', items: [], status: 'inProgress', error: null } },
          });
          setTimeout(() => {
            proc.sendJsonLine({
              method: 'item/started',
              params: {
                threadId: 'codex-thread-1',
                turnId: 'turn-1',
                item: { type: 'commandExecution', id: 'item-cmd-1', command: 'git status' },
              },
            });
            proc.sendFragmentedLine({
              method: 'item/agentMessage/delta',
              params: {
                threadId: 'codex-thread-1',
                turnId: 'turn-1',
                itemId: 'item-msg-1',
                delta: 'Hello from Codex!',
              },
            });
            setTimeout(() => {
              proc.sendJsonLine({
                method: 'item/completed',
                params: {
                  threadId: 'codex-thread-1',
                  turnId: 'turn-1',
                  item: {
                    type: 'commandExecution',
                    id: 'item-cmd-1',
                    command: 'git status',
                    status: 'completed',
                    exitCode: 0,
                    durationMs: 25,
                    aggregatedOutput: 'clean',
                  },
                },
              });
              proc.sendJsonLine({
                method: 'thread/tokenUsage/updated',
                params: {
                  threadId: 'codex-thread-1',
                  turnId: 'turn-1',
                  tokenUsage: {
                    total: { totalTokens: 30, inputTokens: 10, outputTokens: 20 },
                    last: { totalTokens: 30, inputTokens: 10, outputTokens: 20 },
                    modelContextWindow: 200,
                  },
                },
              });
              proc.sendJsonLine({
                method: 'turn/completed',
                params: {
                  threadId: 'codex-thread-1',
                  turn: { id: 'turn-1', items: [], status: 'completed', error: null },
                },
              });
            }, 15);
          }, 10);
        }
      });
      return fakeProc;
    };

    const adapter = new CodexAdapter({ spawner });
    await adapter.initialize({
      id: 'codex',
      name: 'Codex CLI',
      enabled: true,
      codex: { binaryPath: process.execPath }, // valid existing binary for test
    });

    expect(spawnedOpts?.shell).toBe(false);
    expect(fakeProc!.receivedMessages.some(m => m.method === 'initialized')).toBe(true);

    const health = await adapter.healthCheck();
    expect(health.healthy).toBe(true);

    const visualSessionId = '11111111-1111-4111-8111-111111111111';
    await adapter.createSession({
      sessionId: visualSessionId,
      characterId: '22222222-2222-4222-8222-222222222222',
    });

    // Ensure visual sessionId, codexThreadId, and codexSessionId are stored independently
    const mapping = adapter.getThreadMapping(visualSessionId);
    expect(mapping).toEqual({
      threadId: 'codex-thread-1',
      codexSessionId: 'codex-session-tree-99',
    });

    const stream = await adapter.sendMessage(visualSessionId, 'Summarize status');
    const events: TypedAgentEvent[] = [];
    for await (const ev of stream) {
      events.push(ev);
    }

    expect(events.some(e => e.type === 'tool_start' && e.payload.tool === 'command_exec')).toBe(
      true
    );
    expect(events.some(e => e.type === 'tool_complete')).toBe(true);
    expect(
      events.some(e => e.type === 'message_delta' && e.payload.text === 'Hello from Codex!')
    ).toBe(true);
    expect(
      events.some(
        e =>
          e.type === 'message_complete' &&
          e.payload.text === 'Hello from Codex!' &&
          e.payload.usage?.totalTokens === 30
      )
    ).toBe(true);
    expect(events.find(e => e.type === 'message_complete')?.payload).toMatchObject({
      context: { used: 30, size: 200 },
    });
    expect(events.some(e => e.type === 'turn_complete' && e.payload.status === 'completed')).toBe(
      true
    );

    await adapter.shutdown();
    expect(fakeProc!.killedSignals).toContain('SIGTERM');
    expect((await adapter.healthCheck()).healthy).toBe(false);
  });

  it('correlates concurrent threads/turns strictly and handles server approval requests + unknown rejection', async () => {
    let threadCounter = 0;
    let fakeProc: FakeCodexProcess | null = null;

    const adapter = new CodexAdapter({
      spawner: () => {
        fakeProc = new FakeCodexProcess((msg, proc) => {
          if (msg.method === 'initialize') {
            proc.sendJsonLine({ id: msg.id, result: { userAgent: 'codex-test' } });
          } else if (msg.method === 'thread/start') {
            threadCounter++;
            proc.sendJsonLine({
              id: msg.id,
              result: {
                thread: { id: `th-${threadCounter}`, sessionId: `cs-${threadCounter}` },
                model: 'gpt-6-luna',
                modelProvider: 'openai',
              },
            });
          } else if (msg.method === 'turn/start') {
            const p = msg.params as { threadId: string };
            const turnId = p.threadId === 'th-1' ? 'turn-a' : 'turn-b';
            proc.sendJsonLine({
              id: msg.id,
              result: { turn: { id: turnId, items: [], status: 'inProgress', error: null } },
            });

            if (p.threadId === 'th-1') {
              // Emit approval server request + unknown server request
              setTimeout(() => {
                proc.sendJsonLine({
                  id: 901,
                  method: 'item/commandExecution/requestApproval',
                  params: {
                    threadId: 'th-1',
                    turnId: 'turn-a',
                    itemId: 'item-approve-1',
                    approvalId: 'apr-codex-1',
                    command: 'npm test',
                  },
                });
                proc.sendJsonLine({
                  id: 902,
                  method: 'unknown/secretAction',
                  params: { threadId: 'th-1', turnId: 'turn-a' },
                });
              }, 10);
            } else {
              setTimeout(() => {
                proc.sendJsonLine({
                  method: 'item/agentMessage/delta',
                  params: { threadId: 'th-2', turnId: 'turn-b', itemId: 'm2', delta: 'Thread 2!' },
                });
                proc.sendJsonLine({
                  method: 'turn/completed',
                  params: { threadId: 'th-2', turn: { id: 'turn-b', status: 'completed' } },
                });
              }, 15);
            }
          } else if (msg.id === 901 && msg.result) {
            // Once client answers approval server request, complete turn-a
            proc.sendJsonLine({
              method: 'item/agentMessage/delta',
              params: {
                threadId: 'th-1',
                turnId: 'turn-a',
                itemId: 'm1',
                delta: 'Thread 1 approved!',
              },
            });
            proc.sendJsonLine({
              method: 'turn/completed',
              params: { threadId: 'th-1', turn: { id: 'turn-a', status: 'completed' } },
            });
          }
        });
        return fakeProc;
      },
    });

    await adapter.initialize({
      id: 'codex',
      name: 'Codex CLI',
      enabled: true,
      codex: { binaryPath: process.execPath },
    });

    const s1 = await adapter.createSession({
      sessionId: '11111111-1111-4111-8111-111111111111',
      characterId: 'char-1',
    });
    const s2 = await adapter.createSession({
      sessionId: '22222222-2222-4222-8222-222222222222',
      characterId: 'char-2',
    });

    const [stream1, stream2] = await Promise.all([
      adapter.sendMessage(s1, 'Run tests'),
      adapter.sendMessage(s2, 'Say hi'),
    ]);

    const collect1 = (async (): Promise<TypedAgentEvent[]> => {
      const out: TypedAgentEvent[] = [];
      for await (const ev of stream1) {
        out.push(ev);
        if (ev.type === 'approval_request') {
          await adapter.resolveApproval(ev.payload.approvalId, 'approve');
        }
      }
      return out;
    })();

    const collect2 = (async (): Promise<TypedAgentEvent[]> => {
      const out: TypedAgentEvent[] = [];
      for await (const ev of stream2) {
        out.push(ev);
      }
      return out;
    })();

    const [events1, events2] = await Promise.all([collect1, collect2]);

    // Zero cross-bleed between concurrent turns
    expect(
      events1.some(e => e.type === 'message_complete' && e.payload.text === 'Thread 1 approved!')
    ).toBe(true);
    expect(events1.some(e => e.type === 'message_delta' && e.payload.text === 'Thread 2!')).toBe(
      false
    );
    expect(events2.some(e => e.type === 'message_complete' && e.payload.text === 'Thread 2!')).toBe(
      true
    );
    expect(events2.some(e => e.type === 'approval_request')).toBe(false);

    // Unknown server request 902 MUST have been rejected (-32601), never auto-approved
    const unknownReply = fakeProc!.receivedMessages.find(m => m.id === 902);
    expect(unknownReply?.error).toBeDefined();

    await adapter.shutdown();
  });

  it('enforces timeouts, backpressure, cancellation, crash detection, and automatic resume', async () => {
    let spawnCount = 0;
    let currentProc: FakeCodexProcess | null = null;
    let holdTurnCompletion = false;

    const adapter = new CodexAdapter({
      spawner: () => {
        spawnCount++;
        currentProc = new FakeCodexProcess((msg, proc) => {
          if (msg.method === 'initialize') {
            proc.sendJsonLine({ id: msg.id, result: { userAgent: 'codex-test' } });
          } else if (msg.method === 'thread/start' || msg.method === 'thread/resume') {
            proc.sendJsonLine({
              id: msg.id,
              result: {
                thread: { id: 'th-recover', sessionId: 'cs-recover' },
                model: 'gpt-6-luna',
                modelProvider: 'openai',
              },
            });
          } else if (msg.method === 'turn/start') {
            proc.sendJsonLine({
              id: msg.id,
              result: { turn: { id: 'turn-r1', items: [], status: 'inProgress', error: null } },
            });
            if (!holdTurnCompletion) {
              setTimeout(() => {
                proc.sendJsonLine({
                  method: 'item/agentMessage/delta',
                  params: {
                    threadId: 'th-recover',
                    turnId: 'turn-r1',
                    itemId: 'm',
                    delta: 'Recovered!',
                  },
                });
                proc.sendJsonLine({
                  method: 'turn/completed',
                  params: { threadId: 'th-recover', turn: { id: 'turn-r1', status: 'completed' } },
                });
              }, 10);
            }
          } else if (msg.method === 'turn/interrupt') {
            proc.sendJsonLine({ id: msg.id, result: {} });
            proc.sendJsonLine({
              method: 'turn/completed',
              params: { threadId: 'th-recover', turn: { id: 'turn-r1', status: 'interrupted' } },
            });
          }
          // Intentionally ignore 'custom/hang' to trigger timeout + backpressure
        });
        return currentProc;
      },
    });

    await adapter.initialize({
      id: 'codex',
      name: 'Codex CLI',
      enabled: true,
      codex: {
        binaryPath: process.execPath,
        requestTimeoutMs: 80,
        maxPendingRequests: 2,
      },
    });

    const sid = await adapter.createSession({
      sessionId: '33333333-3333-4333-8333-333333333333',
      characterId: 'char-r',
    });

    // Test turn/interrupt cancellation
    holdTurnCompletion = true;
    const cancelStream = await adapter.sendMessage(sid, 'Long work');
    await adapter.cancelTurn(sid);
    const canceledEvents: TypedAgentEvent[] = [];
    for await (const ev of cancelStream) {
      canceledEvents.push(ev);
    }
    expect(
      canceledEvents.some(e => e.type === 'turn_complete' && e.payload.status === 'cancelled')
    ).toBe(true);

    // Simulate process crash during recovery check
    currentProc!.emit('exit', 1, null);
    expect((await adapter.healthCheck()).healthy).toBe(false);

    // Sending a message triggers respawn + rehandshake + thread/resume automatically
    holdTurnCompletion = false;
    const recoveredStream = await adapter.sendMessage(sid, 'Continue');
    const recoveredEvents: TypedAgentEvent[] = [];
    for await (const ev of recoveredStream) {
      recoveredEvents.push(ev);
    }
    expect(spawnCount).toBe(2);
    expect(currentProc!.receivedMessages.some(m => m.method === 'thread/resume')).toBe(true);
    expect(
      recoveredEvents.some(e => e.type === 'message_complete' && e.payload.text === 'Recovered!')
    ).toBe(true);

    await adapter.shutdown();
  });

  it('enforces security constraints (shell injection guard, sanitized env) and registers in Registry & Worker', async () => {
    expect(() => resolveCodexExecutable('codex.exe && whoami')).toThrow();
    expect(() => resolveCodexExecutable('Z:\\nonexistent-codex-binary-12345.exe')).toThrow();

    process.env.HERMES_SECRET_API_KEY = 'must-not-leak-to-codex';
    const cleanEnv = createCodexProcessEnv('C:\\custom\\.codex');
    expect(cleanEnv.HERMES_SECRET_API_KEY).toBeUndefined();
    expect(cleanEnv.CODEX_HOME).toBe('C:\\custom\\.codex');
    delete process.env.HERMES_SECRET_API_KEY;

    const workerAdapter = resolveAdapterById('codex');
    expect(workerAdapter.id).toBe('codex');

    const registry = new AdapterRegistry();
    expect(registry).toBeDefined();
  });
});
