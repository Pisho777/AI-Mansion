/**
 * WallpaperManager — AI MANSION (WS-WALL-01/02/03)
 *
 * Owns the monitor wallpaper catalog and its distribution over the stations:
 *   - built-in "Mansion Noir" specs (always available, drawn by Godot);
 *   - images the user drops in the local folder (<userData>/workstations/wallpapers);
 *   - previews of installed Wallpaper Engine projects, only while the user keeps
 *     "Sincronizar com Wallpaper Engine" on (off by default).
 * Image wallpapers are converted once to a small JPEG in a private cache folder and served to
 * Godot by the bridge. Assignments are persisted and stay stable until the user asks for a new
 * draw; a missing or invalid wallpaper falls back to another one without touching the rest.
 */

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  promises as fsp,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { extname, join } from 'node:path';
import type {
  WallpaperEngineStatus,
  WallpaperEntry,
  WorkstationPreferences,
  WorkstationSettingsView,
} from '@shared/types';
import { BUILTIN_WALLPAPERS, DEFAULT_WALLPAPER_ID } from '@shared/constants/workstation-wallpapers';
import { scanWallpaperEngine, sniffImageType, type ScanOptions } from './wallpaper-engine-scanner';

export const DEFAULT_WORKSTATION_PREFERENCES: WorkstationPreferences = {
  // On by default since 2026-12-20 (Pisho): the screens show the user's own wallpapers. Only
  // project.json and the preview image are read, locally; the switch turns it off and forgets them.
  wallpaperEngineSync: true,
  customWallpapers: true,
  liveCaptureFps: 8,
  liveCaptureMaxWidth: 1280,
  frameTtlMinutes: 10,
};

/** Converts an image file to a small JPEG (Electron nativeImage in the app, fakes in tests). */
export interface WallpaperImageConverter {
  toJpeg(
    path: string,
    maxWidth: number
  ): Promise<{ bytes: Buffer; width: number; height: number } | null>;
}

interface PersistedState {
  /** 2: Wallpaper Engine sync on by default; a v1 "false" was the old default, not a choice. */
  version: 2;
  preferences: WorkstationPreferences;
  assignments: Record<string, string>;
  wallpaperEngine: Pick<
    WallpaperEngineStatus,
    'lastSyncAt' | 'found' | 'skipped' | 'installed' | 'installPath' | 'libraryPaths' | 'lastError'
  >;
  imageEntries: WallpaperEntry[];
  /** The user chose "Restaurar wallpapers padrão": keep the built-in set until a new draw. */
  builtinChosen?: boolean;
}

export interface WallpaperServiceOptions {
  rootDir: string;
  converter?: WallpaperImageConverter;
  scanOptions?: ScanOptions;
  random?: () => number;
  now?: () => number;
  onAssignmentsChanged?: (assignments: Record<string, string>) => void;
}

const LOCAL_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.bmp', '.gif']);
const CACHE_MAX_WIDTH = 768;

export class WallpaperService {
  private readonly rootDir: string;
  private readonly cacheDir: string;
  readonly localFolder: string;
  private readonly statePath: string;
  private readonly converter?: WallpaperImageConverter;
  private readonly scanOptions?: ScanOptions;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly onAssignmentsChanged?: (assignments: Record<string, string>) => void;
  private state: PersistedState;
  private syncing: Promise<WallpaperEngineStatus> | null = null;

  constructor(options: WallpaperServiceOptions) {
    this.rootDir = options.rootDir;
    this.cacheDir = join(this.rootDir, 'wallpaper-cache');
    this.localFolder = join(this.rootDir, 'wallpapers');
    this.statePath = join(this.rootDir, 'workstations.json');
    this.converter = options.converter;
    this.scanOptions = options.scanOptions;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
    this.onAssignmentsChanged = options.onAssignmentsChanged;
    mkdirSync(this.cacheDir, { recursive: true });
    mkdirSync(this.localFolder, { recursive: true });
    this.state = this.load();
  }

  // ---------------------------------------------------------------- preferences & status

  getPreferences(): WorkstationPreferences {
    return { ...this.state.preferences };
  }

  updatePreferences(patch: Partial<WorkstationPreferences>): WorkstationPreferences {
    const before = this.state.preferences;
    const next: WorkstationPreferences = {
      wallpaperEngineSync:
        typeof patch.wallpaperEngineSync === 'boolean'
          ? patch.wallpaperEngineSync
          : before.wallpaperEngineSync,
      customWallpapers:
        typeof patch.customWallpapers === 'boolean'
          ? patch.customWallpapers
          : before.customWallpapers,
      liveCaptureFps: clampInt(patch.liveCaptureFps, 1, 15, before.liveCaptureFps),
      liveCaptureMaxWidth: clampInt(
        patch.liveCaptureMaxWidth,
        480,
        1920,
        before.liveCaptureMaxWidth
      ),
      frameTtlMinutes: clampInt(patch.frameTtlMinutes, 1, 120, before.frameTtlMinutes),
    };
    this.state.preferences = next;
    if (before.wallpaperEngineSync && !next.wallpaperEngineSync) {
      // Consent withdrawn: forget the WE entries and their cached previews; stations showing
      // them get another wallpaper. Nothing reads the WE library again until it is turned on.
      this.state.imageEntries = this.state.imageEntries.filter(
        e => e.source !== 'wallpaper_engine'
      );
      this.removeCacheFor('wallpaper_engine');
      this.repairAssignments();
    }
    if (before.customWallpapers !== next.customWallpapers) this.repairAssignments();
    this.save();
    return { ...next };
  }

  getWallpaperEngineStatus(): WallpaperEngineStatus {
    const we = this.state.wallpaperEngine;
    return {
      enabled: this.state.preferences.wallpaperEngineSync,
      installed: we.installed,
      installPath: we.installPath,
      libraryPaths: we.libraryPaths,
      found: we.found,
      usable: this.state.imageEntries.filter(e => e.source === 'wallpaper_engine').length,
      skipped: we.skipped,
      lastSyncAt: we.lastSyncAt,
      lastError: we.lastError,
    };
  }

  getSettingsView(): WorkstationSettingsView {
    const entries = this.listEntries();
    return {
      preferences: this.getPreferences(),
      wallpaperEngine: this.getWallpaperEngineStatus(),
      wallpapers: {
        total: entries.length,
        builtin: entries.filter(e => e.source === 'builtin').length,
        local: entries.filter(e => e.source === 'local').length,
        wallpaperEngine: entries.filter(e => e.source === 'wallpaper_engine').length,
      },
      localFolder: this.localFolder,
      assignments: { ...this.state.assignments },
    };
  }

  // ---------------------------------------------------------------- catalog

  /** Every wallpaper currently usable (built-in always; images per preferences). */
  listEntries(): WallpaperEntry[] {
    const images = this.state.preferences.customWallpapers
      ? this.state.imageEntries.filter(
          e =>
            e.source === 'local' ||
            (e.source === 'wallpaper_engine' && this.state.preferences.wallpaperEngineSync)
        )
      : [];
    return [...BUILTIN_WALLPAPERS, ...images];
  }

  getEntry(id: string): WallpaperEntry | null {
    return this.listEntries().find(e => e.id === id) ?? null;
  }

  /** Cached JPEG of an image wallpaper; null for built-in or unknown ids. */
  async readImage(id: string): Promise<Buffer | null> {
    const entry = this.getEntry(id);
    if (!entry || entry.source === 'builtin') return null;
    try {
      return await fsp.readFile(this.cachePath(id));
    } catch {
      return null;
    }
  }

  /** Scans the local folder (always allowed: it belongs to AI MANSION). */
  async refreshLocalFolder(): Promise<number> {
    const files = await fsp.readdir(this.localFolder).catch(() => [] as string[]);
    const fresh: WallpaperEntry[] = [];
    for (const file of files) {
      const ext = extname(file).toLowerCase();
      if (!LOCAL_EXTENSIONS.has(ext)) continue;
      const full = join(this.localFolder, file);
      const id = `local:${hashId(file)}`;
      const entry = await this.cacheImage(
        id,
        full,
        file.slice(0, file.length - ext.length),
        'local',
        'Pasta local'
      );
      if (entry) fresh.push(entry);
    }
    this.state.imageEntries = [
      ...this.state.imageEntries.filter(e => e.source !== 'local'),
      ...fresh,
    ];
    this.removeStaleCache();
    this.repairAssignments();
    this.save();
    return fresh.length;
  }

  /**
   * Reads the Wallpaper Engine library once (manual "Atualizar biblioteca" or when the user
   * turns sync on). Refused while sync is off: no access to the library without consent.
   */
  async syncWallpaperEngine(): Promise<WallpaperEngineStatus> {
    if (!this.state.preferences.wallpaperEngineSync) {
      return this.getWallpaperEngineStatus();
    }
    if (this.syncing) return this.syncing;
    this.syncing = this.doSync().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  private async doSync(): Promise<WallpaperEngineStatus> {
    try {
      const scan = await scanWallpaperEngine(this.scanOptions);
      const fresh: WallpaperEntry[] = [];
      let skipped = scan.skipped;
      // Previews converted on an earlier sync are reused: no re-decoding on every start.
      const known = new Map(
        this.state.imageEntries.filter(e => e.source === 'wallpaper_engine').map(e => [e.id, e])
      );
      for (const project of scan.projects) {
        if (!this.state.preferences.wallpaperEngineSync) break; // turned off mid-scan
        const id = `we:${hashId(project.projectId)}`;
        const cached = known.get(id);
        if (cached && existsSync(this.cachePath(id))) {
          fresh.push({ ...cached, name: project.title.slice(0, 120) || cached.name });
          continue;
        }
        // Yield between decodes: nativeImage is synchronous and the bridge shares this thread.
        await new Promise<void>(r => setImmediate(r));
        const entry = await this.cacheImage(
          id,
          project.previewPath,
          project.title,
          'wallpaper_engine',
          'Wallpaper Engine'
        );
        if (entry) fresh.push(entry);
        else skipped += 1;
      }
      if (!this.state.preferences.wallpaperEngineSync) {
        this.removeCacheFor('wallpaper_engine');
        return this.getWallpaperEngineStatus();
      }
      this.state.imageEntries = [
        ...this.state.imageEntries.filter(e => e.source !== 'wallpaper_engine'),
        ...fresh,
      ];
      this.state.wallpaperEngine = {
        installed: scan.installed,
        installPath: scan.installPath,
        libraryPaths: scan.libraryPaths,
        found: scan.found,
        skipped,
        lastSyncAt: this.now(),
        lastError:
          scan.installed || scan.found > 0
            ? null
            : 'Wallpaper Engine não foi encontrado neste computador.',
      };
      this.removeStaleCache();
      this.repairAssignments();
      this.moveOffBuiltin();
      this.save();
    } catch (err) {
      this.state.wallpaperEngine.lastError = err instanceof Error ? err.message : String(err);
      this.save();
    }
    return this.getWallpaperEngineStatus();
  }

  // ---------------------------------------------------------------- distribution

  getAssignment(workstationId: string): string {
    const current = this.state.assignments[workstationId];
    if (current && this.getEntry(current)) return current;
    const picked = this.pickFor(workstationId);
    this.state.assignments[workstationId] = picked;
    this.save();
    this.onAssignmentsChanged?.(this.getAssignments());
    return picked;
  }

  getAssignments(): Record<string, string> {
    return { ...this.state.assignments };
  }

  /** Gives new stations a wallpaper; existing assignments are kept. */
  ensureAssigned(workstationIds: string[]): boolean {
    let changed = false;
    for (const id of workstationIds) {
      const current = this.state.assignments[id];
      if (current && this.getEntry(current)) continue;
      this.state.assignments[id] = this.pickFor(id);
      changed = true;
    }
    if (changed) {
      this.save();
      this.onAssignmentsChanged?.(this.getAssignments());
    }
    return changed;
  }

  /** "Sortear novamente": new random distribution, as few repeats as the pool allows. */
  redistribute(workstationIds?: string[]): Record<string, string> {
    const ids =
      workstationIds && workstationIds.length > 0
        ? workstationIds
        : Object.keys(this.state.assignments);
    const pool = this.pool().map(e => e.id);
    this.state.builtinChosen = false;
    let bag: string[] = [];
    for (const id of ids) {
      if (bag.length === 0) bag = shuffle([...pool], this.random);
      this.state.assignments[id] = bag.pop() ?? DEFAULT_WALLPAPER_ID;
    }
    this.save();
    this.onAssignmentsChanged?.(this.getAssignments());
    return this.getAssignments();
  }

  /** "Restaurar wallpapers padrão": the built-in collection only, redistributed. */
  restoreDefaults(): Record<string, string> {
    const ids = Object.keys(this.state.assignments);
    this.state.builtinChosen = true;
    let bag: string[] = [];
    for (const id of ids) {
      if (bag.length === 0)
        bag = shuffle(
          BUILTIN_WALLPAPERS.map(e => e.id),
          this.random
        );
      this.state.assignments[id] = bag.pop() ?? DEFAULT_WALLPAPER_ID;
    }
    this.save();
    this.onAssignmentsChanged?.(this.getAssignments());
    return this.getAssignments();
  }

  /** Pool used for new draws: images when the user has some and allows them, else built-in. */
  private pool(): WallpaperEntry[] {
    const images = this.listEntries().filter(e => e.source !== 'builtin');
    return images.length > 0 ? images : BUILTIN_WALLPAPERS;
  }

  /** Least-used wallpaper of the pool, random among ties (no excessive repetition). */
  private pickFor(workstationId: string): string {
    const pool = this.pool();
    const usage = new Map<string, number>(pool.map(e => [e.id, 0]));
    for (const [ws, wid] of Object.entries(this.state.assignments)) {
      if (ws !== workstationId && usage.has(wid)) usage.set(wid, (usage.get(wid) ?? 0) + 1);
    }
    const min = Math.min(...usage.values());
    const candidates = [...usage.entries()].filter(([, n]) => n === min).map(([id]) => id);
    return candidates[Math.floor(this.random() * candidates.length)] ?? DEFAULT_WALLPAPER_ID;
  }

  /**
   * Once the user's own images are available, stations still on a built-in wallpaper (the
   * dark fallback) get one of them, drawn at random with as few repeats as possible.
   */
  private moveOffBuiltin(): void {
    if (this.state.builtinChosen === true || !this.pool().some(e => e.source !== 'builtin')) return;
    const ids = Object.entries(this.state.assignments)
      .filter(([, wid]) => wid.startsWith('builtin:'))
      .map(([ws]) => ws);
    if (ids.length === 0) return;
    for (const ws of shuffle(ids, this.random)) this.state.assignments[ws] = this.pickFor(ws);
    this.onAssignmentsChanged?.(this.getAssignments());
  }

  /** Stations whose wallpaper disappeared get another one; the others keep theirs. */
  private repairAssignments(): void {
    let changed = false;
    for (const [ws, wid] of Object.entries(this.state.assignments)) {
      if (this.getEntry(wid)) continue;
      this.state.assignments[ws] = this.pickFor(ws);
      changed = true;
    }
    if (changed) this.onAssignmentsChanged?.(this.getAssignments());
  }

  // ---------------------------------------------------------------- cache & persistence

  private cachePath(id: string): string {
    return join(this.cacheDir, `${id.replace(/[^a-z0-9_-]/gi, '_')}.jpg`);
  }

  private async cacheImage(
    id: string,
    sourcePath: string,
    name: string,
    source: 'local' | 'wallpaper_engine',
    category: string
  ): Promise<WallpaperEntry | null> {
    if (!this.converter) return null;
    try {
      const head = Buffer.alloc(16);
      const fh = await fsp.open(sourcePath, 'r');
      try {
        await fh.read(head, 0, 16, 0);
      } finally {
        await fh.close();
      }
      if (!sniffImageType(head)) return null;
      const out = await this.converter.toJpeg(sourcePath, CACHE_MAX_WIDTH);
      if (!out || out.bytes.length === 0) return null;
      await fsp.writeFile(this.cachePath(id), out.bytes);
      return {
        id,
        name: name.slice(0, 120) || id,
        source,
        category,
        width: out.width,
        height: out.height,
      };
    } catch {
      return null;
    }
  }

  private removeCacheFor(source: 'local' | 'wallpaper_engine'): void {
    const prefix = source === 'local' ? 'local_' : 'we_';
    try {
      for (const f of readdirSync(this.cacheDir)) {
        if (f.startsWith(prefix)) rmSync(join(this.cacheDir, f), { force: true });
      }
    } catch {
      // cache folder missing: nothing to remove
    }
  }

  private removeStaleCache(): void {
    const keep = new Set(this.state.imageEntries.map(e => this.cachePath(e.id)));
    try {
      for (const f of readdirSync(this.cacheDir)) {
        const full = join(this.cacheDir, f);
        if (!keep.has(full)) rmSync(full, { force: true });
      }
    } catch {
      // ignore
    }
  }

  private load(): PersistedState {
    const fresh: PersistedState = {
      version: 2,
      preferences: { ...DEFAULT_WORKSTATION_PREFERENCES },
      assignments: {},
      wallpaperEngine: {
        installed: false,
        installPath: null,
        libraryPaths: [],
        found: 0,
        skipped: 0,
        lastSyncAt: null,
        lastError: null,
      },
      imageEntries: [],
    };
    if (!existsSync(this.statePath)) return fresh;
    try {
      const raw = JSON.parse(readFileSync(this.statePath, 'utf8')) as Partial<
        Omit<PersistedState, 'version'>
      > & { version?: number };
      const savedPrefs: Partial<WorkstationPreferences> = { ...(raw.preferences ?? {}) };
      if (raw.version !== 2) delete savedPrefs.wallpaperEngineSync;
      return {
        ...fresh,
        preferences: { ...fresh.preferences, ...savedPrefs },
        assignments:
          raw.assignments && typeof raw.assignments === 'object' ? { ...raw.assignments } : {},
        wallpaperEngine: { ...fresh.wallpaperEngine, ...(raw.wallpaperEngine ?? {}) },
        builtinChosen: raw.builtinChosen === true,
        imageEntries: Array.isArray(raw.imageEntries)
          ? raw.imageEntries.filter(e => existsSync(this.cachePath(e.id)))
          : [],
      };
    } catch {
      return fresh;
    }
  }

  private save(): void {
    try {
      const tmp = `${this.statePath}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      renameSync(tmp, this.statePath);
    } catch {
      // Persistence failure must not break the world; the next save retries.
    }
  }
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, Math.round(v)));
}

function hashId(s: string): string {
  return createHash('sha1').update(s).digest('hex').slice(0, 16);
}

function shuffle<T>(arr: T[], random: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = arr[i] as T;
    arr[i] = arr[j] as T;
    arr[j] = tmp;
  }
  return arr;
}
