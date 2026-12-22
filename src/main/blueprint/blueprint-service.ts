/**
 * BlueprintService — AI MANSION
 *
 * The single write path of the Blueprint Visual Organization editor (and, from stage E, of
 * AI administrative autonomy). Every batch of operations is validated, permission-checked in
 * the backend, applied in ONE SQLite transaction through the existing OrganizationService,
 * versioned, logged with before/after, and answered with its inverse (undo/redo, revert).
 *
 * The graph itself is a projection of the persisted entities (graph-projection.ts).
 */

import type {
  BlueprintActor,
  BlueprintApplyRequest,
  BlueprintApplyResult,
  BlueprintChangeRecord,
  BlueprintEntityKind,
  BlueprintGraph,
  BlueprintLayoutUpdate,
  BlueprintNodeKind,
  BlueprintOperation,
  BlueprintScopeKind,
  BlueprintScopeSummary,
  Department,
  GovernanceDecision,
  GovernancePolicy,
  OrganizationalAgentProfile,
  OrganizationalRole,
  OrganizationStructureSnapshot,
  OrganizationVersionDiffEntry,
  OrganizationVersionSummary,
  WorkflowDefinition,
  WorkflowInput,
} from '@shared/types';
import { MAIN_ORGANIZATION_SCOPE } from '@shared/types/blueprint';
import {
  blueprintApplyRequestSchema,
  blueprintLayoutUpdateSchema,
  governancePolicyInputSchema,
} from '@shared/schemas';
import { NotFoundError, PermissionError, ValidationError, generateUUID } from '@shared/utils';
import type { MansionDatabase } from '../persistence/database';
import type { OrganizationService } from '../orchestration/organization-service';
import type { StructuredLogger } from '../observability/structured-logger';
import { evaluateGovernance } from './governance';
import {
  findConnectionRule,
  findStepCycle,
  findSupervisorCycle,
  nodeKey,
  parseNodeKey,
  projectOrganizationGraph,
  projectWorkflowGraph,
  type AgentReadiness,
  type ProjectionInput,
} from './graph-projection';

export class GovernanceDeniedError extends PermissionError {
  constructor(readonly decision: GovernanceDecision) {
    super(decision.reasons.join(' ') || 'Alteração não autorizada pela política da organização.');
    this.name = 'GovernanceDeniedError';
  }
}

export interface BlueprintServiceOptions {
  database: MansionDatabase;
  organization: OrganizationService;
  logger?: StructuredLogger;
  /** Whether a runtime instance is connected and healthy (AdapterRegistry). */
  isAdapterHealthy?: (adapterId: string) => boolean | undefined;
}

type EntityRecord =
  Department | OrganizationalRole | OrganizationalAgentProfile | WorkflowDefinition;

interface Touched {
  entity: BlueprintEntityKind;
  id: string;
  before: Record<string, unknown> | null;
  operation: string;
}

const ENTITY_LABEL: Record<BlueprintEntityKind, string> = {
  department: 'Departamento',
  role: 'Cargo',
  agent: 'Agente',
  workflow: 'Workflow',
};

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class BlueprintService {
  private readonly db: MansionDatabase;
  private readonly org: OrganizationService;
  private readonly logger?: StructuredLogger;
  private readonly isAdapterHealthy?: (adapterId: string) => boolean | undefined;

  constructor(options: BlueprintServiceOptions) {
    this.db = options.database;
    this.org = options.organization;
    this.logger = options.logger;
    this.isAdapterHealthy = options.isAdapterHealthy;
  }

  // ==========================================================================
  // Scopes
  // ==========================================================================

  /** channel id for a scope (undefined = Organização principal); throws for unknown scopes. */
  resolveScope(scopeId: string): {
    channelId?: string;
    name: string;
    kind: BlueprintScopeKind;
    status: BlueprintScopeSummary['status'];
  } {
    if (scopeId === MAIN_ORGANIZATION_SCOPE) {
      return { name: 'Organização principal', kind: 'main', status: 'active' };
    }
    const channel = this.db.channels.getChannel(scopeId);
    if (!channel) throw new NotFoundError('Organization', scopeId);
    const kind = (channel.settings as { kind?: BlueprintScopeKind }).kind ?? 'video_channel';
    return { channelId: channel.id, name: channel.name, kind, status: channel.status };
  }

  listScopes(): BlueprintScopeSummary[] {
    const agents = this.org.listAgentProfiles({ includeInactive: false });
    const depts = this.org.listDepartments(false);
    const workflows = this.org.listWorkflows(false);
    const summarize = (
      scopeId: string,
      channelId: string | undefined,
      name: string,
      kind: BlueprintScopeKind,
      status: BlueprintScopeSummary['status']
    ): BlueprintScopeSummary => ({
      scopeId,
      name,
      kind,
      status,
      agentCount: agents.filter(a => (a.channelId ?? null) === (channelId ?? null)).length,
      departmentCount: depts.filter(d => (d.channelId ?? null) === (channelId ?? null)).length,
      workflowCount: workflows.filter(w => (w.channelId ?? null) === (channelId ?? null)).length,
      version: this.db.blueprint.currentVersion(scopeId),
    });
    return [
      summarize(MAIN_ORGANIZATION_SCOPE, undefined, 'Organização principal', 'main', 'active'),
      ...this.db.channels
        .listChannels(true)
        .map(c =>
          summarize(
            c.id,
            c.id,
            c.name,
            (c.settings as { kind?: BlueprintScopeKind }).kind ?? 'video_channel',
            c.status
          )
        ),
    ];
  }

  // ==========================================================================
  // Graph
  // ==========================================================================

  readiness(agent: OrganizationalAgentProfile): AgentReadiness {
    if (agent.availability === 'disabled') {
      return { ready: false, status: { tone: 'muted', text: 'Desativado' } };
    }
    if (agent.providerConfigId) {
      const account = this.db.central.getProviderConfig(agent.providerConfigId);
      if (!account)
        return { ready: false, status: { tone: 'error', text: 'Conta de IA removida' } };
      if (!account.enabled)
        return {
          ready: false,
          status: { tone: 'warning', text: `Conta "${account.name}" desativada` },
        };
      const healthy = this.isAdapterHealthy?.(account.adapterId);
      if (healthy === false) {
        return {
          ready: false,
          status: { tone: 'warning', text: `Conta "${account.name}" sem conexão` },
        };
      }
      return {
        ready: true,
        status: {
          tone: 'ok',
          text:
            agent.modelId === 'auto'
              ? 'modelo automático (CEO)'
              : (agent.modelId ?? (account.defaultModel || account.name)),
        },
      };
    }
    const healthy = this.isAdapterHealthy?.(agent.providerAdapterId);
    if (healthy === undefined) {
      return {
        ready: true,
        status: { tone: 'info', text: `Runtime ${agent.providerAdapterId} (não verificado)` },
      };
    }
    return healthy
      ? { ready: true, status: { tone: 'ok', text: `Runtime ${agent.providerAdapterId}` } }
      : {
          ready: false,
          status: {
            tone: 'warning',
            text: `Sem conta de IA (runtime ${agent.providerAdapterId} indisponível)`,
          },
        };
  }

  private projectionInput(scopeId: string, layoutScope: string): ProjectionInput {
    const scope = this.resolveScope(scopeId);
    const policy = this.db.blueprint.getPolicy(scopeId);
    return {
      scopeId,
      scopeName: scope.name,
      scopeKind: scope.kind,
      ...(scope.channelId ? { channelId: scope.channelId } : {}),
      version: this.db.blueprint.currentVersion(scopeId),
      departments: this.org.listDepartments(true),
      roles: this.org.listRoles(true).filter(r => !r.channelId || r.channelId === scope.channelId),
      agents: this.org.listAgentProfiles({ includeInactive: true }),
      workflows: this.org.listWorkflows(true),
      ...(policy.orchestratorProfileId
        ? { orchestratorProfileId: policy.orchestratorProfileId }
        : {}),
      layout: this.db.blueprint.getLayout(layoutScope),
      readiness: a => this.readiness(a),
    };
  }

  /** Organization view: the overview, or one department tab with its own layout (UI-SIMPLE-01). */
  getGraph(scopeId: string, departmentId?: string): BlueprintGraph {
    if (departmentId) {
      return projectOrganizationGraph(
        this.projectionInput(scopeId, `dept:${scopeId}:${departmentId}`),
        departmentId
      );
    }
    return projectOrganizationGraph(this.projectionInput(scopeId, scopeId));
  }

  getWorkflowGraph(scopeId: string, workflowId: string): BlueprintGraph {
    const workflow = this.requireWorkflowInScope(scopeId, workflowId);
    return projectWorkflowGraph(this.projectionInput(scopeId, `workflow:${workflowId}`), workflow);
  }

  saveLayout(raw: BlueprintLayoutUpdate): void {
    const parsed = blueprintLayoutUpdateSchema.parse(raw);
    this.resolveScope(parsed.scopeId);
    this.db.blueprint.saveLayout(parsed.view ?? parsed.scopeId, parsed.positions);
  }

  // ==========================================================================
  // Entity access
  // ==========================================================================

  private getEntity(entity: BlueprintEntityKind, id: string): EntityRecord | null {
    switch (entity) {
      case 'department':
        return this.db.org.getDepartment(id);
      case 'role':
        return this.db.org.getRole(id);
      case 'agent':
        return this.db.org.getAgentProfile(id);
      case 'workflow':
        return this.db.org.getWorkflow(id);
    }
  }

  private entityChannel(e: EntityRecord): string | undefined {
    return (e as { channelId?: string }).channelId;
  }

  private requireInScope(
    entity: BlueprintEntityKind,
    id: string,
    channelId: string | undefined
  ): EntityRecord {
    const found = this.getEntity(entity, id);
    if (!found) throw new NotFoundError(ENTITY_LABEL[entity], id);
    const ch = this.entityChannel(found);
    // Shared library roles and shared departments may be referenced, but only the Organização
    // principal edits them.
    if ((ch ?? null) !== (channelId ?? null)) {
      throw new PermissionError(
        `${ENTITY_LABEL[entity]} "${(found as { name: string }).name}" pertence a ${ch ? 'outra organização' : 'Organização principal'} e não pode ser alterado aqui.`
      );
    }
    return found;
  }

  private requireWorkflowInScope(scopeId: string, workflowId: string): WorkflowDefinition {
    const scope = this.resolveScope(scopeId);
    return this.requireInScope('workflow', workflowId, scope.channelId) as WorkflowDefinition;
  }

  private saveEntity(entity: BlueprintEntityKind, data: Record<string, unknown>): EntityRecord {
    switch (entity) {
      case 'department':
        return this.org.saveDepartment(data as never);
      case 'role':
        return this.org.saveRole(data as never);
      case 'agent':
        return this.org.saveAgentProfile(data as never);
      case 'workflow':
        return this.org.saveWorkflow(data as never);
    }
  }

  /** Input shape for re-saving an entity (repositories accept the record shape, Zod strips the rest). */
  private toInput(entity: BlueprintEntityKind, record: EntityRecord): Record<string, unknown> {
    const data = clone(record) as unknown as Record<string, unknown>;
    if (entity === 'workflow') {
      const wf = record as WorkflowDefinition;
      return {
        id: wf.id,
        ...(wf.channelId ? { channelId: wf.channelId } : {}),
        name: wf.name,
        description: wf.description,
        departmentId: wf.departmentId,
        defaultSupervisorProfileId: wf.defaultSupervisorProfileId,
        isTemplate: wf.isTemplate,
        active: wf.active,
        maxRevisions: wf.maxRevisions,
        steps: clone(wf.steps),
      } satisfies WorkflowInput as unknown as Record<string, unknown>;
    }
    return data;
  }

  // ==========================================================================
  // Snapshots and versions
  // ==========================================================================

  snapshot(scopeId: string): OrganizationStructureSnapshot {
    const scope = this.resolveScope(scopeId);
    const same = (ch: string | undefined): boolean => (ch ?? null) === (scope.channelId ?? null);
    return {
      departments: this.org
        .listDepartments(true)
        .filter(d => same(d.channelId))
        .map(d => clone(d) as unknown as Record<string, unknown>),
      roles: this.org
        .listRoles(true)
        .filter(r => same(r.channelId))
        .map(r => clone(r) as unknown as Record<string, unknown>),
      agents: this.org
        .listAgentProfiles({ includeInactive: true })
        .filter(a => same(a.channelId))
        .map(a => clone(a) as unknown as Record<string, unknown>),
      workflows: this.org
        .listWorkflows(true)
        .filter(w => same(w.channelId))
        .map(w => clone(w) as unknown as Record<string, unknown>),
      orchestratorProfileId: this.db.blueprint.getPolicy(scopeId).orchestratorProfileId ?? null,
    };
  }

  listVersions(scopeId: string, limit?: number): OrganizationVersionSummary[] {
    this.resolveScope(scopeId);
    return this.db.blueprint.listVersions(scopeId, limit);
  }

  diffVersions(
    scopeId: string,
    fromVersionId: string,
    toVersionId?: string
  ): OrganizationVersionDiffEntry[] {
    const from = this.db.blueprint.getVersion(fromVersionId);
    if (!from || from.summary.scopeId !== scopeId)
      throw new NotFoundError('OrganizationVersion', fromVersionId);
    let to: OrganizationStructureSnapshot;
    if (toVersionId) {
      const v = this.db.blueprint.getVersion(toVersionId);
      if (!v || v.summary.scopeId !== scopeId)
        throw new NotFoundError('OrganizationVersion', toVersionId);
      to = v.snapshot;
    } else {
      to = this.snapshot(scopeId);
    }
    const entries: OrganizationVersionDiffEntry[] = [];
    const kinds: Array<[BlueprintEntityKind, keyof OrganizationStructureSnapshot]> = [
      ['department', 'departments'],
      ['role', 'roles'],
      ['agent', 'agents'],
      ['workflow', 'workflows'],
    ];
    const IGNORED = new Set(['updatedAt', 'createdAt', 'currentVersion']);
    for (const [entity, field] of kinds) {
      const a = new Map(
        (from.snapshot[field] as Array<Record<string, unknown>>).map(e => [e.id as string, e])
      );
      const b = new Map(
        (to[field] as Array<Record<string, unknown>>).map(e => [e.id as string, e])
      );
      for (const [id, eb] of b) {
        const ea = a.get(id);
        if (!ea) {
          entries.push({ entity, id, name: String(eb.name ?? id), change: 'added' });
          continue;
        }
        const fields = [...new Set([...Object.keys(ea), ...Object.keys(eb)])].filter(
          k => !IGNORED.has(k) && JSON.stringify(ea[k]) !== JSON.stringify(eb[k])
        );
        if (fields.length > 0)
          entries.push({ entity, id, name: String(eb.name ?? id), change: 'changed', fields });
      }
      for (const [id, ea] of a) {
        if (!b.has(id))
          entries.push({ entity, id, name: String(ea.name ?? id), change: 'removed' });
      }
    }
    return entries;
  }

  /**
   * Bring the structure back to a stored version. Entities created after it are deactivated,
   * never deleted, so history and finished deliverables stay intact (spec §11.2).
   */
  restoreVersion(
    scopeId: string,
    versionId: string,
    actor: BlueprintActor = { type: 'master' }
  ): BlueprintApplyResult {
    const stored = this.db.blueprint.getVersion(versionId);
    if (!stored || stored.summary.scopeId !== scopeId)
      throw new NotFoundError('OrganizationVersion', versionId);
    const current = this.snapshot(scopeId);
    const ops: BlueprintOperation[] = [];
    const kinds: Array<[BlueprintEntityKind, keyof OrganizationStructureSnapshot]> = [
      ['department', 'departments'],
      ['role', 'roles'],
      ['agent', 'agents'],
      ['workflow', 'workflows'],
    ];
    // Agents first without hierarchy links, so supervisor references never point to missing rows.
    for (const [entity, field] of kinds) {
      const target = new Map(
        (stored.snapshot[field] as Array<Record<string, unknown>>).map(e => [e.id as string, e])
      );
      for (const [id, snap] of target) {
        const now = (current[field] as Array<Record<string, unknown>>).find(e => e.id === id);
        const changed =
          !now ||
          JSON.stringify({ ...now, updatedAt: 0, createdAt: 0, currentVersion: 0 }) !==
            JSON.stringify({ ...snap, updatedAt: 0, createdAt: 0, currentVersion: 0 });
        if (changed) ops.push({ op: 'restore', entity, id, snapshot: snap });
      }
      for (const now of current[field] as Array<Record<string, unknown>>) {
        if (!target.has(now.id as string) && now.active !== false) {
          ops.push({ op: 'update', entity, id: now.id as string, patch: { active: false } });
        }
      }
    }
    if (
      (stored.snapshot.orchestratorProfileId ?? null) !== (current.orchestratorProfileId ?? null)
    ) {
      ops.push({ op: 'setOrchestrator', agentId: stored.snapshot.orchestratorProfileId ?? null });
    }
    if (ops.length === 0) {
      return {
        batchId: generateUUID(),
        version: this.db.blueprint.currentVersion(scopeId),
        inverse: [],
        createdIds: [],
        changes: [],
        graph: this.getGraph(scopeId),
      };
    }
    return this.applyOperations(
      {
        scopeId,
        operations: ops,
        summary: `Restaurada a versão ${stored.summary.version}`,
        intent: 'restore_version',
      },
      actor,
      { restoredFromVersionId: versionId }
    );
  }

  listChanges(
    scopeId: string,
    filter?: { batchId?: string; actorType?: 'master' | 'ai'; limit?: number }
  ): BlueprintChangeRecord[] {
    this.resolveScope(scopeId);
    return this.db.blueprint.listChanges(scopeId, filter);
  }

  /**
   * Revert one applied batch (spec §7.4). Refused when any entity changed again afterwards,
   * because restoring the old state would silently discard the later change.
   */
  revertBatch(
    scopeId: string,
    batchId: string,
    actor: BlueprintActor = { type: 'master' }
  ): BlueprintApplyResult {
    const changes = this.db.blueprint
      .listChanges(scopeId, { batchId, limit: 1000 })
      .filter(c => c.result === 'applied');
    if (changes.length === 0) throw new NotFoundError('OrganizationChangeBatch', batchId);
    if (changes.some(c => c.revertedByBatchId)) {
      throw new ValidationError('Esta alteração já foi revertida.');
    }
    const ops: BlueprintOperation[] = [];
    for (const c of [...changes].reverse()) {
      if (c.entityType === 'organization') {
        const before = (c.before ?? {}) as { orchestratorProfileId?: string | null };
        ops.push({ op: 'setOrchestrator', agentId: before.orchestratorProfileId ?? null });
        continue;
      }
      const entity = c.entityType;
      const current = this.getEntity(entity, c.entityId);
      const after = c.after ?? null;
      const currentJson = current
        ? JSON.stringify({ ...current, updatedAt: 0, currentVersion: 0 })
        : 'null';
      const afterJson = after
        ? JSON.stringify({ ...after, updatedAt: 0, currentVersion: 0 })
        : 'null';
      if (currentJson !== afterJson) {
        throw new ValidationError(
          `${ENTITY_LABEL[entity]} "${String((current as { name?: string } | null)?.name ?? c.entityId)}" mudou depois desta alteração; reverter apagaria a mudança mais nova.`
        );
      }
      if (c.before === null || c.before === undefined)
        ops.push({ op: 'delete', entity, id: c.entityId });
      else ops.push({ op: 'restore', entity, id: c.entityId, snapshot: c.before });
    }
    const result = this.applyOperations(
      { scopeId, operations: ops, summary: 'Alteração revertida', intent: 'revert' },
      actor
    );
    this.db.blueprint.markBatchReverted(batchId, result.batchId);
    return result;
  }

  // ==========================================================================
  // Governance
  // ==========================================================================

  getPolicy(scopeId: string): GovernancePolicy {
    this.resolveScope(scopeId);
    return this.db.blueprint.getPolicy(scopeId);
  }

  /** Only the Master changes governance (never an AI, whatever its mode). */
  savePolicy(raw: unknown): GovernancePolicy {
    const parsed = governancePolicyInputSchema.parse(raw);
    const scope = this.resolveScope(parsed.scopeId);
    const current = this.db.blueprint.getPolicy(parsed.scopeId);
    if (parsed.orchestratorProfileId) {
      this.requireInScope('agent', parsed.orchestratorProfileId, scope.channelId);
    }
    const next: GovernancePolicy = {
      ...current,
      ...(parsed.autonomyMode ? { autonomyMode: parsed.autonomyMode } : {}),
      permissions: { ...current.permissions, ...(parsed.permissions ?? {}) },
      ...(parsed.orchestratorProfileId !== undefined
        ? { orchestratorProfileId: parsed.orchestratorProfileId ?? undefined }
        : {}),
      ...(parsed.agentOverrides ? { agentOverrides: parsed.agentOverrides } : {}),
      budget: { ...current.budget, ...(parsed.budget ?? {}) },
      ...(parsed.operations
        ? { operations: { ...(current.operations ?? {}), ...parsed.operations } }
        : {}),
    };
    const saved = this.db.blueprint.savePolicy(next);
    this.db.appendAuditLog({
      component: 'blueprint',
      action: 'governance_policy_saved',
      ...(scope.channelId ? { channelId: scope.channelId } : {}),
      payload: { scopeId: parsed.scopeId, autonomyMode: saved.autonomyMode },
    });
    return saved;
  }

  evaluateForAi(
    scopeId: string,
    ops: BlueprintOperation[],
    agentProfileId: string,
    approved = false
  ): GovernanceDecision {
    const scope = this.resolveScope(scopeId);
    const actorAgent = this.db.org.getAgentProfile(agentProfileId);
    const policy = this.db.blueprint.getPolicy(scopeId);
    const models = ops.flatMap(op => {
      const data =
        op.op === 'create'
          ? (op.data as unknown as Record<string, unknown>)
          : op.op === 'update'
            ? op.patch
            : op.op === 'restore'
              ? op.snapshot
              : {};
      return typeof data.modelId === 'string' ? [data.modelId] : [];
    });
    return evaluateGovernance(policy, ops, {
      actorAgentId: agentProfileId,
      actorInScope: Boolean(
        actorAgent &&
        actorAgent.active &&
        (actorAgent.channelId ?? null) === (scope.channelId ?? null)
      ),
      agentsToCreate: ops.filter(o => o.op === 'create' && o.entity === 'agent').length,
      agentsCreatedToday: this.db.blueprint.countAiCreatedAgentsSince(
        scopeId,
        Date.now() - 86_400_000
      ),
      modelsAssigned: models,
      approved,
    });
  }

  // ==========================================================================
  // Apply
  // ==========================================================================

  applyOperations(
    raw: BlueprintApplyRequest,
    actor: BlueprintActor = { type: 'master' },
    meta: { restoredFromVersionId?: string; approved?: boolean } = {}
  ): BlueprintApplyResult {
    const request = blueprintApplyRequestSchema.parse(raw) as BlueprintApplyRequest;
    const scope = this.resolveScope(request.scopeId);
    const channelId = scope.channelId;
    if (scope.status === 'archived') {
      throw new ValidationError(
        `A organização "${scope.name}" está arquivada e não aceita alterações.`
      );
    }

    if (actor.type === 'ai') {
      const decision = this.evaluateForAi(
        request.scopeId,
        request.operations,
        actor.agentProfileId,
        meta.approved === true
      );
      if (decision.outcome !== 'allowed') {
        this.db.blueprint.insertChanges([
          {
            id: generateUUID(),
            scopeId: request.scopeId,
            batchId: generateUUID(),
            actorType: 'ai',
            actorId: actor.agentProfileId,
            ...(actor.requestedBy ? { requestedBy: actor.requestedBy } : {}),
            entityType: 'organization',
            entityId: request.scopeId,
            operation: 'batch',
            before: null,
            after: { operations: request.operations } as unknown as Record<string, unknown>,
            ...(request.justification ? { justification: request.justification } : {}),
            result: decision.outcome === 'needs_approval' ? 'pending_approval' : 'rejected',
            createdAt: Date.now(),
          },
        ]);
        throw new GovernanceDeniedError(decision);
      }
    }

    const batchId = generateUUID();
    const touched = new Map<string, Touched>();
    const createdIds: BlueprintApplyResult['createdIds'] = [];
    const layoutWrites: Array<{ nodeKey: string; x: number; y: number }> = [];
    let orchestratorBefore: string | null | undefined;
    let orchestratorAfter: string | null | undefined;

    const touch = (entity: BlueprintEntityKind, id: string, operation: string): void => {
      const key = `${entity}:${id}`;
      if (touched.has(key)) return;
      const existing = this.getEntity(entity, id);
      touched.set(key, {
        entity,
        id,
        before: existing ? (clone(existing) as unknown as Record<string, unknown>) : null,
        operation,
      });
    };

    const updateEntity = (
      entity: BlueprintEntityKind,
      id: string,
      patch: Record<string, unknown>,
      operation = 'update'
    ): void => {
      const current = this.requireInScope(entity, id, channelId);
      if ('channelId' in patch && (patch.channelId ?? undefined) !== this.entityChannel(current)) {
        throw new ValidationError(
          'Mover entidades entre organizações não é permitido; duplique-as.'
        );
      }
      touch(entity, id, operation);
      if (entity === 'workflow' && patch.active !== undefined && Object.keys(patch).length === 1) {
        this.org.setWorkflowActive(id, patch.active === true);
        return;
      }
      // null clears a field (IPC-safe spelling of "unset").
      const cleaned = Object.fromEntries(
        Object.entries(patch).map(([k, v]) => [k, v === null ? undefined : v])
      );
      this.saveEntity(entity, { ...this.toInput(entity, current), ...cleaned, id });
    };

    const setOrchestrator = (agentId: string | null): void => {
      const policy = this.db.blueprint.getPolicy(request.scopeId);
      if (orchestratorBefore === undefined)
        orchestratorBefore = policy.orchestratorProfileId ?? null;
      if (agentId) this.requireInScope('agent', agentId, channelId);
      this.db.blueprint.savePolicy({ ...policy, orchestratorProfileId: agentId ?? undefined });
      orchestratorAfter = agentId;
    };

    const tx = this.db.raw.transaction(() => {
      if (this.db.blueprint.currentVersion(request.scopeId) === 0) {
        // First structural change: keep the untouched state as version 1 so it can be restored.
        this.db.blueprint.insertVersion({
          scopeId: request.scopeId,
          authorType: 'system',
          authorId: 'system',
          summary: 'Estado inicial',
          snapshot: this.snapshot(request.scopeId),
        });
      }

      request.operations.forEach((op, index) => {
        switch (op.op) {
          case 'create': {
            const data = { ...(op.data as unknown as Record<string, unknown>) };
            if (data.channelId !== undefined && (data.channelId ?? undefined) !== channelId) {
              throw new ValidationError(
                'A entidade deve ser criada na organização aberta no Blueprint.'
              );
            }
            delete data.id;
            if (channelId) data.channelId = channelId;
            else delete data.channelId;
            const saved = this.saveEntity(op.entity, data);
            touched.set(`${op.entity}:${saved.id}`, {
              entity: op.entity,
              id: saved.id,
              before: null,
              operation: 'create',
            });
            createdIds.push({ index, entity: op.entity, id: saved.id });
            if (op.position)
              layoutWrites.push({
                nodeKey: nodeKey(op.entity as BlueprintNodeKind, saved.id),
                ...op.position,
              });
            break;
          }
          case 'update':
            updateEntity(op.entity, op.id, op.patch);
            break;
          case 'restore': {
            const snap = { ...op.snapshot, id: op.id } as Record<string, unknown>;
            if ((snap.channelId ?? undefined) !== channelId) {
              throw new ValidationError('O snapshot pertence a outra organização.');
            }
            touch(op.entity, op.id, 'restore');
            const existing = this.getEntity(op.entity, op.id);
            const input =
              op.entity === 'workflow'
                ? this.toInput('workflow', snap as unknown as WorkflowDefinition)
                : snap;
            this.saveEntity(op.entity, input);
            if (
              op.entity === 'workflow' &&
              existing &&
              (snap.active as boolean | undefined) !== undefined &&
              existing.active !== snap.active
            ) {
              this.org.setWorkflowActive(op.id, snap.active === true);
            }
            break;
          }
          case 'delete':
            this.deleteEntity(op.entity, op.id, channelId, touch);
            break;
          case 'setOrchestrator':
            setOrchestrator(op.agentId);
            break;
          case 'connect':
          case 'disconnect':
            this.applyConnection(op, request.scopeId, channelId, updateEntity, setOrchestrator);
            break;
        }
      });

      this.syncSupervisors(request.scopeId, channelId, updateEntity);
      this.assertStructureValid(request.scopeId, channelId);

      const changes: BlueprintChangeRecord[] = [];
      const now = Date.now();
      const actorType = actor.type;
      const actorId = actor.type === 'ai' ? actor.agentProfileId : 'master';
      for (const t of touched.values()) {
        const after = this.getEntity(t.entity, t.id);
        changes.push({
          id: generateUUID(),
          scopeId: request.scopeId,
          batchId,
          actorType,
          actorId,
          ...(actor.type === 'ai' && actor.requestedBy ? { requestedBy: actor.requestedBy } : {}),
          entityType: t.entity,
          entityId: t.id,
          operation: after ? t.operation : 'delete',
          before: t.before,
          after: after ? (clone(after) as unknown as Record<string, unknown>) : null,
          ...(request.justification ? { justification: request.justification } : {}),
          ...(request.approvalId ? { approvalId: request.approvalId } : {}),
          result: 'applied',
          createdAt: now,
        });
      }
      if (orchestratorBefore !== undefined && orchestratorBefore !== orchestratorAfter) {
        changes.push({
          id: generateUUID(),
          scopeId: request.scopeId,
          batchId,
          actorType,
          actorId,
          entityType: 'organization',
          entityId: request.scopeId,
          operation: 'set_orchestrator',
          before: { orchestratorProfileId: orchestratorBefore },
          after: { orchestratorProfileId: orchestratorAfter ?? null },
          ...(request.justification ? { justification: request.justification } : {}),
          result: 'applied',
          createdAt: now,
        });
      }

      let versionId: string | undefined;
      if (changes.length > 0) {
        const version = this.db.blueprint.insertVersion({
          scopeId: request.scopeId,
          authorType: actor.type,
          authorId: actorId,
          summary: request.summary ?? this.describe(changes),
          snapshot: this.snapshot(request.scopeId),
          ...(meta.restoredFromVersionId
            ? { restoredFromVersionId: meta.restoredFromVersionId }
            : {}),
        });
        versionId = version.id;
        for (const c of changes) c.versionId = versionId;
        this.db.blueprint.insertChanges(changes);
      }
      if (layoutWrites.length > 0) this.db.blueprint.saveLayout(request.scopeId, layoutWrites);
      return { changes, versionId };
    });

    const { changes, versionId } = tx();

    const inverse: BlueprintOperation[] = [];
    for (const c of [...changes].reverse()) {
      if (c.entityType === 'organization') {
        inverse.push({
          op: 'setOrchestrator',
          agentId:
            ((c.before ?? {}) as { orchestratorProfileId?: string | null }).orchestratorProfileId ??
            null,
        });
      } else if (!c.before) {
        inverse.push({ op: 'delete', entity: c.entityType, id: c.entityId });
      } else {
        inverse.push({ op: 'restore', entity: c.entityType, id: c.entityId, snapshot: c.before });
      }
    }

    this.logger?.info({
      action: 'blueprint_operations_applied',
      payload: {
        scopeId: request.scopeId,
        batchId,
        actor: actor.type,
        operations: request.operations.length,
        changes: changes.length,
      },
    });

    return {
      batchId,
      version: this.db.blueprint.currentVersion(request.scopeId),
      ...(versionId ? { versionId } : {}),
      inverse,
      createdIds,
      changes,
      graph: this.getGraph(request.scopeId),
    };
  }

  /**
   * The hierarchy follows the drawing (UI-SIMPLE-01): an agent answers to the orchestrator of the
   * department it sits in, and a department orchestrator answers to the organization's CEO.
   * Only mismatches are written, inside the caller's transaction, so they
   * are versioned and undone with the rest of the batch.
   */
  private syncSupervisors(
    scopeId: string,
    channelId: string | undefined,
    updateEntity: (entity: BlueprintEntityKind, id: string, patch: Record<string, unknown>) => void
  ): void {
    const ceo = this.db.blueprint.getPolicy(scopeId).orchestratorProfileId;
    const sameScope = (c: string | undefined): boolean => (c ?? null) === (channelId ?? null);
    const agents = this.org
      .listAgentProfiles({ includeInactive: true })
      .filter(a => a.active && sameScope(a.channelId));
    const activeIds = new Set(agents.map(a => a.id));
    const managerOf = new Map<string, string>();
    for (const d of this.db.org.listDepartments(false)) {
      if (d.managerProfileId && activeIds.has(d.managerProfileId)) {
        managerOf.set(d.id, d.managerProfileId);
      }
    }
    const managers = new Set(managerOf.values());
    const ceoId = ceo && activeIds.has(ceo) ? ceo : undefined;
    for (const a of agents) {
      // Only what the drawing decides is written; a supervisor set by hand elsewhere is kept.
      let wanted: string | undefined;
      const deptManager = a.departmentId ? managerOf.get(a.departmentId) : undefined;
      if (a.id === ceoId) continue;
      if (managers.has(a.id)) wanted = ceoId;
      else if (deptManager && deptManager !== a.id) wanted = deptManager;
      if (wanted && a.supervisorProfileId !== wanted) {
        updateEntity('agent', a.id, { supervisorProfileId: wanted });
      }
    }
  }

  private describe(changes: BlueprintChangeRecord[]): string {
    if (changes.length === 1) {
      const c = changes[0] as BlueprintChangeRecord;
      const snap = c.after ?? c.before;
      const name = String(snap?.name ?? c.entityId);
      const verb =
        c.operation === 'create' ? 'criado' : c.operation === 'delete' ? 'excluído' : 'alterado';
      return c.entityType === 'organization'
        ? 'Orquestrador alterado'
        : `${ENTITY_LABEL[c.entityType]} "${name}" ${verb}`;
    }
    return `${changes.length} alterações`;
  }

  private deleteEntity(
    entity: BlueprintEntityKind,
    id: string,
    channelId: string | undefined,
    touch: (entity: BlueprintEntityKind, id: string, operation: string) => void
  ): void {
    this.requireInScope(entity, id, channelId);
    if (entity === 'workflow') {
      // Workflows keep their versions and runs: removal is deactivation.
      touch('workflow', id, 'delete');
      this.org.setWorkflowActive(id, false);
      return;
    }
    if (entity === 'agent') {
      // Clear references stored in other entities first (data_json is the source of truth).
      for (const sub of this.org
        .listAgentProfiles({ includeInactive: true })
        .filter(a => a.supervisorProfileId === id)) {
        touch('agent', sub.id, 'update');
        this.org.saveAgentProfile({ ...sub, supervisorProfileId: undefined } as never);
      }
      for (const dept of this.org.listDepartments(true).filter(d => d.managerProfileId === id)) {
        touch('department', dept.id, 'update');
        this.org.saveDepartment({ ...dept, managerProfileId: undefined } as never);
      }
      const policy = this.db.blueprint.getPolicy(channelId ?? MAIN_ORGANIZATION_SCOPE);
      if (policy.orchestratorProfileId === id) {
        throw new ValidationError(
          'Este agente é o orquestrador; escolha outro orquestrador antes de excluí-lo.'
        );
      }
    }
    touch(entity, id, 'delete');
    const removed =
      entity === 'agent'
        ? this.org.deleteAgentProfile(id)
        : entity === 'department'
          ? this.org.deleteDepartment(id)
          : this.org.deleteRole(id);
    if (!removed) throw new NotFoundError(ENTITY_LABEL[entity], id);
    this.db.blueprint.deleteLayoutNodes(channelId ?? MAIN_ORGANIZATION_SCOPE, [
      nodeKey(entity, id),
    ]);
  }

  private nodeKindOf(
    key: string,
    channelId: string | undefined,
    scopeId: string
  ): BlueprintNodeKind {
    const { kind, id } = parseNodeKey(key);
    if (kind === 'organization') {
      if (id !== scopeId)
        throw new ValidationError('Conexão com outra organização não é permitida.');
      return 'organization';
    }
    if (kind === 'agent' || kind === 'department' || kind === 'role' || kind === 'workflow') {
      const entity = this.getEntity(kind, id);
      if (!entity) throw new NotFoundError(ENTITY_LABEL[kind], id);
      const ch = this.entityChannel(entity);
      const shared = (kind === 'role' || kind === 'department') && !ch;
      if (!shared && (ch ?? null) !== (channelId ?? null)) {
        throw new PermissionError(
          `${ENTITY_LABEL[kind]} "${(entity as { name: string }).name}" pertence a outra organização.`
        );
      }
      return kind;
    }
    if (kind === 'step') return 'step';
    throw new ValidationError(`Nó desconhecido: ${key}`);
  }

  private applyConnection(
    op: Extract<BlueprintOperation, { op: 'connect' | 'disconnect' }>,
    scopeId: string,
    channelId: string | undefined,
    updateEntity: (
      entity: BlueprintEntityKind,
      id: string,
      patch: Record<string, unknown>,
      operation?: string
    ) => void,
    setOrchestrator: (agentId: string | null) => void
  ): void {
    const sourceKind = this.nodeKindOf(op.from.nodeKey, channelId, scopeId);
    const targetKind = this.nodeKindOf(op.to.nodeKey, channelId, scopeId);
    const rule = findConnectionRule(sourceKind, op.from.port, targetKind, op.to.port);
    if (!rule) {
      throw new ValidationError(
        `Conexão incompatível: a saída "${op.from.port}" não pode ser ligada à entrada "${op.to.port}".`
      );
    }
    const source = parseNodeKey(op.from.nodeKey);
    const target = parseNodeKey(op.to.nodeKey);
    const connect = op.op === 'connect';
    const write = rule.write;

    if (write.entity === 'orchestrator') {
      const current = this.db.blueprint.getPolicy(scopeId).orchestratorProfileId ?? null;
      if (connect) setOrchestrator(target.id);
      else if (current === target.id) setOrchestrator(null);
      return;
    }

    if (write.entity === 'step') {
      if (!op.workflowId) throw new ValidationError('Conexões entre etapas precisam do workflow.');
      const wf = this.requireInScope('workflow', op.workflowId, channelId) as WorkflowDefinition;
      const prefix = `${op.workflowId}:`;
      const fromKey = source.id.startsWith(prefix) ? source.id.slice(prefix.length) : source.id;
      const toKey = target.id.startsWith(prefix) ? target.id.slice(prefix.length) : target.id;
      const steps = clone(wf.steps);
      const to = steps.find(s => s.key === toKey);
      if (!to || !steps.some(s => s.key === fromKey))
        throw new NotFoundError('WorkflowStep', `${fromKey} → ${toKey}`);
      if (fromKey === toKey) throw new ValidationError('Uma etapa não pode depender de si mesma.');
      to.dependsOnStepKeys = connect
        ? [...new Set([...to.dependsOnStepKeys, fromKey])]
        : to.dependsOnStepKeys.filter(k => k !== fromKey);
      const cycle = findStepCycle(steps);
      if (cycle) {
        throw new ValidationError(
          `Essa conexão cria um ciclo (${cycle.join(' → ')}). Para revisões repetidas use o limite de revisões da etapa.`
        );
      }
      updateEntity('workflow', op.workflowId, { steps }, connect ? 'connect' : 'disconnect');
      return;
    }

    const entityId = target.id;
    const value = connect ? source.id : undefined;
    if (!connect) {
      const current = this.getEntity(write.entity, entityId) as unknown as Record<
        string,
        unknown
      > | null;
      if (!current || current[write.field] !== source.id) return; // nothing to remove
    }
    if (write.entity === 'agent' && write.field === 'supervisorProfileId' && connect) {
      if (source.id === entityId)
        throw new ValidationError('Um agente não pode supervisionar a si mesmo.');
      const agents = this.org
        .listAgentProfiles({ includeInactive: false })
        .map(a => (a.id === entityId ? { ...a, supervisorProfileId: source.id } : a));
      const cycle = findSupervisorCycle(agents);
      if (cycle) {
        const names = cycle.map(id => agents.find(a => a.id === id)?.name ?? id);
        throw new ValidationError(`Hierarquia circular: ${names.join(' → ')}.`);
      }
    }
    updateEntity(
      write.entity,
      entityId,
      { [write.field]: value },
      connect ? 'connect' : 'disconnect'
    );
  }

  /** Errors that must never be committed (warnings are shown, not blocking). */
  private assertStructureValid(scopeId: string, channelId: string | undefined): void {
    const agents = this.org
      .listAgentProfiles({ includeInactive: false })
      .filter(a => (a.channelId ?? null) === (channelId ?? null));
    const cycle = findSupervisorCycle(agents);
    if (cycle) {
      const names = cycle.map(id => agents.find(a => a.id === id)?.name ?? id);
      throw new ValidationError(`Hierarquia circular: ${names.join(' → ')}.`);
    }
    void scopeId;
  }
}
