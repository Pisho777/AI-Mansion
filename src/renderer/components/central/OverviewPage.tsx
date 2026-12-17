import React from 'react';
import { useTranslation } from '../../i18n/useTranslation';
import { useMansionStore } from '../../store/useMansionStore';
import { Badge, BarMetric, Button, EmptyState, PanelCard, StatCard, StatusChip } from '../ui';

interface OverviewPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({ onNotification }) => {
  const { t } = useTranslation();
  const agents = useMansionStore(s => s.agents);
  const agentStatuses = useMansionStore(s => s.agentStatuses);
  const tasks = useMansionStore(s => s.tasks);
  const organization = useMansionStore(s => s.organization);
  const pendingApprovals = useMansionStore(s => s.pendingApprovals);
  const usageSummary = useMansionStore(s => s.usageSummary);
  const storeSnapshot = useMansionStore(s => s.storeSnapshot);
  const openCentral = useMansionStore(s => s.openCentral);
  const reconnectAgent = useMansionStore(s => s.reconnectAgent);

  const connectedAgents = agents.filter(a => {
    const st = agentStatuses[a.id] ?? a.status;
    return st !== 'offline' && st !== 'disconnected' && st !== 'error';
  }).length;

  const runningTasks = tasks.filter(task => task.status === 'running').length;
  const pendingReviews = organization?.metrics.pendingReviews ?? 0;
  const activeWorkflows = organization?.projects.filter(p => p.status === 'active').length ?? 0;

  const failedTasks = tasks.filter(task => task.status === 'failed' || task.status === 'rejected');
  const unhealthyAgents = agents.filter(a => {
    const st = agentStatuses[a.id] ?? a.status;
    return !a.healthy || st === 'error' || st === 'disconnected';
  });

  const totalCost =
    (usageSummary?.overall.confirmedCostUsd ?? 0) + (usageSummary?.overall.estimatedCostUsd ?? 0);
  const maxProviderTokens = Math.max(
    1,
    ...(usageSummary?.byProvider.map(p => p.totalTokens) ?? [1])
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* KPI Grid — Every card jumps to the corresponding real management section */}
      <div className="mansion-grid-kpi">
        <StatCard
          label={t.central.overview.activeAgents}
          value={`${connectedAgents} / ${agents.length}`}
          tone={connectedAgents > 0 ? 'success' : 'warning'}
          sublabel={t.central.overview.openInTab}
          onClick={() => openCentral('agents')}
        />
        <StatCard
          label={t.central.overview.runningTasks}
          value={runningTasks}
          tone="info"
          sublabel={`${tasks.length} total`}
          onClick={() => openCentral('tasks')}
        />
        <StatCard
          label={t.central.overview.pendingReviews}
          value={pendingReviews}
          tone={pendingReviews > 0 ? 'warning' : 'success'}
          sublabel={t.central.overview.openInTab}
          onClick={() => openCentral('organization')}
        />
        <StatCard
          label={t.central.overview.pendingApprovals}
          value={pendingApprovals.length}
          tone={pendingApprovals.length > 0 ? 'danger' : 'success'}
          sublabel={t.central.overview.openInTab}
          onClick={() => openCentral('tasks')}
        />
        <StatCard
          label={t.central.overview.workflowRuns}
          value={activeWorkflows}
          tone="gold"
          onClick={() => openCentral('organization')}
        />
        <StatCard
          label={t.central.overview.tokensTotal}
          value={(usageSummary?.overall.totalTokens ?? 0).toLocaleString()}
          tone="info"
          sublabel={`Local: ${(usageSummary?.overall.localTokens ?? 0).toLocaleString()}`}
          onClick={() => openCentral('ai_settings', null, undefined, 'usage')}
        />
        <StatCard
          label={t.central.overview.estimatedCost}
          value={`$${totalCost.toFixed(4)}`}
          tone="gold"
          sublabel={`Conf: $${(usageSummary?.overall.confirmedCostUsd ?? 0).toFixed(4)} • Est: $${(usageSummary?.overall.estimatedCostUsd ?? 0).toFixed(4)}`}
          onClick={() => openCentral('ai_settings', null, undefined, 'usage')}
        />
        <StatCard
          label={t.central.overview.walletCredits}
          value={`${storeSnapshot?.wallet.balanceCredits ?? 0} ${t.common.credits}`}
          tone="gold"
          onClick={() => openCentral('store')}
        />
      </div>

      {/* Quick Actions */}
      <PanelCard title={t.central.overview.quickActions}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Button variant="primary" onClick={() => openCentral('agents')}>
            {t.central.tabs.agents}
          </Button>
          <Button onClick={() => openCentral('tasks')}>{t.central.tasks.newTask}</Button>
          <Button onClick={() => openCentral('organization')}>{t.central.tabs.organization}</Button>
          <Button onClick={() => openCentral('store')}>{t.central.tabs.store}</Button>
          <Button onClick={() => openCentral('ai_settings', null, undefined, 'providers')}>
            {t.central.tabs.aiSettings}
          </Button>
        </div>
      </PanelCard>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          gap: 16,
        }}
      >
        {/* Recent Errors & Disconnected Adapters */}
        <PanelCard
          title={t.central.overview.recentErrors}
          right={
            <Badge tone={failedTasks.length + unhealthyAgents.length > 0 ? 'warning' : 'success'}>
              {failedTasks.length + unhealthyAgents.length}
            </Badge>
          }
        >
          {failedTasks.length === 0 && unhealthyAgents.length === 0 ? (
            <EmptyState icon="check" title={t.central.overview.noRecentErrors} />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {unhealthyAgents.map(a => (
                <div
                  key={a.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--color-status-error-bg)',
                    border: '1px solid rgba(215, 109, 112, 0.32)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 700 }}>{a.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      <StatusChip status={agentStatuses[a.id] ?? a.status} connected={false} />
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() =>
                      void reconnectAgent(a.id).then(r =>
                        onNotification(
                          r.success ? `${a.name} reconectado` : (r.error ?? 'Falha ao reconectar'),
                          r.success ? 'success' : 'warning'
                        )
                      )
                    }
                  >
                    Reconectar
                  </Button>
                </div>
              ))}
              {failedTasks.slice(0, 4).map(task => (
                <div
                  key={task.id}
                  onClick={() => openCentral('tasks')}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter') openCentral('tasks');
                  }}
                  style={{
                    cursor: 'pointer',
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--color-status-warning-bg)',
                    border: '1px solid rgba(217, 164, 65, 0.32)',
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{task.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {t.central.tasks.statuses[
                      task.status as keyof typeof t.central.tasks.statuses
                    ] ?? task.status}{' '}
                    • {task.assignee ?? 'sem agente'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </PanelCard>

        {/* Recent Provider Usage */}
        <PanelCard
          title={t.central.overview.recentUsage}
          right={
            <Button size="sm" onClick={() => openCentral('ai_settings', null, undefined, 'usage')}>
              {t.central.overview.openInTab}
            </Button>
          }
        >
          {!usageSummary || usageSummary.byProvider.length === 0 ? (
            <EmptyState
              icon="chart"
              title="Nenhum uso registrado ainda"
              subtitle="Quando uma IA responder pela Central ou pelo mundo, o consumo por provedor aparece aqui."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {usageSummary.byProvider.slice(0, 6).map(bucket => (
                <BarMetric
                  key={bucket.key}
                  label={bucket.label}
                  valueLabel={`${bucket.totalTokens.toLocaleString()} tok • ${
                    bucket.isLocalOnly
                      ? '$0 local'
                      : `$${(bucket.confirmedCostUsd + bucket.estimatedCostUsd).toFixed(4)}`
                  }`}
                  percent={(bucket.totalTokens / maxProviderTokens) * 100}
                  tone={bucket.isLocalOnly ? 'success' : 'gold'}
                />
              ))}
            </div>
          )}
        </PanelCard>
      </div>
    </div>
  );
};
