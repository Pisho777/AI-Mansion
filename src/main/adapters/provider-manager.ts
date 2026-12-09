/**
 * Provider & Credentials Manager — AI MANSION
 * Centralizes provider configurations, real adapter capabilities, model discovery,
 * connection testing, and DPAPI secret storage via SecretsManager (zero plaintext secrets).
 */

import type {
  AdapterConfig,
  AdapterExtendedCapabilities,
  AgentProviderBindingInput,
  AppConfig,
  ProviderConfigInput,
  ProviderConfigRecord,
  ProviderKind,
  ProviderTestResult,
} from '@shared/types';
import { agentProviderBindingInputSchema, providerConfigInputSchema } from '@shared/schemas';
import { generateUUID, NotFoundError, ValidationError } from '@shared/utils';
import type { AdapterRegistry } from './index';
import type { StoredProviderConfigRow } from '../persistence/central-repository';
import type { MansionDatabase } from '../persistence/database';
import type { SecretsManager } from '../security/secrets-manager';

export function maskSecretValue(raw: string | null | undefined): string | null {
  if (!raw || raw.trim().length === 0) return null;
  const trimmed = raw.trim();
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

export function buildExtendedCapabilities(
  kind: ProviderKind,
  runtimeCaps?: Partial<AdapterExtendedCapabilities>
): AdapterExtendedCapabilities {
  const baseDefaults: Record<ProviderKind, AdapterExtendedCapabilities> = {
    hermes: {
      streaming: true,
      tools: true,
      approvals: true,
      fileOperations: true,
      webSearch: true,
      subagents: true,
      reasoning: true,
      sessionPersistence: true,
      cancellation: true,
      modelSelection: true,
      usageReporting: 'provider',
      supportsApiKey: true,
      supportsEndpointUrl: true,
      contextWindow: 128000,
      rateLimitNote: 'Controlado pelo servidor Hermes / provedor upstream',
    },
    codex: {
      streaming: true,
      tools: true,
      approvals: true,
      fileOperations: true,
      webSearch: false,
      subagents: false,
      reasoning: true,
      sessionPersistence: true,
      cancellation: true,
      modelSelection: true,
      usageReporting: 'provider',
      supportsApiKey: false,
      supportsEndpointUrl: false,
      contextWindow: 192000,
      rateLimitNote: 'Cota vinculada à sessão/CLI Codex local',
    },
    antigravity: {
      streaming: true,
      tools: true,
      approvals: true,
      fileOperations: true,
      webSearch: true,
      subagents: true,
      reasoning: true,
      sessionPersistence: true,
      cancellation: true,
      modelSelection: true,
      usageReporting: 'provider',
      supportsApiKey: false,
      supportsEndpointUrl: false,
      contextWindow: 1000000,
      rateLimitNote: 'Cota e sessão vinculadas ao Google Antigravity CLI (agy)',
    },
    claude: {
      streaming: true,
      tools: true,
      approvals: true,
      fileOperations: true,
      webSearch: true,
      subagents: true,
      reasoning: true,
      sessionPersistence: true,
      cancellation: true,
      modelSelection: true,
      usageReporting: 'provider',
      supportsApiKey: true,
      supportsEndpointUrl: false,
      contextWindow: 200000,
      rateLimitNote:
        'Autenticação via Claude Code CLI (claude auth login) ou ANTHROPIC_API_KEY via SecretsManager',
    },
    ollama: {
      streaming: true,
      tools: false,
      approvals: false,
      fileOperations: false,
      webSearch: false,
      subagents: false,
      reasoning: false,
      sessionPersistence: false,
      cancellation: true,
      modelSelection: true,
      usageReporting: 'adapter',
      supportsApiKey: false,
      supportsEndpointUrl: true,
      rateLimitNote: 'Execução local (Ollama)',
    },
    lmstudio: {
      streaming: true,
      tools: false,
      approvals: false,
      fileOperations: false,
      webSearch: false,
      subagents: false,
      reasoning: false,
      sessionPersistence: false,
      cancellation: true,
      modelSelection: true,
      usageReporting: 'adapter',
      supportsApiKey: false,
      supportsEndpointUrl: true,
      rateLimitNote: 'Execução local (LM Studio)',
    },
    mock: {
      streaming: true,
      tools: true,
      approvals: false,
      fileOperations: false,
      webSearch: false,
      subagents: false,
      reasoning: false,
      sessionPersistence: false,
      cancellation: true,
      modelSelection: false,
      usageReporting: 'adapter',
      supportsApiKey: false,
      supportsEndpointUrl: false,
      rateLimitNote: 'Simulação determinística em memória',
    },
  };

  const merged = {
    ...baseDefaults[kind],
    ...(runtimeCaps ?? {}),
    supportsApiKey: baseDefaults[kind].supportsApiKey,
    supportsEndpointUrl: baseDefaults[kind].supportsEndpointUrl,
  };
  if (kind === 'ollama' || kind === 'lmstudio') {
    merged.tools = false;
    merged.reasoning = false;
    merged.approvals = false;
    merged.fileOperations = false;
    merged.webSearch = false;
    merged.subagents = false;
  }
  return merged;
}

export class ProviderManager {
  constructor(
    private readonly database: MansionDatabase,
    private readonly registry: AdapterRegistry,
    private readonly secretsManager: SecretsManager,
    private readonly syncAppConfigAgent?: (cfg: AdapterConfig) => Promise<void> | void
  ) {}

  seedFromRuntimeConfig(appConfig: AppConfig): Promise<void> {
    const existing = this.database.central.listProviderConfigs();
    const now = Date.now();
    const candidates: Array<{
      id: string;
      adapterId: string;
      kind: ProviderKind;
      name: string;
      enabled: boolean;
      baseURL?: string;
      binaryPath?: string;
      defaultModel: string;
      settings: Record<string, unknown>;
      secretRef?: string | null;
    }> = [];

    if (existing.length === 0) {
      for (const [id, agentCfg] of Object.entries(appConfig.agents)) {
        if (id === 'hermes' || agentCfg.hermes) {
          candidates.push({
            id: 'prov_hermes_default',
            adapterId: id,
            kind: 'hermes',
            name: agentCfg.name || 'Hermes Agent',
            enabled: agentCfg.enabled,
            baseURL: agentCfg.hermes?.baseURL ?? 'http://127.0.0.1:8642',
            defaultModel: 'hermes-agent',
            settings: {},
            secretRef: 'hermes_api_key',
          });
        } else if (id === 'codex' || agentCfg.codex) {
          candidates.push({
            id: 'prov_codex_default',
            adapterId: id,
            kind: 'codex',
            name: agentCfg.name || 'OpenAI Codex CLI',
            enabled: agentCfg.enabled,
            binaryPath: agentCfg.codex?.binaryPath ?? '',
            defaultModel: agentCfg.codex?.defaultModel ?? 'gpt-5-codex',
            settings: {
              approvalPolicy: agentCfg.codex?.approvalPolicy ?? 'on-request',
              sandbox: agentCfg.codex?.sandbox ?? 'workspace-write',
              codexHome: agentCfg.codex?.codexHome ?? '',
            },
            secretRef: null,
          });
        } else if (id === 'antigravity' || agentCfg.antigravity) {
          candidates.push({
            id: 'prov_antigravity_default',
            adapterId: id,
            kind: 'antigravity',
            name: agentCfg.name || 'Google Antigravity CLI',
            enabled: agentCfg.enabled,
            binaryPath: agentCfg.antigravity?.binaryPath ?? '',
            defaultModel: agentCfg.antigravity?.defaultModel ?? 'gemini-4-neon-high',
            settings: {
              mode: agentCfg.antigravity?.mode ?? 'plan',
              thoughtLevel: agentCfg.antigravity?.thoughtLevel ?? 'medium',
            },
            secretRef: null,
          });
        } else if (id === 'claude' || agentCfg.claude) {
          candidates.push({
            id: 'prov_claude_default',
            adapterId: id,
            kind: 'claude',
            name: agentCfg.name || 'Claude Code CLI',
            enabled: agentCfg.enabled,
            binaryPath: agentCfg.claude?.binaryPath ?? '',
            defaultModel: agentCfg.claude?.defaultModel ?? 'claude-sonnet-4-6',
            settings: {
              permissionMode: agentCfg.claude?.permissionMode ?? 'default',
            },
            secretRef: 'claude_api_key',
          });
        } else if (id === 'ollama' || agentCfg.ollama) {
          candidates.push({
            id: 'prov_ollama_default',
            adapterId: id,
            kind: 'ollama',
            name: agentCfg.name || 'Ollama Local',
            enabled: agentCfg.enabled,
            baseURL: agentCfg.ollama?.baseURL ?? 'http://127.0.0.1:11434',
            defaultModel: agentCfg.ollama?.defaultModel ?? '',
            settings: {
              keepAlive: agentCfg.ollama?.keepAlive ?? '5m',
              allowRemoteHost: agentCfg.ollama?.allowRemoteHost ?? false,
            },
            secretRef: null,
          });
        } else if (id === 'lmstudio' || agentCfg.lmstudio) {
          candidates.push({
            id: 'prov_lmstudio_default',
            adapterId: id,
            kind: 'lmstudio',
            name: agentCfg.name || 'LM Studio Local',
            enabled: agentCfg.enabled,
            baseURL: agentCfg.lmstudio?.baseURL ?? 'http://127.0.0.1:1234/v1',
            defaultModel: agentCfg.lmstudio?.defaultModel ?? '',
            settings: {
              allowRemoteHost: agentCfg.lmstudio?.allowRemoteHost ?? false,
            },
            secretRef: null,
          });
        } else if (id === 'mock' || agentCfg.mock) {
          candidates.push({
            id: 'prov_mock_default',
            adapterId: id,
            kind: 'mock',
            name: agentCfg.name || 'Mock Simulador',
            enabled: agentCfg.enabled,
            defaultModel: 'mock-v1',
            settings: { ...(agentCfg.mock ?? {}) },
            secretRef: null,
          });
        }
      }

      if (!candidates.some(c => c.kind === 'hermes')) {
        candidates.unshift({
          id: 'prov_hermes_default',
          adapterId: 'hermes',
          kind: 'hermes',
          name: 'Hermes Agent',
          enabled: true,
          baseURL:
            process.env.AI_MANSION_HERMES_BASE_URL?.trim() &&
            process.env.AI_MANSION_HERMES_BASE_URL.trim().length > 0
              ? process.env.AI_MANSION_HERMES_BASE_URL.trim()
              : 'http://127.0.0.1:8642',
          defaultModel: 'hermes-agent',
          settings: {},
          secretRef: 'hermes_api_key',
        });
      }
    }

    // Ensure Antigravity and Claude Code defaults exist once on upgraded DBs too
    if (
      !existing.some(p => p.providerKind === 'antigravity') &&
      !candidates.some(c => c.kind === 'antigravity')
    ) {
      candidates.push({
        id: 'prov_antigravity_default',
        adapterId: 'antigravity',
        kind: 'antigravity',
        name: 'Google Antigravity CLI',
        enabled: true,
        binaryPath: '',
        defaultModel: 'gemini-4-neon-high',
        settings: { mode: 'plan', thoughtLevel: 'medium' },
        secretRef: null,
      });
    }
    if (
      !existing.some(p => p.providerKind === 'claude') &&
      !candidates.some(c => c.kind === 'claude')
    ) {
      candidates.push({
        id: 'prov_claude_default',
        adapterId: 'claude',
        kind: 'claude',
        name: 'Claude Code CLI',
        enabled: true,
        binaryPath: '',
        defaultModel: 'claude-sonnet-4-6',
        settings: { permissionMode: 'default' },
        secretRef: 'claude_api_key',
      });
    }

    for (const c of candidates) {
      this.database.central.saveProviderConfig({
        id: c.id,
        adapterId: c.adapterId,
        providerKind: c.kind,
        name: c.name,
        enabled: c.enabled,
        baseURL: c.baseURL,
        binaryPath: c.binaryPath,
        defaultModel: c.defaultModel,
        settings: c.settings,
        secretKeyRef: c.secretRef ?? null,
        createdAt: now,
        updatedAt: now,
      });
    }
    return Promise.resolve();
  }

  async getEnabledAdapterConfigs(): Promise<AdapterConfig[]> {
    const rows = this.database.central.listProviderConfigs();
    const configs: AdapterConfig[] = [];
    for (const row of rows) {
      configs.push(await this.buildAdapterConfig(row));
    }
    return configs;
  }

  private getSecretKeyName(id: string, kind: ProviderKind, adapterId: string): string {
    if (kind === 'hermes' && adapterId === 'hermes' && id === 'prov_hermes_default') {
      return 'hermes_api_key';
    }
    if (kind === 'claude' && adapterId === 'claude' && id === 'prov_claude_default') {
      return 'claude_api_key';
    }
    return `provider_${id}_api_key`;
  }

  async listProviders(): Promise<ProviderConfigRecord[]> {
    const rows = this.database.central.listProviderConfigs();
    const publicInfos = this.registry.listPublicInfo();
    const result: ProviderConfigRecord[] = [];

    for (const row of rows) {
      const runtimeInfo = publicInfos.find(p => p.id === row.adapterId);
      let secretMask: string | null = null;
      let hasSecret = false;
      if (row.secretKeyRef) {
        try {
          const val = await this.secretsManager.retrieve(row.secretKeyRef);
          if (val && val.trim().length > 0) {
            hasSecret = true;
            secretMask = maskSecretValue(val);
          }
        } catch {
          hasSecret = false;
          secretMask = null;
        }
      }

      result.push({
        id: row.id,
        adapterId: row.adapterId,
        providerKind: row.providerKind,
        name: row.name,
        enabled: row.enabled,
        baseURL: row.baseURL,
        binaryPath: row.binaryPath,
        defaultModel: row.defaultModel,
        settings: row.settings,
        hasSecret,
        secretMask,
        status: runtimeInfo?.status ?? (row.enabled ? 'disconnected' : 'offline'),
        healthy: runtimeInfo?.healthy ?? false,
        capabilities: buildExtendedCapabilities(row.providerKind, runtimeInfo?.capabilities),
        lastTestedAt: row.lastTestedAt ?? null,
        lastTestOk: row.lastTestOk ?? null,
        lastError: runtimeInfo?.lastError ?? row.lastError ?? null,
        version: runtimeInfo?.version ?? row.version ?? null,
        resolvedBinaryPath:
          runtimeInfo?.diagnostics?.resolvedBinaryPath ?? row.resolvedBinaryPath ?? null,
        authStatus: runtimeInfo?.diagnostics?.authStatus ?? row.authStatus ?? null,
        diagnostics: runtimeInfo?.diagnostics ?? row.diagnostics ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      });
    }

    return result;
  }

  async saveProvider(rawInput: ProviderConfigInput): Promise<ProviderConfigRecord> {
    const parsed = providerConfigInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Configuração de provedor inválida'
      );
    }

    const input = parsed.data;
    const now = Date.now();
    const id = input.id ?? `prov_${input.providerKind}_${generateUUID().slice(0, 8)}`;
    const existing = this.database.central.getProviderConfig(id);
    const trimmedAdapter = input.adapterId?.trim();
    const adapterId =
      trimmedAdapter && trimmedAdapter.length > 0
        ? trimmedAdapter
        : (existing?.adapterId ?? input.providerKind);
    const secretRef =
      existing?.secretKeyRef ?? this.getSecretKeyName(id, input.providerKind, adapterId);

    if (input.clearApiKey) {
      await this.secretsManager.delete(secretRef).catch(() => undefined);
    } else if (input.apiKey && input.apiKey.trim().length > 0) {
      await this.secretsManager.store(secretRef, input.apiKey.trim());
    }

    const row: StoredProviderConfigRow = {
      id,
      adapterId,
      providerKind: input.providerKind,
      name: input.name.trim(),
      enabled: input.enabled ?? existing?.enabled ?? true,
      baseURL: input.baseURL ?? existing?.baseURL,
      binaryPath: input.binaryPath ?? existing?.binaryPath,
      defaultModel: input.defaultModel ?? existing?.defaultModel ?? '',
      settings: { ...(existing?.settings ?? {}), ...(input.settings ?? {}) },
      secretKeyRef:
        input.providerKind === 'hermes' || input.providerKind === 'claude' || Boolean(input.apiKey)
          ? secretRef
          : (existing?.secretKeyRef ?? null),
      lastTestedAt: existing?.lastTestedAt ?? null,
      lastTestOk: existing?.lastTestOk ?? null,
      lastError: existing?.lastError ?? null,
      version: existing?.version ?? null,
      resolvedBinaryPath: existing?.resolvedBinaryPath ?? null,
      authStatus: existing?.authStatus ?? null,
      diagnostics: existing?.diagnostics ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.database.central.saveProviderConfig(row);

    const adapterCfg = await this.buildAdapterConfig(row);
    if (this.syncAppConfigAgent) {
      await this.syncAppConfigAgent(adapterCfg);
    }
    try {
      await this.registry.initialize([adapterCfg]);
    } catch {
      // Reflected cleanly on test/health status without leaking secrets
    }

    this.database.appendAuditLog({
      component: 'provider-manager',
      action: 'provider_config_saved',
      agentId: row.adapterId,
      payload: {
        providerId: row.id,
        providerKind: row.providerKind,
        enabled: row.enabled,
        defaultModel: row.defaultModel,
        hasSecretUpdated: Boolean(input.apiKey?.trim()),
        secretCleared: Boolean(input.clearApiKey),
      },
    });

    const all = await this.listProviders();
    const found = all.find(p => p.id === row.id);
    if (!found) {
      throw new NotFoundError('ProviderConfig', row.id);
    }
    return found;
  }

  async clearProviderKey(id: string): Promise<ProviderConfigRecord> {
    const existing = this.database.central.getProviderConfig(id);
    if (!existing) {
      throw new NotFoundError('ProviderConfig', id);
    }
    if (existing.secretKeyRef) {
      await this.secretsManager.delete(existing.secretKeyRef).catch(() => undefined);
    }
    const all = await this.listProviders();
    const updated = all.find(p => p.id === id);
    if (!updated) throw new NotFoundError('ProviderConfig', id);
    return updated;
  }

  async deleteProvider(id: string): Promise<boolean> {
    const existing = this.database.central.getProviderConfig(id);
    if (!existing) return false;
    if (existing.secretKeyRef) {
      await this.secretsManager.delete(existing.secretKeyRef).catch(() => undefined);
    }
    return this.database.central.deleteProviderConfig(id);
  }

  async testProvider(id: string): Promise<ProviderTestResult> {
    const row = this.database.central.getProviderConfig(id);
    if (!row) {
      throw new NotFoundError('ProviderConfig', id);
    }

    const now = Date.now();
    const adapterCfg = await this.buildAdapterConfig({ ...row, enabled: true });
    try {
      await this.registry.initialize([adapterCfg]);
      const health = await this.registry.checkAdapterHealth(row.adapterId);
      const diagnostics =
        health?.diagnostics ??
        (await this.registry.getAdapterDiagnostics(row.adapterId).catch(() => null)) ??
        undefined;
      const initError = this.registry.getInitError(row.adapterId);
      const ok = Boolean(health?.healthy);
      let models: ProviderTestResult['models'] = [];

      const listed = await this.registry.getAdapterModels(row.adapterId).catch(() => []);
      if (listed.length > 0) {
        models = listed.map(m => ({
          id: m.id,
          name: m.name ?? m.id,
          loaded: m.loaded,
          quantization: m.quantization,
        }));
      } else if (row.providerKind === 'hermes' && row.baseURL) {
        models = await this.fetchHermesModels(row.baseURL, row.secretKeyRef).catch(() => []);
      } else if (row.defaultModel) {
        models = [{ id: row.defaultModel, name: row.defaultModel }];
      }

      const detailMsg = ok
        ? (health?.details ?? 'Conexão validada com sucesso')
        : (initError ?? diagnostics?.errorMessage ?? health?.details ?? 'Provedor indisponível');

      this.database.central.saveProviderConfig({
        ...row,
        lastTestedAt: now,
        lastTestOk: ok,
        lastError: ok ? null : detailMsg,
        version: health?.version ?? diagnostics?.version ?? row.version ?? null,
        resolvedBinaryPath: diagnostics?.resolvedBinaryPath ?? row.resolvedBinaryPath ?? null,
        authStatus: diagnostics?.authStatus ?? row.authStatus ?? null,
        diagnostics: diagnostics ?? row.diagnostics ?? null,
        updatedAt: now,
      });

      return {
        providerId: row.id,
        adapterId: row.adapterId,
        ok,
        status: ok
          ? 'idle'
          : diagnostics?.errorCode === 'AUTH_ERROR' || initError
            ? 'error'
            : 'disconnected',
        details: detailMsg,
        version: health?.version ?? diagnostics?.version,
        resolvedBinaryPath: diagnostics?.resolvedBinaryPath,
        authStatus: diagnostics?.authStatus,
        authDetails: diagnostics?.authDetails ?? diagnostics?.hint,
        diagnostics,
        models,
        testedAt: now,
      };
    } catch (error) {
      const safeErr = error instanceof Error ? error.message : 'Falha ao testar conexão';
      this.database.central.saveProviderConfig({
        ...row,
        lastTestedAt: now,
        lastTestOk: false,
        lastError: safeErr,
        updatedAt: now,
      });
      return {
        providerId: row.id,
        adapterId: row.adapterId,
        ok: false,
        status: 'error',
        details: safeErr,
        testedAt: now,
      };
    }
  }

  bindAgentToProvider(rawInput: AgentProviderBindingInput): Promise<{ ok: boolean }> {
    const parsed = agentProviderBindingInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Associação inválida');
    }
    const input = parsed.data;
    const provider = this.database.central.getProviderConfig(input.providerConfigId);
    if (!provider) {
      throw new NotFoundError('ProviderConfig', input.providerConfigId);
    }

    if (input.agentProfileId) {
      const profile = this.database.org.getAgentProfile(input.agentProfileId);
      if (!profile) {
        throw new NotFoundError('OrganizationalAgentProfile', input.agentProfileId);
      }
      this.database.org.saveAgentProfile({
        ...profile,
        providerAdapterId: provider.adapterId,
        modelId: input.modelId,
      });
      if (profile.characterId) {
        this.database.updateCharacter(profile.characterId, {
          agentId: provider.adapterId,
          modelId: input.modelId,
        });
      }
    }

    if (input.characterId) {
      const ch = this.database.getCharacter(input.characterId);
      if (ch) {
        this.database.updateCharacter(ch.id, {
          agentId: provider.adapterId,
          modelId: input.modelId,
        });
      }
    }

    this.database.appendAuditLog({
      component: 'provider-manager',
      action: 'agent_provider_bound',
      agentId: provider.adapterId,
      payload: {
        providerId: provider.id,
        modelId: input.modelId,
        agentProfileId: input.agentProfileId ?? null,
        characterId: input.characterId ?? null,
      },
    });
    return Promise.resolve({ ok: true });
  }

  private async fetchHermesModels(
    baseURL: string,
    secretKeyRef?: string | null
  ): Promise<ProviderTestResult['models']> {
    const url = `${baseURL.replace(/\/$/, '')}/v1/models`;
    const parsed = new URL(url);
    if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsed.hostname)) {
      return [];
    }
    const headers: Record<string, string> = {};
    if (secretKeyRef) {
      const key = await this.secretsManager.retrieve(secretKeyRef).catch(() => null);
      if (key) headers.Authorization = `Bearer ${key}`;
    }
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: Array<{ id?: string; owned_by?: string }> };
    return (data.data ?? []).filter(m => Boolean(m.id)).map(m => ({ id: m.id!, name: m.id! }));
  }

  private async buildAdapterConfig(row: StoredProviderConfigRow): Promise<AdapterConfig> {
    const secret = row.secretKeyRef
      ? ((await this.secretsManager.retrieve(row.secretKeyRef).catch(() => null)) ?? '')
      : '';

    if (row.providerKind === 'hermes') {
      return {
        id: row.adapterId,
        name: row.name,
        enabled: row.enabled,
        providerKind: 'hermes',
        hermes: {
          baseURL: row.baseURL ?? 'http://127.0.0.1:8642',
          apiKey: secret,
        },
      };
    }

    if (row.providerKind === 'codex') {
      return {
        id: row.adapterId,
        name: row.name,
        enabled: row.enabled,
        providerKind: 'codex',
        codex: {
          binaryPath: row.binaryPath,
          defaultModel: row.defaultModel || 'gpt-5-codex',
          approvalPolicy: row.settings.approvalPolicy as 'untrusted' | 'on-request' | 'never',
          sandbox: row.settings.sandbox as 'read-only' | 'workspace-write' | 'danger-full-access',
          codexHome: (row.settings.codexHome as string | undefined) ?? undefined,
        },
      };
    }

    if (row.providerKind === 'antigravity') {
      const bin = row.binaryPath?.trim();
      const mod = row.defaultModel.trim();
      return {
        id: row.adapterId,
        name: row.name,
        enabled: row.enabled,
        providerKind: 'antigravity',
        antigravity: {
          binaryPath: bin && bin.length > 0 ? bin : undefined,
          defaultModel: mod.length > 0 ? mod : undefined,
          mode: (row.settings.mode as string | undefined) ?? 'plan',
          thoughtLevel: (row.settings.thoughtLevel as string | undefined) ?? undefined,
          sandbox: typeof row.settings.sandbox === 'boolean' ? row.settings.sandbox : undefined,
        },
      };
    }

    if (row.providerKind === 'claude') {
      const bin = row.binaryPath?.trim();
      const mod = row.defaultModel.trim();
      const cleanSecret = secret.trim();
      return {
        id: row.adapterId,
        name: row.name,
        enabled: row.enabled,
        providerKind: 'claude',
        claude: {
          binaryPath: bin && bin.length > 0 ? bin : undefined,
          apiKey: cleanSecret.length > 0 ? cleanSecret : undefined,
          defaultModel: mod.length > 0 ? mod : undefined,
          permissionMode:
            (row.settings.permissionMode as
              'default' | 'acceptEdits' | 'plan' | 'dontAsk' | undefined) ?? 'default',
        },
      };
    }

    if (row.providerKind === 'ollama') {
      return {
        id: row.adapterId,
        name: row.name,
        enabled: row.enabled,
        providerKind: 'ollama',
        ollama: {
          baseURL: row.baseURL ?? 'http://127.0.0.1:11434',
          defaultModel: row.defaultModel,
          keepAlive: (row.settings.keepAlive as string | number | undefined) ?? '5m',
          allowRemoteHost: Boolean(row.settings.allowRemoteHost),
        },
      };
    }

    if (row.providerKind === 'lmstudio') {
      return {
        id: row.adapterId,
        name: row.name,
        enabled: row.enabled,
        providerKind: 'lmstudio',
        lmstudio: {
          baseURL: row.baseURL ?? 'http://127.0.0.1:1234/v1',
          defaultModel: row.defaultModel,
          allowRemoteHost: Boolean(row.settings.allowRemoteHost),
        },
      };
    }

    return {
      id: row.adapterId,
      name: row.name,
      enabled: row.enabled,
      providerKind: 'mock',
      mock: row.settings as AdapterConfig['mock'],
    };
  }
}
