/**
 * Native session helpers — AI MANSION
 * Shared by the agents that own their conversation history (Claude Code, Codex, Antigravity).
 * The stored history is only handed over when a conversation must start a new native session;
 * a resumed session already has it, so sending it again would just spend tokens.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SessionConfig } from '@shared/types';
import { AdapterError } from '@shared/utils';

const MAX_HANDOFF_CHARS = 6000;
const MAX_HANDOFF_MESSAGE_CHARS = 1500;

export function metadataString(config: SessionConfig, key: string): string | undefined {
  const value = config.metadata?.[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function samePath(a: string, b: string): boolean {
  const left = resolve(a);
  const right = resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/**
 * A native session belongs to one agent and one folder. It cannot be reused when the runtime says
 * the agent changed, or when the agent was moved to another folder.
 */
export function needsFreshNativeSession(config: SessionConfig, nativeCwd?: string): boolean {
  if (config.metadata?.freshNativeSession === true) return true;
  return Boolean(config.cwd && nativeCwd && !samePath(config.cwd, nativeCwd));
}

/** Folder for a new native session: the agent's own, else the account default. */
export function resolveNativeCwd(
  config: SessionConfig,
  accountCwd: string | undefined,
  adapterId: string
): string {
  const cwd = config.cwd ?? accountCwd ?? process.cwd();
  if (!existsSync(cwd)) {
    throw new AdapterError(
      `A pasta de trabalho configurada não existe: ${cwd}`,
      adapterId,
      'WORKDIR_NOT_FOUND',
      false
    );
  }
  return cwd;
}

/** Compact transcript of the most recent stored messages, newest kept first when over the cap. */
export function buildHistoryHandoff(config: SessionConfig): string | undefined {
  const raw = config.metadata?.priorHistory;
  if (!Array.isArray(raw)) return undefined;
  const lines: string[] = [];
  let used = 0;
  for (const item of [...(raw as Array<{ role?: unknown; content?: unknown }>)].reverse()) {
    if (typeof item.content !== 'string' || item.content.trim().length === 0) continue;
    if (item.role !== 'user' && item.role !== 'assistant') continue;
    const text = item.content.trim();
    const clipped =
      text.length > MAX_HANDOFF_MESSAGE_CHARS
        ? `${text.slice(0, MAX_HANDOFF_MESSAGE_CHARS)} [...]`
        : text;
    const line = `${item.role === 'user' ? 'Usuário' : 'Assistente'}: ${clipped}`;
    if (used + line.length > MAX_HANDOFF_CHARS) break;
    used += line.length;
    lines.unshift(line);
  }
  return lines.length > 0 ? lines.join('\n\n') : undefined;
}

export function withHistoryHandoff(message: string, handoff: string | undefined): string {
  if (!handoff) return message;
  return `[Histórico recente desta conversa, para continuidade]\n${handoff}\n\n[Mensagem atual]\n${message}`;
}
