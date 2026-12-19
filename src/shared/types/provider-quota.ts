/**
 * Provider quotas — AI MANSION
 * Subscription limits of each connected account, as the provider itself reports them.
 *
 * The provider's own numbers ("official") are never mixed with the app's measurement of its own
 * work ("internal consumption", see AgentConsumptionView). A field the provider did not send is
 * left out: absence of information is never shown as zero use.
 *
 * Named AccountQuota* because ProviderQuotaSnapshot (central.ts) already holds the older
 * per-provider-config view of API usage and AI MANSION budgets.
 */

import type { NativeAgentKind } from './native-agents';

/** Providers whose quota the app can read; today the three native agents. */
export type QuotaProviderId = NativeAgentKind;

/** official: read from the provider. estimated: derived by the app (never presented as official). */
export type QuotaDataSource = 'official' | 'estimated';

export type QuotaLimitScope = 'account' | 'model' | 'model_group';

export interface QuotaWindow {
  durationSeconds?: number;
  type?: 'rolling' | 'fixed' | 'unknown';
}

export interface QuotaLimit {
  /** Stable within the account, e.g. "five_hour" or "gemini-weekly" */
  id: string;
  label: string;
  scope: QuotaLimitScope;
  /** Display name of the model group, when scope is model or model_group */
  groupLabel?: string;
  /** Models that share this limit, as the provider names them */
  modelIds?: string[];
  window?: QuotaWindow;
  /** 0–100. Absent when the provider did not say. */
  usedPercent?: number;
  remainingPercent?: number;
  used?: number;
  limit?: number;
  unit?: string;
  /** ISO 8601 */
  resetsAt?: string;
  /** The provider says this limit does not apply right now (e.g. a weekly limit already hit) */
  inactive?: boolean;
  /** The provider's own severity for this limit, when it grades it */
  providerSeverity?: 'normal' | 'warning' | 'critical';
  note?: string;
  source: QuotaDataSource;
}

export interface QuotaPlan {
  name?: string;
  tier?: string;
  source: 'official' | 'unknown';
}

export type QuotaSnapshotStatus = 'available' | 'partial' | 'unavailable' | 'stale' | 'error';

export interface AccountQuotaSnapshot {
  providerId: QuotaProviderId;
  /** Opaque key of the sign-in (see QuotaAccountView.accountKey); never a token or a path */
  accountId: string;
  plan?: QuotaPlan;
  limits: QuotaLimit[];
  status: QuotaSnapshotStatus;
  /** Official method used, e.g. "codex app-server account/rateLimits/read" */
  source: string;
  /** Last successful read (ISO 8601) */
  lastUpdatedAt?: string;
  /** Last attempt, successful or not (ISO 8601) */
  lastAttemptAt?: string;
  error?: string;
  /** What the provider does not offer, shown to the user as a limitation */
  notes?: string[];
}

export type QuotaAuthState =
  'signed_in' | 'signed_out' | 'not_authorized' | 'not_installed' | 'unknown';

export interface QuotaAccountRegistration {
  providerConfigId: string;
  name: string;
}

export interface QuotaAccountView {
  /** "claude:default", "codex:default", "codex:home:<hash>", "antigravity:default" */
  accountKey: string;
  providerId: QuotaProviderId;
  providerName: string;
  /** Masked e-mail or a neutral label; never a full address */
  accountLabel: string;
  authState: QuotaAuthState;
  /** Accounts of the app (provider configs) that run on this sign-in */
  registrations: QuotaAccountRegistration[];
  snapshot: AccountQuotaSnapshot | null;
  refreshing: boolean;
  /** Why the quota is not read for this account (not installed, not authorized, signed out) */
  blockedReason?: string;
}

export interface AgentConsumptionEntry {
  agentProfileId: string | null;
  agentName: string;
  totalTokens: number;
  requests: number;
  /** Share of this account's measured tokens, 0–100 */
  sharePercent: number;
}

/** Internal measurement of the app's own runs. Not the provider's quota. */
export interface AgentConsumptionView {
  accountKey: string;
  sinceMs: number;
  totalTokens: number;
  agents: AgentConsumptionEntry[];
}

export interface QuotaThresholds {
  warningPercent: number;
  criticalPercent: number;
}

export interface QuotaOverview {
  accounts: QuotaAccountView[];
  /** Newest successful read across accounts (ISO 8601) */
  lastSyncAt?: string;
  refreshIntervalMs: number;
  thresholds: QuotaThresholds;
  consumption: AgentConsumptionView[];
  /** Runs whose account could not be identified; counted apart, never guessed */
  unattributedTokens: number;
}

export interface QuotaRefreshResult {
  accountKey: string;
  ok: boolean;
  status: QuotaSnapshotStatus | 'skipped';
  message: string;
}
