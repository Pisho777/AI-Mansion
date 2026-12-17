/**
 * PageDriver over the Chrome DevTools Protocol, for the Nano Banana web tool (FARM-E7).
 *
 * Uses the Chrome already installed on the machine with a DEDICATED profile folder owned by AI
 * MANSION (never the Master's everyday profile). The Master signs in to Google himself with
 * openLoginWindow(), which starts that profile as a normal Chrome window without any debugging
 * port. Automation later reuses the session through a local, random debugging port. No new
 * dependency: Node's built-in WebSocket and fetch. Nothing here hides automation or bypasses any
 * check: on a challenge the tool stops (NeedsMasterError in nanobanana-web.ts).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { GEMINI_APP_URL, type PageDriver } from './nanobanana-web';

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

export function findChrome(): string | undefined {
  return CHROME_CANDIDATES.find(p => existsSync(p));
}

interface CdpTarget {
  id: string;
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

export class ChromeCdpDriver implements PageDriver {
  private proc: ChildProcess | null = null;
  private ws: WebSocket | null = null;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  private readonly eventWaiters = new Set<{ method: string; resolve: () => void }>();

  constructor(
    private readonly options: { profileDir: string; chromePath?: string; visible?: boolean }
  ) {}

  private chrome(): string {
    const exe = this.options.chromePath ?? findChrome();
    if (!exe) throw new Error('Chrome ou Edge não encontrado nesta máquina.');
    return exe;
  }

  private profileInUse(): boolean {
    return existsSync(join(this.options.profileDir, 'lockfile'));
  }

  /** Normal Chrome window on the dedicated profile, for the Master to sign in. */
  openLoginWindow(): Promise<void> {
    mkdirSync(this.options.profileDir, { recursive: true });
    const proc = spawn(
      this.chrome(),
      [
        `--user-data-dir=${this.options.profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        GEMINI_APP_URL,
      ],
      { stdio: 'ignore', windowsHide: false }
    );
    return new Promise(resolve => proc.once('exit', () => resolve()));
  }

  private async start(): Promise<void> {
    if (this.ws) return;
    if (this.profileInUse()) {
      throw new Error(
        'O perfil do Nano Banana está aberto em outra janela; feche-a e tente de novo.'
      );
    }
    mkdirSync(this.options.profileDir, { recursive: true });
    const portFile = join(this.options.profileDir, 'DevToolsActivePort');
    rmSync(portFile, { force: true });
    this.proc = spawn(
      this.chrome(),
      [
        `--user-data-dir=${this.options.profileDir}`,
        '--remote-debugging-address=127.0.0.1',
        '--remote-debugging-port=0',
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=1280,900',
        ...(this.options.visible === false ? ['--start-minimized'] : []),
        'about:blank',
      ],
      { stdio: 'ignore', windowsHide: false }
    );
    const deadline = Date.now() + 20_000;
    while (!existsSync(portFile)) {
      if (Date.now() > deadline) throw new Error('Chrome não abriu a porta de depuração local.');
      await new Promise(r => setTimeout(r, 200));
    }
    const port = Number(readFileSync(portFile, 'utf8').split(/\r?\n/)[0]);
    let page: CdpTarget | undefined;
    while (!page) {
      const list = (await (
        await fetch(`http://127.0.0.1:${port}/json/list`)
      ).json()) as CdpTarget[];
      page = list.find(t => t.type === 'page');
      if (!page) {
        if (Date.now() > deadline) throw new Error('Nenhuma aba encontrada no Chrome.');
        await new Promise(r => setTimeout(r, 200));
      }
    }
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', () => reject(new Error('Falha ao conectar no Chrome')), {
        once: true,
      });
    });
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(String(ev.data)) as {
        id?: number;
        method?: string;
        result?: unknown;
        error?: { message: string };
      };
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      } else if (msg.method) {
        for (const w of [...this.eventWaiters]) {
          if (w.method === msg.method) {
            this.eventWaiters.delete(w);
            w.resolve();
          }
        }
      }
    });
    this.ws = ws;
    await this.send('Page.enable');
  }

  private send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const ws = this.ws;
    if (!ws) return Promise.reject(new Error('Chrome não iniciado'));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: v => resolve(v as T), reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async open(url: string, signal?: AbortSignal): Promise<void> {
    await this.start();
    if (signal?.aborted) throw new Error('Geração de imagem cancelada');
    const loaded = new Promise<void>(resolve =>
      this.eventWaiters.add({ method: 'Page.loadEventFired', resolve })
    );
    await this.send('Page.navigate', { url });
    await Promise.race([loaded, new Promise(r => setTimeout(r, 30_000))]);
    // The Gemini app renders after the load event.
    await new Promise(r => setTimeout(r, 2500));
  }

  async evaluate<T>(script: string): Promise<T> {
    await this.start();
    const r = await this.send<{
      result: { value?: unknown };
      exceptionDetails?: { text: string };
    }>('Runtime.evaluate', { expression: script, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`Erro na página: ${r.exceptionDetails.text}`);
    return r.result.value as T;
  }

  async download(url: string, outPath: string): Promise<void> {
    const dataUrl = await this.evaluate<string>(`(async () => {
      const r = await fetch(${JSON.stringify(url)}, { credentials: 'include' });
      const b = await r.blob();
      return await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(''); fr.readAsDataURL(b); });
    })()`);
    const m = /^data:[^;]+;base64,(.+)$/.exec(dataUrl);
    if (!m) throw new Error('Não foi possível baixar a imagem gerada.');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(outPath, Buffer.from(m[1] ?? '', 'base64'));
  }

  async close(): Promise<void> {
    try {
      if (this.ws) await this.send('Browser.close').catch(() => undefined);
    } finally {
      this.ws?.close();
      this.ws = null;
      const proc = this.proc;
      this.proc = null;
      if (proc && proc.exitCode === null) {
        const exited = new Promise<void>(r => proc.once('exit', () => r()));
        const forced = setTimeout(() => proc.kill(), 5000);
        await exited;
        clearTimeout(forced);
      }
      for (const p of this.pending.values()) p.reject(new Error('Chrome fechado'));
      this.pending.clear();
    }
  }
}
