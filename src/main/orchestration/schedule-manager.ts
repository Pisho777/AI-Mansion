/**
 * Continuous Work Schedule Manager — AI MANSION
 * Runs persistent recurring or one-shot workflows/goals in SQLite with overlap prevention,
 * audit logging, and full traceability per execution without overwriting historical runs.
 */

import type {
  Project,
  ScheduleExecutionRecord,
  ScheduleType,
  WorkSchedule,
  WorkScheduleInput,
} from '@shared/types';
import { workScheduleInputSchema } from '@shared/schemas';
import { NotFoundError, ValidationError } from '@shared/utils';
import type { StructuredLogger } from '../observability/structured-logger';
import type { MansionDatabase } from '../persistence/database';
import type { OrchestratorEngine } from './orchestrator-engine';

export interface ScheduleManagerOptions {
  database: MansionDatabase;
  orchestrator: OrchestratorEngine;
  logger?: StructuredLogger;
  pollIntervalMs?: number;
  onScheduleActivity?: (schedule: WorkSchedule, record: ScheduleExecutionRecord) => void;
}

export class ScheduleManager {
  private readonly database: MansionDatabase;
  private readonly orchestrator: OrchestratorEngine;
  private readonly logger?: StructuredLogger;
  private readonly pollIntervalMs: number;
  private readonly onScheduleActivity?: (
    schedule: WorkSchedule,
    record: ScheduleExecutionRecord
  ) => void;
  private timer: NodeJS.Timeout | null = null;
  private tickInFlight = false;

  constructor(options: ScheduleManagerOptions) {
    this.database = options.database;
    this.orchestrator = options.orchestrator;
    this.logger = options.logger;
    this.pollIntervalMs = Math.max(1000, options.pollIntervalMs ?? 5000);
    this.onScheduleActivity = options.onScheduleActivity;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tickDueSchedules();
    }, this.pollIntervalMs);
    this.timer.unref();
    void this.tickDueSchedules();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  listSchedules(onlyActive = false): WorkSchedule[] {
    return this.database.org.listSchedules(onlyActive);
  }

  getSchedule(id: string): WorkSchedule | null {
    return this.database.org.getSchedule(id);
  }

  listExecutions(scheduleId?: string, limit = 100): ScheduleExecutionRecord[] {
    return this.database.org.listScheduleExecutions(scheduleId, limit);
  }

  saveSchedule(raw: WorkScheduleInput): WorkSchedule {
    const parsed = workScheduleInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Agendamento inválido');
    }

    const data = parsed.data;
    if (data.projectId && !this.database.org.getProject(data.projectId)) {
      throw new NotFoundError('Project', data.projectId);
    }
    if (data.workflowId && !this.database.org.getWorkflow(data.workflowId)) {
      throw new NotFoundError('WorkflowDefinition', data.workflowId);
    }
    if (data.departmentId && !this.database.org.getDepartment(data.departmentId)) {
      throw new NotFoundError('Department', data.departmentId);
    }
    if (data.supervisorProfileId && !this.database.org.getAgentProfile(data.supervisorProfileId)) {
      throw new NotFoundError('OrganizationalAgentProfile', data.supervisorProfileId);
    }
    if (data.targetProfileId && !this.database.org.getAgentProfile(data.targetProfileId)) {
      throw new NotFoundError('OrganizationalAgentProfile', data.targetProfileId);
    }

    const existing = data.id ? this.database.org.getSchedule(data.id) : null;
    const now = Date.now();
    const intervalMs =
      data.scheduleType === 'interval'
        ? Math.max(1000, data.intervalMs ?? 60_000)
        : data.intervalMs;

    const nextRunAt = data.active
      ? existing?.nextRunAt && existing.scheduleType === data.scheduleType && existing.active
        ? existing.nextRunAt
        : this.computeNextRunAt(
            {
              scheduleType: data.scheduleType,
              intervalMs,
              dailyTimeHHMM: data.dailyTimeHHMM,
              runAt: data.runAt,
              active: data.active,
            },
            now,
            true
          )
      : undefined;

    const saved = this.database.org.saveSchedule({
      ...data,
      intervalMs,
      nextRunAt,
      lastRunAt: existing?.lastRunAt,
      lastWorkflowRunId: existing?.lastWorkflowRunId,
      runCount: existing?.runCount ?? 0,
    });

    this.audit('schedule_saved', saved.targetProfileId ?? saved.supervisorProfileId, {
      scheduleId: saved.id,
      name: saved.name,
      scheduleType: saved.scheduleType,
      active: saved.active,
      nextRunAt: saved.nextRunAt,
    });
    return saved;
  }

  setScheduleActive(id: string, active: boolean): WorkSchedule {
    const existing = this.database.org.getSchedule(id);
    if (!existing) {
      throw new NotFoundError('WorkSchedule', id);
    }
    const nextRunAt = active
      ? this.computeNextRunAt(
          {
            scheduleType: existing.scheduleType,
            intervalMs: existing.intervalMs,
            dailyTimeHHMM: existing.dailyTimeHHMM,
            runAt: existing.runAt,
            active,
          },
          Date.now(),
          true
        )
      : undefined;
    const updated = this.database.org.saveSchedule({
      ...existing,
      active,
      nextRunAt,
    });
    this.audit('schedule_active_changed', undefined, { scheduleId: id, active });
    return updated;
  }

  deleteSchedule(id: string): boolean {
    const removed = this.database.org.deleteSchedule(id);
    if (removed) {
      this.audit('schedule_deleted', undefined, { scheduleId: id });
    }
    return removed;
  }

  computeNextRunAt(
    params: {
      scheduleType: ScheduleType;
      intervalMs?: number;
      dailyTimeHHMM?: string;
      runAt?: number;
      active: boolean;
    },
    baseTimestamp: number,
    isInitialSave: boolean
  ): number | undefined {
    if (!params.active) return undefined;

    switch (params.scheduleType) {
      case 'interval': {
        const ms = Math.max(1000, params.intervalMs ?? 60_000);
        return baseTimestamp + ms;
      }
      case 'daily': {
        const [hourStr = '09', minStr = '00'] = (params.dailyTimeHHMM ?? '09:00').split(':');
        const hour = Number(hourStr);
        const minute = Number(minStr);
        const candidate = new Date(baseTimestamp);
        candidate.setHours(
          Number.isFinite(hour) ? hour : 9,
          Number.isFinite(minute) ? minute : 0,
          0,
          0
        );
        if (candidate.getTime() <= baseTimestamp) {
          candidate.setDate(candidate.getDate() + 1);
        }
        return candidate.getTime();
      }
      case 'once': {
        if (!isInitialSave) return undefined;
        return params.runAt && params.runAt > 0 ? params.runAt : baseTimestamp;
      }
    }
  }

  async tickDueSchedules(now = Date.now()): Promise<ScheduleExecutionRecord[]> {
    if (this.tickInFlight) return [];
    this.tickInFlight = true;
    const records: ScheduleExecutionRecord[] = [];
    try {
      const due = this.database.org
        .listSchedules(true)
        .filter(s => typeof s.nextRunAt === 'number' && s.nextRunAt <= now);
      for (const schedule of due) {
        const rec = await this.triggerSchedule(schedule.id, { now, manual: false });
        records.push(rec);
      }
      return records;
    } finally {
      this.tickInFlight = false;
    }
  }

  async triggerSchedule(
    id: string,
    opts?: { now?: number; manual?: boolean }
  ): Promise<ScheduleExecutionRecord> {
    const schedule = this.database.org.getSchedule(id);
    if (!schedule) {
      throw new NotFoundError('WorkSchedule', id);
    }

    const now = opts?.now ?? Date.now();
    const shouldCheckOverlap = schedule.overlapPolicy === 'skip_if_running';
    if (shouldCheckOverlap && this.isScheduleRunActive(schedule)) {
      const nextRunAt =
        schedule.scheduleType === 'once'
          ? schedule.active
            ? now + 60_000
            : undefined
          : this.computeNextRunAt(schedule, now, false);

      const updated = this.database.org.saveSchedule({
        ...schedule,
        nextRunAt,
      });
      const rec = this.database.org.recordScheduleExecution({
        scheduleId: schedule.id,
        workflowRunId: schedule.lastWorkflowRunId,
        status: 'skipped_overlap',
        message:
          'Execução anterior ainda em andamento; ciclo pulado pela política skip_if_running.',
        triggeredAt: now,
      });
      this.onScheduleActivity?.(updated, rec);
      this.audit('schedule_skipped_overlap', undefined, {
        scheduleId: schedule.id,
        lastWorkflowRunId: schedule.lastWorkflowRunId,
      });
      return rec;
    }

    try {
      let workflowRunId: string | undefined;
      let rootGroupId: string | undefined;
      let summaryMsg: string;
      const effectiveObjective =
        schedule.goalDescription.trim().length > 0
          ? schedule.goalDescription.trim()
          : schedule.goalTitle;

      if (schedule.projectId !== undefined || schedule.workflowId !== undefined) {
        const projectId = schedule.projectId ?? this.ensureScheduledProject(schedule).id;
        const result = this.orchestrator.startProjectWorkflow({
          projectId,
          workflowId: schedule.workflowId,
          objectiveOverride: effectiveObjective,
          priority: 'normal',
          autoExecute: true,
        });
        workflowRunId = result.workflowRunId;
        summaryMsg = `Workflow agendado iniciado (${result.tasks.length} etapa(s), run ${result.workflowRunId}).`;
      } else {
        const goalRes = await this.orchestrator.submitGoal({
          title: schedule.goalTitle,
          description: effectiveObjective,
          priority: 'normal',
          supervisorProfileId: schedule.supervisorProfileId,
          departmentId: schedule.departmentId,
          targetProfileId: schedule.targetProfileId,
          acceptanceCriteria:
            schedule.acceptanceCriteria.length > 0 ? schedule.acceptanceCriteria : undefined,
          autoExecute: true,
        });
        rootGroupId = goalRes.rootGroupId;
        workflowRunId = goalRes.rootGroupId;
        summaryMsg = `Objetivo agendado iniciado (${goalRes.tasks.length} etapa(s), grupo ${goalRes.rootGroupId}).`;
      }

      const nextActive = schedule.scheduleType === 'once' ? false : schedule.active;
      const nextRunAt = nextActive
        ? this.computeNextRunAt({ ...schedule, active: nextActive }, now, false)
        : undefined;

      const updated = this.database.org.saveSchedule({
        ...schedule,
        active: nextActive,
        lastRunAt: now,
        lastWorkflowRunId: workflowRunId,
        nextRunAt,
        runCount: schedule.runCount + 1,
      });

      const rec = this.database.org.recordScheduleExecution({
        scheduleId: schedule.id,
        workflowRunId,
        rootGroupId,
        status: 'triggered',
        message: opts?.manual ? `[Manual] ${summaryMsg}` : summaryMsg,
        triggeredAt: now,
      });

      this.orchestrator.recordExternalScheduleTrigger(
        schedule.id,
        workflowRunId,
        summaryMsg,
        schedule.targetProfileId ?? schedule.supervisorProfileId
      );
      this.onScheduleActivity?.(updated, rec);
      this.audit('schedule_triggered', schedule.targetProfileId ?? schedule.supervisorProfileId, {
        scheduleId: schedule.id,
        workflowRunId,
        rootGroupId,
        manual: Boolean(opts?.manual),
        runCount: updated.runCount,
      });
      return rec;
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Falha ao disparar agendamento';
      const nextRunAt =
        schedule.scheduleType === 'once' ? undefined : this.computeNextRunAt(schedule, now, false);
      const updated = this.database.org.saveSchedule({
        ...schedule,
        active: schedule.scheduleType === 'once' ? false : schedule.active,
        lastRunAt: now,
        nextRunAt,
      });
      const rec = this.database.org.recordScheduleExecution({
        scheduleId: schedule.id,
        status: 'failed',
        message: errMsg,
        triggeredAt: now,
      });
      this.logger?.error({
        action: 'schedule_failed',
        agentId: schedule.targetProfileId ?? schedule.supervisorProfileId,
        payload: {
          scheduleId: schedule.id,
          name: schedule.name,
          error: errMsg,
        },
      });
      this.onScheduleActivity?.(updated, rec);
      this.audit('schedule_failed', undefined, { scheduleId: schedule.id, error: errMsg });
      return rec;
    }
  }

  private isScheduleRunActive(schedule: WorkSchedule): boolean {
    const tasks = this.database.listTasks();
    if (schedule.lastWorkflowRunId) {
      const activeRun = tasks.some(
        t =>
          (t.workflowRunId === schedule.lastWorkflowRunId ||
            t.metadata.rootGroupId === schedule.lastWorkflowRunId) &&
          (t.status === 'pending' || t.status === 'running' || t.status === 'waiting_approval')
      );
      if (activeRun) return true;
    }
    if (schedule.projectId) {
      const project = this.database.org.getProject(schedule.projectId);
      if (project?.activeWorkflowRunId) {
        return tasks.some(
          t =>
            t.workflowRunId === project.activeWorkflowRunId &&
            (t.status === 'pending' || t.status === 'running' || t.status === 'waiting_approval')
        );
      }
    }
    return false;
  }

  private ensureScheduledProject(schedule: WorkSchedule): Project {
    const scheduledProjId = `schedule-project-${schedule.id}`;
    const existing = this.database.org.getProject(scheduledProjId);
    if (existing) {
      if (schedule.workflowId && existing.workflowId !== schedule.workflowId) {
        return this.database.org.saveProject({
          ...existing,
          workflowId: schedule.workflowId,
        });
      }
      return existing;
    }
    const description =
      schedule.description.trim().length > 0
        ? schedule.description
        : `Projeto contínuo do agendamento ${schedule.name}`;
    const objective =
      schedule.goalDescription.trim().length > 0 ? schedule.goalDescription : schedule.goalTitle;
    return this.database.org.saveProject({
      id: scheduledProjId,
      name: `[Agendamento] ${schedule.name}`,
      description,
      objective,
      departmentId: schedule.departmentId,
      supervisorProfileId: schedule.supervisorProfileId,
      workflowId: schedule.workflowId,
      memberProfileIds: schedule.targetProfileId ? [schedule.targetProfileId] : [],
      acceptanceCriteria: schedule.acceptanceCriteria,
      status: 'active',
    });
  }

  private audit(
    action: string,
    agentId: string | undefined,
    payload: Record<string, unknown>
  ): void {
    try {
      this.database.appendAuditLog({
        component: 'schedule-manager',
        action,
        agentId,
        payload,
      });
    } catch {
      // Never throw on audit sink failure
    }
  }
}
