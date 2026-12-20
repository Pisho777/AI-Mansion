/**
 * Agent Activity — observability contract (OBS-ACTIVITY-01).
 *
 * One persisted, ordered timeline of what an agent really did: tasks received,
 * tools started/finished, commands, files touched, approvals, replies, errors.
 * Produced in the main process from real adapter/orchestrator events only.
 * Consumed by the Central (IPC `activity.*`) and by Godot (bridge
 * `GET /v1/activity`, `GET /v1/activity/summary`, WS `activity.appended`).
 *
 * Conversation and execution are related but independent: an activity event
 * may carry a `taskId`/`executionId` with no conversation `sessionId`, and a
 * conversation can exist with no task.
 *
 * Never contains secrets: every free-text field is sanitized and capped.
 */

export type AgentActivityKind =
  | 'task_received'
  | 'task_completed'
  | 'task_failed'
  | 'run_started'
  | 'run_completed'
  | 'run_failed'
  | 'run_cancelled'
  | 'tool_started'
  | 'tool_completed'
  | 'tool_failed'
  | 'file_read'
  | 'file_write'
  | 'file_delete'
  | 'approval_requested'
  | 'approval_resolved'
  | 'message_sent'
  | 'message_completed'
  | 'progress'
  | 'subagent'
  | 'error';

export type AgentActivityStatus = 'started' | 'completed' | 'failed' | 'pending' | 'info';

/**
 * confirmed = the provider/runtime reported it as a structured event.
 * inferred  = derived by AI MANSION (e.g. a file path parsed from a tool input).
 * unknown   = the source could not say.
 */
export type AgentActivityReliability = 'confirmed' | 'inferred' | 'unknown';

export type AgentFileOperation = 'read' | 'write' | 'delete' | 'unknown';

export interface AgentActivityFileRef {
  path: string;
  op: AgentFileOperation;
}

export interface AgentActivityEvent {
  /** Stable id (dedupe key) */
  id: string;
  /** Global monotonic order (persisted) */
  sequence: number;
  /** epoch ms when the source produced it */
  timestamp: number;
  kind: AgentActivityKind;
  status: AgentActivityStatus;
  profileId: string | null;
  characterId: string | null;
  /** runtime adapter instance id (hermes, codex, claude, prov_x…) */
  agentId: string | null;
  providerKind: string | null;
  /** conversation session (null for orchestrated executions) */
  sessionId: string | null;
  /** adapter-level session used by the run (orchestrator sessions are not conversations) */
  executionSessionId: string | null;
  runId: string | null;
  taskId: string | null;
  executionId: string | null;
  channelId: string | null;
  toolName: string | null;
  toolCallId: string | null;
  durationMs: number | null;
  exitCode: number | null;
  files: AgentActivityFileRef[];
  cwd: string | null;
  /** Sanitized human summary (≤ 280 chars). Never model chain-of-thought. */
  summary: string;
  reliability: AgentActivityReliability;
}

/**
 * Real display state of an agent, derived from events/tasks (no fake progress).
 */
export type AgentDisplayState =
  | 'offline'
  | 'idle'
  | 'conversing'
  | 'thinking'
  | 'responding'
  | 'using_tool'
  | 'executing_task'
  | 'waiting_approval'
  | 'waiting_user'
  | 'blocked'
  | 'error'
  | 'completed';

export interface AgentActivityTaskView {
  taskId: string;
  title: string;
  status: string;
  description: string;
  expectedOutput: string | null;
  assigneeProfileId: string | null;
  dependencies: string[];
  deliverables: string[];
  createdAt: number | null;
  startedAt: number | null;
}

export interface AgentActivityExecutionView {
  executionId: string | null;
  runId: string | null;
  executionSessionId: string | null;
  status: 'running' | 'waiting_approval' | 'completed' | 'failed' | 'cancelled' | 'unknown';
  startedAt: number | null;
  endedAt: number | null;
}

export interface AgentActivityToolView {
  name: string;
  toolCallId: string | null;
  startedAt: number;
  summary: string;
}

export interface AgentActivityApprovalView {
  approvalId: string;
  tool: string;
  summary: string;
  requestedAt: number;
}

export interface AgentActivityFileView extends AgentActivityFileRef {
  lastAt: number;
  reliability: AgentActivityReliability;
}

export interface AgentActivitySummary {
  profileId: string | null;
  characterId: string | null;
  agentId: string | null;
  providerKind: string | null;
  displayState: AgentDisplayState;
  /** confirmed when backed by a live event/task; inferred when derived from presence */
  stateReliability: AgentActivityReliability;
  currentTask: AgentActivityTaskView | null;
  currentExecution: AgentActivityExecutionView | null;
  activeTool: AgentActivityToolView | null;
  cwd: string | null;
  cwdSource: 'event' | 'session' | 'task' | null;
  /** most recent unique files, newest first (≤ 50) */
  files: AgentActivityFileView[];
  pendingApprovals: AgentActivityApprovalView[];
  lastEvent: AgentActivityEvent | null;
  /** tools that finished in the current execution/turn */
  completedSteps: number;
  /** most recent conversation session of this agent, if any */
  conversationSessionId: string | null;
  /** what this provider can and cannot report (shown to the Master) */
  providerLimitations: string[];
  /** true when the last event is older than ACTIVITY_STALE_MS while still "active" */
  stale: boolean;
  updatedAt: number;
}

export interface AgentActivityQuery {
  profileId?: string;
  characterId?: string;
  sessionId?: string;
  taskId?: string;
  executionId?: string;
  channelId?: string;
  /** return events with sequence > sinceSequence (ascending) */
  sinceSequence?: number;
  /** return events with sequence < beforeSequence (page back) */
  beforeSequence?: number;
  limit?: number;
}

export interface AgentActivityPage {
  events: AgentActivityEvent[];
  latestSequence: number;
}

export const ACTIVITY_STALE_MS = 5 * 60_000;
export const ACTIVITY_SUMMARY_MAX = 280;
export const ACTIVITY_DEFAULT_LIMIT = 100;
export const ACTIVITY_MAX_LIMIT = 500;
