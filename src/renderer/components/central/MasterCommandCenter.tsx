import React, { useState } from 'react';
import { useTranslation } from '../../i18n/useTranslation';
import { useMansionStore, type CentralTabId } from '../../store/useMansionStore';
import { Badge, Breadcrumbs, Button, TabsBar, type TabOption } from '../ui';
import { AgentChatPage } from './AgentChatPage';
import { AgentsPage } from './AgentsPage';
import { AISettingsPage } from './AISettingsPage';
import { OrganizationPage } from './OrganizationPage';
import { OverviewPage } from './OverviewPage';
import { StorePage } from './StorePage';
import { TasksPage } from './TasksPage';
import { PermissionsPage } from './PermissionsPage';
import { SystemPage } from './SystemPage';
import { TeamWorkflowsPage } from './TeamWorkflowsPage';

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
  const companionMode = useMansionStore(s => s.companionMode);
  const characters = useMansionStore(s => s.characters);
  const pendingApprovals = useMansionStore(s => s.pendingApprovals);
  const usageSummary = useMansionStore(s => s.usageSummary);
  const tasks = useMansionStore(s => s.tasks);
  const agents = useMansionStore(s => s.agents);
  const resolveApproval = useMansionStore(s => s.resolveApproval);
  const setCentralTab = useMansionStore(s => s.setCentralTab);
  const navigateCentralBack = useMansionStore(s => s.navigateCentralBack);
  const closeCentral = useMansionStore(s => s.closeCentral);
  const openCentral = useMansionStore(s => s.openCentral);

  const [alertsOpen, setAlertsOpen] = useState(false);

  if (!centralOpen && !fullscreen) return null;

  const tabs: Array<TabOption<CentralTabId>> = [
    { id: 'overview', label: t.central.tabs.overview, icon: 'overview' },
    { id: 'agents', label: t.central.tabs.agents, badge: characters.length, icon: 'agents' },
    { id: 'conversations', label: t.central.tabs.conversations, icon: 'conversations' },
    { id: 'team', label: t.central.tabs.team, icon: 'team' },
    { id: 'organization', label: t.central.tabs.organization, icon: 'organization' },
    { id: 'tasks', label: t.central.tabs.tasks, badge: tasks.length, icon: 'tasks' },
    { id: 'store', label: t.central.tabs.store, icon: 'store' },
    { id: 'ai_settings', label: t.central.tabs.aiSettings, icon: 'ai' },
    { id: 'permissions', label: t.central.tabs.permissions, icon: 'permissions' },
    { id: 'system', label: t.central.tabs.system, icon: 'system' },
  ];

  const selectedChar = characters.find(c => c.id === centralAgentId);
  const breadcrumbs: Array<{ label: string; onClick?: () => void }> = [
    { label: t.central.title, onClick: () => openCentral('overview') },
    {
      label: tabs.find(tb => tb.id === centralTab)?.label ?? centralTab,
      onClick: () => setCentralTab(centralTab),
    },
  ];
  if (centralTab === 'agents' && selectedChar) {
    breadcrumbs.push({ label: selectedChar.name });
    breadcrumbs.push({
      label: t.central.agents.subtabs[agentDetailSubtab],
    });
  }

  const totalAlerts = pendingApprovals.length + (usageSummary?.evaluations.length ?? 0);
  const connectedCount = agents.filter(a => a.healthy).length;

  const shellContent = (
    <div
      className={`mansion-central-shell${fullscreen ? ' mansion-central-shell--fullscreen' : ''}`}
      role="region"
      aria-label={t.central.title}
    >
      {/* Top Unified Header */}
      <header
        style={{
          padding: '14px 20px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'rgba(11, 13, 20, 0.85)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            {centralBackStack.length > 0 && (
              <Button size="sm" onClick={navigateCentralBack}>
                ← {t.common.back}
              </Button>
            )}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--accent-gold-bright)' }}>
                  {t.central.title}
                </h1>
                {companionMode && <Badge tone="gold">{t.central.companionBadge}</Badge>}
              </div>
              <Breadcrumbs items={breadcrumbs} />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Badge tone={connectedCount > 0 ? 'success' : 'neutral'}>
              IA: {connectedCount}/{agents.length}
            </Badge>
            {centralTab !== 'conversations' && (
              <Button size="sm" variant="indigo" onClick={() => setCentralTab('conversations')}>
                Conversar com uma IA
              </Button>
            )}
            <Button
              size="sm"
              variant={totalAlerts > 0 ? 'primary' : 'default'}
              onClick={() => setAlertsOpen(v => !v)}
            >
              {t.central.alertsTitle} ({totalAlerts})
            </Button>
            <Button size="sm" variant="primary" onClick={() => void closeCentral()}>
              {t.central.backToMansion}
            </Button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <TabsBar active={centralTab} onChange={tab => setCentralTab(tab)} tabs={tabs} />

        {/* Collapsible Alerts Drawer */}
        {alertsOpen && (
          <div
            style={{
              padding: 12,
              borderRadius: 10,
              background: 'rgba(24, 28, 43, 0.96)',
              border: '1px solid var(--border-gold)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {totalAlerts === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {t.central.noAlerts}
              </div>
            ) : (
              <>
                {pendingApprovals.map(req => (
                  <div
                    key={req.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'rgba(251, 191, 36, 0.12)',
                      border: '1px solid rgba(251, 191, 36, 0.35)',
                    }}
                  >
                    <div style={{ fontSize: 12 }}>
                      <strong>{req.agentName}:</strong> {req.preview} ({req.resource})
                    </div>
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
                  </div>
                ))}
                {(usageSummary?.evaluations ?? []).map((ev, i) => (
                  <div
                    key={`${ev.limitId}-${i}`}
                    style={{ fontSize: 12, color: 'var(--status-warning)' }}
                  >
                    • {ev.message}
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </header>

      {/* Main Scrollable Content Area */}
      <main className="mansion-central-scroll">
        {centralTab === 'overview' && <OverviewPage onNotification={onNotification} />}
        {centralTab === 'agents' && <AgentsPage onNotification={onNotification} />}
        {centralTab === 'conversations' && <AgentChatPage onNotification={onNotification} />}
        {centralTab === 'team' && <TeamWorkflowsPage onNotification={onNotification} />}
        {centralTab === 'organization' && <OrganizationPage onNotification={onNotification} />}
        {centralTab === 'tasks' && <TasksPage onNotification={onNotification} />}
        {centralTab === 'store' && <StorePage onNotification={onNotification} />}
        {centralTab === 'ai_settings' && <AISettingsPage onNotification={onNotification} />}
        {centralTab === 'permissions' && <PermissionsPage onNotification={onNotification} />}
        {centralTab === 'system' && <SystemPage onNotification={onNotification} />}
      </main>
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
