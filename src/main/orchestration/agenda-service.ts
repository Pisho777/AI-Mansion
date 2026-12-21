/**
 * Workflow agenda — AI MANSION
 * The Master queues topics for a workflow; the organization's CEO starts them one after the
 * other. One production per workflow at a time: the next topic waits until the Blueprint is
 * free, whoever started the current production. Anything that does not end well pauses the
 * agenda, so a broken account never burns through the whole queue.
 */

import type {
  AgendaItem,
  AgendaItemInput,
  WorkflowAgenda,
  WorkflowDefinition,
} from '@shared/types';
import { agendaItemInputSchema } from '@shared/schemas';
import { NotFoundError, ValidationError, generateUUID } from '@shared/utils';
import { groupWorkflowRuns, type WorkflowRun } from '@shared/utils/workflow-runs';
import type { StructuredLogger } from '../observability/structured-logger';
import type { MansionDatabase } from '../persistence/database';
import type { OrchestratorEngine } from './orchestrator-engine';
import type { OrganizationService } from './organization-service';

export interface AgendaServiceOptions {
  database: MansionDatabase;
  orchestrator: OrchestratorEngine;
  organization: OrganizationService;
  logger?: StructuredLogger;
  pollIntervalMs?: number;
  /** The operations supervisor may still recover a failed step; wait this long before giving up */
  failureGraceMs?: number;
  onChanged?: (message: string) => void;
}

const MAIN_SCOPE = 'global';

export class AgendaService {
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly options: AgendaServiceOptions) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(
      () => this.tick(),
      Math.max(1000, this.options.pollIntervalMs ?? 5000)
    );
    this.timer.unref();
    this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // ---------------------------------------------------------------- Reading

  list(): WorkflowAgenda[] {
    const runs = this.runsByWorkflow();
    return this.db.org
      .listWorkflows(true)
      .filter(wf => !wf.isTemplate)
      .map(wf => this.view(wf, runs.get(wf.id) ?? []));
  }

  private view(wf: WorkflowDefinition, runs: WorkflowRun[]): WorkflowAgenda {
    const ceoProfileId = this.ceoOf(wf);
    return {
      ...this.repo.getSettings(wf.id),
      workflowName: wf.name,
      workflowActive: wf.active,
      activeRunId: runs.find(r => r.phase === 'active')?.id,
      ceoProfileId,
      ceoName: ceoProfileId ? this.db.org.getAgentProfile(ceoProfileId)?.name : undefined,
      items: this.repo.listItems(wf.id),
    };
  }

  // ---------------------------------------------------------------- Editing the queue

  addItems(workflowId: string, inputs: AgendaItemInput[]): AgendaItem[] {
    this.requireWorkflow(workflowId);
    if (inputs.length === 0) throw new ValidationError('Informe pelo menos um tema.');
    const parsed = inputs.map(i => this.parse(i));
    let position = this.repo.nextPosition(workflowId);
    const now = Date.now();
    const items = parsed.map<AgendaItem>(data => ({
      id: generateUUID(),
      workflowId,
      topic: data.topic,
      briefing: data.briefing ?? '',
      status: 'queued',
      position: position++,
      createdAt: now,
      updatedAt: now,
    }));
    this.repo.saveItems(items);
    this.changed(`${items.length} tema(s) adicionados à agenda`);
    return items;
  }

  updateItem(id: string, input: AgendaItemInput): AgendaItem {
    const item = this.requireQueued(id);
    const data = this.parse(input);
    const saved = this.repo.saveItem({
      ...item,
      topic: data.topic,
      briefing: data.briefing ?? '',
    });
    this.changed('Tema da agenda atualizado');
    return saved;
  }

  removeItem(id: string): boolean {
    const item = this.repo.getItem(id);
    if (!item) return false;
    if (item.status === 'running') {
      throw new ValidationError('Este tema está em produção; cancele a produção antes de remover.');
    }
    const removed = this.repo.deleteItem(id);
    this.changed('Tema removido da agenda');
    return removed;
  }

  moveItem(id: string, direction: 'up' | 'down'): void {
    const item = this.requireQueued(id);
    const queue = this.queued(item.workflowId);
    const index = queue.findIndex(i => i.id === id);
    const other = queue[direction === 'up' ? index - 1 : index + 1];
    if (!other) return;
    this.repo.saveItems([
      { ...item, position: other.position },
      { ...other, position: item.position },
    ]);
    this.changed('Agenda reordenada');
  }

  setEnabled(workflowId: string, enabled: boolean): void {
    this.requireWorkflow(workflowId);
    this.repo.saveSettings({ workflowId, enabled });
    this.changed(enabled ? 'Agenda iniciada' : 'Agenda pausada');
    if (enabled) this.tick();
  }

  /** Start the next topic now, without turning the automatic sequence on. */
  startNext(workflowId: string): AgendaItem {
    const wf = this.requireWorkflow(workflowId);
    const runs = this.runsByWorkflow().get(workflowId) ?? [];
    this.settle(wf, runs);
    if (runs.some(r => r.phase === 'active')) {
      throw new ValidationError(
        'O Blueprint ainda está em produção. O próximo tema espera na fila.'
      );
    }
    const next = this.queued(workflowId)[0];
    if (!next) throw new ValidationError('Não há temas na fila.');
    return this.launch(wf, next);
  }

  // ---------------------------------------------------------------- Sequence

  tick(): void {
    try {
      const pending = this.repo
        .listItems()
        .filter(i => i.status !== 'completed' && i.status !== 'cancelled');
      if (pending.length === 0) return;
      const runs = this.runsByWorkflow();
      for (const workflowId of new Set(pending.map(i => i.workflowId))) {
        const wf = this.db.org.getWorkflow(workflowId);
        if (wf) this.advance(wf, runs.get(workflowId) ?? []);
      }
    } catch (error) {
      this.options.logger?.error({
        action: 'agenda_tick_failed',
        payload: { error: String(error) },
      });
    }
  }

  private advance(wf: WorkflowDefinition, runs: WorkflowRun[]): void {
    this.settle(wf, runs);
    if (!this.repo.getSettings(wf.id).enabled) return;
    if (runs.some(r => r.phase === 'active')) return;
    // A failed production inside the grace period still holds the Blueprint.
    if (this.repo.listItems(wf.id).some(i => i.status === 'running')) return;
    const next = this.queued(wf.id)[0];
    if (!next) return;
    try {
      this.launch(wf, next);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.pause(wf, `Não foi possível iniciar "${next.topic}": ${reason}`);
    }
  }

  /** Bring the items in line with what really happened to their productions. */
  private settle(wf: WorkflowDefinition, runs: WorkflowRun[]): void {
    const byId = new Map(runs.map(r => [r.id, r]));
    for (const item of this.repo.listItems(wf.id)) {
      const run = item.workflowRunId ? byId.get(item.workflowRunId) : undefined;
      if (item.status === 'running') {
        if (run?.phase === 'active') continue;
        if (run?.phase === 'completed') {
          this.repo.saveItem({ ...item, status: 'completed', finishedAt: run.endedAt });
          this.changed(`"${item.topic}" concluído e movido para o histórico`);
          continue;
        }
        const grace = this.options.failureGraceMs ?? 10 * 60_000;
        if (run?.phase === 'failed' && Date.now() - run.endedAt < grace) continue;
        const status = run?.phase === 'cancelled' ? 'cancelled' : 'failed';
        this.repo.saveItem({ ...item, status, finishedAt: run?.endedAt ?? Date.now() });
        this.pause(
          wf,
          status === 'cancelled'
            ? `A produção de "${item.topic}" foi cancelada.`
            : `A produção de "${item.topic}" falhou.`
        );
      } else if (item.status === 'failed' && run) {
        // Recovered after the agenda had given up on it.
        if (run.phase === 'active') {
          this.repo.saveItem({ ...item, status: 'running', finishedAt: undefined });
        } else if (run.phase === 'completed') {
          this.repo.saveItem({ ...item, status: 'completed', finishedAt: run.endedAt });
        }
      }
    }
  }

  private launch(wf: WorkflowDefinition, item: AgendaItem): AgendaItem {
    const ceo = this.ceoOf(wf);
    const objective = item.briefing ? `${item.topic}\n\n${item.briefing}` : item.topic;
    const projectId = `agenda-${item.id}`;
    // If the app died between starting and recording it, adopt that run instead of repeating it.
    const adopted = this.db.org.getProject(projectId)?.activeWorkflowRunId;
    let workflowRunId = adopted;
    if (!workflowRunId) {
      this.options.organization.saveProject({
        id: projectId,
        name: item.topic.slice(0, 160),
        objective,
        workflowId: wf.id,
        departmentId: wf.departmentId,
        supervisorProfileId: ceo,
        channelId: wf.channelId,
      });
      workflowRunId = this.options.orchestrator.startProjectWorkflow({
        projectId,
        workflowId: wf.id,
        objectiveOverride: objective,
      }).workflowRunId;
    }
    const saved = this.repo.saveItem({
      ...item,
      status: 'running',
      projectId,
      workflowRunId,
      startedAt: Date.now(),
    });
    this.db.appendAuditLog({
      component: 'agenda',
      action: 'agenda_topic_started',
      agentId: ceo,
      payload: { workflowId: wf.id, itemId: item.id, topic: item.topic, workflowRunId },
    });
    this.changed(`Produção iniciada: ${item.topic}`);
    return saved;
  }

  private pause(wf: WorkflowDefinition, reason: string): void {
    this.repo.saveSettings({ workflowId: wf.id, enabled: false, pausedReason: reason });
    this.options.logger?.warn({
      action: 'agenda_paused',
      payload: { workflowId: wf.id, reason },
    });
    this.changed(`Agenda pausada. ${reason}`);
  }

  // ---------------------------------------------------------------- Helpers

  private get db(): MansionDatabase {
    return this.options.database;
  }

  private get repo(): MansionDatabase['agenda'] {
    return this.options.database.agenda;
  }

  private queued(workflowId: string): AgendaItem[] {
    return this.repo.listItems(workflowId).filter(i => i.status === 'queued');
  }

  private runsByWorkflow(): Map<string, WorkflowRun[]> {
    const map = new Map<string, WorkflowRun[]>();
    for (const run of groupWorkflowRuns(this.db.listTasks())) {
      if (!run.workflowId) continue;
      map.set(run.workflowId, [...(map.get(run.workflowId) ?? []), run]);
    }
    return map;
  }

  /**
   * Who runs a production (UI-SIMPLE-01): the orchestrator of the workflow's department, so a
   * demand for Canal B stays in Canal B; else the organization's CEO set in the Blueprint; else
   * the workflow's supervisor.
   */
  private ceoOf(wf: WorkflowDefinition): string | undefined {
    const dept = wf.departmentId ? this.db.org.getDepartment(wf.departmentId) : null;
    const deptOrchestrator = dept?.active ? dept.managerProfileId : undefined;
    if (deptOrchestrator && this.db.org.getAgentProfile(deptOrchestrator)?.active) {
      return deptOrchestrator;
    }
    const scope = wf.channelId ?? MAIN_SCOPE;
    const orchestrator = this.db.blueprint.getPolicy(scope).orchestratorProfileId;
    if (orchestrator && this.db.org.getAgentProfile(orchestrator)?.active) return orchestrator;
    return wf.defaultSupervisorProfileId;
  }

  private parse(input: AgendaItemInput): AgendaItemInput {
    const parsed = agendaItemInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Tema inválido');
    }
    return parsed.data;
  }

  private requireWorkflow(id: string): WorkflowDefinition {
    const wf = this.db.org.getWorkflow(id);
    if (!wf) throw new NotFoundError('WorkflowDefinition', id);
    return wf;
  }

  private requireQueued(id: string): AgendaItem {
    const item = this.repo.getItem(id);
    if (!item) throw new NotFoundError('AgendaItem', id);
    if (item.status !== 'queued') {
      throw new ValidationError('Só temas que ainda estão na fila podem ser alterados.');
    }
    return item;
  }

  private changed(message: string): void {
    this.options.onChanged?.(message);
  }
}
