/**
 * Agent activity panel — Central (OBS-ACTIVITY-01).
 * What the agent is really doing, from the persisted timeline and the live summary:
 * task, current tool, working directory, files, approvals, last event. Works with or
 * without an open conversation. Read-only: opens nothing and runs nothing.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { AgentActivityEvent, AgentActivitySummary } from '@shared/types/activity';
import { Badge, EmptyState, PanelCard, type BadgeTone } from '../ui';
import {
  DISPLAY_STATE_LABEL,
  KIND_LABEL,
  belongsTo,
  formatClock,
  formatDuration,
  kindTone,
  mergeActivity,
  reliabilityLabel,
  type ActivityTone,
} from './activity-panel-model';

const toBadge = (tone: ActivityTone): BadgeTone => (tone === 'error' ? 'danger' : tone);

interface AgentActivityPanelProps {
  profileId: string | null;
  characterId: string;
  agentName: string;
}

const sectionTitle: React.CSSProperties = {
  fontSize: 11,
  letterSpacing: 0.6,
  textTransform: 'uppercase',
  color: 'var(--color-text-muted)',
  margin: '0 0 6px',
};

const row: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '64px 1fr',
  gap: 8,
  padding: '5px 0',
  borderBottom: '1px solid var(--color-border-subtle)',
  fontSize: 12,
};

export const AgentActivityPanel: React.FC<AgentActivityPanelProps> = ({
  profileId,
  characterId,
  agentName,
}) => {
  const [events, setEvents] = useState<AgentActivityEvent[]>([]);
  const [summary, setSummary] = useState<AgentActivitySummary | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Optional at runtime: tests and older preloads have no `activity` bridge.
  const api =
    typeof window !== 'undefined'
      ? (window.aiMansion as Partial<Window['aiMansion']> | undefined)?.activity
      : undefined;
  const target = useMemo(() => ({ profileId, characterId }), [profileId, characterId]);

  const refreshSummary = useCallback(async () => {
    if (!api) return;
    const s = await api.summary(profileId ? { profileId } : { characterId });
    setSummary(s);
  }, [api, profileId, characterId]);

  useEffect(() => {
    if (!api) return undefined;
    const life = { alive: true };
    void (async () => {
      const page = await api.list(
        profileId ? { profileId, limit: 200 } : { characterId, limit: 200 }
      );
      if (!life.alive) return;
      setEvents(page.events);
      await refreshSummary();
      setLoaded(true);
    })();
    let pending: ReturnType<typeof setTimeout> | null = null;
    const off = api.onAppended(ev => {
      if (!belongsTo(ev, target)) return;
      setEvents(list => mergeActivity(list, ev));
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => void refreshSummary(), 250);
    });
    // The summary also ages (stale flag, recent completion): refresh it slowly.
    const timer = setInterval(() => void refreshSummary(), 15_000);
    return () => {
      life.alive = false;
      off();
      clearInterval(timer);
      if (pending) clearTimeout(pending);
    };
  }, [api, profileId, characterId, target, refreshSummary]);

  if (!api) {
    return (
      <EmptyState
        icon="tasks"
        title="Atividade indisponível"
        subtitle="A ponte do app não está ativa."
      />
    );
  }

  const state = summary ? DISPLAY_STATE_LABEL[summary.displayState] : null;
  const recent = [...events].reverse();

  return (
    <div
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', gap: 12 }}
    >
      <PanelCard
        title={`${agentName} — Atividade`}
        right={
          state ? (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <Badge tone={toBadge(state.tone)}>{state.label}</Badge>
              {summary?.stateReliability === 'inferred' && <Badge>estado inferido</Badge>}
              {summary?.stale && <Badge tone="warning">desatualizado</Badge>}
            </div>
          ) : null
        }
      >
        {!loaded ? (
          <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
            Carregando atividade…
          </div>
        ) : recent.length === 0 ? (
          <EmptyState
            icon="tasks"
            title="Nenhuma atividade registrada"
            subtitle="Quando este agente receber uma tarefa ou usar uma ferramenta, os eventos reais aparecem aqui."
          />
        ) : (
          <div
            role="list"
            aria-label="Linha do tempo de atividade"
            style={{ maxHeight: 520, overflowY: 'auto' }}
          >
            {recent.map(ev => {
              const rel = reliabilityLabel(ev.reliability);
              const dur = formatDuration(ev.durationMs);
              return (
                <div role="listitem" key={ev.id} style={row}>
                  <span
                    style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}
                  >
                    {formatClock(ev.timestamp)}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span
                      style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <Badge tone={toBadge(kindTone(ev.kind))}>{KIND_LABEL[ev.kind]}</Badge>
                      {ev.toolName && <code style={{ fontSize: 11 }}>{ev.toolName}</code>}
                      {dur && <span style={{ color: 'var(--color-text-muted)' }}>{dur}</span>}
                      {ev.exitCode !== null && (
                        <Badge tone={ev.exitCode === 0 ? 'success' : 'danger'}>
                          saída {ev.exitCode}
                        </Badge>
                      )}
                      {rel && <Badge>{rel}</Badge>}
                    </span>
                    {ev.summary && (
                      <span
                        style={{
                          display: 'block',
                          color: 'var(--color-text-secondary)',
                          marginTop: 2,
                          overflowWrap: 'anywhere',
                        }}
                      >
                        {ev.summary}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </PanelCard>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
        <PanelCard title="Execução">
          {summary?.currentTask ? (
            <div style={{ fontSize: 12, display: 'grid', gap: 4 }}>
              <strong style={{ fontSize: 13 }}>{summary.currentTask.title}</strong>
              <span style={{ color: 'var(--color-text-secondary)' }}>
                Estado da tarefa: {summary.currentTask.status}
              </span>
              {summary.currentTask.expectedOutput && (
                <span style={{ color: 'var(--color-text-secondary)' }}>
                  Resultado esperado: {summary.currentTask.expectedOutput}
                </span>
              )}
              {summary.currentTask.dependencies.length > 0 && (
                <span style={{ color: 'var(--color-text-muted)' }}>
                  Dependências: {summary.currentTask.dependencies.length}
                </span>
              )}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
              Sem tarefa em andamento.
            </div>
          )}
          <div style={{ marginTop: 10, fontSize: 12, display: 'grid', gap: 4 }}>
            <span>
              Ferramenta atual:{' '}
              {summary?.activeTool ? (
                <code>{summary.activeTool.name}</code>
              ) : (
                <span style={{ color: 'var(--color-text-muted)' }}>nenhuma</span>
              )}
            </span>
            <span>Etapas concluídas nesta execução: {summary?.completedSteps ?? 0}</span>
            {summary?.lastEvent && (
              <span style={{ color: 'var(--color-text-secondary)' }}>
                Último evento: {formatClock(summary.lastEvent.timestamp)} ·{' '}
                {KIND_LABEL[summary.lastEvent.kind]}
              </span>
            )}
            {summary && summary.pendingApprovals.length > 0 && (
              <span style={{ color: 'var(--color-status-warning)' }}>
                {summary.pendingApprovals.length} aprovação(ões) pendente(s):{' '}
                {summary.pendingApprovals.map(a => a.tool).join(', ')}
              </span>
            )}
          </div>
        </PanelCard>

        <PanelCard title="Arquivos">
          <p style={sectionTitle}>Diretório de trabalho</p>
          <div style={{ fontSize: 12, fontFamily: 'var(--font-mono)', overflowWrap: 'anywhere' }}>
            {summary?.cwd ?? (
              <span style={{ color: 'var(--color-text-muted)' }}>não informado</span>
            )}
          </div>
          <p style={{ ...sectionTitle, marginTop: 10 }}>Acessados recentemente</p>
          {summary && summary.files.length > 0 ? (
            <div style={{ display: 'grid', gap: 3, maxHeight: 220, overflowY: 'auto' }}>
              {summary.files.map(f => (
                <div
                  key={f.path}
                  style={{ display: 'flex', gap: 6, fontSize: 12, alignItems: 'baseline' }}
                >
                  <Badge tone={f.op === 'write' ? 'gold' : f.op === 'delete' ? 'danger' : 'info'}>
                    {f.op === 'write'
                      ? 'alterado'
                      : f.op === 'delete'
                        ? 'removido'
                        : f.op === 'read'
                          ? 'lido'
                          : 'usado'}
                  </Badge>
                  <code style={{ overflowWrap: 'anywhere', flex: 1 }}>{f.path}</code>
                  <span style={{ color: 'var(--color-text-muted)' }}>{formatClock(f.lastAt)}</span>
                  {f.reliability === 'inferred' && <Badge>inferido</Badge>}
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
              Nenhum arquivo informado.
            </div>
          )}
        </PanelCard>

        {summary && summary.providerLimitations.length > 0 && (
          <PanelCard title="O que este provedor informa">
            <ul
              style={{
                margin: 0,
                paddingLeft: 16,
                fontSize: 12,
                color: 'var(--color-text-secondary)',
              }}
            >
              {summary.providerLimitations.map(l => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </PanelCard>
        )}
      </div>
    </div>
  );
};
