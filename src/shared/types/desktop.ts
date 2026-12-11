/**
 * Desktop product services — shared contracts (main ⇄ renderer ⇄ bridge).
 * Updates, backup/restore, history export and diagnostics.
 */

// ---------------------------------------------------------------------------
// Updates
// ---------------------------------------------------------------------------

export type UpdatePhase =
  | 'disabled'
  | 'idle'
  | 'checking'
  | 'available'
  | 'not_available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

export interface UpdatePreferences {
  /** Check on startup and every `checkIntervalHours`. */
  autoCheck: boolean;
  /** Download automatically once an update is found (install always asks). */
  autoDownload: boolean;
  checkIntervalHours: number;
  /** Do not remind before this timestamp (ms). */
  postponedUntil: number | null;
  /** Version the user chose to skip. */
  skippedVersion: string | null;
  allowPrerelease: boolean;
}

export interface UpdateInfoSummary {
  version: string;
  releaseName?: string | null;
  releaseNotes?: string | null;
  releaseDate?: string | null;
  sizeBytes?: number | null;
}

export interface UpdateProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface UpdateStatus {
  phase: UpdatePhase;
  currentVersion: string;
  available: UpdateInfoSummary | null;
  progress: UpdateProgress | null;
  lastCheckedAt: number | null;
  error: string | null;
  /** Why updates are disabled (dev build, no feed configured...). */
  disabledReason: string | null;
  feed: string | null;
  preferences: UpdatePreferences;
  /** Result of the last update attempt recorded across restarts. */
  lastUpdate: UpdateJournalEntry | null;
}

export interface UpdateJournalEntry {
  fromVersion: string;
  toVersion: string;
  startedAt: number;
  backupPath: string | null;
  outcome: 'pending' | 'succeeded' | 'failed';
  finishedAt?: number;
}

export interface UpdateInstallBlockers {
  safeToInstall: boolean;
  activeTurnsCount: number;
  runningTasksCount: number;
  pendingApprovalsCount: number;
  reasons: string[];
}

export interface UpdateInstallResult {
  ok: boolean;
  started: boolean;
  blockers?: UpdateInstallBlockers;
  error?: string;
}

// ---------------------------------------------------------------------------
// Backup / restore / export
// ---------------------------------------------------------------------------

export type BackupKind =
  'manual' | 'automatic' | 'pre-migration' | 'pre-update' | 'pre-restore' | 'imported';

export interface BackupFileEntry {
  /** Path relative to the backup folder (forward slashes). */
  path: string;
  sizeBytes: number;
  sha256: string;
}

export interface BackupManifest {
  format: 'ai-mansion-backup';
  formatVersion: 1;
  id: string;
  kind: BackupKind;
  label: string | null;
  createdAt: number;
  appVersion: string;
  schemaVersion: number;
  includesCredentials: boolean;
  files: BackupFileEntry[];
  stats: {
    characters: number;
    sessions: number;
    messages: number;
    tasks: number;
  };
}

export interface BackupSummary {
  id: string;
  kind: BackupKind;
  label: string | null;
  createdAt: number;
  appVersion: string;
  schemaVersion: number;
  sizeBytes: number;
  includesCredentials: boolean;
  path: string;
  stats: BackupManifest['stats'];
}

export interface BackupValidationResult {
  ok: boolean;
  id: string | null;
  problems: string[];
  manifest: BackupManifest | null;
}

export interface RestoreRequestResult {
  ok: boolean;
  /** Restores are applied on the next start, before the database opens. */
  restartRequired: boolean;
  safetyBackupId?: string;
  error?: string;
  problems?: string[];
}

export interface PendingRestoreOutcome {
  backupId: string;
  appliedAt: number;
  ok: boolean;
  error?: string;
  safetyBackupId?: string | null;
}

export type HistoryExportFormat = 'json' | 'markdown';

export interface HistoryExportResult {
  ok: boolean;
  path?: string;
  sessions?: number;
  messages?: number;
  error?: string;
}

// ---------------------------------------------------------------------------
// Diagnostics
// ---------------------------------------------------------------------------

export type DiagnosticLevel = 'ok' | 'warning' | 'error' | 'info';

export interface DiagnosticCheck {
  id: string;
  label: string;
  level: DiagnosticLevel;
  detail: string;
}

export interface ExternalAppAvailability {
  appId: 'hermes' | 'codex' | 'antigravity' | 'lmstudio' | 'ollama' | 'claude';
  label: string;
  installed: boolean;
  location: string | null;
  canOpen: boolean;
  detail: string;
}

export interface DiagnosticsReport {
  generatedAt: number;
  appVersion: string;
  electron: string;
  isPackaged: boolean;
  clientMode: string;
  paths: {
    userData: string;
    logs: string;
    backups: string;
    workspace: string;
  };
  godot: {
    state: string;
    runtime: string | null;
    restarts: number;
    lastExitCode: number | null;
    compatibilityRenderer: boolean;
    logFile: string;
  } | null;
  database: {
    path: string;
    sizeBytes: number;
    schemaVersion: number;
    integrity: string;
  };
  bridge: { running: boolean; clients: number; url: string | null };
  agents: Array<{ id: string; name: string; enabled: boolean; connected: boolean; detail: string }>;
  externalApps: ExternalAppAvailability[];
  checks: DiagnosticCheck[];
}

// ---------------------------------------------------------------------------
// Character memory vs runtime memory (J-HER-004)
// ---------------------------------------------------------------------------

export interface CharacterMemoryEntryDto {
  id: string;
  characterId: string;
  scope: 'character' | 'runtime';
  source: string;
  sourceRef: string | null;
  content: string;
  tags: string[];
  visibility: 'private' | 'shared';
  createdAt: number;
  updatedAt: number;
}

export interface CharacterMemoryViewDto {
  characterId: string;
  character: CharacterMemoryEntryDto[];
  runtime: CharacterMemoryEntryDto[];
  legacyFacts: string[];
}

export type MemoryCallResult<T> = { ok: true; result: T } | { ok: false; error: string };
