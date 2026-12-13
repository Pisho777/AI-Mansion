/**
 * Live media production in a channel workspace (FARM-E). Runs only with
 * AI_MANSION_LIVE_FARM_TOOLS=1, AI_MANSION_FFMPEG_DIR and AI_MANSION_ARTCRAFT_DIR on Windows.
 * Real SAPI narration → real FilmCraft render with text cards and captions → real Pillow thumbnail.
 * AI_MANSION_FARM_LIVE_OUT (optional) receives a copy of the video and thumbnail.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFarmHarness, type FarmHarness } from '../../channels/__tests__/farm-harness';

const ffmpegDir = process.env.AI_MANSION_FFMPEG_DIR;
const artcraftDir = process.env.AI_MANSION_ARTCRAFT_DIR;
const live =
  process.env.AI_MANSION_LIVE_FARM_TOOLS === '1' &&
  Boolean(ffmpegDir && artcraftDir) &&
  process.platform === 'win32';

describe.skipIf(!live)('Produção real de mídia num canal', () => {
  let h: FarmHarness;

  beforeAll(() => {
    h = createFarmHarness({ toolPaths: () => ({ ffmpegDir, artcraftDir }) });
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('narração, edição com cartões e legendas, e thumbnail no workspace do canal', async () => {
    const ch = h.channels.saveChannel({
      name: 'Ciência em 1 Minuto',
      settings: { niche: 'ciência', brand: { language: 'pt-BR' } },
    });
    for (const tool of ['farm.tts.sapi', 'farm.edit.filmcraft', 'farm.image.pillow']) {
      h.channels.setToolGrant(ch.id, tool, true);
    }
    const text =
      'Por que o céu é azul? A luz do Sol se espalha no ar, e o azul se espalha mais. Por isso o céu parece azul.';

    const narration = await h.media.synthesizeNarration(ch.id, {
      contract: 'narration_request.v1',
      text,
      rate: 0,
      outFile: 'voice/narracao.wav',
      pronunciationNotes: [],
    });
    console.log('[farm-live] narração', narration);
    expect(narration.voice).toMatch(/Maria/);
    expect(narration.durationSec).toBeGreaterThan(3);

    const total = narration.durationSec;
    const third = Math.round((total / 3) * 100) / 100;
    const edit = await h.media.renderEdit(ch.id, {
      contract: 'edit_request.v1',
      width: 1280,
      height: 720,
      fps: 30,
      narrationFile: narration.audioFile,
      scenes: [
        {
          card: {
            title: 'Por que o céu é azul?',
            backgroundColor: '#0b3d91',
            textColor: '#ffffff',
            accentColor: '#f5b301',
          },
          durationSec: third,
        },
        {
          card: {
            title: 'A luz se espalha',
            backgroundColor: '#123b6d',
            textColor: '#ffffff',
            accentColor: '#f5b301',
          },
          durationSec: third,
        },
        {
          card: {
            title: 'O azul espalha mais',
            backgroundColor: '#1e5fa8',
            textColor: '#ffffff',
            accentColor: '#f5b301',
          },
          durationSec: Math.round((total - 2 * third) * 100) / 100,
        },
      ],
      captions: [
        { text: 'Por que o céu é azul?', startSec: 0, durationSec: third },
        { text: 'A luz do Sol se espalha no ar', startSec: third, durationSec: third },
        { text: 'e o azul se espalha mais', startSec: 2 * third, durationSec: third },
      ],
      burnCaptions: true,
      loudnessLufs: -14,
      outFile: 'exports/ceu-azul.mp4',
    });
    console.log('[farm-live] edição', edit);
    expect(edit.width).toBe(1280);
    expect(Math.abs(edit.durationSec - total)).toBeLessThan(0.5);
    const video = join(ch.workspaceRoot, edit.videoFile);
    const streams = execFileSync(
      join(ffmpegDir as string, 'ffprobe.exe'),
      ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', video],
      { encoding: 'utf8' }
    );
    expect(streams).toContain('h264');
    expect(streams).toContain('aac');
    expect(edit.subtitlesFile).toBe('exports/ceu-azul.srt');

    const thumb = await h.media.composeThumbnail(ch.id, {
      contract: 'thumbnail_request.v1',
      title: 'Céu azul?',
      subtitle: 'Explicado em 1 minuto',
      backgroundColor: '#0b3d91',
      textColor: '#ffffff',
      accentColor: '#f5b301',
      width: 1280,
      height: 720,
      conceptText: 'Pergunta curta sobre fundo azul',
      outFile: 'thumbnails/ceu-azul.png',
    });
    console.log('[farm-live] thumbnail', thumb);
    expect(thumb.contrastRatio).toBeGreaterThanOrEqual(4.5);
    expect(existsSync(join(ch.workspaceRoot, thumb.imageFile))).toBe(true);

    const outDir = process.env.AI_MANSION_FARM_LIVE_OUT;
    if (outDir) {
      mkdirSync(outDir, { recursive: true });
      copyFileSync(video, join(outDir, 'ceu-azul.mp4'));
      copyFileSync(join(ch.workspaceRoot, thumb.imageFile), join(outDir, 'ceu-azul-thumb.png'));
    }
  }, 300_000);
});
