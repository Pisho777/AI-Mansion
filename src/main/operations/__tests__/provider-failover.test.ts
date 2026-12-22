/**
 * Provider failover decided by the CEO (OPS-FAILOVER): the cause of a failed run is told apart
 * (agent still working, silent hang, provider down, quota, model) and the CEO's decision weighs
 * the task and the user's quotas. Unit tests of the pure policy, then real engine scenarios.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AccountQuotaSnapshot, Task } from '@shared/types';
import {
  decideFailover,
  diagnoseOutage,
  parseResetHint,
  quotaForModel,
  type FailoverInput,
  type FailoverOption,
} from '../provider-failover';
import {
  createOpsHarness,
  FakeAgentAdapter,
  GOOD_PAUTA,
  PAUTA_CONTRACT,
  waitUntil,
  type OpsHarness,
} from './ops-harness';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const MIN = 60_000;

function input(partial: Partial<FailoverInput>): FailoverInput {
  return {
    diagnosis: { kind: 'timeout_silent', summary: 'sem resposta' },
    failuresOnCurrent: 1,
    failoversSoFar: 0,
    maxFailovers: 4,
    stepTimeoutMs: 60 * MIN,
    maxStepTimeoutMs: 6 * 60 * MIN,
    options: [],
    now: NOW,
    ...partial,
  };
}

const opt = (
  o: Partial<FailoverOption> & Pick<FailoverOption, 'kind' | 'label'>
): FailoverOption => ({
  adapterId: o.label,
  healthy: true,
  ...o,
});

describe('diagnóstico da queda', () => {
  it('o caso da animação: o tempo acabou com o agente ainda trabalhando → não foi queda', () => {
    const d = diagnoseOutage({
      error: 'Timeout após 3600000ms aguardando resposta de hermes',
      output: 'trabalho animar: rodando (ligando o ComfyUI)…',
      timedOut: true,
      lastActivityAt: NOW - 4 * MIN,
      startedAt: NOW - 60 * MIN,
      now: NOW,
      adapterHealthy: true,
    });
    expect(d.kind).toBe('timeout_active');
    expect(d.summary).toMatch(/Não foi queda do modelo/);
  });

  it('sem nenhum evento até o fim do prazo → agente travado', () => {
    const d = diagnoseOutage({
      error: 'Timeout após 3600000ms aguardando resposta de hermes',
      output: '',
      timedOut: true,
      startedAt: NOW - 60 * MIN,
      now: NOW,
      adapterHealthy: true,
    });
    expect(d.kind).toBe('timeout_silent');
  });

  it('aviso de cota com horário de volta, conexão recusada e modelo indisponível', () => {
    const quota = diagnoseOutage({
      error: 'Limite do provedor atingido: Individual quota reached. Resets in 1h30m0s.',
      output: '',
      timedOut: false,
      startedAt: NOW,
      now: NOW,
      adapterHealthy: true,
    });
    expect(quota.kind).toBe('quota_exhausted');
    expect(quota.resetAt).toBe(NOW + 90 * MIN);
    expect(
      diagnoseOutage({
        error: 'connect ECONNREFUSED 127.0.0.1:8642',
        output: '',
        timedOut: false,
        startedAt: NOW,
        now: NOW,
        adapterHealthy: true,
      }).kind
    ).toBe('provider_down');
    expect(
      diagnoseOutage({
        error: 'model_not_found: gemini-x',
        output: '',
        timedOut: false,
        startedAt: NOW,
        now: NOW,
        adapterHealthy: true,
      }).kind
    ).toBe('model_error');
    expect(parseResetHint('Resets in 8h24m35s', NOW)).toBe(NOW + (8 * 3600 + 24 * 60 + 35) * 1000);
  });

  it('cota por modelo: usa o limite mais apertado que vale para o modelo', () => {
    const limits = [
      { remainingPercent: 97, scope: 'model_group', modelIds: ['gemini-4-neon'] },
      {
        remainingPercent: 0,
        scope: 'model_group',
        modelIds: ['claude-sonnet'],
        resetsAt: '2026-12-20T18:33:18.000Z',
      },
      { remainingPercent: 60, scope: 'account' },
    ];
    expect(quotaForModel(limits, 'gemini-4-neon-xhigh')?.remainingPercent).toBe(97);
    expect(quotaForModel(limits, 'claude-sonnet')).toEqual({
      remainingPercent: 0,
      resetsAt: Date.parse('2026-12-20T18:33:18.000Z'),
    });
    expect(quotaForModel(limits)?.remainingPercent).toBe(60);
  });
});

describe('decisão do CEO', () => {
  it('cota da conta esgotada: não tenta outro modelo da mesma conta, vai para o provedor do time', () => {
    const d = decideFailover(
      input({
        diagnosis: { kind: 'quota_exhausted', summary: 'cota', resetAt: NOW + 150 * MIN },
        currentAccount: 'antigravity:default',
        currentQuota: { remainingPercent: 73 },
        options: [
          opt({
            kind: 'switch_model',
            label: 'Antigravity · Gemini Carbon',
            account: 'antigravity:default',
            quota: { remainingPercent: 73 },
          }),
          opt({
            kind: 'switch_provider',
            label: 'Antigravity (outra configuração)',
            account: 'antigravity:default',
          }),
          opt({
            kind: 'switch_provider',
            label: 'Claude',
            account: 'claude:default',
            quota: { remainingPercent: 60 },
          }),
          opt({
            kind: 'switch_provider',
            label: 'Hermes',
            account: 'hermes:default',
            sameTeam: true,
          }),
        ],
      })
    );
    expect(d.action).toBe('switch_provider');
    expect(d.target?.label).toBe('Hermes');
    expect(d.considered.join(' ')).toMatch(/Gemini Carbon: mesma conta/);
  });

  it('agente ativo na 1ª vez: continua com o mesmo agente e o dobro do prazo', () => {
    const d = decideFailover(
      input({ diagnosis: { kind: 'timeout_active', summary: 'ainda trabalhando' } })
    );
    expect(d.action).toBe('continue_same');
    expect(d.stepTimeoutMs).toBe(120 * MIN);
  });

  it('travou uma vez: nova tentativa; travou de novo: troca para quem tem cota', () => {
    expect(decideFailover(input({})).action).toBe('retry_same');
    const d = decideFailover(
      input({
        failuresOnCurrent: 2,
        options: [
          opt({
            kind: 'switch_agent',
            label: 'Claude',
            profileId: 'p1',
            quota: { remainingPercent: 12 },
          }),
          opt({
            kind: 'switch_agent',
            label: 'Codex',
            profileId: 'p2',
            quota: { remainingPercent: 70 },
          }),
        ],
      })
    );
    expect(d.action).toBe('switch_agent');
    expect(d.target?.label).toBe('Codex');
    expect(d.considered.join(' ')).toMatch(/Claude: só 12% da cota/);
  });

  it('cota esgotada que volta logo: espera em vez de gastar outro provedor', () => {
    const d = decideFailover(
      input({
        diagnosis: { kind: 'quota_exhausted', summary: 'cota', resetAt: NOW + 20 * MIN },
        options: [
          opt({ kind: 'switch_provider', label: 'Codex', quota: { remainingPercent: 90 } }),
        ],
      })
    );
    expect(d.action).toBe('wait_quota');
    expect(d.retryNotBefore).toBe(NOW + 21 * MIN);
  });

  it('cota esgotada por horas: troca de modelo antes de trocar de provedor', () => {
    const d = decideFailover(
      input({
        diagnosis: { kind: 'quota_exhausted', summary: 'cota', resetAt: NOW + 8 * 60 * MIN },
        options: [
          opt({ kind: 'switch_provider', label: 'Codex', quota: { remainingPercent: 90 } }),
          opt({
            kind: 'switch_model',
            label: 'Gemini Flash',
            modelId: 'flash',
            quota: { remainingPercent: 80 },
          }),
        ],
      })
    );
    expect(d.action).toBe('switch_model');
    expect(d.target?.modelId).toBe('flash');
  });

  it('nenhuma alternativa com cota e sem previsão: pede ao Master', () => {
    const d = decideFailover(
      input({
        diagnosis: { kind: 'quota_exhausted', summary: 'cota' },
        options: [
          opt({ kind: 'switch_provider', label: 'Codex', quota: { remainingPercent: 3 } }),
          opt({ kind: 'switch_provider', label: 'Fora', healthy: false }),
        ],
      })
    );
    expect(d.action).toBe('escalate');
    expect(d.considered).toEqual(
      expect.arrayContaining([expect.stringMatching(/Fora: provedor fora do ar/)])
    );
  });

  it('provedor fora sem alternativa: tenta de novo em 10 min; limite de trocas → Master', () => {
    const d = decideFailover(input({ diagnosis: { kind: 'provider_down', summary: 'fora' } }));
    expect(d.action).toBe('wait_quota');
    expect(d.retryNotBefore).toBe(NOW + 10 * MIN);
    expect(decideFailover(input({ failoversSoFar: 4 })).action).toBe('escalate');
  });
});

function write(root: string, rel: string, content: string): void {
  const abs = join(root, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, 'utf-8');
}

function snapshot(
  providerId: 'claude' | 'codex' | 'antigravity',
  remaining: number
): AccountQuotaSnapshot {
  return {
    providerId,
    accountId: `${providerId}:default`,
    limits: [
      {
        id: 'five_hour',
        label: 'Janela de 5 horas',
        scope: 'account',
        remainingPercent: remaining,
        usedPercent: 100 - remaining,
        resetsAt: new Date(Date.now() + 3 * 3600_000).toISOString(),
        source: 'official',
      },
    ],
    status: 'available',
    source: 'teste',
    lastUpdatedAt: new Date().toISOString(),
  };
}

describe('queda de provedor numa execução real (CEO decide)', () => {
  let h: OpsHarness | undefined;
  afterEach(async () => {
    await h?.dispose();
    h = undefined;
  });
  const task = (id: string): Task => h!.db.getTask(id)!;

  function registerConfig(adapterId: string, kind: 'claude' | 'codex' | 'antigravity'): void {
    const now = Date.now();
    h!.db.central.saveProviderConfig({
      id: `prov_${adapterId}`,
      adapterId,
      providerKind: kind,
      name: `Conta ${kind}`,
      enabled: true,
      defaultModel: '',
      settings: {},
      createdAt: now,
      updatedAt: now,
    });
  }

  it('agente que segue trabalhando além do prazo não é cortado (prazo estendido)', async () => {
    h = await createOpsHarness();
    const animador = new FakeAgentAdapter('hermes', 'Animador', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      // 1.5 s of polling a long job against a 1 s step limit
      return { text: 'Render concluído.', ticks: 6, everyMs: 250 };
    });
    const id = await h.addAgent(animador, 'Animador');
    const run = h.startWorkflow([
      {
        key: 'pauta',
        assigneeProfileId: id,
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
    await waitUntil(() => task(run.taskId('pauta')).status === 'completed', 8000);
    expect(animador.calls).toHaveLength(1);
    const msgs = h.db.listOrchestrationMessages(run.taskId('pauta'));
    expect(msgs.some(m => /Prazo da etapa estendido/.test(m.content))).toBe(true);
    expect(h.db.listExecutions(run.taskId('pauta'), 10).every(e => e.status !== 'failed')).toBe(
      true
    );
  });

  it('cota esgotada por horas: o CEO compara as cotas e passa para quem tem cota', async () => {
    h = await createOpsHarness();
    const capped = new FakeAgentAdapter(
      'antigravity',
      'Sem cota',
      () =>
        '\n⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 8h24m35s.\n'
    );
    const low = new FakeAgentAdapter('claude', 'Quase sem cota', () => 'não devia rodar');
    const rich = new FakeAgentAdapter('codex', 'Com cota', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'Pauta pronta.';
    });
    const cappedId = await h.addAgent(capped, 'Sem cota');
    await h.addAgent(low, 'Quase sem cota');
    const richId = await h.addAgent(rich, 'Com cota');
    registerConfig('antigravity', 'antigravity');
    registerConfig('claude', 'claude');
    registerConfig('codex', 'codex');
    // The capped provider did not report its quota beforehand: the CLI only says so when it runs.
    h.db.quotas.saveSnapshot('claude:default', snapshot('claude', 4));
    h.db.quotas.saveSnapshot('codex:default', snapshot('codex', 75));

    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: cappedId, contract: PAUTA_CONTRACT },
    ]);
    await waitUntil(() => task(run.taskId('pauta')).status === 'completed', 8000);
    expect(capped.calls).toHaveLength(1);
    expect(low.calls).toHaveLength(0);
    expect(task(run.taskId('pauta')).assigneeProfileId).toBe(richId);
    const failover = task(run.taskId('pauta')).metadata.ceoFailover as Record<string, unknown>;
    expect(failover.cause).toBe('quota_exhausted');
    expect(String(failover.reason)).toMatch(/75% da cota livre/);
    expect((failover.considered as string[]).join(' ')).toMatch(/só 4% da cota/);
    const inc = h.db.operations
      .listIncidents({ taskId: run.taskId('pauta') })
      .find(i => i.kind === 'provider_outage')!;
    expect(inc.status).toBe('resolved');
    expect(inc.decision?.action).toBe('switch_tool');
  });

  it('cota já conhecida como esgotada: o CEO escolhe outro modelo antes de rodar', async () => {
    h = await createOpsHarness();
    const capped = new FakeAgentAdapter('antigravity', 'Sem cota', () => 'não devia rodar');
    const low = new FakeAgentAdapter('claude', 'Quase sem cota', () => 'não devia rodar');
    const rich = new FakeAgentAdapter('codex', 'Com cota', () => {
      write(h!.workspace, 'roteiro/pauta.md', GOOD_PAUTA);
      return 'Pauta pronta.';
    });
    const cappedId = await h.addAgent(capped, 'Sem cota');
    await h.addAgent(low, 'Quase sem cota');
    await h.addAgent(rich, 'Com cota');
    registerConfig('antigravity', 'antigravity');
    registerConfig('claude', 'claude');
    registerConfig('codex', 'codex');
    h.db.quotas.saveSnapshot('antigravity:default', snapshot('antigravity', 0));
    h.db.quotas.saveSnapshot('claude:default', snapshot('claude', 4));
    h.db.quotas.saveSnapshot('codex:default', snapshot('codex', 75));

    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: cappedId, contract: PAUTA_CONTRACT },
    ]);
    await waitUntil(() => task(run.taskId('pauta')).status === 'completed', 8000);
    expect(capped.calls).toHaveLength(0);
    expect(low.calls).toHaveLength(0);
    expect(rich.calls).toHaveLength(1);
    const route = task(run.taskId('pauta')).metadata.ceoRoute as Record<string, unknown>;
    expect(route.adapterId).toBe('codex');
    expect(String(route.reason)).toMatch(/75% da cota livre/);
  });
  it('cota que volta em minutos: a tarefa espera e não roda antes da hora', async () => {
    h = await createOpsHarness();
    const capped = new FakeAgentAdapter(
      'antigravity',
      'Sem cota',
      () => 'Rate limit reached. Resets in 0h10m0s.'
    );
    const other = new FakeAgentAdapter('codex', 'Outro', () => 'não devia rodar');
    const cappedId = await h.addAgent(capped, 'Sem cota');
    await h.addAgent(other, 'Outro');
    registerConfig('codex', 'codex');
    h.db.quotas.saveSnapshot('codex:default', snapshot('codex', 90));
    const run = h.startWorkflow([
      { key: 'pauta', assigneeProfileId: cappedId, contract: PAUTA_CONTRACT },
    ]);
    await waitUntil(() => typeof task(run.taskId('pauta')).metadata.notBefore === 'number', 8000);
    await new Promise(r => setTimeout(r, 600));
    const t = task(run.taskId('pauta'));
    expect(t.status).toBe('pending');
    expect(t.metadata.notBefore as number).toBeGreaterThan(Date.now() + 9 * 60_000);
    expect(capped.calls).toHaveLength(1);
    expect(other.calls).toHaveLength(0);
    const msgs = (t.metadata.ceoFailover as { action: string }).action;
    expect(msgs).toBe('wait_quota');
  });
});
