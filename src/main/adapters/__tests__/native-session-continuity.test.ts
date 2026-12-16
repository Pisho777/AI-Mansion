/**
 * Native session continuity — AI MANSION
 * Claude Code, Codex and Antigravity must keep one native session per conversation: resuming after
 * a restart, surviving a model change, running in the agent's folder, and falling back to a
 * one-time summary of the stored history only when the native session really is gone.
 * Wire shapes follow live probes against codex 0.162, agy 1.5.32 and claude 2.1.340.
 */

import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentAdapter, SessionConfig, TypedAgentEvent } from '@shared/types';
import AntigravityAdapter from '../antigravity-adapter';
import ClaudeCodeAdapter from '../claude-code-adapter';
import CodexAdapter from '../codex-adapter';

type Json = Record<string, unknown>;

class FakeProcess extends EventEmitter {
  pid = 7001;
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();

  constructor(onMessage: (msg: Json, proc: FakeProcess) => void) {
    super();
    createInterface({ input: this.stdin }).on('line', line => {
      if (line.trim()) onMessage(JSON.parse(line) as Json, this);
    });
  }

  send(payload: Json): void {
    this.stdout.write(`${JSON.stringify(payload)}\n`);
  }

  kill(): boolean {
    setImmediate(() => this.emit('exit', 0, null));
    return true;
  }
}

const HISTORY = [
  { role: 'user', content: 'Meu número favorito é 4417.' },
  { role: 'assistant', content: 'Anotado: 4417.' },
];

let folder: string;
let otherFolder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'mansion-native-a-'));
  otherFolder = mkdtempSync(join(tmpdir(), 'mansion-native-b-'));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
  rmSync(otherFolder, { recursive: true, force: true });
});

async function runTurn(adapter: AgentAdapter, text: string): Promise<TypedAgentEvent[]> {
  const events: TypedAgentEvent[] = [];
  for await (const event of await adapter.sendMessage('s1', text)) events.push(event);
  return events;
}

function session(extra: Partial<SessionConfig> = {}): SessionConfig {
  return { sessionId: 's1', characterId: 'c1', ...extra };
}

describe('Codex native session', () => {
  async function start(options: { defaultModel?: string; rejectResume?: boolean } = {}) {
    const calls: Array<{ method: string; params: Json }> = [];
    let threads = 0;
    const adapter = new CodexAdapter({
      spawner: () =>
        new FakeProcess((msg, proc) => {
          const method = String(msg.method);
          const params = (msg.params ?? {}) as Json;
          calls.push({ method, params });
          const reply = (result: unknown) => proc.send({ id: msg.id, result });
          if (method === 'initialize') reply({ userAgent: 'codex' });
          if (method === 'model/list') {
            reply({
              data: [
                { id: 'gpt-6-luna', isDefault: true },
                { id: 'gpt-5.6-luna', isDefault: false },
              ],
            });
          }
          if (method === 'thread/resume' && options.rejectResume) {
            proc.send({ id: msg.id, error: { code: -32600, message: 'no rollout found' } });
          } else if (method === 'thread/start' || method === 'thread/resume') {
            const id = method === 'thread/start' ? `thread-${++threads}` : params.threadId;
            reply({ thread: { id, sessionId: id }, model: 'gpt-6-luna', modelProvider: 'openai' });
          }
          if (method === 'turn/start') {
            reply({ turn: { id: 'turn', items: [], status: 'completed', error: null } });
          }
        }),
    });
    await adapter.initialize({
      id: 'codex',
      name: 'Codex',
      enabled: true,
      codex: { binaryPath: process.execPath, cwd: otherFolder, defaultModel: options.defaultModel },
    });
    const params = (method: string) => calls.filter(c => c.method === method).map(c => c.params);
    const turnText = (index: number) =>
      (params('turn/start')[index]?.input as Array<{ text: string }>)[0]?.text;
    return { adapter, params, turnText };
  }

  it('adds the agent prompt as developer instructions, in the agent folder', async () => {
    const { adapter, params } = await start();
    await adapter.createSession(session({ instructions: 'Seja breve.', cwd: folder }));

    const [started] = params('thread/start');
    expect(started?.developerInstructions).toBe('Seja breve.');
    expect(started).not.toHaveProperty('baseInstructions');
    expect(started?.cwd).toBe(folder);
    expect(adapter.getResumeState('s1')).toEqual({ codexThreadId: 'thread-1', nativeCwd: folder });
    await adapter.shutdown();
  });

  it('resumes in the original folder without resending the prompt or the history', async () => {
    const { adapter, params, turnText } = await start();
    await adapter.createSession(
      session({
        instructions: 'Seja breve.',
        metadata: { codexThreadId: 'old', nativeCwd: folder, priorHistory: HISTORY },
      })
    );
    await runTurn(adapter, 'Qual número?');

    const [resumed] = params('thread/resume');
    expect(resumed).toMatchObject({ threadId: 'old', cwd: folder });
    expect(resumed).not.toHaveProperty('baseInstructions');
    expect(resumed).not.toHaveProperty('developerInstructions');
    expect(params('thread/start')).toHaveLength(0);
    expect(turnText(0)).toBe('Qual número?');
    await adapter.shutdown();
  });

  it('keeps the thread when only the model changes', async () => {
    const { adapter, params } = await start();
    await adapter.createSession(session({ model: 'gpt-6-luna' }));
    await adapter.createSession(
      session({ model: 'gpt-5.6-luna', metadata: { priorHistory: HISTORY } })
    );
    await runTurn(adapter, 'oi');

    expect(params('thread/start')).toHaveLength(1);
    expect(params('turn/start')[0]).toMatchObject({ threadId: 'thread-1', model: 'gpt-5.6-luna' });
    await adapter.shutdown();
  });

  it('starts over with a one-time history handoff when the runtime asks for a fresh session', async () => {
    const { adapter, params, turnText } = await start();
    await adapter.createSession(session());
    await adapter.createSession(
      session({ metadata: { freshNativeSession: true, priorHistory: HISTORY } })
    );
    await runTurn(adapter, 'Qual número?');
    await runTurn(adapter, 'E agora?');

    expect(params('thread/start')).toHaveLength(2);
    expect(turnText(0)).toContain('4417');
    expect(turnText(0)).toContain('Qual número?');
    expect(turnText(1)).toBe('E agora?');
    await adapter.shutdown();
  });

  it('hands over the history when Codex no longer has the thread', async () => {
    const { adapter, turnText } = await start({ rejectResume: true });
    await adapter.createSession(
      session({ metadata: { codexThreadId: 'gone', priorHistory: HISTORY } })
    );
    await runTurn(adapter, 'Qual número?');

    expect(adapter.getResumeState('s1')?.codexThreadId).toBe('thread-1');
    expect(turnText(0)).toContain('4417');
    await adapter.shutdown();
  });

  it('uses the Codex default when the configured model is not offered to the account', async () => {
    const { adapter, params } = await start({ defaultModel: 'gpt-5-codex' });
    await adapter.createSession(session());
    await runTurn(adapter, 'oi');

    expect(params('thread/start')[0]?.model).toBeNull();
    expect(params('turn/start')[0]?.model).toBeNull();
    expect((await adapter.listModels()).map(m => m.id)).toEqual(['gpt-6-luna', 'gpt-5.6-luna']);
    await adapter.shutdown();
  });

  it('refuses a configured folder that does not exist', async () => {
    const { adapter } = await start();
    await expect(
      adapter.createSession(session({ cwd: join(folder, 'missing') }))
    ).rejects.toMatchObject({ code: 'WORKDIR_NOT_FOUND' });
    await adapter.shutdown();
  });
});

describe('Claude Code native session', () => {
  const OLD_ID = '11111111-1111-4111-8111-111111111111';

  async function start(options: { missing?: string } = {}) {
    const spawns: Array<{ args: string[]; cwd?: string; prompts: string[] }> = [];
    const adapter = new ClaudeCodeAdapter({
      cliRunner: async (_cmd, args) =>
        Promise.resolve({
          stdout: args[0] === '--version' ? '2.1.340 (Claude Code)' : '{"loggedIn":true}',
          stderr: '',
          exitCode: 0,
        }),
      spawner: (_cmd, args, opts) => {
        const spawned = { args, cwd: opts.cwd, prompts: [] as string[] };
        spawns.push(spawned);
        const resumeId = args[args.indexOf('--resume') + 1];
        const isMissing = args.includes('--resume') && resumeId === options.missing;
        const id = args.includes('--resume') ? resumeId : args[args.indexOf('--session-id') + 1];
        const proc = new FakeProcess((msg, p) => {
          if (isMissing) return;
          if (msg.type === 'control_request') {
            const requestId = msg.request_id;
            p.send({
              type: 'control_response',
              response: { subtype: 'success', request_id: requestId, response: {} },
            });
          }
          if (msg.type === 'user') {
            spawned.prompts.push((msg.message as { content: string }).content);
            p.send({ type: 'system', subtype: 'init', session_id: id });
            const call = (input_tokens: number, extra: Json = {}) =>
              p.send({
                type: 'assistant',
                message: {
                  usage: { input_tokens, cache_read_input_tokens: 100, output_tokens: 5 },
                },
                ...extra,
              });
            call(10);
            call(20);
            call(900, { parent_tool_use_id: 'subagent' });
            p.send({
              type: 'result',
              is_error: false,
              session_id: id,
              result: 'ok',
              // Totals of the whole turn: several calls, so more than the context holds.
              usage: { input_tokens: 930, cache_read_input_tokens: 300, output_tokens: 15 },
              modelUsage: { 'claude-x': { contextWindow: 1000 } },
            });
          }
        });
        if (isMissing) {
          setImmediate(() => {
            proc.send({
              type: 'result',
              subtype: 'error_during_execution',
              is_error: true,
              session_id: id,
              errors: [`No conversation found with session ID: ${id}`],
              startup_failure_reason: 'resume_target_not_found',
            });
            setTimeout(() => proc.emit('exit', 1, null), 10);
          });
        }
        return proc;
      },
    });
    await adapter.initialize({
      id: 'claude',
      name: 'Claude',
      enabled: true,
      claude: { binaryPath: process.execPath, cwd: otherFolder },
    });
    return { adapter, spawns };
  }

  const argAfter = (args: string[], flag: string) =>
    args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;

  it('keeps session, folder and agent prompt across turns, following model changes', async () => {
    const { adapter, spawns } = await start();
    await adapter.createSession(
      session({ model: 'sonnet', instructions: 'Seja breve.', cwd: folder })
    );
    await runTurn(adapter, 'um');
    await adapter.createSession(session({ model: 'opus', instructions: 'Seja breve.' }));
    await runTurn(adapter, 'dois');

    const nativeId = argAfter(spawns[0]!.args, '--session-id');
    expect(argAfter(spawns[1]!.args, '--resume')).toBe(nativeId);
    expect(argAfter(spawns[1]!.args, '--model')).toBe('opus');
    // The appended prompt is a per-process flag: omitting it would drop the persona on turn two.
    expect(spawns.map(s => argAfter(s.args, '--append-system-prompt'))).toEqual([
      'Seja breve.',
      'Seja breve.',
    ]);
    expect(spawns.map(s => s.cwd)).toEqual([folder, folder]);
    expect(adapter.getResumeState('s1')).toEqual({ claudeSessionId: nativeId, nativeCwd: folder });
    await adapter.shutdown();
  });

  it('reports how full the context is after the last call, not the sum of the turn', async () => {
    const { adapter } = await start();
    await adapter.createSession(session());
    const events = await runTurn(adapter, 'um');
    expect(events.find(e => e.type === 'message_complete')?.payload).toMatchObject({
      context: { used: 125, size: 1000 },
    });
    await adapter.shutdown();
  });

  it('continues with the history in a new session when the stored one is gone', async () => {
    const { adapter, spawns } = await start({ missing: OLD_ID });
    await adapter.createSession(
      session({ metadata: { claudeSessionId: OLD_ID, nativeCwd: folder, priorHistory: HISTORY } })
    );
    const events = await runTurn(adapter, 'Qual número?');

    expect(events.filter(e => e.type === 'error')).toHaveLength(0);
    expect(events.filter(e => e.type === 'turn_complete')).toHaveLength(1);
    expect(spawns).toHaveLength(2);
    expect(spawns[1]!.prompts[0]).toContain('4417');
    expect(adapter.getResumeState('s1')?.claudeSessionId).not.toBe(OLD_ID);
    await adapter.shutdown();
  });

  it('starts a separate session with a handoff when the runtime asks for a fresh one', async () => {
    const { adapter, spawns } = await start();
    await adapter.createSession(session());
    await runTurn(adapter, 'um');
    await adapter.createSession(
      session({ metadata: { freshNativeSession: true, priorHistory: HISTORY } })
    );
    await runTurn(adapter, 'dois');

    expect(spawns[1]!.args).not.toContain('--resume');
    expect(argAfter(spawns[1]!.args, '--session-id')).not.toBe(
      argAfter(spawns[0]!.args, '--session-id')
    );
    expect(spawns[1]!.prompts[0]).toContain('4417');
    await adapter.shutdown();
  });
});

describe('Antigravity native session', () => {
  async function start(
    options: { known?: string[]; resumeSupported?: boolean; promptAppend?: boolean } = {}
  ) {
    const calls: Array<{ method: string; params: Json }> = [];
    const known = new Set(options.known ?? []);
    let created = 0;
    const adapter = new AntigravityAdapter({
      cliRunner: async () => Promise.resolve({ stdout: '1.5.32', stderr: '', exitCode: 0 }),
      spawner: () =>
        new FakeProcess((msg, proc) => {
          const method = String(msg.method);
          const params = (msg.params ?? {}) as Json;
          calls.push({ method, params });
          const reply = (result: unknown) => proc.send({ jsonrpc: '2.0', id: msg.id, result });
          const fail = (code: number, message: string) =>
            proc.send({ jsonrpc: '2.0', id: msg.id, error: { code, message } });
          if (method === 'initialize') {
            reply({
              protocolVersion: 1,
              agentCapabilities: {
                loadSession: true,
                sessionCapabilities: options.resumeSupported === false ? {} : { resume: {} },
                _meta: {
                  antigravity:
                    options.promptAppend === false ? {} : { systemPrompt: { append: true } },
                },
              },
            });
          } else if (method === 'session/new') {
            const sessionId = `acp-${++created}`;
            known.add(sessionId);
            reply({ sessionId, models: { currentModelId: 'gemini-4-neon-high' } });
          } else if (method === 'session/resume' || method === 'session/load') {
            if (known.has(String(params.sessionId))) reply({});
            else fail(-32603, 'Failed to read session');
          } else if (method === 'session/prompt') {
            proc.send({
              jsonrpc: '2.0',
              method: 'session/update',
              params: {
                sessionId: params.sessionId,
                update: { sessionUpdate: 'usage_update', used: 12506, size: 1048576 },
              },
            });
            reply({ stopReason: 'end_turn' });
          } else if (msg.id !== undefined) {
            reply({});
          }
        }),
    });
    await adapter.initialize({
      id: 'antigravity',
      name: 'Antigravity',
      enabled: true,
      antigravity: { binaryPath: process.execPath, cwd: otherFolder },
    });
    const params = (method: string) => calls.filter(c => c.method === method).map(c => c.params);
    const promptText = (index: number) =>
      (params('session/prompt')[index]?.prompt as Array<{ text: string }>)[0]?.text;
    return { adapter, params, promptText };
  }

  it('sends the agent prompt through the native system prompt extension', async () => {
    const { adapter, params, promptText } = await start();
    await adapter.createSession(session({ instructions: 'Seja breve.', cwd: folder }));
    await runTurn(adapter, 'oi');

    const created = params('session/new').at(-1);
    expect(created).toMatchObject({
      cwd: folder,
      _meta: { antigravity: { systemPrompt: { append: 'Seja breve.' } } },
    });
    expect(promptText(0)).toBe('oi');
    expect(adapter.getResumeState('s1')).toEqual({
      acpSessionId: params('session/prompt')[0]?.sessionId,
      nativeCwd: folder,
    });
    await adapter.shutdown();
  });

  it('reports how full the context is', async () => {
    const { adapter } = await start();
    await adapter.createSession(session());
    const events = await runTurn(adapter, 'oi');
    expect(events.find(e => e.type === 'message_complete')?.payload).toMatchObject({
      context: { used: 12506, size: 1048576 },
    });
    await adapter.shutdown();
  });

  it('still delivers the agent prompt to versions without that extension', async () => {
    const { adapter, promptText } = await start({ promptAppend: false });
    await adapter.createSession(session({ instructions: 'Seja breve.' }));
    await runTurn(adapter, 'oi');
    expect(promptText(0)).toContain('Seja breve.');
    await adapter.shutdown();
  });

  it.each([
    [true, 'session/resume'],
    [false, 'session/load'],
  ])('reopens the stored session (resume supported: %s)', async (resumeSupported, method) => {
    const { adapter, params, promptText } = await start({ known: ['old'], resumeSupported });
    await adapter.createSession(
      session({
        instructions: 'Seja breve.',
        metadata: { acpSessionId: 'old', nativeCwd: folder, priorHistory: HISTORY },
      })
    );
    await runTurn(adapter, 'Qual número?');

    expect(params(method)[0]).toMatchObject({ sessionId: 'old', cwd: folder });
    expect(params('session/prompt')[0]?.sessionId).toBe('old');
    expect(promptText(0)).toBe('Qual número?');
    await adapter.shutdown();
  });

  it('hands over the history when the stored session is gone', async () => {
    const { adapter, promptText } = await start();
    await adapter.createSession(
      session({ metadata: { acpSessionId: 'gone', priorHistory: HISTORY } })
    );
    await runTurn(adapter, 'Qual número?');
    await runTurn(adapter, 'E agora?');

    expect(adapter.getResumeState('s1')?.acpSessionId).not.toBe('gone');
    expect(promptText(0)).toContain('4417');
    expect(promptText(1)).toBe('E agora?');
    await adapter.shutdown();
  });

  it('keeps the session when only the model changes', async () => {
    const { adapter, params } = await start();
    await adapter.createSession(session({ model: 'gemini-4-neon-high' }));
    const before = params('session/new').length;
    await adapter.createSession(session({ model: 'gemini-4-carbon-high' }));

    expect(params('session/new')).toHaveLength(before);
    expect(params('session/set_config_option').at(-1)).toMatchObject({
      configId: 'model',
      value: 'gemini-4-carbon-high',
    });
    await adapter.shutdown();
  });
});
