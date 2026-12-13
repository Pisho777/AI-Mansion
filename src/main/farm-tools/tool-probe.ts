/**
 * Probes the farm tools on this machine. Each probe runs the real binary with a short timeout
 * (no shell, fixed arguments) and reports what it found. Nothing is installed or downloaded.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { FARM_TOOL_CATALOG } from './tool-catalog';

export type FarmToolState =
  | 'available'
  | 'missing'
  | 'not_configured'
  | 'needs_credential'
  | 'unsupported_platform'
  | 'error';

export interface FarmToolProbeResult {
  toolId: string;
  state: FarmToolState;
  version?: string;
  path?: string;
  detail: string;
  checkedAt: number;
}

export type ProbeRunner = (
  file: string,
  args: string[],
  timeoutMs: number
) => Promise<{ code: number; stdout: string; stderr: string }>;

export const defaultProbeRunner: ProbeRunner = (file, args, timeoutMs) =>
  new Promise(resolve => {
    execFile(
      file,
      args,
      { timeout: timeoutMs, windowsHide: true, shell: false, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        const code =
          err && typeof (err as NodeJS.ErrnoException).code === 'number'
            ? (err as unknown as { code: number }).code
            : err
              ? 1
              : 0;
        resolve({
          code,
          stdout: String(stdout),
          stderr: String(stderr) || (err ? err.message : ''),
        });
      }
    );
  });

export interface FarmToolProbeOptions {
  /** Folder with ffmpeg.exe/ffprobe.exe; defaults to AI_MANSION_FFMPEG_DIR, then PATH */
  ffmpegDir?: string;
  pythonCommand?: string;
  /** ArtCraft "Instalados" folder; defaults to AI_MANSION_ARTCRAFT_DIR */
  artcraftDir?: string;
  runner?: ProbeRunner;
  platform?: NodeJS.Platform;
}

function ffmpegBinary(
  dir: string | undefined,
  name: 'ffmpeg' | 'ffprobe',
  platform: string
): string {
  const exe = platform === 'win32' ? `${name}.exe` : name;
  return dir ? join(dir, exe) : exe;
}

export async function probeFarmTools(
  options: FarmToolProbeOptions = {}
): Promise<FarmToolProbeResult[]> {
  const run = options.runner ?? defaultProbeRunner;
  const platform = options.platform ?? process.platform;
  const ffmpegDir = options.ffmpegDir ?? process.env.AI_MANSION_FFMPEG_DIR;
  const now = Date.now();
  const results: FarmToolProbeResult[] = [];

  // FFmpeg + FFprobe
  {
    const ffmpeg = ffmpegBinary(ffmpegDir, 'ffmpeg', platform);
    const ffprobe = ffmpegBinary(ffmpegDir, 'ffprobe', platform);
    if (ffmpegDir && !existsSync(ffmpeg)) {
      results.push({
        toolId: 'farm.ffmpeg',
        state: 'missing',
        path: ffmpeg,
        detail: `ffmpeg não encontrado em ${ffmpegDir}`,
        checkedAt: now,
      });
    } else {
      const v = await run(ffmpeg, ['-hide_banner', '-version'], 8000).catch(() => null);
      const p = await run(ffprobe, ['-hide_banner', '-version'], 8000).catch(() => null);
      const version = v?.stdout.match(/ffmpeg version (\S+)/)?.[1];
      if (v && v.code === 0 && version && p && p.code === 0) {
        const libass = /--enable-libass/.test(v.stdout);
        results.push({
          toolId: 'farm.ffmpeg',
          state: 'available',
          version,
          path: ffmpeg,
          detail: `ffmpeg e ffprobe respondem; legendas libass: ${libass ? 'sim' : 'não'}`,
          checkedAt: now,
        });
      } else {
        results.push({
          toolId: 'farm.ffmpeg',
          state: ffmpegDir ? 'error' : 'not_configured',
          path: ffmpeg,
          detail: ffmpegDir
            ? 'ffmpeg/ffprobe não executaram'
            : 'ffmpeg não está no PATH; defina AI_MANSION_FFMPEG_DIR',
          checkedAt: now,
        });
      }
    }
  }

  // Windows SAPI
  if (platform !== 'win32') {
    results.push({
      toolId: 'farm.tts.sapi',
      state: 'unsupported_platform',
      detail: 'SAPI existe só no Windows',
      checkedAt: now,
    });
  } else {
    const script =
      'Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ' +
      "($s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Name + '|' + $_.VoiceInfo.Culture }) -join ';'";
    const r = await run(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      15000
    ).catch(() => null);
    const voices = (r?.stdout ?? '').trim();
    results.push(
      r && r.code === 0 && voices.length > 0
        ? {
            toolId: 'farm.tts.sapi',
            state: 'available',
            detail: `Vozes: ${voices.replace(/;/g, ', ')}`,
            checkedAt: now,
          }
        : {
            toolId: 'farm.tts.sapi',
            state: 'missing',
            detail: 'Nenhuma voz SAPI habilitada encontrada',
            checkedAt: now,
          }
    );
  }

  // Python + Pillow
  {
    const python = options.pythonCommand ?? 'python';
    const r = await run(python, ['-I', '-c', 'import PIL; print(PIL.__version__)'], 10000).catch(
      () => null
    );
    const version = r?.stdout.trim();
    results.push(
      r && r.code === 0 && version
        ? {
            toolId: 'farm.image.pillow',
            state: 'available',
            version,
            path: python,
            detail: 'Pillow importável',
            checkedAt: now,
          }
        : {
            toolId: 'farm.image.pillow',
            state: 'missing',
            path: python,
            detail: 'python ou Pillow indisponível',
            checkedAt: now,
          }
    );
  }

  // ArtCraft suite (local CLIs, MIT/Apache-2.0)
  {
    const artcraftDir = options.artcraftDir ?? process.env.AI_MANSION_ARTCRAFT_DIR;
    const suite: Array<{ toolId: string; folder: string; exe: string }> = [
      { toolId: 'farm.edit.filmcraft', folder: 'FilmCraft', exe: 'filmcraft-cli' },
      { toolId: 'farm.audio.soundcraft', folder: 'SoundCraft', exe: 'soundcraft-cli' },
      { toolId: 'farm.image.photocraft', folder: 'PhotoCraft', exe: 'photocraft-cli' },
      { toolId: 'farm.design.figcraft', folder: 'FigCraft', exe: 'figcraft-cli' },
      { toolId: 'farm.anim.anicraft', folder: 'AniCraft', exe: 'anicraft-cli' },
    ];
    for (const tool of suite) {
      if (!artcraftDir) {
        results.push({
          toolId: tool.toolId,
          state: 'not_configured',
          detail: 'Defina AI_MANSION_ARTCRAFT_DIR com a pasta "Instalados" do ArtCraft',
          checkedAt: now,
        });
        continue;
      }
      const exe = join(
        artcraftDir,
        tool.folder,
        platform === 'win32' ? `${tool.exe}.exe` : tool.exe
      );
      if (!existsSync(exe)) {
        results.push({
          toolId: tool.toolId,
          state: 'missing',
          path: exe,
          detail: `${tool.exe} não encontrado`,
          checkedAt: now,
        });
        continue;
      }
      const r = await run(exe, ['--version'], 15000).catch(() => null);
      const version = r?.stdout.match(/(\d+\.\d+\.\d+)/)?.[1];
      results.push(
        r && r.code === 0 && version
          ? {
              toolId: tool.toolId,
              state: 'available',
              version,
              path: exe,
              detail: `${tool.exe} responde`,
              checkedAt: now,
            }
          : {
              toolId: tool.toolId,
              state: 'error',
              path: exe,
              detail: `${tool.exe} não respondeu a --version`,
              checkedAt: now,
            }
      );
    }
  }

  // Tools that depend on accounts or on the Master's choice: report honestly, no probe.
  results.push(
    {
      toolId: 'farm.llm.provider',
      state: 'not_configured',
      detail: 'Depende da conta autorizada no canal; verificado pelo ProviderManager',
      checkedAt: now,
    },
    {
      toolId: 'farm.research.agent',
      state: 'not_configured',
      detail: 'Depende de agente com webSearch no canal',
      checkedAt: now,
    },
    {
      toolId: 'farm.workspace.files',
      state: 'available',
      detail: 'Workspace gerenciado pelo AI MANSION',
      checkedAt: now,
    },
    {
      toolId: 'farm.image.ai',
      state: 'not_configured',
      detail:
        'Sem chave da Gemini API; a geração de imagem usa o navegador (farm.image.nanobanana.web)',
      checkedAt: now,
    },
    {
      toolId: 'farm.image.nanobanana.web',
      state: 'needs_credential',
      detail:
        'Autorizado pelo Master; falta o adaptador de navegador e o login dele no perfil dedicado do AI MANSION',
      checkedAt: now,
    },
    {
      toolId: 'farm.video.ai',
      state: 'not_configured',
      detail: 'Nenhum gerador escolhido/autorizado pelo Master',
      checkedAt: now,
    },
    {
      toolId: 'farm.stt.whisper',
      state: 'not_configured',
      detail: 'Sem adaptador; não encontrado na auditoria de 2026-12-13 (FFmpeg sem whisper)',
      checkedAt: now,
    },
    {
      toolId: 'farm.publish.youtube',
      state: 'needs_credential',
      detail: 'Requer OAuth 2.0 do Master (YouTube Data API v3)',
      checkedAt: now,
    }
  );

  const known = new Set(FARM_TOOL_CATALOG.map(t => t.id));
  return results.filter(r => known.has(r.toolId));
}
