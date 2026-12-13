/**
 * Farm tool catalog — capability-based tool layer of the Video Production Farm (spec §6).
 *
 * Tools are independent of roles: a role lists the tool ids it needs, a channel enables tools
 * (channel_tool_grants, default deny) and an agent only receives the intersection.
 * A tool listed here is NOT assumed to work: `probeFarmTools` checks each one on this machine.
 */

export type FarmToolCapability =
  | 'web_research'
  | 'content_extraction'
  | 'language_model'
  | 'image_generation'
  | 'video_generation'
  | 'tts'
  | 'voice_cloning'
  | 'transcription'
  | 'subtitles'
  | 'video_editing'
  | 'image_manipulation'
  | 'file_storage'
  | 'publishing'
  | 'analytics';

export type FarmToolKind = 'local_cli' | 'os_builtin' | 'local_runtime' | 'cloud_api' | 'agent';

export interface FarmToolDefinition {
  id: string;
  name: string;
  kind: FarmToolKind;
  capability: FarmToolCapability;
  /** Other capabilities the same tool covers */
  alsoCovers: FarmToolCapability[];
  auth: 'none' | 'api_key' | 'oauth2' | 'provider_account';
  requirements: string[];
  knownLimits: string[];
  cost: string;
  windows: 'native' | 'supported' | 'unknown';
  license: string;
  /** Non-secret configuration keys a channel may set */
  configKeys: string[];
  /** Real actions with side effects outside the workspace need human approval */
  requiresHumanApproval: boolean;
}

export const FARM_TOOL_CATALOG: readonly FarmToolDefinition[] = [
  {
    id: 'farm.ffmpeg',
    name: 'FFmpeg',
    kind: 'local_cli',
    capability: 'video_editing',
    alsoCovers: ['subtitles'],
    auth: 'none',
    requirements: ['ffmpeg.exe e ffprobe.exe (caminho configurável em AI_MANSION_FFMPEG_DIR)'],
    knownLimits: ['Sem transcrição neste build (--disable-whisper)', 'Render em CPU por padrão'],
    cost: 'Gratuito',
    windows: 'native',
    license: 'GPL/LGPL conforme o build; o AI MANSION não redistribui o binário',
    configKeys: ['preset', 'crf', 'fps', 'resolution'],
    requiresHumanApproval: false,
  },
  {
    id: 'farm.tts.sapi',
    name: 'Windows SAPI (System.Speech)',
    kind: 'os_builtin',
    capability: 'tts',
    alsoCovers: [],
    auth: 'none',
    requirements: ['Windows com vozes instaladas (ex.: Microsoft Maria pt-BR)'],
    knownLimits: [
      'Voz sintética de qualidade limitada',
      'Sem clonagem de voz',
      'Sem SSML avançado',
    ],
    cost: 'Gratuito',
    windows: 'native',
    license: 'Componente do Windows',
    configKeys: ['voice', 'rate', 'volume'],
    requiresHumanApproval: false,
  },
  {
    id: 'farm.image.pillow',
    name: 'Python + Pillow',
    kind: 'local_runtime',
    capability: 'image_manipulation',
    alsoCovers: [],
    auth: 'none',
    requirements: ['python no PATH com o pacote Pillow'],
    knownLimits: ['Composição e texto; não gera imagens por IA'],
    cost: 'Gratuito',
    windows: 'native',
    license: 'Pillow: MIT-CMU (HPND)',
    configKeys: ['font', 'titleSize'],
    requiresHumanApproval: false,
  },
  {
    id: 'farm.llm.provider',
    name: 'Modelo de linguagem (conta do canal)',
    kind: 'agent',
    capability: 'language_model',
    alsoCovers: [],
    auth: 'provider_account',
    requirements: ['Conta autorizada no canal (channel_accounts) e agente do canal'],
    knownLimits: ['Capacidades dependem do provedor (ADR-012)'],
    cost: 'Depende da conta (local = gratuito; cloud = por token)',
    windows: 'native',
    license: 'Termos do provedor',
    configKeys: [],
    requiresHumanApproval: false,
  },
  {
    id: 'farm.research.agent',
    name: 'Pesquisa web via agente (Hermes / Antigravity)',
    kind: 'agent',
    capability: 'web_research',
    alsoCovers: ['content_extraction'],
    auth: 'provider_account',
    requirements: ['Agente cujo runtime declara webSearch'],
    knownLimits: [
      'O AI MANSION não tem busca própria; fontes precisam ser verificadas pelo Revisor',
    ],
    cost: 'Cota do agente',
    windows: 'native',
    license: 'Termos do provedor',
    configKeys: [],
    requiresHumanApproval: false,
  },
  {
    id: 'farm.workspace.files',
    name: 'Workspace do canal',
    kind: 'os_builtin',
    capability: 'file_storage',
    alsoCovers: [],
    auth: 'none',
    requirements: ['Pasta do canal criada pelo ChannelWorkspaceManager'],
    knownLimits: ['Somente dentro do workspace do canal'],
    cost: 'Gratuito',
    windows: 'native',
    license: '—',
    configKeys: [],
    requiresHumanApproval: false,
  },
  {
    id: 'farm.image.ai',
    name: 'Gerador de imagem por IA (não configurado)',
    kind: 'cloud_api',
    capability: 'image_generation',
    alsoCovers: [],
    auth: 'api_key',
    requirements: ['Escolha e autorização do Master (local, ex. ComfyUI, ou serviço pago)'],
    knownLimits: ['Nenhum gerador encontrado nesta máquina em 2026-12-13'],
    cost: 'A definir',
    windows: 'unknown',
    license: 'A definir',
    configKeys: ['model', 'size'],
    requiresHumanApproval: true,
  },
  {
    id: 'farm.video.ai',
    name: 'Gerador de vídeo por IA (não configurado)',
    kind: 'cloud_api',
    capability: 'video_generation',
    alsoCovers: [],
    auth: 'api_key',
    requirements: ['Escolha e autorização do Master'],
    knownLimits: ['Nenhum gerador encontrado nesta máquina em 2026-12-13'],
    cost: 'A definir',
    windows: 'unknown',
    license: 'A definir',
    configKeys: ['model'],
    requiresHumanApproval: true,
  },
  {
    id: 'farm.stt.whisper',
    name: 'Transcrição (Whisper, não instalado)',
    kind: 'local_runtime',
    capability: 'transcription',
    alsoCovers: ['subtitles'],
    auth: 'none',
    requirements: ['whisper.cpp ou build do FFmpeg com --enable-whisper'],
    knownLimits: ['Não encontrado nesta máquina; legendas saem do roteiro aprovado'],
    cost: 'Gratuito (local)',
    windows: 'supported',
    license: 'MIT (whisper.cpp)',
    configKeys: ['model'],
    requiresHumanApproval: false,
  },
  {
    id: 'farm.publish.youtube',
    name: 'YouTube Data API v3',
    kind: 'cloud_api',
    capability: 'publishing',
    alsoCovers: ['analytics'],
    auth: 'oauth2',
    requirements: [
      'Projeto Google Cloud com a API habilitada',
      'Consentimento OAuth do dono do canal (Master)',
    ],
    knownLimits: [
      'Upload consome cota diária da API',
      'Publicação sempre com aprovação humana até autorização explícita por canal',
    ],
    cost: 'Gratuito dentro da cota',
    windows: 'native',
    license: 'Termos da API do YouTube',
    configKeys: ['privacyStatus', 'categoryId'],
    requiresHumanApproval: true,
  },
];

export function getFarmTool(id: string): FarmToolDefinition | undefined {
  return FARM_TOOL_CATALOG.find(t => t.id === id);
}
