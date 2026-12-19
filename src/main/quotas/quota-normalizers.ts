/**
 * Quota normalizers — AI MANSION
 * Turn each provider's official answer into the unified AccountQuotaSnapshot contract.
 * Pure functions: no process, no clock, no I/O, so they are tested with recorded shapes.
 *
 * Every field is read defensively: versions of the same agent send different fields, and a
 * field that is missing stays missing (never 0).
 */

import type { QuotaLimit, QuotaPlan, QuotaProviderId } from '@shared/types';

export interface NormalizedQuota {
  plan?: QuotaPlan;
  limits: QuotaLimit[];
  notes: string[];
}

type Json = Record<string, unknown>;

const FIVE_HOURS_S = 5 * 3600;
const DAY_S = 86_400;
const WEEK_S = 7 * DAY_S;

function obj(value: unknown): Json | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function oneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function clampPercent(value: number): number {
  return oneDecimal(Math.min(100, Math.max(0, value)));
}

/** Used and remaining from a used share; both always add up to 100. */
function fromUsed(used: number | undefined): Pick<QuotaLimit, 'usedPercent' | 'remainingPercent'> {
  if (used === undefined) return {};
  const usedPercent = clampPercent(used);
  return { usedPercent, remainingPercent: oneDecimal(100 - usedPercent) };
}

function fromRemaining(
  remaining: number | undefined
): Pick<QuotaLimit, 'usedPercent' | 'remainingPercent'> {
  if (remaining === undefined) return {};
  const remainingPercent = clampPercent(remaining);
  return { remainingPercent, usedPercent: oneDecimal(100 - remainingPercent) };
}

function isoFromEpochSeconds(value: unknown): string | undefined {
  const seconds = num(value);
  return seconds === undefined || seconds <= 0 ? undefined : new Date(seconds * 1000).toISOString();
}

function isoFromString(value: unknown): string | undefined {
  const text = str(value);
  if (!text) return undefined;
  const time = Date.parse(text);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

/** Window name from its length, in the app's language. */
export function windowLabel(durationSeconds: number | undefined): string {
  if (durationSeconds === undefined) return 'Limite';
  if (durationSeconds === FIVE_HOURS_S) return 'Janela de 5 horas';
  if (durationSeconds === DAY_S) return 'Limite diário';
  if (durationSeconds === WEEK_S) return 'Limite semanal';
  if (durationSeconds % DAY_S === 0) return `Janela de ${durationSeconds / DAY_S} dias`;
  const hours = oneDecimal(durationSeconds / 3600);
  return hours === 1 ? 'Janela de 1 hora' : `Janela de ${hours} horas`;
}

function planName(provider: QuotaProviderId, raw: string | undefined): QuotaPlan | undefined {
  if (!raw || raw === 'unknown') return undefined;
  const pretty = raw
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map(part => part[0]!.toUpperCase() + part.slice(1))
    .join(' ');
  const brand = provider === 'claude' ? 'Claude' : provider === 'codex' ? 'ChatGPT' : 'Google';
  return { name: `${brand} ${pretty}`, tier: raw, source: 'official' };
}

// ============================================================================
// Claude Code — control request `get_usage` of `claude -p --input-format stream-json`
// The same server data as /usage and the status line's rate_limits.five_hour / seven_day.
// ============================================================================

const CLAUDE_SEVERITIES = new Set(['normal', 'warning', 'critical']);

/** Old and new field names of the per-model weekly limits, beside five_hour and seven_day */
const CLAUDE_WINDOWS: Array<{ key: string; id: string; label: string; seconds: number }> = [
  { key: 'five_hour', id: 'five_hour', label: 'Janela de 5 horas', seconds: FIVE_HOURS_S },
  { key: 'seven_day', id: 'seven_day', label: 'Limite semanal', seconds: WEEK_S },
];
const CLAUDE_MODEL_WINDOWS: Array<{ key: string; model: string }> = [
  { key: 'seven_day_opus', model: 'Opus' },
  { key: 'seven_day_sonnet', model: 'Sonnet' },
];

function claudeScopeLabel(scope: unknown): string | undefined {
  const scoped = obj(scope);
  if (!scoped) return str(scope);
  return (
    str(scoped.display_name) ??
    str(scoped.label) ??
    str(scoped.name) ??
    str(scoped.model) ??
    str(scoped.id)
  );
}

function claudeRow(row: Json, index: number): QuotaLimit | null {
  const kind = str(row.kind);
  const percent = num(row.percent_precise) ?? num(row.percent);
  const resetsAt = isoFromString(row.resets_at);
  const severity = str(row.severity);
  const providerSeverity =
    severity && CLAUDE_SEVERITIES.has(severity)
      ? (severity as QuotaLimit['providerSeverity'])
      : undefined;
  const base = {
    ...fromUsed(percent),
    ...(resetsAt ? { resetsAt } : {}),
    ...(providerSeverity ? { providerSeverity } : {}),
    source: 'official' as const,
  };
  if (kind === 'session') {
    return {
      id: 'five_hour',
      label: 'Janela de 5 horas',
      scope: 'account',
      window: { durationSeconds: FIVE_HOURS_S, type: 'rolling' },
      ...base,
    };
  }
  if (kind === 'weekly_all') {
    return {
      id: 'seven_day',
      label: 'Limite semanal',
      scope: 'account',
      window: { durationSeconds: WEEK_S, type: 'rolling' },
      ...base,
    };
  }
  if (kind === 'weekly_scoped') {
    const label = claudeScopeLabel(row.scope) ?? `Grupo ${index + 1}`;
    return {
      id: `seven_day:${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      label: 'Limite semanal',
      scope: 'model_group',
      groupLabel: label,
      window: { durationSeconds: WEEK_S, type: 'rolling' },
      ...base,
    };
  }
  return null;
}

function claudeWindow(
  raw: Json,
  id: string,
  label: string,
  seconds: number,
  groupLabel?: string
): QuotaLimit | null {
  const used = num(raw.utilization_precise) ?? num(raw.utilization) ?? num(raw.used_percentage);
  const resetsAt = isoFromString(raw.resets_at) ?? isoFromEpochSeconds(raw.resets_at);
  if (used === undefined && !resetsAt) return null;
  return {
    id,
    label,
    scope: groupLabel ? 'model' : 'account',
    ...(groupLabel ? { groupLabel } : {}),
    window: { durationSeconds: seconds, type: 'rolling' },
    ...fromUsed(used),
    ...(resetsAt ? { resetsAt } : {}),
    source: 'official',
  };
}

export function normalizeClaudeUsage(response: unknown): NormalizedQuota {
  const root = obj(response) ?? {};
  const notes: string[] = [];
  const plan = planName('claude', str(root.subscription_type));
  if (!plan) notes.push('O Claude Code não informou o plano desta conta.');

  const rateLimits = obj(root.rate_limits);
  if (root.rate_limits_available === false || !rateLimits) {
    notes.push(
      'O Claude Code não disponibiliza limites para esta conta (disponíveis apenas em assinaturas do claude.ai).'
    );
    return { ...(plan ? { plan } : {}), limits: [], notes };
  }

  const limits: QuotaLimit[] = [];
  const rows = Array.isArray(rateLimits.limits) ? rateLimits.limits : [];
  rows.forEach((row, index) => {
    const limit = obj(row) ? claudeRow(row as Json, index) : null;
    if (limit && !limits.some(l => l.id === limit.id)) limits.push(limit);
  });

  // Older versions only send the fixed windows; the rows above, when present, are the same quotas.
  if (limits.length === 0) {
    for (const window of CLAUDE_WINDOWS) {
      const raw = obj(rateLimits[window.key]);
      const limit = raw && claudeWindow(raw, window.id, window.label, window.seconds);
      if (limit) limits.push(limit);
    }
  }
  for (const window of CLAUDE_MODEL_WINDOWS) {
    const raw = obj(rateLimits[window.key]);
    const id = `seven_day:${window.model.toLowerCase()}`;
    if (!raw || limits.some(l => l.id === id)) continue;
    const limit = claudeWindow(raw, id, 'Limite semanal', WEEK_S, window.model);
    if (limit) limits.push(limit);
  }

  if (limits.length === 0) notes.push('O Claude Code ainda não informou o uso desta conta.');
  return { ...(plan ? { plan } : {}), limits, notes };
}

// ============================================================================
// Codex — App Server `account/read` and `account/rateLimits/read`
// ============================================================================

const CODEX_REACHED: Record<string, string> = {
  rate_limit_reached: 'O Codex informa que o limite de uso foi atingido.',
  workspace_owner_credits_depleted: 'Os créditos do workspace acabaram.',
  workspace_member_credits_depleted: 'Os créditos do workspace acabaram.',
  workspace_owner_usage_limit_reached: 'O workspace atingiu o limite de uso.',
  workspace_member_usage_limit_reached: 'O workspace atingiu o limite de uso.',
};

function codexWindow(
  raw: Json,
  snapshotId: string,
  slot: 'primary' | 'secondary',
  group: { scope: QuotaLimit['scope']; label?: string; models?: string[] }
): QuotaLimit | null {
  const used = num(raw.usedPercent);
  const minutes = num(raw.windowDurationMins);
  const seconds = minutes && minutes > 0 ? Math.round(minutes * 60) : undefined;
  const resetsAt = isoFromEpochSeconds(raw.resetsAt);
  if (used === undefined && !resetsAt) return null;
  return {
    id: `${snapshotId}:${slot}`,
    label: windowLabel(seconds),
    scope: group.scope,
    ...(group.label ? { groupLabel: group.label } : {}),
    ...(group.models?.length ? { modelIds: group.models } : {}),
    window: { ...(seconds ? { durationSeconds: seconds } : {}), type: 'rolling' },
    ...fromUsed(used),
    ...(resetsAt ? { resetsAt } : {}),
    source: 'official',
  };
}

export function normalizeCodexRateLimits(response: unknown, account?: unknown): NormalizedQuota {
  const root = obj(response) ?? {};
  const notes: string[] = [];
  const accountInfo = obj(obj(account)?.account);

  const byId = obj(root.rateLimitsByLimitId);
  const snapshots = (
    byId && Object.keys(byId).length > 0 ? Object.values(byId) : [root.rateLimits]
  ).flatMap(value => (obj(value) ? [value as Json] : []));

  const planRaw =
    str(accountInfo?.planType) ?? snapshots.map(s => str(s.planType)).find(Boolean) ?? undefined;
  const plan = planName('codex', planRaw);
  if (!plan) {
    notes.push(
      accountInfo?.type === 'apiKey'
        ? 'Conta do Codex por chave de API: sem plano de assinatura.'
        : 'O Codex não informou o plano desta conta.'
    );
  }

  const limits: QuotaLimit[] = [];
  snapshots.forEach((snapshot, index) => {
    const limitId = str(snapshot.limitId) ?? (index === 0 ? 'codex' : `limit-${index}`);
    const model = str(snapshot.normalModelSlug);
    const group =
      limitId === 'codex'
        ? { scope: 'account' as const }
        : {
            scope: 'model_group' as const,
            label: str(snapshot.limitName) ?? model ?? limitId,
            models: model ? [model] : undefined,
          };
    for (const slot of ['primary', 'secondary'] as const) {
      const raw = obj(snapshot[slot]);
      const limit = raw && codexWindow(raw, limitId, slot, group);
      if (limit && !limits.some(l => l.id === limit.id)) limits.push(limit);
    }
    const reached = str(snapshot.rateLimitReachedType);
    if (reached) notes.push(CODEX_REACHED[reached] ?? 'O Codex informa um limite atingido.');
  });

  if (root.ordinaryUsageAllowed === false) {
    notes.push('O Codex informa que o uso incluído no plano está bloqueado no momento.');
  }
  if (limits.length === 0) notes.push('O Codex não informou limites para esta conta.');
  return { ...(plan ? { plan } : {}), limits, notes: [...new Set(notes)] };
}

// ============================================================================
// Antigravity — `agy usage --json`
// ============================================================================

const ANTIGRAVITY_WINDOWS: Record<string, number> = { '5h': FIVE_HOURS_S, weekly: WEEK_S };

function antigravityModels(description: string | undefined): string[] | undefined {
  const list = description?.match(/:\s*(.+)$/)?.[1];
  const models = list
    ?.split(',')
    .map(name => name.trim())
    .filter(Boolean);
  return models?.length ? models.slice(0, 64) : undefined;
}

export function normalizeAntigravityUsage(report: unknown): NormalizedQuota {
  const data = obj(obj(obj(report)?.command)?.data);
  const notes = ['O Antigravity não informa o plano da conta pela linha de comando.'];
  const groups = Array.isArray(data?.groups) ? data.groups : [];
  const limits: QuotaLimit[] = [];

  groups.forEach((rawGroup, groupIndex) => {
    const group = obj(rawGroup);
    if (!group) return;
    const groupLabel = str(group.name) ?? `Grupo ${groupIndex + 1}`;
    const modelIds = antigravityModels(str(group.description));
    const buckets = Array.isArray(group.buckets) ? group.buckets : [];
    buckets.forEach((rawBucket, bucketIndex) => {
      const bucket = obj(rawBucket);
      if (!bucket) return;
      const window = str(bucket.window);
      const seconds = window ? ANTIGRAVITY_WINDOWS[window] : undefined;
      const fraction = num(bucket.remaining_fraction);
      const resetsAt = isoFromString(bucket.reset_time);
      const id =
        str(bucket.id) ?? `${groupLabel.toLowerCase().replace(/\s+/g, '-')}:${bucketIndex}`;
      if (limits.some(l => l.id === id)) return;
      limits.push({
        id,
        label: windowLabel(seconds),
        scope: 'model_group',
        groupLabel,
        ...(modelIds ? { modelIds } : {}),
        window: { ...(seconds ? { durationSeconds: seconds } : {}), type: 'rolling' },
        ...fromRemaining(fraction === undefined ? undefined : fraction * 100),
        ...(resetsAt ? { resetsAt } : {}),
        ...(bucket.disabled === true ? { inactive: true } : {}),
        ...(str(bucket.description) ? { note: str(bucket.description)!.slice(0, 400) } : {}),
        source: 'official',
      });
    });
  });

  if (limits.length === 0) notes.push('O Antigravity não informou cotas para esta conta.');
  return { limits, notes };
}
