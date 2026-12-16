import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findAgentExecutable } from '../executable-discovery';

describe.runIf(process.platform === 'win32')('agent discovery on any Windows profile', () => {
  let root: string;
  let env: NodeJS.ProcessEnv;

  const place = (path: string, modified?: Date): string => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '');
    if (modified) utimesSync(path, modified, modified);
    return path;
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'perfil com espaço-'));
    env = {
      PATH: join(root, 'bin'),
      USERPROFILE: root,
      LOCALAPPDATA: join(root, 'AppData', 'Local'),
      APPDATA: join(root, 'AppData', 'Roaming'),
      ProgramFiles: join(root, 'Program Files'),
    };
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('finds nothing in a profile without agents', () => {
    for (const kind of ['claude', 'codex', 'antigravity'] as const) {
      expect(findAgentExecutable(kind, env)).toBeNull();
    }
  });

  it.each([
    ['claude', ['.local', 'bin', 'claude.exe'], 'installer'],
    ['antigravity', ['AppData', 'Local', 'agy', 'bin', 'agy.exe'], 'installer'],
    ['claude', ['AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'claude.exe'], 'winget'],
    [
      'codex',
      [
        'AppData/Local/Microsoft/WinGet/Packages/OpenAI.Codex_Microsoft.Winget.Source_8wekyb3d8bbwe',
        'codex-x86_64-pc-windows-msvc.exe',
      ],
      'winget',
    ],
    ['codex', ['AppData', 'Local', 'OpenAI', 'Codex', 'bin', 'abc', 'codex.exe'], 'desktop_app'],
    [
      'codex',
      ['.vscode/extensions/openai.chatgpt-1.2.3/bin/windows-x86_64', 'codex.exe'],
      'vscode',
    ],
    [
      'codex',
      [
        'AppData/Roaming/npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64',
        'vendor/x86_64-pc-windows-msvc/codex/codex.exe',
      ],
      'npm',
    ],
    [
      'claude',
      ['AppData/Roaming/npm/node_modules/@anthropic-ai/claude-code/bin', 'claude.exe'],
      'npm',
    ],
  ] as const)('finds %s at %j', (kind, parts, source) => {
    const path = place(join(root, ...parts));
    expect(findAgentExecutable(kind, env)).toEqual({ path, source });
  });

  it('never takes a helper of the winget package for the agent itself', () => {
    const dir = join(
      root,
      'AppData/Local/Microsoft/WinGet/Packages/OpenAI.Codex_Microsoft.Winget.Source_8wekyb3d8bbwe'
    );
    place(join(dir, 'codex-command-runner.exe'));
    place(join(dir, 'codex-windows-sandbox-setup.exe'));
    expect(findAgentExecutable('codex', env)).toBeNull();
    const agent = place(join(dir, 'codex-x86_64-pc-windows-msvc.exe'));
    const later = new Date(Date.now() + 60_000);
    utimesSync(join(dir, 'codex-windows-sandbox-setup.exe'), later, later);
    expect(findAgentExecutable('codex', env)?.path).toBe(agent);
  });

  it('prefers what the user put on PATH', () => {
    place(join(root, '.local', 'bin', 'claude.exe'));
    const path = place(join(root, 'bin', 'claude.exe'));
    expect(findAgentExecutable('claude', env)).toEqual({ path, source: 'path' });
  });

  it('picks the newest build when an app keeps several', () => {
    const bin = join(root, 'AppData', 'Local', 'OpenAI', 'Codex', 'bin');
    place(join(bin, 'aaa', 'codex.exe'), new Date('2026-01-01'));
    const newest = place(join(bin, 'bbb', 'codex.exe'), new Date('2026-12-01'));
    place(join(bin, 'ccc', 'codex.exe'), new Date('2026-06-01'));
    expect(findAgentExecutable('codex', env)?.path).toBe(newest);
  });
});
