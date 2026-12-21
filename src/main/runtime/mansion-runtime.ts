/**
 * Mansion Runtime Coordinator — AI MANSION
 * Centralizes real agent state tracking, SQLite session/conversation persistence,
 * EventBus/Heartbeat/Dedup/StateRecovery coordination, orchestration triggers,
 * and normalized correlated events for external visual interfaces (Godot 4.7).
 */

import {
  adapterIdForProfile,
  composeTurnInstructions,
  resolveEffectiveBinding,
} from './agent-binding';
import { buildWorkContext, withWorkContext } from './work-context';
import {
  type ContextUsage,
  BRIDGE_PROTOCOL_VERSION,
  type ActiveSessionView,
  type AdapterId,
  type AgentCapabilities,
  type AgentProviderBindingInput,
  type AgentStatus,
  type ApprovalRequest,
  type ApprovalResolution,
  type BridgeAgentSnapshot,
  type BridgeCharacterSnapshot,
  type BroadcastMessageRequest,
  type BroadcastMessageResult,
  type BuildingFloorCapacityView,
  type CharacterPauseResult,
  type BridgeEventEnvelope,
  type BridgeEventType,
  type BridgeHealthSummary,
  type BridgeRecoveryResponse,
  type BridgeSnapshot,
  type CentralWindowState,
  type Character,
  type ConversationMessageStatus,
  type ConversationSession,
  type CreateSessionRequest,
  type OperationalAgentSummary,
  type EnvironmentContextSnapshot,
  type EnvironmentReportRequest,
  type EventReliability,
  type OfficeSpaceConfig,
  type OrchestrationEvent,
  type OrchestrationGoalBridgeRequest,
  type OrganizationMonitoringSnapshot,
  type OrganizationalAgentProfile,
  type ProviderConfigRecord,
  type ResolveApprovalBridgeRequest,
  type SendConversationMessageRequest,
  type SendConversationMessageResult,
  type ShutdownStatus,
  type StoreCatalogItem,
  type StoreSnapshot,
  type StoreTransaction,
  type StoreWallet,
  type Task,
  type TypedAgentEvent,
  type UsageFilterParams,
  type UsageMonitoringSummary,
  type VNCancelResult,
  type WorldActionRecord,
  type WorldActionRequestInput,
  type WorldActionResultReport,
  type AppPreferences,
  type SessionConfig,
} from '@shared/types';
import {
  AdapterError,
  AppError,
  NotFoundError,
  PermissionError,
  ValidationError,
  generateUUID,
  sanitizeErrorMessage,
} from '@shared/utils';
import type { AdapterRegistry } from '../adapters';
import type { ProviderManager } from '../adapters/provider-manager';
import type { PreferencesService } from '../config/preferences-service';
import type { EventBus } from '../events/event-bus';
import type { HeartbeatEvent, HeartbeatMonitor } from '../events/heartbeat-monitor';
import type { DedupManager } from '../events/dedup-manager';
import type { StateRecoveryManager } from '../events/state-recovery';
import type { UsageTracker } from '../events/usage-tracker';
import type { AgentIPCHandlers } from '../ipc/handlers';
import type { StructuredLogger } from '../observability/structured-logger';
import type {
  OrchestratorEngine,
  OrchestratorExecutionSessionContext,
} from '../orchestration/orchestrator-engine';
import {
  OfficePresenceService,
  type OfficePresenceSnapshot,
} from '../orchestration/office-presence-service';
import { OrganizationService } from '../orchestration/organization-service';
import type { PersonalityService } from '../orchestration/personality-service';
import type { MansionDatabase, StoredConversationMessage } from '../persistence/database';
import type { ApprovalManager } from '../security/approval-manager';
import type { PermissionManager } from '../security/permission-manager';
import type { StoreService } from '../store/store-service';
import { nonEmpty } from '../adapters/cloud-api-common';
import { ActivityRepository } from '../persistence/activity-repository';
import { ActivityService, type ExecutionContextRecord } from '../observability/activity-service';
import {
  normalizeAgentEvent,
  sanitizeActivityText,
  type ActivityContext,
} from '../observability/activity-normalizer';
import type {
  AgentActivityEvent,
  AgentActivityPage,
  AgentActivityQuery,
  AgentActivitySummary,
  AgentActivityTaskView,
} from '@shared/types/activity';

const DEFAULT_CAPABILITIES: AgentCapabilities = {
  streaming: false,
  tools: false,
  approvals: false,
  fileOperations: false,
  webSearch: false,
  subagents: false,
  reasoning: false,
  sessionPersistence: false,
  cancellation: false,
};

const RESEARCH_TOOLS = new Set([
  'web_search',
  'web_extract',
  'search_web',
  'fetch_url',
  'browser_navigate',
  'browser_snapshot',
]);

interface ActiveTurnState {
  sessionId: string;
  characterId: string;
  agentId: AdapterId;
  assistantMessageId: string;
  runId: string;
  buffer: string;
  activeTool: string | null;
  startedAt: number;
  lastPersistAt: number;
  settled: boolean;
  context?: ContextUsage;
}

/** Provider account fields needed to label a live session (never the secret). */
type SessionProviderRow = Pick<
  ProviderConfigRecord,
  'id' | 'adapterId' | 'providerKind' | 'defaultModel'
>;

/** Operational state of one conversation, isolated from other sessions of the same runtime. */
interface SessionLiveState {
  operationalStatus: AgentStatus;
  activeTool: string | null;
  lastError: string | null;
  updatedAt: number;
  lastEmittedKey: string | null;
}

interface AgentLiveState {
  connected: boolean;
  healthy: boolean;
  operationalStatus: AgentStatus;
  activeRunId: string | null;
  activeSessionId: string | null;
  activeTool: string | null;
  lastHealthCheckAt: number | null;
  lastActivityAt: number | null;
  reliability: EventReliability;
  lastError: string | null;
}

export interface CentralUiHostController {
  openCentral: (initialTab?: string, initialAgentId?: string) => CentralWindowState;
  closeCentral: () => CentralWindowState;
  toggleCentral: (initialTab?: string, initialAgentId?: string) => CentralWindowState;
  getState: () => CentralWindowState;
}

export interface MansionRuntimeDeps {
  database: MansionDatabase;
  registry: AdapterRegistry;
  handlers: AgentIPCHandlers;
  orchestrator: OrchestratorEngine;
  organizationService?: OrganizationService;
  personalityService?: PersonalityService;
  providerManager?: ProviderManager;
  usageTracker?: UsageTracker;
  storeService?: StoreService;
  preferencesService?: PreferencesService;
  /** Text about the shared library, added to every conversation's instructions */
  sharedLibraryLayer?: () => string | null;
  uiHostController?: CentralUiHostController;
  approvalManager: ApprovalManager;
  permissionManager: PermissionManager;
  eventBus: EventBus;
  heartbeatMonitor?: HeartbeatMonitor;
  dedupManager?: DedupManager;
  stateRecovery?: StateRecoveryManager;
  logger: StructuredLogger;
  maxBufferedEvents?: number;
}

export type BridgeEventListener = (envelope: BridgeEventEnvelope) => void;

export class MansionRuntime {
  private readonly database: MansionDatabase;
  private readonly registry: AdapterRegistry;
  private readonly handlers: AgentIPCHandlers;
  private readonly orchestrator: OrchestratorEngine;
  private readonly organizationService: OrganizationService;
  private readonly officePresenceService: OfficePresenceService;
  private readonly personalityService?: PersonalityService;
  private readonly providerManager?: ProviderManager;
  private readonly usageTracker?: UsageTracker;
  private readonly storeService?: StoreService;
  private readonly preferencesService?: PreferencesService;
  private readonly sharedLibraryLayer?: () => string | null;
  private readonly uiHostController?: CentralUiHostController;
  private readonly approvalManager: ApprovalManager;
  private readonly permissionManager: PermissionManager;
  private readonly eventBus: EventBus;
  private readonly heartbeatMonitor?: HeartbeatMonitor;
  private readonly dedupManager?: DedupManager;
  private readonly stateRecovery?: StateRecoveryManager;
  private readonly logger: StructuredLogger;
  /** OBS-ACTIVITY-01: persisted activity timeline (null when the database has no raw handle) */
  private readonly activity: ActivityService | null;

  private readonly maxBufferedEvents: number;
  private readonly eventBuffer: BridgeEventEnvelope[] = [];
  private readonly listeners = new Set<BridgeEventListener>();
  private readonly agentStates = new Map<AdapterId, AgentLiveState>();
  private readonly activeTurnsBySession = new Map<string, ActiveTurnState>();
  private readonly sessionStates = new Map<string, SessionLiveState>();
  private readonly orchestrationSessionLinks = new Map<
    string,
    { characterId: string; sessionId?: string }
  >();
  private readonly emittedApprovalRequests = new Set<string>();
  /** Approvals already decided (CEO gate, Master or timeout): a late request event must not reopen them */
  private readonly settledApprovalIds = new Set<string>();
  private readonly worldActions = new Map<string, WorldActionRecord>();

  private environmentContext: EnvironmentContextSnapshot | null = null;
  private lastPresenceEmitKey: string | null = null;
  private sequence = 0;
  private busSubId: string | null = null;
  private heartbeatSubId: string | null = null;
  private registryRegUnsub: (() => void) | null = null;
  private registryUnregUnsub: (() => void) | null = null;
  private started = false;
  private bridgeClientCountProvider: () => number = () => 0;

  constructor(deps: MansionRuntimeDeps) {
    this.database = deps.database;
    this.registry = deps.registry;
    this.handlers = deps.handlers;
    this.orchestrator = deps.orchestrator;
    this.organizationService =
      deps.organizationService ??
      new OrganizationService({
        database: deps.database,
        registry: deps.registry,
        permissionManager: deps.permissionManager,
        logger: deps.logger,
      });
    this.officePresenceService = new OfficePresenceService({
      database: deps.database,
      organizationService: this.organizationService,
      approvalManager: deps.approvalManager,
      preferencesService: deps.preferencesService,
      registry: deps.registry,
      liveState: {
        getEnvironmentContext: () => this.environmentContext,
        getAdapterState: adapterId => this.getOrCreateAgentState(adapterId),
        getActiveTurnForAgent: params => this.findActiveTurnForProfile(params),
        getActiveSessionForAgent: params => this.findActiveSessionForProfile(params),
        getCharacterPaused: characterId => this.isCharacterPaused(characterId),
      },
    });
    this.personalityService = deps.personalityService;
    this.providerManager = deps.providerManager;
    this.usageTracker = deps.usageTracker;
    this.storeService = deps.storeService;
    this.preferencesService = deps.preferencesService;
    this.sharedLibraryLayer = deps.sharedLibraryLayer;
    this.uiHostController = deps.uiHostController;
    this.approvalManager = deps.approvalManager;
    this.permissionManager = deps.permissionManager;
    this.eventBus = deps.eventBus;
    this.heartbeatMonitor = deps.heartbeatMonitor;
    this.dedupManager = deps.dedupManager;
    this.stateRecovery = deps.stateRecovery;
    this.logger = deps.logger.child('mansion-runtime');
    this.maxBufferedEvents = deps.maxBufferedEvents ?? 1000;
    this.activity = this.createActivityService();
  }

  private createActivityService(): ActivityService | null {
    let raw: unknown;
    try {
      raw = (this.database as { raw?: unknown }).raw;
    } catch {
      raw = null;
    }
    if (!raw) return null;
    const service = new ActivityService(new ActivityRepository(raw as never), {
      resolveTask: target => this.resolveActivityTask(target),
    });
    service.onAppended(event => this.publishActivityAppended(event));
    return service;
  }

  setBridgeClientCountProvider(provider: () => number): void {
    this.bridgeClientCountProvider = provider;
  }

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;

    if (this.database.listCharacters().length === 0) {
      this.database.seedDefaultCharacters();
    }

    // Seed live states from current registry state without inventing connections
    for (const info of this.registry.listPublicInfo()) {
      this.registerAdapterRuntime(info.id, info);
    }

    this.registryRegUnsub = this.registry.onAdapterRegistered(id => {
      if (!this.started) return;
      const info = this.registry.listPublicInfo().find(a => a.id === id);
      this.registerAdapterRuntime(id, info);
    });

    this.registryUnregUnsub = this.registry.onAdapterUnregistered(id => {
      this.heartbeatMonitor?.unregisterAgent(id);
      const state = this.agentStates.get(id);
      if (state) {
        state.connected = false;
        state.healthy = false;
        state.operationalStatus = 'offline';
      }
    });

    this.busSubId = this.eventBus.subscribe(event => {
      this.handleTypedAgentEvent(event);
    });

    if (this.heartbeatMonitor) {
      this.heartbeatSubId = this.heartbeatMonitor.onHeartbeatEvent(ev => {
        this.handleHeartbeatEvent(ev);
      });
    }

    this.logger.info({
      action: 'runtime_started',
      payload: {
        agents: this.registry.listPublicInfo().map(a => a.id),
      },
    });
  }

  stop(): void {
    if (!this.started) {
      return;
    }
    this.started = false;

    if (this.busSubId) {
      this.eventBus.unsubscribe(this.busSubId);
      this.busSubId = null;
    }
    if (this.heartbeatSubId && this.heartbeatMonitor) {
      this.heartbeatMonitor.offHeartbeatEvent(this.heartbeatSubId);
      this.heartbeatSubId = null;
    }
    this.registryRegUnsub?.();
    this.registryRegUnsub = null;
    this.registryUnregUnsub?.();
    this.registryUnregUnsub = null;
    this.heartbeatMonitor?.shutdown();
    this.stateRecovery?.shutdown();
  }

  private registerAdapterRuntime(
    id: AdapterId,
    info?: { healthy: boolean; status: AgentStatus }
  ): void {
    const cached = this.registry.getCachedHealth(id);
    this.agentStates.set(id, {
      connected: info?.healthy ?? cached?.healthy ?? false,
      healthy: info?.healthy ?? cached?.healthy ?? false,
      operationalStatus: info?.status ?? (cached?.healthy ? 'idle' : 'offline'),
      activeRunId: null,
      activeSessionId: null,
      activeTool: null,
      lastHealthCheckAt: cached?.checkedAt ?? null,
      lastActivityAt: cached?.checkedAt ?? null,
      reliability: cached ? 'confirmed' : 'inferred',
      lastError: (info?.healthy ?? cached?.healthy) ? null : (cached?.details ?? null),
    });

    this.heartbeatMonitor?.registerAgent({
      agentId: id,
      intervalMs: 15_000,
      timeoutMultiplier: 2,
      maxConsecutiveFailures: 2,
      enableAutoRecovery: true,
      // Hermes is a remote HTTP service: its worker stays alive when the API goes down,
      // so probe it while idle. Other providers keep their existing behaviour.
      probeIntervalMs: this.isHttpProbeAgent(id) ? 15_000 : undefined,
      customHealthCheck: async () => {
        const result = await this.registry.checkAdapterHealth(id);
        return (
          result ?? {
            healthy: false,
            details: `Adapter ${id} not available`,
            checkedAt: Date.now(),
          }
        );
      },
    });
  }

  private isHttpProbeAgent(id: AdapterId): boolean {
    const info = this.registry.listPublicInfo().find(a => a.id === id);
    return (info?.providerKind ?? id) === 'hermes';
  }

  subscribe(listener: BridgeEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getCurrentSequence(): number {
    return this.sequence;
  }

  getEventsSince(sinceSequence: number): BridgeRecoveryResponse {
    if (this.eventBuffer.length === 0) {
      return {
        sequence: this.sequence,
        snapshotRequired: false,
        events: [],
      };
    }

    const oldest = this.eventBuffer[0];
    if (oldest && sinceSequence < oldest.sequence - 1) {
      return {
        sequence: this.sequence,
        snapshotRequired: true,
        events: [],
        snapshot: this.getSnapshot(),
      };
    }

    return {
      sequence: this.sequence,
      snapshotRequired: false,
      events: this.eventBuffer.filter(item => item.sequence > sinceSequence),
    };
  }

  getHealthSummary(): BridgeHealthSummary {
    const connectedAgents: string[] = [];
    const busyAgents: string[] = [];

    for (const info of this.registry.listPublicInfo()) {
      const live = this.getOrCreateAgentState(info.id);
      if (live.connected) {
        connectedAgents.push(info.id);
      }
      if (this.isBusyStatus(live.operationalStatus)) {
        busyAgents.push(info.id);
      }
    }

    return {
      ok: true,
      protocolVersion: BRIDGE_PROTOCOL_VERSION,
      serverTime: Date.now(),
      recoverySequence: this.sequence,
      connectedAgents,
      busyAgents,
      bridgeClients: this.bridgeClientCountProvider(),
    };
  }

  listAgents(): BridgeAgentSnapshot[] {
    return this.registry.listPublicInfo().map(info => {
      const live = this.getOrCreateAgentState(info.id);
      return {
        id: info.id,
        name: info.name,
        enabled: info.enabled,
        connected: live.connected,
        healthy: live.healthy,
        busy: this.isBusyStatus(live.operationalStatus),
        status: live.operationalStatus,
        version: info.version,
        capabilities: info.capabilities,
        lastHealthCheckAt: live.lastHealthCheckAt,
        lastError: live.lastError,
      };
    });
  }

  listCharacters(): BridgeCharacterSnapshot[] {
    const characters = this.database.listCharacters();
    const paused = new Map(
      this.database.listPausedCharacters().map(p => [p.characterId, p.pausedAt])
    );
    const publicInfos = new Map(this.registry.listPublicInfo().map(info => [info.id, info]));

    return characters.map(char => {
      const info = publicInfos.get(char.agentId);
      const live = this.getOrCreateAgentState(char.agentId);
      const adapter = this.registry.getAdapter(char.agentId);
      const operationalStatus = info
        ? live.operationalStatus
        : adapter
          ? this.registry.getOperationalStatus(char.agentId)
          : 'offline';

      return {
        id: char.id,
        name: char.name,
        displayName: char.name,
        role: char.function,
        department: char.department,
        agentId: char.agentId,
        modelId: char.modelId ?? '',
        room: char.workstation,
        workstation: char.workstation,
        restLocation: char.restLocation,
        enabled: info?.enabled ?? Boolean(adapter),
        connected: live.connected,
        healthy: live.healthy,
        busy: this.isBusyStatus(operationalStatus),
        operationalStatus,
        activeRunId: live.activeRunId,
        activeSessionId: live.activeSessionId,
        activeTool: live.activeTool,
        version: info?.version,
        capabilities: info?.capabilities ?? adapter?.capabilities ?? { ...DEFAULT_CAPABILITIES },
        lastHealthCheckAt: live.lastHealthCheckAt,
        lastActivityAt: live.lastActivityAt,
        reliability: live.reliability,
        lastError: live.lastError,
        paused: paused.has(char.id),
        pausedAt: paused.get(char.id) ?? null,
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Individual pause (F12-CTL-005) and multi-character messages (F12-CTL-002)
  // ---------------------------------------------------------------------------

  /**
   * Pauses one character: its running conversation turns are cancelled (recorded as
   * interrupted, never silently resumed) and new messages are refused until resumed.
   */
  async pauseCharacter(characterId: string, reason?: string): Promise<CharacterPauseResult> {
    const character = this.database.getCharacter(characterId);
    if (!character) throw new NotFoundError('Character', characterId);
    this.database.setCharacterPaused(characterId, true, reason?.slice(0, 200));
    const cancelledSessions: string[] = [];
    for (const turn of [...this.activeTurnsBySession.values()]) {
      if (turn.characterId !== characterId || turn.settled) continue;
      const res = await this.cancelSessionTurn(turn.sessionId);
      if (res.status === 'cancelled') cancelledSessions.push(turn.sessionId);
    }
    this.database.appendAuditLog({
      component: 'mansion-runtime',
      action: 'character_paused',
      agentId: character.agentId,
      payload: { characterId, reason: reason ?? null, cancelledSessions },
    });
    this.publishEnvelope({
      eventType: 'character.paused',
      agentId: character.agentId,
      characterId,
      reliability: 'confirmed',
      payload: { reason: reason ?? null, cancelledSessions },
    });
    this.publishOfficePresenceUpdated('character_paused');
    return { ok: true, characterId, paused: true, cancelledSessions };
  }

  resumeCharacter(characterId: string): CharacterPauseResult {
    const character = this.database.getCharacter(characterId);
    if (!character) throw new NotFoundError('Character', characterId);
    this.database.setCharacterPaused(characterId, false);
    this.database.appendAuditLog({
      component: 'mansion-runtime',
      action: 'character_resumed',
      agentId: character.agentId,
      payload: { characterId },
    });
    this.publishEnvelope({
      eventType: 'character.resumed',
      agentId: character.agentId,
      characterId,
      reliability: 'confirmed',
      payload: {},
    });
    this.publishOfficePresenceUpdated('character_resumed');
    return { ok: true, characterId, paused: false, cancelledSessions: [] };
  }

  isCharacterPaused(characterId: string): boolean {
    return this.database.listPausedCharacters().some(p => p.characterId === characterId);
  }

  /**
   * Sends the same message to several characters. Each one gets it in its latest active
   * session (or a new one); failures are reported per character and do not stop the others.
   */
  async broadcastMessage(req: BroadcastMessageRequest): Promise<BroadcastMessageResult> {
    const content = req.content.trim();
    if (!content) throw new ValidationError('Mensagem vazia');
    const ids = [...new Set(req.characterIds)].slice(0, 24);
    if (ids.length === 0) throw new ValidationError('Nenhuma personagem selecionada');
    const results: BroadcastMessageResult['results'] = [];
    for (const characterId of ids) {
      try {
        const latest = this.database
          .listSessions(characterId, 5)
          .find(s => s.status === 'active' && !this.activeTurnsBySession.has(s.id));
        const session = latest ?? (await this.createSession({ characterId }));
        const sent = await this.sendConversationMessage(session.id, { content });
        results.push({
          characterId,
          ok: true,
          sessionId: sent.sessionId,
          assistantMessageId: sent.assistantMessageId,
        });
      } catch (error) {
        results.push({
          characterId,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
          code: error instanceof AppError ? error.code : undefined,
        });
      }
    }
    this.database.appendAuditLog({
      component: 'mansion-runtime',
      action: 'broadcast_message_sent',
      payload: {
        characterIds: ids,
        delivered: results.filter(r => r.ok).length,
        failed: results.filter(r => !r.ok).length,
      },
    });
    return { ok: results.some(r => r.ok), results };
  }

  getOrganizationSnapshot(): OrganizationMonitoringSnapshot | null {
    return this.organizationService.getMonitoringSnapshot(this.orchestrator.getActiveProfileLoad());
  }

  getOfficePresenceSnapshot(): OfficePresenceSnapshot {
    return this.officePresenceService.getSnapshot();
  }

  getOfficeCapacities(): BuildingFloorCapacityView[] {
    return this.officePresenceService.getOfficeCapacities();
  }

  assignAgentWorkstation(
    profileId: string,
    workstationId: string | null
  ): OrganizationalAgentProfile {
    const updated = this.officePresenceService.assignAgentWorkstation(profileId, workstationId);
    this.publishOfficePresenceUpdated('workstation_assigned', true);
    return updated;
  }

  autoAssignChannelWorkstations(channelId?: string): OrganizationalAgentProfile[] {
    const updated = this.officePresenceService.autoAssignChannelWorkstations(channelId);
    if (updated.length > 0) {
      this.publishOfficePresenceUpdated('workstations_auto_assigned', true);
    }
    return updated;
  }

  updateOfficeSpaceConfig(config: unknown): OfficeSpaceConfig {
    const updated = this.officePresenceService.updateOfficeSpaceConfig(config);
    this.publishOfficePresenceUpdated('office_space_updated', true);
    return updated;
  }

  publishOfficePresenceUpdated(reason = 'state_changed', force = false): void {
    try {
      const snap = this.officePresenceService.getSnapshot();
      const digest = JSON.stringify({
        roster: snap.officeRoster.map(r => ({
          id: r.profileId,
          ws: r.workstationId,
          act: r.worldActivity,
          zone: r.targetZoneType,
          room: r.targetRoomHint,
          task: r.activeTaskId,
          tStatus: r.taskStatus,
          rev: r.reviewStatus,
          hand: r.handoffStatus,
          wait: r.waitingForProfileId,
          op: r.operationalStatus,
          conn: r.connected,
          busy: r.busy,
          sess: r.sessionId,
        })),
        projects: snap.activeProjects.map(p => ({
          id: p.projectId,
          pct: p.progressPercent,
          counts: p.counts,
        })),
        cap: snap.officeCapacities.map(c => ({
          b: c.buildingId,
          f: c.floor,
          occ: c.occupiedWorkstations,
          tot: c.totalWorkstations,
          ex: c.excessCount,
          ch: c.channelIds,
        })),
        sim: snap.worldSimulation,
      });

      if (!force && digest === this.lastPresenceEmitKey) {
        return;
      }
      this.lastPresenceEmitKey = digest;

      this.publishEnvelope({
        eventType: 'office.presence_updated',
        sourceEventType: reason,
        agentId: 'system',
        characterId: null,
        reliability: 'confirmed',
        payload: {
          officeRoster: snap.officeRoster,
          activeProjects: snap.activeProjects,
          officeCapacities: snap.officeCapacities,
          worldSimulation: snap.worldSimulation,
        },
      });
    } catch {
      // Never throw during shutdown or transient presence emission
    }
  }

  getSnapshot(): BridgeSnapshot {
    const office = this.officePresenceService.getSnapshot();
    const sessionsLimit =
      office.worldSimulation.npcLimitMode === 'unlimited'
        ? Math.max(200, office.officeRoster.length * 4)
        : Math.max(100, office.worldSimulation.maxVisibleNpcs);
    return {
      protocolVersion: BRIDGE_PROTOCOL_VERSION,
      serverTime: Date.now(),
      recoverySequence: this.sequence,
      characters: this.listCharacters(),
      agents: this.listAgents(),
      sessions: this.listSessions(undefined, sessionsLimit),
      activeSessions: this.listActiveSessions(),
      pendingApprovals: this.approvalManager.getPending(),
      tasks: this.database.listTasks().slice(0, 100),
      orchestration: this.orchestrator.getStatusSnapshot(),
      environment: this.environmentContext,
      pendingWorldActions: this.listWorldActions(undefined, true),
      officeRoster: office.officeRoster,
      activeProjects: office.activeProjects,
      officeCapacities: office.officeCapacities,
      worldSimulation: office.worldSimulation,
    };
  }

  // ============================================================================
  // Environment Context & Validated Agent World Actions
  // ============================================================================

  /** Return the latest compact semantic snapshot reported by the Godot world */
  getEnvironmentContext(): EnvironmentContextSnapshot | null {
    return this.environmentContext;
  }

  /** Return a compact natural-language summary of floors, rooms, workstations, and occupancy */
  getEnvironmentSummary(): {
    available: boolean;
    revision: number;
    timestamp: number | null;
    summaryText: string;
  } {
    if (!this.environmentContext) {
      return {
        available: false,
        revision: 0,
        timestamp: null,
        summaryText: 'Ambiente virtual ainda não sincronizado pelo cliente Godot.',
      };
    }

    const summaryText =
      this.environmentContext.summary_text && this.environmentContext.summary_text.trim().length > 0
        ? this.environmentContext.summary_text
        : this.buildEnvironmentSummaryText(this.environmentContext);

    return {
      available: true,
      revision: this.environmentContext.revision,
      timestamp: this.environmentContext.timestamp,
      summaryText,
    };
  }

  /** Ingest semantic environment snapshot and/or builder mutation events through EventBus */
  ingestEnvironmentReport(report: EnvironmentReportRequest): {
    revision: number;
    publishedEvents: number;
  } {
    let revision = this.environmentContext?.revision ?? 0;

    if (report.snapshot) {
      const normalizedSummary =
        report.snapshot.summary_text && report.snapshot.summary_text.trim().length > 0
          ? report.snapshot.summary_text
          : this.buildEnvironmentSummaryText(report.snapshot);
      this.environmentContext = {
        ...report.snapshot,
        summary_text: normalizedSummary,
      };
      revision = this.environmentContext.revision;
    }

    let publishedEvents = 0;
    const events = report.events ?? [];
    for (const item of events) {
      this.eventBus.emitEvent(
        {
          type: 'environment:event',
          source: 'system',
          timestamp: item.timestamp ?? Date.now(),
          reliability: 'confirmed',
          payload: {
            eventType: item.event_type,
            revision,
            characterId: this.extractString(item.payload, 'character_id') ?? undefined,
            roomId: this.extractString(item.payload, 'room_id') ?? undefined,
            floor: typeof item.payload.floor === 'number' ? item.payload.floor : undefined,
            data: item.payload,
          },
        },
        { source: 'system' }
      );
      publishedEvents += 1;
    }

    if (report.snapshot && events.length === 0) {
      this.eventBus.emitEvent(
        {
          type: 'environment:event',
          source: 'system',
          timestamp: report.snapshot.timestamp,
          reliability: 'confirmed',
          payload: {
            eventType: 'environment.context.updated',
            revision,
            floor: report.snapshot.active_floor,
            data: {
              revision,
              active_floor: report.snapshot.active_floor,
              room_count: report.snapshot.rooms.length,
              object_count: report.snapshot.installed_objects.length,
              workstation_count: report.snapshot.workstations.length,
              navigation_ready: report.snapshot.navigation.map_ready,
            },
          },
        },
        { source: 'system' }
      );
      publishedEvents += 1;
    }

    if (report.snapshot) {
      this.publishOfficePresenceUpdated('environment_updated');
    }

    return { revision, publishedEvents };
  }

  /** List tracked world action requests */
  listWorldActions(characterId?: string, onlyPending = false): WorldActionRecord[] {
    const items = Array.from(this.worldActions.values());
    return items
      .filter(item => {
        if (characterId && item.characterId !== characterId) {
          return false;
        }
        if (onlyPending) {
          return (
            item.status === 'pending' ||
            item.status === 'dispatched' ||
            item.status === 'in_progress'
          );
        }
        return true;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  /** Validate permissions, character state, destination reachability, and object availability before dispatch */
  async requestWorldAction(input: WorldActionRequestInput): Promise<WorldActionRecord> {
    const character = this.database.getCharacter(input.characterId);
    if (!character) {
      throw new NotFoundError('Character', input.characterId);
    }

    const now = Date.now();
    const actionId = generateUUID();
    const requestedBy = input.requestedBy ?? 'agent';

    const recordRejected = (code: string, reason: string): WorldActionRecord => {
      const rejected: WorldActionRecord = {
        actionId,
        characterId: character.id,
        agentId: character.agentId,
        actionType: input.actionType,
        targetId: input.targetId ?? null,
        targetFloor: input.targetFloor ?? null,
        status: 'rejected',
        requestedBy,
        reason: input.reason,
        rejectionCode: code,
        rejectionReason: reason,
        sessionId: input.sessionId ?? null,
        runId: input.runId ?? null,
        createdAt: now,
        updatedAt: now,
        completedAt: now,
      };
      this.storeWorldAction(rejected);
      this.database.appendAuditLog({
        component: 'mansion-runtime',
        action: 'world_action_rejected',
        agentId: character.agentId,
        payload: {
          actionId,
          characterId: character.id,
          actionType: input.actionType,
          targetId: input.targetId ?? null,
          code,
          reason,
        },
      });
      this.publishEnvelope({
        eventType: 'environment.action.rejected',
        sourceEventType: 'world_action_rejected',
        agentId: character.agentId,
        characterId: character.id,
        sessionId: input.sessionId ?? null,
        runId: input.runId ?? null,
        reliability: 'confirmed',
        payload: {
          action: rejected,
          code,
          reason,
        },
      });
      return rejected;
    };

    const permission = await this.permissionManager.enforce(
      character.agentId,
      {
        type: 'tool_use',
        resource: `world:${input.actionType}`,
        args: [
          character.id,
          input.targetId ?? '',
          input.targetFloor !== undefined ? String(input.targetFloor) : '',
        ],
      },
      character.name
    );
    if (!permission.allowed) {
      const reason = permission.reason ?? `Permissão negada para world:${input.actionType}`;
      recordRejected('PERMISSION_DENIED', reason);
      throw new PermissionError(reason, {
        characterId: character.id,
        actionType: input.actionType,
      });
    }

    const env = this.environmentContext;
    if (!env) {
      const reason = 'Contexto espacial do ambiente ainda não está disponível para validar ações.';
      recordRejected('ENVIRONMENT_UNAVAILABLE', reason);
      throw new AppError(reason, 'ENVIRONMENT_UNAVAILABLE', true);
    }

    const publicInfo = this.registry.listPublicInfo().find(item => item.id === character.agentId);
    const charEnabled = publicInfo?.enabled ?? Boolean(this.registry.getAdapter(character.agentId));
    const live = this.getOrCreateAgentState(character.agentId);
    if (
      !charEnabled ||
      live.operationalStatus === 'disconnected' ||
      live.operationalStatus === 'offline' ||
      live.operationalStatus === 'waiting_approval'
    ) {
      const reason = `Personagem ${character.name} indisponível para ação no estado "${live.operationalStatus}".`;
      recordRejected('CHARACTER_UNAVAILABLE', reason);
      throw new AppError(reason, 'CHARACTER_UNAVAILABLE', true, {
        operationalStatus: live.operationalStatus,
      });
    }

    const validation = this.validateWorldActionAgainstEnvironment(env, character, input);
    if (!validation.valid) {
      recordRejected(validation.code, validation.reason);
      if (validation.code === 'TARGET_NOT_FOUND') {
        throw new AppError(validation.reason, 'TARGET_NOT_FOUND', true, {
          actionType: input.actionType,
          targetId: input.targetId ?? null,
        });
      }
      if (validation.code === 'ACTION_INCOMPATIBLE') {
        throw new ValidationError(validation.reason, {
          actionType: input.actionType,
          targetId: input.targetId ?? null,
        });
      }
      throw new AppError(validation.reason, validation.code, true, {
        actionType: input.actionType,
        targetId: input.targetId ?? null,
      });
    }

    const record: WorldActionRecord = {
      actionId,
      characterId: character.id,
      agentId: character.agentId,
      actionType: input.actionType,
      targetId: validation.normalizedTargetId,
      targetFloor: validation.normalizedTargetFloor,
      status: 'dispatched',
      requestedBy,
      reason: input.reason,
      sessionId: input.sessionId ?? null,
      runId: input.runId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.storeWorldAction(record);

    this.database.appendAuditLog({
      component: 'mansion-runtime',
      action: 'world_action_requested',
      agentId: character.agentId,
      payload: {
        actionId,
        characterId: character.id,
        actionType: input.actionType,
        targetId: record.targetId,
        targetFloor: record.targetFloor,
        requestedBy,
      },
    });

    this.publishEnvelope({
      eventType: 'environment.action.requested',
      sourceEventType: 'world_action_requested',
      agentId: character.agentId,
      characterId: character.id,
      sessionId: input.sessionId ?? null,
      runId: input.runId ?? null,
      reliability: 'confirmed',
      payload: {
        action: record,
      },
    });

    return record;
  }

  /** Record spatial execution outcome reported back by Godot 4.7 */
  reportWorldActionResult(actionId: string, report: WorldActionResultReport): WorldActionRecord {
    const existing = this.worldActions.get(actionId);
    if (!existing) {
      throw new NotFoundError('WorldAction', actionId);
    }

    if (report.snapshot) {
      this.environmentContext = {
        ...report.snapshot,
        summary_text:
          report.snapshot.summary_text && report.snapshot.summary_text.trim().length > 0
            ? report.snapshot.summary_text
            : this.buildEnvironmentSummaryText(report.snapshot),
      };
    }

    const now = Date.now();
    const isTerminal =
      report.status === 'completed' ||
      report.status === 'rejected' ||
      report.status === 'cancelled';

    const updated: WorldActionRecord = {
      ...existing,
      status: report.status,
      rejectionCode: report.status === 'rejected' ? report.code : existing.rejectionCode,
      rejectionReason: report.status === 'rejected' ? report.reason : existing.rejectionReason,
      finalPosition: report.finalPosition ?? existing.finalPosition,
      finalRoomId: report.finalRoomId ?? existing.finalRoomId,
      finalFloor: report.finalFloor ?? existing.finalFloor,
      updatedAt: now,
      completedAt: isTerminal ? now : existing.completedAt,
    };
    this.storeWorldAction(updated);

    if (report.status === 'completed' || report.status === 'rejected') {
      const eventType =
        report.status === 'completed'
          ? 'environment.action.completed'
          : 'environment.action.rejected';
      this.database.appendAuditLog({
        component: 'mansion-runtime',
        action: report.status === 'completed' ? 'world_action_completed' : 'world_action_rejected',
        agentId: updated.agentId,
        payload: {
          actionId: updated.actionId,
          characterId: updated.characterId,
          actionType: updated.actionType,
          targetId: updated.targetId,
          finalRoomId: updated.finalRoomId ?? null,
          finalFloor: updated.finalFloor ?? null,
          code: updated.rejectionCode ?? null,
          reason: updated.rejectionReason ?? null,
        },
      });

      this.publishEnvelope({
        eventType,
        sourceEventType: eventType,
        agentId: updated.agentId,
        characterId: updated.characterId,
        sessionId: updated.sessionId ?? null,
        runId: updated.runId ?? null,
        reliability: 'confirmed',
        payload: {
          action: updated,
          occupiedObjectId: report.occupiedObjectId ?? null,
          code: updated.rejectionCode ?? null,
          reason: updated.rejectionReason ?? null,
        },
      });
    }

    if (report.snapshot) {
      this.publishOfficePresenceUpdated('world_action_snapshot');
    }

    return updated;
  }

  listSessions(characterId?: string, limit = 50): ConversationSession[] {
    return this.database.listSessions(characterId, limit);
  }

  async createSession(input: CreateSessionRequest): Promise<ConversationSession> {
    const character = this.database.getCharacter(input.characterId);
    if (!character) {
      throw new NotFoundError('Character', input.characterId);
    }

    if (input.agentProfileId) {
      const chosen = this.database.org.getAgentProfile(input.agentProfileId);
      if (!chosen?.active) {
        throw new ValidationError('Agente operacional inexistente ou desativado', {
          agentProfileId: input.agentProfileId,
        });
      }
    }
    const sessionId = generateUUID();
    const initialBinding = resolveEffectiveBinding(this.database, character, {
      agentProfileId: input.agentProfileId,
    });
    const created = this.database.createSessionRecord({
      id: sessionId,
      characterId: character.id,
      agentId: initialBinding.adapterId,
      modelId: initialBinding.modelId ?? '',
      title: input.title?.trim() ?? `Conversa com ${character.name}`,
    });
    this.database.setSessionBinding(created.id, {
      agentId: initialBinding.adapterId,
      modelId: initialBinding.modelId,
      agentProfileId: input.agentProfileId ?? null,
      providerConfigId: initialBinding.providerConfigId ?? null,
    });
    const record = this.database.getSessionRecord(created.id) ?? created;

    // Without a caller-supplied prompt the native session is created by the first message, which is
    // when the agent's prompt, folder and personality are known.
    const adapter = this.registry.getAdapter(initialBinding.adapterId);
    if (adapter && input.systemPrompt) {
      try {
        await this.handlers.ensureSession(initialBinding.adapterId, {
          sessionId: record.id,
          characterId: character.id,
          model: initialBinding.modelId,
          instructions: input.systemPrompt,
        });
      } catch (error) {
        this.logger.warn({
          action: 'session_adapter_bind_deferred',
          agentId: initialBinding.adapterId,
          sessionId: record.id,
          payload: { error: error instanceof Error ? error.message : 'Unknown error' },
        });
      }
    }

    this.stateRecovery?.registerSession({
      sessionId: record.id,
      adapterId: initialBinding.adapterId,
      status: this.getOrCreateAgentState(initialBinding.adapterId).operationalStatus,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      metadata: {
        characterId: character.id,
        title: record.title,
      },
    });

    this.publishEnvelope({
      eventType: 'session.created',
      sourceEventType: 'session:created',
      agentId: initialBinding.adapterId,
      characterId: character.id,
      sessionId: record.id,
      reliability: 'confirmed',
      payload: {
        session: record,
      },
    });
    this.refreshSessionState(record.id);
    this.publishOfficePresenceUpdated('session_created');

    return record;
  }

  // ============================================================================
  // Active sessions as bots (docs/arquitetura/contrato-sessoes-workflows.md)
  // ============================================================================

  /** Live conversations: only active ones, running first, then most recent, honoring worldSimulation. */
  listActiveSessions(limit?: number): ActiveSessionView[] {
    const worldSim = this.officePresenceService.getWorldSimulationPreferences();
    const effectiveLimit =
      limit ??
      (worldSim.npcLimitMode === 'unlimited' ? Number.MAX_SAFE_INTEGER : worldSim.maxVisibleNpcs);
    const max =
      Number.isFinite(effectiveLimit) && effectiveLimit < 100_000
        ? Math.max(1, Math.floor(effectiveLimit))
        : 100_000;
    const sessions = this.database
      .listSessions(undefined, Math.max(100, Math.min(max * 2, 100_000)))
      .filter(s => s.status === 'active');
    const running = sessions.filter(s => this.activeTurnsBySession.has(s.id));
    const recent = sessions
      .filter(s => !this.activeTurnsBySession.has(s.id))
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
    const providers = this.sessionProviderRows();
    const names = new Map<string, string>();
    return [...running, ...recent.slice(0, Math.max(0, max - running.length))].map(s =>
      this.buildActiveSessionView(s, providers, names)
    );
  }

  private sessionProviderRows(): SessionProviderRow[] {
    try {
      return this.database.central.listProviderConfigs();
    } catch {
      return [];
    }
  }

  private buildActiveSessionView(
    session: ConversationSession,
    providers: SessionProviderRow[],
    characterNames: Map<string, string>
  ): ActiveSessionView {
    const turn = this.activeTurnsBySession.get(session.id);
    const running = Boolean(turn && !turn.settled);
    const live = this.agentStates.get(session.agentId);
    const connected = Boolean(live?.connected && live.healthy);
    const state = this.sessionStates.get(session.id);
    let status: AgentStatus;
    if (running) {
      status =
        state && this.isBusyStatus(state.operationalStatus) ? state.operationalStatus : 'thinking';
    } else if (state?.operationalStatus === 'error') {
      status = 'error';
    } else if (live && !live.connected && live.lastHealthCheckAt !== null) {
      status = 'disconnected';
    } else {
      status = 'idle';
    }
    const provider =
      (session.providerConfigId
        ? providers.find(p => p.id === session.providerConfigId)
        : undefined) ?? providers.find(p => p.adapterId === session.agentId);
    let characterName = characterNames.get(session.characterId);
    if (characterName === undefined) {
      characterName = this.database.getCharacter(session.characterId)?.name ?? session.characterId;
      characterNames.set(session.characterId, characterName);
    }
    return {
      sessionId: session.id,
      characterId: session.characterId,
      characterName,
      agentId: session.agentId,
      agentProfileId: session.agentProfileId ?? null,
      providerId: provider?.id ?? session.providerConfigId ?? null,
      providerKind: provider?.providerKind ?? null,
      modelId: session.modelId.length > 0 ? session.modelId : (provider?.defaultModel ?? ''),
      title: session.title,
      operationalStatus: status,
      activeTool: running ? (turn?.activeTool ?? state?.activeTool ?? null) : null,
      connected,
      running,
      lastError: status === 'error' ? (state?.lastError ?? null) : null,
      lastMessageAt: session.lastMessageAt,
      updatedAt: state?.updatedAt ?? session.updatedAt,
    };
  }

  /** Update one session's isolated state and emit `session.state_changed` when it changed. */
  private refreshSessionState(
    sessionId: string,
    patch?: Partial<Pick<SessionLiveState, 'operationalStatus' | 'activeTool' | 'lastError'>>
  ): void {
    const now = Date.now();
    const state: SessionLiveState = this.sessionStates.get(sessionId) ?? {
      operationalStatus: 'idle',
      activeTool: null,
      lastError: null,
      updatedAt: now,
      lastEmittedKey: null,
    };
    if (patch?.operationalStatus !== undefined) state.operationalStatus = patch.operationalStatus;
    if (patch?.activeTool !== undefined) state.activeTool = patch.activeTool;
    if (patch?.lastError !== undefined) state.lastError = patch.lastError;
    this.sessionStates.set(sessionId, state);

    let session: ConversationSession | null;
    try {
      session = this.database.getSessionRecord(sessionId);
    } catch {
      // Database closed during shutdown: nothing left to publish
      return;
    }
    if (!session || session.status !== 'active') {
      this.sessionStates.delete(sessionId);
      return;
    }
    const view = this.buildActiveSessionView(session, this.sessionProviderRows(), new Map());
    const key = JSON.stringify({ ...view, updatedAt: 0, lastMessageAt: 0 });
    if (key === state.lastEmittedKey) return;
    state.lastEmittedKey = key;
    state.updatedAt = now;
    view.updatedAt = now;
    this.publishEnvelope({
      eventType: 'session.state_changed',
      sourceEventType: 'session:state_changed',
      agentId: session.agentId,
      characterId: session.characterId,
      sessionId: session.id,
      reliability: 'confirmed',
      payload: { session: view },
    });
    this.publishOfficePresenceUpdated('session_state_changed');
  }

  /** Re-evaluate the listed sessions of one runtime after it connects or disconnects. */
  private refreshSessionsForAgent(agentId: string): void {
    for (const session of this.listActiveSessions()) {
      if (session.agentId === agentId) this.refreshSessionState(session.sessionId);
    }
  }

  /** Mirror an adapter event onto the isolated per-session state (contract §1.2). */
  private trackSessionEvent(
    event: TypedAgentEvent,
    live: AgentLiveState,
    sessionId: string | null
  ): void {
    if (event.type === 'agent:connected' || event.type === 'agent:disconnected') {
      this.refreshSessionsForAgent(event.source);
      return;
    }
    if (!sessionId) return;
    switch (event.type) {
      case 'status_change':
      case 'execution:started':
        this.refreshSessionState(sessionId, { operationalStatus: live.operationalStatus });
        break;
      case 'tool_start':
        this.refreshSessionState(sessionId, {
          operationalStatus: live.operationalStatus,
          activeTool: event.payload.tool,
        });
        break;
      case 'tool_complete':
      case 'tool_error':
        this.refreshSessionState(sessionId, {
          activeTool: null,
          operationalStatus: this.activeTurnsBySession.has(sessionId) ? 'thinking' : 'idle',
        });
        break;
      case 'approval_request':
        // Only when it really waits for the Master; the CEO gate decides the rest instantly.
        if (this.emittedApprovalRequests.has(event.payload.approvalId)) {
          this.refreshSessionState(sessionId, { operationalStatus: 'waiting_approval' });
        }
        break;
      case 'approval_resolved':
        this.refreshSessionState(sessionId, { operationalStatus: 'working' });
        break;
      case 'turn_complete':
        this.refreshSessionState(sessionId, {
          operationalStatus: event.payload.status === 'failed' ? 'error' : 'idle',
          activeTool: null,
          lastError: event.payload.status === 'failed' ? live.lastError : null,
        });
        break;
      case 'execution:completed':
        this.refreshSessionState(sessionId, { operationalStatus: 'idle', activeTool: null });
        break;
      case 'execution:failed':
      case 'error':
        this.refreshSessionState(sessionId, {
          operationalStatus: 'error',
          activeTool: null,
          lastError: live.lastError,
        });
        break;
      default:
        break;
    }
  }

  getSessionMessages(sessionId: string, limit = 200): StoredConversationMessage[] {
    const session = this.database.getSessionRecord(sessionId);
    if (!session) {
      throw new NotFoundError('Session', sessionId);
    }
    return this.database.getConversationHistory(session.characterId, limit, session.id);
  }

  /**
   * How a stored conversation is opened on its agent (same prompt, folder and recent history as a
   * normal turn). Used when a chat panel sends straight to the adapter and the adapter no longer
   * knows the conversation, for example after the app or Hermes restarted.
   */
  sessionConfigFor(sessionId: string): Omit<SessionConfig, 'sessionId'> | null {
    const session = this.database.getSessionRecord(sessionId);
    if (!session) return null;
    const character = this.database.getCharacter(session.characterId);
    if (!character) return null;
    const binding = resolveEffectiveBinding(this.database, character, session);
    const socialPersonality = this.personalityService
      ? this.personalityService.getForAgent({
          characterId: character.id,
          agentProfileId: binding.agentProfileId ?? character.organizationalAgentId,
        })
      : null;
    const socialSystemPrompt =
      socialPersonality && this.personalityService
        ? this.personalityService.composeSocialSystemPrompt(socialPersonality)
        : undefined;
    const priorHistory = this.database
      .getConversationHistory(character.id, 40, session.id)
      .filter(m => m.status === 'completed' && m.content.trim().length > 0)
      .slice(-20)
      .map(m => ({ role: m.role, content: m.content }));
    return {
      characterId: character.id,
      model: binding.modelId,
      instructions: composeTurnInstructions(
        binding,
        socialSystemPrompt,
        this.sharedLibraryLayer?.()
      ),
      cwd: binding.workingDirectory,
      metadata: {
        ...(priorHistory.length > 0 ? { priorHistory } : {}),
        ...(binding.agentProfileId ? { agentProfileId: binding.agentProfileId } : {}),
      },
    };
  }

  async sendConversationMessage(
    sessionId: string,
    req: SendConversationMessageRequest
  ): Promise<SendConversationMessageResult> {
    const session = this.database.getSessionRecord(sessionId);
    if (!session) {
      throw new NotFoundError('Session', sessionId);
    }

    if (req.characterId && req.characterId !== session.characterId) {
      throw new ValidationError('Session belongs to another character', {
        sessionId,
        expectedCharacterId: session.characterId,
        providedCharacterId: req.characterId,
      });
    }

    const character = this.database.getCharacter(session.characterId);
    if (!character) {
      throw new NotFoundError('Character', session.characterId);
    }

    const binding = resolveEffectiveBinding(this.database, character, session);
    const agentId = binding.adapterId;

    const perm = this.permissionManager.check(agentId, {
      type: 'tool_use',
      resource: req.orchestrate ? 'orchestration:delegate' : 'agent:chat',
      metadata: { sessionId: session.id, characterId: character.id },
    });
    if (!perm.allowed) {
      throw new PermissionError(perm.reason ?? `Permission denied for ${agentId}`, {
        agentId,
        characterId: character.id,
      });
    }

    if (this.isCharacterPaused(character.id)) {
      throw new AppError(
        `${character.name} está pausada; retome a personagem para enviar mensagens`,
        'CHARACTER_PAUSED',
        true,
        { characterId: character.id }
      );
    }

    if (this.handlers.isTurnActive(session.id) || this.activeTurnsBySession.has(session.id)) {
      throw new AppError('Session already has an execution in progress', 'TURN_IN_PROGRESS', true, {
        sessionId: session.id,
      });
    }

    const adapter = this.registry.getAdapter(agentId);
    if (!adapter) {
      throw new AdapterError(
        `Agent "${agentId}" is not registered or enabled`,
        agentId,
        'AGENT_UNAVAILABLE',
        true
      );
    }

    const health = await this.registry.checkAdapterHealth(agentId);
    if (!health?.healthy) {
      // Reflect the failed real check in the snapshot instead of keeping a stale "connected".
      const live = this.getOrCreateAgentState(agentId);
      live.connected = false;
      live.healthy = false;
      live.lastHealthCheckAt = Date.now();
      live.lastError = health?.details ?? 'Agente indisponível';
      if (!this.isBusyStatus(live.operationalStatus)) live.operationalStatus = 'disconnected';
      throw new AdapterError(
        health?.details ?? `Agent "${agentId}" is disconnected`,
        agentId,
        'AGENT_DISCONNECTED',
        true
      );
    }

    if (!req.orchestrate && this.usageTracker) {
      const limitCheck = this.usageTracker.evaluateLimitsForExecution({
        adapterId: agentId,
        agentProfileId: binding.agentProfileId ?? character.organizationalAgentId,
        modelId: req.model ?? binding.modelId,
      });
      if (!limitCheck.allowed) {
        throw new AppError(
          limitCheck.blockingReason ?? 'Limite de uso atingido para este agente/modelo.',
          'USAGE_LIMIT_REACHED',
          true,
          { warnings: limitCheck.warnings }
        );
      }
    }

    const now = Date.now();
    const userMessage: StoredConversationMessage = {
      id: generateUUID(),
      characterId: character.id,
      sessionId: session.id,
      role: 'user',
      content: req.content,
      status: 'completed',
      timestamp: now,
    };
    this.database.appendConversationMessage(userMessage);

    // Promote generic default title to a readable snippet of Master's first prompt
    if (
      session.messageCount === 0 &&
      (session.title === 'Nova conversa' || session.title.startsWith('Conversa com '))
    ) {
      const compact = req.content.trim().replace(/\s+/g, ' ');
      const title = compact.length > 48 ? `${compact.slice(0, 45)}...` : compact;
      this.database.touchSessionRecord(session.id, now, title);
    } else {
      this.database.touchSessionRecord(session.id, now);
    }

    this.publishEnvelope({
      eventType: 'message.sent',
      sourceEventType: 'message:sent',
      agentId,
      characterId: character.id,
      sessionId: session.id,
      messageId: userMessage.id,
      reliability: 'confirmed',
      payload: {
        role: 'user',
        content: req.content,
      },
    });
    this.recordConversationActivity({
      kind: 'message_sent',
      agentId,
      characterId: character.id,
      sessionId: session.id,
      runId: null,
      idSuffix: `user:${userMessage.id}`,
      summary: `Master: ${req.content}`,
    });

    if (req.orchestrate) {
      return this.startOrchestratedGoalTurn(session, character, userMessage, req.content, now);
    }

    const socialPersonality = this.personalityService
      ? this.personalityService.getForAgent({
          characterId: character.id,
          agentProfileId: binding.agentProfileId ?? character.organizationalAgentId,
        })
      : null;
    const socialSystemPrompt =
      socialPersonality && this.personalityService
        ? this.personalityService.composeSocialSystemPrompt(socialPersonality)
        : undefined;

    // After a restart the adapter no longer knows this conversation: hand back the provider
    // identifiers stored for it (when the adapter supports resuming) instead of faking it.
    // ADR-012: when the conversation's agent / account changed, the old runtime binding is closed
    // and the new runtime starts from the history stored by AI MANSION. A model change alone keeps
    // the native session: the agent already has the conversation and only switches model.
    const effectiveModel = req.model ?? binding.modelId;
    const mapping = this.handlers.getSessionMapping(session.id);
    const agentSwitched =
      session.agentId !== agentId ||
      (session.agentProfileId ?? undefined) !== binding.agentProfileId;
    const runtimeSwitched =
      agentSwitched || (Boolean(effectiveModel) && (session.modelId || '') !== effectiveModel);
    const agentLostSession = adapter.hasSession?.(session.id) === false;
    if (mapping && (mapping.adapterId !== agentId || runtimeSwitched || agentLostSession)) {
      this.handlers.closeSession(session.id);
    }
    if (runtimeSwitched) {
      this.database.setSessionBinding(session.id, {
        agentId,
        modelId: effectiveModel,
        agentProfileId: binding.agentProfileId ?? null,
        providerConfigId: binding.providerConfigId ?? null,
      });
    }
    const needsRebind = this.handlers.getSessionMapping(session.id) === null;
    const providerState =
      needsRebind && !agentSwitched ? this.database.getSessionProviderState(session.id) : null;
    const priorHistory = needsRebind
      ? this.database
          .getConversationHistory(character.id, 40, session.id)
          .filter(
            m => m.id !== userMessage.id && m.status === 'completed' && m.content.trim().length > 0
          )
          .slice(-20)
          .map(m => ({ role: m.role, content: m.content }))
      : [];
    await this.handlers.ensureSession(agentId, {
      sessionId: session.id,
      characterId: character.id,
      model: effectiveModel,
      instructions: composeTurnInstructions(
        binding,
        socialSystemPrompt,
        this.sharedLibraryLayer?.()
      ),
      cwd: binding.workingDirectory,
      metadata: {
        ...(providerState ?? {}),
        ...(agentSwitched ? { freshNativeSession: true } : {}),
        ...(priorHistory.length > 0 ? { priorHistory } : {}),
        ...(binding.agentProfileId ? { agentProfileId: binding.agentProfileId } : {}),
      },
    });
    if (needsRebind && session.messageCount > 0) {
      // Trust what the agent reopened, not what was asked: it may have had to start over.
      const reopened = adapter.getResumeState?.(session.id) ?? null;
      const resumable =
        providerState !== null &&
        reopened !== null &&
        Object.entries(providerState).every(
          ([key, value]) => key === 'nativeCwd' || reopened[key] === value
        );
      this.database.setSessionResumeState(
        session.id,
        resumable ? 'provider_resumed' : 'history_only'
      );
      this.logger.info({
        action: resumable ? 'session_provider_resumed' : 'session_history_only',
        agentId,
        sessionId: session.id,
      });
    }

    const assistantMessageId = generateUUID();
    const placeholder: StoredConversationMessage = {
      id: assistantMessageId,
      characterId: character.id,
      sessionId: session.id,
      role: 'assistant',
      content: '',
      status: 'streaming',
      timestamp: now + 1,
      metadata: {
        agentId,
        model: effectiveModel,
        agentProfileId: binding.agentProfileId,
        agentName: binding.agentName,
        providerConfigId: binding.providerConfigId,
        providerKind: binding.providerKind,
        bindingSource: binding.source,
      },
    };
    this.database.appendConversationMessage(placeholder);

    const turnState: ActiveTurnState = {
      sessionId: session.id,
      characterId: character.id,
      agentId,
      assistantMessageId,
      runId: generateUUID(),
      buffer: '',
      activeTool: null,
      startedAt: now,
      lastPersistAt: now,
      settled: false,
    };
    this.activeTurnsBySession.set(session.id, turnState);
    this.refreshSessionState(session.id, {
      operationalStatus: 'thinking',
      activeTool: null,
      lastError: null,
    });

    void this.executeManagedTurn(
      turnState,
      withWorkContext(req.content, this.workContextFor(binding.agentProfileId)),
      req.model
    );

    return {
      ok: true,
      sessionId: session.id,
      characterId: character.id,
      agentId,
      userMessage,
      assistantMessageId,
      streamingSupported: adapter.capabilities.streaming,
      orchestrated: false,
      acceptedAt: now,
    };
  }

  /** What the agent answering a chat is working on now (UI-SIMPLE-01); null when nothing. */
  private workContextFor(agentProfileId: string | undefined): string | null {
    if (!agentProfileId) return null;
    try {
      const managed = this.database.org
        .listDepartments(false)
        .filter(d => d.managerProfileId === agentProfileId)
        .map(d => d.id);
      return buildWorkContext({
        agentProfileId,
        tasks: this.database.listTasks(),
        profileName: id => this.database.org.getAgentProfile(id)?.name,
        managedDepartmentIds: managed,
        now: Date.now(),
      });
    } catch (err) {
      this.logger.warn({
        action: 'work_context_failed',
        payload: { agentProfileId, error: String(err) },
      });
      return null;
    }
  }

  async cancelSessionTurn(sessionId: string): Promise<VNCancelResult> {
    const session = this.database.getSessionRecord(sessionId);
    const result = await this.handlers.cancelTurn(sessionId);

    const turn = this.activeTurnsBySession.get(sessionId);
    if (turn && result.status === 'cancelled' && !turn.settled) {
      this.settleTurn(turn, 'interrupted');
    }

    if (session && result.status === 'cancelled') {
      this.database.appendAuditLog({
        component: 'mansion-runtime',
        action: 'session_turn_cancelled',
        agentId: session.agentId,
        payload: { sessionId, characterId: session.characterId, message: result.message },
      });
    }

    return result;
  }

  async resolveApproval(
    approvalId: string,
    req: ResolveApprovalBridgeRequest
  ): Promise<{ success: boolean }> {
    const res = await this.handlers.resolveApproval({
      approvalId,
      decision: req.decision,
      reason: req.reason,
      adapterId: req.adapterId,
    });

    this.database.appendAuditLog({
      component: 'mansion-runtime',
      action: 'approval_decision_submitted',
      agentId: req.adapterId,
      payload: {
        approvalId,
        decision: req.decision,
        success: res.success,
      },
    });

    if (!res.success) {
      throw new NotFoundError('Approval', approvalId);
    }
    return { success: true };
  }

  async reconnectCharacterAgent(characterId: string): Promise<BridgeCharacterSnapshot> {
    const character = this.database.getCharacter(characterId);
    if (!character) {
      throw new NotFoundError('Character', characterId);
    }

    const health = await this.registry.checkAdapterHealth(character.agentId);
    const live = this.getOrCreateAgentState(character.agentId);
    live.lastHealthCheckAt = health?.checkedAt ?? Date.now();
    live.healthy = health?.healthy ?? false;
    live.connected = health?.healthy ?? false;
    live.reliability = health ? 'confirmed' : 'fallback';
    live.lastError = health?.healthy ? null : (health?.details ?? 'Agent unavailable');

    if (health?.healthy) {
      if (!this.isBusyStatus(live.operationalStatus)) {
        live.operationalStatus = 'idle';
      }
      this.heartbeatMonitor?.receiveHeartbeat(character.agentId, {
        source: 'manual_reconnect',
      });
    } else if (this.heartbeatMonitor) {
      await this.heartbeatMonitor.attemptRecovery(character.agentId);
    }

    this.database.appendAuditLog({
      component: 'mansion-runtime',
      action: 'agent_reconnect_requested',
      agentId: character.agentId,
      payload: {
        characterId: character.id,
        healthy: live.healthy,
        details: health?.details,
      },
    });

    const refreshed = this.listCharacters().find(c => c.id === character.id);
    if (!refreshed) {
      throw new NotFoundError('Character', characterId);
    }
    return refreshed;
  }

  async submitOrchestrationGoal(
    req: OrchestrationGoalBridgeRequest
  ): Promise<{ task: Task; planSteps: number }> {
    const targetCharacterId = req.characterId ?? 'hermes';
    const character = this.database.getCharacter(targetCharacterId);
    const agentId = character?.agentId ?? 'hermes';

    const orchPerm = await this.permissionManager.enforce(
      agentId,
      {
        type: 'tool_use',
        resource: 'orchestration:delegate',
        metadata: { sessionId: req.sessionId, characterId: targetCharacterId },
      },
      character?.name
    );
    if (!orchPerm.allowed) {
      throw new PermissionError(orchPerm.reason ?? `Orchestration denied for ${agentId}`, {
        agentId,
        characterId: targetCharacterId,
      });
    }

    const compactTitle = req.goal.trim().replace(/\s+/g, ' ');
    const title = compactTitle.length > 80 ? `${compactTitle.slice(0, 77)}...` : compactTitle;

    const result = await this.orchestrator.submitGoal({
      title,
      description: req.goal,
      priority: 'normal',
      supervisorId: agentId,
      autoExecute: true,
    });

    const primaryTask = result.tasks[0];
    if (!primaryTask) {
      throw new AppError('Orchestrator did not produce any task', 'ORCHESTRATION_EMPTY', true);
    }

    for (const task of result.tasks) {
      this.orchestrationSessionLinks.set(task.id, {
        characterId: targetCharacterId,
        sessionId: req.sessionId,
      });
    }

    this.database.appendAuditLog({
      component: 'mansion-runtime',
      action: 'orchestration_goal_submitted',
      agentId,
      payload: {
        taskId: primaryTask.id,
        rootGroupId: result.rootGroupId,
        characterId: targetCharacterId,
        steps: result.tasks.length,
      },
    });

    return {
      task: primaryTask,
      planSteps: result.tasks.length,
    };
  }

  listPendingApprovals(): ApprovalRequest[] {
    return this.approvalManager.getPending();
  }

  listTasks(): Task[] {
    return this.database.listTasks();
  }

  async cancelTask(taskId: string): Promise<boolean> {
    return this.orchestrator.cancelTask(taskId);
  }

  handleApprovalRequest(request: ApprovalRequest): void {
    if (this.emittedApprovalRequests.has(request.id) || this.settledApprovalIds.has(request.id)) {
      return;
    }
    this.emittedApprovalRequests.add(request.id);
    if (this.emittedApprovalRequests.size > 1000) {
      const oldest = this.emittedApprovalRequests.values().next().value;
      if (oldest) {
        this.emittedApprovalRequests.delete(oldest);
      }
    }

    const characterId = this.resolveCharacterIdForAgent(request.agentId);
    const turn = this.findActiveTurnForAgent(request.agentId);
    const live = this.getOrCreateAgentState(request.agentId);
    live.operationalStatus = 'waiting_approval';
    live.lastActivityAt = Date.now();

    this.publishEnvelope({
      eventType: 'approval.requested',
      sourceEventType: 'approval_request',
      agentId: request.agentId,
      characterId,
      sessionId: turn?.sessionId ?? live.activeSessionId,
      runId: turn?.runId ?? live.activeRunId,
      taskId: null,
      messageId: turn?.assistantMessageId ?? null,
      reliability: 'confirmed',
      payload: {
        approvalId: request.id,
        agentName: request.agentName,
        type: request.type,
        resource: request.resource,
        preview: request.preview,
        expiresAt: request.timestamp + request.timeoutMs,
      },
    });
    this.publishOfficePresenceUpdated('approval_requested');
  }

  handleApprovalResolved(resolution: ApprovalResolution): void {
    const wasShownToMaster = this.emittedApprovalRequests.delete(resolution.approvalId);
    this.settledApprovalIds.add(resolution.approvalId);
    if (this.settledApprovalIds.size > 1000) {
      const oldest = this.settledApprovalIds.values().next().value;
      if (oldest) this.settledApprovalIds.delete(oldest);
    }
    // Decided by the CEO gate: it was never shown, so there is nothing to close on screen.
    if (!wasShownToMaster) return;
    const pending = this.findActiveTurnForAnyAgent();
    const agentId = pending?.agentId ?? 'hermes';
    const characterId = pending?.characterId ?? this.resolveCharacterIdForAgent(agentId);
    const live = this.getOrCreateAgentState(agentId);
    if (live.operationalStatus === 'waiting_approval') {
      live.operationalStatus = pending ? 'working' : 'idle';
    }

    this.publishEnvelope({
      eventType: 'approval.resolved',
      sourceEventType: 'approval_resolved',
      agentId,
      characterId,
      sessionId: pending?.sessionId ?? live.activeSessionId,
      runId: pending?.runId ?? live.activeRunId,
      messageId: pending?.assistantMessageId ?? null,
      reliability: 'confirmed',
      payload: {
        approvalId: resolution.approvalId,
        decision: resolution.decision,
        reason: resolution.reason,
        resolvedAt: resolution.resolvedAt,
        timedOut: resolution.timedOut,
        decidedBy: resolution.decidedBy,
      },
    });
    this.publishOfficePresenceUpdated('approval_resolved');
  }

  handleCharacterActivity(activity: {
    characterId: string;
    agentId: AdapterId;
    agentProfileId?: string;
    taskId: string;
    status: 'working' | 'idle' | 'waiting_approval' | 'error';
  }): void {
    this.publishEnvelope({
      eventType: 'agent.status_changed',
      sourceEventType: 'status_change',
      agentId: activity.agentId,
      characterId: activity.characterId,
      taskId: activity.taskId,
      reliability: 'confirmed',
      payload: {
        status: activity.status,
        agentProfileId: activity.agentProfileId,
        characterId: activity.characterId,
        taskId: activity.taskId,
      },
    });
    this.publishOfficePresenceUpdated('character_activity');
  }

  handleOrchestrationEvent(event: OrchestrationEvent): void {
    const task = this.database.getTask(event.taskId);
    const link = this.orchestrationSessionLinks.get(event.taskId);
    const orgProfile = event.agentProfileId
      ? this.database.org.getAgentProfile(event.agentProfileId)
      : null;
    const agentId = event.agentId ?? orgProfile?.providerAdapterId ?? task?.assignee ?? 'hermes';
    const characterId =
      link?.characterId ?? orgProfile?.characterId ?? this.resolveCharacterIdForAgent(agentId);

    let eventType: BridgeEventType = 'orchestration.updated';
    if (event.type === 'execution_started' || event.type === 'workflow_started') {
      eventType = 'task.started';
    } else if (event.type === 'execution_completed' || event.type === 'workflow_completed') {
      eventType = 'task.completed';
    } else if (event.type === 'execution_failed' || event.type === 'workflow_failed') {
      eventType = 'task.failed';
    }

    this.publishEnvelope({
      eventType,
      sourceEventType: event.type,
      agentId,
      characterId,
      sessionId: link?.sessionId ?? null,
      runId: event.executionId ?? null,
      taskId: event.taskId,
      reliability: 'confirmed',
      payload: {
        orchestrationEventType: event.type,
        message: event.message,
        taskStatus: task?.status,
        taskTitle: task?.title,
        agentProfileId: event.agentProfileId,
        projectId: event.projectId,
        workflowRunId: event.workflowRunId,
        handoffId: event.handoffId,
      },
    });
    this.recordActivityFromOrchestration(event, {
      agentId,
      characterId,
      profileId: event.agentProfileId ?? task?.assigneeProfileId ?? null,
      taskTitle: task?.title ?? event.taskId,
      channelId: task?.channelId ?? null,
      conversationSessionId: link?.sessionId ?? null,
    });
    this.publishOfficePresenceUpdated(`orchestration:${event.type}`);
  }

  private async startOrchestratedGoalTurn(
    session: ConversationSession,
    character: Character,
    userMessage: StoredConversationMessage,
    goal: string,
    now: number
  ): Promise<SendConversationMessageResult> {
    const assistantMessageId = generateUUID();
    const { task, planSteps } = await this.submitOrchestrationGoal({
      goal,
      characterId: character.id,
      sessionId: session.id,
    });

    const summary = `Orquestração iniciada (${planSteps} etapa(s)): ${task.title}`;
    this.database.appendConversationMessage({
      id: assistantMessageId,
      characterId: character.id,
      sessionId: session.id,
      role: 'assistant',
      content: summary,
      status: 'completed',
      timestamp: now + 1,
      metadata: {
        agentId: character.agentId,
        taskId: task.id,
        orchestrated: true,
      },
    });

    return {
      ok: true,
      sessionId: session.id,
      characterId: character.id,
      agentId: character.agentId,
      userMessage,
      assistantMessageId,
      streamingSupported: false,
      orchestrated: true,
      taskId: task.id,
      acceptedAt: now,
    };
  }

  private async executeManagedTurn(
    turn: ActiveTurnState,
    content: string,
    _model?: string
  ): Promise<void> {
    try {
      const result = await this.handlers.sendMessage({
        sessionId: turn.sessionId,
        message: content,
        options: { stream: true },
        adapterId: turn.agentId,
      });

      if (!turn.settled) {
        if (result.success) {
          this.settleTurn(turn, 'completed');
        } else {
          this.settleTurn(turn, 'error', result.error ?? 'Execution failed');
        }
      }
    } catch (error) {
      if (!turn.settled) {
        this.settleTurn(
          turn,
          'error',
          sanitizeErrorMessage(error instanceof Error ? error.message : String(error))
        );
      }
    } finally {
      this.activeTurnsBySession.delete(turn.sessionId);
      this.refreshSessionState(turn.sessionId, { activeTool: null });
    }
  }

  /** The agent could not reopen its session and answered from the history kept by the app. */
  private startedOver(turn: ActiveTurnState): boolean {
    const before = this.database.getSessionProviderState(turn.sessionId);
    const now = this.registry.getAdapter(turn.agentId)?.getResumeState?.(turn.sessionId);
    if (!before || !now) return false;
    return Object.entries(before).some(([key, value]) => key !== 'nativeCwd' && now[key] !== value);
  }

  private persistResumeState(sessionId: string, agentId: string): void {
    try {
      const adapter = this.registry.getAdapter(agentId);
      const state = adapter?.getResumeState?.(sessionId) ?? null;
      if (state) this.database.setSessionResumeState(sessionId, 'provider_resumable', state);
      else this.database.setSessionResumeState(sessionId, 'history_only');
    } catch (error) {
      this.logger.warn({
        action: 'session_resume_state_failed',
        agentId,
        sessionId,
        payload: { error: error instanceof Error ? error.message : String(error) },
      });
    }
  }

  private settleTurn(
    turn: ActiveTurnState,
    status: Extract<ConversationMessageStatus, 'completed' | 'interrupted' | 'error'>,
    errorDetail?: string
  ): void {
    if (turn.settled) {
      return;
    }
    turn.settled = true;

    const finalContent =
      turn.buffer.length > 0
        ? turn.buffer
        : status === 'interrupted'
          ? '[Execução cancelada]'
          : status === 'error'
            ? (errorDetail ?? 'Falha durante a execução do agente.')
            : '';

    this.database.updateConversationEntry(turn.characterId, turn.assistantMessageId, {
      content: finalContent,
      status,
      errorDetail,
      metadata: {
        runId: turn.runId,
        completedAt: Date.now(),
        ...(turn.context ? { context: turn.context } : {}),
        ...(this.startedOver(turn) ? { nativeSessionRestarted: true } : {}),
      },
    });
    this.database.touchSessionRecord(turn.sessionId, Date.now());
    this.persistResumeState(turn.sessionId, turn.agentId);

    if (status === 'completed') {
      this.publishEnvelope({
        eventType: 'message.completed',
        sourceEventType: 'turn_complete',
        agentId: turn.agentId,
        characterId: turn.characterId,
        sessionId: turn.sessionId,
        runId: turn.runId,
        messageId: turn.assistantMessageId,
        reliability: 'confirmed',
        payload: {
          content: finalContent,
          status: 'completed',
          role: 'assistant',
        },
      });
    }
    if (finalContent) {
      this.recordConversationActivity({
        kind:
          status === 'completed'
            ? 'message_completed'
            : status === 'interrupted'
              ? 'run_cancelled'
              : 'run_failed',
        agentId: turn.agentId,
        characterId: turn.characterId,
        sessionId: turn.sessionId,
        runId: turn.runId,
        idSuffix: status === 'completed' ? 'msg:final' : 'run:end',
        summary: finalContent,
      });
    }
  }

  /** Conversation-side timeline entries the runtime itself knows (user line, final reply). */
  private recordConversationActivity(input: {
    kind: 'message_sent' | 'message_completed' | 'run_cancelled' | 'run_failed';
    agentId: string;
    characterId: string;
    sessionId: string;
    runId: string | null;
    idSuffix: string;
    summary: string;
  }): void {
    if (!this.activity) return;
    try {
      const ctx = this.activityContextFor({
        agentId: input.agentId,
        characterId: input.characterId,
        sessionId: input.sessionId,
        runId: input.runId,
        turn: this.activeTurnsBySession.get(input.sessionId),
      });
      this.activity.record(
        {
          id: `${input.agentId}:${input.sessionId}:${input.runId ?? 'norun'}:${input.idSuffix}`,
          timestamp: Date.now(),
          kind: input.kind,
          status:
            input.kind === 'run_failed'
              ? 'failed'
              : input.kind === 'run_cancelled'
                ? 'info'
                : 'completed',
          toolName: null,
          toolCallId: null,
          durationMs: null,
          exitCode: null,
          files: [],
          summary: sanitizeActivityText(input.summary, 200),
          reliability: 'confirmed',
          filesInferred: false,
          upsert: false,
        },
        { ...ctx, sessionId: input.sessionId }
      );
    } catch {
      // never block a conversation on observability
    }
  }

  private handleTypedAgentEvent(event: TypedAgentEvent): void {
    const agentId = event.source;
    const sessionId =
      event.sessionId ?? this.extractString(event.payload as Record<string, unknown>, 'sessionId');
    const turn = sessionId ? this.activeTurnsBySession.get(sessionId) : undefined;
    const runId =
      event.runId ??
      this.extractString(event.payload as Record<string, unknown>, 'runId') ??
      turn?.runId ??
      null;

    if (this.dedupManager && event.sequence !== undefined) {
      const streamKey = `${agentId}:${sessionId ?? 'global'}:${runId ?? 'none'}`;
      const dedup = this.dedupManager.check({
        sequence: event.sequence,
        streamId: streamKey,
        event,
      });
      if (!dedup.shouldProcess) {
        return;
      }
    }

    if (event.type === 'environment:event') {
      const envReliability: EventReliability =
        event.reliability === 'confirmed' || event.reliability === 'inferred'
          ? event.reliability
          : 'confirmed';
      this.publishEnvelope({
        eventType: event.payload.eventType as BridgeEventType,
        sourceEventType: event.type,
        agentId: event.source,
        characterId: event.payload.characterId ?? null,
        sessionId: sessionId ?? null,
        runId: runId ?? null,
        reliability: envReliability,
        payload: {
          ...event.payload.data,
          revision: event.payload.revision ?? this.environmentContext?.revision ?? null,
          roomId: event.payload.roomId ?? null,
          floor: event.payload.floor ?? null,
        },
      });
      return;
    }

    if (event.type !== 'agent:disconnected' && event.type !== 'error') {
      this.heartbeatMonitor?.receiveHeartbeat(agentId, { eventType: event.type });
    }

    const live = this.getOrCreateAgentState(agentId);
    const reliability: EventReliability =
      event.reliability === 'confirmed' || event.reliability === 'inferred'
        ? event.reliability
        : 'fallback';
    const execution = this.activity?.getExecution(sessionId);
    const characterId =
      turn?.characterId ??
      this.extractString(event.payload, 'characterId') ??
      execution?.characterId ??
      this.resolveCharacterIdForAgent(agentId);

    if (runId) {
      live.activeRunId = runId;
    }
    if (sessionId) {
      live.activeSessionId = sessionId;
    }
    live.lastActivityAt = event.timestamp;
    live.reliability = reliability;

    if (sessionId) {
      this.stateRecovery?.registerSession({
        sessionId,
        adapterId: agentId,
        status: live.operationalStatus,
        lastEvent: event,
        lastEventTimestamp: event.timestamp,
        createdAt: event.timestamp,
        updatedAt: event.timestamp,
        metadata: characterId ? { characterId } : {},
      });
    }
    if (runId && sessionId) {
      this.stateRecovery?.registerExecution({
        runId,
        sessionId,
        adapterId: agentId,
        status: live.operationalStatus,
        lastEvent: event,
        lastEventTimestamp: event.timestamp,
        createdAt: event.timestamp,
        updatedAt: event.timestamp,
        metadata: {},
      });
    }

    this.processEventEffects(event, live, turn, {
      agentId,
      characterId,
      sessionId,
      runId,
      reliability,
    });
    this.trackSessionEvent(event, live, sessionId ?? null);
    this.recordActivityFromEvent(event, {
      agentId,
      characterId,
      sessionId: sessionId ?? null,
      runId,
      turn,
      execution,
    });
    if (event.type !== 'message_delta' && event.type !== 'message_complete') {
      this.publishOfficePresenceUpdated(`agent_event:${event.type}`);
    }
  }

  private processEventEffects(
    event: TypedAgentEvent,
    live: AgentLiveState,
    turn: ActiveTurnState | undefined,
    corr: {
      agentId: string;
      characterId: string | null;
      sessionId: string | null;
      runId: string | null;
      reliability: EventReliability;
    }
  ): void {
    switch (event.type) {
      case 'agent:connected': {
        live.connected = true;
        live.healthy = true;
        live.lastError = null;
        if (!this.isBusyStatus(live.operationalStatus)) {
          live.operationalStatus = 'idle';
        }
        this.publishEnvelope({
          eventType: 'agent.connected',
          sourceEventType: event.type,
          agentId: corr.agentId,
          characterId: corr.characterId,
          reliability: corr.reliability,
          payload: {
            connected: true,
            operationalStatus: live.operationalStatus,
            capabilities: event.payload.capabilities,
          },
        });
        break;
      }

      case 'agent:disconnected': {
        live.connected = false;
        live.healthy = false;
        live.operationalStatus = 'disconnected';
        live.activeTool = null;
        live.lastError = event.payload.reason ?? null;
        this.publishEnvelope({
          eventType: 'agent.disconnected',
          sourceEventType: event.type,
          agentId: corr.agentId,
          characterId: corr.characterId,
          reliability: corr.reliability,
          payload: {
            connected: false,
            operationalStatus: 'disconnected',
            reason: event.payload.reason ?? null,
          },
        });
        break;
      }

      case 'status_change': {
        live.operationalStatus = event.payload.status;
        if (event.payload.status === 'idle') {
          live.activeTool = null;
        }
        if (event.payload.status === 'disconnected' || event.payload.status === 'offline') {
          live.connected = false;
        } else {
          live.connected = true;
          live.healthy = true;
        }
        this.publishEnvelope({
          eventType: 'agent.status_changed',
          sourceEventType: event.type,
          agentId: corr.agentId,
          characterId: corr.characterId,
          sessionId: corr.sessionId,
          runId: corr.runId,
          messageId: turn?.assistantMessageId ?? null,
          reliability: corr.reliability,
          payload: {
            connected: live.connected,
            busy: this.isBusyStatus(live.operationalStatus),
            status: event.payload.status,
            previous: event.payload.previous,
            activeTool: live.activeTool,
          },
        });
        break;
      }

      case 'execution:started': {
        live.connected = true;
        live.healthy = true;
        live.lastError = null;
        if (!this.isBusyStatus(live.operationalStatus)) {
          live.operationalStatus = 'thinking';
        }
        if (turn && event.payload.runId) {
          turn.runId = event.payload.runId;
        }
        this.publishEnvelope({
          eventType: 'run.started',
          sourceEventType: event.type,
          agentId: corr.agentId,
          characterId: corr.characterId,
          sessionId: corr.sessionId,
          runId: corr.runId,
          messageId: turn?.assistantMessageId ?? null,
          reliability: corr.reliability,
          payload: {
            operationalStatus: live.operationalStatus,
          },
        });
        break;
      }

      case 'message_delta': {
        if (turn) {
          turn.buffer = event.payload.alreadyStreamed
            ? turn.buffer + event.payload.text
            : event.payload.text;
          const now = Date.now();
          if (now - turn.lastPersistAt >= 250) {
            turn.lastPersistAt = now;
            this.database.updateConversationEntry(turn.characterId, turn.assistantMessageId, {
              content: turn.buffer,
              status: 'streaming',
            });
          }
        }
        this.publishEnvelope({
          eventType: 'message.delta',
          sourceEventType: event.type,
          agentId: corr.agentId,
          characterId: corr.characterId,
          sessionId: corr.sessionId,
          runId: corr.runId,
          messageId: turn?.assistantMessageId ?? null,
          reliability: corr.reliability,
          payload: {
            delta: event.payload.text,
            alreadyStreamed: event.payload.alreadyStreamed,
            accumulatedText: turn?.buffer ?? event.payload.text,
          },
        });
        break;
      }

      case 'message_complete': {
        if (turn) turn.context = event.payload.context;
        if (turn && event.payload.text.length > 0) {
          turn.buffer = event.payload.text;
          this.database.updateConversationEntry(turn.characterId, turn.assistantMessageId, {
            content: turn.buffer,
            status: 'streaming',
          });
        }
        break;
      }

      case 'tool_start': {
        live.activeTool = event.payload.tool;
        live.operationalStatus = RESEARCH_TOOLS.has(event.payload.tool) ? 'researching' : 'working';
        if (turn) {
          turn.activeTool = event.payload.tool;
        }
        this.publishEnvelope({
          eventType: 'tool.started',
          sourceEventType: event.type,
          agentId: corr.agentId,
          characterId: corr.characterId,
          sessionId: corr.sessionId,
          runId: corr.runId,
          messageId: turn?.assistantMessageId ?? null,
          reliability: corr.reliability,
          payload: {
            toolName: event.payload.tool,
            toolCallId: event.payload.toolCallId,
            preview: event.payload.preview,
            operationalStatus: live.operationalStatus,
          },
        });
        break;
      }

      case 'tool_complete': {
        if (turn?.activeTool === event.payload.tool) {
          turn.activeTool = null;
        }
        if (live.activeTool === event.payload.tool) {
          live.activeTool = null;
        }
        this.publishEnvelope({
          eventType: 'tool.completed',
          sourceEventType: event.type,
          agentId: corr.agentId,
          characterId: corr.characterId,
          sessionId: corr.sessionId,
          runId: corr.runId,
          messageId: turn?.assistantMessageId ?? null,
          reliability: corr.reliability,
          payload: {
            toolName: event.payload.tool,
            toolCallId: event.payload.toolCallId,
            isError: Boolean(event.payload.error),
            duration: event.payload.duration,
            preview: event.payload.preview,
          },
        });
        break;
      }

      case 'tool_error': {
        live.activeTool = null;
        this.publishEnvelope({
          eventType: 'tool.failed',
          sourceEventType: event.type,
          agentId: corr.agentId,
          characterId: corr.characterId,
          sessionId: corr.sessionId,
          runId: corr.runId,
          messageId: turn?.assistantMessageId ?? null,
          reliability: corr.reliability,
          payload: {
            toolName: event.payload.tool,
            toolCallId: event.payload.toolCallId,
            error: event.payload.error,
          },
        });
        break;
      }

      case 'approval_request': {
        // Not published from here: the ApprovalManager is the only source of approvals shown to the
        // Master (handleApprovalRequest via onRequest). The orchestrator forwards this event before
        // the CEO gate decides, so publishing it would ask the Master about routine tools.
        break;
      }

      case 'approval_resolved': {
        if (
          !this.emittedApprovalRequests.has(event.payload.approvalId) &&
          !this.settledApprovalIds.has(event.payload.approvalId)
        ) {
          const resolvedTurn = this.findActiveTurnForAgent(corr.agentId);
          this.publishEnvelope({
            eventType: 'approval.resolved',
            sourceEventType: event.type,
            agentId: corr.agentId,
            characterId: corr.characterId,
            sessionId: corr.sessionId ?? resolvedTurn?.sessionId ?? null,
            runId: corr.runId ?? resolvedTurn?.runId ?? null,
            messageId: resolvedTurn?.assistantMessageId ?? null,
            reliability: corr.reliability,
            payload: {
              approvalId: event.payload.approvalId,
              decision: event.payload.decision,
              reason: event.payload.reason,
            },
          });
        }
        break;
      }

      case 'turn_complete': {
        live.activeTool = null;
        live.activeRunId = null;
        live.operationalStatus = event.payload.status === 'failed' ? 'error' : 'idle';

        if (turn && !turn.settled) {
          const mapped =
            event.payload.status === 'cancelled'
              ? 'interrupted'
              : event.payload.status === 'failed'
                ? 'error'
                : 'completed';
          this.settleTurn(
            turn,
            mapped,
            mapped === 'error' ? (live.lastError ?? 'Execução finalizada com erro') : undefined
          );
        }

        if (event.payload.status === 'cancelled') {
          this.publishEnvelope({
            eventType: 'run.cancelled',
            sourceEventType: event.type,
            agentId: corr.agentId,
            characterId: corr.characterId,
            sessionId: corr.sessionId,
            runId: corr.runId,
            messageId: turn?.assistantMessageId ?? null,
            reliability: corr.reliability,
            payload: {
              status: event.payload.status,
              usage: event.payload.usage,
            },
          });
        } else if (event.payload.status === 'failed') {
          this.publishEnvelope({
            eventType: 'run.failed',
            sourceEventType: event.type,
            agentId: corr.agentId,
            characterId: corr.characterId,
            sessionId: corr.sessionId,
            runId: corr.runId,
            messageId: turn?.assistantMessageId ?? null,
            reliability: corr.reliability,
            payload: {
              error: live.lastError ?? 'Execução finalizada com erro',
              usage: event.payload.usage,
            },
          });
        } else {
          this.publishEnvelope({
            eventType: 'run.completed',
            sourceEventType: event.type,
            agentId: corr.agentId,
            characterId: corr.characterId,
            sessionId: corr.sessionId,
            runId: corr.runId,
            messageId: turn?.assistantMessageId ?? null,
            reliability: corr.reliability,
            payload: {
              status: event.payload.status,
              usage: event.payload.usage,
            },
          });
        }
        break;
      }

      case 'execution:completed': {
        live.activeTool = null;
        live.activeRunId = null;
        live.operationalStatus = 'idle';
        if (turn && !turn.settled) {
          this.settleTurn(turn, 'completed');
        }
        break;
      }

      case 'execution:failed':
      case 'error': {
        const msg = event.type === 'execution:failed' ? event.payload.error : event.payload.message;
        live.activeTool = null;
        live.activeRunId = null;
        live.lastError = msg;
        live.operationalStatus = 'error';

        if (turn && !turn.settled) {
          this.settleTurn(turn, 'error', msg);
        }

        this.publishEnvelope({
          eventType: 'run.failed',
          sourceEventType: event.type,
          agentId: corr.agentId,
          characterId: corr.characterId,
          sessionId: corr.sessionId,
          runId: corr.runId,
          messageId: turn?.assistantMessageId ?? null,
          reliability: corr.reliability,
          payload: {
            error: msg,
            code: event.type === 'error' ? event.payload.code : 'EXECUTION_FAILED',
          },
        });
        break;
      }

      default:
        break;
    }
  }

  private handleHeartbeatEvent(event: HeartbeatEvent): void {
    const live = this.getOrCreateAgentState(event.agentId);
    live.lastHealthCheckAt = event.timestamp;

    // A heartbeat proves the adapter process is alive, not that its provider answers
    // (e.g. Hermes API down). Keep the last real health result in that case.
    if (
      event.type === 'heartbeat_received' &&
      this.registry.getCachedHealth(event.agentId)?.healthy === false
    ) {
      live.connected = false;
      live.healthy = false;
      live.lastError = this.registry.getCachedHealth(event.agentId)?.details ?? live.lastError;
      if (!this.isBusyStatus(live.operationalStatus)) live.operationalStatus = 'disconnected';
      return;
    }

    if (
      event.type === 'heartbeat_received' ||
      event.type === 'health_check_passed' ||
      event.type === 'recovery_succeeded'
    ) {
      live.connected = true;
      live.healthy = true;
      live.lastError = null;
      if (!this.isBusyStatus(live.operationalStatus)) {
        live.operationalStatus = 'idle';
      }
      return;
    }

    if (event.type === 'health_check_failed' || event.type === 'recovery_failed') {
      live.connected = false;
      live.healthy = false;
      live.operationalStatus = 'disconnected';
      const details = (event.payload as { details?: unknown } | undefined)?.details;
      if (typeof details === 'string' && details) live.lastError = details;
    }
  }

  // ==========================================================================
  // OBS-ACTIVITY-01 — agent activity timeline
  // ==========================================================================

  /** Called by the orchestrator when an execution gets its (non-conversation) adapter session. */
  registerExecutionSession(ctx: OrchestratorExecutionSessionContext): void {
    if (!this.activity) return;
    const record: ExecutionContextRecord = {
      executionSessionId: ctx.sessionId,
      taskId: ctx.taskId,
      executionId: ctx.executionId,
      runId: ctx.runId,
      profileId: ctx.agentProfileId,
      characterId: ctx.characterId ?? this.resolveCharacterIdForProfile(ctx.agentProfileId),
      agentId: ctx.agentId,
      channelId: ctx.channelId,
      cwd: ctx.cwd,
      startedAt: ctx.startedAt,
      endedAt: null,
      status: 'running',
    };
    this.activity.registerExecution(record);
  }

  listActivity(query: AgentActivityQuery): AgentActivityPage {
    if (!this.activity) return { events: [], latestSequence: 0 };
    return this.activity.list(query);
  }

  getActivitySummary(target: {
    profileId?: string | null;
    characterId?: string | null;
  }): AgentActivitySummary | null {
    if (!this.activity) return null;
    let profileId = target.profileId ?? null;
    let characterId = target.characterId ?? null;
    const profile = profileId ? this.database.org.getAgentProfile(profileId) : null;
    if (profile && !characterId) characterId = profile.characterId ?? null;
    if (!profileId && characterId) profileId = this.resolveProfileIdForCharacter(characterId);
    const character = characterId ? this.database.getCharacter(characterId) : null;
    const agentId =
      profile?.providerAdapterId ?? (character as { agentId?: string } | null)?.agentId ?? null;
    const live = agentId ? this.agentStates.get(agentId) : undefined;

    // Conversation of this agent: a running turn first, then the newest active session.
    let conversationSessionId: string | null = null;
    let conversationRunning = false;
    if (profileId ?? characterId) {
      const activeTurn = profileId
        ? this.findActiveTurnForProfile({ profileId, characterId, adapterId: agentId ?? '' })
        : null;
      if (activeTurn) {
        conversationSessionId = activeTurn.sessionId;
        conversationRunning = true;
      } else {
        const sessions = this.database
          .listSessions(undefined, 50)
          .filter(s => s.status === 'active');
        const mine = sessions.find(s =>
          s.agentProfileId && profileId
            ? s.agentProfileId === profileId
            : s.characterId === characterId
        );
        conversationSessionId = mine?.id ?? null;
        if (mine) {
          const turn = this.activeTurnsBySession.get(mine.id);
          conversationRunning = Boolean(turn && !turn.settled);
        }
      }
    }
    let sessionCwd: string | null = null;
    if (conversationSessionId) {
      try {
        const state = this.database.getSessionProviderState(conversationSessionId);
        sessionCwd = state?.nativeCwd ?? state?.cwd ?? null;
      } catch {
        sessionCwd = null;
      }
    }
    const providerKind = agentId
      ? (this.registry.listPublicInfo().find(a => a.id === agentId)?.providerKind ?? agentId)
      : null;
    return this.activity.summary(
      { profileId, characterId, agentId, providerKind },
      {
        connected: live?.connected ?? false,
        operationalStatus: live?.operationalStatus ?? null,
        activeTool: conversationRunning ? (live?.activeTool ?? null) : null,
        conversationRunning,
        conversationSessionId,
        sessionCwd,
      }
    );
  }

  private resolveProfileIdForCharacter(characterId: string): string | null {
    try {
      const profiles = this.database.org.listAgentProfiles({ includeInactive: false });
      return profiles.find(p => p.characterId === characterId)?.id ?? null;
    } catch {
      return null;
    }
  }

  private resolveCharacterIdForProfile(profileId: string | null): string | null {
    if (!profileId) return null;
    try {
      return this.database.org.getAgentProfile(profileId)?.characterId ?? null;
    } catch {
      return null;
    }
  }

  private resolveActivityTask(target: {
    profileId: string | null;
    characterId: string | null;
  }): AgentActivityTaskView | null {
    if (!target.profileId && !target.characterId) return null;
    const rank: Record<string, number> = {
      running: 0,
      waiting_approval: 1,
      paused: 2,
      assigned: 3,
    };
    let best: Task | null = null;
    for (const task of this.database.listTasks()) {
      if (!(task.status in rank)) continue;
      const mine = target.profileId ? task.assigneeProfileId === target.profileId : false;
      if (!mine) continue;
      if (!best || rank[task.status]! < rank[best.status]!) best = task;
    }
    if (!best) return null;
    const meta = best.metadata;
    const expected =
      typeof meta.expectedOutput === 'string'
        ? meta.expectedOutput
        : best.acceptanceCriteria.length > 0
          ? best.acceptanceCriteria.join('; ')
          : null;
    const deliverables = Array.isArray(meta.deliverables)
      ? (meta.deliverables as unknown[]).filter((d): d is string => typeof d === 'string')
      : [];
    const status =
      best.reviewStatus === 'escalated'
        ? 'escalated'
        : best.status === 'paused'
          ? 'blocked'
          : best.status;
    return {
      taskId: best.id,
      title: best.title,
      status,
      description: best.description.slice(0, 2000),
      expectedOutput: expected,
      assigneeProfileId: best.assigneeProfileId ?? null,
      dependencies: best.dependencies,
      deliverables,
      createdAt: best.createdAt,
      startedAt: best.startedAt ?? null,
    };
  }

  private activityContextFor(input: {
    agentId: string;
    characterId: string | null;
    sessionId: string | null;
    runId: string | null;
    turn?: ActiveTurnState;
    execution?: ExecutionContextRecord;
  }): ActivityContext {
    const exec = input.execution;
    let conversation: ConversationSession | null = null;
    if (!exec && input.sessionId) {
      try {
        conversation = this.database.getSessionRecord(input.sessionId);
      } catch {
        conversation = null;
      }
    }
    const profileId =
      exec?.profileId ??
      conversation?.agentProfileId ??
      (input.characterId ? this.resolveProfileIdForCharacter(input.characterId) : null);
    const providerKind =
      this.registry.listPublicInfo().find(a => a.id === input.agentId)?.providerKind ??
      input.agentId;
    let cwd: string | null = exec?.cwd ?? null;
    if (!cwd && conversation) {
      try {
        const state = this.database.getSessionProviderState(conversation.id);
        cwd = state?.nativeCwd ?? state?.cwd ?? null;
      } catch {
        cwd = null;
      }
    }
    return {
      agentId: input.agentId,
      profileId,
      characterId: input.characterId,
      providerKind,
      sessionId: conversation !== null || input.turn !== undefined ? input.sessionId : null,
      executionSessionId: input.sessionId,
      runId: input.runId,
      taskId: exec?.taskId ?? null,
      executionId: exec?.executionId ?? null,
      channelId:
        exec?.channelId ??
        (conversation as { channelId?: string | null } | null)?.channelId ??
        null,
      cwd,
    };
  }

  private recordActivityFromEvent(
    event: TypedAgentEvent,
    input: {
      agentId: string;
      characterId: string | null;
      sessionId: string | null;
      runId: string | null;
      turn?: ActiveTurnState;
      execution?: ExecutionContextRecord;
    }
  ): void {
    if (!this.activity) return;
    if (event.type === 'message_delta' || event.type === 'status_change') return;
    try {
      const ctx = this.activityContextFor(input);
      const draft = normalizeAgentEvent(event, ctx);
      if (draft) this.activity.record(draft, ctx);
    } catch (error) {
      this.logger.warn({
        action: 'activity_record_failed',
        payload: {
          type: event.type,
          error: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }

  private recordActivityFromOrchestration(
    event: OrchestrationEvent,
    info: {
      agentId: string;
      characterId: string | null;
      profileId: string | null;
      taskTitle: string;
      channelId: string | null;
      conversationSessionId: string | null;
    }
  ): void {
    if (!this.activity) return;
    const kind =
      event.type === 'execution_started'
        ? 'task_received'
        : event.type === 'execution_completed'
          ? 'task_completed'
          : event.type === 'execution_failed'
            ? 'task_failed'
            : null;
    if (!kind) return;
    try {
      const exec = this.activity.findExecutionForTask(event.taskId);
      if (exec && kind !== 'task_received') {
        this.activity.finishExecution(
          exec.executionSessionId,
          kind === 'task_completed' ? 'completed' : 'failed'
        );
      }
      const providerKind =
        this.registry.listPublicInfo().find(a => a.id === info.agentId)?.providerKind ??
        info.agentId;
      this.activity.recordTask(
        kind,
        {
          taskId: event.taskId,
          title: info.taskTitle,
          executionId: event.executionId ?? null,
          detail: kind === 'task_failed' ? (event.message ?? null) : null,
        },
        {
          agentId: info.agentId,
          profileId: info.profileId,
          characterId: info.characterId,
          providerKind,
          sessionId: info.conversationSessionId,
          executionSessionId: exec?.executionSessionId ?? null,
          runId: exec?.runId ?? null,
          taskId: event.taskId,
          executionId: event.executionId ?? null,
          channelId: info.channelId,
          cwd: exec?.cwd ?? null,
        }
      );
    } catch (error) {
      this.logger.warn({
        action: 'activity_task_record_failed',
        payload: { error: error instanceof Error ? error.message : String(error) },
      });
    }
  }

  private publishActivityAppended(event: AgentActivityEvent): void {
    this.publishEnvelope({
      eventType: 'activity.appended',
      sourceEventType: event.kind,
      agentId: event.agentId ?? 'system',
      characterId: event.characterId,
      sessionId: event.sessionId,
      runId: event.runId,
      taskId: event.taskId,
      reliability: event.reliability === 'unknown' ? 'fallback' : event.reliability,
      payload: { event },
    });
    for (const l of this.activityListeners) {
      try {
        l(event);
      } catch {
        // listener errors never block recording
      }
    }
  }

  private readonly activityListeners = new Set<(event: AgentActivityEvent) => void>();

  /** Renderer IPC relay for appended activity. */
  onActivityAppended(listener: (event: AgentActivityEvent) => void): () => void {
    this.activityListeners.add(listener);
    return () => this.activityListeners.delete(listener);
  }

  private publishEnvelope(input: {
    eventType: BridgeEventType;
    sourceEventType?: string;
    agentId: string;
    characterId?: string | null;
    sessionId?: string | null;
    runId?: string | null;
    taskId?: string | null;
    messageId?: string | null;
    reliability: EventReliability;
    payload: Record<string, unknown>;
  }): BridgeEventEnvelope {
    const execution = this.activity?.getExecution(input.sessionId ?? null);
    this.sequence += 1;
    const envelope: BridgeEventEnvelope = {
      event_id: generateUUID(),
      sequence: this.sequence,
      timestamp: Date.now(),
      event_type: input.eventType,
      source_event_type: input.sourceEventType,
      agent_id: input.agentId,
      character_id:
        input.characterId ??
        execution?.characterId ??
        this.resolveCharacterIdForAgent(input.agentId),
      session_id: input.sessionId ?? null,
      run_id: input.runId ?? null,
      task_id: input.taskId ?? execution?.taskId ?? null,
      message_id: input.messageId ?? null,
      reliability: input.reliability,
      payload: input.payload,
    };

    this.eventBuffer.push(envelope);
    if (this.eventBuffer.length > this.maxBufferedEvents) {
      this.eventBuffer.shift();
    }

    for (const listener of this.listeners) {
      try {
        listener(envelope);
      } catch (error) {
        this.logger.warn({
          action: 'bridge_listener_error',
          payload: { error: error instanceof Error ? error.message : 'Unknown error' },
        });
      }
    }

    return envelope;
  }

  private resolveCharacterIdForAgent(agentId: string): string | null {
    const chars = this.database.listCharacters().filter(c => c.agentId === agentId);
    if (chars.length === 0) {
      return null;
    }
    return chars.find(c => c.id === agentId)?.id ?? chars[0]?.id ?? null;
  }

  private findActiveTurnForAgent(agentId: string): ActiveTurnState | undefined {
    for (const turn of this.activeTurnsBySession.values()) {
      if (turn.agentId === agentId) {
        return turn;
      }
    }
    return undefined;
  }

  private findActiveTurnForProfile(params: {
    profileId: string;
    characterId: string | null;
    adapterId: string;
  }): {
    sessionId: string;
    characterId: string;
    operationalStatus: AgentStatus;
    activeTool: string | null;
  } | null {
    for (const turn of this.activeTurnsBySession.values()) {
      if (turn.settled) continue;
      let session: ConversationSession | null = null;
      try {
        session = this.database.getSessionRecord(turn.sessionId);
      } catch {
        session = null;
      }
      const matchesProfile = session?.agentProfileId
        ? session.agentProfileId === params.profileId
        : params.characterId !== null && turn.characterId === params.characterId;
      if (!matchesProfile) continue;
      const state = this.sessionStates.get(turn.sessionId);
      return {
        sessionId: turn.sessionId,
        characterId: turn.characterId,
        operationalStatus: state?.operationalStatus ?? 'thinking',
        activeTool: turn.activeTool ?? state?.activeTool ?? null,
      };
    }
    return null;
  }

  private findActiveSessionForProfile(params: {
    profileId: string;
    characterId: string | null;
    adapterId: string;
  }): {
    sessionId: string;
    running: boolean;
    operationalStatus: AgentStatus;
    lastError: string | null;
  } | null {
    const sessions = this.database.listSessions(undefined, 50).filter(s => s.status === 'active');
    for (const session of sessions) {
      const matchesProfile = session.agentProfileId
        ? session.agentProfileId === params.profileId
        : params.characterId !== null && session.characterId === params.characterId;
      if (!matchesProfile) continue;
      const turn = this.activeTurnsBySession.get(session.id);
      const running = Boolean(turn && !turn.settled);
      const state = this.sessionStates.get(session.id);
      if (!running && state?.operationalStatus !== 'error') {
        continue;
      }
      return {
        sessionId: session.id,
        running,
        operationalStatus: running
          ? (state?.operationalStatus ?? 'thinking')
          : (state?.operationalStatus ?? 'idle'),
        lastError: state?.lastError ?? null,
      };
    }
    return null;
  }

  private findActiveTurnForAnyAgent(): ActiveTurnState | undefined {
    for (const turn of this.activeTurnsBySession.values()) {
      return turn;
    }
    return undefined;
  }

  private getOrCreateAgentState(agentId: AdapterId): AgentLiveState {
    let state = this.agentStates.get(agentId);
    if (!state) {
      const info = this.registry.listPublicInfo().find(item => item.id === agentId);
      const cached = this.registry.getCachedHealth(agentId);
      state = {
        connected: info?.healthy ?? false,
        healthy: info?.healthy ?? false,
        operationalStatus: info?.status ?? 'offline',
        activeRunId: null,
        activeSessionId: null,
        activeTool: null,
        lastHealthCheckAt: cached?.checkedAt ?? null,
        lastActivityAt: cached?.checkedAt ?? null,
        reliability: cached ? 'confirmed' : 'inferred',
        lastError: cached?.healthy === false ? (cached.details ?? null) : null,
      };
      this.agentStates.set(agentId, state);
    }
    return state;
  }

  private isBusyStatus(status: AgentStatus): boolean {
    return (
      status === 'thinking' ||
      status === 'working' ||
      status === 'researching' ||
      status === 'waiting_approval' ||
      status === 'finalizing'
    );
  }

  private extractString(payload: Record<string, unknown>, key: string): string | null {
    const val = payload[key];
    return typeof val === 'string' && val.length > 0 ? val : null;
  }

  private storeWorldAction(record: WorldActionRecord): void {
    this.worldActions.set(record.actionId, record);
    if (this.worldActions.size > 200) {
      const oldest = this.worldActions.keys().next().value;
      if (oldest) {
        this.worldActions.delete(oldest);
      }
    }
  }

  private validateWorldActionAgainstEnvironment(
    env: EnvironmentContextSnapshot,
    character: Character,
    input: WorldActionRequestInput
  ):
    | { valid: true; normalizedTargetId: string | null; normalizedTargetFloor: number | null }
    | { valid: false; code: string; reason: string } {
    if (!env.navigation.map_ready) {
      return {
        valid: false,
        code: 'ENVIRONMENT_UNAVAILABLE',
        reason: 'Malha de navegação ainda não está pronta para deslocamento.',
      };
    }

    const occupancy = env.occupancy.find(o => o.entity_id === character.id);
    const currentFloor = occupancy?.floor ?? 0;

    if (input.actionType === 'go_to_floor') {
      const desiredFloor =
        input.targetFloor ??
        (input.targetId !== undefined && /^\d+$/.test(input.targetId.trim())
          ? Number.parseInt(input.targetId.trim(), 10)
          : undefined);
      if (desiredFloor === undefined) {
        return {
          valid: false,
          code: 'ACTION_INCOMPATIBLE',
          reason: 'go_to_floor requer targetFloor numérico.',
        };
      }
      const floorExists = env.floors.some(f => f.index === desiredFloor);
      if (!floorExists) {
        return {
          valid: false,
          code: 'TARGET_NOT_FOUND',
          reason: `Pavimento inexistente: ${desiredFloor}`,
        };
      }
      if (!this.hasFloorConnectivity(env, currentFloor, desiredFloor)) {
        return {
          valid: false,
          code: 'FLOOR_UNREACHABLE',
          reason: `Nenhuma escada acessível conecta o pavimento ${currentFloor} ao ${desiredFloor}.`,
        };
      }
      return {
        valid: true,
        normalizedTargetId: `floor_${desiredFloor}`,
        normalizedTargetFloor: desiredFloor,
      };
    }

    if (input.actionType === 'move_to_room') {
      const target = input.targetId?.trim();
      if (!target) {
        return {
          valid: false,
          code: 'ACTION_INCOMPATIBLE',
          reason: 'move_to_room requer targetId de cômodo.',
        };
      }
      const room = env.rooms.find(
        r => r.id === target || r.name.toLowerCase() === target.toLowerCase()
      );
      if (!room) {
        return {
          valid: false,
          code: 'TARGET_NOT_FOUND',
          reason: `Cômodo não encontrado: ${target}`,
        };
      }
      if (!room.accessible) {
        return {
          valid: false,
          code: 'TARGET_UNREACHABLE',
          reason: `Cômodo "${room.name}" está marcado como inacessível.`,
        };
      }
      if (!this.hasFloorConnectivity(env, currentFloor, room.floor)) {
        return {
          valid: false,
          code: 'FLOOR_UNREACHABLE',
          reason: `Nenhuma escada acessível leva ao pavimento ${room.floor} (${room.name}).`,
        };
      }
      return { valid: true, normalizedTargetId: room.id, normalizedTargetFloor: room.floor };
    }

    if (input.actionType === 'use_workstation' || input.actionType === 'return_to_workstation') {
      const requestedTarget = input.targetId?.trim();
      const ws =
        (requestedTarget
          ? env.workstations.find(
              w =>
                w.id === requestedTarget ||
                w.object_id === requestedTarget ||
                w.label.toLowerCase() === requestedTarget.toLowerCase()
            )
          : undefined) ??
        env.workstations.find(
          w =>
            w.assigned_character_id === character.id ||
            w.id === character.workstation ||
            w.label === character.workstation
        );

      if (!ws) {
        return {
          valid: false,
          code: 'TARGET_NOT_FOUND',
          reason: `Estação de trabalho não encontrada (${requestedTarget ?? character.workstation}).`,
        };
      }
      if (ws.occupied_by && ws.occupied_by !== character.id) {
        return {
          valid: false,
          code: 'TARGET_OCCUPIED',
          reason: `Estação "${ws.label}" já ocupada por ${ws.occupied_by}.`,
        };
      }
      if (!ws.available && ws.occupied_by !== character.id) {
        return {
          valid: false,
          code: 'TARGET_OCCUPIED',
          reason: `Estação "${ws.label}" não está disponível no momento.`,
        };
      }
      if (!this.hasFloorConnectivity(env, currentFloor, ws.floor)) {
        return {
          valid: false,
          code: 'FLOOR_UNREACHABLE',
          reason: `Nenhuma escada acessível leva à estação "${ws.label}" (pavimento ${ws.floor}).`,
        };
      }
      return { valid: true, normalizedTargetId: ws.id, normalizedTargetFloor: ws.floor };
    }

    // sit_on_object or interact_with_object
    const target = input.targetId?.trim();
    if (!target) {
      return {
        valid: false,
        code: 'ACTION_INCOMPATIBLE',
        reason: `${input.actionType} requer targetId de objeto.`,
      };
    }

    const obj = env.installed_objects.find(
      o => o.id === target || o.asset_id === target || o.name.toLowerCase() === target.toLowerCase()
    );
    if (!obj) {
      return {
        valid: false,
        code: 'TARGET_NOT_FOUND',
        reason: `Objeto não encontrado no ambiente: ${target}`,
      };
    }

    if (input.actionType === 'sit_on_object') {
      const canSit = obj.interaction_kinds.includes('sit') || obj.category === 'assentos';
      if (!canSit) {
        return {
          valid: false,
          code: 'ACTION_INCOMPATIBLE',
          reason: `Objeto "${obj.name}" (${obj.category}) não é um assento compatível.`,
        };
      }
    } else if (obj.interaction_kinds.length === 0) {
      return {
        valid: false,
        code: 'ACTION_INCOMPATIBLE',
        reason: `Objeto "${obj.name}" não possui interações suportadas.`,
      };
    }

    if (obj.occupied_by && obj.occupied_by !== character.id) {
      return {
        valid: false,
        code: 'TARGET_OCCUPIED',
        reason: `Objeto "${obj.name}" já ocupado por ${obj.occupied_by}.`,
      };
    }
    if (!this.hasFloorConnectivity(env, currentFloor, obj.floor)) {
      return {
        valid: false,
        code: 'FLOOR_UNREACHABLE',
        reason: `Objeto "${obj.name}" está em pavimento (${obj.floor}) sem conexão acessível.`,
      };
    }
    return { valid: true, normalizedTargetId: obj.id, normalizedTargetFloor: obj.floor };
  }

  private hasFloorConnectivity(
    env: EnvironmentContextSnapshot,
    fromFloor: number,
    toFloor: number
  ): boolean {
    if (fromFloor === toFloor) {
      return true;
    }
    // Check direct or multi-hop accessible stair connections
    const visited = new Set<number>([fromFloor]);
    const queue: number[] = [fromFloor];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur === undefined) {
        continue;
      }
      for (const stair of env.stairs_and_connections) {
        if (!stair.accessible || !stair.clear_landing) {
          continue;
        }
        const nextFloor =
          stair.from_floor === cur
            ? stair.to_floor
            : stair.to_floor === cur
              ? stair.from_floor
              : null;
        if (nextFloor === null || visited.has(nextFloor)) {
          continue;
        }
        if (nextFloor === toFloor) {
          return true;
        }
        visited.add(nextFloor);
        queue.push(nextFloor);
      }
    }
    return false;
  }

  private buildEnvironmentSummaryText(env: EnvironmentContextSnapshot): string {
    const floorSummary = env.floors
      .map(
        f =>
          `Pavimento ${f.index} (${f.name}, alt=${f.elevation_m}m${f.active ? ', ativo' : ''}${f.void_zones.length > 0 ? `, vazios=${f.void_zones.length}` : ''})`
      )
      .join('; ');
    const roomSummary = env.rooms
      .map(
        r =>
          `${r.id}[p${r.floor},${r.bounds.width_m.toFixed(1)}x${r.bounds.depth_m.toFixed(1)}m,${r.accessible ? 'ok' : 'bloqueado'}]`
      )
      .join(', ');
    const wsSummary = env.workstations
      .map(
        w =>
          `${w.id}(${w.room_id},p${w.floor},${w.occupied_by ? `ocupado:${w.occupied_by}` : 'livre'})`
      )
      .join(', ');
    const occSummary = env.occupancy
      .map(o => `${o.entity_id}@${o.room_id}(p${o.floor})`)
      .join(', ');

    return [
      `Ambiente ${env.environment_id} rev=${env.revision} nav=${env.navigation.map_ready ? 'pronta' : 'pendente'}`,
      `Pavimentos: ${floorSummary}`,
      `Cômodos (${env.rooms.length}): ${roomSummary}`,
      `Escadas (${env.stairs_and_connections.length}), Portas (${env.doors_and_passages.length}), Objetos (${env.installed_objects.length})`,
      `Estações: ${wsSummary || 'nenhuma'}`,
      `Ocupação: ${occSummary || 'nenhuma'}`,
    ].join('\n');
  }

  getUsageMonitoringSummary(filters: UsageFilterParams = {}): UsageMonitoringSummary | null {
    return this.usageTracker ? this.usageTracker.getMonitoringSummary(filters) : null;
  }

  // ==========================================================================
  // ADR-012 — operational agents in conversations
  // ==========================================================================

  /** Operational agents the conversation selector can offer, with their real runtime state. */
  listOperationalAgents(): OperationalAgentSummary[] {
    const publicInfos = new Map(this.registry.listPublicInfo().map(i => [i.id, i]));
    const characters = new Map(this.database.listCharacters().map(c => [c.id, c]));
    return this.database.org.listAgentProfiles({ includeInactive: true }).map(profile => {
      const adapterId = adapterIdForProfile(this.database, profile);
      const account = profile.providerConfigId
        ? this.database.central.getProviderConfig(profile.providerConfigId)
        : null;
      const info = publicInfos.get(adapterId);
      const registered = Boolean(this.registry.getAdapter(adapterId));
      const connected = registered && Boolean(info?.healthy ?? info?.enabled);
      let unavailableReason: string | undefined;
      if (!profile.active) unavailableReason = 'Agente desativado';
      else if (profile.providerConfigId && !account) unavailableReason = 'Conta removida';
      else if (account && !account.enabled) unavailableReason = 'Conta desativada pelo usuário';
      else if (!registered) unavailableReason = this.registry.describeUnavailable(adapterId);
      else if (!connected)
        unavailableReason =
          info?.lastError ?? this.registry.getInitError(adapterId) ?? 'Desconectado';
      const live = this.agentStates.get(adapterId);
      return {
        id: profile.id,
        name: profile.name,
        description: profile.description,
        roleId: profile.roleId,
        characterId: profile.characterId,
        characterName: profile.characterId ? characters.get(profile.characterId)?.name : undefined,
        providerConfigId: account?.id,
        providerKind: account?.providerKind,
        providerName: account?.name,
        accountLabel: account?.accountLabel,
        adapterId,
        modelId:
          (profile.modelId === 'auto' ? undefined : nonEmpty(profile.modelId)) ??
          nonEmpty(account?.defaultModel),
        active: profile.active,
        connected,
        operationalStatus: live?.operationalStatus ?? (connected ? 'idle' : 'disconnected'),
        executable: !unavailableReason,
        unavailableReason,
      };
    });
  }

  /**
   * Choose which operational agent answers in a conversation. History is kept; the next turn
   * re-binds the runtime (and hands the stored history to stateless runtimes).
   */
  setSessionAgent(sessionId: string, agentProfileId: string | null): ConversationSession {
    const session = this.database.getSessionRecord(sessionId);
    if (!session) throw new NotFoundError('Session', sessionId);
    if (this.handlers.isTurnActive(sessionId) || this.activeTurnsBySession.has(sessionId)) {
      throw new AppError(
        'Aguarde ou cancele a execução atual antes de trocar o agente',
        'TURN_IN_PROGRESS',
        true,
        { sessionId }
      );
    }
    const character = this.database.getCharacter(session.characterId);
    if (!character) throw new NotFoundError('Character', session.characterId);
    if (agentProfileId) {
      const profile = this.database.org.getAgentProfile(agentProfileId);
      if (!profile?.active) {
        throw new ValidationError('Agente operacional inexistente ou desativado', {
          agentProfileId,
        });
      }
    }
    const binding = resolveEffectiveBinding(this.database, character, {
      agentProfileId: agentProfileId ?? undefined,
    });
    if (this.handlers.getSessionMapping(sessionId)) this.handlers.closeSession(sessionId);
    this.database.setSessionBinding(sessionId, {
      agentId: binding.adapterId,
      modelId: binding.modelId,
      agentProfileId,
      providerConfigId: binding.providerConfigId ?? null,
    });
    this.database.appendAuditLog({
      component: 'mansion-runtime',
      action: 'session_agent_changed',
      agentId: binding.adapterId,
      payload: {
        sessionId,
        characterId: character.id,
        fromAgentProfileId: session.agentProfileId ?? null,
        toAgentProfileId: agentProfileId,
        providerConfigId: binding.providerConfigId ?? null,
        modelId: binding.modelId ?? null,
      },
    });
    const updated = this.database.getSessionRecord(sessionId);
    if (!updated) throw new NotFoundError('Session', sessionId);
    this.publishOfficePresenceUpdated('session_agent_changed');
    return updated;
  }

  async listSafeProviders(): Promise<ProviderConfigRecord[]> {
    return this.providerManager ? this.providerManager.listProviders() : [];
  }

  async bindAgentProvider(
    input: AgentProviderBindingInput
  ): Promise<BridgeCharacterSnapshot | null> {
    if (!this.providerManager) {
      throw new ValidationError('ProviderManager indisponível no runtime');
    }
    await this.providerManager.bindAgentToProvider(input);
    const charId = input.characterId?.trim();
    if (charId) {
      return this.listCharacters().find(c => c.id === charId) ?? null;
    }
    return null;
  }

  getPersonalitiesSummary(): {
    personalities: ReturnType<PersonalityService['listPersonalities']>;
    templates: ReturnType<PersonalityService['listTemplates']>;
  } {
    if (!this.personalityService) {
      return { personalities: [], templates: [] };
    }
    return {
      personalities: this.personalityService.listPersonalities(),
      templates: this.personalityService.listTemplates(),
    };
  }

  getStoreSnapshot(): StoreSnapshot | null {
    return this.storeService ? this.storeService.getSnapshot() : null;
  }

  purchaseStoreItem(
    itemId: string,
    quantity = 1
  ): { wallet: StoreWallet; item: StoreCatalogItem; transaction: StoreTransaction } {
    if (!this.storeService) {
      throw new AppError('Serviço da Loja indisponível', 'STORE_UNAVAILABLE', false);
    }
    const result = this.storeService.purchaseItem(itemId, quantity);
    this.publishEnvelope({
      eventType: 'store.updated',
      sourceEventType: 'store:purchased',
      agentId: 'system',
      characterId: null,
      reliability: 'confirmed',
      payload: {
        action: 'purchase',
        itemId: result.item.id,
        ownedQuantity: result.item.ownedQuantity,
        balanceCredits: result.wallet.balanceCredits,
      },
    });
    return result;
  }

  syncStoreInstalledCounts(installedCounts: Record<string, number>): StoreSnapshot {
    if (!this.storeService) {
      throw new AppError('Serviço da Loja indisponível', 'STORE_UNAVAILABLE', false);
    }
    const snap = this.storeService.syncInstalledCounts(installedCounts);
    this.publishEnvelope({
      eventType: 'store.updated',
      sourceEventType: 'store:installed_sync',
      agentId: 'system',
      characterId: null,
      reliability: 'confirmed',
      payload: { action: 'sync_installed' },
    });
    return snap;
  }

  getPreferences(): AppPreferences | null {
    return this.preferencesService ? this.preferencesService.getPreferences() : null;
  }

  updatePreferences(patch: unknown): AppPreferences {
    if (!this.preferencesService) {
      throw new AppError('Serviço de preferências indisponível', 'PREFS_UNAVAILABLE', false);
    }
    const updated = this.preferencesService.updatePreferences(patch);
    this.publishEnvelope({
      eventType: 'preferences.updated',
      sourceEventType: 'preferences:updated',
      agentId: 'system',
      characterId: null,
      reliability: 'confirmed',
      payload: {
        language: updated.language,
        audio: updated.audio,
        graphics: updated.graphics,
        worldTime: updated.worldTime,
        worldSimulation: updated.worldSimulation,
        officeSpace: updated.officeSpace,
      },
    });
    this.publishOfficePresenceUpdated('preferences_updated');
    return updated;
  }

  requestWorldLocateAgent(req: {
    sessionId?: string;
    characterId?: string;
    agentId?: string;
    mode: 'focus' | 'teleport';
  }): { ok: boolean; deliveredClients: number; message: string } {
    const mode: 'focus' | 'teleport' = req.mode === 'teleport' ? 'teleport' : 'focus';
    const sessionId = nonEmpty(req.sessionId) ?? null;
    const session = sessionId ? this.database.getSessionRecord(sessionId) : null;
    const characterId = nonEmpty(req.characterId) ?? nonEmpty(session?.characterId) ?? null;
    const agentId =
      nonEmpty(req.agentId) ??
      nonEmpty(session?.agentProfileId) ??
      nonEmpty(session?.agentId) ??
      'system';

    if (!characterId && !sessionId && agentId === 'system') {
      return {
        ok: false,
        deliveredClients: 0,
        message: 'Nenhum agente ou personagem identificado para localizar.',
      };
    }

    this.publishEnvelope({
      eventType: 'world.locate_agent' as BridgeEventType,
      sourceEventType: 'world:locate_agent',
      agentId,
      characterId,
      sessionId,
      reliability: 'confirmed',
      payload: {
        sessionId: sessionId ?? '',
        characterId: characterId ?? '',
        agentId,
        mode,
      },
    });

    const deliveredClients = this.bridgeClientCountProvider();
    if (deliveredClients <= 0) {
      return {
        ok: false,
        deliveredClients: 0,
        message: 'Mansão 3D (Godot) não está conectada no momento.',
      };
    }

    return {
      ok: true,
      deliveredClients,
      message:
        mode === 'teleport'
          ? 'Master teletransportado até o agente na mansão 3D.'
          : 'Câmera centralizada no agente na mansão 3D.',
    };
  }

  resetControls(): AppPreferences {
    if (!this.preferencesService) {
      throw new AppError('Serviço de preferências indisponível', 'PREFS_UNAVAILABLE', false);
    }
    const updated = this.preferencesService.resetControls();
    this.publishEnvelope({
      eventType: 'preferences.updated',
      sourceEventType: 'preferences:controls_reset',
      agentId: 'system',
      characterId: null,
      reliability: 'confirmed',
      payload: { language: updated.language },
    });
    return updated;
  }

  getShutdownStatus(): ShutdownStatus {
    if (!this.preferencesService) {
      const pendingApprovals = this.listPendingApprovals();
      return {
        safeToQuit: this.activeTurnsBySession.size === 0 && pendingApprovals.length === 0,
        activeTurnsCount: this.activeTurnsBySession.size,
        runningTasksCount: 0,
        activeWorkflowRunsCount: 0,
        pendingApprovalsCount: pendingApprovals.length,
        items: [],
      };
    }
    return this.preferencesService.buildShutdownStatus({
      activeTurnsCount: this.activeTurnsBySession.size,
      pendingApprovals: this.listPendingApprovals(),
    });
  }

  openCentralUi(initialTab?: string, initialAgentId?: string): CentralWindowState {
    if (!this.uiHostController) {
      return {
        open: false,
        initialTab,
        initialAgentId,
        companionHostAvailable: false,
      };
    }
    const state = this.uiHostController.openCentral(initialTab, initialAgentId);
    if (state.open) {
      this.publishEnvelope({
        eventType: 'ui.central.opened',
        sourceEventType: 'ui:central_opened',
        agentId: 'system',
        characterId: null,
        reliability: 'confirmed',
        payload: { ...state },
      });
    }
    return state;
  }

  closeCentralUi(): CentralWindowState {
    if (!this.uiHostController) {
      return { open: false, companionHostAvailable: false };
    }
    const state = this.uiHostController.closeCentral();
    this.publishEnvelope({
      eventType: 'ui.central.closed',
      sourceEventType: 'ui:central_closed',
      agentId: 'system',
      characterId: null,
      reliability: 'confirmed',
      payload: { ...state },
    });
    return state;
  }

  toggleCentralUi(initialTab?: string, initialAgentId?: string): CentralWindowState {
    if (!this.uiHostController) {
      return {
        open: false,
        initialTab,
        initialAgentId,
        companionHostAvailable: false,
      };
    }
    const state = this.uiHostController.toggleCentral(initialTab, initialAgentId);
    this.publishEnvelope({
      eventType: state.open ? 'ui.central.opened' : 'ui.central.closed',
      sourceEventType: state.open ? 'ui:central_opened' : 'ui:central_closed',
      agentId: 'system',
      characterId: null,
      reliability: 'confirmed',
      payload: { ...state },
    });
    return state;
  }

  getCentralUiState(): CentralWindowState {
    return (
      this.uiHostController?.getState() ?? {
        open: false,
        companionHostAvailable: false,
      }
    );
  }

  notifyCentralBoundsChanged(state: CentralWindowState): void {
    this.publishEnvelope({
      eventType: 'ui.central.bounds_changed',
      sourceEventType: 'ui:central_bounds_changed',
      agentId: 'system',
      characterId: null,
      reliability: 'confirmed',
      payload: { ...state },
    });
  }
}
