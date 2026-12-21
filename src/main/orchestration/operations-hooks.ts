/**
 * Hooks the OrchestratorEngine calls into the Autonomous Operations layer (OPS-AUTO).
 * The engine keeps executing tasks exactly as before when no hooks are attached; the
 * OperationsSupervisor implements them (src/main/operations/operations-supervisor.ts).
 */

import type {
  ContractValidationResult,
  FailureClass,
  OrchestrationEvent,
  OrganizationalAgentProfile,
  StructuredReviewEvaluation,
  Task,
} from '@shared/types';
import type { CeoFailoverDecision } from '../operations/provider-failover';

export type { CeoFailoverDecision };

export type PreflightDecision =
  { allowed: true } | { allowed: false; reason: string; failureClass: FailureClass };

export interface ReviewGuardResult {
  evaluation: StructuredReviewEvaluation;
  /** Repeat the review (same reviewer) with evidence attached instead of acting on it */
  rerunReview?: { feedback: string };
  /** Why the decision was changed (audit trail) */
  note?: string;
}

export interface ProviderOutageContext {
  task: Task;
  adapterId: string;
  profileId?: string;
  modelId?: string;
  error: string;
  output: string;
  timedOut: boolean;
  /** Last event received from the agent (epoch ms) */
  lastActivityAt?: number;
  startedAt: number;
  stepTimeoutMs: number;
}

export interface ExecutionRoute {
  adapterId: string;
  /** null: the account's default model */
  modelId: string | null;
  reason: string;
}

export interface OrchestratorOperationsHooks {
  /** Before an execution starts: budget, time limits and contract creation */
  preflight?(task: Task): PreflightDecision;
  /** The CEO picks the model (and provider) for a step before it runs; null keeps the agent's own */
  routeExecution?(
    task: Task,
    profile: OrganizationalAgentProfile,
    stepTimeoutMs: number
  ): ExecutionRoute | null;
  /** Contract requirements shown to the executor in its prompt */
  contractBrief?(task: Task): string | null;
  /** Evidence read directly from upstream files, appended to review prompts */
  collectReviewEvidence?(task: Task): string | null;
  /** Independent validation after the agent answered and the QA checks passed */
  validateDelivery?(
    task: Task,
    ctx: { output: string; executionId: string; allowedRoots: string[] }
  ): ContractValidationResult | null;
  /** May change a reviewer's decision (self-approval, failed validation, evidence complaints) */
  guardReviewDecision?(ctx: {
    task: Task;
    evaluation: StructuredReviewEvaluation;
  }): ReviewGuardResult | null;
  /**
   * A run failed outside the content (timeout, provider down, quota, model error). The CEO
   * decides what happens next; null or 'escalate' leaves the engine's own failure handling.
   */
  decideProviderOutage?(ctx: ProviderOutageContext): CeoFailoverDecision | null;
  /** Every orchestration event, after the engine persisted the state it describes */
  onEvent?(event: OrchestrationEvent): void;
}
