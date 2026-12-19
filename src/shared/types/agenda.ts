/**
 * Workflow agenda — AI MANSION
 * Queue of topics already chosen by the Master for one workflow (Blueprint). The CEO of the
 * organization starts the next topic as soon as the workflow is free.
 */

export type AgendaItemStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface AgendaItem {
  id: string;
  workflowId: string;
  topic: string;
  briefing: string;
  status: AgendaItemStatus;
  position: number;
  projectId?: string;
  workflowRunId?: string;
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  finishedAt?: number;
}

export interface AgendaItemInput {
  topic: string;
  briefing?: string;
}

/** Persisted switch of one workflow agenda */
export interface AgendaSettings {
  workflowId: string;
  /** true = the CEO starts the next topic on its own */
  enabled: boolean;
  /** Why the agenda stopped by itself (a production failed, could not start…) */
  pausedReason?: string;
}

export interface WorkflowAgenda extends AgendaSettings {
  workflowName: string;
  workflowActive: boolean;
  /** Production in progress on this workflow, agenda or manual; absent = Blueprint is free */
  activeRunId?: string;
  ceoProfileId?: string;
  ceoName?: string;
  items: AgendaItem[];
}
