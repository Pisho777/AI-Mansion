/**
 * Workflow runs derived from their tasks. One definition of "in progress" and "finished" for
 * the agenda (main process) and for the Tasks screen (renderer), so both always agree.
 * Pure and free of Node imports: the renderer loads this file directly.
 */

import type { Task } from '../types';

export type WorkflowRunPhase = 'active' | 'completed' | 'failed' | 'cancelled';

export interface WorkflowRun {
  id: string;
  workflowId?: string;
  projectId?: string;
  tasks: Task[];
  phase: WorkflowRunPhase;
  /** Steps that count (skipped branches are left out) */
  total: number;
  done: number;
  createdAt: number;
  /** Last change in any step; for finished runs, when it ended */
  endedAt: number;
}

const skipped = (t: Task): boolean =>
  t.status === 'cancelled' && t.metadata.skippedByCondition === true;

const dead = (t: Task): boolean =>
  (t.status === 'failed' || t.status === 'rejected' || t.status === 'cancelled') && !skipped(t);

export function workflowRunPhase(tasks: readonly Task[]): WorkflowRunPhase {
  if (tasks.every(t => t.status === 'completed' || skipped(t))) return 'completed';

  const byId = new Map(tasks.map(t => [t.id, t]));
  const memo = new Map<string, boolean>();
  const blocked = (task: Task): boolean => {
    const known = memo.get(task.id);
    if (known !== undefined) return known;
    memo.set(task.id, false); // cycle guard
    const result = task.dependencies.some(id => {
      const dep = byId.get(id);
      return dep !== undefined && (dead(dep) || (dep.status !== 'completed' && blocked(dep)));
    });
    memo.set(task.id, result);
    return result;
  };

  const alive = tasks.some(
    t =>
      t.status === 'running' ||
      t.status === 'waiting_approval' ||
      t.status === 'paused' ||
      ((t.status === 'pending' || t.status === 'assigned') && !blocked(t))
  );
  if (alive) return 'active';
  return tasks.some(t => t.status === 'failed' || t.status === 'rejected') ? 'failed' : 'cancelled';
}

/** Every workflow run found in `tasks`, newest first. Loose tasks are ignored. */
export function groupWorkflowRuns(tasks: readonly Task[]): WorkflowRun[] {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!task.workflowRunId) continue;
    const group = groups.get(task.workflowRunId);
    if (group) group.push(task);
    else groups.set(task.workflowRunId, [task]);
  }
  return [...groups.entries()]
    .map(([id, group]) => {
      const counted = group.filter(t => !skipped(t));
      return {
        id,
        workflowId: group[0]?.workflowId,
        projectId: group[0]?.projectId,
        tasks: group,
        phase: workflowRunPhase(group),
        total: counted.length,
        done: counted.filter(t => t.status === 'completed').length,
        createdAt: Math.min(...group.map(t => t.createdAt)),
        endedAt: Math.max(...group.map(t => t.completedAt ?? t.updatedAt)),
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}
