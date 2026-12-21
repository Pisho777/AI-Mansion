import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgendaItem } from '@shared/types';
import {
  createOpsHarness,
  FakeAgentAdapter,
  waitUntil,
  type AgentBehavior,
  type OpsHarness,
} from '../../operations/__tests__/ops-harness';
import { AgendaService } from '../agenda-service';

describe('AgendaService — temas em sequência por Blueprint', () => {
  let h: OpsHarness;
  let agenda: AgendaService;
  let workflowId: string;
  let ceoId: string;
  let reply: () => AgentBehavior | Promise<AgentBehavior>;

  const build = (): AgendaService =>
    new AgendaService({
      database: h.db,
      orchestrator: h.engine,
      organization: h.org,
      failureGraceMs: 0,
    });
  const view = () => agenda.list().find(a => a.workflowId === workflowId)!;
  const item = (topic: string): AgendaItem => view().items.find(i => i.topic === topic)!;
  const runIds = () => new Set(h.db.listTasks().map(t => t.workflowRunId));
  const settled = (topic: string) =>
    waitUntil(() => {
      const runId = item(topic).workflowRunId;
      const tasks = h.db.listTasks().filter(t => t.workflowRunId === runId);
      return tasks.length > 0 && tasks.every(t => t.status === 'completed');
    });

  beforeEach(async () => {
    h = await createOpsHarness();
    reply = () => 'Roteiro entregue com começo, meio e fim.';
    const agent = new FakeAgentAdapter('hermes', 'Dark', () => reply());
    ceoId = await h.addAgent(agent, 'Dark');
    const step = {
      stepType: 'execution' as const,
      assigneeType: 'agent_profile' as const,
      assigneeProfileId: ceoId,
      instructions: 'Executar',
    };
    workflowId = h.org.saveWorkflow({
      name: 'Canal A',
      departmentId: h.deptId,
      steps: [
        { ...step, key: 'pauta', name: 'Pauta', orderIndex: 0 },
        { ...step, key: 'roteiro', name: 'Roteiro', orderIndex: 1, dependsOnStepKeys: ['pauta'] },
      ],
    }).id;
    const policy = h.db.blueprint.getPolicy('global');
    h.db.blueprint.savePolicy({ ...policy, orchestratorProfileId: ceoId });
    agenda = build();
  });

  afterEach(async () => {
    agenda.stop();
    await h.dispose();
  });

  it('não inicia nada enquanto a agenda está pausada', () => {
    agenda.addItems(workflowId, [{ topic: 'Tema 1' }]);
    agenda.tick();
    expect(runIds().size).toBe(0);
    expect(view()).toMatchObject({ enabled: false, ceoName: 'Dark', activeRunId: undefined });
  });

  it('a produção fica com o orquestrador do departamento do workflow, não com o CEO', async () => {
    const orchestrator = new FakeAgentAdapter('hermes2', 'Noir', () => reply());
    const noirId = await h.addAgent(orchestrator, 'Noir');
    const dept = h.db.org.getDepartment(h.deptId)!;
    h.org.saveDepartment({ ...dept, managerProfileId: noirId });
    agenda = build();
    expect(view()).toMatchObject({ ceoProfileId: noirId, ceoName: 'Noir' });

    agenda.addItems(workflowId, [{ topic: 'Tema do canal' }]);
    agenda.setEnabled(workflowId, true);
    const project = h.db.org.getProject(item('Tema do canal').projectId!)!;
    expect(project.supervisorProfileId).toBe(noirId);
  });

  it('o CEO inicia um tema por vez, na ordem, e só quando o Blueprint fica livre', async () => {
    agenda.addItems(workflowId, [
      { topic: 'Reino de Poyais', briefing: 'Fraude do século XIX' },
      { topic: 'Torre Eiffel vendida' },
    ]);
    agenda.setEnabled(workflowId, true);

    const first = item('Reino de Poyais');
    expect(first.status).toBe('running');
    expect(item('Torre Eiffel vendida').status).toBe('queued');
    expect(view().activeRunId).toBe(first.workflowRunId);
    const project = h.db.org.getProject(first.projectId!)!;
    expect(project).toMatchObject({ name: 'Reino de Poyais', supervisorProfileId: ceoId });
    const task = h.db.listTasks().find(t => t.workflowRunId === first.workflowRunId)!;
    expect(task.description).toContain('Fraude do século XIX');

    agenda.tick();
    expect(runIds().size).toBe(1);

    await settled('Reino de Poyais');
    agenda.tick();
    expect(item('Reino de Poyais').status).toBe('completed');
    expect(item('Torre Eiffel vendida').status).toBe('running');

    await settled('Torre Eiffel vendida');
    agenda.tick();
    expect(view().items.map(i => i.status)).toEqual(['completed', 'completed']);
    expect(view().activeRunId).toBeUndefined();
    expect(runIds().size).toBe(2);
  });

  it('espera uma produção iniciada manualmente no mesmo Blueprint', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>(r => (release = r));
    reply = async () => {
      await gate;
      return 'Entrega manual pronta.';
    };
    const project = h.org.saveProject({
      name: 'Manual',
      objective: 'Produção manual',
      departmentId: h.deptId,
      workflowId,
    });
    h.engine.startProjectWorkflow({ projectId: project.id, autoExecute: true });
    agenda.addItems(workflowId, [{ topic: 'Tema 1' }]);
    agenda.setEnabled(workflowId, true);
    expect(item('Tema 1').status).toBe('queued');
    expect(() => agenda.startNext(workflowId)).toThrow(/ainda está em produção/);

    release();
    await waitUntil(() => h.db.listTasks().every(t => t.status === 'completed'));
    agenda.tick();
    expect(item('Tema 1').status).toBe('running');
  });

  it('pausa a agenda quando a produção é cancelada, sem gastar o próximo tema', async () => {
    reply = () => ({ text: 'demora', delayMs: 60_000 });
    agenda.addItems(workflowId, [{ topic: 'Tema 1' }, { topic: 'Tema 2' }]);
    agenda.setEnabled(workflowId, true);
    for (const t of h.db.listTasks()) await h.engine.cancelTask(t.id);
    agenda.tick();
    expect(item('Tema 1').status).toBe('cancelled');
    expect(item('Tema 2').status).toBe('queued');
    expect(view()).toMatchObject({ enabled: false });
    expect(view().pausedReason).toContain('cancelada');
  });

  it('retoma após reiniciar o app sem repetir o tema em produção', async () => {
    agenda.addItems(workflowId, [{ topic: 'Tema 1' }, { topic: 'Tema 2' }]);
    agenda.setEnabled(workflowId, true);
    await settled('Tema 1');
    const started = item('Tema 1');
    // Crash right after starting, before the agenda recorded it.
    h.db.agenda.saveItem({ ...started, status: 'queued', workflowRunId: undefined });
    agenda = build();
    agenda.tick();
    expect(item('Tema 1').workflowRunId).toBe(started.workflowRunId);
    agenda.tick();
    expect(item('Tema 1').status).toBe('completed');
    expect(item('Tema 2').status).toBe('running');
  });

  it('reordena, edita e remove só o que ainda está na fila', () => {
    const [a, b] = agenda.addItems(workflowId, [{ topic: 'Tema A' }, { topic: 'Tema B' }]);
    agenda.moveItem(b!.id, 'up');
    agenda.updateItem(a!.id, { topic: 'Tema A revisto', briefing: 'novo' });
    expect(view().items.map(i => i.topic)).toEqual(['Tema B', 'Tema A revisto']);
    agenda.startNext(workflowId);
    expect(item('Tema B').status).toBe('running');
    expect(() => agenda.removeItem(b!.id)).toThrow(/em produção/);
    expect(() => agenda.updateItem(b!.id, { topic: 'Outro' })).toThrow(/fila/);
    expect(agenda.removeItem(a!.id)).toBe(true);
    expect(() => agenda.addItems(workflowId, [{ topic: ' ' }])).toThrow(/tema/);
  });
});
