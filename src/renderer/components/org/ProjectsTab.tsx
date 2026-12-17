import React, { useState } from 'react';
import type { OrganizationMonitoringSnapshot, Project, ProjectInput, Task } from '@shared/types';
import { badgeStyle, formatTimestamp, orgPanelStyles, splitLineList } from './OrgSharedStyles';

interface ProjectsTabProps {
  snapshot: OrganizationMonitoringSnapshot;
  tasks: Task[];
  onRefresh: () => Promise<void>;
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const ProjectsTab: React.FC<ProjectsTabProps> = ({
  snapshot,
  tasks,
  onRefresh,
  onNotification,
}) => {
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [objective, setObjective] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [supervisorProfileId, setSupervisorProfileId] = useState('');
  const [workflowId, setWorkflowId] = useState('');
  const [workspaceRoot, setWorkspaceRoot] = useState('');
  const [acceptanceText, setAcceptanceText] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const [inspectProjectId, setInspectProjectId] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(undefined);
    setName('');
    setObjective('');
    setDescription('');
    setDepartmentId('');
    setSupervisorProfileId('');
    setWorkflowId('');
    setWorkspaceRoot('');
    setAcceptanceText('');
    setSelectedMembers([]);
  };

  const loadForEdit = (proj: Project) => {
    setEditingId(proj.id);
    setName(proj.name);
    setObjective(proj.objective);
    setDescription(proj.description);
    setDepartmentId(proj.departmentId ?? '');
    setSupervisorProfileId(proj.supervisorProfileId ?? '');
    setWorkflowId(proj.workflowId ?? '');
    setWorkspaceRoot(proj.workspaceRoot ?? '');
    setAcceptanceText(proj.acceptanceCriteria.join('\n'));
    setSelectedMembers(proj.memberProfileIds);
  };

  const toggleMember = (id: string) => {
    setSelectedMembers(prev => (prev.includes(id) ? prev.filter(m => m !== id) : [...prev, id]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !objective.trim()) {
      onNotification('Informe o nome e o objetivo do projeto.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const payload: ProjectInput = {
        id: editingId,
        name: name.trim(),
        objective: objective.trim(),
        description: description.trim(),
        departmentId: departmentId || undefined,
        supervisorProfileId: supervisorProfileId || undefined,
        workflowId: workflowId || undefined,
        memberProfileIds: selectedMembers,
        workspaceRoot: workspaceRoot.trim() || undefined,
        acceptanceCriteria: splitLineList(acceptanceText),
      };
      await window.aiMansion.org.saveProject(payload);
      await onRefresh();
      onNotification(editingId ? 'Projeto atualizado.' : 'Projeto criado.', 'success');
      resetForm();
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao salvar projeto', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleStartWorkflow = async (proj: Project) => {
    try {
      const res = await window.aiMansion.org.startProjectWorkflow({
        projectId: proj.id,
        workflowId: proj.workflowId,
        autoExecute: true,
      });
      await onRefresh();
      setInspectProjectId(proj.id);
      onNotification(
        `Workflow iniciado para "${proj.name}" (${res.tasks.length} etapa(s), v${res.workflowVersion}).`,
        'success'
      );
    } catch (error) {
      onNotification(
        error instanceof Error ? error.message : 'Não foi possível iniciar o workflow',
        'error'
      );
    }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr', gap: 12 }}>
      <form onSubmit={e => void handleSave(e)} style={orgPanelStyles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
          <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
            {editingId ? 'Editar Projeto' : 'Novo Projeto Persistente'}
          </strong>
          {editingId && (
            <button type="button" onClick={resetForm} style={orgPanelStyles.secondaryButton}>
              Cancelar
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div>
            <label style={orgPanelStyles.label}>Nome do Projeto *</label>
            <input
              style={orgPanelStyles.input}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Ex.: Roteiro Episódio 01 - Mansão"
            />
          </div>

          <div>
            <label style={orgPanelStyles.label}>Objetivo Central *</label>
            <textarea
              style={orgPanelStyles.textarea}
              rows={3}
              value={objective}
              onChange={e => setObjective(e.target.value)}
              placeholder="Descrição completa da entrega esperada e contexto do Master"
            />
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
              <label style={orgPanelStyles.label}>Supervisor do Projeto</label>
              <select
                style={orgPanelStyles.input}
                value={supervisorProfileId}
                onChange={e => setSupervisorProfileId(e.target.value)}
              >
                <option value="">(Workflow padrão / Hermes)</option>
                {snapshot.agentProfiles.map(a => (
                  <option key={a.profile.id} value={a.profile.id}>
                    {a.profile.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <label style={orgPanelStyles.label}>Workflow Associado</label>
              <select
                style={orgPanelStyles.input}
                value={workflowId}
                onChange={e => setWorkflowId(e.target.value)}
              >
                <option value="">(Selecione para executar)</option>
                {snapshot.workflows.map(w => (
                  <option key={w.id} value={w.id}>
                    {w.name} (v{w.currentVersion})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={orgPanelStyles.label}>Workspace Root (opcional)</label>
              <input
                style={orgPanelStyles.input}
                value={workspaceRoot}
                onChange={e => setWorkspaceRoot(e.target.value)}
                placeholder="Ex.: D:\Github\AI MANSION\output"
              />
            </div>
          </div>

          <div>
            <label style={orgPanelStyles.label}>Critérios de Aceitação (1 por linha)</label>
            <textarea
              style={orgPanelStyles.textarea}
              rows={2}
              value={acceptanceText}
              onChange={e => setAcceptanceText(e.target.value)}
            />
          </div>

          <div>
            <label style={orgPanelStyles.label}>Equipe Alocada ({selectedMembers.length})</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {snapshot.agentProfiles.map(a => (
                <label
                  key={a.profile.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    color: 'var(--color-text-secondary)',
                    background: 'var(--color-surface-secondary)',
                    padding: '3px 7px',
                    borderRadius: 6,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={selectedMembers.includes(a.profile.id)}
                    onChange={() => toggleMember(a.profile.id)}
                  />
                  {a.profile.name}
                </label>
              ))}
            </div>
          </div>

          <button type="submit" disabled={saving} style={orgPanelStyles.primaryButton}>
            {saving ? 'Salvando...' : editingId ? 'Salvar Projeto' : 'Criar Projeto'}
          </button>
        </div>
      </form>

      <div style={{ ...orgPanelStyles.card, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
          Projetos & Execuções ({snapshot.projects.length})
        </strong>
        {snapshot.projects.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--color-text-muted)', padding: 12 }}>
            Nenhum projeto cadastrado ainda.
          </div>
        ) : (
          snapshot.projects.map(proj => {
            const deptName = snapshot.departments.find(d => d.id === proj.departmentId)?.name;
            const wfName = snapshot.workflows.find(w => w.id === proj.workflowId)?.name;
            const projTasks = tasks.filter(t => t.projectId === proj.id);
            const projHandoffs = snapshot.handoffs.filter(h => h.projectId === proj.id);
            const projDeliverables = snapshot.deliverables.filter(d => d.projectId === proj.id);
            const tone =
              proj.status === 'completed'
                ? 'success'
                : proj.status === 'active'
                  ? 'info'
                  : proj.status === 'failed'
                    ? 'danger'
                    : 'neutral';

            return (
              <div
                key={proj.id}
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <strong style={{ color: 'var(--color-text-primary)', fontSize: 13 }}>{proj.name}</strong>
                    <span style={badgeStyle(tone)}>{proj.status}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => loadForEdit(proj)}
                      style={orgPanelStyles.secondaryButton}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setInspectProjectId(inspectProjectId === proj.id ? null : proj.id)
                      }
                      style={orgPanelStyles.secondaryButton}
                    >
                      Rastreio ({projTasks.length})
                    </button>
                    <button
                      type="button"
                      disabled={!proj.workflowId}
                      onClick={() => void handleStartWorkflow(proj)}
                      style={orgPanelStyles.successButton}
                    >
                      Iniciar Workflow
                    </button>
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4 }}>{proj.objective}</div>
                <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 4 }}>
                  Depto: {deptName ?? '—'} · Workflow: {wfName ?? 'Não vinculado'} · Handoffs:{' '}
                  {projHandoffs.length} · Entregas v.: {projDeliverables.length}
                </div>

                {inspectProjectId === proj.id && (
                  <div
                    style={{
                      marginTop: 8,
                      padding: 8,
                      background: 'var(--color-canvas)',
                      borderRadius: 6,
                      fontSize: 11,
                      color: 'var(--color-text-secondary)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div>
                      <strong>Etapas ({projTasks.length}):</strong>
                      {projTasks.map(t => (
                        <div key={t.id} style={{ marginTop: 2 }}>
                          [{t.status}/{t.reviewStatus ?? 'n/a'}] {t.title} — agente:{' '}
                          {t.assigneeProfileId ?? t.assignee ?? 'aguardando'}
                        </div>
                      ))}
                    </div>
                    {projHandoffs.length > 0 && (
                      <div>
                        <strong>Handoffs Idempotentes ({projHandoffs.length}):</strong>
                        {projHandoffs.slice(0, 8).map(h => (
                          <div key={h.id} style={{ marginTop: 2 }}>
                            {h.fromStepKey ?? h.fromTaskId} -&gt; {h.toStepKey ?? h.toTaskId} [
                            {h.status}] ({formatTimestamp(h.createdAt)})
                          </div>
                        ))}
                      </div>
                    )}
                    {projDeliverables.length > 0 && (
                      <div>
                        <strong>Entregas Versionadas ({projDeliverables.length}):</strong>
                        {projDeliverables.slice(0, 6).map(d => (
                          <div key={d.id} style={{ marginTop: 2 }}>
                            v{d.version} · {d.adapterId} ({formatTimestamp(d.createdAt)}):{' '}
                            {d.summary ?? d.output.slice(0, 120)}
                          </div>
                        ))}
                      </div>
                    )}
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
