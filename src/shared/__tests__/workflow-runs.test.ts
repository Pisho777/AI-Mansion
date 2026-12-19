import { describe, expect, it } from 'vitest';
import type { Task } from '../types';
import { groupWorkflowRuns, workflowRunPhase } from '../utils/workflow-runs';

function task(id: string, status: Task['status'], deps: string[] = [], extra = {}): Task {
  return {
    id,
    title: id,
    description: '',
    priority: 'normal',
    status,
    creator: 'workflow',
    createdAt: 1,
    updatedAt: 2,
    dependencies: deps,
    subtasks: [],
    acceptanceCriteria: [],
    metadata: {},
    workflowRunId: 'run',
    ...extra,
  };
}

describe('workflowRunPhase', () => {
  it('fica ativa enquanto houver etapa que ainda pode andar', () => {
    expect(workflowRunPhase([task('a', 'completed'), task('b', 'assigned', ['a'])])).toBe('active');
    expect(workflowRunPhase([task('a', 'waiting_approval')])).toBe('active');
    expect(workflowRunPhase([task('a', 'failed'), task('b', 'running')])).toBe('active');
  });

  it('conclui mesmo com ramos pulados por condição', () => {
    const skipped = task('b', 'cancelled', [], { metadata: { skippedByCondition: true } });
    expect(workflowRunPhase([task('a', 'completed'), skipped])).toBe('completed');
    expect(workflowRunPhase([skipped, task('c', 'pending', ['b'])])).toBe('active');
  });

  it('falha quando só restam etapas presas atrás de uma falha, mesmo a vários passos', () => {
    const run = [task('a', 'failed'), task('b', 'pending', ['a']), task('c', 'pending', ['b'])];
    expect(workflowRunPhase(run)).toBe('failed');
    expect(workflowRunPhase([task('a', 'cancelled'), task('b', 'cancelled')])).toBe('cancelled');
  });

  it('agrupa por execução, ignora tarefas soltas e traz a mais nova primeiro', () => {
    const runs = groupWorkflowRuns([
      task('a', 'completed', [], { completedAt: 9 }),
      task('b', 'running', [], { workflowRunId: 'run2', createdAt: 5 }),
      task('solta', 'pending', [], { workflowRunId: undefined }),
    ]);
    expect(runs.map(r => [r.id, r.phase, r.done, r.total])).toEqual([
      ['run2', 'active', 0, 1],
      ['run', 'completed', 1, 1],
    ]);
    expect(runs[1]?.endedAt).toBe(9);
  });
});
