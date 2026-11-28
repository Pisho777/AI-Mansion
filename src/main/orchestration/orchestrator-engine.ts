/**
 * Multi-Agent Orchestrator Engine — AI MANSION (Bloco H / Fase 9)
 * Coordinates Hermes as supervisor alongside real agent adapters:
 * - Goal decomposition & DAG dependency enforcement
 * - Concurrency & delegation cycle/depth limits
 * - Security permission gating & approval propagation
 * - Persistent SQLite state across restarts
 * - Timeout, disconnect, cancellation, reassignment, and deliverable QA review
 */

import type {
  AdapterId,
  OrchestrationEvent,
  OrchestrationExecution,
  OrchestrationGoalRequest,
  OrchestrationMessage,
  OrchestrationStatusSnapshot,
  PermissionSet,
  Task,
  TypedAgentEvent,
  ValidationRunResult,
} from '@shared/types';
import { generateUUID } from '@shared/utils';
import type { AdapterRegistry } from '../adapters';
import type { StructuredLogger } from '../observability/structured-logger';
import { TraceContext } from '../observability/trace-context';
import type { MansionDatabase } from '../persistence/database';
import type { ApprovalManager } from '../security/approval-manager';
import { PathValidator } from '../security/path-validator';
import type { PermissionManager } from '../security/permission-manager';
import { verifyDeliverables } from './deliverable-verifier';
import { analyzeAndPlanGoal, evaluateDeliverable, toTaskResult } from './supervisor-planner';
import {
  evaluateDependencies,
  findDependencyCycle,
  selectRunnableTasks,
  validateDelegationHop,
} from './task-graph';
import { runPostDeliveryValidations } from './validation-runner';

export interface OrchestratorEngineOptions {
  registry: AdapterRegistry;
  database: MansionDatabase;
  permissionManager?: PermissionManager;
  approvalManager?: ApprovalManager;
  pathValidator?: PathValidator;
  logger?: StructuredLogger;
  allowedRoots?: string[];
  additionalProtectedPaths?: string[];
  projectRoot?: string;
  maxConcurrentExecutions?: number;
  maxDelegationDepth?: number;
  maxRevisions?: number;
  defaultStepTimeoutMs?: number;
  onAgentEvent?: (event: TypedAgentEvent) => void;
  onOrchestrationEvent?: (event: OrchestrationEvent) => void;
}

interface ActiveRunControl {
  taskId: string;
  executionId: string;
  agentId: AdapterId;
  sessionId?: string;
  cancelled: boolean;
  timedOut: boolean;
  timer?: ReturnType<typeof setTimeout>;
  validationAbort?: AbortController;
}

export class OrchestratorEngine {
  private readonly registry: AdapterRegistry;
  private readonly database: MansionDatabase;
  private readonly permissionManager?: PermissionManager;
  private readonly approvalManager?: ApprovalManager;
  private readonly pathValidator: PathValidator;
  private readonly logger?: StructuredLogger;
  private readonly allowedRoots: string[];
  private readonly additionalProtectedPaths: string[];
  private readonly projectRoot?: string;
  private readonly maxConcurrentExecutions: number;
  private readonly maxDelegationDepth: number;
  private readonly maxRevisions: number;
  private readonly defaultStepTimeoutMs: number;
  private readonly onAgentEvent?: (event: TypedAgentEvent) => void;
  private readonly onOrchestrationEvent?: (event: OrchestrationEvent) => void;

  private readonly activeRuns = new Map<string, ActiveRunControl>();
  private scheduling = false;

  constructor(options: OrchestratorEngineOptions) {
    this.registry = options.registry;
    this.database = options.database;
    this.permissionManager = options.permissionManager;
    this.approvalManager = options.approvalManager;
    this.pathValidator = options.pathValidator ?? new PathValidator(options.logger);
    this.logger = options.logger;
    this.allowedRoots = options.allowedRoots ?? [];
    this.additionalProtectedPaths = options.additionalProtectedPaths ?? [];
    this.projectRoot = options.projectRoot;
    this.maxConcurrentExecutions = options.maxConcurrentExecutions ?? 2;
    this.maxDelegationDepth = options.maxDelegationDepth ?? 5;
    this.maxRevisions = options.maxRevisions ?? 1;
    this.defaultStepTimeoutMs = options.defaultStepTimeoutMs ?? 60_000;
    this.onAgentEvent = options.onAgentEvent;
    this.onOrchestrationEvent = options.onOrchestrationEvent;
  }

  /** Reconcile stale running tasks left from previous session crash/exit */
  recoverOnStartup(): number {
    return this.database.recoverInterruptedOrchestrations();
  }

  /** Receive a Master objective, decompose into DAG tasks (Hermes supervisor), and start execution */
  async submitGoal(req: OrchestrationGoalRequest): Promise<{
    rootGroupId: string;
    plannerSource: 'hermes' | 'capability_fallback';
    summary: string;
    tasks: Task[];
  }> {
    return TraceContext.runWith({}, async () => {
      const supervisorId = req.supervisorId ?? 'hermes';
      const supervisorAdapter = this.registry.getAdapter(supervisorId);
      const availableAgents = this.registry.listPublicInfo();

      const plan = await analyzeAndPlanGoal({
        title: req.title,
        description: req.description,
        availableAgents,
        supervisorAdapter,
        timeoutMs: req.stepTimeoutMs ?? this.defaultStepTimeoutMs,
      });

      const rootGroupId = generateUUID();
      const keyToTaskId = new Map<string, string>();
      const orderedIds: string[] = [];

      for (const step of plan.steps) {
        const taskId = generateUUID();
        keyToTaskId.set(step.key, taskId);
        orderedIds.push(taskId);
      }

      const createdTasks: Task[] = plan.steps.map((step, idx) => {
        const taskId = orderedIds[idx]!;
        const deps = step.dependencies
          .map(depKey => keyToTaskId.get(depKey))
          .filter((id): id is string => Boolean(id));

        return this.database.createTask({
          id: taskId,
          title: step.title,
          description: step.description,
          priority: req.priority,
          status: 'pending',
          assignee: step.assignee,
          creator: plan.plannerSource === 'hermes' ? 'hermes' : 'master',
          dependencies: deps,
          acceptanceCriteria:
            step.acceptanceCriteria.length > 0
              ? step.acceptanceCriteria
              : (req.acceptanceCriteria ?? ['Execução concluída sem erros']),
          metadata: {
            rootGroupId,
            goalTitle: req.title,
            plannerSource: plan.plannerSource,
            delegationChain:
              plan.plannerSource === 'hermes' && step.assignee !== supervisorId
                ? ['master', supervisorId]
                : ['master'],
            stepTimeoutMs: req.stepTimeoutMs ?? this.defaultStepTimeoutMs,
            revisionCount: 0,
          },
        });
      });

      const cycle = findDependencyCycle(this.database.listTasks());
      if (cycle) {
        for (const t of createdTasks) {
          this.database.updateTask(t.id, {
            status: 'failed',
            result: {
              success: false,
              error: `Ciclo de dependências rejeitado: ${cycle.join(' -> ')}`,
            },
          });
        }
        throw new Error(`Circular dependency detected in plan: ${cycle.join(' -> ')}`);
      }

      this.emitOrchestration({
        type: 'goal_planned',
        taskId: createdTasks[0]?.id ?? rootGroupId,
        message: `${plan.summary} (${createdTasks.length} etapa(s), origem: ${plan.plannerSource})`,
        timestamp: Date.now(),
      });

      if (req.autoExecute !== false) {
        void this.processQueue();
      }

      return {
        rootGroupId,
        plannerSource: plan.plannerSource,
        summary: plan.summary,
        tasks: createdTasks,
      };
    });
  }

  /** Create a standalone or dependent task safely (validating cycles upfront) */
  createOrchestratedTask(input: Partial<Task>): Task {
    const taskId = input.id ?? generateUUID();
    const allExisting = this.database.listTasks();
    const cycle = findDependencyCycle([
      ...allExisting,
      { id: taskId, dependencies: input.dependencies ?? [] },
    ]);
    if (cycle) {
      throw new Error(`Circular task dependency detected: ${cycle.join(' -> ')}`);
    }
    return this.database.createTask({
      ...input,
      id: taskId,
      status: input.assignee ? 'assigned' : 'pending',
    });
  }

  /** Schedule and run one pass of runnable tasks (respecting concurrency & dependency DAG) */
  processQueue(): Promise<void> {
    if (this.scheduling) return Promise.resolve();
    this.scheduling = true;

    try {
      const tasks = this.database.listTasks();
      const byId = new Map(tasks.map(t => [t.id, t]));

      // Mark any waiting tasks whose upstream dependencies failed/cancelled as failed immediately
      for (const task of tasks) {
        if (task.status !== 'pending' && task.status !== 'assigned') continue;
        const depState = evaluateDependencies(task, byId);
        if (!depState.ready && depState.reason === 'blocked_failed') {
          this.database.updateTask(task.id, {
            status: 'failed',
            completedAt: Date.now(),
            metadata: {
              ...task.metadata,
              blockedByDependency: depState.failedDeps,
            },
            result: {
              success: false,
              error: `Bloqueada por falha/cancelamento da dependência: ${depState.failedDeps.join(', ')}`,
            },
          });
        }
      }

      const freshTasks = this.database.listTasks();
      const runnable = selectRunnableTasks(freshTasks);
      const availableSlots = Math.max(0, this.maxConcurrentExecutions - this.activeRuns.size);
      const batch = runnable.slice(0, availableSlots);

      for (const task of batch) {
        if (!task.assignee) continue;
        if (this.isAgentBusy(task.assignee)) continue;
        void this.executeTask(task.id);
      }
    } finally {
      this.scheduling = false;
    }

    return Promise.resolve();
  }

  /** Execute a single task on its assigned real agent adapter */
  async executeTask(taskId: string): Promise<Task | null> {
    const task = this.database.getTask(taskId);
    if (!task) return null;

    if (!task.assignee) {
      return this.failTask(task, 'Nenhum agente atribuído para executar a tarefa.');
    }
    const assignedAgent: AdapterId = task.assignee;

    const byId = new Map(this.database.listTasks().map(t => [t.id, t]));
    const depState = evaluateDependencies(task, byId);
    if (!depState.ready) {
      if (depState.reason === 'blocked_failed') {
        return this.failTask(
          task,
          `Dependência falhou/cancelada: ${depState.failedDeps.join(', ')}`
        );
      }
      return task;
    }

    if (this.activeRuns.size >= this.maxConcurrentExecutions) {
      return task;
    }

    const chain = Array.isArray(task.metadata.delegationChain)
      ? (task.metadata.delegationChain as AdapterId[])
      : [];
    const hopCheck = validateDelegationHop(chain, assignedAgent, this.maxDelegationDepth);
    if (!hopCheck.allowed) {
      return this.failTask(task, hopCheck.reason);
    }

    // Security check (never bypass PermissionManager)
    if (this.permissionManager) {
      const permSet = task.metadata.permissions as PermissionSet | undefined;
      if (permSet) {
        this.permissionManager.registerProfile({
          id: assignedAgent,
          name: assignedAgent,
          permissions: permSet,
          approvalRequired: [
            'file_write',
            'command_exec',
            'network_request',
            'delete',
            'spend_credits',
          ],
        });
      }
      const permDecision = await this.permissionManager.enforce(assignedAgent, {
        type: 'tool_use',
        resource: 'orchestration:delegate',
      });
      if (!permDecision.allowed) {
        this.logMessage({
          taskId: task.id,
          executionId: 'pre-flight',
          fromAgentId: 'system',
          toAgentId: assignedAgent,
          role: 'supervisor',
          content: `Delegação bloqueada por política de segurança: ${permDecision.reason}`,
          status: 'blocked',
        });
        return this.failTask(task, `Bloqueado por permissão: ${permDecision.reason}`);
      }
    }

    const adapter = this.registry.getAdapter(assignedAgent);
    if (!adapter) {
      return this.failTask(
        task,
        `Agente "${assignedAgent}" não está habilitado ou conectado no AdapterRegistry.`
      );
    }

    const executionId = generateUUID();
    const runId = generateUUID();
    const now = Date.now();
    const prevExecs = this.database.listExecutions(task.id);
    const attempt = prevExecs.length + 1;
    const delegationChain = [...chain, assignedAgent];

    const control: ActiveRunControl = {
      taskId: task.id,
      executionId,
      agentId: assignedAgent,
      cancelled: false,
      timedOut: false,
    };
    this.activeRuns.set(task.id, control);

    const execRecord: OrchestrationExecution = {
      executionId,
      taskId: task.id,
      runId,
      agentId: assignedAgent,
      attempt,
      status: 'running',
      delegationChain,
      startedAt: now,
    };
    this.database.saveExecution(execRecord);
    this.database.updateTask(task.id, {
      status: 'running',
      startedAt: task.startedAt ?? now,
    });

    this.emitOrchestration({
      type: 'execution_started',
      taskId: task.id,
      executionId,
      agentId: assignedAgent,
      message: `Iniciando "${task.title}" em ${assignedAgent} (tentativa #${attempt})`,
      timestamp: now,
    });

    const prompt = this.buildPromptWithDependencies(task);
    this.logMessage({
      taskId: task.id,
      executionId,
      fromAgentId: chain[chain.length - 1] ?? 'hermes',
      toAgentId: assignedAgent,
      role: 'delegate',
      content: prompt,
      status: 'delivered',
    });

    let accumulatedText = '';
    let streamError: string | undefined;
    let sequence = 0;

    try {
      const sessionId = await adapter.createSession({
        sessionId: generateUUID(),
        characterId: assignedAgent,
        instructions: `Tarefa orquestrada (${task.id}): ${task.title}. Critérios: ${task.acceptanceCriteria.join('; ') || 'concluir com clareza'}.`,
      });
      control.sessionId = sessionId;
      execRecord.sessionId = sessionId;
      this.database.saveExecution(execRecord);

      const stepTimeoutMs =
        typeof task.metadata.stepTimeoutMs === 'number'
          ? task.metadata.stepTimeoutMs
          : this.defaultStepTimeoutMs;

      const stream = await adapter.sendMessage(sessionId, prompt, { stream: true });

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        control.timer = setTimeout(() => {
          control.timedOut = true;
          void adapter.cancelTurn(sessionId).catch(() => undefined);
          reject(
            new Error(`Timeout após ${stepTimeoutMs}ms aguardando resposta de ${assignedAgent}`)
          );
        }, stepTimeoutMs);
      });

      await Promise.race([
        (async () => {
          for await (const rawEv of stream) {
            if (control.cancelled || control.timedOut) break;
            const enriched: TypedAgentEvent = {
              ...rawEv,
              sessionId: rawEv.sessionId ?? sessionId,
              runId: rawEv.runId ?? runId,
              sequence: rawEv.sequence ?? ++sequence,
              correlationId: rawEv.correlationId ?? runId,
            };
            this.onAgentEvent?.(enriched);

            if (enriched.type === 'message_delta') {
              accumulatedText += enriched.payload.text;
            } else if (enriched.type === 'message_complete' && enriched.payload.text) {
              accumulatedText = enriched.payload.text;
            } else if (enriched.type === 'approval_request') {
              this.database.updateTask(task.id, { status: 'waiting_approval' });
              this.database.saveExecution({ ...execRecord, status: 'waiting_approval' });
              if (this.approvalManager) {
                const reqApprovalId = enriched.payload.approvalId;
                void this.approvalManager
                  .request({
                    id: reqApprovalId,
                    agentId: assignedAgent,
                    type: 'command_exec',
                    resource: enriched.payload.tool,
                    preview: enriched.payload.preview,
                    correlationId: runId,
                  })
                  .then(async decision => {
                    const adapterDecision = decision === 'reject' ? 'reject' : 'approve';
                    await adapter
                      .resolveApproval(reqApprovalId, adapterDecision, 'Orchestrator approval')
                      .catch(() => undefined);
                  });
              }
            } else if (enriched.type === 'error') {
              streamError = enriched.payload.message;
            } else if (enriched.type === 'turn_complete') {
              if (enriched.payload.status === 'cancelled') {
                control.cancelled = true;
              } else if (enriched.payload.status === 'failed' && !streamError) {
                streamError = 'Turno finalizado com status failed';
              }
            }
          }
        })(),
        timeoutPromise,
      ]);
    } catch (error) {
      streamError = error instanceof Error ? error.message : 'Erro desconhecido na execução';
    } finally {
      if (control.timer) clearTimeout(control.timer);
      this.activeRuns.delete(task.id);
    }

    const completedAt = Date.now();
    const durationMs = completedAt - now;

    if (control.cancelled) {
      const updated = this.database.updateTask(task.id, {
        status: 'cancelled',
        completedAt,
        result: { success: false, output: accumulatedText, error: 'Execução cancelada' },
      });
      this.database.saveExecution({
        ...execRecord,
        status: 'cancelled',
        completedAt,
        durationMs,
        error: 'Execução cancelada',
      });
      this.emitOrchestration({
        type: 'execution_cancelled',
        taskId: task.id,
        executionId,
        agentId: task.assignee,
        timestamp: completedAt,
      });
      void this.processQueue();
      return updated;
    }

    // F09-QA-003 + F09-QA-004: Verify deliverables on disk & run allowlisted post-delivery checks
    const effectiveRoots = this.resolveEffectiveAllowedRoots(task);
    let deliverableVerification: Awaited<ReturnType<typeof verifyDeliverables>> | undefined;
    let validationSummary: Awaited<ReturnType<typeof runPostDeliveryValidations>> | undefined;

    let validationAborted = false;

    if (!streamError && accumulatedText.trim().length > 0 && !control.timedOut) {
      deliverableVerification = await verifyDeliverables({
        task,
        agentId: assignedAgent,
        outputText: accumulatedText,
        allowedRoots: effectiveRoots,
        additionalProtectedPaths: this.additionalProtectedPaths,
        pathValidator: this.pathValidator,
        permissionManager: this.permissionManager,
        database: this.database,
        logger: this.logger,
      });

      if (deliverableVerification.totalExpected > 0 || deliverableVerification.status !== 'valid') {
        this.emitOrchestration({
          type: 'deliverables_verified',
          taskId: task.id,
          executionId,
          agentId: assignedAgent,
          message: deliverableVerification.notes,
          timestamp: Date.now(),
        });
      }

      if (deliverableVerification.status === 'valid') {
        const valAbort = new AbortController();
        control.validationAbort = valAbort;
        this.activeRuns.set(task.id, control);
        try {
          validationSummary = await runPostDeliveryValidations({
            task,
            executionId,
            agentId: assignedAgent,
            deliverableSummary: deliverableVerification,
            allowedRoots: effectiveRoots,
            additionalProtectedPaths: this.additionalProtectedPaths,
            projectRoot: this.projectRoot,
            pathValidator: this.pathValidator,
            permissionManager: this.permissionManager,
            approvalManager: this.approvalManager,
            database: this.database,
            logger: this.logger,
            signal: valAbort.signal,
          });
        } finally {
          validationAborted = valAbort.signal.aborted;
          this.activeRuns.delete(task.id);
        }

        if (validationSummary.runs.length > 0 || validationSummary.status !== 'passed') {
          this.emitOrchestration({
            type: 'validations_completed',
            taskId: task.id,
            executionId,
            agentId: assignedAgent,
            message: validationSummary.notes,
            timestamp: Date.now(),
          });
        }
      }
    }

    if (validationAborted || this.database.getTask(task.id)?.status === 'cancelled') {
      const updated = this.database.updateTask(task.id, {
        status: 'cancelled',
        completedAt: Date.now(),
        result: { success: false, output: accumulatedText, error: 'Validação cancelada' },
      });
      this.database.saveExecution({
        ...execRecord,
        status: 'cancelled',
        completedAt: Date.now(),
        durationMs: Date.now() - now,
        error: 'Validação cancelada',
      });
      this.emitOrchestration({
        type: 'execution_cancelled',
        taskId: task.id,
        executionId,
        agentId: task.assignee,
        timestamp: Date.now(),
      });
      void this.processQueue();
      return updated;
    }

    // Evaluate deliverable against acceptance criteria, disk verification (F09-QA-003) & tests (F09-QA-004)
    const review = evaluateDeliverable(task, accumulatedText, streamError, {
      deliverableVerification,
      validationStatus: validationSummary?.status,
      validationNotes: validationSummary?.notes,
      validationRuns: validationSummary?.runs,
    });
    const revisionCount =
      typeof task.metadata.revisionCount === 'number' ? task.metadata.revisionCount : 0;

    if (
      !review.approved &&
      review.requiresRevision &&
      !control.timedOut &&
      revisionCount < this.maxRevisions
    ) {
      this.logMessage({
        taskId: task.id,
        executionId,
        fromAgentId: 'hermes',
        toAgentId: task.assignee,
        role: 'review',
        content: `Correção solicitada (${revisionCount + 1}/${this.maxRevisions}): ${review.notes}`,
        status: 'rejected',
      });
      this.database.saveExecution({
        ...execRecord,
        status: 'failed',
        completedAt,
        durationMs,
        output: accumulatedText,
        error: review.notes,
      });
      const retried = this.database.updateTask(task.id, {
        status: 'pending',
        metadata: {
          ...task.metadata,
          inReview: true,
          revisionCount: revisionCount + 1,
          lastReviewFeedback: review.notes,
        },
        result: toTaskResult(review, accumulatedText, {
          deliverableVerification,
          validationRuns: validationSummary?.runs,
        }),
      });
      void this.processQueue();
      return retried;
    }

    const finalStatus =
      review.qaDecision === 'inconclusive'
        ? 'waiting_approval'
        : review.approved
          ? 'completed'
          : 'failed';
    const taskResult = toTaskResult(review, accumulatedText, {
      deliverableVerification,
      validationRuns: validationSummary?.runs,
    });

    this.logMessage({
      taskId: task.id,
      executionId,
      fromAgentId: task.assignee,
      toAgentId: 'hermes',
      role: 'review',
      content: review.approved ? accumulatedText : review.notes,
      status: review.approved ? 'delivered' : 'rejected',
    });

    this.database.saveExecution({
      ...execRecord,
      status: finalStatus,
      completedAt: Date.now(),
      durationMs: Date.now() - now,
      output: accumulatedText,
      error: taskResult.error,
    });
    const finalTask = this.database.updateTask(task.id, {
      status: finalStatus,
      completedAt: finalStatus === 'waiting_approval' ? undefined : Date.now(),
      metadata: {
        ...task.metadata,
        inReview: finalStatus === 'waiting_approval',
      },
      result: taskResult,
    });

    this.emitOrchestration({
      type:
        finalStatus === 'completed'
          ? 'execution_completed'
          : finalStatus === 'waiting_approval'
            ? 'task_reviewed'
            : 'execution_failed',
      taskId: task.id,
      executionId,
      agentId: task.assignee,
      message: review.notes,
      timestamp: Date.now(),
    });

    this.logger?.info({
      action:
        finalStatus === 'completed'
          ? 'orchestration_task_completed'
          : finalStatus === 'waiting_approval'
            ? 'orchestration_task_inconclusive'
            : 'orchestration_task_failed',
      agentId: task.assignee,
      payload: { taskId: task.id, executionId, durationMs: Date.now() - now },
    });

    void this.processQueue();
    return finalTask;
  }

  /** Cancel active or queued task execution and propagate cancellation safely */
  async cancelTask(taskId: string): Promise<boolean> {
    const control = this.activeRuns.get(taskId);
    if (control) {
      control.cancelled = true;
      if (control.timer) clearTimeout(control.timer);
      control.validationAbort?.abort();
      if (control.sessionId) {
        const adapter = this.registry.getAdapter(control.agentId);
        await adapter?.cancelTurn(control.sessionId).catch(() => undefined);
      }
      this.activeRuns.delete(taskId);
    }

    const ok = this.database.cancelTask(taskId);
    if (ok) {
      this.emitOrchestration({
        type: 'execution_cancelled',
        taskId,
        timestamp: Date.now(),
      });
      void this.processQueue();
    }
    return ok;
  }

  /** Reassign a pending/failed task to another adapter cleanly (H-010) */
  reassignTask(taskId: string, newAgentId: AdapterId): Task | null {
    const task = this.database.getTask(taskId);
    if (!task || this.activeRuns.has(taskId)) return null;

    const updated = this.database.updateTask(taskId, {
      assignee: newAgentId,
      status: 'assigned',
      metadata: {
        ...task.metadata,
        reassignedAt: Date.now(),
      },
    });
    if (updated) {
      this.logMessage({
        taskId,
        executionId: 'reassignment',
        fromAgentId: 'master',
        toAgentId: newAgentId,
        role: 'master',
        content: `Tarefa reatribuída para ${newAgentId}`,
        status: 'delivered',
      });
      void this.processQueue();
    }
    return updated;
  }

  /** Master supervision action: approve, reject, or request revision (H-012) */
  reviewTask(
    taskId: string,
    decision: 'approve' | 'reject' | 'request_revision',
    notes?: string
  ): Task | null {
    const task = this.database.getTask(taskId);
    if (!task) return null;

    if (decision === 'request_revision') {
      const updated = this.database.updateTask(taskId, {
        status: 'pending',
        metadata: {
          ...task.metadata,
          lastReviewFeedback: notes ?? 'Revisão solicitada pelo Master',
        },
      });
      this.emitOrchestration({
        type: 'task_reviewed',
        taskId,
        message: notes ?? 'Revisão solicitada pelo Master',
        timestamp: Date.now(),
      });
      void this.processQueue();
      return updated;
    }

    const nextStatus = decision === 'approve' ? 'completed' : 'rejected';
    const updated = this.database.updateTask(taskId, {
      status: nextStatus,
      completedAt: task.completedAt ?? Date.now(),
      result: {
        success: decision === 'approve',
        output: task.result?.output,
        error: decision === 'reject' ? (notes ?? 'Rejeitado pelo Master') : undefined,
        reviewedBy: 'master',
        reviewedAt: Date.now(),
        reviewNotes: notes ?? (decision === 'approve' ? 'Aprovado pelo Master' : 'Rejeitado'),
      },
    });

    this.emitOrchestration({
      type: 'task_reviewed',
      taskId,
      message: notes ?? nextStatus,
      timestamp: Date.now(),
    });
    void this.processQueue();
    return updated;
  }

  getStatusSnapshot(): OrchestrationStatusSnapshot {
    const tasks = this.database.listTasks();
    const busySet = new Set(Array.from(this.activeRuns.values()).map(r => r.agentId));
    const availableAgents = this.registry
      .listPublicInfo()
      .filter(a => a.healthy && !busySet.has(a.id))
      .map(a => a.id);

    return {
      pendingCount: tasks.filter(t => t.status === 'pending' || t.status === 'assigned').length,
      runningCount: tasks.filter(t => t.status === 'running').length,
      waitingApprovalCount: tasks.filter(t => t.status === 'waiting_approval').length,
      completedCount: tasks.filter(t => t.status === 'completed').length,
      failedCount: tasks.filter(t => t.status === 'failed' || t.status === 'rejected').length,
      busyAgents: Array.from(busySet),
      availableAgents,
      maxConcurrentExecutions: this.maxConcurrentExecutions,
    };
  }

  listExecutions(taskId?: string): OrchestrationExecution[] {
    return this.database.listExecutions(taskId);
  }

  listMessages(taskId?: string): OrchestrationMessage[] {
    return this.database.listOrchestrationMessages(taskId);
  }

  listValidationRuns(taskId?: string): ValidationRunResult[] {
    return this.database.listValidationRuns(taskId);
  }

  private resolveEffectiveAllowedRoots(task: Task): string[] {
    if (this.allowedRoots.length === 0) {
      return [];
    }
    if (!Array.isArray(task.metadata.allowedRoots) || task.metadata.allowedRoots.length === 0) {
      return this.allowedRoots;
    }
    const narrowed = task.metadata.allowedRoots
      .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
      .filter(
        candidate =>
          this.pathValidator.validatePath(candidate, {
            allowedRoots: this.allowedRoots,
            additionalProtectedPaths: this.additionalProtectedPaths,
            allowNonExistent: false,
          }).safe
      );
    return narrowed.length > 0 ? narrowed : this.allowedRoots;
  }

  private buildPromptWithDependencies(task: Task): string {
    const parts = [`[Tarefa: ${task.title}]`, task.description || task.title];

    if (task.dependencies.length > 0) {
      const upstreamOutputs: string[] = [];
      for (const depId of task.dependencies) {
        const dep = this.database.getTask(depId);
        if (dep?.result?.output) {
          const filesLine =
            dep.result.files && dep.result.files.length > 0
              ? `\nArquivos verificados: ${dep.result.files.join(', ')}`
              : '';
          upstreamOutputs.push(
            `- ${dep.title} (${dep.assignee ?? 'agent'}):${filesLine}\n${dep.result.output}`
          );
        }
      }
      if (upstreamOutputs.length > 0) {
        parts.push(`Resultados das etapas anteriores:\n${upstreamOutputs.join('\n\n')}`);
      }
    }

    if (typeof task.metadata.lastReviewFeedback === 'string') {
      parts.push(`Feedback de revisão anterior:\n${task.metadata.lastReviewFeedback}`);
    }

    if (task.acceptanceCriteria.length > 0) {
      parts.push(`Critérios de aceitação:\n- ${task.acceptanceCriteria.join('\n- ')}`);
    }

    return parts.join('\n\n');
  }

  private isAgentBusy(agentId: AdapterId): boolean {
    for (const run of this.activeRuns.values()) {
      if (run.agentId === agentId) return true;
    }
    return false;
  }

  private failTask(task: Task, reason: string): Task | null {
    return this.database.updateTask(task.id, {
      status: 'failed',
      completedAt: Date.now(),
      result: { success: false, error: reason },
    });
  }

  private logMessage(entry: Omit<OrchestrationMessage, 'id' | 'timestamp'>): void {
    const msg: OrchestrationMessage = {
      id: generateUUID(),
      timestamp: Date.now(),
      ...entry,
    };
    this.database.appendOrchestrationMessage(msg);
    this.emitOrchestration({
      type: 'message_logged',
      taskId: entry.taskId,
      executionId: entry.executionId,
      message: `${entry.fromAgentId} -> ${entry.toAgentId}: ${entry.role}`,
      timestamp: msg.timestamp,
    });
  }

  private emitOrchestration(ev: OrchestrationEvent): void {
    this.onOrchestrationEvent?.(ev);
  }
}
