/**
 * Hooks the OrchestratorEngine calls into the Autonomous Operations layer (OPS-AUTO).
 * The engine keeps executing tasks exactly as before when no hooks are attached; the
 * OperationsSupervisor implements them (src/main/operations/operations-supervisor.ts).
 */

import type {
  ContractValidationResult,
  FailureClass,
  OrchestrationEvent,
  StructuredReviewEvaluation,
  Task,
} from '@shared/types';

export type PreflightDecision =
  { allowed: true } | { allowed: false; reason: string; failureClass: FailureClass };

export interface ReviewGuardResult {
  evaluation: StructuredReviewEvaluation;
  /** Repeat the review (same reviewer) with evidence attached instead of acting on it */
  rerunReview?: { feedback: string };
  /** Why the decision was changed (audit trail) */
  note?: string;
}

export interface OrchestratorOperationsHooks {
  /** Before an execution starts: budget, time limits and contract creation */
  preflight?(task: Task): PreflightDecision;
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
  /** Every orchestration event, after the engine persisted the state it describes */
  onEvent?(event: OrchestrationEvent): void;
}
