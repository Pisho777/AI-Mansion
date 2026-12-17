import type { ContextUsage, NativeQuotaWindow } from '@shared/types';

/** From here on the user should know before sending the next message. */
export const USAGE_WARNING_PERCENT = 80;

function windowName(minutes: number | undefined): string {
  if (minutes === undefined) return 'Limite';
  if (minutes === 10_080) return 'Semana';
  return minutes % 1440 === 0 && minutes > 1440
    ? `${minutes / 1440} dias`
    : `${minutes / 60} horas`;
}

export function describeQuota(quota: NativeQuotaWindow): { text: string; warning: boolean } {
  const reset = quota.resetsAt
    ? ` · renova ${new Date(quota.resetsAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`
    : '';
  return {
    text: `${quota.group ? `${quota.group}, ` : ''}${windowName(quota.windowMinutes)}: ${quota.usedPercent}% usado${reset}`,
    warning: quota.usedPercent >= USAGE_WARNING_PERCENT,
  };
}

/** Context of the newest answer that reported it; message metadata is untyped stored JSON. */
export function describeContext(
  messages: Array<{ metadata?: Record<string, unknown> }>
): { percent: number; warning: boolean } | null {
  for (const message of [...messages].reverse()) {
    const context = message.metadata?.context as Partial<ContextUsage> | undefined;
    if (!context?.used || !context.size) continue;
    const percent = Math.min(100, Math.round((context.used / context.size) * 100));
    return { percent, warning: percent >= USAGE_WARNING_PERCENT };
  }
  return null;
}
