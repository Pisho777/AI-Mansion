/**
 * Claude Code CLI Adapter Tests — AI MANSION
 * Covers binary validation, sanitized env (isolated ANTHROPIC_API_KEY),
 * honest unauthenticated probe detection, mock stream-json lifecycle,
 * bidirectional HITL can_use_tool approvals, cancellation, session resume,
 * AdapterHost isolation, and live local CLI binary probe.
 */

import { EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import type { TypedAgentEvent } from '@shared/types';
import { AdapterHost, type UtilityProcessLike } from '../../adapter-host';
import { createWorkerMessageHandler } from '../../adapter-worker';
import ClaudeCodeAdapter from '../claude-code-adapter';
import {
  createClaudeProcessEnv,
  parseClaudeAuthStatusOutput,
  resolveClaudeExecutable,
  type ClaudeProcessStreams,
} from '../claude-code-protocol';

class FakeClaudeProcess extends EventEmitter implements ClaudeProcessStreams {
  pid = 6161;
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly receivedLines: Array<Record<string, unknown>> = [];

  constructor(onInput: (msg: Record<string, unknown>, proc: FakeClaudeProcess) => void) {
    super();
    const rl = createInterface({ input: this.stdin });
    rl.on('line', line => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      this.receivedLines.push(parsed);
      onInput(parsed, this);
    });
  }

  emitJson(payload: Record<string, unknown>): void {
    this.stdout.write(`${JSON.stringify(payload)}\n`);
  }

  kill(): boolean {
    this.emit('exit', 0, null);
    return true;
  }
}

class FakeClaudeUtilityProcess extends EventEmitter implements UtilityProcessLike {
  pid = 6262;
  capturedEnv: Record<string, string>;
  private readonly handler: (raw: unknown) => Promise<void>;

  constructor(adapter: ClaudeCodeAdapter, env: Record<string, string>) {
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

function hasInstalledClaudeCli(): boolean {
  try {
    resolveClaudeExecutable();
    return true;
  } catch {
    return false;
  }
}

describe('Claude Code Headless CLI Adapter', () => {
  it('validates explicit binary paths securely and sanitizes subprocess environment', () => {
    expect(() => resolveClaudeExecutable('C:\\bad&echo.exe', 'claude')).toThrow(
      /shell metacharacters/i
    );
    expect(() => resolveClaudeExecutable('Z:\\missing\\claude.exe', 'claude')).toThrow(
      /not found/i
    );

    process.env.OPENAI_API_KEY = 'openai-secret-should-never-leak';
    process.env.HERMES_API_KEY = 'hermes-secret-should-never-leak';
    const cleanEnv = createClaudeProcessEnv();
    expect(cleanEnv.OPENAI_API_KEY).toBeUndefined();
    expect(cleanEnv.HERMES_API_KEY).toBeUndefined();
    expect(cleanEnv.ANTHROPIC_API_KEY).toBeUndefined();

    const apiKeyEnv = createClaudeProcessEnv('sk-ant-dpapi-test');
    expect(apiKeyEnv.ANTHROPIC_API_KEY).toBe('sk-ant-dpapi-test');
    expect(apiKeyEnv.OPENAI_API_KEY).toBeUndefined();

    delete process.env.OPENAI_API_KEY;
    delete process.env.HERMES_API_KEY;

    expect(parseClaudeAuthStatusOutput('{"loggedIn":false,"authMethod":"none"}')).toMatchObject({
      loggedIn: false,
      authMethod: 'none',
    });
  });

  it('reports honest AUTH_ERROR when loggedIn is false and no DPAPI API key is supplied', async () => {
    const adapter = new ClaudeCodeAdapter({
      cliRunner: async (_cmd, args) => {
        if (args[0] === '--version') {
          return { stdout: '2.1.340 (Claude Code)\n', stderr: '', exitCode: 0 };
        }
        return {
          stdout: '{"loggedIn":false,"authMethod":"none","apiProvider":"firstParty"}\n',
          stderr: '',
          exitCode: 0,
        };
      },
    });

    await expect(
      adapter.initialize({
        id: 'claude',
        name: 'Claude Code CLI',
        enabled: true,
        claude: { binaryPath: process.execPath },
      })
    ).rejects.toThrow(/não autenticado/i);

    const diag = await adapter.diagnose();
    expect(diag.installed).toBe(true);
    expect(diag.authenticated).toBe(false);
    expect(diag.authStatus).toBe('unauthenticated');
    expect(diag.errorCode).toBe('AUTH_ERROR');
    expect(diag.version).toContain('2.1.340');
    await adapter.shutdown();
  });

  it('streams partials, executes tool approval round-trip, captures usage, and resumes sessions', async () => {
    const spawnedArgs: string[][] = [];
    const adapter = new ClaudeCodeAdapter({
      cliRunner: async (_cmd, args) => {
        if (args[0] === '--version') {
          return { stdout: '2.1.340 (Claude Code)\n', stderr: '', exitCode: 0 };
        }
        return {
          stdout: '{"loggedIn":true,"authMethod":"oauth","apiProvider":"firstParty"}\n',
          stderr: '',
          exitCode: 0,
        };
      },
      spawner: (_cmd, args) => {
        spawnedArgs.push(args);
        const turnNum = spawnedArgs.length;
        return new FakeClaudeProcess((msg, proc) => {
          if (msg.type === 'control_request') {
            const req = msg.request as Record<string, unknown> | undefined;
            if (req?.subtype === 'initialize') {
              proc.emitJson({
                type: 'control_response',
                response: {
                  subtype: 'success',
                  request_id: msg.request_id,
                  response: { model: 'claude-sonnet-4-6' },
                },
              });
            }
            return;
          }

          if (msg.type === 'user') {
            proc.emitJson({
              type: 'system',
              subtype: 'init',
              session_id: '11111111-2222-4333-8444-555555555555',
              model: 'claude-sonnet-4-6',
            });

            if (turnNum === 1) {
              proc.emitJson({
                type: 'stream_event',
                event: {
                  type: 'content_block_start',
                  content_block: { type: 'tool_use', id: 'tu_1', name: 'Read' },
                },
              });
              proc.emitJson({
                type: 'control_request',
                request_id: 'perm_req_1',
                request: {
                  subtype: 'can_use_tool',
                  tool_name: 'Read',
                  tool_use_id: 'tu_1',
                  input: { file_path: 'README.md' },
                },
              });
              return;
            }

            // Turn 2 (resumed)
            proc.emitJson({
              type: 'stream_event',
              event: {
                type: 'content_block_delta',
                delta: { type: 'text_delta', text: 'Continuação da sessão retomada.' },
              },
            });
            proc.emitJson({
              type: 'result',
              is_error: false,
              session_id: '11111111-2222-4333-8444-555555555555',
              result: 'Continuação da sessão retomada.',
              usage: { input_tokens: 40, output_tokens: 15 },
            });
            return;
          }

          if (msg.type === 'control_response') {
            proc.emitJson({
              type: 'user',
              message: {
                role: 'user',
                content: [
                  {
                    type: 'tool_result',
                    tool_use_id: 'tu_1',
                    content: '# README',
                    is_error: false,
                  },
                ],
              },
            });
            proc.emitJson({
              type: 'stream_event',
              event: {
                type: 'content_block_delta',
                delta: { type: 'text_delta', text: 'Arquivo lido com sucesso.' },
              },
            });
            proc.emitJson({
              type: 'result',
              is_error: false,
              session_id: '11111111-2222-4333-8444-555555555555',
              result: 'Arquivo lido com sucesso.',
              usage: { input_tokens: 80, output_tokens: 20, cache_read_input_tokens: 10 },
            });
          }
        });
      },
    });

    await adapter.initialize({
      id: 'claude-custom',
      name: 'Claude Code Custom',
      enabled: true,
      providerKind: 'claude',
      claude: { binaryPath: process.execPath, permissionMode: 'default' },
    });

    const models = await adapter.listModels();
    expect(models.length).toBeGreaterThanOrEqual(3);

    const sessionId = await adapter.createSession({
      sessionId: 'mansion-claude-1',
      characterId: 'hermes',
    });

    const events1: TypedAgentEvent[] = [];
    for await (const ev of await adapter.sendMessage(sessionId, 'Leia README.md')) {
      events1.push(ev);
      if (ev.type === 'approval_request') {
        await adapter.resolveApproval(ev.payload.approvalId, 'approve');
      }
    }

    expect(events1.some(e => e.type === 'tool_start')).toBe(true);
    expect(events1.some(e => e.type === 'approval_request')).toBe(true);
    expect(events1.some(e => e.type === 'tool_complete')).toBe(true);
    const complete1 = events1.find(e => e.type === 'message_complete');
    expect(complete1?.type).toBe('message_complete');
    if (complete1?.type === 'message_complete') {
      expect(complete1.payload.text).toBe('Arquivo lido com sucesso.');
      expect(complete1.payload.usage).toEqual({
        promptTokens: 90,
        completionTokens: 20,
        totalTokens: 110,
      });
    }

    // Turn 2 should pass --resume with captured Claude session_id
    const events2: TypedAgentEvent[] = [];
    for await (const ev of await adapter.sendMessage(sessionId, 'Continue')) {
      events2.push(ev);
    }
    expect(spawnedArgs[1]).toContain('--resume');
    expect(spawnedArgs[1]).toContain('11111111-2222-4333-8444-555555555555');
    expect(events2.some(e => e.type === 'message_complete')).toBe(true);

    // The resume id is exposed for persistence and honored by a fresh adapter (app restart).
    expect(adapter.getResumeState(sessionId)).toMatchObject({
      claudeSessionId: '11111111-2222-4333-8444-555555555555',
    });
    const restartedSession = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    await adapter.createSession({
      sessionId: restartedSession,
      characterId: 'claude',
      metadata: { claudeSessionId: '11111111-2222-4333-8444-555555555555' },
    });
    for await (const _ev of await adapter.sendMessage(restartedSession, 'Depois do reinício')) {
      /* drain */
    }
    expect(spawnedArgs[2]).toContain('--resume');
    expect(spawnedArgs[2]).toContain('11111111-2222-4333-8444-555555555555');

    await adapter.shutdown();
  });

  it('forwards API-key auth, diagnostics, and cancellation through AdapterHost worker', async () => {
    const inner = new ClaudeCodeAdapter({
      cliRunner: async (_cmd, args) => {
        if (args[0] === '--version') {
          return { stdout: '2.1.340 (Claude Code)\n', stderr: '', exitCode: 0 };
        }
        return {
          stdout: '{"loggedIn":false,"authMethod":"none"}\n',
          stderr: '',
          exitCode: 0,
        };
      },
      spawner: () =>
        new FakeClaudeProcess((msg, proc) => {
          if (msg.type === 'control_request') {
            const req = msg.request as Record<string, unknown> | undefined;
            if (req?.subtype === 'initialize') {
              proc.emitJson({
                type: 'control_response',
                response: { subtype: 'success', request_id: msg.request_id, response: {} },
              });
            } else if (req?.subtype === 'interrupt') {
              proc.emitJson({
                type: 'result',
                is_error: false,
                result: '',
              });
            }
          }
        }),
    });

    const host = new AdapterHost({
      adapterId: 'claude-worker',
      providerKind: 'claude',
      name: 'Claude Worker',
      capabilities: inner.capabilities,
      forker: (_p, _a, opts) => new FakeClaudeUtilityProcess(inner, opts.env),
    });

    await host.initialize({
      id: 'claude-worker',
      name: 'Claude Worker',
      enabled: true,
      providerKind: 'claude',
      claude: { binaryPath: process.execPath, apiKey: 'sk-ant-dpapi-secret' },
    });

    const diag = await host.diagnose();
    expect(diag.installed).toBe(true);
    expect(diag.authenticated).toBe(true);
    expect(diag.authStatus).toBe('api_key');

    const sid = await host.createSession({ sessionId: 'c-host-1', characterId: 'hermes' });
    const stream = await host.sendMessage(sid, 'Cancelable run');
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

  it.runIf(hasInstalledClaudeCli())(
    'probes real local Claude Code CLI binary and reports honest authentication state',
    async () => {
      const adapter = new ClaudeCodeAdapter();
      const diag = await adapter.diagnose();
      expect(diag.installed).toBe(true);
      expect(diag.resolvedBinaryPath).toContain('claude');
      expect(diag.version).toContain('Claude Code');
      expect(['authenticated', 'unauthenticated', 'api_key']).toContain(diag.authStatus);
      await adapter.shutdown();
    }
  );
});
