import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { detectExternalApps, externalAppLocations, openExternalApp } from '../external-apps';

const HOME = 'C:\\Users\\tester';
const LOCAL = join(HOME, 'AppData', 'Local');
const ROAMING = join(HOME, 'AppData', 'Roaming');
const env = { USERPROFILE: HOME, LOCALAPPDATA: LOCAL, APPDATA: ROAMING, PATH: '' };

function existsOnly(paths: string[]) {
  const set = new Set(paths.map(p => p.toLowerCase()));
  return (p: string) => set.has(p.toLowerCase());
}

const offline = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch;

describe('external apps diagnostics', () => {
  it('finds Claude Code and LM Studio outside PATH, like the adapters do', () => {
    const claude = join(HOME, '.local', 'bin', 'claude.exe');
    const lms = join(HOME, '.lmstudio', 'bin', 'lms.exe');
    const loc = externalAppLocations({ env, exists: existsOnly([claude, lms]) });
    expect(loc.claude).toBe(claude);
    expect(loc.lmstudio).toBe(lms);
    expect(loc.codex).toBeNull();
  });

  it('reports servers that are down honestly, without claiming availability', async () => {
    const lms = join(HOME, '.lmstudio', 'bin', 'lms.exe');
    const apps = await detectExternalApps({ env, exists: existsOnly([lms]), fetchFn: offline });
    const byId = Object.fromEntries(apps.map(a => [a.appId, a]));
    expect(byId.hermes?.installed).toBe(false);
    expect(byId.lmstudio?.detail).toMatch(/servidor local desligado/);
    expect(byId.ollama?.installed).toBe(false);
  });

  it('never probes non-loopback endpoints', async () => {
    const calls: string[] = [];
    const spy = ((url: string) => {
      calls.push(url);
      return Promise.reject(new Error('x'));
    }) as unknown as typeof fetch;
    await detectExternalApps({
      env,
      exists: () => false,
      fetchFn: spy,
      hermesBaseUrl: 'http://evil.example:8642',
      ollamaBaseUrl: 'http://10.0.0.5:11434',
    });
    expect(calls.some(u => u.includes('evil.example') || u.includes('10.0.0.5'))).toBe(false);
  });

  it('opens a CLI folder instead of launching the CLI, and blocks remote Hermes', async () => {
    const lms = join(HOME, '.lmstudio', 'bin', 'lms.exe');
    const opened: string[] = [];
    const deps = {
      openPath: (p: string) => {
        opened.push(p);
        return Promise.resolve('');
      },
      openExternal: () => Promise.resolve(),
    };
    const res = await openExternalApp('lmstudio', deps, { env, exists: existsOnly([lms]) });
    expect(res.success).toBe(true);
    expect(opened).toEqual([join(HOME, '.lmstudio', 'bin')]);
    const hermes = await openExternalApp('hermes', deps, {
      hermesBaseUrl: 'http://evil.example:8642',
    });
    expect(hermes.success).toBe(false);
  });
});
