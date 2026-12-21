/**
 * Organizational, Workflow, Prompt Versioning, Handoff, Review, and Scheduling Types — AI MANSION
 * Shared source of truth across Main, Preload, Renderer, and tests.
 */

import type {
  AdapterId,
  AgentCapabilities,
  DeliverableCheckItem,
  DeliverableSpec,
  DeliverableVerificationSummary,
  PermissionSet,
  StepContractSpec,
  ValidationCommandId,
  ValidationRunResult,
} from './index';

// ============================================================================
// 1. Organizational Structure (Department, Role, Agent Profile)
// ============================================================================

export interface DepartmentSettings {
  maxConcurrentWorkflows?: number;
  defaultPriority?: 'low' | 'normal' | 'high' | 'critical';
  allowedWorkspaceRoots?: string[];
  requireSupervisorApproval?: boolean;
  notes?: string;
  /** Human administrator of the department's orchestrator (UI-SIMPLE-01); default "Você". */
  adminName?: string;
}

export interface Department {
  id: string;
  /** Owning organization/channel (ADR-013, Blueprint); absent = Organização principal */
  channelId?: string;
  name: string;
  description: string;
  managerProfileId?: string;
  workflowIds: string[];
  settings: DepartmentSettings;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export type AgentCapabilityKey = keyof AgentCapabilities;
export type RoleCategory = 'executor' | 'reviewer' | 'supervisor' | 'hybrid';

export interface RoleExecutionLimits {
  maxConcurrentTasks: number;
  defaultTimeoutMs: number;
  maxRevisions: number;
}

export interface OrganizationalRole {
  id: string;
  /** Organization-specific role; absent = shared role library (usable by every organization) */
  channelId?: string;
  name: string;
  description: string;
  roleCategory?: RoleCategory;
  responsibilities: string[];
  systemInstructions: string;
  requiredCapabilities?: AgentCapabilityKey[];
  requiredSkills: string[];
  recommendedSkills: string[];
  allowedTools: string[];
  /**
   * Farm tools (Video Production Farm, spec §6) run by the backend tool layer for this role.
   * Separate from `allowedTools` because they do not require the runtime to support tool calls;
   * the agent only gets the ones its channel enabled.
   */
  farmTools?: string[];
  permissionBaseline: PermissionSet;
  expectedInputFormat?: string;
  expectedOutputFormat?: string;
  completionCriteria: string[];
  qualityCriteria: string[];
  executionLimits: RoleExecutionLimits;
  superiorRoleId?: string;
  substituteRoleIds?: string[];
  departmentId?: string;
  isSupervisorRole?: boolean;
  canReceiveTasks?: boolean;
  canReviewDeliverables?: boolean;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export type AgentAvailability = 'available' | 'busy' | 'offline' | 'disabled';

export interface AgentSessionSettings {
  isolateSession: boolean;
  memoryScope: 'isolated' | 'project_only';
  maxContextMessages?: number;
}

export interface AgentExecutionLimits {
  maxConcurrentTasks: number;
  timeoutMs: number;
  maxRetries: number;
}

export interface OrganizationalAgentProfile {
  id: string;
  /** Owning channel (ADR-013); absent = global resource */
  channelId?: string;
  name: string;
  description: string;
  departmentId?: string;
  roleId?: string;
  /** Underlying connected provider adapter ID (e.g. 'hermes', 'codex', 'lmstudio', 'ollama', 'mock') */
  providerAdapterId: AdapterId;
  /**
   * Account (provider_configs.id) this agent runs on (ADR-012). When set it is the source of
   * truth and `providerAdapterId` is derived from the account's runtime instance.
   */
  providerConfigId?: string;
  /** Working directory the agent is allowed to operate in (validated by PermissionManager) */
  workingDirectory?: string;
  /** External provider agent/profile identifier when distinct */
  externalAgentId?: string;
  modelId?: string;
  /** Base system instructions synced with agent-scoped prompt versions */
  systemPrompt: string;
  sessionConfig: AgentSessionSettings;
  skills: string[];
  tools: string[];
  permissions: PermissionSet;
  /** Organizational supervisor profile ID */
  supervisorProfileId?: string;
  executionLimits: AgentExecutionLimits;
  availability: AgentAvailability;
  workstationId?: string;
  /** Optional link to visual mansion Character; strictly distinct from adapter & org profile */
  characterId?: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

// ============================================================================
// 2. Prompt Versioning & Hierarchical Composition
// ============================================================================

export type PromptScope = 'global' | 'department' | 'role' | 'agent';

export interface PromptVersion {
  id: string;
  scope: PromptScope;
  /** 'global' for global scope, or departmentId / roleId / agentProfileId */
  targetId: string;
  version: number;
  content: string;
  changeSummary: string;
  author: string;
  restoredFromVersionId?: string;
  contentHash: string;
  createdAt: number;
}

export interface PromptCompositionLayer {
  level: 'security_guard' | PromptScope | 'channel' | 'shared_library' | 'task';
  targetId: string;
  label: string;
  versionId?: string;
  version?: number;
  contentHash: string;
  content: string;
}

export interface PromptCompositionSnapshot {
  capturedAt: number;
  /** ADR-013: channel whose identity layer was composed */
  channelId?: string;
  agentProfileId?: string;
  roleId?: string;
  departmentId?: string;
  taskId?: string;
  securityPreambleHash: string;
  composedSystemPrompt: string;
  layers: PromptCompositionLayer[];
}

export interface PromptDiffLine {
  kind: 'unchanged' | 'added' | 'removed';
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface PromptComparisonResult {
  fromVersion: PromptVersion;
  toVersion: PromptVersion;
  lines: PromptDiffLine[];
  addedCount: number;
  removedCount: number;
}

// ============================================================================
// 3. Persistent Workflows & Steps
// ============================================================================

export type WorkflowStepType = 'execution' | 'review' | 'supervisor_approval';

export type WorkflowRoutingConditionType =
  'always' | 'on_upstream_approved' | 'on_previous_output_nonempty' | 'on_metadata_match';

export type WorkflowFailurePolicy = 'retry' | 'reassign' | 'escalate' | 'fail';

export interface WorkflowStepRetryPolicy {
  maxRetries: number;
  maxRevisions: number;
  timeoutMs: number;
  onFailure: WorkflowFailurePolicy;
  escalateToSupervisor: boolean;
}

export interface WorkflowStep {
  key: string;
  name: string;
  description: string;
  orderIndex: number;
  stepType: WorkflowStepType;
  dependsOnStepKeys: string[];
  routingCondition: WorkflowRoutingConditionType;
  conditionKey?: string;
  conditionValue?: string;
  assigneeType: 'agent_profile' | 'role';
  assigneeProfileId?: string;
  roleId?: string;
  substituteProfileIds?: string[];
  supervisorProfileId?: string;
  instructions: string;
  entryCriteria: string[];
  acceptanceCriteria: string[];
  expectedDeliverables?: DeliverableSpec[];
  validationCommands?: ValidationCommandId[];
  /** Content contract checked by the independent validator (OPS-AUTO) */
  contract?: StepContractSpec;
  retryPolicy: WorkflowStepRetryPolicy;
}

export interface WorkflowVersion {
  id: string;
  workflowId: string;
  version: number;
  changelog: string;
  steps: WorkflowStep[];
  createdBy: string;
  createdAt: number;
}

export interface WorkflowDefinition {
  id: string;
  /** Owning channel (ADR-013); absent = global resource */
  channelId?: string;
  name: string;
  description: string;
  departmentId?: string;
  defaultSupervisorProfileId?: string;
  isTemplate: boolean;
  active: boolean;
  currentVersion: number;
  steps: WorkflowStep[];
  maxRevisions: number;
  createdAt: number;
  updatedAt: number;
}

// ============================================================================
// 4. Persistent Projects & Deliverables
// ============================================================================

export type ProjectStatus =
  'draft' | 'active' | 'paused' | 'completed' | 'failed' | 'cancelled' | 'archived';

export interface Project {
  id: string;
  /** Owning channel (ADR-013); absent = global resource */
  channelId?: string;
  name: string;
  description: string;
  objective: string;
  departmentId?: string;
  supervisorProfileId?: string;
  workflowId?: string;
  workflowVersion?: number;
  memberProfileIds: string[];
  workspaceRoot?: string;
  acceptanceCriteria: string[];
  status: ProjectStatus;
  deliverableSummary?: string;
  activeWorkflowRunId?: string;
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  completedAt?: number;
}

export interface ProjectRunStartRequest {
  projectId: string;
  objectiveOverride?: string;
  priority?: 'low' | 'normal' | 'high' | 'critical';
  workflowId?: string;
  autoExecute?: boolean;
}

export interface ProjectRunStartResult {
  project: Project;
  workflowRunId: string;
  workflowVersion: number;
  tasks: Array<{
    id: string;
    title: string;
    stepKey?: string;
    assignee?: string;
    assigneeProfileId?: string;
    status: string;
  }>;
}

export type DeliverableStatus =
  'submitted' | 'approved' | 'rejected' | 'revision_requested' | 'superseded';

export interface DeliverableVersion {
  id: string;
  /** Owning channel (ADR-013); absent = global resource */
  channelId?: string;
  projectId?: string;
  taskId: string;
  executionId?: string;
  workflowRunId?: string;
  agentProfileId?: string;
  adapterId: AdapterId;
  version: number;
  output: string;
  summary?: string;
  verifiedFiles: DeliverableCheckItem[];
  verificationSummary?: DeliverableVerificationSummary;
  validationRuns?: ValidationRunResult[];
  status?: DeliverableStatus;
  supersededByVersionId?: string;
  createdAt: number;
}

// ============================================================================
// 5. Idempotent Task Handoffs
// ============================================================================

export type HandoffStatus = 'pending' | 'delivered' | 'accepted' | 'reassigned' | 'failed';

export interface HandoffUpstreamPacket {
  fromTaskId: string;
  fromStepKey?: string;
  fromAgentProfileId?: string;
  fromRoleId?: string;
  deliverableVersionId?: string;
  deliverableVersion?: number;
  resultSummary: string;
  verifiedFiles: DeliverableCheckItem[];
  output: string;
}

export interface TaskHandoff {
  id: string;
  /** Owning channel (ADR-013); absent = global resource */
  channelId?: string;
  idempotencyKey: string;
  projectId?: string;
  workflowId?: string;
  workflowVersion?: number;
  workflowRunId?: string;
  fromTaskId: string;
  toTaskId: string;
  fromExecutionId?: string;
  deliverableVersionId?: string;
  fromStepKey?: string;
  toStepKey?: string;
  originalObjective: string;
  stepInstructions: string;
  fromAgentProfileId?: string;
  toAgentProfileId?: string;
  fromAdapterId: AdapterId;
  toAdapterId?: AdapterId;
  fromRoleId?: string;
  toRoleId?: string;
  departmentId?: string;
  output: string;
  resultSummary: string;
  verifiedFiles: DeliverableCheckItem[];
  references: string[];
  acceptanceCriteria: string[];
  relevantHistory: string[];
  senderNotes?: string;
  upstreamPackets?: HandoffUpstreamPacket[];
  status: HandoffStatus;
  failureReason?: string;
  createdAt: number;
  updatedAt: number;
}

// ============================================================================
// 6. Formal Supervision & Structured Reviews
// ============================================================================

export type ReviewDecisionStatus =
  'pending_review' | 'approved' | 'rejected' | 'revision_requested' | 'escalated';

export type ReviewIssueSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface ReviewIssue {
  severity: ReviewIssueSeverity;
  description: string;
  requiredChange: string;
}

export interface StructuredReviewEvaluation {
  decision: Exclude<ReviewDecisionStatus, 'pending_review'>;
  summary: string;
  issues: ReviewIssue[];
  nextAssignee?: string;
  justification?: string;
  attempt?: number;
}

export interface ReviewDecision {
  id: string;
  /** Owning channel (ADR-013); absent = global resource */
  channelId?: string;
  taskId: string;
  projectId?: string;
  deliverableVersionId?: string;
  executionId?: string;
  workflowRunId?: string;
  decision: ReviewDecisionStatus;
  summary: string;
  justification?: string;
  issues: ReviewIssue[];
  nextAssignee?: string;
  reviewerType: 'supervisor' | 'master';
  reviewerProfileId?: string;
  reviewerAdapterId?: AdapterId;
  attempt: number;
  createdAt: number;
}

export interface MasterReviewSubmission {
  taskId: string;
  decision: 'approve' | 'reject' | 'request_revision' | 'escalate';
  summary: string;
  justification?: string;
  issues?: ReviewIssue[];
  nextAssignee?: string;
}

// ============================================================================
// 7. Continuous Scheduling & Monitoring
// ============================================================================

export type ScheduleType = 'interval' | 'daily' | 'once';
export type ScheduleOverlapPolicy = 'skip_if_running' | 'queue';

export interface WorkSchedule {
  id: string;
  name: string;
  description: string;
  projectId?: string;
  workflowId?: string;
  departmentId?: string;
  supervisorProfileId?: string;
  targetProfileId?: string;
  goalTitle: string;
  goalDescription: string;
  acceptanceCriteria: string[];
  scheduleType: ScheduleType;
  intervalMs?: number;
  dailyTimeHHMM?: string;
  runAt?: number;
  nextRunAt?: number;
  lastRunAt?: number;
  lastWorkflowRunId?: string;
  active: boolean;
  overlapPolicy: ScheduleOverlapPolicy;
  runCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ScheduleExecutionRecord {
  id: string;
  scheduleId: string;
  workflowRunId?: string;
  rootGroupId?: string;
  status: 'triggered' | 'skipped_overlap' | 'failed';
  message?: string;
  triggeredAt: number;
}

export interface OrganizationalAgentRuntimeState {
  profile: OrganizationalAgentProfile;
  roleName?: string;
  departmentName?: string;
  providerHealthy: boolean;
  providerStatus: string;
  activeTaskCount: number;
  effectiveAvailability: AgentAvailability;
}

export interface OrganizationMonitoringSnapshot {
  departments: Department[];
  roles: OrganizationalRole[];
  agentProfiles: OrganizationalAgentRuntimeState[];
  workflows: WorkflowDefinition[];
  projects: Project[];
  handoffs: TaskHandoff[];
  reviews: ReviewDecision[];
  deliverables: DeliverableVersion[];
  schedules: WorkSchedule[];
  scheduleExecutions: ScheduleExecutionRecord[];
  metrics: {
    availableProfiles: number;
    busyProfiles: number;
    unavailableProfiles: number;
    pendingTasks: number;
    runningTasks: number;
    blockedTasks: number;
    pendingReviews: number;
    interruptedWorkflows: number;
    escalatedOrFailed: number;
    availabilityBlockedTasks?: number;
  };
}

// ============================================================================
// 8. Input Payloads (matching Zod defaults in @shared/schemas)
// ============================================================================

export interface DepartmentInput {
  id?: string;
  channelId?: string;
  name: string;
  description?: string;
  managerProfileId?: string;
  workflowIds?: string[];
  settings?: DepartmentSettings;
  active?: boolean;
}

export interface OrganizationalRoleInput {
  id?: string;
  channelId?: string;
  name: string;
  description?: string;
  roleCategory?: RoleCategory;
  responsibilities?: string[];
  systemInstructions?: string;
  requiredCapabilities?: AgentCapabilityKey[];
  requiredSkills?: string[];
  recommendedSkills?: string[];
  allowedTools?: string[];
  farmTools?: string[];
  permissionBaseline?: PermissionSet;
  expectedInputFormat?: string;
  expectedOutputFormat?: string;
  completionCriteria?: string[];
  qualityCriteria?: string[];
  executionLimits?: Partial<RoleExecutionLimits>;
  superiorRoleId?: string;
  substituteRoleIds?: string[];
  departmentId?: string;
  isSupervisorRole?: boolean;
  canReceiveTasks?: boolean;
  canReviewDeliverables?: boolean;
  active?: boolean;
}

export interface OrganizationalAgentInput {
  id?: string;
  channelId?: string;
  name: string;
  description?: string;
  departmentId?: string;
  roleId?: string;
  providerAdapterId: AdapterId;
  /** Account this agent runs on (ADR-012); the adapter is derived from it when set. */
  providerConfigId?: string;
  workingDirectory?: string;
  externalAgentId?: string;
  modelId?: string;
  systemPrompt?: string;
  sessionConfig?: Partial<AgentSessionSettings>;
  skills?: string[];
  tools?: string[];
  permissions?: PermissionSet;
  supervisorProfileId?: string;
  executionLimits?: Partial<AgentExecutionLimits>;
  availability?: AgentAvailability;
  workstationId?: string;
  characterId?: string;
  active?: boolean;
}

export interface PromptSaveInput {
  scope: PromptScope;
  targetId: string;
  content: string;
  changeSummary?: string;
  author?: string;
}

export interface PromptRestoreInput {
  versionId: string;
  author?: string;
  changeSummary?: string;
}

export interface WorkflowStepInput {
  key: string;
  name: string;
  description?: string;
  orderIndex: number;
  stepType?: WorkflowStepType;
  dependsOnStepKeys?: string[];
  routingCondition?: WorkflowRoutingConditionType;
  conditionKey?: string;
  conditionValue?: string;
  assigneeType: 'agent_profile' | 'role';
  assigneeProfileId?: string;
  roleId?: string;
  substituteProfileIds?: string[];
  supervisorProfileId?: string;
  instructions?: string;
  entryCriteria?: string[];
  acceptanceCriteria?: string[];
  expectedDeliverables?: DeliverableSpec[];
  validationCommands?: ValidationCommandId[];
  retryPolicy?: Partial<WorkflowStepRetryPolicy>;
}

export interface WorkflowInput {
  id?: string;
  channelId?: string;
  name: string;
  description?: string;
  departmentId?: string;
  defaultSupervisorProfileId?: string;
  isTemplate?: boolean;
  active?: boolean;
  maxRevisions?: number;
  changelog?: string;
  createdBy?: string;
  steps: WorkflowStepInput[];
}

export interface ProjectInput {
  id?: string;
  channelId?: string;
  name: string;
  description?: string;
  objective: string;
  departmentId?: string;
  supervisorProfileId?: string;
  workflowId?: string;
  memberProfileIds?: string[];
  workspaceRoot?: string;
  acceptanceCriteria?: string[];
  status?: ProjectStatus;
}

export interface WorkScheduleInput {
  id?: string;
  name: string;
  description?: string;
  projectId?: string;
  workflowId?: string;
  departmentId?: string;
  supervisorProfileId?: string;
  targetProfileId?: string;
  goalTitle: string;
  goalDescription?: string;
  acceptanceCriteria?: string[];
  scheduleType?: ScheduleType;
  intervalMs?: number;
  dailyTimeHHMM?: string;
  runAt?: number;
  active?: boolean;
  overlapPolicy?: ScheduleOverlapPolicy;
}
