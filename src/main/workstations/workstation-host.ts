/**
 * Workstation host — AI MANSION (WS-SYS-01)
 * Builds the workstation services from the app's real sources and wires them together:
 *   adapter signals (registry) -> WorkstationService -> bridge (transient events + routes)
 *   office presence (runtime)  -> station status
 *   WallpaperService           -> settings (IPC) and Godot (routes)
 */

import { promises as fsp, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import type {
  BridgeEventType,
  OfficeAgentPresenceView,
  WorkstationPreferences,
  WorkstationSettingsView,
} from '@shared/types';
import type { AdapterRegistry } from '../adapters';
import { WallpaperService, type WallpaperImageConverter } from './wallpaper-service';
import { WorkstationService, type LiveCaptureController } from './workstation-service';
import { createWorkstationRoutes, type WorkstationRouteContext } from './workstation-routes';

interface NativeImageLike {
  isEmpty(): boolean;
  getSize(): { width: number; height: number };
  resize(opts: { width: number; quality?: 'good' | 'better' | 'best' }): NativeImageLike;
  toJPEG(quality: number): Buffer;
}

/** Decodes what nativeImage cannot (GIF, about half of the Wallpaper Engine previews). */
export type FallbackImageDecoder = WallpaperImageConverter;

export function nativeImageConverter(
  nativeImage: {
    createFromPath(path: string): NativeImageLike;
  },
  fallback?: FallbackImageDecoder
): WallpaperImageConverter {
  return {
    async toJpeg(path, maxWidth) {
      try {
        let img = nativeImage.createFromPath(path);
        if (img.isEmpty()) return fallback ? await fallback.toJpeg(path, maxWidth) : null;
        if (img.getSize().width > maxWidth) img = img.resize({ width: maxWidth, quality: 'good' });
        const size = img.getSize();
        return { bytes: img.toJPEG(82), width: size.width, height: size.height };
      } catch {
        return null;
      }
    },
  };
}

interface DecoderWindowLike {
  isDestroyed(): boolean;
  destroy(): void;
  loadURL(url: string): Promise<void>;
  webContents: { executeJavaScript(code: string): Promise<unknown> };
}

/**
 * First frame of a GIF (or any image Chromium reads) as a small JPEG, decoded in a hidden,
 * sandboxed window with no network or Node access. The window closes after 30 s idle.
 */
export function browserImageDecoder(BrowserWindow: {
  new (opts: Record<string, unknown>): DecoderWindowLike;
}): FallbackImageDecoder {
  let win: DecoderWindowLike | null = null;
  let ready: Promise<void> | null = null;
  let idle: ReturnType<typeof setTimeout> | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const close = (): void => {
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
    ready = null;
  };
  const ensure = (): Promise<void> => {
    if (win && !win.isDestroyed() && ready) return ready;
    win = new BrowserWindow({
      show: false,
      width: 64,
      height: 64,
      webPreferences: {
        partition: 'ai-mansion-image-decoder',
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    // ImageDecoder (WebCodecs) needs a secure context: a local file page, not about:blank.
    const page = join(tmpdir(), 'ai-mansion-image-decoder.html');
    writeFileSync(page, '<!doctype html><meta charset="utf-8"><title>decoder</title>');
    ready = win.loadURL(pathToFileURL(page).href);
    return ready;
  };
  const decode = async (path: string, maxWidth: number) => {
    const bytes = await fsp.readFile(path);
    if (bytes.length === 0 || bytes.length > 24 * 1024 * 1024) return null;
    await ensure();
    const w = win;
    if (!w) return null;
    // Animated previews often open on a black frame (fade-in): take a frame from the middle,
    // then other points of the animation, and keep the first one that is not near black.
    const code = `(async () => {
      const max = ${Math.max(16, Math.floor(maxWidth))};
      const data = Uint8Array.from(atob('${bytes.toString('base64')}'), ch => ch.charCodeAt(0));
      const draw = (src, w, h) => {
        const scale = Math.min(1, max / w);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * scale));
        c.height = Math.max(1, Math.round(h * scale));
        const g = c.getContext('2d');
        g.fillStyle = '#000';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(src, 0, 0, c.width, c.height);
        const px = g.getImageData(0, 0, c.width, c.height).data;
        let sum = 0, n = 0;
        for (let k = 0; k < px.length; k += 4 * 16) { sum += px[k] + px[k + 1] + px[k + 2]; n += 3; }
        return { c, light: n ? sum / n : 0 };
      };
      let best = null;
      if (typeof ImageDecoder !== 'undefined') {
        try {
          const dec = new ImageDecoder({ data, type: 'image/gif' });
          await dec.tracks.ready;
          const count = Math.max(1, dec.tracks.selectedTrack ? dec.tracks.selectedTrack.frameCount : 1);
          const picks = [...new Set([0.5, 0.25, 0.75, 0.9, 0].map(f => Math.min(count - 1, Math.floor(count * f))))];
          for (const index of picks) {
            const { image } = await dec.decode({ frameIndex: index });
            const r = draw(image, image.displayWidth, image.displayHeight);
            image.close();
            if (!best || r.light > best.light) best = r;
            if (r.light > 12) break;
          }
          dec.close();
        } catch (e) { best = null; }
      }
      if (!best) {
        const img = new Image();
        img.src = URL.createObjectURL(new Blob([data], { type: 'image/gif' }));
        await img.decode();
        best = draw(img, img.naturalWidth, img.naturalHeight);
      }
      return [best.c.toDataURL('image/jpeg', 0.82), best.c.width, best.c.height];
    })()`;
    const out = await w.webContents.executeJavaScript(code);
    if (!Array.isArray(out) || typeof out[0] !== 'string') return null;
    const b64 = out[0].slice(out[0].indexOf(',') + 1);
    return { bytes: Buffer.from(b64, 'base64'), width: Number(out[1]), height: Number(out[2]) };
  };
  return {
    toJpeg(path, maxWidth) {
      if (idle) clearTimeout(idle);
      const run = queue.then(() => decode(path, maxWidth)).catch(() => null);
      queue = run;
      void run.finally(() => {
        if (idle) clearTimeout(idle);
        idle = setTimeout(close, 30_000);
        idle.unref();
      });
      return run;
    },
  };
}

export interface WorkstationHostOptions {
  userDataDir: string;
  registry: AdapterRegistry;
  getRoster: () => OfficeAgentPresenceView[];
  resolveSessionCharacter?: (sessionId: string) => string | null;
  getWorkingDirectory?: (profileId: string) => string | null;
  broadcast: (input: {
    eventType: BridgeEventType;
    payload: Record<string, unknown>;
    agentId?: string | null;
    characterId?: string | null;
    sessionId?: string | null;
  }) => void;
  converter?: WallpaperImageConverter;
  capture?: LiveCaptureController;
}

export interface WorkstationHost {
  service: WorkstationService;
  wallpapers: WallpaperService;
  routes: (ctx: WorkstationRouteContext) => Promise<boolean>;
  getSettings(): WorkstationSettingsView;
  updatePreferences(patch: Partial<WorkstationPreferences>): Promise<WorkstationSettingsView>;
  syncWallpaperEngine(): Promise<WorkstationSettingsView>;
  refreshLocalFolder(): Promise<WorkstationSettingsView>;
  redistribute(): WorkstationSettingsView;
  restoreDefaults(): WorkstationSettingsView;
  stopAllCapture(): void;
  onRosterUpdated(): void;
  dispose(): void;
}

export function createWorkstationHost(options: WorkstationHostOptions): WorkstationHost {
  let service: WorkstationService | null = null;
  const wallpapers = new WallpaperService({
    rootDir: join(options.userDataDir, 'workstations'),
    converter: options.converter,
    onAssignmentsChanged: () => service?.publishWallpapers(),
  });
  service = new WorkstationService({
    getRoster: options.getRoster,
    getProviderKind: id => options.registry.getProviderKind(id),
    setHold: (adapterId, sessionId, hold, reason) =>
      options.registry.setWorkstationHold(adapterId, sessionId, hold, reason),
    resolveSessionCharacter: options.resolveSessionCharacter,
    getWorkingDirectory: options.getWorkingDirectory,
    publish: (eventType, payload, meta) =>
      options.broadcast({
        eventType,
        payload,
        agentId: meta?.agentId ?? null,
        characterId: meta?.characterId ?? null,
        sessionId: meta?.sessionId ?? null,
      }),
    wallpapers,
    capture: options.capture,
  });
  const svc = service;
  const unsubscribe = options.registry.onWorkstationSignal(signal => svc.ingestSignal(signal));

  const changedWallpapers = (): WorkstationSettingsView => {
    svc.publishWallpapers();
    return wallpapers.getSettingsView();
  };

  // Local folder is AI MANSION's own; Wallpaper Engine while sync is on (default, Pisho
  // 2026-12-20; only previews are read, locally, and the switch turns it off).
  void wallpapers.refreshLocalFolder().catch(() => undefined);
  if (wallpapers.getPreferences().wallpaperEngineSync) {
    void wallpapers.syncWallpaperEngine().then(() => svc.publishWallpapers());
  }

  return {
    service: svc,
    wallpapers,
    routes: createWorkstationRoutes(svc, wallpapers),
    getSettings: () => wallpapers.getSettingsView(),
    async updatePreferences(patch) {
      const before = wallpapers.getPreferences();
      const next = wallpapers.updatePreferences(patch);
      svc.frames.setTtl(next.frameTtlMinutes * 60_000);
      if (!before.wallpaperEngineSync && next.wallpaperEngineSync) {
        await wallpapers.syncWallpaperEngine();
      }
      return changedWallpapers();
    },
    async syncWallpaperEngine() {
      await wallpapers.syncWallpaperEngine();
      return changedWallpapers();
    },
    async refreshLocalFolder() {
      await wallpapers.refreshLocalFolder();
      return changedWallpapers();
    },
    redistribute() {
      wallpapers.redistribute();
      return changedWallpapers();
    },
    restoreDefaults() {
      wallpapers.restoreDefaults();
      return changedWallpapers();
    },
    stopAllCapture: () => svc.stopAllCapture(),
    onRosterUpdated: () => svc.onRosterUpdated(),
    dispose() {
      unsubscribe();
      svc.shutdown();
    },
  };
}
