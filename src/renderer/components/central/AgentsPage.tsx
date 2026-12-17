import React, { useEffect, useMemo, useState } from 'react';
import type { ProviderConfigRecord } from '@shared/types';
import { useTranslation } from '../../i18n/useTranslation';
import { useMansionStore } from '../../store/useMansionStore';
import { Button, EmptyState, FormField, PanelCard, StatusChip } from '../ui';
import { AgentDetailPage } from './AgentDetailPage';

interface AgentsPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const AgentsPage: React.FC<AgentsPageProps> = ({ onNotification }) => {
  const { t } = useTranslation();
  const characters = useMansionStore(s => s.characters);
  const agents = useMansionStore(s => s.agents);
  const agentStatuses = useMansionStore(s => s.agentStatuses);
  const organization = useMansionStore(s => s.organization);
  const centralAgentId = useMansionStore(s => s.centralAgentId);
  const selectCentralAgent = useMansionStore(s => s.selectCentralAgent);
  const createCharacter = useMansionStore(s => s.createCharacter);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [newName, setNewName] = useState('');
  const [newFunction, setNewFunction] = useState('Especialista de IA');
  const [newProviderId, setNewProviderId] = useState('');
  const [newModelId, setNewModelId] = useState('');
  const [creating, setCreating] = useState(false);
  // Every account in the ProviderManager (CLIs, local runtimes and cloud APIs), even the ones
  // that never ran a turn and so have no live adapter in `agents` yet.
  const [accounts, setAccounts] = useState<ProviderConfigRecord[]>([]);

  useEffect(() => {
    if (!showCreateForm) return;
    const guard = { cancelled: false };
    void window.aiMansion.providers
      .list()
      .then(list => {
        if (guard.cancelled) return;
        setAccounts(list);
        setNewProviderId(prev =>
          prev && list.some(a => a.id === prev) ? prev : (list[0]?.id ?? '')
        );
      })
      .catch(() => undefined);
    return () => {
      guard.cancelled = true;
    };
  }, [showCreateForm]);

  const selectedAccount = accounts.find(a => a.id === newProviderId);

  const filteredCharacters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return characters.filter(ch => {
      const st =
        agentStatuses[ch.agentId] ?? agents.find(a => a.id === ch.agentId)?.status ?? 'offline';
      if (
        statusFilter === 'connected' &&
        (st === 'offline' || st === 'disconnected' || st === 'error')
      ) {
        return false;
      }
      if (
        statusFilter === 'offline' &&
        st !== 'offline' &&
        st !== 'disconnected' &&
        st !== 'error'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        ch.function.toLowerCase().includes(q) ||
        ch.agentId.toLowerCase().includes(q)
      );
    });
  }, [characters, search, statusFilter, agentStatuses, agents]);

  const selectedChar = useMemo(
    () =>
      characters.find(c => c.id === centralAgentId) ??
      filteredCharacters[0] ??
      characters[0] ??
      null,
    [characters, centralAgentId, filteredCharacters]
  );

  const handleCreate = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      await createCharacter({
        name: newName.trim(),
        function: newFunction.trim() || 'Especialista',
        agentId: selectedAccount?.adapterId ?? 'hermes',
        modelId: newModelId.trim()
          ? newModelId.trim()
          : selectedAccount?.defaultModel
            ? selectedAccount.defaultModel
            : undefined,
      });
      setNewName('');
      setShowCreateForm(false);
      onNotification(t.common.saved, 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mansion-split-layout">
      {/* Left Roster Column */}
      <PanelCard
        title={t.central.agents.title}
        right={
          <Button size="sm" variant="primary" onClick={() => setShowCreateForm(v => !v)}>
            + {t.common.add}
          </Button>
        }
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          minHeight: 0,
          overflowY: 'auto',
        }}
      >
        {showCreateForm && (
          <form
            onSubmit={ev => void handleCreate(ev)}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: 10,
              borderRadius: 8,
              background: 'var(--surface-card-background)',
              border: '1px solid var(--border-gold)',
            }}
          >
            <FormField label={t.common.name}>
              <input
                className="mansion-input"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Função">
              <input
                className="mansion-input"
                value={newFunction}
                onChange={e => setNewFunction(e.target.value)}
              />
            </FormField>
            <FormField label={t.central.agents.linkedProvider}>
              <select
                className="mansion-select"
                value={newProviderId}
                onChange={e => {
                  setNewProviderId(e.target.value);
                  setNewModelId('');
                }}
              >
                {accounts.length === 0 && <option value="">(Hermes padrão)</option>}
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.accountLabel ? ` · ${a.accountLabel}` : ''} — {a.providerKind}
                    {a.enabled ? (a.healthy ? '' : ' (sem login/desconectado)') : ' (desativada)'}
                  </option>
                ))}
              </select>
              {selectedAccount && !selectedAccount.healthy && (
                <span style={{ fontSize: 11, color: 'var(--status-warning)' }}>
                  Pode criar agora; para conversar, faça login em Configurações de IA.
                </span>
              )}
            </FormField>
            <FormField label={t.central.agents.linkedModel}>
              <input
                className="mansion-input"
                value={newModelId}
                onChange={e => setNewModelId(e.target.value)}
                placeholder={
                  selectedAccount?.defaultModel
                    ? `padrão: ${selectedAccount.defaultModel}`
                    : 'opcional'
                }
                list="new-agent-models"
              />
              <datalist id="new-agent-models">
                {(selectedAccount?.models ?? []).map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </datalist>
            </FormField>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
              <Button size="sm" onClick={() => setShowCreateForm(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" size="sm" variant="primary" disabled={creating}>
                {creating ? t.common.saving : t.common.create}
              </Button>
            </div>
          </form>
        )}

        <input
          className="mansion-input"
          placeholder={t.central.agents.searchPlaceholder}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />

        <select
          className="mansion-select"
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
        >
          <option value="all">{t.central.agents.filterAllStatuses}</option>
          <option value="connected">Conectados</option>
          <option value="offline">Offline / Erro</option>
        </select>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto' }}>
          {filteredCharacters.length === 0 ? (
            <EmptyState
              icon="search"
              title="Nenhum agente com esse filtro"
              subtitle="Limpe a busca ou troque o filtro de estado para ver os outros agentes."
            />
          ) : (
            filteredCharacters.map(ch => {
              const isSelected = selectedChar?.id === ch.id;
              const adapter = agents.find(a => a.id === ch.agentId);
              const st = agentStatuses[ch.agentId] ?? adapter?.status ?? 'offline';
              const orgEntry =
                (ch.organizationalAgentId
                  ? organization?.agentProfiles.find(
                      ap => ap.profile.id === ch.organizationalAgentId
                    )
                  : undefined) ??
                organization?.agentProfiles.find(ap => ap.profile.characterId === ch.id);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => selectCentralAgent(ch.id)}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: 10,
                    cursor: 'pointer',
                    border: `1px solid ${isSelected ? 'var(--border-gold)' : 'var(--border-subtle)'}`,
                    background: isSelected ? 'var(--accent-gold-soft)' : 'var(--surface-card-background)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <strong style={{ fontSize: 13 }}>{ch.name}</strong>
                    <StatusChip status={st} connected={adapter?.healthy ?? false} />
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                    {ch.function}
                  </div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                    {ch.agentId}
                    {ch.modelId ? ` • ${ch.modelId}` : ''}
                    {orgEntry?.roleName ? ` • ${orgEntry.roleName}` : ''}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </PanelCard>

      {/* Right Detail Column */}
      <div style={{ minHeight: 0, overflow: 'hidden' }}>
        {selectedChar ? (
          <AgentDetailPage character={selectedChar} onNotification={onNotification} />
        ) : (
          <EmptyState icon="agents" title={t.central.agents.selectAgentPrompt} />
        )}
      </div>
    </div>
  );
};
