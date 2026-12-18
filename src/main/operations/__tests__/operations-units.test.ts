/**
 * OPS-AUTO unit tests: field extraction, failure classification, recovery planning, policy.
 */
import { describe, expect, it } from 'vitest';
import type { ContractAttempt, Task } from '@shared/types';
import { extractFields, findField, isPlaceholderValue, normalizeKey } from '../field-extractor';
import { classifyFailure } from '../failure-classifier';
import { actionNeedsApproval, DEFAULT_OPERATIONS_POLICY } from '../operations-policy';
import { fingerprintOf, planRecovery, type PlanRecoveryInput } from '../recovery-planner';

function task(overrides: Partial<Task> = {}): Task {
  const now = Date.now();
  return {
    id: 't1',
    title: 'Pauta',
    description: '',
    priority: 'normal',
    status: 'failed',
    creator: 'workflow',
    createdAt: now,
    updatedAt: now,
    dependencies: [],
    subtasks: [],
    acceptanceCriteria: [],
    metadata: {},
    ...overrides,
  };
}

describe('field-extractor', () => {
  it('lê campos em formatos comuns de markdown, tabela, seção e JSON', () => {
    const md = [
      '---',
      'topic: Poyais',
      '---',
      '**Angle**: O país que nunca existiu',
      '| Gancho 0-10s | Em 1822 ... centenas compraram terras |',
      '## Fontes',
      'https://example.org/a',
    ].join('\n');
    const f = extractFields(md);
    expect(findField(f, 'topic')?.value).toBe('Poyais');
    expect(findField(f, 'angle')?.value).toBe('O país que nunca existiu');
    expect(findField(f, 'gancho_0_10s')?.value).toContain('1822');
    expect(findField(f, 'fontes')?.value).toContain('https://example.org/a');
    const json = extractFields('{"topic":"X","meta":{"angle":"Y"}}', 'json');
    expect(findField(json, 'angle')?.value).toBe('Y');
  });

  it('normaliza chaves e reconhece valores de preenchimento', () => {
    expect(normalizeKey('Gancho 0-10s')).toBe('gancho_0_10s');
    expect(normalizeKey('Ângulo')).toBe('angulo');
    for (const v of ['TODO', '...', '[preencher]', '<tema>', 'lorem ipsum dolor', '']) {
      expect(isPlaceholderValue(v)).toBe(true);
    }
    expect(isPlaceholderValue('Gregor MacGregor')).toBe(false);
  });
});

describe('failure-classifier', () => {
  it('distingue as classes de falha a partir do estado persistido', () => {
    const c = (t: Partial<Task>) => classifyFailure({ task: task(t), executions: [] }).failureClass;
    expect(
      c({ result: { success: false, error: 'Timeout após 1000ms aguardando resposta' } })
    ).toBe('communication');
    expect(c({ result: { success: false, error: 'connect ECONNREFUSED 127.0.0.1' } })).toBe('tool');
    expect(c({ result: { success: false, error: 'Bloqueado por permissão: tool denied' } })).toBe(
      'permission'
    );
    expect(c({ metadata: { blockedByDependency: ['x'] } })).toBe('dependency');
    expect(c({ metadata: { recoveredFromCrash: true } })).toBe('execution');
    expect(c({ result: { success: false, error: 'maximum context length exceeded' } })).toBe(
      'context'
    );
    expect(
      c({ result: { success: false, error: 'Nenhum agente atribuído para executar a tarefa.' } })
    ).toBe('planning');
    expect(c({ metadata: { operationsBlock: { failureClass: 'budget', reason: 'limite' } } })).toBe(
      'budget'
    );
    expect(
      c({
        status: 'waiting_approval',
        metadata: { stepType: 'review' },
        result: { success: false, error: 'resposta sem decisão JSON estruturada' },
      })
    ).toBe('validation');
  });
});

describe('recovery-planner', () => {
  const base = (over: Partial<PlanRecoveryInput> = {}): PlanRecoveryInput => ({
    diagnosis: {
      failureClass: 'content',
      diagnosis: 'campo ausente',
      issues: ['Campo "topic" ausente'],
    },
    policy: DEFAULT_OPERATIONS_POLICY,
    isReviewStage: false,
    currentProfileId: 'p1',
    currentAdapterId: 'hermes',
    attempts: [],
    recoveriesForTask: 0,
    recoveriesForRun: 0,
    alternatives: [{ profileId: 'p2', adapterId: 'claude', name: 'B' }],
    discouragedActions: new Set(),
    evidenceReruns: 0,
    hasCheckpoint: false,
    ...over,
  });

  it('corrige primeiro, nunca repete a mesma tentativa e depois substitui', () => {
    const first = planRecovery(base());
    expect(first.action).toBe('retry_corrected');
    expect(first.correctedInstructions).toContain('Campo "topic" ausente');
    const tried: ContractAttempt = {
      attempt: 1,
      outcome: 'failed',
      fingerprint: first.fingerprint,
      at: 0,
    };
    const second = planRecovery(base({ attempts: [tried], recoveriesForTask: 1 }));
    expect(second.action).toBe('reassign');
    expect(second.targetProfileId).toBe('p2');
  });

  it('nunca automatiza permissão/orçamento e respeita limites anti-loop', () => {
    expect(
      planRecovery(base({ diagnosis: { failureClass: 'permission', diagnosis: 'x', issues: [] } }))
        .action
    ).toBe('escalate');
    expect(
      planRecovery(base({ diagnosis: { failureClass: 'budget', diagnosis: 'x', issues: [] } }))
        .action
    ).toBe('escalate');
    expect(planRecovery(base({ recoveriesForTask: 3 })).action).toBe('escalate');
    expect(planRecovery(base({ recoveriesForRun: 12 })).action).toBe('escalate');
  });

  it('ferramenta indisponível troca de provedor; memória desaconselha estratégias que falharam', () => {
    const tool = planRecovery(
      base({
        diagnosis: { failureClass: 'tool', diagnosis: 'ECONNREFUSED', issues: [] },
        alternatives: [
          { profileId: 'p3', adapterId: 'hermes', name: 'Mesmo provedor' },
          { profileId: 'p2', adapterId: 'claude', name: 'Outro provedor' },
        ],
      })
    );
    expect(tool.action).toBe('switch_tool');
    expect(tool.targetProfileId).toBe('p2');
    const noRetry = planRecovery(base({ discouragedActions: new Set(['retry_corrected']) }));
    expect(noRetry.action).toBe('reassign');
  });

  it('níveis de autonomia: 1 propõe tudo, 2 só corrige o comum, 3 e 4 agem dentro dos limites', () => {
    expect(actionNeedsApproval(1, 'retry_corrected')).toBe(true);
    expect(actionNeedsApproval(2, 'retry_corrected')).toBe(false);
    expect(actionNeedsApproval(2, 'reassign')).toBe(true);
    expect(actionNeedsApproval(3, 'reassign')).toBe(false);
    expect(actionNeedsApproval(4, 'switch_tool')).toBe(false);
    expect(actionNeedsApproval(1, 'escalate')).toBe(false);
    const lvl2 = planRecovery(
      base({
        policy: { ...DEFAULT_OPERATIONS_POLICY, autonomyLevel: 2 },
        attempts: [
          { attempt: 1, outcome: 'failed', at: 0, fingerprint: planRecovery(base()).fingerprint },
        ],
      })
    );
    expect(lvl2.action).toBe('reassign');
    expect(lvl2.requiresApproval).toBe(true);
    expect(fingerprintOf(['a', 'b'])).toHaveLength(16);
  });
});
