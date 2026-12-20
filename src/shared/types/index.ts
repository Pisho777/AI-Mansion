/**
 * Shared Types — AI MANSION
 * Base types used across main, renderer, and adapters.
 * Single source of truth for all type definitions.
 */

// ============================================================================
// Agent & Adapter Types (from ADR-009)
// ============================================================================

/** Unique identifier for an agent adapter */
export type AdapterId = string;

/** Normalized agent status for UI representation */
export type AgentStatus =
  | 'offline'
  | 'initializing'
  | 'idle'
  | 'thinking'
  | 'working'
  | 'researching'
  | 'waiting_response'
  | 'waiting_approval'
  | 'finalizing'
  | 'error'
  | 'disconnected';

/** Behavioral state for visual representation in the mansion (Camada A) */
export type BehavioralState =
  | 'idle'
  | 'walking'
  | 'seated'
  | 'working_at_computer'
  | 'conversing'
  | 'reading'
  | 'resting'
  | 'sleeping'
  | 'drinking_coffee'
  | 'interacting_with_object';

/** Capabilities declared by an adapter (dynamic via healthCheck) */
export interface AgentCapabilities {
  streaming: boolean;
  tools: boolean;
  approvals: boolean;
  fileOperations: boolean;
  webSearch: boolean;
  subagents: boolean;
  reasoning: boolean;
  sessionPersistence: boolean;
  cancellation: boolean;
}

/** Discriminated union for type-safe agent events */
export type TypedAgentEvent =
  | {
      type: 'status_change';
      payload: { status: AgentStatus; previous: AgentStatus };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'message_delta';
      payload: { text: string; alreadyStreamed: boolean };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'message_complete';
      payload: { text: string; usage?: TokenUsage; context?: ContextUsage };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'tool_start';
      payload: { tool: string; preview: string; toolCallId: string };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'tool_complete';
      payload: {
        tool: string;
        duration: number;
        preview: string;
        error?: boolean;
        toolCallId: string;
      };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'tool_error';
      payload: { tool: string; error: string; toolCallId: string };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'approval_request';
      payload: {
        approvalId: string;
        tool: string;
        preview: string;
        toolCallId: string;
        /** Full tool input (capped), used by the CEO approval gate; preview stays short for UI */
        input?: string;
      };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'approval_resolved';
      payload: {
        approvalId: string;
        decision: 'approve' | 'reject' | 'approve_always';
        reason?: string;
      };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'turn_complete';
      payload: {
        status: 'completed' | 'failed' | 'cancelled';
        usage?: TokenUsage;
      };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'error';
      payload: { message: string; code?: string; recoverable: boolean };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'agent:connected';
      payload: { adapterId: AdapterId; capabilities: string[]; connectedAt: number };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'agent:disconnected';
      payload: { adapterId: AdapterId; reason?: string; disconnectedAt: number };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'session:started';
      payload: { sessionId: string; characterId: string; model?: string; adapterId: AdapterId };
      source: AdapterId;
      timestamp: number;
      sessionId: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'session:completed';
      payload: {
        sessionId: string;
        status: 'completed' | 'failed' | 'cancelled';
        adapterId: AdapterId;
      };
      source: AdapterId;
      timestamp: number;
      sessionId: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'execution:started';
      payload: { runId: string; sessionId: string; adapterId: AdapterId; tool?: string };
      source: AdapterId;
      timestamp: number;
      sessionId: string;
      runId: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'execution:completed';
      payload: {
        runId: string;
        sessionId: string;
        status: 'success' | 'failed' | 'cancelled';
        adapterId: AdapterId;
      };
      source: AdapterId;
      timestamp: number;
      sessionId: string;
      runId: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'execution:failed';
      payload: { runId: string; sessionId: string; error: string; adapterId: AdapterId };
      source: AdapterId;
      timestamp: number;
      sessionId: string;
      runId: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'search:started';
      payload: { query: string; sessionId?: string; adapterId: AdapterId };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'search:completed';
      payload: { query: string; results: number; sessionId?: string; adapterId: AdapterId };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    }
  | {
      type: 'environment:event';
      payload: {
        eventType: string;
        data: Record<string, unknown>;
        revision?: number;
        characterId?: string;
        roomId?: string;
        floor?: number;
      };
      source: AdapterId;
      timestamp: number;
      sessionId?: string;
      runId?: string;
      sequence?: number;
      correlationId?: string;
      reliability?: 'confirmed' | 'inferred' | 'unknown';
    };

export type AgentEventType = TypedAgentEvent['type'];

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

/** How full the conversation's context window was after the last call, as the agent reports it */
export interface ContextUsage {
  used: number;
  size: number;
}

/** Configuration for creating a session with an agent */
export interface SessionConfig {
  sessionId: string;
  characterId: string;
  model?: string;
  instructions?: string;
  /** Agent working folder; when omitted the adapter uses the account default. */
  cwd?: string;
  tools?: string[];
  permissions?: PermissionSet;
  metadata?: Record<string, unknown>;
}

/** Options for sending a message */
export interface MessageOptions {
  attachments?: Attachment[];
  priority?: 'normal' | 'high';
  stream?: boolean;
}

export interface Attachment {
  name: string;
  mimeType: string;
  data: string | Uint8Array; // base64 or binary
}

/** Permission set for sandbox enforcement */
export interface PermissionSet {
  allowRead?: string[];
  allowWrite?: string[];
  denyPaths?: string[];
  allowCommands?: string[];
  denyCommands?: string[];
  allowDomains?: string[];
  allowPorts?: number[];
  denyAllNetwork?: boolean;
  allowTools?: string[];
  denyTools?: string[];
}

/** Adapter configuration (per-agent) */
export interface AdapterConfig {
  id: AdapterId;
  name: string;
  enabled: boolean;
  /** Explicit provider runtime kind when adapter id differs from kind (multi-instance support) */
  providerKind?:
    | 'hermes'
    | 'codex'
    | 'antigravity'
    | 'claude'
    | 'ollama'
    | 'lmstudio'
    | 'openai'
    | 'anthropic'
    | 'google'
    | 'nvidia'
    | 'mock';
  hermes?: { baseURL: string; apiKey: string };
  /**
   * Cloud API account runtime (ADR-012). Used by the protocol-specific cloud adapters
   * (OpenAI Chat Completions / NVIDIA NIM, Anthropic Messages, Google Gemini).
   * The key travels only Main → adapter worker; it is never sent to the Renderer.
   */
  cloud?: {
    baseURL?: string;
    apiKey: string;
    defaultModel?: string;
    requestTimeoutMs?: number;
    maxOutputTokens?: number;
  };
  codex?: {
    codexHome?: string;
    binaryPath?: string;
    defaultModel?: string;
    cwd?: string;
    approvalPolicy?: 'untrusted' | 'on-request' | 'never';
    sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access';
    requestTimeoutMs?: number;
    maxPendingRequests?: number;
  };
  antigravity?: {
    binaryPath?: string;
    defaultModel?: string;
    cwd?: string;
    addDirs?: string[];
    agentName?: string;
    mode?: string;
    thoughtLevel?: string;
    sandbox?: boolean;
    requestTimeoutMs?: number;
  };
  claude?: {
    binaryPath?: string;
    apiKey?: string;
    defaultModel?: string;
    cwd?: string;
    addDirs?: string[];
    permissionMode?: 'default' | 'acceptEdits' | 'plan' | 'dontAsk';
    allowedTools?: string[];
    disallowedTools?: string[];
    maxTurns?: number;
    requestTimeoutMs?: number;
  };
  ollama?: {
    baseURL: string;
    defaultModel: string;
    keepAlive?: string | number;
    requestTimeoutMs?: number;
    allowRemoteHost?: boolean;
  };
  lmstudio?: {
    baseURL: string;
    defaultModel: string;
    requestTimeoutMs?: number;
    allowRemoteHost?: boolean;
  };
  mock?: {
    latencyMs?: number;
    errorRate?: number;
    capabilities?: Partial<AgentCapabilities>;
    version?: string;
  };
}

// ============================================================================
// Character / Waifu Types
// ============================================================================

export interface Character {
  id: string;
  name: string;
  description: string;
  personality: string;
  appearance: CharacterAppearance;
  function: string;
  department: string;
  agentId: AdapterId;
  /** Associated organizational agent profile ID when mapped explicitly */
  organizationalAgentId?: string;
  modelId?: string;
  tools: string[];
  memory: CharacterMemory;
  visualPreferences: VisualPreferences;
  workstation: string; // location ID in mansion
  restLocation: string; // location ID in mansion
  animationConfig: AnimationConfig;
  createdAt: number;
  updatedAt: number;
}

export interface CharacterVisualPalette {
  primary: string;
  secondary: string;
  accent: string;
  hair: string;
  skin: string;
  eyes: string;
  outfit: string;
}

export type CharacterOutfitId = 'maid_classic' | 'tech_lab' | 'scholar_robe' | 'casual_lounge';

export type CharacterAccessoryId = 'none' | 'headband' | 'glasses' | 'headphones' | 'ribbon';

export type VNExpression =
  | 'idle'
  | 'happiness'
  | 'sadness'
  | 'surprise'
  | 'confusion'
  | 'irritation'
  | 'embarrassment'
  | 'thinking'
  | 'concentration'
  | 'celebration'
  | 'concern'
  | 'sleep';

export type VNPose = 'neutral' | 'thinking' | 'working' | 'greeting' | 'celebrating' | 'resting';

export interface CharacterAppearance {
  visualId?: string;
  palette?: CharacterVisualPalette;
  outfit?: CharacterOutfitId;
  accessories?: CharacterAccessoryId[];
  defaultPose?: VNPose;
  defaultExpression?: VNExpression;
  // World (Camada A) - chibi pixel art
  worldSprite: string; // path to sprite sheet or procedural id
  worldSpriteConfig: SpriteSheetConfig;
  // VN (Camada B) - high-res anime
  vnSprites: Record<string, string>; // expression -> image path
  vnBackground: string; // background image path
  vnPoses?: Record<string, string>; // pose -> image path
}

export interface SpriteSheetConfig {
  frameWidth: number;
  frameHeight: number;
  animations: Record<string, AnimationFrameConfig>;
}

export interface AnimationFrameConfig {
  frames: number[];
  frameRate: number;
  repeat: boolean;
  directions?: number; // 1, 4, or 8
}

export interface AnimationConfig {
  idle: string;
  walk: string;
  run?: string;
  sit: string;
  work: string;
  talk?: string;
  read?: string;
  rest?: string;
  sleep: string;
  drink: string;
  interact: string;
}

export interface CharacterMemory {
  conversationHistory: ConversationEntry[];
  taskHistory: TaskEntry[];
  preferences: Record<string, unknown>;
  facts: string[];
}

export type ConversationMessageStatus =
  'sent' | 'streaming' | 'completed' | 'interrupted' | 'error';

export type ConversationAttachmentStatus =
  'received' | 'produced' | 'verified' | 'waiting_approval' | 'invalid' | 'unavailable';

export interface ConversationAttachmentRef {
  id: string;
  name: string;
  path?: string;
  mimeType?: string;
  sizeBytes?: number;
  status: ConversationAttachmentStatus;
  sha256?: string;
  notes?: string;
}

export interface ConversationEntry {
  id: string;
  timestamp: number;
  role: 'user' | 'assistant';
  content: string;
  sessionId?: string;
  status?: ConversationMessageStatus;
  starred?: boolean;
  attachments?: ConversationAttachmentRef[];
  errorDetail?: string;
  metadata?: Record<string, unknown>;
}

export interface VNCancelResult {
  success: boolean;
  status: 'cancelled' | 'unsupported' | 'failed' | 'already_completed';
  message: string;
  error?: string;
}

export interface VNAttachmentPreview {
  safe: boolean;
  status: ConversationAttachmentStatus;
  path: string;
  resolvedPath?: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
  sha256?: string;
  previewText?: string;
  dataUrl?: string;
  error?: string;
}

export interface TaskEntry {
  id: string;
  timestamp: number;
  description: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  result?: string;
  agentId: AdapterId;
}

export interface VisualPreferences {
  theme?: 'dark' | 'light' | 'auto';
  animationSpeed?: number;
  typingSpeedMs?: number;
  reducedMotion?: boolean;
  highContrast?: boolean;
}

// ============================================================================
// Mansion / World Types
// ============================================================================

export interface MansionMap {
  id: string;
  name: string;
  tilemap: TilemapConfig;
  locations: Location[];
  spawnPoints: SpawnPoint[];
  navigationGraph: NavigationGraph;
}

export interface TilemapConfig {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  layers: TilemapLayer[];
  tilesets: TilesetConfig[];
}

export interface TilemapLayer {
  name: string;
  data: number[]; // tile indices
  visible: boolean;
  collision?: boolean;
}

export interface TilesetConfig {
  name: string;
  image: string;
  firstGid: number;
  tileWidth: number;
  tileHeight: number;
  spacing: number;
  margin: number;
}

export interface Location {
  id: string;
  name: string;
  type: 'room' | 'corridor' | 'outdoor' | 'special';
  bounds: Rectangle;
  properties: Record<string, unknown>;
  connectedLocations: string[]; // location IDs
}

export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpawnPoint {
  id: string;
  locationId: string;
  position: Point;
  direction: number; // radians
  characterTypes?: string[]; // which characters can spawn here
}

export interface Point {
  x: number;
  y: number;
}

export interface NavigationGraph {
  nodes: NavigationNode[];
  edges: NavigationEdge[];
}

export interface NavigationNode {
  id: string;
  position: Point;
  locationId: string;
  type: 'waypoint' | 'door' | 'interactable' | 'spawn';
}

export interface NavigationEdge {
  from: string;
  to: string;
  cost: number;
  bidirectional: boolean;
}

// ============================================================================
// Task / Orchestration Types
// ============================================================================

export interface Task {
  id: string;
  /** Owning channel (ADR-013); absent = global resource */
  channelId?: string;
  title: string;
  description: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  status: TaskStatus;
  assignee?: AdapterId;
  assigneeProfileId?: string;
  departmentId?: string;
  roleId?: string;
  supervisorProfileId?: string;
  projectId?: string;
  workflowId?: string;
  workflowVersion?: number;
  workflowRunId?: string;
  workflowStepKey?: string;
  reviewStatus?: 'pending_review' | 'approved' | 'rejected' | 'revision_requested' | 'escalated';
  waitingAvailabilityReason?: string;
  creator: 'master' | 'hermes' | 'system' | 'supervisor' | 'workflow';
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  completedAt?: number;
  dueAt?: number;
  dependencies: string[]; // task IDs
  subtasks: Subtask[];
  acceptanceCriteria: string[];
  result?: TaskResult;
  metadata: Record<string, unknown>;
}

export type TaskStatus =
  | 'pending'
  | 'assigned'
  | 'running'
  | 'waiting_approval'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'rejected';

export interface Subtask {
  id: string;
  taskId: string;
  title: string;
  description: string;
  assignee?: AdapterId;
  status: TaskStatus;
  acceptanceCriteria: string[];
  result?: TaskResult;
}

export type DeliverableType =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'java'
  | 'documentation'
  | 'config'
  | 'application'
  | 'generic';

export interface DeliverableSpec {
  path: string;
  kind?: 'file' | 'directory';
  required?: boolean;
  expectedExtensions?: string[];
  minBytes?: number;
  description?: string;
}

export type DeliverableCheckStatus =
  | 'valid'
  | 'missing'
  | 'invalid_path'
  | 'access_denied'
  | 'empty_or_invalid'
  | 'inconclusive'
  | 'validation_error';

export interface DeliverableCheckItem {
  requestedPath: string;
  resolvedPath?: string;
  kind: 'file' | 'directory';
  status: DeliverableCheckStatus;
  required: boolean;
  sizeBytes?: number;
  sha256?: string;
  isTemporary?: boolean;
  extension?: string;
  readable: boolean;
  error?: string;
}

export interface DeliverableVerificationSummary {
  status: DeliverableCheckStatus;
  checkedAt: number;
  totalExpected: number;
  validCount: number;
  failedCount: number;
  inconclusiveCount: number;
  items: DeliverableCheckItem[];
  notes: string;
}

export type ValidationCommandId =
  | 'node_check'
  | 'tsc_typecheck'
  | 'eslint_check'
  | 'prettier_check'
  | 'vitest_run'
  | 'python_py_compile'
  | 'pytest_run'
  | 'maven_test'
  | 'doc_check'
  | 'config_check';

export type ValidationRunStatus =
  'passed' | 'failed' | 'timed_out' | 'cancelled' | 'denied' | 'inconclusive' | 'skipped';

export interface ValidationRunResult {
  id: string;
  taskId: string;
  executionId?: string;
  commandId: string;
  executable: string;
  args: string[];
  cwd: string;
  status: ValidationRunStatus;
  exitCode?: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  startedAt: number;
  completedAt: number;
  notes?: string;
}

export interface TaskResult {
  success: boolean;
  output?: string;
  files?: string[];
  error?: string;
  reviewedBy?: 'master' | 'hermes' | (string & NonNullable<unknown>);
  reviewedAt?: number;
  reviewNotes?: string;
  deliverableVerification?: DeliverableVerificationSummary;
  validationRuns?: ValidationRunResult[];
  validationStatus?: 'passed' | 'failed' | 'inconclusive';
  qaDecision?: 'approved' | 'rejected' | 'revision_requested' | 'inconclusive';
}

export interface OrchestrationGoalRequest {
  title: string;
  description: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  supervisorId?: AdapterId;
  supervisorProfileId?: string;
  departmentId?: string;
  projectId?: string;
  targetProfileId?: string;
  acceptanceCriteria?: string[];
  autoExecute?: boolean;
  stepTimeoutMs?: number;
}

export interface OrchestrationExecution {
  executionId: string;
  taskId: string;
  runId: string;
  agentId: AdapterId;
  sessionId?: string;
  attempt: number;
  status: TaskStatus;
  delegationChain: AdapterId[];
  startedAt: number;
  completedAt?: number;
  output?: string;
  error?: string;
  durationMs?: number;
}

export interface OrchestrationMessage {
  id: string;
  taskId: string;
  executionId: string;
  fromAgentId: AdapterId;
  toAgentId: AdapterId;
  role: 'supervisor' | 'delegate' | 'review' | 'master';
  content: string;
  status: 'delivered' | 'rejected' | 'blocked';
  timestamp: number;
}

export interface OrchestrationStatusSnapshot {
  pendingCount: number;
  runningCount: number;
  waitingApprovalCount: number;
  completedCount: number;
  failedCount: number;
  busyAgents: AdapterId[];
  availableAgents: AdapterId[];
  maxConcurrentExecutions: number;
}

export interface OrchestrationEvent {
  type:
    | 'goal_planned'
    | 'execution_started'
    | 'execution_progress'
    | 'deliverables_verified'
    | 'validations_completed'
    | 'execution_completed'
    | 'execution_failed'
    | 'execution_cancelled'
    | 'task_reviewed'
    | 'message_logged'
    | 'workflow_started'
    | 'workflow_completed'
    | 'workflow_failed'
    | 'handoff_created'
    | 'handoff_delivered'
    | 'handoff_failed'
    | 'review_decision'
    | 'schedule_triggered'
    | 'organization_updated'
    | 'operations_incident'
    | 'operations_recovery';
  taskId: string;
  executionId?: string;
  agentId?: AdapterId;
  agentProfileId?: string;
  projectId?: string;
  workflowRunId?: string;
  handoffId?: string;
  message?: string;
  timestamp: number;
}

// ============================================================================
// IPC / Communication Types
// ============================================================================

export interface IPCMessage<T = unknown> {
  channel: string;
  payload: T;
  requestId?: string;
  timestamp: number;
}

export interface IPCRequest<T = unknown> extends IPCMessage<T> {
  requestId: string;
}

export interface IPCResponse<T = unknown> {
  requestId: string;
  success: boolean;
  data?: T;
  error?: string;
}

// Channel names (main ↔ renderer)
export const IPCChannels = {
  // Character management
  'character:list': 'character:list',
  'character:get': 'character:get',
  'character:create': 'character:create',
  'character:update': 'character:update',
  'character:delete': 'character:delete',

  // Agent management
  'agent:list': 'agent:list',
  'agent:get': 'agent:get',
  'agent:health': 'agent:health',
  'agent:sendMessage': 'agent:sendMessage',
  'agent:resolveApproval': 'agent:resolveApproval',
  'agent:cancelTurn': 'agent:cancelTurn',

  // Session management
  'session:create': 'session:create',
  'session:close': 'session:close',

  // Task management
  'task:list': 'task:list',
  'task:create': 'task:create',
  'task:update': 'task:update',
  'task:cancel': 'task:cancel',

  // World/Mansion
  'world:state': 'world:state',
  'world:characterMoved': 'world:characterMoved',
  'world:characterStateChanged': 'world:characterStateChanged',

  // VN Overlay
  'vn:open': 'vn:open',
  'vn:close': 'vn:close',
  'vn:message': 'vn:message',

  // Config
  'config:get': 'config:get',
  'config:set': 'config:set',

  // System
  'system:shutdown': 'system:shutdown',
  'system:restart': 'system:restart',
} as const;

export type IPCChannel = (typeof IPCChannels)[keyof typeof IPCChannels];

// ============================================================================
// Configuration Types
// ============================================================================

export interface AppConfig {
  version: string;
  window: WindowConfig;
  mansion: MansionConfig;
  agents: Record<AdapterId, AdapterConfig>;
  security: SecurityConfig;
  vn: VNConfig;
  performance: PerformanceConfig;
}

export interface WindowConfig {
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  fullscreen: boolean;
  resizable: boolean;
  title: string;
  icon: string;
}

export interface MasterPlayerState {
  name: string;
  mapId: 'garden' | 'ground_floor';
  x: number;
  y: number;
  facing: 'down' | 'up' | 'left' | 'right';
}

export interface MansionConfig {
  defaultMap: string;
  tileSize: number;
  camera: CameraConfig;
  dayNightCycle: boolean;
  timeScale: number; // 1 = realtime, 60 = 1 min = 1 hour
  cameraMode?: 'follow' | 'free';
  masterPosition?: MasterPlayerState;
  audioEnabled?: boolean;
}

export interface CameraConfig {
  zoom: number;
  minZoom: number;
  maxZoom: number;
  smoothing: number;
  bounds?: Rectangle;
}

export interface SecurityConfig {
  permissionProfiles: Record<string, PermissionSet>;
  approvalTimeoutMs: number;
  defaultDeny: boolean;
  auditLogEnabled: boolean;
  auditLogRetentionDays: number;
}

export interface VNConfig {
  typingSpeedMin: number; // ms per char
  typingSpeedMax: number;
  defaultExpression: string;
  transitionDuration: number;
  historyLimit: number;
  autoScroll: boolean;
  soundEnabled: boolean;
}

export interface PerformanceConfig {
  targetFPS: number;
  maxCharacters: number;
  textureAtlasSize: number;
  chunkLoadRadius: number;
  gcIntervalMs: number;
}

// ============================================================================
// Utility Types
// ============================================================================

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

export type NonEmptyArray<T> = [T, ...T[]];

export type Branded<T, Brand> = T & { __brand: Brand };

export type AdapterIdBrand = Branded<string, 'AdapterId'>;
export type CharacterIdBrand = Branded<string, 'CharacterId'>;
export type SessionIdBrand = Branded<string, 'SessionId'>;
export type TaskIdBrand = Branded<string, 'TaskId'>;
export type LocationIdBrand = Branded<string, 'LocationId'>;
export type RunIdBrand = Branded<string, 'RunId'>;

export type {
  AdapterApprovalDecision,
  AdapterAuthState,
  AdapterDiagnostics,
  AdapterModelInfo,
  AdapterPublicInfo,
  AgentAdapter,
  AgentAdapterConstructor,
  HealthCheckResult,
  MockAdapterConfig,
} from './agent-adapter';

export type {
  ApprovalDecision,
  ApprovalRequest,
  ApprovalResolution,
  ApprovalType,
  PathValidationOptions,
  PathValidationResult,
  PermissionAction,
  PermissionCheckResult,
  PermissionOperationType,
  PermissionProfile,
} from './security';

export * from './bridge';
export * from './organization';
export * from './central';
export * from './desktop';
export * from './channel';
export * from './native-agents';
export * from './dependencies';
export * from './blueprint';
export * from './operations';
export * from './agenda';
export * from './provider-quota';
export * from './workstation';
export * from './activity';
