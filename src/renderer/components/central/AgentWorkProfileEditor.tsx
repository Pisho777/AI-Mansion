import React, { useEffect, useState } from 'react';
import type {
  AgentPersonalityProfile,
  OrganizationMonitoringSnapshot,
  OrganizationalAgentRuntimeState,
  PersonalityFormality,
  ProviderConfigRecord,
  RoleCategory,
} from '@shared/types';
import { Badge, Button, EmptyState, FormField, PanelCard } from '../ui';
import {
  buildAgentProfileInput,
  splitEntries,
  splitLines,
  workPatchFromProfile,
  type AgentWorkPatch,
} from './team-workflow-model';

type Notify = (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;

/** Tools most runtimes report; anything else can be typed in "Outras ferramentas". */
const COMMON_TOOLS: Array<{ id: string; label: string }> = [
  { id: 'file_read', label: 'Ler arquivos' },
  { id: 'file_write', label: 'Escrever arquivos' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'command_exec', label: 'Executar comandos' },
  { id: 'web_search', label: 'Busca na web' },
  { id: 'browser_navigate', label: 'Navegador' },
];

const ROLE_CATEGORIES: Array<{ id: RoleCategory; label: string }> = [
  { id: 'executor', label: 'Executor' },
  { id: 'reviewer', label: 'Revisor (aceita/recusa)' },
  { id: 'supervisor', label: 'Supervisor' },
  { id: 'hybrid', label: 'Híbrido' },
];

interface PersonalityDraft {
  socialName: string;
  formOfAddress: string;
  tone: string;
  formality: PersonalityFormality;
  humor: string;
  conversationInstructions: string;
}

function personalityDraft(p: AgentPersonalityProfile): PersonalityDraft {
  return {
    socialName: p.socialName,
    formOfAddress: p.formOfAddress,
    tone: p.tone,
    formality: p.formality,
    humor: p.humor,
    conversationInstructions: p.conversationInstructions,
  };
}

interface AgentWorkProfileEditorProps {
  state: OrganizationalAgentRuntimeState;
  snapshot: OrganizationMonitoringSnapshot;
  onSaved: () => Promise<void>;
  onNotification: Notify;
}

/** Cargo, Função, Personalidade, Ferramentas habilitadas e Diretórios liberados (contract §2). */
export const AgentWorkProfileEditor: React.FC<AgentWorkProfileEditorProps> = ({
  state,
  snapshot,
  onSaved,
  onNotification,
}) => {
  const profile = state.profile;
  const [patch, setPatch] = useState<AgentWorkPatch>(() => workPatchFromProfile(profile));
  const [extraToolsText, setExtraToolsText] = useState('');
  const [denyToolsText, setDenyToolsText] = useState('');
  const [allowReadText, setAllowReadText] = useState('');
  const [allowWriteText, setAllowWriteText] = useState('');
  const [denyPathsText, setDenyPathsText] = useState('');
  const [personalityId, setPersonalityId] = useState<string | undefined>(undefined);
  const [personality, setPersonality] = useState<PersonalityDraft | null>(null);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleCategory, setNewRoleCategory] = useState<RoleCategory>('executor');
  const [saving, setSaving] = useState(false);

  // Reload the form whenever another agent is selected or the saved profile changes.
  useEffect(() => {
    const base = workPatchFromProfile(profile);
    setPatch(base);
    const common = new Set(COMMON_TOOLS.map(t => t.id));
    setExtraToolsText(base.tools.filter(t => !common.has(t)).join(', '));
    setDenyToolsText(base.denyTools.join(', '));
    setAllowReadText(base.allowRead.join('\n'));
    setAllowWriteText(base.allowWrite.join('\n'));
    setDenyPathsText(base.denyPaths.join('\n'));
    // Only a different agent or a newer saved version resets the form (not every snapshot).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, profile.updatedAt]);

  useEffect(() => {
    const guard = { cancelled: false };
    setPersonality(null);
    void window.aiMansion.personalities
      .get({ agentProfileId: profile.id })
      .then(p => {
        if (guard.cancelled) return;
        // `virtual_` ids are defaults that were never saved: save creates the real record.
        setPersonalityId(p.id.startsWith('virtual_') ? undefined : p.id);
        setPersonality(personalityDraft(p));
      })
      .catch(() => undefined);
    return () => {
      guard.cancelled = true;
    };
  }, [profile.id]);

  const toggleTool = (id: string, on: boolean) =>
    setPatch(prev => ({
      ...prev,
      tools: on ? [...prev.tools.filter(t => t !== id), id] : prev.tools.filter(t => t !== id),
    }));

  const pickFolder = async (apply: (dir: string) => void) => {
    try {
      const dir = await window.aiMansion.permissions.pickFolder();
      if (dir) apply(dir);
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao abrir pasta', 'error');
    }
  };

  const createRole = async () => {
    if (!newRoleName.trim()) return;
    try {
      const role = await window.aiMansion.org.saveRole({
        name: newRoleName.trim(),
        roleCategory: newRoleCategory,
        canReviewDeliverables: newRoleCategory === 'reviewer' || newRoleCategory === 'supervisor',
      });
      setPatch(prev => ({ ...prev, roleId: role.id }));
      setNewRoleName('');
      await onSaved();
      onNotification(`Cargo "${role.name}" criado.`, 'success');
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao criar cargo', 'error');
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const common = new Set(COMMON_TOOLS.map(t => t.id));
      const tools = [...patch.tools.filter(t => common.has(t)), ...splitEntries(extraToolsText)];
      const input = buildAgentProfileInput(profile, {
        ...patch,
        tools,
        denyTools: splitEntries(denyToolsText),
        allowRead: splitLines(allowReadText),
        allowWrite: splitLines(allowWriteText),
        denyPaths: splitLines(denyPathsText),
      });
      await window.aiMansion.org.saveAgent(input);
      if (personality?.socialName.trim()) {
        await window.aiMansion.personalities.save({
          id: personalityId,
          agentProfileId: profile.id,
          characterId: profile.characterId,
          ...personality,
          socialName: personality.socialName.trim(),
        });
      }
      await onSaved();
      onNotification(`"${profile.name}" atualizado.`, 'success');
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao salvar o agente', 'error');
    } finally {
      setSaving(false);
    }
  };

  const setP = (p: Partial<PersonalityDraft>) =>
    setPersonality(prev => (prev ? { ...prev, ...p } : prev));

  return (
    <PanelCard
      title={profile.name}
      subtitle={`${profile.providerConfigId ?? profile.providerAdapterId}${
        profile.modelId ? ` · ${profile.modelId}` : ''
      } · ${state.providerHealthy ? 'provedor conectado' : `provedor: ${state.providerStatus}`}`}
      right={
        <Button variant="primary" disabled={saving} onClick={() => void save()}>
          {saving ? 'Salvando…' : 'Salvar'}
        </Button>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <FormField label="Cargo">
            <select
              className="mansion-select"
              value={patch.roleId}
              onChange={e => setPatch(prev => ({ ...prev, roleId: e.target.value }))}
            >
              <option value="">(Sem cargo)</option>
              {snapshot.roles.map(r => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.roleCategory ? ` — ${r.roleCategory}` : ''}
                </option>
              ))}
            </select>
          </FormField>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <input
              className="mansion-input"
              placeholder="Novo cargo (ex.: Revisor final)"
              value={newRoleName}
              onChange={e => setNewRoleName(e.target.value)}
              style={{ gridColumn: '1 / -1' }}
            />
            <select
              className="mansion-select"
              value={newRoleCategory}
              onChange={e => setNewRoleCategory(e.target.value as RoleCategory)}
              aria-label="Tipo do novo cargo"
            >
              {ROLE_CATEGORIES.map(c => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <Button size="sm" disabled={!newRoleName.trim()} onClick={() => void createRole()}>
              Criar cargo
            </Button>
          </div>

          <FormField label="Função (resumo)">
            <input
              className="mansion-input"
              value={patch.description}
              placeholder="Ex.: Implementa as features do projeto"
              onChange={e => setPatch(prev => ({ ...prev, description: e.target.value }))}
            />
          </FormField>
          <FormField label="Instruções da função (prompt do agente)">
            <textarea
              className="mansion-textarea"
              rows={4}
              value={patch.systemPrompt}
              onChange={e => setPatch(prev => ({ ...prev, systemPrompt: e.target.value }))}
            />
          </FormField>

          <div className="mansion-provider-group__section">Personalidade</div>
          {!personality ? (
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Carregando…</span>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <FormField label="Nome social">
                  <input
                    className="mansion-input"
                    value={personality.socialName}
                    onChange={e => setP({ socialName: e.target.value })}
                  />
                </FormField>
                <FormField label="Como chama o Master">
                  <input
                    className="mansion-input"
                    value={personality.formOfAddress}
                    onChange={e => setP({ formOfAddress: e.target.value })}
                  />
                </FormField>
                <FormField label="Tom">
                  <input
                    className="mansion-input"
                    value={personality.tone}
                    onChange={e => setP({ tone: e.target.value })}
                  />
                </FormField>
                <FormField label="Formalidade">
                  <select
                    className="mansion-select"
                    value={personality.formality}
                    onChange={e => setP({ formality: e.target.value as PersonalityFormality })}
                  >
                    <option value="casual">Casual</option>
                    <option value="balanced">Equilibrada</option>
                    <option value="formal">Formal</option>
                    <option value="noble">Nobre</option>
                  </select>
                </FormField>
              </div>
              <FormField label="Humor">
                <input
                  className="mansion-input"
                  value={personality.humor}
                  onChange={e => setP({ humor: e.target.value })}
                />
              </FormField>
              <FormField label="Instruções de conversa">
                <textarea
                  className="mansion-textarea"
                  rows={2}
                  value={personality.conversationInstructions}
                  onChange={e => setP({ conversationInstructions: e.target.value })}
                />
              </FormField>
            </>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="mansion-provider-group__section">Ferramentas habilitadas</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {COMMON_TOOLS.map(tool => {
              const on = patch.tools.includes(tool.id);
              return (
                <label
                  key={tool.id}
                  className={`mansion-badge${on ? ' mansion-badge--gold' : ''}`}
                  style={{ cursor: 'pointer', padding: '4px 10px' }}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={e => toggleTool(tool.id, e.target.checked)}
                    style={{ margin: 0 }}
                  />
                  {tool.label}
                </label>
              );
            })}
          </div>
          <FormField label="Outras ferramentas (vírgula)">
            <input
              className="mansion-input"
              value={extraToolsText}
              onChange={e => setExtraToolsText(e.target.value)}
              placeholder="ex.: mcp:github, fetch_url"
            />
          </FormField>
          <FormField label="Ferramentas bloqueadas (vírgula)">
            <input
              className="mansion-input"
              value={denyToolsText}
              onChange={e => setDenyToolsText(e.target.value)}
            />
          </FormField>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Sem nenhuma marcada, o agente usa as ferramentas padrão do provedor.
          </span>

          <div className="mansion-provider-group__section">Diretórios liberados</div>
          <FormField label="Diretório de trabalho">
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="mansion-input"
                value={patch.workingDirectory}
                onChange={e => setPatch(prev => ({ ...prev, workingDirectory: e.target.value }))}
                placeholder="(padrão da mansão)"
              />
              <Button
                size="sm"
                onClick={() =>
                  void pickFolder(dir => setPatch(prev => ({ ...prev, workingDirectory: dir })))
                }
              >
                Escolher…
              </Button>
            </div>
          </FormField>
          <FormField label="Pode ler (uma pasta por linha)">
            <textarea
              className="mansion-textarea"
              rows={2}
              value={allowReadText}
              onChange={e => setAllowReadText(e.target.value)}
            />
          </FormField>
          <Button
            size="sm"
            onClick={() =>
              void pickFolder(dir => {
                setAllowReadText(prev => (prev.trim() ? `${prev.trim()}\n${dir}` : dir));
                setAllowWriteText(prev => (prev.trim() ? `${prev.trim()}\n${dir}` : dir));
              })
            }
          >
            + Liberar pasta (leitura e escrita)
          </Button>
          <FormField label="Pode escrever (uma pasta por linha)">
            <textarea
              className="mansion-textarea"
              rows={2}
              value={allowWriteText}
              onChange={e => setAllowWriteText(e.target.value)}
            />
          </FormField>
          <FormField label="Bloqueados (uma pasta por linha)">
            <textarea
              className="mansion-textarea"
              rows={2}
              value={denyPathsText}
              onChange={e => setDenyPathsText(e.target.value)}
            />
          </FormField>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            O PermissionManager continua bloqueando pastas fora das áreas permitidas pela política
            de segurança; aqui você só edita a lista do agente.
          </span>
        </div>
      </div>
    </PanelCard>
  );
};

interface AgentRosterProps {
  snapshot: OrganizationMonitoringSnapshot;
  selectedId: string;
  onSelect: (id: string) => void;
  onCreated: (id: string) => Promise<void>;
  onNotification: Notify;
}

export const AgentRoster: React.FC<AgentRosterProps> = ({
  snapshot,
  selectedId,
  onSelect,
  onCreated,
  onNotification,
}) => {
  const [creating, setCreating] = useState(false);
  const [accounts, setAccounts] = useState<ProviderConfigRecord[]>([]);
  const [name, setName] = useState('');
  const [accountId, setAccountId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!creating) return;
    void window.aiMansion.providers
      .list()
      .then(list => {
        setAccounts(list);
        setAccountId(prev => prev || (list[0]?.id ?? ''));
      })
      .catch(() => undefined);
  }, [creating]);

  const create = async () => {
    const account = accounts.find(a => a.id === accountId);
    if (!name.trim() || !account) {
      onNotification('Informe o nome e a conta do provedor.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const saved = await window.aiMansion.org.saveAgent({
        name: name.trim(),
        providerAdapterId: account.adapterId,
        providerConfigId: account.id,
      });
      setName('');
      setCreating(false);
      await onCreated(saved.id);
      onNotification(`Agente "${saved.name}" criado.`, 'success');
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao criar agente', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="mansion-sidepanel" aria-label="Agentes">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="mansion-sidepanel__title">Agentes</span>
        <Button size="sm" variant="primary" onClick={() => setCreating(v => !v)}>
          {creating ? 'Fechar' : '+ Novo agente'}
        </Button>
      </div>
      <span className="mansion-sidepanel__hint">
        Escolha uma IA para definir cargo, função, personalidade, ferramentas e pastas.
      </span>
      {creating && (
        <div className="mansion-agent-row">
          <input
            className="mansion-input"
            placeholder="Nome do agente (ex.: Revisor Claude)"
            value={name}
            onChange={e => setName(e.target.value)}
          />
          <select
            className="mansion-select"
            value={accountId}
            onChange={e => setAccountId(e.target.value)}
            aria-label="Conta do provedor"
          >
            {accounts.map(a => (
              <option key={a.id} value={a.id}>
                {a.name} — {a.providerKind}
                {a.enabled ? (a.healthy ? '' : ' (sem login)') : ' (desativada)'}
              </option>
            ))}
          </select>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void create()}>
            Criar agente
          </Button>
        </div>
      )}
      {snapshot.agentProfiles.length === 0 && !creating && (
        <EmptyState title="Nenhum agente" subtitle="Use + Novo agente para criar o primeiro." />
      )}
      {snapshot.agentProfiles.map(st => {
        const tone =
          st.effectiveAvailability === 'busy'
            ? 'busy'
            : st.effectiveAvailability === 'available' && st.providerHealthy
              ? 'idle'
              : st.effectiveAvailability === 'disabled'
                ? 'error'
                : 'offline';
        return (
          <button
            key={st.profile.id}
            type="button"
            className={`mansion-bot-row${
              st.profile.id === selectedId ? ' mansion-bot-row--active' : ''
            }`}
            onClick={() => onSelect(st.profile.id)}
          >
            <span className={`mansion-status-dot mansion-status-dot--${tone}`} />
            <span style={{ minWidth: 0, flex: 1 }}>
              <div className="mansion-bot-row__title">{st.profile.name}</div>
              <div className="mansion-bot-row__meta">
                {st.roleName ?? 'sem cargo'}
                {st.profile.modelId ? ` · ${st.profile.modelId}` : ''}
              </div>
            </span>
            {!st.profile.active && <Badge>inativo</Badge>}
          </button>
        );
      })}
    </aside>
  );
};
