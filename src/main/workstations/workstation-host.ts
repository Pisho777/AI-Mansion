/**
 * Workstation host — AI MANSION (WS-SYS-01)
 * Builds the workstation services from the app's real sources and wires them together:
 *   adapter signals (registry) -> WorkstationService -> bridge (transient events + routes)
 *   office presence (runtime)  -> station status
 *   WallpaperService           -> settings (IPC) and Godot (routes)
 */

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

export function nativeImageConverter(nativeImage: {
  createFromPath(path: string): NativeImageLike;
}): WallpaperImageConverter {
  return {
    toJpeg(path, maxWidth) {
      try {
        let img = nativeImage.createFromPath(path);
        if (img.isEmpty()) return Promise.resolve(null);
        if (img.getSize().width > maxWidth) img = img.resize({ width: maxWidth, quality: 'good' });
        const size = img.getSize();
        return Promise.resolve({ bytes: img.toJPEG(82), width: size.width, height: size.height });
      } catch {
        return Promise.resolve(null);
      }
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

  // Local folder is AI MANSION's own; Wallpaper Engine only if the user already consented.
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
