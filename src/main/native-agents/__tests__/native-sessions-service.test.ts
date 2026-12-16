import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NativeAgentKind } from '@shared/types';
import type { AgentProcess } from '../agent-process';
import { NativeSessionsService } from '../native-sessions-service';

const KNOWN = '11111111-1111-4111-8111-111111111111';
const LOST = '22222222-2222-4222-8222-222222222222';

/** Same protocol messages the real programs exchange, reduced to what the service uses. */
const FAKE_AGENT = `
const fs = require('node:fs'); const path = require('node:path');
const [home, ...args] = process.argv.slice(2);
const KNOWN = '${KNOWN}', LOST = '${LOST}';
fs.appendFileSync(path.join(home, 'calls.log'), args.join(' ') + '\\n');
const send = m => process.stdout.write(JSON.stringify(m) + '\\n');
const onLine = f => require('node:readline').createInterface({ input: process.stdin }).on('line', l => f(JSON.parse(l)));
const folder = path.join(home, 'projeto');
if (args[0] === 'auth') console.log(JSON.stringify({ loggedIn: false, projectsDirectory: path.join(home, 'projects') }));
else if (args[0] === 'app-server') onLine(({ id, method, params }) => {
  fs.appendFileSync(path.join(home, 'calls.log'), method + ' ' + JSON.stringify(params ?? null) + '\\n');
  const thread = (tid, name) => ({ id: tid, name, preview: 'primeira pergunta', cwd: folder, updatedAt: 1797444345, turns: [] });
  if (method === 'initialize') send({ id, result: {} });
  if (method === 'thread/list') send({ id, result: params.cursor ? { data: [thread(LOST, null)], nextCursor: null } : { data: [thread(KNOWN, 'Minha conversa')], nextCursor: 'c2' } });
  if (method === 'thread/read') send({ id, result: { thread: { ...thread(params.threadId), turns: [{ items: [
    { type: 'userMessage', content: [{ type: 'text', text: 'oi' }] }, { type: 'reasoning' }, { type: 'agentMessage', text: 'olá' } ] }] } } });
  if (method === 'thread/fork') send(params.threadId === KNOWN && params.excludeTurns ? { id, result: { thread: thread(params.ephemeral ? 'check' : 'copia') } } : { id, error: { code: -32600, message: 'no rollout found' } });
});
else if (args[0] === 'acp') onLine(({ id, method, params }) => {
  const out = m => send({ jsonrpc: '2.0', ...m });
  const update = u => out({ method: 'session/update', params: { sessionId: params.sessionId, update: u } });
  if (method === 'initialize') out({ id, result: { protocolVersion: 1 } });
  if (method === 'session/list') out({ id, result: { sessions: [
    { sessionId: KNOWN, title: 'Pelo app', cwd: '/' + encodeURI(folder.replaceAll('\\\\', '/')), updatedAt: '2026-12-16T10:00:00Z' },
    { sessionId: LOST, title: 'Perdida', cwd: folder, updatedAt: '2026-12-15T10:00:00Z' } ] } });
  if (method === 'session/load') {
    if (params.sessionId !== KNOWN) return out({ id, error: { code: -32002, message: 'Session not found' } });
    update({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'oi' } });
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'a', content: { type: 'text', text: 'ol' } });
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'a', content: { type: 'text', text: 'á' } });
    out({ id, result: {} });
    setTimeout(() => update({ sessionUpdate: 'usage_update', used: 12506, size: 1048576 }), 50);
  }
  if (method === 'session/fork') out(params.sessionId === KNOWN ? { id, result: { sessionId: 'copia' } } : { id, error: { code: -32002, message: 'Session not found' } });
});
else if (args.includes('--resume')) {
  if (args[args.indexOf('--resume') + 1] !== KNOWN) { send({ type: 'result', startup_failure_reason: 'resume_target_not_found' }); process.exit(1); }
  onLine(m => send({ type: 'control_response', response: { request_id: m.request_id } }));
}
`;

describe.runIf(process.platform === 'win32')('conversations kept by the agents', () => {
  let home: string;
  let folder: string;
  let service: NativeSessionsService;
  const running: AgentProcess[] = [];

  const transcript = (id: string, lines: unknown[]): string => {
    const dir = join(home, 'projects', 'D--projeto');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${id}.jsonl`);
    writeFileSync(file, lines.map(l => JSON.stringify(l)).join('\n') + '\nlinha quebrada');
    return file;
  };
  const turn = (type: 'user' | 'assistant', content: unknown, extra: object = {}) => ({
    type,
    cwd: folder,
    timestamp: '2026-12-14T10:00:00.000Z',
    message: { content },
    ...extra,
  });

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'sessões '));
    folder = join(home, 'projeto');
    mkdirSync(folder);
    const script = join(home, 'fake.cjs');
    writeFileSync(script, FAKE_AGENT);
    service = new NativeSessionsService((_kind, args, cwd) => {
      const child = spawn(process.execPath, [script, home, ...args], { cwd, windowsHide: true });
      running.push(child);
      return child;
    });
    transcript(KNOWN, [
      turn('user', 'instrução interna', { isMeta: true }),
      turn('user', '<system-reminder>x</system-reminder>'),
      turn('user', 'como rodo isso?'),
      turn('assistant', [{ type: 'thinking', thinking: 'segredo' }]),
      turn('assistant', [{ type: 'text', text: 'Rode npm start.' }]),
      turn('user', [{ type: 'tool_result', content: 'saída' }]),
      turn('assistant', [{ type: 'text', text: 'de um subagente' }], { isSidechain: true }),
      { type: 'custom-title', customTitle: 'Rodar o projeto' },
    ]);
  });

  afterEach(async () => {
    for (const child of running.splice(0)) child.kill();
    await new Promise(resolve => setTimeout(resolve, 100));
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it.each([
    ['codex', 'Minha conversa'],
    ['antigravity', 'Pelo app'],
    ['claude', 'Rodar o projeto'],
  ] as const)('lists the %s conversations with title and folder', async (kind, title) => {
    const sessions = await service.list(kind);
    expect(sessions[0]).toMatchObject({ kind, id: KNOWN, title, cwd: folder });
    expect(sessions[0]!.updatedAt).toBeGreaterThan(Date.parse('2026-01-01'));
  });

  it('names an untitled conversation after its first question', async () => {
    expect((await service.list('codex'))[1]?.title).toBe('primeira pergunta');
    transcript(KNOWN, [turn('user', 'como rodo isso?')]);
    expect((await service.list('claude'))[0]?.title).toBe('como rodo isso?');
  });

  it('lists a conversation whose question came wrapped by another program', async () => {
    transcript(KNOWN, [
      turn('user', '<wake reason="x"><message>arrume o login</message></wake>'),
      turn('assistant', [{ type: 'text', text: 'Certo.' }]),
    ]);
    expect((await service.list('claude'))[0]?.title).toBe('arrume o login');
    transcript(KNOWN, [turn('assistant', [{ type: 'text', text: 'Só o agente falou' }])]);
    expect((await service.list('claude'))[0]?.title).toBe('Só o agente falou');
  });

  it('reads the end of a very long conversation', async () => {
    const filler = turn('user', [{ type: 'tool_result', content: 'x'.repeat(1_000_000) }]);
    transcript(KNOWN, [
      turn('user', 'primeira'),
      ...Array.from({ length: 6 }, () => filler),
      turn('assistant', [{ type: 'text', text: 'última' }]),
    ]);
    const { messages } = await service.inspect('claude', KNOWN);
    expect(messages.at(-1)).toEqual({ role: 'agent', text: 'última' });
  });

  it.each(['codex', 'antigravity', 'claude'] as const)(
    'shows what was said in a %s conversation that can be continued',
    async kind => {
      const detail = await service.inspect(kind, KNOWN);
      expect(detail.resumable).toBe(true);
      expect(detail.messages).toEqual(
        kind === 'claude'
          ? [
              { role: 'user', text: 'como rodo isso?' },
              { role: 'agent', text: 'Rode npm start.' },
            ]
          : [
              { role: 'user', text: 'oi' },
              { role: 'agent', text: 'olá' },
            ]
      );
    }
  );

  it.each(['codex', 'antigravity', 'claude'] as const)(
    'does not call a %s conversation resumable only because its history exists',
    async kind => {
      transcript(LOST, [turn('user', 'oi')]);
      const detail = await service.inspect(kind, LOST);
      expect(detail.resumable).toBe(false);
      expect(detail.reason).toBeTruthy();
    }
  );

  it('tells how big the conversation is before it is continued, when known', async () => {
    expect((await service.inspect('antigravity', KNOWN)).contextTokens).toBe(12506);
    expect((await service.inspect('codex', KNOWN)).contextTokens).toBeUndefined();
    const call = (input_tokens: number, extra: object = {}) => ({
      ...turn('assistant', [{ type: 'text', text: 'oi' }], extra),
      message: {
        content: [],
        usage: { input_tokens, cache_read_input_tokens: 1000, output_tokens: 5 },
      },
    });
    transcript(KNOWN, [turn('user', 'oi'), call(1), call(20), call(9, { isSidechain: true })]);
    expect((await service.inspect('claude', KNOWN)).contextTokens).toBe(1025);
  });

  it.each(['codex', 'antigravity'] as const)('copies a %s conversation', async kind => {
    const copy = await service.copy(kind, KNOWN);
    expect(copy).toMatchObject({ resumable: true, session: { id: 'copia', cwd: folder } });
    expect(copy.session.title).toMatch(/^Cópia de /);
    expect(copy.messages).toHaveLength(2);
    await expect(service.copy(kind, LOST)).rejects.toThrow();
  });

  it('does not offer a copy the agent was not proven to make', async () => {
    await expect(service.copy('claude', KNOWN)).rejects.toThrow(/cópia/);
  });

  it('explains when the folder of the conversation is gone', async () => {
    rmSync(folder, { recursive: true });
    const detail = await service.inspect('claude', KNOWN);
    expect(detail.resumable).toBe(false);
    expect(detail.reason).toMatch(/pasta/);
  });

  it('leaves the conversation untouched while checking it', async () => {
    const file = join(home, 'projects', 'D--projeto', `${KNOWN}.jsonl`);
    const before = readFileSync(file, 'utf8');
    await service.inspect('claude', KNOWN);
    await service.inspect('codex', KNOWN);
    expect(readFileSync(file, 'utf8')).toBe(before);
    const calls = readFileSync(join(home, 'calls.log'), 'utf8');
    expect(calls).toMatch(/--fork-session --no-session-persistence/);
    expect(calls).toMatch(/thread\/fork .*"ephemeral":true/);
    expect(calls).not.toMatch(/thread\/resume/);
  });

  it('refuses a conversation the agent did not list', async () => {
    await expect(
      service.inspect('claude' satisfies NativeAgentKind, '../../segredo')
    ).rejects.toThrow(/não encontrada/);
  });
});
