/**
 * Supervisor Planner & Deliverable Evaluator — AI MANSION (Bloco H)
 * Allows Hermes to act as supervisor/coordinator while preserving independent execution,
 * choosing capable real agents and verifying deliverables against acceptance criteria.
 */

import type {
  AdapterId,
  AdapterPublicInfo,
  AgentAdapter,
  DeliverableVerificationSummary,
  Task,
  TaskResult,
  ValidationRunResult,
} from '@shared/types';
import { generateUUID } from '@shared/utils';

export interface PlannedStepSpec {
  key: string;
  title: string;
  description: string;
  assignee: AdapterId;
  dependencies: string[]; // keys of upstream PlannedStepSpec
  acceptanceCriteria: string[];
}

export interface SupervisorPlanResult {
  plannerSource: 'hermes' | 'capability_fallback';
  summary: string;
  steps: PlannedStepSpec[];
}

export interface DeliverableReview {
  approved: boolean;
  reviewedBy: 'hermes' | 'master';
  notes: string;
  requiresRevision: boolean;
  qaDecision: 'approved' | 'rejected' | 'revision_requested' | 'inconclusive';
  validationStatus?: 'passed' | 'failed' | 'inconclusive';
}

const DEFAULT_CRITERIA = ['Execução concluída sem erro do adaptador', 'Entrega textual não vazia'];

/** Ask Hermes supervisor (when healthy) to decompose goal into a validated DAG of steps */
export async function analyzeAndPlanGoal(params: {
  title: string;
  description: string;
  availableAgents: AdapterPublicInfo[];
  supervisorAdapter?: AgentAdapter;
  timeoutMs?: number;
}): Promise<SupervisorPlanResult> {
  const healthyAgents = params.availableAgents.filter(a => a.healthy);
  const candidateAgents = healthyAgents.length > 0 ? healthyAgents : params.availableAgents;
  const fallbackAgent = selectCapableAgent(params.description, candidateAgents);

  if (params.supervisorAdapter) {
    try {
      const health = await params.supervisorAdapter.healthCheck();
      if (health.healthy) {
        const hermesPlan = await queryHermesForPlan(
          params.supervisorAdapter,
          params.title,
          params.description,
          candidateAgents,
          params.timeoutMs ?? 20_000
        );
        if (hermesPlan && hermesPlan.steps.length > 0) {
          return hermesPlan;
        }
      }
    } catch {
      // Fall back deterministically if Hermes planning turn fails
    }
  }

  return buildDeterministicPlan(params.title, params.description, candidateAgents, fallbackAgent);
}

async function queryHermesForPlan(
  supervisor: AgentAdapter,
  title: string,
  description: string,
  agents: AdapterPublicInfo[],
  timeoutMs: number
): Promise<SupervisorPlanResult | null> {
  const sessionId = generateUUID();
  await supervisor.createSession({
    sessionId,
    characterId: 'hermes',
    instructions:
      'Você é a supervisora Hermes do AI MANSION. Responda apenas com JSON válido para decompor objetivos em subtarefas.',
  });

  const agentSummary = agents
    .map(
      a =>
        `- id="${a.id}", tools=${a.capabilities.tools}, files=${a.capabilities.fileOperations}, healthy=${a.healthy}`
    )
    .join('\n');

  const prompt = [
    `Objetivo: ${title}`,
    `Detalhes: ${description || title}`,
    `Agentes registrados:\n${agentSummary || '- mock'}`,
    'Retorne JSON estrito no formato:',
    '{"summary":"...","steps":[{"key":"step_1","title":"...","description":"...","assignee":"agent_id","dependencies":[],"acceptanceCriteria":["..."]}]}',
  ].join('\n\n');

  const stream = await supervisor.sendMessage(sessionId, prompt, { stream: true });
  let fullText = '';

  const timer = new Promise<never>((_resolve, reject) =>
    setTimeout(() => reject(new Error('Hermes supervisor planning timeout')), timeoutMs)
  );

  await Promise.race([
    (async () => {
      for await (const ev of stream) {
        if (ev.type === 'message_delta') {
          fullText += ev.payload.text;
        } else if (ev.type === 'message_complete' && ev.payload.text) {
          fullText = ev.payload.text;
        } else if (ev.type === 'error') {
          throw new Error(ev.payload.message);
        }
      }
    })(),
    timer,
  ]);

  const parsed = parsePlanJson(fullText, agents);
  if (!parsed) return null;

  return {
    plannerSource: 'hermes',
    summary: parsed.summary || `Plano supervisionado por Hermes para: ${title}`,
    steps: parsed.steps,
  };
}

function parsePlanJson(
  raw: string,
  agents: AdapterPublicInfo[]
): { summary: string; steps: PlannedStepSpec[] } | null {
  const jsonMatch = /\{[\s\S]*\}/.exec(raw);
  if (!jsonMatch) return null;

  try {
    const obj = JSON.parse(jsonMatch[0]) as {
      summary?: unknown;
      steps?: Array<Record<string, unknown>>;
    };
    if (!Array.isArray(obj.steps) || obj.steps.length === 0) return null;

    const validIds = new Set(agents.map(a => a.id));
    const fallbackId = agents[0]?.id ?? 'mock';

    const steps: PlannedStepSpec[] = obj.steps.slice(0, 8).map((s, idx) => {
      const requestedAssignee = typeof s.assignee === 'string' ? s.assignee : fallbackId;
      return {
        key: typeof s.key === 'string' && s.key.trim() ? s.key.trim() : `step_${idx + 1}`,
        title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : `Etapa ${idx + 1}`,
        description:
          typeof s.description === 'string' && s.description.trim()
            ? s.description.trim()
            : `Executar etapa ${idx + 1}`,
        assignee: validIds.has(requestedAssignee) ? requestedAssignee : fallbackId,
        dependencies: Array.isArray(s.dependencies)
          ? s.dependencies.filter((d): d is string => typeof d === 'string')
          : [],
        acceptanceCriteria:
          Array.isArray(s.acceptanceCriteria) && s.acceptanceCriteria.length > 0
            ? s.acceptanceCriteria.filter((c): c is string => typeof c === 'string')
            : [...DEFAULT_CRITERIA],
      };
    });

    return {
      summary: typeof obj.summary === 'string' ? obj.summary : '',
      steps,
    };
  } catch {
    return null;
  }
}

function buildDeterministicPlan(
  title: string,
  description: string,
  agents: AdapterPublicInfo[],
  primaryAgent: AdapterId
): SupervisorPlanResult {
  const hasHermes = agents.some(a => a.id === 'hermes' && a.healthy);
  const workerAgent = agents.find(a => a.id !== 'hermes' && a.healthy)?.id ?? primaryAgent;

  if (hasHermes && workerAgent !== 'hermes') {
    return {
      plannerSource: 'capability_fallback',
      summary: `Execução coordenada: ${workerAgent} executa e Hermes consolida/revisa`,
      steps: [
        {
          key: 'execute',
          title: `Executar: ${title}`,
          description: description || title,
          assignee: workerAgent,
          dependencies: [],
          acceptanceCriteria: [...DEFAULT_CRITERIA],
        },
        {
          key: 'consolidate',
          title: `Consolidar entrega: ${title}`,
          description: `Revisar resultados da etapa anterior e consolidar relatório final para: ${title}`,
          assignee: 'hermes',
          dependencies: ['execute'],
          acceptanceCriteria: ['Consolidação produzida sem erros'],
        },
      ],
    };
  }

  return {
    plannerSource: 'capability_fallback',
    summary: `Execução direta atribuída a ${primaryAgent}`,
    steps: [
      {
        key: 'execute',
        title,
        description: description || title,
        assignee: primaryAgent,
        dependencies: [],
        acceptanceCriteria: [...DEFAULT_CRITERIA],
      },
    ],
  };
}

export function selectCapableAgent(objectiveText: string, agents: AdapterPublicInfo[]): AdapterId {
  const lower = objectiveText.toLowerCase();
  if (lower.includes('codex') || lower.includes('código') || lower.includes('refator')) {
    const codex = agents.find(a => a.id === 'codex' && a.healthy);
    if (codex) return codex.id;
  }
  if (lower.includes('local') || lower.includes('ollama')) {
    const ollama = agents.find(a => a.id === 'ollama' && a.healthy);
    if (ollama) return ollama.id;
  }
  if (lower.includes('lm studio') || lower.includes('lmstudio')) {
    const lms = agents.find(a => a.id === 'lmstudio' && a.healthy);
    if (lms) return lms.id;
  }
  const nonMock = agents.find(a => a.id !== 'mock' && a.healthy);
  return nonMock?.id ?? agents.find(a => a.healthy)?.id ?? agents[0]?.id ?? 'mock';
}

/** Validate deliverable output, verified files (F09-QA-003), and test runs (F09-QA-004) */
export function evaluateDeliverable(
  task: Task,
  output: string,
  hadError?: string,
  qaEvidence?: {
    deliverableVerification?: DeliverableVerificationSummary;
    validationStatus?: 'passed' | 'failed' | 'inconclusive';
    validationNotes?: string;
    validationRuns?: ValidationRunResult[];
  }
): DeliverableReview {
  if (hadError) {
    return {
      approved: false,
      reviewedBy: 'hermes',
      notes: `Falha técnica durante execução: ${hadError}`,
      requiresRevision: true,
      qaDecision: 'revision_requested',
      validationStatus: qaEvidence?.validationStatus,
    };
  }

  const trimmed = output.trim();
  if (trimmed.length === 0) {
    return {
      approved: false,
      reviewedBy: 'hermes',
      notes: 'Entrega rejeitada: resposta vazia retornada pelo adaptador.',
      requiresRevision: true,
      qaDecision: 'revision_requested',
      validationStatus: qaEvidence?.validationStatus,
    };
  }

  const deliv = qaEvidence?.deliverableVerification;
  if (deliv && deliv.status !== 'valid') {
    if (deliv.status === 'access_denied' || deliv.status === 'invalid_path') {
      return {
        approved: false,
        reviewedBy: 'hermes',
        notes: `Entrega bloqueada na verificação de segurança (${deliv.status}): ${deliv.notes}`,
        requiresRevision: false,
        qaDecision: 'rejected',
        validationStatus: 'failed',
      };
    }
    if (deliv.status === 'inconclusive') {
      return {
        approved: false,
        reviewedBy: 'hermes',
        notes: `Verificação de entregáveis inconclusiva: ${deliv.notes}`,
        requiresRevision: false,
        qaDecision: 'inconclusive',
        validationStatus: 'inconclusive',
      };
    }
    return {
      approved: false,
      reviewedBy: 'hermes',
      notes: `Falha nos entregáveis (${deliv.status}): ${deliv.notes}`,
      requiresRevision: true,
      qaDecision: 'revision_requested',
      validationStatus: 'failed',
    };
  }

  const valStatus = qaEvidence?.validationStatus;
  if (valStatus === 'failed') {
    const hasDeniedOnly =
      (qaEvidence?.validationRuns?.length ?? 0) > 0 &&
      qaEvidence!.validationRuns!.every(r => r.status === 'denied');
    return {
      approved: false,
      reviewedBy: 'hermes',
      notes: `Validação pós-entrega falhou: ${qaEvidence?.validationNotes ?? 'erro nos testes autorizados'}`,
      requiresRevision: !hasDeniedOnly,
      qaDecision: hasDeniedOnly ? 'rejected' : 'revision_requested',
      validationStatus: 'failed',
    };
  }

  if (valStatus === 'inconclusive') {
    return {
      approved: false,
      reviewedBy: 'hermes',
      notes: `Validação técnica inconclusiva (não aprovada automaticamente): ${qaEvidence?.validationNotes ?? ''}`,
      requiresRevision: false,
      qaDecision: 'inconclusive',
      validationStatus: 'inconclusive',
    };
  }

  const minCriterion =
    task.acceptanceCriteria.length > 0 ? task.acceptanceCriteria.join('; ') : 'Padrão';
  const evidenceParts = [`${trimmed.length} caracteres`];
  if (deliv && deliv.totalExpected > 0) {
    evidenceParts.push(`${deliv.validCount}/${deliv.totalExpected} arquivo(s) íntegro(s)`);
  }
  if ((qaEvidence?.validationRuns?.length ?? 0) > 0) {
    evidenceParts.push(
      `${qaEvidence!.validationRuns!.filter(r => r.status === 'passed').length}/${qaEvidence!.validationRuns!.length} teste(s) aprovado(s)`
    );
  }

  return {
    approved: true,
    reviewedBy: 'hermes',
    notes: `Entrega validada (${evidenceParts.join('; ')}; critérios: ${minCriterion}).`,
    requiresRevision: false,
    qaDecision: 'approved',
    validationStatus: valStatus ?? 'passed',
  };
}

export function toTaskResult(
  review: DeliverableReview,
  output: string,
  qaEvidence?: {
    files?: string[];
    deliverableVerification?: DeliverableVerificationSummary;
    validationRuns?: ValidationRunResult[];
  }
): TaskResult {
  const verifiedFiles =
    qaEvidence?.files ??
    qaEvidence?.deliverableVerification?.items
      .filter(i => i.status === 'valid')
      .map(i => i.resolvedPath ?? i.requestedPath);
  return {
    success: review.approved,
    output,
    files: verifiedFiles && verifiedFiles.length > 0 ? verifiedFiles : undefined,
    error: review.approved ? undefined : review.notes,
    reviewedBy: review.reviewedBy,
    reviewedAt: Date.now(),
    reviewNotes: review.notes,
    deliverableVerification: qaEvidence?.deliverableVerification,
    validationRuns:
      qaEvidence?.validationRuns && qaEvidence.validationRuns.length > 0
        ? qaEvidence.validationRuns
        : undefined,
    validationStatus: review.validationStatus,
    qaDecision: review.qaDecision,
  };
}
