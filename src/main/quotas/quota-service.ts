/**
 * Provider Quota Service — AI MANSION
 * Keeps the subscription limits of every signed-in account of Claude Code, Codex and
 * Antigravity, read from each agent's official program.
 *
 * - One account per sign-in: the agent's default sign-in, plus one per separate Codex home
 *   folder configured on an app account. App accounts on the same sign-in share one quota.
 * - Reads are cached, deduplicated per account and refreshed every few minutes (and on demand),
 *   never per render and never inside an agent's turn.
 * - A failed read keeps the last valid reading, marked stale. A reading of another identity on
 *   the same sign-in replaces the old one instead of being merged into it.
 * - The renderer only receives the masked label and the normalized limits.
 */

import { createHash } from 'node:crypto';
import type {
  AccountQuotaSnapshot,
  AgentConsumptionView,
  NativeAgentKind,
  NativeAgentStatus,
  NativeQuotaWindow,
  QuotaAccountView,
  QuotaAuthState,
  QuotaOverview,
  QuotaRefreshResult,
  QuotaSnapshotStatus,
  QuotaThresholds,
  UsageRecord,
} from '@shared/types';
import { accountQuotaSnapshotSchema } from '@shared/schemas';
import type { QuotaReadTarget, QuotaReading } from './quota-readers';

export const DEFAULT_QUOTA_REFRESH_MS = 5 * 60_000;
/** Automatic reads of one account never come closer than this; manual reads may. */
export const MIN_AUTO_READ_GAP_MS = 60_000;
/** A reading older than this many refresh periods is shown as stale even without a failure */
export const STALE_AFTER_PERIODS = 3;
/** Internal consumption shown per account covers this period */
export const CONSUMPTION_PERIOD_MS = 7 * 24 * 3600_000;

export const DEFAULT_QUOTA_THRESHOLDS: QuotaThresholds = {
  warningPercent: 80,
  criticalPercent: 90,
};

const PROVIDER_NAMES: Record<NativeAgentKind, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
};

export interface QuotaProviderConfig {
  id: string;
  adapterId: string;
  providerKind: string;
  name: string;
  settings: Record<string, unknown>;
}

export interface QuotaSnapshotStore {
  listSnapshots(): Array<{ accountKey: string; snapshot: AccountQuotaSnapshot }>;
  saveSnapshot(accountKey: string, snapshot: AccountQuotaSnapshot, now?: number): void;
}

export interface ProviderQuotaServiceDeps {
  listAgents(): Promise<NativeAgentStatus[]>;
  listProviderConfigs(): QuotaProviderConfig[];
  read(target: QuotaReadTarget): Promise<QuotaReading>;
  store: QuotaSnapshotStore;
  /** Usage the app measured on its own runs; optional, for the consumption section */
  listUsageRecords?(sinceMs: number): UsageRecord[];
  providerConfigOfSession?(sessionId: string): string | undefined;
  agentNames?(): Map<string, string>;
  onUpdate?(overview: QuotaOverview): void;
  now?(): number;
  refreshIntervalMs?: number;
  thresholds?: QuotaThresholds;
  log?(message: string, error?: unknown): void;
}

interface AccountEntry {
  accountKey: string;
  kind: NativeAgentKind;
  codexHome?: string;
  authState: QuotaAuthState;
  /** E-mail as the agent reported it at sign-in; masked before leaving the main process */
  email?: string;
  registrations: Array<{ providerConfigId: string; name: string }>;
  blockedReason?: string;
}

interface CachedSnapshot {
  snapshot: AccountQuotaSnapshot;
  /** Hash of the identity the reading belongs to; never sent anywhere */
  identity?: string;
}

/** Key of a separate Codex home: a hash, so the folder path never leaves the main process */
export function codexHomeAccountKey(codexHome: string): string {
  const digest = createHash('sha256').update(codexHome.trim().toLowerCase()).digest('hex');
  return `codex:home:${digest.slice(0, 12)}`;
}

export function maskEmail(email: string | undefined): string | undefined {
  const match = email?.trim().match(/^([^@\s]+)@([^@\s]+)$/);
  if (!match) return undefined;
  const [, local, domain] = match;
  // The domain can name an employer or a school: only its ending stays readable.
  const dot = domain!.lastIndexOf('.');
  const ending = dot > 0 ? domain!.slice(dot) : '';
  const head = (dot > 0 ? domain!.slice(0, dot) : domain!).slice(0, 2);
  return `${local!.slice(0, 2)}•••@${head}•••${ending}`;
}

function identityHash(email: string | undefined): string | undefined {
  return email
    ? createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 16)
    : undefined;
}

function statusOf(reading: QuotaReading): QuotaSnapshotStatus {
  if (reading.limits.length === 0) return 'unavailable';
  const complete =
    reading.plan !== undefined && reading.limits.every(l => l.usedPercent !== undefined);
  return complete ? 'available' : 'partial';
}

function authStateOf(status: NativeAgentStatus | undefined): {
  authState: QuotaAuthState;
  blockedReason?: string;
} {
  if (!status) return { authState: 'unknown', blockedReason: 'Agente não encontrado.' };
  if (!status.installed) {
    return { authState: 'not_installed', blockedReason: `O ${status.name} não está instalado.` };
  }
  if (!status.authorized) {
    return {
      authState: 'not_authorized',
      blockedReason: `Autorize o uso do ${status.name} para consultar as cotas.`,
    };
  }
  if (status.signIn === 'signed_out') {
    return { authState: 'signed_out', blockedReason: `Entre na sua conta do ${status.name}.` };
  }
  return { authState: status.signIn === 'signed_in' ? 'signed_in' : 'unknown' };
}

export class ProviderQuotaService {
  private readonly cache = new Map<string, CachedSnapshot>();
  private readonly inflight = new Map<string, Promise<QuotaRefreshResult>>();
  private readonly lastAttempt = new Map<string, number>();
  private accounts: AccountEntry[] | null = null;
  private discovering: Promise<AccountEntry[]> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly refreshIntervalMs: number;
  private readonly thresholds: QuotaThresholds;

  constructor(private readonly deps: ProviderQuotaServiceDeps) {
    this.refreshIntervalMs = deps.refreshIntervalMs ?? DEFAULT_QUOTA_REFRESH_MS;
    this.thresholds = deps.thresholds ?? DEFAULT_QUOTA_THRESHOLDS;
    for (const { accountKey, snapshot } of deps.store.listSnapshots()) {
      this.cache.set(accountKey, { snapshot });
    }
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  /** Starts the periodic refresh. The first read happens right away, in the background. */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.refreshAll({ auto: true }), this.refreshIntervalMs);
    this.timer.unref();
    void this.refreshAll({ auto: true });
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // ------------------------------------------------------------- accounts

  private async discover(force = false): Promise<AccountEntry[]> {
    if (this.accounts && !force) return this.accounts;
    if (this.discovering) return this.discovering;
    this.discovering = (async () => {
      const statuses = await this.deps.listAgents().catch((error: unknown) => {
        this.deps.log?.('quota: listing agents failed', error);
        return [] as NativeAgentStatus[];
      });
      const configs = this.deps.listProviderConfigs();
      const entries: AccountEntry[] = [];
      for (const kind of Object.keys(PROVIDER_NAMES) as NativeAgentKind[]) {
        const status = statuses.find(s => s.kind === kind);
        const rows = configs.filter(row => row.providerKind === kind);
        const home = (row: QuotaProviderConfig): string =>
          kind === 'codex' && typeof row.settings.codexHome === 'string'
            ? row.settings.codexHome.trim()
            : '';
        entries.push({
          accountKey: `${kind}:default`,
          kind,
          ...authStateOf(status),
          ...(status?.account ? { email: status.account } : {}),
          registrations: rows
            .filter(row => !home(row))
            .map(row => ({ providerConfigId: row.id, name: row.name })),
        });
        const homes = new Map<string, QuotaProviderConfig[]>();
        for (const row of rows) {
          const folder = home(row);
          if (folder) homes.set(folder, [...(homes.get(folder) ?? []), row]);
        }
        for (const [codexHome, homeRows] of homes) {
          const base = authStateOf(status);
          entries.push({
            accountKey: codexHomeAccountKey(codexHome),
            kind,
            codexHome,
            // The default sign-in says nothing about a separate home; its own read will.
            authState: base.blockedReason ? base.authState : 'unknown',
            ...(base.blockedReason ? { blockedReason: base.blockedReason } : {}),
            registrations: homeRows.map(row => ({ providerConfigId: row.id, name: row.name })),
          });
        }
      }
      this.accounts = entries;
      return entries;
    })().finally(() => {
      this.discovering = null;
    });
    return this.discovering;
  }

  // -------------------------------------------------------------- refresh

  async refreshAll(options: { auto?: boolean } = {}): Promise<QuotaRefreshResult[]> {
    const accounts = await this.discover(true);
    const results = await Promise.all(
      accounts.map(account => this.refreshEntry(account, options.auto === true))
    );
    this.emit();
    return results;
  }

  async refresh(accountKey: string): Promise<QuotaRefreshResult> {
    let account = (await this.discover()).find(a => a.accountKey === accountKey);
    if (!account) account = (await this.discover(true)).find(a => a.accountKey === accountKey);
    if (!account) {
      return { accountKey, ok: false, status: 'skipped', message: 'Conta não encontrada.' };
    }
    const result = await this.refreshEntry(account, false);
    this.emit();
    return result;
  }

  private refreshEntry(account: AccountEntry, auto: boolean): Promise<QuotaRefreshResult> {
    const { accountKey } = account;
    if (account.blockedReason) {
      return Promise.resolve({
        accountKey,
        ok: false,
        status: 'skipped',
        message: account.blockedReason,
      });
    }
    const running = this.inflight.get(accountKey);
    if (running) return running;
    const last = this.lastAttempt.get(accountKey);
    if (auto && last !== undefined && this.now() - last < MIN_AUTO_READ_GAP_MS) {
      const cached = this.cache.get(accountKey)?.snapshot;
      return Promise.resolve({
        accountKey,
        ok: cached?.status !== 'error',
        status: 'skipped',
        message: 'Leitura recente mantida.',
      });
    }
    const task = this.readAccount(account).finally(() => this.inflight.delete(accountKey));
    this.inflight.set(accountKey, task);
    this.emit();
    return task;
  }

  private async readAccount(account: AccountEntry): Promise<QuotaRefreshResult> {
    const { accountKey, kind } = account;
    const startedAt = this.now();
    this.lastAttempt.set(accountKey, startedAt);
    const attemptIso = new Date(startedAt).toISOString();
    const previous = this.cache.get(accountKey);
    try {
      const reading = await this.deps.read({
        kind,
        ...(account.codexHome ? { codexHome: account.codexHome } : {}),
      });
      const email = reading.accountEmail ?? account.email;
      if (reading.accountEmail) account.email = reading.accountEmail;
      if (account.codexHome) account.authState = 'signed_in';
      const snapshot = accountQuotaSnapshotSchema.parse({
        providerId: kind,
        accountId: accountKey,
        ...(reading.plan ? { plan: reading.plan } : {}),
        limits: reading.limits,
        status: statusOf(reading),
        source: reading.source,
        lastUpdatedAt: attemptIso,
        lastAttemptAt: attemptIso,
        ...(reading.notes.length ? { notes: reading.notes.slice(0, 16) } : {}),
      }) as AccountQuotaSnapshot;
      this.cache.set(accountKey, { snapshot, identity: identityHash(email) });
      this.persist(accountKey, snapshot);
      return {
        accountKey,
        ok: true,
        status: snapshot.status,
        message: 'Cotas atualizadas.',
      };
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 400);
      this.deps.log?.(`quota: read of ${accountKey} failed`, error);
      const identity = identityHash(account.email);
      const sameIdentity = !previous?.identity || !identity || previous.identity === identity;
      const keep = previous?.snapshot.lastUpdatedAt && sameIdentity ? previous.snapshot : null;
      const snapshot: AccountQuotaSnapshot = keep
        ? { ...keep, status: 'stale', error: message, lastAttemptAt: attemptIso }
        : {
            providerId: kind,
            accountId: accountKey,
            limits: [],
            status: 'error',
            source: previous?.snapshot.source ?? PROVIDER_NAMES[kind],
            error: message,
            lastAttemptAt: attemptIso,
          };
      this.cache.set(accountKey, { snapshot, identity: previous?.identity });
      this.persist(accountKey, snapshot);
      return {
        accountKey,
        ok: false,
        status: snapshot.status,
        message: keep ? `${message} Os últimos dados válidos foram mantidos.` : message,
      };
    }
  }

  private persist(accountKey: string, snapshot: AccountQuotaSnapshot): void {
    try {
      this.deps.store.saveSnapshot(accountKey, snapshot, this.now());
    } catch (error) {
      this.deps.log?.(`quota: saving ${accountKey} failed`, error);
    }
  }

  private emit(): void {
    if (!this.deps.onUpdate || !this.accounts) return;
    this.deps.onUpdate(this.buildOverview(this.accounts));
  }

  /**
   * The default sign-in's limits in the compact shape the agents panel shows. Served from the
   * cache, so the panel and the overview always agree; reads once when nothing is cached yet.
   */
  async compactWindows(kind: NativeAgentKind): Promise<NativeQuotaWindow[]> {
    const accountKey = `${kind}:default`;
    if (!this.cache.get(accountKey)?.snapshot.lastUpdatedAt) await this.refresh(accountKey);
    const account = (await this.discover()).find(a => a.accountKey === accountKey);
    const snapshot = account ? this.viewSnapshot(account) : null;
    return (snapshot?.limits ?? [])
      .filter(limit => limit.usedPercent !== undefined && !limit.inactive)
      .map(limit => ({
        ...(limit.groupLabel ? { group: limit.groupLabel } : {}),
        usedPercent: Math.round(limit.usedPercent!),
        ...(limit.window?.durationSeconds
          ? { windowMinutes: Math.round(limit.window.durationSeconds / 60) }
          : {}),
        ...(limit.resetsAt ? { resetsAt: Date.parse(limit.resetsAt) } : {}),
      }));
  }

  // ------------------------------------------------------------- overview

  /** The cached overview. Discovers the accounts once; never reads quotas by itself. */
  async overview(): Promise<QuotaOverview> {
    return this.buildOverview(await this.discover());
  }

  private viewSnapshot(account: AccountEntry): AccountQuotaSnapshot | null {
    // A signed-out or revoked sign-in shows nothing: its last data may be another person's.
    if (account.blockedReason) return null;
    const cached = this.cache.get(account.accountKey)?.snapshot;
    if (!cached) return null;
    const updated = cached.lastUpdatedAt ? Date.parse(cached.lastUpdatedAt) : NaN;
    const old = this.now() - updated > STALE_AFTER_PERIODS * this.refreshIntervalMs;
    if (cached.status !== 'error' && cached.status !== 'stale' && old) {
      return { ...cached, status: 'stale' };
    }
    return cached;
  }

  private buildOverview(accounts: AccountEntry[]): QuotaOverview {
    const views: QuotaAccountView[] = accounts.map(account => ({
      accountKey: account.accountKey,
      providerId: account.kind,
      providerName: PROVIDER_NAMES[account.kind],
      accountLabel:
        maskEmail(account.email) ??
        (account.codexHome ? 'Login em pasta separada' : 'Conta deste computador'),
      authState: account.authState,
      registrations: account.registrations,
      snapshot: this.viewSnapshot(account),
      refreshing: this.inflight.has(account.accountKey),
      ...(account.blockedReason ? { blockedReason: account.blockedReason } : {}),
    }));
    const lastSyncAt = views
      .map(v => v.snapshot?.lastUpdatedAt)
      .filter((value): value is string => Boolean(value))
      .sort()
      .at(-1);
    const { consumption, unattributedTokens } = this.consumption(accounts);
    return {
      accounts: views,
      ...(lastSyncAt ? { lastSyncAt } : {}),
      refreshIntervalMs: this.refreshIntervalMs,
      thresholds: this.thresholds,
      consumption,
      unattributedTokens,
    };
  }

  // ----------------------------------------------------- internal consumption

  /**
   * Tokens of the app's own runs per account and agent. A run counts for an account only when
   * its app account (directly, or through its conversation) or its adapter leads to exactly one
   * sign-in; anything else is unattributed, never guessed.
   */
  private consumption(accounts: AccountEntry[]): {
    consumption: AgentConsumptionView[];
    unattributedTokens: number;
  } {
    if (!this.deps.listUsageRecords) return { consumption: [], unattributedTokens: 0 };
    const sinceMs = this.now() - CONSUMPTION_PERIOD_MS;
    let records: UsageRecord[];
    try {
      records = this.deps.listUsageRecords(sinceMs);
    } catch (error) {
      this.deps.log?.('quota: reading usage records failed', error);
      return { consumption: [], unattributedTokens: 0 };
    }
    const configs = this.deps.listProviderConfigs();
    const accountOfConfig = new Map<string, string>();
    for (const account of accounts) {
      for (const reg of account.registrations) {
        accountOfConfig.set(reg.providerConfigId, account.accountKey);
      }
    }
    const accountOfAdapter = (adapterId: string): string | undefined => {
      const keys = new Set(
        configs.filter(row => row.adapterId === adapterId).map(row => accountOfConfig.get(row.id))
      );
      return keys.size === 1 ? [...keys][0] : undefined;
    };
    const nativeAdapters = new Set(
      configs.filter(row => row.providerKind in PROVIDER_NAMES).map(row => row.adapterId)
    );
    const names = this.deps.agentNames?.() ?? new Map<string, string>();
    const perAccount = new Map<string, Map<string, { tokens: number; requests: number }>>();
    let unattributedTokens = 0;
    for (const record of records) {
      const configId =
        record.providerConfigId ??
        (record.sessionId ? this.deps.providerConfigOfSession?.(record.sessionId) : undefined);
      const accountKey =
        (configId ? accountOfConfig.get(configId) : undefined) ??
        (configId ? undefined : accountOfAdapter(record.adapterId));
      if (!accountKey) {
        if (
          nativeAdapters.has(record.adapterId) ||
          (configId && configs.some(c => c.id === configId && c.providerKind in PROVIDER_NAMES))
        ) {
          unattributedTokens += record.totalTokens;
        }
        continue;
      }
      const agents =
        perAccount.get(accountKey) ?? new Map<string, { tokens: number; requests: number }>();
      const agentKey = record.agentProfileId ?? '';
      const entry = agents.get(agentKey) ?? { tokens: 0, requests: 0 };
      entry.tokens += record.totalTokens;
      entry.requests += 1;
      agents.set(agentKey, entry);
      perAccount.set(accountKey, agents);
    }
    const consumption: AgentConsumptionView[] = [...perAccount].map(([accountKey, agents]) => {
      const totalTokens = [...agents.values()].reduce((sum, a) => sum + a.tokens, 0);
      return {
        accountKey,
        sinceMs,
        totalTokens,
        agents: [...agents]
          .map(([id, a]) => ({
            agentProfileId: id || null,
            agentName: id ? (names.get(id) ?? 'Agente removido') : 'Sem agente identificado',
            totalTokens: a.tokens,
            requests: a.requests,
            sharePercent: totalTokens > 0 ? Math.round((a.tokens / totalTokens) * 1000) / 10 : 0,
          }))
          .sort((a, b) => b.totalTokens - a.totalTokens),
      };
    });
    return { consumption, unattributedTokens };
  }
}
