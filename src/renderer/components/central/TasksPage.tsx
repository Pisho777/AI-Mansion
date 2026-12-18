import React, { useMemo, useState } from 'react';
import type { Task } from '@shared/types';
import { useTranslation } from '../../i18n/useTranslation';
import { useMansionStore } from '../../store/useMansionStore';
import { Badge, Button, EmptyState, FormField, PanelCard, type BadgeTone } from '../ui';

interface TasksPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

type CanonicalTaskBucket =
  | 'pending'
  | 'assigned'
  | 'blocked'
  | 'running'
  | 'waiting_approval'
  | 'in_review'
  | 'completed'
  | 'failed'
  | 'rejected'
  | 'cancelled';

function resolveTaskBucket(task: Task, allTasks: Map<string, Task>): CanonicalTaskBucket {
  if (task.status === 'running') return 'running';
  if (task.status === 'waiting_approval') return 'waiting_approval';
  if (task.status === 'pending' && task.metadata.inReview === true) return 'in_review';
  if (task.status === 'completed') return 'completed';
  if (task.status === 'rejected') return 'rejected';
  if (task.status === 'cancelled') return 'cancelled';
  if (task.status === 'failed') return 'failed';
  const waitingOnDeps = task.dependencies.some(
    depId => allTasks.get(depId)?.status !== 'completed'
  );
  if (
    waitingOnDeps ||
    (Array.isArray(task.metadata.blockedByDependency) &&
      task.metadata.blockedByDependency.length > 0)
  ) {
    return 'blocked';
  }
  return task.status === 'assigned' ? 'assigned' : 'pending';
}

function getBucketTone(bucket: CanonicalTaskBucket): BadgeTone {
  switch (bucket) {
    case 'completed':
      return 'success';
    case 'running':
      return 'info';
    case 'waiting_approval':
    case 'in_review':
    case 'blocked':
      return 'warning';
    case 'failed':
    case 'rejected':
      return 'danger';
    default:
      return 'neutral';
  }
}

export const TasksPage: React.FC<TasksPageProps> = ({ onNotification }) => {
  const { t } = useTranslation();
  const tasks = useMansionStore(s => s.tasks);
  const agents = useMansionStore(s => s.agents);
  const organization = useMansionStore(s => s.organization);
  const orchestrationExecutions = useMansionStore(s => s.orchestrationExecutions);
  const orchestrationMessages = useMansionStore(s => s.orchestrationMessages);
  const orchestrationValidations = useMansionStore(s => s.orchestrationValidations);

  const createTask = useMansionStore(s => s.createTask);
  const submitOrchestrationGoal = useMansionStore(s => s.submitOrchestrationGoal);
  const runTask = useMansionStore(s => s.runTask);
  const cancelTask = useMansionStore(s => s.cancelTask);
  const reviewTask = useMansionStore(s => s.reviewTask);
  const refreshOrchestration = useMansionStore(s => s.refreshOrchestration);

  const [statusFilter, setStatusFilter] = useState<'all' | CanonicalTaskBucket>('all');
  const [search, setSearch] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(tasks[0]?.id ?? null);
  const [expandedDeliverableIds, setExpandedDeliverableIds] = useState<Record<string, boolean>>({});

  const [showNewForm, setShowNewForm] = useState(false);
  const [goalMode, setGoalMode] = useState(true);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'critical'>('normal');
  const [assignee, setAssignee] = useState(agents[0]?.id ?? 'hermes');
  const [submitting, setSubmitting] = useState(false);

  const tasksMap = useMemo(() => new Map(tasks.map(tk => [tk.id, tk])), [tasks]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter(tk => {
      const bucket = resolveTaskBucket(tk, tasksMap);
      if (statusFilter !== 'all' && bucket !== statusFilter) return false;
      if (!q) return true;
      return (
        tk.title.toLowerCase().includes(q) ||
        tk.description.toLowerCase().includes(q) ||
        (tk.assignee ?? '').toLowerCase().includes(q)
      );
    });
  }, [tasks, tasksMap, statusFilter, search]);

  const selectedTask = useMemo(
    () => tasks.find(tk => tk.id === selectedTaskId) ?? filteredTasks[0] ?? null,
    [tasks, selectedTaskId, filteredTasks]
  );

  const selectedExecutions = useMemo(
    () => (selectedTask ? orchestrationExecutions.filter(ex => ex.taskId === selectedTask.id) : []),
    [orchestrationExecutions, selectedTask]
  );

  const selectedDeliverables = useMemo(
    () =>
      selectedTask && organization
        ? organization.deliverables.filter(d => d.taskId === selectedTask.id)
        : [],
    [organization, selectedTask]
  );

  const selectedValidations = useMemo(
    () => (selectedTask ? orchestrationValidations.filter(v => v.taskId === selectedTask.id) : []),
    [orchestrationValidations, selectedTask]
  );

  const selectedMessages = useMemo(
    () => (selectedTask ? orchestrationMessages.filter(m => m.taskId === selectedTask.id) : []),
    [orchestrationMessages, selectedTask]
  );

  const selectedHandoffs = useMemo(
    () =>
      selectedTask && organization
        ? organization.handoffs.filter(
            h => h.toTaskId === selectedTask.id || h.fromTaskId === selectedTask.id
          )
        : [],
    [organization, selectedTask]
  );

  const pipelineTasks = useMemo(() => {
    if (!selectedTask?.workflowRunId) return [];
    return tasks
      .filter(tk => tk.workflowRunId === selectedTask.workflowRunId)
      .sort((a, b) => a.createdAt - b.createdAt);
  }, [tasks, selectedTask]);

  const waitingReason = useMemo(() => {
    if (!selectedTask) return undefined;
    const raw =
      selectedTask.waitingAvailabilityReason ?? selectedTask.metadata.waitingAvailabilityReason;
    return typeof raw === 'string' && raw.trim().length > 0 ? raw : undefined;
  }, [selectedTask]);

  const handleCreateSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      if (goalMode) {
        const res = await submitOrchestrationGoal({
          title: title.trim(),
          description: description.trim() || title.trim(),
          priority,
        });
        onNotification(`${res.summary} (${res.tasksCount} tarefa(s))`, 'success');
      } else {
        await createTask({
          title: title.trim(),
          description: description.trim() || title.trim(),
          priority,
          assignee,
        });
        onNotification(t.common.saved, 'success');
      }
      setTitle('');
      setDescription('');
      setShowNewForm(false);
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, height: '100%' }}>
      {/* Top Toolbar & Filters */}
      <PanelCard
        title={t.central.tasks.title}
        right={
          <div style={{ display: 'flex', gap: 8 }}>
            <Button size="sm" onClick={() => void refreshOrchestration()}>
              {t.common.refresh}
            </Button>
            <Button size="sm" variant="primary" onClick={() => setShowNewForm(v => !v)}>
              + {t.central.tasks.newTask}
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <input
            className="mansion-input"
            style={{ flex: '1 1 220px' }}
            placeholder={t.common.search}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <select
            className="mansion-select"
            style={{ width: 220 }}
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as 'all' | CanonicalTaskBucket)}
          >
            <option value="all">{t.central.tasks.allStatuses}</option>
            {Object.entries(t.central.tasks.statuses).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {showNewForm && (
          <form
            onSubmit={ev => void handleCreateSubmit(ev)}
            style={{
              marginTop: 12,
              padding: 12,
              borderRadius: 10,
              background: 'var(--surface-card-background)',
              border: '1px solid var(--border-gold)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', gap: 8 }}>
              <Button
                size="sm"
                variant={goalMode ? 'primary' : 'default'}
                onClick={() => setGoalMode(true)}
              >
                {t.central.tasks.goalMode}
              </Button>
              <Button
                size="sm"
                variant={!goalMode ? 'primary' : 'default'}
                onClick={() => setGoalMode(false)}
              >
                {t.central.tasks.directTaskMode}
              </Button>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 10,
              }}
            >
              <FormField label={t.common.name}>
                <input
                  className="mansion-input"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  required
                />
              </FormField>
              <FormField label="Prioridade">
                <select
                  className="mansion-select"
                  value={priority}
                  onChange={e =>
                    setPriority(e.target.value as 'low' | 'normal' | 'high' | 'critical')
                  }
                >
                  <option value="low">Baixa</option>
                  <option value="normal">Normal</option>
                  <option value="high">Alta</option>
                  <option value="critical">Crítica</option>
                </select>
              </FormField>
              {!goalMode && (
                <FormField label="Agente Responsável">
                  <select
                    className="mansion-select"
                    value={assignee}
                    onChange={e => setAssignee(e.target.value)}
                  >
                    {agents.map(a => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </FormField>
              )}
            </div>
            <FormField label={t.common.description}>
              <textarea
                className="mansion-textarea"
                rows={3}
                value={description}
                onChange={e => setDescription(e.target.value)}
              />
            </FormField>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button size="sm" onClick={() => setShowNewForm(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" size="sm" variant="primary" disabled={submitting}>
                {goalMode ? t.central.tasks.submitGoal : t.central.tasks.createTask}
              </Button>
            </div>
          </form>
        )}
      </PanelCard>

      {/* Split Task List vs Task/Execution Detail */}
      <div className="mansion-split-layout" style={{ flex: 1, minHeight: 420 }}>
        <PanelCard
          title={`Lista (${filteredTasks.length})`}
          style={{ display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto' }}
        >
          {filteredTasks.length === 0 ? (
            <EmptyState
              icon="tasks"
              title="Nenhuma tarefa por aqui"
              subtitle="Use Nova Tarefa / Objetivo acima, ou troque o filtro de estado."
            />
          ) : (
            filteredTasks.map(tk => {
              const bucket = resolveTaskBucket(tk, tasksMap);
              const active = selectedTask?.id === tk.id;
              return (
                <button
                  key={tk.id}
                  type="button"
                  onClick={() => {
                    setSelectedTaskId(tk.id);
                    void refreshOrchestration(tk.id);
                  }}
                  style={{
                    textAlign: 'left',
                    padding: '9px 11px',
                    borderRadius: 8,
                    cursor: 'pointer',
                    border: `1px solid ${active ? 'var(--border-gold)' : 'var(--border-subtle)'}`,
                    background: active ? 'var(--accent-gold-soft)' : 'rgba(11, 13, 20, 0.58)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ fontSize: 12.5 }}>{tk.title}</strong>
                    <Badge tone={getBucketTone(bucket)}>
                      {t.central.tasks.statuses[bucket] ?? bucket}
                    </Badge>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 3 }}>
                    {tk.assignee ?? 'sem agente'} • {tk.priority}
                  </div>
                </button>
              );
            })
          )}
        </PanelCard>

        <PanelCard
          title={selectedTask ? selectedTask.title : t.central.tasks.taskDetails}
          style={{ overflowY: 'auto' }}
        >
          {!selectedTask ? (
            <EmptyState
              icon="tasks"
              title="Selecione uma tarefa"
              subtitle="Escolha um item da lista para ver execuções, entregas e revisões."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <Badge tone={getBucketTone(resolveTaskBucket(selectedTask, tasksMap))}>
                  {t.central.tasks.statuses[resolveTaskBucket(selectedTask, tasksMap)] ??
                    selectedTask.status}
                </Badge>
                <Badge tone="gold">Prioridade: {selectedTask.priority}</Badge>
                {selectedTask.assignee && <Badge tone="info">{selectedTask.assignee}</Badge>}
                {selectedTask.workflowStepKey && (
                  <Badge>Etapa: {selectedTask.workflowStepKey}</Badge>
                )}
              </div>

              <div style={{ fontSize: 13, color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
                {selectedTask.description}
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

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {(selectedTask.status === 'pending' || selectedTask.status === 'assigned') && (
                  <Button size="sm" variant="primary" onClick={() => void runTask(selectedTask.id)}>
                    Executar Agora
                  </Button>
                )}
                {selectedTask.status === 'running' && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => void cancelTask(selectedTask.id)}
                  >
                    Cancelar Execução
                  </Button>
                )}
                {(selectedTask.reviewStatus === 'pending_review' ||
                  selectedTask.reviewStatus === 'escalated' ||
                  selectedTask.status === 'waiting_approval' ||
                  selectedTask.metadata.inReview === true) && (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        void reviewTask(selectedTask.id, 'approve', 'Aprovado na Central')
                      }
                    >
                      Aprovar Entrega
                    </Button>
                    <Button
                      size="sm"
                      onClick={() =>
                        void reviewTask(selectedTask.id, 'request_revision', 'Revisão solicitada')
                      }
                    >
                      Solicitar Revisão
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        void reviewTask(selectedTask.id, 'reject', 'Rejeitado na Central')
                      }
                    >
                      Rejeitar
                    </Button>
                  </>
                )}
              </div>

              {/* Dependencies */}
              {selectedTask.dependencies.length > 0 && (
                <div>
                  <strong style={{ fontSize: 12 }}>{t.central.tasks.dependenciesTitle}</strong>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                    {selectedTask.dependencies.map(depId => (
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
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {t.common.noResults}
                  </div>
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
                          <div style={{ color: 'var(--status-danger)', marginTop: 4 }}>
                            {ex.error}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Production Pipeline & Handoffs */}
              {(pipelineTasks.length > 0 || selectedHandoffs.length > 0) && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--surface-input-background)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <strong style={{ fontSize: 12.5, color: 'var(--accent-gold-bright)' }}>
                    Linha de Produção & Handoffs Formais
                  </strong>
                  {pipelineTasks.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                      {pipelineTasks.map((pt, idx) => (
                        <button
                          key={pt.id}
                          type="button"
                          onClick={() => {
                            setSelectedTaskId(pt.id);
                            void refreshOrchestration(pt.id);
                          }}
                          style={{
                            padding: '4px 8px',
                            borderRadius: 6,
                            border: `1px solid ${pt.id === selectedTask.id ? 'var(--border-gold)' : 'var(--border-subtle)'}`,
                            background: 'rgba(255,255,255,0.04)',
                            color: 'var(--text-primary)',
                            fontSize: 11.5,
                            cursor: 'pointer',
                          }}
                        >
                          {idx + 1}. {pt.workflowStepKey ?? pt.title} ({pt.status})
                        </button>
                      ))}
                    </div>
                  )}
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
                {selectedDeliverables.length === 0 && !selectedTask.result?.output ? (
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
                    {selectedTask.result?.output && (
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
                        {selectedTask.result.output}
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
          )}
        </PanelCard>
      </div>
    </div>
  );
};
