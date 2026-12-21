import React, { useEffect, useMemo, useState } from 'react';
import { groupWorkflowRuns, type WorkflowRun } from '@shared/utils/workflow-runs';
import { useTranslation } from '../../i18n/useTranslation';
import { useMansionStore } from '../../store/useMansionStore';
import { Badge, Button, EmptyState, FormField, PanelCard, TabsBar } from '../ui';
import { AgendaPanel } from './tasks/AgendaPanel';
import { teleportToTaskAgent } from './tasks/teleport';
import { RunFlow } from './tasks/RunFlow';
import { RunHistory } from './tasks/RunHistory';
import { TaskDetailPanel } from './tasks/TaskDetailPanel';
import { LinearWorkflowEditor } from './LinearWorkflowEditor';
import { MonitoringTab } from '../org/MonitoringTab';
import { ProjectsTab } from '../org/ProjectsTab';
import { ReviewsTab } from '../org/ReviewsTab';
import type { OrganizationMonitoringSnapshot } from '@shared/types';
import { EMPTY_ORG_SNAPSHOT } from './empty-org-snapshot';
import {
  getBucketTone,
  resolveTaskBucket,
  runTitle,
  runTopic,
  type CanonicalTaskBucket,
} from './tasks/run-flow-model';

export type TasksView =
  'flow' | 'agenda' | 'history' | 'loose' | 'workflows' | 'projects' | 'reviews' | 'routines';

interface TasksPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
  /** Which view opens first; the old "IAs & Workflows" and "Organização" entries land here */
  initialView?: TasksView;
}

/** Tasks of one department, or all; a production counts for a department if any step is there. */
function inDepartment<T extends { departmentId?: string }>(items: T[], dept: string): T[] {
  return dept === 'all' ? items : items.filter(i => i.departmentId === dept);
}

export const TasksPage: React.FC<TasksPageProps> = ({ onNotification, initialView }) => {
  const { t } = useTranslation();
  const allTasks = useMansionStore(s => s.tasks);
  const refreshOrganization = useMansionStore(s => s.refreshOrganization);
  const refreshAll = useMansionStore(s => s.refreshAll);
  const [dept, setDept] = useState<string>('all');
  const tasks = useMemo(() => {
    if (dept === 'all') return allTasks;
    const runIds = new Set(
      allTasks
        .filter(tk => tk.departmentId === dept && tk.workflowRunId)
        .map(tk => tk.workflowRunId)
    );
    return allTasks.filter(
      tk => tk.departmentId === dept || (tk.workflowRunId && runIds.has(tk.workflowRunId))
    );
  }, [allTasks, dept]);
  const agents = useMansionStore(s => s.agents);
  const organization = useMansionStore(s => s.organization);

  const createTask = useMansionStore(s => s.createTask);
  const submitOrchestrationGoal = useMansionStore(s => s.submitOrchestrationGoal);
  const cancelTask = useMansionStore(s => s.cancelTask);
  const refreshOrchestration = useMansionStore(s => s.refreshOrchestration);

  const [statusFilter, setStatusFilter] = useState<'all' | CanonicalTaskBucket>('all');
  const [search, setSearch] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [view, setView] = useState<TasksView>(initialView ?? 'flow');
  useEffect(() => {
    if (initialView) setView(initialView);
  }, [initialView]);
  const [pickedRunId, setPickedRunId] = useState<string | null>(null);

  const [showNewForm, setShowNewForm] = useState(false);
  const [goalMode, setGoalMode] = useState(true);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'critical'>('normal');
  const [assignee, setAssignee] = useState(agents[0]?.id ?? 'hermes');
  const [submitting, setSubmitting] = useState(false);

  const tasksMap = useMemo(() => new Map(tasks.map(tk => [tk.id, tk])), [tasks]);
  const runs = useMemo(() => groupWorkflowRuns(tasks), [tasks]);
  const activeRuns = runs.filter(r => r.phase === 'active');
  const finishedRuns = runs.filter(r => r.phase !== 'active');
  const shownRun = activeRuns.find(r => r.id === pickedRunId) ?? activeRuns[0];
  const looseTasks = useMemo(() => tasks.filter(tk => !tk.workflowRunId), [tasks]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return looseTasks.filter(tk => {
      const bucket = resolveTaskBucket(tk, tasksMap);
      if (statusFilter !== 'all' && bucket !== statusFilter) return false;
      if (!q) return true;
      return (
        tk.title.toLowerCase().includes(q) ||
        tk.description.toLowerCase().includes(q) ||
        (tk.assignee ?? '').toLowerCase().includes(q)
      );
    });
  }, [looseTasks, tasksMap, statusFilter, search]);

  const selectedTask = useMemo(
    () => filteredTasks.find(tk => tk.id === selectedTaskId) ?? filteredTasks[0] ?? null,
    [selectedTaskId, filteredTasks]
  );

  const cancelRun = async (run: WorkflowRun) => {
    if (!window.confirm(`Cancelar a produção "${runTitle(run, organization)}"?`)) return;
    const open = run.tasks.filter(
      tk => !['completed', 'cancelled', 'failed', 'rejected'].includes(tk.status)
    );
    try {
      for (const tk of open) await cancelTask(tk.id);
      onNotification('Produção cancelada. O Blueprint está livre.', 'info');
    } catch (err) {
      onNotification(String(err), 'error');
    }
  };

  const queueAgain = async (run: WorkflowRun) => {
    if (!run.workflowId) return;
    const { topic, briefing } = runTopic(run, organization);
    try {
      await window.aiMansion.org.addAgendaItems(run.workflowId, [
        { topic: topic.slice(0, 160), briefing: briefing.slice(0, 7000) },
      ]);
      onNotification('Tema colocado no fim da agenda.', 'success');
      setView('agenda');
    } catch (err) {
      onNotification(String(err), 'error');
    }
  };

  const departments = useMemo(
    () => (organization?.departments ?? []).filter(d => d.active),
    [organization]
  );
  const deptSnapshot: OrganizationMonitoringSnapshot = useMemo(() => {
    const snap = organization ?? EMPTY_ORG_SNAPSHOT;
    if (dept === 'all') return snap;
    const workflows = inDepartment(snap.workflows, dept);
    const workflowIds = new Set(workflows.map(w => w.id));
    return {
      ...snap,
      workflows,
      projects: snap.projects.filter(
        p =>
          p.departmentId === dept || (p.workflowId !== undefined && workflowIds.has(p.workflowId))
      ),
      schedules: snap.schedules.filter(
        sc =>
          sc.departmentId === dept ||
          (sc.workflowId !== undefined && workflowIds.has(sc.workflowId))
      ),
    };
  }, [organization, dept]);
  const refreshEverything = async () => {
    await Promise.all([refreshOrganization(), refreshAll()]);
  };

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
      setView('loose');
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
        <TabsBar
          compact
          active={view}
          onChange={setView}
          tabs={[
            { id: 'flow', label: 'Em andamento', badge: activeRuns.length },
            { id: 'agenda', label: 'Agenda' },
            { id: 'history', label: 'Histórico', badge: finishedRuns.length },
            { id: 'loose', label: 'Tarefas avulsas', badge: looseTasks.length },
            { id: 'workflows', label: 'Workflows', badge: deptSnapshot.workflows.length },
            { id: 'projects', label: 'Projetos', badge: deptSnapshot.projects.length },
            { id: 'reviews', label: 'Revisões', badge: deptSnapshot.metrics.pendingReviews },
            { id: 'routines', label: 'Rotinas', badge: deptSnapshot.schedules.length },
          ]}
        />
        {departments.length > 0 && (
          <div
            role="tablist"
            aria-label="Departamentos"
            style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}
          >
            {[{ id: 'all', name: 'Todos os departamentos' }, ...departments].map(d => (
              <Button
                key={d.id}
                size="sm"
                variant={dept === d.id ? 'primary' : 'ghost'}
                onClick={() => setDept(d.id)}
              >
                {d.name}
              </Button>
            ))}
          </div>
        )}
        {view === 'loose' && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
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
        )}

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

      {view === 'flow' &&
        (shownRun ? (
          <>
            {activeRuns.length > 1 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {activeRuns.map(run => (
                  <Button
                    key={run.id}
                    size="sm"
                    variant={run.id === shownRun.id ? 'primary' : 'secondary'}
                    onClick={() => setPickedRunId(run.id)}
                  >
                    {runTitle(run, organization)} ({run.done}/{run.total})
                  </Button>
                ))}
              </div>
            )}
            <RunFlow
              key={shownRun.id}
              run={shownRun}
              onNotification={onNotification}
              right={
                <Button size="sm" variant="danger" onClick={() => void cancelRun(shownRun)}>
                  Cancelar produção
                </Button>
              }
            />
          </>
        ) : (
          <PanelCard>
            <EmptyState
              icon="tasks"
              title="Nenhuma produção em andamento"
              subtitle="O Blueprint está livre. Escolha os temas na agenda e o CEO começa pelo primeiro."
            />
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <Button variant="primary" onClick={() => setView('agenda')}>
                Abrir agenda
              </Button>
            </div>
          </PanelCard>
        ))}

      {view === 'agenda' && (
        <AgendaPanel onNotification={onNotification} onOpenFlow={() => setView('flow')} />
      )}

      {view === 'workflows' && (
        <LinearWorkflowEditor
          snapshot={deptSnapshot}
          onRefresh={refreshOrganization}
          onNotification={onNotification}
        />
      )}
      {view === 'projects' && (
        <ProjectsTab
          snapshot={deptSnapshot}
          tasks={tasks}
          onRefresh={refreshEverything}
          onNotification={onNotification}
        />
      )}
      {view === 'reviews' && (
        <ReviewsTab
          snapshot={deptSnapshot}
          tasks={tasks}
          onRefresh={refreshEverything}
          onNotification={onNotification}
        />
      )}
      {view === 'routines' && (
        <MonitoringTab
          snapshot={deptSnapshot}
          onRefresh={refreshEverything}
          onNotification={onNotification}
        />
      )}

      {view === 'history' && (
        <RunHistory runs={finishedRuns} onQueueAgain={run => void queueAgain(run)} />
      )}

      {/* Loose tasks: direct tasks and supervised goals, outside any Blueprint */}
      {view === 'loose' && (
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
                    onDoubleClick={() =>
                      void teleportToTaskAgent(tk).then(r =>
                        onNotification(r.message, r.ok ? 'success' : 'warning')
                      )
                    }
                    title="Duplo clique: teleportar até a IA"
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
              <TaskDetailPanel key={selectedTask.id} task={selectedTask} />
            )}
          </PanelCard>
        </div>
      )}
    </div>
  );
};
