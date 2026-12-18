/**
 * Recovery planner — AI MANSION (OPS-AUTO)
 * DETECT → DIAGNOSE → CLASSIFY → DECIDE. Picks the next recovery action from the failure class,
 * the attempts already made (never the same fingerprint twice), operational memory and the
 * limits/autonomy level of the scope. Pure function: the Supervisor executes the decision.
 */

import { createHash } from 'node:crypto';
import type {
  ContractAttempt,
  FailureClass,
  OperationsPolicy,
  RecoveryActionKind,
  RecoveryDecision,
} from '@shared/types';
import type { FailureDiagnosis } from './failure-classifier';
import { actionNeedsApproval } from './operations-policy';

export interface RecoveryCandidate {
  profileId: string;
  adapterId: string;
  name: string;
  /** Historical success rate for this role/step from operational memory (0..1), if known */
  successRate?: number;
}

export interface PlanRecoveryInput {
  diagnosis: FailureDiagnosis;
  policy: OperationsPolicy;
  isReviewStage: boolean;
  currentProfileId?: string;
  currentAdapterId?: string;
  /** Attempts recorded in the task contract (oldest first) */
  attempts: ContractAttempt[];
  /** Recoveries already started by the Supervisor for this task */
  recoveriesForTask: number;
  /** Recoveries already started in this workflow run */
  recoveriesForRun: number;
  /** Eligible agents other than the current one (same channel, healthy) */
  alternatives: RecoveryCandidate[];
  /** Actions that operational memory says failed repeatedly for this step and failure class */
  discouragedActions: ReadonlySet<RecoveryActionKind>;
  /** Reviewer re-runs with evidence already done for this review task */
  evidenceReruns: number;
  /** The run has a crash-interrupted checkpoint to resume from */
  hasCheckpoint: boolean;
}

export function fingerprintOf(parts: Array<string | undefined>): string {
  return createHash('sha1')
    .update(parts.map(p => p ?? '').join('|'))
    .digest('hex')
    .slice(0, 16);
}

function issuesKey(issues: string[]): string {
  return issues
    .map(i => i.toLowerCase().replace(/\s+/g, ' ').trim())
    .sort()
    .join(';')
    .slice(0, 2000);
}

/** Corrected instructions: what failed, what the contract requires, what must change. */
export function buildCorrectedInstructions(
  diagnosis: FailureDiagnosis,
  attemptNumber: number,
  extra?: string
): string {
  const lines = [
    `CORREÇÃO DO ORQUESTRADOR (tentativa de recuperação #${attemptNumber}).`,
    `Diagnóstico: ${diagnosis.diagnosis}`,
  ];
  if (diagnosis.issues.length > 0) {
    lines.push('Corrija exatamente:', ...diagnosis.issues.slice(0, 20).map(i => `- ${i}`));
  }
  if (diagnosis.failureClass === 'communication') {
    lines.push('Responda de forma objetiva e termine a entrega dentro do tempo da etapa.');
  }
  if (diagnosis.failureClass === 'context') {
    lines.push('Use apenas o contexto essencial: resuma as entradas antes de produzir a entrega.');
  }
  lines.push(
    'A entrega será aberta e conferida diretamente nos arquivos por um validador independente; não basta afirmar que concluiu.'
  );
  if (extra) lines.push(extra);
  return lines.join('\n');
}

const NEVER_AUTOMATIC: ReadonlySet<FailureClass> = new Set(['permission', 'budget']);

export function planRecovery(input: PlanRecoveryInput): RecoveryDecision {
  const { diagnosis, policy } = input;
  const cls = diagnosis.failureClass;
  const considered: string[] = [];
  const triedFingerprints = new Set(
    // A recovery that was started and led to this new failure counts as tried too.
    input.attempts.filter(a => a.outcome !== 'passed' && a.fingerprint).map(a => a.fingerprint!)
  );

  const escalate = (reason: string): RecoveryDecision => ({
    action: 'escalate',
    reason,
    requiresApproval: false,
    fingerprint: fingerprintOf(['escalate', cls, reason]),
    alternativesConsidered: considered,
  });

  const decide = (
    action: RecoveryActionKind,
    reason: string,
    extra: Partial<RecoveryDecision> = {}
  ): RecoveryDecision | null => {
    if (input.discouragedActions.has(action)) {
      considered.push(`${action}: desaconselhada pela memória operacional`);
      return null;
    }
    const fingerprint = fingerprintOf([
      action,
      extra.targetProfileId ?? input.currentProfileId,
      cls,
      issuesKey(diagnosis.issues),
    ]);
    if (triedFingerprints.has(fingerprint)) {
      considered.push(`${action}: já tentada com o mesmo agente e os mesmos problemas`);
      return null;
    }
    return {
      action,
      reason,
      requiresApproval: actionNeedsApproval(policy.autonomyLevel, action),
      fingerprint,
      alternativesConsidered: considered,
      ...extra,
    };
  };

  if (NEVER_AUTOMATIC.has(cls)) {
    return escalate(
      cls === 'budget'
        ? `Limite operacional atingido: ${diagnosis.diagnosis}`
        : `Ação fora das permissões concedidas; exige decisão do Master: ${diagnosis.diagnosis}`
    );
  }
  if (input.recoveriesForTask >= policy.maxRecoveryAttemptsPerTask) {
    return escalate(
      `Limite de ${policy.maxRecoveryAttemptsPerTask} recuperações da tarefa atingido. Último diagnóstico: ${diagnosis.diagnosis}`
    );
  }
  if (input.recoveriesForRun >= policy.maxRecoveryDepthPerRun) {
    return escalate(
      `Limite de ${policy.maxRecoveryDepthPerRun} recuperações no fluxo atingido (proteção contra ciclos).`
    );
  }

  const nextAttempt = input.recoveriesForTask + 1;
  const ranked = [...input.alternatives].sort(
    (a, b) => (b.successRate ?? 0.5) - (a.successRate ?? 0.5)
  );
  const otherTool = ranked.find(c => c.adapterId !== input.currentAdapterId);
  const reassignTo = (action: 'reassign' | 'switch_tool', why: string, c?: RecoveryCandidate) =>
    c
      ? decide(action, `${why} Novo responsável: ${c.name}.`, {
          targetProfileId: c.profileId,
          correctedInstructions: buildCorrectedInstructions(
            diagnosis,
            nextAttempt,
            `Você assume esta tarefa porque o responsável anterior falhou (${cls}).`
          ),
        })
      : null;

  const chain: Array<() => RecoveryDecision | null> = [];
  const retry = () =>
    decide('retry_corrected', 'Nova execução pelo mesmo agente com instruções corrigidas.', {
      correctedInstructions: buildCorrectedInstructions(diagnosis, nextAttempt),
    });

  switch (cls) {
    case 'dependency':
      chain.push(() => decide('replan', 'Reabrir a etapa assim que a dependência for recuperada.'));
      break;
    case 'execution':
      if (input.hasCheckpoint) {
        chain.push(() =>
          decide('restore_checkpoint', 'Retomar o fluxo do último ponto consistente (checkpoint).')
        );
      }
      chain.push(retry, () => reassignTo('reassign', 'Falhas de execução repetidas.', ranked[0]));
      break;
    case 'communication':
      chain.push(retry, () => reassignTo('reassign', 'Agente não respondeu.', ranked[0]));
      break;
    case 'tool':
      chain.push(
        () =>
          reassignTo(
            'switch_tool',
            'Ferramenta/provedor indisponível; usando outro provedor.',
            otherTool
          ),
        () => reassignTo('reassign', 'Ferramenta indisponível.', ranked[0])
      );
      break;
    case 'planning':
      chain.push(() => reassignTo('reassign', 'Sem agente elegível no plano original.', ranked[0]));
      break;
    case 'validation':
      if (input.isReviewStage && input.evidenceReruns < 1) {
        chain.push(() =>
          decide(
            'rerun_review_with_evidence',
            diagnosis.reviewerFault === 'format'
              ? 'Revisor não devolveu JSON; repetir revisão com formato e evidências.'
              : 'Revisor alegou falta de evidências; o orquestrador anexou as evidências lidas dos arquivos.',
            {
              correctedInstructions:
                'O orquestrador abriu os arquivos e anexou abaixo as evidências (caminho, tamanho, SHA-256, campos extraídos e trecho). Avalie com base nelas e responda SOMENTE com o JSON de decisão.',
            }
          )
        );
      }
      chain.push(() =>
        reassignTo('reassign', 'Revisor incapaz de concluir a avaliação.', ranked[0])
      );
      break;
    case 'content':
    case 'context':
    default:
      chain.push(retry, () =>
        reassignTo('reassign', 'O mesmo agente não corrigiu a entrega.', ranked[0])
      );
      break;
  }

  for (const step of chain) {
    const decision = step();
    if (decision) return decision;
  }
  return escalate(
    `Nenhuma estratégia nova disponível (${considered.join('; ') || 'sem alternativas'}). Diagnóstico: ${diagnosis.diagnosis}`
  );
}
