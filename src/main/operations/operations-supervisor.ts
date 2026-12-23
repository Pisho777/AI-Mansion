/**
 * Operations Supervisor — AI MANSION (OPS-AUTO)
 *
 * The Autonomous Operations Manager's continuous supervisor. It runs beside the
 * OrchestratorEngine, independent of the employees' execution cycle, and:
 *  - attaches contracts, budget gates and independent validation to every execution (hooks);
 *  - reacts to orchestration events and scans persisted state on a configurable interval
 *    (deterministic checks: stalled/orphan/late tasks, blocked dependencies, unavailable or
 *    repeatedly failing agents, conflicting or overwritten deliverables);
 *  - classifies each failure, consults operational memory, decides a recovery within the
 *    autonomy level and limits, executes it, and records evidence and outcome;
 *  - resumes interrupted runs after a restart (checkpoint in supervisor_state).
 * It never calls an LLM to monitor: every check reads the database or the disk.
 */

import { REVIEW_TEXT_TEMPLATE } from '../orchestration/review-decision-parser';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MAIN_ORGANIZATION_SCOPE,
  type ContractValidationResult,
  type EvidenceItem,
  type FailureClass,
  type IncidentKind,
  type OperationalMemoryEntry,
  type OperationsIncident,
  type OperationsPolicy,
  type OperationsPolicyInput,
  type OperationsStatusSnapshot,
  type OrchestrationEvent,
  type OrchestrationMessage,
  type OrganizationalAgentProfile,
  type RecoveryActionKind,
  type RecoveryDecision,
  type StructuredReviewEvaluation,
  type Task,
  type TaskContract,
} from '@shared/types';
import { generateUUID } from '@shared/utils';
import type { AdapterRegistry } from '../adapters';
import { isPathInside } from '../channels/channel-scope';
import type { StructuredLogger } from '../observability/structured-logger';
import type { OrchestratorEngine } from '../orchestration/orchestrator-engine';
import type {
  OrchestratorOperationsHooks,
  PreflightDecision,
  ExecutionRoute,
  ProviderOutageContext,
  ReviewGuardResult,
} from '../orchestration/operations-hooks';
import type { OrganizationService } from '../orchestration/organization-service';
import type { MansionDatabase } from '../persistence/database';
import { PathValidator } from '../security/path-validator';
import { formatEvidence, readContractFile, validateContract } from './contract-validator';
import {
  classifyFailure,
  isEvidenceComplaint,
  isReviewFormatFailure,
  type FailureDiagnosis,
} from './failure-classifier';
import { resolveOperationsPolicy } from './operations-policy';
import {
  decideFailover,
  diagnoseOutage,
  quotaForModel,
  type CeoFailoverDecision,
  type FailoverOption,
  type OutageKind,
  type QuotaReading,
} from './provider-failover';
import { codexHomeAccountKey } from '../quotas/quota-service';
import { AUTO_MODEL, decideRoute, modelTier, type RouteOption } from './model-routing';
import { planRecovery, type RecoveryCandidate } from './recovery-planner';
import {
  contractHasRules,
  ensureContract,
  formatContractBrief,
  recordContractAttempt,
} from './task-contracts';

export interface OperationsSupervisorOptions {
  database: MansionDatabase;
  engine: OrchestratorEngine;
  registry: AdapterRegistry;
  organizationService?: OrganizationService;
  logger?: StructuredLogger;
  /** Global roots (same as the engine); channel tasks use their channel workspace */
  allowedRoots: string[];
  additionalProtectedPaths?: string[];
  /** Overrides the stored policy (tests, safe mode) */
  policyOverride?: OperationsPolicyInput;
  /** Write evidence JSON files into the project/channel `evidence/` folder */
  writeEvidenceFiles?: boolean;
  onIncident?: (incident: OperationsIncident) => void;
  now?: () => number;
}

const REPEATED_FAILURE_THRESHOLD = 3;
/** Provider failovers the CEO decides for one task before the Master is asked. */
const MAX_CEO_FAILOVERS = 4;
/** A quota reading older than this is not used to decide (Cotas e Planos refreshes every 5 min). */
const QUOTA_MAX_AGE_MS = 60 * 60_000;

function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function sha256File(path: string): string | null {
  try {
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  } catch {
    return null;
  }
}

export class OperationsSupervisor {
  private readonly db: MansionDatabase;
  private readonly engine: OrchestratorEngine;
  private readonly registry: AdapterRegistry;
  private readonly org?: OrganizationService;
  private readonly logger?: StructuredLogger;
  private readonly pathValidator: PathValidator;
  private readonly now: () => number;
  private timer?: ReturnType<typeof setInterval>;
  private ticking = false;
  private stats = { ticks: 0, recoveriesStarted: 0, recoveriesSucceeded: 0, lastTickAt: 0 };
  /**
   * First activation of the Supervisor on this database. Problems older than this are history:
   * they are never "recovered" (that would silently re-run old work and spend budget).
   */
  private readonly activatedAt: number;

  constructor(private readonly options: OperationsSupervisorOptions) {
    this.db = options.database;
    this.engine = options.engine;
    this.registry = options.registry;
    this.org = options.organizationService;
    this.logger = options.logger;
    this.pathValidator = new PathValidator(options.logger);
    this.now = options.now ?? Date.now;
    const saved = this.db.operations.getState<Partial<typeof this.stats>>('supervisor.stats', {});
    this.stats = { ...this.stats, ...saved };
    const activated = this.db.operations.getState<number | null>('supervisor.activatedAt', null);
    this.activatedAt = activated ?? this.now();
    if (activated === null) this.db.operations.setState('supervisor.activatedAt', this.activatedAt);
  }

  private isHistory(task: Task): boolean {
    return task.updatedAt < this.activatedAt;
  }

  // ==========================================================================
  // Lifecycle
  // ==========================================================================

  /** Register the hooks on the engine (contracts, budget, independent validation, events). */
  attach(): this {
    this.engine.setOperationsHooks(this.hooks());
    return this;
  }

  /** Resume interrupted work and start the periodic supervision loop. */
  start(): void {
    this.attach();
    this.recoverAfterRestart();
    const interval = this.policyFor(null).supervisorIntervalMs;
    this.timer = setInterval(() => {
      void this.tick();
    }, interval);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  policyFor(channelId: string | null | undefined): OperationsPolicy {
    return resolveOperationsPolicy(this.db, channelId ?? null, this.options.policyOverride);
  }

  getStatus(): OperationsStatusSnapshot {
    const incidents = this.db.operations.listIncidents({ limit: 2000 });
    return {
      running: Boolean(this.timer),
      lastTickAt: this.stats.lastTickAt || undefined,
      ticks: this.stats.ticks,
      openIncidents: incidents.filter(i => i.status === 'open' || i.status === 'recovering').length,
      escalatedIncidents: incidents.filter(i => i.status === 'escalated').length,
      awaitingApproval: incidents.filter(
        i => i.status === 'awaiting_approval' || i.status === 'proposed'
      ).length,
      recoveriesStarted: this.stats.recoveriesStarted,
      recoveriesSucceeded: this.stats.recoveriesSucceeded,
    };
  }

  listIncidents(filter?: Parameters<MansionDatabase['operations']['listIncidents']>[0]) {
    return this.db.operations.listIncidents(filter);
  }

  getContract(taskId: string): TaskContract | null {
    return this.db.operations.getLatestContract(taskId);
  }

  // ==========================================================================
  // Hooks for the engine
  // ==========================================================================

  hooks(): OrchestratorOperationsHooks {
    return {
      preflight: task => this.preflight(task),
      contractBrief: task => {
        const contract = ensureContract(this.db, task, this.policyFor(task.channelId));
        return formatContractBrief(contract);
      },
      collectReviewEvidence: task => this.collectReviewEvidence(task),
      validateDelivery: (task, ctx) => this.validateDelivery(task, ctx),
      guardReviewDecision: ctx => this.guardReviewDecision(ctx.task, ctx.evaluation),
      decideProviderOutage: ctx => this.decideProviderOutage(ctx),
      routeExecution: (task, profile, stepTimeoutMs) =>
        this.routeExecution(task, profile, stepTimeoutMs),
      onEvent: ev => this.handleEvent(ev),
    };
  }

  // ------------------------------------------------- provider outage (CEO decides)

  /**
   * A run failed in the provider. The CEO (the step's supervisor, Orquestrador Geral) is told the
   * cause and decides, from the task and the user's quotas, what happens next. The decision is a
   * deterministic policy, not a model call: the provider that failed may be the CEO's own.
   */
  decideProviderOutage(ctx: ProviderOutageContext): CeoFailoverDecision | null {
    const { task } = ctx;
    const now = this.now();
    const infos = this.registry.listPublicInfo();
    const healthOf = new Map(infos.map(i => [i.id, i.healthy]));
    const currentQuota = this.quotaOf(ctx.adapterId, ctx.modelId);
    const diagnosis = diagnoseOutage({
      error: ctx.error,
      output: ctx.output,
      timedOut: ctx.timedOut,
      lastActivityAt: ctx.lastActivityAt,
      startedAt: ctx.startedAt,
      now,
      adapterHealthy: healthOf.get(ctx.adapterId) ?? true,
      ...(currentQuota ? { quota: currentQuota } : {}),
    });

    const stepType = task.metadata.stepType as string | undefined;
    const isReviewStage = stepType === 'review' || stepType === 'supervisor_approval';
    const teamAdapters = this.teamAdapters(task);
    const account = (adapterId: string) => {
      const a = this.accountKeyOf(adapterId);
      return a ? { account: a } : {};
    };
    const team = (adapterId: string) => ({ sameTeam: teamAdapters.has(adapterId) });
    const options: FailoverOption[] = [];
    for (const c of this.alternativesFor(task, isReviewStage)) {
      const p = this.db.org.getAgentProfile(c.profileId);
      options.push({
        kind: 'switch_agent',
        adapterId: c.adapterId,
        profileId: c.profileId,
        ...(p?.modelId ? { modelId: p.modelId } : {}),
        label: `${c.name} (${this.providerName(c.adapterId)})`,
        healthy: true,
        ...this.quotaField(c.adapterId, p?.modelId),
        ...account(c.adapterId),
        ...team(c.adapterId),
      });
    }
    const configs = this.db.central.listProviderConfigs();
    const currentConfig = configs.find(
      c => c.adapterId === ctx.adapterId || c.id === ctx.adapterId
    );
    if (currentConfig) {
      const models = this.db.central
        .listProviderModels(currentConfig.id)
        .filter(m => m.available && m.id !== ctx.modelId && m.capabilities.text !== false)
        .slice(0, 12);
      for (const m of models) {
        options.push({
          kind: 'switch_model',
          adapterId: ctx.adapterId,
          modelId: m.id,
          label: `${currentConfig.name} · ${m.name}`,
          healthy: healthOf.get(ctx.adapterId) ?? true,
          ...this.quotaField(ctx.adapterId, m.id),
          ...account(ctx.adapterId),
          ...team(ctx.adapterId),
        });
      }
    }
    for (const cfg of configs) {
      if (!cfg.enabled || cfg.adapterId === ctx.adapterId || cfg.providerKind === 'mock') continue;
      if (!infos.some(i => i.id === cfg.adapterId)) continue;
      options.push({
        kind: 'switch_provider',
        adapterId: cfg.adapterId,
        ...(cfg.defaultModel ? { modelId: cfg.defaultModel } : {}),
        label: cfg.name,
        healthy: healthOf.get(cfg.adapterId) ?? false,
        ...this.quotaField(cfg.adapterId, cfg.defaultModel || undefined),
        ...account(cfg.adapterId),
        ...team(cfg.adapterId),
      });
    }

    const executions = this.db.listExecutions(task.id, 50);
    const failuresOnCurrent =
      executions.filter(e => e.agentId === ctx.adapterId && e.status === 'failed').length + 1;
    const policy = this.policyFor(task.channelId);
    const decision = decideFailover({
      diagnosis,
      failuresOnCurrent,
      failoversSoFar:
        typeof task.metadata.ceoFailovers === 'number' ? task.metadata.ceoFailovers : 0,
      maxFailovers: MAX_CEO_FAILOVERS,
      stepTimeoutMs: ctx.stepTimeoutMs,
      maxStepTimeoutMs: policy.maxTaskWallClockMs,
      ...(currentQuota ? { currentQuota } : {}),
      ...(this.accountKeyOf(ctx.adapterId)
        ? { currentAccount: this.accountKeyOf(ctx.adapterId) }
        : {}),
      options,
      now,
    });
    this.recordProviderOutage(task, ctx, diagnosis.kind, diagnosis.summary, decision);
    return decision;
  }

  // ------------------------------------------------- model routing (CEO picks the model)

  /**
   * Before a step runs, the CEO picks its model from how demanding the step is and the user's
   * quotas. An agent set to "auto" always gets the CEO's choice; an agent with a fixed model keeps
   * it unless that model lacks quota for the step. Returns null to keep the agent's own model.
   */
  routeExecution(
    task: Task,
    profile: OrganizationalAgentProfile,
    stepTimeoutMs: number
  ): ExecutionRoute | null {
    const auto = profile.modelId === AUTO_MODEL;
    const adapterId = task.assignee ?? profile.providerAdapterId;
    const infos = this.registry.listPublicInfo();
    const healthOf = new Map(infos.map(i => [i.id, i.healthy]));
    const configs = this.db.central.listProviderConfigs();
    const currentCfg = configs.find(c => c.adapterId === adapterId || c.id === adapterId);
    const defaultModel = currentCfg?.defaultModel ? currentCfg.defaultModel : undefined;
    const currentModel = auto ? defaultModel : profile.modelId;
    const option = (cfgAdapter: string, cfgName: string, modelId?: string, modelName?: string) =>
      ({
        adapterId: cfgAdapter,
        ...(modelId ? { modelId } : {}),
        label: modelName ? `${cfgName} · ${modelName}` : cfgName,
        tier: modelTier(modelId),
        healthy: healthOf.get(cfgAdapter) ?? false,
        ...this.quotaField(cfgAdapter, modelId),
      }) satisfies RouteOption;
    const current = option(adapterId, currentCfg?.name ?? adapterId, currentModel, currentModel);
    const options: RouteOption[] = [];
    // A fixed agent stays on its account unless it has no quota there; "auto" looks everywhere.
    for (const cfg of configs) {
      if (!cfg.enabled || cfg.providerKind === 'mock') continue;
      if (!infos.some(i => i.id === cfg.adapterId)) continue;
      const models = this.db.central
        .listProviderModels(cfg.id)
        .filter(m => m.available && m.capabilities.text !== false)
        .slice(0, 24);
      if (models.length === 0)
        options.push(option(cfg.adapterId, cfg.name, cfg.defaultModel || undefined));
      for (const m of models) options.push(option(cfg.adapterId, cfg.name, m.id, m.name));
    }
    const role = profile.roleId ? this.db.org.getRole(profile.roleId) : null;
    const decision = decideRoute({
      step: {
        title: task.title,
        ...(typeof task.metadata.stepType === 'string' ? { stepType: task.metadata.stepType } : {}),
        ...(role ? { roleName: role.name } : {}),
        stepTimeoutMs,
      },
      auto,
      current,
      options,
    });
    if (!decision.changed && !auto) return null;
    const target = decision.target;
    this.appendMessage(
      task,
      task.supervisorProfileId ?? 'ceo',
      `Modelo para "${task.title}": ${target.label}. ${decision.reason}`
    );
    this.options.logger?.info({
      action: 'ceo_model_route',
      payload: { taskId: task.id, target: target.label, changed: decision.changed, auto },
    });
    return {
      adapterId: target.adapterId,
      modelId: target.modelId ?? null,
      reason: decision.reason,
    };
  }

  private recordProviderOutage(
    task: Task,
    ctx: ProviderOutageContext,
    kind: OutageKind,
    summary: string,
    decision: CeoFailoverDecision
  ): void {
    const ceo = task.supervisorProfileId ?? 'ceo';
    const actionLabel: Record<CeoFailoverDecision['action'], string> = {
      continue_same: 'continuar com o mesmo agente, com mais prazo',
      retry_same: 'tentar de novo com o mesmo agente',
      wait_quota: 'esperar a cota voltar',
      switch_model: 'trocar de modelo',
      switch_agent: 'passar a tarefa para outro agente',
      switch_provider: 'trocar de provedor',
      escalate: 'pedir a decisão do Master',
    };
    const failureClass: FailureClass =
      kind === 'quota_exhausted' ? 'budget' : kind === 'provider_down' ? 'tool' : 'communication';
    const evidence: EvidenceItem[] = [];
    this.supersedePrevious(task.id);
    const { incident } = this.db.operations.upsertIncident({
      dedupeKey: `outage:${task.id}:${ctx.startedAt}`,
      scopeId: task.channelId ?? MAIN_ORGANIZATION_SCOPE,
      channelId: task.channelId,
      projectId: task.projectId,
      workflowRunId: task.workflowRunId,
      taskId: task.id,
      agentProfileId: ctx.profileId,
      kind: 'provider_outage',
      failureClass,
      severity: decision.action === 'escalate' ? 'high' : 'medium',
      status: decision.action === 'escalate' ? 'escalated' : 'recovering',
      diagnosis: summary,
      evidence,
    });
    const recovery: RecoveryDecision = {
      action:
        decision.action === 'escalate'
          ? 'escalate'
          : decision.action === 'switch_provider' ||
              decision.action === 'switch_model' ||
              (decision.action === 'switch_agent' &&
                (kind === 'provider_down' || kind === 'quota_exhausted'))
            ? 'switch_tool'
            : decision.action === 'switch_agent'
              ? 'reassign'
              : 'retry_corrected',
      reason: `CEO: ${decision.reason}`,
      ...(decision.target?.profileId ? { targetProfileId: decision.target.profileId } : {}),
      requiresApproval: false,
      fingerprint: `outage:${task.id}:${ctx.startedAt}`,
      alternativesConsidered: decision.considered,
    };
    this.db.operations.updateIncident(incident.id, {
      decision: recovery,
      status: decision.action === 'escalate' ? 'escalated' : 'recovering',
    });
    const current = this.db.getTask(task.id) ?? task;
    this.db.updateTask(task.id, {
      metadata: {
        ...current.metadata,
        ceoFailover: {
          incidentId: incident.id,
          cause: kind,
          summary,
          action: decision.action,
          reason: decision.reason,
          target: decision.target?.label,
          considered: decision.considered,
          at: this.now(),
        },
      },
    });
    const notice = `Queda na execução de "${task.title}" (${this.providerName(ctx.adapterId)}). Causa: ${summary}`;
    this.appendMessage(
      task,
      ceo,
      `${notice} Cotas e alternativas analisadas; decisão: ${actionLabel[decision.action]}.`
    );
    this.appendMessage(
      task,
      'master',
      `CEO decidiu ${actionLabel[decision.action]}. ${decision.reason}${decision.considered.length > 0 ? ` Descartado: ${decision.considered.join('; ')}.` : ''}`
    );
    this.options.logger?.info({
      action: 'ceo_provider_failover',
      payload: {
        taskId: task.id,
        cause: kind,
        decision: decision.action,
        target: decision.target?.label,
      },
    });
    const fresh = this.db.operations.getIncident(incident.id);
    if (fresh) this.options.onIncident?.(fresh);
  }

  private providerName(adapterId: string): string {
    return (
      this.db.central.listProviderConfigs().find(c => c.adapterId === adapterId)?.name ?? adapterId
    );
  }

  private quotaField(adapterId: string, modelId?: string): { quota?: QuotaReading } {
    const quota = this.quotaOf(adapterId, modelId);
    return quota ? { quota } : {};
  }

  /**
   * The user's quota for an adapter and model, from the provider's own last reading (Cotas e
   * Planos). Unknown (undefined) when the provider does not report it or the reading is old.
   */
  /** Billing account behind an adapter: the key its quota snapshots are stored under. */
  private accountKeyOf(adapterId: string): string | undefined {
    const cfg = this.db.central
      .listProviderConfigs()
      .find(c => c.adapterId === adapterId || c.id === adapterId);
    if (!cfg) return undefined;
    const home =
      cfg.providerKind === 'codex' && typeof cfg.settings.codexHome === 'string'
        ? cfg.settings.codexHome.trim()
        : '';
    return home ? codexHomeAccountKey(home) : `${cfg.providerKind}:default`;
  }

  /** Adapters that already run agents of the task's team (its department, else its channel). */
  private teamAdapters(task: Task): Set<string> {
    const self = task.assigneeProfileId
      ? this.db.org.getAgentProfile(task.assigneeProfileId)
      : undefined;
    const dept = self?.departmentId;
    const profiles = this.db.org
      .listAgentProfiles()
      .filter(p =>
        dept ? p.departmentId === dept : task.channelId ? p.channelId === task.channelId : false
      );
    // Both ids: options carry the adapter id, which for an account-backed agent is its config id.
    return new Set(
      profiles
        .flatMap(p => [p.providerAdapterId, p.providerConfigId])
        .filter((x): x is string => typeof x === 'string' && x !== '')
    );
  }

  private quotaOf(adapterId: string, modelId?: string): QuotaReading | undefined {
    const key = this.accountKeyOf(adapterId);
    if (!key) return undefined;
    const snap = this.db.quotas.listSnapshots().find(s => s.accountKey === key)?.snapshot;
    if (!snap || snap.status === 'error' || snap.status === 'unavailable') return undefined;
    const updated = snap.lastUpdatedAt ? Date.parse(snap.lastUpdatedAt) : NaN;
    if (!Number.isFinite(updated) || this.now() - updated > QUOTA_MAX_AGE_MS) return undefined;
    return quotaForModel(snap.limits, modelId);
  }

  private preflight(task: Task): PreflightDecision {
    const policy = this.policyFor(task.channelId);
    ensureContract(this.db, task, policy);
    if (policy.maxModelCallsPerDay !== null) {
      const used = this.db.operations.countExecutionsSince(
        startOfLocalDay(this.now()),
        task.channelId ?? null
      );
      if (used >= policy.maxModelCallsPerDay) {
        return {
          allowed: false,
          failureClass: 'budget',
          reason: `Orçamento operacional atingido: ${used}/${policy.maxModelCallsPerDay} execuções de modelo hoje em ${task.channelId ? `canal ${task.channelId}` : 'escopo global'}.`,
        };
      }
    }
    const firstStart = task.startedAt ?? (task.metadata.firstStartedAt as number | undefined);
    if (firstStart && this.now() - firstStart > policy.maxTaskWallClockMs) {
      return {
        allowed: false,
        failureClass: 'budget',
        reason: `Tempo máximo da tarefa excedido (${Math.round(policy.maxTaskWallClockMs / 60_000)} min).`,
      };
    }
    return { allowed: true };
  }

  /** Folder contract paths are relative to, plus the roots the validator may read. */
  private workspaceOf(task: Task, engineRoots?: string[]): { baseDir?: string; roots: string[] } {
    const project = task.projectId ? this.db.org.getProject(task.projectId) : null;
    if (task.channelId) {
      const channel = this.db.channels.getChannel(task.channelId);
      if (!channel) return { roots: [] };
      const base =
        project?.workspaceRoot && isPathInside(channel.workspaceRoot, project.workspaceRoot)
          ? project.workspaceRoot
          : channel.workspaceRoot;
      return { baseDir: base, roots: engineRoots?.length ? engineRoots : [channel.workspaceRoot] };
    }
    const roots = engineRoots?.length ? engineRoots : this.options.allowedRoots;
    const candidates = [
      project?.workspaceRoot,
      typeof task.metadata.workingDirectory === 'string'
        ? task.metadata.workingDirectory
        : undefined,
      roots[0],
    ];
    const base = candidates.find(
      (c): c is string => typeof c === 'string' && roots.some(r => isPathInside(r, c))
    );
    return { baseDir: base, roots };
  }

  private upstreamFieldsFor(task: Task): Map<string, Record<string, Record<string, string>>> {
    const out = new Map<string, Record<string, Record<string, string>>>();
    if (!task.workflowRunId) return out;
    for (const other of this.db.listTasks()) {
      if (other.workflowRunId !== task.workflowRunId || other.id === task.id) continue;
      if (!other.workflowStepKey) continue;
      const passed = this.db.operations
        .listValidations(other.id, 10)
        .find(v => v.status === 'passed');
      if (passed) out.set(other.workflowStepKey, passed.extractedFields);
    }
    return out;
  }

  private validateDelivery(
    task: Task,
    ctx: { output: string; executionId: string; allowedRoots: string[] }
  ): ContractValidationResult | null {
    const policy = this.policyFor(task.channelId);
    const contract = ensureContract(this.db, task, policy);
    if (!contractHasRules(contract)) return null;
    const ws = this.workspaceOf(task, ctx.allowedRoots);
    const result = validateContract({
      contract,
      baseDir: ws.baseDir,
      allowedRoots: ws.roots,
      outputText: ctx.output,
      upstreamFields: this.upstreamFieldsFor(task),
      executionId: ctx.executionId,
      pathValidator: this.pathValidator,
      additionalProtectedPaths: this.options.additionalProtectedPaths,
    });
    this.db.operations.appendValidation(result);
    recordContractAttempt(
      this.db,
      { ...task, status: result.status === 'passed' ? 'completed' : 'failed' },
      policy,
      {
        executionId: ctx.executionId,
        agentProfileId: task.assigneeProfileId,
        adapterId: task.assignee,
        outcome: result.status === 'passed' ? 'passed' : 'failed',
        failureClass: result.failureClass,
        fingerprint:
          typeof task.metadata.recoveryFingerprint === 'string'
            ? task.metadata.recoveryFingerprint
            : undefined,
        notes:
          result.status === 'passed'
            ? 'Validação independente aprovada'
            : result.issues.join(' | '),
      },
      `Validação independente: ${result.status}`
    );
    this.writeEvidenceFile(task, ws.baseDir, result);
    // Per-delivery performance record (the unit an agent is judged on).
    this.recordAgentOutcome(
      task,
      result.status === 'passed' ? 'success' : 'failure',
      result.status === 'passed' ? undefined : (result.failureClass ?? 'content')
    );
    return result;
  }

  private writeEvidenceFile(
    task: Task,
    baseDir: string | undefined,
    result: ContractValidationResult
  ): void {
    if (this.options.writeEvidenceFiles === false || !baseDir || !existsSync(baseDir)) return;
    try {
      const dir = join(baseDir, 'evidence', task.workflowStepKey ?? task.id);
      const check = this.pathValidator.validatePath(dir, {
        allowedRoots: [baseDir],
        additionalProtectedPaths: this.options.additionalProtectedPaths,
        allowNonExistent: true,
      });
      if (!check.safe) return;
      mkdirSync(dir, { recursive: true });
      // Timestamped name: evidence is never overwritten.
      const file = join(dir, `validacao-v${result.contractVersion}-${result.checkedAt}.json`);
      writeFileSync(file, JSON.stringify(result, null, 2), { flag: 'wx' });
    } catch (err) {
      this.logger?.warn({
        action: 'operations_evidence_write_failed',
        payload: { taskId: task.id, error: String(err) },
      });
    }
  }

  /** Evidence the orchestrator itself reads from upstream files for a reviewer. */
  collectReviewEvidence(task: Task): string | null {
    const blocks: string[] = [];
    for (const depId of task.dependencies) {
      const dep = this.db.getTask(depId);
      if (!dep || (dep.channelId ?? null) !== (task.channelId ?? null)) continue;
      const policy = this.policyFor(dep.channelId);
      const contract =
        this.db.operations.getLatestContract(dep.id) ?? ensureContract(this.db, dep, policy);
      const ws = this.workspaceOf(dep);
      const title = `Etapa "${dep.workflowStepKey ?? dep.title}" (executor: ${dep.assigneeProfileId ?? dep.assignee ?? 'agente'})`;
      if (contractHasRules(contract)) {
        const fresh = validateContract({
          contract,
          baseDir: ws.baseDir,
          allowedRoots: ws.roots,
          outputText: dep.result?.output ?? '',
          upstreamFields: this.upstreamFieldsFor(dep),
          pathValidator: this.pathValidator,
          additionalProtectedPaths: this.options.additionalProtectedPaths,
        });
        blocks.push(formatEvidence(fresh, title));
        continue;
      }
      const files = dep.result?.files ?? [];
      if (files.length === 0) continue;
      const lines = [`${title} — arquivos declarados e verificados pelo orquestrador:`];
      for (const f of files.slice(0, 8)) {
        const rel = ws.baseDir && isPathInside(ws.baseDir, f) ? f.slice(ws.baseDir.length + 1) : f;
        const read = readContractFile(rel, ws.baseDir, ws.roots, this.pathValidator);
        lines.push(
          `- [${read.status}] ${rel}: ${read.detail}${read.sha256 ? ` (sha256 ${read.sha256.slice(0, 16)})` : ''}`
        );
        if (read.content) {
          const excerpt = read.content.slice(0, 1200);
          lines.push(`  Trecho lido do arquivo:\n  ${excerpt.split('\n').join('\n  ')}`);
        }
      }
      blocks.push(lines.join('\n'));
    }
    if (blocks.length === 0) return null;
    return [
      'EVIDÊNCIAS COLETADAS PELO ORQUESTRADOR DIRETAMENTE DOS ARQUIVOS (abertos e lidos agora; não dependem da resposta do executor):',
      ...blocks,
      'Use estas evidências na sua avaliação. Não peça ao Master para conferir arquivos: o conteúdo acima foi lido do disco.',
    ].join('\n\n');
  }

  private guardReviewDecision(
    task: Task,
    evaluation: StructuredReviewEvaluation
  ): ReviewGuardResult | null {
    const producers = task.dependencies
      .map(id => this.db.getTask(id))
      .filter((t): t is Task => Boolean(t));
    if (producers.length === 0) return null;
    const latest = new Map(
      producers.map(p => [p.id, this.db.operations.listValidations(p.id, 1)[0] ?? null])
    );
    const failing = producers.filter(p => latest.get(p.id)?.status === 'failed');
    const allValidated =
      producers.length > 0 && producers.every(p => latest.get(p.id)?.status === 'passed');
    const selfReview = producers.some(
      p => Boolean(task.assigneeProfileId) && p.assigneeProfileId === task.assigneeProfileId
    );
    const reruns =
      typeof task.metadata.evidenceReruns === 'number' ? task.metadata.evidenceReruns : 0;

    if (evaluation.decision === 'approved') {
      if (failing.length > 0) {
        const target = failing[0]!;
        const issues = latest.get(target.id)?.issues ?? [];
        return {
          evaluation: {
            decision: 'revision_requested',
            summary: `Aprovação anulada: a validação independente de "${target.workflowStepKey ?? target.title}" reprovou a entrega.`,
            issues: issues.map(i => ({
              severity: 'high' as const,
              description: i,
              requiredChange: 'Corrigir conforme o contrato da tarefa.',
            })),
            nextAssignee: target.workflowStepKey ?? target.assigneeProfileId,
            attempt: evaluation.attempt,
          },
          note: 'O revisor aprovou uma entrega que o validador determinístico reprovou; decisão substituída.',
        };
      }
      if (selfReview && !allValidated) {
        return {
          evaluation: {
            decision: 'escalated',
            summary:
              'Revisão não independente: o revisor é o próprio executor e não há validação determinística aprovada.',
            issues: [
              {
                severity: 'high',
                description: 'Executor tentou aprovar a própria entrega.',
                requiredChange: 'Atribuir a revisão a um agente independente.',
              },
            ],
            attempt: evaluation.attempt,
          },
          note: 'Autoaprovação bloqueada (o executor nunca aprova a própria entrega).',
        };
      }
      if (selfReview) {
        return {
          evaluation: {
            ...evaluation,
            summary: `${evaluation.summary} (aprovação sustentada pelo validador determinístico; revisor não independente)`,
          },
          note: 'Revisor não independente: aprovação aceita somente porque o validador determinístico aprovou o contrato.',
        };
      }
      return null;
    }

    const reviewText = [
      evaluation.summary,
      evaluation.justification ?? '',
      ...evaluation.issues.map(i => `${i.description} ${i.requiredChange}`),
    ].join(' ');
    // Up to two format retries, each telling the agent exactly what was wrong.
    if (reruns < 2 && evaluation.decision === 'escalated' && isReviewFormatFailure(reviewText)) {
      const reason = /decisão estruturada válida: (.+?)\.?$/.exec(
        evaluation.issues[0]?.description ?? ''
      )?.[1];
      return {
        evaluation,
        rerunReview: {
          feedback: [
            `Sua resposta anterior não pôde ser lida como decisão${reason ? ` (${reason})` : ''}. Sua avaliação continua valendo: devolva a MESMA decisão no formato abaixo.`,
            'Opção 1, JSON (omita campos sem valor, nunca null): {"decision":"approved|revision_requested|rejected|escalated","summary":"...","issues":[{"severity":"low|medium|high|critical","description":"...","requiredChange":"..."}]}',
            `Opção 2, texto, uma linha por campo:\n${REVIEW_TEXT_TEMPLATE}`,
            'As evidências lidas dos arquivos estão anexadas.',
          ].join('\n'),
        },
        note: `Revisão sem decisão legível${reason ? ` (${reason})` : ''}: o orquestrador mostrou o erro ao revisor e repetiu a revisão (${reruns + 1}/2) em vez de escalar ao Master.`,
      };
    }
    if (reruns >= 1) return null;
    if (allValidated && isEvidenceComplaint(reviewText)) {
      return {
        evaluation,
        rerunReview: {
          feedback:
            'Você apontou falta de evidências. O orquestrador abriu os arquivos e anexou o conteúdo, os campos extraídos e o SHA-256 lidos do disco. Reavalie com base nessas evidências e responda SOMENTE com o JSON de decisão.',
        },
        note: 'O revisor alegou falta de evidência; o orquestrador obteve as evidências diretamente dos arquivos e repetiu a revisão.',
      };
    }
    return null;
  }

  // ==========================================================================
  // Events and periodic supervision
  // ==========================================================================

  handleEvent(ev: OrchestrationEvent): void {
    if (
      ev.type !== 'execution_failed' &&
      ev.type !== 'task_reviewed' &&
      ev.type !== 'execution_completed'
    ) {
      return;
    }
    const task = this.db.getTask(ev.taskId);
    if (!task) return;
    try {
      if (task.status === 'completed') {
        this.onTaskCompleted(task, true);
      } else {
        this.inspectProblem(task);
      }
    } catch (err) {
      this.logger?.error({
        action: 'operations_event_failed',
        payload: { taskId: task.id, type: ev.type, error: String(err) },
      });
    }
  }

  /** One deterministic supervision pass over persisted state. */
  async tick(): Promise<{ incidents: number }> {
    if (this.ticking) return { incidents: 0 };
    this.ticking = true;
    const before = this.db.operations.listIncidents({ limit: 5000 }).length;
    try {
      const tasks = this.db.listTasks();
      const byId = new Map(tasks.map(t => [t.id, t]));
      const recoveringTasks = new Set(
        this.db.operations
          .listIncidents({ status: ['recovering'], limit: 5000 })
          .map(i => i.taskId)
          .filter((id): id is string => Boolean(id))
      );
      for (const task of tasks) {
        if (this.isHistory(task)) continue;
        try {
          if (task.status === 'completed') {
            if (
              recoveringTasks.has(task.id) ||
              task.metadata.agentOutcomeRecordedFor !== task.completedAt
            ) {
              this.onTaskCompleted(task, false);
            }
            continue;
          }
          if (task.status === 'failed' || task.status === 'rejected') {
            this.inspectProblem(task);
            continue;
          }
          if (task.status === 'waiting_approval') {
            this.inspectProblem(task);
            continue;
          }
          if (task.status === 'running') {
            await this.inspectRunning(task);
            continue;
          }
          if (task.status === 'pending' || task.status === 'assigned') {
            this.inspectPending(task, byId);
          }
        } catch (err) {
          this.logger?.error({
            action: 'operations_tick_task_failed',
            payload: { taskId: task.id, error: String(err) },
          });
        }
      }
      this.detectDuplicateExecutions();
      this.detectRepeatedAgentFailures();
      this.detectOverwrittenDeliverables(tasks);
    } finally {
      this.ticking = false;
      this.stats.ticks += 1;
      this.stats.lastTickAt = this.now();
      this.db.operations.setState('supervisor.stats', this.stats);
    }
    const after = this.db.operations.listIncidents({ limit: 5000 }).length;
    return { incidents: after - before };
  }

  /** After a restart: resume crash-interrupted runs from their checkpoint (level >= 2). */
  recoverAfterRestart(): number {
    let resumed = 0;
    const runs = new Map<string, Task[]>();
    for (const task of this.db.listTasks()) {
      if (task.status !== 'failed' || task.metadata.recoveredFromCrash !== true) continue;
      const recoveredAt =
        typeof task.metadata.recoveredAt === 'number' ? task.metadata.recoveredAt : task.updatedAt;
      if (recoveredAt < this.activatedAt) continue;
      const key = task.workflowRunId ?? `task:${task.id}`;
      runs.set(key, [...(runs.get(key) ?? []), task]);
    }
    for (const [key, tasks] of runs) {
      const first = tasks[0]!;
      const policy = this.policyFor(first.channelId);
      const { incident, created } = this.db.operations.upsertIncident({
        dedupeKey: `crash:${key}:${typeof first.metadata.recoveredAt === 'string' ? first.metadata.recoveredAt : first.updatedAt}`,
        scopeId: first.channelId ?? MAIN_ORGANIZATION_SCOPE,
        channelId: first.channelId,
        projectId: first.projectId,
        workflowRunId: first.workflowRunId,
        taskId: first.id,
        kind: 'crash_recovery',
        failureClass: 'execution',
        severity: 'medium',
        status: 'open',
        diagnosis: `${tasks.length} tarefa(s) interrompida(s) por reinicialização da aplicação.`,
        evidence: tasks.map(t => ({
          kind: 'evidence' as const,
          target: t.id,
          status: 'invalid' as const,
          detail: `${t.title}: ${t.result?.error ?? 'interrompida'}`,
        })),
      });
      if (!created) continue;
      const decision: RecoveryDecision = {
        action: 'restore_checkpoint',
        reason: 'Retomar do último estado persistido; etapas concluídas não são repetidas.',
        requiresApproval: policy.autonomyLevel <= 1,
        fingerprint: `restore:${key}`,
        alternativesConsidered: [],
      };
      if (decision.requiresApproval) {
        this.finishIncident(incident, 'proposed', decision);
        continue;
      }
      if (first.workflowRunId) {
        this.engine.resumeInterruptedWorkflow(first.workflowRunId);
      } else {
        for (const t of tasks) this.reopenTask(t, undefined, { incidentId: incident.id });
      }
      this.finishIncident(incident, 'recovering', decision);
      this.stats.recoveriesStarted += 1;
      resumed += tasks.length;
    }
    this.kickQueue();
    return resumed;
  }

  // ==========================================================================
  // Detection
  // ==========================================================================

  private inspectProblem(task: Task): void {
    if (task.status === 'cancelled' || task.metadata.skippedByCondition === true) return;
    const isWaiting = task.status === 'waiting_approval';
    if (isWaiting) {
      const escalatedByUs = task.metadata.operationsEscalation as
        { incidentId?: string } | undefined;
      const proposal = task.metadata.operationsProposal as { incidentId?: string } | undefined;
      if (escalatedByUs?.incidentId ?? proposal?.incidentId) return;
      const escalated =
        task.reviewStatus === 'escalated' ||
        task.result?.qaDecision === 'inconclusive' ||
        Boolean(task.metadata.operationsBlock);
      if (!escalated) return;
    }
    if (task.status === 'failed' && task.metadata.recoveredFromCrash === true) {
      // handled by recoverAfterRestart
      return;
    }

    const executions = this.db.listExecutions(task.id, 50);
    const block = task.metadata.operationsBlock as { at?: number } | undefined;
    const dedupeKey = `task:${task.id}:${task.status}:${task.reviewStatus ?? '-'}:e${executions.length}:b${block?.at ?? 0}`;
    if (this.db.operations.getIncidentByKey(dedupeKey)) return;

    const latestValidation = this.db.operations.listValidations(task.id, 1)[0] ?? null;
    const latestReview = this.db.org.listReviewDecisions({ taskId: task.id, limit: 1 })[0] ?? null;
    const diagnosis = classifyFailure({ task, executions, latestValidation, latestReview });

    // A reviewer that deliberately escalated (valid JSON, not a format/evidence/limit problem)
    // made a decision for the Master: respect it instead of "recovering" it.
    const explicitEscalation =
      isWaiting &&
      latestReview?.decision === 'escalated' &&
      !/limite de revis|inconclusiv|indispon|sem decisão|falha ao obter|bloquead|não independente|anulada/i.test(
        latestReview.summary
      ) &&
      !isReviewFormatFailure(latestReview.summary) &&
      !isEvidenceComplaint(latestReview.summary);

    // A dependency failure is not this task's fault: wait for the upstream recovery.
    if (diagnosis.failureClass === 'dependency') {
      this.handleDependencyBlocked(task, dedupeKey, diagnosis);
      return;
    }

    this.supersedePrevious(task.id);
    const kind: IncidentKind =
      diagnosis.failureClass === 'budget'
        ? 'budget_exhausted'
        : diagnosis.failureClass === 'permission'
          ? 'permission_denied'
          : isWaiting
            ? 'task_escalated'
            : 'task_failed';
    const evidence = this.evidenceFor(task, latestValidation, diagnosis);
    const { incident, created } = this.db.operations.upsertIncident({
      dedupeKey,
      scopeId: task.channelId ?? MAIN_ORGANIZATION_SCOPE,
      channelId: task.channelId,
      projectId: task.projectId,
      workflowRunId: task.workflowRunId,
      taskId: task.id,
      agentProfileId: task.assigneeProfileId,
      kind,
      failureClass: diagnosis.failureClass,
      severity:
        diagnosis.failureClass === 'permission' || diagnosis.failureClass === 'budget'
          ? 'high'
          : 'medium',
      status: 'open',
      diagnosis: diagnosis.diagnosis,
      evidence,
    });
    if (!created) return;
    if (explicitEscalation) {
      this.escalate(
        task,
        incident,
        {
          action: 'escalate',
          reason: `O revisor escalou ao Master por decisão própria: ${latestReview.summary}`,
          requiresApproval: false,
          fingerprint: `explicit:${task.id}:${executions.length}`,
          alternativesConsidered: [],
        },
        diagnosis
      );
      return;
    }
    this.rememberFailure(task, diagnosis);
    if (!latestValidation || latestValidation.status !== 'failed') {
      // content failures were already counted per delivery by validateDelivery
      this.recordAgentOutcome(task, 'failure', diagnosis.failureClass);
    }
    this.decideAndAct(incident, task, diagnosis);
  }

  private inspectPending(task: Task, byId: ReadonlyMap<string, Task>): void {
    if (this.engine.isTaskActive(task.id)) return;
    // Waiting on purpose (the CEO is waiting for a provider quota): not a stalled task.
    if (typeof task.metadata.notBefore === 'number' && task.metadata.notBefore > this.now()) return;
    const deps = task.dependencies.map(id => byId.get(id));
    if (deps.some(d => !d || d.status !== 'completed')) return;
    const policy = this.policyFor(task.channelId);
    if (this.now() - task.updatedAt < policy.stalePendingMs) return;

    const unavailable = this.unavailabilityOf(task);
    const dedupeKey = `stalled:${task.id}:${task.updatedAt}`;
    const { incident, created } = this.db.operations.upsertIncident({
      dedupeKey,
      scopeId: task.channelId ?? MAIN_ORGANIZATION_SCOPE,
      channelId: task.channelId,
      projectId: task.projectId,
      workflowRunId: task.workflowRunId,
      taskId: task.id,
      agentProfileId: task.assigneeProfileId,
      kind: unavailable ? 'agent_unavailable' : 'stalled_pending',
      failureClass: unavailable ? 'tool' : 'execution',
      severity: 'medium',
      status: 'open',
      diagnosis: unavailable
        ? `Tarefa parada: ${unavailable}`
        : `Tarefa pronta há ${Math.round((this.now() - task.updatedAt) / 1000)} s sem iniciar.`,
      evidence: [],
    });
    if (!created) return;
    if (!unavailable) {
      this.finishIncident(incident, 'resolved', {
        action: 'kick_queue',
        reason: 'Fila reprocessada.',
        requiresApproval: false,
        fingerprint: `kick:${task.id}`,
        alternativesConsidered: [],
      });
      this.kickQueue();
      return;
    }
    this.decideAndAct(incident, task, {
      failureClass: 'tool',
      diagnosis: unavailable,
      issues: [unavailable],
    });
  }

  private async inspectRunning(task: Task): Promise<void> {
    const policy = this.policyFor(task.channelId);
    const active = this.engine.isTaskActive(task.id);
    const timeout =
      typeof task.metadata.stepTimeoutMs === 'number' ? task.metadata.stepTimeoutMs : 120_000;
    if (!active && this.now() - task.updatedAt > timeout * 2) {
      // Marked running in the database but nobody runs it: orphan of a crash/kill.
      this.db.updateTask(task.id, {
        status: 'failed',
        completedAt: this.now(),
        metadata: {
          ...task.metadata,
          recoveredFromCrash: true,
          recoveredAt: this.now(),
        },
        result: {
          success: false,
          error: 'Execução órfã: marcada como em andamento sem processo ativo.',
        },
      });
      this.recoverAfterRestart();
      return;
    }
    if (task.startedAt && this.now() - task.startedAt > policy.maxTaskWallClockMs) {
      const { created } = this.db.operations.upsertIncident({
        dedupeKey: `deadline:${task.id}:${task.startedAt}`,
        scopeId: task.channelId ?? MAIN_ORGANIZATION_SCOPE,
        channelId: task.channelId,
        projectId: task.projectId,
        workflowRunId: task.workflowRunId,
        taskId: task.id,
        agentProfileId: task.assigneeProfileId,
        kind: 'deadline_exceeded',
        failureClass: 'communication',
        severity: 'high',
        status: 'resolved',
        diagnosis: 'Tarefa ultrapassou o tempo máximo; execução cancelada.',
        evidence: [],
      });
      if (created) await this.engine.cancelTask(task.id);
    }
  }

  private handleDependencyBlocked(
    task: Task,
    dedupeKey: string,
    diagnosis: FailureDiagnosis
  ): void {
    const blockedBy = (task.metadata.blockedByDependency as string[] | undefined) ?? [];
    const upstreamRecovering = blockedBy.every(id => {
      const dep = this.db.getTask(id);
      return (
        dep && dep.status !== 'failed' && dep.status !== 'rejected' && dep.status !== 'cancelled'
      );
    });
    const { incident, created } = this.db.operations.upsertIncident({
      dedupeKey,
      scopeId: task.channelId ?? MAIN_ORGANIZATION_SCOPE,
      channelId: task.channelId,
      projectId: task.projectId,
      workflowRunId: task.workflowRunId,
      taskId: task.id,
      kind: 'dependency_blocked',
      failureClass: 'dependency',
      severity: 'low',
      status: 'open',
      diagnosis: diagnosis.diagnosis,
      evidence: [],
    });
    if (!created && !upstreamRecovering) return;
    if (upstreamRecovering) {
      this.reopenTask(task, undefined, { incidentId: incident.id });
      this.finishIncident(incident, 'resolved', {
        action: 'replan',
        reason: 'Dependência recuperada; etapa reaberta.',
        requiresApproval: false,
        fingerprint: `replan:${task.id}`,
        alternativesConsidered: [],
      });
      this.kickQueue();
    }
  }

  private detectDuplicateExecutions(): void {
    const running = this.db.listExecutions(undefined, 500).filter(e => e.status === 'running');
    const byTask = new Map<string, typeof running>();
    for (const e of running) byTask.set(e.taskId, [...(byTask.get(e.taskId) ?? []), e]);
    for (const [taskId, execs] of byTask) {
      if (execs.length < 2) continue;
      const sorted = [...execs].sort((a, b) => b.startedAt - a.startedAt);
      const keep = this.engine.isTaskActive(taskId) ? sorted.slice(1) : sorted.slice(1);
      for (const e of keep) {
        this.db.saveExecution({
          ...e,
          status: 'failed',
          completedAt: this.now(),
          error: 'Execução duplicada encerrada pelo Supervisor.',
        });
      }
      const task = this.db.getTask(taskId);
      this.db.operations.upsertIncident({
        dedupeKey: `duplicate:${taskId}:${sorted.map(e => e.executionId).join(',')}`,
        scopeId: task?.channelId ?? MAIN_ORGANIZATION_SCOPE,
        channelId: task?.channelId,
        projectId: task?.projectId,
        workflowRunId: task?.workflowRunId,
        taskId,
        kind: 'duplicate_execution',
        failureClass: 'execution',
        severity: 'medium',
        status: 'resolved',
        diagnosis: `${execs.length} execuções simultâneas da mesma tarefa; mantida apenas a mais recente.`,
        evidence: [],
      });
    }
  }

  private detectRepeatedAgentFailures(): void {
    const perf = this.db.operations.recall({ kind: 'agent_performance', limit: 500 });
    const byProfile = new Map<string, OperationalMemoryEntry[]>();
    for (const m of perf) {
      const id = m.data.profileId as string | undefined;
      if (id) byProfile.set(id, [...(byProfile.get(id) ?? []), m]);
    }
    for (const [profileId, entries] of byProfile) {
      const recent = entries.slice(0, REPEATED_FAILURE_THRESHOLD);
      if (recent.length < REPEATED_FAILURE_THRESHOLD) continue;
      if (!recent.every(e => e.data.outcome === 'failure')) continue;
      const profile = this.db.org.getAgentProfile(profileId);
      const policy = this.policyFor(profile?.channelId);
      const { incident, created } = this.db.operations.upsertIncident({
        dedupeKey: `agent-failures:${profileId}:${recent[0]!.id}`,
        scopeId: profile?.channelId ?? MAIN_ORGANIZATION_SCOPE,
        channelId: profile?.channelId,
        agentProfileId: profileId,
        kind: 'agent_repeated_failure',
        failureClass: 'execution',
        severity: 'high',
        status: 'open',
        diagnosis: `Agente "${profile?.name ?? profileId}" falhou ${REPEATED_FAILURE_THRESHOLD} vezes seguidas; deixa de ser escolhido como substituto até voltar a entregar.`,
        evidence: recent.map(e => ({
          kind: 'evidence' as const,
          target: String(e.data.taskId ?? ''),
          status: 'invalid' as const,
          detail: `${String(e.data.failureClass ?? 'falha')} em ${String(e.data.stepKey ?? e.data.taskId ?? '')}`,
        })),
      });
      if (!created) continue;
      // Level 4 may propose a structural change; it goes through the Master/governance.
      const note =
        policy.autonomyLevel >= 4
          ? 'Proposta estrutural: substituir o agente no cargo ou revisar seu prompt (requer governança/Master).'
          : 'Registrado na memória operacional; o agente é evitado nas próximas substituições.';
      this.db.operations.updateIncident(incident.id, {
        status: policy.autonomyLevel >= 4 ? 'proposed' : 'resolved',
        resolutionNote: note,
      });
      this.db.operations.remember({
        scopeKind: profile?.channelId ? 'channel' : 'operations',
        scopeId: profile?.channelId ?? MAIN_ORGANIZATION_SCOPE,
        kind: 'recurring_issue',
        key: `agent:${profileId}`,
        data: { profileId, failures: REPEATED_FAILURE_THRESHOLD, note },
      });
    }
  }

  /** An approved deliverable whose file changed afterwards was overwritten silently. */
  private detectOverwrittenDeliverables(tasks: Task[]): void {
    for (const task of tasks) {
      if (task.status !== 'completed' || !task.projectId) continue;
      const project = this.db.org.getProject(task.projectId);
      if (!project || project.status !== 'active') continue;
      const passed = this.db.operations
        .listValidations(task.id, 5)
        .find(v => v.status === 'passed');
      if (!passed) continue;
      const ws = this.workspaceOf(task);
      for (const item of passed.evidence) {
        if (item.kind !== 'file' || !item.sha256 || !ws.baseDir) continue;
        const read = readContractFile(item.target, ws.baseDir, ws.roots, this.pathValidator);
        const current = read.absolutePath ? sha256File(read.absolutePath) : null;
        if (current === item.sha256) continue;
        const { incident, created } = this.db.operations.upsertIncident({
          dedupeKey: `overwrite:${task.id}:${item.target}:${current ?? 'deleted'}`,
          scopeId: task.channelId ?? MAIN_ORGANIZATION_SCOPE,
          channelId: task.channelId,
          projectId: task.projectId,
          workflowRunId: task.workflowRunId,
          taskId: task.id,
          kind: 'deliverable_overwritten',
          failureClass: 'content',
          severity: 'high',
          status: 'escalated',
          diagnosis: `Entrega aprovada "${item.target}" foi ${current ? 'alterada' : 'apagada'} depois da aprovação (sha256 ${item.sha256.slice(0, 12)} → ${current?.slice(0, 12) ?? 'ausente'}).`,
          evidence: [item],
        });
        if (created) this.options.onIncident?.(incident);
      }
    }
  }

  // ==========================================================================
  // Completion and consistency
  // ==========================================================================

  private onTaskCompleted(task: Task, checkConsistency: boolean): void {
    const recovering = this.db.operations
      .listIncidents({ taskId: task.id, status: ['recovering'] })
      .filter(i => i.kind !== 'crash_recovery' || i.taskId === task.id);
    const latestValidation = this.db.operations.listValidations(task.id, 1)[0];
    const contract = this.db.operations.getLatestContract(task.id);
    const validatedOk =
      !contract || !contractHasRules(contract) || latestValidation?.status === 'passed';
    for (const incident of recovering) {
      if (!validatedOk) continue;
      this.db.operations.updateIncident(incident.id, {
        status: 'resolved',
        resolutionNote: latestValidation
          ? `Recuperada e revalidada de forma independente (contrato v${latestValidation.contractVersion}).`
          : 'Recuperada: etapa concluída.',
      });
      this.stats.recoveriesSucceeded += 1;
      if (incident.decision) {
        this.db.operations.remember({
          scopeKind: task.channelId ? 'channel' : 'operations',
          scopeId: task.channelId ?? MAIN_ORGANIZATION_SCOPE,
          kind: 'strategy_success',
          key: this.strategyKey(task, incident.failureClass),
          data: {
            action: incident.decision.action,
            taskId: task.id,
            incidentId: incident.id,
            profileId: task.assigneeProfileId,
          },
        });
        if (incident.decision.action === 'switch_tool') {
          this.db.operations.remember({
            scopeKind: 'shared',
            scopeId: 'tools',
            kind: 'tool_alternative',
            key: `${incident.agentProfileId ?? 'agent'}->${task.assigneeProfileId ?? ''}`,
            data: { from: incident.agentProfileId, to: task.assigneeProfileId, taskId: task.id },
          });
        }
      }
    }
    if (task.metadata.agentOutcomeRecordedFor !== task.completedAt) {
      if (!contract || !contractHasRules(contract)) this.recordAgentOutcome(task, 'success');
      const current = this.db.getTask(task.id);
      if (current) {
        this.db.updateTask(task.id, {
          metadata: { ...current.metadata, agentOutcomeRecordedFor: current.completedAt },
        });
      }
    }
    if (checkConsistency) this.checkRunConsistency(task);
  }

  /** Re-check consistency rules of the run's completed steps against the newly completed one. */
  private checkRunConsistency(completed: Task): void {
    if (!completed.workflowRunId || !completed.workflowStepKey) return;
    const runTasks = this.db.listTasks().filter(t => t.workflowRunId === completed.workflowRunId);
    for (const other of runTasks) {
      if (other.id === completed.id || other.status !== 'completed') continue;
      const contract = this.db.operations.getLatestContract(other.id);
      if (!contract?.consistency.some(r => r.withStepKey === completed.workflowStepKey)) continue;
      const ws = this.workspaceOf(other);
      const result = validateContract({
        contract,
        baseDir: ws.baseDir,
        allowedRoots: ws.roots,
        outputText: other.result?.output ?? '',
        upstreamFields: this.upstreamFieldsFor(other),
        pathValidator: this.pathValidator,
      });
      if (result.status === 'passed') continue;
      this.db.operations.appendValidation(result);
      const diagnosis: FailureDiagnosis = {
        failureClass: 'content',
        diagnosis: `Entregas conflitantes entre "${other.workflowStepKey}" e "${completed.workflowStepKey}".`,
        issues: result.issues,
      };
      const { incident, created } = this.db.operations.upsertIncident({
        dedupeKey: `conflict:${other.id}:${completed.id}:${completed.updatedAt}`,
        scopeId: other.channelId ?? MAIN_ORGANIZATION_SCOPE,
        channelId: other.channelId,
        projectId: other.projectId,
        workflowRunId: other.workflowRunId,
        taskId: other.id,
        agentProfileId: other.assigneeProfileId,
        kind: 'task_failed',
        failureClass: 'content',
        severity: 'high',
        status: 'open',
        diagnosis: diagnosis.diagnosis,
        evidence: result.evidence.filter(e => e.status !== 'ok'),
      });
      if (created) this.decideAndAct(incident, other, diagnosis);
    }
  }

  // ==========================================================================
  // Decision and execution
  // ==========================================================================

  private decideAndAct(
    incident: OperationsIncident,
    task: Task,
    diagnosis: FailureDiagnosis
  ): void {
    const policy = this.policyFor(task.channelId);
    const contract = ensureContract(this.db, task, policy);
    const recoveriesForTask = this.db.operations
      .listIncidents({ taskId: task.id, limit: 200 })
      .filter(
        i =>
          i.id !== incident.id &&
          i.decision &&
          i.decision.action !== 'escalate' &&
          i.decision.action !== 'none' &&
          i.decision.action !== 'kick_queue' &&
          i.decision.action !== 'replan' &&
          (i.status === 'recovering' || i.status === 'resolved' || i.status === 'superseded')
      ).length;
    const recoveriesForRun = task.workflowRunId
      ? this.db.operations.countRecoveriesForRun(task.workflowRunId) +
        this.db.operations
          .listIncidents({ workflowRunId: task.workflowRunId, status: ['superseded'], limit: 500 })
          .filter(i => i.decision && i.decision.action !== 'escalate').length
      : recoveriesForTask;
    const isReviewStage =
      task.metadata.stepType === 'review' || task.metadata.stepType === 'supervisor_approval';

    const decision = planRecovery({
      diagnosis,
      policy,
      isReviewStage,
      currentProfileId: task.assigneeProfileId,
      currentAdapterId: task.assignee,
      attempts: contract.attempts,
      recoveriesForTask,
      recoveriesForRun,
      alternatives: this.alternativesFor(task, isReviewStage),
      discouragedActions: this.discouragedActions(task, diagnosis.failureClass),
      evidenceReruns:
        typeof task.metadata.evidenceReruns === 'number' ? task.metadata.evidenceReruns : 0,
      hasCheckpoint: task.metadata.recoveredFromCrash === true,
    });

    this.db.operations.remember({
      scopeKind: task.channelId ? 'channel' : 'operations',
      scopeId: task.channelId ?? MAIN_ORGANIZATION_SCOPE,
      kind: 'decision',
      key: `task:${task.id}`,
      data: {
        incidentId: incident.id,
        failureClass: diagnosis.failureClass,
        action: decision.action,
        reason: decision.reason,
        requiresApproval: decision.requiresApproval,
      },
    });

    if (decision.action === 'escalate') {
      this.escalate(task, incident, decision, diagnosis);
      return;
    }
    if (decision.requiresApproval) {
      this.propose(task, incident, decision, policy.autonomyLevel);
      return;
    }
    this.execute(task, incident, decision);
  }

  private execute(task: Task, incident: OperationsIncident, decision: RecoveryDecision): void {
    const policy = this.policyFor(task.channelId);
    recordContractAttempt(
      this.db,
      task,
      policy,
      {
        agentProfileId: task.assigneeProfileId,
        adapterId: task.assignee,
        outcome: 'recovering',
        failureClass: incident.failureClass,
        action: decision.action,
        fingerprint: decision.fingerprint,
        notes: decision.reason,
      },
      `Recuperação: ${decision.action}`
    );

    switch (decision.action) {
      case 'retry_corrected':
      case 'rerun_review_with_evidence':
        this.reopenTask(task, decision.correctedInstructions, {
          incidentId: incident.id,
          fingerprint: decision.fingerprint,
        });
        break;
      case 'reassign':
      case 'switch_tool': {
        if (!decision.targetProfileId) {
          this.escalate(task, incident, decision, {
            failureClass: incident.failureClass ?? 'planning',
            diagnosis: 'Sem agente alternativo.',
            issues: [],
          });
          return;
        }
        this.reopenTask(task, decision.correctedInstructions, {
          incidentId: incident.id,
          fingerprint: decision.fingerprint,
          freshAgent: true,
        });
        this.engine.reassignTaskProfile(task.id, decision.targetProfileId);
        break;
      }
      case 'replan':
      case 'restore_checkpoint':
        if (decision.action === 'restore_checkpoint' && task.workflowRunId) {
          this.engine.resumeInterruptedWorkflow(task.workflowRunId);
        } else {
          this.reopenTask(task, decision.correctedInstructions, { incidentId: incident.id });
        }
        break;
      case 'kick_queue':
      case 'none':
        break;
      default:
        break;
    }
    this.stats.recoveriesStarted += 1;
    this.finishIncident(incident, 'recovering', decision);
    this.appendMessage(task, 'supervisor', `Supervisor: ${decision.action} — ${decision.reason}`);
    this.kickQueue();
  }

  private escalate(
    task: Task,
    incident: OperationsIncident,
    decision: RecoveryDecision,
    diagnosis: FailureDiagnosis
  ): void {
    const current = this.db.getTask(task.id) ?? task;
    this.db.updateTask(task.id, {
      status: 'waiting_approval',
      reviewStatus: 'escalated',
      completedAt: undefined,
      metadata: {
        ...current.metadata,
        operationsEscalation: {
          incidentId: incident.id,
          failureClass: diagnosis.failureClass,
          reason: decision.reason,
          at: this.now(),
        },
      },
    });
    this.reactivateProject(task);
    this.finishIncident(incident, 'escalated', decision);
    this.appendMessage(
      task,
      'master',
      `Escalado ao Master (${diagnosis.failureClass}): ${decision.reason}`
    );
  }

  private propose(
    task: Task,
    incident: OperationsIncident,
    decision: RecoveryDecision,
    level: number
  ): void {
    const current = this.db.getTask(task.id) ?? task;
    this.db.updateTask(task.id, {
      status: 'waiting_approval',
      reviewStatus: 'escalated',
      completedAt: undefined,
      metadata: {
        ...current.metadata,
        operationsProposal: { incidentId: incident.id, action: decision.action, at: this.now() },
      },
    });
    this.finishIncident(incident, level <= 1 ? 'proposed' : 'awaiting_approval', decision);
    this.appendMessage(
      task,
      'master',
      `Proposta de recuperação (nível ${level}) aguardando o Master: ${decision.action} — ${decision.reason}`
    );
  }

  /** Master approves a proposed recovery: it is executed exactly as decided. */
  approveIncident(incidentId: string): OperationsIncident | null {
    const incident = this.db.operations.getIncident(incidentId);
    if (!incident?.decision || !incident.taskId) return null;
    if (incident.status !== 'awaiting_approval' && incident.status !== 'proposed') return incident;
    const task = this.db.getTask(incident.taskId);
    if (!task) return null;
    this.db.operations.remember({
      scopeKind: task.channelId ? 'channel' : 'operations',
      scopeId: task.channelId ?? MAIN_ORGANIZATION_SCOPE,
      kind: 'approved_change',
      key: `incident:${incident.id}`,
      data: { action: incident.decision.action, approvedBy: 'master', taskId: task.id },
    });
    const metadata = { ...task.metadata, operationsProposal: undefined };
    const cleaned = this.db.updateTask(task.id, { metadata }) ?? task;
    this.execute(cleaned, incident, { ...incident.decision, requiresApproval: false });
    return this.db.operations.getIncident(incidentId);
  }

  private finishIncident(
    incident: OperationsIncident,
    status: OperationsIncident['status'],
    decision: RecoveryDecision
  ): void {
    const updated = this.db.operations.updateIncident(incident.id, { status, decision });
    this.db.appendAuditLog({
      component: 'operations-supervisor',
      action: `incident_${status}`,
      ...(incident.channelId ? { channelId: incident.channelId } : {}),
      payload: {
        incidentId: incident.id,
        taskId: incident.taskId,
        kind: incident.kind,
        failureClass: incident.failureClass,
        action: decision.action,
        reason: decision.reason,
      },
    });
    if (updated) this.options.onIncident?.(updated);
  }

  /** A newer failure of the same task means the previous recovery did not work. */
  private supersedePrevious(taskId: string): void {
    for (const prev of this.db.operations.listIncidents({ taskId, status: ['recovering'] })) {
      this.db.operations.updateIncident(prev.id, {
        status: 'superseded',
        resolutionNote: 'A tarefa falhou novamente após a recuperação.',
      });
      const task = this.db.getTask(taskId);
      if (prev.decision && task) {
        this.db.operations.remember({
          scopeKind: task.channelId ? 'channel' : 'operations',
          scopeId: task.channelId ?? MAIN_ORGANIZATION_SCOPE,
          kind: 'strategy_failure',
          key: this.strategyKey(task, prev.failureClass),
          data: { action: prev.decision.action, taskId, incidentId: prev.id },
        });
      }
    }
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  private reopenTask(
    task: Task,
    feedback: string | undefined,
    opts: { incidentId?: string; fingerprint?: string; freshAgent?: boolean }
  ): void {
    const current = this.db.getTask(task.id) ?? task;
    const recoveries =
      typeof current.metadata.supervisorRecoveries === 'number'
        ? current.metadata.supervisorRecoveries
        : 0;
    this.db.updateTask(task.id, {
      status: 'pending',
      reviewStatus: feedback ? 'revision_requested' : 'pending_review',
      completedAt: undefined,
      result: undefined,
      metadata: {
        ...current.metadata,
        ...(feedback ? { lastReviewFeedback: feedback, inReview: true } : {}),
        previousResult: current.result,
        recoveredFromCrash: false,
        blockedByDependency: undefined,
        operationsBlock: undefined,
        operationsEscalation: undefined,
        operationsProposal: undefined,
        escalatedOffline: undefined,
        recoveryFingerprint: opts.fingerprint,
        supervisorRecovery: { incidentId: opts.incidentId, at: this.now() },
        supervisorRecoveries: recoveries + 1,
        firstStartedAt: current.metadata.firstStartedAt ?? current.startedAt,
        ...(opts.freshAgent ? { revisionCount: 0, retryCount: 0, promptSnapshot: undefined } : {}),
      },
    });
    this.reopenDescendants(task);
    this.reactivateProject(task);
  }

  /** Downstream steps failed because of this task, or built on its old result, start over. */
  private reopenDescendants(task: Task): void {
    if (!task.workflowRunId) return;
    const runTasks = this.db.listTasks().filter(t => t.workflowRunId === task.workflowRunId);
    const reached = new Set<string>([task.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const t of runTasks) {
        if (!reached.has(t.id) && t.dependencies.some(d => reached.has(d))) {
          reached.add(t.id);
          grew = true;
        }
      }
    }
    reached.delete(task.id);
    for (const t of runTasks) {
      if (!reached.has(t.id)) continue;
      if (t.status === 'pending' || t.status === 'assigned' || t.status === 'running') continue;
      if (t.status === 'cancelled' && t.metadata.skippedByCondition !== true) continue;
      this.db.updateTask(t.id, {
        status: 'pending',
        reviewStatus: 'pending_review',
        completedAt: undefined,
        result: undefined,
        metadata: {
          ...t.metadata,
          blockedByDependency: undefined,
          skippedByCondition: undefined,
          operationsEscalation: undefined,
        },
      });
    }
  }

  private reactivateProject(task: Task): void {
    if (!task.projectId) return;
    const project = this.db.org.getProject(task.projectId);
    if (project && (project.status === 'failed' || project.status === 'completed')) {
      this.db.org.saveProject({ ...project, status: 'active', completedAt: undefined });
    }
  }

  private unavailabilityOf(task: Task): string | null {
    if (!task.assignee && !task.assigneeProfileId) {
      return task.waitingAvailabilityReason ?? 'Nenhum agente atribuído.';
    }
    if (task.assigneeProfileId) {
      const profile = this.db.org.getAgentProfile(task.assigneeProfileId);
      if (
        !profile ||
        !profile.active ||
        profile.availability === 'disabled' ||
        profile.availability === 'offline'
      ) {
        return `Agente "${profile?.name ?? task.assigneeProfileId}" inativo/offline.`;
      }
      const info = this.registry.listPublicInfo().find(a => a.id === profile.providerAdapterId);
      if (!info?.healthy) {
        return `Provedor "${profile.providerAdapterId}" do agente "${profile.name}" indisponível.`;
      }
    }
    return null;
  }

  /** Eligible agents for a recovery: same channel, active, healthy, not already failed here. */
  private alternativesFor(task: Task, isReviewStage: boolean): RecoveryCandidate[] {
    const failedHere = new Set<string>();
    const contract = this.db.operations.getLatestContract(task.id);
    for (const a of contract?.attempts ?? []) {
      if (a.outcome !== 'passed' && a.agentProfileId) failedHere.add(a.agentProfileId);
    }
    if (task.assigneeProfileId) failedHere.add(task.assigneeProfileId);
    if (isReviewStage) {
      // independence: a producer never reviews its own deliverable
      for (const depId of task.dependencies) {
        const dep = this.db.getTask(depId);
        if (dep?.assigneeProfileId) failedHere.add(dep.assigneeProfileId);
      }
    }
    const avoid = new Set(
      this.db.operations
        .recall({ kind: 'recurring_issue', limit: 200 })
        .map(m => m.data.profileId as string | undefined)
        .filter((id): id is string => Boolean(id))
    );
    const healthy = new Map(this.registry.listPublicInfo().map(i => [i.id, i.healthy]));
    const ids = new Set<string>(
      Array.isArray(task.metadata.substituteProfileIds)
        ? (task.metadata.substituteProfileIds as string[])
        : []
    );
    const roleId =
      task.roleId ??
      (task.assigneeProfileId
        ? this.db.org.getAgentProfile(task.assigneeProfileId)?.roleId
        : undefined);
    if (roleId) {
      // Same role is not enough: a channel's team works in its own folder, guide and provider.
      // Without channel ids the department is the team, so a role-mate from another department
      // (Canal B's art director for a Canal C storyboard) is never a substitute.
      const home = this.homeDepartmentOf(task);
      for (const p of this.db.org.listAgentProfiles({ roleId })) {
        if (home && p.departmentId && p.departmentId !== home) continue;
        ids.add(p.id);
      }
    }
    // Nobody else holds the role: the step's supervisor (the CEO / Orquestrador Geral or the
    // department head in the delegation chain) takes the task over before the Master is asked.
    const fallbackIds: string[] = [];
    if (task.supervisorProfileId) fallbackIds.push(task.supervisorProfileId);
    if (Array.isArray(task.metadata.delegationChain)) {
      for (const id of task.metadata.delegationChain as unknown[]) {
        if (typeof id === 'string' && id !== 'master') fallbackIds.push(id);
      }
    }
    const out: RecoveryCandidate[] = [];
    const consider = (pool: Iterable<string>) => {
      for (const id of pool) {
        if (out.some(c => c.profileId === id)) continue;
        const candidate = this.candidateFor(id, task, failedHere, healthy, avoid);
        if (candidate) out.push(candidate);
      }
    };
    consider(ids);
    if (out.length === 0) consider(fallbackIds);
    return out;
  }

  /**
   * The department that owns the step: the workflow's, else the department of the agent the step
   * was planned for. task.departmentId is not used first because a reassignment overwrites it.
   */
  private homeDepartmentOf(task: Task): string | undefined {
    const wf = task.workflowId ? this.db.org.getWorkflow(task.workflowId) : null;
    if (wf?.departmentId) return wf.departmentId;
    const requested =
      typeof task.metadata.requestedProfileId === 'string'
        ? this.db.org.getAgentProfile(task.metadata.requestedProfileId)
        : null;
    return requested?.departmentId ?? task.departmentId ?? undefined;
  }

  private candidateFor(
    id: string,
    task: Task,
    failedHere: ReadonlySet<string>,
    healthy: ReadonlyMap<string, boolean>,
    avoid: ReadonlySet<string>
  ): RecoveryCandidate | null {
    if (failedHere.has(id)) return null;
    const p = this.db.org.getAgentProfile(id);
    if (!p || !p.active || p.availability === 'disabled' || p.availability === 'offline')
      return null;
    if ((p.channelId ?? null) !== (task.channelId ?? null)) return null;
    if (!healthy.get(p.providerAdapterId)) return null;
    return {
      profileId: p.id,
      adapterId: p.providerAdapterId,
      name: p.name,
      successRate: avoid.has(p.id) ? 0 : this.successRate(p.id),
    };
  }

  private successRate(profileId: string): number | undefined {
    const entries = this.db.operations
      .recall({ kind: 'agent_performance', limit: 500 })
      .filter(m => m.data.profileId === profileId);
    if (entries.length === 0) return undefined;
    return entries.filter(e => e.data.outcome === 'success').length / entries.length;
  }

  private strategyKey(task: Task, failureClass?: FailureClass): string {
    return `${task.workflowStepKey ?? task.roleId ?? 'task'}:${failureClass ?? 'unknown'}`;
  }

  /** Actions that failed at least twice (and never worked) for this step and failure class. */
  private discouragedActions(task: Task, failureClass: FailureClass): Set<RecoveryActionKind> {
    const key = this.strategyKey(task, failureClass);
    const failures = this.db.operations.recall({ kind: 'strategy_failure', key, limit: 100 });
    const successes = new Set(
      this.db.operations
        .recall({ kind: 'strategy_success', key, limit: 100 })
        .map(m => m.data.action as RecoveryActionKind)
    );
    const counts = new Map<RecoveryActionKind, number>();
    for (const f of failures) {
      const a = f.data.action as RecoveryActionKind;
      counts.set(a, (counts.get(a) ?? 0) + 1);
    }
    return new Set(
      [...counts.entries()].filter(([a, n]) => n >= 2 && !successes.has(a)).map(([a]) => a)
    );
  }

  private rememberFailure(task: Task, diagnosis: FailureDiagnosis): void {
    this.db.operations.remember({
      scopeKind: task.projectId ? 'project' : task.channelId ? 'channel' : 'operations',
      scopeId: task.projectId ?? task.channelId ?? MAIN_ORGANIZATION_SCOPE,
      kind: 'failure_cause',
      key: this.strategyKey(task, diagnosis.failureClass),
      data: {
        taskId: task.id,
        failureClass: diagnosis.failureClass,
        diagnosis: diagnosis.diagnosis.slice(0, 1000),
        profileId: task.assigneeProfileId,
      },
    });
  }

  private recordAgentOutcome(
    task: Task,
    outcome: 'success' | 'failure',
    failureClass?: FailureClass
  ): void {
    if (!task.assigneeProfileId) return;
    // Problems that are not the agent's fault do not count against it.
    if (failureClass && ['budget', 'permission', 'dependency', 'planning'].includes(failureClass)) {
      return;
    }
    this.db.operations.remember({
      scopeKind: task.channelId ? 'channel' : 'operations',
      scopeId: task.channelId ?? MAIN_ORGANIZATION_SCOPE,
      kind: 'agent_performance',
      key: `${task.assigneeProfileId}:${task.roleId ?? task.workflowStepKey ?? 'task'}`,
      data: {
        profileId: task.assigneeProfileId,
        roleId: task.roleId,
        stepKey: task.workflowStepKey,
        taskId: task.id,
        outcome,
        failureClass,
      },
    });
  }

  private evidenceFor(
    task: Task,
    validation: ContractValidationResult | null,
    diagnosis: FailureDiagnosis
  ): EvidenceItem[] {
    if (validation && validation.status === 'failed') {
      return validation.evidence.filter(e => e.status !== 'ok').slice(0, 30);
    }
    return diagnosis.issues.slice(0, 10).map(i => ({
      kind: 'evidence' as const,
      target: task.id,
      status: 'invalid' as const,
      detail: i.slice(0, 1000),
    }));
  }

  private appendMessage(task: Task, to: string, content: string): void {
    const msg: OrchestrationMessage = {
      id: generateUUID(),
      taskId: task.id,
      executionId: 'operations-supervisor',
      fromAgentId: 'orchestrator',
      toAgentId: to,
      role: 'supervisor',
      content,
      status: 'delivered',
      timestamp: this.now(),
    };
    this.db.appendOrchestrationMessage(msg);
  }

  /** Never re-enter the engine's scheduler synchronously from inside one of its events. */
  private kickQueue(): void {
    setImmediate(() => {
      void this.engine.processQueue();
    });
  }
}
