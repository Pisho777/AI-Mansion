/**
 * ScreenCaptureManager (Windows) — AI MANSION (WS-CAP-03)
 *
 * Live capture of ONE window: the browser window owned by the agent's own process tree
 * (e.g. the Chromium a Playwright MCP server started for the agent's current turn).
 *   - authorisation: the window's process must descend from the agent turn's pid; the user's
 *     own browser, notifications and any other application are never candidates;
 *   - never the whole desktop (no "screen:" sources are ever requested);
 *   - frames go to a hidden, isolated capture page through getUserMedia with that single
 *     window's source id, are scaled to maxWidth and JPEG-encoded at a capped FPS;
 *   - frames stay in memory (ScreenFrameCache); nothing is written to disk or sent out;
 *   - stop() ends the stream and destroys the capture page at once.
 */

import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { LiveCaptureController, LiveCaptureStartResult } from './workstation-service';

export interface AgentWindow {
  hwnd: string;
  pid: number;
  processName: string;
  title: string;
}

const BROWSER_PROCESSES =
  /^(chrome|chromium|msedge|firefox|brave|headless_shell|chrome-headless-shell)(\.exe)?$/i;

/** PowerShell (read-only) listing of visible top-level windows of a process tree. */
const LIST_WINDOWS_PS = `
$ErrorActionPreference = 'Stop'
$root = [int]$args[0]
$procs = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name
$children = @{}
foreach ($p in $procs) { if (-not $children.ContainsKey([int]$p.ParentProcessId)) { $children[[int]$p.ParentProcessId] = @() }; $children[[int]$p.ParentProcessId] += $p }
$names = @{}; foreach ($p in $procs) { $names[[int]$p.ProcessId] = $p.Name }
$tree = New-Object System.Collections.Generic.HashSet[int]
$queue = New-Object System.Collections.Generic.Queue[int]
[void]$tree.Add($root); $queue.Enqueue($root)
while ($queue.Count -gt 0) { $cur = $queue.Dequeue(); if ($children.ContainsKey($cur)) { foreach ($c in $children[$cur]) { if ($tree.Add([int]$c.ProcessId)) { $queue.Enqueue([int]$c.ProcessId) } } } }
Add-Type -TypeDefinition @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class AmWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  public static List<string> List() {
    var r = new List<string>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true;
      int n = GetWindowTextLength(h); if (n == 0) return true;
      var sb = new StringBuilder(n + 1); GetWindowText(h, sb, n + 1);
      uint pid; GetWindowThreadProcessId(h, out pid);
      r.Add(h.ToInt64() + "\\t" + pid + "\\t" + sb.ToString());
      return true;
    }, IntPtr.Zero);
    return r;
  }
}
"@
$out = @()
foreach ($line in [AmWin]::List()) {
  $parts = $line.Split([char]9, 3)
  $wpid = [int]$parts[1]
  if ($tree.Contains($wpid)) { $out += [pscustomobject]@{ hwnd = $parts[0]; pid = $wpid; processName = $names[$wpid]; title = $parts[2] } }
}
ConvertTo-Json -Compress -InputObject @($out)
`;

const FOCUS_WINDOW_PS = `
$h = [IntPtr][long]$args[0]
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class AmFocus {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
}
"@
if ([AmFocus]::IsIconic($h)) { [void][AmFocus]::ShowWindow($h, 9) }
[AmFocus]::SetForegroundWindow($h)
`;

function runPowerShell(script: string, args: string[], timeoutMs = 15_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `& {${script}}`,
        ...args,
      ],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(stdout))
    );
  });
}

export async function listAgentWindows(rootPid: number): Promise<AgentWindow[]> {
  if (process.platform !== 'win32' || !Number.isInteger(rootPid) || rootPid <= 0) return [];
  try {
    const out = (await runPowerShell(LIST_WINDOWS_PS, [String(rootPid)])).trim();
    if (!out) return [];
    const parsed = JSON.parse(out) as unknown;
    const list: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
    return list.filter(
      (w): w is AgentWindow =>
        typeof w === 'object' && w !== null && typeof (w as AgentWindow).hwnd === 'string'
    );
  } catch {
    return [];
  }
}

/** Only real browser windows of the agent are candidates (no consoles, no helper windows). */
export function pickBrowserWindow(windows: AgentWindow[]): AgentWindow | null {
  return windows.find(w => BROWSER_PROCESSES.test(String(w.processName))) ?? null;
}

interface ElectronLike {
  BrowserWindow: new (opts: Record<string, unknown>) => {
    loadURL(url: string): Promise<void>;
    destroy(): void;
    isDestroyed(): boolean;
    webContents: {
      executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
      session: {
        setPermissionRequestHandler(
          h: (wc: unknown, perm: string, cb: (ok: boolean) => void) => void
        ): void;
        setPermissionCheckHandler(h: (wc: unknown, perm: string) => boolean): void;
        setDisplayMediaRequestHandler(
          h: (req: unknown, cb: (streams: { video?: DesktopSourceLike }) => void) => void
        ): void;
      };
    };
  };
  desktopCapturer: {
    getSources(opts: {
      types: Array<'window'>;
      thumbnailSize: { width: number; height: number };
      fetchWindowIcons?: boolean;
    }): Promise<DesktopSourceLike[]>;
  };
}

interface DesktopSourceLike {
  id: string;
  name: string;
}

interface ActiveCapture {
  window: InstanceType<ElectronLike['BrowserWindow']>;
  hwnd: string;
  timer: ReturnType<typeof setInterval>;
  watchdog: ReturnType<typeof setInterval>;
  busy: boolean;
  stopped: boolean;
}

const CAPTURE_PAGE_SCRIPT = (maxWidth: number, fps: number): string => `
(async () => {
  let stream;
  try {
    // The main process answers this request with the agent's window and nothing else.
    stream = await navigator.mediaDevices.getDisplayMedia({
      audio: false,
      video: { width: { max: ${maxWidth} }, frameRate: { max: ${fps} } }
    });
  } catch (e) {
    throw new Error(String((e && e.name) || 'Error') + ': ' + String((e && e.message) || e));
  }
  const video = document.createElement('video');
  video.muted = true; video.srcObject = stream; await video.play();
  const canvas = document.createElement('canvas');
  window.__amStop = () => { for (const t of stream.getTracks()) t.stop(); };
  window.__amEnded = false;
  for (const t of stream.getTracks()) t.addEventListener('ended', () => { window.__amEnded = true; });
  window.__amGrab = () => {
    if (window.__amEnded || !video.videoWidth) return window.__amEnded ? 'ended' : null;
    const scale = Math.min(1, ${maxWidth} / video.videoWidth);
    const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    canvas.getContext('2d').drawImage(video, 0, 0, w, h);
    return { w, h, data: canvas.toDataURL('image/jpeg', 0.78).slice(23) };
  };
  return true;
})()`;

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) return String(err.message);
  return typeof err === 'string' ? err : JSON.stringify(err);
}

let capturePage: string | null = null;
function capturePageUrl(): string {
  if (!capturePage) {
    const file = join(tmpdir(), 'ai-mansion-window-capture.html');
    writeFileSync(file, '<!doctype html><meta charset="utf-8"><title>capture</title>');
    capturePage = pathToFileURL(file).href;
  }
  return capturePage;
}

export class WindowsLiveCapture implements LiveCaptureController {
  private readonly active = new Map<string, ActiveCapture>();

  constructor(private readonly electron: ElectronLike) {}

  async start(
    options: Parameters<LiveCaptureController['start']>[0]
  ): Promise<LiveCaptureStartResult> {
    this.stop(options.key);
    if (process.platform !== 'win32')
      return { ok: false, reason: 'Captura de janela disponível só no Windows.' };
    const candidate = pickBrowserWindow(await listAgentWindows(options.pid));
    if (!candidate) {
      return {
        ok: false,
        reason:
          'Nenhuma janela de navegador do próprio agente está aberta (o navegador pode ser o seu Chrome pessoal ou estar em modo headless). Mostrando os screenshots do agente.',
      };
    }
    const sourceId = `window:${candidate.hwnd}:0`;
    const sources = await this.electron.desktopCapturer
      .getSources({
        types: ['window'],
        thumbnailSize: { width: 0, height: 0 },
        fetchWindowIcons: false,
      })
      .catch(() => []);
    const source = sources.find(s => s.id === sourceId);
    if (!source) {
      return { ok: false, reason: 'A janela do agente não pode ser capturada pelo Windows agora.' };
    }
    const win = new this.electron.BrowserWindow({
      show: false,
      width: 320,
      height: 200,
      webPreferences: {
        partition: 'ai-mansion-window-capture',
        backgroundThrottling: false,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    const allowed = new Set(['media', 'display-capture']);
    win.webContents.session.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.has(perm)));
    win.webContents.session.setPermissionCheckHandler((_wc, perm) => allowed.has(perm));
    // Only this page asks, and it always gets exactly the agent's window: never a screen.
    win.webContents.session.setDisplayMediaRequestHandler((_req, cb) => cb({ video: source }));
    try {
      // getUserMedia needs a secure context: about:blank and data: URLs have none, a local
      // file has. The page is empty; the capture script is injected below.
      await win.loadURL(capturePageUrl());
      await win.webContents.executeJavaScript(
        CAPTURE_PAGE_SCRIPT(options.maxWidth, options.fps),
        true
      );
    } catch (err) {
      if (!win.isDestroyed()) win.destroy();
      return {
        ok: false,
        reason: `A captura da janela falhou: ${describeError(err)}`,
      };
    }
    const cap: ActiveCapture = {
      window: win,
      hwnd: candidate.hwnd,
      busy: false,
      stopped: false,
      timer: setInterval(
        () => {
          if (cap.busy || cap.stopped || win.isDestroyed()) return;
          cap.busy = true;
          win.webContents
            .executeJavaScript('window.__amGrab && window.__amGrab()')
            .then(res => {
              if (cap.stopped) return;
              if (res === 'ended') {
                this.stop(options.key);
                options.onStop('A janela do agente foi fechada ou minimizada; a captura parou.');
                return;
              }
              if (res && typeof res === 'object') {
                const r = res as { w: number; h: number; data: string };
                options.onFrame(Buffer.from(r.data, 'base64'), r.w, r.h);
              }
            })
            .catch(() => undefined)
            .finally(() => {
              cap.busy = false;
            });
        },
        Math.max(66, Math.round(1000 / Math.max(1, options.fps)))
      ),
      // The agent's turn process can end (window closes): check ownership every 10 s.
      watchdog: setInterval(() => {
        void listAgentWindows(options.pid).then(list => {
          if (cap.stopped) return;
          if (!list.some(w => w.hwnd === candidate.hwnd)) {
            this.stop(options.key);
            options.onStop('A janela do agente não existe mais; a captura parou.');
          }
        });
      }, 10_000),
    };
    this.active.set(options.key, cap);
    return { ok: true, windowTitle: candidate.title.slice(0, 80) };
  }

  stop(key: string): void {
    const cap = this.active.get(key);
    if (!cap) return;
    cap.stopped = true;
    clearInterval(cap.timer);
    clearInterval(cap.watchdog);
    this.active.delete(key);
    if (!cap.window.isDestroyed()) {
      cap.window.webContents
        .executeJavaScript('window.__amStop && window.__amStop()')
        .catch(() => undefined);
      cap.window.destroy();
    }
  }

  async focus(key: string): Promise<boolean> {
    const cap = this.active.get(key);
    if (!cap) return false;
    try {
      const out = await runPowerShell(FOCUS_WINDOW_PS, [cap.hwnd], 8000);
      return /true/i.test(out);
    } catch {
      return false;
    }
  }

  stopAll(): void {
    for (const key of [...this.active.keys()]) this.stop(key);
  }
}
