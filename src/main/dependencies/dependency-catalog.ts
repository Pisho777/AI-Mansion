/**
 * Tools the Dependencies page knows. Package ids and links were checked on 2026-12-19.
 * The app ships none of these programs; each one comes from its publisher, under its own license.
 */
import type { DependencyCategory, DependencyInstallKind } from '@shared/types';

export interface DependencyDefinition {
  id: string;
  name: string;
  category: DependencyCategory;
  purpose: string;
  license: string;
  needs: string;
  officialUrl: string;
  install: DependencyInstallKind;
  wingetId?: string;
  requires: string[];
  /** Files that prove the tool is there, relative to a searched folder (any one is enough) */
  markers: string[];
  /** Known folders, with %VAR%, {programs} and {kit} expanded; `*` matches one folder name */
  folders: string[];
  /** Also look for the markers in PATH */
  searchPath: boolean;
}

export const DEPENDENCY_CATALOG: readonly DependencyDefinition[] = [
  {
    id: 'ffmpeg',
    name: 'FFmpeg',
    category: 'base',
    purpose: 'Corta, junta, mixa áudio e exporta o vídeo final.',
    license: 'GPL-3.0',
    needs: 'Cerca de 250 MB',
    officialUrl: 'https://ffmpeg.org/download.html',
    install: 'winget',
    wingetId: 'Gyan.FFmpeg',
    requires: [],
    markers: ['ffmpeg.exe', 'bin/ffmpeg.exe'],
    folders: [
      '{programs}/ffmpeg',
      '{programs}/ffmpeg/*',
      '%LOCALAPPDATA%/Microsoft/WinGet/Links',
      '%LOCALAPPDATA%/Microsoft/WinGet/Packages/Gyan.FFmpeg_*/*',
    ],
    searchPath: true,
  },
  {
    id: 'nodejs',
    name: 'Node.js LTS',
    category: 'base',
    purpose: 'Necessário para o Remotion.',
    license: 'MIT',
    needs: 'Cerca de 100 MB',
    officialUrl: 'https://nodejs.org/',
    install: 'winget',
    wingetId: 'OpenJS.NodeJS.LTS',
    requires: [],
    markers: ['node.exe'],
    folders: ['{programs}/nodejs', '%ProgramFiles%/nodejs'],
    searchPath: true,
  },
  {
    id: 'uv',
    name: 'uv (Python)',
    category: 'base',
    purpose: 'Instala o Python certo para cada ferramenta, sem misturar versões.',
    license: 'Apache-2.0 ou MIT',
    needs: 'Cerca de 60 MB',
    officialUrl: 'https://docs.astral.sh/uv/',
    install: 'winget',
    wingetId: 'astral-sh.uv',
    requires: [],
    markers: ['uv.exe'],
    folders: [
      '{programs}/uv',
      '%LOCALAPPDATA%/Microsoft/WinGet/Links',
      '%LOCALAPPDATA%/Microsoft/WinGet/Packages/astral-sh.uv_*',
      '%USERPROFILE%/.local/bin',
    ],
    searchPath: true,
  },
  {
    id: 'comfyui',
    name: 'ComfyUI',
    category: 'imagem',
    purpose: 'Gera imagens e clipes de vídeo por IA na própria placa de vídeo.',
    license: 'GPL-3.0',
    needs: 'Placa NVIDIA recomendada; vários GB de disco',
    officialUrl: 'https://www.comfy.org/download',
    install: 'winget',
    wingetId: 'Comfy.ComfyUI-Desktop',
    requires: [],
    markers: ['Comfy Desktop.exe', 'ComfyUI.exe', 'main.py', 'run_nvidia_gpu.bat'],
    folders: [
      '{programs}/comfyui',
      '%LOCALAPPDATA%/Programs/ComfyUI',
      '%LOCALAPPDATA%/Programs/@comfyorgcomfyui-electron',
      '%LOCALAPPDATA%/Programs/Comfy Desktop',
    ],
    searchPath: false,
  },
  {
    id: 'modelo-z-image',
    name: 'Modelo Z-Image Turbo',
    category: 'imagem',
    purpose: 'Modelo de imagens usado dentro do ComfyUI.',
    license: 'Apache-2.0',
    needs: 'Download de 21 GB; testado com 12 GB de memória de vídeo',
    officialUrl: 'https://huggingface.co/Comfy-Org/z_image_turbo',
    install: 'kit',
    requires: ['comfyui'],
    markers: ['diffusion_models/z_image_turbo_bf16.safetensors'],
    folders: ['{kit}/comfyui/models'],
    searchPath: false,
  },
  {
    id: 'modelo-wan',
    name: 'Modelo Wan 2.2 (imagem para vídeo)',
    category: 'video',
    purpose: 'Dá movimento a uma imagem; clipes de 5 segundos no ComfyUI.',
    license: 'Apache-2.0',
    needs: 'Download de 38 GB; testado com 12 GB de memória de vídeo',
    officialUrl: 'https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged',
    install: 'kit',
    requires: ['comfyui'],
    markers: ['diffusion_models/wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors'],
    folders: ['{kit}/comfyui/models'],
    searchPath: false,
  },
  {
    id: 'blender',
    name: 'Blender',
    category: 'video',
    purpose: 'Cenas e animações 3D.',
    license: 'GPL-3.0-or-later',
    needs: 'Cerca de 1 GB',
    officialUrl: 'https://www.blender.org/download/',
    install: 'winget',
    wingetId: 'BlenderFoundation.Blender',
    requires: [],
    markers: ['blender.exe'],
    folders: [
      '{programs}/blender',
      '%ProgramFiles%/Blender Foundation/*',
      '%ProgramFiles(x86)%/Steam/steamapps/common/Blender',
    ],
    searchPath: true,
  },
  {
    id: 'remotion',
    name: 'Remotion',
    category: 'video',
    purpose: 'Mapas animados, linhas do tempo e textos em movimento.',
    license: 'Gratuito para pessoas e empresas de até 3; acima disso exige licença paga',
    needs: 'Cerca de 600 MB',
    officialUrl: 'https://www.remotion.dev/',
    install: 'kit',
    requires: ['nodejs'],
    markers: ['node_modules/@remotion/cli/package.json'],
    folders: ['{kit}/remotion'],
    searchPath: false,
  },
  {
    id: 'depthflow',
    name: 'DepthFlow',
    category: 'video',
    purpose: 'Efeito de profundidade (parallax 3D) em imagem parada.',
    license: 'AGPL-3.0 (roda como programa separado)',
    needs: 'Cerca de 6 GB; placa NVIDIA recomendada',
    officialUrl: 'https://github.com/BrokenSource/DepthFlow',
    install: 'kit',
    requires: ['uv', 'ffmpeg'],
    markers: ['.venv/Lib/site-packages/depthflow/__init__.py'],
    folders: ['{kit}/depthflow'],
    searchPath: false,
  },
  {
    id: 'chatterbox',
    name: 'Chatterbox TTS',
    category: 'audio',
    purpose: 'Narração com voz natural e clonagem de voz autorizada.',
    license: 'MIT',
    needs: 'Vários GB; placa NVIDIA recomendada',
    officialUrl: 'https://github.com/resemble-ai/chatterbox',
    install: 'page',
    requires: [],
    markers: ['.venv/Lib/site-packages/chatterbox_tts-*.dist-info'],
    folders: ['{programs}/chatterbox-tts', '{kit}/chatterbox-tts'],
    searchPath: false,
  },
];

export function getDependency(id: string): DependencyDefinition | undefined {
  return DEPENDENCY_CATALOG.find(d => d.id === id);
}
