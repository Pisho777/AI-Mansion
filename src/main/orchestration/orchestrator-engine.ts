/**
 * Multi-Agent Orchestrator Engine — AI MANSION (Bloco H / Fase 9)
 * Coordinates Hermes as supervisor alongside real agent adapters:
 * - Goal decomposition & DAG dependency enforcement
 * - Concurrency & delegation cycle/depth limits
 * - Security permission gating & approval propagation
 * - Persistent SQLite state across restarts
 * - Timeout, disconnect, cancellation, reassignment, and deliverable QA review
 */

import { detectProviderLimitNotice, REVIEW_TEXT_TEMPLATE } from './review-decision-parser';
import { existsSync } from 'node:fs';
import type {
  AdapterId,
  DeliverableVersion,
  MasterReviewSubmission,
  OrchestrationEvent,
  OrchestrationExecution,
  OrchestrationGoalRequest,
  OrchestrationMessage,
  OrchestrationStatusSnapshot,
  OrganizationalAgentProfile,
  PermissionSet,
  ProjectRunStartRequest,
  ProjectRunStartResult,
  PromptCompositionSnapshot,
  ReviewDecision,
  ReviewDecisionStatus,
  ReviewIssue,
  Task,
  TaskHandoff,
  TypedAgentEvent,
  ValidationRunResult,
  WorkflowFailurePolicy,
  WorkflowRoutingConditionType,
  WorkflowStep,
  WorkflowStepType,
} from '@shared/types';
import { masterReviewSubmissionSchema, projectRunStartSchema } from '@shared/schemas';
import { NotFoundError, ValidationError, generateUUID } from '@shared/utils';
import type { AdapterRegistry } from '../adapters';
import type { StructuredLogger } from '../observability/structured-logger';
import { TraceContext } from '../observability/trace-context';
import { ChannelScopeError, isPathInside } from '../channels/channel-scope';
import type { MansionDatabase } from '../persistence/database';
import type { ApprovalManager } from '../security/approval-manager';
import { inferAdapterApprovalType } from '../security/ceo-approval-gate';
import { PathValidator } from '../security/path-validator';
import type { PermissionManager } from '../security/permission-manager';
import { verifyDeliverables } from './deliverable-verifier';
import { HandoffManager } from './handoff-manager';
import type {
  CeoFailoverDecision,
  ExecutionRoute,
  OrchestratorOperationsHooks,
} from './operations-hooks';
import type { OrganizationService } from './organization-service';
import {
  analyzeAndPlanGoal,
  evaluateDeliverable,
  evaluateWithFormalReview,
  toTaskResult,
} from './supervisor-planner';
import {
  evaluateDependencies,
  findDependencyCycle,
  selectRunnableTasks,
  validateDelegationHop,
} from './task-graph';
import { runPostDeliveryValidations } from './validation-runner';

export interface DeliverableProcessorResult {
  status: 'passed' | 'failed';
  notes: string;
  /** Text appended to the task output when the tool succeeded (e.g. the produced package) */
  appendOutput?: string;
}

export type DeliverableProcessor = (params: {
  task: Task;
  output: string;
  signal: AbortSignal;
}) => Promise<DeliverableProcessorResult | null>;

export interface OrchestratorExecutionSessionContext {
  taskId: string;
  taskTitle: string;
  executionId: string;
  runId: string;
  sessionId: string;
  agentId: string;
  agentProfileId: string | null;
  characterId: string | null;
  channelId: string | null;
  cwd: string | null;
  startedAt: number;
}

export interface OrchestratorEngineOptions {
  registry: AdapterRegistry;
  database: MansionDatabase;
  permissionManager?: PermissionManager;
  approvalManager?: ApprovalManager;
  pathValidator?: PathValidator;
  organizationService?: OrganizationService;
  handoffManager?: HandoffManager;
  logger?: StructuredLogger;
  allowedRoots?: string[];
  /**
   * Root that holds every channel workspace (ADR-013). Channel tasks are validated against it
   * instead of the global roots, and global tasks can never be narrowed into it.
   */
  channelWorkspacesRoot?: string;
  /**
   * FARM-E hook: runs after a channel task's validations with the agent's answer. Returns null
   * when the answer holds no tool request.
   */
  deliverableProcessor?: DeliverableProcessor;
  additionalProtectedPaths?: string[];
  projectRoot?: string;
  maxConcurrentExecutions?: number;
  maxDelegationDepth?: number;
  maxRevisions?: number;
  defaultStepTimeoutMs?: number;
  onAgentEvent?: (event: TypedAgentEvent) => void;
  /**
   * OBS-ACTIVITY-01: the adapter session an execution runs on is not a conversation. This
   * links it to its task/profile/character/cwd so its events can be attributed and shown.
   */
  onExecutionSession?: (context: OrchestratorExecutionSessionContext) => void;
  onOrchestrationEvent?: (event: OrchestrationEvent) => void;
  onCharacterActivity?: (activity: {
    characterId: string;
    agentId: AdapterId;
    agentProfileId?: string;
    taskId: string;
    status: 'working' | 'idle' | 'waiting_approval' | 'error';
  }) => void;
}

interface ActiveRunControl {
  taskId: string;
  executionId: string;
  agentId: AdapterId;
  agentProfileId?: string;
  characterId?: string;
  sessionId?: string;
  cancelled: boolean;
  timedOut: boolean;
  timer?: ReturnType<typeof setTimeout>;
  validationAbort?: AbortController;
  /** Last event received from the agent (epoch ms): a step is not cut while the agent works */
  lastActivityAt?: number;
  /** Times the step deadline was extended because the agent was still active */
  extensions?: number;
}

/** An agent that produced an event within this window is still working. */
export const ACTIVE_AGENT_WINDOW_MS = 15 * 60_000;
/** Extra time granted each time the deadline finds the agent still working. */
export const DEADLINE_EXTENSION_MS = 15 * 60_000;

export class OrchestratorEngine {
  private readonly registry: AdapterRegistry;
  private readonly database: MansionDatabase;
  private readonly permissionManager?: PermissionManager;
  private readonly approvalManager?: ApprovalManager;
  private readonly pathValidator: PathValidator;
  private readonly organizationService?: OrganizationService;
  private readonly handoffManager: HandoffManager;
  private readonly logger?: StructuredLogger;
  private readonly allowedRoots: string[];
  private readonly channelWorkspacesRoot?: string;
  private readonly deliverableProcessor?: DeliverableProcessor;
  private readonly additionalProtectedPaths: string[];
  private readonly projectRoot?: string;
  private readonly maxConcurrentExecutions: number;
  private readonly maxDelegationDepth: number;
  private readonly maxRevisions: number;
  private readonly defaultStepTimeoutMs: number;
  private readonly onAgentEvent?: (event: TypedAgentEvent) => void;
  private readonly onExecutionSession?: (context: OrchestratorExecutionSessionContext) => void;
  private readonly onOrchestrationEvent?: (event: OrchestrationEvent) => void;
  private readonly onCharacterActivity?: OrchestratorEngineOptions['onCharacterActivity'];

  private readonly activeRuns = new Map<string, ActiveRunControl>();
  private readonly launchingTasks = new Set<string>();
  private scheduling = false;
  private stopped = false;
  /** Autonomous Operations layer (OPS-AUTO); absent = legacy behaviour */
  private operationsHooks?: OrchestratorOperationsHooks;

  constructor(options: OrchestratorEngineOptions) {
    this.registry = options.registry;
    this.database = options.database;
    this.permissionManager = options.permissionManager;
    this.approvalManager = options.approvalManager;
    this.pathValidator = options.pathValidator ?? new PathValidator(options.logger);
    this.organizationService = options.organizationService;
    this.handoffManager =
      options.handoffManager ?? new HandoffManager(options.database, options.logger);
    this.logger = options.logger;
    this.allowedRoots = options.allowedRoots ?? [];
    this.channelWorkspacesRoot = options.channelWorkspacesRoot;
    this.deliverableProcessor = options.deliverableProcessor;
    this.additionalProtectedPaths = options.additionalProtectedPaths ?? [];
    this.projectRoot = options.projectRoot;
    this.maxConcurrentExecutions = options.maxConcurrentExecutions ?? 2;
    this.maxDelegationDepth = options.maxDelegationDepth ?? 5;
    this.maxRevisions = options.maxRevisions ?? 1;
    this.defaultStepTimeoutMs = options.defaultStepTimeoutMs ?? 60_000;
    this.onAgentEvent = options.onAgentEvent;
    this.onExecutionSession = options.onExecutionSession;
    this.onOrchestrationEvent = options.onOrchestrationEvent;
    this.onCharacterActivity = options.onCharacterActivity;
  }

  /** Stop active runs and prevent background queue ticks during shutdown */
  shutdown(): void {
    this.stopped = true;
    for (const control of this.activeRuns.values()) {
      control.cancelled = true;
      if (control.timer) clearTimeout(control.timer);
      control.validationAbort?.abort();
    }
    this.activeRuns.clear();
  }

  private isStopped(): boolean {
    return this.stopped;
  }

  /** Attach the Autonomous Operations layer (Supervisor, contracts, independent validation). */
  setOperationsHooks(hooks: OrchestratorOperationsHooks | undefined): void {
    this.operationsHooks = hooks;
  }

  /** True while the task is launching or running in this process (not just marked running). */
  isTaskActive(taskId: string): boolean {
    return this.activeRuns.has(taskId) || this.launchingTasks.has(taskId);
  }

  /** Reconcile stale running tasks left from previous session crash/exit */
  recoverOnStartup(): number {
    return this.database.recoverInterruptedOrchestrations();
  }

  /** Reconcile interrupted runs and automatically resume remaining pending workflow/queued tasks */
  recoverAndResumePending(autoResumeQueue = true): number {
    const recovered = this.database.recoverInterruptedOrchestrations();
    if (autoResumeQueue) {
      const pending = this.database
        .listTasks()
        .filter(t => t.status === 'pending' || t.status === 'assigned');
      if (pending.length > 0) {
        void this.processQueue();
      }
    }
    return recovered;
  }

  /** Reopen tasks interrupted by an unexpected restart within a workflowRunId cleanly */
  resumeInterruptedWorkflow(workflowRunId: string): Task[] {
    const allTasks = this.database.listTasks().filter(t => t.workflowRunId === workflowRunId);
    const reopened: Task[] = [];
    const failedRecoveredIds = new Set(
      allTasks
        .filter(t => t.status === 'failed' && t.metadata.recoveredFromCrash === true)
        .map(t => t.id)
    );

    for (const task of allTasks) {
      const blockedByCrash =
        task.status === 'failed' &&
        Array.isArray(task.metadata.blockedByDependency) &&
        (task.metadata.blockedByDependency as string[]).some(id => failedRecoveredIds.has(id));

      if (failedRecoveredIds.has(task.id) || blockedByCrash) {
        const updated = this.database.updateTask(task.id, {
          status: 'pending',
          completedAt: undefined,
          result: undefined,
          metadata: {
            ...task.metadata,
            recoveredFromCrash: false,
            blockedByDependency: undefined,
            resumedAt: Date.now(),
          },
        });
        if (updated) {
          reopened.push(updated);
        }
      }
    }

    const projectId = allTasks[0]?.projectId;
    if (projectId && reopened.length > 0) {
      const proj = this.database.org.getProject(projectId);
      if (proj) {
        this.database.org.saveProject({ ...proj, status: 'active', completedAt: undefined });
      }
    }

    if (reopened.length > 0) {
      void this.processQueue();
    }
    return reopened;
  }

  /** Real-time active task count grouped by OrganizationalAgentProfile ID */
  getActiveProfileLoad(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const run of this.activeRuns.values()) {
      if (run.agentProfileId) {
        counts.set(run.agentProfileId, (counts.get(run.agentProfileId) ?? 0) + 1);
      }
    }
    return counts;
  }

  /** Start a persistent workflow run for a Project (using immutable WorkflowVersion snapshot) */
  startProjectWorkflow(rawReq: ProjectRunStartRequest): ProjectRunStartResult {
    const parsed = projectRunStartSchema.safeParse(rawReq);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Requisição de projeto inválida'
      );
    }

    const project = this.database.org.getProject(parsed.data.projectId);
    if (!project) {
      throw new NotFoundError('Project', parsed.data.projectId);
    }

    const workflowId = parsed.data.workflowId ?? project.workflowId;
    if (!workflowId) {
      throw new ValidationError(`Projeto "${project.name}" não possui workflow associado.`);
    }

    const workflow = this.database.org.getWorkflow(workflowId);
    if (!workflow) {
      throw new NotFoundError('WorkflowDefinition', workflowId);
    }
    if (!workflow.active) {
      throw new ValidationError(`Workflow "${workflow.name}" está desativado.`);
    }
    if ((workflow.channelId ?? null) !== (project.channelId ?? null)) {
      throw new ChannelScopeError(
        `Workflow "${workflow.name}" (${workflow.channelId ?? 'global'}) não pode rodar no projeto "${project.name}" (${project.channelId ?? 'global'}).`,
        { projectId: project.id, workflowId: workflow.id }
      );
    }
    if (project.channelId) {
      const channel = this.database.channels.getChannel(project.channelId);
      if (!channel || channel.status !== 'active') {
        throw new ChannelScopeError(
          `Canal ${project.channelId} não está ativo; produção não iniciada.`,
          { channelId: project.channelId }
        );
      }
    }

    const wfVersion = this.database.org.getWorkflowVersion(workflow.id, workflow.currentVersion);
    const steps = [...(wfVersion?.steps ?? workflow.steps)].sort(
      (a, b) => a.orderIndex - b.orderIndex
    );
    if (steps.length === 0) {
      throw new ValidationError(`Workflow "${workflow.name}" não possui etapas configuradas.`);
    }

    const cycle = findDependencyCycle(
      steps.map(s => ({ id: s.key, dependencies: s.dependsOnStepKeys }))
    );
    if (cycle) {
      throw new ValidationError(
        `Ciclo de dependências detectado no workflow: ${cycle.join(' -> ')}`
      );
    }

    const workflowRunId = generateUUID();
    const effectiveObjective = parsed.data.objectiveOverride ?? project.objective;
    const projectSupervisorProfileId =
      project.supervisorProfileId ?? workflow.defaultSupervisorProfileId;
    const dept = project.departmentId
      ? this.database.org.getDepartment(project.departmentId)
      : workflow.departmentId
        ? this.database.org.getDepartment(workflow.departmentId)
        : null;
    const deptRequiresSupervisor = dept?.settings.requireSupervisorApproval === true;

    const keyToTaskId = new Map<string, string>();
    for (const step of steps) {
      keyToTaskId.set(step.key, generateUUID());
    }

    const activeLoad = this.getActiveProfileLoad();
    const createdTasks: Task[] = [];

    for (const step of steps) {
      const taskId = keyToTaskId.get(step.key)!;
      const deps = step.dependsOnStepKeys
        .map(k => keyToTaskId.get(k))
        .filter((id): id is string => Boolean(id));

      const supervisorProfileId = step.supervisorProfileId ?? projectSupervisorProfileId;
      let resolvedProfile: OrganizationalAgentProfile | null = null;
      let availabilityReason: string | undefined;

      if (this.organizationService) {
        const selection = this.organizationService.selectEligibleAgentForStep({
          step,
          departmentId: project.departmentId ?? workflow.departmentId,
          activeProfileLoad: activeLoad,
          projectMemberProfileIds: project.memberProfileIds,
          channelId: project.channelId,
        });
        resolvedProfile = selection.profile;
        availabilityReason = selection.reason;
      } else if (step.assigneeProfileId) {
        resolvedProfile = this.database.org.getAgentProfile(step.assigneeProfileId);
        if (
          resolvedProfile &&
          (resolvedProfile.channelId ?? null) !== (project.channelId ?? null)
        ) {
          resolvedProfile = null;
          availabilityReason = 'Agente de outro canal.';
        }
      }

      const stepCriteria = Array.from(
        new Set([...step.acceptanceCriteria, ...project.acceptanceCriteria])
      );
      if (stepCriteria.length === 0) {
        stepCriteria.push('Cumprir integralmente as instruções da etapa');
      }

      const allowedRoots = project.workspaceRoot ? [project.workspaceRoot] : undefined;
      const stepInstructions = [
        `Projeto: ${project.name}`,
        `Objetivo geral: ${effectiveObjective}`,
        step.instructions || step.description,
        step.entryCriteria.length > 0
          ? `Critérios de entrada:\n- ${step.entryCriteria.join('\n- ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const created = this.database.createTask({
        id: taskId,
        title: `${step.name} — ${project.name}`,
        ...(project.channelId ? { channelId: project.channelId } : {}),
        description: stepInstructions,
        priority: parsed.data.priority,
        status: resolvedProfile ? 'assigned' : 'pending',
        assignee: resolvedProfile?.providerAdapterId,
        assigneeProfileId: resolvedProfile?.id ?? step.assigneeProfileId,
        waitingAvailabilityReason: resolvedProfile ? undefined : availabilityReason,
        departmentId: project.departmentId ?? workflow.departmentId,
        roleId: step.roleId ?? resolvedProfile?.roleId,
        supervisorProfileId,
        projectId: project.id,
        workflowId: workflow.id,
        workflowVersion: workflow.currentVersion,
        workflowRunId,
        workflowStepKey: step.key,
        reviewStatus: 'pending_review',
        creator: supervisorProfileId ? 'supervisor' : 'workflow',
        dependencies: deps,
        acceptanceCriteria: stepCriteria,
        metadata: {
          rootGroupId: workflowRunId,
          goalTitle: effectiveObjective,
          plannerSource: 'workflow',
          stepKey: step.key,
          stepName: step.name,
          stepType: step.stepType,
          routingCondition: step.routingCondition,
          conditionKey: step.conditionKey,
          conditionValue: step.conditionValue,
          dependsOnStepKeys: step.dependsOnStepKeys,
          assigneeType: step.assigneeType,
          requestedRoleId: step.roleId,
          requestedProfileId: step.assigneeProfileId,
          substituteProfileIds: step.substituteProfileIds,
          projectMemberProfileIds: project.memberProfileIds,
          requireSupervisorReview:
            deptRequiresSupervisor || step.stepType === 'supervisor_approval',
          stepInstructions,
          expectedDeliverables: step.expectedDeliverables,
          validationCommands: step.validationCommands,
          ...(step.contract ? { stepContract: step.contract } : {}),
          stepTimeoutMs: step.retryPolicy.timeoutMs,
          maxRevisions: step.retryPolicy.maxRevisions,
          maxRetries: step.retryPolicy.maxRetries,
          onFailure: step.retryPolicy.onFailure,
          escalateToSupervisor: step.retryPolicy.escalateToSupervisor,
          allowedRoots,
          waitingAvailabilityReason: resolvedProfile ? undefined : availabilityReason,
          delegationChain:
            supervisorProfileId && supervisorProfileId !== resolvedProfile?.id
              ? ['master', supervisorProfileId]
              : ['master'],
          revisionCount: 0,
          retryCount: 0,
        },
      });
      createdTasks.push(created);
    }

    const updatedProject = this.database.org.saveProject({
      ...project,
      workflowId: workflow.id,
      workflowVersion: workflow.currentVersion,
      activeWorkflowRunId: workflowRunId,
      status: 'active',
      startedAt: project.startedAt ?? Date.now(),
      completedAt: undefined,
    });

    // Supervisor formally distributes first stage (audit & supervised orchestration message)
    const rootSteps = createdTasks.filter(t => t.dependencies.length === 0);
    const supervisorSender = projectSupervisorProfileId ?? 'hermes';
    for (const firstStep of rootSteps) {
      this.logMessage({
        taskId: firstStep.id,
        executionId: `workflow-kickoff:${workflowRunId}`,
        fromAgentId: supervisorSender,
        toAgentId: firstStep.assigneeProfileId ?? firstStep.assignee ?? 'role-queue',
        role: 'supervisor',
        content: `Supervisor (${supervisorSender}) distribuiu a etapa "${firstStep.title}" para o objetivo: ${effectiveObjective}`,
        status: 'delivered',
      });
    }

    this.emitOrchestration({
      type: 'workflow_started',
      taskId: createdTasks[0]?.id ?? workflowRunId,
      projectId: updatedProject.id,
      workflowRunId,
      message: `Projeto "${updatedProject.name}" iniciado no workflow "${workflow.name}" v${workflow.currentVersion} (${createdTasks.length} etapas)`,
      timestamp: Date.now(),
    });

    if (parsed.data.autoExecute) {
      void this.processQueue();
    }

    return {
      project: updatedProject,
      workflowRunId,
      workflowVersion: workflow.currentVersion,
      tasks: createdTasks.map(t => ({
        id: t.id,
        title: t.title,
        stepKey: t.workflowStepKey,
        assignee: t.assignee,
        assigneeProfileId: t.assigneeProfileId,
        status: t.status,
      })),
    };
  }

  /** Receive a Master objective, decompose into DAG tasks (Hermes supervisor), and start execution */
  async submitGoal(req: OrchestrationGoalRequest): Promise<{
    rootGroupId: string;
    plannerSource: 'hermes' | 'capability_fallback';
    summary: string;
    tasks: Task[];
  }> {
    return TraceContext.runWith({}, async () => {
      const supervisorProfile = req.supervisorProfileId
        ? this.database.org.getAgentProfile(req.supervisorProfileId)
        : null;
      const targetProfile = req.targetProfileId
        ? this.database.org.getAgentProfile(req.targetProfileId)
        : null;
      // ADR-013: a goal inherits the channel of its project; agents must belong to it.
      const goalChannelId = req.projectId
        ? this.database.org.getProject(req.projectId)?.channelId
        : undefined;
      for (const p of [supervisorProfile, targetProfile]) {
        if (p && (p.channelId ?? null) !== (goalChannelId ?? null)) {
          throw new ChannelScopeError(
            `Agente "${p.name}" (${p.channelId ?? 'global'}) não pode atuar em objetivo do ${goalChannelId ? `canal ${goalChannelId}` : 'escopo global'}.`,
            { profileId: p.id, channelId: goalChannelId }
          );
        }
      }
      const supervisorId = supervisorProfile?.providerAdapterId ?? req.supervisorId ?? 'hermes';
      const supervisorAdapter = this.registry.getAdapter(supervisorId);
      const availableAgents = this.registry.listPublicInfo();
      const supervisorPrompt =
        supervisorProfile && this.organizationService
          ? this.organizationService.prompts.composeSnapshot({
              agentProfileId: supervisorProfile.id,
              departmentId: req.departmentId ?? supervisorProfile.departmentId,
              roleId: supervisorProfile.roleId,
              taskInstructions:
                'Responda apenas com JSON válido para decompor o objetivo do Master em subtarefas executáveis.',
            }).composedSystemPrompt
          : undefined;

      const plan = await analyzeAndPlanGoal({
        title: req.title,
        description: req.description,
        availableAgents,
        supervisorAdapter,
        supervisorCharacterId: supervisorProfile?.characterId ?? supervisorProfile?.id,
        supervisorModel: supervisorProfile?.modelId,
        supervisorInstructions: supervisorPrompt,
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

      const resolvedDeptId =
        req.departmentId ?? supervisorProfile?.departmentId ?? targetProfile?.departmentId;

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
          assignee: targetProfile?.providerAdapterId ?? step.assignee,
          assigneeProfileId: targetProfile?.id,
          departmentId: resolvedDeptId,
          roleId: targetProfile?.roleId,
          supervisorProfileId: supervisorProfile?.id,
          projectId: req.projectId,
          ...(goalChannelId ? { channelId: goalChannelId } : {}),
          creator:
            supervisorProfile !== null
              ? 'supervisor'
              : plan.plannerSource === 'hermes'
                ? 'hermes'
                : 'master',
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
              supervisorProfile !== null
                ? ['master', supervisorProfile.id]
                : plan.plannerSource === 'hermes' && step.assignee !== supervisorId
                  ? ['master', supervisorId]
                  : ['master'],
            stepTimeoutMs: req.stepTimeoutMs ?? this.defaultStepTimeoutMs,
            requireSupervisorReview: Boolean(supervisorProfile),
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
    for (const depId of input.dependencies ?? []) {
      const dep = allExisting.find(t => t.id === depId);
      if (dep && (dep.channelId ?? null) !== (input.channelId ?? null)) {
        throw new ChannelScopeError(
          `Dependência ${depId} pertence a ${dep.channelId ?? 'escopo global'}; tarefas não dependem de outro canal.`,
          { taskId, depId }
        );
      }
    }
    return this.database.createTask({
      ...input,
      id: taskId,
      status: input.assignee ? 'assigned' : 'pending',
    });
  }

  /** Schedule and run one pass of runnable tasks (respecting concurrency & dependency DAG) */
  processQueue(): Promise<void> {
    if (this.stopped || this.scheduling) return Promise.resolve();
    this.scheduling = true;

    try {
      const tasks = this.database.listTasks();
      const byId = new Map(tasks.map(t => [t.id, t]));

      // Mark any waiting tasks whose upstream dependencies failed/cancelled permanently as failed immediately,
      // but keep downstream tasks pending when upstream crashed across restart (`recoveredFromCrash`).
      for (const task of tasks) {
        if (task.status !== 'pending' && task.status !== 'assigned') continue;
        const depState = evaluateDependencies(task, byId);
        if (!depState.ready && depState.reason === 'blocked_failed') {
          const onlyCrashRecovered =
            depState.failedDeps.length > 0 &&
            depState.failedDeps.every(
              depId => byId.get(depId)?.metadata.recoveredFromCrash === true
            );
          if (onlyCrashRecovered) {
            continue;
          }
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
      const activeProfileLoad = this.getActiveProfileLoad();
      const selected: Task[] = [];

      for (const task of runnable) {
        if (selected.length >= availableSlots) break;

        if (!this.evaluateRoutingCondition(task, byId)) {
          this.database.updateTask(task.id, {
            status: 'cancelled',
            completedAt: Date.now(),
            metadata: {
              ...task.metadata,
              skippedByCondition: true,
            },
            result: {
              success: false,
              error: `Etapa ignorada por condição de roteamento (${String(task.metadata.routingCondition ?? 'conditional')}).`,
            },
          });
          continue;
        }

        const resolvedTask = this.resolveRunnableTaskAssignment(task, activeProfileLoad);
        if (!resolvedTask?.assignee) continue;
        if (this.isTaskTargetBusy(resolvedTask, activeProfileLoad)) continue;

        selected.push(resolvedTask);
        if (resolvedTask.assigneeProfileId) {
          activeProfileLoad.set(
            resolvedTask.assigneeProfileId,
            (activeProfileLoad.get(resolvedTask.assigneeProfileId) ?? 0) + 1
          );
        }
      }

      for (const task of selected) {
        void this.executeTask(task.id);
      }
    } finally {
      this.scheduling = false;
    }

    return Promise.resolve();
  }

  /** Execute a single task on its assigned real agent adapter (isolated per profile/session) */
  /**
   * Run one task. Guarded against duplicate launches: a second call for a task that is already
   * starting or running (e.g. a direct call racing processQueue across an await) is a no-op.
   */
  async executeTask(taskId: string): Promise<Task | null> {
    if (this.stopped) return null;
    if (this.launchingTasks.has(taskId) || this.activeRuns.has(taskId)) {
      return this.database.getTask(taskId);
    }
    this.launchingTasks.add(taskId);
    try {
      return await this.executeTaskOnce(taskId);
    } finally {
      this.launchingTasks.delete(taskId);
      // A task sent back to the queue from inside its own run (self-revision, retry) was skipped
      // by the processQueue call made while it was still "launching": schedule it again now.
      // Without this, a task with revisions sat in "pending" until an unrelated event (OPS-AUTO).
      const after = this.isStopped() ? null : this.database.getTask(taskId);
      if (after && (after.status === 'pending' || after.status === 'assigned')) {
        setImmediate(() => {
          void this.processQueue();
        });
      }
    }
  }

  private async executeTaskOnce(taskId: string): Promise<Task | null> {
    if (this.stopped) return null;
    let task = this.database.getTask(taskId);
    if (!task) return null;

    if (!task.assignee && task.roleId && this.organizationService) {
      const resolved = this.resolveRunnableTaskAssignment(task, this.getActiveProfileLoad());
      if (resolved) {
        task = resolved;
      }
    }

    if (!task.assignee) {
      return this.failTask(task, 'Nenhum agente atribuído para executar a tarefa.');
    }
    const orgProfile: OrganizationalAgentProfile | null = task.assigneeProfileId
      ? this.database.org.getAgentProfile(task.assigneeProfileId)
      : null;

    // A production creates all its tasks up front, so an agent moved to another provider in the
    // Blueprint meanwhile would still run on the old one. Until the CEO routes or switches the task,
    // it follows the agent's current provider (OPS-FAILOVER-02).
    if (
      orgProfile &&
      task.metadata.ceoRoute === undefined &&
      task.metadata.modelOverride === undefined &&
      task.metadata.ceoFailovers === undefined &&
      orgProfile.providerAdapterId &&
      task.assignee !== orgProfile.providerAdapterId
    ) {
      task = this.database.updateTask(task.id, { assignee: orgProfile.providerAdapterId }) ?? task;
    }

    // The CEO picks the model for this step (task demand + the user's quotas), once per task;
    // a provider failover decided later takes precedence.
    if (
      orgProfile &&
      task.metadata.ceoRoute === undefined &&
      task.metadata.modelOverride === undefined &&
      this.operationsHooks?.routeExecution
    ) {
      let route: ExecutionRoute | null = null;
      try {
        route = this.operationsHooks.routeExecution(
          task,
          orgProfile,
          this.stepTimeoutFor(task, orgProfile)
        );
      } catch {
        route = null;
      }
      if (route) {
        task =
          this.database.updateTask(task.id, {
            assignee: route.adapterId,
            metadata: {
              ...task.metadata,
              modelOverride: route.modelId,
              ceoRoute: {
                adapterId: route.adapterId,
                modelId: route.modelId,
                reason: route.reason,
                at: Date.now(),
              },
            },
          }) ?? task;
      }
    }
    const assignedAgent: AdapterId = task.assignee ?? orgProfile?.providerAdapterId ?? 'hermes';

    if (orgProfile && (!orgProfile.active || orgProfile.availability === 'disabled')) {
      return this.failTask(
        task,
        `Perfil organizacional "${orgProfile.name}" está desativado e não pode executar tarefas.`
      );
    }

    // ADR-013 pre-flight: a channel task runs only with an agent of the same channel, only while
    // the channel is active, and only inside the channel workspace (fail closed).
    const channelBlock = this.checkChannelPreflight(task, orgProfile);
    if (channelBlock) {
      return this.failTask(task, channelBlock);
    }

    // OPS-AUTO pre-flight: budget/time limits; a blocked task waits for the Master, it is not
    // failed (failing would cascade to the downstream steps).
    const opsPreflight = this.operationsHooks?.preflight?.(task);
    if (opsPreflight && !opsPreflight.allowed) {
      const blocked = this.database.updateTask(task.id, {
        status: 'waiting_approval',
        reviewStatus: 'escalated',
        metadata: {
          ...task.metadata,
          operationsBlock: {
            reason: opsPreflight.reason,
            failureClass: opsPreflight.failureClass,
            at: Date.now(),
          },
        },
        result: { success: false, error: opsPreflight.reason },
      });
      this.emitOrchestration({
        type: 'task_reviewed',
        taskId: task.id,
        projectId: task.projectId,
        workflowRunId: task.workflowRunId,
        message: `Execução bloqueada antes de iniciar: ${opsPreflight.reason}`,
        timestamp: Date.now(),
      });
      return blocked;
    }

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
    const hopTarget = orgProfile?.id ?? assignedAgent;
    const effectiveChain =
      chain.length >= 2 &&
      chain[chain.length - 1] === hopTarget &&
      chain[chain.length - 2] === 'master' &&
      Boolean(task.workflowRunId ?? task.projectId)
        ? (['master'] as AdapterId[])
        : chain;
    const hopCheck = validateDelegationHop(effectiveChain, hopTarget, this.maxDelegationDepth);
    if (!hopCheck.allowed) {
      return this.failTask(task, hopCheck.reason);
    }

    const project = task.projectId ? this.database.org.getProject(task.projectId) : null;
    const permissionSubjectId = orgProfile?.id ?? assignedAgent;

    // Security check (never bypass PermissionManager; roles never elevate beyond base policy)
    if (this.permissionManager) {
      if (orgProfile && this.organizationService) {
        const intersected = this.organizationService.computeEffectivePermissions(
          orgProfile.id,
          project?.workspaceRoot
        );
        const baseApproval = this.permissionManager.loadProfile(assignedAgent).approvalRequired;
        this.permissionManager.registerProfile({
          id: orgProfile.id,
          name: orgProfile.name,
          permissions: intersected,
          approvalRequired: [...baseApproval],
        });
      } else {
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
      }

      const permDecision = await this.permissionManager.enforce(permissionSubjectId, {
        type: 'tool_use',
        resource: 'orchestration:delegate',
      });
      if (!permDecision.allowed) {
        this.logMessage({
          taskId: task.id,
          executionId: 'pre-flight',
          fromAgentId: 'system',
          toAgentId: permissionSubjectId,
          role: 'supervisor',
          content: `Delegação bloqueada por política de segurança: ${permDecision.reason}`,
          status: 'blocked',
        });
        return this.failTask(task, `Bloqueado por permissão: ${permDecision.reason}`);
      }
    }

    // Cancelled while the permission check was pending: starting now would revive the task.
    const latest = this.database.getTask(task.id);
    if (latest?.status === 'cancelled') return latest;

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
    const delegationChain = [...chain, hopTarget];

    // Preserve existing prompt snapshot if execution is already locked for this task,
    // or compose a fresh immutable snapshot at start so future prompt edits never affect active/past runs.
    let promptSnapshot = task.metadata.promptSnapshot as PromptCompositionSnapshot | undefined;
    if (!promptSnapshot && this.organizationService) {
      const taskInstr =
        typeof task.metadata.stepInstructions === 'string'
          ? task.metadata.stepInstructions
          : task.description;
      promptSnapshot = this.organizationService.prompts.composeSnapshot({
        departmentId: task.departmentId,
        roleId: task.roleId,
        agentProfileId: orgProfile?.id,
        taskId: task.id,
        taskTitle: task.title,
        taskInstructions: taskInstr,
        channelId: task.channelId,
      });
    }

    const control: ActiveRunControl = {
      taskId: task.id,
      executionId,
      agentId: assignedAgent,
      agentProfileId: orgProfile?.id,
      characterId: orgProfile?.characterId,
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
    this.handoffManager.markTaskHandoffsAccepted(task.id);
    this.database.updateTask(task.id, {
      status: 'running',
      startedAt: task.startedAt ?? now,
      metadata: {
        ...task.metadata,
        ...(promptSnapshot ? { promptSnapshot } : {}),
        activeExecutionId: executionId,
      },
    });
    task = this.database.getTask(task.id) ?? task;

    if (orgProfile?.characterId) {
      this.onCharacterActivity?.({
        characterId: orgProfile.characterId,
        agentId: assignedAgent,
        agentProfileId: orgProfile.id,
        taskId: task.id,
        status: 'working',
      });
    }

    this.emitOrchestration({
      type: 'execution_started',
      taskId: task.id,
      executionId,
      agentId: assignedAgent,
      agentProfileId: orgProfile?.id,
      projectId: task.projectId,
      workflowRunId: task.workflowRunId,
      message: `Iniciando "${task.title}" em ${orgProfile?.name ?? assignedAgent} (tentativa #${attempt})`,
      timestamp: now,
    });

    const prompt = this.buildPromptWithDependencies(task);
    this.logMessage({
      taskId: task.id,
      executionId,
      fromAgentId: chain[chain.length - 1] ?? task.supervisorProfileId ?? 'hermes',
      toAgentId: orgProfile?.id ?? assignedAgent,
      role: 'delegate',
      content: prompt,
      status: 'delivered',
    });

    let accumulatedText = '';
    let streamError: string | undefined;
    let sequence = 0;

    try {
      const composedInstructions =
        promptSnapshot?.composedSystemPrompt ??
        `Tarefa orquestrada (${task.id}): ${task.title}. Critérios: ${task.acceptanceCriteria.join('; ') || 'concluir com clareza'}.`;

      const taskCwd = this.resolveTaskCwd(task, orgProfile);
      const sessionId = await adapter.createSession({
        sessionId: generateUUID(),
        characterId: orgProfile?.characterId ?? orgProfile?.id ?? assignedAgent,
        model: this.modelFor(task, orgProfile),
        instructions: composedInstructions,
        cwd: taskCwd,
        tools: orgProfile?.tools,
      });
      control.sessionId = sessionId;
      try {
        this.onExecutionSession?.({
          taskId: task.id,
          taskTitle: task.title,
          executionId,
          runId,
          sessionId,
          agentId: assignedAgent,
          agentProfileId: orgProfile?.id ?? null,
          characterId: orgProfile?.characterId ?? null,
          channelId: task.channelId ?? null,
          cwd: taskCwd ?? null,
          startedAt: now,
        });
      } catch {
        // Observability must never break an execution.
      }
      execRecord.sessionId = sessionId;
      this.database.saveExecution(execRecord);

      const stepTimeoutMs = this.stepTimeoutFor(task, orgProfile);

      const stream = await adapter.sendMessage(sessionId, prompt, { stream: true });

      // The step limit cuts an agent that stopped answering, not one still working: when the
      // deadline arrives and the agent produced something in the last minutes (a long render it
      // is polling, for instance), the deadline moves forward, up to a hard cap.
      const hardCapMs =
        typeof task.metadata.maxStepWallClockMs === 'number'
          ? task.metadata.maxStepWallClockMs
          : stepTimeoutMs * 3;
      // Only a real event from the agent counts as activity (a hung stream never sets it).
      control.lastActivityAt = undefined;
      const activeWindowMs = Math.min(ACTIVE_AGENT_WINDOW_MS, stepTimeoutMs);
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        const expire = () => {
          const at = Date.now();
          const elapsed = at - now;
          const quietFor = at - (control.lastActivityAt ?? now);
          const working = control.lastActivityAt !== undefined && quietFor < activeWindowMs;
          const extension = Math.min(DEADLINE_EXTENSION_MS, stepTimeoutMs);
          if (working && elapsed + extension <= hardCapMs) {
            control.extensions = (control.extensions ?? 0) + 1;
            this.logMessage({
              taskId: task.id,
              executionId,
              fromAgentId: 'orchestrator',
              toAgentId: assignedAgent,
              role: 'supervisor',
              content: `Prazo da etapa estendido em ${Math.max(1, Math.round(extension / 60_000))} min: o agente segue trabalhando (última atividade há ${Math.max(1, Math.round(quietFor / 60_000))} min).`,
              status: 'delivered',
            });
            control.timer = setTimeout(expire, extension);
            return;
          }
          control.timedOut = true;
          void adapter.cancelTurn(sessionId).catch(() => undefined);
          reject(
            new Error(
              working
                ? `Timeout após ${elapsed}ms (limite máximo da etapa) aguardando resposta de ${assignedAgent}; o agente ainda estava ativo`
                : `Timeout após ${elapsed}ms aguardando resposta de ${assignedAgent}`
            )
          );
        };
        control.timer = setTimeout(expire, stepTimeoutMs);
      });

      await Promise.race([
        (async () => {
          for await (const rawEv of stream) {
            if (control.cancelled || control.timedOut) break;
            control.lastActivityAt = Date.now();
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
              const markWaiting = () => {
                this.database.updateTask(task.id, { status: 'waiting_approval' });
                this.database.saveExecution({ ...execRecord, status: 'waiting_approval' });
              };
              if (!this.approvalManager) {
                markWaiting();
              } else {
                const reqApprovalId = enriched.payload.approvalId;
                const outcome = this.approvalManager.requestDetailed({
                  id: reqApprovalId,
                  agentId: assignedAgent,
                  type: inferAdapterApprovalType(enriched.payload.tool),
                  resource: enriched.payload.tool,
                  preview: enriched.payload.preview,
                  details: enriched.payload.input ? { input: enriched.payload.input } : undefined,
                  correlationId: runId,
                });
                // The CEO gate answers at once; the task only waits when the Master was asked.
                const asksMaster = this.approvalManager
                  .getPending()
                  .some(r => r.id === reqApprovalId);
                if (asksMaster) markWaiting();
                void outcome.then(async ({ decision, reason }) => {
                  if (
                    asksMaster &&
                    this.activeRuns.has(task.id) &&
                    this.database.getTask(task.id)?.status === 'waiting_approval'
                  ) {
                    this.database.updateTask(task.id, { status: 'running' });
                    this.database.saveExecution({ ...execRecord, status: 'running' });
                  }
                  const adapterDecision = decision === 'reject' ? 'reject' : 'approve';
                  await adapter
                    .resolveApproval(
                      reqApprovalId,
                      adapterDecision,
                      reason ?? 'Orchestrator approval'
                    )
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

    if (this.isStopped()) {
      return null;
    }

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
          // FARM-E: a channel task may ask the farm media layer to run a real tool. Its result
          // joins the validation evidence, so a failed tool sends the task back for revision.
          if (task.channelId && this.deliverableProcessor && !valAbort.signal.aborted) {
            const processed = await this.deliverableProcessor({
              task,
              output: accumulatedText,
              signal: valAbort.signal,
            }).catch((err: unknown) => ({
              status: 'failed' as const,
              notes: err instanceof Error ? err.message : String(err),
            }));
            if (processed) {
              if (processed.status === 'passed' && processed.appendOutput) {
                accumulatedText = `${accumulatedText}\n\n${processed.appendOutput}`;
              }
              validationSummary = {
                ...validationSummary,
                status: processed.status === 'failed' ? 'failed' : validationSummary.status,
                requiredCount: validationSummary.requiredCount + 1,
                passedCount:
                  validationSummary.passedCount + (processed.status === 'passed' ? 1 : 0),
                failedCount:
                  validationSummary.failedCount + (processed.status === 'failed' ? 1 : 0),
                notes: [validationSummary.notes, `Ferramenta da farm: ${processed.notes}`]
                  .filter(Boolean)
                  .join('\n'),
              };
            }
          }
          // OPS-AUTO: independent validation — opens the files, reads them, checks fields,
          // premises of the Master and consistency. The executor's answer is never proof.
          if (!valAbort.signal.aborted && this.operationsHooks?.validateDelivery) {
            let contractCheck: ReturnType<
              NonNullable<OrchestratorOperationsHooks['validateDelivery']>
            > = null;
            try {
              contractCheck = this.operationsHooks.validateDelivery(task, {
                output: accumulatedText,
                executionId,
                allowedRoots: effectiveRoots,
              });
            } catch (err) {
              contractCheck = {
                taskId: task.id,
                contractVersion: 0,
                executionId,
                status: 'failed',
                validator: 'deterministic',
                issues: [
                  `Validador independente falhou: ${err instanceof Error ? err.message : String(err)}`,
                ],
                evidence: [],
                extractedFields: {},
                failureClass: 'validation',
                checkedAt: Date.now(),
              };
            }
            if (contractCheck && contractCheck.status !== 'not_applicable') {
              const passed = contractCheck.status === 'passed';
              validationSummary = {
                ...validationSummary,
                status: passed ? validationSummary.status : 'failed',
                requiredCount: validationSummary.requiredCount + 1,
                passedCount: validationSummary.passedCount + (passed ? 1 : 0),
                failedCount: validationSummary.failedCount + (passed ? 0 : 1),
                notes: [
                  validationSummary.notes,
                  passed
                    ? `Contrato v${contractCheck.contractVersion} validado de forma independente (${contractCheck.evidence.length} evidências).`
                    : `Validação independente do contrato v${contractCheck.contractVersion} reprovou: ${contractCheck.issues.join(' | ')}`,
                ]
                  .filter(Boolean)
                  .join('\n'),
              };
            }
          }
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

    if (this.isStopped()) {
      return null;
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

    // Evaluate deliverable against QA, structured review stage, or organizational supervisor
    const isOrganizationalTask = Boolean(
      task.workflowRunId ??
      task.projectId ??
      task.assigneeProfileId ??
      task.metadata.requireSupervisorReview === true
    );

    if (!isOrganizationalTask) {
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
          toAgentId: assignedAgent,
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
        fromAgentId: assignedAgent,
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

    // Organizational / Workflow Execution Path: DeliverableVersion + Formal Review + Handoff + Anti-Loop
    return this.settleOrganizationalExecution({
      task,
      execRecord,
      orgProfile,
      assignedAgent,
      accumulatedText,
      streamError,
      timedOut: control.timedOut,
      lastActivityAt: control.lastActivityAt,
      startedAt: now,
      completedAt,
      attempt,
      deliverableVerification,
      validationSummary,
    });
  }

  private stepTimeoutFor(task: Task, orgProfile: OrganizationalAgentProfile | null): number {
    return typeof task.metadata.stepTimeoutMs === 'number'
      ? task.metadata.stepTimeoutMs
      : (orgProfile?.executionLimits.timeoutMs ?? this.defaultStepTimeoutMs);
  }

  /** The CEO may run a task on another model or provider than the agent's own. */
  private modelFor(task: Task, orgProfile: OrganizationalAgentProfile | null): string | undefined {
    const override = task.metadata.modelOverride;
    if (typeof override === 'string' && override.length > 0) return override;
    if (override === null) return undefined;
    // "auto" asks the CEO to choose; without a choice the account's default model runs.
    return orgProfile?.modelId === 'auto' ? undefined : orgProfile?.modelId;
  }

  /** Executes the CEO's decision on a failed run (see decideProviderOutage). */
  private applyFailoverDecision(
    task: Task,
    decision: CeoFailoverDecision,
    error: string
  ): Task | null {
    const current = this.database.getTask(task.id) ?? task;
    const failovers =
      typeof current.metadata.ceoFailovers === 'number' ? current.metadata.ceoFailovers : 0;
    const metadata: Record<string, unknown> = {
      ...current.metadata,
      ceoFailovers: failovers + 1,
      lastReviewFeedback: `Tentativa anterior falhou (${error}). Decisão do CEO: ${decision.reason} Continue de onde parou: confira o que já existe na pasta do projeto antes de refazer qualquer coisa.`,
    };
    delete metadata.notBefore;
    if (decision.action === 'continue_same' && decision.stepTimeoutMs) {
      metadata.stepTimeoutMs = decision.stepTimeoutMs;
    }
    if (decision.action === 'wait_quota' && decision.retryNotBefore) {
      metadata.notBefore = decision.retryNotBefore;
      const wait = Math.max(0, decision.retryNotBefore - Date.now());
      const timer = setTimeout(() => {
        if (!this.isStopped()) void this.processQueue();
      }, wait + 1_000);
      timer.unref();
    }
    if (decision.action === 'switch_model' && decision.target) {
      metadata.modelOverride = decision.target.modelId ?? null;
    }
    let updated: Task | null;
    if (decision.action === 'switch_agent' && decision.target?.profileId) {
      delete metadata.modelOverride;
      this.database.updateTask(task.id, { metadata });
      updated = this.reassignTaskProfile(task.id, decision.target.profileId);
    } else if (decision.action === 'switch_provider' && decision.target) {
      metadata.modelOverride = decision.target.modelId ?? null;
      updated = this.database.updateTask(task.id, {
        status: 'pending',
        assignee: decision.target.adapterId,
        metadata,
      });
    } else {
      updated = this.database.updateTask(task.id, { status: 'pending', metadata });
    }
    this.emitOrchestration({
      type: 'execution_progress',
      taskId: task.id,
      projectId: task.projectId,
      workflowRunId: task.workflowRunId,
      message: `CEO decidiu após falha do provedor: ${decision.reason}`,
      timestamp: Date.now(),
    });
    void this.processQueue();
    return updated;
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
      const incoming = this.database.org.listHandoffs({ toTaskId: taskId });
      for (const h of incoming) {
        this.handoffManager.markHandoffReassigned(h.id, updated.assigneeProfileId, newAgentId);
      }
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

  /** Reassign an organizational task to another Agent Profile, preserving upstream deliverables & handoffs */
  reassignTaskProfile(taskId: string, newProfileId: string): Task | null {
    const task = this.database.getTask(taskId);
    if (!task || this.activeRuns.has(taskId)) return null;
    const profile = this.database.org.getAgentProfile(newProfileId);
    if (!profile) {
      throw new NotFoundError('OrganizationalAgentProfile', newProfileId);
    }
    if ((profile.channelId ?? null) !== (task.channelId ?? null)) {
      throw new ChannelScopeError(
        `O agente "${profile.name}" (${profile.channelId ?? 'global'}) não pode receber tarefa do ${task.channelId ? `canal ${task.channelId}` : 'escopo global'}.`,
        { taskId, profileId: profile.id }
      );
    }

    const updated = this.database.updateTask(taskId, {
      assignee: profile.providerAdapterId,
      assigneeProfileId: profile.id,
      roleId: profile.roleId ?? task.roleId,
      departmentId: profile.departmentId ?? task.departmentId,
      status: 'assigned',
      metadata: {
        ...task.metadata,
        reassignedAt: Date.now(),
        waitingAvailabilityReason: undefined,
      },
    });
    if (updated) {
      const incoming = this.database.org.listHandoffs({ toTaskId: taskId });
      for (const h of incoming) {
        this.handoffManager.markHandoffReassigned(h.id, profile.id, profile.providerAdapterId);
      }
      this.logMessage({
        taskId,
        executionId: 'profile-reassignment',
        fromAgentId: 'master',
        toAgentId: profile.id,
        role: 'master',
        content: `Tarefa reatribuída para o perfil organizacional ${profile.name} (${profile.providerAdapterId})`,
        status: 'delivered',
      });
      void this.processQueue();
    }
    return updated;
  }

  pauseTask(taskId: string): Task | null {
    const task = this.database.getTask(taskId);
    if (!task || this.activeRuns.has(taskId)) return null;
    if (task.status !== 'pending' && task.status !== 'assigned') return task;
    return this.database.updateTask(taskId, { status: 'paused' });
  }

  resumeTask(taskId: string): Task | null {
    const task = this.database.getTask(taskId);
    if (!task) return null;
    if (task.status !== 'paused') return task;
    const updated = this.database.updateTask(taskId, { status: 'pending' });
    void this.processQueue();
    return updated;
  }

  /** Master supervision action: approve, reject, or request revision (H-012) */
  reviewTask(
    taskId: string,
    decision: 'approve' | 'reject' | 'request_revision',
    notes?: string
  ): Task | null {
    return this.submitMasterReview({
      taskId,
      decision,
      summary:
        notes ??
        (decision === 'approve'
          ? 'Aprovado pelo Master'
          : decision === 'reject'
            ? 'Rejeitado pelo Master'
            : 'Revisão solicitada pelo Master'),
      justification: decision === 'reject' ? (notes ?? 'Rejeitado pelo Master') : undefined,
      issues: [],
    });
  }

  /** Formal Master review intervention creating immutable ReviewDecision and triggering handoffs/loopbacks */
  submitMasterReview(rawInput: MasterReviewSubmission): Task | null {
    const parsed = masterReviewSubmissionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Decisão de revisão inválida');
    }

    const { taskId, decision, summary, justification, issues, nextAssignee } = parsed.data;
    const task = this.database.getTask(taskId);
    if (!task) return null;

    const mappedDecision: ReviewDecisionStatus =
      decision === 'approve'
        ? 'approved'
        : decision === 'reject'
          ? 'rejected'
          : decision === 'escalate'
            ? 'escalated'
            : 'revision_requested';

    const latestDeliverable = this.database.org.listDeliverableVersions({ taskId, limit: 1 })[0];
    const latestExec = this.database.listExecutions(taskId, 1)[0];

    const reviewRecord = this.database.org.appendReviewDecision({
      taskId,
      projectId: task.projectId,
      deliverableVersionId: latestDeliverable?.id,
      executionId: latestExec?.executionId,
      workflowRunId: task.workflowRunId,
      decision: mappedDecision,
      summary,
      justification,
      issues: issues ?? [],
      nextAssignee,
      reviewerType: 'master',
      reviewerProfileId: 'master',
      reviewerAdapterId: 'master',
      attempt:
        (typeof task.metadata.revisionCount === 'number' ? task.metadata.revisionCount : 0) + 1,
    });

    this.emitOrchestration({
      type: 'review_decision',
      taskId,
      projectId: task.projectId,
      workflowRunId: task.workflowRunId,
      message: `Master decidiu "${mappedDecision}": ${summary}`,
      timestamp: reviewRecord.createdAt,
    });

    if (decision === 'request_revision') {
      const targetTask = this.findTargetTaskForRevision(task, nextAssignee) ?? task;
      const prevRev =
        typeof targetTask.metadata.revisionCount === 'number'
          ? targetTask.metadata.revisionCount
          : 0;
      const feedback = this.formatIssuesFeedback(summary, issues ?? []);

      if (latestDeliverable) {
        this.database.org.updateDeliverableStatus(latestDeliverable.id, 'revision_requested');
      }

      const masterExec: OrchestrationExecution = latestExec ?? {
        executionId: `master-review:${reviewRecord.id}`,
        taskId: task.id,
        runId: `master-review:${reviewRecord.id}`,
        agentId: 'master',
        attempt: prevRev + 1,
        status: 'completed',
        delegationChain: ['master'],
        startedAt: reviewRecord.createdAt,
        completedAt: reviewRecord.createdAt,
      };
      this.handoffManager.createRevisionHandoff({
        reviewerTask: task,
        targetProducerTask: targetTask,
        reviewerExecution: masterExec,
        feedbackSummary: feedback,
        attempt: prevRev + 1,
      });

      const updatedTarget = this.database.updateTask(targetTask.id, {
        status: 'pending',
        reviewStatus: 'revision_requested',
        completedAt: undefined,
        result: undefined,
        metadata: {
          ...targetTask.metadata,
          inReview: true,
          revisionCount: prevRev + 1,
          lastReviewFeedback: feedback,
          lastReviewIssues: issues ?? [],
        },
      });

      if (targetTask.id !== task.id) {
        this.resetIntermediateStepsForRevision(task, targetTask);
        this.database.updateTask(task.id, {
          status: 'pending',
          reviewStatus: 'revision_requested',
          completedAt: undefined,
          metadata: { ...task.metadata, inReview: true },
        });
      }

      this.emitOrchestration({
        type: 'task_reviewed',
        taskId: targetTask.id,
        message: feedback,
        timestamp: Date.now(),
      });
      void this.processQueue();
      return updatedTarget;
    }

    if (decision === 'escalate') {
      const updated = this.database.updateTask(taskId, {
        status: 'waiting_approval',
        reviewStatus: 'escalated',
      });
      return updated;
    }

    const nextStatus = decision === 'approve' ? 'completed' : 'rejected';
    const updated = this.database.updateTask(taskId, {
      status: nextStatus,
      reviewStatus: mappedDecision,
      completedAt: task.completedAt ?? Date.now(),
      metadata: {
        ...task.metadata,
        inReview: false,
      },
      result: {
        ...task.result,
        success: decision === 'approve',
        output: task.result?.output,
        error: decision === 'reject' ? (justification ?? summary) : undefined,
        reviewedBy: 'master',
        reviewedAt: Date.now(),
        reviewNotes: decision === 'reject' ? `${summary} — ${justification ?? ''}` : summary,
        qaDecision: decision === 'approve' ? 'approved' : 'rejected',
      },
    });

    if (updated && decision === 'approve') {
      if (latestDeliverable) {
        this.database.org.updateDeliverableStatus(latestDeliverable.id, 'approved');
      }
      const execForHandoff: OrchestrationExecution = latestExec ?? {
        executionId: 'master-approval',
        taskId: updated.id,
        runId: 'master-approval',
        agentId: updated.assignee ?? 'master',
        attempt: 1,
        status: 'completed',
        delegationChain: ['master'],
        startedAt: updated.startedAt ?? Date.now(),
        completedAt: Date.now(),
        output: updated.result?.output ?? '',
      };
      const deliv =
        latestDeliverable ??
        this.handoffManager.recordDeliverableVersion({
          task: updated,
          execution: execForHandoff,
          output: updated.result?.output ?? summary,
          summary,
        });
      this.triggerDownstreamHandoffs(updated, execForHandoff, deliv, summary);
      this.checkWorkflowCompletion(updated);
    } else if (updated && decision === 'reject') {
      if (latestDeliverable) {
        this.database.org.updateDeliverableStatus(latestDeliverable.id, 'rejected');
      }
      this.markProjectStatusOnWorkflowFailure(updated, summary);
    }

    this.emitOrchestration({
      type: 'task_reviewed',
      taskId,
      message: summary,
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

  /** Returns a block reason, or null when the channel scope of the run is valid. */
  private checkChannelPreflight(
    task: Task,
    orgProfile: OrganizationalAgentProfile | null
  ): string | null {
    if (!task.channelId) {
      if (orgProfile?.channelId) {
        return `Agente "${orgProfile.name}" pertence ao canal ${orgProfile.channelId} e não executa tarefas globais.`;
      }
      return null;
    }
    const channel = this.database.channels.getChannel(task.channelId);
    if (!channel) return `Canal ${task.channelId} não existe.`;
    if (channel.status !== 'active') return `Canal "${channel.name}" está ${channel.status}.`;
    if (!orgProfile) {
      return 'Tarefas de canal exigem um agente organizacional do próprio canal.';
    }
    if (orgProfile.channelId !== task.channelId) {
      return `Agente "${orgProfile.name}" não pertence ao canal "${channel.name}".`;
    }
    const roots = this.resolveEffectiveAllowedRoots(task);
    if (roots.length === 0 || roots.some(r => !isPathInside(channel.workspaceRoot, r))) {
      return `Workspace do canal "${channel.name}" indisponível ou fora das raízes permitidas.`;
    }
    return null;
  }

  /** Folder the agent runs in: the task's or the agent's own when allowed, else the first root. */
  private resolveTaskCwd(
    task: Task,
    profile: OrganizationalAgentProfile | null | undefined
  ): string | undefined {
    const roots = this.resolveEffectiveAllowedRoots(task);
    const allowed = [task.metadata.workingDirectory, profile?.workingDirectory].find(
      (dir): dir is string =>
        typeof dir === 'string' &&
        dir.trim().length > 0 &&
        existsSync(dir) &&
        roots.some(root => isPathInside(root, dir))
    );
    return allowed ?? roots[0];
  }

  private resolveEffectiveAllowedRoots(task: Task): string[] {
    if (task.channelId) {
      // Channel tasks never fall back to the global roots.
      const channel = this.database.channels.getChannel(task.channelId);
      if (!channel) return [];
      const requested = Array.isArray(task.metadata.allowedRoots)
        ? task.metadata.allowedRoots.filter((r): r is string => typeof r === 'string')
        : [channel.workspaceRoot];
      const channelRoots = this.channelWorkspacesRoot
        ? [this.channelWorkspacesRoot]
        : this.allowedRoots;
      return requested.filter(
        r =>
          isPathInside(channel.workspaceRoot, r) &&
          (channelRoots.length === 0 ||
            this.pathValidator.validatePath(r, {
              allowedRoots: channelRoots,
              additionalProtectedPaths: this.additionalProtectedPaths,
              allowNonExistent: false,
            }).safe)
      );
    }
    if (this.allowedRoots.length === 0) {
      return [];
    }
    const trusted = this.trustedRootsFor(task);
    if (!Array.isArray(task.metadata.allowedRoots) || task.metadata.allowedRoots.length === 0) {
      return trusted;
    }
    const channelRoot = this.channelWorkspacesRoot;
    const narrowed = task.metadata.allowedRoots
      .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
      // A global task never reaches into a channel workspace (ADR-013).
      .filter(candidate => !channelRoot || !isPathInside(channelRoot, candidate))
      .filter(
        candidate =>
          this.pathValidator.validatePath(candidate, {
            allowedRoots: trusted,
            additionalProtectedPaths: this.additionalProtectedPaths,
            allowNonExistent: false,
          }).safe
      );
    return narrowed.length > 0 ? narrowed : trusted;
  }

  /**
   * The workspace plus the folders the Master chose for this task's project, department and agent.
   * They come from saved records, never from the task itself, so an agent cannot widen its reach.
   */
  private trustedRootsFor(task: Task): string[] {
    const profile = task.assigneeProfileId
      ? this.database.org.getAgentProfile(task.assigneeProfileId)
      : null;
    const departmentId = task.departmentId ?? profile?.departmentId;
    const chosen = [
      task.projectId ? this.database.org.getProject(task.projectId)?.workspaceRoot : undefined,
      profile?.channelId ? undefined : profile?.workingDirectory,
      ...((departmentId
        ? this.database.org.getDepartment(departmentId)?.settings.allowedWorkspaceRoots
        : undefined) ?? []),
    ].filter(
      (dir): dir is string =>
        typeof dir === 'string' &&
        dir.trim().length > 0 &&
        !this.allowedRoots.some(root => isPathInside(root, dir)) &&
        !(this.channelWorkspacesRoot && isPathInside(this.channelWorkspacesRoot, dir)) &&
        this.pathValidator.validatePath(dir, {
          allowedRoots: [dir],
          additionalProtectedPaths: this.additionalProtectedPaths,
          allowNonExistent: false,
        }).safe
    );
    return chosen.length > 0 ? [...new Set([...this.allowedRoots, ...chosen])] : this.allowedRoots;
  }

  private buildPromptWithDependencies(task: Task): string {
    const parts = [`[Tarefa: ${task.title}]`, task.description || task.title];

    // Defense in depth (ADR-013): never inject context from another channel.
    const incomingHandoffs = this.database.org
      .listHandoffs({ toTaskId: task.id })
      .filter(h => (h.channelId ?? null) === (task.channelId ?? null));
    if (incomingHandoffs.length > 0) {
      parts.push(this.handoffManager.formatHandoffContext(incomingHandoffs));
    } else if (task.dependencies.length > 0) {
      const upstreamOutputs: string[] = [];
      for (const depId of task.dependencies) {
        const dep = this.database.getTask(depId);
        if (dep && (dep.channelId ?? null) !== (task.channelId ?? null)) continue;
        if (dep?.result?.output) {
          const filesLine =
            dep.result.files && dep.result.files.length > 0
              ? `\nArquivos verificados: ${dep.result.files.join(', ')}`
              : '';
          upstreamOutputs.push(
            `- ${dep.title} (${dep.assigneeProfileId ?? dep.assignee ?? 'agent'}):${filesLine}\n${dep.result.output}`
          );
        }
      }
      if (upstreamOutputs.length > 0) {
        parts.push(`Resultados das etapas anteriores:\n${upstreamOutputs.join('\n\n')}`);
      }
    }

    if (typeof task.metadata.lastReviewFeedback === 'string') {
      parts.push(`Feedback de revisão / problemas apontados:\n${task.metadata.lastReviewFeedback}`);
    }

    if (task.acceptanceCriteria.length > 0) {
      parts.push(`Critérios de aceitação:\n- ${task.acceptanceCriteria.join('\n- ')}`);
    }

    const brief = this.operationsHooks?.contractBrief?.(task);
    if (brief) parts.push(brief);

    const stepType = task.metadata.stepType as WorkflowStepType | undefined;
    if (stepType === 'review' || stepType === 'supervisor_approval') {
      const evidence = this.operationsHooks?.collectReviewEvidence?.(task);
      if (evidence) parts.push(evidence);
      parts.push(
        [
          'Formato obrigatório de avaliação formal (responda SOMENTE com JSON estrito):',
          '{"decision":"approved|rejected|revision_requested|escalated","summary":"...","justification":"obrigatória se rejected","issues":[{"severity":"low|medium|high|critical","description":"...","requiredChange":"..."}],"nextAssignee":"stepKey ou perfil a corrigir"}',
          'Omita os campos sem valor (nunca escreva null). Se preferir, o mesmo vale em texto, uma linha por campo:',
          REVIEW_TEXT_TEMPLATE,
        ].join('\n')
      );
    }

    return parts.join('\n\n');
  }

  private isAgentBusy(agentId: AdapterId): boolean {
    for (const run of this.activeRuns.values()) {
      if (run.agentId === agentId) return true;
    }
    return false;
  }

  private isTaskTargetBusy(task: Task, activeProfileLoad: ReadonlyMap<string, number>): boolean {
    if (task.assigneeProfileId) {
      const profile = this.database.org.getAgentProfile(task.assigneeProfileId);
      const maxLoad = profile?.executionLimits.maxConcurrentTasks ?? 1;
      return (activeProfileLoad.get(task.assigneeProfileId) ?? 0) >= maxLoad;
    }
    return task.assignee ? this.isAgentBusy(task.assignee) : false;
  }

  private evaluateRoutingCondition(task: Task, tasksById: ReadonlyMap<string, Task>): boolean {
    const condition = task.metadata.routingCondition as WorkflowRoutingConditionType | undefined;
    if (!condition || condition === 'always') return true;
    if (task.dependencies.length === 0) return true;

    const deps = task.dependencies
      .map(id => tasksById.get(id))
      .filter((t): t is Task => Boolean(t));
    if (deps.length === 0) return true;

    switch (condition) {
      case 'on_upstream_approved':
        return deps.every(
          d => d.result?.success === true && (!d.reviewStatus || d.reviewStatus === 'approved')
        );
      case 'on_previous_output_nonempty':
        return deps.some(d => Boolean(d.result?.output && d.result.output.trim().length > 0));
      case 'on_metadata_match': {
        const key =
          typeof task.metadata.conditionKey === 'string' ? task.metadata.conditionKey : '';
        const val = task.metadata.conditionValue;
        if (!key) return true;
        return deps.some(d => String(d.metadata[key] ?? '') === String(val ?? ''));
      }
    }
  }

  private resolveRunnableTaskAssignment(
    task: Task,
    activeProfileLoad: ReadonlyMap<string, number>
  ): Task | null {
    if (!this.organizationService) return task;

    // 1. Resolve role-assigned task dynamically
    if ((!task.assignee || !task.assigneeProfileId) && task.roleId) {
      const stepSpec: WorkflowStep = {
        key: task.workflowStepKey ?? 'step',
        name: task.title,
        description: task.description,
        orderIndex: 0,
        stepType: (task.metadata.stepType as WorkflowStepType | undefined) ?? 'execution',
        dependsOnStepKeys: [],
        routingCondition: 'always',
        assigneeType: 'role',
        roleId: task.roleId,
        instructions: task.description,
        entryCriteria: [],
        acceptanceCriteria: task.acceptanceCriteria,
        expectedDeliverables: task.metadata.expectedDeliverables as Task['result'] extends never
          ? never
          : WorkflowStep['expectedDeliverables'],
        retryPolicy: {
          maxRetries: 1,
          maxRevisions: 2,
          timeoutMs: this.defaultStepTimeoutMs,
          onFailure: (task.metadata.onFailure as WorkflowFailurePolicy | undefined) ?? 'retry',
          escalateToSupervisor: true,
        },
      };
      const selection = this.organizationService.selectEligibleAgentForStep({
        step: stepSpec,
        departmentId: task.departmentId,
        activeProfileLoad,
        channelId: task.channelId,
        projectMemberProfileIds: Array.isArray(task.metadata.projectMemberProfileIds)
          ? (task.metadata.projectMemberProfileIds as string[])
          : undefined,
      });
      if (selection.profile) {
        return this.database.updateTask(task.id, {
          assignee: selection.profile.providerAdapterId,
          assigneeProfileId: selection.profile.id,
          status: 'assigned',
          waitingAvailabilityReason: undefined,
          metadata: {
            ...task.metadata,
            waitingAvailabilityReason: undefined,
          },
        });
      }
      this.database.updateTask(task.id, {
        waitingAvailabilityReason: selection.reason,
        metadata: {
          ...task.metadata,
          waitingAvailabilityReason: selection.reason,
        },
      });
      return null;
    }

    // 2. Check existing assigned organizational profile availability / provider health
    if (task.assigneeProfileId) {
      const profile = this.database.org.getAgentProfile(task.assigneeProfileId);
      // The CEO may have moved the task to another provider (switch_provider): check that one.
      const runsOn = task.assignee ?? profile?.providerAdapterId;
      const info = profile ? this.registry.listPublicInfo().find(a => a.id === runsOn) : undefined;
      const isUnavailable =
        !profile ||
        !profile.active ||
        profile.availability === 'disabled' ||
        profile.availability === 'offline' ||
        !info?.healthy;

      if (isUnavailable) {
        const failurePolicy = task.metadata.onFailure as WorkflowFailurePolicy | undefined;
        if (failurePolicy === 'reassign' && task.roleId) {
          const alt = this.organizationService.selectEligibleAgentForStep({
            channelId: task.channelId,
            step: {
              key: task.workflowStepKey ?? 'step',
              name: task.title,
              description: task.description,
              orderIndex: 0,
              stepType: 'execution',
              dependsOnStepKeys: [],
              routingCondition: 'always',
              assigneeType: 'role',
              roleId: task.roleId,
              instructions: task.description,
              entryCriteria: [],
              acceptanceCriteria: task.acceptanceCriteria,
              retryPolicy: {
                maxRetries: 1,
                maxRevisions: 2,
                timeoutMs: this.defaultStepTimeoutMs,
                onFailure: 'reassign',
                escalateToSupervisor: true,
              },
            },
            departmentId: task.departmentId,
            activeProfileLoad,
            excludeProfileIds: new Set([task.assigneeProfileId]),
          });
          if (alt.profile) {
            return this.reassignTaskProfile(task.id, alt.profile.id);
          }
        }
        if (failurePolicy === 'escalate' && task.metadata.escalatedOffline !== true) {
          return this.database.updateTask(task.id, {
            status: 'waiting_approval',
            reviewStatus: 'escalated',
            metadata: {
              ...task.metadata,
              escalatedOffline: true,
              waitingAvailabilityReason: `Agente "${profile?.name ?? task.assigneeProfileId}" offline/indisponível`,
            },
          });
        }
        return null;
      }
    }

    return task;
  }

  private async settleOrganizationalExecution(params: {
    task: Task;
    execRecord: OrchestrationExecution;
    orgProfile: OrganizationalAgentProfile | null;
    assignedAgent: AdapterId;
    accumulatedText: string;
    streamError?: string;
    timedOut: boolean;
    lastActivityAt?: number;
    startedAt: number;
    completedAt: number;
    attempt: number;
    deliverableVerification?: Awaited<ReturnType<typeof verifyDeliverables>>;
    validationSummary?: Awaited<ReturnType<typeof runPostDeliveryValidations>>;
  }): Promise<Task | null> {
    const {
      task,
      execRecord,
      orgProfile,
      assignedAgent,
      accumulatedText,
      timedOut,
      startedAt,
      completedAt,
      attempt,
      deliverableVerification,
      validationSummary,
    } = params;

    // A provider notice ("quota reached… resets in 8h") is a provider failure, not the agent's
    // answer: it goes to retry/reassign/OPS-AUTO instead of being judged as a review without JSON.
    const providerLimit =
      (params.streamError ?? '') !== '' || timedOut
        ? null
        : detectProviderLimitNotice(accumulatedText);
    const streamError = providerLimit
      ? `Limite do provedor atingido: ${providerLimit}`
      : params.streamError;

    const durationMs = Date.now() - startedAt;
    const stepType: WorkflowStepType =
      (task.metadata.stepType as WorkflowStepType | undefined) ?? 'execution';
    const isReviewStage = stepType === 'review' || stepType === 'supervisor_approval';

    const maxRetries =
      typeof task.metadata.maxRetries === 'number'
        ? task.metadata.maxRetries
        : (orgProfile?.executionLimits.maxRetries ?? 1);
    const retryCount = typeof task.metadata.retryCount === 'number' ? task.metadata.retryCount : 0;
    const failurePolicy: WorkflowFailurePolicy =
      (task.metadata.onFailure as WorkflowFailurePolicy | undefined) ?? 'retry';

    // A failure outside the content (timeout, provider down, quota, model error): the CEO is told
    // why and decides — continue, wait for the quota, switch model, agent or provider — weighing
    // the task and the user's quotas (OPS-AUTO, src/main/operations/provider-failover.ts).
    if (Boolean(streamError ?? timedOut) && this.operationsHooks?.decideProviderOutage) {
      const error = streamError ?? 'Timeout sem resposta do agente';
      let decision: CeoFailoverDecision | null = null;
      try {
        decision = this.operationsHooks.decideProviderOutage({
          task,
          adapterId: assignedAgent,
          profileId: orgProfile?.id,
          modelId: this.modelFor(task, orgProfile),
          error,
          output: accumulatedText,
          timedOut,
          lastActivityAt: params.lastActivityAt,
          startedAt,
          stepTimeoutMs: this.stepTimeoutFor(task, orgProfile),
        });
      } catch {
        decision = null;
      }
      if (decision && decision.action !== 'escalate') {
        this.database.saveExecution({
          ...execRecord,
          status: 'failed',
          completedAt,
          durationMs,
          output: accumulatedText,
          error,
        });
        this.notifyCharacterIdle(orgProfile, assignedAgent, task.id, 'idle');
        return this.applyFailoverDecision(task, decision, error);
      }
    }

    // Handle adapter/runtime failure or timeout respecting retry/reassign/escalate policy
    if (Boolean(streamError ?? timedOut) && retryCount < maxRetries && failurePolicy === 'retry') {
      this.database.saveExecution({
        ...execRecord,
        status: 'failed',
        completedAt,
        durationMs,
        output: accumulatedText,
        error: streamError ?? 'Timeout',
      });
      const retried = this.database.updateTask(task.id, {
        status: 'pending',
        metadata: {
          ...task.metadata,
          retryCount: retryCount + 1,
          lastReviewFeedback: `Tentativa anterior falhou (${streamError ?? 'timeout'}). Reexecutando com contexto preservado.`,
        },
      });
      this.notifyCharacterIdle(orgProfile, assignedAgent, task.id, 'idle');
      void this.processQueue();
      return retried;
    }

    if (
      Boolean(streamError ?? timedOut) &&
      failurePolicy === 'reassign' &&
      task.roleId &&
      this.organizationService
    ) {
      const alt = this.organizationService.selectEligibleAgentForStep({
        channelId: task.channelId,
        step: {
          key: task.workflowStepKey ?? 'step',
          name: task.title,
          description: task.description,
          orderIndex: 0,
          stepType,
          dependsOnStepKeys: [],
          routingCondition: 'always',
          assigneeType: 'role',
          roleId: task.roleId,
          instructions: task.description,
          entryCriteria: [],
          acceptanceCriteria: task.acceptanceCriteria,
          retryPolicy: {
            maxRetries,
            maxRevisions: this.maxRevisions,
            timeoutMs: this.defaultStepTimeoutMs,
            onFailure: 'reassign',
            escalateToSupervisor: true,
          },
        },
        departmentId: task.departmentId,
        activeProfileLoad: this.getActiveProfileLoad(),
        excludeProfileIds: orgProfile ? new Set([orgProfile.id]) : undefined,
      });
      if (alt.profile) {
        this.database.saveExecution({
          ...execRecord,
          status: 'failed',
          completedAt,
          durationMs,
          output: accumulatedText,
          error: streamError ?? 'Falha; reatribuído',
        });
        this.notifyCharacterIdle(orgProfile, assignedAgent, task.id, 'idle');
        return this.reassignTaskProfile(task.id, alt.profile.id);
      }
    }

    // OPS-AUTO: once the local retry budget is spent, a technical failure goes to the Supervisor
    // (classify → decide → recover) instead of being re-sent to the same agent as a "revision".
    if (this.operationsHooks && Boolean(streamError ?? timedOut)) {
      const error = streamError ?? 'Timeout sem resposta do agente';
      this.database.saveExecution({
        ...execRecord,
        status: 'failed',
        completedAt,
        durationMs,
        output: accumulatedText,
        error,
      });
      const failed = this.database.updateTask(task.id, {
        status: 'failed',
        completedAt: Date.now(),
        result: { success: false, output: accumulatedText, error },
      });
      this.notifyCharacterIdle(orgProfile, assignedAgent, task.id, 'error');
      this.emitOrchestration({
        type: 'execution_failed',
        taskId: task.id,
        executionId: execRecord.executionId,
        agentId: assignedAgent,
        agentProfileId: orgProfile?.id,
        projectId: task.projectId,
        workflowRunId: task.workflowRunId,
        message: error,
        timestamp: Date.now(),
      });
      void this.processQueue();
      return failed;
    }

    // Record immutable DeliverableVersion when there is meaningful output or verified artifacts
    const hasDeliverableContent =
      accumulatedText.trim().length > 0 ||
      (deliverableVerification?.validCount ?? 0) > 0 ||
      !streamError;

    const deliverableVersion = hasDeliverableContent
      ? this.handoffManager.recordDeliverableVersion({
          task,
          execution: execRecord,
          output: accumulatedText,
          verification: deliverableVerification,
          validationRuns: validationSummary?.runs,
        })
      : undefined;

    // Resolve designated organizational supervisor (never assume Hermes unconditionally)
    let supervisorProfile = task.supervisorProfileId
      ? this.database.org.getAgentProfile(task.supervisorProfileId)
      : null;
    if (!supervisorProfile && this.organizationService) {
      const rolesById = new Map(this.organizationService.listRoles(false).map(r => [r.id, r]));
      const publicInfos = new Map(this.registry.listPublicInfo().map(i => [i.id, i]));
      const activeProfiles = this.organizationService.listAgentProfiles({ includeInactive: false });
      const eligibleSup = activeProfiles.find(p => {
        const r = p.roleId ? rolesById.get(p.roleId) : undefined;
        return (
          (Boolean(r?.isSupervisorRole) || r?.roleCategory === 'supervisor') &&
          Boolean(publicInfos.get(p.providerAdapterId)?.healthy)
        );
      });
      if (eligibleSup) {
        supervisorProfile = eligibleSup;
      }
    }
    const supervisorAdapterId = supervisorProfile?.providerAdapterId ?? 'hermes';
    const supervisorAdapter = this.registry.getAdapter(supervisorAdapterId);

    const hasDownstreamReview =
      !isReviewStage &&
      Boolean(task.workflowRunId) &&
      this.database
        .listTasks()
        .some(
          other =>
            other.workflowRunId === task.workflowRunId &&
            other.dependencies.includes(task.id) &&
            (other.metadata.stepType === 'review' ||
              other.metadata.stepType === 'supervisor_approval')
        );

    const requireSupervisorEval =
      !isReviewStage && !hasDownstreamReview && task.metadata.requireSupervisorReview === true;

    const supervisorSystemPrompt =
      supervisorProfile && this.organizationService
        ? this.organizationService.prompts.composeSnapshot({
            departmentId: supervisorProfile.departmentId ?? task.departmentId,
            roleId: supervisorProfile.roleId,
            agentProfileId: supervisorProfile.id,
            taskId: task.id,
            taskTitle: `Supervisão: ${task.title}`,
            taskInstructions:
              'Avalie a entrega contra os critérios e devolva decisão JSON estrita.',
          }).composedSystemPrompt
        : undefined;

    const reviewApprovals = this.approvalManager;
    let formal = await evaluateWithFormalReview({
      task,
      output: accumulatedText,
      hadError: streamError,
      qaEvidence: {
        deliverableVerification,
        validationStatus: validationSummary?.status,
        validationNotes: validationSummary?.notes,
        validationRuns: validationSummary?.runs,
      },
      isReviewStage,
      requireSupervisorEvaluation: requireSupervisorEval,
      supervisorAdapter,
      supervisorProfile: supervisorProfile ?? undefined,
      supervisorSystemPrompt,
      attempt,
      timeoutMs:
        typeof task.metadata.stepTimeoutMs === 'number'
          ? task.metadata.stepTimeoutMs
          : this.defaultStepTimeoutMs,
      // The reviewer's tool requests go through the same CEO gate as the task's own; before
      // this they went unanswered and every Claude review waited out the step timeout.
      onApprovalRequest: reviewApprovals
        ? async request => {
            const outcome = await reviewApprovals.requestDetailed({
              id: request.approvalId,
              agentId: supervisorAdapter?.id ?? assignedAgent,
              type: inferAdapterApprovalType(request.tool),
              resource: request.tool,
              preview: request.preview,
              details: request.input ? { input: request.input } : undefined,
              correlationId: execRecord.runId,
            });
            return {
              decision: outcome.decision === 'reject' ? 'reject' : 'approve',
              reason: outcome.reason ?? 'Revisão do supervisor',
            };
          }
        : undefined,
    });

    // OPS-AUTO review guard: a reviewer cannot approve what the independent validator failed,
    // an executor cannot approve its own work, and an "evidence missing" complaint is answered
    // with evidence read from the files (review repeated), never forwarded to the Master.
    if (isReviewStage && this.operationsHooks?.guardReviewDecision) {
      const guard = this.operationsHooks.guardReviewDecision({
        task,
        evaluation: formal.evaluation,
      });
      if (guard?.rerunReview) {
        const reruns =
          typeof task.metadata.evidenceReruns === 'number' ? task.metadata.evidenceReruns : 0;
        this.database.saveExecution({
          ...execRecord,
          status: 'completed',
          completedAt: Date.now(),
          durationMs,
          output: accumulatedText,
          error: guard.note,
        });
        this.logMessage({
          taskId: task.id,
          executionId: execRecord.executionId,
          fromAgentId: 'orchestrator',
          toAgentId: orgProfile?.id ?? assignedAgent,
          role: 'supervisor',
          content: guard.note ?? guard.rerunReview.feedback,
          status: 'rejected',
        });
        const rerun = this.database.updateTask(task.id, {
          status: 'pending',
          reviewStatus: 'pending_review',
          completedAt: undefined,
          metadata: {
            ...task.metadata,
            evidenceReruns: reruns + 1,
            lastReviewFeedback: guard.rerunReview.feedback,
          },
        });
        this.notifyCharacterIdle(orgProfile, assignedAgent, task.id, 'idle');
        void this.processQueue();
        return rerun;
      }
      if (guard && guard.evaluation !== formal.evaluation) {
        const approved = guard.evaluation.decision === 'approved';
        formal = {
          ...formal,
          evaluation: guard.evaluation,
          legacyReview: {
            ...formal.legacyReview,
            approved,
            notes: guard.note ?? guard.evaluation.summary,
            requiresRevision: guard.evaluation.decision === 'revision_requested',
            qaDecision:
              guard.evaluation.decision === 'escalated'
                ? 'inconclusive'
                : guard.evaluation.decision,
            validationStatus: approved ? 'passed' : 'failed',
          },
        };
        if (guard.note) {
          this.logMessage({
            taskId: task.id,
            executionId: execRecord.executionId,
            fromAgentId: 'orchestrator',
            toAgentId: orgProfile?.id ?? assignedAgent,
            role: 'supervisor',
            content: guard.note,
            status: approved ? 'delivered' : 'rejected',
          });
        }
      }
    }

    const evalDecision = formal.evaluation;
    if (deliverableVersion) {
      const delivStatus =
        evalDecision.decision === 'approved'
          ? 'approved'
          : evalDecision.decision === 'rejected'
            ? 'rejected'
            : evalDecision.decision === 'revision_requested'
              ? 'revision_requested'
              : 'submitted';
      this.database.org.updateDeliverableStatus(deliverableVersion.id, delivStatus);
    }

    const persistedReview: ReviewDecision = this.database.org.appendReviewDecision({
      taskId: task.id,
      projectId: task.projectId,
      deliverableVersionId: deliverableVersion?.id,
      executionId: execRecord.executionId,
      workflowRunId: task.workflowRunId,
      decision: evalDecision.decision,
      summary: evalDecision.summary,
      justification: evalDecision.justification,
      issues: evalDecision.issues,
      nextAssignee: evalDecision.nextAssignee,
      reviewerType: 'supervisor',
      reviewerProfileId: formal.reviewerProfileId ?? supervisorProfile?.id ?? 'supervisor',
      reviewerAdapterId: formal.reviewerAdapterId ?? supervisorAdapterId,
      attempt,
    });

    this.emitOrchestration({
      type: 'review_decision',
      taskId: task.id,
      executionId: execRecord.executionId,
      agentId: assignedAgent,
      agentProfileId: orgProfile?.id,
      projectId: task.projectId,
      workflowRunId: task.workflowRunId,
      message: `Decisão (${persistedReview.decision}): ${persistedReview.summary}`,
      timestamp: persistedReview.createdAt,
    });

    const stepMaxRevisions =
      typeof task.metadata.maxRevisions === 'number'
        ? task.metadata.maxRevisions
        : this.maxRevisions;

    // Revision Requested Branch
    if (evalDecision.decision === 'revision_requested' && !timedOut) {
      const feedback = this.formatIssuesFeedback(evalDecision.summary, evalDecision.issues);

      // Review stage requesting revision of an upstream producer task
      if (isReviewStage && task.dependencies.length > 0) {
        const targetProducer = this.findTargetTaskForRevision(task, evalDecision.nextAssignee);
        if (targetProducer) {
          const producerRevCount =
            typeof targetProducer.metadata.revisionCount === 'number'
              ? targetProducer.metadata.revisionCount
              : 0;

          if (producerRevCount < stepMaxRevisions) {
            const latestProducerDeliv = this.database.org.listDeliverableVersions({
              taskId: targetProducer.id,
              limit: 1,
            })[0];
            if (latestProducerDeliv) {
              this.database.org.updateDeliverableStatus(
                latestProducerDeliv.id,
                'revision_requested'
              );
            }
            this.handoffManager.createRevisionHandoff({
              reviewerTask: task,
              targetProducerTask: targetProducer,
              reviewerExecution: execRecord,
              feedbackSummary: feedback,
              attempt: producerRevCount + 1,
            });
            this.logMessage({
              taskId: targetProducer.id,
              executionId: execRecord.executionId,
              fromAgentId: orgProfile?.id ?? assignedAgent,
              toAgentId: targetProducer.assigneeProfileId ?? targetProducer.assignee ?? 'agent',
              role: 'review',
              content: `Revisão solicitada (${producerRevCount + 1}/${stepMaxRevisions}): ${feedback}`,
              status: 'rejected',
            });
            this.database.saveExecution({
              ...execRecord,
              status: 'completed',
              completedAt: Date.now(),
              durationMs,
              output: accumulatedText,
            });
            this.database.updateTask(targetProducer.id, {
              status: 'pending',
              reviewStatus: 'revision_requested',
              completedAt: undefined,
              metadata: {
                ...targetProducer.metadata,
                inReview: true,
                revisionCount: producerRevCount + 1,
                lastReviewFeedback: feedback,
                lastReviewIssues: evalDecision.issues,
              },
            });
            this.resetIntermediateStepsForRevision(task, targetProducer);
            const resetReview = this.database.updateTask(task.id, {
              status: 'pending',
              reviewStatus: 'revision_requested',
              completedAt: undefined,
              metadata: {
                ...task.metadata,
                inReview: true,
              },
              result: toTaskResult(formal.legacyReview, accumulatedText, {
                deliverableVerification,
                validationRuns: validationSummary?.runs,
              }),
            });
            this.notifyCharacterIdle(orgProfile, assignedAgent, task.id, 'idle');
            void this.processQueue();
            return resetReview;
          }

          // Revision limit reached -> escalate to prevent infinite loops
          const escNote = `Limite de revisões (${stepMaxRevisions}) atingido na etapa "${targetProducer.title}"; escalonado para intervenção do Master.`;
          this.database.org.appendReviewDecision({
            taskId: task.id,
            projectId: task.projectId,
            deliverableVersionId: deliverableVersion?.id,
            executionId: execRecord.executionId,
            workflowRunId: task.workflowRunId,
            decision: 'escalated',
            summary: escNote,
            issues: evalDecision.issues,
            reviewerType: 'supervisor',
            reviewerProfileId: supervisorProfile?.id ?? 'supervisor',
            reviewerAdapterId: supervisorAdapterId,
            attempt,
          });
          this.database.saveExecution({
            ...execRecord,
            status: 'waiting_approval',
            completedAt: Date.now(),
            durationMs,
            output: accumulatedText,
            error: escNote,
          });
          const escalated = this.database.updateTask(task.id, {
            status: 'waiting_approval',
            reviewStatus: 'escalated',
            result: {
              ...toTaskResult(formal.legacyReview, accumulatedText, {
                deliverableVerification,
                validationRuns: validationSummary?.runs,
              }),
              qaDecision: 'inconclusive',
              error: escNote,
            },
          });
          this.notifyCharacterIdle(orgProfile, assignedAgent, task.id, 'waiting_approval');
          this.emitOrchestration({
            type: 'task_reviewed',
            taskId: task.id,
            executionId: execRecord.executionId,
            agentId: assignedAgent,
            agentProfileId: orgProfile?.id,
            projectId: task.projectId,
            workflowRunId: task.workflowRunId,
            message: escNote,
            timestamp: Date.now(),
          });
          return escalated;
        }
      }

      // Self-revision on non-review stage
      const currentRev =
        typeof task.metadata.revisionCount === 'number' ? task.metadata.revisionCount : 0;
      if (currentRev < stepMaxRevisions) {
        this.database.saveExecution({
          ...execRecord,
          status: 'failed',
          completedAt: Date.now(),
          durationMs,
          output: accumulatedText,
          error: feedback,
        });
        const retriedSelf = this.database.updateTask(task.id, {
          status: 'pending',
          reviewStatus: 'revision_requested',
          completedAt: undefined,
          metadata: {
            ...task.metadata,
            inReview: true,
            revisionCount: currentRev + 1,
            lastReviewFeedback: feedback,
            lastReviewIssues: evalDecision.issues,
          },
          result: toTaskResult(formal.legacyReview, accumulatedText, {
            deliverableVerification,
            validationRuns: validationSummary?.runs,
          }),
        });
        this.notifyCharacterIdle(orgProfile, assignedAgent, task.id, 'idle');
        void this.processQueue();
        return retriedSelf;
      }

      // Escalate instead of silently passing or looping forever
      this.database.saveExecution({
        ...execRecord,
        status: 'waiting_approval',
        completedAt: Date.now(),
        durationMs,
        output: accumulatedText,
        error: `Limite de revisões atingido: ${feedback}`,
      });
      const escTask = this.database.updateTask(task.id, {
        status: 'waiting_approval',
        reviewStatus: 'escalated',
        result: toTaskResult(formal.legacyReview, accumulatedText, {
          deliverableVerification,
          validationRuns: validationSummary?.runs,
        }),
      });
      this.notifyCharacterIdle(orgProfile, assignedAgent, task.id, 'waiting_approval');
      this.emitOrchestration({
        type: 'task_reviewed',
        taskId: task.id,
        executionId: execRecord.executionId,
        agentId: assignedAgent,
        agentProfileId: orgProfile?.id,
        projectId: task.projectId,
        workflowRunId: task.workflowRunId,
        message: `Limite de revisões atingido: ${feedback}`,
        timestamp: Date.now(),
      });
      return escTask;
    }

    // Approved / Rejected / Escalated final state for this execution attempt
    const finalStatus =
      evalDecision.decision === 'approved'
        ? 'completed'
        : evalDecision.decision === 'rejected'
          ? 'rejected'
          : 'waiting_approval';

    const taskResult = toTaskResult(formal.legacyReview, accumulatedText, {
      deliverableVerification,
      validationRuns: validationSummary?.runs,
    });

    this.logMessage({
      taskId: task.id,
      executionId: execRecord.executionId,
      fromAgentId: orgProfile?.id ?? assignedAgent,
      toAgentId: supervisorProfile?.id ?? 'hermes',
      role: 'review',
      content: evalDecision.decision === 'approved' ? accumulatedText : evalDecision.summary,
      status: evalDecision.decision === 'approved' ? 'delivered' : 'rejected',
    });

    const settledExec = this.database.saveExecution({
      ...execRecord,
      status: finalStatus,
      completedAt: Date.now(),
      durationMs,
      output: accumulatedText,
      error: taskResult.error,
    });

    const finalTask = this.database.updateTask(task.id, {
      status: finalStatus,
      reviewStatus: evalDecision.decision,
      completedAt: finalStatus === 'waiting_approval' ? undefined : Date.now(),
      metadata: {
        ...task.metadata,
        inReview: finalStatus === 'waiting_approval',
        ...(deliverableVersion
          ? {
              latestDeliverableVersion: deliverableVersion.version,
              latestDeliverableId: deliverableVersion.id,
            }
          : {}),
      },
      result: taskResult,
    });

    this.notifyCharacterIdle(
      orgProfile,
      assignedAgent,
      task.id,
      finalStatus === 'waiting_approval'
        ? 'waiting_approval'
        : finalStatus === 'rejected'
          ? 'error'
          : 'idle'
    );

    if (finalTask && finalStatus === 'completed' && deliverableVersion) {
      // Automatic idempotent handoffs to all downstream workflow steps depending on this task
      this.triggerDownstreamHandoffs(
        finalTask,
        settledExec,
        deliverableVersion,
        evalDecision.summary
      );
      this.checkWorkflowCompletion(finalTask);
    } else if (finalTask && finalStatus === 'completed') {
      this.checkWorkflowCompletion(finalTask);
    } else if (finalTask && finalStatus === 'rejected') {
      this.markProjectStatusOnWorkflowFailure(
        finalTask,
        evalDecision.justification ?? evalDecision.summary
      );
    }

    this.emitOrchestration({
      type:
        finalStatus === 'completed'
          ? 'execution_completed'
          : finalStatus === 'waiting_approval'
            ? 'task_reviewed'
            : 'execution_failed',
      taskId: task.id,
      executionId: execRecord.executionId,
      agentId: assignedAgent,
      agentProfileId: orgProfile?.id,
      projectId: task.projectId,
      workflowRunId: task.workflowRunId,
      message: evalDecision.summary,
      timestamp: Date.now(),
    });

    void this.processQueue();
    return finalTask;
  }

  private triggerDownstreamHandoffs(
    completedTask: Task,
    execution: OrchestrationExecution,
    deliverableVersion: DeliverableVersion,
    senderNotes?: string
  ): TaskHandoff[] {
    const allTasks = this.database.listTasks();
    const downstream = allTasks.filter(t => t.dependencies.includes(completedTask.id));
    const createdHandoffs: TaskHandoff[] = [];

    for (const nextTask of downstream) {
      const { handoff, created } = this.handoffManager.createIdempotentHandoff({
        fromTask: completedTask,
        toTask: nextTask,
        fromExecution: execution,
        deliverableVersion,
        senderNotes,
      });
      createdHandoffs.push(handoff);
      if (created) {
        this.emitOrchestration({
          type: 'handoff_delivered',
          taskId: nextTask.id,
          executionId: execution.executionId,
          projectId: nextTask.projectId ?? completedTask.projectId,
          workflowRunId: nextTask.workflowRunId ?? completedTask.workflowRunId,
          handoffId: handoff.id,
          agentId: nextTask.assignee,
          agentProfileId: nextTask.assigneeProfileId,
          message: `Entrega v${deliverableVersion.version} transferida: ${completedTask.workflowStepKey ?? completedTask.title} -> ${nextTask.workflowStepKey ?? nextTask.title}`,
          timestamp: Date.now(),
        });
      }
    }
    return createdHandoffs;
  }

  private checkWorkflowCompletion(settledTask: Task): void {
    if (!settledTask.projectId || !settledTask.workflowRunId) return;
    const runTasks = this.database
      .listTasks()
      .filter(t => t.workflowRunId === settledTask.workflowRunId);
    if (runTasks.length === 0) return;

    const allCompleted = runTasks.every(
      t =>
        t.status === 'completed' ||
        (t.status === 'cancelled' && t.metadata.skippedByCondition === true)
    );
    if (!allCompleted) return;

    const project = this.database.org.getProject(settledTask.projectId);
    if (project) {
      this.database.org.saveProject({
        ...project,
        status: 'completed',
        deliverableSummary: settledTask.result?.output ?? settledTask.result?.reviewNotes,
        completedAt: Date.now(),
      });
    }

    this.emitOrchestration({
      type: 'workflow_completed',
      taskId: settledTask.id,
      projectId: settledTask.projectId,
      workflowRunId: settledTask.workflowRunId,
      message: `Workflow concluído para o projeto (${runTasks.length} etapas).`,
      timestamp: Date.now(),
    });
  }

  private markProjectStatusOnWorkflowFailure(failedTask: Task, reason: string): void {
    if (!failedTask.projectId) return;
    const proj = this.database.org.getProject(failedTask.projectId);
    if (proj && proj.status === 'active') {
      this.database.org.saveProject({
        ...proj,
        status: 'failed',
        deliverableSummary: reason,
        completedAt: Date.now(),
      });
    }
    this.emitOrchestration({
      type: 'workflow_failed',
      taskId: failedTask.id,
      projectId: failedTask.projectId,
      workflowRunId: failedTask.workflowRunId,
      message: reason,
      timestamp: Date.now(),
    });
  }

  private findTargetTaskForRevision(reviewTask: Task, nextAssigneeHint?: string): Task | null {
    const candidates = reviewTask.dependencies
      .map(id => this.database.getTask(id))
      .filter((t): t is Task => Boolean(t));
    if (candidates.length === 0) return null;

    if (nextAssigneeHint) {
      const lower = nextAssigneeHint.toLowerCase();
      const matched = candidates.find(
        c =>
          c.workflowStepKey?.toLowerCase() === lower ||
          c.assigneeProfileId?.toLowerCase() === lower ||
          c.assignee?.toLowerCase() === lower ||
          c.roleId?.toLowerCase() === lower
      );
      if (matched) return matched;

      // Also search earlier steps within the same workflowRunId
      if (reviewTask.workflowRunId) {
        const sameRun = this.database
          .listTasks()
          .filter(t => t.workflowRunId === reviewTask.workflowRunId && t.id !== reviewTask.id);
        const deeper = sameRun.find(
          c =>
            c.workflowStepKey?.toLowerCase() === lower ||
            c.assigneeProfileId?.toLowerCase() === lower ||
            c.assignee?.toLowerCase() === lower
        );
        if (deeper) return deeper;
      }
    }

    return candidates[candidates.length - 1] ?? null;
  }

  private resetIntermediateStepsForRevision(reviewTask: Task, targetTask: Task): void {
    if (!reviewTask.workflowRunId) return;
    const sameRun = this.database
      .listTasks()
      .filter(t => t.workflowRunId === reviewTask.workflowRunId);
    const byId = new Map(sameRun.map(t => [t.id, t]));

    // Exact multi-hop DAG reachability: forward from targetTask ∩ backward from reviewTask
    const forwardFromTarget = new Set<string>();
    const queueForward: string[] = [targetTask.id];
    while (queueForward.length > 0) {
      const curr = queueForward.shift()!;
      for (const candidate of sameRun) {
        if (
          candidate.id !== targetTask.id &&
          candidate.id !== reviewTask.id &&
          candidate.dependencies.includes(curr) &&
          !forwardFromTarget.has(candidate.id)
        ) {
          forwardFromTarget.add(candidate.id);
          queueForward.push(candidate.id);
        }
      }
    }

    const ancestorsOfReview = new Set<string>();
    const queueBackward: string[] = [...reviewTask.dependencies];
    while (queueBackward.length > 0) {
      const currId = queueBackward.shift()!;
      if (currId === targetTask.id || currId === reviewTask.id || ancestorsOfReview.has(currId)) {
        continue;
      }
      const node = byId.get(currId);
      if (!node) continue;
      ancestorsOfReview.add(currId);
      for (const depId of node.dependencies) {
        queueBackward.push(depId);
      }
    }

    for (const candidateId of forwardFromTarget) {
      if (!ancestorsOfReview.has(candidateId)) continue;
      const candidate = byId.get(candidateId);
      if (candidate && candidate.status !== 'pending') {
        this.database.updateTask(candidate.id, {
          status: 'pending',
          reviewStatus: 'pending_review',
          completedAt: undefined,
          result: undefined,
        });
      }
    }
  }

  private formatIssuesFeedback(summary: string, issues: ReviewIssue[]): string {
    if (issues.length === 0) return summary;
    const lines = issues.map(
      (i, idx) =>
        `${idx + 1}. [${i.severity.toUpperCase()}] ${i.description} -> Ação requerida: ${i.requiredChange}`
    );
    return `${summary}\n\nProblemas apontados:\n${lines.join('\n')}`;
  }

  private notifyCharacterIdle(
    orgProfile: OrganizationalAgentProfile | null,
    assignedAgent: AdapterId,
    taskId: string,
    status: 'idle' | 'waiting_approval' | 'error'
  ): void {
    if (!orgProfile?.characterId) return;
    this.onCharacterActivity?.({
      characterId: orgProfile.characterId,
      agentId: assignedAgent,
      agentProfileId: orgProfile.id,
      taskId,
      status,
    });
  }

  private failTask(task: Task, reason: string): Task | null {
    const failed = this.database.updateTask(task.id, {
      status: 'failed',
      completedAt: Date.now(),
      result: { success: false, error: reason },
    });
    this.emitOrchestration({
      type: 'execution_failed',
      taskId: task.id,
      agentId: task.assignee,
      agentProfileId: task.assigneeProfileId,
      projectId: task.projectId,
      workflowRunId: task.workflowRunId,
      message: reason,
      timestamp: Date.now(),
    });
    return failed;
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

  recordExternalScheduleTrigger(
    scheduleId: string,
    workflowRunId: string | undefined,
    message: string,
    agentProfileId?: string
  ): void {
    this.emitOrchestration({
      type: 'schedule_triggered',
      taskId: scheduleId,
      workflowRunId,
      agentProfileId,
      message,
      timestamp: Date.now(),
    });
  }

  private emitOrchestration(ev: OrchestrationEvent): void {
    this.onOrchestrationEvent?.(ev);
    try {
      this.operationsHooks?.onEvent?.(ev);
    } catch (err) {
      this.logger?.error({
        action: 'operations_hook_failed',
        payload: { type: ev.type, taskId: ev.taskId, error: String(err) },
      });
    }
  }
}
