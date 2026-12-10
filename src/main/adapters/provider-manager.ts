/**
 * Provider & Credentials Manager — AI MANSION
 * Centralizes provider configurations, real adapter capabilities, model discovery,
 * connection testing, and DPAPI secret storage via SecretsManager (zero plaintext secrets).
 */

import type {
  AdapterConfig,
  AdapterDiagnostics,
  AdapterExtendedCapabilities,
  AdapterPublicInfo,
  AgentProviderBindingInput,
  AppConfig,
  DataOriginKind,
  ProviderAuthActionResult,
  ProviderAuthMethod,
  ProviderCatalogEntry,
  ProviderConfigInput,
  ProviderConfigRecord,
  ProviderConnectionState,
  ProviderDependentsInfo,
  ProviderKind,
  ProviderModelDescriptor,
  ProviderQuotaSnapshot,
  ProviderTestResult,
  QuotaWindowMetric,
} from '@shared/types';
import { agentProviderBindingInputSchema, providerConfigInputSchema } from '@shared/schemas';
import { generateUUID, NotFoundError, ValidationError } from '@shared/utils';
import type { UsageTracker } from '../events/usage-tracker';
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
    openai: {
      streaming: true,
      tools: true,
      approvals: false,
      fileOperations: false,
      webSearch: false,
      subagents: false,
      reasoning: true,
      sessionPersistence: false,
      cancellation: true,
      modelSelection: true,
      usageReporting: 'provider',
      supportsApiKey: true,
      supportsEndpointUrl: true,
      contextWindow: 128000,
      rateLimitNote: 'API OpenAI (consumo medido por tokens/créditos da conta)',
    },
    anthropic: {
      streaming: true,
      tools: true,
      approvals: false,
      fileOperations: false,
      webSearch: false,
      subagents: false,
      reasoning: true,
      sessionPersistence: false,
      cancellation: true,
      modelSelection: true,
      usageReporting: 'provider',
      supportsApiKey: true,
      supportsEndpointUrl: true,
      contextWindow: 200000,
      rateLimitNote: 'API Anthropic (consumo por API Key; distinto da assinatura Claude Code)',
    },
    google: {
      streaming: true,
      tools: true,
      approvals: false,
      fileOperations: false,
      webSearch: false,
      subagents: false,
      reasoning: true,
      sessionPersistence: false,
      cancellation: true,
      modelSelection: true,
      usageReporting: 'provider',
      supportsApiKey: true,
      supportsEndpointUrl: true,
      contextWindow: 1000000,
      rateLimitNote: 'Google Gemini API (Google AI Studio)',
    },
    nvidia: {
      streaming: true,
      tools: true,
      approvals: false,
      fileOperations: false,
      webSearch: false,
      subagents: false,
      reasoning: true,
      sessionPersistence: false,
      cancellation: true,
      modelSelection: true,
      usageReporting: 'provider',
      supportsApiKey: true,
      supportsEndpointUrl: true,
      contextWindow: 128000,
      rateLimitNote: 'NVIDIA NIM / Integrate API (compatível com OpenAI /v1/models)',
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

const CLOUD_API_KINDS = new Set<ProviderKind>(['openai', 'anthropic', 'google', 'nvidia']);

export const PROVIDER_CATALOG: ProviderCatalogEntry[] = [
  {
    kind: 'hermes',
    displayName: 'Hermes Agent',
    icon: '🕊️',
    integrationType: 'daemon',
    description: 'Maid-chefe, orquestradora e agente autônomo via Gateway Runs API (/v1/runs).',
    supportedAuthMethods: ['api_key', 'local'],
    defaultBaseURL: 'http://127.0.0.1:8642',
    defaultModel: 'hermes-agent',
    supportsEndpointUrl: true,
    supportsBinaryPath: false,
    supportsModelDiscovery: true,
    supportsSubscriptionQuota: false,
    supportsApiUsage: true,
    installHint: 'Inicie o Gateway do Hermes Agent na porta local configurada (padrão 8642).',
  },
  {
    kind: 'claude',
    displayName: 'Claude Code CLI',
    icon: '🧠',
    integrationType: 'cli',
    description: 'Agente oficial Anthropic Claude Code via modo headless bidirecional.',
    supportedAuthMethods: ['cli', 'api_key'],
    defaultModel: 'claude-sonnet-4-6',
    supportsEndpointUrl: false,
    supportsBinaryPath: true,
    supportsModelDiscovery: true,
    supportsSubscriptionQuota: false,
    supportsApiUsage: true,
    loginCommandHint: 'claude auth login',
    installHint:
      'Instale o CLI oficial Claude Code e autentique com `claude auth login` ou informe uma ANTHROPIC_API_KEY.',
  },
  {
    kind: 'antigravity',
    displayName: 'Google Antigravity',
    icon: '✨',
    integrationType: 'cli',
    description: 'Agente Google Antigravity via protocolo ACP oficial (`agy acp`).',
    supportedAuthMethods: ['cli', 'oauth'],
    defaultModel: 'gemini-4-neon-high',
    supportsEndpointUrl: false,
    supportsBinaryPath: true,
    supportsModelDiscovery: true,
    supportsSubscriptionQuota: false,
    supportsApiUsage: true,
    loginCommandHint: 'agy acp --login',
    installHint: 'Instale o CLI `agy` e autentique com sua conta Google AI Pro/Ultra.',
  },
  {
    kind: 'codex',
    displayName: 'OpenAI Codex CLI',
    icon: '⚡',
    integrationType: 'cli',
    description: 'Agente OpenAI Codex CLI via JSON-RPC stdio (`codex app-server`).',
    supportedAuthMethods: ['cli', 'api_key'],
    defaultModel: 'gpt-5-codex',
    supportsEndpointUrl: false,
    supportsBinaryPath: true,
    supportsModelDiscovery: true,
    supportsSubscriptionQuota: false,
    supportsApiUsage: true,
    loginCommandHint: 'codex login',
    installHint: 'Instale o Codex CLI e execute `codex login` no terminal.',
  },
  {
    kind: 'ollama',
    displayName: 'Ollama (Local)',
    icon: '🦙',
    integrationType: 'local_server',
    description: 'Inferência local gratuita via servidor Ollama (custo $0).',
    supportedAuthMethods: ['local'],
    defaultBaseURL: 'http://127.0.0.1:11434',
    supportsEndpointUrl: true,
    supportsBinaryPath: false,
    supportsModelDiscovery: true,
    supportsSubscriptionQuota: false,
    supportsApiUsage: true,
    installHint: 'Instale o Ollama e execute `ollama serve` localmente.',
  },
  {
    kind: 'lmstudio',
    displayName: 'LM Studio (Local)',
    icon: '🖥️',
    integrationType: 'local_server',
    description: 'Servidor local LM Studio compatível com API OpenAI (custo $0).',
    supportedAuthMethods: ['local'],
    defaultBaseURL: 'http://127.0.0.1:1234/v1',
    supportsEndpointUrl: true,
    supportsBinaryPath: false,
    supportsModelDiscovery: true,
    supportsSubscriptionQuota: false,
    supportsApiUsage: true,
    installHint: 'Abra o LM Studio e ative o Local Server na porta 1234.',
  },
  {
    kind: 'openai',
    displayName: 'OpenAI API',
    icon: '🌐',
    integrationType: 'cloud_api',
    description: 'Conta direta OpenAI Platform via API Key protegida por DPAPI.',
    supportedAuthMethods: ['api_key'],
    defaultBaseURL: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o',
    supportsEndpointUrl: true,
    supportsBinaryPath: false,
    supportsModelDiscovery: true,
    supportsSubscriptionQuota: false,
    supportsApiUsage: true,
    installHint: 'Informe sua OpenAI API Key na aba Contas & Credenciais.',
  },
  {
    kind: 'anthropic',
    displayName: 'Anthropic API',
    icon: '📜',
    integrationType: 'cloud_api',
    description: 'Conta direta Anthropic Messages API via API Key protegida por DPAPI.',
    supportedAuthMethods: ['api_key'],
    defaultBaseURL: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-6',
    supportsEndpointUrl: true,
    supportsBinaryPath: false,
    supportsModelDiscovery: true,
    supportsSubscriptionQuota: false,
    supportsApiUsage: true,
    installHint: 'Informe sua Anthropic API Key na aba Contas & Credenciais.',
  },
  {
    kind: 'google',
    displayName: 'Google Gemini API',
    icon: '💎',
    integrationType: 'cloud_api',
    description: 'Conta Google AI Studio / Gemini API via API Key protegida por DPAPI.',
    supportedAuthMethods: ['api_key'],
    defaultBaseURL: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-2.5-pro',
    supportsEndpointUrl: true,
    supportsBinaryPath: false,
    supportsModelDiscovery: true,
    supportsSubscriptionQuota: false,
    supportsApiUsage: true,
    installHint: 'Informe sua Gemini API Key na aba Contas & Credenciais.',
  },
  {
    kind: 'nvidia',
    displayName: 'NVIDIA NIM API',
    icon: '🟩',
    integrationType: 'cloud_api',
    description: 'Conta NVIDIA NIM / Build API compatível com /v1/models via DPAPI.',
    supportedAuthMethods: ['api_key'],
    defaultBaseURL: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'nvidia/nemotron-3-nano',
    supportsEndpointUrl: true,
    supportsBinaryPath: false,
    supportsModelDiscovery: true,
    supportsSubscriptionQuota: false,
    supportsApiUsage: true,
    installHint: 'Informe sua NVIDIA API Key (nvapi-...) na aba Contas & Credenciais.',
  },
  {
    kind: 'mock',
    displayName: 'Simulador Determinístico',
    icon: '🧪',
    integrationType: 'mock',
    description: 'Simulador interno determinístico para testes sem custo.',
    supportedAuthMethods: ['none'],
    defaultModel: 'mock-v1',
    supportsEndpointUrl: false,
    supportsBinaryPath: false,
    supportsModelDiscovery: false,
    supportsSubscriptionQuota: false,
    supportsApiUsage: false,
  },
];

function defaultAuthMethodForKind(kind: ProviderKind, hasSecret: boolean): ProviderAuthMethod {
  if (kind === 'ollama' || kind === 'lmstudio') return 'local';
  if (kind === 'mock') return 'none';
  if (CLOUD_API_KINDS.has(kind)) return 'api_key';
  if (kind === 'hermes') return hasSecret ? 'api_key' : 'local';
  if (kind === 'claude' || kind === 'codex') return hasSecret ? 'api_key' : 'cli';
  if (kind === 'antigravity') return 'cli';
  return 'none';
}

function computeConnectionState(
  row: StoredProviderConfigRow,
  runtimeInfo: AdapterPublicInfo | undefined,
  diag: AdapterDiagnostics | null | undefined,
  quota: ProviderQuotaSnapshot | null,
  hasSecret: boolean
): ProviderConnectionState {
  if (!row.enabled) return 'disconnected';
  if (quota?.limitStatus === 'limit_reached') return 'limit_reached';
  if (diag && !diag.installed) return 'not_installed';
  if (diag?.errorCode === 'AUTH_ERROR') return 'auth_error';
  if (diag && !diag.authenticated && !(row.providerKind === 'claude' && hasSecret)) {
    return 'unauthenticated';
  }
  if (CLOUD_API_KINDS.has(row.providerKind)) {
    if (!hasSecret) return 'unauthenticated';
    if (row.lastTestOk === true) return 'connected';
    if (row.lastTestOk === false) {
      return row.authStatus === 'auth_error' ? 'auth_error' : 'connection_error';
    }
    return 'not_configured';
  }
  if (runtimeInfo?.healthy) return 'connected';
  if (row.lastTestOk === true && runtimeInfo?.status !== 'error') return 'connected';
  if (runtimeInfo?.status === 'error' || row.lastError) return 'connection_error';
  if (diag?.installed) return 'installed';
  return 'disconnected';
}

export class ProviderManager {
  constructor(
    private readonly database: MansionDatabase,
    private readonly registry: AdapterRegistry,
    private readonly secretsManager: SecretsManager,
    private readonly syncAppConfigAgent?: (cfg: AdapterConfig) => Promise<void> | void
  ) {}

  getProviderCatalog(): ProviderCatalogEntry[] {
    return PROVIDER_CATALOG;
  }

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
      if (CLOUD_API_KINDS.has(row.providerKind)) continue;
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

      const diag = runtimeInfo?.diagnostics ?? row.diagnostics ?? null;
      const models = this.database.central.listProviderModels(row.id);
      const quotaSnapshot = this.database.central.getProviderQuotaSnapshot(row.id);
      const connectionState = computeConnectionState(
        row,
        runtimeInfo,
        diag,
        quotaSnapshot,
        hasSecret
      );
      const healthy = CLOUD_API_KINDS.has(row.providerKind)
        ? row.enabled && hasSecret && row.lastTestOk === true
        : (runtimeInfo?.healthy ?? false);

      result.push({
        id: row.id,
        adapterId: row.adapterId,
        providerKind: row.providerKind,
        name: row.name,
        accountLabel: row.accountLabel ?? 'Conta padrão',
        authMethod: row.authMethod ?? defaultAuthMethodForKind(row.providerKind, hasSecret),
        enabled: row.enabled,
        baseURL: row.baseURL,
        binaryPath: row.binaryPath,
        defaultModel: row.defaultModel,
        settings: row.settings,
        hasSecret,
        secretMask,
        status:
          runtimeInfo?.status ?? (healthy ? 'idle' : row.enabled ? 'disconnected' : 'offline'),
        connectionState,
        healthy,
        capabilities: buildExtendedCapabilities(row.providerKind, runtimeInfo?.capabilities),
        lastTestedAt: row.lastTestedAt ?? null,
        lastTestOk: row.lastTestOk ?? null,
        lastError: runtimeInfo?.lastError ?? row.lastError ?? null,
        version: runtimeInfo?.version ?? row.version ?? null,
        resolvedBinaryPath:
          runtimeInfo?.diagnostics?.resolvedBinaryPath ?? row.resolvedBinaryPath ?? null,
        authStatus: runtimeInfo?.diagnostics?.authStatus ?? row.authStatus ?? null,
        diagnostics: diag,
        modelsCount: models.filter(m => m.available).length,
        models,
        quotaSnapshot,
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
      accountLabel:
        (input.accountLabel?.trim() ? input.accountLabel.trim() : undefined) ??
        existing?.accountLabel ??
        'Conta padrão',
      authMethod:
        input.authMethod ??
        existing?.authMethod ??
        defaultAuthMethodForKind(input.providerKind, Boolean(input.apiKey?.trim())),
      enabled: input.enabled ?? existing?.enabled ?? true,
      baseURL: input.baseURL ?? existing?.baseURL,
      binaryPath: input.binaryPath ?? existing?.binaryPath,
      defaultModel: input.defaultModel ?? existing?.defaultModel ?? '',
      settings: { ...(existing?.settings ?? {}), ...(input.settings ?? {}) },
      secretKeyRef:
        input.providerKind === 'hermes' ||
        input.providerKind === 'claude' ||
        CLOUD_API_KINDS.has(input.providerKind) ||
        Boolean(input.apiKey)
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

    if (!CLOUD_API_KINDS.has(row.providerKind)) {
      const adapterCfg = await this.buildAdapterConfig(row);
      if (this.syncAppConfigAgent) {
        await this.syncAppConfigAgent(adapterCfg);
      }
      try {
        await this.registry.initialize([adapterCfg]);
      } catch {
        // Reflected cleanly on test/health status without leaking secrets
      }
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

  getProviderDependents(id: string): ProviderDependentsInfo {
    const existing = this.database.central.getProviderConfig(id);
    if (!existing) {
      throw new NotFoundError('ProviderConfig', id);
    }
    const allConfigs = this.database.central.listProviderConfigs();
    const otherSharingAdapter = allConfigs.some(
      c => c.id !== id && c.adapterId === existing.adapterId
    );
    if (otherSharingAdapter) {
      return {
        providerConfigId: id,
        characterCount: 0,
        agentProfileCount: 0,
        affectedCharacters: [],
        affectedAgentProfiles: [],
      };
    }

    const affectedCharacters = this.database
      .listCharacters()
      .filter(c => c.agentId === existing.adapterId)
      .map(c => ({ id: c.id, name: c.name }));
    const affectedAgentProfiles = this.database.org
      .listAgentProfiles()
      .filter(p => p.providerAdapterId === existing.adapterId)
      .map(p => ({ id: p.id, name: p.name }));

    return {
      providerConfigId: id,
      characterCount: affectedCharacters.length,
      agentProfileCount: affectedAgentProfiles.length,
      affectedCharacters,
      affectedAgentProfiles,
    };
  }

  async deleteProvider(id: string, force = false): Promise<boolean> {
    const existing = this.database.central.getProviderConfig(id);
    if (!existing) return false;
    if (!force) {
      const deps = this.getProviderDependents(id);
      if (deps.characterCount > 0 || deps.agentProfileCount > 0) {
        const names = [
          ...deps.affectedCharacters.map(c => c.name),
          ...deps.affectedAgentProfiles.map(p => p.name),
        ].join(', ');
        throw new ValidationError(
          `Esta conta possui dependências (${names}). Confirme a remoção para preservar personagens e históricos sem vínculo.`
        );
      }
    }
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
    if (CLOUD_API_KINDS.has(row.providerKind)) {
      return this.testCloudApiProvider(row, now);
    }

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
      let models: NonNullable<ProviderTestResult['models']> = [];

      const listed = await this.registry.getAdapterModels(row.adapterId).catch(() => []);
      if (listed.length > 0) {
        models = listed.map(m => ({
          id: m.id,
          name: m.name ?? m.id,
          loaded: m.loaded,
          quantization: m.quantization,
        }));
      } else if (row.providerKind === 'hermes' && row.baseURL) {
        models =
          (await this.fetchHermesModels(row.baseURL, row.secretKeyRef).catch(() => [])) ?? [];
      } else if (row.defaultModel) {
        models = [{ id: row.defaultModel, name: row.defaultModel }];
      }

      if (models.length > 0) {
        this.persistDiscoveredModels(
          row,
          models,
          row.providerKind === 'ollama' || row.providerKind === 'lmstudio'
            ? 'local_telemetry'
            : listed.length > 0
              ? 'official_cli'
              : 'official_api',
          now
        );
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

  private persistDiscoveredModels(
    row: StoredProviderConfigRow,
    models: NonNullable<ProviderTestResult['models']>,
    source: DataOriginKind,
    now: number
  ): void {
    const caps = buildExtendedCapabilities(row.providerKind);
    const descriptors: ProviderModelDescriptor[] = models.map(m => ({
      id: m.id,
      name: m.name ?? m.id,
      providerConfigId: row.id,
      providerKind: row.providerKind,
      contextWindow: caps.contextWindow ?? null,
      capabilities: {
        text: true,
        tools: caps.tools,
        streaming: caps.streaming,
        codeExecution: caps.fileOperations,
      },
      available: true,
      loaded: m.loaded ?? false,
      quantization: m.quantization,
      source,
      discoveredAt: now,
    }));
    this.database.central.replaceProviderModels(row.id, descriptors);
  }

  private async testCloudApiProvider(
    row: StoredProviderConfigRow,
    now: number
  ): Promise<ProviderTestResult> {
    const key = row.secretKeyRef
      ? ((await this.secretsManager.retrieve(row.secretKeyRef).catch(() => null)) ?? '').trim()
      : '';
    if (!key) {
      const msg = 'API Key não cadastrada no cofre DPAPI (SecretsManager).';
      this.database.central.saveProviderConfig({
        ...row,
        lastTestedAt: now,
        lastTestOk: false,
        lastError: msg,
        authStatus: 'unauthenticated',
        updatedAt: now,
      });
      return {
        providerId: row.id,
        adapterId: row.adapterId,
        ok: false,
        status: 'error',
        details: msg,
        authStatus: 'unauthenticated',
        testedAt: now,
      };
    }

    const catalog = PROVIDER_CATALOG.find(c => c.kind === row.providerKind);
    const trimmedBase = row.baseURL?.trim();
    const rawBase =
      (trimmedBase && trimmedBase.length > 0 ? trimmedBase : catalog?.defaultBaseURL) ?? '';
    const base = rawBase.replace(/\/$/, '');

    try {
      let models: NonNullable<ProviderTestResult['models']> = [];
      let res: Response;

      if (row.providerKind === 'anthropic') {
        res = await fetch(`${base}/v1/models`, {
          headers: {
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
          },
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            data?: Array<{ id?: string; display_name?: string }>;
          };
          models = (data.data ?? [])
            .filter(m => Boolean(m.id))
            .map(m => ({ id: m.id!, name: m.display_name ?? m.id! }));
        }
      } else if (row.providerKind === 'google') {
        res = await fetch(`${base}/v1beta/models`, {
          headers: {
            'x-goog-api-key': key,
          },
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            models?: Array<{ name?: string; displayName?: string }>;
          };
          models = (data.models ?? [])
            .filter(m => Boolean(m.name))
            .map(m => ({
              id: m.name!.replace(/^models\//, ''),
              name: m.displayName ?? m.name!.replace(/^models\//, ''),
            }));
        }
      } else {
        // OpenAI and NVIDIA NIM use OpenAI-compatible /models
        res = await fetch(`${base}/models`, {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) {
          const data = (await res.json()) as { data?: Array<{ id?: string }> };
          models = (data.data ?? [])
            .filter(m => Boolean(m.id))
            .map(m => ({ id: m.id!, name: m.id! }));
        }
      }

      if (!res.ok) {
        const isAuth = res.status === 401 || res.status === 403;
        const msg = isAuth
          ? `Credencial rejeitada pelo provedor (HTTP ${res.status}).`
          : `Erro HTTP ${res.status} ao consultar ${row.name}.`;
        this.database.central.saveProviderConfig({
          ...row,
          lastTestedAt: now,
          lastTestOk: false,
          lastError: msg,
          authStatus: isAuth ? 'auth_error' : 'authenticated',
          updatedAt: now,
        });
        return {
          providerId: row.id,
          adapterId: row.adapterId,
          ok: false,
          status: 'error',
          details: msg,
          authStatus: isAuth ? 'auth_error' : 'authenticated',
          testedAt: now,
        };
      }

      if (models.length > 0) {
        this.persistDiscoveredModels(row, models, 'official_api', now);
      }

      const detailMsg = `Conexão validada (${models.length} modelos descobertos).`;
      this.database.central.saveProviderConfig({
        ...row,
        lastTestedAt: now,
        lastTestOk: true,
        lastError: null,
        authStatus: 'authenticated',
        updatedAt: now,
      });
      return {
        providerId: row.id,
        adapterId: row.adapterId,
        ok: true,
        status: 'idle',
        details: detailMsg,
        authStatus: 'authenticated',
        models,
        testedAt: now,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha de rede ao consultar provedor.';
      this.database.central.saveProviderConfig({
        ...row,
        lastTestedAt: now,
        lastTestOk: false,
        lastError: msg,
        updatedAt: now,
      });
      return {
        providerId: row.id,
        adapterId: row.adapterId,
        ok: false,
        status: 'disconnected',
        details: msg,
        testedAt: now,
      };
    }
  }

  async refreshProviderModels(id: string): Promise<ProviderModelDescriptor[]> {
    await this.testProvider(id);
    return this.database.central.listProviderModels(id);
  }

  listAllModels(): ProviderModelDescriptor[] {
    return this.database.central.listProviderModels();
  }

  queryProviderQuota(id: string, usageTracker?: UsageTracker): ProviderQuotaSnapshot {
    const row = this.database.central.getProviderConfig(id);
    if (!row) {
      throw new NotFoundError('ProviderConfig', id);
    }
    const now = Date.now();
    const summary = usageTracker
      ? usageTracker.getMonitoringSummary({ adapterId: row.adapterId })
      : null;

    const matchingRecords =
      summary?.records.filter(
        r => r.providerConfigId === row.id || r.adapterId === row.adapterId
      ) ?? [];
    const inputTokens = matchingRecords.reduce((acc, r) => acc + r.promptTokens, 0);
    const outputTokens = matchingRecords.reduce((acc, r) => acc + r.completionTokens, 0);
    const totalTokens = matchingRecords.reduce((acc, r) => acc + r.totalTokens, 0);
    const requests = matchingRecords.length;
    const confirmedCostUsd = matchingRecords.reduce(
      (acc, r) => acc + (r.usageSource === 'provider_reported' ? (r.costUsd ?? 0) : 0),
      0
    );
    const estimatedCostUsd = matchingRecords.reduce(
      (acc, r) => acc + (r.usageSource !== 'provider_reported' ? (r.costUsd ?? 0) : 0),
      0
    );

    const evalForProvider =
      summary?.evaluations.filter(
        w =>
          (w.scopeType === 'provider_config' && w.targetId === row.id) ||
          (w.scopeType === 'agent' && w.targetId === row.adapterId) ||
          w.scopeType === 'global'
      ) ?? [];

    const limitStatus: ProviderQuotaSnapshot['limitStatus'] = evalForProvider.some(
      w => w.severity === 'exceeded'
    )
      ? 'limit_reached'
      : evalForProvider.some(w => w.severity === 'warning')
        ? 'near_limit'
        : 'ok';

    const matchingLimits =
      summary?.limits.filter(
        l =>
          l.active &&
          ((l.scopeType === 'provider_config' && l.targetId === row.id) ||
            (l.scopeType === 'agent' && l.targetId === row.adapterId) ||
            l.scopeType === 'global')
      ) ?? [];
    const budgetLimitUsd =
      matchingLimits.find(l => l.monthlyBudgetUsd !== null && l.monthlyBudgetUsd !== undefined)
        ?.monthlyBudgetUsd ?? null;

    const isLocal =
      row.providerKind === 'ollama' ||
      row.providerKind === 'lmstudio' ||
      row.providerKind === 'mock';
    const isCliSub =
      row.providerKind === 'claude' ||
      row.providerKind === 'codex' ||
      row.providerKind === 'antigravity';

    let origin: DataOriginKind = 'mansion_estimated';
    let subscriptionNote =
      'Modalidade API/Servidor — limites gerenciados por créditos e orçamentos configurados no AI MANSION.';
    const windows: QuotaWindowMetric[] = [];

    if (isLocal) {
      origin = 'local_telemetry';
      subscriptionNote = 'Execução local gratuita ($0) — não aplicável a limites de assinatura.';
    } else if (isCliSub) {
      origin = 'unavailable';
      subscriptionNote = 'Limites de assinatura não disponibilizados pelo provedor.';
      windows.push(
        {
          windowType: '5h',
          label: 'Uso em janela de 5 horas',
          usedPct: null,
          remainingPct: null,
          source: 'unavailable',
          note: 'Limites de assinatura não disponibilizados pelo provedor.',
        },
        {
          windowType: 'weekly',
          label: 'Uso semanal',
          usedPct: null,
          remainingPct: null,
          source: 'unavailable',
          note: 'Limites de assinatura não disponibilizados pelo provedor.',
        }
      );
    }

    for (const w of evalForProvider) {
      windows.push({
        windowType: w.metric.startsWith('daily') ? 'daily' : 'monthly',
        label:
          w.metric === 'daily_tokens'
            ? 'Limite diário de tokens (AI MANSION)'
            : w.metric === 'monthly_tokens'
              ? 'Limite mensal de tokens (AI MANSION)'
              : w.metric === 'daily_requests'
                ? 'Limite diário de requisições (AI MANSION)'
                : 'Orçamento mensal USD (AI MANSION)',
        usedPct: Math.min(100, Math.round(w.percentUsed)),
        remainingPct: Math.max(0, Math.round(100 - w.percentUsed)),
        source: 'mansion_estimated',
        note: w.message,
      });
    }

    const snapshot: ProviderQuotaSnapshot = {
      providerConfigId: row.id,
      origin,
      subscriptionSupported: false,
      subscriptionNote,
      windows,
      apiUsage: {
        inputTokens,
        outputTokens,
        totalTokens,
        requests,
        estimatedCostUsd,
        confirmedCostUsd,
        creditsRemainingUsd: null,
        budgetLimitUsd,
      },
      limitStatus,
      lastUpdatedAt: now,
      nextRefreshAt: now + 5 * 60_000,
      error: null,
    };

    this.database.central.saveProviderQuotaSnapshot(snapshot);
    return snapshot;
  }

  async refreshAllProviders(usageTracker?: UsageTracker): Promise<ProviderConfigRecord[]> {
    const rows = this.database.central.listProviderConfigs();
    for (const row of rows) {
      if (!row.enabled) continue;
      await this.testProvider(row.id).catch(() => undefined);
      this.queryProviderQuota(row.id, usageTracker);
    }
    return this.listProviders();
  }

  async launchProviderAuth(id: string): Promise<ProviderAuthActionResult> {
    const row = this.database.central.getProviderConfig(id);
    if (!row) {
      throw new NotFoundError('ProviderConfig', id);
    }
    const catalog = PROVIDER_CATALOG.find(c => c.kind === row.providerKind);
    const authMethod =
      row.authMethod ?? defaultAuthMethodForKind(row.providerKind, Boolean(row.secretKeyRef));
    const test = await this.testProvider(id);
    if (test.ok || test.authStatus === 'authenticated') {
      return {
        providerId: id,
        ok: true,
        authMethod,
        status: 'authenticated',
        message: `${row.name} já está autenticado e operacional.`,
      };
    }
    return {
      providerId: id,
      ok: false,
      authMethod,
      status: 'action_required',
      message: catalog?.loginCommandHint
        ? `Execute "${catalog.loginCommandHint}" no terminal oficial ou configure uma API Key na aba Contas & Credenciais.`
        : (catalog?.installHint ?? test.details),
      commandHint: catalog?.loginCommandHint,
    };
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
