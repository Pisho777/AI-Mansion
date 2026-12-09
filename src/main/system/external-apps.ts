/**
 * External applications — availability diagnostics and launch shortcuts.
 *
 * Only fixed, well-known install locations and PATH lookups are used; no
 * command line is ever built from user input, and launches use spawn without
 * a shell. Loopback HTTP endpoints (Hermes, Ollama, LM Studio server) are
 * probed with short timeouts.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { ExternalAppAvailability } from '@shared/types';

export type ExternalAppId = ExternalAppAvailability['appId'];

export interface ExternalAppsContext {
  env?: NodeJS.ProcessEnv;
  hermesBaseUrl?: string;
  ollamaBaseUrl?: string;
  lmstudioBaseUrl?: string;
  codexBinaryPath?: string;
  claudeBinaryPath?: string;
  antigravityBinaryPath?: string;
  exists?: (p: string) => boolean;
  fetchFn?: typeof fetch;
}

function findOnPath(names: string[], env: NodeJS.ProcessEnv, exists: (p: string) => boolean) {
  const dirs = (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const full = join(dir, name);
      if (exists(full)) return full;
    }
  }
  return null;
}

async function probe(url: string, fetchFn: typeof fetch, timeoutMs = 1500): Promise<boolean> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { signal: ctrl.signal });
    return res.status < 500;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

function isLoopback(url: string): boolean {
  try {
    const u = new URL(url);
    return ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

export function externalAppLocations(
  ctx: ExternalAppsContext = {}
): Record<ExternalAppId, string | null> {
  const env = ctx.env ?? process.env;
  const exists = ctx.exists ?? existsSync;
  const local = env.LOCALAPPDATA ?? '';
  const firstExisting = (...paths: Array<string | undefined | null>) =>
    paths.find((p): p is string => Boolean(p) && exists(p as string)) ?? null;

  const home = env.USERPROFILE ?? env.HOME ?? '';
  const roaming = env.APPDATA ?? '';
  const programFiles = env.ProgramFiles ?? 'C:\\Program Files';

  return {
    hermes: null,
    codex:
      firstExisting(ctx.codexBinaryPath) ??
      findOnPath(['codex.cmd', 'codex.exe', 'codex'], env, exists) ??
      firstExisting(
        roaming ? join(roaming, 'npm', 'codex.cmd') : null,
        local ? join(local, 'Programs', 'codex', 'codex.exe') : null
      ),
    antigravity:
      firstExisting(
        ctx.antigravityBinaryPath,
        join(local, 'Programs', 'antigravity', 'Antigravity.exe')
      ) ?? findOnPath(['agy.cmd', 'agy.exe'], env, exists),
    lmstudio: firstExisting(
      join(local, 'Programs', 'LM Studio', 'LM Studio.exe'),
      join(local, 'Programs', 'lm-studio', 'LM Studio.exe'),
      join(programFiles, 'LM Studio', 'LM Studio.exe'),
      // The `lms` CLI that LM Studio installs: proves the install even when the app
      // lives elsewhere; the local server state is probed separately.
      home ? join(home, '.lmstudio', 'bin', 'lms.exe') : null
    ),
    ollama:
      firstExisting(
        join(local, 'Programs', 'Ollama', 'ollama app.exe'),
        join(local, 'Programs', 'Ollama', 'ollama.exe')
      ) ?? findOnPath(['ollama.exe'], env, exists),
    claude:
      firstExisting(ctx.claudeBinaryPath) ??
      findOnPath(['claude.cmd', 'claude.exe', 'claude'], env, exists) ??
      // Same extra locations the Claude Code adapter probes (native installer).
      firstExisting(
        home ? join(home, '.local', 'bin', 'claude.exe') : null,
        local ? join(local, 'Programs', 'claude', 'claude.exe') : null,
        local ? join(local, 'AnthropicClaude', 'claude.exe') : null
      ),
  };
}

export async function detectExternalApps(
  ctx: ExternalAppsContext = {}
): Promise<ExternalAppAvailability[]> {
  const fetchFn = ctx.fetchFn ?? fetch;
  const loc = externalAppLocations(ctx);
  const hermesUrl = (ctx.hermesBaseUrl ?? 'http://127.0.0.1:8642').replace(/\/$/, '');
  const ollamaUrl = (ctx.ollamaBaseUrl ?? 'http://127.0.0.1:11434').replace(/\/$/, '');
  const lmsUrl = (ctx.lmstudioBaseUrl ?? 'http://127.0.0.1:1234').replace(/\/$/, '');

  const [hermesUp, ollamaUp, lmsUp] = await Promise.all([
    isLoopback(hermesUrl) ? probe(`${hermesUrl}/health`, fetchFn) : Promise.resolve(false),
    isLoopback(ollamaUrl) ? probe(`${ollamaUrl}/api/version`, fetchFn) : Promise.resolve(false),
    isLoopback(lmsUrl) ? probe(`${lmsUrl}/v1/models`, fetchFn) : Promise.resolve(false),
  ]);

  return [
    {
      appId: 'hermes',
      label: 'Hermes Agent',
      installed: hermesUp,
      location: hermesUrl,
      canOpen: hermesUp && isLoopback(hermesUrl),
      detail: hermesUp ? `API respondendo em ${hermesUrl}` : `API não respondeu em ${hermesUrl}`,
    },
    {
      appId: 'codex',
      label: 'Codex CLI',
      installed: Boolean(loc.codex),
      location: loc.codex,
      canOpen: Boolean(loc.codex),
      detail: loc.codex ? `Encontrado em ${loc.codex}` : 'codex não encontrado no PATH',
    },
    {
      appId: 'antigravity',
      label: 'Antigravity',
      installed: Boolean(loc.antigravity),
      location: loc.antigravity,
      canOpen: Boolean(loc.antigravity?.toLowerCase().endsWith('antigravity.exe')),
      detail: loc.antigravity ? `Encontrado em ${loc.antigravity}` : 'Antigravity não encontrado',
    },
    {
      appId: 'claude',
      label: 'Claude Code CLI',
      installed: Boolean(loc.claude),
      location: loc.claude,
      canOpen: Boolean(loc.claude),
      detail: loc.claude ? `Encontrado em ${loc.claude}` : 'claude não encontrado no PATH',
    },
    {
      appId: 'ollama',
      label: 'Ollama',
      installed: Boolean(loc.ollama) || ollamaUp,
      location: loc.ollama ?? ollamaUrl,
      canOpen: Boolean(loc.ollama),
      detail: ollamaUp
        ? `Servidor respondendo em ${ollamaUrl}`
        : loc.ollama
          ? `Instalado em ${loc.ollama}, servidor parado`
          : 'Ollama não encontrado',
    },
    {
      appId: 'lmstudio',
      label: 'LM Studio',
      installed: Boolean(loc.lmstudio) || lmsUp,
      location: loc.lmstudio ?? lmsUrl,
      canOpen: Boolean(loc.lmstudio),
      detail: lmsUp
        ? `Servidor local respondendo em ${lmsUrl}`
        : loc.lmstudio
          ? `Instalado em ${loc.lmstudio}, servidor local desligado`
          : 'LM Studio não encontrado',
    },
  ];
}

export interface OpenExternalAppDeps {
  openPath: (p: string) => Promise<string>;
  openExternal: (url: string) => Promise<void>;
}

/** Opens the external application (or its folder / local web UI). */
export async function openExternalApp(
  appId: ExternalAppId,
  deps: OpenExternalAppDeps,
  ctx: ExternalAppsContext = {}
): Promise<{ success: boolean; error?: string }> {
  const loc = externalAppLocations(ctx);
  const launch = (exe: string) => {
    const child = spawn(exe, [], { detached: true, stdio: 'ignore', shell: false });
    child.on('error', () => undefined);
    child.unref();
  };
  switch (appId) {
    case 'hermes': {
      const url = (ctx.hermesBaseUrl ?? 'http://127.0.0.1:8642').replace(/\/$/, '');
      if (!isLoopback(url))
        return { success: false, error: 'Endpoint Hermes fora de loopback bloqueado' };
      await deps.openExternal(`${url}/docs`);
      return { success: true };
    }
    case 'antigravity':
    case 'lmstudio':
    case 'ollama': {
      const exe = loc[appId];
      if (!exe) return { success: false, error: `${appId} não encontrado neste computador` };
      // CLIs such as lms.exe are not launched blindly: their folder is opened instead.
      if (exe.toLowerCase().endsWith('.exe') && !/[\\/](lms|ollama)\.exe$/i.test(exe)) {
        launch(exe);
        return { success: true };
      }
      const r = await deps.openPath(dirname(exe));
      return r ? { success: false, error: r } : { success: true };
    }
    case 'codex':
    case 'claude': {
      const exe = loc[appId];
      if (!exe) return { success: false, error: `${appId} não encontrado no PATH` };
      // CLIs are opened as folders; they are driven by the mansion through their adapters.
      const r = await deps.openPath(dirname(exe));
      return r ? { success: false, error: r } : { success: true };
    }
    default:
      return { success: false, error: 'Aplicativo desconhecido' };
  }
}
