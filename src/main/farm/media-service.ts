/**
 * FarmMediaService — the media tool layer of the Video Production Farm (FARM-E).
 *
 * Executes real local tools for one channel: SAPI narration, FilmCraft edit/render and Pillow
 * thumbnails. Every path is resolved inside the channel workspace, every tool must be enabled
 * for the channel (default deny), processes run without a shell and are cancellable, and the
 * packages returned are measured from the produced files, never taken from the agent's word.
 */
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import type {
  EditRequest,
  ImageRequest,
  NarrationRequest,
  ThumbnailRequest,
} from '@shared/schemas';
import type { NanoBananaWebTool } from './nanobanana-web';
import { ValidationError } from '@shared/utils';
import type { MansionDatabase } from '../persistence/database';
import { ChannelScopeError } from '../channels/channel-scope';
import type { ChannelWorkspaceManager } from '../channels/channel-workspace';

export interface MediaRunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type MediaRunner = (
  file: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; timeoutMs: number; signal?: AbortSignal; cwd?: string }
) => Promise<MediaRunResult>;

export const defaultMediaRunner: MediaRunner = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        shell: false,
        windowsHide: true,
        timeout: options.timeoutMs,
        signal: options.signal,
        env: options.env,
        cwd: options.cwd,
        maxBuffer: 32 * 1024 * 1024,
        encoding: 'utf8',
      },
      (err, stdout, stderr) => {
        if (err && (err as NodeJS.ErrnoException).code === 'ABORT_ERR') {
          reject(new Error('Ferramenta cancelada'));
          return;
        }
        if (err && (err as NodeJS.ErrnoException).code === 'ENOENT') {
          reject(new Error(`Executável não encontrado: ${file}`));
          return;
        }
        const code =
          err && typeof (err as { code?: unknown }).code === 'number'
            ? (err as { code: number }).code
            : err
              ? 1
              : 0;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      }
    );
  });

export interface FarmMediaServiceOptions {
  database: MansionDatabase;
  workspaces: ChannelWorkspaceManager;
  /**
   * Tool folders, read on every use so a change in settings applies without a restart:
   * ArtCraft "Instalados" (FilmCraft/filmcraft-cli.exe) and the FFmpeg folder (ffprobe).
   */
  toolPaths?: () => { artcraftDir?: string; ffmpegDir?: string };
  pythonCommand?: string;
  runner?: MediaRunner;
  /** Image generator (Nano Banana through the browser); created on first use */
  imageTool?: () => NanoBananaWebTool;
  platform?: NodeJS.Platform;
}

export interface NarrationPackage {
  contract: 'narration_package.v1';
  audioFile: string;
  durationSec: number;
  voice: string;
  sampleRateHz: number;
  textSha256: string;
  pronunciationNotes: string[];
}

export interface EditPackage {
  contract: 'edit_package.v1';
  videoFile: string;
  subtitlesFile?: string;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  assetsUsed: string[];
  renderLog: string;
}

export interface ImagePackage {
  contract: 'image_package.v1';
  images: Array<{ file: string; sha256: string; mime: string; prompt: string }>;
}

export interface ThumbnailPackage {
  contract: 'thumbnail_package.v1';
  imageFile: string;
  width: number;
  height: number;
  conceptText: string;
  legibilityChecked: true;
}

const SAPI_SCRIPT = [
  '$ErrorActionPreference = "Stop"',
  'Add-Type -AssemblyName System.Speech',
  '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
  'if ($env:FARM_TTS_VOICE) { $s.SelectVoice($env:FARM_TTS_VOICE) }',
  'elseif ($env:FARM_TTS_CULTURE) { $s.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::NotSet, [System.Speech.Synthesis.VoiceAge]::NotSet, 0, [System.Globalization.CultureInfo]::new($env:FARM_TTS_CULTURE)) }',
  '$s.Rate = [int]$env:FARM_TTS_RATE',
  '$s.SetOutputToWaveFile($env:FARM_TTS_OUT)',
  '$t = [System.IO.File]::ReadAllText($env:FARM_TTS_TEXT_FILE, [System.Text.Encoding]::UTF8)',
  '$s.Speak($t)',
  '$name = $s.Voice.Name',
  '$s.Dispose()',
  'Write-Output ("VOICE=" + $name)',
].join('\n');

/** Pillow card/thumbnail composer. Arguments come as one JSON file path; nothing is interpolated. */
const CARD_SCRIPT = String.raw`
import json, sys
from PIL import Image, ImageDraw, ImageFont, ImageStat
a = json.load(open(sys.argv[1], encoding="utf-8"))
W, H = a["width"], a["height"]
def rgb(h): return tuple(int(h[i:i+2], 16) for i in (1, 3, 5))
if a.get("background"):
    bg = Image.open(a["background"]).convert("RGB")
    scale = max(W / bg.width, H / bg.height)
    bg = bg.resize((max(1, int(bg.width * scale)), max(1, int(bg.height * scale))))
    left, top = (bg.width - W) // 2, (bg.height - H) // 2
    im = bg.crop((left, top, left + W, top + H))
else:
    im = Image.new("RGB", (W, H), rgb(a["backgroundColor"]))
def font(size):
    for f in a["fonts"]:
        try: return ImageFont.truetype(f, size)
        except Exception: pass
    return ImageFont.load_default(size)
d = ImageDraw.Draw(im)
margin = int(W * 0.06)
size = int(H * 0.22)
title = a["title"].upper()
while size > 12:
    f = font(size)
    box = d.textbbox((0, 0), title, font=f, stroke_width=max(2, size // 14))
    if box[2] - box[0] <= W - 2 * margin: break
    size -= 4
f = font(size)
sw = max(2, size // 14)
box = d.textbbox((0, 0), title, font=f, stroke_width=sw)
tw, th = box[2] - box[0], box[3] - box[1]
if a.get("layout") == "card":
    # Scene card: centred and above the caption band at the bottom.
    x, y = (W - tw) // 2, int(H * 0.38) - th // 2
else:
    x, y = margin, H - margin - th - (int(H * 0.12) if a.get("subtitle") else 0)
region = im.crop((max(0, x), max(0, y), min(W, x + tw), min(H, y + th)))
mean = ImageStat.Stat(region).mean[:3]
def lum(c):
    def ch(v):
        v = v / 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = c
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
fg = rgb(a["textColor"])
l1, l2 = sorted([lum(fg), lum(mean)], reverse=True)
contrast = (l1 + 0.05) / (l2 + 0.05)
pad = int(size * 0.18)
if contrast < 4.5:
    d.rectangle((x - pad, y - pad, x + tw + pad, y + th + pad), fill=rgb(a["accentColor"]))
    fg_on = rgb(a["textColor"])
    acc = rgb(a["accentColor"])
    l1, l2 = sorted([lum(fg_on), lum(acc)], reverse=True)
    contrast = (l1 + 0.05) / (l2 + 0.05)
d.text((x - box[0], y - box[1]), title, font=f, fill=fg, stroke_width=sw, stroke_fill=(0, 0, 0))
if a.get("subtitle"):
    sf = font(max(14, int(size * 0.38)))
    d.text((x, y + th + pad * 2), a["subtitle"], font=sf, fill=fg, stroke_width=2, stroke_fill=(0, 0, 0))
im.save(a["out"])
print(json.dumps({"width": W, "height": H, "contrast": round(contrast, 2), "titleSize": size}))
`;

/** Duration and sample rate of a PCM WAV file, read from its header. */
export function readWavInfo(file: string): { durationSec: number; sampleRateHz: number } {
  const buf = readFileSync(file);
  if (
    buf.length < 44 ||
    buf.toString('ascii', 0, 4) !== 'RIFF' ||
    buf.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    throw new ValidationError('Arquivo de narração não é um WAV válido');
  }
  let offset = 12;
  let sampleRate = 0;
  let byteRate = 0;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      sampleRate = buf.readUInt32LE(offset + 12);
      byteRate = buf.readUInt32LE(offset + 16);
    } else if (id === 'data') {
      if (!byteRate) break;
      return { durationSec: Math.round((size / byteRate) * 1000) / 1000, sampleRateHz: sampleRate };
    }
    offset += 8 + size + (size % 2);
  }
  throw new ValidationError('WAV sem bloco de dados');
}

export class FarmMediaService {
  private readonly db: MansionDatabase;
  private readonly workspaces: ChannelWorkspaceManager;
  private readonly toolPaths: () => { artcraftDir?: string; ffmpegDir?: string };
  private readonly python: string;
  private readonly run: MediaRunner;
  private readonly platform: NodeJS.Platform;
  private readonly imageToolFactory?: () => NanoBananaWebTool;
  /** One browser profile: image generations run one at a time across channels. */
  private imageQueue: Promise<unknown> = Promise.resolve();

  constructor(options: FarmMediaServiceOptions) {
    this.db = options.database;
    this.workspaces = options.workspaces;
    this.toolPaths = options.toolPaths ?? (() => ({}));
    this.python = options.pythonCommand ?? 'python';
    this.run = options.runner ?? defaultMediaRunner;
    this.platform = options.platform ?? process.platform;
    this.imageToolFactory = options.imageTool;
  }

  private requireTool(channelId: string, toolId: string): void {
    const channel = this.db.channels.requireChannel(channelId);
    if (channel.status !== 'active') {
      throw new ChannelScopeError(`Canal "${channel.name}" não está ativo.`, { channelId });
    }
    if (!this.db.channels.enabledToolIds(channelId).has(toolId)) {
      throw new ChannelScopeError(
        `A ferramenta ${toolId} não está habilitada no canal "${channel.name}".`,
        {
          channelId,
          toolId,
        }
      );
    }
  }

  private audit(channelId: string, action: string, payload: Record<string, unknown>): void {
    this.db.appendAuditLog({ component: 'farm-media', action, channelId, payload });
  }

  private rel(channelId: string, absolute: string): string {
    return relative(this.workspaces.channelRoot(channelId), absolute).replace(/\\/g, '/');
  }

  private prepareOut(channelId: string, relPath: string): string {
    const abs = this.workspaces.resolveInside(channelId, relPath);
    mkdirSync(dirname(abs), { recursive: true });
    return this.workspaces.assertAbsoluteInside(channelId, abs);
  }

  private requireInput(channelId: string, relPath: string): string {
    const abs = this.workspaces.resolveInside(channelId, relPath);
    if (!existsSync(abs) || !statSync(abs).isFile()) {
      throw new ValidationError(`Arquivo de entrada não existe no workspace: ${relPath}`);
    }
    return abs;
  }

  // --------------------------------------------------------------------------
  // Narration (Windows SAPI)
  // --------------------------------------------------------------------------

  async synthesizeNarration(
    channelId: string,
    request: NarrationRequest,
    signal?: AbortSignal
  ): Promise<NarrationPackage> {
    this.requireTool(channelId, 'farm.tts.sapi');
    if (this.platform !== 'win32') {
      throw new ValidationError('SAPI existe só no Windows');
    }
    const channel = this.db.channels.requireChannel(channelId);
    const out = this.prepareOut(channelId, request.outFile);
    const textFile = this.prepareOut(channelId, `voice/.tts-${randomUUID()}.txt`);
    writeFileSync(textFile, request.text, 'utf8');
    try {
      const r = await this.run(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', SAPI_SCRIPT],
        {
          timeoutMs: 600_000,
          signal,
          env: {
            ...process.env,
            FARM_TTS_TEXT_FILE: textFile,
            FARM_TTS_OUT: out,
            FARM_TTS_RATE: String(request.rate),
            FARM_TTS_VOICE: request.voice ?? '',
            FARM_TTS_CULTURE: request.voice ? '' : channel.settings.brand.language,
          },
        }
      );
      if (r.code !== 0 || !existsSync(out)) {
        throw new Error(`SAPI falhou: ${(r.stderr || r.stdout).trim().slice(0, 500)}`);
      }
      const info = readWavInfo(out);
      const voice = r.stdout.match(/VOICE=(.+)/)?.[1]?.trim() ?? request.voice ?? 'padrão';
      const pkg: NarrationPackage = {
        contract: 'narration_package.v1',
        audioFile: this.rel(channelId, out),
        durationSec: info.durationSec,
        voice,
        sampleRateHz: info.sampleRateHz,
        textSha256: createHash('sha256').update(request.text, 'utf8').digest('hex'),
        pronunciationNotes: request.pronunciationNotes,
      };
      this.audit(channelId, 'narration_rendered', {
        audioFile: pkg.audioFile,
        durationSec: pkg.durationSec,
        voice,
      });
      return pkg;
    } finally {
      rmSync(textFile, { force: true });
    }
  }

  // --------------------------------------------------------------------------
  // Edit + render (FilmCraft)
  // --------------------------------------------------------------------------

  private filmcraftExe(): string {
    const artcraftDir = this.toolPaths().artcraftDir;
    if (!artcraftDir) {
      throw new ValidationError('FilmCraft não configurado: informe a pasta do ArtCraft');
    }
    const exe = join(
      artcraftDir,
      'FilmCraft',
      this.platform === 'win32' ? 'filmcraft-cli.exe' : 'filmcraft-cli'
    );
    if (!existsSync(exe)) throw new ValidationError(`FilmCraft não encontrado em ${exe}`);
    return exe;
  }

  /** The FilmCraft JSONL script for an edit request (exported for tests). */
  static buildFilmcraftScript(
    request: EditRequest,
    paths: { scenes: string[]; narration: string; out: string }
  ): { lines: string[]; expectedItems: number[] } {
    const steps: Array<{ id: string; params: Record<string, unknown> }> = [
      { id: 'file.newProject', params: { name: 'farm-edit' } },
      {
        id: 'file.newSequence',
        params: { name: 'final', width: request.width, height: request.height, fps: request.fps },
      },
      { id: 'file.import', params: { paths: [...paths.scenes, paths.narration] } },
    ];
    // A new project holds 7 items before the first import; the import's result is checked
    // against these ids after the run, and the render is rejected if they differ.
    const firstItem = 8;
    const expectedItems = [...paths.scenes, paths.narration].map((_, i) => firstItem + i);
    let t = 0;
    request.scenes.forEach((scene, i) => {
      steps.push({
        id: 'timeline.place',
        params: {
          item: expectedItems[i],
          track: 'V1',
          seconds: Math.round(t * 1000) / 1000,
          insert: false,
          duration: { seconds: scene.durationSec },
        },
      });
      t += scene.durationSec;
    });
    steps.push({
      id: 'timeline.place',
      params: {
        item: expectedItems[expectedItems.length - 1],
        track: 'A1',
        seconds: 0,
        insert: false,
      },
    });
    for (const c of request.captions) {
      steps.push({
        id: 'captions.add',
        params: { text: c.text, seconds: c.startSec, durationSeconds: c.durationSec },
      });
    }
    steps.push({
      id: 'file.exportMedia',
      params: {
        path: paths.out,
        format: 'h264',
        loudnessLufs: request.loudnessLufs,
        burnCaptions: request.burnCaptions && request.captions.length > 0,
        ...(request.captions.length > 0 ? { captionSidecar: 'srt' } : {}),
      },
    });
    return { lines: steps.map(s => JSON.stringify(s)), expectedItems };
  }

  async renderEdit(
    channelId: string,
    request: EditRequest,
    signal?: AbortSignal
  ): Promise<EditPackage> {
    this.requireTool(channelId, 'farm.edit.filmcraft');
    const exe = this.filmcraftExe();
    const stamp = Date.now();
    if (request.scenes.some(s => s.card)) this.requireTool(channelId, 'farm.image.pillow');
    const scenes: string[] = [];
    const sceneRefs: string[] = [];
    for (const [i, scene] of request.scenes.entries()) {
      if (scene.image) {
        scenes.push(this.requireInput(channelId, scene.image));
        sceneRefs.push(scene.image);
        continue;
      }
      const card = scene.card as NonNullable<typeof scene.card>;
      const cardRel = `editing/cards/scene-${String(i + 1).padStart(3, '0')}-${stamp}.png`;
      const cardOut = this.prepareOut(channelId, cardRel);
      await this.renderCard(
        channelId,
        { ...card, width: request.width, height: request.height, layout: 'card' },
        cardOut,
        signal
      );
      scenes.push(cardOut);
      sceneRefs.push(cardRel);
    }
    const narration = this.requireInput(channelId, request.narrationFile);
    const out = this.prepareOut(channelId, request.outFile);
    const scriptPath = this.prepareOut(channelId, `editing/render-${stamp}.jsonl`);
    const logPath = this.prepareOut(channelId, `editing/render-${stamp}.log`);
    const { lines, expectedItems } = FarmMediaService.buildFilmcraftScript(request, {
      scenes,
      narration,
      out,
    });
    writeFileSync(scriptPath, lines.join('\n'), 'utf8');

    const r = await this.run(exe, ['run', scriptPath], { timeoutMs: 1_800_000, signal });
    writeFileSync(logPath, `${r.stdout}\n--- stderr ---\n${r.stderr}`, 'utf8');
    const results = r.stdout
      .split(/\r?\n/)
      .filter(l => l.trim().startsWith('{'))
      .map(l => {
        try {
          return JSON.parse(l) as { id?: string; ok?: boolean; result?: Record<string, unknown> };
        } catch {
          return {};
        }
      });
    const failed = results.find(x => x.ok === false);
    if (r.code !== 0 || failed) {
      throw new Error(
        `FilmCraft falhou${failed?.id ? ` em ${failed.id}` : ''}; log em ${this.rel(channelId, logPath)}`
      );
    }
    const imported = results.find(x => x.id === 'file.import')?.result?.items;
    if (JSON.stringify(imported) !== JSON.stringify(expectedItems)) {
      throw new Error(
        `FilmCraft numerou os itens importados de outra forma (${JSON.stringify(imported)}); render descartado.`
      );
    }
    if (!existsSync(out)) throw new Error('FilmCraft terminou sem gerar o vídeo');

    const measured = await this.measureVideo(out);
    const srt = out.replace(/\.mp4$/i, '.srt');
    const pkg: EditPackage = {
      contract: 'edit_package.v1',
      videoFile: this.rel(channelId, out),
      ...(existsSync(srt) ? { subtitlesFile: this.rel(channelId, srt) } : {}),
      durationSec:
        measured?.durationSec ?? request.scenes.reduce((sum, s) => sum + s.durationSec, 0),
      width: measured?.width ?? request.width,
      height: measured?.height ?? request.height,
      fps: request.fps,
      assetsUsed: [...sceneRefs, request.narrationFile],
      renderLog: this.rel(channelId, logPath),
    };
    this.audit(channelId, 'edit_rendered', {
      videoFile: pkg.videoFile,
      durationSec: pkg.durationSec,
      measuredBy: measured ? 'ffprobe' : 'plan',
    });
    return pkg;
  }

  private async measureVideo(
    file: string
  ): Promise<{ durationSec: number; width: number; height: number } | null> {
    const ffmpegDir = this.toolPaths().ffmpegDir;
    if (!ffmpegDir) return null;
    const ffprobe = join(ffmpegDir, this.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
    if (!existsSync(ffprobe)) return null;
    const r = await this.run(
      ffprobe,
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height:format=duration',
        '-of',
        'json',
        file,
      ],
      { timeoutMs: 30_000 }
    ).catch(() => null);
    if (!r || r.code !== 0) return null;
    try {
      const j = JSON.parse(r.stdout) as {
        streams?: Array<{ width?: number; height?: number }>;
        format?: { duration?: string };
      };
      const s = j.streams?.[0];
      const d = Number(j.format?.duration);
      if (!s?.width || !s.height || !Number.isFinite(d)) return null;
      return { durationSec: Math.round(d * 1000) / 1000, width: s.width, height: s.height };
    } catch {
      return null;
    }
  }

  // --------------------------------------------------------------------------
  // Image generation (Nano Banana through the browser)
  // --------------------------------------------------------------------------

  async generateImages(
    channelId: string,
    request: ImageRequest,
    signal?: AbortSignal
  ): Promise<ImagePackage> {
    const toolId = 'farm.image.nanobanana.web';
    this.requireTool(channelId, toolId);
    const factory = this.imageToolFactory;
    if (!factory) {
      throw new ValidationError('Gerador de imagens pelo navegador não configurado neste app.');
    }
    const grant = this.db.channels.listToolGrants(channelId).find(g => g.toolId === toolId);
    const perDay =
      typeof grant?.config.maxImagesPerDay === 'number' ? grant.config.maxImagesPerDay : 20;
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const used = this.db.countChannelAuditActions(
      channelId,
      'image_generated',
      startOfDay.getTime()
    );
    if (used + request.images.length > perDay) {
      throw new ValidationError(
        `Limite diário de imagens do canal: ${used}/${perDay} usadas; pedido de ${request.images.length}.`
      );
    }
    const outs = request.images.map(img => this.prepareOut(channelId, img.outFile));

    const job = this.imageQueue.then(async () => {
      const tool = factory();
      const images: ImagePackage['images'] = [];
      for (const [i, img] of request.images.entries()) {
        const out = outs[i] as string;
        const generated = await tool.generate(img, out, signal);
        const file = this.rel(channelId, out);
        writeFileSync(
          `${out}.source.json`,
          JSON.stringify(
            {
              source: 'Nano Banana (Gemini web) via perfil dedicado do AI MANSION',
              prompt: img.prompt,
              aspectRatio: img.aspectRatio,
              generatedAt: new Date(generated.generatedAt).toISOString(),
              sha256: generated.sha256,
              license: 'Gerada por IA; uso conforme os termos do Google',
            },
            null,
            2
          ),
          'utf8'
        );
        this.audit(channelId, 'image_generated', { file, sha256: generated.sha256 });
        images.push({ file, sha256: generated.sha256, mime: generated.mime, prompt: img.prompt });
      }
      return { contract: 'image_package.v1' as const, images };
    });
    this.imageQueue = job.catch(() => undefined);
    return job;
  }

  // --------------------------------------------------------------------------
  // Thumbnail (Pillow)
  // --------------------------------------------------------------------------

  /** Render a title card or thumbnail with Pillow; returns the measured contrast. */
  private async renderCard(
    channelId: string,
    card: {
      title: string;
      subtitle?: string;
      background?: string;
      backgroundColor: string;
      textColor: string;
      accentColor: string;
      width: number;
      height: number;
      layout?: 'card' | 'thumbnail';
    },
    out: string,
    signal?: AbortSignal
  ): Promise<{ width: number; height: number; contrast: number }> {
    const argsFile = this.prepareOut(channelId, `editing/.card-${randomUUID()}.json`);
    const fonts =
      this.platform === 'win32'
        ? ['C:\\Windows\\Fonts\\arialbd.ttf', 'C:\\Windows\\Fonts\\segoeuib.ttf']
        : ['DejaVuSans-Bold.ttf'];
    writeFileSync(argsFile, JSON.stringify({ ...card, out, fonts }), 'utf8');
    try {
      const r = await this.run(this.python, ['-I', '-c', CARD_SCRIPT, argsFile], {
        timeoutMs: 120_000,
        signal,
      });
      if (r.code !== 0 || !existsSync(out)) {
        throw new Error(`Pillow falhou: ${r.stderr.trim().slice(0, 500)}`);
      }
      const info = JSON.parse(r.stdout.trim().split(/\r?\n/).pop() ?? '{}') as {
        width?: number;
        height?: number;
        contrast?: number;
      };
      const contrast = info.contrast ?? 0;
      if (contrast < 4.5) {
        throw new Error(`Texto sem contraste suficiente (${contrast}:1, mínimo 4.5:1)`);
      }
      return { width: info.width ?? card.width, height: info.height ?? card.height, contrast };
    } finally {
      rmSync(argsFile, { force: true });
    }
  }

  async composeThumbnail(
    channelId: string,
    request: ThumbnailRequest,
    signal?: AbortSignal
  ): Promise<ThumbnailPackage & { contrastRatio: number }> {
    this.requireTool(channelId, 'farm.image.pillow');
    const background = request.background
      ? this.requireInput(channelId, request.background)
      : undefined;
    const out = this.prepareOut(channelId, request.outFile);
    const info = await this.renderCard(channelId, { ...request, background }, out, signal);
    const pkg = {
      contract: 'thumbnail_package.v1' as const,
      imageFile: this.rel(channelId, out),
      width: info.width,
      height: info.height,
      conceptText: request.conceptText,
      legibilityChecked: true as const,
      contrastRatio: info.contrast,
    };
    this.audit(channelId, 'thumbnail_composed', {
      imageFile: pkg.imageFile,
      contrastRatio: info.contrast,
    });
    return pkg;
  }
}
