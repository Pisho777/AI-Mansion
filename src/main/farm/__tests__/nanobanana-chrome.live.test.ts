/**
 * Live check of the Chrome driver (FARM-E7). Runs only with AI_MANSION_LIVE_NANOBANANA=1.
 * AI_MANSION_NANOBANANA_PROFILE points at the dedicated profile; without it a fresh, signed-out
 * profile is used and the expected answer is "signed_out" (the tool must stop, never log in).
 * With a profile where the Master signed in, AI_MANSION_NANOBANANA_GENERATE=1 also generates one
 * image into the scratch folder.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ChromeCdpDriver, findChrome } from '../chrome-cdp-driver';
import { NanoBananaWebTool } from '../nanobanana-web';

const live = process.env.AI_MANSION_LIVE_NANOBANANA === '1' && Boolean(findChrome());

describe.skipIf(!live)('Nano Banana — Chrome real', () => {
  it('abre o Gemini no perfil dedicado e informa o estado sem digitar credenciais', async () => {
    const fresh = !process.env.AI_MANSION_NANOBANANA_PROFILE;
    const profileDir =
      process.env.AI_MANSION_NANOBANANA_PROFILE ?? mkdtempSync(join(tmpdir(), 'farm-nb-'));
    const driver = new ChromeCdpDriver({ profileDir });
    try {
      const tool = new NanoBananaWebTool({ driver });
      const state = await tool.status();
      console.log('[nanobanana-live] estado', state);
      if (fresh) expect(state).toBe('signed_out');
      if (state === 'ready' && process.env.AI_MANSION_NANOBANANA_GENERATE === '1') {
        const out = join(mkdtempSync(join(tmpdir(), 'farm-nb-out-')), 'teste.png');
        const img = await tool.generate(
          {
            prompt: 'Um céu azul limpo sobre o mar, estilo ilustração plana',
            aspectRatio: '16:9',
            outFile: 'assets/x.png',
          },
          out
        );
        console.log('[nanobanana-live] imagem', img);
        expect(img.bytes).toBeGreaterThan(1000);
      }
    } finally {
      await driver.close();
      if (fresh)
        rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    }
  }, 120_000);
});
