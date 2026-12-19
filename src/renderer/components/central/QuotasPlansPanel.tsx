/**
 * Cotas e Planos — AI MANSION
 * Subscription limits of each connected account, as each provider reports them, beside the
 * app's own measurement of which agents use each account (kept visibly apart).
 */

import React, { useCallback, useEffect, useState } from 'react';
import type {
  AgentConsumptionView,
  QuotaAccountView,
  QuotaLimit,
  QuotaOverview,
  QuotaThresholds,
} from '@shared/types';
import {
  AlertBanner,
  Badge,
  BarMetric,
  Button,
  EmptyState,
  LoadingState,
  PanelCard,
  StatCard,
  StatusIndicator,
} from '../ui';
import {
  ACCOUNT_STATE_META,
  AUTH_LABEL,
  LIMIT_LEVEL_LABEL,
  accountVisualState,
  formatPercent,
  formatReset,
  formatWhen,
  groupLimits,
  limitBarTone,
  limitLevel,
  summarize,
} from './quota-overview-model';

interface QuotasPlansPanelProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
  /** For tests and previews: show this overview instead of asking the main process */
  initialOverview?: QuotaOverview;
  /** For tests and previews: open every card's details */
  initialExpanded?: boolean;
}

const muted: React.CSSProperties = { fontSize: 11.5, color: 'var(--color-text-muted)' };
const secondary: React.CSSProperties = { fontSize: 12, color: 'var(--color-text-secondary)' };

const LimitRow: React.FC<{ limit: QuotaLimit; thresholds: QuotaThresholds; detailed: boolean }> = ({
  limit,
  thresholds,
  detailed,
}) => {
  const level = limitLevel(limit, thresholds);
  const reset = formatReset(limit.resetsAt);
  const known = limit.usedPercent !== undefined;
  return (
    <div
      data-testid="quota-limit"
      data-level={level}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        opacity: limit.inactive ? 0.6 : 1,
      }}
    >
      {known ? (
        <BarMetric
          label={limit.label}
          valueLabel={`${formatPercent(limit.usedPercent)} usado · ${formatPercent(limit.remainingPercent)} restante`}
          percent={limit.usedPercent!}
          tone={limitBarTone(level)}
        />
      ) : (
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
          <span style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>{limit.label}</span>
          <span style={muted}>Uso não informado pelo provedor</span>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {level !== 'normal' && level !== 'unknown' && (
          <span
            style={{
              ...muted,
              color:
                level === 'exhausted'
                  ? 'var(--color-status-error)'
                  : level === 'inactive'
                    ? 'var(--color-text-muted)'
                    : 'var(--color-status-warning)',
            }}
          >
            {LIMIT_LEVEL_LABEL[level]}
          </span>
        )}
        <span style={muted}>{reset ?? 'Renovação não informada'}</span>
      </div>
      {detailed && (Boolean(limit.modelIds?.length) || Boolean(limit.note)) && (
        <div style={{ ...muted, lineHeight: 1.45 }}>
          {limit.modelIds?.length ? <div>Modelos: {limit.modelIds.join(', ')}</div> : null}
          {limit.note ? <div>{limit.note}</div> : null}
        </div>
      )}
    </div>
  );
};

const ConsumptionList: React.FC<{ view: AgentConsumptionView | undefined }> = ({ view }) => {
  if (!view || view.totalTokens === 0) {
    return (
      <div style={muted}>
        Nenhuma execução do AI MANSION registrada nesta conta nos últimos 7 dias.
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {view.agents.slice(0, 8).map(agent => (
        <BarMetric
          key={agent.agentProfileId ?? 'none'}
          label={agent.agentName}
          valueLabel={`${agent.totalTokens.toLocaleString('pt-BR')} tokens · ${agent.sharePercent}%`}
          percent={agent.sharePercent}
        />
      ))}
    </div>
  );
};

const AccountCard: React.FC<{
  account: QuotaAccountView;
  thresholds: QuotaThresholds;
  consumption: AgentConsumptionView | undefined;
  onRefresh: (accountKey: string) => void;
  initialExpanded?: boolean;
}> = ({ account, thresholds, consumption, onRefresh, initialExpanded = false }) => {
  const [expanded, setExpanded] = useState(initialExpanded);
  const state = accountVisualState(account, thresholds);
  const meta = ACCOUNT_STATE_META[state];
  const snapshot = account.snapshot;
  const limits = snapshot?.limits ?? [];
  const groups = groupLimits(limits);
  // The overview shows the account's own windows; model groups appear when expanded or when
  // the provider only has group limits (Antigravity).
  const visible = expanded
    ? groups
    : groups.some(g => !g.group)
      ? groups.filter(g => !g.group)
      : groups;
  const hidden = limits.length - visible.reduce((sum, g) => sum + g.limits.length, 0);
  const planLabel = snapshot?.plan?.name ?? 'Plano não informado';

  return (
    <PanelCard
      title={
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {account.providerName}
          <span style={{ ...secondary, fontWeight: 400 }}>{account.accountLabel}</span>
        </span>
      }
      subtitle={
        <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <Badge tone={snapshot?.plan ? 'gold' : 'neutral'}>{planLabel}</Badge>
          <Badge tone={account.authState === 'signed_in' ? 'success' : 'neutral'}>
            {AUTH_LABEL[account.authState]}
          </Badge>
          {account.registrations.length > 1 && (
            <span style={muted}>{account.registrations.length} contas do app usam esta cota</span>
          )}
        </span>
      }
      right={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <StatusIndicator tone={meta.tone} label={meta.label} alwaysShowLabel />
          <Button
            size="sm"
            variant="ghost"
            loading={account.refreshing}
            disabled={Boolean(account.blockedReason)}
            aria-label={`Atualizar cotas de ${account.providerName}`}
            onClick={() => onRefresh(account.accountKey)}
          >
            Atualizar
          </Button>
        </div>
      }
    >
      <div data-testid="quota-account" data-account={account.accountKey} data-state={state}>
        {account.blockedReason ? (
          <div style={secondary}>{account.blockedReason}</div>
        ) : !snapshot ? (
          <div style={secondary}>
            Ainda não consultado. A primeira leitura acontece em instantes.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {(snapshot.status === 'stale' || snapshot.status === 'error') && snapshot.error && (
              <AlertBanner tone={snapshot.status === 'error' ? 'error' : 'warning'}>
                {snapshot.status === 'stale'
                  ? `Última consulta falhou: ${snapshot.error} Exibindo os últimos dados válidos.`
                  : snapshot.error}
              </AlertBanner>
            )}
            {limits.length === 0 && snapshot.status !== 'error' && (
              <div style={secondary}>Este provedor não informou limites para esta conta.</div>
            )}
            {visible.map(group => (
              <div
                key={group.group ?? 'account'}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                {group.group && (
                  <div
                    style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-secondary)' }}
                  >
                    {group.group}
                    <span style={{ ...muted, fontWeight: 400 }}>
                      {' '}
                      · cota compartilhada pelo grupo
                    </span>
                  </div>
                )}
                {group.limits.map(limit => (
                  <LimitRow
                    key={limit.id}
                    limit={limit}
                    thresholds={thresholds}
                    detailed={expanded}
                  />
                ))}
              </div>
            ))}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
                alignItems: 'center',
              }}
            >
              <span style={muted}>
                Atualizado {formatWhen(snapshot.lastUpdatedAt)} · fonte oficial
                {snapshot.status === 'partial' ? ' · dados parciais' : ''}
              </span>
              <Button
                size="sm"
                variant="ghost"
                aria-expanded={expanded}
                onClick={() => setExpanded(v => !v)}
              >
                {expanded
                  ? 'Menos detalhes'
                  : hidden > 0
                    ? `Detalhes (+${hidden} cotas)`
                    : 'Detalhes'}
              </Button>
            </div>
            {expanded && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  borderTop: '1px solid var(--color-border-subtle)',
                  paddingTop: 10,
                }}
              >
                <div style={{ ...muted, lineHeight: 1.5 }}>
                  <div>Método: {snapshot.source}</div>
                  {snapshot.lastAttemptAt && (
                    <div>Última tentativa: {formatWhen(snapshot.lastAttemptAt)}</div>
                  )}
                  {account.registrations.length > 0 && (
                    <div>Contas do app: {account.registrations.map(r => r.name).join(', ')}</div>
                  )}
                  {snapshot.notes?.map(note => (
                    <div key={note}>{note}</div>
                  ))}
                </div>
                <div>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: 'var(--color-text-secondary)',
                      marginBottom: 6,
                    }}
                  >
                    Consumo por agente
                    <span style={{ ...muted, fontWeight: 400 }}>
                      {' '}
                      · medição interna, não é a cota oficial
                    </span>
                  </div>
                  <ConsumptionList view={consumption} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </PanelCard>
  );
};

export const QuotasPlansPanel: React.FC<QuotasPlansPanelProps> = ({
  onNotification,
  initialOverview,
  initialExpanded,
}) => {
  const [overview, setOverview] = useState<QuotaOverview | null>(initialOverview ?? null);
  const [refreshingAll, setRefreshingAll] = useState(false);

  useEffect(() => {
    if (initialOverview) return;
    let alive = true;
    window.aiMansion.quotas
      .overview()
      .then(value => alive && setOverview(value))
      .catch(err => onNotification(`Não foi possível carregar as cotas: ${String(err)}`, 'error'));
    const off = window.aiMansion.quotas.onUpdated(value => setOverview(value));
    return () => {
      alive = false;
      off();
    };
  }, [initialOverview, onNotification]);

  const refreshOne = useCallback(
    (accountKey: string) => {
      window.aiMansion.quotas
        .refresh(accountKey)
        .then(result => onNotification(result.message, result.ok ? 'success' : 'warning'))
        .catch(err => onNotification(String(err), 'error'));
    },
    [onNotification]
  );

  const refreshAll = useCallback(() => {
    setRefreshingAll(true);
    window.aiMansion.quotas
      .refreshAll()
      .then(results => {
        const failed = results.filter(r => !r.ok && r.status !== 'skipped').length;
        onNotification(
          failed
            ? `${failed} conta(s) não responderam; os últimos dados válidos foram mantidos.`
            : 'Cotas atualizadas.',
          failed ? 'warning' : 'success'
        );
      })
      .catch(err => onNotification(String(err), 'error'))
      .finally(() => setRefreshingAll(false));
  }, [onNotification]);

  if (!overview) return <LoadingState label="Carregando cotas e planos..." />;
  const summary = summarize(overview);
  const minutes = Math.round(overview.refreshIntervalMs / 60_000);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="quotas-plans">
      <PanelCard
        title="Cotas e Planos"
        subtitle={`Limites informados por cada provedor. Atualização automática a cada ${minutes} min.`}
        right={
          <Button size="sm" variant="primary" loading={refreshingAll} onClick={refreshAll}>
            {refreshingAll ? 'Atualizando...' : 'Atualizar todas'}
          </Button>
        }
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: 10,
          }}
        >
          <StatCard
            label="Contas conectadas"
            value={summary.connected}
            sublabel={`de ${overview.accounts.length}`}
          />
          <StatCard label="Com cotas disponíveis" value={summary.withQuota} tone="success" />
          <StatCard
            label="Próximas do limite"
            value={summary.nearLimit}
            tone={summary.nearLimit > 0 ? 'warning' : 'gold'}
            sublabel={`a partir de ${overview.thresholds.warningPercent}%`}
          />
          <StatCard
            label="Desatualizadas ou indisponíveis"
            value={summary.staleOrUnavailable}
            tone={summary.staleOrUnavailable > 0 ? 'info' : 'gold'}
          />
          <StatCard label="Última sincronização" value={formatWhen(summary.lastSyncAt)} />
        </div>
      </PanelCard>

      {overview.accounts.length === 0 ? (
        <EmptyState
          icon="ai"
          title="Nenhuma conta para consultar"
          subtitle="Conecte o Claude Code, o Codex ou o Antigravity na Visão Geral."
        />
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))',
            gap: 14,
            alignItems: 'start',
          }}
        >
          {overview.accounts.map(account => (
            <AccountCard
              key={account.accountKey}
              account={account}
              thresholds={overview.thresholds}
              consumption={overview.consumption.find(c => c.accountKey === account.accountKey)}
              onRefresh={refreshOne}
              initialExpanded={initialExpanded}
            />
          ))}
        </div>
      )}

      {overview.unattributedTokens > 0 && (
        <div style={muted}>
          {overview.unattributedTokens.toLocaleString('pt-BR')} tokens de execuções do app não
          puderam ser ligados a uma conta e não entram no consumo por agente.
        </div>
      )}
    </div>
  );
};
