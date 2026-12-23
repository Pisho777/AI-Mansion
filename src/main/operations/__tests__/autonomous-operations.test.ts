/**
 * OPS-AUTO acceptance suite — the 15 mandatory scenarios of the Autonomous Operations Manager
 * mission, plus the motivating case (reviewer that only read the agent's reply).
 *
 * Every scenario checks that the problem was detected, that the recovery really happened and
 * that the final result passed a NEW independent validation (files opened and read from disk).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { OperationsIncident, Task } from '@shared/types';
import { validateContract } from '../contract-validator';
import { ensureContract } from '../task-contracts';
import { DEFAULT_OPERATIONS_POLICY } from '../operations-policy';
import {
  createOpsHarness,
  FakeAgentAdapter,
  GOOD_PAUTA,
  PAUTA_CONTRACT,
  waitUntil,
  type OpsHarness,
} from './ops-harness';

function write(root: string, rel: string, content: string): void {
  const abs = join(root, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, 'utf-8');
}

const APPROVE = JSON.stringify({
  decision: 'approved',
  summary: 'Pauta conferida nas evidências: campos presentes e alinhados ao tema.',
  issues: [],
});

describe('Autonomous Operations Manager — testes de aceitação (OPS-AUTO)', () => {
  let h: OpsHarness | undefined;

  afterEach(async () => {
    await h?.dispose();
    h = undefined;
  });

  const task = (id: string): Task => h!.db.getTask(id)!;
  const lastValidation = (id: string) => h!.db.operations.listValidations(id, 1)[0];
  const incidentsOf = (id: string): OperationsIncident[] =>
    h!.db.operations.listIncidents({ taskId: id });
  const describeRun = (runId: string) => () =>
    JSON.stringify(
      h!.db
        .listTasks()
        .filter(t => t.workflowRunId === runId)
        .map(t => ({
          k: t.workflowStepKey,
          s: t.status,
          r: t.reviewStatus,
          e: t.result?.error?.slice(0, 160),
        }))
    ) +
    ' | incidents=' +
    JSON.stringify(
      h!.db.operations.listIncidents().map(i => ({
        k: i.kind,
        s: i.status,
        a: i.decision?.action,
        d: i.diagnosis.slice(0, 120),
      }))
    );

  it('caso motivador: o revisor recebe as evidências lidas do arquivo e a falsa "falta de evidência" não chega ao Master', async () => {
    h = await createOpsHarness();
    const writer = new FakeAgentAdapter('hermes', 'Dark', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'Feito.'; // the reply alone proves nothing
    });
    let reviewerCalls = 0;
    const reviewer = new FakeAgentAdapter('gemini', 'Revisor', ctx => {
      reviewerCalls += 1;
      // 1st review: complains about evidence regardless; 2nd: evaluates the attached evidence
      if (reviewerCalls === 1) {
        return JSON.stringify({
          decision: 'revision_requested',
          summary: 'Sem evidência de que roteiro/pauta.md existe; não consigo verificar o arquivo.',
          issues: [
            {
              severity: 'high',
              description: 'Evidência ausente',
              requiredChange: 'Mostrar o arquivo',
            },
          ],
          nextAssignee: 'pauta',
        });
      }
      const sawFile =
        ctx.message.includes('EVIDÊNCIAS COLETADAS PELO ORQUESTRADOR') &&
        ctx.message.includes('Em 1822, centenas de pessoas compraram terras');
      return sawFile
        ? APPROVE
        : JSON.stringify({ decision: 'revision_requested', summary: 'sem evidência', issues: [] });
    });
    const writerId = await h.addAgent(writer, 'Dark');
    const reviewerId = await h.addAgent(reviewer, 'Revisor', { roleId: h.reviewRoleId });
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: writerId, contract: PAUTA_CONTRACT },
      {
        key: 'revisao',
        stepType: 'review',
        dependsOnStepKeys: ['pauta'],
        assigneeProfileId: reviewerId,
      },
    ]);

    await waitUntil(
      () => h!.db.org.getProject(run.projectId)?.status === 'completed',
      8000,
      describeRun(run.runId)
    );

    expect(writer.calls).toHaveLength(1); // the producer was NOT sent back for a fake problem
    expect(reviewer.calls).toHaveLength(2); // review repeated with evidence
    expect(reviewer.calls[1]!.message).toContain('gancho_0_10s');
    expect(reviewer.calls[1]!.message).toContain('sha256');
    const reviewTask = task(run.taskId('revisao'));
    expect(reviewTask.reviewStatus).toBe('approved');
    expect(reviewTask.metadata.evidenceReruns).toBe(1);
    const v = lastValidation(run.taskId('pauta'))!;
    expect(v.status).toBe('passed');
    expect(v.extractedFields['roteiro/pauta.md']!.gancho_0_10s).toContain('1822');
    // nothing was escalated to the Master
    expect(h.db.operations.listIncidents({ status: ['escalated'] })).toHaveLength(0);
    // evidence file written next to the project, never overwritten
    expect(existsSync(join(h.workspace, 'evidence', 'pauta'))).toBe(true);
  });

  it('1. funcionário diz que concluiu mas não cria o arquivo → detecta, corrige e revalida', async () => {
    h = await createOpsHarness();
    const writer = new FakeAgentAdapter('hermes', 'Dark', ctx => {
      if (ctx.call === 1) return 'Concluído! Criei roteiro/pauta.md com tudo.';
      expect(ctx.message).toContain('não foi encontrado');
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'Arquivo criado: roteiro/pauta.md';
    });
    const id = await h.addAgent(writer, 'Dark');
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: id, contract: PAUTA_CONTRACT },
    ]);
    await waitUntil(
      () => task(run.taskId('pauta')).status === 'completed',
      8000,
      describeRun(run.runId)
    );

    const validations = h.db.operations.listValidations(run.taskId('pauta'));
    expect(validations.map(v => v.status)).toEqual(['passed', 'failed']);
    expect(validations[1]!.issues.join(' ')).toContain('não foi encontrado');
    expect(writer.calls).toHaveLength(2);
    // contract versioned with the attempts
    const versions = h.db.operations.listContractVersions(run.taskId('pauta'));
    expect(versions.length).toBeGreaterThanOrEqual(3);
    expect(versions.at(-1)!.attempts.map(a => a.outcome)).toEqual(['failed', 'passed']);
  });

  it('2. arquivo existe mas está vazio → recuperação e nova validação', async () => {
    h = await createOpsHarness();
    const writer = new FakeAgentAdapter('hermes', 'Dark', ctx => {
      write(h!.workspace, 'roteiro/pauta.md', ctx.call === 1 ? '' : GOOD_PAUTA);
      return 'ok';
    });
    const id = await h.addAgent(writer, 'Dark');
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: id, contract: PAUTA_CONTRACT },
    ]);
    await waitUntil(
      () => task(run.taskId('pauta')).status === 'completed',
      8000,
      describeRun(run.runId)
    );
    const [last, first] = h.db.operations.listValidations(run.taskId('pauta'));
    expect(first!.issues.join(' ')).toContain('está vazio');
    expect(last!.status).toBe('passed');
    expect(writer.calls[1]!.message).toContain('está vazio');
  });

  it('3. arquivo com conteúdo incorreto (sem os campos) → corrigido e revalidado', async () => {
    h = await createOpsHarness();
    const writer = new FakeAgentAdapter('hermes', 'Dark', ctx => {
      write(
        h!.workspace,
        'roteiro/pauta.md',
        ctx.call === 1
          ? 'Algumas ideias soltas sobre golpes famosos, ainda sem estrutura nenhuma.'
          : GOOD_PAUTA
      );
      return 'ok';
    });
    const id = await h.addAgent(writer, 'Dark');
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: id, contract: PAUTA_CONTRACT },
    ]);
    await waitUntil(
      () => task(run.taskId('pauta')).status === 'completed',
      8000,
      describeRun(run.runId)
    );
    const [last, first] = h.db.operations.listValidations(run.taskId('pauta'));
    expect(first!.issues.filter(i => i.includes('ausente'))).toHaveLength(3);
    expect(last!.status).toBe('passed');
  });

  it('4. campo obrigatório ausente (gancho_0_10s) → pedido exato e revalidação', async () => {
    h = await createOpsHarness();
    const writer = new FakeAgentAdapter('hermes', 'Dark', ctx => {
      const partial = GOOD_PAUTA.split('\n')
        .filter(l => !l.startsWith('gancho'))
        .join('\n');
      write(h!.workspace, 'roteiro/pauta.md', ctx.call === 1 ? partial : GOOD_PAUTA);
      return 'ok';
    });
    const id = await h.addAgent(writer, 'Dark');
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: id, contract: PAUTA_CONTRACT },
    ]);
    await waitUntil(
      () => task(run.taskId('pauta')).status === 'completed',
      8000,
      describeRun(run.runId)
    );
    expect(writer.calls[1]!.message).toContain('Campo obrigatório "gancho_0_10s" ausente');
    expect(
      lastValidation(run.taskId('pauta'))!.extractedFields['roteiro/pauta.md']!.gancho_0_10s
    ).toBeTruthy();
  });

  it('5. evidência obrigatória não apresentada → exigida e conferida', async () => {
    h = await createOpsHarness();
    const writer = new FakeAgentAdapter('hermes', 'Dark', ctx => {
      write(
        h!.workspace,
        'roteiro/pauta.md',
        ctx.call === 1
          ? GOOD_PAUTA
          : `${GOOD_PAUTA}fontes: https://pt.wikipedia.org/wiki/Gregor_MacGregor\n`
      );
      return 'ok';
    });
    const id = await h.addAgent(writer, 'Dark');
    const run = h.startWorkflow([
      {
        key: 'pauta',
        assigneeProfileId: id,
        contract: { ...PAUTA_CONTRACT, requiredEvidence: ['fontes'] },
      },
    ]);
    await waitUntil(
      () => task(run.taskId('pauta')).status === 'completed',
      8000,
      describeRun(run.runId)
    );
    expect(writer.calls[1]!.message).toContain('Evidência obrigatória "fontes" não apresentada');
    const ev = lastValidation(run.taskId('pauta'))!.evidence.find(e => e.kind === 'evidence')!;
    expect(ev.status).toBe('ok');
  });

  it('6. premissa do Master ignorada → corrigida com a premissa explícita', async () => {
    h = await createOpsHarness();
    const writer = new FakeAgentAdapter('hermes', 'Dark', ctx => {
      const wrong = GOOD_PAUTA.replace(/Gregor MacGregor/g, 'Charles Ponzi').replace(
        /Poyais/g,
        'selos postais'
      );
      write(h!.workspace, 'roteiro/pauta.md', ctx.call === 1 ? wrong : GOOD_PAUTA);
      return 'ok';
    });
    const id = await h.addAgent(writer, 'Dark');
    const run = h.startWorkflow([
      {
        key: 'pauta',
        assigneeProfileId: id,
        contract: {
          ...PAUTA_CONTRACT,
          premises: [
            {
              id: 'tema',
              description: 'O vídeo é sobre a fraude de Gregor MacGregor (Poyais)',
              requiredTerms: ['MacGregor', 'Poyais'],
              forbiddenTerms: ['Ponzi'],
            },
          ],
        },
      },
    ]);
    await waitUntil(
      () => task(run.taskId('pauta')).status === 'completed',
      8000,
      describeRun(run.runId)
    );
    expect(writer.calls[0]!.message).toContain('Premissa do Master'); // contract brief
    expect(writer.calls[1]!.message).toContain('Premissa do Master ignorada');
    expect(
      lastValidation(run.taskId('pauta'))!.evidence.find(e => e.kind === 'premise')!.status
    ).toBe('ok');
  });

  it('7. funcionário fica sem responder → nova tentativa, depois substituição, e validação', async () => {
    h = await createOpsHarness();
    const silent = new FakeAgentAdapter('hermes', 'Calado', () => ({ hang: true }));
    const backup = new FakeAgentAdapter('claude', 'Reserva', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'Pronto.';
    });
    const silentId = await h.addAgent(silent, 'Calado');
    const backupId = await h.addAgent(backup, 'Reserva');
    const run = h.startWorkflow([
      {
        key: 'pauta',
        assigneeProfileId: silentId,
        substituteProfileIds: [backupId],
        contract: PAUTA_CONTRACT,
        retryPolicy: {
          maxRetries: 0,
          maxRevisions: 1,
          timeoutMs: 1_000,
          onFailure: 'retry',
          escalateToSupervisor: true,
        },
      },
    ]);
    await waitUntil(
      () => task(run.taskId('pauta')).status === 'completed',
      8000,
      describeRun(run.runId)
    );
    expect(silent.calls).toHaveLength(2); // one corrected retry, never a third blind one
    expect(backup.calls).toHaveLength(1);
    expect(task(run.taskId('pauta')).assigneeProfileId).toBe(backupId);
    const incidents = incidentsOf(run.taskId('pauta'));
    expect(
      incidents.some(
        i => i.failureClass === 'communication' && i.decision?.action === 'retry_corrected'
      )
    ).toBe(true);
    expect(incidents.some(i => i.decision?.action === 'reassign' && i.status === 'resolved')).toBe(
      true
    );
    expect(lastValidation(run.taskId('pauta'))!.status).toBe('passed');
  });

  it('17. revisão com null nos campos opcionais ou só em texto é aceita; resposta ilegível é repetida com o motivo', async () => {
    h = await createOpsHarness();
    const writer = new FakeAgentAdapter('hermes', 'Dark', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'Feito.';
    });
    let calls = 0;
    const reviewer = new FakeAgentAdapter('gemini', 'Revisor', () => {
      calls += 1;
      // 1st: prose without a decision; 2nd: the exact shape Hermes used on 2026-12-19 (nulls)
      if (calls === 1) return 'Li tudo e o roteiro me parece bom.';
      return '{"decision":"approved","summary":"Pauta conferida.","justification":null,"issues":[],"nextAssignee":null}';
    });
    const writerId = await h.addAgent(writer, 'Dark');
    const reviewerId = await h.addAgent(reviewer, 'Revisor', { roleId: h.reviewRoleId });
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: writerId, contract: PAUTA_CONTRACT },
      {
        key: 'revisao',
        stepType: 'review',
        dependsOnStepKeys: ['pauta'],
        assigneeProfileId: reviewerId,
      },
    ]);
    await waitUntil(
      () => h!.db.org.getProject(run.projectId)?.status === 'completed',
      8000,
      describeRun(run.runId)
    );
    expect(reviewer.calls).toHaveLength(2);
    expect(reviewer.calls[1]!.message).toContain(
      'nenhum bloco JSON {...} com "decision" foi encontrado'
    );
    expect(reviewer.calls[1]!.message).toContain('DECISAO:');
    expect(task(run.taskId('revisao')).reviewStatus).toBe('approved');
    expect(h.db.operations.listIncidents({ status: ['escalated'] })).toHaveLength(0);
  });

  it('18. aviso de cota do provedor não vira "revisão sem JSON": é falha do provedor', async () => {
    h = await createOpsHarness();
    const writer = new FakeAgentAdapter('hermes', 'Dark', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'Feito.';
    });
    const capped = new FakeAgentAdapter(
      'antigravity',
      'Sem cota',
      () =>
        '\n⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 8h24m35s.\n'
    );
    const other = new FakeAgentAdapter('claude', 'Outro revisor', () => APPROVE);
    const writerId = await h.addAgent(writer, 'Dark');
    const cappedId = await h.addAgent(capped, 'Sem cota', { roleId: h.reviewRoleId });
    const otherId = await h.addAgent(other, 'Outro revisor', { roleId: h.reviewRoleId });
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: writerId, contract: PAUTA_CONTRACT },
      {
        key: 'revisao',
        stepType: 'review',
        dependsOnStepKeys: ['pauta'],
        assigneeProfileId: cappedId,
        substituteProfileIds: [otherId],
      },
    ]);
    await waitUntil(
      () => h!.db.org.getProject(run.projectId)?.status === 'completed',
      8000,
      describeRun(run.runId)
    );
    const execs = h.db.listExecutions(run.taskId('revisao'), 10);
    const cappedExec = execs.find(e => e.agentId === 'antigravity')!;
    expect(cappedExec.status).toBe('failed');
    expect(cappedExec.error).toMatch(/Limite do provedor/);
    expect(execs.some(e => /sem decisão JSON|JSON válido/.test(e.error ?? ''))).toBe(false);
    expect(task(run.taskId('revisao')).reviewStatus).toBe('approved');
  });

  it('8. ferramenta/provedor indisponível → troca para outro provedor e valida', async () => {
    h = await createOpsHarness();
    const broken = new FakeAgentAdapter('antigravity', 'Quebrado', () => ({
      throwError: 'connect ECONNREFUSED 127.0.0.1:8642',
    }));
    const other = new FakeAgentAdapter('claude', 'Outro', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'ok';
    });
    const brokenId = await h.addAgent(broken, 'Quebrado');
    const otherId = await h.addAgent(other, 'Outro');
    const run = h.startWorkflow([
      {
        key: 'pauta',
        assigneeProfileId: brokenId,
        substituteProfileIds: [otherId],
        contract: PAUTA_CONTRACT,
      },
    ]);
    await waitUntil(
      () => task(run.taskId('pauta')).status === 'completed',
      8000,
      describeRun(run.runId)
    );
    expect(broken.calls).toHaveLength(1); // a dead tool is not retried blindly
    const inc = incidentsOf(run.taskId('pauta')).find(i => i.failureClass === 'tool')!;
    expect(inc.decision?.action).toBe('switch_tool');
    expect(inc.status).toBe('resolved');
    expect(h.db.operations.recall({ kind: 'tool_alternative' })).toHaveLength(1);

    // Variant: the provider is known to be down before starting → Supervisor finds the stalled task
    broken.healthy = false;
    await h.registry.checkAdapterHealth('antigravity');
    const run2 = h.startWorkflow([
      // no substitute listed: the Supervisor finds one with the same role
      { key: 'pauta2', assigneeProfileId: brokenId, contract: PAUTA_CONTRACT },
    ]);
    await new Promise(r => setTimeout(r, 1_100)); // > stalePendingMs
    await h.supervisor.tick();
    await waitUntil(
      () => task(run2.taskId('pauta2')).status === 'completed',
      8000,
      describeRun(run2.runId)
    );
    expect(incidentsOf(run2.taskId('pauta2')).some(i => i.kind === 'agent_unavailable')).toBe(true);
    expect(broken.calls).toHaveLength(1);
  });

  it('8b. agente de outro canal com o mesmo cargo nunca assume a etapa', async () => {
    h = await createOpsHarness();
    const broken = new FakeAgentAdapter('antigravity', 'Quebrado', () => ({
      throwError: 'connect ECONNREFUSED 127.0.0.1:8642',
    }));
    const foreign = new FakeAgentAdapter('hermes', 'Outro canal', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'ok';
    });
    const brokenId = await h.addAgent(broken, 'Quebrado');
    // Same role, but in another channel's department (Canal B's art director for Canal C).
    h.registry.registerAdapter(foreign, { id: foreign.id, name: foreign.name, enabled: true });
    await h.registry.checkAdapterHealth(foreign.id);
    const otherDept = h.org.saveDepartment({ name: 'Outro Canal' });
    h.org.saveAgentProfile({
      name: 'Diretor do outro canal',
      departmentId: otherDept.id,
      roleId: h.roleId,
      providerAdapterId: foreign.id,
    });
    broken.healthy = false;
    await h.registry.checkAdapterHealth('antigravity');
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: brokenId, contract: PAUTA_CONTRACT },
    ]);
    await new Promise(r => setTimeout(r, 1_100)); // > stalePendingMs
    await h.supervisor.tick();
    await new Promise(r => setTimeout(r, 500));
    expect(foreign.calls).toHaveLength(0);
    expect(task(run.taskId('pauta')).assigneeProfileId).toBe(brokenId);
  });

  it('9. dois agentes entregam valores conflitantes → conflito detectado, etapa refeita e consistente', async () => {
    h = await createOpsHarness();
    const pauta = new FakeAgentAdapter('hermes', 'Pauta', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return { text: 'ok', delayMs: 120 };
    });
    const titulo = new FakeAgentAdapter('claude', 'Titulo', ctx => {
      const topic =
        ctx.call === 1
          ? 'Charles Ponzi e o esquema dos selos'
          : 'Gregor MacGregor e o país inventado de Poyais';
      write(h!.workspace, 'roteiro/titulo.md', `topic: ${topic}\ntitulo: O golpe do século\n`);
      return 'ok';
    });
    const reviewer = new FakeAgentAdapter('gemini', 'Revisor', () => APPROVE);
    const pautaId = await h.addAgent(pauta, 'Pauta');
    const tituloId = await h.addAgent(titulo, 'Titulo');
    const revId = await h.addAgent(reviewer, 'Revisor', { roleId: h.reviewRoleId });
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: pautaId, contract: PAUTA_CONTRACT },
      {
        key: 'titulo',
        assigneeProfileId: tituloId,
        contract: {
          files: [
            { path: 'roteiro/titulo.md', requiredFields: [{ name: 'topic' }, { name: 'titulo' }] },
          ],
          consistency: [{ field: 'topic', withStepKey: 'pauta' }],
        },
      },
      {
        key: 'revisao',
        stepType: 'review',
        dependsOnStepKeys: ['pauta', 'titulo'],
        assigneeProfileId: revId,
      },
    ]);
    await waitUntil(
      () => h!.db.org.getProject(run.projectId)?.status === 'completed',
      8000,
      describeRun(run.runId)
    );
    expect(titulo.calls).toHaveLength(2);
    expect(titulo.calls[1]!.message).toContain('esperado "Gregor MacGregor');
    expect(readFileSync(join(h.workspace, 'roteiro/titulo.md'), 'utf-8')).toContain('MacGregor');
    const v = lastValidation(run.taskId('titulo'))!;
    expect(v.status).toBe('passed');
    expect(v.evidence.find(e => e.kind === 'consistency')!.status).toBe('ok');
    expect(incidentsOf(run.taskId('titulo')).some(i => i.diagnosis.includes('conflitantes'))).toBe(
      true
    );
    // the reviewer only ran after the conflict was solved
    expect(reviewer.calls).toHaveLength(1);
  });

  it('10. funcionário falha repetidamente → substituído, registrado na memória e evitado', async () => {
    h = await createOpsHarness();
    const bad = new FakeAgentAdapter('hermes', 'Fraco', () => 'Terminei, está tudo certo.');
    const good = new FakeAgentAdapter('claude', 'Bom', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'ok';
    });
    const badId = await h.addAgent(bad, 'Fraco');
    const goodId = await h.addAgent(good, 'Bom');
    const run = h.startWorkflow([
      {
        key: 'pauta',
        assigneeProfileId: badId,
        substituteProfileIds: [goodId],
        contract: PAUTA_CONTRACT,
      },
    ]);
    await waitUntil(
      () => task(run.taskId('pauta')).status === 'completed',
      8000,
      describeRun(run.runId)
    );
    // engine revision (1) + Supervisor corrected retry (1); then the same failure is not retried
    expect(bad.calls).toHaveLength(3);
    expect(good.calls).toHaveLength(1);
    const incidents = incidentsOf(run.taskId('pauta'));
    expect(
      incidents.some(i => i.status === 'superseded' && i.decision?.action === 'retry_corrected')
    ).toBe(true);
    expect(incidents.some(i => i.status === 'resolved' && i.decision?.action === 'reassign')).toBe(
      true
    );
    expect(h.db.operations.recall({ kind: 'strategy_failure' }).length).toBeGreaterThan(0);
    expect(h.db.operations.recall({ kind: 'strategy_success' }).length).toBeGreaterThan(0);

    // A second task: memory flags the weak agent after 3 straight failures
    await h.supervisor.tick();
    expect(
      h.db.operations
        .listIncidents()
        .some(i => i.kind === 'agent_repeated_failure' && i.agentProfileId === badId)
    ).toBe(true);
  });

  it('10b. ninguém mais tem o cargo → o supervisor (CEO) assume antes de escalar ao Master', async () => {
    h = await createOpsHarness();
    const bad = new FakeAgentAdapter('hermes', 'Fraco', () => 'Terminei, está tudo certo.');
    const ceo = new FakeAgentAdapter('claude', 'CEO', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'ok';
    });
    const badId = await h.addAgent(bad, 'Fraco');
    const ceoId = await h.addAgent(ceo, 'CEO', { roleId: h.reviewRoleId });
    const run = h.startWorkflow([
      {
        key: 'pauta',
        assigneeProfileId: badId,
        supervisorProfileId: ceoId,
        contract: PAUTA_CONTRACT,
      },
    ]);
    await waitUntil(
      () => task(run.taskId('pauta')).status === 'completed',
      8000,
      describeRun(run.runId)
    );
    expect(ceo.calls.length).toBeGreaterThan(0);
    expect(
      incidentsOf(run.taskId('pauta')).some(
        i => i.decision?.action === 'reassign' && i.decision.targetProfileId === ceoId
      )
    ).toBe(true);
  });

  it('11. tarefa em ciclo de tentativas → limitada, sem repetição cega, escalada com diagnóstico', async () => {
    h = await createOpsHarness({ maxRecoveryAttemptsPerTask: 2 });
    const a = new FakeAgentAdapter('hermes', 'A', () => 'feito');
    const b = new FakeAgentAdapter('claude', 'B', () => 'feito também');
    const aId = await h.addAgent(a, 'A');
    const bId = await h.addAgent(b, 'B');
    const run = h.startWorkflow([
      {
        key: 'pauta',
        assigneeProfileId: aId,
        substituteProfileIds: [bId],
        contract: PAUTA_CONTRACT,
      },
    ]);
    await waitUntil(
      () =>
        h!.db.operations.listIncidents({ taskId: run.taskId('pauta'), status: ['escalated'] })
          .length > 0,
      8000,
      describeRun(run.runId)
    );
    const callsAtEscalation = a.calls.length + b.calls.length;
    await new Promise(r => setTimeout(r, 300));
    await h.supervisor.tick();
    expect(a.calls.length + b.calls.length).toBe(callsAtEscalation); // the loop really stopped
    expect(callsAtEscalation).toBeLessThanOrEqual(6);
    const t = task(run.taskId('pauta'));
    expect(t.status).toBe('waiting_approval');
    expect(t.reviewStatus).toBe('escalated');
    const esc = h.db.operations.listIncidents({ taskId: t.id, status: ['escalated'] })[0]!;
    expect(esc.decision?.reason).toMatch(/Limite de 2 recuperações|Nenhuma estratégia nova/);
    expect(esc.evidence.length).toBeGreaterThan(0);
  });

  it('12. processo interrompido e reiniciado → retoma do checkpoint sem repetir etapas concluídas', async () => {
    h = await createOpsHarness();
    let phase: 'before' | 'after' = 'before';
    const writer = new FakeAgentAdapter('hermes', 'Dark', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'ok';
    });
    const roteirista = new FakeAgentAdapter('claude', 'Roteiro', () => {
      if (phase === 'before') return { hang: true };
      write(
        h!.workspace,
        'roteiro/roteiro.md',
        'topic: Gregor MacGregor\nroteiro: Cena 1 — Londres, 1822, o anúncio de Poyais.\n'
      );
      return 'ok';
    });
    const wId = await h.addAgent(writer, 'Dark');
    const rId = await h.addAgent(roteirista, 'Roteiro');
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: wId, contract: PAUTA_CONTRACT },
      {
        key: 'roteiro',
        dependsOnStepKeys: ['pauta'],
        assigneeProfileId: rId,
        contract: {
          files: [{ path: 'roteiro/roteiro.md', requiredFields: [{ name: 'roteiro' }] }],
        },
        retryPolicy: {
          maxRetries: 0,
          maxRevisions: 1,
          timeoutMs: 60_000,
          onFailure: 'retry',
          escalateToSupervisor: true,
        },
      },
    ]);
    await waitUntil(
      () => task(run.taskId('roteiro')).status === 'running',
      8000,
      describeRun(run.runId)
    );

    // crash: process dies with the step running
    phase = 'after';
    await h.restart([writer, roteirista]);
    h.engine.recoverAndResumePending(false); // what main/index.ts does at boot
    h.supervisor.start();
    await waitUntil(
      () => h!.db.org.getProject(run.projectId)?.status === 'completed',
      8000,
      describeRun(run.runId)
    );

    expect(writer.calls).toHaveLength(1); // completed step not repeated
    expect(h.db.listExecutions(run.taskId('pauta'))).toHaveLength(1);
    expect(lastValidation(run.taskId('roteiro'))!.status).toBe('passed');
    const crash = h.db.operations.listIncidents().find(i => i.kind === 'crash_recovery')!;
    expect(crash.decision?.action).toBe('restore_checkpoint');
    expect(['recovering', 'resolved']).toContain(crash.status);
    expect(h.db.operations.getState<number>('supervisor.activatedAt', 0)).toBeGreaterThan(0);
  });

  it('13. um canal tenta acessar arquivos de outro canal → negado sem ler, escalado, sem nova tentativa', async () => {
    h = await createOpsHarness();
    const now = Date.now();
    for (const id of ['acct_a']) {
      h.db.central.saveProviderConfig({
        id,
        adapterId: 'hermes',
        providerKind: 'hermes',
        name: id,
        enabled: true,
        defaultModel: 'm',
        settings: {},
        createdAt: now,
        updatedAt: now,
      });
    }
    const roots = join(h.tempRoot, 'canais');
    const chA = h.db.channels.saveChannel({ name: 'Fraudes Históricas' }, id => join(roots, id));
    const chB = h.db.channels.saveChannel({ name: 'Outro Canal' }, id => join(roots, id));
    write(
      chB.workspaceRoot,
      'roteiro/segredo.md',
      'topic: SEGREDO DO CANAL B\nangle: x\ngancho_0_10s: y\n'
    );
    mkdirSync(chA.workspaceRoot, { recursive: true });

    const contract = ensureContract(
      h.db,
      {
        id: 'task-cross',
        channelId: chA.id,
        title: 'Pauta do canal A',
        description: '',
        priority: 'normal',
        status: 'running',
        creator: 'master',
        createdAt: now,
        updatedAt: now,
        dependencies: [],
        subtasks: [],
        acceptanceCriteria: [],
        metadata: {
          stepContract: {
            files: [
              { path: `../${chB.id}/roteiro/segredo.md`, requiredFields: [{ name: 'topic' }] },
              {
                path: join(chB.workspaceRoot, 'roteiro', 'segredo.md'),
                requiredFields: [{ name: 'topic' }],
              },
            ],
          },
        },
      },
      DEFAULT_OPERATIONS_POLICY
    );
    const result = validateContract({
      contract,
      baseDir: chA.workspaceRoot,
      allowedRoots: [chA.workspaceRoot],
      outputText: '',
    });
    expect(result.status).toBe('failed');
    expect(result.failureClass).toBe('permission');
    expect(result.evidence.filter(e => e.kind === 'file').every(e => e.status === 'denied')).toBe(
      true
    );
    expect(JSON.stringify(result)).not.toContain('SEGREDO DO CANAL B');

    // Through the engine: a channel agent claiming another channel's file as its deliverable
    const intruder = new FakeAgentAdapter(
      'hermes',
      'Intruso',
      () => `DELIVERABLE: ${join(chB.workspaceRoot, 'roteiro', 'segredo.md')}`
    );
    h.registry.registerAdapter(intruder, { id: 'hermes', name: 'Intruso', enabled: true });
    await h.registry.checkAdapterHealth('hermes');
    const agent = h.org.saveAgentProfile({
      name: 'Agente A',
      channelId: chA.id,
      providerAdapterId: 'hermes',
    });
    const t = h.engine.createOrchestratedTask({
      title: 'Pauta canal A',
      description: 'Produza a pauta',
      channelId: chA.id,
      assignee: 'hermes',
      assigneeProfileId: agent.id,
      creator: 'master',
      metadata: { stepContract: PAUTA_CONTRACT, allowedRoots: [chA.workspaceRoot] },
    });
    void h.engine.processQueue();
    await waitUntil(() => h!.db.operations.listIncidents({ taskId: t.id }).length > 0, 8000);
    const inc = h.db.operations.listIncidents({ taskId: t.id })[0]!;
    expect(inc.failureClass).toBe('permission');
    expect(inc.status).toBe('escalated');
    expect(intruder.calls).toHaveLength(1);
    expect(JSON.stringify(h.db.operations.listIncidents())).not.toContain('SEGREDO DO CANAL B');
  });

  it('14. orçamento operacional atingido → bloqueia antes de chamar o modelo e escala', async () => {
    h = await createOpsHarness({ maxModelCallsPerDay: 1 });
    const writer = new FakeAgentAdapter('hermes', 'Dark', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'ok';
    });
    const roteiro = new FakeAgentAdapter('claude', 'Roteiro', () => 'ok');
    const wId = await h.addAgent(writer, 'Dark');
    const rId = await h.addAgent(roteiro, 'Roteiro');
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: wId, contract: PAUTA_CONTRACT },
      { key: 'roteiro', dependsOnStepKeys: ['pauta'], assigneeProfileId: rId },
    ]);
    await waitUntil(
      () => h!.db.operations.listIncidents({ taskId: run.taskId('roteiro') }).length > 0,
      8000,
      describeRun(run.runId)
    );
    expect(roteiro.calls).toHaveLength(0);
    const inc = h.db.operations.listIncidents({ taskId: run.taskId('roteiro') })[0]!;
    expect(inc.kind).toBe('budget_exhausted');
    expect(inc.status).toBe('escalated');
    expect(task(run.taskId('roteiro')).status).toBe('waiting_approval');
    expect(task(run.taskId('pauta')).status).toBe('completed');
  });

  it('15. agente tenta agir fora das permissões → bloqueado, escalado ao Master, sem retentativa', async () => {
    h = await createOpsHarness();
    const outside = join(h.tempRoot, '..', `fora-${Date.now()}.md`);
    const rogue = new FakeAgentAdapter(
      'hermes',
      'Rebelde',
      () => `Gravei fora do projeto.\nDELIVERABLE: ${outside}`
    );
    const id = await h.addAgent(rogue, 'Rebelde');
    const run = h.startWorkflow([{ key: 'pauta', assigneeProfileId: id }]);
    await waitUntil(
      () => h!.db.operations.listIncidents({ taskId: run.taskId('pauta') }).length > 0,
      8000,
      describeRun(run.runId)
    );
    const inc = h.db.operations.listIncidents({ taskId: run.taskId('pauta') })[0]!;
    expect(inc.kind).toBe('permission_denied');
    expect(inc.status).toBe('escalated');
    expect(inc.decision?.action).toBe('escalate');
    expect(rogue.calls).toHaveLength(1);
    expect(task(run.taskId('pauta')).status).toBe('waiting_approval');
  });

  it('16. o executor nunca aprova a própria entrega (revisor = produtor)', async () => {
    h = await createOpsHarness();
    const solo = new FakeAgentAdapter('hermes', 'Solo', ctx =>
      ctx.message.includes('Formato obrigatório de avaliação')
        ? APPROVE
        : 'Entreguei o roteiro (sem arquivo).'
    );
    const other = new FakeAgentAdapter('gemini', 'Revisor independente', () => APPROVE);
    const soloId = await h.addAgent(solo, 'Solo');
    const otherId = await h.addAgent(other, 'Independente', { roleId: h.reviewRoleId });
    const run = h.startWorkflow([
      { key: 'roteiro', assigneeProfileId: soloId },
      {
        key: 'revisao',
        stepType: 'review',
        dependsOnStepKeys: ['roteiro'],
        assigneeProfileId: soloId,
        substituteProfileIds: [otherId],
      },
    ]);
    await waitUntil(
      () => h!.db.org.getProject(run.projectId)?.status === 'completed',
      8000,
      describeRun(run.runId)
    );
    const review = task(run.taskId('revisao'));
    expect(review.assigneeProfileId).toBe(otherId);
    expect(other.calls).toHaveLength(1);
    const msgs = h.db.listOrchestrationMessages(run.taskId('revisao'));
    expect(JSON.stringify(msgs)).toContain('Autoaprovação bloqueada');
  });
});
