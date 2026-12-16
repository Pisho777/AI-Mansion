/**
 * Agent executable discovery — AI MANSION
 * Finds Claude Code, Codex and Antigravity wherever their official installers put them, on any
 * computer. Every location is derived from the environment of the signed-in Windows user. Only
 * file names are checked: nothing is opened or run here.
 */

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { NativeAgentKind, NativeAgentSource } from '@shared/types';

export interface AgentExecutable {
  path: string;
  source: NativeAgentSource;
}

const COMMANDS: Record<NativeAgentKind, string> = {
  claude: 'claude',
  codex: 'codex',
  antigravity: 'agy',
};

export const WINGET_IDS: Record<NativeAgentKind, string> = {
  claude: 'Anthropic.ClaudeCode',
  codex: 'OpenAI.Codex',
  antigravity: 'Google.AntigravityCLI',
};

/**
 * Names the agent itself may have in a winget package. The packages also carry helpers, such as
 * the one that sets up the Codex sandbox, and those must never be started by the app.
 */
const PACKAGED_PROGRAM: Record<NativeAgentKind, RegExp> = {
  claude: /^claude\.exe$/i,
  codex: /^codex(-(x86_64|aarch64)-pc-windows-msvc)?\.exe$/i,
  antigravity: /^(agy|antigravity|cli_windows_(x64|arm64))\.exe$/i,
};

function listDirs(root: string, accept: (name: string) => boolean = () => true): string[] {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && accept(entry.name))
      .map(entry => join(root, entry.name));
  } catch {
    return [];
  }
}

/** Most recently written first: apps keep old builds beside the current one. */
function newestFirst(paths: string[]): string[] {
  return paths
    .map(path => ({ path, modified: statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
    .sort((a, b) => b.modified - a.modified)
    .map(item => item.path);
}

function wingetCandidates(kind: NativeAgentKind, local: string): string[] {
  const root = join(local, 'Microsoft', 'WinGet');
  // Without symlink rights winget leaves the program in its package folder, under the name of the
  // downloaded file. The app's own PATH is older than the install, so it cannot be relied on.
  const prefix = `${WINGET_IDS[kind]}_`.toLowerCase();
  const packaged = listDirs(join(root, 'Packages'), name =>
    name.toLowerCase().startsWith(prefix)
  ).flatMap(dir => {
    try {
      return readdirSync(dir)
        .filter(file => PACKAGED_PROGRAM[kind].test(file))
        .map(file => join(dir, file));
    } catch {
      return [];
    }
  });
  return [join(root, 'Links', `${COMMANDS[kind]}.exe`), ...packaged];
}

function npmCandidates(kind: NativeAgentKind, roaming: string): string[] {
  const modules = join(roaming, 'npm', 'node_modules');
  // npm's own launchers are .cmd scripts, which need a shell; the packages ship the real program.
  if (kind === 'claude') {
    return [join(modules, '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')];
  }
  if (kind === 'codex') {
    const base = join(modules, '@openai', 'codex');
    return ['x64:x86_64', 'arm64:aarch64'].flatMap(pair => {
      const [arch, triple] = pair.split(':');
      const tail = join('vendor', `${triple}-pc-windows-msvc`, 'codex', 'codex.exe');
      return [
        join(base, 'node_modules', '@openai', `codex-win32-${arch}`, tail),
        join(modules, '@openai', `codex-win32-${arch}`, tail),
        join(base, tail),
      ];
    });
  }
  return [];
}

function windowsCandidates(
  kind: NativeAgentKind,
  env: NodeJS.ProcessEnv
): Array<[NativeAgentSource, string[]]> {
  const home = env.USERPROFILE ?? '';
  const local = env.LOCALAPPDATA ?? (home ? join(home, 'AppData', 'Local') : '');
  const roaming = env.APPDATA ?? (home ? join(home, 'AppData', 'Roaming') : '');
  const found: Array<[NativeAgentSource, string[]]> = [];
  if (home) {
    const installer = [join(home, '.local', 'bin', `${COMMANDS[kind]}.exe`)];
    if (kind === 'antigravity' && local) installer.unshift(join(local, 'agy', 'bin', 'agy.exe'));
    if (kind === 'claude' && local) {
      installer.push(join(local, 'Programs', 'claude', 'claude.exe'));
    }
    if (kind === 'codex' && local) {
      installer.push(join(local, 'Programs', 'codex', 'codex.exe'));
    }
    found.push(['installer', installer]);
  }
  if (local) found.push(['winget', newestFirst(wingetCandidates(kind, local))]);
  if (roaming) found.push(['npm', npmCandidates(kind, roaming)]);
  if (kind === 'codex' && local) {
    const bins = listDirs(join(local, 'OpenAI', 'Codex', 'bin'));
    found.push(['desktop_app', newestFirst(bins.map(dir => join(dir, 'codex.exe')))]);
  }
  if (kind === 'codex' && home) {
    const extensions = listDirs(join(home, '.vscode', 'extensions'), name =>
      name.startsWith('openai.chatgpt-')
    );
    found.push([
      'vscode',
      newestFirst(
        extensions.flatMap(dir =>
          ['windows-x86_64', 'windows-aarch64'].map(arch => join(dir, 'bin', arch, 'codex.exe'))
        )
      ),
    ]);
  }
  return found;
}

export function findAgentExecutable(
  kind: NativeAgentKind,
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = existsSync
): AgentExecutable | null {
  const windows = process.platform === 'win32';
  const command = windows ? `${COMMANDS[kind]}.exe` : COMMANDS[kind];
  const onPath = (env.PATH ?? env.Path ?? '')
    .split(windows ? ';' : ':')
    .filter(Boolean)
    .map(dir => join(dir, command));
  const home = env.HOME ?? '';
  const candidates: Array<[NativeAgentSource, string[]]> = [
    ['path', onPath],
    ...(windows
      ? windowsCandidates(kind, env)
      : ([
          [
            'installer',
            [
              ...(home ? [join(home, '.local', 'bin', command)] : []),
              join('/usr/local/bin', command),
            ],
          ],
        ] as Array<[NativeAgentSource, string[]]>)),
  ];
  for (const [source, paths] of candidates) {
    const path = paths.find(candidate => exists(candidate));
    if (path) return { path, source };
  }
  return null;
}

/** A path the user set by hand wins while it still exists; otherwise the agent is searched for. */
export function findConfiguredOrInstalled(
  kind: NativeAgentKind,
  configured: Array<string | undefined>,
  env: NodeJS.ProcessEnv = process.env
): AgentExecutable | null {
  const path = configured.find(candidate => candidate?.trim() && existsSync(candidate.trim()));
  return path ? { path: path.trim(), source: 'configured' } : findAgentExecutable(kind, env);
}
