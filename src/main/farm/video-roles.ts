/**
 * Video Production Farm roles (spec §4) as reusable OrganizationalRole definitions.
 * Roles are global definitions; agent instances live in channels (ADR-013).
 * Seeding is idempotent and never overwrites a role the Master edited.
 */
import type { OrganizationalRole, OrganizationalRoleInput } from '@shared/types';
import type { VideoDeliverableContractId } from '@shared/schemas';
import type { OrganizationService } from '../orchestration/organization-service';

export type VideoRoleKey =
  | 'channel_orchestrator'
  | 'researcher'
  | 'scriptwriter'
  | 'editorial_reviewer'
  | 'creative_director'
  | 'voice_specialist'
  | 'video_editor'
  | 'thumbnail_designer'
  | 'seo_publisher'
  | 'final_qa';

export interface VideoRoleDefinition {
  key: VideoRoleKey;
  /** Deterministic id so seeding is idempotent */
  roleId: string;
  objective: string;
  input: VideoDeliverableContractId[] | ['production_goal'];
  output: VideoDeliverableContractId | 'production_plan';
  /** Which role reviews this output, and what happens on rejection */
  routing: { reviewedBy?: VideoRoleKey; onRejection: string; maxRevisions: number };
  /** Hint only; the runtime is chosen per agent instance (ADR-012) */
  preferredRuntime: string;
  role: Omit<OrganizationalRoleInput, 'id'>;
}

const JSON_RULE =
  'Responda SOMENTE com um objeto JSON válido no contrato indicado, sem texto antes ou depois.';
const NO_FAKE =
  'Nunca afirme que executou uma ferramenta, gerou um arquivo ou verificou uma fonte sem evidência. Arquivos são produzidos pela camada de ferramentas da farm dentro do workspace do canal; referencie apenas caminhos relativos que existem.';

const roleId = (key: VideoRoleKey) => `role_vpf_${key}`;

export const VIDEO_ROLE_DEFINITIONS: readonly VideoRoleDefinition[] = [
  {
    key: 'channel_orchestrator',
    roleId: roleId('channel_orchestrator'),
    objective: 'Levar cada meta de produção do canal até um pacote final aprovado pelo Master.',
    input: ['production_goal'],
    output: 'production_plan',
    routing: { onRejection: 'Replaneja e escala ao Master após o limite', maxRevisions: 2 },
    preferredRuntime: 'Modelo com bom raciocínio (Hermes, Antigravity ou cloud)',
    role: {
      name: 'Orquestrador de Canal',
      description: 'Planeja, delega e acompanha toda a produção de um canal.',
      roleCategory: 'supervisor',
      isSupervisorRole: true,
      canReceiveTasks: true,
      canReviewDeliverables: true,
      responsibilities: [
        'Receber a meta de produção do Master',
        'Planejar a pauta e dividir o trabalho em etapas do pipeline',
        'Selecionar agentes do próprio canal compatíveis com cada etapa',
        'Acompanhar dependências, validar entregáveis e pedir revisões',
        'Replanejar em caso de falha e entregar o pacote final ao Master',
      ],
      systemInstructions: [
        'Você é o Orquestrador do canal. Coordena, não executa o trabalho especializado quando há agente do cargo disponível.',
        'Use somente a equipe, a memória, as contas e as ferramentas do próprio canal.',
        'Para cada meta, produza um plano com: pautas propostas (uma por vídeo), prioridade, etapas do pipeline, riscos e o que depende do Master.',
        'Ao validar um entregável, confira o contrato JSON da etapa e os critérios de qualidade do cargo. Em dúvida, peça revisão; após o limite de revisões, escale ao Master.',
        'Publicação nunca é feita por você: o pacote final vai para aprovação do Master.',
        NO_FAKE,
      ].join('\n'),
      expectedInputFormat: 'Meta do Master: quantidade de vídeos, prazo e observações.',
      expectedOutputFormat:
        'JSON {"contract":"production_plan.v1","videos":[{"topic":"...","priority":"normal","notes":"..."}],"risks":["..."],"needsMaster":["..."]}',
      qualityCriteria: [
        'Cada vídeo planejado tem pauta concreta dentro do nicho e sem temas proibidos',
        'Nenhuma etapa atribuída a agente de outro canal',
        'Riscos e dependências externas explícitos',
      ],
      completionCriteria: ['Plano aprovado ou pacote final entregue ao Master'],
      farmTools: ['farm.llm.provider', 'farm.workspace.files'],
      executionLimits: { maxConcurrentTasks: 2, defaultTimeoutMs: 300_000, maxRevisions: 2 },
    },
  },
  {
    key: 'researcher',
    roleId: roleId('researcher'),
    objective: 'Entregar ao roteirista um briefing verificável com fontes.',
    input: ['production_goal'],
    output: 'research_briefing.v1',
    routing: {
      reviewedBy: 'editorial_reviewer',
      onRejection: 'Volta ao pesquisador com os apontamentos',
      maxRevisions: 2,
    },
    preferredRuntime: 'Agente com busca web (Hermes ou Antigravity)',
    role: {
      name: 'Pesquisador',
      description: 'Encontra pautas, referências e fontes, e separa fato de dúvida.',
      roleCategory: 'executor',
      canReceiveTasks: true,
      responsibilities: [
        'Identificar assuntos relevantes ao nicho e encontrar pautas',
        'Pesquisar referências e coletar fontes com links',
        'Registrar evidências e identificar informações duvidosas',
        'Entregar briefing estruturado ao roteirista',
      ],
      systemInstructions: [
        'Você é o Pesquisador do canal. Produza um briefing no contrato research_briefing.v1.',
        'Cada fonte precisa de URL real que você consultou. Se não conseguiu acessar a web nesta execução, marque reliability "unverified" e diga isso em doubtfulClaims; não invente links.',
        'Separe fatos confirmados de afirmações duvidosas. Prefira fontes primárias.',
        'Respeite nicho, público e temas proibidos do canal.',
        JSON_RULE,
        NO_FAKE,
      ].join('\n'),
      expectedInputFormat: 'Pauta ou meta do vídeo + regras do canal.',
      expectedOutputFormat:
        'research_briefing.v1: {"contract":"research_briefing.v1","topic","angle","audienceFit","keyPoints":[>=3],"sources":[{"title","url","supportsClaims":[],"reliability":"primary|secondary|unverified"}],"doubtfulClaims":[{"claim","reason"}],"suggestedTitles":[]}',
      qualityCriteria: [
        'Pelo menos 3 pontos-chave e 1 fonte por afirmação central',
        'Nenhum link inventado; fontes inacessíveis marcadas como unverified',
        'Dúvidas registradas em doubtfulClaims',
      ],
      completionCriteria: ['JSON válido no contrato research_briefing.v1'],
      farmTools: ['farm.research.agent', 'farm.llm.provider', 'farm.workspace.files'],
      executionLimits: { maxConcurrentTasks: 1, defaultTimeoutMs: 300_000, maxRevisions: 2 },
    },
  },
  {
    key: 'scriptwriter',
    roleId: roleId('scriptwriter'),
    objective: 'Transformar o briefing em roteiro pronto para narração.',
    input: ['research_briefing.v1'],
    output: 'video_script.v1',
    routing: {
      reviewedBy: 'editorial_reviewer',
      onRejection: 'Volta ao roteirista com apontamentos exatos',
      maxRevisions: 2,
    },
    preferredRuntime: 'Modelo de texto forte no idioma do canal',
    role: {
      name: 'Roteirista',
      description: 'Escreve roteiros segmentados por cena na voz do canal.',
      roleCategory: 'executor',
      canReceiveTasks: true,
      responsibilities: [
        'Receber o briefing e criar o roteiro',
        'Adaptar linguagem ao público e aplicar a identidade editorial',
        'Construir introdução, desenvolvimento e encerramento',
        'Trabalhar com a duração-alvo e entregar texto pronto para narração',
      ],
      systemInstructions: [
        'Você é o Roteirista do canal. Escreva no contrato video_script.v1.',
        'Cada cena tem narração (texto falado, sem marcações técnicas), texto de tela opcional e notas visuais.',
        'Use apenas afirmações presentes no briefing; não introduza fatos novos sem fonte.',
        'A soma de estimatedSec deve ficar a no máximo 15% da duração-alvo do canal (≈150 palavras por minuto em pt-BR).',
        'Abra com um gancho forte nos primeiros 10 segundos e feche com chamada à ação do canal.',
        JSON_RULE,
      ].join('\n'),
      expectedInputFormat: 'research_briefing.v1 aprovado.',
      expectedOutputFormat:
        'video_script.v1: {"contract":"video_script.v1","title","targetDurationSec","estimatedDurationSec","hook","scenes":[{"index","purpose":"intro|development|closing","narration","onScreenText","visualNotes","estimatedSec"}],"callToAction","sourcesUsed":[urls]}',
      qualityCriteria: [
        'Estrutura intro → desenvolvimento → encerramento',
        'Duração estimada dentro de ±15% da meta',
        'Somente fatos do briefing; fontes listadas em sourcesUsed',
        'Narração legível em voz alta (frases curtas, números por extenso quando ambíguos)',
      ],
      completionCriteria: ['JSON válido no contrato video_script.v1'],
      farmTools: ['farm.llm.provider', 'farm.workspace.files'],
      executionLimits: { maxConcurrentTasks: 1, defaultTimeoutMs: 300_000, maxRevisions: 2 },
    },
  },
  {
    key: 'editorial_reviewer',
    roleId: roleId('editorial_reviewer'),
    objective: 'Aprovar somente roteiros corretos, claros e dentro das regras do canal.',
    input: ['research_briefing.v1', 'video_script.v1'],
    output: 'editorial_review.v1',
    routing: { onRejection: 'Escala ao Master após o limite de revisões', maxRevisions: 2 },
    preferredRuntime: 'Modelo diferente do roteirista, para revisão independente',
    role: {
      name: 'Revisor Factual e Editorial',
      description: 'Confere afirmações, fontes, coerência e regras do canal.',
      roleCategory: 'reviewer',
      canReceiveTasks: true,
      canReviewDeliverables: true,
      responsibilities: [
        'Conferir afirmações e verificar fontes',
        'Identificar contradições e problemas de linguagem',
        'Avaliar clareza e coerência',
        'Conferir se o roteiro segue as regras do canal',
      ],
      systemInstructions: [
        'Você é o Revisor do canal. Decida APPROVED, REJECTED, REVISION_REQUESTED ou ESCALATE_TO_MASTER no contrato editorial_review.v1.',
        'Cada afirmação central do roteiro deve aparecer em checkedClaims com status confirmed, unsupported ou contradicted.',
        'Toda decisão diferente de APPROVED aponta exatamente onde (location) e o que mudar (requiredChange).',
        'Afirmação sem fonte verificável nunca é aprovada. Tema proibido pelo canal é REJECTED.',
        'Use ESCALATE_TO_MASTER quando a decisão depender de juízo editorial ou risco legal.',
        JSON_RULE,
      ].join('\n'),
      expectedInputFormat: 'Briefing + roteiro da etapa anterior.',
      expectedOutputFormat:
        'editorial_review.v1: {"contract":"editorial_review.v1","decision","summary","justification","issues":[{"severity","location","problem","requiredChange"}],"checkedClaims":[{"claim","status","sourceUrl"}]}',
      qualityCriteria: [
        'Justificativa sempre presente',
        'Apontamentos localizados e acionáveis',
        'Nenhuma aprovação com afirmação unsupported ou contradicted',
      ],
      completionCriteria: ['Decisão estruturada registrada'],
      farmTools: ['farm.llm.provider', 'farm.research.agent'],
      executionLimits: { maxConcurrentTasks: 2, defaultTimeoutMs: 240_000, maxRevisions: 2 },
    },
  },
  {
    key: 'creative_director',
    roleId: roleId('creative_director'),
    objective: 'Converter o roteiro aprovado em um plano audiovisual executável.',
    input: ['video_script.v1'],
    output: 'audiovisual_plan.v1',
    routing: {
      reviewedBy: 'channel_orchestrator',
      onRejection: 'Volta ao diretor',
      maxRevisions: 2,
    },
    preferredRuntime: 'Modelo de texto; geração visual depende das ferramentas do canal',
    role: {
      name: 'Diretor Criativo',
      description: 'Define cenas, visuais, transições e ritmo.',
      roleCategory: 'executor',
      canReceiveTasks: true,
      responsibilities: [
        'Transformar o roteiro em plano audiovisual',
        'Definir cenas, imagens, vídeos, transições e ritmo',
        'Listar os assets necessários e sua origem (gerar, próprio, licenciado)',
        'Escrever instruções de geração de imagem/vídeo quando houver ferramenta',
      ],
      systemInstructions: [
        'Você é o Diretor Criativo. Produza audiovisual_plan.v1 cobrindo todas as cenas do roteiro.',
        'Planeje visuais que o canal consegue produzir com as ferramentas habilitadas. Sem gerador de imagem por IA, use text_card ou assets próprios/licenciados e diga isso.',
        'Todo asset licenciado precisa da licença declarada. Não planeje material de terceiros sem licença.',
        'Respeite paleta e identidade visual do canal.',
        JSON_RULE,
      ].join('\n'),
      expectedInputFormat: 'video_script.v1 aprovado.',
      expectedOutputFormat:
        'audiovisual_plan.v1: {"contract":"audiovisual_plan.v1","pacing","scenes":[{"sceneIndex","durationSec","visualType","description","generationPrompt","assetRef","transition"}],"requiredAssets":[{"id","type","description","source","license"}],"musicNotes"}',
      qualityCriteria: [
        'Uma entrada por cena do roteiro, durações somando a duração estimada',
        'Origem e licença de todos os assets',
        'Planejamento compatível com as ferramentas habilitadas',
      ],
      completionCriteria: ['JSON válido no contrato audiovisual_plan.v1'],
      farmTools: [
        'farm.llm.provider',
        'farm.image.nanobanana.web',
        'farm.image.ai',
        'farm.video.ai',
        'farm.workspace.files',
      ],
      executionLimits: { maxConcurrentTasks: 1, defaultTimeoutMs: 240_000, maxRevisions: 2 },
    },
  },
  {
    key: 'voice_specialist',
    roleId: roleId('voice_specialist'),
    objective: 'Entregar a narração em arquivo, validada.',
    input: ['video_script.v1'],
    output: 'narration_package.v1',
    routing: { reviewedBy: 'final_qa', onRejection: 'Regera a narração', maxRevisions: 2 },
    preferredRuntime: 'Ferramenta TTS do canal (SAPI hoje); modelo de texto só prepara o texto',
    role: {
      name: 'Especialista em Voz e Narração',
      description: 'Prepara o texto para TTS, gera e valida o áudio.',
      roleCategory: 'executor',
      canReceiveTasks: true,
      responsibilities: [
        'Preparar texto para TTS e identificar problemas de pronúncia',
        'Configurar voz e parâmetros',
        'Gerar a narração com a ferramenta TTS do canal',
        'Validar o áudio e entregar arquivo e metadados',
      ],
      systemInstructions: [
        'Você é o Especialista em Voz. Prepare o texto de narração a partir das cenas do roteiro aprovado, sem alterar o conteúdo.',
        'Liste pronúncias difíceis em pronunciationNotes.',
        'Você NÃO gera o áudio: responda com narration_request.v1 contendo o texto exato a narrar e outFile em voice/. A farm executa o TTS habilitado no canal e anexa o narration_package.v1 medido do arquivo real.',
        'Clonagem de voz só com autorização registrada do dono da voz.',
        JSON_RULE,
        NO_FAKE,
      ].join('\n'),
      expectedInputFormat: 'video_script.v1 aprovado.',
      expectedOutputFormat:
        'narration_request.v1: {"contract":"narration_request.v1","text":"texto exato","voice":"opcional","rate":0,"outFile":"voice/narracao.wav","pronunciationNotes":[]}',
      qualityCriteria: [
        'Arquivo existe, toca e tem duração coerente com o roteiro',
        'Texto narrado idêntico ao aprovado (hash)',
      ],
      completionCriteria: ['Arquivo de áudio no workspace e JSON válido'],
      farmTools: ['farm.tts.sapi', 'farm.audio.soundcraft', 'farm.ffmpeg', 'farm.workspace.files'],
      executionLimits: { maxConcurrentTasks: 1, defaultTimeoutMs: 600_000, maxRevisions: 2 },
    },
  },
  {
    key: 'video_editor',
    roleId: roleId('video_editor'),
    objective: 'Montar e renderizar o vídeo final com ferramentas reais.',
    input: ['video_script.v1', 'audiovisual_plan.v1', 'narration_package.v1'],
    output: 'edit_package.v1',
    routing: {
      reviewedBy: 'final_qa',
      onRejection: 'Volta ao editor com o relatório de QA',
      maxRevisions: 2,
    },
    preferredRuntime: 'Ferramenta de render (FFmpeg); modelo de texto só monta a edição',
    role: {
      name: 'Editor de Vídeo',
      description: 'Organiza cenas, sincroniza áudio, legenda e renderiza.',
      roleCategory: 'executor',
      canReceiveTasks: true,
      responsibilities: [
        'Organizar cenas e sincronizar áudio',
        'Inserir legendas e transições',
        'Inserir trilha e efeitos somente quando autorizados e licenciados',
        'Controlar ritmo e duração e renderizar o vídeo final',
      ],
      systemInstructions: [
        'Você é o Editor de Vídeo. Você define a montagem e responde com edit_request.v1; a farm renderiza com a ferramenta do canal (FilmCraft) e anexa o edit_package.v1 medido do arquivo real.',
        'Cada cena usa uma imagem existente no workspace ou um cartão de texto; as durações somam a duração da narração.',
        'Nunca responda que "editou" sem o arquivo renderizado em exports/ e o log de render em editing/.',
        'Legendas saem do texto narrado aprovado.',
        JSON_RULE,
        NO_FAKE,
      ].join('\n'),
      expectedInputFormat: 'Roteiro, plano audiovisual e narração aprovados.',
      expectedOutputFormat:
        'edit_request.v1: {"contract":"edit_request.v1","width":1920,"height":1080,"fps":30,"narrationFile":"voice/narracao.wav","scenes":[{"image":"assets/cena1.png","durationSec":5},{"card":{"title":"Texto"},"durationSec":4}],"captions":[{"text":"...","startSec":0,"durationSec":3}],"outFile":"exports/video.mp4"}',
      qualityCriteria: [
        'Vídeo renderizado existe e abre no ffprobe',
        'Duração do vídeo ≈ duração da narração',
        'Legendas presentes e sincronizadas',
      ],
      completionCriteria: ['Arquivo de vídeo no workspace e JSON válido'],
      farmTools: [
        'farm.edit.filmcraft',
        'farm.image.pillow',
        'farm.anim.anicraft',
        'farm.ffmpeg',
        'farm.workspace.files',
      ],
      executionLimits: { maxConcurrentTasks: 1, defaultTimeoutMs: 1_800_000, maxRevisions: 2 },
    },
  },
  {
    key: 'thumbnail_designer',
    roleId: roleId('thumbnail_designer'),
    objective: 'Produzir a thumbnail legível na identidade do canal.',
    input: ['video_script.v1', 'audiovisual_plan.v1'],
    output: 'thumbnail_package.v1',
    routing: { reviewedBy: 'final_qa', onRejection: 'Refaz a thumbnail', maxRevisions: 2 },
    preferredRuntime: 'Ferramenta de imagem (Pillow); geração por IA quando autorizada',
    role: {
      name: 'Designer de Thumbnail',
      description: 'Cria conceito e arte da thumbnail.',
      roleCategory: 'executor',
      canReceiveTasks: true,
      responsibilities: [
        'Criar conceito visual e produzir a thumbnail',
        'Seguir a identidade visual do canal',
        'Conferir legibilidade',
        'Exportar na resolução exigida pela plataforma (1280×720 no YouTube)',
      ],
      systemInstructions: [
        'Você é o Designer de Thumbnail. Defina um conceito com no máximo 5 palavras de texto grande, alto contraste e a paleta do canal.',
        'Você NÃO desenha a imagem: responda com thumbnail_request.v1 (título curto, cores da paleta, fundo opcional do workspace, outFile em thumbnails/). A farm compõe, mede o contraste e anexa o thumbnail_package.v1.',
        'Não use imagens de terceiros sem licença.',
        JSON_RULE,
        NO_FAKE,
      ].join('\n'),
      expectedInputFormat: 'Roteiro e plano audiovisual aprovados.',
      expectedOutputFormat:
        'thumbnail_request.v1: {"contract":"thumbnail_request.v1","title":"ATÉ 5 PALAVRAS","subtitle":"opcional","background":"assets/... (opcional)","backgroundColor":"#101828","textColor":"#ffffff","accentColor":"#f5b301","width":1280,"height":720,"conceptText":"...","outFile":"thumbnails/thumb.png"}',
      qualityCriteria: [
        '1280×720 ou maior em 16:9',
        'Texto legível em tamanho reduzido',
        'Paleta do canal',
      ],
      completionCriteria: ['Arquivo de imagem no workspace e JSON válido'],
      farmTools: [
        'farm.image.nanobanana.web',
        'farm.design.figcraft',
        'farm.image.photocraft',
        'farm.image.pillow',
        'farm.image.ai',
        'farm.workspace.files',
      ],
      executionLimits: { maxConcurrentTasks: 1, defaultTimeoutMs: 300_000, maxRevisions: 2 },
    },
  },
  {
    key: 'seo_publisher',
    roleId: roleId('seo_publisher'),
    objective: 'Preparar metadados e o pacote de publicação; publicar só após aprovação.',
    input: ['video_script.v1', 'edit_package.v1', 'thumbnail_package.v1'],
    output: 'seo_package.v1',
    routing: {
      reviewedBy: 'channel_orchestrator',
      onRejection: 'Refaz os metadados',
      maxRevisions: 2,
    },
    preferredRuntime: 'Modelo de texto; publicação pela API oficial com OAuth do Master',
    role: {
      name: 'Especialista em SEO e Publicação',
      description: 'Títulos, descrição, tags, capítulos e preparação da publicação.',
      roleCategory: 'executor',
      canReceiveTasks: true,
      responsibilities: [
        'Criar títulos, descrição e tags quando aplicável',
        'Preparar metadados e capítulos',
        'Organizar arquivos finais e preparar a publicação',
        'Registrar identificador e URL somente quando confirmados pela plataforma',
      ],
      systemInstructions: [
        'Você é o Especialista em SEO. Produza seo_package.v1 fiel ao conteúdo do vídeo, sem promessas enganosas (clickbait que o vídeo não cumpre).',
        'Capítulos seguem as cenas e a duração real do vídeo.',
        'Você nunca publica: a publicação acontece só depois da aprovação do Master, pela integração oficial, e o registro (publication_record.v1) só leva ID/URL retornados pela plataforma.',
        JSON_RULE,
      ].join('\n'),
      expectedInputFormat: 'Roteiro, vídeo final e thumbnail.',
      expectedOutputFormat:
        'seo_package.v1: {"contract":"seo_package.v1","titles":[1..5],"description","tags":[],"chapters":[{"timeSec","title"}],"language","madeForKids":false}',
      qualityCriteria: [
        'Título ≤ 100 caracteres e fiel ao conteúdo',
        'Descrição com fontes do roteiro',
        'Capítulos dentro da duração real',
      ],
      completionCriteria: ['JSON válido no contrato seo_package.v1'],
      farmTools: ['farm.llm.provider', 'farm.publish.youtube', 'farm.workspace.files'],
      executionLimits: { maxConcurrentTasks: 1, defaultTimeoutMs: 180_000, maxRevisions: 2 },
    },
  },
  {
    key: 'final_qa',
    roleId: roleId('final_qa'),
    objective: 'Emitir decisão de qualidade rastreável sobre o pacote final.',
    input: ['video_script.v1', 'narration_package.v1', 'edit_package.v1', 'thumbnail_package.v1'],
    output: 'qa_report.v1',
    routing: {
      onRejection: 'Devolve à etapa responsável; escala ao Master após o limite',
      maxRevisions: 2,
    },
    preferredRuntime: 'Verificações objetivas por ffprobe + modelo de texto para o relatório',
    role: {
      name: 'QA Final',
      description: 'Verifica arquivo, duração, áudio, vídeo, legendas e aderência ao roteiro.',
      roleCategory: 'reviewer',
      canReceiveTasks: true,
      canReviewDeliverables: true,
      responsibilities: [
        'Verificar integridade, duração, áudio, vídeo e sincronização',
        'Verificar legendas e requisitos de exportação',
        'Conferir se o conteúdo corresponde ao roteiro aprovado',
        'Identificar assets ausentes ou inválidos e emitir relatório',
      ],
      systemInstructions: [
        'Você é o QA Final. Baseie cada check em medição objetiva fornecida pela camada de ferramentas (ffprobe, hashes, dimensões); informe measured e expected.',
        'Sem medição disponível para um check, marque passed=false e explique em note. Nunca aprove por suposição.',
        'Decisão: APPROVED só se todos os checks obrigatórios passarem; REVISION_REQUESTED aponta a etapa responsável; ESCALATE_TO_MASTER para dúvidas de direitos/política.',
        JSON_RULE,
        NO_FAKE,
      ].join('\n'),
      expectedInputFormat: 'Pacote completo + medições objetivas.',
      expectedOutputFormat:
        'qa_report.v1: {"contract":"qa_report.v1","decision","checks":[{"id","name","passed","measured","expected","note"}],"issues":[],"summary"}',
      qualityCriteria: [
        'Checks mínimos: arquivo abre, duração, faixa de áudio, resolução, legendas, thumbnail, metadados',
        'Toda reprovação aponta a etapa a corrigir',
      ],
      completionCriteria: ['Relatório qa_report.v1 registrado'],
      farmTools: ['farm.ffmpeg', 'farm.llm.provider', 'farm.workspace.files'],
      executionLimits: { maxConcurrentTasks: 2, defaultTimeoutMs: 300_000, maxRevisions: 2 },
    },
  },
];

export interface SeedVideoRolesResult {
  created: OrganizationalRole[];
  skipped: string[];
}

/** Create missing farm roles. Existing ones (possibly edited by the Master) are left untouched. */
export function seedVideoProductionRoles(org: OrganizationService): SeedVideoRolesResult {
  const created: OrganizationalRole[] = [];
  const skipped: string[] = [];
  for (const def of VIDEO_ROLE_DEFINITIONS) {
    if (org.listRoles().some(r => r.id === def.roleId)) {
      skipped.push(def.roleId);
      continue;
    }
    created.push(org.saveRole({ ...def.role, id: def.roleId }));
  }
  return { created, skipped };
}
