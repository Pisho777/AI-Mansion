import React, { useState } from 'react';
import type {
  AgentCapabilityKey,
  OrganizationMonitoringSnapshot,
  OrganizationalRole,
  OrganizationalRoleInput,
  RoleCategory,
} from '@shared/types';
import { badgeStyle, orgPanelStyles, splitCommaList, splitLineList } from './OrgSharedStyles';

const ALL_CAPABILITY_KEYS: Array<{ key: AgentCapabilityKey; label: string }> = [
  { key: 'streaming', label: 'Streaming' },
  { key: 'tools', label: 'Tools' },
  { key: 'approvals', label: 'Aprovações' },
  { key: 'fileOperations', label: 'Arquivos' },
  { key: 'webSearch', label: 'Pesquisa Web' },
  { key: 'subagents', label: 'Subagentes' },
  { key: 'reasoning', label: 'Raciocínio' },
  { key: 'sessionPersistence', label: 'Sessões' },
  { key: 'cancellation', label: 'Cancelamento' },
];

interface RolesTabProps {
  snapshot: OrganizationMonitoringSnapshot;
  onRefresh: () => Promise<void>;
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const RolesTab: React.FC<RolesTabProps> = ({ snapshot, onRefresh, onNotification }) => {
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [superiorRoleId, setSuperiorRoleId] = useState('');
  const [roleCategory, setRoleCategory] = useState<RoleCategory>('executor');
  const [isSupervisorRole, setIsSupervisorRole] = useState(false);
  const [canReceiveTasks, setCanReceiveTasks] = useState(true);
  const [canReviewDeliverables, setCanReviewDeliverables] = useState(false);
  const [requiredCapabilities, setRequiredCapabilities] = useState<AgentCapabilityKey[]>([]);
  const [responsibilitiesText, setResponsibilitiesText] = useState('');
  const [requiredSkillsText, setRequiredSkillsText] = useState('');
  const [recommendedSkillsText, setRecommendedSkillsText] = useState('');
  const [allowedToolsText, setAllowedToolsText] = useState('');
  const [expectedInputFormat, setExpectedInputFormat] = useState('');
  const [expectedOutputFormat, setExpectedOutputFormat] = useState('');
  const [completionText, setCompletionText] = useState('');
  const [qualityText, setQualityText] = useState('');
  const [systemInstructions, setSystemInstructions] = useState('');
  const [maxConcurrentTasks, setMaxConcurrentTasks] = useState('1');
  const [defaultTimeoutMs, setDefaultTimeoutMs] = useState('120000');
  const [maxRevisions, setMaxRevisions] = useState('2');
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setEditingId(undefined);
    setName('');
    setDescription('');
    setDepartmentId('');
    setSuperiorRoleId('');
    setRoleCategory('executor');
    setIsSupervisorRole(false);
    setCanReceiveTasks(true);
    setCanReviewDeliverables(false);
    setRequiredCapabilities([]);
    setResponsibilitiesText('');
    setRequiredSkillsText('');
    setRecommendedSkillsText('');
    setAllowedToolsText('');
    setExpectedInputFormat('');
    setExpectedOutputFormat('');
    setCompletionText('');
    setQualityText('');
    setSystemInstructions('');
    setMaxConcurrentTasks('1');
    setDefaultTimeoutMs('120000');
    setMaxRevisions('2');
  };

  const loadForEdit = (role: OrganizationalRole) => {
    setEditingId(role.id);
    setName(role.name);
    setDescription(role.description);
    setDepartmentId(role.departmentId ?? '');
    setSuperiorRoleId(role.superiorRoleId ?? '');
    setRoleCategory(role.roleCategory ?? (role.isSupervisorRole ? 'supervisor' : 'executor'));
    setIsSupervisorRole(Boolean(role.isSupervisorRole));
    setCanReceiveTasks(role.canReceiveTasks ?? true);
    setCanReviewDeliverables(role.canReviewDeliverables ?? Boolean(role.isSupervisorRole));
    setRequiredCapabilities(role.requiredCapabilities ?? []);
    setResponsibilitiesText(role.responsibilities.join('\n'));
    setRequiredSkillsText(role.requiredSkills.join(', '));
    setRecommendedSkillsText(role.recommendedSkills.join(', '));
    setAllowedToolsText(role.allowedTools.join(', '));
    setExpectedInputFormat(role.expectedInputFormat ?? '');
    setExpectedOutputFormat(role.expectedOutputFormat ?? '');
    setCompletionText(role.completionCriteria.join('\n'));
    setQualityText(role.qualityCriteria.join('\n'));
    setSystemInstructions(role.systemInstructions);
    setMaxConcurrentTasks(String(role.executionLimits.maxConcurrentTasks));
    setDefaultTimeoutMs(String(role.executionLimits.defaultTimeoutMs));
    setMaxRevisions(String(role.executionLimits.maxRevisions));
  };

  const toggleRequiredCap = (cap: AgentCapabilityKey) => {
    setRequiredCapabilities(prev =>
      prev.includes(cap) ? prev.filter(c => c !== cap) : [...prev, cap]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onNotification('Informe o nome do cargo.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const payload: OrganizationalRoleInput = {
        id: editingId,
        name: name.trim(),
        description: description.trim(),
        roleCategory,
        departmentId: departmentId || undefined,
        superiorRoleId: superiorRoleId || undefined,
        isSupervisorRole: isSupervisorRole || roleCategory === 'supervisor',
        canReceiveTasks,
        canReviewDeliverables:
          canReviewDeliverables || roleCategory === 'reviewer' || roleCategory === 'supervisor',
        requiredCapabilities,
        responsibilities: splitLineList(responsibilitiesText),
        requiredSkills: splitCommaList(requiredSkillsText),
        recommendedSkills: splitCommaList(recommendedSkillsText),
        allowedTools: splitCommaList(allowedToolsText),
        expectedInputFormat: expectedInputFormat.trim() || undefined,
        expectedOutputFormat: expectedOutputFormat.trim() || undefined,
        completionCriteria: splitLineList(completionText),
        qualityCriteria: splitLineList(qualityText),
        systemInstructions,
        executionLimits: {
          maxConcurrentTasks: Math.max(1, Number.parseInt(maxConcurrentTasks, 10) || 1),
          defaultTimeoutMs: Math.max(1000, Number.parseInt(defaultTimeoutMs, 10) || 120_000),
          maxRevisions: Math.max(0, Number.parseInt(maxRevisions, 10) || 2),
        },
        active: true,
      };
      await window.aiMansion.org.saveRole(payload);
      await onRefresh();
      onNotification(editingId ? 'Cargo atualizado.' : 'Cargo criado.', 'success');
      resetForm();
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao salvar cargo', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleClone = async (role: OrganizationalRole) => {
    try {
      const cloned = await window.aiMansion.org.cloneRole(role.id);
      await onRefresh();
      onNotification(`Cargo "${cloned.name}" clonado.`, 'success');
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao clonar cargo', 'error');
    }
  };

  const handleToggleActive = async (role: OrganizationalRole) => {
    try {
      await window.aiMansion.org.setRoleActive(role.id, !role.active);
      await onRefresh();
      onNotification(`Cargo "${role.name}" ${role.active ? 'desativado' : 'ativado'}.`, 'info');
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao alterar estado', 'error');
    }
  };

  const handleDelete = async (role: OrganizationalRole) => {
    try {
      const ok = await window.aiMansion.org.deleteRole(role.id);
      if (ok) {
        await onRefresh();
        onNotification(`Cargo "${role.name}" excluído.`, 'success');
        if (editingId === role.id) resetForm();
      }
    } catch (error) {
      onNotification(
        error instanceof Error ? error.message : 'Cargo em uso por agentes ou workflows.',
        'warning'
      );
    }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: 12 }}>
      <form onSubmit={e => void handleSave(e)} style={orgPanelStyles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
          <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
            {editingId ? 'Editar Cargo' : 'Novo Cargo'}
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
              <label style={orgPanelStyles.label}>Nome do Cargo *</label>
              <input
                style={orgPanelStyles.input}
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Ex.: Roteirista, Revisor, Supervisor"
              />
            </div>
            <div>
              <label style={orgPanelStyles.label}>Departamento</label>
              <select
                style={orgPanelStyles.input}
                value={departmentId}
                onChange={e => setDepartmentId(e.target.value)}
              >
                <option value="">(Global / Todos)</option>
                {snapshot.departments.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label style={orgPanelStyles.label}>Descrição</label>
            <input
              style={orgPanelStyles.input}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Função estrutural na organização"
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <label style={orgPanelStyles.label}>Categoria do Cargo</label>
              <select
                style={orgPanelStyles.input}
                value={roleCategory}
                onChange={e => setRoleCategory(e.target.value as RoleCategory)}
              >
                <option value="executor">Executor</option>
                <option value="reviewer">Revisor / QA</option>
                <option value="supervisor">Supervisor</option>
                <option value="hybrid">Híbrido</option>
              </select>
            </div>
            <div>
              <label style={orgPanelStyles.label}>Cargo Superior</label>
              <select
                style={orgPanelStyles.input}
                value={superiorRoleId}
                onChange={e => setSuperiorRoleId(e.target.value)}
              >
                <option value="">(Nenhum / Topo)</option>
                {snapshot.roles
                  .filter(r => r.id !== editingId)
                  .map(r => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div
            style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12, color: 'var(--color-text-secondary)' }}
          >
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={canReceiveTasks}
                onChange={e => setCanReceiveTasks(e.target.checked)}
              />
              Recebe tarefas
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={canReviewDeliverables}
                onChange={e => setCanReviewDeliverables(e.target.checked)}
              />
              Revisa entregas
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={isSupervisorRole}
                onChange={e => setIsSupervisorRole(e.target.checked)}
              />
              Cargo Supervisor
            </label>
          </div>

          <div>
            <label style={orgPanelStyles.label}>Capacidades mínimas do adaptador</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
              {ALL_CAPABILITY_KEYS.map(cap => (
                <label
                  key={cap.key}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={requiredCapabilities.includes(cap.key)}
                    onChange={() => toggleRequiredCap(cap.key)}
                  />
                  {cap.label}
                </label>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <div>
              <label style={orgPanelStyles.label}>Skills obrigatórias</label>
              <input
                style={orgPanelStyles.input}
                value={requiredSkillsText}
                onChange={e => setRequiredSkillsText(e.target.value)}
                placeholder="redacao, sintese"
              />
            </div>
            <div>
              <label style={orgPanelStyles.label}>Skills recomendadas</label>
              <input
                style={orgPanelStyles.input}
                value={recommendedSkillsText}
                onChange={e => setRecommendedSkillsText(e.target.value)}
                placeholder="typescript, vitest"
              />
            </div>
            <div>
              <label style={orgPanelStyles.label}>Ferramentas permitidas</label>
              <input
                style={orgPanelStyles.input}
                value={allowedToolsText}
                onChange={e => setAllowedToolsText(e.target.value)}
                placeholder="read_file, write_file"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <label style={orgPanelStyles.label}>Formato esperado de entrada</label>
              <input
                style={orgPanelStyles.input}
                value={expectedInputFormat}
                onChange={e => setExpectedInputFormat(e.target.value)}
                placeholder="Ex.: Especificação técnica + links"
              />
            </div>
            <div>
              <label style={orgPanelStyles.label}>Formato esperado de saída</label>
              <input
                style={orgPanelStyles.input}
                value={expectedOutputFormat}
                onChange={e => setExpectedOutputFormat(e.target.value)}
                placeholder="Ex.: Markdown com fontes verificadas"
              />
            </div>
          </div>

          <div>
            <label style={orgPanelStyles.label}>Responsabilidades (1 por linha)</label>
            <textarea
              style={orgPanelStyles.textarea}
              rows={2}
              value={responsibilitiesText}
              onChange={e => setResponsibilitiesText(e.target.value)}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <label style={orgPanelStyles.label}>Critérios de conclusão (linhas)</label>
              <textarea
                style={orgPanelStyles.textarea}
                rows={2}
                value={completionText}
                onChange={e => setCompletionText(e.target.value)}
              />
            </div>
            <div>
              <label style={orgPanelStyles.label}>Critérios de qualidade (linhas)</label>
              <textarea
                style={orgPanelStyles.textarea}
                rows={2}
                value={qualityText}
                onChange={e => setQualityText(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label style={orgPanelStyles.label}>Prompt base do Cargo</label>
            <textarea
              style={orgPanelStyles.textarea}
              rows={3}
              value={systemInstructions}
              onChange={e => setSystemInstructions(e.target.value)}
              placeholder="Diretrizes permanentes para qualquer agente assumindo este cargo"
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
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
            <div>
              <label style={orgPanelStyles.label}>Timeout (ms)</label>
              <input
                type="number"
                min={1000}
                style={orgPanelStyles.input}
                value={defaultTimeoutMs}
                onChange={e => setDefaultTimeoutMs(e.target.value)}
              />
            </div>
            <div>
              <label style={orgPanelStyles.label}>Máx. Revisões</label>
              <input
                type="number"
                min={0}
                max={10}
                style={orgPanelStyles.input}
                value={maxRevisions}
                onChange={e => setMaxRevisions(e.target.value)}
              />
            </div>
          </div>

          <button type="submit" disabled={saving} style={orgPanelStyles.primaryButton}>
            {saving ? 'Salvando...' : editingId ? 'Salvar Cargo' : 'Criar Cargo'}
          </button>
        </div>
      </form>

      <div style={{ ...orgPanelStyles.card, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
          Cargos & Responsabilidades ({snapshot.roles.length})
        </strong>
        {snapshot.roles.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--color-text-muted)', padding: 12 }}>
            Nenhum cargo cadastrado.
          </div>
        ) : (
          snapshot.roles.map(role => {
            const deptName = snapshot.departments.find(d => d.id === role.departmentId)?.name;
            const supName = snapshot.roles.find(r => r.id === role.superiorRoleId)?.name;
            return (
              <div
                key={role.id}
                style={{
                  background: 'var(--color-surface-secondary)',
                  border: '1px solid var(--color-border-subtle)',
                  borderRadius: 8,
                  padding: 10,
                }}
              >
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ color: 'var(--color-text-primary)', fontSize: 13 }}>{role.name}</strong>
                    {role.isSupervisorRole && <span style={badgeStyle('info')}>Supervisor</span>}
                    {deptName && <span style={badgeStyle('neutral')}>{deptName}</span>}
                    <span style={badgeStyle(role.active ? 'success' : 'neutral')}>
                      {role.active ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => loadForEdit(role)}
                      style={orgPanelStyles.secondaryButton}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleClone(role)}
                      style={orgPanelStyles.secondaryButton}
                    >
                      Clonar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(role)}
                      style={orgPanelStyles.secondaryButton}
                    >
                      {role.active ? 'Desativar' : 'Ativar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(role)}
                      style={orgPanelStyles.dangerButton}
                    >
                      Excluir
                    </button>
                  </div>
                </div>
                {role.description && (
                  <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4 }}>
                    {role.description}
                  </div>
                )}
                <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 6 }}>
                  Categoria: {role.roleCategory ?? 'executor'} · Superior: {supName ?? '—'} ·
                  Limites: {role.executionLimits.maxConcurrentTasks}x,{' '}
                  {Math.round(role.executionLimits.defaultTimeoutMs / 1000)}s, máx.{' '}
                  {role.executionLimits.maxRevisions} revisões
                </div>
                {role.requiredCapabilities && role.requiredCapabilities.length > 0 && (
                  <div style={{ fontSize: 11, color: 'var(--color-status-warning)', marginTop: 3 }}>
                    Capacidades exigidas: {role.requiredCapabilities.join(', ')}
                  </div>
                )}
                {role.requiredSkills.length > 0 && (
                  <div style={{ fontSize: 11, color: 'var(--color-accent-hover)', marginTop: 3 }}>
                    Skills obrigatórias: {role.requiredSkills.join(', ')}
                  </div>
                )}
                {role.expectedOutputFormat && (
                  <div style={{ fontSize: 11, color: 'var(--color-status-success)', marginTop: 3 }}>
                    Saída esperada: {role.expectedOutputFormat}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
