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
  OrganizationalAgentProfile,
  StructuredReviewEvaluation,
  Task,
  TaskResult,
  TypedAgentEvent,
  ValidationRunResult,
} from '@shared/types';
import { parseReviewDecision } from './review-decision-parser';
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
  reviewedBy: 'hermes' | 'master' | (string & NonNullable<unknown>);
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
  supervisorCharacterId?: string;
  supervisorModel?: string;
  supervisorInstructions?: string;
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
          params.timeoutMs ?? 20_000,
          {
            characterId: params.supervisorCharacterId,
            model: params.supervisorModel,
            instructions: params.supervisorInstructions,
          }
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
  timeoutMs: number,
  options?: {
    characterId?: string;
    model?: string;
    instructions?: string;
  }
): Promise<SupervisorPlanResult | null> {
  const sessionId = generateUUID();
  await supervisor.createSession({
    sessionId,
    characterId: options?.characterId ?? 'hermes',
    model: options?.model,
    instructions:
      options?.instructions ??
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
  if (lower.includes('antigravity') || lower.includes('agy') || lower.includes('gemini')) {
    const agy = agents.find(
      a => (a.providerKind === 'antigravity' || a.id === 'antigravity') && a.healthy
    );
    if (agy) return agy.id;
  }
  if (lower.includes('claude') || lower.includes('anthropic')) {
    const claude = agents.find(
      a => (a.providerKind === 'claude' || a.id === 'claude') && a.healthy
    );
    if (claude) return claude.id;
  }
  if (lower.includes('codex') || lower.includes('código') || lower.includes('refator')) {
    const codex = agents.find(a => (a.providerKind === 'codex' || a.id === 'codex') && a.healthy);
    if (codex) return codex.id;
  }
  if (lower.includes('local') || lower.includes('ollama')) {
    const ollama = agents.find(
      a => (a.providerKind === 'ollama' || a.id === 'ollama') && a.healthy
    );
    if (ollama) return ollama.id;
  }
  if (lower.includes('lm studio') || lower.includes('lmstudio')) {
    const lms = agents.find(
      a => (a.providerKind === 'lmstudio' || a.id === 'lmstudio') && a.healthy
    );
    if (lms) return lms.id;
  }

  const requiresFilesOrTools = /arquivo|código|code|edit|patch|test|pesquis|search/i.test(lower);
  if (requiresFilesOrTools) {
    const toolCapable = agents.find(
      a => a.id !== 'mock' && a.healthy && a.capabilities.tools && a.capabilities.fileOperations
    );
    if (toolCapable) return toolCapable.id;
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

/**
 * Parse a structured JSON evaluation returned by a Reviewer or Supervisor agent.
 * Returns null if the response is not valid structured JSON (fail-closed: never assume approval).
 */
export function parseStructuredReviewJson(
  rawText: string,
  attempt: number
): StructuredReviewEvaluation | null {
  const r = parseReviewDecision(rawText, attempt);
  return r.ok ? r.evaluation : null;
}

/**
 * Formal structured evaluation (Section 7):
 * - Runs deterministic QA verification first (never auto-approves failed/missing/inconclusive QA)
 * - When `isReviewStage` is true, requires explicit structured JSON review decision from the reviewer/supervisor
 * - When `supervisorAdapter` is provided for formal post-step evaluation, queries supervisor with criteria & deliverables
 * - Fail-closed: inconclusive evaluations return `decision: 'escalated'` for Master or supervisor resolution.
 */
export async function evaluateWithFormalReview(params: {
  task: Task;
  output: string;
  hadError?: string;
  qaEvidence?: {
    deliverableVerification?: DeliverableVerificationSummary;
    validationStatus?: 'passed' | 'failed' | 'inconclusive';
    validationNotes?: string;
    validationRuns?: ValidationRunResult[];
  };
  isReviewStage: boolean;
  requireSupervisorEvaluation: boolean;
  supervisorAdapter?: AgentAdapter;
  supervisorProfile?: OrganizationalAgentProfile;
  supervisorSystemPrompt?: string;
  attempt: number;
  timeoutMs?: number;
  /**
   * Answers a reviewer's tool permission request (Claude Code, Codex and Antigravity ask before
   * running a command). Without it the request is refused at once, so the review never waits
   * on a prompt nobody answers.
   */
  onApprovalRequest?: (
    request: Extract<TypedAgentEvent, { type: 'approval_request' }>['payload']
  ) => Promise<{ decision: 'approve' | 'reject'; reason?: string }>;
}): Promise<{
  evaluation: StructuredReviewEvaluation;
  legacyReview: DeliverableReview;
  reviewerProfileId?: string;
  reviewerAdapterId?: AdapterId;
}> {
  const baseReview = evaluateDeliverable(
    params.task,
    params.output,
    params.hadError,
    params.qaEvidence
  );

  // 1. Deterministic QA failures/inconclusives block approval immediately
  if (!baseReview.approved) {
    if (baseReview.qaDecision === 'inconclusive') {
      return {
        evaluation: {
          decision: 'escalated',
          summary: baseReview.notes,
          issues: [
            {
              severity: 'high',
              description: baseReview.notes,
              requiredChange:
                'Revisão manual pelo supervisor ou Master devido a resultado inconclusivo.',
            },
          ],
          attempt: params.attempt,
        },
        legacyReview: baseReview,
        reviewerProfileId: params.supervisorProfile?.id,
        reviewerAdapterId: params.supervisorAdapter?.id,
      };
    }

    if (baseReview.qaDecision === 'rejected') {
      return {
        evaluation: {
          decision: 'rejected',
          summary: baseReview.notes,
          justification: baseReview.notes,
          issues: [
            {
              severity: 'critical',
              description: baseReview.notes,
              requiredChange: 'Corrigir violação de segurança ou política de caminhos.',
            },
          ],
          attempt: params.attempt,
        },
        legacyReview: baseReview,
        reviewerProfileId: params.supervisorProfile?.id,
        reviewerAdapterId: params.supervisorAdapter?.id,
      };
    }

    return {
      evaluation: {
        decision: 'revision_requested',
        summary: baseReview.notes,
        issues: [
          {
            severity: 'high',
            description: baseReview.notes,
            requiredChange: 'Atender aos entregáveis e validações obrigatórias antes de reenviar.',
          },
        ],
        nextAssignee: params.task.assigneeProfileId ?? params.task.assignee,
        attempt: params.attempt,
      },
      legacyReview: baseReview,
      reviewerProfileId: params.supervisorProfile?.id,
      reviewerAdapterId: params.supervisorAdapter?.id,
    };
  }

  // 2. Review or Supervisor workflow stage: agent's own output must explicitly evaluate deliverables
  if (params.isReviewStage) {
    const parsedReview = parseReviewDecision(params.output, params.attempt);
    if (!parsedReview.ok) {
      const escalatedNotes =
        'Avaliação inconclusiva da etapa de revisão/supervisão: resposta sem decisão JSON estruturada. Encaminhada para intervenção.';
      return {
        evaluation: {
          decision: 'escalated',
          summary: escalatedNotes,
          issues: [
            {
              severity: 'medium',
              description: `Saída da revisão não retornou decisão estruturada válida: ${parsedReview.reason}.`,
              requiredChange: 'Reavaliar manualmente ou solicitar nova revisão estruturada.',
            },
          ],
          attempt: params.attempt,
        },
        legacyReview: {
          approved: false,
          reviewedBy: params.supervisorProfile?.id ?? params.task.assignee ?? 'hermes',
          notes: escalatedNotes,
          requiresRevision: false,
          qaDecision: 'inconclusive',
          validationStatus: 'inconclusive',
        },
        reviewerProfileId: params.task.assigneeProfileId,
        reviewerAdapterId: params.task.assignee,
      };
    }

    const parsedSelfReview = parsedReview.evaluation;
    const approved = parsedSelfReview.decision === 'approved';
    return {
      evaluation: parsedSelfReview,
      legacyReview: {
        approved,
        reviewedBy: params.task.assigneeProfileId ?? params.task.assignee ?? 'hermes',
        notes: parsedSelfReview.justification
          ? `${parsedSelfReview.summary} (${parsedSelfReview.justification})`
          : parsedSelfReview.summary,
        requiresRevision: parsedSelfReview.decision === 'revision_requested',
        qaDecision:
          parsedSelfReview.decision === 'escalated' ? 'inconclusive' : parsedSelfReview.decision,
        validationStatus: approved ? 'passed' : 'failed',
      },
      reviewerProfileId: params.task.assigneeProfileId,
      reviewerAdapterId: params.task.assignee,
    };
  }

  // 3. Optional active supervisor evaluation after non-review execution step
  if (params.requireSupervisorEvaluation && params.supervisorAdapter) {
    try {
      const health = await params.supervisorAdapter.healthCheck();
      if (!health.healthy) {
        const offlineNote = `Supervisor (${params.supervisorProfile?.name ?? params.supervisorAdapter.id}) indisponível para avaliar entrega; aprovação automática bloqueada.`;
        return {
          evaluation: {
            decision: 'escalated',
            summary: offlineNote,
            issues: [
              {
                severity: 'high',
                description: offlineNote,
                requiredChange: 'Reconectar o supervisor ou realizar revisão pelo Master.',
              },
            ],
            attempt: params.attempt,
          },
          legacyReview: {
            approved: false,
            reviewedBy: params.supervisorProfile?.id ?? params.supervisorAdapter.id,
            notes: offlineNote,
            requiresRevision: false,
            qaDecision: 'inconclusive',
            validationStatus: 'inconclusive',
          },
          reviewerProfileId: params.supervisorProfile?.id,
          reviewerAdapterId: params.supervisorAdapter.id,
        };
      }

      const supSessionId = generateUUID();
      await params.supervisorAdapter.createSession({
        sessionId: supSessionId,
        characterId:
          params.supervisorProfile?.characterId ??
          params.supervisorProfile?.id ??
          params.supervisorAdapter.id,
        model: params.supervisorProfile?.modelId,
        instructions:
          params.supervisorSystemPrompt ??
          'Você é o supervisor responsável por avaliar entregas com rigor contra os critérios de aceitação. Responda apenas em JSON válido.',
      });

      const verifiedList =
        params.qaEvidence?.deliverableVerification?.items
          .map(i => `- ${i.requestedPath}: ${i.status}`)
          .join('\n') ?? 'Nenhum arquivo explícito listado.';

      const evalPrompt = [
        `Avalie a entrega da tarefa "${params.task.title}" (tentativa #${params.attempt}).`,
        `Critérios de aceitação:\n- ${params.task.acceptanceCriteria.join('\n- ') || 'Cumprir integralmente o objetivo.'}`,
        `Verificação de arquivos:\n${verifiedList}`,
        `Saída produzida pelo agente (${params.task.assigneeProfileId ?? params.task.assignee ?? 'agente'}):\n${params.output}`,
        'Responda SOMENTE com JSON estrito:',
        '{"decision":"approved|rejected|revision_requested|escalated","summary":"...","justification":"...","issues":[{"severity":"low|medium|high|critical","description":"...","requiredChange":"..."}],"nextAssignee":"optional_agent_id"}',
        'Omita campos sem valor (nunca use null).',
      ].join('\n\n');

      const stream = await params.supervisorAdapter.sendMessage(supSessionId, evalPrompt, {
        stream: true,
      });
      let supText = '';
      const timeoutPromise = new Promise<never>((_resolve, reject) =>
        setTimeout(
          () => reject(new Error('Supervisor evaluation timeout')),
          params.timeoutMs ?? 20_000
        )
      );
      await Promise.race([
        (async () => {
          for await (const ev of stream) {
            if (ev.type === 'message_delta') {
              supText += ev.payload.text;
            } else if (ev.type === 'message_complete' && ev.payload.text) {
              supText = ev.payload.text;
            } else if (ev.type === 'approval_request') {
              const request = ev.payload;
              const adapter = params.supervisorAdapter;
              if (!adapter) continue;
              void (async () => {
                const answer = params.onApprovalRequest
                  ? await params
                      .onApprovalRequest(request)
                      .catch(() => ({ decision: 'reject' as const, reason: 'Falha ao decidir' }))
                  : {
                      decision: 'reject' as const,
                      reason: 'Sem aprovação disponível na revisão: avalie pelo texto da entrega.',
                    };
                await adapter
                  .resolveApproval(request.approvalId, answer.decision, answer.reason)
                  .catch(() => undefined);
              })();
            } else if (ev.type === 'error') {
              throw new Error(ev.payload.message);
            }
          }
        })(),
        timeoutPromise,
      ]);

      const parsedSup = parseStructuredReviewJson(supText, params.attempt);
      if (!parsedSup) {
        const inconclusiveNote =
          'Avaliação do supervisor foi inconclusiva (não retornou JSON estruturado); encaminhada para o Master.';
        return {
          evaluation: {
            decision: 'escalated',
            summary: inconclusiveNote,
            issues: [
              {
                severity: 'high',
                description: inconclusiveNote,
                requiredChange: 'Avaliar entrega manualmente no painel de Revisões.',
              },
            ],
            attempt: params.attempt,
          },
          legacyReview: {
            approved: false,
            reviewedBy: params.supervisorProfile?.id ?? params.supervisorAdapter.id,
            notes: inconclusiveNote,
            requiresRevision: false,
            qaDecision: 'inconclusive',
            validationStatus: 'inconclusive',
          },
          reviewerProfileId: params.supervisorProfile?.id,
          reviewerAdapterId: params.supervisorAdapter.id,
        };
      }

      const approved = parsedSup.decision === 'approved';
      return {
        evaluation: parsedSup,
        legacyReview: {
          approved,
          reviewedBy: params.supervisorProfile?.id ?? params.supervisorAdapter.id,
          notes: parsedSup.justification
            ? `${parsedSup.summary} (${parsedSup.justification})`
            : parsedSup.summary,
          requiresRevision: parsedSup.decision === 'revision_requested',
          qaDecision: parsedSup.decision === 'escalated' ? 'inconclusive' : parsedSup.decision,
          validationStatus: approved ? 'passed' : 'failed',
        },
        reviewerProfileId: params.supervisorProfile?.id,
        reviewerAdapterId: params.supervisorAdapter.id,
      };
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Erro na avaliação do supervisor';
      return {
        evaluation: {
          decision: 'escalated',
          summary: `Falha ao obter parecer do supervisor: ${errMsg}`,
          issues: [
            {
              severity: 'high',
              description: errMsg,
              requiredChange: 'Revisar entrega ou verificar conexão do supervisor.',
            },
          ],
          attempt: params.attempt,
        },
        legacyReview: {
          approved: false,
          reviewedBy: params.supervisorProfile?.id ?? params.supervisorAdapter.id,
          notes: `Avaliação inconclusiva (${errMsg}); aguardando Master.`,
          requiresRevision: false,
          qaDecision: 'inconclusive',
          validationStatus: 'inconclusive',
        },
        reviewerProfileId: params.supervisorProfile?.id,
        reviewerAdapterId: params.supervisorAdapter.id,
      };
    }
  }

  return {
    evaluation: {
      decision: 'approved',
      summary: baseReview.notes,
      issues: [],
      attempt: params.attempt,
    },
    legacyReview: baseReview,
    reviewerProfileId: params.supervisorProfile?.id,
    reviewerAdapterId: params.supervisorAdapter?.id,
  };
}
