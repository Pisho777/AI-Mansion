import React, { useState } from 'react';
import type {
  OrganizationMonitoringSnapshot,
  WorkflowDefinition,
  WorkflowFailurePolicy,
  WorkflowInput,
  WorkflowRoutingConditionType,
  WorkflowStepInput,
  WorkflowStepType,
  WorkflowVersion,
} from '@shared/types';
import {
  badgeStyle,
  formatTimestamp,
  orgPanelStyles,
  splitCommaList,
  splitLineList,
} from './OrgSharedStyles';

interface WorkflowsTabProps {
  snapshot: OrganizationMonitoringSnapshot;
  onRefresh: () => Promise<void>;
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

interface StepDraft {
  key: string;
  name: string;
  description: string;
  stepType: WorkflowStepType;
  dependsOnText: string;
  routingCondition: WorkflowRoutingConditionType;
  assigneeType: 'role' | 'agent_profile';
  roleId: string;
  assigneeProfileId: string;
  substituteProfilesText: string;
  supervisorProfileId: string;
  instructions: string;
  acceptanceText: string;
  maxRetries: string;
  maxRevisions: string;
  timeoutMs: string;
  onFailure: WorkflowFailurePolicy;
}

function emptyStepDraft(index: number): StepDraft {
  return {
    key: `etapa_${index + 1}`,
    name: `Etapa ${index + 1}`,
    description: '',
    stepType: 'execution',
    dependsOnText: '',
    routingCondition: 'always',
    assigneeType: 'role',
    roleId: '',
    assigneeProfileId: '',
    substituteProfilesText: '',
    supervisorProfileId: '',
    instructions: '',
    acceptanceText: 'Entrega clara e validada',
    maxRetries: '1',
    maxRevisions: '2',
    timeoutMs: '120000',
    onFailure: 'retry',
  };
}

export const WorkflowsTab: React.FC<WorkflowsTabProps> = ({
  snapshot,
  onRefresh,
  onNotification,
}) => {
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [defaultSupervisorProfileId, setDefaultSupervisorProfileId] = useState('');
  const [isTemplate, setIsTemplate] = useState(false);
  const [maxRevisions, setMaxRevisions] = useState('2');
  const [changelog, setChangelog] = useState('Nova versão do workflow');
  const [steps, setSteps] = useState<StepDraft[]>([emptyStepDraft(0)]);
  const [saving, setSaving] = useState(false);

  const [selectedVersionWorkflowId, setSelectedVersionWorkflowId] = useState<string | null>(null);
  const [workflowVersions, setWorkflowVersions] = useState<WorkflowVersion[]>([]);

  const resetForm = () => {
    setEditingId(undefined);
    setName('');
    setDescription('');
    setDepartmentId('');
    setDefaultSupervisorProfileId('');
    setIsTemplate(false);
    setMaxRevisions('2');
    setChangelog('Nova versão do workflow');
    setSteps([emptyStepDraft(0)]);
  };

  const loadForEdit = (wf: WorkflowDefinition) => {
    setEditingId(wf.id);
    setName(wf.name);
    setDescription(wf.description);
    setDepartmentId(wf.departmentId ?? '');
    setDefaultSupervisorProfileId(wf.defaultSupervisorProfileId ?? '');
    setIsTemplate(wf.isTemplate);
    setMaxRevisions(String(wf.maxRevisions));
    setChangelog(`Atualização da versão v${wf.currentVersion + 1}`);
    setSteps(
      wf.steps.map(s => ({
        key: s.key,
        name: s.name,
        description: s.description,
        stepType: s.stepType,
        dependsOnText: s.dependsOnStepKeys.join(', '),
        routingCondition: s.routingCondition,
        assigneeType: s.assigneeType,
        roleId: s.roleId ?? '',
        assigneeProfileId: s.assigneeProfileId ?? '',
        substituteProfilesText: (s.substituteProfileIds ?? []).join(', '),
        supervisorProfileId: s.supervisorProfileId ?? '',
        instructions: s.instructions,
        acceptanceText: s.acceptanceCriteria.join('\n'),
        maxRetries: String(s.retryPolicy.maxRetries),
        maxRevisions: String(s.retryPolicy.maxRevisions),
        timeoutMs: String(s.retryPolicy.timeoutMs),
        onFailure: s.retryPolicy.onFailure,
      }))
    );
  };

  const updateStep = (idx: number, patch: Partial<StepDraft>) => {
    setSteps(prev => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const removeStep = (idx: number) => {
    setSteps(prev => (prev.length <= 1 ? prev : prev.filter((_s, i) => i !== idx)));
  };

  const moveStep = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    setSteps(prev => {
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const current = copy[idx]!;
      copy[idx] = copy[target]!;
      copy[target] = current;
      return copy;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onNotification('Informe o nome do workflow.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const normalizedSteps: WorkflowStepInput[] = steps.map((s, idx) => ({
        key: s.key.trim() || `etapa_${idx + 1}`,
        name: s.name.trim() || `Etapa ${idx + 1}`,
        description: s.description.trim(),
        orderIndex: idx,
        stepType: s.stepType,
        dependsOnStepKeys: splitCommaList(s.dependsOnText),
        routingCondition: s.routingCondition,
        assigneeType: s.assigneeType,
        roleId: s.assigneeType === 'role' && s.roleId ? s.roleId : undefined,
        assigneeProfileId:
          s.assigneeType === 'agent_profile' && s.assigneeProfileId
            ? s.assigneeProfileId
            : undefined,
        substituteProfileIds: splitCommaList(s.substituteProfilesText),
        supervisorProfileId: s.supervisorProfileId || undefined,
        instructions: s.instructions,
        acceptanceCriteria: splitLineList(s.acceptanceText),
        retryPolicy: {
          maxRetries: Math.max(0, Number.parseInt(s.maxRetries, 10) || 0),
          maxRevisions: Math.max(0, Number.parseInt(s.maxRevisions, 10) || 2),
          timeoutMs: Math.max(1000, Number.parseInt(s.timeoutMs, 10) || 120_000),
          onFailure: s.onFailure,
          escalateToSupervisor: true,
        },
      }));

      const payload: WorkflowInput = {
        id: editingId,
        name: name.trim(),
        description: description.trim(),
        departmentId: departmentId || undefined,
        defaultSupervisorProfileId: defaultSupervisorProfileId || undefined,
        isTemplate,
        active: true,
        maxRevisions: Math.max(0, Number.parseInt(maxRevisions, 10) || 2),
        changelog: changelog.trim() || 'Versão atualizada',
        createdBy: 'master',
        steps: normalizedSteps,
      };

      const saved = await window.aiMansion.org.saveWorkflow(payload);
      await onRefresh();
      onNotification(`Workflow "${saved.name}" salvo (v${saved.currentVersion}).`, 'success');
      resetForm();
    } catch (error) {
      onNotification(
        error instanceof Error ? error.message : 'Erro ao validar/salvar workflow',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCloneTemplate = async (wf: WorkflowDefinition) => {
    try {
      const cloned = await window.aiMansion.org.cloneWorkflowTemplate(wf.id, {
        name: `${wf.name} (Cópia)`,
        isTemplate: false,
      });
      await onRefresh();
      onNotification(`Workflow "${cloned.name}" criado a partir do template.`, 'success');
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao clonar workflow', 'error');
    }
  };

  const handleToggleActive = async (wf: WorkflowDefinition) => {
    try {
      await window.aiMansion.org.setWorkflowActive(wf.id, !wf.active);
      await onRefresh();
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao atualizar status', 'error');
    }
  };

  const handleInspectVersions = async (wfId: string) => {
    if (selectedVersionWorkflowId === wfId) {
      setSelectedVersionWorkflowId(null);
      return;
    }
    try {
      const list = await window.aiMansion.org.listWorkflowVersions(wfId);
      setWorkflowVersions(list);
      setSelectedVersionWorkflowId(wfId);
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao buscar versões', 'error');
    }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: 12 }}>
      <form onSubmit={e => void handleSave(e)} style={orgPanelStyles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
          <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
            {editingId ? 'Editar Workflow (gera nova versão)' : 'Construtor de Workflow DAG'}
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
                placeholder="Ex.: Esteira Editorial de Conteúdo"
              />
            </div>
            <div>
              <label style={orgPanelStyles.label}>Departamento</label>
              <select
                style={orgPanelStyles.input}
                value={departmentId}
                onChange={e => setDepartmentId(e.target.value)}
              >
                <option value="">(Todos)</option>
                {snapshot.departments.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 0.7fr 1fr', gap: 8 }}>
            <div>
              <label style={orgPanelStyles.label}>Supervisor Padrão</label>
              <select
                style={orgPanelStyles.input}
                value={defaultSupervisorProfileId}
                onChange={e => setDefaultSupervisorProfileId(e.target.value)}
              >
                <option value="">(Hermes / Master)</option>
                {snapshot.agentProfiles.map(a => (
                  <option key={a.profile.id} value={a.profile.id}>
                    {a.profile.name}
                  </option>
                ))}
              </select>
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
                checked={isTemplate}
                onChange={e => setIsTemplate(e.target.checked)}
              />
              Template reutilizável
            </label>
          </div>

          <div>
            <label style={orgPanelStyles.label}>Descrição / Changelog</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input
                style={orgPanelStyles.input}
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Objetivo geral do fluxo"
              />
              <input
                style={orgPanelStyles.input}
                value={changelog}
                onChange={e => setChangelog(e.target.value)}
                placeholder="Changelog desta versão"
              />
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: 4,
            }}
          >
            <strong style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Etapas ({steps.length})</strong>
            <button
              type="button"
              onClick={() => setSteps(prev => [...prev, emptyStepDraft(prev.length)])}
              style={orgPanelStyles.secondaryButton}
            >
              + Adicionar Etapa
            </button>
          </div>

          <div
            style={{
              maxHeight: 360,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {steps.map((step, idx) => (
              <div
                key={idx}
                style={{
                  background: 'var(--color-surface-secondary)',
                  border: '1px solid var(--color-border-subtle)',
                  borderRadius: 8,
                  padding: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                >
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-accent-hover)' }}>
                    #{idx + 1} · {step.key}
                  </span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      onClick={() => moveStep(idx, -1)}
                      style={orgPanelStyles.secondaryButton}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => moveStep(idx, 1)}
                      style={orgPanelStyles.secondaryButton}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => removeStep(idx)}
                      style={orgPanelStyles.dangerButton}
                    >
                      ×
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 1fr', gap: 6 }}>
                  <input
                    style={orgPanelStyles.input}
                    value={step.key}
                    onChange={e => updateStep(idx, { key: e.target.value })}
                    placeholder="chave (ex: roteiro)"
                  />
                  <input
                    style={orgPanelStyles.input}
                    value={step.name}
                    onChange={e => updateStep(idx, { name: e.target.value })}
                    placeholder="Nome da etapa"
                  />
                  <select
                    style={orgPanelStyles.input}
                    value={step.stepType}
                    onChange={e =>
                      updateStep(idx, { stepType: e.target.value as WorkflowStepType })
                    }
                  >
                    <option value="execution">Execução</option>
                    <option value="review">Revisão</option>
                    <option value="supervisor_approval">Aprovação Supervisor</option>
                  </select>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <input
                    style={orgPanelStyles.input}
                    value={step.dependsOnText}
                    onChange={e => updateStep(idx, { dependsOnText: e.target.value })}
                    placeholder="Depende de keys (vírgula, ex: pesquisa, roteiro)"
                  />
                  <select
                    style={orgPanelStyles.input}
                    value={step.routingCondition}
                    onChange={e =>
                      updateStep(idx, {
                        routingCondition: e.target.value as WorkflowRoutingConditionType,
                      })
                    }
                  >
                    <option value="always">Condição: Sempre após deps</option>
                    <option value="on_upstream_approved">Somente se anterior aprovado</option>
                    <option value="on_previous_output_nonempty">Somente se saída não vazia</option>
                    <option value="on_metadata_match">Condição por metadado</option>
                  </select>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '0.8fr 1.1fr 1.1fr', gap: 6 }}>
                  <select
                    style={orgPanelStyles.input}
                    value={step.assigneeType}
                    onChange={e =>
                      updateStep(idx, {
                        assigneeType: e.target.value as 'role' | 'agent_profile',
                      })
                    }
                  >
                    <option value="role">Por Cargo (Auto)</option>
                    <option value="agent_profile">Agente Fixo</option>
                  </select>
                  {step.assigneeType === 'role' ? (
                    <select
                      style={orgPanelStyles.input}
                      value={step.roleId}
                      onChange={e => updateStep(idx, { roleId: e.target.value })}
                    >
                      <option value="">(Escolha Cargo)</option>
                      {snapshot.roles.map(r => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      style={orgPanelStyles.input}
                      value={step.assigneeProfileId}
                      onChange={e => updateStep(idx, { assigneeProfileId: e.target.value })}
                    >
                      <option value="">(Escolha Agente)</option>
                      {snapshot.agentProfiles.map(a => (
                        <option key={a.profile.id} value={a.profile.id}>
                          {a.profile.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    style={orgPanelStyles.input}
                    value={step.onFailure}
                    onChange={e =>
                      updateStep(idx, { onFailure: e.target.value as WorkflowFailurePolicy })
                    }
                  >
                    <option value="retry">Falha: Retry</option>
                    <option value="reassign">Falha: Reatribuir</option>
                    <option value="escalate">Falha: Escalar</option>
                    <option value="fail">Falha: Interromper</option>
                  </select>
                </div>

                <textarea
                  style={orgPanelStyles.textarea}
                  rows={2}
                  value={step.instructions}
                  onChange={e => updateStep(idx, { instructions: e.target.value })}
                  placeholder="Instruções desta etapa para o agente executor/revisor"
                />

                <input
                  style={orgPanelStyles.input}
                  value={step.substituteProfilesText}
                  onChange={e => updateStep(idx, { substituteProfilesText: e.target.value })}
                  placeholder="Perfis substitutos (IDs separados por vírgula, opcional)"
                />

                {step.assigneeType === 'role' &&
                  step.roleId &&
                  !snapshot.agentProfiles.some(
                    ap =>
                      ap.profile.roleId === step.roleId && ap.effectiveAvailability !== 'disabled'
                  ) && (
                    <div style={{ fontSize: 11, color: 'var(--color-status-warning)' }}>
                      Aviso: nenhum agente ativo vinculado ao cargo selecionado — a etapa ficará em
                      espera visível até haver trabalhador compatível.
                    </div>
                  )}
              </div>
            ))}
          </div>

          <button type="submit" disabled={saving} style={orgPanelStyles.primaryButton}>
            {saving ? 'Salvando Workflow...' : editingId ? 'Salvar Nova Versão' : 'Salvar Workflow'}
          </button>
        </div>
      </form>

      <div style={{ ...orgPanelStyles.card, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
          Workflows & Templates ({snapshot.workflows.length})
        </strong>
        {snapshot.workflows.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--color-text-muted)', padding: 12 }}>
            Nenhum workflow configurado ainda.
          </div>
        ) : (
          snapshot.workflows.map(wf => (
            <div
              key={wf.id}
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
                  gap: 6,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <strong style={{ color: 'var(--color-text-primary)', fontSize: 13 }}>{wf.name}</strong>
                  <span style={badgeStyle('info')}>v{wf.currentVersion}</span>
                  {wf.isTemplate && <span style={badgeStyle('warning')}>Template</span>}
                  <span style={badgeStyle(wf.active ? 'success' : 'neutral')}>
                    {wf.active ? 'Ativo' : 'Inativo'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button
                    type="button"
                    onClick={() => loadForEdit(wf)}
                    style={orgPanelStyles.secondaryButton}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCloneTemplate(wf)}
                    style={orgPanelStyles.secondaryButton}
                  >
                    Clonar
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInspectVersions(wf.id)}
                    style={orgPanelStyles.secondaryButton}
                  >
                    Versões
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleActive(wf)}
                    style={orgPanelStyles.secondaryButton}
                  >
                    {wf.active ? 'Desativar' : 'Ativar'}
                  </button>
                </div>
              </div>

              {wf.description && (
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4 }}>{wf.description}</div>
              )}

              <div style={{ fontSize: 11, color: 'var(--color-accent-hover)', marginTop: 6 }}>
                Fluxo: {wf.steps.map(s => `${s.name} (${s.stepType})`).join(' -> ')}
              </div>

              {selectedVersionWorkflowId === wf.id && (
                <div
                  style={{
                    marginTop: 8,
                    padding: 8,
                    background: 'var(--color-canvas)',
                    borderRadius: 6,
                    fontSize: 11,
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  <strong>Histórico imutável de versões:</strong>
                  {workflowVersions.map(v => (
                    <div key={v.id} style={{ marginTop: 4 }}>
                      v{v.version} ({formatTimestamp(v.createdAt)}) — {v.changelog} (
                      {v.steps.length} etapa(s))
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
