/**
 * Task Handoff & Deliverable Version Manager — AI MANSION
 * Handles persistent, auditable, idempotent transfers between workflow steps/agents
 * alongside immutable DeliverableVersion snapshots.
 */

import type {
  DeliverableCheckItem,
  DeliverableVersion,
  DeliverableVerificationSummary,
  OrchestrationExecution,
  Task,
  TaskHandoff,
  ValidationRunResult,
} from '@shared/types';
import { sanitizeForLogging } from '@shared/utils';
import type { StructuredLogger } from '../observability/structured-logger';
import type { MansionDatabase } from '../persistence/database';

export class HandoffManager {
  constructor(
    private readonly database: MansionDatabase,
    private readonly logger?: StructuredLogger
  ) {}

  recordDeliverableVersion(params: {
    task: Task;
    execution: OrchestrationExecution;
    output: string;
    summary?: string;
    verification?: DeliverableVerificationSummary;
    validationRuns?: ValidationRunResult[];
  }): DeliverableVersion {
    const verifiedFiles: DeliverableCheckItem[] =
      params.verification?.items.filter(item => item.status === 'valid') ?? [];

    const version = this.database.org.createDeliverableVersion({
      projectId: params.task.projectId,
      taskId: params.task.id,
      executionId: params.execution.executionId,
      workflowRunId: params.task.workflowRunId,
      agentProfileId: params.task.assigneeProfileId,
      adapterId: params.execution.agentId,
      output: params.output,
      summary: params.summary,
      verifiedFiles,
      verificationSummary: params.verification,
      validationRuns: params.validationRuns,
    });

    this.database.appendAuditLog({
      component: 'handoff-manager',
      action: 'deliverable_version_recorded',
      agentId: params.execution.agentId,
      payload: {
        deliverableVersionId: version.id,
        taskId: version.taskId,
        version: version.version,
        verifiedFilesCount: verifiedFiles.length,
      },
    });

    return version;
  }

  /**
   * Create a persistent, idempotent handoff from a completed/reviewed task to a downstream task.
   * Replaying the same transition returns `{ created: false }` without duplicating records or deliverables.
   */
  createIdempotentHandoff(params: {
    fromTask: Task;
    toTask: Task;
    fromExecution: OrchestrationExecution;
    deliverableVersion: DeliverableVersion;
    senderNotes?: string;
    references?: string[];
  }): { handoff: TaskHandoff; created: boolean } {
    const { fromTask, toTask, fromExecution, deliverableVersion } = params;
    const workflowRunId = toTask.workflowRunId ?? fromTask.workflowRunId ?? fromTask.id;
    const idempotencyKey = `${workflowRunId}:${fromTask.id}->${toTask.id}:exec:${fromExecution.executionId}:v${deliverableVersion.version}`;

    const priorReviews = this.database.org
      .listReviewDecisions({ taskId: fromTask.id, limit: 5 })
      .map(r => `[${r.decision}] ${r.summary}`);

    const relevantHistory = [...priorReviews].slice(0, 6);

    const outputPreview = deliverableVersion.output.trim();
    const resultSummary =
      deliverableVersion.summary ??
      (outputPreview.length > 360 ? `${outputPreview.slice(0, 357)}...` : outputPreview);

    const originalObjective =
      typeof fromTask.metadata.goalTitle === 'string' && fromTask.metadata.goalTitle.trim()
        ? fromTask.metadata.goalTitle
        : fromTask.description || fromTask.title;

    const result = this.database.org.createHandoffIdempotent({
      idempotencyKey,
      projectId: toTask.projectId ?? fromTask.projectId,
      workflowId: toTask.workflowId ?? fromTask.workflowId,
      workflowVersion: toTask.workflowVersion ?? fromTask.workflowVersion,
      workflowRunId,
      fromTaskId: fromTask.id,
      toTaskId: toTask.id,
      fromExecutionId: fromExecution.executionId,
      deliverableVersionId: deliverableVersion.id,
      fromStepKey: fromTask.workflowStepKey,
      toStepKey: toTask.workflowStepKey,
      originalObjective,
      stepInstructions: toTask.description || toTask.title,
      fromAgentProfileId: fromTask.assigneeProfileId,
      toAgentProfileId: toTask.assigneeProfileId,
      fromAdapterId: fromExecution.agentId,
      toAdapterId: toTask.assignee,
      fromRoleId: fromTask.roleId,
      toRoleId: toTask.roleId,
      departmentId: toTask.departmentId ?? fromTask.departmentId,
      output: deliverableVersion.output,
      resultSummary,
      verifiedFiles: deliverableVersion.verifiedFiles,
      references: params.references ?? [
        `task:${fromTask.id}`,
        `deliverable:${deliverableVersion.id}`,
      ],
      acceptanceCriteria: [...toTask.acceptanceCriteria],
      relevantHistory: sanitizeForLogging(relevantHistory) as string[],
      senderNotes: params.senderNotes,
      status: 'delivered',
    });

    if (result.created) {
      this.logger?.info({
        action: 'task_handoff_created',
        agentId: fromExecution.agentId,
        payload: {
          handoffId: result.handoff.id,
          fromTaskId: fromTask.id,
          toTaskId: toTask.id,
          deliverableVersion: deliverableVersion.version,
        },
      });
      this.database.appendAuditLog({
        component: 'handoff-manager',
        action: 'task_handoff_created',
        agentId: fromExecution.agentId,
        payload: {
          handoffId: result.handoff.id,
          fromTaskId: fromTask.id,
          toTaskId: toTask.id,
          idempotencyKey,
        },
      });
    }

    return result;
  }

  /** Record a revision feedback handoff back to an upstream producer task without losing sender outputs */
  createRevisionHandoff(params: {
    reviewerTask: Task;
    targetProducerTask: Task;
    reviewerExecution: OrchestrationExecution;
    feedbackSummary: string;
    attempt: number;
  }): { handoff: TaskHandoff; created: boolean } {
    const workflowRunId =
      params.targetProducerTask.workflowRunId ??
      params.reviewerTask.workflowRunId ??
      params.reviewerTask.id;
    const idempotencyKey = `${workflowRunId}:revision:${params.reviewerTask.id}->${params.targetProducerTask.id}:attempt:${params.attempt}`;

    const latestDeliverable = this.database.org.listDeliverableVersions({
      taskId: params.targetProducerTask.id,
      limit: 1,
    })[0];

    return this.database.org.createHandoffIdempotent({
      idempotencyKey,
      projectId: params.targetProducerTask.projectId ?? params.reviewerTask.projectId,
      workflowId: params.targetProducerTask.workflowId ?? params.reviewerTask.workflowId,
      workflowVersion:
        params.targetProducerTask.workflowVersion ?? params.reviewerTask.workflowVersion,
      workflowRunId,
      fromTaskId: params.reviewerTask.id,
      toTaskId: params.targetProducerTask.id,
      fromExecutionId: params.reviewerExecution.executionId,
      deliverableVersionId: latestDeliverable?.id,
      fromStepKey: params.reviewerTask.workflowStepKey,
      toStepKey: params.targetProducerTask.workflowStepKey,
      originalObjective:
        typeof params.targetProducerTask.metadata.goalTitle === 'string'
          ? params.targetProducerTask.metadata.goalTitle
          : params.targetProducerTask.description,
      stepInstructions: params.targetProducerTask.description,
      fromAgentProfileId: params.reviewerTask.assigneeProfileId,
      toAgentProfileId: params.targetProducerTask.assigneeProfileId,
      fromAdapterId: params.reviewerExecution.agentId,
      toAdapterId: params.targetProducerTask.assignee,
      fromRoleId: params.reviewerTask.roleId,
      toRoleId: params.targetProducerTask.roleId,
      departmentId: params.targetProducerTask.departmentId,
      output: latestDeliverable?.output ?? '',
      resultSummary: params.feedbackSummary,
      verifiedFiles: latestDeliverable?.verifiedFiles ?? [],
      references: [`review_from:${params.reviewerTask.id}`, `attempt:${params.attempt}`],
      acceptanceCriteria: [...params.targetProducerTask.acceptanceCriteria],
      relevantHistory: [params.feedbackSummary],
      senderNotes: params.feedbackSummary,
      status: 'delivered',
    });
  }

  markHandoffAccepted(handoffId: string): void {
    this.database.org.updateHandoff(handoffId, { status: 'accepted' });
  }

  markTaskHandoffsAccepted(taskId: string): void {
    const incoming = this.database.org.listHandoffs({ toTaskId: taskId, limit: 50 });
    for (const handoff of incoming) {
      if (handoff.status === 'delivered' || handoff.status === 'pending') {
        this.database.org.updateHandoff(handoff.id, { status: 'accepted' });
      }
    }
  }

  markHandoffReassigned(
    handoffId: string,
    toAgentProfileId: string | undefined,
    toAdapterId: string
  ): void {
    this.database.org.updateHandoff(handoffId, {
      status: 'reassigned',
      toAgentProfileId,
      toAdapterId,
    });
  }

  markHandoffFailed(handoffId: string, reason: string): void {
    this.database.org.updateHandoff(handoffId, {
      status: 'failed',
      failureReason: reason,
    });
  }

  formatHandoffContext(handoffs: TaskHandoff[]): string {
    if (handoffs.length === 0) return '';

    // Keep only the latest non-revision delivery packet per upstream producer taskId (fan-in isolation)
    // and separate direct revision feedback packets cleanly so agents never ingest stale superseded outputs.
    const latestUpstreamByTask = new Map<string, TaskHandoff>();
    const revisionPackets: TaskHandoff[] = [];

    const sortedNewestFirst = [...handoffs].sort((a, b) => b.createdAt - a.createdAt);
    for (const h of sortedNewestFirst) {
      if (h.idempotencyKey.includes(':revision:')) {
        if (!revisionPackets.some(r => r.fromTaskId === h.fromTaskId)) {
          revisionPackets.push(h);
        }
        continue;
      }
      if (!latestUpstreamByTask.has(h.fromTaskId)) {
        latestUpstreamByTask.set(h.fromTaskId, h);
      }
    }

    const upstreamBlocks = Array.from(latestUpstreamByTask.values()).map((h, idx) => {
      const filesList =
        h.verifiedFiles.length > 0
          ? `\nArquivos verificados (SHA-256):\n${h.verifiedFiles
              .map(
                f => `  - ${f.resolvedPath ?? f.requestedPath} (${f.sha256?.slice(0, 12) ?? 'ok'})`
              )
              .join('\n')}`
          : '';
      const refsLine = h.references.length > 0 ? `\nReferências: ${h.references.join(', ')}` : '';
      const notesLine = h.senderNotes ? `\nObservações da etapa: ${h.senderNotes}` : '';
      const header =
        latestUpstreamByTask.size > 1
          ? `[Pacote Upstream #${idx + 1} (Fan-in) • ${h.fromStepKey ?? h.fromTaskId} -> ${h.toStepKey ?? h.toTaskId} • Remetente: ${h.fromAgentProfileId ?? h.fromAdapterId}]`
          : `[Handoff ${h.id.slice(0, 8)} • Etapa ${h.fromStepKey ?? h.fromTaskId} -> ${h.toStepKey ?? h.toTaskId} • Remetente: ${h.fromAgentProfileId ?? h.fromAdapterId}]`;
      return [
        header,
        `Objetivo: ${h.originalObjective}`,
        `Entrega anterior:\n${h.output || h.resultSummary}`,
        filesList,
        refsLine,
        notesLine,
      ]
        .filter(Boolean)
        .join('\n');
    });

    const revisionBlocks = revisionPackets.map(
      h =>
        `[Solicitação de Revisão • Revisor: ${h.fromAgentProfileId ?? h.fromAdapterId}]\n${h.senderNotes ?? h.resultSummary}`
    );

    const sections: string[] = [];
    if (upstreamBlocks.length > 0) {
      sections.push(
        `Contexto estruturado recebido por transferência (Handoffs):\n${upstreamBlocks.join('\n\n')}`
      );
    }
    if (revisionBlocks.length > 0) {
      sections.push(revisionBlocks.join('\n\n'));
    }
    return sections.join('\n\n');
  }
}
