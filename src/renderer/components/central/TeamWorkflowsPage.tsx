import React, { useEffect, useState } from 'react';
import type { OrganizationMonitoringSnapshot } from '@shared/types';
import { useMansionStore } from '../../store/useMansionStore';
import { EmptyState, PanelCard, TabsBar } from '../ui';
import { AgentRoster, AgentWorkProfileEditor } from './AgentWorkProfileEditor';
import { LinearWorkflowEditor } from './LinearWorkflowEditor';

interface TeamWorkflowsPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

type Section = 'agents' | 'workflows';

const EMPTY_SNAPSHOT: OrganizationMonitoringSnapshot = {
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

/** "IAs & Workflows": manage each AI's work profile and chain them into workflows. */
export const TeamWorkflowsPage: React.FC<TeamWorkflowsPageProps> = ({ onNotification }) => {
  const organization = useMansionStore(s => s.organization);
  const refreshOrganization = useMansionStore(s => s.refreshOrganization);
  const [section, setSection] = useState<Section>('agents');
  const [selectedId, setSelectedId] = useState('');

  const snapshot = organization ?? EMPTY_SNAPSHOT;

  useEffect(() => {
    void refreshOrganization();
  }, [refreshOrganization]);

  useEffect(() => {
    if (!selectedId && snapshot.agentProfiles.length > 0) {
      setSelectedId(snapshot.agentProfiles[0]!.profile.id);
    }
  }, [selectedId, snapshot.agentProfiles]);

  const selected = snapshot.agentProfiles.find(a => a.profile.id === selectedId);

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: 14, height: '100%', minHeight: 0 }}
    >
      <PanelCard style={{ padding: '10px 14px' }}>
        <TabsBar
          compact
          active={section}
          onChange={setSection}
          tabs={[
            { id: 'agents', label: 'Perfis das IAs', badge: snapshot.agentProfiles.length },
            { id: 'workflows', label: 'Workflows', badge: snapshot.workflows.length },
          ]}
        />
      </PanelCard>

      {section === 'agents' && (
        <div className="mansion-chat-layout">
          <AgentRoster
            snapshot={snapshot}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onNotification={onNotification}
            onCreated={async id => {
              await refreshOrganization();
              setSelectedId(id);
            }}
          />
          {selected ? (
            <AgentWorkProfileEditor
              state={selected}
              snapshot={snapshot}
              onSaved={refreshOrganization}
              onNotification={onNotification}
            />
          ) : (
            <EmptyState title="Escolha uma IA ao lado" />
          )}
        </div>
      )}

      {section === 'workflows' && (
        <LinearWorkflowEditor
          snapshot={snapshot}
          onRefresh={refreshOrganization}
          onNotification={onNotification}
        />
      )}
    </div>
  );
};
