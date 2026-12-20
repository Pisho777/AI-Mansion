/**
 * Shared Bridge & World Communication Contracts — AI MANSION
 * Standardized DTOs, semantic environment context, validated world actions,
 * and correlated event envelopes between backend and external visual clients (Godot 4.7).
 */

import type {
  AgentCapabilities,
  AgentStatus,
  ApprovalDecision,
  ApprovalRequest,
  ConversationEntry,
  OrchestrationStatusSnapshot,
  Task,
} from './index';
import type { WorldSimulationPreferences } from './central';

export const BRIDGE_PROTOCOL_VERSION = '1.0' as const;

export type EventReliability = 'confirmed' | 'inferred' | 'fallback';

export type EnvironmentEventType =
  | 'environment.room.created'
  | 'environment.room.removed'
  | 'environment.wall.created'
  | 'environment.wall.removed'
  | 'environment.door.created'
  | 'environment.door.removed'
  | 'environment.window.created'
  | 'environment.window.removed'
  | 'environment.stair.created'
  | 'environment.stair.removed'
  | 'environment.object.placed'
  | 'environment.object.moved'
  | 'environment.object.removed'
  | 'environment.navigation.updated'
  | 'environment.floor.changed'
  | 'environment.context.updated'
  | 'environment.action.requested'
  | 'environment.action.completed'
  | 'environment.action.rejected';

export type BridgeEventType =
  | 'system.welcome'
  | 'system.heartbeat'
  | 'agent.connected'
  | 'agent.disconnected'
  | 'agent.status_changed'
  | 'session.created'
  | 'session.completed'
  | 'session.state_changed'
  | 'message.sent'
  | 'message.received'
  | 'message.delta'
  | 'message.completed'
  | 'run.started'
  | 'run.progress'
  | 'run.completed'
  | 'run.failed'
  | 'run.cancelled'
  | 'tool.started'
  | 'tool.completed'
  | 'tool.failed'
  | 'approval.requested'
  | 'approval.resolved'
  | 'task.started'
  | 'task.completed'
  | 'task.failed'
  /** OBS-ACTIVITY-01: one persisted activity timeline entry (payload.event: AgentActivityEvent) */
  | 'activity.appended'
  | 'orchestration.updated'
  | 'ui.central.opened'
  | 'ui.central.closed'
  | 'ui.central.bounds_changed'
  | 'store.updated'
  | 'preferences.updated'
  | 'character.paused'
  | 'character.resumed'
  | 'world.locate_agent'
  | 'office.presence_updated'
  /** WS-SYS-01: workstation events. Frame/action/capture events are transient (not buffered). */
  | 'workstation.status_changed'
  | 'workstation.frame'
  | 'workstation.action'
  | 'workstation.capture'
  | 'workstation.control'
  | 'workstation.wallpapers_changed'
  | EnvironmentEventType;

export type OfficeWorldActivity =
  | 'talking_to_master'
  | 'executing_at_desk'
  | 'deep_focus_work'
  | 'reviewing_deliverable'
  | 'revising_work'
  | 'waiting_briefing'
  | 'handoff_sync'
  | 'waiting_master_approval'
  | 'blocked_error'
  | 'project_standby'
  | 'leisure_free'
  | 'off_duty';

export interface OfficeAgentPresenceView {
  profileId: string;
  characterId: string | null;
  characterName: string;
  displayName: string;
  providerAdapterId: string;
  providerKind: string | null;
  roleId: string | null;
  roleName: string | null;
  roleCategory: string | null;
  isCeo: boolean;
  channelId: string | null;
  channelName: string | null;
  workstationId: string | null;
  assignedFloor: number | null;
  assignedBuildingId: string | null;
  activeProjectId: string | null;
  activeProjectName: string | null;
  activeTaskId: string | null;
  activeTaskTitle: string | null;
  workflowStepKey: string | null;
  taskStatus: string | null;
  reviewStatus: string | null;
  handoffStatus: string | null;
  operationalStatus: AgentStatus;
  worldActivity: OfficeWorldActivity;
  targetZoneType: string;
  targetRoomHint: string | null;
  waitingForProfileId: string | null;
  waitingReason: string | null;
  sessionId: string | null;
  connected: boolean;
  busy: boolean;
  availability: string;
  lastError: string | null;
  updatedAt: number;
}

export interface OfficeProjectStepView {
  key: string;
  name: string;
  status: 'todo' | 'running' | 'review' | 'done' | 'blocked';
  assigneeProfileId: string | null;
  assigneeName: string | null;
  taskId: string | null;
  reviewStatus: string | null;
}

export interface OfficeProjectProgressView {
  projectId: string;
  projectName: string;
  channelId: string | null;
  channelName: string | null;
  status: string;
  progressPercent: number;
  counts: { todo: number; running: number; review: number; done: number; blocked: number };
  steps: OfficeProjectStepView[];
  activeSummary: string;
}

export interface BuildingFloorCapacityView {
  buildingId: string;
  buildingName: string;
  floor: number;
  floorLabel: string;
  channelIds: string[];
  totalWorkstations: number;
  occupiedWorkstations: number;
  freeWorkstations: number;
  overCapacity: boolean;
  excessCount: number;
  recommendation: string | null;
  workstationIds: string[];
}

export interface BridgeEventEnvelope {
  event_id: string;
  sequence: number;
  timestamp: number;
  event_type: BridgeEventType;
  source_event_type?: string;
  agent_id: string;
  character_id: string | null;
  session_id: string | null;
  run_id: string | null;
  task_id: string | null;
  message_id: string | null;
  reliability: EventReliability;
  payload: Record<string, unknown>;
}

// ============================================================================
// Semantic Environment Context Contracts
// ============================================================================

export interface EnvironmentPoint3D {
  x: number;
  y: number;
  z: number;
}

export interface EnvironmentVoidZone {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface EnvironmentFloorInfo {
  index: number;
  id: string;
  name: string;
  elevation_m: number;
  builder_elevation_m?: number;
  ceiling_height_m: number;
  active: boolean;
  void_zones: EnvironmentVoidZone[];
}

export interface EnvironmentRoomBounds {
  min_x: number;
  max_x: number;
  min_z: number;
  max_z: number;
  width_m: number;
  depth_m: number;
  center: EnvironmentPoint3D;
}

export interface EnvironmentRoomInfo {
  id: string;
  name: string;
  floor: number;
  category: string;
  source: 'estate' | 'builder';
  bounds: EnvironmentRoomBounds;
  accessible: boolean;
  building_id?: string;
  zone_type?: string;
  owner_channel_id?: string | null;
  workstation_ids?: string[];
  seat_ids?: string[];
  poi_ids?: string[];
}

export interface EnvironmentDoorPassageInfo {
  id: string;
  wall_id?: string;
  kind: 'door' | 'archway' | 'portal' | 'window';
  floor: number;
  position: EnvironmentPoint3D;
  width_m: number;
  height_m: number;
  sill_y: number;
  connected_rooms: string[];
  source: 'estate' | 'builder';
}

export interface EnvironmentStairConnectionInfo {
  id: string;
  name?: string;
  from_floor: number;
  to_floor: number;
  start: EnvironmentPoint3D;
  end: EnvironmentPoint3D;
  width_m: number;
  clear_landing: boolean;
  accessible: boolean;
  source: 'estate' | 'builder';
}

export interface EnvironmentObjectInfo {
  id: string;
  asset_id: string;
  name: string;
  category: string;
  floor: number;
  room_id: string;
  position: EnvironmentPoint3D;
  rotation_deg: number;
  interaction_kinds: string[];
  occupied_by: string | null;
  available: boolean;
  source: 'estate' | 'builder';
}

export interface EnvironmentWorkstationInfo {
  id: string;
  object_id: string;
  label: string;
  room_id: string;
  floor: number;
  position: EnvironmentPoint3D;
  interaction_kind: string;
  occupied_by: string | null;
  available: boolean;
  assigned_character_id?: string | null;
  building_id?: string;
  tier?: string;
  zone_type?: string;
  owner_channel_id?: string | null;
}

export interface EnvironmentAccessibleAreas {
  floors: number[];
  rooms_by_floor: Record<string, string[]>;
  navigation_ready: boolean;
}

export interface EnvironmentNavigationState {
  map_ready: boolean;
  region_count: number;
  last_baked_at: number;
  active_floor: number;
  view_mode: string;
  custom_wall_count: number;
  custom_door_count: number;
  custom_stair_count: number;
  custom_object_count: number;
}

export interface EnvironmentOccupancyEntry {
  entity_id: string;
  kind: 'master' | 'agent' | 'ambient';
  floor: number;
  room_id: string;
  position: EnvironmentPoint3D;
  operational_status?: string;
  anchor_id?: string | null;
}

export interface EnvironmentContextSnapshot {
  revision: number;
  timestamp: number;
  environment_id: string;
  active_floor: number;
  view_mode: string;
  floors: EnvironmentFloorInfo[];
  rooms: EnvironmentRoomInfo[];
  doors_and_passages: EnvironmentDoorPassageInfo[];
  stairs_and_connections: EnvironmentStairConnectionInfo[];
  installed_objects: EnvironmentObjectInfo[];
  workstations: EnvironmentWorkstationInfo[];
  accessible_areas: EnvironmentAccessibleAreas;
  navigation: EnvironmentNavigationState;
  occupancy: EnvironmentOccupancyEntry[];
  summary_text?: string;
}

export interface EnvironmentEventInput {
  event_type: EnvironmentEventType;
  timestamp?: number;
  payload: Record<string, unknown>;
}

export interface EnvironmentReportRequest {
  snapshot?: EnvironmentContextSnapshot;
  events?: EnvironmentEventInput[];
}

// ============================================================================
// Validated Agent World Action Contracts
// ============================================================================

export type WorldActionType =
  | 'move_to_room'
  | 'use_workstation'
  | 'sit_on_object'
  | 'go_to_floor'
  | 'interact_with_object'
  | 'return_to_workstation';

export type WorldActionStatus =
  'pending' | 'dispatched' | 'in_progress' | 'completed' | 'rejected' | 'cancelled';

export interface WorldActionRequestInput {
  characterId: string;
  actionType: WorldActionType;
  targetId?: string;
  targetFloor?: number;
  reason?: string;
  requestedBy?: 'agent' | 'master' | 'orchestrator';
  sessionId?: string;
  runId?: string;
}

export interface WorldActionRecord {
  actionId: string;
  characterId: string;
  agentId: string;
  actionType: WorldActionType;
  targetId: string | null;
  targetFloor: number | null;
  status: WorldActionStatus;
  requestedBy: 'agent' | 'master' | 'orchestrator';
  reason?: string;
  rejectionCode?: string;
  rejectionReason?: string;
  sessionId?: string | null;
  runId?: string | null;
  finalPosition?: EnvironmentPoint3D;
  finalRoomId?: string;
  finalFloor?: number;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
}

export interface WorldActionResultReport {
  status: 'in_progress' | 'completed' | 'rejected' | 'cancelled';
  code?: string;
  reason?: string;
  finalPosition?: EnvironmentPoint3D;
  finalRoomId?: string;
  finalFloor?: number;
  occupiedObjectId?: string | null;
  snapshot?: EnvironmentContextSnapshot;
}

// ============================================================================
// Conversation, Session & Snapshot Contracts
// ============================================================================

export type SessionResumeStatus =
  'provider_resumable' | 'provider_resumed' | 'history_only' | 'interrupted';

export interface ConversationSession {
  id: string;
  /** Owning channel (ADR-013); absent = global resource */
  channelId?: string;
  characterId: string;
  agentId: string;
  modelId: string;
  /** Operational agent selected for this conversation (ADR-012); absent = character's default */
  agentProfileId?: string;
  /** Account (provider_configs.id) used by the latest execution of this conversation */
  providerConfigId?: string;
  title: string;
  externalSessionId?: string;
  /**
   * How the provider-side context of this session survives an app restart:
   * - provider_resumable: the provider session id is stored and is passed back on the next turn;
   * - provider_resumed: the stored provider session was handed back to the adapter after a restart;
   * - history_only: the adapter cannot resume; history stays local and the provider starts fresh;
   * - interrupted: a turn was cut by a restart/crash and was NOT re-executed.
   */
  resumeStatus?: SessionResumeStatus;
  status: 'active' | 'archived';
  messageCount: number;
  createdAt: number;
  updatedAt: number;
  lastMessageAt: number;
}

export interface BridgeCharacterSnapshot {
  id: string;
  name: string;
  displayName: string;
  role: string;
  department: string;
  agentId: string;
  modelId: string;
  room: string;
  workstation: string;
  restLocation: string;
  enabled: boolean;
  connected: boolean;
  healthy: boolean;
  busy: boolean;
  operationalStatus: AgentStatus;
  activeRunId: string | null;
  activeSessionId: string | null;
  activeTool: string | null;
  version?: string;
  capabilities: AgentCapabilities;
  lastHealthCheckAt: number | null;
  lastActivityAt: number | null;
  reliability: EventReliability;
  lastError: string | null;
  /** Individually paused by the Master: new messages are refused until resumed. */
  paused?: boolean;
  pausedAt?: number | null;
}

export interface BroadcastMessageRequest {
  characterIds: string[];
  content: string;
}

export interface BroadcastMessageResult {
  ok: boolean;
  results: Array<{
    characterId: string;
    ok: boolean;
    sessionId?: string;
    assistantMessageId?: string;
    error?: string;
    code?: string;
  }>;
}

export interface CharacterPauseResult {
  ok: boolean;
  characterId: string;
  paused: boolean;
  cancelledSessions: string[];
}

export interface BridgeAgentSnapshot {
  id: string;
  name: string;
  enabled: boolean;
  connected: boolean;
  healthy: boolean;
  busy: boolean;
  status: AgentStatus;
  version?: string;
  capabilities: AgentCapabilities;
  lastHealthCheckAt: number | null;
  lastError: string | null;
}

/** Most sessions listed as live bots (running ones always included). */
export const ACTIVE_SESSIONS_LIMIT = 24;

/**
 * One conversation seen as a bot in the mansion and in the Central side panel
 * (docs/arquitetura/contrato-sessoes-workflows.md). State is isolated per session. Never carries secrets.
 */
export interface ActiveSessionView {
  sessionId: string;
  characterId: string;
  characterName: string;
  agentId: string;
  agentProfileId: string | null;
  providerId: string | null;
  providerKind: string | null;
  modelId: string;
  title: string;
  operationalStatus: AgentStatus;
  activeTool: string | null;
  connected: boolean;
  running: boolean;
  lastError: string | null;
  lastMessageAt: number;
  updatedAt: number;
}

export interface BridgeSnapshot {
  protocolVersion: typeof BRIDGE_PROTOCOL_VERSION;
  serverTime: number;
  recoverySequence: number;
  characters: BridgeCharacterSnapshot[];
  agents: BridgeAgentSnapshot[];
  sessions: ConversationSession[];
  /** Live conversations (bots): active, running first, capped by worldSimulation */
  activeSessions?: ActiveSessionView[];
  pendingApprovals: ApprovalRequest[];
  tasks: Task[];
  orchestration: OrchestrationStatusSnapshot | null;
  environment?: EnvironmentContextSnapshot | null;
  pendingWorldActions?: WorldActionRecord[];
  officeRoster?: OfficeAgentPresenceView[];
  activeProjects?: OfficeProjectProgressView[];
  officeCapacities?: BuildingFloorCapacityView[];
  worldSimulation?: WorldSimulationPreferences;
}

export interface BridgeHealthSummary {
  ok: boolean;
  protocolVersion: typeof BRIDGE_PROTOCOL_VERSION;
  serverTime: number;
  recoverySequence: number;
  connectedAgents: string[];
  busyAgents: string[];
  bridgeClients: number;
}

export interface BridgeDiscoveryInfo {
  protocolVersion: typeof BRIDGE_PROTOCOL_VERSION;
  host: string;
  port: number;
  httpUrl: string;
  wsUrl: string;
  token: string;
  pid: number;
  startedAt: number;
}

export interface CreateSessionRequest {
  characterId: string;
  title?: string;
  systemPrompt?: string;
  /** Operational agent that answers in this conversation (ADR-012); default = character's agent */
  agentProfileId?: string;
}

/**
 * An operational agent as the conversation selector sees it (ADR-012): who answers, on which
 * account / runtime / model, and whether it can run right now. Never carries secrets.
 */
export interface OperationalAgentSummary {
  id: string;
  name: string;
  description: string;
  roleId?: string;
  characterId?: string;
  characterName?: string;
  providerConfigId?: string;
  providerKind?: string;
  providerName?: string;
  accountLabel?: string;
  adapterId: string;
  modelId?: string;
  active: boolean;
  /** Runtime instance registered and healthy */
  connected: boolean;
  operationalStatus: string;
  /** True when a turn can be sent now */
  executable: boolean;
  unavailableReason?: string;
}

export interface SendConversationMessageRequest {
  characterId?: string;
  content: string;
  model?: string;
  orchestrate?: boolean;
}

export interface SendConversationMessageResult {
  ok: boolean;
  sessionId: string;
  characterId: string;
  agentId: string;
  userMessage: ConversationEntry;
  assistantMessageId: string;
  streamingSupported: boolean;
  orchestrated: boolean;
  taskId?: string;
  acceptedAt: number;
}

export interface ResolveApprovalBridgeRequest {
  decision: ApprovalDecision;
  reason?: string;
  adapterId?: string;
}

export interface OrchestrationGoalBridgeRequest {
  goal: string;
  characterId?: string;
  sessionId?: string;
  metadata?: Record<string, unknown>;
}

export interface BridgeRecoveryResponse {
  sequence: number;
  snapshotRequired: boolean;
  events: BridgeEventEnvelope[];
  snapshot?: BridgeSnapshot;
}
