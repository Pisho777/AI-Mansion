import { mkdtempSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  AdapterConfig,
  AgentAdapter,
  AgentCapabilities,
  AgentStatus,
  BridgeEventEnvelope,
  EnvironmentContextSnapshot,
  HealthCheckResult,
  MessageOptions,
  SessionConfig,
  TypedAgentEvent,
} from '@shared/types';
import { AdapterRegistry } from '../../adapters';
import { LocalBridgeServer } from '../../bridge/local-bridge-server';
import { ChannelService } from '../../channels/channel-service';
import { ChannelWorkspaceManager } from '../../channels/channel-workspace';
import { PreferencesService } from '../../config/preferences-service';
import { EventBus } from '../../events/event-bus';
import { seedVideoProductionRoles } from '../../farm/video-roles';
import { AgentIPCHandlers } from '../../ipc/handlers';
import { StructuredLogger } from '../../observability/structured-logger';
import { MansionDatabase } from '../../persistence/database';
import { MansionRuntime } from '../../runtime/mansion-runtime';
import { ApprovalManager } from '../../security/approval-manager';
import { PermissionManager } from '../../security/permission-manager';
import { OFFICE_CAPACITY_RECOMMENDATION, OfficePresenceService } from '../office-presence-service';
import { OrchestratorEngine } from '../orchestrator-engine';
import { OrganizationService } from '../organization-service';

const DEFAULT_CAPABILITIES: AgentCapabilities = {
  streaming: true,
  tools: true,
  approvals: true,
  fileOperations: true,
  webSearch: true,
  subagents: true,
  reasoning: true,
  sessionPersistence: true,
  cancellation: true,
};

class TestMockAdapter implements AgentAdapter {
  readonly id: string;
  readonly name: string;
  healthy = true;
  status: AgentStatus = 'idle';

  constructor(id = 'mock', name = 'Mock Adapter') {
    this.id = id;
    this.name = name;
  }

  get capabilities(): AgentCapabilities {
    return { ...DEFAULT_CAPABILITIES };
  }

  getStatus(): AgentStatus {
    return this.status;
  }

  async initialize(_config: AdapterConfig): Promise<void> {
    await Promise.resolve();
  }

  async healthCheck(): Promise<HealthCheckResult> {
    await Promise.resolve();
    return {
      healthy: this.healthy,
      details: this.healthy ? 'OK' : 'Offline',
      capabilities: this.capabilities,
      checkedAt: Date.now(),
    };
  }

  async shutdown(): Promise<void> {
    await Promise.resolve();
    this.status = 'offline';
  }

  async createSession(config: SessionConfig): Promise<string> {
    await Promise.resolve();
    return config.sessionId;
  }

  async sendMessage(): Promise<AsyncIterable<TypedAgentEvent>> {
    await Promise.resolve();
    async function* empty(): AsyncGenerator<TypedAgentEvent> {
      // no-op
    }
    return empty();
  }

  async cancelTurn(): Promise<void> {
    await Promise.resolve();
  }

  async resolveApproval(): Promise<void> {
    await Promise.resolve();
  }

  onEvent(): () => void {
    return () => undefined;
  }
}

function makeEnvironmentSnapshot(
  extraWorkstations: EnvironmentContextSnapshot['workstations'] = []
): EnvironmentContextSnapshot {
  return {
    revision: 1,
    timestamp: Date.now(),
    environment_id: 'office_hq_test',
    active_floor: 0,
    view_mode: 'isometric',
    floors: [
      {
        index: 0,
        id: 'floor_0',
        name: '1º Andar HQ',
        elevation_m: 0,
        ceiling_height_m: 3.4,
        active: true,
        void_zones: [],
      },
      {
        index: 1,
        id: 'floor_1',
        name: '2º Andar HQ',
        elevation_m: 3.5,
        ceiling_height_m: 3.4,
        active: true,
        void_zones: [],
      },
    ],
    rooms: [
      {
        id: 'office_ceo_suite',
        name: 'Sala do Chefe',
        floor: 0,
        category: 'executive',
        source: 'estate',
        building_id: 'office_hq',
        zone_type: 'ceo_suite',
        bounds: {
          min_x: 64,
          max_x: 74,
          min_z: -8,
          max_z: 0,
          width_m: 10,
          depth_m: 8,
          center: { x: 69, y: 0, z: -4 },
        },
        accessible: true,
      },
      {
        id: 'office_open_space',
        name: 'Open Space',
        floor: 0,
        category: 'office',
        source: 'estate',
        building_id: 'office_hq',
        zone_type: 'open_office',
        bounds: {
          min_x: 50,
          max_x: 70,
          min_z: 0,
          max_z: 12,
          width_m: 20,
          depth_m: 12,
          center: { x: 60, y: 0, z: 6 },
        },
        accessible: true,
      },
      {
        id: 'office_floor1_studio',
        name: 'Estúdio Canal B',
        floor: 1,
        category: 'office',
        source: 'builder',
        building_id: 'office_hq',
        zone_type: 'open_office',
        bounds: {
          min_x: 50,
          max_x: 70,
          min_z: 0,
          max_z: 12,
          width_m: 20,
          depth_m: 12,
          center: { x: 60, y: 3.5, z: 6 },
        },
        accessible: true,
      },
    ],
    doors_and_passages: [],
    stairs_and_connections: [],
    installed_objects: [],
    workstations: [
      {
        id: 'office_ceo_desk',
        object_id: 'office_ceo_desk',
        label: 'CEO Desk',
        room_id: 'office_ceo_suite',
        floor: 0,
        position: { x: 67.2, y: 0, z: -5.0 },
        interaction_kind: 'use_workstation',
        occupied_by: null,
        available: true,
        building_id: 'office_hq',
        tier: 'chief',
        zone_type: 'ceo_suite',
      },
      {
        id: 'office_ws_01',
        object_id: 'office_ws_01',
        label: 'Desk 01',
        room_id: 'office_open_space',
        floor: 0,
        position: { x: 54.05, y: 0, z: 2.68 },
        interaction_kind: 'use_workstation',
        occupied_by: null,
        available: true,
        building_id: 'office_hq',
        tier: 'open_space',
        zone_type: 'open_office',
      },
      {
        id: 'office_ws_02',
        object_id: 'office_ws_02',
        label: 'Desk 02',
        room_id: 'office_open_space',
        floor: 0,
        position: { x: 55.95, y: 0, z: 2.68 },
        interaction_kind: 'use_workstation',
        occupied_by: null,
        available: true,
        building_id: 'office_hq',
        tier: 'open_space',
        zone_type: 'open_office',
      },
      ...extraWorkstations,
    ],
    accessible_areas: {
      floors: [0, 1],
      rooms_by_floor: {
        '0': ['office_ceo_suite', 'office_open_space'],
        '1': ['office_floor1_studio'],
      },
      navigation_ready: true,
    },
    navigation: {
      map_ready: true,
      region_count: 3,
      last_baked_at: Date.now(),
      active_floor: 0,
      view_mode: 'isometric',
      custom_wall_count: 0,
      custom_door_count: 0,
      custom_stair_count: 0,
      custom_object_count: 0,
    },
    occupancy: [],
  };
}

describe('OfficePresenceService & MansionRuntime Office Integration', () => {
  const tempDirs: string[] = [];
  const dbs: MansionDatabase[] = [];
  const runtimes: MansionRuntime[] = [];
  const servers: LocalBridgeServer[] = [];

  afterEach(async () => {
    for (const srv of servers.splice(0)) {
      await srv.stop();
    }
    for (const rt of runtimes.splice(0)) {
      rt.stop();
    }
    for (const db of dbs.splice(0)) {
      db.close();
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function setupHarness() {
    const dir = mkdtempSync(join(tmpdir(), 'aimansion-office-test-'));
    tempDirs.push(dir);
    const db = new MansionDatabase(join(dir, 'mansion.sqlite'));
    db.seedDefaultCharacters();
    dbs.push(db);

    const logger = new StructuredLogger({ minLevel: 'error' });
    const eventBus = new EventBus();
    const registry = new AdapterRegistry({ logger, eventBus, useUtilityProcess: false });
    const mockAdapter = new TestMockAdapter('mock', 'Mock');
    // Register directly in registry via internal map or initialize
    (registry as unknown as { adapters: Map<string, AgentAdapter> }).adapters.set(
      'mock',
      mockAdapter
    );
    (registry as unknown as { healthCache: Map<string, HealthCheckResult> }).healthCache.set(
      'mock',
      {
        healthy: true,
        details: 'OK',
        capabilities: DEFAULT_CAPABILITIES,
        checkedAt: Date.now(),
      }
    );

    const permissionManager = new PermissionManager({ database: db, logger });
    const approvalManager = new ApprovalManager({ logger });
    const preferencesService = new PreferencesService(db);
    const organizationService = new OrganizationService({
      database: db,
      registry,
      permissionManager,
      logger,
      allowedRoots: [dir],
      channelWorkspacesRoot: join(dir, 'channels'),
    });
    seedVideoProductionRoles(organizationService);

    const channelWorkspaces = new ChannelWorkspaceManager(join(dir, 'channels'));
    const channelService = new ChannelService({
      database: db,
      workspaces: channelWorkspaces,
      organizationService,
    });

    const orchestrator = new OrchestratorEngine({
      registry,
      database: db,
      permissionManager,
      approvalManager,
      organizationService,
      logger,
      allowedRoots: [dir],
      channelWorkspacesRoot: join(dir, 'channels'),
    });

    const handlers = new AgentIPCHandlers({
      registry,
      approvalManager,
      logger,
      getEventSender: () => null,
      eventBus,
    });

    const runtime = new MansionRuntime({
      database: db,
      registry,
      handlers,
      orchestrator,
      organizationService,
      preferencesService,
      approvalManager,
      permissionManager,
      eventBus,
      logger,
    });
    runtime.start();
    runtimes.push(runtime);

    return {
      dir,
      db,
      registry,
      permissionManager,
      approvalManager,
      preferencesService,
      organizationService,
      channelService,
      orchestrator,
      runtime,
    };
  }

  it('provides correct defaults for worldSimulation and officeSpace in PreferencesService', () => {
    const { preferencesService } = setupHarness();
    const prefs = preferencesService.getPreferences();

    expect(prefs.worldSimulation).toEqual({
      npcLimitMode: 'unlimited',
      maxVisibleNpcs: 24,
      showIdleRoster: true,
    });
    expect(prefs.officeSpace).toEqual({
      floorAssignments: [],
      roomOverrides: [],
    });

    const updated = preferencesService.updatePreferences({
      worldSimulation: { npcLimitMode: 'custom', maxVisibleNpcs: 12 },
      officeSpace: {
        floorAssignments: [{ buildingId: 'office_hq', floor: 0, channelIds: ['ch_alpha'] }],
      },
    });
    expect(updated.worldSimulation).toEqual({
      npcLimitMode: 'custom',
      maxVisibleNpcs: 12,
      showIdleRoster: true,
    });
    expect(updated.officeSpace?.floorAssignments).toHaveLength(1);
  });

  it('derives every OfficeWorldActivity state strictly from real runtime, task, handoff, review, and approval state', async () => {
    const { db, organizationService, channelService, approvalManager, preferencesService } =
      setupHarness();

    const channel = channelService.saveChannel({ name: 'Canal Alpha' });
    const channel2 = channelService.saveChannel({ name: 'Canal Beta' });

    const ceo = organizationService.saveAgentProfile({
      channelId: channel.id,
      name: 'CEO Orquestrador',
      roleId: 'role_vpf_channel_orchestrator',
      providerAdapterId: 'mock',
    });
    const researcher = organizationService.saveAgentProfile({
      channelId: channel.id,
      name: 'Pesquisador Focus',
      roleId: 'role_vpf_researcher',
      providerAdapterId: 'mock',
    });
    const writer = organizationService.saveAgentProfile({
      channelId: channel.id,
      name: 'Roteirista Desk',
      roleId: 'role_vpf_scriptwriter',
      providerAdapterId: 'mock',
    });
    const reviewer = organizationService.saveAgentProfile({
      channelId: channel.id,
      name: 'Revisor QA',
      roleId: 'role_vpf_editorial_reviewer',
      providerAdapterId: 'mock',
    });
    const editor = organizationService.saveAgentProfile({
      channelId: channel.id,
      name: 'Editor Espera',
      roleId: 'role_vpf_video_editor',
      providerAdapterId: 'mock',
    });
    const standbyWorker = organizationService.saveAgentProfile({
      channelId: channel.id,
      name: 'Thumbnail Standby',
      roleId: 'role_vpf_thumbnail_designer',
      providerAdapterId: 'mock',
    });
    const errorWorker = organizationService.saveAgentProfile({
      channelId: channel.id,
      name: 'SEO Bloqueado',
      roleId: 'role_vpf_seo_publisher',
      providerAdapterId: 'mock',
    });
    const approvalWorker = organizationService.saveAgentProfile({
      channelId: channel.id,
      name: 'Voz Aprovacao',
      roleId: 'role_vpf_voice_specialist',
      providerAdapterId: 'mock',
    });
    const leisureWorker = organizationService.saveAgentProfile({
      channelId: channel2.id,
      name: 'Designer Lazer',
      roleId: 'role_vpf_thumbnail_designer',
      providerAdapterId: 'mock',
    });
    const offlineWorker = organizationService.saveAgentProfile({
      channelId: channel2.id,
      name: 'Editor OffDuty',
      roleId: 'role_vpf_video_editor',
      providerAdapterId: 'mock',
      availability: 'offline',
    });
    const inactiveWorker = organizationService.saveAgentProfile({
      channelId: channel2.id,
      name: 'Inativo OffDuty',
      roleId: 'role_vpf_seo_publisher',
      providerAdapterId: 'mock',
      active: false,
    });

    const project = organizationService.saveProject({
      channelId: channel.id,
      name: 'Episódio 1',
      objective: 'Produzir episódio completo',
      supervisorProfileId: ceo.id,
      memberProfileIds: [
        ceo.id,
        researcher.id,
        writer.id,
        reviewer.id,
        editor.id,
        standbyWorker.id,
        errorWorker.id,
        approvalWorker.id,
      ],
      status: 'active',
    });

    // 1. Researcher running task -> deep_focus_work in focus_booth
    const tResearch = db.createTask({
      id: 'task-research',
      channelId: channel.id,
      projectId: project.id,
      title: 'Pesquisa de mercado',
      description: 'Pesquisar',
      priority: 'normal',
      status: 'running',
      assignee: 'mock',
      assigneeProfileId: researcher.id,
      workflowStepKey: 'research',
      reviewStatus: 'pending_review',
      creator: 'workflow',
      metadata: { stepType: 'execution', stepName: 'Pesquisa' },
    });

    // 2. Writer executing at desk
    const tScript = db.createTask({
      id: 'task-script',
      channelId: channel.id,
      projectId: project.id,
      title: 'Escrever roteiro',
      description: 'Roteiro',
      priority: 'normal',
      status: 'running',
      assignee: 'mock',
      assigneeProfileId: writer.id,
      workflowStepKey: 'script',
      reviewStatus: 'pending_review',
      creator: 'workflow',
      metadata: { stepType: 'execution', stepName: 'Roteiro' },
    });

    // 3. CEO supervising a completed deliverable awaiting review -> reviewing_deliverable at ceo_suite
    db.createTask({
      id: 'task-ceo-review',
      channelId: channel.id,
      projectId: project.id,
      title: 'Plano criativo',
      description: 'Plano',
      priority: 'normal',
      status: 'completed',
      assignee: 'mock',
      assigneeProfileId: standbyWorker.id,
      supervisorProfileId: ceo.id,
      workflowStepKey: 'creative_plan',
      reviewStatus: 'pending_review',
      creator: 'workflow',
      metadata: { stepType: 'execution', inReview: true, stepName: 'Direção Criativa' },
    });

    // 4. Reviewer assigned to review step whose upstream completed -> reviewing_deliverable at qa_review
    const tUpstreamDone = db.createTask({
      id: 'task-upstream-done',
      channelId: channel.id,
      projectId: project.id,
      title: 'Briefing pronto',
      description: 'Done',
      priority: 'normal',
      status: 'completed',
      assignee: 'mock',
      assigneeProfileId: researcher.id,
      reviewStatus: 'approved',
      creator: 'workflow',
      metadata: { stepType: 'execution', stepName: 'Briefing' },
    });
    db.createTask({
      id: 'task-qa',
      channelId: channel.id,
      projectId: project.id,
      title: 'Revisão Editorial',
      description: 'Revisar',
      priority: 'normal',
      status: 'assigned',
      assignee: 'mock',
      assigneeProfileId: reviewer.id,
      dependencies: [tUpstreamDone.id],
      workflowStepKey: 'script_review',
      reviewStatus: 'pending_review',
      creator: 'workflow',
      metadata: { stepType: 'review', stepName: 'Revisão Editorial' },
    });

    // 5. Editor waiting for upstream script -> waiting_briefing in meeting_room
    db.createTask({
      id: 'task-edit-wait',
      channelId: channel.id,
      projectId: project.id,
      title: 'Edição final',
      description: 'Editar',
      priority: 'normal',
      status: 'pending',
      assignee: 'mock',
      assigneeProfileId: editor.id,
      dependencies: [tScript.id],
      workflowStepKey: 'edit',
      reviewStatus: 'pending_review',
      creator: 'workflow',
      metadata: { stepType: 'execution', stepName: 'Edição' },
    });

    // 6. SEO blocked error -> blocked_error at own station
    db.createTask({
      id: 'task-seo-fail',
      channelId: channel.id,
      projectId: project.id,
      title: 'Publicar SEO',
      description: 'SEO',
      priority: 'normal',
      status: 'failed',
      assignee: 'mock',
      assigneeProfileId: errorWorker.id,
      workflowStepKey: 'seo',
      creator: 'workflow',
      result: { success: false, error: 'Falha na API de tags' },
      metadata: { stepType: 'execution', stepName: 'SEO' },
    });

    // 7. Voice waiting master approval -> waiting_master_approval at reception
    db.createTask({
      id: 'task-voice-approval',
      channelId: channel.id,
      projectId: project.id,
      title: 'Aprovar áudio',
      description: 'Voz',
      priority: 'normal',
      status: 'waiting_approval',
      assignee: 'mock',
      assigneeProfileId: approvalWorker.id,
      workflowStepKey: 'narration',
      reviewStatus: 'escalated',
      creator: 'workflow',
      metadata: { stepType: 'execution', stepName: 'Narração' },
    });

    // Additional active turn simulation for talking_to_master on a separate agent
    const talker = organizationService.saveAgentProfile({
      channelId: channel2.id,
      name: 'Conversador Master',
      roleId: 'role_vpf_scriptwriter',
      providerAdapterId: 'mock',
    });

    // Also test handoff_sync & revising_work in dedicated profiles
    const handoffReceiver = organizationService.saveAgentProfile({
      channelId: channel.id,
      name: 'Recebedor Handoff',
      roleId: 'role_vpf_creative_director',
      providerAdapterId: 'mock',
    });
    const tHandoffTarget = db.createTask({
      id: 'task-handoff-target',
      channelId: channel.id,
      projectId: project.id,
      title: 'Receber entrega',
      description: 'Sync',
      priority: 'normal',
      status: 'assigned',
      assignee: 'mock',
      assigneeProfileId: handoffReceiver.id,
      workflowStepKey: 'creative_sync',
      creator: 'workflow',
      metadata: { stepType: 'execution', stepName: 'Sync' },
    });
    db.org.createHandoffIdempotent({
      idempotencyKey: 'handoff-sync-1',
      projectId: project.id,
      fromTaskId: tResearch.id,
      toTaskId: tHandoffTarget.id,
      fromAgentProfileId: researcher.id,
      toAgentProfileId: handoffReceiver.id,
      fromAdapterId: 'mock',
      toAdapterId: 'mock',
      fromStepKey: 'research',
      toStepKey: 'creative_sync',
      originalObjective: 'Produzir',
      stepInstructions: 'Sincronizar',
      output: 'Briefing pronto',
      resultSummary: 'Briefing pronto',
      verifiedFiles: [],
      references: [],
      acceptanceCriteria: [],
      relevantHistory: [],
      status: 'delivered',
    });

    const reviser = organizationService.saveAgentProfile({
      channelId: channel.id,
      name: 'Executor Revisao',
      roleId: 'role_vpf_scriptwriter',
      providerAdapterId: 'mock',
    });
    db.createTask({
      id: 'task-revising',
      channelId: channel.id,
      projectId: project.id,
      title: 'Corrigir roteiro',
      description: 'Revisar',
      priority: 'normal',
      status: 'pending',
      assignee: 'mock',
      assigneeProfileId: reviser.id,
      reviewStatus: 'revision_requested',
      workflowStepKey: 'script_fix',
      creator: 'workflow',
      metadata: { stepType: 'execution', stepName: 'Correção' },
    });

    const service = new OfficePresenceService({
      database: db,
      organizationService,
      approvalManager,
      preferencesService,
      liveState: {
        getEnvironmentContext: () => null,
        getAdapterState: () => ({
          connected: true,
          healthy: true,
          operationalStatus: 'idle',
          activeSessionId: null,
          lastError: null,
        }),
        getActiveTurnForAgent: ({ profileId }) =>
          profileId === talker.id
            ? {
                sessionId: 'sess-master-1',
                characterId: 'hermes',
                operationalStatus: 'thinking',
                activeTool: null,
              }
            : null,
      },
    });

    const snap = service.getSnapshot();
    const byId = new Map(snap.officeRoster.map(r => [r.profileId, r]));

    expect(byId.get(ceo.id)?.isCeo).toBe(true);
    expect(byId.get(ceo.id)?.worldActivity).toBe('reviewing_deliverable');
    expect(byId.get(ceo.id)?.targetZoneType).toBe('ceo_suite');

    expect(byId.get(researcher.id)?.worldActivity).toBe('deep_focus_work');
    expect(byId.get(researcher.id)?.targetZoneType).toBe('focus_booth');

    expect(byId.get(writer.id)?.worldActivity).toBe('executing_at_desk');
    expect(byId.get(writer.id)?.targetZoneType).toBe('open_office');

    expect(byId.get(reviewer.id)?.worldActivity).toBe('reviewing_deliverable');
    expect(byId.get(reviewer.id)?.targetZoneType).toBe('qa_review');

    expect(byId.get(editor.id)?.worldActivity).toBe('waiting_briefing');
    expect(byId.get(editor.id)?.targetZoneType).toBe('meeting_room');
    expect(byId.get(editor.id)?.waitingForProfileId).toBe(writer.id);
    expect(byId.get(editor.id)?.waitingReason).toContain(writer.name);

    expect(byId.get(handoffReceiver.id)?.worldActivity).toBe('handoff_sync');
    expect(byId.get(handoffReceiver.id)?.targetZoneType).toBe('meeting_room');
    expect(byId.get(handoffReceiver.id)?.handoffStatus).toBe('delivered');

    expect(byId.get(reviser.id)?.worldActivity).toBe('revising_work');
    expect(byId.get(reviser.id)?.targetZoneType).toBe('open_office');

    expect(byId.get(approvalWorker.id)?.worldActivity).toBe('waiting_master_approval');
    expect(byId.get(approvalWorker.id)?.targetZoneType).toBe('reception');

    expect(byId.get(errorWorker.id)?.worldActivity).toBe('blocked_error');
    expect(byId.get(errorWorker.id)?.targetZoneType).toBe('open_office');

    expect(byId.get(standbyWorker.id)?.worldActivity).toBe('project_standby');
    expect(byId.get(standbyWorker.id)?.targetZoneType).toBe('coffee_lounge');

    expect(byId.get(leisureWorker.id)?.worldActivity).toBe('leisure_free');
    expect(byId.get(leisureWorker.id)?.targetZoneType).toBe('pool_resort');

    expect(byId.get(talker.id)?.worldActivity).toBe('talking_to_master');

    expect(byId.get(offlineWorker.id)?.worldActivity).toBe('off_duty');
    expect(byId.get(inactiveWorker.id)?.worldActivity).toBe('off_duty');

    // Pending ApprovalRequest via ApprovalManager triggers waiting_master_approval even if task is running
    const approvalPromise = approvalManager.request({
      agentId: writer.id,
      type: 'file_write',
      resource: 'script.md',
      preview: 'Aprovar gravação do roteiro',
    });
    const snapWithApproval = service.getSnapshot();
    const writerWithApproval = snapWithApproval.officeRoster.find(r => r.profileId === writer.id);
    expect(writerWithApproval?.worldActivity).toBe('waiting_master_approval');
    expect(writerWithApproval?.targetZoneType).toBe('reception');

    approvalManager.cancelAll('cleanup');
    await approvalPromise.catch(() => undefined);

    // Active project progress check
    expect(snap.activeProjects).toHaveLength(1);
    expect(snap.activeProjects[0]?.projectId).toBe(project.id);
    expect(snap.activeProjects[0]?.steps.length).toBeGreaterThanOrEqual(7);
  });

  it('auto-assigns workstations by role tier, groups channel open_space islands, and prevents desk stealing', () => {
    const { runtime, organizationService, channelService } = setupHarness();
    const chA = channelService.saveChannel({ name: 'Canal Um' });
    const chB = channelService.saveChannel({ name: 'Canal Dois' });

    const ceoA = organizationService.saveAgentProfile({
      channelId: chA.id,
      name: 'CEO A',
      roleId: 'role_vpf_channel_orchestrator',
      providerAdapterId: 'mock',
    });
    const qaA = organizationService.saveAgentProfile({
      channelId: chA.id,
      name: 'QA A',
      roleId: 'role_vpf_final_qa',
      providerAdapterId: 'mock',
    });
    const resA = organizationService.saveAgentProfile({
      channelId: chA.id,
      name: 'Pesq A',
      roleId: 'role_vpf_researcher',
      providerAdapterId: 'mock',
    });
    const wA1 = organizationService.saveAgentProfile({
      channelId: chA.id,
      name: 'Rot A1',
      roleId: 'role_vpf_scriptwriter',
      providerAdapterId: 'mock',
    });
    const wA2 = organizationService.saveAgentProfile({
      channelId: chA.id,
      name: 'Ed A2',
      roleId: 'role_vpf_video_editor',
      providerAdapterId: 'mock',
    });
    const wB1 = organizationService.saveAgentProfile({
      channelId: chB.id,
      name: 'Rot B1',
      roleId: 'role_vpf_scriptwriter',
      providerAdapterId: 'mock',
    });

    const snap = runtime.getOfficePresenceSnapshot();
    const rosterById = new Map(snap.officeRoster.map(r => [r.profileId, r]));

    expect(rosterById.get(ceoA.id)?.workstationId).toBe('office_ceo_desk');
    expect(rosterById.get(qaA.id)?.workstationId).toBe('office_qa_01');
    expect(rosterById.get(resA.id)?.workstationId).toBe('office_focus_01');

    // Channel A open_space desks sit consecutively on island 0 (01, 02)
    // (which one comes first is a tie when both profiles are created in the same millisecond)
    const desksA = [wA1.id, wA2.id].map(id => rosterById.get(id)?.workstationId).sort();
    expect(desksA).toEqual(['office_ws_01', 'office_ws_02']);
    // Channel B sits on a separate island (05 = NE island)
    expect(rosterById.get(wB1.id)?.workstationId).toBe('office_ws_05');

    // Stealing an already-assigned workstation must fail with ValidationError
    expect(() => runtime.assignAgentWorkstation(wB1.id, 'office_ws_01')).toThrow(
      /já está atribuída/i
    );

    // Explicitly reassigning wB1 to a free desk succeeds and persists
    const reassigned = runtime.assignAgentWorkstation(wB1.id, 'office_ws_09');
    expect(reassigned.workstationId).toBe('office_ws_09');
  });

  it('computes shared vs separate floor channel capacities and over-capacity PT-BR recommendations', () => {
    const { runtime, organizationService, channelService } = setupHarness();
    const chA = channelService.saveChannel({ name: 'Canal Alpha' });
    const chB = channelService.saveChannel({ name: 'Canal Beta' });

    // Before Godot connects: Office HQ Floor 0 defaults to 26 workstations
    const initialCaps = runtime.getOfficeCapacities();
    expect(initialCaps).toHaveLength(1);
    expect(initialCaps[0]).toMatchObject({
      buildingId: 'office_hq',
      floor: 0,
      totalWorkstations: 26,
      occupiedWorkstations: 0,
      freeWorkstations: 26,
      overCapacity: false,
      excessCount: 0,
      recommendation: null,
    });

    // Add 28 active agents to overflow the 26-desk Office HQ Floor 0
    for (let i = 1; i <= 28; i++) {
      organizationService.saveAgentProfile({
        channelId: chA.id,
        name: `Agente A-${i}`,
        roleId: 'role_vpf_scriptwriter',
        providerAdapterId: 'mock',
      });
    }

    const overSnap = runtime.getOfficePresenceSnapshot();
    const floor0Over = overSnap.officeCapacities.find(
      c => c.buildingId === 'office_hq' && c.floor === 0
    );
    expect(floor0Over).toBeDefined();
    expect(floor0Over?.occupiedWorkstations).toBe(26);
    expect(floor0Over?.freeWorkstations).toBe(0);
    expect(floor0Over?.overCapacity).toBe(true);
    expect(floor0Over?.excessCount).toBe(2);
    expect(floor0Over?.recommendation).toBe(OFFICE_CAPACITY_RECOMMENDATION);

    // Connect environment with 2 desks on Floor 0 and 2 desks on Floor 1, and separate Channel B to Floor 1
    runtime.ingestEnvironmentReport({
      snapshot: makeEnvironmentSnapshot([
        {
          id: 'office_f1_ws_01',
          object_id: 'office_f1_ws_01',
          label: 'F1 Desk 01',
          room_id: 'office_floor1_studio',
          floor: 1,
          position: { x: 54, y: 3.5, z: 3 },
          interaction_kind: 'use_workstation',
          occupied_by: null,
          available: true,
          building_id: 'office_hq',
          tier: 'open_space',
          zone_type: 'open_office',
        },
        {
          id: 'office_f1_ws_02',
          object_id: 'office_f1_ws_02',
          label: 'F1 Desk 02',
          room_id: 'office_floor1_studio',
          floor: 1,
          position: { x: 56, y: 3.5, z: 3 },
          interaction_kind: 'use_workstation',
          occupied_by: null,
          available: true,
          building_id: 'office_hq',
          tier: 'open_space',
          zone_type: 'open_office',
        },
      ]),
    });

    const b1 = organizationService.saveAgentProfile({
      channelId: chB.id,
      name: 'Agente B1',
      roleId: 'role_vpf_scriptwriter',
      providerAdapterId: 'mock',
    });

    runtime.updateOfficeSpaceConfig({
      floorAssignments: [
        { buildingId: 'office_hq', floor: 0, channelIds: [chA.id], label: 'Andar Canal A' },
        { buildingId: 'office_hq', floor: 1, channelIds: [chB.id], label: 'Andar Canal B' },
      ],
      roomOverrides: [],
    });

    const splitSnap = runtime.getOfficePresenceSnapshot();
    const b1Presence = splitSnap.officeRoster.find(r => r.profileId === b1.id);
    expect(b1Presence?.assignedFloor).toBe(1);
    expect(b1Presence?.workstationId).toBe('office_f1_ws_01');

    const floor1Cap = splitSnap.officeCapacities.find(
      c => c.buildingId === 'office_hq' && c.floor === 1
    );
    expect(floor1Cap).toMatchObject({
      floor: 1,
      floorLabel: 'Andar Canal B',
      channelIds: [chB.id],
      totalWorkstations: 2,
      occupiedWorkstations: 1,
      freeWorkstations: 1,
      overCapacity: false,
      excessCount: 0,
      recommendation: null,
    });
  });

  it('respects unlimited vs custom NPC limit, exposes GET /v1/office/presence, and emits office.presence_updated', async () => {
    const { runtime, db, organizationService, channelService } = setupHarness();
    const ch = channelService.saveChannel({ name: 'Canal Escala' });

    const events: BridgeEventEnvelope[] = [];
    const unsub = runtime.subscribe(ev => {
      events.push(ev);
    });

    // Create 28 active sessions AND 28 organizational profiles (exceeding the old 24 cap)
    for (let i = 1; i <= 28; i++) {
      organizationService.saveAgentProfile({
        channelId: ch.id,
        name: `Bot-${String(i).padStart(2, '0')}`,
        roleId: 'role_vpf_scriptwriter',
        providerAdapterId: 'mock',
      });
      await runtime.createSession({
        characterId: 'mock',
        title: `Sessão ${i}`,
      });
    }

    // Add 1 active project task so we verify priority ordering in custom mode
    const firstProfile = organizationService.listAgentProfiles({ includeInactive: false })[0]!;
    db.createTask({
      id: 'task-priority-1',
      channelId: ch.id,
      title: 'Tarefa prioritária',
      description: 'Execução',
      priority: 'high',
      status: 'running',
      assignee: 'mock',
      assigneeProfileId: firstProfile.id,
      creator: 'master',
      metadata: {},
    });

    // Default npcLimitMode === 'unlimited' -> no 24 cap truncation!
    const unlimitedSnap = runtime.getSnapshot();
    expect(unlimitedSnap.worldSimulation?.npcLimitMode).toBe('unlimited');
    expect(unlimitedSnap.activeSessions?.length).toBeGreaterThanOrEqual(28);
    expect(unlimitedSnap.officeRoster?.length).toBe(28);

    // Switch to custom limit = 5 -> truncates cleanly, prioritizing busy agent first
    runtime.updatePreferences({
      worldSimulation: { npcLimitMode: 'custom', maxVisibleNpcs: 5, showIdleRoster: true },
    });

    const customSnap = runtime.getSnapshot();
    expect(customSnap.worldSimulation?.npcLimitMode).toBe('custom');
    expect(customSnap.activeSessions?.length).toBe(5);
    expect(customSnap.officeRoster?.length).toBe(5);
    expect(customSnap.officeRoster?.some(r => r.profileId === firstProfile.id)).toBe(true);

    // Verify office.presence_updated event was emitted
    expect(events.some(e => e.event_type === 'office.presence_updated')).toBe(true);
    unsub();

    // Verify LocalBridgeServer GET /v1/office/presence
    const server = new LocalBridgeServer({
      runtime,
      logger: new StructuredLogger({ minLevel: 'error' }),
      port: 0,
      token: 'test-bridge-token',
      heartbeatIntervalMs: 0,
    });
    servers.push(server);
    const discovery = await server.start();

    const body = await new Promise<{ status: number; json: Record<string, unknown> }>(
      (resolve, reject) => {
        const req = httpRequest(
          {
            hostname: discovery.host,
            port: discovery.port,
            path: '/v1/office/presence',
            method: 'GET',
            headers: { Authorization: `Bearer ${discovery.token}` },
          },
          res => {
            const chunks: Buffer[] = [];
            res.on('data', c => chunks.push(Buffer.from(c)));
            res.on('end', () => {
              resolve({
                status: res.statusCode ?? 0,
                json: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
              });
            });
          }
        );
        req.on('error', reject);
        req.end();
      }
    );

    expect(body.status).toBe(200);
    expect(body.json.ok).toBe(true);
    expect(Array.isArray(body.json.officeRoster)).toBe(true);
    expect(Array.isArray(body.json.officeCapacities)).toBe(true);
    expect(Array.isArray(body.json.activeProjects)).toBe(true);
    expect((body.json.officeRoster as unknown[]).length).toBe(5);
  });
});
