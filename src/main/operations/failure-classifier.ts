/**
 * Failure classification — AI MANSION (OPS-AUTO)
 * Deterministic: reads persisted task state, executions and validation results. No LLM call.
 */

import type {
  ContractValidationResult,
  FailureClass,
  OrchestrationExecution,
  ReviewDecision,
  Task,
} from '@shared/types';

export interface FailureSignals {
  task: Task;
  executions: OrchestrationExecution[];
  latestValidation?: ContractValidationResult | null;
  latestReview?: ReviewDecision | null;
}

export interface FailureDiagnosis {
  failureClass: FailureClass;
  diagnosis: string;
  /** The reviewer (not the producer) is the one that failed: malformed or evidence-less review */
  reviewerFault?: 'format' | 'evidence';
  /** Concrete issues used to correct the next attempt */
  issues: string[];
}

const PERMISSION_RE =
  /permiss|bloquead[oa] por (permissão|política)|access_denied|invalid_path|acesso negado|fora do workspace|fora das permissões|não pertence ao canal|outro canal|channelscope|não executa tarefas globais|forbidden/i;
const TOOL_RE =
  /econnrefused|enotfound|fetch failed|offline|indispon[íi]vel|não está habilitado|not enabled|unavailable|binary_not_found|auth_error|unauthori[sz]ed|\b401\b|\b403\b|rate.?limit|\b429\b|quota|spawn .*enoent|gateway/i;
const TIMEOUT_RE = /timeout|tempo esgotado|sem resposta|did not respond|aguardando resposta/i;
const CONTEXT_RE =
  /context (length|window)|token limit|maximum context|too many tokens|prompt is too long/i;
const PLANNING_RE = /nenhum agente|ciclo de depend|no eligible|sem agente eleg[íi]vel/i;
const REVIEW_FORMAT_RE = /sem decisão json|json estruturad|não retornou json|decisão estruturada/i;
const EVIDENCE_COMPLAINT_RE =
  /evid[êe]ncia|não (foi )?(encontrad|verific|comprov|apresent)|não consigo (abrir|acessar|ler|verificar)|sem acesso|arquivo (ausente|inexistente)|missing (file|evidence)|could not (open|read|verify)/i;

export function isEvidenceComplaint(text: string): boolean {
  return EVIDENCE_COMPLAINT_RE.test(text);
}

export function isReviewFormatFailure(text: string): boolean {
  return REVIEW_FORMAT_RE.test(text);
}

export function classifyFailure(signals: FailureSignals): FailureDiagnosis {
  const { task } = signals;
  const meta = task.metadata;
  const lastExec = signals.executions[0];
  const errorText = [task.result?.error, task.result?.reviewNotes, lastExec?.error]
    .filter((s): s is string => typeof s === 'string' && s.length > 0)
    .join(' | ');
  const stepType = meta.stepType as string | undefined;
  const isReview = stepType === 'review' || stepType === 'supervisor_approval';

  const block = meta.operationsBlock as
    { failureClass?: FailureClass; reason?: string } | undefined;
  if (block?.failureClass) {
    return {
      failureClass: block.failureClass,
      diagnosis: block.reason ?? 'Bloqueio operacional.',
      issues: block.reason ? [block.reason] : [],
    };
  }

  const v = signals.latestValidation;
  if (v && v.status === 'failed' && v.failureClass === 'permission') {
    return { failureClass: 'permission', diagnosis: v.issues.join(' '), issues: v.issues };
  }
  if (PERMISSION_RE.test(errorText) && !TOOL_RE.test(errorText)) {
    return {
      failureClass: 'permission',
      diagnosis: `Ação fora das permissões: ${errorText}`,
      issues: [errorText],
    };
  }

  if (meta.recoveredFromCrash === true) {
    return {
      failureClass: 'execution',
      diagnosis: 'Execução interrompida por reinicialização da aplicação.',
      issues: [],
    };
  }

  if (Array.isArray(meta.blockedByDependency) && meta.blockedByDependency.length > 0) {
    return {
      failureClass: 'dependency',
      diagnosis: `Bloqueada pela falha das dependências ${(meta.blockedByDependency as string[]).join(', ')}.`,
      issues: [],
    };
  }

  if (
    PLANNING_RE.test(errorText) ||
    (typeof task.waitingAvailabilityReason === 'string' && !task.assignee)
  ) {
    return {
      failureClass: 'planning',
      diagnosis: `Sem agente elegível: ${task.waitingAvailabilityReason ?? errorText}`,
      issues: [],
    };
  }

  if (CONTEXT_RE.test(errorText)) {
    return {
      failureClass: 'context',
      diagnosis: `Contexto excedido: ${errorText}`,
      issues: [errorText],
    };
  }

  if (TOOL_RE.test(errorText)) {
    return {
      failureClass: 'tool',
      diagnosis: `Ferramenta/provedor indisponível: ${errorText}`,
      issues: [errorText],
    };
  }

  if (TIMEOUT_RE.test(errorText)) {
    return {
      failureClass: 'communication',
      diagnosis: `Agente sem resposta: ${errorText}`,
      issues: [errorText],
    };
  }

  if (v && v.status === 'failed') {
    return {
      failureClass: 'content',
      diagnosis: `Validação independente reprovou a entrega: ${v.issues.join(' ')}`,
      issues: v.issues,
    };
  }

  if (isReview) {
    const reviewText = [signals.latestReview?.summary, errorText].filter(Boolean).join(' ');
    if (/não independente|autoaprova/i.test(reviewText)) {
      return {
        failureClass: 'planning',
        diagnosis: 'Revisão atribuída ao próprio executor; é preciso um revisor independente.',
        issues: [reviewText],
      };
    }
    if (isReviewFormatFailure(reviewText)) {
      return {
        failureClass: 'validation',
        diagnosis: 'O revisor não devolveu decisão estruturada.',
        reviewerFault: 'format',
        issues: [reviewText],
      };
    }
    if (isEvidenceComplaint(reviewText)) {
      return {
        failureClass: 'validation',
        diagnosis: 'O revisor alegou falta de evidências.',
        reviewerFault: 'evidence',
        issues: [reviewText],
      };
    }
  }

  const reviewIssues =
    signals.latestReview?.issues.map(i => `${i.description} -> ${i.requiredChange}`) ?? [];
  if (/entreg[áa]ve|vazi|empty|missing|não encontrad/i.test(errorText)) {
    return {
      failureClass: 'content',
      diagnosis: `Entrega incompleta: ${errorText}`,
      issues: [errorText, ...reviewIssues],
    };
  }
  if (signals.latestReview && signals.latestReview.decision !== 'approved') {
    return {
      failureClass: 'content',
      diagnosis: `Revisão reprovou a entrega: ${signals.latestReview.summary}`,
      issues: reviewIssues.length > 0 ? reviewIssues : [signals.latestReview.summary],
    };
  }

  return {
    failureClass: 'execution',
    diagnosis: errorText ? `Falha de execução: ${errorText}` : 'Falha de execução sem detalhe.',
    issues: errorText ? [errorText] : [],
  };
}
