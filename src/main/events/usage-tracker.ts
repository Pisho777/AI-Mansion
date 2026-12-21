/**
 * Usage Tracker & Budget Guard — AI MANSION
 * Tracks token consumption cleanly without double counting (message_complete vs turn_complete),
 * persists records in SQLite (usage_records), computes provider/local/estimated costs honestly,
 * and evaluates usage limits / budgets without silently killing active turns.
 */

import type {
  ProviderPricingRule,
  TokenUsage,
  UsageAggregateBucket,
  UsageFilterParams,
  UsageLimitConfig,
  UsageLimitEvaluation,
  UsageLimitWarning,
  UsageMonitoringSummary,
  UsageRecord,
  UsageSource,
} from '@shared/types';
import { generateUUID } from '@shared/utils';
import type { MansionDatabase } from '../persistence/database';
import type { EventBus } from './event-bus';

interface ModelUsage {
  model: string;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  requestCount: number;
  lastUsedAt: number;
}

interface AgentUsage {
  adapterId: string;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  requestCount: number;
  lastUsedAt: number;
}

interface SessionUsage {
  sessionId: string;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  requestCount: number;
  lastUsedAt: number;
}

export interface UsageByModel {
  models: ModelUsage[];
  overall: {
    totalPromptTokens: number;
    totalCompletionTokens: number;
    totalTokens: number;
    totalRequests: number;
  };
}

export interface UsageByAgent {
  agents: AgentUsage[];
  overall: {
    totalPromptTokens: number;
    totalCompletionTokens: number;
    totalTokens: number;
    totalRequests: number;
  };
}

export interface UsageBySession {
  sessions: SessionUsage[];
  overall: {
    totalPromptTokens: number;
    totalCompletionTokens: number;
    totalTokens: number;
    totalRequests: number;
  };
}

const LOCAL_PROVIDERS = new Set(['ollama', 'lmstudio']);

export class UsageTracker {
  private readonly models = new Map<string, ModelUsage>();
  private readonly agents = new Map<string, AgentUsage>();
  private readonly sessions = new Map<string, SessionUsage>();
  private readonly recordedDedupKeys = new Set<string>();
  private readonly eventBus: EventBus;
  private database?: MansionDatabase;
  private subscriptionId?: string;

  constructor(eventBus: EventBus, database?: MansionDatabase) {
    this.eventBus = eventBus;
    this.database = database;
    if (database) {
      this.hydrateFromDatabase(database);
    }
    this.subscribeToEvents();
  }

  attachDatabase(database: MansionDatabase): void {
    this.database = database;
    this.hydrateFromDatabase(database);
  }

  private hydrateFromDatabase(database: MansionDatabase): void {
    this.models.clear();
    this.agents.clear();
    this.sessions.clear();
    const persisted = database.central.queryUsageRecords({ limit: 1000 });
    for (const rec of persisted.slice().reverse()) {
      this.accumulateInMemory(rec);
    }
  }

  private subscribeToEvents(): void {
    this.subscriptionId = this.eventBus.subscribe(
      event => {
        if (event.type !== 'message_complete' && event.type !== 'turn_complete') {
          return;
        }
        const payload = event.payload as {
          usage?: TokenUsage;
          model?: string;
          providerCostUsd?: number;
          usageSource?: UsageSource;
        };
        if (!payload.usage) {
          return;
        }

        const dedupKey = event.runId
          ? `run:${event.runId}`
          : event.sessionId
            ? `sess:${event.source}:${event.sessionId}:${Math.floor(event.timestamp / 2000)}`
            : `ts:${event.source}:${event.timestamp}`;

        if (this.recordedDedupKeys.has(dedupKey)) {
          return;
        }

        const resolvedModel = this.resolveModelName(event.source, event.sessionId, payload.model);
        const resolvedAgentProfileId = this.resolveAgentProfileId(event.source, event.sessionId);
        const resolvedProjectId = this.resolveProjectId(event.sessionId);

        this.recordUsage({
          adapterId: event.source,
          agentProfileId: resolvedAgentProfileId,
          sessionId: event.sessionId,
          executionId: event.runId,
          projectId: resolvedProjectId,
          model: resolvedModel,
          usage: payload.usage,
          providerCostUsd: payload.providerCostUsd,
          usageSource: payload.usageSource,
          dedupKey,
          recordedAt: event.timestamp,
        });
      },
      { type: ['message_complete', 'turn_complete'] }
    );
  }

  private resolveModelName(adapterId: string, sessionId?: string, explicitModel?: string): string {
    if (explicitModel && explicitModel.trim().length > 0 && explicitModel !== 'unknown') {
      return explicitModel.trim();
    }
    if (this.database) {
      if (sessionId) {
        const session = this.database.getSessionRecord(sessionId);
        if (session?.modelId && session.modelId.trim().length > 0) {
          return session.modelId.trim();
        }
      }
      const profiles = this.database.org.listAgentProfiles();
      const matchedProfile = profiles.find(
        p =>
          p.providerAdapterId === adapterId &&
          p.modelId &&
          p.modelId !== 'auto' &&
          p.modelId.trim().length > 0
      );
      if (matchedProfile?.modelId) {
        return matchedProfile.modelId.trim();
      }
      const chars = this.database.listCharacters();
      const matchedChar = chars.find(c => c.agentId === adapterId && c.modelId?.trim());
      if (matchedChar?.modelId) {
        return matchedChar.modelId.trim();
      }
      const providerCfgs = this.database.central.listProviderConfigs();
      const matchedCfg = providerCfgs.find(p => p.adapterId === adapterId && p.defaultModel.trim());
      if (matchedCfg?.defaultModel) {
        return matchedCfg.defaultModel.trim();
      }
    }
    return `${adapterId}-default`;
  }

  private resolveAgentProfileId(adapterId: string, sessionId?: string): string | undefined {
    if (!this.database) return undefined;
    if (sessionId) {
      const execs = this.database.listExecutions(undefined, 100);
      const exec = execs.find(e => e.sessionId === sessionId);
      if (exec) {
        const task = this.database.getTask(exec.taskId);
        if (task?.assigneeProfileId) return task.assigneeProfileId;
      }
      const session = this.database.getSessionRecord(sessionId);
      if (session) {
        const profile = this.database.org
          .listAgentProfiles()
          .find(p => p.characterId === session.characterId);
        if (profile) return profile.id;
      }
    }
    return this.database.org.listAgentProfiles().find(p => p.providerAdapterId === adapterId)?.id;
  }

  private resolveProjectId(sessionId?: string): string | undefined {
    if (!this.database || !sessionId) return undefined;
    const execs = this.database.listExecutions(undefined, 100);
    const exec = execs.find(e => e.sessionId === sessionId);
    if (!exec) return undefined;
    return this.database.getTask(exec.taskId)?.projectId;
  }

  private estimateCostAndSource(params: {
    adapterId: string;
    modelId: string;
    promptTokens: number;
    completionTokens: number;
    providerCostUsd?: number;
    explicitSource?: UsageSource;
  }): { costUsd: number | null; usageSource: UsageSource; isLocal: boolean } {
    let isLocal = LOCAL_PROVIDERS.has(params.adapterId.toLowerCase());
    if (!isLocal && this.database) {
      const matchedProv = this.database.central
        .listProviderConfigs()
        .find(p => p.adapterId === params.adapterId);
      if (matchedProv && LOCAL_PROVIDERS.has(matchedProv.providerKind.toLowerCase())) {
        isLocal = true;
      }
    }
    if (isLocal) {
      return {
        costUsd: null,
        usageSource: 'local',
        isLocal: true,
      };
    }

    if (typeof params.providerCostUsd === 'number' && Number.isFinite(params.providerCostUsd)) {
      return {
        costUsd: Number(params.providerCostUsd.toFixed(6)),
        usageSource: params.explicitSource ?? 'provider_reported',
        isLocal: false,
      };
    }

    if (params.adapterId === 'mock') {
      return {
        costUsd: 0,
        usageSource: 'adapter_calculated',
        isLocal: false,
      };
    }

    if (this.database) {
      const pricingRules = this.database.central.listPricingRules();
      const match =
        pricingRules.find(
          r =>
            r.providerId === params.adapterId &&
            (r.modelPattern === params.modelId ||
              params.modelId.toLowerCase().includes(r.modelPattern.toLowerCase()) ||
              r.modelPattern === '*')
        ) ?? null;
      if (match) {
        const usd =
          (params.promptTokens / 1_000_000) * match.inputPer1mUsd +
          (params.completionTokens / 1_000_000) * match.outputPer1mUsd;
        return {
          costUsd: Number(usd.toFixed(6)),
          usageSource: 'estimated',
          isLocal: false,
        };
      }
    }

    return {
      costUsd: null,
      usageSource:
        params.explicitSource ??
        (params.promptTokens + params.completionTokens > 0 ? 'provider_reported' : 'unavailable'),
      isLocal: false,
    };
  }

  recordUsage(params: {
    adapterId: string;
    agentProfileId?: string;
    providerConfigId?: string;
    sessionId?: string;
    executionId?: string;
    taskId?: string;
    projectId?: string;
    runId?: string;
    model: string;
    usage: TokenUsage;
    providerCostUsd?: number;
    usageSource?: UsageSource;
    dedupKey?: string;
    recordedAt?: number;
  }): UsageRecord | null {
    const dedupKey = params.dedupKey ?? (params.runId ? `run:${params.runId}` : undefined);
    if (dedupKey) {
      if (this.recordedDedupKeys.has(dedupKey)) {
        return null;
      }
      this.recordedDedupKeys.add(dedupKey);
    }

    const now = params.recordedAt ?? Date.now();
    const { costUsd, usageSource, isLocal } = this.estimateCostAndSource({
      adapterId: params.adapterId,
      modelId: params.model,
      promptTokens: params.usage.promptTokens,
      completionTokens: params.usage.completionTokens,
      providerCostUsd: params.providerCostUsd,
      explicitSource: params.usageSource,
    });

    const record: UsageRecord = {
      id: generateUUID(),
      sessionId: params.sessionId,
      executionId: params.executionId ?? params.runId,
      taskId: params.taskId,
      projectId: params.projectId,
      agentProfileId: params.agentProfileId,
      adapterId: params.adapterId,
      providerConfigId: params.providerConfigId,
      modelId: params.model,
      promptTokens: params.usage.promptTokens,
      completionTokens: params.usage.completionTokens,
      totalTokens: params.usage.totalTokens,
      costUsd,
      usageSource,
      isLocal,
      recordedAt: now,
    };

    if (this.database) {
      const inserted = this.database.central.insertUsageRecord({ ...record, dedupKey });
      if (!inserted && dedupKey) {
        return null;
      }
    }

    this.accumulateInMemory(record);
    return record;
  }

  private accumulateInMemory(record: UsageRecord): void {
    const modelKey = record.modelId;
    let modelStats = this.models.get(modelKey);
    if (!modelStats) {
      modelStats = {
        model: modelKey,
        totalPromptTokens: 0,
        totalCompletionTokens: 0,
        totalTokens: 0,
        requestCount: 0,
        lastUsedAt: record.recordedAt,
      };
      this.models.set(modelKey, modelStats);
    }
    modelStats.totalPromptTokens += record.promptTokens;
    modelStats.totalCompletionTokens += record.completionTokens;
    modelStats.totalTokens += record.totalTokens;
    modelStats.requestCount += 1;
    modelStats.lastUsedAt = Math.max(modelStats.lastUsedAt, record.recordedAt);

    let agentStats = this.agents.get(record.adapterId);
    if (!agentStats) {
      agentStats = {
        adapterId: record.adapterId,
        totalPromptTokens: 0,
        totalCompletionTokens: 0,
        totalTokens: 0,
        requestCount: 0,
        lastUsedAt: record.recordedAt,
      };
      this.agents.set(record.adapterId, agentStats);
    }
    agentStats.totalPromptTokens += record.promptTokens;
    agentStats.totalCompletionTokens += record.completionTokens;
    agentStats.totalTokens += record.totalTokens;
    agentStats.requestCount += 1;
    agentStats.lastUsedAt = Math.max(agentStats.lastUsedAt, record.recordedAt);

    if (record.sessionId) {
      let sessionStats = this.sessions.get(record.sessionId);
      if (!sessionStats) {
        sessionStats = {
          sessionId: record.sessionId,
          totalPromptTokens: 0,
          totalCompletionTokens: 0,
          totalTokens: 0,
          requestCount: 0,
          lastUsedAt: record.recordedAt,
        };
        this.sessions.set(record.sessionId, sessionStats);
      }
      sessionStats.totalPromptTokens += record.promptTokens;
      sessionStats.totalCompletionTokens += record.completionTokens;
      sessionStats.totalTokens += record.totalTokens;
      sessionStats.requestCount += 1;
      sessionStats.lastUsedAt = Math.max(sessionStats.lastUsedAt, record.recordedAt);
    }
  }

  getUsageByModel(): UsageByModel {
    const models = Array.from(this.models.values()).sort((a, b) => b.totalTokens - a.totalTokens);
    const overall = models.reduce(
      (acc, m) => ({
        totalPromptTokens: acc.totalPromptTokens + m.totalPromptTokens,
        totalCompletionTokens: acc.totalCompletionTokens + m.totalCompletionTokens,
        totalTokens: acc.totalTokens + m.totalTokens,
        totalRequests: acc.totalRequests + m.requestCount,
      }),
      { totalPromptTokens: 0, totalCompletionTokens: 0, totalTokens: 0, totalRequests: 0 }
    );
    return { models, overall };
  }

  getUsageByAgent(): UsageByAgent {
    const agents = Array.from(this.agents.values()).sort((a, b) => b.totalTokens - a.totalTokens);
    const overall = agents.reduce(
      (acc, a) => ({
        totalPromptTokens: acc.totalPromptTokens + a.totalPromptTokens,
        totalCompletionTokens: acc.totalCompletionTokens + a.totalCompletionTokens,
        totalTokens: acc.totalTokens + a.totalTokens,
        totalRequests: acc.totalRequests + a.requestCount,
      }),
      { totalPromptTokens: 0, totalCompletionTokens: 0, totalTokens: 0, totalRequests: 0 }
    );
    return { agents, overall };
  }

  getUsageBySession(): UsageBySession {
    const sessions = Array.from(this.sessions.values()).sort(
      (a, b) => b.totalTokens - a.totalTokens
    );
    const overall = sessions.reduce(
      (acc, s) => ({
        totalPromptTokens: acc.totalPromptTokens + s.totalPromptTokens,
        totalCompletionTokens: acc.totalCompletionTokens + s.totalCompletionTokens,
        totalTokens: acc.totalTokens + s.totalTokens,
        totalRequests: acc.totalRequests + s.requestCount,
      }),
      { totalPromptTokens: 0, totalCompletionTokens: 0, totalTokens: 0, totalRequests: 0 }
    );
    return { sessions, overall };
  }

  getAllUsage(): {
    byModel: UsageByModel;
    byAgent: UsageByAgent;
    bySession: UsageBySession;
  } {
    return {
      byModel: this.getUsageByModel(),
      byAgent: this.getUsageByAgent(),
      bySession: this.getUsageBySession(),
    };
  }

  getMonitoringSummary(filters: UsageFilterParams = {}): UsageMonitoringSummary {
    const records = this.database ? this.database.central.queryUsageRecords(filters) : [];
    const limits = this.database ? this.database.central.listUsageLimits() : [];
    const pricing = this.database ? this.database.central.listPricingRules() : [];

    const byAgent = this.aggregateBuckets(records, r => ({
      key: r.agentProfileId ?? r.adapterId,
      label: r.agentProfileId ? `${r.agentProfileId} (${r.adapterId})` : r.adapterId,
    }));
    const byModel = this.aggregateBuckets(records, r => ({
      key: r.modelId,
      label: r.modelId,
    }));
    const byProvider = this.aggregateBuckets(records, r => ({
      key: r.providerConfigId ?? r.adapterId,
      label: r.providerConfigId ? `${r.adapterId} (${r.providerConfigId})` : r.adapterId,
    }));
    const byProject = this.aggregateBuckets(
      records.filter(r => Boolean(r.projectId)),
      r => ({
        key: r.projectId ?? 'none',
        label: r.projectId ?? 'Sem projeto',
      })
    );

    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let totalTokens = 0;
    let confirmedCostUsd = 0;
    let estimatedCostUsd = 0;
    let localTokens = 0;
    let unavailableCount = 0;

    for (const r of records) {
      totalPromptTokens += r.promptTokens;
      totalCompletionTokens += r.completionTokens;
      totalTokens += r.totalTokens;
      if (r.isLocal) {
        localTokens += r.totalTokens;
      } else if (r.costUsd !== null) {
        if (r.usageSource === 'provider_reported') {
          confirmedCostUsd += r.costUsd;
        } else {
          estimatedCostUsd += r.costUsd;
        }
      } else if (r.usageSource === 'unavailable') {
        unavailableCount += 1;
      }
    }

    const evaluations = this.evaluateAllActiveLimits().warnings;

    return {
      records,
      byAgent,
      byModel,
      byProvider,
      byProject,
      overall: {
        totalPromptTokens,
        totalCompletionTokens,
        totalTokens,
        totalRequests: records.length,
        confirmedCostUsd: Number(confirmedCostUsd.toFixed(6)),
        estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
        localTokens,
        unavailableCount,
      },
      limits,
      pricing,
      evaluations,
    };
  }

  private aggregateBuckets(
    records: UsageRecord[],
    selector: (r: UsageRecord) => { key: string; label: string }
  ): UsageAggregateBucket[] {
    const map = new Map<
      string,
      UsageAggregateBucket & { sourceSet: Set<UsageSource>; anyNonLocal: boolean }
    >();
    for (const r of records) {
      const { key, label } = selector(r);
      let entry = map.get(key);
      if (!entry) {
        entry = {
          key,
          label,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          requestCount: 0,
          confirmedCostUsd: 0,
          estimatedCostUsd: 0,
          isLocalOnly: true,
          sources: [],
          lastUsedAt: r.recordedAt,
          sourceSet: new Set<UsageSource>(),
          anyNonLocal: false,
        };
        map.set(key, entry);
      }
      entry.promptTokens += r.promptTokens;
      entry.completionTokens += r.completionTokens;
      entry.totalTokens += r.totalTokens;
      entry.requestCount += 1;
      entry.sourceSet.add(r.usageSource);
      entry.lastUsedAt = Math.max(entry.lastUsedAt, r.recordedAt);
      if (!r.isLocal) {
        entry.anyNonLocal = true;
        entry.isLocalOnly = false;
        if (r.costUsd !== null) {
          if (r.usageSource === 'provider_reported') {
            entry.confirmedCostUsd = Number((entry.confirmedCostUsd + r.costUsd).toFixed(6));
          } else {
            entry.estimatedCostUsd = Number((entry.estimatedCostUsd + r.costUsd).toFixed(6));
          }
        }
      }
    }

    return Array.from(map.values())
      .map(({ sourceSet, anyNonLocal: _anyNonLocal, ...rest }) => ({
        ...rest,
        sources: Array.from(sourceSet),
      }))
      .sort((a, b) => b.totalTokens - a.totalTokens);
  }

  saveLimit(input: Omit<UsageLimitConfig, 'updatedAt'>): UsageLimitConfig {
    if (!this.database) {
      throw new Error('Database not attached to UsageTracker');
    }
    return this.database.central.saveUsageLimit(input);
  }

  deleteLimit(id: string): boolean {
    if (!this.database) return false;
    return this.database.central.deleteUsageLimit(id);
  }

  grantOverride(limitId: string, durationMs = 3_600_000): UsageLimitConfig | null {
    if (!this.database) return null;
    const target = this.database.central.listUsageLimits().find(l => l.id === limitId);
    if (!target) return null;
    return this.database.central.saveUsageLimit({
      ...target,
      masterOverrideUntil: Date.now() + durationMs,
    });
  }

  savePricingRule(input: Omit<ProviderPricingRule, 'updatedAt'>): ProviderPricingRule {
    if (!this.database) {
      throw new Error('Database not attached to UsageTracker');
    }
    return this.database.central.savePricingRule(input);
  }

  evaluateLimitsForExecution(target: {
    adapterId: string;
    agentProfileId?: string;
    providerConfigId?: string;
    modelId?: string;
  }): UsageLimitEvaluation {
    if (!this.database) {
      return { allowed: true, requiresConfirmation: false, warnings: [] };
    }
    const limits = this.database.central.listUsageLimits().filter(l => {
      if (!l.active) return false;
      if (l.scopeType === 'global') return true;
      if (l.scopeType === 'agent') {
        return (
          l.targetId === target.adapterId ||
          (target.agentProfileId && l.targetId === target.agentProfileId)
        );
      }
      if (l.scopeType === 'provider_config') {
        return l.targetId === target.providerConfigId || l.targetId === target.adapterId;
      }
      return l.targetId === target.modelId;
    });
    return this.evaluateLimitList(limits);
  }

  evaluateAllActiveLimits(): UsageLimitEvaluation {
    if (!this.database) {
      return { allowed: true, requiresConfirmation: false, warnings: [] };
    }
    const active = this.database.central.listUsageLimits().filter(l => l.active);
    return this.evaluateLimitList(active);
  }

  private evaluateLimitList(limits: UsageLimitConfig[]): UsageLimitEvaluation {
    if (!this.database || limits.length === 0) {
      return { allowed: true, requiresConfirmation: false, warnings: [] };
    }

    const now = Date.now();
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const startOfMonth = new Date(now);
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const monthRecords = this.database.central.queryUsageRecords({
      since: startOfMonth.getTime(),
      limit: 1000,
    });
    const dayRecords = monthRecords.filter(r => r.recordedAt >= startOfDay.getTime());

    const warnings: UsageLimitWarning[] = [];
    let blockedReason: string | undefined;
    let requiresConfirmation = false;

    for (const lim of limits) {
      if (lim.masterOverrideUntil && lim.masterOverrideUntil > now) {
        continue;
      }

      const matches = (r: UsageRecord): boolean => {
        if (lim.scopeType === 'global') return true;
        if (lim.scopeType === 'agent') {
          return r.adapterId === lim.targetId || r.agentProfileId === lim.targetId;
        }
        if (lim.scopeType === 'provider_config') {
          return r.providerConfigId === lim.targetId || r.adapterId === lim.targetId;
        }
        return r.modelId === lim.targetId;
      };

      const dRecs = dayRecords.filter(matches);
      const mRecs = monthRecords.filter(matches);
      const dailyTokens = dRecs.reduce((s, r) => s + r.totalTokens, 0);
      const monthlyTokens = mRecs.reduce((s, r) => s + r.totalTokens, 0);
      const dailyRequests = dRecs.length;
      const monthlyUsd = mRecs.reduce((s, r) => s + (r.costUsd ?? 0), 0);

      const checks: Array<{
        metric: UsageLimitWarning['metric'];
        current: number;
        limit: number | null | undefined;
        label: string;
      }> = [
        {
          metric: 'daily_tokens',
          current: dailyTokens,
          limit: lim.dailyTokenLimit,
          label: 'Tokens diários',
        },
        {
          metric: 'monthly_tokens',
          current: monthlyTokens,
          limit: lim.monthlyTokenLimit,
          label: 'Tokens mensais',
        },
        {
          metric: 'daily_requests',
          current: dailyRequests,
          limit: lim.dailyRequestLimit,
          label: 'Requisições diárias',
        },
        {
          metric: 'monthly_budget_usd',
          current: monthlyUsd,
          limit: lim.monthlyBudgetUsd,
          label: 'Orçamento mensal (USD)',
        },
      ];

      for (const chk of checks) {
        if (chk.limit === null || chk.limit === undefined || chk.limit <= 0) continue;
        const pct = Math.round((chk.current / chk.limit) * 100);
        if (pct < lim.alertThresholdPct) continue;
        const exceeded = chk.current >= chk.limit;
        const msg = `${chk.label} em ${pct}% (${chk.current}/${chk.limit}) para ${lim.scopeType}:${lim.targetId}`;
        warnings.push({
          limitId: lim.id,
          scopeType: lim.scopeType,
          targetId: lim.targetId,
          metric: chk.metric,
          currentValue: chk.current,
          limitValue: chk.limit,
          percentUsed: pct,
          severity: exceeded ? 'exceeded' : 'warning',
          action: lim.onLimitAction,
          message: msg,
        });
        if (exceeded && lim.onLimitAction === 'block') {
          blockedReason = msg;
        } else if (exceeded && lim.onLimitAction === 'confirm') {
          requiresConfirmation = true;
        }
      }
    }

    return {
      allowed: !blockedReason,
      requiresConfirmation,
      warnings,
      blockingReason: blockedReason,
    };
  }

  reset(): void {
    this.models.clear();
    this.agents.clear();
    this.sessions.clear();
    this.recordedDedupKeys.clear();
  }

  shutdown(): void {
    if (this.subscriptionId) {
      this.eventBus.unsubscribe(this.subscriptionId);
      this.subscriptionId = undefined;
    }
    this.reset();
  }
}

export function createUsageTracker(eventBus: EventBus, database?: MansionDatabase): UsageTracker {
  return new UsageTracker(eventBus, database);
}
