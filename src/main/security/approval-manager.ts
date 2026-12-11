/**
 * Approval Manager — AI MANSION
 * Human-in-the-loop approval orchestration with per-type timeouts and default-deny safety.
 */

import type {
  AdapterId,
  ApprovalDecision,
  ApprovalRequest,
  ApprovalResolution,
  ApprovalType,
} from '@shared/types';
import { generateUUID } from '@shared/utils';
import type { StructuredLogger } from '../observability/structured-logger';

export interface ApprovalRequestInput {
  id?: string;
  agentId: AdapterId;
  agentName?: string;
  type: ApprovalType;
  resource: string;
  preview: string;
  details?: Record<string, unknown>;
  timeoutMs?: number;
  correlationId?: string;
}

export interface ApprovalManagerOptions {
  defaultTimeoutsMs?: Partial<Record<ApprovalType, number>>;
  onRequest?: (request: ApprovalRequest) => void;
  onResolved?: (resolution: ApprovalResolution) => void;
  logger?: StructuredLogger;
}

const DEFAULT_TIMEOUTS_MS: Record<ApprovalType, number> = {
  file_write: 60_000,
  command_exec: 60_000,
  network_request: 30_000,
  spend_credits: 120_000,
  delete: 60_000,
  model_switch: 30_000,
};

const DEFAULT_DECISIONS: Record<ApprovalType, 'approve' | 'reject'> = {
  file_write: 'reject',
  command_exec: 'reject',
  network_request: 'reject',
  spend_credits: 'reject',
  delete: 'reject',
  model_switch: 'approve',
};

interface PendingEntry {
  request: ApprovalRequest;
  timer: ReturnType<typeof setTimeout>;
  resolve: (decision: ApprovalDecision) => void;
}

export class ApprovalManager {
  private readonly pending = new Map<string, PendingEntry>();
  private readonly timeouts: Record<ApprovalType, number>;
  private readonly onRequest?: (request: ApprovalRequest) => void;
  private readonly onResolved?: (resolution: ApprovalResolution) => void;
  private readonly logger?: StructuredLogger;

  constructor(options: ApprovalManagerOptions = {}) {
    this.timeouts = { ...DEFAULT_TIMEOUTS_MS, ...options.defaultTimeoutsMs };
    this.onRequest = options.onRequest;
    this.onResolved = options.onResolved;
    this.logger = options.logger;
  }

  request(input: ApprovalRequestInput): Promise<ApprovalDecision> {
    const id = input.id ?? generateUUID();
    const timeoutMs = input.timeoutMs ?? this.timeouts[input.type];
    const defaultDecision = DEFAULT_DECISIONS[input.type];

    const approvalRequest: ApprovalRequest = {
      id,
      agentId: input.agentId,
      agentName: input.agentName ?? input.agentId,
      type: input.type,
      resource: input.resource,
      preview: input.preview,
      details: input.details,
      timestamp: Date.now(),
      timeoutMs,
      defaultDecision,
      correlationId: input.correlationId,
    };

    this.logger?.info({
      action: 'approval_requested',
      agentId: input.agentId,
      payload: {
        approvalId: id,
        type: input.type,
        resource: input.resource,
        timeoutMs,
        defaultDecision,
      },
    });

    return new Promise<ApprovalDecision>(resolve => {
      const timer = setTimeout(() => {
        this.finalize(id, defaultDecision, 'Approval request timed out', true);
      }, timeoutMs);

      this.pending.set(id, {
        request: approvalRequest,
        timer,
        resolve,
      });

      this.onRequest?.(approvalRequest);
    });
  }

  resolve(approvalId: string, decision: ApprovalDecision, reason?: string): boolean {
    if (!this.pending.has(approvalId)) {
      return false;
    }
    this.finalize(approvalId, decision, reason, false);
    return true;
  }

  getPending(): ApprovalRequest[] {
    return Array.from(this.pending.values()).map(entry => entry.request);
  }

  cancelAll(reason = 'Approval manager shutdown'): void {
    for (const id of Array.from(this.pending.keys())) {
      this.finalize(id, 'reject', reason, false);
    }
  }

  private finalize(
    approvalId: string,
    decision: ApprovalDecision,
    reason: string | undefined,
    timedOut: boolean
  ): void {
    const entry = this.pending.get(approvalId);
    if (!entry) return;

    clearTimeout(entry.timer);
    this.pending.delete(approvalId);

    const resolution: ApprovalResolution = {
      approvalId,
      decision,
      reason,
      resolvedAt: Date.now(),
      timedOut,
    };

    this.logger?.info({
      action: 'approval_resolved',
      agentId: entry.request.agentId,
      payload: {
        approvalId,
        decision,
        timedOut,
        reason,
      },
    });

    this.onResolved?.(resolution);
    entry.resolve(decision);
  }
}
