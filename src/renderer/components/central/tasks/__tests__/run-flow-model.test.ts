import { describe, expect, it } from 'vitest';
import type {
  OrganizationMonitoringSnapshot,
  OrganizationalAgentRuntimeState,
  Task,
} from '@shared/types';
import { groupWorkflowRuns } from '@shared/utils/workflow-runs';
import { STEP_WIDTH, buildFlowSteps, describeAi, layoutFlow, runTopic } from '../run-flow-model';

const task = (id: string, status: Task['status'], dependencies: string[] = []): Task =>
  ({
    id,
    title: id,
    description: '',
    status,
    dependencies,
    priority: 'normal',
    workflowRunId: 'run-1',
    workflowId: 'wf',
    workflowStepKey: id,
    assigneeProfileId: 'p1',
    assignee: 'Clara',
    metadata: {},
    createdAt: 1,
    updatedAt: 1,
  }) as unknown as Task;

const profile = (over: Record<string, unknown> = {}): OrganizationalAgentRuntimeState =>
  ({
    profile: { id: 'p1', name: 'Clara', active: true },
    roleName: 'Roteirista',
    providerHealthy: true,
    effectiveAvailability: 'available',
    ...over,
  }) as unknown as OrganizationalAgentRuntimeState;

describe('run flow model', () => {
  it('marca a etapa atual e trata as seguintes como fila, não como problema', () => {
    const [run] = groupWorkflowRuns([
      task('c', 'pending', ['b']),
      task('b', 'running', ['a']),
      task('a', 'completed'),
    ]);
    const steps = buildFlowSteps(run!, {
      workflows: [],
      projects: [],
      agentProfiles: [profile()],
    } as unknown as OrganizationMonitoringSnapshot);
    expect(steps.map(s => [s.number, s.task.id, s.current, s.tone])).toEqual([
      [1, 'a', false, 'success'],
      [2, 'b', true, 'info'],
      [3, 'c', false, 'neutral'],
    ]);
    expect(steps[1]!.ai).toMatchObject({ name: 'Clara', status: 'Trabalhando' });
  });

  it('descreve a disponibilidade real da IA responsável', () => {
    const waiting = task('a', 'pending');
    expect(describeAi(waiting, profile()).status).toBe('Disponível');
    expect(describeAi(waiting, profile({ effectiveAvailability: 'busy' })).status).toBe(
      'Ocupada em outra etapa'
    );
    expect(describeAi(waiting, profile({ providerHealthy: false })).status).toBe('Desconectada');
    expect(describeAi({ ...waiting, assignee: undefined }, undefined).status).toBe(
      'Escolha uma IA para esta etapa'
    );
  });

  it('continua na linha de baixo em sentido contrário, sem setas redundantes nem sobreposição', () => {
    const tasks = [
      task('a', 'completed'),
      task('b', 'completed', ['a']),
      task('c', 'running', ['a', 'b']),
      task('d', 'pending', ['c']),
    ];
    const layout = layoutFlow(tasks, STEP_WIDTH * 2 + 60);
    const at = new Map(layout.nodes.map(n => [n.id, n]));
    expect(layout.edges.map(e => e.id)).toEqual(['a-b', 'b-c', 'c-d']);
    expect(at.get('c')!.x).toBe(at.get('b')!.x);
    expect(at.get('d')!.x).toBe(at.get('a')!.x);
    expect(layout.edges[1]).toMatchObject({ sourceSide: 'right', targetSide: 'top' });
    expect(layout.edges[2]).toMatchObject({ sourceSide: 'left', targetSide: 'right' });
    expect(new Set(layout.nodes.map(n => `${n.x},${n.y}`)).size).toBe(4);
  });

  it('usa o objetivo como tema quando o projeto só repete o nome do workflow', () => {
    const tasks = [task('a', 'completed')];
    tasks[0]!.metadata.goalTitle = 'O Reino de Poyais. Comece pelo gancho.';
    tasks[0]!.projectId = 'p';
    const [run] = groupWorkflowRuns(tasks);
    const org = (name: string) =>
      ({
        workflows: [{ id: 'wf', name: 'Canal A' }],
        projects: [{ id: 'p', name }],
      }) as unknown as OrganizationMonitoringSnapshot;
    expect(runTopic(run!, org('Canal A — 18/12/2026, 13:33'))).toEqual({
      topic: 'O Reino de Poyais',
      briefing: 'O Reino de Poyais. Comece pelo gancho.',
    });
    expect(runTopic(run!, org('O Reino de Poyais'))).toEqual({
      topic: 'O Reino de Poyais',
      briefing: 'Comece pelo gancho.',
    });
  });
});
