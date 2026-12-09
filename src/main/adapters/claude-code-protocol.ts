/**
 * Claude Code CLI Protocol & Headless Control Transport — AI MANSION
 * Implements executable resolution, sanitized env, auth status probing,
 * and NDJSON stream-json bidirectional stdio control protocol for `claude`.
 */

import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { AdapterModelInfo } from '@shared/types';
import { AdapterError } from '@shared/utils';

export interface ClaudeAuthStatusPayload {
  loggedIn: boolean;
  authMethod?: string;
  apiProvider?: string;
  configDirectory?: string;
  email?: string;
}

export interface ClaudeProcessStreams {
  pid?: number;
  stdin: NodeJS.WritableStream;
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream;
  kill(signal?: NodeJS.Signals | number): boolean;
  on(event: 'spawn', listener: () => void): this;
  on(event: 'error', listener: (err: Error) => void): this;
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  once(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  removeAllListeners?(event?: string): this;
}

export type ClaudeProcessSpawner = (
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env: Record<string, string>;
    stdio: ['pipe', 'pipe', 'pipe'];
    shell: false;
  }
) => ClaudeProcessStreams | ChildProcessWithoutNullStreams;

export type ClaudeCliRunner = (
  command: string,
  args: string[],
  env: Record<string, string>,
  timeoutMs?: number
) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

const SHELL_META_PATTERN = /[;&|><`$]/;

export const CLAUDE_DEFAULT_MODELS: AdapterModelInfo[] = [
  { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6 (Default)', contextWindow: 200_000 },
  { id: 'claude-opus-4-6', name: 'Claude Opus 4.6', contextWindow: 200_000 },
  { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', contextWindow: 200_000 },
];

export function resolveClaudeExecutable(explicitPath?: string, adapterId = 'claude'): string {
  if (explicitPath && explicitPath.trim().length > 0) {
    const trimmed = explicitPath.trim();
    if (SHELL_META_PATTERN.test(trimmed)) {
      throw new AdapterError(
        'Invalid Claude Code binary path: shell metacharacters are forbidden',
        adapterId,
        'INVALID_BINARY_PATH',
        false
      );
    }
    if (!existsSync(trimmed)) {
      throw new AdapterError(
        `Configured Claude Code CLI binary not found at "${trimmed}"`,
        adapterId,
        'BINARY_NOT_FOUND',
        false
      );
    }
    return trimmed;
  }

  const exeName = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const pathEnv = process.env.PATH ?? '';
  const pathEntries = pathEnv.split(process.platform === 'win32' ? ';' : ':').filter(Boolean);
  for (const dir of pathEntries) {
    const candidate = join(dir, exeName);
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  const extraDirs: string[] = [];
  if (process.platform === 'win32') {
    if (process.env.USERPROFILE) {
      extraDirs.push(join(process.env.USERPROFILE, '.local', 'bin'));
    }
    if (process.env.LOCALAPPDATA) {
      extraDirs.push(join(process.env.LOCALAPPDATA, 'Programs', 'claude'));
      extraDirs.push(join(process.env.LOCALAPPDATA, 'AnthropicClaude'));
    }
  } else {
    const home = process.env.HOME;
    if (home) {
      extraDirs.push(join(home, '.local', 'bin'));
    }
    extraDirs.push('/usr/local/bin');
  }

  for (const dir of extraDirs) {
    const candidate = join(dir, exeName);
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new AdapterError(
    'Claude Code CLI executable (claude) not found on PATH or standard install locations',
    adapterId,
    'BINARY_NOT_FOUND',
    false
  );
}

/**
 * Builds a stripped environment for Claude Code subprocesses.
 * Explicitly excludes unrelated provider keys; injects ANTHROPIC_API_KEY
 * ONLY when supplied through encrypted DPAPI SecretsManager config.
 */
export function createClaudeProcessEnv(explicitApiKey?: string): Record<string, string> {
  const allowedKeys = [
    'PATH',
    'SYSTEMROOT',
    'COMSPEC',
    'TEMP',
    'TMP',
    'USERPROFILE',
    'HOMEDRIVE',
    'HOMEPATH',
    'APPDATA',
    'LOCALAPPDATA',
    'HOME',
    'XDG_CONFIG_HOME',
  ];

  const env: Record<string, string> = {};
  for (const key of allowedKeys) {
    const val = process.env[key];
    if (val !== undefined) {
      env[key] = val;
    }
  }

  if (explicitApiKey && explicitApiKey.trim().length > 0) {
    env.ANTHROPIC_API_KEY = explicitApiKey.trim();
  }

  return env;
}

export function defaultRunClaudeCli(
  command: string,
  args: string[],
  env: Record<string, string>,
  timeoutMs = 8000
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        env,
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error) {
          const errObj = error as NodeJS.ErrnoException & { code?: number | string };
          if (typeof errObj.code === 'number') {
            resolve({ stdout, stderr, exitCode: errObj.code });
            return;
          }
          reject(error);
          return;
        }
        resolve({ stdout, stderr, exitCode: 0 });
      }
    );
  });
}

export function defaultSpawnClaude(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env: Record<string, string>;
    stdio: ['pipe', 'pipe', 'pipe'];
    shell: false;
  }
): ChildProcessWithoutNullStreams {
  return spawn(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: options.stdio,
    shell: false,
    windowsHide: true,
  });
}

export function parseClaudeAuthStatusOutput(stdout: string): ClaudeAuthStatusPayload | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    return {
      loggedIn: Boolean(parsed.loggedIn),
      authMethod: typeof parsed.authMethod === 'string' ? parsed.authMethod : undefined,
      apiProvider: typeof parsed.apiProvider === 'string' ? parsed.apiProvider : undefined,
      configDirectory:
        typeof parsed.configDirectory === 'string' ? parsed.configDirectory : undefined,
      email: typeof parsed.email === 'string' ? parsed.email : undefined,
    };
  } catch {
    return null;
  }
}
