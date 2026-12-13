/**
 * Video production pipeline template (FARM-D1): a channel workflow DAG built on the existing
 * workflow engine. Each step is assigned by ROLE, so the orchestrator picks an agent of that role
 * inside the channel (ADR-013). Reviews are review steps with bounded revisions; publication is
 * never a step: it stays with the Master.
 */
import type { WorkflowInput } from '@shared/types';
import { VIDEO_ROLE_DEFINITIONS, type VideoRoleKey } from './video-roles';

const role = (key: VideoRoleKey): string => {
  const def = VIDEO_ROLE_DEFINITIONS.find(r => r.key === key);
  if (!def) throw new Error(`Cargo de vídeo desconhecido: ${key}`);
  return def.roleId;
};

type Step = WorkflowInput['steps'][number];

const retry = (timeoutMs: number, maxRevisions = 2): Step['retryPolicy'] => ({
  maxRetries: 1,
  maxRevisions,
  timeoutMs,
  onFailure: 'retry',
  escalateToSupervisor: true,
});

export const VIDEO_PIPELINE_STEP_KEYS = [
  'research',
  'research_review',
  'script',
  'script_review',
  'creative_plan',
  'narration',
  'thumbnail',
  'edit',
  'seo',
  'final_qa',
] as const;

export function buildVideoPipelineWorkflow(
  channelId: string,
  options: { name?: string; maxRevisions?: number } = {}
): WorkflowInput {
  const maxRevisions = options.maxRevisions ?? 2;
  const steps: Step[] = [
    {
      key: 'research',
      name: 'Pesquisa',
      description: 'Briefing com fontes verificáveis sobre o tema da produção.',
      orderIndex: 0,
      stepType: 'execution',
      dependsOnStepKeys: [],
      routingCondition: 'always',
      assigneeType: 'role',
      roleId: role('researcher'),
      instructions: 'Entregue research_briefing.v1 sobre o objetivo do projeto.',
      entryCriteria: [],
      acceptanceCriteria: ['research_briefing.v1 válido', 'Fontes com URL'],
      retryPolicy: retry(600_000, maxRevisions),
    },
    {
      key: 'research_review',
      name: 'Revisão da pesquisa',
      description: 'Revisor factual confere fontes e afirmações duvidosas.',
      orderIndex: 1,
      stepType: 'review',
      dependsOnStepKeys: ['research'],
      routingCondition: 'always',
      assigneeType: 'role',
      roleId: role('editorial_reviewer'),
      instructions: 'Revise o briefing e devolva editorial_review.v1.',
      entryCriteria: [],
      acceptanceCriteria: ['Decisão APPROVED, REJECTED, REVISION_REQUESTED ou ESCALATE_TO_MASTER'],
      retryPolicy: retry(300_000, maxRevisions),
    },
    {
      key: 'script',
      name: 'Roteiro',
      description: 'Roteiro por cenas a partir do briefing aprovado.',
      orderIndex: 2,
      stepType: 'execution',
      dependsOnStepKeys: ['research_review'],
      routingCondition: 'on_upstream_approved',
      assigneeType: 'role',
      roleId: role('scriptwriter'),
      instructions: 'Escreva video_script.v1 respeitando duração e regras do canal.',
      entryCriteria: ['Pesquisa aprovada'],
      acceptanceCriteria: ['video_script.v1 válido'],
      retryPolicy: retry(600_000, maxRevisions),
    },
    {
      key: 'script_review',
      name: 'Revisão do roteiro',
      description: 'Revisão factual e editorial do roteiro.',
      orderIndex: 3,
      stepType: 'review',
      dependsOnStepKeys: ['script'],
      routingCondition: 'always',
      assigneeType: 'role',
      roleId: role('editorial_reviewer'),
      instructions:
        'Revise o roteiro contra o briefing e as regras do canal; devolva editorial_review.v1.',
      entryCriteria: [],
      acceptanceCriteria: ['Decisão registrada com apontamentos'],
      retryPolicy: retry(300_000, maxRevisions),
    },
    {
      key: 'creative_plan',
      name: 'Direção criativa',
      description: 'Plano audiovisual por cena.',
      orderIndex: 4,
      stepType: 'execution',
      dependsOnStepKeys: ['script_review'],
      routingCondition: 'on_upstream_approved',
      assigneeType: 'role',
      roleId: role('creative_director'),
      instructions: 'Entregue audiovisual_plan.v1 alinhado ao roteiro aprovado.',
      entryCriteria: ['Roteiro aprovado'],
      acceptanceCriteria: ['audiovisual_plan.v1 válido'],
      retryPolicy: retry(300_000, maxRevisions),
    },
    {
      key: 'narration',
      name: 'Narração',
      description: 'Narração gerada pela ferramenta TTS do canal.',
      orderIndex: 5,
      stepType: 'execution',
      dependsOnStepKeys: ['script_review'],
      routingCondition: 'on_upstream_approved',
      assigneeType: 'role',
      roleId: role('voice_specialist'),
      instructions:
        'Peça a narração com narration_request.v1 (texto exato do roteiro aprovado, outFile em voice/). A farm gera o áudio e anexa o narration_package.v1.',
      entryCriteria: ['Roteiro aprovado'],
      acceptanceCriteria: ['Arquivo WAV gerado no workspace'],
      retryPolicy: retry(900_000, maxRevisions),
    },
    {
      key: 'thumbnail',
      name: 'Thumbnail',
      description: 'Thumbnail legível na identidade do canal.',
      orderIndex: 6,
      stepType: 'execution',
      dependsOnStepKeys: ['creative_plan'],
      routingCondition: 'always',
      assigneeType: 'role',
      roleId: role('thumbnail_designer'),
      instructions:
        'Peça a thumbnail com thumbnail_request.v1 (outFile em thumbnails/). A farm compõe a imagem, confere o contraste e anexa o thumbnail_package.v1.',
      entryCriteria: ['Plano audiovisual pronto'],
      acceptanceCriteria: ['Imagem 16:9 com contraste ≥ 4.5:1'],
      retryPolicy: retry(300_000, maxRevisions),
    },
    {
      key: 'edit',
      name: 'Edição e render',
      description: 'Montagem e render do vídeo final.',
      orderIndex: 7,
      stepType: 'execution',
      dependsOnStepKeys: ['creative_plan', 'narration'],
      routingCondition: 'always',
      assigneeType: 'role',
      roleId: role('video_editor'),
      instructions:
        'Peça o render com edit_request.v1: cenas (imagem do workspace ou cartão de texto) cujas durações somam a da narração, legendas a partir do texto narrado e outFile em exports/. A farm renderiza e anexa o edit_package.v1.',
      entryCriteria: ['Narração e plano prontos'],
      acceptanceCriteria: ['MP4 renderizado no workspace'],
      retryPolicy: retry(1_800_000, maxRevisions),
    },
    {
      key: 'seo',
      name: 'SEO e metadados',
      description: 'Títulos, descrição, tags e capítulos.',
      orderIndex: 8,
      stepType: 'execution',
      dependsOnStepKeys: ['script_review'],
      routingCondition: 'on_upstream_approved',
      assigneeType: 'role',
      roleId: role('seo_publisher'),
      instructions: 'Entregue seo_package.v1. Não publique nada.',
      entryCriteria: ['Roteiro aprovado'],
      acceptanceCriteria: ['seo_package.v1 válido'],
      retryPolicy: retry(300_000, maxRevisions),
    },
    {
      key: 'final_qa',
      name: 'QA final',
      description: 'Conferência do pacote completo antes da aprovação do Master.',
      orderIndex: 9,
      stepType: 'review',
      dependsOnStepKeys: ['edit', 'thumbnail', 'seo'],
      routingCondition: 'always',
      assigneeType: 'role',
      roleId: role('final_qa'),
      instructions:
        'Confira vídeo, thumbnail e metadados contra os contratos e devolva qa_report.v1. A publicação fica com o Master.',
      entryCriteria: [],
      acceptanceCriteria: ['qa_report.v1 com decisão'],
      retryPolicy: retry(300_000, maxRevisions),
    },
  ];
  return {
    channelId,
    name: options.name ?? 'Produção de vídeo',
    description:
      'Pesquisa → revisão → roteiro → revisão → direção criativa → narração, thumbnail e SEO → edição → QA. Publicação só com o Master.',
    isTemplate: false,
    active: true,
    maxRevisions,
    changelog: 'Template da Video Production Farm',
    createdBy: 'farm',
    steps,
  };
}
