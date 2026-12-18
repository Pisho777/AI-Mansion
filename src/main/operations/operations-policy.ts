/**
 * Operations policy resolution — AI MANSION (OPS-AUTO)
 * Defaults < global governance policy (`operations`) < channel governance policy. The Master
 * edits these through the existing governance policy (Blueprint), never an AI.
 */

import {
  MAIN_ORGANIZATION_SCOPE,
  type OperationsAutonomyLevel,
  type OperationsPolicy,
  type OperationsPolicyInput,
  type RecoveryActionKind,
} from '@shared/types';
import type { MansionDatabase } from '../persistence/database';

export const DEFAULT_OPERATIONS_POLICY: OperationsPolicy = {
  autonomyLevel: 3,
  supervisorIntervalMs: 30_000,
  maxRecoveryAttemptsPerTask: 3,
  maxRecoveryDepthPerRun: 12,
  maxTaskWallClockMs: 6 * 3_600_000,
  stalePendingMs: 120_000,
  maxModelCallsPerDay: null,
};

function pick(input: OperationsPolicyInput | undefined): OperationsPolicyInput {
  if (!input) return {};
  const out: OperationsPolicyInput = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

export function resolveOperationsPolicy(
  database: MansionDatabase,
  channelId?: string | null,
  override?: OperationsPolicyInput
): OperationsPolicy {
  const global = database.blueprint.getPolicy(MAIN_ORGANIZATION_SCOPE);
  const channel = channelId ? database.blueprint.getPolicy(channelId) : null;
  const budgetCalls = channel?.budget.maxModelCallsPerDay ?? global.budget.maxModelCallsPerDay;
  return {
    ...DEFAULT_OPERATIONS_POLICY,
    ...(typeof budgetCalls === 'number' ? { maxModelCallsPerDay: budgetCalls } : {}),
    ...pick(global.operations),
    ...pick(channel?.operations),
    ...pick(override),
  };
}

/** Actions a level may execute without asking (others become proposals for the Master). */
const COMMON_ACTIONS: ReadonlySet<RecoveryActionKind> = new Set([
  'retry_corrected',
  'rerun_review_with_evidence',
  'restore_checkpoint',
  'kick_queue',
]);

export function actionNeedsApproval(
  level: OperationsAutonomyLevel,
  action: RecoveryActionKind
): boolean {
  if (action === 'escalate' || action === 'none') return false;
  if (level <= 1) return true;
  if (level === 2) return !COMMON_ACTIONS.has(action);
  return false;
}

export const AUTONOMY_LEVEL_LABELS: Record<OperationsAutonomyLevel, string> = {
  1: 'Conservador',
  2: 'Supervisionado',
  3: 'Autônomo',
  4: 'Avançado',
};
