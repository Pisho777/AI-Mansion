/**
 * Orchestration Task Dependency Graph & Delegation Guards — AI MANSION (Bloco H)
 * Prevents circular task dependencies, infinite delegation loops, and premature execution.
 */

import type { AdapterId, Task, TaskStatus } from '@shared/types';

export type DependencyState =
  | { ready: true }
  | { ready: false; reason: 'waiting'; pendingDeps: string[] }
  | { ready: false; reason: 'blocked_failed'; failedDeps: string[] };

const PRIORITY_WEIGHT: Record<Task['priority'], number> = {
  critical: 4,
  high: 3,
  normal: 2,
  low: 1,
};

/** Detect cycles in directed task dependency edges (`task.id` depends on `task.dependencies`) */
export function findDependencyCycle(
  tasks: ReadonlyArray<Pick<Task, 'id' | 'dependencies'>>
): string[] | null {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const state = new Map<string, 'visiting' | 'visited'>();
  const stack: string[] = [];

  function dfs(id: string): string[] | null {
    const mark = state.get(id);
    if (mark === 'visiting') {
      const idx = stack.indexOf(id);
      return idx >= 0 ? [...stack.slice(idx), id] : [id, id];
    }
    if (mark === 'visited') return null;

    state.set(id, 'visiting');
    stack.push(id);

    const node = byId.get(id);
    if (node) {
      for (const depId of node.dependencies) {
        const cycle = dfs(depId);
        if (cycle) return cycle;
      }
    }

    stack.pop();
    state.set(id, 'visited');
    return null;
  }

  for (const t of tasks) {
    const cycle = dfs(t.id);
    if (cycle) return cycle;
  }
  return null;
}

/** Check whether all upstream dependencies for a task have settled cleanly */
export function evaluateDependencies(
  task: Pick<Task, 'dependencies'>,
  taskById: ReadonlyMap<string, Pick<Task, 'id' | 'status'>>
): DependencyState {
  if (task.dependencies.length === 0) {
    return { ready: true };
  }

  const pendingDeps: string[] = [];
  const failedDeps: string[] = [];

  for (const depId of task.dependencies) {
    const dep = taskById.get(depId);
    if (!dep) {
      failedDeps.push(depId);
      continue;
    }
    if (dep.status === 'completed') {
      continue;
    }
    if (dep.status === 'failed' || dep.status === 'cancelled' || dep.status === 'rejected') {
      failedDeps.push(depId);
    } else {
      pendingDeps.push(depId);
    }
  }

  if (failedDeps.length > 0) {
    return { ready: false, reason: 'blocked_failed', failedDeps };
  }
  if (pendingDeps.length > 0) {
    return { ready: false, reason: 'waiting', pendingDeps };
  }
  return { ready: true };
}

/** Prevent infinite delegation hops or A -> B -> A cycles across agents */
export function validateDelegationHop(
  chain: ReadonlyArray<AdapterId>,
  targetAgentId: AdapterId,
  maxDepth = 5
): { allowed: true } | { allowed: false; reason: string } {
  if (chain.length >= maxDepth) {
    return {
      allowed: false,
      reason: `Delegation limit reached (max depth ${maxDepth}): ${chain.join(' -> ')}`,
    };
  }
  if (chain.includes(targetAgentId)) {
    return {
      allowed: false,
      reason: `Circular agent delegation blocked (${chain.join(' -> ')} -> ${targetAgentId})`,
    };
  }
  return { allowed: true };
}

/** Pick highest-priority executable tasks whose dependencies are all completed */
export function selectRunnableTasks(tasks: ReadonlyArray<Task>, now = Date.now()): Task[] {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const runnableStatus = new Set<TaskStatus>(['pending', 'assigned']);

  return (
    tasks
      .filter(t => runnableStatus.has(t.status))
      // A task the CEO set to wait (provider quota coming back) starts only after that time.
      .filter(t => !(typeof t.metadata.notBefore === 'number' && t.metadata.notBefore > now))
      .filter(t => evaluateDependencies(t, byId).ready)
      .sort((a, b) => {
        const pDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
        if (pDiff !== 0) return pDiff;
        return a.createdAt - b.createdAt;
      })
  );
}
