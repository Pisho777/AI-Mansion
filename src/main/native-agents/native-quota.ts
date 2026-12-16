/**
 * Native quota — AI MANSION
 * Subscription limits as each agent reports them. Reading them starts no conversation and spends
 * nothing. Claude Code has no command for it, so nothing is shown rather than an estimate.
 */

import type { NativeAgentKind, NativeQuotaWindow } from '@shared/types';
import { collectOutput } from './agent-process';
import { openCodexClient } from './codex-client';
import type { AgentLauncher } from './native-sessions-service';

interface CodexWindow {
  usedPercent: number;
  windowDurationMins: number | null;
  resetsAt: number | null;
}

interface AntigravityUsageReport {
  command?: {
    data?: {
      groups?: Array<{
        name: string;
        buckets?: Array<{ window: string; remaining_fraction: number; reset_time?: string }>;
      }>;
    };
  };
}

const ANTIGRAVITY_WINDOWS: Record<string, number> = { '5h': 300, weekly: 10_080 };

export async function readNativeQuota(
  kind: NativeAgentKind,
  launch: AgentLauncher
): Promise<NativeQuotaWindow[]> {
  if (kind === 'codex') {
    const client = await openCodexClient(launch('codex', ['app-server']));
    try {
      const { rateLimits } = await client.request<{
        rateLimits: { primary: CodexWindow | null; secondary: CodexWindow | null };
      }>('account/rateLimits/read');
      return [rateLimits.primary, rateLimits.secondary]
        .filter((window): window is CodexWindow => window !== null)
        .map(window => ({
          usedPercent: Math.round(window.usedPercent),
          windowMinutes: window.windowDurationMins ?? undefined,
          resetsAt: window.resetsAt === null ? undefined : window.resetsAt * 1000,
        }));
    } finally {
      client.close();
    }
  }
  if (kind !== 'antigravity') return [];

  const { stdout } = await collectOutput(launch('antigravity', ['usage', '--json']));
  let report: AntigravityUsageReport;
  try {
    report = JSON.parse(stdout) as AntigravityUsageReport;
  } catch {
    return [];
  }
  return (report.command?.data?.groups ?? []).flatMap(group =>
    (group.buckets ?? []).map(bucket => ({
      group: group.name,
      usedPercent: Math.round((1 - bucket.remaining_fraction) * 100),
      windowMinutes: ANTIGRAVITY_WINDOWS[bucket.window],
      resetsAt: bucket.reset_time ? Date.parse(bucket.reset_time) : undefined,
    }))
  );
}
