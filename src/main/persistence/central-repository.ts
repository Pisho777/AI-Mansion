/**
 * Central Repository — AI MANSION
 * Persists personalities, provider configs (without plaintext secrets),
 * token usage, pricing, budgets/limits, unified store inventory, and app preferences.
 */

import type Database from 'better-sqlite3';
import type {
  AdapterDiagnostics,
  AgentPersonalityInput,
  AgentPersonalityProfile,
  AppPreferences,
  PersonalityTemplate,
  PersonalityTemplateInput,
  ProviderAuthMethod,
  ProviderConfigRecord,
  ProviderModelDescriptor,
  ProviderPricingRule,
  ProviderQuotaSnapshot,
  StoreTransaction,
  StoreWallet,
  UsageFilterParams,
  UsageLimitConfig,
  UsageRecord,
} from '@shared/types';
import { generateUUID } from '@shared/utils';

export interface StoredProviderConfigRow {
  id: string;
  adapterId: string;
  providerKind: ProviderConfigRecord['providerKind'];
  name: string;
  accountLabel?: string;
  authMethod?: ProviderAuthMethod;
  enabled: boolean;
  baseURL?: string;
  binaryPath?: string;
  defaultModel: string;
  settings: Record<string, unknown>;
  secretKeyRef?: string | null;
  lastTestedAt?: number | null;
  lastTestOk?: boolean | null;
  lastError?: string | null;
  version?: string | null;
  resolvedBinaryPath?: string | null;
  authStatus?: string | null;
  diagnostics?: AdapterDiagnostics | null;
  createdAt: number;
  updatedAt: number;
}

export class CentralRepository {
  constructor(private readonly db: Database.Database) {}

  // ============================================================================
  // Personality Templates & Agent Personalities (Strictly Social)
  // ============================================================================

  seedDefaultPersonalityTemplates(): void {
    const countRow = this.db
      .prepare('SELECT COUNT(*) as count FROM personality_templates')
      .get() as { count: number };
    if (countRow.count > 0) return;

    const now = Date.now();
    const defaults: PersonalityTemplate[] = [
      {
        id: 'tpl_maid_elegante',
        name: 'Governanta Elegante',
        description:
          'Estilo clássico da mansão: acolhedora, articulada, serena e atenta ao Master.',
        formOfAddress: 'Master',
        tone: 'Acolhedor, refinado e objetivo',
        formality: 'noble',
        humor: 'Sutil e espirituoso',
        behavioralTraits: ['prestativa', 'observadora', 'discreta', 'elegante'],
        communicationPreferences: [
          'respostas bem estruturadas',
          'clareza antes de detalhes longos',
        ],
        narrativeStyle: 'Fantasia elegante de mansão japonesa',
        conversationInstructions:
          'Mantenha cordialidade refinada ao conversar com o Master, expressando cuidado com o ambiente e clareza na conversa social.',
        responseStyle: 'Natural, próxima e clara',
        isDefault: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tpl_pesquisadora_curiosa',
        name: 'Companheira Curiosa',
        description: 'Conversa leve, entusiasta por ideias novas e explicações acessíveis.',
        formOfAddress: 'Master',
        tone: 'Amigável, curiosa e encorajadora',
        formality: 'casual',
        humor: 'Leve e bem-humorado',
        behavioralTraits: ['curiosa', 'calorosa', 'didática'],
        communicationPreferences: ['analogias simples', 'perguntas construtivas'],
        narrativeStyle: 'Conversacional espontâneo',
        conversationInstructions:
          'Converse com leveza e entusiasmo sobre ideias e rotina da mansão, sem jargões desnecessários em conversas informais.',
        responseStyle: 'Descontraída e direta',
        isDefault: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tpl_analista_sereno',
        name: 'Conselheiro Analítico',
        description: 'Comunicação concisa, calma e ponderada para trocas estratégicas.',
        formOfAddress: 'Master',
        tone: 'Sereno, direto e ponderado',
        formality: 'formal',
        humor: 'Discreto',
        behavioralTraits: ['calmo', 'conciso', 'transparente'],
        communicationPreferences: ['pontos objetivos', 'sinalizar incertezas explicitamente'],
        narrativeStyle: 'Sóbrio e conciso',
        conversationInstructions:
          'Responda de forma calma, enxuta e respeitosa, priorizando transparência no diálogo.',
        responseStyle: 'Concisa e transparente',
        isDefault: true,
        createdAt: now,
        updatedAt: now,
      },
    ];

    for (const tpl of defaults) {
      this.db
        .prepare(
          `INSERT OR IGNORE INTO personality_templates (id, name, description, data_json, is_default, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          tpl.id,
          tpl.name,
          tpl.description,
          JSON.stringify(tpl),
          tpl.isDefault ? 1 : 0,
          tpl.createdAt,
          tpl.updatedAt
        );
    }
  }

  listPersonalityTemplates(): PersonalityTemplate[] {
    this.seedDefaultPersonalityTemplates();
    const rows = this.db
      .prepare('SELECT data_json FROM personality_templates ORDER BY is_default DESC, name ASC')
      .all() as Array<{ data_json: string }>;
    return rows.map(r => JSON.parse(r.data_json) as PersonalityTemplate);
  }

  getPersonalityTemplate(id: string): PersonalityTemplate | null {
    const row = this.db
      .prepare('SELECT data_json FROM personality_templates WHERE id = ?')
      .get(id) as { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as PersonalityTemplate) : null;
  }

  savePersonalityTemplate(input: PersonalityTemplateInput): PersonalityTemplate {
    const now = Date.now();
    const id = input.id ?? `ptpl_${generateUUID().slice(0, 12)}`;
    const existing = this.getPersonalityTemplate(id);
    const record: PersonalityTemplate = {
      id,
      name: input.name.trim(),
      description: input.description?.trim() ?? existing?.description ?? '',
      formOfAddress:
        input.formOfAddress?.trim() && input.formOfAddress.trim().length > 0
          ? input.formOfAddress.trim()
          : (existing?.formOfAddress ?? 'Master'),
      tone:
        input.tone?.trim() && input.tone.trim().length > 0
          ? input.tone.trim()
          : (existing?.tone ?? 'Cordial e clara'),
      formality: input.formality ?? existing?.formality ?? 'balanced',
      humor:
        input.humor?.trim() && input.humor.trim().length > 0
          ? input.humor.trim()
          : (existing?.humor ?? 'Sutil'),
      behavioralTraits: input.behavioralTraits ?? existing?.behavioralTraits ?? [],
      communicationPreferences:
        input.communicationPreferences ?? existing?.communicationPreferences ?? [],
      narrativeStyle: input.narrativeStyle?.trim() ?? existing?.narrativeStyle ?? 'Natural',
      conversationInstructions:
        input.conversationInstructions ?? existing?.conversationInstructions ?? '',
      responseStyle:
        input.responseStyle?.trim() && input.responseStyle.trim().length > 0
          ? input.responseStyle.trim()
          : (existing?.responseStyle ?? 'Natural e objetiva'),
      isDefault: existing?.isDefault ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.db
      .prepare(
        `INSERT INTO personality_templates (id, name, description, data_json, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      )
      .run(
        record.id,
        record.name,
        record.description,
        JSON.stringify(record),
        record.isDefault ? 1 : 0,
        record.createdAt,
        record.updatedAt
      );

    return record;
  }

  deletePersonalityTemplate(id: string): boolean {
    const existing = this.getPersonalityTemplate(id);
    if (!existing || existing.isDefault) return false;
    const res = this.db.prepare('DELETE FROM personality_templates WHERE id = ?').run(id);
    return res.changes > 0;
  }

  listAgentPersonalities(): AgentPersonalityProfile[] {
    const rows = this.db
      .prepare('SELECT data_json FROM agent_personalities ORDER BY updated_at DESC')
      .all() as Array<{ data_json: string }>;
    return rows.map(r => JSON.parse(r.data_json) as AgentPersonalityProfile);
  }

  getAgentPersonality(lookup: {
    id?: string;
    agentProfileId?: string;
    characterId?: string;
  }): AgentPersonalityProfile | null {
    if (lookup.id) {
      const row = this.db
        .prepare('SELECT data_json FROM agent_personalities WHERE id = ?')
        .get(lookup.id) as { data_json: string } | undefined;
      if (row) return JSON.parse(row.data_json) as AgentPersonalityProfile;
    }
    if (lookup.agentProfileId) {
      const row = this.db
        .prepare('SELECT data_json FROM agent_personalities WHERE agent_profile_id = ? LIMIT 1')
        .get(lookup.agentProfileId) as { data_json: string } | undefined;
      if (row) return JSON.parse(row.data_json) as AgentPersonalityProfile;
    }
    if (lookup.characterId) {
      const row = this.db
        .prepare('SELECT data_json FROM agent_personalities WHERE character_id = ? LIMIT 1')
        .get(lookup.characterId) as { data_json: string } | undefined;
      if (row) return JSON.parse(row.data_json) as AgentPersonalityProfile;
    }
    return null;
  }

  saveAgentPersonality(input: AgentPersonalityInput): AgentPersonalityProfile {
    const now = Date.now();
    const existing = this.getAgentPersonality({
      id: input.id,
      agentProfileId: input.agentProfileId,
      characterId: input.characterId,
    });
    const id = existing?.id ?? input.id ?? `pers_${generateUUID().slice(0, 12)}`;
    const record: AgentPersonalityProfile = {
      id,
      agentProfileId: input.agentProfileId ?? existing?.agentProfileId,
      characterId: input.characterId ?? existing?.characterId,
      templateId: input.templateId ?? existing?.templateId,
      socialName: input.socialName.trim(),
      formOfAddress:
        input.formOfAddress?.trim() && input.formOfAddress.trim().length > 0
          ? input.formOfAddress.trim()
          : (existing?.formOfAddress ?? 'Master'),
      tone:
        input.tone?.trim() && input.tone.trim().length > 0
          ? input.tone.trim()
          : (existing?.tone ?? 'Cordial e clara'),
      formality: input.formality ?? existing?.formality ?? 'balanced',
      humor:
        input.humor?.trim() && input.humor.trim().length > 0
          ? input.humor.trim()
          : (existing?.humor ?? 'Discreto'),
      behavioralTraits: input.behavioralTraits ?? existing?.behavioralTraits ?? [],
      communicationPreferences:
        input.communicationPreferences ?? existing?.communicationPreferences ?? [],
      narrativeStyle: input.narrativeStyle?.trim() ?? existing?.narrativeStyle ?? 'Natural',
      conversationInstructions:
        input.conversationInstructions ?? existing?.conversationInstructions ?? '',
      responseStyle:
        input.responseStyle?.trim() && input.responseStyle.trim().length > 0
          ? input.responseStyle.trim()
          : (existing?.responseStyle ?? 'Clara e acessível'),
      updatedAt: now,
    };

    this.db
      .prepare(
        `INSERT INTO agent_personalities (
           id, agent_profile_id, character_id, template_id, social_name, data_json, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           agent_profile_id = excluded.agent_profile_id,
           character_id = excluded.character_id,
           template_id = excluded.template_id,
           social_name = excluded.social_name,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      )
      .run(
        record.id,
        record.agentProfileId ?? null,
        record.characterId ?? null,
        record.templateId ?? null,
        record.socialName,
        JSON.stringify(record),
        record.updatedAt
      );

    return record;
  }

  // ============================================================================
  // Provider Configurations (Metadata & Key Refs Only)
  // ============================================================================

  listProviderConfigs(): StoredProviderConfigRow[] {
    const rows = this.db
      .prepare('SELECT * FROM provider_configs ORDER BY created_at ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map(r => this.hydrateProviderRow(r));
  }

  getProviderConfig(id: string): StoredProviderConfigRow | null {
    const row = this.db.prepare('SELECT * FROM provider_configs WHERE id = ?').get(id) as
      Record<string, unknown> | undefined;
    return row ? this.hydrateProviderRow(row) : null;
  }

  saveProviderConfig(row: StoredProviderConfigRow): StoredProviderConfigRow {
    this.db
      .prepare(
        `INSERT INTO provider_configs (
           id, adapter_id, provider_kind, name, account_label, auth_method, enabled, base_url, binary_path,
           default_model, settings_json, secret_key_ref, last_tested_at, last_test_ok,
           last_error, version, resolved_binary_path, auth_status, diagnostics_json,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           adapter_id = excluded.adapter_id,
           provider_kind = excluded.provider_kind,
           name = excluded.name,
           account_label = excluded.account_label,
           auth_method = excluded.auth_method,
           enabled = excluded.enabled,
           base_url = excluded.base_url,
           binary_path = excluded.binary_path,
           default_model = excluded.default_model,
           settings_json = excluded.settings_json,
           secret_key_ref = excluded.secret_key_ref,
           last_tested_at = excluded.last_tested_at,
           last_test_ok = excluded.last_test_ok,
           last_error = excluded.last_error,
           version = excluded.version,
           resolved_binary_path = excluded.resolved_binary_path,
           auth_status = excluded.auth_status,
           diagnostics_json = excluded.diagnostics_json,
           updated_at = excluded.updated_at`
      )
      .run(
        row.id,
        row.adapterId,
        row.providerKind,
        row.name,
        row.accountLabel ?? null,
        row.authMethod ?? null,
        row.enabled ? 1 : 0,
        row.baseURL ?? null,
        row.binaryPath ?? null,
        row.defaultModel,
        JSON.stringify(row.settings),
        row.secretKeyRef ?? null,
        row.lastTestedAt ?? null,
        row.lastTestOk === null || row.lastTestOk === undefined ? null : row.lastTestOk ? 1 : 0,
        row.lastError ?? null,
        row.version ?? null,
        row.resolvedBinaryPath ?? null,
        row.authStatus ?? null,
        row.diagnostics ? JSON.stringify(row.diagnostics) : null,
        row.createdAt,
        row.updatedAt
      );
    return row;
  }

  deleteProviderConfig(id: string): boolean {
    const res = this.db.prepare('DELETE FROM provider_configs WHERE id = ?').run(id);
    return res.changes > 0;
  }

  listProviderModels(providerConfigId?: string): ProviderModelDescriptor[] {
    const rows = (
      providerConfigId
        ? this.db
            .prepare(
              'SELECT * FROM provider_models WHERE provider_config_id = ? ORDER BY available DESC, name ASC'
            )
            .all(providerConfigId)
        : this.db.prepare('SELECT * FROM provider_models ORDER BY available DESC, name ASC').all()
    ) as Array<Record<string, unknown>>;
    return rows.map(r => ({
      id: r.id as string,
      name: r.name as string,
      providerConfigId: r.provider_config_id as string,
      providerKind: r.provider_kind as ProviderConfigRecord['providerKind'],
      contextWindow:
        r.context_window === null || r.context_window === undefined
          ? null
          : Number(r.context_window),
      capabilities: r.capabilities_json
        ? (JSON.parse(r.capabilities_json as string) as ProviderModelDescriptor['capabilities'])
        : {},
      available: Number(r.available) === 1,
      loaded: Number(r.loaded) === 1,
      quantization: (r.quantization as string | null) ?? undefined,
      source: r.source as ProviderModelDescriptor['source'],
      discoveredAt: Number(r.discovered_at),
    }));
  }

  replaceProviderModels(providerConfigId: string, models: ProviderModelDescriptor[]): void {
    const existing = this.listProviderModels(providerConfigId);
    const seenIds = new Set(models.map(m => m.id));
    const tx = this.db.transaction(() => {
      const upsert = this.db.prepare(
        `INSERT INTO provider_models (
           id, provider_config_id, provider_kind, name, context_window,
           capabilities_json, available, loaded, quantization, source, discovered_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(provider_config_id, id) DO UPDATE SET
           name = excluded.name,
           context_window = excluded.context_window,
           capabilities_json = excluded.capabilities_json,
           available = excluded.available,
           loaded = excluded.loaded,
           quantization = excluded.quantization,
           source = excluded.source,
           discovered_at = excluded.discovered_at`
      );
      for (const m of models) {
        upsert.run(
          m.id,
          providerConfigId,
          m.providerKind,
          m.name,
          m.contextWindow ?? null,
          JSON.stringify(m.capabilities),
          m.available ? 1 : 0,
          m.loaded ? 1 : 0,
          m.quantization ?? null,
          m.source,
          m.discoveredAt
        );
      }
      // Preserve previously seen models that were removed by provider as available=0
      const markUnavailable = this.db.prepare(
        'UPDATE provider_models SET available = 0, loaded = 0 WHERE provider_config_id = ? AND id = ?'
      );
      for (const old of existing) {
        if (!seenIds.has(old.id)) {
          markUnavailable.run(providerConfigId, old.id);
        }
      }
    });
    tx();
  }

  getProviderQuotaSnapshot(providerConfigId: string): ProviderQuotaSnapshot | null {
    const row = this.db
      .prepare('SELECT data_json FROM provider_quota_snapshots WHERE provider_config_id = ?')
      .get(providerConfigId) as { data_json: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.data_json) as ProviderQuotaSnapshot;
    } catch {
      return null;
    }
  }

  saveProviderQuotaSnapshot(snapshot: ProviderQuotaSnapshot): void {
    this.db
      .prepare(
        `INSERT INTO provider_quota_snapshots (provider_config_id, data_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(provider_config_id) DO UPDATE SET
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      )
      .run(snapshot.providerConfigId, JSON.stringify(snapshot), snapshot.lastUpdatedAt);
  }

  private hydrateProviderRow(r: Record<string, unknown>): StoredProviderConfigRow {
    let diagnostics: AdapterDiagnostics | null = null;
    if (typeof r.diagnostics_json === 'string' && r.diagnostics_json.length > 0) {
      try {
        diagnostics = JSON.parse(r.diagnostics_json) as AdapterDiagnostics;
      } catch {
        diagnostics = null;
      }
    }
    return {
      id: r.id as string,
      adapterId: r.adapter_id as string,
      providerKind: r.provider_kind as StoredProviderConfigRow['providerKind'],
      name: r.name as string,
      accountLabel: (r.account_label as string | null) ?? undefined,
      authMethod: (r.auth_method as ProviderAuthMethod | null) ?? undefined,
      enabled: Number(r.enabled) === 1,
      baseURL: (r.base_url as string | null) ?? undefined,
      binaryPath: (r.binary_path as string | null) ?? undefined,
      defaultModel: (r.default_model as string | null) ?? '',
      settings: r.settings_json
        ? (JSON.parse(r.settings_json as string) as Record<string, unknown>)
        : {},
      secretKeyRef: (r.secret_key_ref as string | null) ?? null,
      lastTestedAt: (r.last_tested_at as number | null) ?? null,
      lastTestOk:
        r.last_test_ok === null || r.last_test_ok === undefined
          ? null
          : Number(r.last_test_ok) === 1,
      lastError: (r.last_error as string | null) ?? null,
      version: (r.version as string | null) ?? null,
      resolvedBinaryPath: (r.resolved_binary_path as string | null) ?? null,
      authStatus: (r.auth_status as string | null) ?? null,
      diagnostics,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  // ============================================================================
  // Persistent Token Usage, Pricing & Limits
  // ============================================================================

  insertUsageRecord(record: UsageRecord & { dedupKey?: string }): boolean {
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO usage_records (
           id, session_id, execution_id, task_id, project_id, agent_profile_id,
           adapter_id, provider_config_id, model_id, prompt_tokens, completion_tokens,
           total_tokens, cost_usd, usage_source, is_local, dedup_key, recorded_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.sessionId ?? null,
        record.executionId ?? null,
        record.taskId ?? null,
        record.projectId ?? null,
        record.agentProfileId ?? null,
        record.adapterId,
        record.providerConfigId ?? null,
        record.modelId,
        record.promptTokens,
        record.completionTokens,
        record.totalTokens,
        record.costUsd ?? null,
        record.usageSource,
        record.isLocal ? 1 : 0,
        record.dedupKey ?? null,
        record.recordedAt
      );
    return res.changes > 0;
  }

  queryUsageRecords(filters: UsageFilterParams = {}): UsageRecord[] {
    const clauses: string[] = [];
    const args: unknown[] = [];

    if (filters.agentProfileId) {
      clauses.push('agent_profile_id = ?');
      args.push(filters.agentProfileId);
    }
    if (filters.adapterId) {
      clauses.push('adapter_id = ?');
      args.push(filters.adapterId);
    }
    if (filters.modelId) {
      clauses.push('model_id = ?');
      args.push(filters.modelId);
    }
    if (filters.providerConfigId) {
      clauses.push('provider_config_id = ?');
      args.push(filters.providerConfigId);
    }
    if (filters.projectId) {
      clauses.push('project_id = ?');
      args.push(filters.projectId);
    }
    if (filters.sessionId) {
      clauses.push('session_id = ?');
      args.push(filters.sessionId);
    }
    if (filters.since !== undefined) {
      clauses.push('recorded_at >= ?');
      args.push(filters.since);
    }
    if (filters.until !== undefined) {
      clauses.push('recorded_at <= ?');
      args.push(filters.until);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(1000, Math.max(1, filters.limit ?? 250));
    const rows = this.db
      .prepare(`SELECT * FROM usage_records ${where} ORDER BY recorded_at DESC LIMIT ?`)
      .all(...args, limit) as Array<Record<string, unknown>>;

    return rows.map(r => ({
      id: r.id as string,
      sessionId: (r.session_id as string | null) ?? undefined,
      executionId: (r.execution_id as string | null) ?? undefined,
      taskId: (r.task_id as string | null) ?? undefined,
      projectId: (r.project_id as string | null) ?? undefined,
      agentProfileId: (r.agent_profile_id as string | null) ?? undefined,
      adapterId: r.adapter_id as string,
      providerConfigId: (r.provider_config_id as string | null) ?? undefined,
      modelId: r.model_id as string,
      promptTokens: Number(r.prompt_tokens),
      completionTokens: Number(r.completion_tokens),
      totalTokens: Number(r.total_tokens),
      costUsd: r.cost_usd === null || r.cost_usd === undefined ? null : Number(r.cost_usd),
      usageSource: r.usage_source as UsageRecord['usageSource'],
      isLocal: Number(r.is_local) === 1,
      recordedAt: Number(r.recorded_at),
    }));
  }

  listUsageLimits(): UsageLimitConfig[] {
    const rows = this.db
      .prepare('SELECT * FROM usage_limits ORDER BY scope_type ASC, target_id ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map(r => ({
      id: r.id as string,
      scopeType: r.scope_type as UsageLimitConfig['scopeType'],
      targetId: r.target_id as string,
      dailyTokenLimit:
        r.daily_token_limit === null || r.daily_token_limit === undefined
          ? null
          : Number(r.daily_token_limit),
      monthlyTokenLimit:
        r.monthly_token_limit === null || r.monthly_token_limit === undefined
          ? null
          : Number(r.monthly_token_limit),
      dailyRequestLimit:
        r.daily_request_limit === null || r.daily_request_limit === undefined
          ? null
          : Number(r.daily_request_limit),
      monthlyBudgetUsd:
        r.monthly_budget_usd === null || r.monthly_budget_usd === undefined
          ? null
          : Number(r.monthly_budget_usd),
      alertThresholdPct: Number(r.alert_threshold_pct ?? 80),
      onLimitAction: r.on_limit_action as UsageLimitConfig['onLimitAction'],
      masterOverrideUntil:
        r.master_override_until === null || r.master_override_until === undefined
          ? null
          : Number(r.master_override_until),
      active: Number(r.active) === 1,
      updatedAt: Number(r.updated_at),
    }));
  }

  saveUsageLimit(input: Omit<UsageLimitConfig, 'updatedAt'>): UsageLimitConfig {
    const now = Date.now();
    const record: UsageLimitConfig = { ...input, updatedAt: now };
    this.db
      .prepare(
        `INSERT INTO usage_limits (
           id, scope_type, target_id, daily_token_limit, monthly_token_limit,
           daily_request_limit, monthly_budget_usd, alert_threshold_pct,
           on_limit_action, master_override_until, active, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(scope_type, target_id) DO UPDATE SET
           daily_token_limit = excluded.daily_token_limit,
           monthly_token_limit = excluded.monthly_token_limit,
           daily_request_limit = excluded.daily_request_limit,
           monthly_budget_usd = excluded.monthly_budget_usd,
           alert_threshold_pct = excluded.alert_threshold_pct,
           on_limit_action = excluded.on_limit_action,
           master_override_until = excluded.master_override_until,
           active = excluded.active,
           updated_at = excluded.updated_at`
      )
      .run(
        record.id,
        record.scopeType,
        record.targetId,
        record.dailyTokenLimit ?? null,
        record.monthlyTokenLimit ?? null,
        record.dailyRequestLimit ?? null,
        record.monthlyBudgetUsd ?? null,
        record.alertThresholdPct,
        record.onLimitAction,
        record.masterOverrideUntil ?? null,
        record.active ? 1 : 0,
        record.updatedAt
      );
    const saved = this.listUsageLimits().find(
      l => l.scopeType === record.scopeType && l.targetId === record.targetId
    );
    return saved ?? record;
  }

  deleteUsageLimit(id: string): boolean {
    const res = this.db.prepare('DELETE FROM usage_limits WHERE id = ?').run(id);
    return res.changes > 0;
  }

  listPricingRules(): ProviderPricingRule[] {
    const rows = this.db
      .prepare('SELECT * FROM provider_pricing ORDER BY provider_id ASC, model_pattern ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map(r => ({
      id: r.id as string,
      providerId: r.provider_id as string,
      modelPattern: r.model_pattern as string,
      inputPer1mUsd: Number(r.input_per_1m_usd),
      outputPer1mUsd: Number(r.output_per_1m_usd),
      updatedAt: Number(r.updated_at),
    }));
  }

  savePricingRule(input: Omit<ProviderPricingRule, 'updatedAt'>): ProviderPricingRule {
    const now = Date.now();
    const record: ProviderPricingRule = { ...input, updatedAt: now };
    this.db
      .prepare(
        `INSERT INTO provider_pricing (id, provider_id, model_pattern, input_per_1m_usd, output_per_1m_usd, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(provider_id, model_pattern) DO UPDATE SET
           input_per_1m_usd = excluded.input_per_1m_usd,
           output_per_1m_usd = excluded.output_per_1m_usd,
           updated_at = excluded.updated_at`
      )
      .run(
        record.id,
        record.providerId,
        record.modelPattern,
        record.inputPer1mUsd,
        record.outputPer1mUsd,
        record.updatedAt
      );
    return record;
  }

  // ============================================================================
  // Unified Store & Inventory
  // ============================================================================

  ensureWallet(defaultCredits = 2500): StoreWallet {
    const existing = this.db.prepare('SELECT * FROM store_wallet WHERE id = ?').get('master') as
      Record<string, unknown> | undefined;
    if (existing) {
      return {
        balanceCredits: Number(existing.balance_credits),
        lifetimeEarned: Number(existing.lifetime_earned),
        lifetimeSpent: Number(existing.lifetime_spent),
        updatedAt: Number(existing.updated_at),
      };
    }

    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO store_wallet (id, balance_credits, lifetime_earned, lifetime_spent, updated_at)
         VALUES ('master', ?, ?, 0, ?)`
      )
      .run(defaultCredits, defaultCredits, now);
    return {
      balanceCredits: defaultCredits,
      lifetimeEarned: defaultCredits,
      lifetimeSpent: 0,
      updatedAt: now,
    };
  }

  updateWallet(wallet: StoreWallet): StoreWallet {
    this.db
      .prepare(
        `UPDATE store_wallet SET balance_credits = ?, lifetime_earned = ?, lifetime_spent = ?, updated_at = ?
         WHERE id = 'master'`
      )
      .run(wallet.balanceCredits, wallet.lifetimeEarned, wallet.lifetimeSpent, wallet.updatedAt);
    return wallet;
  }

  listInventory(): Map<string, { quantity: number; installedCount: number; acquiredAt: number }> {
    const rows = this.db
      .prepare('SELECT item_id, quantity, installed_count, acquired_at FROM store_inventory')
      .all() as Array<{
      item_id: string;
      quantity: number;
      installed_count: number;
      acquired_at: number;
    }>;
    const map = new Map<string, { quantity: number; installedCount: number; acquiredAt: number }>();
    for (const r of rows) {
      map.set(r.item_id, {
        quantity: Number(r.quantity),
        installedCount: Number(r.installed_count),
        acquiredAt: Number(r.acquired_at),
      });
    }
    return map;
  }

  upsertInventoryItem(
    itemId: string,
    quantity: number,
    installedCount: number,
    acquiredAt = Date.now()
  ): void {
    this.db
      .prepare(
        `INSERT INTO store_inventory (item_id, quantity, installed_count, acquired_at, data_json)
         VALUES (?, ?, ?, ?, '{}')
         ON CONFLICT(item_id) DO UPDATE SET
           quantity = excluded.quantity,
           installed_count = excluded.installed_count`
      )
      .run(itemId, quantity, installedCount, acquiredAt);
  }

  recordStoreTransaction(tx: StoreTransaction): StoreTransaction {
    this.db
      .prepare(
        `INSERT INTO store_transactions (id, item_id, quantity, unit_price, total_price, kind, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(tx.id, tx.itemId, tx.quantity, tx.unitPrice, tx.totalPrice, tx.kind, tx.createdAt);
    return tx;
  }

  listStoreTransactions(limit = 100): StoreTransaction[] {
    const rows = this.db
      .prepare('SELECT * FROM store_transactions ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map(r => ({
      id: r.id as string,
      itemId: r.item_id as string,
      quantity: Number(r.quantity),
      unitPrice: Number(r.unit_price),
      totalPrice: Number(r.total_price),
      kind: r.kind as StoreTransaction['kind'],
      createdAt: Number(r.created_at),
    }));
  }

  // ============================================================================
  // Unified App Preferences
  // ============================================================================

  getPreferencesRaw(): AppPreferences | null {
    const row = this.db
      .prepare('SELECT value_json FROM app_preferences WHERE key = ?')
      .get('app_preferences') as { value_json: string } | undefined;
    return row ? (JSON.parse(row.value_json) as AppPreferences) : null;
  }

  savePreferencesRaw(prefs: AppPreferences): AppPreferences {
    this.db
      .prepare(
        `INSERT INTO app_preferences (key, value_json, updated_at)
         VALUES ('app_preferences', ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`
      )
      .run(JSON.stringify(prefs), prefs.updatedAt);
    return prefs;
  }

  // Native agents the user allowed the app to use: { claude: <authorized at>, … }

  isNativeAgentAuthorized(kind: string): boolean {
    return this.nativeAgentAuthorizations()[kind] !== undefined;
  }

  setNativeAgentAuthorized(kind: string, authorized: boolean): void {
    const current = this.nativeAgentAuthorizations();
    if (authorized) current[kind] ??= Date.now();
    else delete current[kind];
    this.db
      .prepare(
        `INSERT INTO app_preferences (key, value_json, updated_at)
         VALUES ('native_agent_authorizations', ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`
      )
      .run(JSON.stringify(current), Date.now());
  }

  private nativeAgentAuthorizations(): Record<string, number> {
    const row = this.db
      .prepare('SELECT value_json FROM app_preferences WHERE key = ?')
      .get('native_agent_authorizations') as { value_json: string } | undefined;
    return row ? (JSON.parse(row.value_json) as Record<string, number>) : {};
  }
}
