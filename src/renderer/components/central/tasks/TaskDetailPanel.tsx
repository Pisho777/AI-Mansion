import React, { useMemo, useState } from 'react';
import type { Task } from '@shared/types';
import { useTranslation } from '../../../i18n/useTranslation';
import { useMansionStore } from '../../../store/useMansionStore';
import { Badge, Button } from '../../ui';
import { getBucketTone, resolveTaskBucket } from './run-flow-model';

/** Everything about one task: what it must do, actions, attempts, deliverables and reviews. */
export const TaskDetailPanel: React.FC<{ task: Task }> = ({ task }) => {
  const { t } = useTranslation();
  const tasks = useMansionStore(s => s.tasks);
  const organization = useMansionStore(s => s.organization);
  const orchestrationExecutions = useMansionStore(s => s.orchestrationExecutions);
  const orchestrationMessages = useMansionStore(s => s.orchestrationMessages);
  const orchestrationValidations = useMansionStore(s => s.orchestrationValidations);
  const runTask = useMansionStore(s => s.runTask);
  const cancelTask = useMansionStore(s => s.cancelTask);
  const reviewTask = useMansionStore(s => s.reviewTask);
  const [expandedDeliverableIds, setExpandedDeliverableIds] = useState<Record<string, boolean>>({});
  const tasksMap = useMemo(() => new Map(tasks.map(tk => [tk.id, tk])), [tasks]);

  const selectedExecutions = useMemo(
    () => orchestrationExecutions.filter(ex => ex.taskId === task.id),
    [orchestrationExecutions, task]
  );

  const selectedDeliverables = useMemo(
    () => organization?.deliverables.filter(d => d.taskId === task.id) ?? [],
    [organization, task]
  );

  const selectedValidations = useMemo(
    () => orchestrationValidations.filter(v => v.taskId === task.id),
    [orchestrationValidations, task]
  );

  const selectedMessages = useMemo(
    () => orchestrationMessages.filter(m => m.taskId === task.id),
    [orchestrationMessages, task]
  );

  const selectedHandoffs = useMemo(
    () =>
      organization?.handoffs.filter(h => h.toTaskId === task.id || h.fromTaskId === task.id) ?? [],
    [organization, task]
  );

  const waitingReason = useMemo(() => {
    const raw = task.waitingAvailabilityReason ?? task.metadata.waitingAvailabilityReason;
    return typeof raw === 'string' && raw.trim().length > 0 ? raw : undefined;
  }, [task]);

  // The CEO's last decision after a provider failure (timeout, outage, quota): cause and choice.
  const ceoFailover = useMemo(() => {
    const raw = task.metadata.ceoFailover as
      { summary?: unknown; reason?: unknown; considered?: unknown; at?: unknown } | undefined;
    if (!raw || typeof raw.summary !== 'string') return undefined;
    return {
      summary: raw.summary,
      reason: typeof raw.reason === 'string' ? raw.reason : '',
      considered: Array.isArray(raw.considered)
        ? raw.considered.filter((c): c is string => typeof c === 'string')
        : [],
      at: typeof raw.at === 'number' ? raw.at : undefined,
    };
  }, [task]);

  // The model the CEO chose for this step (task demand + quotas).
  const ceoRoute = useMemo(() => {
    const raw = task.metadata.ceoRoute as { modelId?: unknown; reason?: unknown } | undefined;
    if (!raw || typeof raw.reason !== 'string') return undefined;
    return {
      model: typeof raw.modelId === 'string' ? raw.modelId : 'padrão da conta',
      reason: raw.reason,
    };
  }, [task]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <Badge tone={getBucketTone(resolveTaskBucket(task, tasksMap))}>
          {t.central.tasks.statuses[resolveTaskBucket(task, tasksMap)] ?? task.status}
        </Badge>
        <Badge tone="gold">Prioridade: {task.priority}</Badge>
        {task.assignee && <Badge tone="info">{task.assignee}</Badge>}
        {task.workflowStepKey && <Badge>Etapa: {task.workflowStepKey}</Badge>}
      </div>

      <div style={{ fontSize: 13, color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
        {task.description}
      </div>

      {waitingReason && (
        <div
          style={{
            padding: 10,
            borderRadius: 8,
            background: 'var(--color-status-warning-bg)',
            border: '1px solid rgba(217, 164, 65, 0.38)',
            fontSize: 12,
            color: 'var(--color-status-warning)',
          }}
        >
          <strong>Aguardando agente elegível / disponível:</strong> {waitingReason}
        </div>
      )}

      {ceoRoute && (
        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          <strong>Modelo escolhido pelo CEO:</strong> {ceoRoute.model}. {ceoRoute.reason}
        </div>
      )}

      {ceoFailover && (
        <div
          style={{
            padding: 10,
            borderRadius: 8,
            background: 'var(--color-status-info-bg, rgba(80, 140, 220, 0.12))',
            border: '1px solid rgba(80, 140, 220, 0.35)',
            fontSize: 12,
            color: 'var(--text-primary)',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <strong>
            Queda no provedor
            {ceoFailover.at ? ` · ${new Date(ceoFailover.at).toLocaleTimeString()}` : ''}
          </strong>
          <span>{ceoFailover.summary}</span>
          {ceoFailover.reason && (
            <span>
              <strong>Decisão do CEO:</strong> {ceoFailover.reason}
            </span>
          )}
          {ceoFailover.considered.length > 0 && (
            <span style={{ color: 'var(--text-secondary)' }}>
              Descartado: {ceoFailover.considered.join('; ')}
            </span>
          )}
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {(task.status === 'pending' || task.status === 'assigned') && (
          <Button size="sm" variant="primary" onClick={() => void runTask(task.id)}>
            Executar Agora
          </Button>
        )}
        {task.status === 'running' && (
          <Button size="sm" variant="danger" onClick={() => void cancelTask(task.id)}>
            Cancelar Execução
          </Button>
        )}
        {(task.reviewStatus === 'pending_review' ||
          task.reviewStatus === 'escalated' ||
          task.status === 'waiting_approval' ||
          task.metadata.inReview === true) && (
          <>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void reviewTask(task.id, 'approve', 'Aprovado na Central')}
            >
              Aprovar Entrega
            </Button>
            <Button
              size="sm"
              onClick={() => void reviewTask(task.id, 'request_revision', 'Revisão solicitada')}
            >
              Solicitar Revisão
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => void reviewTask(task.id, 'reject', 'Rejeitado na Central')}
            >
              Rejeitar
            </Button>
          </>
        )}
      </div>

      {/* Dependencies */}
      {task.dependencies.length > 0 && (
        <div>
          <strong style={{ fontSize: 12 }}>{t.central.tasks.dependenciesTitle}</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {task.dependencies.map(depId => (
              <Badge key={depId}>
                {tasksMap.get(depId)?.title ?? depId.slice(0, 10)} (
                {tasksMap.get(depId)?.status ?? '?'})
              </Badge>
            ))}
          </div>
        </div>
      )}

      {/* Executions (Explicitly separated from persistent Task!) */}
      <div
        style={{
          padding: 12,
          borderRadius: 10,
          background: 'var(--surface-input-background)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent-gold-bright)' }}>
          {t.central.tasks.executionsTitle} ({selectedExecutions.length})
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 8 }}>
          {t.central.tasks.executionsSubtitle}
        </div>
        {selectedExecutions.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t.common.noResults}</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {selectedExecutions.map(ex => (
              <div
                key={ex.executionId}
                style={{
                  padding: 8,
                  borderRadius: 6,
                  background: 'rgba(255,255,255,0.03)',
                  fontSize: 12,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>
                    Tentativa #{ex.attempt} • {ex.agentId}
                  </strong>
                  <Badge>{ex.status}</Badge>
                </div>
                {ex.error && (
                  <div style={{ color: 'var(--status-danger)', marginTop: 4 }}>{ex.error}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Production Pipeline & Handoffs */}
      {selectedHandoffs.length > 0 && (
        <div
          style={{
            padding: 12,
            borderRadius: 10,
            background: 'var(--surface-input-background)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <strong style={{ fontSize: 12.5, color: 'var(--accent-gold-bright)' }}>
            Passagens entre etapas
          </strong>
          {selectedHandoffs.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
              {selectedHandoffs.map(h => (
                <div
                  key={h.id}
                  style={{
                    padding: 7,
                    borderRadius: 6,
                    background: 'rgba(255,255,255,0.03)',
                    fontSize: 11.5,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>
                      {h.fromStepKey ?? h.fromTaskId.slice(0, 8)} →{' '}
                      {h.toStepKey ?? h.toTaskId.slice(0, 8)}
                    </strong>
                    <Badge>{h.status}</Badge>
                  </div>
                  <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                    {h.resultSummary}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Deliverables */}
      <div>
        <strong style={{ fontSize: 12.5 }}>{t.central.tasks.deliverablesTitle}</strong>
        {selectedDeliverables.length === 0 && !task.result?.output ? (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
            {t.common.none}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
            {selectedDeliverables.map(deliv => {
              const isExpanded = Boolean(expandedDeliverableIds[deliv.id]);
              return (
                <div
                  key={deliv.id}
                  style={{
                    padding: 8,
                    borderRadius: 8,
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: 12,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <div>
                      <strong>Versão v{deliv.version}</strong>{' '}
                      {deliv.status && <Badge>{deliv.status}</Badge>} · {deliv.adapterId}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDeliverableIds(prev => ({
                          ...prev,
                          [deliv.id]: !isExpanded,
                        }))
                      }
                      style={{
                        padding: '2px 8px',
                        borderRadius: 4,
                        border: '1px solid var(--border-subtle)',
                        background: 'transparent',
                        color: 'var(--text-secondary)',
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      {isExpanded ? 'Recolher' : 'Ver entrega completa'}
                    </button>
                  </div>
                  <div style={{ marginTop: 4, color: 'var(--text-secondary)' }}>
                    {deliv.summary ?? deliv.output.slice(0, 180)}
                  </div>
                  {isExpanded && (
                    <pre
                      style={{
                        marginTop: 6,
                        padding: 8,
                        borderRadius: 6,
                        background: 'var(--surface-input-background)',
                        whiteSpace: 'pre-wrap',
                        fontSize: 11.5,
                        maxHeight: 240,
                        overflowY: 'auto',
                      }}
                    >
                      {deliv.output}
                    </pre>
                  )}
                </div>
              );
            })}
            {task.result?.output && (
              <pre
                style={{
                  padding: 10,
                  borderRadius: 8,
                  background: 'var(--surface-input-background)',
                  whiteSpace: 'pre-wrap',
                  fontSize: 11.5,
                  maxHeight: 220,
                  overflowY: 'auto',
                }}
              >
                {task.result.output}
              </pre>
            )}
          </div>
        )}
      </div>

      {/* Validations & Inter-Agent Messages */}
      {(selectedValidations.length > 0 || selectedMessages.length > 0) && (
        <div>
          <strong style={{ fontSize: 12.5 }}>{t.central.tasks.reviewsTitle}</strong>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
            {selectedValidations.map(v => (
              <div key={v.id} style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                [{v.status}] {v.commandId} ({v.durationMs}ms)
              </div>
            ))}
            {selectedMessages.slice(0, 8).map(m => (
              <div key={m.id} style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {m.fromAgentId} → {m.toAgentId}: {m.content}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
