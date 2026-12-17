import React, { useEffect, useState } from 'react';
import { useMansionStore } from '../store/useMansionStore';
import { DepartmentsTab } from './org/DepartmentsTab';
import { AgentProfilesTab } from './org/AgentProfilesTab';
import { RolesTab } from './org/RolesTab';
import { PromptsTab } from './org/PromptsTab';
import { WorkflowsTab } from './org/WorkflowsTab';
import { ProjectsTab } from './org/ProjectsTab';
import { ReviewsTab } from './org/ReviewsTab';
import { MonitoringTab } from './org/MonitoringTab';
import { badgeStyle, orgPanelStyles } from './org/OrgSharedStyles';

type OrgSectionId =
  | 'departments'
  | 'agents'
  | 'roles'
  | 'prompts'
  | 'workflows'
  | 'projects'
  | 'reviews'
  | 'monitoring';

interface OrganizationDrawerProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const OrganizationDrawer: React.FC<OrganizationDrawerProps> = ({ onNotification }) => {
  const activePanel = useMansionStore(s => s.activePanel);
  const setActivePanel = useMansionStore(s => s.setActivePanel);
  const organization = useMansionStore(s => s.organization);
  const agents = useMansionStore(s => s.agents);
  const characters = useMansionStore(s => s.characters);
  const tasks = useMansionStore(s => s.tasks);
  const refreshOrganization = useMansionStore(s => s.refreshOrganization);
  const refreshAll = useMansionStore(s => s.refreshAll);

  const [section, setSection] = useState<OrgSectionId>('departments');

  const isOpen = activePanel === 'organization';

  useEffect(() => {
    if (!isOpen) return;
    void refreshOrganization();
  }, [isOpen, refreshOrganization]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setActivePanel('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, setActivePanel]);

  if (!isOpen) return null;

  const snapshot = organization ?? {
    departments: [],
    roles: [],
    agentProfiles: [],
    workflows: [],
    projects: [],
    handoffs: [],
    reviews: [],
    deliverables: [],
    schedules: [],
    scheduleExecutions: [],
    metrics: {
      availableProfiles: 0,
      busyProfiles: 0,
      unavailableProfiles: 0,
      pendingTasks: 0,
      runningTasks: 0,
      blockedTasks: 0,
      pendingReviews: 0,
      interruptedWorkflows: 0,
      escalatedOrFailed: 0,
    },
  };

  const sections: Array<{ id: OrgSectionId; label: string; count?: number }> = [
    { id: 'departments', label: 'A. Departamentos', count: snapshot.departments.length },
    { id: 'agents', label: 'B. Agentes', count: snapshot.agentProfiles.length },
    { id: 'roles', label: 'C. Cargos', count: snapshot.roles.length },
    { id: 'prompts', label: 'D. Prompts' },
    { id: 'workflows', label: 'E. Workflows', count: snapshot.workflows.length },
    { id: 'projects', label: 'F. Projetos', count: snapshot.projects.length },
    { id: 'reviews', label: 'G. Revisões', count: snapshot.metrics.pendingReviews },
    { id: 'monitoring', label: 'H. Monitoramento', count: snapshot.schedules.length },
  ];

  const handleRefresh = async () => {
    await Promise.all([refreshOrganization(), refreshAll()]);
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 64,
        right: 16,
        bottom: 16,
        width: 'min(1120px, 94vw)',
        zIndex: 1120,
        background: 'var(--surface-overlay-background)',
        
        border: '1px solid var(--color-accent-muted)',
        borderRadius: 14,
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.6)',
        display: 'flex',
        flexDirection: 'column',
        color: 'var(--color-text-primary)',
        pointerEvents: 'auto',
      }}
    >
      <div
        style={{
          padding: '12px 16px',
          borderBottom: '1px solid var(--color-border-subtle)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <strong style={{ fontSize: 15 }}>Organização & Workflows Autônomos</strong>
            <span style={badgeStyle('info')}>
              {snapshot.metrics.availableProfiles} disponível(is)
            </span>
            {snapshot.metrics.runningTasks > 0 && (
              <span style={badgeStyle('success')}>{snapshot.metrics.runningTasks} executando</span>
            )}
            {snapshot.metrics.pendingReviews > 0 && (
              <span style={badgeStyle('warning')}>
                {snapshot.metrics.pendingReviews} revisão(ões)
              </span>
            )}
          </div>
          <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 2 }}>
            Departamentos, Cargos, Perfis Isolados, Prompts Versionados, Esteiras DAG, Handoffs,
            Supervisão e Agendamentos Contínuos
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            style={orgPanelStyles.secondaryButton}
          >
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => setActivePanel('none')}
            style={orgPanelStyles.secondaryButton}
          >
            Fechar (Esc)
          </button>
        </div>
      </div>

      <div
        style={{
          padding: '8px 16px',
          borderBottom: '1px solid var(--color-border-subtle)',
          display: 'flex',
          gap: 6,
          flexWrap: 'wrap',
        }}
      >
        {sections.map(s => {
          const active = section === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              style={{
                background: active ? 'var(--color-accent-primary)' : 'var(--color-surface-secondary)',
                color: active ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                border: active
                  ? '1px solid var(--color-accent-primary)'
                  : '1px solid var(--color-border-subtle)',
                borderRadius: 8,
                padding: '5px 10px',
                fontSize: 12,
                fontWeight: active ? 600 : 500,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <span>{s.label}</span>
              {s.count !== undefined && (
                <span
                  style={{
                    fontSize: 10,
                    padding: '1px 5px',
                    borderRadius: 999,
                    background: 'var(--surface-input-background)',
                  }}
                >
                  {s.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
        {section === 'departments' && (
          <DepartmentsTab
            snapshot={snapshot}
            onRefresh={handleRefresh}
            onNotification={onNotification}
          />
        )}
        {section === 'agents' && (
          <AgentProfilesTab
            snapshot={snapshot}
            adapters={agents}
            characters={characters}
            onRefresh={handleRefresh}
            onNotification={onNotification}
          />
        )}
        {section === 'roles' && (
          <RolesTab snapshot={snapshot} onRefresh={handleRefresh} onNotification={onNotification} />
        )}
        {section === 'prompts' && (
          <PromptsTab
            snapshot={snapshot}
            tasks={tasks}
            onRefresh={handleRefresh}
            onNotification={onNotification}
          />
        )}
        {section === 'workflows' && (
          <WorkflowsTab
            snapshot={snapshot}
            onRefresh={handleRefresh}
            onNotification={onNotification}
          />
        )}
        {section === 'projects' && (
          <ProjectsTab
            snapshot={snapshot}
            tasks={tasks}
            onRefresh={handleRefresh}
            onNotification={onNotification}
          />
        )}
        {section === 'reviews' && (
          <ReviewsTab
            snapshot={snapshot}
            tasks={tasks}
            onRefresh={handleRefresh}
            onNotification={onNotification}
          />
        )}
        {section === 'monitoring' && (
          <MonitoringTab
            snapshot={snapshot}
            onRefresh={handleRefresh}
            onNotification={onNotification}
          />
        )}
      </div>
    </div>
  );
};
