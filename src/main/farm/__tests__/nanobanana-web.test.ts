/**
 * FARM-E7: Nano Banana through the browser, with a fake page (no Google, no Chrome).
 * Checks the stop rules (signed out, challenge, limit), the daily cap per channel, the channel
 * tool grant, and that files land in the channel workspace with their origin sidecar.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Channel } from '@shared/types';
import { createFarmHarness, type FarmHarness } from '../../channels/__tests__/farm-harness';
import { FarmMediaService } from '../media-service';
import {
  GEMINI_PAGE_SCRIPTS,
  NanoBananaWebTool,
  NeedsMasterError,
  type PageDriver,
} from '../nanobanana-web';

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

class FakeGeminiPage implements PageDriver {
  state: 'ready' | 'signed_out' | 'challenge' = 'ready';
  limit = false;
  images = 0;
  prompts: string[] = [];
  private typed = '';

  async open(): Promise<void> {
    await Promise.resolve();
  }

  async evaluate<T>(script: string): Promise<T> {
    await Promise.resolve();
    const S = GEMINI_PAGE_SCRIPTS;
    let v: unknown;
    if (script === S.state) v = this.state;
    else if (script === S.imageCount) v = this.images;
    else if (script === S.limitReached) v = this.limit;
    else if (script === S.send) {
      this.prompts.push(this.typed);
      if (!this.limit) this.images += 1;
      v = true;
    } else if (script === S.lastImageData)
      v = `data:image/png;base64,${PNG_1PX.toString('base64')}`;
    else if (script.includes("execCommand('insertText'")) {
      this.typed = JSON.parse(/insertText', false, (".*")\);/.exec(script)?.[1] ?? '""') as string;
      v = true;
    } else throw new Error(`script inesperado: ${script.slice(0, 60)}`);
    return v as T;
  }

  download(): Promise<void> {
    return Promise.reject(new Error('não usado'));
  }
}

describe('Nano Banana pelo navegador (FARM-E7)', () => {
  let h: FarmHarness;
  let ch: Channel;
  let page: FakeGeminiPage;
  let media: FarmMediaService;

  beforeEach(() => {
    h = createFarmHarness();
    ch = h.channels.saveChannel({ name: 'Canal A', settings: { niche: 'ciência' } });
    page = new FakeGeminiPage();
    media = new FarmMediaService({
      database: h.db,
      workspaces: h.workspaces,
      imageTool: () => new NanoBananaWebTool({ driver: page, pollMs: 1, timeoutMs: 2000 }),
    });
  });

  afterEach(async () => {
    await h.dispose();
  });

  const request = (n = 1) => ({
    contract: 'image_request.v1' as const,
    images: Array.from({ length: n }, (_, i) => ({
      prompt: `Céu azul sobre o mar, ilustração ${i + 1}`,
      aspectRatio: '16:9' as const,
      outFile: `assets/ceu-${i + 1}.png`,
    })),
  });

  it('1. sem a ferramenta habilitada no canal, nada é aberto', async () => {
    await expect(media.generateImages(ch.id, request())).rejects.toThrow(/não está habilitada/);
    expect(page.prompts).toHaveLength(0);
  });

  it('2. gera, salva no workspace do canal e registra a origem', async () => {
    h.channels.setToolGrant(ch.id, 'farm.image.nanobanana.web', true);
    const pkg = await media.generateImages(ch.id, request(2));
    expect(pkg.images.map(i => i.file)).toEqual(['assets/ceu-1.png', 'assets/ceu-2.png']);
    const file = join(ch.workspaceRoot, 'assets', 'ceu-1.png');
    expect(readFileSync(file).equals(PNG_1PX)).toBe(true);
    const source = JSON.parse(readFileSync(`${file}.source.json`, 'utf8')) as {
      prompt: string;
      source: string;
    };
    expect(source.prompt).toBe('Céu azul sobre o mar, ilustração 1');
    expect(source.source).toMatch(/Nano Banana/);
    expect(page.prompts[0]).toMatch(/sem pessoas reais/);
    expect(
      h.db.listAuditLogs(50).filter(a => a.action === 'image_generated' && a.channelId === ch.id)
    ).toHaveLength(2);
  });

  it('3. sem login ou com CAPTCHA a farm para e chama o Master, sem enviar prompt', async () => {
    h.channels.setToolGrant(ch.id, 'farm.image.nanobanana.web', true);
    page.state = 'signed_out';
    await expect(media.generateImages(ch.id, request())).rejects.toBeInstanceOf(NeedsMasterError);
    page.state = 'challenge';
    await expect(media.generateImages(ch.id, request())).rejects.toThrow(/CAPTCHA/);
    expect(page.prompts).toHaveLength(0);
    expect(existsSync(join(ch.workspaceRoot, 'assets', 'ceu-1.png'))).toBe(false);
  });

  it('4. limite da conta no Google interrompe sem insistir', async () => {
    h.channels.setToolGrant(ch.id, 'farm.image.nanobanana.web', true);
    page.limit = true;
    await expect(media.generateImages(ch.id, request(3))).rejects.toThrow(/Limite de geração/);
    expect(page.prompts).toHaveLength(1);
  });

  it('5. limite diário por canal configurável na permissão', async () => {
    h.channels.setToolGrant(ch.id, 'farm.image.nanobanana.web', true, { maxImagesPerDay: 2 });
    await media.generateImages(ch.id, request(2));
    await expect(media.generateImages(ch.id, request(1))).rejects.toThrow(/Limite diário/);
    expect(page.prompts).toHaveLength(2);
  });
});
