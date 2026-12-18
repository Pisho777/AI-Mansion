import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AdapterId,
  AdapterPublicInfo,
  AgentAvailability,
  Character,
  OrganizationMonitoringSnapshot,
  OrganizationalAgentInput,
  OrganizationalAgentProfile,
  ProviderConfigRecord,
  ProviderModelDescriptor,
} from '@shared/types';
import type { OfficePresenceSnapshot } from '../../vite-env';
import { badgeStyle, orgPanelStyles, splitCommaList, splitLineList } from './OrgSharedStyles';
import { buildWorkstationOptions, isCeoOrSupervisorRole } from './office-space-model';

interface AgentProfilesTabProps {
  snapshot: OrganizationMonitoringSnapshot;
  adapters: AdapterPublicInfo[];
  characters: Character[];
  onRefresh: () => Promise<void>;
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

const KNOWN_ADAPTERS: AdapterId[] = ['hermes', 'codex', 'lmstudio', 'ollama', 'mock'];

export const AgentProfilesTab: React.FC<AgentProfilesTabProps> = ({
  snapshot,
  adapters,
  characters,
  onRefresh,
  onNotification,
}) => {
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [roleId, setRoleId] = useState('');
  const [providerAdapterId, setProviderAdapterId] = useState<AdapterId>('hermes');
  // ADR-012: an agent runs on an account (provider + credentials); the adapter is derived from it.
  const [providerConfigId, setProviderConfigId] = useState('');
  const [accounts, setAccounts] = useState<ProviderConfigRecord[]>([]);
  const [accountModels, setAccountModels] = useState<ProviderModelDescriptor[]>([]);
  const [externalAgentId, setExternalAgentId] = useState('');
  const [modelId, setModelId] = useState('');
  const [supervisorProfileId, setSupervisorProfileId] = useState('');
  const [characterId, setCharacterId] = useState('');
  const [workstationId, setWorkstationId] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [toolsText, setToolsText] = useState('');
  const [allowedRootsText, setAllowedRootsText] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [availability, setAvailability] = useState<AgentAvailability>('available');
  const [isolateSession, setIsolateSession] = useState(true);
  const [memoryScope, setMemoryScope] = useState<'isolated' | 'project_only'>('isolated');
  const [maxConcurrentTasks, setMaxConcurrentTasks] = useState('1');
  const [timeoutMs, setTimeoutMs] = useState('120000');
  const [maxRetries, setMaxRetries] = useState('2');
  const [saving, setSaving] = useState(false);
  const [officePresence, setOfficePresence] = useState<OfficePresenceSnapshot | null>(null);
  const [assigningProfileId, setAssigningProfileId] = useState<string | null>(null);

  const adapterChoices = Array.from(new Set([...KNOWN_ADAPTERS, ...adapters.map(a => a.id)]));

  const refreshOfficePresence = useCallback(async () => {
    try {
      const pres = await window.aiMansion.org.getOfficePresence();
      setOfficePresence(pres);
    } catch {
      // Optional when running in older mocks; canonical workstation list remains available.
    }
  }, []);

  useEffect(() => {
    const guard = { cancelled: false };
    void (async () => {
      try {
        const [list, models, pres] = await Promise.all([
          window.aiMansion.providers.list(),
          window.aiMansion.providers.listModels(),
          window.aiMansion.org.getOfficePresence().catch(() => null),
        ]);
        if (!guard.cancelled) {
          setAccounts(list);
          setAccountModels(models);
          if (pres) setOfficePresence(pres);
        }
      } catch {
        // Accounts are optional for legacy adapter-based agents; the form still works.
      }
    })();
    return () => {
      guard.cancelled = true;
    };
    // Re-read accounts when the agent list changes, not on every snapshot object (the drawer
    // builds a fallback snapshot on each render, which would refetch in a loop).
  }, [snapshot.agentProfiles.length]);

  const formWorkstationOptions = useMemo(
    () =>
      buildWorkstationOptions({
        capacities: officePresence?.officeCapacities,
        roster: officePresence?.officeRoster,
        profiles: snapshot.agentProfiles,
        editingProfileId: editingId,
      }),
    [officePresence, snapshot.agentProfiles, editingId]
  );

  const selectedFormRole = useMemo(
    () => snapshot.roles.find(r => r.id === roleId) ?? null,
    [snapshot.roles, roleId]
  );
  const editingRosterEntry = useMemo(
    () => officePresence?.officeRoster.find(r => r.profileId === editingId) ?? null,
    [officePresence, editingId]
  );
  const formIsCeoOrSupervisor = isCeoOrSupervisorRole(selectedFormRole, editingRosterEntry);

  const selectedAccount = accounts.find(a => a.id === providerConfigId);
  const modelsForAccount = accountModels.filter(m => m.providerConfigId === providerConfigId);
  const accountLabel = (a: ProviderConfigRecord) =>
    `${a.name}${a.accountLabel ? ` · ${a.accountLabel}` : ''} — ${a.providerKind}${
      a.enabled ? '' : ' (desativada)'
    }`;

  const resetForm = () => {
    setEditingId(undefined);
    setName('');
    setDescription('');
    setDepartmentId('');
    setRoleId('');
    setProviderAdapterId('hermes');
    setProviderConfigId('');
    setExternalAgentId('');
    setModelId('');
    setSupervisorProfileId('');
    setCharacterId('');
    setWorkstationId('');
    setSkillsText('');
    setToolsText('');
    setAllowedRootsText('');
    setSystemPrompt('');
    setAvailability('available');
    setIsolateSession(true);
    setMemoryScope('isolated');
    setMaxConcurrentTasks('1');
    setTimeoutMs('120000');
    setMaxRetries('2');
  };

  const loadForEdit = (profile: OrganizationalAgentProfile) => {
    setEditingId(profile.id);
    setName(profile.name);
    setDescription(profile.description);
    setDepartmentId(profile.departmentId ?? '');
    setRoleId(profile.roleId ?? '');
    setProviderAdapterId(profile.providerAdapterId);
    setProviderConfigId(profile.providerConfigId ?? '');
    setExternalAgentId(profile.externalAgentId ?? '');
    setModelId(profile.modelId ?? '');
    setSupervisorProfileId(profile.supervisorProfileId ?? '');
    setCharacterId(profile.characterId ?? '');
    setWorkstationId(profile.workstationId ?? '');
    setSkillsText(profile.skills.join(', '));
    setToolsText(profile.tools.join(', '));
    setAllowedRootsText((profile.permissions.allowRead ?? []).join('\n'));
    setSystemPrompt(profile.systemPrompt);
    setAvailability(profile.availability);
    setIsolateSession(profile.sessionConfig.isolateSession);
    setMemoryScope(profile.sessionConfig.memoryScope);
    setMaxConcurrentTasks(String(profile.executionLimits.maxConcurrentTasks));
    setTimeoutMs(String(profile.executionLimits.timeoutMs));
    setMaxRetries(String(profile.executionLimits.maxRetries));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onNotification('Informe o nome do perfil organizacional do agente.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const roots = splitLineList(allowedRootsText);
      const payload: OrganizationalAgentInput = {
        id: editingId,
        name: name.trim(),
        description: description.trim(),
        departmentId: departmentId || undefined,
        roleId: roleId || undefined,
        providerAdapterId: selectedAccount ? selectedAccount.adapterId : providerAdapterId,
        providerConfigId: selectedAccount ? selectedAccount.id : undefined,
        externalAgentId: externalAgentId.trim() || undefined,
        modelId: modelId.trim() || undefined,
        supervisorProfileId: supervisorProfileId || undefined,
        characterId: characterId || undefined,
        workstationId: workstationId.trim() || undefined,
        skills: splitCommaList(skillsText),
        tools: splitCommaList(toolsText),
        permissions: roots.length > 0 ? { allowRead: roots, allowWrite: roots } : {},
        systemPrompt,
        availability,
        sessionConfig: { isolateSession, memoryScope },
        executionLimits: {
          maxConcurrentTasks: Math.max(1, Number.parseInt(maxConcurrentTasks, 10) || 1),
          timeoutMs: Math.max(1000, Number.parseInt(timeoutMs, 10) || 120_000),
          maxRetries: Math.max(0, Number.parseInt(maxRetries, 10) || 2),
        },
        active: true,
      };
      const saved = await window.aiMansion.org.saveAgent(payload);
      if (workstationId.trim()) {
        await window.aiMansion.org.assignWorkstation(saved.id, workstationId.trim());
      } else if (editingId) {
        await window.aiMansion.org.assignWorkstation(saved.id, null);
      }
      await Promise.all([onRefresh(), refreshOfficePresence()]);
      onNotification(editingId ? 'Agente atualizado.' : 'Agente cadastrado.', 'success');
      resetForm();
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao salvar agente', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAssignWorkstation = async (profileId: string, nextWorkstationId: string) => {
    setAssigningProfileId(profileId);
    try {
      const normalized = nextWorkstationId.trim() || null;
      const updated = await window.aiMansion.org.assignWorkstation(profileId, normalized);
      if (editingId === profileId) {
        setWorkstationId(updated.workstationId ?? '');
      }
      await Promise.all([onRefresh(), refreshOfficePresence()]);
      onNotification(
        normalized
          ? `Estação "${normalized}" atribuída a "${updated.name}".`
          : `Atribuição automática por cargo ativada para "${updated.name}".`,
        'success'
      );
    } catch (error) {
      onNotification(
        error instanceof Error ? error.message : 'Erro ao atribuir estação de trabalho',
        'error'
      );
    } finally {
      setAssigningProfileId(null);
    }
  };

  const handleAvailabilityChange = async (id: string, next: AgentAvailability) => {
    try {
      await window.aiMansion.org.setAgentAvailability(id, next);
      await onRefresh();
    } catch (error) {
      onNotification(
        error instanceof Error ? error.message : 'Erro ao alterar disponibilidade',
        'error'
      );
    }
  };

  const handleDelete = async (profile: OrganizationalAgentProfile) => {
    try {
      const ok = await window.aiMansion.org.deleteAgent(profile.id);
      if (ok) {
        await onRefresh();
        onNotification(`Agente "${profile.name}" excluído.`, 'success');
        if (editingId === profile.id) resetForm();
      }
    } catch (error) {
      onNotification(
        error instanceof Error
          ? error.message
          : 'Agente possui histórico; desative-o em vez de excluir.',
        'warning'
      );
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div
        style={{
          ...orgPanelStyles.card,
          background: 'var(--color-accent-soft)',
          borderColor: 'var(--color-accent-muted)',
          fontSize: 12,
          color: 'var(--color-accent-hover)',
        }}
      >
        Cada <strong>Agente</strong> roda em uma <strong>conta</strong> de provedor (cadastrada em
        Provedores de IA) com o modelo, o prompt e as permissões dele. O personagem visual é
        opcional: vários agentes podem usar a mesma conta com modelos e papéis diferentes, cada um
        com sessão isolada.
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr', gap: 12 }}>
        <form onSubmit={e => void handleSave(e)} style={orgPanelStyles.card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
              {editingId ? 'Editar Perfil Organizacional' : 'Novo Agente Organizacional'}
            </strong>
            {editingId && (
              <button type="button" onClick={resetForm} style={orgPanelStyles.secondaryButton}>
                Cancelar
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={orgPanelStyles.label}>Nome *</label>
                <input
                  style={orgPanelStyles.input}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="Ex.: Helena Roteirista"
                />
              </div>
              <div>
                <label style={orgPanelStyles.label}>Conta do provedor *</label>
                <select
                  style={orgPanelStyles.input}
                  value={providerConfigId}
                  onChange={e => {
                    setProviderConfigId(e.target.value);
                    setModelId('');
                  }}
                >
                  <option value="">(Sem conta: adaptador direto, legado)</option>
                  {accounts.map(a => (
                    <option key={a.id} value={a.id}>
                      {accountLabel(a)}
                    </option>
                  ))}
                </select>
                {!providerConfigId && (
                  <select
                    style={{ ...orgPanelStyles.input, marginTop: 4 }}
                    value={providerAdapterId}
                    onChange={e => setProviderAdapterId(e.target.value)}
                  >
                    {adapterChoices.map(id => {
                      const info = adapters.find(a => a.id === id);
                      return (
                        <option key={id} value={id}>
                          {id} {info ? `(${info.healthy ? 'online' : info.status})` : ''}
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={orgPanelStyles.label}>Departamento</label>
                <select
                  style={orgPanelStyles.input}
                  value={departmentId}
                  onChange={e => setDepartmentId(e.target.value)}
                >
                  <option value="">(Nenhum)</option>
                  {snapshot.departments.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={orgPanelStyles.label}>Cargo</label>
                <select
                  style={orgPanelStyles.input}
                  value={roleId}
                  onChange={e => setRoleId(e.target.value)}
                >
                  <option value="">(Nenhum)</option>
                  {snapshot.roles.map(r => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={orgPanelStyles.label}>Supervisor Organizacional</label>
                <select
                  style={orgPanelStyles.input}
                  value={supervisorProfileId}
                  onChange={e => setSupervisorProfileId(e.target.value)}
                >
                  <option value="">(Hermes / Master)</option>
                  {snapshot.agentProfiles
                    .filter(ap => ap.profile.id !== editingId)
                    .map(ap => (
                      <option key={ap.profile.id} value={ap.profile.id}>
                        {ap.profile.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label style={orgPanelStyles.label}>Modelo (override opcional)</label>
                <input
                  style={orgPanelStyles.input}
                  value={modelId}
                  onChange={e => setModelId(e.target.value)}
                  list="agent-account-models"
                  placeholder={
                    selectedAccount?.defaultModel
                      ? `Padrão da conta: ${selectedAccount.defaultModel}`
                      : 'Padrão do provedor'
                  }
                />
                <datalist id="agent-account-models">
                  {modelsForAccount.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </datalist>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={orgPanelStyles.label}>Personagem Visual (opcional)</label>
                <select
                  style={orgPanelStyles.input}
                  value={characterId}
                  onChange={e => setCharacterId(e.target.value)}
                >
                  <option value="">(Sem vínculo visual)</option>
                  {characters.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.workstation})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <label style={{ ...orgPanelStyles.label, marginBottom: 0 }}>
                    Cadeira / Estação de Trabalho
                  </label>
                  {formIsCeoOrSupervisor && (
                    <span style={badgeStyle('warning')}>CEO / Supervisor</span>
                  )}
                </div>
                <select
                  aria-label="Cadeira / Estação de Trabalho"
                  style={orgPanelStyles.input}
                  value={workstationId}
                  onChange={e => setWorkstationId(e.target.value)}
                >
                  <option value="">Atribuição automática por cargo</option>
                  {formWorkstationOptions.map(ws => (
                    <option key={ws.id} value={ws.id}>
                      {ws.optionText}
                    </option>
                  ))}
                  {workstationId &&
                    !formWorkstationOptions.some(ws => ws.id === workstationId) && (
                      <option value={workstationId}>{workstationId} (atual)</option>
                    )}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={orgPanelStyles.label}>Skills (vírgula)</label>
                <input
                  style={orgPanelStyles.input}
                  value={skillsText}
                  onChange={e => setSkillsText(e.target.value)}
                />
              </div>
              <div>
                <label style={orgPanelStyles.label}>Ferramentas (vírgula)</label>
                <input
                  style={orgPanelStyles.input}
                  value={toolsText}
                  onChange={e => setToolsText(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label style={orgPanelStyles.label}>Diretórios permitidos (interseção, linhas)</label>
              <textarea
                style={orgPanelStyles.textarea}
                rows={2}
                value={allowedRootsText}
                onChange={e => setAllowedRootsText(e.target.value)}
              />
            </div>

            <div>
              <label style={orgPanelStyles.label}>System Prompt do Agente</label>
              <textarea
                style={orgPanelStyles.textarea}
                rows={3}
                value={systemPrompt}
                onChange={e => setSystemPrompt(e.target.value)}
                placeholder="Instruções específicas deste perfil de agente"
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              <div>
                <label style={orgPanelStyles.label}>Disponibilidade</label>
                <select
                  style={orgPanelStyles.input}
                  value={availability}
                  onChange={e => setAvailability(e.target.value as AgentAvailability)}
                >
                  <option value="available">available</option>
                  <option value="busy">busy</option>
                  <option value="offline">offline</option>
                  <option value="disabled">disabled</option>
                </select>
              </div>
              <div>
                <label style={orgPanelStyles.label}>Escopo Memória</label>
                <select
                  style={orgPanelStyles.input}
                  value={memoryScope}
                  onChange={e => setMemoryScope(e.target.value as 'isolated' | 'project_only')}
                >
                  <option value="isolated">isolated</option>
                  <option value="project_only">project_only</option>
                </select>
              </div>
              <div>
                <label style={orgPanelStyles.label}>Concorrência</label>
                <input
                  type="number"
                  min={1}
                  style={orgPanelStyles.input}
                  value={maxConcurrentTasks}
                  onChange={e => setMaxConcurrentTasks(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              <div>
                <label style={orgPanelStyles.label}>Timeout (ms)</label>
                <input
                  type="number"
                  min={1000}
                  style={orgPanelStyles.input}
                  value={timeoutMs}
                  onChange={e => setTimeoutMs(e.target.value)}
                />
              </div>
              <div>
                <label style={orgPanelStyles.label}>Máx. Retries</label>
                <input
                  type="number"
                  min={0}
                  style={orgPanelStyles.input}
                  value={maxRetries}
                  onChange={e => setMaxRetries(e.target.value)}
                />
              </div>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  color: 'var(--color-text-secondary)',
                  paddingTop: 18,
                }}
              >
                <input
                  type="checkbox"
                  checked={isolateSession}
                  onChange={e => setIsolateSession(e.target.checked)}
                />
                Sessão isolada
              </label>
            </div>

            <button type="submit" disabled={saving} style={orgPanelStyles.primaryButton}>
              {saving ? 'Salvando...' : editingId ? 'Atualizar Perfil' : 'Cadastrar Agente'}
            </button>
          </div>
        </form>

        <div style={{ ...orgPanelStyles.card, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
            Perfis Organizacionais ({snapshot.agentProfiles.length})
          </strong>
          {snapshot.agentProfiles.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--color-text-muted)', padding: 12 }}>
              Nenhum perfil cadastrado ainda.
            </div>
          ) : (
            snapshot.agentProfiles.map(state => {
              const p = state.profile;
              const tone =
                state.effectiveAvailability === 'available'
                  ? 'success'
                  : state.effectiveAvailability === 'busy'
                    ? 'info'
                    : state.effectiveAvailability === 'offline'
                      ? 'warning'
                      : 'danger';
              const supName = snapshot.agentProfiles.find(
                a => a.profile.id === p.supervisorProfileId
              )?.profile.name;
              const roleObj = snapshot.roles.find(r => r.id === p.roleId) ?? null;
              const rosterEntry =
                officePresence?.officeRoster.find(r => r.profileId === p.id) ?? null;
              const isCeoRole = isCeoOrSupervisorRole(roleObj, rosterEntry);
              const cardWsOptions = buildWorkstationOptions({
                capacities: officePresence?.officeCapacities,
                roster: officePresence?.officeRoster,
                profiles: snapshot.agentProfiles,
                editingProfileId: p.id,
              });

              return (
                <div
                  key={p.id}
                  style={{
                    background: 'var(--color-surface-secondary)',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 8,
                    padding: 10,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                    >
                      <strong style={{ color: 'var(--color-text-primary)', fontSize: 13 }}>{p.name}</strong>
                      <span style={badgeStyle(tone)}>{state.effectiveAvailability}</span>
                      {isCeoRole && <span style={badgeStyle('warning')}>CEO / Supervisor</span>}
                      <span style={badgeStyle('neutral')}>
                        {(() => {
                          const acct = accounts.find(a => a.id === p.providerConfigId);
                          return acct ? `${acct.name} · ${acct.providerKind}` : p.providerAdapterId;
                        })()}{' '}
                        ({state.providerHealthy ? 'saudável' : state.providerStatus})
                        {p.modelId ? ` · ${p.modelId}` : ''}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <select
                        style={{ ...orgPanelStyles.input, width: 'auto', padding: '3px 6px' }}
                        value={p.availability}
                        onChange={e =>
                          void handleAvailabilityChange(p.id, e.target.value as AgentAvailability)
                        }
                      >
                        <option value="available">available</option>
                        <option value="busy">busy</option>
                        <option value="offline">offline</option>
                        <option value="disabled">disabled</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => loadForEdit(p)}
                        style={orgPanelStyles.secondaryButton}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        title="Novo agente com a mesma conta e configuração"
                        onClick={() => {
                          loadForEdit(p);
                          setEditingId(undefined);
                          setName(`${p.name} (cópia)`);
                          setCharacterId('');
                        }}
                        style={orgPanelStyles.secondaryButton}
                      >
                        Duplicar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(p)}
                        style={orgPanelStyles.dangerButton}
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 6 }}>
                    Cargo: {state.roleName ?? '—'} · Depto: {state.departmentName ?? '—'} ·
                    Supervisor: {supName ?? 'Hermes/Master'} · Carga: {state.activeTaskCount}/
                    {p.executionLimits.maxConcurrentTasks}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      marginTop: 6,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>
                      Cadeira / Estação:
                    </span>
                    <select
                      aria-label={`Estação de ${p.name}`}
                      style={{
                        ...orgPanelStyles.input,
                        width: 'auto',
                        minWidth: 240,
                        maxWidth: '100%',
                        padding: '3px 6px',
                      }}
                      value={p.workstationId ?? ''}
                      disabled={assigningProfileId === p.id}
                      onChange={e => void handleAssignWorkstation(p.id, e.target.value)}
                    >
                      <option value="">Atribuição automática por cargo</option>
                      {cardWsOptions.map(ws => (
                        <option key={ws.id} value={ws.id}>
                          {ws.optionText}
                        </option>
                      ))}
                      {p.workstationId &&
                        !cardWsOptions.some(ws => ws.id === p.workstationId) && (
                          <option value={p.workstationId}>{p.workstationId} (atual)</option>
                        )}
                    </select>
                  </div>
                  {p.characterId && (
                    <div style={{ fontSize: 11, color: 'var(--color-accent-hover)', marginTop: 2 }}>
                      Personagem visual vinculado: {p.characterId}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
