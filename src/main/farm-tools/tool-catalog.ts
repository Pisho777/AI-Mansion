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
  | 'audio_processing'
  | 'animation'
  | 'image_manipulation'
  | 'file_storage'
  | 'publishing'
  | 'analytics';

export type FarmToolKind =
  'local_cli' | 'os_builtin' | 'local_runtime' | 'cloud_api' | 'browser' | 'agent';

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
    name: 'Gemini API — imagem (Nano Banana) por chave de API',
    kind: 'cloud_api',
    capability: 'image_generation',
    alsoCovers: [],
    auth: 'api_key',
    requirements: ['Chave da Gemini API com faturamento, criada e autorizada pelo Master'],
    knownLimits: [
      'Alternativa estável ao uso pelo navegador; não configurada',
      'Preço por imagem varia por modelo; conferir a página oficial antes de ativar',
    ],
    cost: 'Pago por imagem (tokens de saída)',
    windows: 'native',
    license: 'Termos da Gemini API',
    configKeys: ['model', 'size'],
    requiresHumanApproval: true,
  },
  {
    id: 'farm.image.nanobanana.web',
    name: 'Nano Banana pelo navegador (Gemini web)',
    kind: 'browser',
    capability: 'image_generation',
    alsoCovers: ['image_manipulation'],
    auth: 'provider_account',
    requirements: [
      'Perfil de navegador dedicado do AI MANSION com a conta Google do Master (login feito por ele)',
      'Autorização do Master para a IA gerar e baixar imagens (dada em 2026-12-13)',
    ],
    knownLimits: [
      'Depende da interface web, que pode mudar sem aviso',
      'Limites diários do plano da conta; o adaptador para ao atingir o limite',
      'Login, verificação ou CAPTCHA: o adaptador para e pede o Master, nunca contorna',
      'Imagens geradas podem levar marca d’água/SynthID do Google',
    ],
    cost: 'Incluído no plano da conta Google do Master',
    windows: 'native',
    license: 'Termos dos apps Gemini; uso das imagens conforme a política do Google',
    configKeys: ['aspectRatio', 'style', 'maxImagesPerDay'],
    requiresHumanApproval: false,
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
    id: 'farm.edit.filmcraft',
    name: 'FilmCraft (ArtCraft) — edição e exportação de vídeo',
    kind: 'local_cli',
    capability: 'video_editing',
    alsoCovers: ['subtitles', 'audio_processing'],
    auth: 'none',
    requirements: ['filmcraft-cli.exe (pasta do ArtCraft em AI_MANSION_ARTCRAFT_DIR)'],
    knownLimits: [
      'Roteiro de comandos JSONL; ids de itens são sequenciais dentro de cada projeto',
      'Mídia offline vira quadro de aviso e o export falha (exit 1)',
    ],
    cost: 'Gratuito',
    windows: 'native',
    license: 'MIT ou Apache-2.0 (marca ArtCraft não é livre)',
    configKeys: ['format', 'crf', 'fps', 'resolution', 'loudnessLufs'],
    requiresHumanApproval: false,
  },
  {
    id: 'farm.audio.soundcraft',
    name: 'SoundCraft (ArtCraft) — tratamento de áudio',
    kind: 'local_cli',
    capability: 'audio_processing',
    alsoCovers: [],
    auth: 'none',
    requirements: ['soundcraft-cli.exe (pasta do ArtCraft em AI_MANSION_ARTCRAFT_DIR)'],
    knownLimits: ['Não sintetiza voz; trata a narração gerada pelo TTS'],
    cost: 'Gratuito',
    windows: 'native',
    license: 'MIT ou Apache-2.0 (marca ArtCraft não é livre)',
    configKeys: ['sampleRate', 'normalize'],
    requiresHumanApproval: false,
  },
  {
    id: 'farm.image.photocraft',
    name: 'PhotoCraft (ArtCraft) — edição de imagem e PSD',
    kind: 'local_cli',
    capability: 'image_manipulation',
    alsoCovers: [],
    auth: 'none',
    requirements: ['photocraft-cli.exe (pasta do ArtCraft em AI_MANSION_ARTCRAFT_DIR)'],
    knownLimits: ['Não gera imagens por IA; compõe e ajusta'],
    cost: 'Gratuito',
    windows: 'native',
    license: 'MIT ou Apache-2.0 (marca ArtCraft não é livre)',
    configKeys: ['format', 'quality'],
    requiresHumanApproval: false,
  },
  {
    id: 'farm.design.figcraft',
    name: 'FigCraft (ArtCraft) — layout de thumbnails e artes',
    kind: 'local_cli',
    capability: 'image_manipulation',
    alsoCovers: [],
    auth: 'none',
    requirements: ['figcraft-cli.exe (pasta do ArtCraft em AI_MANSION_ARTCRAFT_DIR)'],
    knownLimits: [
      'Fontes do sistema variam por máquina (use --no-system-fonts para render estável)',
    ],
    cost: 'Gratuito',
    windows: 'native',
    license: 'MIT ou Apache-2.0 (marca ArtCraft não é livre)',
    configKeys: ['format', 'scale'],
    requiresHumanApproval: false,
  },
  {
    id: 'farm.anim.anicraft',
    name: 'AniCraft (ArtCraft) — animação 2D',
    kind: 'local_cli',
    capability: 'animation',
    alsoCovers: ['video_editing'],
    auth: 'none',
    requirements: ['anicraft-cli.exe (pasta do ArtCraft em AI_MANSION_ARTCRAFT_DIR)'],
    knownLimits: ['Exporta sequência PNG ou GIF; o vídeo final passa pelo FilmCraft ou FFmpeg'],
    cost: 'Gratuito',
    windows: 'native',
    license: 'MIT ou Apache-2.0 (marca ArtCraft não é livre)',
    configKeys: ['fps', 'scale'],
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
