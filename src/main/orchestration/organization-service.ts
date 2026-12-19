/**
 * Organization Service — AI MANSION
 * Coordinates Departments, Organizational Roles, Agent Profiles, Projects, Workflows,
 * restrictive permission intersections, and eligible agent selection without duplicating adapters.
 */

import type {
  AdapterPublicInfo,
  AgentAvailability,
  Department,
  DepartmentInput,
  OrganizationalAgentInput,
  OrganizationalAgentProfile,
  OrganizationalAgentRuntimeState,
  OrganizationalRole,
  OrganizationalRoleInput,
  OrganizationMonitoringSnapshot,
  PermissionSet,
  Project,
  ProjectInput,
  WorkSchedule,
  WorkflowDefinition,
  WorkflowInput,
  WorkflowStep,
} from '@shared/types';
import {
  departmentInputSchema,
  organizationalAgentInputSchema,
  organizationalRoleInputSchema,
  projectInputSchema,
  workflowInputSchema,
} from '@shared/schemas';
import { NotFoundError, ValidationError } from '@shared/utils';
import type { AdapterRegistry } from '../adapters';
import type { StructuredLogger } from '../observability/structured-logger';
import type { MansionDatabase } from '../persistence/database';
import { PathValidator } from '../security/path-validator';
import type { PermissionManager } from '../security/permission-manager';
import { PromptManager } from './prompt-manager';
import { findDependencyCycle } from './task-graph';
import { isPathInside } from '../channels/channel-scope';

export interface OrganizationServiceOptions {
  database: MansionDatabase;
  registry: AdapterRegistry;
  permissionManager?: PermissionManager;
  pathValidator?: PathValidator;
  logger?: StructuredLogger;
  allowedRoots?: string[];
  /** Root holding every channel workspace (ADR-013); global agents never receive paths in it. */
  channelWorkspacesRoot?: string;
  additionalProtectedPaths?: string[];
  /** Library folder every agent may read, and the text that presents it in prompts. */
  sharedLibrary?: { root: string; promptLayer: () => string | null };
}

export class OrganizationService {
  private readonly database: MansionDatabase;
  private readonly registry: AdapterRegistry;
  private readonly permissionManager?: PermissionManager;
  private readonly pathValidator: PathValidator;
  private readonly logger?: StructuredLogger;
  private readonly allowedRoots: string[];
  private readonly channelWorkspacesRoot?: string;
  private readonly additionalProtectedPaths: string[];
  private readonly libraryRoot?: string;
  readonly prompts: PromptManager;

  constructor(options: OrganizationServiceOptions) {
    this.database = options.database;
    this.registry = options.registry;
    this.permissionManager = options.permissionManager;
    this.pathValidator = options.pathValidator ?? new PathValidator(options.logger);
    this.logger = options.logger;
    this.allowedRoots = options.allowedRoots ?? [];
    this.channelWorkspacesRoot = options.channelWorkspacesRoot;
    this.additionalProtectedPaths = options.additionalProtectedPaths ?? [];
    this.libraryRoot = options.sharedLibrary?.root;
    this.prompts = new PromptManager(options.database, options.sharedLibrary?.promptLayer);
  }

  // ============================================================================
  // Departments
  // ============================================================================

  listDepartments(includeInactive = true): Department[] {
    return this.database.org.listDepartments(includeInactive);
  }

  saveDepartment(raw: DepartmentInput): Department {
    const parsed = departmentInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Departamento inválido');
    }

    if (
      parsed.data.settings.allowedWorkspaceRoots &&
      parsed.data.settings.allowedWorkspaceRoots.length > 0
    ) {
      this.validateWorkspaceRoots(parsed.data.settings.allowedWorkspaceRoots);
    }

    const saved = this.database.org.saveDepartment(parsed.data);
    this.audit('department_saved', undefined, { departmentId: saved.id, name: saved.name });
    return saved;
  }

  setDepartmentActive(id: string, active: boolean): Department {
    const updated = this.database.org.setDepartmentActive(id, active);
    this.audit('department_active_changed', undefined, { departmentId: id, active });
    return updated;
  }

  deleteDepartment(id: string): boolean {
    const removed = this.database.org.deleteDepartment(id);
    if (removed) {
      this.audit('department_deleted', undefined, { departmentId: id });
    }
    return removed;
  }

  // ============================================================================
  // Roles
  // ============================================================================

  listRoles(includeInactive = true): OrganizationalRole[] {
    return this.database.org.listRoles(includeInactive);
  }

  saveRole(raw: OrganizationalRoleInput): OrganizationalRole {
    const parsed = organizationalRoleInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Cargo inválido');
    }

    const saved = this.database.org.saveRole(parsed.data);

    // Record initial/changed role system prompt version automatically when provided
    const latest = this.prompts.getLatestVersion('role', saved.id);
    if (
      parsed.data.systemInstructions.trim().length > 0 &&
      latest?.content !== parsed.data.systemInstructions
    ) {
      this.prompts.saveVersion({
        scope: 'role',
        targetId: saved.id,
        content: parsed.data.systemInstructions,
        changeSummary: latest ? 'Atualização do cargo' : 'Prompt inicial do cargo',
        author: 'master',
      });
    }

    this.audit('role_saved', undefined, { roleId: saved.id, name: saved.name });
    return saved;
  }

  setRoleActive(id: string, active: boolean): OrganizationalRole {
    const updated = this.database.org.setRoleActive(id, active);
    this.audit('role_active_changed', undefined, { roleId: id, active });
    return updated;
  }

  cloneRole(id: string, newName?: string): OrganizationalRole {
    const cloned = this.database.org.cloneRole(id, newName);
    if (cloned.systemInstructions.trim().length > 0) {
      this.prompts.saveVersion({
        scope: 'role',
        targetId: cloned.id,
        content: cloned.systemInstructions,
        changeSummary: `Clonado de "${id}"`,
        author: 'master',
      });
    }
    this.audit('role_cloned', undefined, {
      sourceRoleId: id,
      roleId: cloned.id,
      name: cloned.name,
    });
    return cloned;
  }

  deleteRole(id: string): boolean {
    const removed = this.database.org.deleteRole(id);
    if (removed) {
      this.audit('role_deleted', undefined, { roleId: id });
    }
    return removed;
  }

  // ============================================================================
  // Agent Profiles (strictly distinct from provider adapter & visual Character)
  // ============================================================================

  listAgentProfiles(filter?: {
    departmentId?: string;
    roleId?: string;
    includeInactive?: boolean;
  }): OrganizationalAgentProfile[] {
    return this.database.org.listAgentProfiles(filter);
  }

  saveAgentProfile(raw: OrganizationalAgentInput): OrganizationalAgentProfile {
    const parsed = organizationalAgentInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Perfil de agente inválido');
    }

    // ADR-012: an agent runs on an account. When one is given it is the source of truth and the
    // runtime instance id is derived from it (the account may not be connected yet: that is a
    // state shown to the user, not a reason to refuse the agent).
    const input = { ...parsed.data };
    if (input.providerConfigId) {
      const account = this.database.central.getProviderConfig(input.providerConfigId);
      if (!account) {
        throw new ValidationError(`Conta "${input.providerConfigId}" não existe.`);
      }
      input.providerAdapterId = account.adapterId;
    } else {
      const adapter = this.registry.getAdapter(input.providerAdapterId);
      const knownAccountAdapter = this.database.central
        .listProviderConfigs()
        .some(c => c.adapterId === input.providerAdapterId);
      const knownAdapterIds = new Set(['hermes', 'codex', 'ollama', 'lmstudio', 'mock']);
      if (!adapter && !knownAccountAdapter && !knownAdapterIds.has(input.providerAdapterId)) {
        throw new ValidationError(
          `Provedor/adaptador "${input.providerAdapterId}" não é reconhecido pelo AdapterRegistry.`
        );
      }
    }

    const saved = this.database.org.saveAgentProfile(input);

    const latest = this.prompts.getLatestVersion('agent', saved.id);
    if (input.systemPrompt.trim().length > 0 && latest?.content !== input.systemPrompt) {
      this.prompts.saveVersion({
        scope: 'agent',
        targetId: saved.id,
        content: input.systemPrompt,
        changeSummary: latest ? 'Atualização do perfil de agente' : 'Prompt inicial do agente',
        author: 'master',
      });
    }

    this.audit('agent_profile_saved', saved.providerAdapterId, {
      profileId: saved.id,
      name: saved.name,
      roleId: saved.roleId,
      departmentId: saved.departmentId,
      characterId: saved.characterId,
    });
    return saved;
  }

  updateAgentProfile(
    id: string,
    patch: Partial<
      Omit<OrganizationalAgentInput, 'workstationId'> & { workstationId?: string | null }
    >
  ): OrganizationalAgentProfile {
    const existing = this.database.org.getAgentProfile(id);
    if (!existing) {
      throw new NotFoundError('OrganizationalAgentProfile', id);
    }
    const merged: OrganizationalAgentInput = {
      ...existing,
      ...patch,
      id: existing.id,
      workstationId:
        patch.workstationId === null ? undefined : (patch.workstationId ?? existing.workstationId),
    };
    return this.saveAgentProfile(merged);
  }

  setAgentAvailability(id: string, availability: AgentAvailability): OrganizationalAgentProfile {
    const updated = this.database.org.setAgentProfileAvailability(id, availability);
    this.audit('agent_profile_availability', updated.providerAdapterId, {
      profileId: id,
      availability,
    });
    return updated;
  }

  setAgentActive(id: string, active: boolean): OrganizationalAgentProfile {
    const updated = this.database.org.setAgentProfileActive(id, active);
    this.audit('agent_profile_active_changed', updated.providerAdapterId, {
      profileId: id,
      active,
    });
    return updated;
  }

  deleteAgentProfile(id: string): boolean {
    const removed = this.database.org.deleteAgentProfile(id);
    if (removed) {
      this.audit('agent_profile_deleted', undefined, { profileId: id });
    }
    return removed;
  }

  // ============================================================================
  // Effective Permission Intersection (Role NEVER elevates permissions!)
  // ============================================================================

  computeEffectivePermissions(
    agentProfileId: string,
    projectWorkspaceRoot?: string
  ): PermissionSet {
    const profile = this.database.org.getAgentProfile(agentProfileId);
    if (!profile) {
      throw new NotFoundError('OrganizationalAgentProfile', agentProfileId);
    }

    const role = profile.roleId ? this.database.org.getRole(profile.roleId) : null;
    const dept = profile.departmentId
      ? this.database.org.getDepartment(profile.departmentId)
      : null;
    const basePolicy = this.permissionManager?.loadProfile(profile.providerAdapterId).permissions;

    const intersectLists = (a?: string[], b?: string[], c?: string[]): string[] | undefined => {
      const lists = [a, b, c].filter(
        (lst): lst is string[] => Array.isArray(lst) && lst.length > 0
      );
      if (lists.length === 0) return undefined;
      return lists.reduce((acc, next) => acc.filter(item => next.includes(item)));
    };

    const unionLists = (...lists: Array<string[] | undefined>): string[] | undefined => {
      const merged = new Set<string>();
      for (const l of lists) {
        if (!l) continue;
        for (const item of l) merged.add(item);
      }
      return merged.size > 0 ? Array.from(merged) : undefined;
    };

    // Tools: intersection of adapter baseline (if configured), role allowedTools/permissionBaseline, and profile tools/permissions
    const roleAllowedTools =
      role &&
      (role.allowedTools.length > 0 || (role.permissionBaseline.allowTools?.length ?? 0) > 0)
        ? unionLists(role.allowedTools, role.permissionBaseline.allowTools)
        : undefined;
    const profileAllowedTools =
      profile.tools.length > 0 || (profile.permissions.allowTools?.length ?? 0) > 0
        ? unionLists(profile.tools, profile.permissions.allowTools)
        : undefined;

    const effectiveAllowToolsBase = intersectLists(
      basePolicy?.allowTools?.filter(
        t => !t.startsWith('orchestration:') && !t.startsWith('agent:') && !t.startsWith('world:')
      ),
      roleAllowedTools,
      profileAllowedTools
    );
    const systemPermittedTools = (basePolicy?.allowTools ?? []).filter(
      t => t.startsWith('orchestration:') || t.startsWith('agent:') || t.startsWith('world:')
    );
    const effectiveAllowTools =
      effectiveAllowToolsBase !== undefined || systemPermittedTools.length > 0
        ? Array.from(new Set([...systemPermittedTools, ...(effectiveAllowToolsBase ?? [])]))
        : undefined;
    const effectiveDenyTools = unionLists(
      basePolicy?.denyTools,
      role?.permissionBaseline.denyTools,
      profile.permissions.denyTools
    );

    // ADR-013: a channel agent's ceiling is its channel workspace, never the global roots; a global
    // agent's roots never include a channel workspace.
    const channel = profile.channelId ? this.database.channels.getChannel(profile.channelId) : null;
    if (profile.channelId && !channel) {
      throw new NotFoundError('Channel', profile.channelId);
    }
    const scopeRoots = (roots: string[]): string[] =>
      channel
        ? roots.filter(r => isPathInside(channel.workspaceRoot, r))
        : this.channelWorkspacesRoot
          ? roots.filter(r => !isPathInside(this.channelWorkspacesRoot as string, r))
          : roots;
    const baseRead = channel
      ? [channel.workspaceRoot]
      : scopeRoots(basePolicy?.allowRead?.length ? basePolicy.allowRead : this.allowedRoots);
    const deptRoots = dept?.settings.allowedWorkspaceRoots;
    // Folders the Master chose for the project, department or agent count as much as the workspace.
    const chosen = [projectWorkspaceRoot, ...(deptRoots ?? []), profile.workingDirectory].filter(
      (r): r is string => typeof r === 'string' && r.trim().length > 0
    );
    const readCeiling = channel ? baseRead : [...baseRead, ...chosen];
    const candidateRead = projectWorkspaceRoot
      ? [projectWorkspaceRoot]
      : profile.permissions.allowRead?.length
        ? profile.permissions.allowRead
        : deptRoots?.length
          ? deptRoots
          : role?.permissionBaseline.allowRead;

    const effectiveAllowRead = scopeRoots(
      this.filterAllowedRoots(candidateRead?.length ? candidateRead : readCeiling, readCeiling)
    );
    // The one folder shared by every team and channel (the Master's decision, 2026-12-19).
    if (this.libraryRoot && !effectiveAllowRead.includes(this.libraryRoot)) {
      effectiveAllowRead.push(this.libraryRoot);
    }

    const candidateWrite = projectWorkspaceRoot
      ? [projectWorkspaceRoot]
      : profile.permissions.allowWrite?.length
        ? profile.permissions.allowWrite
        : role?.permissionBaseline.allowWrite;
    const baseWriteCeiling = channel
      ? baseRead
      : basePolicy?.allowWrite?.length
        ? scopeRoots([...basePolicy.allowWrite, ...chosen])
        : readCeiling;
    const effectiveAllowWrite = candidateWrite?.length
      ? scopeRoots(this.filterAllowedRoots(candidateWrite, baseWriteCeiling))
      : undefined;

    const effectiveAllowCommands = intersectLists(
      basePolicy?.allowCommands,
      role?.permissionBaseline.allowCommands,
      profile.permissions.allowCommands
    );

    const denyAllNetwork =
      Boolean(basePolicy?.denyAllNetwork) ||
      Boolean(role?.permissionBaseline.denyAllNetwork) ||
      Boolean(profile.permissions.denyAllNetwork);

    return {
      allowRead: effectiveAllowRead,
      allowWrite: effectiveAllowWrite,
      denyPaths: unionLists(
        basePolicy?.denyPaths,
        role?.permissionBaseline.denyPaths,
        profile.permissions.denyPaths,
        // A global agent whose roots contain the channel workspaces still cannot reach them.
        !channel && this.channelWorkspacesRoot ? [this.channelWorkspacesRoot] : undefined
      ),
      allowCommands: effectiveAllowCommands,
      denyCommands: unionLists(
        basePolicy?.denyCommands,
        role?.permissionBaseline.denyCommands,
        profile.permissions.denyCommands
      ),
      allowDomains: denyAllNetwork
        ? []
        : intersectLists(
            basePolicy?.allowDomains,
            role?.permissionBaseline.allowDomains,
            profile.permissions.allowDomains
          ),
      allowPorts: denyAllNetwork ? [] : profile.permissions.allowPorts,
      denyAllNetwork,
      allowTools: effectiveAllowTools,
      denyTools: effectiveDenyTools,
    };
  }

  // ============================================================================
  // Workflows & Templates
  // ============================================================================

  listWorkflows(includeInactive = true): WorkflowDefinition[] {
    return this.database.org.listWorkflows(includeInactive);
  }

  getWorkflow(id: string): WorkflowDefinition | null {
    return this.database.org.getWorkflow(id);
  }

  saveWorkflow(raw: WorkflowInput): WorkflowDefinition {
    const parsed = workflowInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Definição de workflow inválida'
      );
    }

    const stepKeys = new Set<string>();
    for (const step of parsed.data.steps) {
      if (stepKeys.has(step.key)) {
        throw new ValidationError(`Chave de etapa duplicada no workflow: "${step.key}"`);
      }
      stepKeys.add(step.key);
    }

    for (const step of parsed.data.steps) {
      for (const dep of step.dependsOnStepKeys) {
        if (!stepKeys.has(dep)) {
          throw new ValidationError(`Etapa "${step.key}" depende da etapa inexistente "${dep}"`);
        }
      }
      if (step.assigneeType === 'agent_profile') {
        if (!step.assigneeProfileId) {
          throw new ValidationError(
            `Etapa "${step.key}" requer assigneeProfileId quando assigneeType="agent_profile"`
          );
        }
        if (!this.database.org.getAgentProfile(step.assigneeProfileId)) {
          throw new NotFoundError('OrganizationalAgentProfile', step.assigneeProfileId);
        }
      } else {
        if (!step.roleId) {
          throw new ValidationError(`Etapa "${step.key}" requer roleId quando assigneeType="role"`);
        }
        if (!this.database.org.getRole(step.roleId)) {
          throw new NotFoundError('OrganizationalRole', step.roleId);
        }
      }
      if (
        step.supervisorProfileId &&
        !this.database.org.getAgentProfile(step.supervisorProfileId)
      ) {
        throw new NotFoundError('SupervisorAgentProfile', step.supervisorProfileId);
      }
    }

    const cycle = findDependencyCycle(
      parsed.data.steps.map(s => ({ id: s.key, dependencies: s.dependsOnStepKeys }))
    );
    if (cycle) {
      throw new ValidationError(
        `Ciclo de dependências detectado no workflow: ${cycle.join(' -> ')}`
      );
    }

    const saved = this.database.org.saveWorkflow(parsed.data);
    this.audit('workflow_saved', undefined, {
      workflowId: saved.id,
      version: saved.currentVersion,
      steps: saved.steps.length,
      isTemplate: saved.isTemplate,
    });
    return saved;
  }

  cloneWorkflowTemplate(
    templateId: string,
    overrides?: { name?: string; departmentId?: string; isTemplate?: boolean }
  ): WorkflowDefinition {
    const cloned = this.database.org.cloneWorkflowTemplate(templateId, overrides);
    this.audit('workflow_cloned', undefined, { templateId, clonedId: cloned.id });
    return cloned;
  }

  setWorkflowActive(id: string, active: boolean): WorkflowDefinition {
    const updated = this.database.org.setWorkflowActive(id, active);
    this.audit('workflow_active_changed', undefined, { workflowId: id, active });
    return updated;
  }

  // ============================================================================
  // Projects
  // ============================================================================

  listProjects(): Project[] {
    return this.database.org.listProjects();
  }

  saveProject(raw: ProjectInput): Project {
    const parsed = projectInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Projeto inválido');
    }

    if (parsed.data.workspaceRoot) {
      // Channel projects are confined to their channel workspace by the repository (ADR-013).
      const channelRoot = parsed.data.channelId
        ? this.database.channels.getChannel(parsed.data.channelId)?.workspaceRoot
        : undefined;
      this.validateWorkspaceRoots(
        [parsed.data.workspaceRoot],
        channelRoot ? [channelRoot] : undefined
      );
    }

    const existing = parsed.data.id ? this.database.org.getProject(parsed.data.id) : null;
    const wf = parsed.data.workflowId
      ? this.database.org.getWorkflow(parsed.data.workflowId)
      : null;

    const saved = this.database.org.saveProject({
      ...parsed.data,
      workflowVersion: wf?.currentVersion ?? existing?.workflowVersion,
      deliverableSummary: existing?.deliverableSummary,
      activeWorkflowRunId: existing?.activeWorkflowRunId,
      startedAt: existing?.startedAt,
      completedAt: existing?.completedAt,
    });

    this.audit('project_saved', undefined, {
      projectId: saved.id,
      name: saved.name,
      workflowId: saved.workflowId,
    });
    return saved;
  }

  // ============================================================================
  // Eligible Agent Selection for Step / Role Assignment
  // ============================================================================

  selectEligibleAgentForStep(params: {
    step: WorkflowStep;
    departmentId?: string;
    activeProfileLoad: ReadonlyMap<string, number>;
    excludeProfileIds?: ReadonlySet<string>;
    projectMemberProfileIds?: string[];
    /** ADR-013: only agents of this channel are eligible (undefined/null = only global agents) */
    channelId?: string | null;
  }): {
    profile: OrganizationalAgentProfile | null;
    reason?: string;
  } {
    const { step, departmentId, activeProfileLoad, excludeProfileIds, projectMemberProfileIds } =
      params;
    const scopeChannelId = params.channelId ?? null;
    const publicInfos = new Map(this.registry.listPublicInfo().map(info => [info.id, info]));
    const rolesById = new Map(this.database.org.listRoles(true).map(r => [r.id, r]));

    const evaluateCandidate = (
      profile: OrganizationalAgentProfile,
      role: OrganizationalRole | null
    ): { eligible: boolean; reason?: string; score: number } => {
      if ((profile.channelId ?? null) !== scopeChannelId) {
        return {
          eligible: false,
          reason: `Agente "${profile.name}" pertence a ${profile.channelId ? `outro canal (${profile.channelId})` : 'escopo global'} e não pode atuar ${scopeChannelId ? `no canal ${scopeChannelId}` : 'fora de canal'}.`,
          score: 0,
        };
      }
      if (!profile.active) {
        return { eligible: false, reason: `Agente "${profile.name}" está inativo.`, score: 0 };
      }
      if (profile.availability === 'disabled' || profile.availability === 'offline') {
        return {
          eligible: false,
          reason: `Agente "${profile.name}" está ${profile.availability}.`,
          score: 0,
        };
      }
      if (excludeProfileIds?.has(profile.id)) {
        return {
          eligible: false,
          reason: `Agente "${profile.name}" excluído da tentativa.`,
          score: 0,
        };
      }

      const adapterInfo: AdapterPublicInfo | undefined = publicInfos.get(profile.providerAdapterId);
      if (!adapterInfo?.healthy) {
        return {
          eligible: false,
          reason: `Provedor "${profile.providerAdapterId}" do agente "${profile.name}" está indisponível.`,
          score: 0,
        };
      }

      const load = activeProfileLoad.get(profile.id) ?? 0;
      if (load >= profile.executionLimits.maxConcurrentTasks) {
        return {
          eligible: false,
          reason: `Agente "${profile.name}" atingiu o limite de concorrência (${profile.executionLimits.maxConcurrentTasks}).`,
          score: 0,
        };
      }

      if (
        this.permissionManager &&
        !this.permissionManager.check(profile.providerAdapterId, {
          type: 'tool_use',
          resource: 'orchestration:delegate',
        }).allowed
      ) {
        return {
          eligible: false,
          reason: `Provedor "${profile.providerAdapterId}" bloqueado por permissão para delegação.`,
          score: 0,
        };
      }

      if (role) {
        if (!role.active) {
          return { eligible: false, reason: `Cargo "${role.name}" está inativo.`, score: 0 };
        }
        const isReviewStep = step.stepType === 'review' || step.stepType === 'supervisor_approval';
        if (isReviewStep && role.canReviewDeliverables === false) {
          return {
            eligible: false,
            reason: `Cargo "${role.name}" não está habilitado para revisar entregas.`,
            score: 0,
          };
        }
        if (!isReviewStep && role.canReceiveTasks === false) {
          return {
            eligible: false,
            reason: `Cargo "${role.name}" não está habilitado para receber tarefas de execução.`,
            score: 0,
          };
        }

        // Strict adapter capability requirements declared on Cargo
        for (const cap of role.requiredCapabilities ?? []) {
          if (!adapterInfo.capabilities[cap]) {
            return {
              eligible: false,
              reason: `Agente "${profile.name}" (${adapterInfo.name}) não suporta a capacidade obrigatória "${cap}" do cargo "${role.name}".`,
              score: 0,
            };
          }
        }

        // Strict tool capability when role explicitly needs non-internal runtime tools
        const runtimeTools = role.allowedTools.filter(
          t => !t.startsWith('orchestration:') && !t.startsWith('agent:') && !t.startsWith('world:')
        );
        if (runtimeTools.length > 0 && !adapterInfo.capabilities.tools) {
          return {
            eligible: false,
            reason: `Cargo "${role.name}" exige ferramentas (${runtimeTools.join(', ')}), mas "${adapterInfo.name}" não suporta tools.`,
            score: 0,
          };
        }

        // Strict required skills match (case-insensitive)
        if (role.requiredSkills.length > 0) {
          const agentSkills = new Set(profile.skills.map(s => s.trim().toLowerCase()));
          const missingSkills = role.requiredSkills.filter(
            req => !agentSkills.has(req.trim().toLowerCase())
          );
          if (missingSkills.length > 0) {
            return {
              eligible: false,
              reason: `Agente "${profile.name}" não possui skill(s) obrigatória(s) do cargo "${role.name}": ${missingSkills.join(', ')}.`,
              score: 0,
            };
          }
        }
      }

      let score = 0;
      if (projectMemberProfileIds && projectMemberProfileIds.includes(profile.id)) score += 200;
      if (departmentId && profile.departmentId === departmentId) score += 100;
      if (step.expectedDeliverables && step.expectedDeliverables.length > 0) {
        if (adapterInfo.capabilities.fileOperations) score += 40;
      }
      if (adapterInfo.capabilities.tools) score += 15;
      if (role && role.recommendedSkills.length > 0) {
        const agentSkills = new Set(profile.skills.map(s => s.trim().toLowerCase()));
        for (const rec of role.recommendedSkills) {
          if (agentSkills.has(rec.trim().toLowerCase())) score += 8;
        }
      }
      score -= load * 25;
      return { eligible: true, score };
    };

    if (step.assigneeType === 'agent_profile' && step.assigneeProfileId) {
      const explicit = this.database.org.getAgentProfile(step.assigneeProfileId);
      const explicitRole = explicit?.roleId ? (rolesById.get(explicit.roleId) ?? null) : null;
      if (explicit) {
        const res = evaluateCandidate(explicit, explicitRole);
        if (res.eligible) {
          return { profile: explicit };
        }
        // Check step-level substitute profiles when primary is unavailable/ineligible
        const subReasons: string[] = res.reason ? [res.reason] : [];
        for (const subId of step.substituteProfileIds ?? []) {
          const sub = this.database.org.getAgentProfile(subId);
          if (!sub) continue;
          const subRole = sub.roleId ? (rolesById.get(sub.roleId) ?? null) : null;
          const subEval = evaluateCandidate(sub, subRole);
          if (subEval.eligible) {
            return { profile: sub };
          }
          if (subEval.reason) subReasons.push(subEval.reason);
        }
        return {
          profile: null,
          reason: subReasons[0] ?? `Agente "${step.assigneeProfileId}" indisponível.`,
        };
      }
      return {
        profile: null,
        reason: `Agente organizacional "${step.assigneeProfileId}" não encontrado.`,
      };
    }

    const primaryRole = step.roleId ? (rolesById.get(step.roleId) ?? null) : null;
    if (step.roleId && primaryRole && !primaryRole.active) {
      // Check substitute roles if primary role is deactivated
      const subRoles = (primaryRole.substituteRoleIds ?? [])
        .map(id => rolesById.get(id))
        .filter((r): r is OrganizationalRole => Boolean(r?.active));
      if (subRoles.length === 0) {
        return {
          profile: null,
          reason: `Cargo "${primaryRole.name}" está inativo e sem cargo substituto ativo.`,
        };
      }
    }

    const roleSearchOrder: Array<{ roleId?: string; roleObj: OrganizationalRole | null }> = [
      { roleId: step.roleId, roleObj: primaryRole },
      ...(primaryRole?.substituteRoleIds ?? []).map(subRoleId => ({
        roleId: subRoleId,
        roleObj: rolesById.get(subRoleId) ?? null,
      })),
    ];

    const failureReasons: string[] = [];
    for (const entry of roleSearchOrder) {
      const candidates = this.database.org.listAgentProfiles({
        roleId: entry.roleId,
        includeInactive: false,
      });
      if (candidates.length === 0) {
        continue;
      }

      const evaluated = candidates
        .map(profile => ({
          profile,
          evalResult: evaluateCandidate(profile, entry.roleObj),
        }))
        .sort((a, b) => b.evalResult.score - a.evalResult.score);

      const winner = evaluated.find(e => e.evalResult.eligible);
      if (winner) {
        return { profile: winner.profile };
      }

      for (const e of evaluated) {
        if (e.evalResult.reason) failureReasons.push(e.evalResult.reason);
      }
    }

    return {
      profile: null,
      reason:
        failureReasons[0] ??
        `Nenhum agente organizacional elegível compatível para o cargo "${primaryRole?.name ?? step.roleId ?? 'indefinido'}".`,
    };
  }

  // ============================================================================
  // Monitoring Snapshot
  // ============================================================================

  getMonitoringSnapshot(
    activeRunsByProfile: ReadonlyMap<string, number>
  ): OrganizationMonitoringSnapshot {
    const departments = this.database.org.listDepartments(true);
    const roles = this.database.org.listRoles(true);
    const profiles = this.database.org.listAgentProfiles({ includeInactive: true });
    const workflows = this.database.org.listWorkflows(true);
    const projects = this.database.org.listProjects();
    const handoffs = this.database.org.listHandoffs({ limit: 200 });
    const reviews = this.database.org.listReviewDecisions({ limit: 200 });
    const deliverables = this.database.org.listDeliverableVersions({ limit: 200 });
    const schedules: WorkSchedule[] = this.database.org.listSchedules(false);
    const scheduleExecutions = this.database.org.listScheduleExecutions(undefined, 100);
    const tasks = this.database.listTasks();

    const deptMap = new Map(departments.map(d => [d.id, d.name]));
    const roleMap = new Map(roles.map(r => [r.id, r.name]));
    const adapterMap = new Map(this.registry.listPublicInfo().map(a => [a.id, a]));

    const agentProfiles: OrganizationalAgentRuntimeState[] = profiles.map(profile => {
      const adapterInfo = adapterMap.get(profile.providerAdapterId);
      const activeTaskCount = activeRunsByProfile.get(profile.id) ?? 0;
      const providerHealthy = Boolean(adapterInfo?.healthy);

      let effectiveAvailability: AgentAvailability = profile.availability;
      if (!profile.active || profile.availability === 'disabled') {
        effectiveAvailability = 'disabled';
      } else if (!providerHealthy || profile.availability === 'offline') {
        effectiveAvailability = 'offline';
      } else if (activeTaskCount > 0) {
        effectiveAvailability = 'busy';
      } else {
        effectiveAvailability = 'available';
      }

      return {
        profile,
        roleName: profile.roleId ? roleMap.get(profile.roleId) : undefined,
        departmentName: profile.departmentId ? deptMap.get(profile.departmentId) : undefined,
        providerHealthy,
        providerStatus: adapterInfo?.status ?? 'disconnected',
        activeTaskCount,
        effectiveAvailability,
      };
    });

    const tasksById = new Map(tasks.map(t => [t.id, t]));
    const pendingTasks = tasks.filter(
      t => t.status === 'pending' || t.status === 'assigned'
    ).length;
    const runningTasks = tasks.filter(t => t.status === 'running').length;
    const blockedTasks = tasks.filter(t => {
      if (t.status !== 'pending' && t.status !== 'assigned') return false;
      return t.dependencies.some(depId => tasksById.get(depId)?.status !== 'completed');
    }).length;
    const pendingReviews = tasks.filter(
      t =>
        t.status === 'waiting_approval' ||
        t.reviewStatus === 'pending_review' ||
        t.reviewStatus === 'escalated'
    ).length;
    const interruptedWorkflows = tasks.filter(
      t => t.status === 'failed' && t.metadata.recoveredFromCrash === true
    ).length;
    const escalatedOrFailed = tasks.filter(
      t => t.status === 'failed' || t.status === 'rejected' || t.reviewStatus === 'escalated'
    ).length;
    const availabilityBlockedTasks = tasks.filter(
      t =>
        (t.status === 'pending' || t.status === 'assigned') &&
        Boolean(t.waitingAvailabilityReason ?? t.metadata.waitingAvailabilityReason)
    ).length;

    return {
      departments,
      roles,
      agentProfiles,
      workflows,
      projects,
      handoffs,
      reviews,
      deliverables,
      schedules,
      scheduleExecutions,
      metrics: {
        availableProfiles: agentProfiles.filter(a => a.effectiveAvailability === 'available')
          .length,
        busyProfiles: agentProfiles.filter(a => a.effectiveAvailability === 'busy').length,
        unavailableProfiles: agentProfiles.filter(
          a => a.effectiveAvailability === 'offline' || a.effectiveAvailability === 'disabled'
        ).length,
        pendingTasks,
        runningTasks,
        blockedTasks,
        pendingReviews,
        interruptedWorkflows,
        escalatedOrFailed,
        availabilityBlockedTasks,
      },
    };
  }

  // ============================================================================
  // Helpers
  // ============================================================================

  private validateWorkspaceRoots(roots: string[], ceiling?: string[]): void {
    for (const root of roots) {
      if (
        !ceiling &&
        this.channelWorkspacesRoot &&
        isPathInside(this.channelWorkspacesRoot, root)
      ) {
        throw new ValidationError(
          `Diretório de trabalho rejeitado: "${root}" pertence ao workspace de um canal.`
        );
      }
      const check = this.pathValidator.validatePath(root, {
        // The Master may pick any folder; only Windows' own folders stay refused.
        allowedRoots: ceiling?.length ? ceiling : [root],
        additionalProtectedPaths: this.additionalProtectedPaths,
        allowNonExistent: true,
      });
      if (!check.safe) {
        throw new ValidationError(
          check.violation === 'protected_path'
            ? `A pasta "${root}" é do Windows ou de programas instalados. Por segurança, escolha outra.`
            : `Diretório rejeitado ("${root}"): ${check.reason ?? check.violation}`
        );
      }
    }
  }

  private filterAllowedRoots(candidates: string[] | undefined, ceiling: string[]): string[] {
    if (!candidates || candidates.length === 0) return [];
    return candidates.filter(candidate => {
      const check = this.pathValidator.validatePath(candidate, {
        allowedRoots: ceiling.length > 0 ? ceiling : [candidate],
        additionalProtectedPaths: this.additionalProtectedPaths,
        allowNonExistent: true,
      });
      return check.safe;
    });
  }

  private audit(
    action: string,
    agentId: string | undefined,
    payload: Record<string, unknown>
  ): void {
    this.logger?.info({ action, agentId, payload });
    try {
      this.database.appendAuditLog({
        component: 'organization-service',
        action,
        agentId,
        payload,
      });
    } catch {
      // Never throw on audit sink failure
    }
  }
}

export type { DepartmentInput, OrganizationalRoleInput, OrganizationalAgentInput, WorkflowInput };
