/**
 * Quota overview model — AI MANSION
 * How the provider quotas are graded and summarized on screen. Pure functions, so the visual
 * rules (thresholds, states, counts) are tested without rendering.
 *
 * Percentages of different providers are never added or averaged: each limit is its own.
 */

import type {
  AccountQuotaSnapshot,
  QuotaAccountView,
  QuotaLimit,
  QuotaOverview,
  QuotaThresholds,
} from '@shared/types';
import type { StatusTone } from '../ui';

export type LimitLevel = 'normal' | 'warning' | 'critical' | 'exhausted' | 'inactive' | 'unknown';

export type AccountVisualState =
  | 'normal'
  | 'warning'
  | 'critical'
  | 'exhausted'
  | 'refreshing'
  | 'stale'
  | 'unavailable'
  | 'error';

export const LIMIT_LEVEL_LABEL: Record<LimitLevel, string> = {
  normal: 'Normal',
  warning: 'Atenção',
  critical: 'Crítico',
  exhausted: 'Esgotado',
  inactive: 'Não se aplica agora',
  unknown: 'Uso não informado',
};

export const ACCOUNT_STATE_META: Record<AccountVisualState, { label: string; tone: StatusTone }> = {
  normal: { label: 'Normal', tone: 'success' },
  warning: { label: 'Próximo do limite', tone: 'warning' },
  critical: { label: 'Limite crítico', tone: 'warning' },
  exhausted: { label: 'Esgotado', tone: 'error' },
  refreshing: { label: 'Atualizando', tone: 'info' },
  stale: { label: 'Desatualizado', tone: 'neutral' },
  unavailable: { label: 'Indisponível', tone: 'neutral' },
  error: { label: 'Erro na consulta', tone: 'error' },
};

const LEVEL_RANK: Record<LimitLevel, number> = {
  unknown: 0,
  inactive: 0,
  normal: 1,
  warning: 2,
  critical: 3,
  exhausted: 4,
};

/**
 * Grade one limit. The provider's own grade, when it sends one, can raise the level (it knows
 * things the percentage does not) but never lower it. Only a spent limit is "exhausted" (red).
 */
export function limitLevel(limit: QuotaLimit, thresholds: QuotaThresholds): LimitLevel {
  if (limit.inactive) return 'inactive';
  const used =
    limit.usedPercent ??
    (limit.remainingPercent !== undefined ? 100 - limit.remainingPercent : undefined);
  if (used === undefined) return 'unknown';
  let level: LimitLevel =
    used >= 100
      ? 'exhausted'
      : used >= thresholds.criticalPercent
        ? 'critical'
        : used >= thresholds.warningPercent
          ? 'warning'
          : 'normal';
  const provider = limit.providerSeverity;
  if (provider === 'critical' && LEVEL_RANK[level] < LEVEL_RANK.critical) level = 'critical';
  if (provider === 'warning' && LEVEL_RANK[level] < LEVEL_RANK.warning) level = 'warning';
  return level;
}

export function limitBarTone(level: LimitLevel): 'gold' | 'warning' | 'danger' | 'success' {
  if (level === 'exhausted') return 'danger';
  if (level === 'warning' || level === 'critical') return 'warning';
  return 'gold';
}

export function worstLevel(
  snapshot: AccountQuotaSnapshot | null,
  thresholds: QuotaThresholds
): LimitLevel {
  let worst: LimitLevel = 'unknown';
  for (const limit of snapshot?.limits ?? []) {
    const level = limitLevel(limit, thresholds);
    if (LEVEL_RANK[level] > LEVEL_RANK[worst]) worst = level;
  }
  return worst;
}

export function accountVisualState(
  account: QuotaAccountView,
  thresholds: QuotaThresholds
): AccountVisualState {
  if (account.refreshing) return 'refreshing';
  const snapshot = account.snapshot;
  if (account.blockedReason !== undefined || !snapshot) return 'unavailable';
  if (snapshot.status === 'error') return 'error';
  if (snapshot.status === 'stale') return 'stale';
  if (snapshot.status === 'unavailable') return 'unavailable';
  const worst = worstLevel(snapshot, thresholds);
  if (worst === 'exhausted' || worst === 'critical' || worst === 'warning') return worst;
  return 'normal';
}

export interface QuotaSummary {
  connected: number;
  withQuota: number;
  nearLimit: number;
  staleOrUnavailable: number;
  lastSyncAt?: string;
}

export function summarize(overview: QuotaOverview): QuotaSummary {
  let connected = 0;
  let withQuota = 0;
  let nearLimit = 0;
  let staleOrUnavailable = 0;
  for (const account of overview.accounts) {
    if (account.authState === 'signed_in') connected += 1;
    const snapshot = account.snapshot;
    const readable =
      !account.blockedReason &&
      snapshot !== null &&
      (snapshot.status === 'available' || snapshot.status === 'partial') &&
      snapshot.limits.length > 0;
    if (readable) withQuota += 1;
    else staleOrUnavailable += 1;
    const worst = readable ? worstLevel(snapshot, overview.thresholds) : 'unknown';
    if (worst === 'warning' || worst === 'critical' || worst === 'exhausted') nearLimit += 1;
  }
  return {
    connected,
    withQuota,
    nearLimit,
    staleOrUnavailable,
    ...(overview.lastSyncAt ? { lastSyncAt: overview.lastSyncAt } : {}),
  };
}

/** Limits of the account level first, then each model group together, in the provider's order */
export function groupLimits(limits: QuotaLimit[]): Array<{ group?: string; limits: QuotaLimit[] }> {
  const groups: Array<{ group?: string; limits: QuotaLimit[] }> = [];
  for (const limit of limits) {
    const key = limit.scope === 'account' ? undefined : (limit.groupLabel ?? 'Modelos');
    const existing = groups.find(g => g.group === key);
    if (existing) existing.limits.push(limit);
    else groups.push({ group: key, limits: [limit] });
  }
  return groups.sort((a, b) => (a.group === undefined ? -1 : b.group === undefined ? 1 : 0));
}

export function formatPercent(value: number | undefined): string {
  if (value === undefined) return '—';
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
}

/** "renova em 2 h 15 min (19/12 20:40)"; nothing when the provider did not say */
export function formatReset(resetsAt: string | undefined, now = Date.now()): string | undefined {
  if (!resetsAt) return undefined;
  const at = Date.parse(resetsAt);
  if (Number.isNaN(at)) return undefined;
  const absolute = new Date(at).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const diff = at - now;
  if (diff <= 0) return `renovação prevista para ${absolute}`;
  const minutes = Math.round(diff / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const relative =
    days > 0 ? `${days} d ${hours} h` : hours > 0 ? `${hours} h ${mins} min` : `${mins} min`;
  return `renova em ${relative} (${absolute})`;
}

export function formatWhen(iso: string | undefined, now = Date.now()): string {
  if (!iso) return 'nunca';
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return 'nunca';
  const minutes = Math.round((now - at) / 60_000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return new Date(at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export const AUTH_LABEL: Record<QuotaAccountView['authState'], string> = {
  signed_in: 'Conectada',
  signed_out: 'Sem login',
  not_authorized: 'Uso não autorizado',
  not_installed: 'Não instalado',
  unknown: 'Login não confirmado',
};
