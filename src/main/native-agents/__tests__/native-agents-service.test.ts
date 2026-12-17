import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativeAgentKind, NativeLoginState } from '@shared/types';
import { MansionDatabase } from '../../persistence/database';
import { NativeAgentsService } from '../native-agents-service';

/** Stands in for the three official programs: same commands and wording, run as real processes. */
const FAKE_AGENT = `
const fs = require('node:fs'); const path = require('node:path');
const [kind, home, ...args] = process.argv.slice(2);
const flag = path.join(home, kind + '.signed-in');
fs.appendFileSync(path.join(home, 'calls.log'), kind + ' ' + args.join(' ') + '\\n');
const signedIn = () => fs.existsSync(flag);
const cmd = args.join(' ');
if (kind === 'winget') {
  const mode = fs.existsSync(path.join(home, 'winget.mode')) ? fs.readFileSync(path.join(home, 'winget.mode'), 'utf8') : 'ok';
  if (mode === 'fail') { console.log('Falha no download'); process.exit(0x8a150008 | 0); }
  if (mode === 'ok') {
    const dir = path.join(home, 'AppData/Local/Microsoft/WinGet/Packages/Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe');
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'claude.exe'), '');
  }
}
else if (cmd === '--version') { console.log(kind === 'claude' ? '2.1.340 (Claude Code)' : '1.2.3'); }
else if (cmd === 'auth status') {
  console.log(JSON.stringify(signedIn() ? { loggedIn: true, email: 'ana@example.com', subscriptionType: 'pro' } : { loggedIn: false }));
  process.exitCode = signedIn() ? 0 : 1;
}
else if (cmd === 'login --status') {
  console.log(signedIn() ? 'Signed in as ana@example.com (Google OAuth).' : 'Not signed in.');
  process.exitCode = signedIn() ? 0 : 1;
}
else if (cmd === 'auth login') {
  console.log("Opening browser to sign in…\\nIf the browser didn't open, visit:\\nhttps://claude.ai/oauth/authorize?x=1\\nPaste code here if prompted > ");
  process.stdin.on('data', d => {
    if (String(d).trim() === 'good#code') { fs.writeFileSync(flag, ''); process.exit(0); }
    console.error("That doesn't look like the full code.");
  });
}
else if (cmd === 'login') {
  console.log('Opening your browser...\\n\\n  https://evil.example/oauth\\n\\n  https://accounts.google.com/o/oauth2/auth?x=1\\n\\nWaiting...');
  if (fs.existsSync(path.join(home, 'refuse'))) setTimeout(() => process.exit(1), 50); else setInterval(() => {}, 1000);
}
else if (cmd === 'app-server') {
  const send = m => process.stdout.write(JSON.stringify(m) + '\\n');
  require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
    const { id, method } = JSON.parse(line);
    if (method === 'initialize') send({ id, result: {} });
    if (method === 'account/read') send({ id, result: { account: signedIn() ? { type: 'chatgpt', email: 'ana@example.com', planType: 'plus' } : null, requiresOpenaiAuth: true } });
    if (method === 'account/login/start') {
      send({ id, result: { type: 'chatgpt', loginId: 'L1', authUrl: 'https://auth.openai.com/oauth/authorize?x=1' } });
      if (!fs.existsSync(path.join(home, 'refuse'))) setTimeout(() => { fs.writeFileSync(flag, ''); send({ method: 'account/login/completed', params: { loginId: 'L1', success: true, error: null } }); }, 50);
    }
    if (method === 'account/login/cancel') send({ id, result: { status: 'canceled' } });
  });
}
`;

describe.runIf(process.platform === 'win32')('native agents service', () => {
  let home: string;
  let db: MansionDatabase;
  let service: NativeAgentsService;
  let logins: NativeLoginState[];
  let wingetMissing: boolean;
  const openExternal = vi.fn(() => Promise.resolve());
  const connect = vi.fn((_kind: NativeAgentKind) => Promise.resolve<string | null>(null));
  const disconnect = vi.fn((_kind: NativeAgentKind) => Promise.resolve());

  const install = (kind: NativeAgentKind): void => {
    const name = kind === 'antigravity' ? 'agy.exe' : `${kind}.exe`;
    const path = join(home, '.local', 'bin', name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '');
  };
  const signIn = (kind: NativeAgentKind): void =>
    writeFileSync(join(home, `${kind}.signed-in`), '');
  const calls = (): string =>
    existsSync(join(home, 'calls.log')) ? readFileSync(join(home, 'calls.log'), 'utf8') : '';
  const status = async (kind: NativeAgentKind) =>
    (await service.list()).find(a => a.kind === kind)!;
  const phase = (): string | undefined => logins.at(-1)?.phase;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'native-agents-'));
    const script = join(home, 'fake-agent.cjs');
    writeFileSync(script, FAKE_AGENT);
    db = new MansionDatabase(join(home, 'app.db'));
    logins = [];
    wingetMissing = false;
    vi.clearAllMocks();
    service = new NativeAgentsService({
      database: db,
      env: {
        PATH: '',
        USERPROFILE: home,
        LOCALAPPDATA: join(home, 'AppData', 'Local'),
        APPDATA: join(home, 'AppData', 'Roaming'),
      },
      spawn: (exe, args) => {
        if (exe.endsWith('winget.exe')) {
          if (wingetMissing) return spawn(join(home, 'nada.exe'), args);
          return spawn(process.execPath, [script, 'winget', home, ...args], { windowsHide: true });
        }
        const kind = exe.endsWith('agy.exe')
          ? 'antigravity'
          : exe.endsWith('codex.exe')
            ? 'codex'
            : 'claude';
        return spawn(process.execPath, [script, kind, home, ...args], { windowsHide: true });
      },
      openExternal,
      onLogin: state => logins.push(state),
      connect,
      disconnect,
    });
  });

  afterEach(async () => {
    service.dispose();
    db.close();
    await new Promise(resolve => setTimeout(resolve, 100));
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('reports a computer without agents', async () => {
    const all = await service.list();
    expect(all.map(a => a.kind)).toEqual(['claude', 'codex', 'antigravity']);
    expect(all.every(a => !a.installed && !a.authorized && !a.ready)).toBe(true);
    expect(all.every(a => a.access.length > 0)).toBe(true);
  });

  describe('installing a missing agent', () => {
    const wingetCalls = () => calls().match(/^winget .*$/gm) ?? [];

    it('installs the official package and finds it, still waiting for authorization', async () => {
      expect((await status('claude')).install?.length).toBeGreaterThan(0);
      expect(calls()).toBe('');
      expect(await service.install('claude')).toMatchObject({
        installed: true,
        source: 'winget',
        authorized: false,
      });
      expect(wingetCalls()).toHaveLength(1);
      expect(wingetCalls()[0]).toContain(
        'install --id Anthropic.ClaudeCode --exact --source winget'
      );
      expect((await status('claude')).install).toBeUndefined();
    });

    it('never reinstalls an agent that is already there', async () => {
      install('claude');
      expect((await service.install('claude')).source).toBe('installer');
      expect(calls()).toBe('');
    });

    it('runs one installation even when asked twice', async () => {
      await Promise.all([service.install('claude'), service.install('claude')]);
      expect(wingetCalls()).toHaveLength(1);
    });

    it.each([
      ['fail', /0x8A150008/],
      ['nothing', /não foi encontrado/],
    ])('explains an installation that did not work (%s)', async (mode, message) => {
      writeFileSync(join(home, 'winget.mode'), mode);
      await expect(service.install('claude')).rejects.toThrow(message);
      expect((await status('claude')).installed).toBe(false);
    });

    it('explains a computer without winget', async () => {
      wingetMissing = true;
      await expect(service.install('claude')).rejects.toThrow(/Instalador de Aplicativo/);
    });
  });

  it('runs nothing before the user authorizes', async () => {
    install('claude');
    expect(await status('claude')).toMatchObject({
      installed: true,
      source: 'installer',
      authorized: false,
      signIn: 'unknown',
    });
    await expect(service.startLogin('claude')).rejects.toThrow(/[Aa]utoriz/);
    expect(calls()).toBe('');
  });

  it.each([
    ['claude', 'pro'],
    ['codex', 'plus'],
    ['antigravity', undefined],
  ] as const)('reads the existing %s sign-in and connects it', async (kind, plan) => {
    install(kind);
    signIn(kind);
    const result = await service.authorize(kind);
    expect(result).toMatchObject({ signIn: 'signed_in', account: 'ana@example.com' });
    expect(result.plan).toBe(plan);
    expect(connect).toHaveBeenCalledWith(kind);
    expect(calls()).not.toMatch(/ login$/m);
  });

  it('does not connect an agent that is signed out', async () => {
    install('claude');
    expect((await service.authorize('claude')).signIn).toBe('signed_out');
    expect(connect).not.toHaveBeenCalled();
  });

  it('stops using an agent whose authorization is withdrawn', async () => {
    install('claude');
    await service.authorize('claude');
    expect((await service.revoke('claude')).authorized).toBe(false);
    expect(disconnect).toHaveBeenCalledWith('claude');
  });

  it('signs in to Codex on the official page and connects it', async () => {
    install('codex');
    await service.authorize('codex');
    await service.startLogin('codex');
    expect(openExternal).toHaveBeenCalledWith('https://auth.openai.com/oauth/authorize?x=1');
    await vi.waitFor(() => expect(phase()).toBe('done'), 5000);
    expect(connect).toHaveBeenCalledWith('codex');
  });

  it('takes the code shown by the Claude page, and asks again when it is wrong', async () => {
    install('claude');
    await service.authorize('claude');
    const started = await service.startLogin('claude');
    expect(started).toMatchObject({
      phase: 'waiting',
      url: 'https://claude.ai/oauth/authorize?x=1',
      acceptsCode: true,
    });
    service.submitLoginCode('claude', 'bad');
    await vi.waitFor(() => expect(logins.at(-1)?.message).toMatch(/não foi aceito/), 5000);
    service.submitLoginCode('claude', 'good#code');
    await vi.waitFor(() => expect(phase()).toBe('done'), 5000);
    expect(connect).toHaveBeenCalledWith('claude');
  });

  it('offers only official sign-in pages', async () => {
    install('antigravity');
    await service.authorize('antigravity');
    const started = await service.startLogin('antigravity');
    expect(started.url).toBe('https://accounts.google.com/o/oauth2/auth?x=1');
  });

  it.each(['claude', 'codex', 'antigravity'] as const)('cancels a %s sign-in', async kind => {
    install(kind);
    writeFileSync(join(home, 'refuse'), '');
    if (kind === 'antigravity') rmSync(join(home, 'refuse'));
    await service.authorize(kind);
    await service.startLogin(kind);
    await service.cancelLogin(kind);
    expect(phase()).toBe('cancelled');
    expect(connect).not.toHaveBeenCalled();
    await service.startLogin(kind);
    expect(phase()).toBe('waiting');
  });

  it('reports a sign-in the agent refused', async () => {
    install('antigravity');
    writeFileSync(join(home, 'refuse'), '');
    await service.authorize('antigravity');
    await service.startLogin('antigravity');
    await vi.waitFor(() => expect(phase()).toBe('failed'), 5000);
    expect(connect).not.toHaveBeenCalled();
  });
});
