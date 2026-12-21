/**
 * Autonomous Operations — AI MANSION (OPS-AUTO)
 * Contracts, independent validation evidence, supervisor incidents, recovery decisions and
 * operational memory shared by the main process (Supervisor) and the renderer.
 * Architecture: docs/arquitetura/autonomous-operations-architecture.md
 */

import type { TaskStatus } from './index';

// ============================================================================
// Autonomy levels and limits
// ============================================================================

/**
 * 1 conservative: detects and proposes · 2 supervised: fixes common failures, asks for relevant
 * changes · 3 autonomous: replans/reassigns/recovers within limits · 4 advanced: 3 + structural
 * proposals checked by governance.
 */
export type OperationsAutonomyLevel = 1 | 2 | 3 | 4;

export interface OperationsPolicy {
  autonomyLevel: OperationsAutonomyLevel;
  /** Supervisor tick interval */
  supervisorIntervalMs: number;
  /** Recoveries the Supervisor may start for one task before escalating */
  maxRecoveryAttemptsPerTask: number;
  /** Recoveries the Supervisor may start in one workflow run (anti-loop across steps) */
  maxRecoveryDepthPerRun: number;
  /** Wall clock budget of one task since its first start */
  maxTaskWallClockMs: number;
  /** A ready pending task not launched for this long is considered stalled */
  stalePendingMs: number;
  /** Model calls (task executions) per day for the scope; null = unlimited */
  maxModelCallsPerDay: number | null;
}

/** Partial policy stored inside GovernancePolicy.operations (global, then per channel) */
export type OperationsPolicyInput = Partial<OperationsPolicy>;

// ============================================================================
// Task contracts
// ============================================================================

export interface ContentFieldRule {
  /** Canonical field name, e.g. `gancho_0_10s` */
  name: string;
  /** Other accepted spellings in the file (`hook`, `Gancho 0-10s`) */
  aliases?: string[];
  /** Minimum characters of the extracted value (default 3) */
  minLength?: number;
  /** Optional regex the value must match */
  pattern?: string;
}

export interface ContractFileRequirement {
  /** Path relative to the task workspace (project/channel root) */
  path: string;
  requiredFields?: ContentFieldRule[];
  /** Terms that must appear in the file (case-insensitive) */
  mustContain?: string[];
  /** Minimum characters of meaningful content (default 20) */
  minChars?: number;
  format?: 'markdown' | 'json' | 'yaml' | 'text';
}

/** A premise/constraint of the Master that must hold in the deliverables */
export interface PremiseRule {
  id: string;
  description: string;
  requiredTerms?: string[];
  forbiddenTerms?: string[];
  /** Contract file paths this premise applies to (default: all) */
  appliesTo?: string[];
}

/** A field that must agree with the value another step produced */
export interface ConsistencyRule {
  field: string;
  withStepKey: string;
  withField?: string;
}

/** Contract specification attached to a workflow step (WorkflowStep.contract) */
export interface StepContractSpec {
  files?: ContractFileRequirement[];
  premises?: PremiseRule[];
  /** Evidence keys the agent must state in its answer, e.g. `arquivo`, `sha256` */
  requiredEvidence?: string[];
  consistency?: ConsistencyRule[];
  allowedTools?: string[];
}

export interface ContractAttempt {
  attempt: number;
  executionId?: string;
  agentProfileId?: string;
  adapterId?: string;
  outcome: 'passed' | 'failed' | 'recovering';
  failureClass?: FailureClass;
  action?: RecoveryActionKind;
  /** Hash of (agent, instructions, failure) — the same fingerprint is never retried blindly */
  fingerprint?: string;
  notes?: string;
  at: number;
}

export interface TaskContract {
  id: string;
  taskId: string;
  version: number;
  objective: string;
  masterObjective: string;
  premises: PremiseRule[];
  constraints: string[];
  context: string;
  responsibleProfileId?: string;
  responsibleAdapterId?: string;
  inputs: string[];
  deliverables: ContractFileRequirement[];
  filePaths: string[];
  acceptanceCriteria: string[];
  requiredEvidence: string[];
  consistency: ConsistencyRule[];
  dependencies: string[];
  allowedTools: string[];
  limits: { maxAttempts: number; timeoutMs?: number; maxWallClockMs: number };
  state: TaskStatus;
  attempts: ContractAttempt[];
  channelId?: string;
  projectId?: string;
  workflowRunId?: string;
  stepKey?: string;
  changeReason: string;
  createdAt: number;
  updatedAt: number;
}

// ============================================================================
// Independent validation
// ============================================================================

export interface EvidenceItem {
  kind: 'file' | 'field' | 'premise' | 'consistency' | 'evidence' | 'independence';
  target: string;
  status: 'ok' | 'missing' | 'empty' | 'invalid' | 'violated' | 'denied';
  detail: string;
  value?: string;
  sha256?: string;
  sizeBytes?: number;
  excerpt?: string;
}

export interface ContractValidationResult {
  taskId: string;
  contractVersion: number;
  executionId?: string;
  status: 'passed' | 'failed' | 'not_applicable';
  validator: 'deterministic';
  issues: string[];
  evidence: EvidenceItem[];
  /** relative path -> field -> value, read from disk by the validator */
  extractedFields: Record<string, Record<string, string>>;
  failureClass?: FailureClass;
  checkedAt: number;
}

// ============================================================================
// Failures, incidents and recovery
// ============================================================================

export type FailureClass =
  | 'content'
  | 'execution'
  | 'communication'
  | 'tool'
  | 'validation'
  | 'dependency'
  | 'planning'
  | 'context'
  | 'permission'
  | 'budget';

export type RecoveryActionKind =
  | 'retry_corrected'
  | 'reassign'
  | 'switch_tool'
  | 'rerun_review_with_evidence'
  | 'replan'
  | 'restore_checkpoint'
  | 'kick_queue'
  | 'escalate'
  | 'none';

export interface RecoveryDecision {
  action: RecoveryActionKind;
  reason: string;
  targetProfileId?: string;
  correctedInstructions?: string;
  requiresApproval: boolean;
  fingerprint: string;
  alternativesConsidered: string[];
}

export type IncidentKind =
  | 'task_failed'
  | 'task_escalated'
  | 'stalled_pending'
  | 'orphan_running'
  | 'deadline_exceeded'
  | 'dependency_blocked'
  | 'duplicate_execution'
  | 'agent_unavailable'
  | 'agent_repeated_failure'
  | 'budget_exhausted'
  | 'permission_denied'
  | 'deliverable_overwritten'
  | 'crash_recovery'
  /** A run failed in the provider (timeout, outage, quota, model): the CEO decided what next */
  | 'provider_outage';

export type IncidentStatus =
  | 'open'
  | 'recovering'
  | 'resolved'
  | 'escalated'
  | 'awaiting_approval'
  | 'proposed'
  /** The recovery ran but the task failed again; a newer incident took over */
  | 'superseded';

export interface OperationsIncident {
  id: string;
  /** Idempotency key: the same problem is recorded once */
  dedupeKey: string;
  scopeId: string;
  channelId?: string;
  projectId?: string;
  workflowRunId?: string;
  taskId?: string;
  agentProfileId?: string;
  kind: IncidentKind;
  failureClass?: FailureClass;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: IncidentStatus;
  diagnosis: string;
  decision?: RecoveryDecision;
  evidence: EvidenceItem[];
  detectedAt: number;
  updatedAt: number;
  resolvedAt?: number;
  resolutionNote?: string;
}

// ============================================================================
// Operational memory
// ============================================================================

export type OperationalMemoryScope = 'operations' | 'channel' | 'project' | 'shared';

export type OperationalMemoryKind =
  | 'failure_cause'
  | 'fix_applied'
  | 'strategy_success'
  | 'strategy_failure'
  | 'agent_performance'
  | 'tool_alternative'
  | 'recurring_issue'
  | 'decision'
  | 'approved_change';

export interface OperationalMemoryEntry {
  id: string;
  scopeKind: OperationalMemoryScope;
  scopeId: string;
  kind: OperationalMemoryKind;
  key: string;
  data: Record<string, unknown>;
  createdAt: number;
}

export interface OperationsStatusSnapshot {
  running: boolean;
  lastTickAt?: number;
  ticks: number;
  openIncidents: number;
  escalatedIncidents: number;
  awaitingApproval: number;
  recoveriesStarted: number;
  recoveriesSucceeded: number;
}
