import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/types';
import { buildWorkContext, withWorkContext } from '../work-context';

const NOW = 1_800_000_000_000;

function task(over: Partial<Task>): Task {
  return {
    id: 't',
    title: 'Tarefa',
    description: '',
    priority: 'normal',
    status: 'pending',
    creator: 'workflow',
    createdAt: NOW - 3_600_000,
    updatedAt: NOW - 600_000,
    dependencies: [],
    subtasks: [],
    acceptanceCriteria: [],
    metadata: {},
    ...over,
  };
}

const names: Record<string, string> = { anim: 'Animador B', roteiro: 'Roteirista B' };

describe('buildWorkContext', () => {
  it('sem perfil ou sem tarefas, não manda nada', () => {
    expect(buildWorkContext({ tasks: [], profileName: () => undefined, now: NOW })).toBeNull();
    expect(
      buildWorkContext({ agentProfileId: 'x', tasks: [], profileName: () => undefined, now: NOW })
    ).toBeNull();
  });

  it('lista as tarefas abertas e as últimas entregas do próprio agente', () => {
    const text = buildWorkContext({
      agentProfileId: 'anim',
      tasks: [
        task({
          id: 'a1',
          title: 'Animação EP02',
          status: 'running',
          assigneeProfileId: 'anim',
          workflowStepKey: 'animacao',
        }),
        task({
          id: 'a0',
          title: 'Animação EP01',
          status: 'completed',
          assigneeProfileId: 'anim',
          result: { success: true, output: 'Gerei 12 planos em 9:16.' },
        }),
        task({ id: 'r1', title: 'Roteiro EP03', status: 'running', assigneeProfileId: 'roteiro' }),
      ],
      profileName: id => names[id],
      now: NOW,
    });
    expect(text).toContain('Animação EP02 [etapa animacao]: em execução, há 10 min (id a1)');
    expect(text).toContain('Resultado: Gerei 12 planos em 9:16.');
    expect(text).not.toContain('Roteiro EP03');
  });

  it('o orquestrador vê as tarefas abertas da equipe que ele gerencia', () => {
    const text = buildWorkContext({
      agentProfileId: 'orq',
      managedDepartmentIds: ['canal-b'],
      tasks: [
        task({
          id: 'r1',
          title: 'Roteiro EP03',
          status: 'running',
          assigneeProfileId: 'roteiro',
          departmentId: 'canal-b',
        }),
        task({
          id: 'x1',
          title: 'Outro canal',
          status: 'running',
          assigneeProfileId: 'anim',
          departmentId: 'canal-a',
        }),
        task({
          id: 'r0',
          title: 'Roteiro EP02',
          status: 'completed',
          assigneeProfileId: 'roteiro',
          departmentId: 'canal-b',
        }),
      ],
      profileName: id => names[id],
      now: NOW,
    });
    expect(text).toContain('Você não tem tarefas abertas.');
    expect(text).toContain('Roteiro EP03: em execução, há 10 min — Roteirista B (id r1)');
    expect(text).not.toContain('Outro canal');
    expect(text).not.toContain('Roteiro EP02');
  });
});

describe('withWorkContext', () => {
  it('põe o contexto antes da mensagem, e nada muda sem contexto', () => {
    expect(withWorkContext('oi', null)).toBe('oi');
    expect(withWorkContext('oi', 'CTX')).toBe('CTX\n\n## Mensagem do usuário\noi');
  });
});
