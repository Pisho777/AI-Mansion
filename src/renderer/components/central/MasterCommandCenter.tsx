import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/useTranslation';
import { useMansionStore, type CentralTabId } from '../../store/useMansionStore';
import {
  AlertBanner,
  Button,
  IconAgents,
  IconAISettings,
  IconBell,
  IconChat,
  IconOrganization,
  IconOverview,
  IconPermissions,
  IconStore,
  IconSystem,
  IconTasks,
  IconWorkflows,
  PageHeader,
  SidebarNav,
  StatusIndicator,
  Tooltip,
  type SidebarNavItem,
} from '../ui';
import { BlueprintPage, IconBlueprint } from '../blueprint/BlueprintPage';
import { DependenciesPage, IconDependencies } from './DependenciesPage';
import { AgentChatPage } from './AgentChatPage';
import { AgentsPage } from './AgentsPage';
import { AISettingsPage } from './AISettingsPage';
import { OrganizationPage } from './OrganizationPage';
import { OverviewPage } from './OverviewPage';
import { PermissionsPage } from './PermissionsPage';
import { StorePage } from './StorePage';
import { SystemPage } from './SystemPage';
import { TasksPage } from './TasksPage';
import { groupWorkflowRuns } from '@shared/utils/workflow-runs';
import { TeamWorkflowsPage } from './TeamWorkflowsPage';

const SIDEBAR_STORAGE_KEY = 'ai-mansion.sidebar-collapsed';

function readInitialCollapsed(): boolean {
  try {
    const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
    return window.innerWidth < 920;
  } catch {
    return false;
  }
}

interface MasterCommandCenterProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
  fullscreen?: boolean;
}

export const MasterCommandCenter: React.FC<MasterCommandCenterProps> = ({
  onNotification,
  fullscreen = false,
}) => {
  const { t } = useTranslation();
  const centralOpen = useMansionStore(s => s.centralOpen);
  const centralTab = useMansionStore(s => s.centralTab);
  const centralAgentId = useMansionStore(s => s.centralAgentId);
  const agentDetailSubtab = useMansionStore(s => s.agentDetailSubtab);
  const centralBackStack = useMansionStore(s => s.centralBackStack);
  const characters = useMansionStore(s => s.characters);
  const pendingApprovals = useMansionStore(s => s.pendingApprovals);
  const usageSummary = useMansionStore(s => s.usageSummary);
  const tasks = useMansionStore(s => s.tasks);
  const agents = useMansionStore(s => s.agents);
  const resolveApproval = useMansionStore(s => s.resolveApproval);
  const setCentralTab = useMansionStore(s => s.setCentralTab);
  const navigateCentralBack = useMansionStore(s => s.navigateCentralBack);
  const closeCentral = useMansionStore(s => s.closeCentral);

  const [alertsOpen, setAlertsOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readInitialCollapsed);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [sidebarCollapsed]);

  if (!centralOpen && !fullscreen) return null;

  // Finished productions live in the history: the badge counts only what is still open.
  const openWork =
    groupWorkflowRuns(tasks).filter(r => r.phase === 'active').length +
    tasks.filter(
      tk => !tk.workflowRunId && !['completed', 'cancelled', 'rejected'].includes(tk.status)
    ).length;

  const navItems: Array<SidebarNavItem<CentralTabId>> = [
    { id: 'overview', label: t.central.tabs.overview, icon: <IconOverview /> },
    {
      id: 'agents',
      label: t.central.tabs.agents,
      icon: <IconAgents />,
      badge: characters.length,
    },
    { id: 'conversations', label: t.central.tabs.conversations, icon: <IconChat /> },
    { id: 'team', label: t.central.tabs.team, icon: <IconWorkflows /> },
    { id: 'blueprint', label: t.central.tabs.blueprint, icon: <IconBlueprint /> },
    { id: 'organization', label: t.central.tabs.organization, icon: <IconOrganization /> },
    {
      id: 'tasks',
      label: t.central.tabs.tasks,
      icon: <IconTasks />,
      badge: openWork,
    },
    { id: 'store', label: t.central.tabs.store, icon: <IconStore /> },
    { id: 'dependencies', label: t.central.tabs.dependencies, icon: <IconDependencies /> },
    { id: 'ai_settings', label: t.central.tabs.aiSettings, icon: <IconAISettings /> },
    { id: 'permissions', label: t.central.tabs.permissions, icon: <IconPermissions /> },
    { id: 'system', label: t.central.tabs.system, icon: <IconSystem /> },
  ];

  const activeNav = navItems.find(item => item.id === centralTab);
  const selectedChar = characters.find(c => c.id === centralAgentId);
  const pageSubtitle =
    centralTab === 'agents' && selectedChar
      ? `${selectedChar.name} — ${agentDetailSubtab === 'activity' ? 'Atividade' : t.central.agents.subtabs[agentDetailSubtab]}`
      : undefined;

  const totalAlerts = pendingApprovals.length + (usageSummary?.evaluations.length ?? 0);
  const connectedCount = agents.filter(a => a.healthy).length;

  const shellContent = (
    <div
      className={`mansion-central-shell${fullscreen ? ' mansion-central-shell--fullscreen' : ''}`}
      role="region"
      aria-label={t.central.title}
    >
      <SidebarNav
        items={navItems}
        activeId={centralTab}
        collapsed={sidebarCollapsed}
        onSelect={tab => setCentralTab(tab)}
        onToggleCollapse={() => setSidebarCollapsed(v => !v)}
        footer={
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: sidebarCollapsed ? 'center' : 'space-between',
              gap: 8,
            }}
          >
            {sidebarCollapsed ? (
              <Tooltip content={`IAs conectadas: ${connectedCount}/${agents.length}`}>
                <span
                  role="status"
                  tabIndex={0}
                  aria-label={`IAs conectadas: ${connectedCount}/${agents.length}`}
                  className="mansion-status-pill"
                  style={{ cursor: 'pointer' }}
                >
                  <span
                    className="mansion-status-pill__dot"
                    style={{
                      background:
                        connectedCount > 0
                          ? 'var(--color-status-success)'
                          : 'var(--color-status-neutral)',
                    }}
                    aria-hidden="true"
                  />
                </span>
              </Tooltip>
            ) : (
              <StatusIndicator
                tone={connectedCount > 0 ? 'success' : 'neutral'}
                label={`IAs conectadas: ${connectedCount}/${agents.length}`}
              />
            )}
            {!sidebarCollapsed && centralTab !== 'conversations' && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setCentralTab('conversations')}
                aria-label="Conversar com uma IA"
              >
                Conversar
              </Button>
            )}
          </div>
        }
      />

      <div className="mansion-central-main">
        <PageHeader
          title={activeNav?.label ?? t.central.title}
          subtitle={pageSubtitle}
          left={
            centralBackStack.length > 0 ? (
              <Button size="sm" variant="ghost" onClick={navigateCentralBack}>
                ← {t.common.back}
              </Button>
            ) : undefined
          }
          actions={
            <>
              <Button
                size="sm"
                variant={totalAlerts > 0 ? 'secondary' : 'ghost'}
                onClick={() => setAlertsOpen(v => !v)}
                aria-expanded={alertsOpen}
              >
                <IconBell size={14} />
                <span>
                  {t.central.alertsTitle} ({totalAlerts})
                </span>
              </Button>
              <Button size="sm" variant="primary" onClick={() => void closeCentral()}>
                {t.central.backToMansion}
              </Button>
            </>
          }
        />

        {alertsOpen && (
          <div
            style={{
              padding: '12px clamp(16px, 2vw, 24px)',
              borderBottom: '1px solid var(--color-border-subtle)',
              background: 'var(--surface-overlay-background)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {totalAlerts === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                {t.central.noAlerts}
              </div>
            ) : (
              <>
                {pendingApprovals.map(req => (
                  <AlertBanner
                    key={req.id}
                    tone="warning"
                    action={
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => void resolveApproval(req.id, 'approve')}
                        >
                          Aprovar
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => void resolveApproval(req.id, 'reject')}
                        >
                          Rejeitar
                        </Button>
                      </div>
                    }
                  >
                    <strong>{req.agentName}:</strong> {req.preview} ({req.resource})
                  </AlertBanner>
                ))}
                {(usageSummary?.evaluations ?? []).map((ev, i) => (
                  <AlertBanner key={`${ev.limitId}-${i}`} tone="warning">
                    {ev.message}
                  </AlertBanner>
                ))}
              </>
            )}
          </div>
        )}

        <main
          className={
            centralTab === 'blueprint'
              ? 'mansion-central-scroll mansion-central-scroll--canvas'
              : 'mansion-central-scroll'
          }
        >
          {centralTab === 'overview' && <OverviewPage onNotification={onNotification} />}
          {centralTab === 'agents' && <AgentsPage onNotification={onNotification} />}
          {centralTab === 'conversations' && <AgentChatPage onNotification={onNotification} />}
          {centralTab === 'team' && <TeamWorkflowsPage onNotification={onNotification} />}
          {centralTab === 'blueprint' && <BlueprintPage onNotification={onNotification} />}
          {centralTab === 'organization' && <OrganizationPage onNotification={onNotification} />}
          {centralTab === 'tasks' && <TasksPage onNotification={onNotification} />}
          {centralTab === 'store' && <StorePage onNotification={onNotification} />}
          {centralTab === 'dependencies' && <DependenciesPage onNotification={onNotification} />}
          {centralTab === 'ai_settings' && <AISettingsPage onNotification={onNotification} />}
          {centralTab === 'permissions' && <PermissionsPage onNotification={onNotification} />}
          {centralTab === 'system' && <SystemPage onNotification={onNotification} />}
        </main>
      </div>
    </div>
  );

  if (fullscreen) {
    return <div style={{ position: 'fixed', inset: 0, pointerEvents: 'auto' }}>{shellContent}</div>;
  }

  return (
    <div
      className="mansion-central-backdrop"
      onClick={ev => {
        if (ev.target === ev.currentTarget) void closeCentral();
      }}
    >
      {shellContent}
    </div>
  );
};
