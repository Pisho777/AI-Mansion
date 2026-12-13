/**
 * Nano Banana through the Gemini web app (FARM-E7), authorized by the Master on 2026-12-13.
 *
 * The page is driven in a dedicated browser profile of AI MANSION where the Master signs in
 * himself. Rules: the tool never types credentials; on a sign-in page, verification or CAPTCHA it
 * stops and asks for the Master; it respects a daily limit per channel; every image is saved in
 * the channel workspace with a sidecar describing prompt, date and origin.
 *
 * The logic talks to a small PageDriver so it can be tested without Electron; the Electron
 * implementation lives in nanobanana-electron-driver.ts. The web UI can change without notice:
 * every step checks what it expects and fails explicitly instead of guessing.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import type { ImageRequest } from '@shared/schemas';
import { ValidationError } from '@shared/utils';

export const GEMINI_APP_URL = 'https://gemini.google.com/app';

export interface PageDriver {
  open(url: string, signal?: AbortSignal): Promise<void>;
  evaluate<T>(script: string): Promise<T>;
  /** Save a URL the page can see (with the profile's cookies) to a file */
  download(url: string, outPath: string, signal?: AbortSignal): Promise<void>;
}

export class NeedsMasterError extends Error {
  constructor(
    readonly reason: 'signed_out' | 'challenge' | 'limit' | 'ui_changed',
    detail: string
  ) {
    super(detail);
    this.name = 'NeedsMasterError';
  }
}

/** Page state as seen from the DOM. Kept as data so a UI change is a one-place fix. */
export const GEMINI_PAGE_SCRIPTS = {
  state: `(() => {
    const t = (document.body && document.body.innerText || '').toLowerCase();
    if (location.hostname.startsWith('accounts.google.')) return 'signed_out';
    if (document.querySelector('iframe[src*="recaptcha"], iframe[title*="captcha" i]') || /unusual traffic|tráfego incomum|não sou um robô|i'm not a robot/.test(t)) return 'challenge';
    // Signed-out Gemini also shows a prompt box, so the sign-in link is checked first.
    if (document.querySelector('a[href*="accounts.google.com/ServiceLogin"], a[href*="accounts.google.com/v3/signin"], a[href*="accounts.google.com/signin"]')) return 'signed_out';
    const input = document.querySelector('rich-textarea [contenteditable="true"], div[contenteditable="true"][role="textbox"]');
    return input ? 'ready' : 'unknown';
  })()`,
  imageCount: `document.querySelectorAll('model-response img, message-content img, .response-container img').length`,
  limitReached: `(() => {
    const t = (document.body && document.body.innerText || '').toLowerCase();
    return /limite de (geração|criação) de imagens|image generation limit|you've reached your limit|você atingiu o limite/.test(t);
  })()`,
  insertPrompt: (prompt: string) => `(() => {
    const input = document.querySelector('rich-textarea [contenteditable="true"], div[contenteditable="true"][role="textbox"]');
    if (!input) return false;
    input.focus();
    document.execCommand('selectAll', false);
    document.execCommand('insertText', false, ${JSON.stringify(prompt)});
    return (input.innerText || '').trim().length > 0;
  })()`,
  send: `(() => {
    const btn = document.querySelector('button[aria-label*="Send" i], button[aria-label*="Enviar" i], button.send-button');
    if (!btn || btn.disabled) return false;
    btn.click();
    return true;
  })()`,
  lastImageSrc: `(() => {
    const imgs = document.querySelectorAll('model-response img, message-content img, .response-container img');
    const img = imgs[imgs.length - 1];
    return img ? (img.currentSrc || img.src || '') : '';
  })()`,
  /** Read the image as a data URL from inside the page (works for blob: and same-site URLs) */
  lastImageData: `(async () => {
    const imgs = document.querySelectorAll('model-response img, message-content img, .response-container img');
    const img = imgs[imgs.length - 1];
    if (!img) return '';
    try {
      const r = await fetch(img.currentSrc || img.src, { credentials: 'include' });
      const b = await r.blob();
      return await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(''); fr.readAsDataURL(b); });
    } catch { return ''; }
  })()`,
} as const;

export interface GeneratedImage {
  outPath: string;
  bytes: number;
  sha256: string;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  prompt: string;
  generatedAt: number;
}

function sniffMime(buf: Buffer): GeneratedImage['mime'] | null {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (
    buf.length > 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new Error('Geração de imagem cancelada'));
      },
      { once: true }
    );
  });

export interface NanoBananaOptions {
  driver: PageDriver;
  /** Max wait for one image */
  timeoutMs?: number;
  pollMs?: number;
}

export class NanoBananaWebTool {
  private readonly driver: PageDriver;
  private readonly timeoutMs: number;
  private readonly pollMs: number;

  constructor(options: NanoBananaOptions) {
    this.driver = options.driver;
    this.timeoutMs = options.timeoutMs ?? 180_000;
    this.pollMs = options.pollMs ?? 1500;
  }

  /** Is the profile signed in and the page usable? */
  async status(signal?: AbortSignal): Promise<'ready' | 'signed_out' | 'challenge' | 'unknown'> {
    await this.driver.open(GEMINI_APP_URL, signal);
    return this.driver.evaluate(GEMINI_PAGE_SCRIPTS.state);
  }

  private async assertReady(): Promise<void> {
    const state = await this.driver.evaluate<string>(GEMINI_PAGE_SCRIPTS.state);
    if (state === 'signed_out') {
      throw new NeedsMasterError(
        'signed_out',
        'O perfil do Nano Banana não está conectado: o Master precisa entrar na conta Google.'
      );
    }
    if (state === 'challenge') {
      throw new NeedsMasterError(
        'challenge',
        'O Google pediu verificação (CAPTCHA). A farm parou e aguarda o Master.'
      );
    }
    if (state !== 'ready') {
      throw new NeedsMasterError(
        'ui_changed',
        'Campo de texto do Gemini não encontrado; a interface pode ter mudado.'
      );
    }
  }

  async generate(
    request: ImageRequest['images'][number],
    outPath: string,
    signal?: AbortSignal
  ): Promise<GeneratedImage> {
    await this.driver.open(GEMINI_APP_URL, signal);
    await this.assertReady();
    const before = await this.driver.evaluate<number>(GEMINI_PAGE_SCRIPTS.imageCount);
    const prompt = `Gere uma imagem (proporção ${request.aspectRatio}), sem texto escrito, sem logotipos e sem pessoas reais: ${request.prompt}`;
    if (!(await this.driver.evaluate<boolean>(GEMINI_PAGE_SCRIPTS.insertPrompt(prompt)))) {
      throw new NeedsMasterError('ui_changed', 'Não foi possível escrever o prompt no Gemini.');
    }
    if (!(await this.driver.evaluate<boolean>(GEMINI_PAGE_SCRIPTS.send))) {
      throw new NeedsMasterError('ui_changed', 'Botão de envio do Gemini não encontrado.');
    }

    const deadline = Date.now() + this.timeoutMs;
    for (;;) {
      await sleep(this.pollMs, signal);
      if (await this.driver.evaluate<boolean>(GEMINI_PAGE_SCRIPTS.limitReached)) {
        throw new NeedsMasterError('limit', 'Limite de geração de imagens da conta atingido.');
      }
      const state = await this.driver.evaluate<string>(GEMINI_PAGE_SCRIPTS.state);
      if (state === 'challenge' || state === 'signed_out') await this.assertReady();
      const count = await this.driver.evaluate<number>(GEMINI_PAGE_SCRIPTS.imageCount);
      if (count > before) break;
      if (Date.now() > deadline) {
        throw new Error('O Gemini não devolveu imagem dentro do tempo limite.');
      }
    }
    // Give the response a moment to finish loading the full image.
    await sleep(this.pollMs, signal);

    const dataUrl = await this.driver.evaluate<string>(GEMINI_PAGE_SCRIPTS.lastImageData);
    const match = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(dataUrl);
    if (match) {
      writeFileSync(outPath, Buffer.from(match[2] ?? '', 'base64'));
    } else {
      const src = await this.driver.evaluate<string>(GEMINI_PAGE_SCRIPTS.lastImageSrc);
      if (!/^https:\/\//.test(src)) {
        throw new NeedsMasterError('ui_changed', 'Imagem gerada sem endereço legível.');
      }
      await this.driver.download(src, outPath, signal);
    }
    const buf = readFileSync(outPath);
    const mime = sniffMime(buf);
    if (!mime) throw new ValidationError('O arquivo baixado não é uma imagem PNG, JPEG ou WebP.');
    return {
      outPath,
      bytes: buf.length,
      sha256: createHash('sha256').update(buf).digest('hex'),
      mime,
      prompt: request.prompt,
      generatedAt: Date.now(),
    };
  }
}
