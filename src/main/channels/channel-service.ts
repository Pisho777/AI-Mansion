/**
 * ChannelService — application layer of the Video Production Farm channels (ADR-013).
 *
 * Owns: channel lifecycle + workspace folders, authorized accounts, tool grants, channel memory,
 * channel teams (agent instances), and the Global Farm Orchestrator's metadata-only view.
 * Uses the existing OrganizationService/OrchestratorEngine; it is not a second orchestrator.
 */
import type {
  Channel,
  ChannelContentAccessGrant,
  ChannelInput,
  ChannelKnowledgeEntry,
  ChannelKnowledgeInput,
  ChannelStatus,
  ChannelToolGrant,
  DeliverableVersion,
  FarmChannelSummary,
  FarmOverviewSnapshot,
  OrganizationalAgentInput,
  OrganizationalAgentProfile,
  Project,
  Task,
  WorkflowDefinition,
} from '@shared/types';
import { NotFoundError, ValidationError } from '@shared/utils';
import type { MansionDatabase } from '../persistence/database';
import type { OrganizationService } from '../orchestration/organization-service';
import { FARM_TOOL_CATALOG, getFarmTool } from '../farm-tools/tool-catalog';
import { buildVideoPipelineWorkflow } from '../farm/video-pipeline';
import { ChannelScopeError } from './channel-scope';
import type { ChannelWorkspaceManager } from './channel-workspace';

export interface ChannelServiceOptions {
  database: MansionDatabase;
  workspaces: ChannelWorkspaceManager;
  organizationService: OrganizationService;
}

export interface ChannelContentView {
  channel: Channel;
  projects: Project[];
  tasks: Task[];
  deliverables: DeliverableVersion[];
  knowledge: ChannelKnowledgeEntry[];
}

export class ChannelService {
  private readonly db: MansionDatabase;
  private readonly workspaces: ChannelWorkspaceManager;
  private readonly org: OrganizationService;

  constructor(options: ChannelServiceOptions) {
    this.db = options.database;
    this.workspaces = options.workspaces;
    this.org = options.organizationService;
  }

  private audit(action: string, channelId: string | undefined, payload: unknown): void {
    this.db.appendAuditLog({ component: 'channels', action, channelId, payload });
  }

  // --------------------------------------------------------------------------
  // Channels
  // --------------------------------------------------------------------------

  listChannels(includeArchived = true): Channel[] {
    return this.db.channels.listChannels(includeArchived);
  }

  getChannel(channelId: string): Channel {
    return this.db.channels.requireChannel(channelId);
  }

  saveChannel(input: ChannelInput): Channel {
    const isNew = !input.id || !this.db.channels.getChannel(input.id);
    const channel = this.db.channels.saveChannel(input, id => this.workspaces.channelRoot(id));
    this.workspaces.ensure(channel.id);
    this.audit(isNew ? 'channel_created' : 'channel_updated', channel.id, {
      name: channel.name,
      slug: channel.slug,
      status: channel.status,
    });
    return channel;
  }

  setChannelStatus(channelId: string, status: ChannelStatus): Channel {
    const channel = this.db.channels.setChannelStatus(channelId, status);
    this.audit('channel_status_changed', channelId, { status });
    return channel;
  }

  // --------------------------------------------------------------------------
  // Accounts and tools
  // --------------------------------------------------------------------------

  grantAccount(channelId: string, providerConfigId: string): void {
    this.db.channels.grantAccount(channelId, providerConfigId);
    this.audit('channel_account_granted', channelId, { providerConfigId });
  }

  revokeAccount(channelId: string, providerConfigId: string): boolean {
    const removed = this.db.channels.revokeAccount(channelId, providerConfigId);
    if (removed) this.audit('channel_account_revoked', channelId, { providerConfigId });
    return removed;
  }

  setToolGrant(
    channelId: string,
    toolId: string,
    enabled: boolean,
    config: Record<string, string | number | boolean> = {}
  ): ChannelToolGrant {
    const tool = getFarmTool(toolId);
    if (!tool) throw new ValidationError(`Ferramenta desconhecida: ${toolId}`);
    for (const key of Object.keys(config)) {
      if (!tool.configKeys.includes(key)) {
        throw new ValidationError(`A ferramenta ${toolId} não aceita a configuração "${key}".`);
      }
    }
    const grant = this.db.channels.setToolGrant(channelId, toolId, enabled, config);
    this.audit('channel_tool_grant_changed', channelId, { toolId, enabled });
    return grant;
  }

  /**
   * Tools an agent may receive for a task: what its role needs (or the agent lists), intersected
   * with what the channel enabled. Default deny.
   */
  resolveAgentFarmTools(channelId: string, profileId: string): string[] {
    const profile = this.requireAgentOfChannel(channelId, profileId);
    const role = profile.roleId ? this.db.org.getRole(profile.roleId) : null;
    const wanted = new Set(
      [...(role?.farmTools ?? []), ...profile.tools].filter(t => getFarmTool(t) !== undefined)
    );
    const enabled = this.db.channels.enabledToolIds(channelId);
    return [...wanted].filter(t => enabled.has(t)).sort();
  }

  // --------------------------------------------------------------------------
  // Knowledge / memory
  // --------------------------------------------------------------------------

  saveKnowledge(channelId: string, input: ChannelKnowledgeInput): ChannelKnowledgeEntry {
    const entry = this.db.channels.saveKnowledge(channelId, input);
    this.audit('channel_knowledge_saved', channelId, { entryId: entry.id, kind: entry.kind });
    return entry;
  }

  listKnowledge(channelId: string): ChannelKnowledgeEntry[] {
    this.db.channels.requireChannel(channelId);
    return this.db.channels.listKnowledge(channelId);
  }

  // --------------------------------------------------------------------------
  // Teams (agent instances of a channel)
  // --------------------------------------------------------------------------

  private requireAgentOfChannel(channelId: string, profileId: string): OrganizationalAgentProfile {
    const profile = this.db.org.getAgentProfile(profileId);
    if (!profile) throw new NotFoundError('OrganizationalAgentProfile', profileId);
    if (profile.channelId !== channelId) {
      throw new ChannelScopeError(`O agente ${profileId} não pertence ao canal ${channelId}.`, {
        channelId,
        profileId,
      });
    }
    return profile;
  }

  listTeam(channelId: string): OrganizationalAgentProfile[] {
    this.db.channels.requireChannel(channelId);
    return this.db.org.listAgentProfiles({ channelId, includeInactive: true });
  }

  /** Create an agent instance in the channel; its working directory is the channel workspace. */
  createAgent(
    channelId: string,
    input: Omit<OrganizationalAgentInput, 'channelId'>
  ): OrganizationalAgentProfile {
    const channel = this.db.channels.requireChannel(channelId);
    if (channel.status === 'archived') {
      throw new ChannelScopeError(`Canal "${channel.name}" arquivado.`, { channelId });
    }
    const saved = this.org.saveAgentProfile({
      ...input,
      channelId,
      workingDirectory: channel.workspaceRoot,
      sessionConfig: { isolateSession: true, memoryScope: 'isolated' },
    });
    this.audit('channel_agent_created', channelId, { profileId: saved.id, roleId: saved.roleId });
    return saved;
  }

  /**
   * Duplicate an agent inside the same channel or into another channel. Copies configuration
   * (role, account, model, prompt, skills, tools, limits) but never memory, sessions or the
   * character link. Crossing channels requires the account to be authorized in the target.
   */
  duplicateAgent(
    sourceChannelId: string,
    profileId: string,
    options: { name: string; targetChannelId?: string }
  ): OrganizationalAgentProfile {
    const source = this.requireAgentOfChannel(sourceChannelId, profileId);
    const target = options.targetChannelId ?? sourceChannelId;
    const copy = this.createAgent(target, {
      name: options.name,
      description: source.description,
      roleId: source.roleId,
      providerAdapterId: source.providerAdapterId,
      providerConfigId: source.providerConfigId,
      modelId: source.modelId,
      systemPrompt: source.systemPrompt,
      skills: [...source.skills],
      tools: [...source.tools],
      permissions: { ...source.permissions },
      executionLimits: { ...source.executionLimits },
    });
    this.audit('channel_agent_duplicated', target, {
      sourceProfileId: source.id,
      sourceChannelId,
      profileId: copy.id,
    });
    return copy;
  }

  // --------------------------------------------------------------------------
  // Global Farm Orchestrator view
  // --------------------------------------------------------------------------

  /** Metadata only: counts, states and blocked task titles. No task content or deliverables. */
  getFarmOverview(): FarmOverviewSnapshot {
    const channels = this.db.channels.listChannels(true);
    const allTasks = this.db.listTasks();
    const summaries: FarmChannelSummary[] = channels.map(channel => {
      const agents = this.db.org.listAgentProfiles({ channelId: channel.id });
      const projects = this.db.org.listProjects({ channelId: channel.id });
      const tasks = allTasks.filter(t => t.channelId === channel.id);
      const runningProfiles = new Set(
        tasks.filter(t => t.status === 'running').map(t => t.assigneeProfileId)
      );
      const busy = agents.filter(
        a => a.availability === 'busy' || runningProfiles.has(a.id)
      ).length;
      const count = (status: string) => tasks.filter(t => t.status === status).length;
      const lastActivityAt = tasks.reduce<number | undefined>(
        (max, t) => (max === undefined || t.updatedAt > max ? t.updatedAt : max),
        undefined
      );
      return {
        channelId: channel.id,
        name: channel.name,
        status: channel.status,
        niche: channel.settings.niche,
        agents: {
          total: agents.length,
          busy,
          available: agents.filter(a => a.availability === 'available').length - busy,
        },
        productions: {
          active: projects.filter(p => p.status === 'active').length,
          completed: projects.filter(p => p.status === 'completed').length,
          failed: projects.filter(p => p.status === 'failed').length,
          paused: projects.filter(p => p.status === 'paused').length,
        },
        tasks: {
          pending: count('pending') + count('assigned'),
          running: count('running'),
          waitingApproval: count('waiting_approval'),
          failed: count('failed'),
          completed: count('completed'),
        },
        blockedTasks: tasks
          .filter(t => t.status === 'failed' || Boolean(t.waitingAvailabilityReason))
          .slice(0, 20)
          .map(t => ({
            taskId: t.id,
            title: t.title,
            reason: t.status === 'failed' ? 'falhou' : 'aguardando agente disponível',
          })),
        lastActivityAt,
      };
    });
    return {
      generatedAt: Date.now(),
      channels: summaries,
      totals: {
        channels: summaries.length,
        activeChannels: summaries.filter(s => s.status === 'active').length,
        activeProductions: summaries.reduce((n, s) => n + s.productions.active, 0),
        completedProductions: summaries.reduce((n, s) => n + s.productions.completed, 0),
        failedTasks: summaries.reduce((n, s) => n + s.tasks.failed, 0),
      },
    };
  }

  /**
   * Full content of ONE channel. Requires an explicit Master grant with a reason; every access is
   * recorded in the audit log.
   */
  getChannelContent(grant: ChannelContentAccessGrant): ChannelContentView {
    // IPC payloads are untrusted at runtime, so the literal type is re-checked.
    if ((grant.grantedBy as string) !== 'master' || grant.reason.trim().length < 3) {
      throw new ChannelScopeError(
        'Acesso ao conteúdo do canal exige concessão do Master com motivo.',
        {
          channelId: grant.channelId,
          requester: grant.requester,
        }
      );
    }
    const channel = this.db.channels.requireChannel(grant.channelId);
    this.audit('channel_content_accessed', channel.id, {
      requester: grant.requester,
      reason: grant.reason,
    });
    return {
      channel,
      projects: this.db.org.listProjects({ channelId: channel.id }),
      tasks: this.db.listTasks().filter(t => t.channelId === channel.id),
      deliverables: this.db.org.listDeliverableVersions({ channelId: channel.id }),
      knowledge: this.db.channels.listKnowledge(channel.id),
    };
  }

  // --------------------------------------------------------------------------
  // Production (FARM-D)
  // --------------------------------------------------------------------------

  /** Pipeline roles that have no active agent in the channel yet. */
  missingPipelineRoles(channelId: string): string[] {
    const team = this.listTeam(channelId).filter(p => p.active);
    const workflow = buildVideoPipelineWorkflow(channelId);
    const needed = Array.from(new Set(workflow.steps.map(s => s.roleId as string)));
    return needed.filter(roleId => !team.some(p => p.roleId === roleId));
  }

  /** Create the channel's production workflow from the farm template. */
  createProductionPipeline(channelId: string, name?: string): WorkflowDefinition {
    const channel = this.db.channels.requireChannel(channelId);
    if (channel.status === 'archived') {
      throw new ChannelScopeError(`Canal "${channel.name}" arquivado.`, { channelId });
    }
    const wf = this.org.saveWorkflow(buildVideoPipelineWorkflow(channelId, { name }));
    this.audit('channel_pipeline_created', channelId, { workflowId: wf.id });
    return wf;
  }

  /** Create a production (project) in the channel; the orchestrator starts it. */
  createProductionProject(
    channelId: string,
    input: { name: string; objective: string; workflowId: string }
  ): Project {
    const channel = this.db.channels.requireChannel(channelId);
    if (channel.status !== 'active') {
      throw new ChannelScopeError(`Canal "${channel.name}" não está ativo.`, { channelId });
    }
    const missing = this.missingPipelineRoles(channelId);
    if (missing.length > 0) {
      throw new ValidationError(
        `A equipe do canal não tem agentes para: ${missing
          .map(id => this.db.org.getRole(id)?.name ?? id)
          .join(', ')}`
      );
    }
    const project = this.org.saveProject({
      channelId,
      name: input.name,
      objective: input.objective,
      workflowId: input.workflowId,
      status: 'active',
    });
    this.audit('channel_production_created', channelId, { projectId: project.id });
    return project;
  }

  /** Tool catalog with the channel's grant state (for the Channel Manager screen). */
  listChannelTools(channelId: string): Array<{
    toolId: string;
    name: string;
    capability: string;
    enabled: boolean;
  }> {
    const grants = new Map(this.db.channels.listToolGrants(channelId).map(g => [g.toolId, g]));
    return FARM_TOOL_CATALOG.map(t => ({
      toolId: t.id,
      name: t.name,
      capability: t.capability,
      enabled: grants.get(t.id)?.enabled ?? false,
    }));
  }
}
