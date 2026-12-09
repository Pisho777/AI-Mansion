import React, { useMemo, useState } from 'react';
import type {
  ProviderConfigInput,
  ProviderConfigRecord,
  ProviderKind,
  ProviderTestResult,
  UsageLimitAction,
  UsageLimitScope,
} from '@shared/types';
import { useTranslation } from '../../i18n/useTranslation';
import { useMansionStore } from '../../store/useMansionStore';
import { Badge, BarMetric, Button, EmptyState, FormField, PanelCard, TabsBar } from '../ui';

interface AISettingsPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const AISettingsPage: React.FC<AISettingsPageProps> = ({ onNotification }) => {
  const { t } = useTranslation();
  const aiSettingsSubtab = useMansionStore(s => s.aiSettingsSubtab);
  const setAiSettingsSubtab = useMansionStore(s => s.setAiSettingsSubtab);
  const providers = useMansionStore(s => s.providers);
  const usageSummary = useMansionStore(s => s.usageSummary);
  const agents = useMansionStore(s => s.agents);

  const saveProvider = useMansionStore(s => s.saveProvider);
  const deleteProvider = useMansionStore(s => s.deleteProvider);
  const testProvider = useMansionStore(s => s.testProvider);
  const clearProviderKey = useMansionStore(s => s.clearProviderKey);
  const refreshUsage = useMansionStore(s => s.refreshUsage);
  const saveUsageLimit = useMansionStore(s => s.saveUsageLimit);
  const deleteUsageLimit = useMansionStore(s => s.deleteUsageLimit);
  const grantUsageOverride = useMansionStore(s => s.grantUsageOverride);
  const savePricingRule = useMansionStore(s => s.savePricingRule);

  // Provider editor state
  const [editingProvId, setEditingProvId] = useState<string | undefined>(undefined);
  const [provKind, setProvKind] = useState<ProviderKind>('hermes');
  const [provName, setProvName] = useState('');
  const [provUrl, setProvUrl] = useState('http://127.0.0.1:8642');
  const [provBinary, setProvBinary] = useState('');
  const [provModel, setProvModel] = useState('');
  const [provEnabled, setProvEnabled] = useState(true);
  const [provApiKey, setProvApiKey] = useState('');
  const [testResults, setTestResults] = useState<Record<string, ProviderTestResult>>({});
  const [saving, setSaving] = useState(false);

  // Credential update state per provider
  const [keyDraftByProvider, setKeyDraftByProvider] = useState<Record<string, string>>({});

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

  const loadProviderIntoForm = (prov: ProviderConfigRecord) => {
    setEditingProvId(prov.id);
    setProvKind(prov.providerKind);
    setProvName(prov.name);
    setProvUrl(prov.baseURL ?? '');
    setProvBinary(prov.binaryPath ?? '');
    setProvModel(prov.defaultModel);
    setProvEnabled(prov.enabled);
    setProvApiKey('');
  };

  const resetProviderForm = () => {
    setEditingProvId(undefined);
    setProvKind('hermes');
    setProvName('');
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
        baseURL: prov.baseURL,
        binaryPath: prov.binaryPath,
        defaultModel: prov.defaultModel,
        enabled: prov.enabled,
        apiKey: draftKey,
      });
      setKeyDraftByProvider(prev => ({ ...prev, [prov.id]: '' }));
      onNotification(t.common.saved, 'success');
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

  const maxModelTokens = useMemo(
    () => Math.max(1, ...(usageSummary?.byModel.map(m => m.totalTokens) ?? [1])),
    [usageSummary]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <PanelCard
        title={t.central.ai.title}
        right={
          <TabsBar
            compact
            active={aiSettingsSubtab}
            onChange={setAiSettingsSubtab}
            tabs={[
              { id: 'providers', label: t.central.ai.subtabs.providers, badge: providers.length },
              { id: 'credentials', label: t.central.ai.subtabs.credentials },
              { id: 'usage', label: t.central.ai.subtabs.usage },
            ]}
          />
        }
      >
        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          {t.central.ai.localZeroCostNote}
        </div>
      </PanelCard>

      {aiSettingsSubtab === 'providers' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 380px) 1fr', gap: 16 }}>
          <PanelCard
            title={editingProvId ? 'Editar Provedor' : t.central.ai.addProvider}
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
                  onChange={e => setProvKind(e.target.value as ProviderKind)}
                >
                  <option value="hermes">Hermes Agent</option>
                  <option value="antigravity">Google Antigravity CLI</option>
                  <option value="claude">Claude Code CLI</option>
                  <option value="codex">Codex CLI</option>
                  <option value="ollama">Ollama (Local)</option>
                  <option value="lmstudio">LM Studio (Local)</option>
                  <option value="mock">Mock / Simulação</option>
                </select>
              </FormField>

              <FormField label={t.central.ai.providerName}>
                <input
                  className="mansion-input"
                  value={provName}
                  onChange={e => setProvName(e.target.value)}
                  required
                />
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

              {(provKind === 'hermes' || provKind === 'claude') && (
                <FormField label={t.central.ai.apiKeyWriteOnly}>
                  <input
                    type="password"
                    autoComplete="off"
                    className="mansion-input"
                    value={provApiKey}
                    onChange={e => setProvApiKey(e.target.value)}
                    placeholder={
                      provKind === 'claude'
                        ? 'Opcional (usado apenas se não autenticado via `claude auth login`)'
                        : t.central.ai.apiKeyPlaceholder
                    }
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
                const isDefaultBuiltIn =
                  prov.id.startsWith('prov_') && prov.id.endsWith('_default');
                return (
                  <PanelCard
                    key={prov.id}
                    title={prov.name}
                    subtitle={`${prov.providerKind} • ${prov.adapterId}${prov.version ? ` • v${prov.version}` : ''}${prov.baseURL ? ` • ${prov.baseURL}` : ''}`}
                    right={
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <Badge
                          tone={
                            prov.healthy
                              ? 'success'
                              : prov.status === 'error'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {prov.status}
                        </Badge>
                        {diag && (
                          <Badge tone={diag.installed ? 'info' : 'danger'}>
                            {diag.installed ? 'CLI Instalado' : 'Não instalado'}
                          </Badge>
                        )}
                        {diag && (
                          <Badge
                            tone={
                              diag.authenticated
                                ? 'success'
                                : diag.authStatus === 'unauthenticated'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          >
                            Auth: {diag.authStatus}
                          </Badge>
                        )}
                        {prov.hasSecret && <Badge tone="gold">{prov.secretMask ?? '••••'}</Badge>}
                      </div>
                    }
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                      <Badge tone={prov.capabilities.streaming ? 'success' : 'neutral'}>
                        Streaming: {prov.capabilities.streaming ? 'Sim' : 'Não'}
                      </Badge>
                      <Badge tone={prov.capabilities.tools ? 'success' : 'neutral'}>
                        Tools: {prov.capabilities.tools ? 'Sim' : 'Não'}
                      </Badge>
                      <Badge tone={prov.capabilities.approvals ? 'success' : 'neutral'}>
                        Aprovações: {prov.capabilities.approvals ? 'Sim' : 'Não'}
                      </Badge>
                      <Badge tone={prov.capabilities.fileOperations ? 'success' : 'neutral'}>
                        Arquivos: {prov.capabilities.fileOperations ? 'Sim' : 'Não'}
                      </Badge>
                      <Badge tone={prov.capabilities.sessionPersistence ? 'success' : 'neutral'}>
                        Sessões: {prov.capabilities.sessionPersistence ? 'Sim' : 'Não'}
                      </Badge>
                      <Badge tone={prov.capabilities.cancellation ? 'success' : 'neutral'}>
                        Cancel: {prov.capabilities.cancellation ? 'Sim' : 'Não'}
                      </Badge>
                      <Badge tone="info">Uso: {prov.capabilities.usageReporting}</Badge>
                      <Badge>Modelo padrão: {prov.defaultModel || '—'}</Badge>
                    </div>

                    {(diag ?? prov.resolvedBinaryPath ?? prov.lastError) && (
                      <div
                        style={{
                          padding: 8,
                          borderRadius: 6,
                          background: 'rgba(11, 13, 20, 0.55)',
                          border: '1px solid var(--border-subtle)',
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
                      </div>
                    )}

                    {tr && (
                      <div style={{ marginBottom: 8 }}>
                        <div
                          style={{
                            fontSize: 12,
                            color: tr.ok ? 'var(--status-success)' : 'var(--status-warning)',
                          }}
                        >
                          {tr.details}
                        </div>
                        {tr.models && tr.models.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                            {tr.models.slice(0, 12).map(m => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() =>
                                  void saveProvider({
                                    id: prov.id,
                                    adapterId: prov.adapterId,
                                    providerKind: prov.providerKind,
                                    name: prov.name,
                                    baseURL: prov.baseURL,
                                    binaryPath: prov.binaryPath,
                                    defaultModel: m.id,
                                    enabled: prov.enabled,
                                  }).then(() =>
                                    onNotification(`Modelo padrão alterado para ${m.id}`, 'success')
                                  )
                                }
                                style={{
                                  padding: '2px 7px',
                                  borderRadius: 4,
                                  fontSize: 11,
                                  cursor: 'pointer',
                                  border: '1px solid var(--border-subtle)',
                                  background:
                                    prov.defaultModel === m.id
                                      ? 'var(--accent-gold-soft)'
                                      : 'rgba(255,255,255,0.04)',
                                  color: 'var(--text-primary)',
                                }}
                              >
                                {m.id}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <Button size="sm" onClick={() => void handleTest(prov.id)}>
                        {t.common.test}
                      </Button>
                      <Button size="sm" onClick={() => loadProviderIntoForm(prov)}>
                        {t.common.edit}
                      </Button>
                      {(prov.providerKind === 'hermes' ||
                        prov.providerKind === 'codex' ||
                        prov.providerKind === 'antigravity' ||
                        prov.providerKind === 'lmstudio') && (
                        <Button
                          size="sm"
                          onClick={() =>
                            void window.aiMansion.system.openExternalApp(
                              prov.providerKind as 'hermes' | 'codex' | 'antigravity' | 'lmstudio'
                            )
                          }
                        >
                          Abrir App Local
                        </Button>
                      )}
                      {!isDefaultBuiltIn && prov.id !== `provider_${prov.adapterId}` && (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => void deleteProvider(prov.id)}
                        >
                          {t.common.delete}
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

      {aiSettingsSubtab === 'credentials' && (
        <PanelCard
          title={t.central.ai.subtabs.credentials}
          subtitle="Chaves são gravadas diretamente no Windows DPAPI via SecretsManager. Nunca são armazenadas no SQLite nem exibidas em texto puro."
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {providers
              .filter(p => p.capabilities.supportsApiKey)
              .map(prov => (
                <div
                  key={prov.id}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: 'rgba(11, 13, 20, 0.65)',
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
                    }}
                  >
                    <strong>{prov.name}</strong>
                    <Badge tone={prov.hasSecret ? 'success' : 'neutral'}>
                      {prov.hasSecret
                        ? `${t.central.ai.keyConfigured} (${prov.secretMask ?? '••••'})`
                        : t.central.ai.keyNotConfigured}
                    </Badge>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      type="password"
                      autoComplete="off"
                      className="mansion-input"
                      style={{ flex: '1 1 260px' }}
                      placeholder={t.central.ai.apiKeyPlaceholder}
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
                      {t.common.save}
                    </Button>
                    {prov.hasSecret && (
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={saving}
                        onClick={() => void clearProviderKey(prov.id)}
                      >
                        {t.central.ai.clearKey}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </PanelCard>
      )}

      {aiSettingsSubtab === 'usage' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
                      border: `1px solid ${w.severity === 'exceeded' ? 'rgba(248,113,113,0.4)' : 'rgba(251,191,36,0.4)'}`,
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
                        background: 'rgba(11, 13, 20, 0.58)',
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
                      background: 'rgba(11, 13, 20, 0.6)',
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
                      background: 'rgba(11, 13, 20, 0.6)',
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
    </div>
  );
};
