import React, { useEffect, useMemo, useState } from 'react';
import type {
  DataOriginKind,
  ProviderAuthMethod,
  ProviderConfigInput,
  ProviderConfigRecord,
  ProviderConnectionState,
  ProviderKind,
  ProviderModelDescriptor,
  ProviderTestResult,
  UsageLimitAction,
  UsageLimitScope,
} from '@shared/types';
import { useTranslation } from '../../i18n/useTranslation';
import { useMansionStore } from '../../store/useMansionStore';
import { NativeAgentsPanel } from './NativeAgentsPanel';
import { QuotasPlansPanel } from './QuotasPlansPanel';
import { PromptsTab } from '../org/PromptsTab';
import { EMPTY_ORG_SNAPSHOT } from './empty-org-snapshot';
import {
  AlertBanner,
  Badge,
  BarMetric,
  Button,
  EmptyState,
  FormField,
  PanelCard,
  StatusIndicator,
  TabsBar,
  type StatusTone,
} from '../ui';

interface AISettingsPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

const CONNECTION_STATE_META: Record<
  ProviderConnectionState,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'gold' }
> = {
  not_configured: { label: 'Não configurado', tone: 'neutral' },
  not_installed: { label: 'Não instalado', tone: 'danger' },
  installed: { label: 'Instalado', tone: 'info' },
  unauthenticated: { label: 'Não autenticado', tone: 'warning' },
  authenticating: { label: 'Autenticando...', tone: 'info' },
  connected: { label: 'Conectado', tone: 'success' },
  disconnected: { label: 'Desconectado', tone: 'neutral' },
  limit_reached: { label: 'Limite atingido', tone: 'danger' },
  auth_error: { label: 'Erro de autenticação', tone: 'danger' },
  connection_error: { label: 'Erro de conexão', tone: 'danger' },
  unavailable: { label: 'Indisponível', tone: 'warning' },
};

const DATA_ORIGIN_LABELS: Record<DataOriginKind, string> = {
  official_api: 'API Oficial',
  official_cli: 'CLI Oficial',
  authorized_integration: 'Integração Autorizada',
  local_telemetry: 'Telemetria Local',
  mansion_estimated: 'Estimativa AI MANSION',
  unavailable: 'Não disponível',
};

function toStatusTone(
  tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'gold'
): StatusTone {
  if (tone === 'danger') return 'error';
  if (tone === 'gold') return 'info';
  return tone;
}

const PROVIDER_ICON: Record<ProviderKind, string> = {
  hermes: '🕊️',
  claude: '🧠',
  antigravity: '✨',
  codex: '⚡',
  ollama: '🦙',
  lmstudio: '🖥️',
  openai: '🌐',
  anthropic: '📜',
  google: '💎',
  nvidia: '🟩',
  mock: '🧪',
};

export const AISettingsPage: React.FC<AISettingsPageProps> = ({ onNotification }) => {
  const { t } = useTranslation();
  const aiSettingsSubtab = useMansionStore(s => s.aiSettingsSubtab);
  const setAiSettingsSubtab = useMansionStore(s => s.setAiSettingsSubtab);
  const providerCatalog = useMansionStore(s => s.providerCatalog);
  const providers = useMansionStore(s => s.providers);
  const providerModels = useMansionStore(s => s.providerModels);
  const usageSummary = useMansionStore(s => s.usageSummary);
  const agents = useMansionStore(s => s.agents);
  const characters = useMansionStore(s => s.characters);
  const organization = useMansionStore(s => s.organization);
  const tasks = useMansionStore(s => s.tasks);
  const refreshOrganization = useMansionStore(s => s.refreshOrganization);
  const promptsSnapshot = organization ?? EMPTY_ORG_SNAPSHOT;

  const refreshProviderCatalog = useMansionStore(s => s.refreshProviderCatalog);
  const refreshAllProviders = useMansionStore(s => s.refreshAllProviders);
  const saveProvider = useMansionStore(s => s.saveProvider);
  const getProviderDependents = useMansionStore(s => s.getProviderDependents);
  const deleteProvider = useMansionStore(s => s.deleteProvider);
  const testProvider = useMansionStore(s => s.testProvider);
  const clearProviderKey = useMansionStore(s => s.clearProviderKey);
  const refreshProviderModels = useMansionStore(s => s.refreshProviderModels);
  const refreshProviderQuota = useMansionStore(s => s.refreshProviderQuota);
  const launchProviderAuth = useMansionStore(s => s.launchProviderAuth);
  const bindAgentProvider = useMansionStore(s => s.bindAgentProvider);
  const refreshUsage = useMansionStore(s => s.refreshUsage);
  const saveUsageLimit = useMansionStore(s => s.saveUsageLimit);
  const deleteUsageLimit = useMansionStore(s => s.deleteUsageLimit);
  const grantUsageOverride = useMansionStore(s => s.grantUsageOverride);
  const savePricingRule = useMansionStore(s => s.savePricingRule);

  useEffect(() => {
    if (providerCatalog.length === 0) {
      void refreshProviderCatalog();
    }
  }, [providerCatalog.length, refreshProviderCatalog]);

  // Provider / Account editor state
  const [editingProvId, setEditingProvId] = useState<string | undefined>(undefined);
  const [provKind, setProvKind] = useState<ProviderKind>('hermes');
  const [provName, setProvName] = useState('');
  const [provAccountLabel, setProvAccountLabel] = useState('Conta principal');
  const [provAuthMethod, setProvAuthMethod] = useState<ProviderAuthMethod>('api_key');
  const [provUrl, setProvUrl] = useState('http://127.0.0.1:8642');
  const [provBinary, setProvBinary] = useState('');
  const [provModel, setProvModel] = useState('');
  const [provEnabled, setProvEnabled] = useState(true);
  const [provApiKey, setProvApiKey] = useState('');
  const [testResults, setTestResults] = useState<Record<string, ProviderTestResult>>({});
  const [saving, setSaving] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteConfirmDetail, setDeleteConfirmDetail] = useState('');

  // Credential update state per provider
  const [keyDraftByProvider, setKeyDraftByProvider] = useState<Record<string, string>>({});

  // Models tab state
  const [modelSearch, setModelSearch] = useState('');
  const [modelProviderFilter, setModelProviderFilter] = useState('');
  const [assignCharByModel, setAssignCharByModel] = useState<Record<string, string>>({});

  // Usage filters
  const [filterAdapter, setFilterAdapter] = useState('');
  const [filterModel, setFilterModel] = useState('');
  const [filterPeriod, setFilterPeriod] = useState<'24h' | '7d' | '30d' | 'all'>('30d');

  // Limit editor
  const [limitScope, setLimitScope] = useState<UsageLimitScope>('global');
  const [limitTarget, setLimitTarget] = useState('*');
  const [dailyTokens, setDailyTokens] = useState('');
  const [monthlyTokens, setMonthlyTokens] = useState('');
  const [dailyRequests, setDailyRequests] = useState('');
  const [monthlyBudgetUsd, setMonthlyBudgetUsd] = useState('');
  const [alertPct, setAlertPct] = useState('80');
  const [limitAction, setLimitAction] = useState<UsageLimitAction>('notify');

  // Pricing rule editor
  const [priceProviderId, setPriceProviderId] = useState('hermes');
  const [pricePattern, setPricePattern] = useState('*');
  const [priceInputPer1m, setPriceInputPer1m] = useState('0.5');
  const [priceOutputPer1m, setPriceOutputPer1m] = useState('1.5');

  // Bindings tab local selection
  const [bindingDraft, setBindingDraft] = useState<
    Record<string, { providerConfigId: string; modelId: string }>
  >({});

  const selectedCatalogEntry = useMemo(
    () => providerCatalog.find(c => c.kind === provKind) ?? null,
    [providerCatalog, provKind]
  );

  const handleKindChange = (kind: ProviderKind) => {
    setProvKind(kind);
    const entry = providerCatalog.find(c => c.kind === kind);
    if (entry) {
      if (!editingProvId) {
        setProvName(entry.displayName);
        setProvUrl(entry.defaultBaseURL ?? '');
        setProvModel(entry.defaultModel ?? '');
      }
      setProvAuthMethod(entry.supportedAuthMethods[0] ?? 'none');
    }
  };

  const loadProviderIntoForm = (prov: ProviderConfigRecord) => {
    setEditingProvId(prov.id);
    setProvKind(prov.providerKind);
    setProvName(prov.name);
    setProvAccountLabel(prov.accountLabel ?? 'Conta padrão');
    setProvAuthMethod(prov.authMethod ?? 'api_key');
    setProvUrl(prov.baseURL ?? '');
    setProvBinary(prov.binaryPath ?? '');
    setProvModel(prov.defaultModel);
    setProvEnabled(prov.enabled);
    setProvApiKey('');
    setAiSettingsSubtab('providers');
  };

  const resetProviderForm = () => {
    setEditingProvId(undefined);
    setProvKind('hermes');
    setProvName('');
    setProvAccountLabel('Conta principal');
    setProvAuthMethod('api_key');
    setProvUrl('http://127.0.0.1:8642');
    setProvBinary('');
    setProvModel('');
    setProvEnabled(true);
    setProvApiKey('');
  };

  const handleSaveProvider = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!provName.trim()) return;
    setSaving(true);
    try {
      const payload: ProviderConfigInput = {
        id: editingProvId,
        providerKind: provKind,
        name: provName.trim(),
        accountLabel: provAccountLabel.trim() || 'Conta padrão',
        authMethod: provAuthMethod,
        baseURL: provUrl.trim() || undefined,
        binaryPath: provBinary.trim() || undefined,
        defaultModel: provModel.trim() || undefined,
        enabled: provEnabled,
        apiKey: provApiKey.trim() || undefined,
      };
      await saveProvider(payload);
      resetProviderForm();
      onNotification(t.common.saved, 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (id: string) => {
    try {
      const res = await testProvider(id);
      setTestResults(prev => ({ ...prev, [id]: res }));
      onNotification(res.details, res.ok ? 'success' : 'warning');
    } catch (err) {
      onNotification(String(err), 'error');
    }
  };

  const handleRefreshAll = async () => {
    setRefreshingAll(true);
    try {
      await refreshAllProviders();
      onNotification('Provedores, modelos e limites atualizados.', 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setRefreshingAll(false);
    }
  };

  const handleAuthFlow = async (id: string) => {
    const kind = providers.find(p => p.id === id)?.providerKind;
    if (kind === 'claude' || kind === 'codex' || kind === 'antigravity') {
      setAiSettingsSubtab('overview');
      return;
    }
    try {
      const res = await launchProviderAuth(id);
      onNotification(res.message, res.ok ? 'success' : 'info');
    } catch (err) {
      onNotification(String(err), 'error');
    }
  };

  const handleRequestDeleteProvider = async (prov: ProviderConfigRecord) => {
    try {
      const deps = await getProviderDependents(prov.id);
      if (deps.characterCount > 0 || deps.agentProfileCount > 0) {
        const names = [
          ...deps.affectedCharacters.map(c => c.name),
          ...deps.affectedAgentProfiles.map(p => p.name),
        ].join(', ');
        setConfirmDeleteId(prov.id);
        setDeleteConfirmDetail(
          `Esta conta está vinculada a: ${names}. Remover a conta preservará personagens e históricos, mas exigirá selecionar outro provedor/conta.`
        );
        return;
      }
      await deleteProvider(prov.id, true);
      onNotification(`Conta "${prov.name}" removida.`, 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    }
  };

  const handleConfirmForceDelete = async (id: string) => {
    try {
      await deleteProvider(id, true);
      setConfirmDeleteId(null);
      setDeleteConfirmDetail('');
      onNotification('Conta removida preservando personagens e históricos.', 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    }
  };

  const handleSaveProviderSecret = async (prov: ProviderConfigRecord) => {
    const draftKey = (keyDraftByProvider[prov.id] ?? '').trim();
    if (!draftKey) return;
    setSaving(true);
    try {
      await saveProvider({
        id: prov.id,
        adapterId: prov.adapterId,
        providerKind: prov.providerKind,
        name: prov.name,
        accountLabel: prov.accountLabel,
        authMethod: 'api_key',
        baseURL: prov.baseURL,
        binaryPath: prov.binaryPath,
        defaultModel: prov.defaultModel,
        enabled: prov.enabled,
        apiKey: draftKey,
      });
      setKeyDraftByProvider(prev => ({ ...prev, [prov.id]: '' }));
      onNotification('Credencial salva com segurança no Windows DPAPI.', 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyUsageFilters = async () => {
    const now = Date.now();
    const since =
      filterPeriod === '24h'
        ? now - 86_400_000
        : filterPeriod === '7d'
          ? now - 7 * 86_400_000
          : filterPeriod === '30d'
            ? now - 30 * 86_400_000
            : undefined;
    await refreshUsage({
      adapterId: filterAdapter || undefined,
      modelId: filterModel.trim() || undefined,
      since,
    });
  };

  const handleSaveLimit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setSaving(true);
    try {
      await saveUsageLimit({
        scopeType: limitScope,
        targetId: limitTarget.trim() || '*',
        dailyTokenLimit: dailyTokens ? Number(dailyTokens) : null,
        monthlyTokenLimit: monthlyTokens ? Number(monthlyTokens) : null,
        dailyRequestLimit: dailyRequests ? Number(dailyRequests) : null,
        monthlyBudgetUsd: monthlyBudgetUsd ? Number(monthlyBudgetUsd) : null,
        alertThresholdPct: Number(alertPct) || 80,
        onLimitAction: limitAction,
        active: true,
      });
      onNotification(t.common.saved, 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePricing = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setSaving(true);
    try {
      await savePricingRule({
        providerId: priceProviderId,
        modelPattern: pricePattern.trim() || '*',
        inputPer1mUsd: Number(priceInputPer1m) || 0,
        outputPer1mUsd: Number(priceOutputPer1m) || 0,
      });
      onNotification(t.common.saved, 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const filteredModels = useMemo(() => {
    const list: ProviderModelDescriptor[] =
      providerModels.length > 0 ? providerModels : providers.flatMap(p => p.models ?? []);
    const q = modelSearch.trim().toLowerCase();
    return list.filter(m => {
      if (modelProviderFilter && m.providerConfigId !== modelProviderFilter) return false;
      if (q && !m.id.toLowerCase().includes(q) && !m.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [providerModels, providers, modelSearch, modelProviderFilter]);

  const maxModelTokens = useMemo(
    () => Math.max(1, ...(usageSummary?.byModel.map(m => m.totalTokens) ?? [1])),
    [usageSummary]
  );

  const connectedCount = providers.filter(p => p.connectionState === 'connected').length;
  const nearOrLimitedCount = providers.filter(
    p =>
      p.connectionState === 'limit_reached' ||
      p.quotaSnapshot?.limitStatus === 'near_limit' ||
      p.quotaSnapshot?.limitStatus === 'limit_reached'
  ).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <PanelCard
        right={
          <Button
            size="sm"
            variant="primary"
            loading={refreshingAll}
            onClick={() => void handleRefreshAll()}
          >
            {refreshingAll ? 'Atualizando...' : 'Atualizar Tudo'}
          </Button>
        }
        title={
          <TabsBar
            compact
            active={aiSettingsSubtab}
            onChange={setAiSettingsSubtab}
            tabs={[
              { id: 'overview', label: 'Visão Geral' },
              { id: 'providers', label: t.central.ai.subtabs.providers, badge: providers.length },
              { id: 'quotas', label: 'Cotas e Planos' },
              { id: 'credentials', label: 'Contas & Credenciais' },
              { id: 'models', label: 'Modelos', badge: filteredModels.length },
              { id: 'usage', label: 'Consumo & Limites' },
              { id: 'bindings', label: 'Agentes Vinculados', badge: characters.length },
              { id: 'prompts', label: 'Prompts' },
            ]}
          />
        }
      >
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <StatusIndicator
            tone={connectedCount > 0 ? 'success' : 'neutral'}
            label={`Conectados: ${connectedCount}/${providers.length}`}
            alwaysShowLabel
          />
          {nearOrLimitedCount > 0 && (
            <StatusIndicator
              tone="warning"
              label={`Alertas de limite: ${nearOrLimitedCount}`}
              alwaysShowLabel
            />
          )}
          <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
            {t.central.ai.localZeroCostNote}
          </span>
        </div>
      </PanelCard>

      {/* ================================================================ */}
      {/* 1. PAINEL DE INTELIGÊNCIA ARTIFICIAL (VISÃO GERAL)              */}
      {/* ================================================================ */}
      {aiSettingsSubtab === 'quotas' && <QuotasPlansPanel onNotification={onNotification} />}
      {aiSettingsSubtab === 'overview' && <NativeAgentsPanel onNotification={onNotification} />}
      {aiSettingsSubtab === 'overview' && (
        <PanelCard
          title="Painel de Inteligência Artificial"
          subtitle="Resumo consolidado por conta/provedor. Clique em qualquer linha para abrir configurações, modelos ou limites."
        >
          {providers.length === 0 ? (
            <EmptyState title="Nenhum provedor cadastrado ainda." />
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr
                    style={{
                      textAlign: 'left',
                      borderBottom: '1px solid var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <th style={{ padding: '8px 10px' }}>Provedor / Conta</th>
                    <th style={{ padding: '8px 10px' }}>Conexão</th>
                    <th style={{ padding: '8px 10px' }}>Modelo</th>
                    <th style={{ padding: '8px 10px' }}>Consumo</th>
                    <th style={{ padding: '8px 10px' }}>Limites</th>
                    <th style={{ padding: '8px 10px' }}>Última verificação</th>
                  </tr>
                </thead>
                <tbody>
                  {providers.map(prov => {
                    const st = CONNECTION_STATE_META[prov.connectionState];
                    const quota = prov.quotaSnapshot;
                    const usageTokens = quota?.apiUsage.totalTokens ?? 0;
                    const isLocal =
                      prov.providerKind === 'ollama' || prov.providerKind === 'lmstudio';
                    const limitLabel =
                      quota?.limitStatus === 'limit_reached'
                        ? 'Limite atingido'
                        : quota?.limitStatus === 'near_limit'
                          ? 'Próximo do limite'
                          : isLocal
                            ? 'Local (não aplicável)'
                            : quota?.subscriptionSupported
                              ? 'Dentro do limite'
                              : ['claude', 'codex', 'antigravity'].includes(prov.providerKind)
                                ? 'Ver Cotas e Planos'
                                : 'Assinatura não exposta';
                    return (
                      <tr
                        key={prov.id}
                        onClick={() => loadProviderIntoForm(prov)}
                        style={{
                          cursor: 'pointer',
                          borderBottom: '1px solid rgba(255,255,255,0.05)',
                        }}
                      >
                        <td style={{ padding: '10px' }}>
                          <div style={{ fontWeight: 600 }}>
                            {PROVIDER_ICON[prov.providerKind]} {prov.name}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                            {prov.accountLabel ?? 'Conta padrão'} • {prov.providerKind}
                          </div>
                        </td>
                        <td style={{ padding: '10px' }}>
                          <StatusIndicator tone={toStatusTone(st.tone)} label={st.label} />
                        </td>
                        <td
                          style={{
                            padding: '10px',
                            fontFamily: 'var(--font-mono)',
                            fontSize: 11.5,
                          }}
                        >
                          {prov.defaultModel || '—'}
                          <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                            {prov.modelsCount ?? 0} disponíveis
                          </div>
                        </td>
                        <td style={{ padding: '10px' }}>
                          {usageTokens > 0
                            ? `${usageTokens.toLocaleString()} tok (${quota?.apiUsage.requests ?? 0} req)`
                            : isLocal
                              ? '$0 local (sem registros)'
                              : 'Sem registros'}
                        </td>
                        <td style={{ padding: '10px' }}>
                          <Badge
                            tone={
                              quota?.limitStatus === 'limit_reached'
                                ? 'danger'
                                : quota?.limitStatus === 'near_limit'
                                  ? 'warning'
                                  : isLocal
                                    ? 'success'
                                    : 'neutral'
                            }
                          >
                            {limitLabel}
                          </Badge>
                        </td>
                        <td
                          style={{
                            padding: '10px',
                            fontSize: 11.5,
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {prov.lastTestedAt
                            ? new Date(prov.lastTestedAt).toLocaleString()
                            : 'Nunca verificado'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>
      )}

      {/* ================================================================ */}
      {/* 2. PROVEDORES                                                    */}
      {/* ================================================================ */}
      {aiSettingsSubtab === 'providers' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 390px) 1fr', gap: 16 }}>
          <PanelCard
            title={editingProvId ? 'Editar Provedor / Conta' : 'Adicionar Provedor ou Conta'}
            right={
              editingProvId && (
                <Button size="sm" onClick={resetProviderForm}>
                  {t.common.cancel}
                </Button>
              )
            }
          >
            <form
              onSubmit={ev => void handleSaveProvider(ev)}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <FormField label={t.central.ai.providerKind}>
                <select
                  className="mansion-select"
                  value={provKind}
                  onChange={e => handleKindChange(e.target.value as ProviderKind)}
                >
                  <option value="hermes">🕊️ Hermes Agent (Gateway)</option>
                  <option value="claude">🧠 Claude Code CLI</option>
                  <option value="antigravity">✨ Google Antigravity CLI</option>
                  <option value="codex">⚡ OpenAI Codex CLI</option>
                  <option value="ollama">🦙 Ollama (Local)</option>
                  <option value="lmstudio">🖥️ LM Studio (Local)</option>
                  <option value="openai">🌐 OpenAI API</option>
                  <option value="anthropic">📜 Anthropic API</option>
                  <option value="google">💎 Google Gemini API</option>
                  <option value="nvidia">🟩 NVIDIA NIM API</option>
                  <option value="mock">🧪 Mock / Simulação</option>
                </select>
              </FormField>

              {selectedCatalogEntry && (
                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    padding: '6px 8px',
                    borderRadius: 6,
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {selectedCatalogEntry.description}
                </div>
              )}

              <FormField label={t.central.ai.providerName}>
                <input
                  className="mansion-input"
                  value={provName}
                  onChange={e => setProvName(e.target.value)}
                  placeholder="Ex: NVIDIA Principal"
                  required
                />
              </FormField>

              <FormField label="Identificação da Conta">
                <input
                  className="mansion-input"
                  value={provAccountLabel}
                  onChange={e => setProvAccountLabel(e.target.value)}
                  placeholder="Ex: Conta Pessoal / API Trabalho"
                />
              </FormField>

              <FormField label="Método de Autenticação">
                <select
                  className="mansion-select"
                  value={provAuthMethod}
                  onChange={e => setProvAuthMethod(e.target.value as ProviderAuthMethod)}
                >
                  {(
                    selectedCatalogEntry?.supportedAuthMethods ?? [
                      'api_key',
                      'cli',
                      'local',
                      'none',
                    ]
                  ).map(m => (
                    <option key={m} value={m}>
                      {m === 'api_key'
                        ? 'API Key (DPAPI)'
                        : m === 'oauth'
                          ? 'OAuth Oficial'
                          : m === 'cli'
                            ? 'CLI Oficial'
                            : m === 'local'
                              ? 'Instância Local'
                              : 'Sem autenticação'}
                    </option>
                  ))}
                </select>
              </FormField>

              {provKind !== 'codex' &&
                provKind !== 'antigravity' &&
                provKind !== 'claude' &&
                provKind !== 'mock' && (
                  <FormField label={t.central.ai.endpointUrl}>
                    <input
                      className="mansion-input"
                      value={provUrl}
                      onChange={e => setProvUrl(e.target.value)}
                    />
                  </FormField>
                )}

              {(provKind === 'codex' || provKind === 'antigravity' || provKind === 'claude') && (
                <FormField label={`${t.central.ai.binaryPath} (opcional)`}>
                  <input
                    className="mansion-input"
                    value={provBinary}
                    onChange={e => setProvBinary(e.target.value)}
                    placeholder={
                      provKind === 'antigravity'
                        ? 'Autodetectar agy.exe'
                        : provKind === 'claude'
                          ? 'Autodetectar claude.exe'
                          : 'Autodetectar codex.exe'
                    }
                  />
                </FormField>
              )}

              <FormField label={t.central.ai.defaultModel}>
                <input
                  className="mansion-input"
                  value={provModel}
                  onChange={e => setProvModel(e.target.value)}
                />
              </FormField>

              {(provAuthMethod === 'api_key' ||
                provKind === 'hermes' ||
                provKind === 'claude' ||
                provKind === 'openai' ||
                provKind === 'anthropic' ||
                provKind === 'google' ||
                provKind === 'nvidia') && (
                <FormField label={t.central.ai.apiKeyWriteOnly}>
                  <input
                    type="password"
                    autoComplete="off"
                    className="mansion-input"
                    value={provApiKey}
                    onChange={e => setProvApiKey(e.target.value)}
                    placeholder={t.central.ai.apiKeyPlaceholder}
                  />
                </FormField>
              )}

              <label
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}
              >
                <input
                  type="checkbox"
                  checked={provEnabled}
                  onChange={e => setProvEnabled(e.target.checked)}
                />
                {t.central.ai.enabled}
              </label>

              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </form>
          </PanelCard>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {providers.length === 0 ? (
              <EmptyState title={t.common.noResults} />
            ) : (
              providers.map(prov => {
                const tr = testResults[prov.id];
                const diag = tr?.diagnostics ?? prov.diagnostics;
                const stMeta = CONNECTION_STATE_META[prov.connectionState];
                const isDefaultBuiltIn =
                  prov.id.startsWith('prov_') && prov.id.endsWith('_default');
                return (
                  <PanelCard
                    key={prov.id}
                    title={`${PROVIDER_ICON[prov.providerKind]} ${prov.name}`}
                    subtitle={`${prov.accountLabel ?? 'Conta padrão'} • ${prov.providerKind} (${prov.authMethod ?? 'none'})${prov.version ? ` • v${prov.version}` : ''}`}
                    right={
                      <div
                        style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}
                      >
                        <StatusIndicator tone={toStatusTone(stMeta.tone)} label={stMeta.label} />
                        {diag && (
                          <StatusIndicator
                            tone={diag.installed ? 'info' : 'error'}
                            label={diag.installed ? 'Instalado' : 'Não instalado'}
                          />
                        )}
                        {prov.hasSecret && <Badge tone="gold">{prov.secretMask ?? '••••'}</Badge>}
                      </div>
                    }
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                      <Badge>Modelo: {prov.defaultModel || '—'}</Badge>
                      <Badge tone="info">Modelos: {prov.modelsCount ?? 0}</Badge>
                      <Badge tone={prov.capabilities.streaming ? 'success' : 'neutral'}>
                        Streaming: {prov.capabilities.streaming ? 'Sim' : 'Não'}
                      </Badge>
                      <Badge tone={prov.capabilities.tools ? 'success' : 'neutral'}>
                        Tools: {prov.capabilities.tools ? 'Sim' : 'Não'}
                      </Badge>
                      {prov.quotaSnapshot && (
                        <Badge
                          tone={
                            prov.quotaSnapshot.limitStatus === 'limit_reached'
                              ? 'danger'
                              : prov.quotaSnapshot.limitStatus === 'near_limit'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          Limites: {prov.quotaSnapshot.limitStatus}
                        </Badge>
                      )}
                    </div>

                    {(diag ?? prov.resolvedBinaryPath ?? prov.lastError ?? prov.lastTestedAt) && (
                      <div
                        style={{
                          padding: 10,
                          borderRadius: 'var(--radius-control)',
                          background: 'var(--surface-input-background)',
                          border: '1px solid var(--color-border-subtle)',
                          fontSize: 11.5,
                          marginBottom: 8,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 3,
                        }}
                      >
                        {(diag?.resolvedBinaryPath ?? prov.resolvedBinaryPath) && (
                          <div style={{ color: 'var(--text-secondary)' }}>
                            Executável:{' '}
                            <code>{diag?.resolvedBinaryPath ?? prov.resolvedBinaryPath}</code>
                          </div>
                        )}
                        {diag?.authDetails && (
                          <div style={{ color: 'var(--text-secondary)' }}>{diag.authDetails}</div>
                        )}
                        {(diag?.errorMessage ?? prov.lastError) && !prov.healthy && (
                          <div style={{ color: 'var(--status-warning)' }}>
                            Diagnóstico: {diag?.errorMessage ?? prov.lastError}
                          </div>
                        )}
                        {diag?.hint && !diag.authenticated && (
                          <div style={{ color: 'var(--accent-gold-bright)' }}>
                            Dica: {diag.hint}
                          </div>
                        )}
                        {prov.lastTestedAt && (
                          <div style={{ color: 'var(--text-secondary)', fontSize: 10.5 }}>
                            Última verificação: {new Date(prov.lastTestedAt).toLocaleString()}
                          </div>
                        )}
                      </div>
                    )}

                    {tr && (
                      <div
                        style={{
                          fontSize: 12,
                          marginBottom: 8,
                          color: tr.ok ? 'var(--status-success)' : 'var(--status-warning)',
                        }}
                      >
                        {tr.details}
                      </div>
                    )}

                    {confirmDeleteId === prov.id && (
                      <div style={{ marginBottom: 8 }}>
                        <AlertBanner
                          tone="error"
                          action={
                            <div style={{ display: 'flex', gap: 6 }}>
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => void handleConfirmForceDelete(prov.id)}
                              >
                                Confirmar remoção
                              </Button>
                              <Button size="sm" onClick={() => setConfirmDeleteId(null)}>
                                Cancelar
                              </Button>
                            </div>
                          }
                        >
                          {deleteConfirmDetail}
                        </AlertBanner>
                      </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      <Button size="sm" onClick={() => void handleTest(prov.id)}>
                        Testar Conexão
                      </Button>
                      <Button size="sm" onClick={() => void handleAuthFlow(prov.id)}>
                        Autenticar
                      </Button>
                      <Button
                        size="sm"
                        onClick={() =>
                          void refreshProviderModels(prov.id)
                            .then(list =>
                              onNotification(`${list.length} modelo(s) atualizados.`, 'success')
                            )
                            .catch(err => onNotification(String(err), 'error'))
                        }
                      >
                        Atualizar Modelos
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => {
                          void refreshProviderQuota(prov.id).then(() =>
                            setAiSettingsSubtab('usage')
                          );
                        }}
                      >
                        Consultar Consumo
                      </Button>
                      <Button size="sm" onClick={() => loadProviderIntoForm(prov)}>
                        {t.common.edit}
                      </Button>
                      {!isDefaultBuiltIn && (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => void handleRequestDeleteProvider(prov)}
                        >
                          Remover Conta
                        </Button>
                      )}
                    </div>
                  </PanelCard>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* 3. CONTAS & CREDENCIAIS                                          */}
      {/* ================================================================ */}
      {aiSettingsSubtab === 'credentials' && (
        <PanelCard
          title="Contas & Credenciais Protegidas"
          subtitle="API Keys são criptografadas com Windows DPAPI via SecretsManager. Nunca retornam em texto puro para a interface nem são gravadas no SQLite."
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {providers.map(prov => (
              <div
                key={prov.id}
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--surface-input-background)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <div>
                    <strong>
                      {PROVIDER_ICON[prov.providerKind]} {prov.name}
                    </strong>{' '}
                    <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      ({prov.accountLabel ?? 'Conta padrão'} • método: {prov.authMethod ?? 'none'})
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Badge tone={CONNECTION_STATE_META[prov.connectionState].tone}>
                      {CONNECTION_STATE_META[prov.connectionState].label}
                    </Badge>
                    {prov.capabilities.supportsApiKey && (
                      <Badge tone={prov.hasSecret ? 'success' : 'neutral'}>
                        {prov.hasSecret
                          ? `${t.central.ai.keyConfigured} (${prov.secretMask ?? '••••'})`
                          : t.central.ai.keyNotConfigured}
                      </Badge>
                    )}
                  </div>
                </div>

                {prov.capabilities.supportsApiKey ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      type="password"
                      autoComplete="off"
                      className="mansion-input"
                      style={{ flex: '1 1 260px' }}
                      placeholder={
                        prov.hasSecret
                          ? 'Digite uma nova chave para substituir (nunca exibida novamente)...'
                          : t.central.ai.apiKeyPlaceholder
                      }
                      value={keyDraftByProvider[prov.id] ?? ''}
                      onChange={e =>
                        setKeyDraftByProvider(prev => ({ ...prev, [prov.id]: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={!(keyDraftByProvider[prov.id] ?? '').trim() || saving}
                      onClick={() => void handleSaveProviderSecret(prov)}
                    >
                      {prov.hasSecret ? 'Substituir Chave' : t.common.save}
                    </Button>
                    <Button size="sm" onClick={() => void handleTest(prov.id)}>
                      Testar sem revelar
                    </Button>
                    {prov.hasSecret && (
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={saving}
                        onClick={() => void clearProviderKey(prov.id)}
                      >
                        Revogar Chave
                      </Button>
                    )}
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      Autenticação gerenciada via{' '}
                      {prov.authMethod === 'local' ? 'servidor local' : 'CLI / OAuth oficial'}.
                    </span>
                    <Button size="sm" onClick={() => void handleAuthFlow(prov.id)}>
                      Verificar / Autenticar
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </PanelCard>
      )}

      {/* ================================================================ */}
      {/* 4. MODELOS                                                       */}
      {/* ================================================================ */}
      {aiSettingsSubtab === 'models' && (
        <PanelCard
          title="Catálogo de Modelos Descobertos"
          subtitle="Modelos consultados dinamicamente nos provedores conectados. Modelos removidos aparecem como indisponíveis."
          right={
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                className="mansion-input"
                style={{ width: 200 }}
                placeholder="Pesquisar modelo..."
                value={modelSearch}
                onChange={e => setModelSearch(e.target.value)}
              />
              <select
                className="mansion-select"
                style={{ width: 200 }}
                value={modelProviderFilter}
                onChange={e => setModelProviderFilter(e.target.value)}
              >
                <option value="">Todos os provedores</option>
                {providers.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          }
        >
          {filteredModels.length === 0 ? (
            <EmptyState
              title="Nenhum modelo descoberto ainda."
              subtitle="Execute 'Atualizar Modelos' ou 'Testar Conexão' em um provedor na aba Provedores."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {filteredModels.map(m => {
                const owner = providers.find(p => p.id === m.providerConfigId);
                const isDefault = owner?.defaultModel === m.id;
                const selectedCharId =
                  assignCharByModel[`${m.providerConfigId}:${m.id}`] ?? characters[0]?.id ?? '';
                return (
                  <div
                    key={`${m.providerConfigId}:${m.id}`}
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      background: 'var(--surface-input-background)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div
                        style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}
                      >
                        <strong style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>
                          {m.id}
                        </strong>
                        <Badge tone={m.available ? 'success' : 'danger'}>
                          {m.available ? 'Disponível' : 'Indisponível / Removido'}
                        </Badge>
                        {isDefault && <Badge tone="gold">Padrão da conta</Badge>}
                        {m.loaded && <Badge tone="info">Carregado na VRAM</Badge>}
                        {m.quantization && <Badge>{m.quantization}</Badge>}
                      </div>
                      <div
                        style={{
                          fontSize: 11.5,
                          color: 'var(--text-secondary)',
                          display: 'flex',
                          gap: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span>{owner?.name ?? m.providerKind}</span>
                        <span>• Origem: {DATA_ORIGIN_LABELS[m.source]}</span>
                        {m.contextWindow ? (
                          <span>• Contexto: {m.contextWindow.toLocaleString()}</span>
                        ) : null}
                        {m.capabilities.streaming && <span>• Streaming</span>}
                        {m.capabilities.tools && <span>• Tools</span>}
                        {m.capabilities.vision && <span>• Visão</span>}
                        {m.capabilities.codeExecution && <span>• Código</span>}
                      </div>
                    </div>

                    <div
                      style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      {owner && !isDefault && m.available && (
                        <Button
                          size="sm"
                          onClick={() =>
                            void saveProvider({
                              id: owner.id,
                              adapterId: owner.adapterId,
                              providerKind: owner.providerKind,
                              name: owner.name,
                              accountLabel: owner.accountLabel,
                              authMethod: owner.authMethod,
                              baseURL: owner.baseURL,
                              binaryPath: owner.binaryPath,
                              defaultModel: m.id,
                              enabled: owner.enabled,
                            }).then(() =>
                              onNotification(`Modelo padrão definido para ${m.id}`, 'success')
                            )
                          }
                        >
                          Definir Padrão
                        </Button>
                      )}
                      {owner && m.available && characters.length > 0 && (
                        <>
                          <select
                            className="mansion-select"
                            style={{ width: 150 }}
                            value={selectedCharId}
                            onChange={e =>
                              setAssignCharByModel(prev => ({
                                ...prev,
                                [`${m.providerConfigId}:${m.id}`]: e.target.value,
                              }))
                            }
                          >
                            {characters.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() =>
                              void bindAgentProvider({
                                characterId: selectedCharId,
                                providerConfigId: owner.id,
                                modelId: m.id,
                              }).then(() =>
                                onNotification(
                                  `Modelo ${m.id} aplicado sem alterar histórico.`,
                                  'success'
                                )
                              )
                            }
                          >
                            Vincular
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </PanelCard>
      )}

      {/* ================================================================ */}
      {/* 5. CONSUMO & LIMITES                                             */}
      {/* ================================================================ */}
      {aiSettingsSubtab === 'usage' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Honest Subscription Windows vs API/Local Telemetry */}
          <PanelCard
            title="Limites de Assinatura & Cotas por Provedor"
            subtitle="Diferenciação honesta entre API oficial, telemetria local, estimativa AI MANSION e limites de assinatura não expostos."
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
                gap: 12,
              }}
            >
              {providers.map(prov => {
                const quota = prov.quotaSnapshot;
                return (
                  <div
                    key={prov.id}
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      background: 'var(--surface-input-background)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <strong>
                        {PROVIDER_ICON[prov.providerKind]} {prov.name}
                      </strong>
                      <Button size="sm" onClick={() => void refreshProviderQuota(prov.id)}>
                        Consultar
                      </Button>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      Origem: {DATA_ORIGIN_LABELS[quota?.origin ?? 'unavailable']}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-primary)' }}>
                      {quota?.subscriptionNote ??
                        'Clique em Consultar para verificar cotas e consumo.'}
                    </div>
                    {quota?.windows.map((w, idx) => (
                      <div
                        key={`${prov.id}-w-${idx}`}
                        style={{
                          fontSize: 11.5,
                          padding: '5px 7px',
                          borderRadius: 6,
                          background: 'rgba(255,255,255,0.03)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>{w.label}</span>
                          <Badge tone={w.source === 'unavailable' ? 'neutral' : 'info'}>
                            {w.usedPct !== null ? `${w.usedPct}% usado` : 'Indisponível'}
                          </Badge>
                        </div>
                        {w.note && (
                          <div
                            style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}
                          >
                            {w.note}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </PanelCard>

          {/* Active Warnings */}
          {usageSummary && usageSummary.evaluations.length > 0 && (
            <PanelCard title="Alertas de Orçamento / Limites">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {usageSummary.evaluations.map((w, idx) => (
                  <div
                    key={`${w.limitId}-${idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 10px',
                      borderRadius: 8,
                      background:
                        w.severity === 'exceeded'
                          ? 'var(--status-danger-bg)'
                          : 'var(--status-warning-bg)',
                      border: `1px solid ${w.severity === 'exceeded' ? 'rgba(215, 109, 112, 0.4)' : 'rgba(217, 164, 65, 0.4)'}`,
                    }}
                  >
                    <span style={{ fontSize: 12.5 }}>{w.message}</span>
                    {w.severity === 'exceeded' && (
                      <Button size="sm" onClick={() => void grantUsageOverride(w.limitId)}>
                        {t.central.ai.grantOverride}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </PanelCard>
          )}

          {/* Filters */}
          <PanelCard title={t.central.ai.usageFilters}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <select
                className="mansion-select"
                style={{ width: 200 }}
                value={filterAdapter}
                onChange={e => setFilterAdapter(e.target.value)}
              >
                <option value="">Todos adaptadores</option>
                {agents.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <input
                className="mansion-input"
                style={{ width: 200 }}
                placeholder="Filtrar por model ID..."
                value={filterModel}
                onChange={e => setFilterModel(e.target.value)}
              />
              <select
                className="mansion-select"
                style={{ width: 170 }}
                value={filterPeriod}
                onChange={e => setFilterPeriod(e.target.value as '24h' | '7d' | '30d' | 'all')}
              >
                <option value="24h">Últimas 24h</option>
                <option value="7d">Últimos 7 dias</option>
                <option value="30d">Últimos 30 dias</option>
                <option value="all">Todo histórico</option>
              </select>
              <Button variant="primary" size="sm" onClick={() => void handleApplyUsageFilters()}>
                {t.common.apply}
              </Button>
            </div>
          </PanelCard>

          {/* Aggregation Bars */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
              gap: 14,
            }}
          >
            <PanelCard title={t.central.ai.byModel}>
              {!usageSummary || usageSummary.byModel.length === 0 ? (
                <EmptyState title={t.common.noResults} />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {usageSummary.byModel.map(bucket => (
                    <div
                      key={bucket.key}
                      style={{ display: 'flex', flexDirection: 'column', gap: 4 }}
                    >
                      <BarMetric
                        label={bucket.label}
                        valueLabel={`${bucket.totalTokens.toLocaleString()} tok • ${
                          bucket.isLocalOnly
                            ? '$0 local'
                            : `$${(bucket.confirmedCostUsd + bucket.estimatedCostUsd).toFixed(4)}`
                        }`}
                        percent={(bucket.totalTokens / maxModelTokens) * 100}
                        tone={bucket.isLocalOnly ? 'success' : 'gold'}
                      />
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {bucket.sources.map(src => (
                          <Badge key={src}>{t.central.ai.usageSources[src]}</Badge>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </PanelCard>

            <PanelCard title={t.central.ai.byAgent}>
              {!usageSummary || usageSummary.byAgent.length === 0 ? (
                <EmptyState title={t.common.noResults} />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {usageSummary.byAgent.map(bucket => (
                    <div
                      key={bucket.key}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '8px 10px',
                        borderRadius: 8,
                        background: 'var(--surface-input-background)',
                        fontSize: 12,
                      }}
                    >
                      <span>{bucket.label}</span>
                      <span style={{ fontFamily: 'var(--font-mono)' }}>
                        {bucket.totalTokens.toLocaleString()} tok • {bucket.requestCount} req
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </PanelCard>
          </div>

          {/* Limits & Pricing Rules */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
              gap: 14,
            }}
          >
            <PanelCard title={t.central.ai.limitsTitle}>
              <form
                onSubmit={ev => void handleSaveLimit(ev)}
                style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <FormField label={t.central.ai.scopeType}>
                    <select
                      className="mansion-select"
                      value={limitScope}
                      onChange={e => setLimitScope(e.target.value as UsageLimitScope)}
                    >
                      <option value="global">Global (*)</option>
                      <option value="provider_config">Provedor</option>
                      <option value="model">Modelo</option>
                      <option value="agent">Agente</option>
                    </select>
                  </FormField>
                  <FormField label={t.central.ai.targetId}>
                    <input
                      className="mansion-input"
                      value={limitTarget}
                      onChange={e => setLimitTarget(e.target.value)}
                    />
                  </FormField>
                  <FormField label={t.central.ai.dailyTokens}>
                    <input
                      type="number"
                      className="mansion-input"
                      value={dailyTokens}
                      onChange={e => setDailyTokens(e.target.value)}
                    />
                  </FormField>
                  <FormField label={t.central.ai.monthlyTokens}>
                    <input
                      type="number"
                      className="mansion-input"
                      value={monthlyTokens}
                      onChange={e => setMonthlyTokens(e.target.value)}
                    />
                  </FormField>
                  <FormField label={t.central.ai.dailyRequests}>
                    <input
                      type="number"
                      className="mansion-input"
                      value={dailyRequests}
                      onChange={e => setDailyRequests(e.target.value)}
                    />
                  </FormField>
                  <FormField label={t.central.ai.monthlyBudgetUsd}>
                    <input
                      type="number"
                      step="0.01"
                      className="mansion-input"
                      value={monthlyBudgetUsd}
                      onChange={e => setMonthlyBudgetUsd(e.target.value)}
                    />
                  </FormField>
                  <FormField label={t.central.ai.alertThresholdPct}>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      className="mansion-input"
                      value={alertPct}
                      onChange={e => setAlertPct(e.target.value)}
                    />
                  </FormField>
                  <FormField label={t.central.ai.onLimitAction}>
                    <select
                      className="mansion-select"
                      value={limitAction}
                      onChange={e => setLimitAction(e.target.value as UsageLimitAction)}
                    >
                      <option value="notify">Apenas alertar</option>
                      <option value="confirm">Exigir confirmação</option>
                      <option value="block">Bloquear novas chamadas</option>
                    </select>
                  </FormField>
                </div>
                <Button type="submit" size="sm" variant="primary" disabled={saving}>
                  {t.central.ai.addLimit}
                </Button>
              </form>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
                {(usageSummary?.limits ?? []).map(lim => (
                  <div
                    key={lim.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: 'var(--surface-input-background)',
                      fontSize: 12,
                    }}
                  >
                    <span>
                      [{lim.scopeType}: {lim.targetId}] • {lim.onLimitAction} (alerta{' '}
                      {lim.alertThresholdPct}%)
                    </span>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => void deleteUsageLimit(lim.id)}
                    >
                      {t.common.delete}
                    </Button>
                  </div>
                ))}
              </div>
            </PanelCard>

            <PanelCard title={t.central.ai.pricingRules}>
              <form
                onSubmit={ev => void handleSavePricing(ev)}
                style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <FormField label="Provedor ID">
                    <input
                      className="mansion-input"
                      value={priceProviderId}
                      onChange={e => setPriceProviderId(e.target.value)}
                    />
                  </FormField>
                  <FormField label="Padrão do Modelo">
                    <input
                      className="mansion-input"
                      value={pricePattern}
                      onChange={e => setPricePattern(e.target.value)}
                    />
                  </FormField>
                  <FormField label="USD / 1M Input">
                    <input
                      type="number"
                      step="0.01"
                      className="mansion-input"
                      value={priceInputPer1m}
                      onChange={e => setPriceInputPer1m(e.target.value)}
                    />
                  </FormField>
                  <FormField label="USD / 1M Output">
                    <input
                      type="number"
                      step="0.01"
                      className="mansion-input"
                      value={priceOutputPer1m}
                      onChange={e => setPriceOutputPer1m(e.target.value)}
                    />
                  </FormField>
                </div>
                <Button type="submit" size="sm" variant="primary" disabled={saving}>
                  {t.common.save}
                </Button>
              </form>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
                {(usageSummary?.pricing ?? []).map(pr => (
                  <div
                    key={pr.id}
                    style={{
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: 'var(--surface-input-background)',
                      fontSize: 12,
                    }}
                  >
                    <strong>{pr.providerId}</strong> / <code>{pr.modelPattern}</code> — in $
                    {pr.inputPer1mUsd} • out ${pr.outputPer1mUsd} / 1M
                  </div>
                ))}
              </div>
            </PanelCard>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* 6. AGENTES VINCULADOS                                            */}
      {/* ================================================================ */}
      {aiSettingsSubtab === 'prompts' && (
        <PromptsTab
          snapshot={promptsSnapshot}
          tasks={tasks}
          onRefresh={refreshOrganization}
          onNotification={onNotification}
        />
      )}

      {aiSettingsSubtab === 'bindings' && (
        <PanelCard
          title="Agentes & Personagens Vinculados"
          subtitle="Altere o provedor, conta e modelo de qualquer personagem ou agente operacional sem recriar a personagem nem perder histórico de conversas."
        >
          {characters.length === 0 ? (
            <EmptyState title="Nenhuma personagem cadastrada." />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {characters.map(ch => {
                const orgProfile = organization?.agentProfiles.find(
                  ap =>
                    ap.profile.characterId === ch.id || ap.profile.id === ch.organizationalAgentId
                )?.profile;
                const currentProv = providers.find(p => p.adapterId === ch.agentId) ?? providers[0];
                const draft = bindingDraft[ch.id] ?? {
                  providerConfigId: currentProv?.id ?? '',
                  modelId: ch.modelId ?? currentProv?.defaultModel ?? '',
                };
                const selectedProv = providers.find(p => p.id === draft.providerConfigId);
                const limitAlert = selectedProv?.quotaSnapshot?.limitStatus === 'limit_reached';
                return (
                  <div
                    key={ch.id}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      background: 'var(--surface-input-background)',
                      border: `1px solid ${limitAlert ? 'rgba(215, 109, 112, 0.5)' : 'var(--border-subtle)'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                      }}
                    >
                      <div>
                        <strong>{ch.name}</strong>{' '}
                        <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          ({ch.function}
                          {orgProfile ? ` • Cargo org: ${orgProfile.name}` : ''})
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Badge tone="info">
                          Atual: {ch.agentId} / {ch.modelId ?? 'padrão'}
                        </Badge>
                        {limitAlert && (
                          <Badge tone="danger">Conta atingiu o limite — escolha outra</Badge>
                        )}
                      </div>
                    </div>

                    <div
                      style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}
                    >
                      <select
                        className="mansion-select"
                        style={{ flex: '1 1 220px' }}
                        value={draft.providerConfigId}
                        onChange={e => {
                          const nextProv = providers.find(p => p.id === e.target.value);
                          setBindingDraft(prev => ({
                            ...prev,
                            [ch.id]: {
                              providerConfigId: e.target.value,
                              modelId: nextProv?.defaultModel ?? draft.modelId,
                            },
                          }));
                        }}
                      >
                        {providers.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.accountLabel ?? 'Conta padrão'})
                          </option>
                        ))}
                      </select>

                      <input
                        className="mansion-input"
                        style={{ flex: '1 1 220px' }}
                        value={draft.modelId}
                        onChange={e =>
                          setBindingDraft(prev => ({
                            ...prev,
                            [ch.id]: { ...draft, modelId: e.target.value },
                          }))
                        }
                        placeholder="ID do modelo..."
                      />

                      <Button
                        size="sm"
                        variant="primary"
                        disabled={!draft.providerConfigId || !draft.modelId.trim()}
                        onClick={() =>
                          void bindAgentProvider({
                            characterId: ch.id,
                            agentProfileId: orgProfile?.id,
                            providerConfigId: draft.providerConfigId,
                            modelId: draft.modelId.trim(),
                          }).then(() =>
                            onNotification(
                              `${ch.name} atualizada para ${draft.modelId} (histórico preservado).`,
                              'success'
                            )
                          )
                        }
                      >
                        Aplicar Vínculo
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </PanelCard>
      )}
    </div>
  );
};
