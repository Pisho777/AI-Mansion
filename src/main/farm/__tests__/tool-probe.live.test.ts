/**
 * Live checks of the farm tools on this machine (FARM-E0). Run only with
 * AI_MANSION_LIVE_FARM_TOOLS=1. AI_MANSION_FFMPEG_DIR points at the ffmpeg folder and
 * AI_MANSION_ARTCRAFT_DIR at the ArtCraft "Instalados" folder.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { probeFarmTools } from '../../farm-tools/tool-probe';

const live = process.env.AI_MANSION_LIVE_FARM_TOOLS === '1';
const artcraftDir = process.env.AI_MANSION_ARTCRAFT_DIR;
const ffmpegDir = process.env.AI_MANSION_FFMPEG_DIR;

describe.skipIf(!live)('Sonda real das ferramentas da farm', () => {
  it('detecta as ferramentas locais instaladas', async () => {
    const results = await probeFarmTools();
    for (const r of results) {
      console.log(
        `[farm-probe] ${r.toolId}: ${r.state}${r.version ? ` ${r.version}` : ''} — ${r.detail}`
      );
    }
    expect(results.find(r => r.toolId === 'farm.ffmpeg')?.state).toBe('available');
    if (artcraftDir) {
      expect(results.find(r => r.toolId === 'farm.edit.filmcraft')?.state).toBe('available');
    }
  }, 60_000);

  it.skipIf(!artcraftDir || !ffmpegDir || process.platform !== 'win32')(
    'narração SAPI + imagem Pillow + edição FilmCraft geram um MP4 real',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'farm-live-'));
      try {
        const wav = join(dir, 'narracao.wav');
        const png = join(dir, 'cena.png');
        const mp4 = join(dir, 'video.mp4');
        execFileSync(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            'Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ' +
              `$s.SetOutputToWaveFile('${wav}'); $s.Speak('Teste da fazenda de vídeos.'); $s.Dispose()`,
          ],
          { timeout: 30_000 }
        );
        execFileSync(
          'python',
          [
            '-I',
            '-c',
            'import sys\nfrom PIL import Image\nImage.new("RGB",(1280,720),(20,30,60)).save(sys.argv[1])',
            png,
          ],
          { timeout: 30_000 }
        );
        const script = join(dir, 'edit.jsonl');
        const steps = [
          { id: 'file.newProject', params: { name: 'farm-live' } },
          { id: 'file.newSequence', params: { name: 'seq', width: 1280, height: 720, fps: 30 } },
          { id: 'file.import', params: { paths: [png, wav] } },
          // Item ids are sequential inside a new project: 8 = image, 9 = narration.
          {
            id: 'timeline.place',
            params: { item: 8, track: 'V1', seconds: 0, insert: false, duration: { seconds: 2 } },
          },
          { id: 'timeline.place', params: { item: 9, track: 'A1', seconds: 0, insert: false } },
          { id: 'file.exportMedia', params: { path: mp4, format: 'h264', loudnessLufs: -14 } },
        ];
        writeFileSync(script, steps.map(s => JSON.stringify(s)).join('\n'));
        execFileSync(
          join(artcraftDir as string, 'FilmCraft', 'filmcraft-cli.exe'),
          ['run', script],
          {
            timeout: 120_000,
          }
        );
        expect(existsSync(mp4)).toBe(true);
        const probe = execFileSync(
          join(ffmpegDir as string, 'ffprobe.exe'),
          ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', mp4],
          { encoding: 'utf8' }
        );
        console.log(`[farm-live] ${mp4}: ${probe.trim().replace(/\s+/g, ' ')}`);
        expect(probe).toContain('h264');
        expect(probe).toContain('aac');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    180_000
  );
});
