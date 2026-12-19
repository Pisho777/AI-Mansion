/**
 * Quota readers — AI MANSION
 * Ask each agent's official program for its subscription limits. Nothing here starts a
 * conversation, sends a message or spends quota; sign-in stays with the agent itself.
 *
 * - Claude Code: control request `get_usage` on `claude -p --input-format stream-json`, the
 *   structured channel of the CLI (the same server data /usage and the status line's
 *   rate_limits.five_hour / seven_day show). No user message is ever written.
 * - Codex: App Server `account/read` and `account/rateLimits/read`.
 * - Antigravity: `agy usage --json`.
 */

import { createInterface } from 'node:readline';
import type { NativeAgentKind } from '@shared/types';
import { collectOutput, type AgentProcess } from '../native-agents/agent-process';
import { openCodexClient } from '../native-agents/codex-client';
import {
  normalizeAntigravityUsage,
  normalizeClaudeUsage,
  normalizeCodexRateLimits,
  type NormalizedQuota,
} from './quota-normalizers';

export interface QuotaReading extends NormalizedQuota {
  /** Official method used, recorded on the snapshot */
  source: string;
  /** E-mail the agent reported with this reading, used only for the masked label */
  accountEmail?: string;
}

export interface QuotaReadTarget {
  kind: NativeAgentKind;
  /** Another Codex sign-in, from an app account's setting */
  codexHome?: string;
}

/** Starts an authorized agent's official program in a neutral folder */
export type QuotaLauncher = (
  kind: NativeAgentKind,
  args: string[],
  options?: { codexHome?: string }
) => AgentProcess;

export const CLAUDE_USAGE_SOURCE = 'claude -p stream-json · control_request get_usage';
export const CODEX_USAGE_SOURCE = 'codex app-server · account/rateLimits/read';
export const ANTIGRAVITY_USAGE_SOURCE = 'agy usage --json';

const READ_TIMEOUT_MS = 30_000;

export class QuotaReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotaReadError';
  }
}

export async function readQuota(
  target: QuotaReadTarget,
  launch: QuotaLauncher
): Promise<QuotaReading> {
  if (target.kind === 'codex') return readCodex(target.codexHome, launch);
  if (target.kind === 'claude') return readClaude(launch);
  return readAntigravity(launch);
}

// --------------------------------------------------------------------- Codex

async function readCodex(
  codexHome: string | undefined,
  launch: QuotaLauncher
): Promise<QuotaReading> {
  const client = await openCodexClient(
    launch('codex', ['app-server'], codexHome ? { codexHome } : undefined)
  );
  try {
    const account = await client.request<{
      account: { type?: string; email?: string | null; planType?: string } | null;
    }>('account/read', { refreshToken: false });
    if (!account.account) throw new QuotaReadError('O Codex não está conectado a uma conta.');
    // Background read: the reset-credit details are not shown, so the backend skips them.
    const limits = await client.request<unknown>('account/rateLimits/read', {
      excludeResetCreditDetails: true,
    });
    return {
      ...normalizeCodexRateLimits(limits, account),
      source: CODEX_USAGE_SOURCE,
      ...(account.account.email ? { accountEmail: account.account.email } : {}),
    };
  } finally {
    client.close();
  }
}

// -------------------------------------------------------------- Antigravity

async function readAntigravity(launch: QuotaLauncher): Promise<QuotaReading> {
  const { stdout, exitCode } = await collectOutput(
    launch('antigravity', ['usage', '--json']),
    READ_TIMEOUT_MS
  );
  if (exitCode === null) throw new QuotaReadError('O Antigravity não respondeu a tempo.');
  let report: unknown;
  try {
    report = JSON.parse(stdout);
  } catch {
    throw new QuotaReadError(
      'Esta versão do Antigravity não respondeu em JSON a "agy usage --json".'
    );
  }
  const status = (report as { status?: unknown }).status;
  if (typeof status === 'string' && status !== 'SUCCESS') {
    throw new QuotaReadError(`O Antigravity respondeu ${status.slice(0, 40)} ao consultar cotas.`);
  }
  return { ...normalizeAntigravityUsage(report), source: ANTIGRAVITY_USAGE_SOURCE };
}

// -------------------------------------------------------------- Claude Code

/** Arguments of the read: no session file is kept and no MCP server of the user is started. */
export const CLAUDE_USAGE_ARGS = [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--no-session-persistence',
  '--strict-mcp-config',
];

function readClaude(launch: QuotaLauncher): Promise<QuotaReading> {
  const child = launch('claude', CLAUDE_USAGE_ARGS);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error: Error | null, value?: QuotaReading): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      if (error) reject(error);
      else resolve(value!);
    };
    const timer = setTimeout(
      () => finish(new QuotaReadError('O Claude Code não respondeu a tempo.')),
      READ_TIMEOUT_MS
    );
    createInterface({ input: child.stdout }).on('line', line => {
      if (!line.includes('"control_response"')) return;
      let message: {
        response?: { subtype?: string; request_id?: string; response?: unknown; error?: string };
      };
      try {
        message = JSON.parse(line) as typeof message;
      } catch {
        return;
      }
      const response = message.response;
      if (response?.request_id === 'init') {
        if (response.subtype === 'error') {
          finish(new QuotaReadError('O Claude Code recusou a conexão do app.'));
          return;
        }
        // Only after the CLI is ready; skip_behaviors leaves out the usage-habits report.
        write({ subtype: 'get_usage', skip_behaviors: true }, 'usage');
        return;
      }
      if (response?.request_id !== 'usage') return;
      if (response.subtype === 'error') {
        finish(
          new QuotaReadError(
            /not supported|unknown/i.test(response.error ?? '')
              ? 'Esta versão do Claude Code não informa cotas; atualize-o.'
              : 'O Claude Code não conseguiu ler as cotas desta conta.'
          )
        );
        return;
      }
      finish(null, { ...normalizeClaudeUsage(response.response), source: CLAUDE_USAGE_SOURCE });
    });
    child.stderr.resume();
    child.stdin.on('error', () => undefined);
    child.on('error', () => finish(new QuotaReadError('O Claude Code não iniciou.')));
    child.on('exit', () =>
      finish(new QuotaReadError('O Claude Code encerrou sem informar cotas.'))
    );
    const write = (request: Record<string, unknown>, id: string): void => {
      child.stdin.write(
        `${JSON.stringify({ type: 'control_request', request_id: id, request })}\n`
      );
    };
    write({ subtype: 'initialize' }, 'init');
  });
}
