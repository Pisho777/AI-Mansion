import React, { useState } from 'react';
import { useTranslation } from '../../i18n/useTranslation';
import { useMansionStore } from '../../store/useMansionStore';
import { Badge, Button, PanelCard, TabsBar } from '../ui';
import { AgentProfilesTab } from '../org/AgentProfilesTab';
import { DepartmentsTab } from '../org/DepartmentsTab';
import { MonitoringTab } from '../org/MonitoringTab';
import { OfficeSpaceTab } from '../org/OfficeSpaceTab';
import { ProjectsTab } from '../org/ProjectsTab';
import { PromptsTab } from '../org/PromptsTab';
import { ReviewsTab } from '../org/ReviewsTab';
import { RolesTab } from '../org/RolesTab';
import { WorkflowsTab } from '../org/WorkflowsTab';

type OrgSectionId =
  | 'hierarchy'
  | 'office_space'
  | 'departments'
  | 'agents'
  | 'roles'
  | 'prompts'
  | 'workflows'
  | 'projects'
  | 'reviews'
  | 'monitoring';

interface OrganizationPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const OrganizationPage: React.FC<OrganizationPageProps> = ({ onNotification }) => {
  const { t } = useTranslation();
  const organization = useMansionStore(s => s.organization);
  const agents = useMansionStore(s => s.agents);
  const characters = useMansionStore(s => s.characters);
  const tasks = useMansionStore(s => s.tasks);
  const refreshOrganization = useMansionStore(s => s.refreshOrganization);
  const refreshAll = useMansionStore(s => s.refreshAll);
  const openCentral = useMansionStore(s => s.openCentral);

  const [section, setSection] = useState<OrgSectionId>('hierarchy');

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

  const handleRefresh = async () => {
    await Promise.all([refreshOrganization(), refreshAll()]);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <PanelCard
        style={{ padding: '10px 14px' }}
        right={
          <Button size="sm" onClick={() => void handleRefresh()}>
            {t.common.refresh}
          </Button>
        }
      >
        <TabsBar
          compact
          active={section}
          onChange={setSection}
          tabs={[
            { id: 'hierarchy', label: 'Hierarquia' },
            { id: 'office_space', label: 'Escritórios & Andares' },
            { id: 'departments', label: 'Departamentos', badge: snapshot.departments.length },
            { id: 'roles', label: 'Cargos', badge: snapshot.roles.length },
            { id: 'agents', label: 'Perfis Org.', badge: snapshot.agentProfiles.length },
            { id: 'prompts', label: 'Prompts (Globais / Cargos)' },
            { id: 'workflows', label: 'Workflows (DAG)', badge: snapshot.workflows.length },
            { id: 'projects', label: 'Projetos', badge: snapshot.projects.length },
            { id: 'reviews', label: 'Revisões', badge: snapshot.metrics.pendingReviews },
            {
              id: 'monitoring',
              label: 'Rotinas & Monitoramento',
              badge: snapshot.schedules.length,
            },
          ]}
        />
      </PanelCard>

      {section === 'hierarchy' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <PanelCard
            title="Organograma e Fluxo de Autoridade"
            subtitle="Visão clara de departamentos, supervisores, subordinados e delegação autônoma."
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                gap: 12,
              }}
            >
              {snapshot.departments.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Nenhum departamento cadastrado. Utilize a guia Departamentos para estruturar sua
                  organização.
                </div>
              ) : (
                snapshot.departments.map(dept => {
                  const members = snapshot.agentProfiles.filter(
                    ap => ap.profile.departmentId === dept.id
                  );
                  const manager = snapshot.agentProfiles.find(
                    ap => ap.profile.id === dept.managerProfileId
                  );
                  return (
                    <PanelCard
                      key={dept.id}
                      title={dept.name}
                      subtitle={dept.description}
                      right={
                        <Badge tone={dept.active ? 'success' : 'neutral'}>
                          {members.length} agentes
                        </Badge>
                      }
                    >
                      {manager && (
                        <div
                          style={{
                            fontSize: 12,
                            marginBottom: 8,
                            color: 'var(--accent-gold-bright)',
                          }}
                        >
                          Responsável: <strong>{manager.profile.name}</strong>
                        </div>
                      )}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {members.map(m => (
                          <div
                            key={m.profile.id}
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
                            <div>
                              <strong>{m.profile.name}</strong>
                              <span style={{ color: 'var(--text-secondary)' }}>
                                {m.roleName ? ` • ${m.roleName}` : ''}
                              </span>
                            </div>
                            <Button
                              size="sm"
                              onClick={() =>
                                openCentral('agents', m.profile.characterId ?? m.profile.id, 'role')
                              }
                            >
                              Cargo
                            </Button>
                          </div>
                        ))}
                      </div>
                    </PanelCard>
                  );
                })
              )}
            </div>
          </PanelCard>
        </div>
      )}

      {section === 'office_space' && (
        <OfficeSpaceTab
          snapshot={snapshot}
          onRefresh={handleRefresh}
          onNotification={onNotification}
        />
      )}

      {section === 'departments' && (
        <DepartmentsTab
          snapshot={snapshot}
          onRefresh={handleRefresh}
          onNotification={onNotification}
        />
      )}

      {section === 'roles' && (
        <RolesTab snapshot={snapshot} onRefresh={handleRefresh} onNotification={onNotification} />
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

      {section === 'prompts' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <PanelCard style={{ padding: '10px 14px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Estes prompts versionados controlam regras{' '}
                <strong>Globais, Departamentos e Cargos</strong>. Para editar{' '}
                <strong>Personalidade Social</strong> de um personagem, use a aba Agentes →
                Personalidade.
              </span>
              <Button size="sm" onClick={() => openCentral('agents', null, 'personality')}>
                Ir para Personalidades Sociais
              </Button>
            </div>
          </PanelCard>
          <PromptsTab
            snapshot={snapshot}
            tasks={tasks}
            onRefresh={handleRefresh}
            onNotification={onNotification}
          />
        </div>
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
  );
};
