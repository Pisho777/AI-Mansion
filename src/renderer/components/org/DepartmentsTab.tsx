import React, { useState } from 'react';
import type { Department, DepartmentInput, OrganizationMonitoringSnapshot } from '@shared/types';
import { badgeStyle, orgPanelStyles, splitLineList } from './OrgSharedStyles';

interface DepartmentsTabProps {
  snapshot: OrganizationMonitoringSnapshot;
  onRefresh: () => Promise<void>;
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const DepartmentsTab: React.FC<DepartmentsTabProps> = ({
  snapshot,
  onRefresh,
  onNotification,
}) => {
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [managerProfileId, setManagerProfileId] = useState('');
  const [workspaceRootsText, setWorkspaceRootsText] = useState('');
  const [maxConcurrentWorkflows, setMaxConcurrentWorkflows] = useState('4');
  const [requireSupervisorApproval, setRequireSupervisorApproval] = useState(true);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setEditingId(undefined);
    setName('');
    setDescription('');
    setManagerProfileId('');
    setWorkspaceRootsText('');
    setMaxConcurrentWorkflows('4');
    setRequireSupervisorApproval(true);
    setActive(true);
  };

  const loadForEdit = (dept: Department) => {
    setEditingId(dept.id);
    setName(dept.name);
    setDescription(dept.description);
    setManagerProfileId(dept.managerProfileId ?? '');
    setWorkspaceRootsText((dept.settings.allowedWorkspaceRoots ?? []).join('\n'));
    setMaxConcurrentWorkflows(String(dept.settings.maxConcurrentWorkflows ?? 4));
    setRequireSupervisorApproval(dept.settings.requireSupervisorApproval ?? true);
    setActive(dept.active);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onNotification('Informe o nome do departamento.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const roots = splitLineList(workspaceRootsText);
      const parsedLimit = Number.parseInt(maxConcurrentWorkflows, 10);
      const payload: DepartmentInput = {
        id: editingId,
        name: name.trim(),
        description: description.trim(),
        managerProfileId: managerProfileId || undefined,
        active,
        settings: {
          maxConcurrentWorkflows:
            Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined,
          allowedWorkspaceRoots: roots.length > 0 ? roots : undefined,
          requireSupervisorApproval,
        },
      };
      await window.aiMansion.org.saveDepartment(payload);
      await onRefresh();
      onNotification(editingId ? 'Departamento atualizado.' : 'Departamento criado.', 'success');
      resetForm();
    } catch (error) {
      onNotification(
        error instanceof Error ? error.message : 'Erro ao salvar departamento',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (dept: Department) => {
    try {
      await window.aiMansion.org.setDepartmentActive(dept.id, !dept.active);
      await onRefresh();
      onNotification(
        !dept.active
          ? `Departamento "${dept.name}" ativado.`
          : `Departamento "${dept.name}" desativado.`,
        'info'
      );
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao alterar status', 'error');
    }
  };

  const handleDelete = async (dept: Department) => {
    try {
      const removed = await window.aiMansion.org.deleteDepartment(dept.id);
      if (removed) {
        await onRefresh();
        onNotification(`Departamento "${dept.name}" excluído.`, 'success');
        if (editingId === dept.id) resetForm();
      }
    } catch (error) {
      onNotification(
        error instanceof Error
          ? error.message
          : 'Não foi possível excluir departamento com histórico.',
        'warning'
      );
    }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr', gap: 12 }}>
      <form onSubmit={e => void handleSave(e)} style={orgPanelStyles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
          <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
            {editingId ? 'Editar Departamento' : 'Novo Departamento'}
          </strong>
          {editingId && (
            <button type="button" onClick={resetForm} style={orgPanelStyles.secondaryButton}>
              Cancelar
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div>
            <label style={orgPanelStyles.label}>Nome *</label>
            <input
              style={orgPanelStyles.input}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Ex.: Produção de Conteúdo"
            />
          </div>

          <div>
            <label style={orgPanelStyles.label}>Descrição</label>
            <textarea
              style={orgPanelStyles.textarea}
              rows={2}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Escopo funcional e metas do departamento"
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <label style={orgPanelStyles.label}>Supervisor/Responsável</label>
              <select
                style={orgPanelStyles.input}
                value={managerProfileId}
                onChange={e => setManagerProfileId(e.target.value)}
              >
                <option value="">(Opcional)</option>
                {snapshot.agentProfiles.map(ap => (
                  <option key={ap.profile.id} value={ap.profile.id}>
                    {ap.profile.name} ({ap.roleName ?? ap.profile.providerAdapterId})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={orgPanelStyles.label}>Workflows simultâneos</label>
              <input
                type="number"
                min={1}
                max={32}
                style={orgPanelStyles.input}
                value={maxConcurrentWorkflows}
                onChange={e => setMaxConcurrentWorkflows(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label style={orgPanelStyles.label}>
              Diretórios permitidos (1 por linha, opcional)
            </label>
            <textarea
              style={orgPanelStyles.textarea}
              rows={2}
              value={workspaceRootsText}
              onChange={e => setWorkspaceRootsText(e.target.value)}
              placeholder="Ex.: D:\Github\AI MANSION\workspace-conteudo"
            />
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              color: 'var(--color-text-secondary)',
            }}
          >
            <input
              type="checkbox"
              checked={requireSupervisorApproval}
              onChange={e => setRequireSupervisorApproval(e.target.checked)}
            />
            Exigir validação de supervisor por padrão
          </label>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              color: 'var(--color-text-secondary)',
            }}
          >
            <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} />
            Departamento ativo
          </label>

          <button type="submit" disabled={saving} style={orgPanelStyles.primaryButton}>
            {saving ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Criar Departamento'}
          </button>
        </div>
      </form>

      <div style={{ ...orgPanelStyles.card, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
          Departamentos Cadastrados ({snapshot.departments.length})
        </strong>
        {snapshot.departments.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--color-text-muted)', padding: 12 }}>
            Nenhum departamento cadastrado ainda.
          </div>
        ) : (
          snapshot.departments.map(dept => {
            const membersCount = snapshot.agentProfiles.filter(
              a => a.profile.departmentId === dept.id
            ).length;
            const workflowsCount = snapshot.workflows.filter(
              w => w.departmentId === dept.id
            ).length;
            const manager = snapshot.agentProfiles.find(
              a => a.profile.id === dept.managerProfileId
            );
            return (
              <div
                key={dept.id}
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
                  <div>
                    <strong style={{ color: 'var(--color-text-primary)', fontSize: 13 }}>{dept.name}</strong>
                    <span
                      style={{ ...badgeStyle(dept.active ? 'success' : 'neutral'), marginLeft: 8 }}
                    >
                      {dept.active ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => loadForEdit(dept)}
                      style={orgPanelStyles.secondaryButton}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(dept)}
                      style={orgPanelStyles.secondaryButton}
                    >
                      {dept.active ? 'Desativar' : 'Ativar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(dept)}
                      style={orgPanelStyles.dangerButton}
                    >
                      Excluir
                    </button>
                  </div>
                </div>
                {dept.description && (
                  <p style={{ margin: '6px 0 4px', fontSize: 12, color: 'var(--color-text-secondary)' }}>
                    {dept.description}
                  </p>
                )}
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--color-text-secondary)',
                    display: 'flex',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <span>Agentes: {membersCount}</span>
                  <span>Workflows: {workflowsCount}</span>
                  <span>Gestor: {manager?.profile.name ?? 'Não definido'}</span>
                  <span>
                    Supervisão obrigatória:{' '}
                    {dept.settings.requireSupervisorApproval ? 'Sim' : 'Não'}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
