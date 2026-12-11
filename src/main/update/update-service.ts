/**
 * UpdateService — AI MANSION
 *
 * Wraps electron-updater (NSIS + GitHub Releases provider):
 *  - checks on startup / every N hours (configurable) or on demand
 *  - downloads only when allowed (auto-download preference or explicit click)
 *  - installs only after explicit authorization and when no agent turn, task
 *    or approval is in flight; takes a "pre-update" backup first
 *  - integrity: electron-updater verifies the sha512 published in latest.yml
 *    over HTTPS; the feed is fixed at build time (app-update.yml) and only an
 *    https:// or loopback override is accepted (for local update testing)
 *  - an update journal records from/to versions so the next start can report
 *    success or failure and point to the pre-update backup
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type {
  UpdateInfoSummary,
  UpdateInstallBlockers,
  UpdateInstallResult,
  UpdateJournalEntry,
  UpdatePreferences,
  UpdateStatus,
} from '@shared/types';

/** Subset of electron-updater's AppUpdater used here (keeps the service testable). */
export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  logger?: unknown;
  setFeedURL(options: unknown): void;
  checkForUpdates(): Promise<{ updateInfo: RawUpdateInfo } | null>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

interface RawUpdateInfo {
  version: string;
  releaseName?: string | null;
  releaseNotes?: string | Array<{ note?: string | null }> | null;
  releaseDate?: string;
  files?: Array<{ size?: number }>;
}

export interface UpdateServiceOptions {
  currentVersion: string;
  isPackaged: boolean;
  configDir: string;
  /** Lazily provides the updater (electron-updater's autoUpdater). */
  getUpdater: () => UpdaterLike | null;
  /** Feed description for diagnostics (owner/repo). */
  feedLabel: string;
  /** Optional feed override (https or loopback only). */
  feedOverride?: string;
  getInstallBlockers: () => UpdateInstallBlockers;
  /** Creates a pre-update backup; returns its path. */
  createPreUpdateBackup: () => Promise<string | null>;
  /** Gracefully stops services (Godot, adapters, DB) before the installer runs. */
  prepareForInstall: () => Promise<void>;
  onStatus?: (status: UpdateStatus) => void;
  log?: (action: string, payload?: Record<string, unknown>) => void;
  now?: () => number;
  /** Delay before shutdown + installer launch, so the caller receives the reply (default 300ms). */
  installDelayMs?: number;
}

export const DEFAULT_UPDATE_PREFERENCES: UpdatePreferences = {
  autoCheck: true,
  autoDownload: false,
  checkIntervalHours: 6,
  postponedUntil: null,
  skippedVersion: null,
  allowPrerelease: false,
};

/** Accepts only https feeds, or plain http on loopback (local update tests). */
export function isAllowedFeedUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') return true;
    return (
      u.protocol === 'http:' &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]')
    );
  } catch {
    return false;
  }
}

/** Semver-ish comparison (major.minor.patch with optional -prerelease). */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre] = v.replace(/^v/, '').split('-', 2);
    const nums = (core ?? '0').split('.').map(n => Number.parseInt(n, 10) || 0);
    return { nums, pre: pre ?? null };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (pa.pre === null) return 1;
  if (pb.pre === null) return -1;
  return pa.pre > pb.pre ? 1 : -1;
}

export class UpdateService {
  private status: UpdateStatus;
  private updater: UpdaterLike | null = null;
  private timer: NodeJS.Timeout | null = null;
  private wired = false;
  private readonly prefsPath: string;
  private readonly journalPath: string;
  private readonly now: () => number;

  constructor(private readonly options: UpdateServiceOptions) {
    this.prefsPath = join(options.configDir, 'update-preferences.json');
    this.journalPath = join(options.configDir, 'update-journal.json');
    this.now = options.now ?? (() => Date.now());
    const preferences = this.loadPreferences();
    const lastUpdate = this.reconcileJournal();

    let disabledReason: string | null = null;
    if (options.feedOverride && !isAllowedFeedUrl(options.feedOverride)) {
      disabledReason = 'Fonte de atualização recusada (apenas HTTPS ou loopback são aceitos)';
    } else if (!options.isPackaged && !options.feedOverride) {
      disabledReason = 'Atualizações automáticas só funcionam na versão instalada';
    }

    this.status = {
      phase: disabledReason ? 'disabled' : 'idle',
      currentVersion: options.currentVersion,
      available: null,
      progress: null,
      lastCheckedAt: null,
      error: null,
      disabledReason,
      feed: options.feedOverride ?? options.feedLabel,
      preferences,
      lastUpdate,
    };
  }

  getStatus(): UpdateStatus {
    return { ...this.status, preferences: { ...this.status.preferences } };
  }

  /** Starts periodic checks according to preferences. */
  start(): void {
    if (this.status.phase === 'disabled') return;
    this.scheduleNext(15_000);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  updatePreferences(patch: Partial<UpdatePreferences>): UpdatePreferences {
    const next: UpdatePreferences = { ...this.status.preferences };
    if (typeof patch.autoCheck === 'boolean') next.autoCheck = patch.autoCheck;
    if (typeof patch.autoDownload === 'boolean') next.autoDownload = patch.autoDownload;
    if (typeof patch.allowPrerelease === 'boolean') next.allowPrerelease = patch.allowPrerelease;
    if (typeof patch.checkIntervalHours === 'number' && Number.isFinite(patch.checkIntervalHours)) {
      next.checkIntervalHours = Math.min(168, Math.max(1, Math.round(patch.checkIntervalHours)));
    }
    if (patch.postponedUntil === null || typeof patch.postponedUntil === 'number') {
      next.postponedUntil = patch.postponedUntil;
    }
    if (patch.skippedVersion === null || typeof patch.skippedVersion === 'string') {
      next.skippedVersion = patch.skippedVersion;
    }
    this.status.preferences = next;
    this.savePreferences();
    if (this.updater) this.updater.allowPrerelease = next.allowPrerelease;
    this.emit();
    if (this.status.phase !== 'disabled') this.scheduleNext();
    return { ...next };
  }

  postpone(hours: number): UpdatePreferences {
    const h = Math.min(24 * 30, Math.max(1, hours));
    return this.updatePreferences({ postponedUntil: this.now() + h * 3600_000 });
  }

  skipVersion(version: string): UpdatePreferences {
    return this.updatePreferences({ skippedVersion: version });
  }

  async checkNow(manual = true): Promise<UpdateStatus> {
    if (this.status.phase === 'disabled') return this.getStatus();
    if (this.status.phase === 'downloading' || this.status.phase === 'installing') {
      return this.getStatus();
    }
    const updater = this.ensureUpdater();
    if (!updater) return this.getStatus();
    this.setPhase('checking');
    try {
      const result = await updater.checkForUpdates();
      this.status.lastCheckedAt = this.now();
      const info = result?.updateInfo;
      if (info && compareVersions(info.version, this.options.currentVersion) > 0) {
        this.status.available = summarize(info);
        const prefs = this.status.preferences;
        const skipped = !manual && prefs.skippedVersion === info.version;
        if (skipped) {
          this.setPhase('not_available');
        } else {
          this.setPhase('available');
          if (prefs.autoDownload && !manual) {
            void this.download();
          }
        }
      } else {
        this.status.available = null;
        this.setPhase('not_available');
      }
    } catch (err) {
      this.fail(err);
    }
    return this.getStatus();
  }

  async download(): Promise<UpdateStatus> {
    if (this.status.phase !== 'available' && this.status.phase !== 'error') {
      return this.getStatus();
    }
    const updater = this.ensureUpdater();
    if (!updater || !this.status.available) return this.getStatus();
    this.status.progress = { percent: 0, transferred: 0, total: 0, bytesPerSecond: 0 };
    this.setPhase('downloading');
    try {
      await updater.downloadUpdate();
      // 'update-downloaded' (after sha512 verification) moves the phase to 'downloaded'.
      if ((this.status.phase as UpdateStatus['phase']) === 'downloading')
        this.setPhase('downloaded');
    } catch (err) {
      this.fail(err);
    }
    return this.getStatus();
  }

  getInstallBlockers(): UpdateInstallBlockers {
    return this.options.getInstallBlockers();
  }

  /**
   * Installs a downloaded update after explicit user authorization.
   * Refuses while work is in progress unless `force` is set by the user.
   */
  async install(opts: { force?: boolean } = {}): Promise<UpdateInstallResult> {
    if (this.status.phase !== 'downloaded' || !this.status.available) {
      return { ok: false, started: false, error: 'Nenhuma atualização baixada e verificada' };
    }
    const blockers = this.options.getInstallBlockers();
    if (!blockers.safeToInstall && !opts.force) {
      return { ok: false, started: false, blockers };
    }
    const updater = this.ensureUpdater();
    if (!updater) return { ok: false, started: false, error: 'Atualizador indisponível' };

    this.setPhase('installing');
    let backupPath: string | null = null;
    try {
      backupPath = await this.options.createPreUpdateBackup();
    } catch (err) {
      this.fail(err);
      return {
        ok: false,
        started: false,
        error: `Backup pré-atualização falhou; instalação cancelada: ${errorMessage(err)}`,
      };
    }
    this.writeJournal({
      fromVersion: this.options.currentVersion,
      toVersion: this.status.available.version,
      startedAt: this.now(),
      backupPath,
      outcome: 'pending',
    });
    const toVersion = this.status.available.version;
    // The shutdown runs after this call returns so callers (IPC, bridge) get their answer
    // before the services that carry it stop.
    const run = async () => {
      try {
        await this.options.prepareForInstall();
        this.options.log?.('update_install_started', {
          from: this.options.currentVersion,
          to: toVersion,
        });
        // isSilent=true: the NSIS installer runs without wizard; forceRunAfter relaunches the app.
        updater.quitAndInstall(true, true);
      } catch (err) {
        this.fail(err);
      }
    };
    const delay = this.options.installDelayMs ?? 300;
    if (delay <= 0) await run();
    else setTimeout(() => void run(), delay);
    return { ok: true, started: true };
  }

  // ---------------------------------------------------------------------------

  private ensureUpdater(): UpdaterLike | null {
    if (this.updater) return this.updater;
    let updater: UpdaterLike | null = null;
    try {
      updater = this.options.getUpdater();
    } catch (err) {
      this.fail(err);
      return null;
    }
    if (!updater) {
      this.status.phase = 'disabled';
      this.status.disabledReason = 'Módulo de atualização indisponível';
      this.emit();
      return null;
    }
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowDowngrade = false;
    updater.allowPrerelease = this.status.preferences.allowPrerelease;
    if (this.options.feedOverride) {
      updater.setFeedURL({ provider: 'generic', url: this.options.feedOverride });
    }
    if (!this.wired) {
      this.wired = true;
      updater.on('download-progress', (...args: unknown[]) => {
        const p = args[0] as {
          percent?: number;
          transferred?: number;
          total?: number;
          bytesPerSecond?: number;
        };
        this.status.progress = {
          percent: Math.round((p.percent ?? 0) * 10) / 10,
          transferred: p.transferred ?? 0,
          total: p.total ?? 0,
          bytesPerSecond: p.bytesPerSecond ?? 0,
        };
        this.emit();
      });
      updater.on('update-downloaded', () => {
        this.status.progress = this.status.progress
          ? { ...this.status.progress, percent: 100 }
          : null;
        this.setPhase('downloaded');
      });
      updater.on('error', (...args: unknown[]) => {
        if (this.status.phase !== 'installing') this.fail(args[0]);
      });
    }
    this.updater = updater;
    return updater;
  }

  private scheduleNext(delayMs?: number): void {
    this.stop();
    const prefs = this.status.preferences;
    if (!prefs.autoCheck) return;
    const interval = prefs.checkIntervalHours * 3600_000;
    const wait = delayMs ?? interval;
    this.timer = setTimeout(() => {
      this.timer = null;
      const postponed = prefs.postponedUntil !== null && prefs.postponedUntil > this.now();
      const busy = this.status.phase === 'downloading' || this.status.phase === 'installing';
      if (!postponed && !busy) {
        void this.checkNow(false).finally(() => this.scheduleNext());
      } else {
        this.scheduleNext();
      }
    }, wait);
    this.timer.unref();
  }

  private setPhase(phase: UpdateStatus['phase']): void {
    this.status.phase = phase;
    if (phase !== 'error') this.status.error = null;
    this.emit();
  }

  private fail(err: unknown): void {
    this.status.error = errorMessage(err);
    this.status.phase = 'error';
    this.options.log?.('update_error', { error: this.status.error });
    this.emit();
  }

  private emit(): void {
    this.options.onStatus?.(this.getStatus());
  }

  private loadPreferences(): UpdatePreferences {
    try {
      if (existsSync(this.prefsPath)) {
        const raw = JSON.parse(readFileSync(this.prefsPath, 'utf8')) as Partial<UpdatePreferences>;
        return { ...DEFAULT_UPDATE_PREFERENCES, ...raw };
      }
    } catch {
      // fall back to defaults
    }
    return { ...DEFAULT_UPDATE_PREFERENCES };
  }

  private savePreferences(): void {
    try {
      mkdirSync(dirname(this.prefsPath), { recursive: true });
      writeFileSync(this.prefsPath, JSON.stringify(this.status.preferences, null, 2));
    } catch (err) {
      this.options.log?.('update_prefs_save_failed', { error: errorMessage(err) });
    }
  }

  private writeJournal(entry: UpdateJournalEntry): void {
    try {
      mkdirSync(dirname(this.journalPath), { recursive: true });
      writeFileSync(this.journalPath, JSON.stringify(entry, null, 2));
    } catch {
      // non-fatal
    }
  }

  /** On startup: mark a pending update as succeeded/failed based on the running version. */
  private reconcileJournal(): UpdateJournalEntry | null {
    try {
      if (!existsSync(this.journalPath)) return null;
      const entry = JSON.parse(readFileSync(this.journalPath, 'utf8')) as UpdateJournalEntry;
      if (entry.outcome === 'pending') {
        const current = this.options.currentVersion;
        entry.outcome = compareVersions(current, entry.toVersion) >= 0 ? 'succeeded' : 'failed';
        entry.finishedAt = this.now();
        this.writeJournal(entry);
        this.options.log?.('update_journal_reconciled', { ...entry });
      }
      return entry;
    } catch {
      return null;
    }
  }
}

function summarize(info: RawUpdateInfo): UpdateInfoSummary {
  let notes: string | null = null;
  if (typeof info.releaseNotes === 'string') notes = info.releaseNotes;
  else if (Array.isArray(info.releaseNotes)) {
    notes = info.releaseNotes
      .map(n => n.note ?? '')
      .filter(Boolean)
      .join('\n\n');
  }
  return {
    version: info.version,
    releaseName: info.releaseName ?? null,
    releaseNotes: notes ? notes.slice(0, 20_000) : null,
    releaseDate: info.releaseDate ?? null,
    sizeBytes: info.files?.[0]?.size ?? null,
  };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
