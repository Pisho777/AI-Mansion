/**
 * BackupService — AI MANSION
 *
 * Backups are folders under <userData>/backups/<id>/ containing:
 *   ai-mansion.sqlite      online copy via the SQLite backup API (consistent, WAL-safe)
 *   config/settings.json   application settings (secrets are never written here)
 *   godot/*.json           Godot client state (layout, settings)
 *   secrets/*.enc          OPTIONAL: credentials still encrypted with DPAPI/safeStorage;
 *                          only restorable by the same Windows user profile
 *   manifest.json          sha256 + size of every file, app/schema version, stats
 *
 * Restores are two-phase: requestRestore() validates the backup, takes a
 * "pre-restore" safety backup and writes restore-pending.json; the files are
 * swapped by applyPendingRestore() on the next start, BEFORE the database is
 * opened. Nothing is overwritten while the database is in use.
 */

import { createHash, randomUUID } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import Database from 'better-sqlite3';
import type {
  BackupFileEntry,
  BackupKind,
  BackupManifest,
  BackupSummary,
  BackupValidationResult,
  HistoryExportFormat,
  HistoryExportResult,
  PendingRestoreOutcome,
  RestoreRequestResult,
} from '@shared/types';
import type { MansionDatabase } from '../persistence/database';
import { LATEST_SCHEMA_VERSION } from '../persistence/migrations';

export interface BackupServicePaths {
  userData: string;
  backupsDir: string;
  dbPath: string;
  configDir: string;
  godotUserDir: string;
  secretsDir: string;
}

export interface BackupServiceOptions {
  paths: BackupServicePaths;
  appVersion: string;
  /** Live database; required for create/export, not for applyPendingRestore. */
  database?: MansionDatabase;
  /** Automatic backups kept (manual backups are never pruned). */
  keepAutomatic?: number;
  log?: (action: string, payload?: Record<string, unknown>) => void;
}

const MANIFEST = 'manifest.json';
const PENDING_RESTORE = 'restore-pending.json';
const RESTORE_OUTCOME = 'restore-last-outcome.json';
const DB_FILE = 'ai-mansion.sqlite';
const AUTO_KINDS: BackupKind[] = ['automatic', 'pre-migration', 'pre-update', 'pre-restore'];

function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function walkFiles(dir: string, base = dir, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walkFiles(full, base, out);
    else out.push(relative(base, full).split(sep).join('/'));
  }
  return out;
}

function isSafeId(id: string): boolean {
  return /^[A-Za-z0-9._-]{1,120}$/.test(id) && !id.includes('..');
}

export class BackupService {
  private readonly paths: BackupServicePaths;
  private readonly keepAutomatic: number;

  constructor(private readonly options: BackupServiceOptions) {
    this.paths = options.paths;
    this.keepAutomatic = options.keepAutomatic ?? 10;
    mkdirSync(this.paths.backupsDir, { recursive: true });
  }

  // -------------------------------------------------------------------------
  // Create
  // -------------------------------------------------------------------------

  async createBackup(
    kind: BackupKind = 'manual',
    opts: { label?: string; includeCredentials?: boolean } = {}
  ): Promise<BackupSummary> {
    const db = this.requireDb();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const id = `${stamp}_${kind}_${randomUUID().slice(0, 8)}`;
    const dir = join(this.paths.backupsDir, id);
    const tmpDir = `${dir}.partial`;
    mkdirSync(tmpDir, { recursive: true });

    try {
      // 1. SQLite online backup API (consistent snapshot including WAL content)
      await db.backupTo(join(tmpDir, DB_FILE));

      // 2. Settings
      const settings = join(this.paths.configDir, 'settings.json');
      if (existsSync(settings)) {
        mkdirSync(join(tmpDir, 'config'), { recursive: true });
        copyFileSync(settings, join(tmpDir, 'config', 'settings.json'));
      }

      // 3. Godot client state (small JSON files only; caches are excluded)
      if (existsSync(this.paths.godotUserDir)) {
        for (const rel of walkFiles(this.paths.godotUserDir)) {
          if (!rel.endsWith('.json') || rel.includes('/')) continue;
          mkdirSync(join(tmpDir, 'godot'), { recursive: true });
          copyFileSync(join(this.paths.godotUserDir, rel), join(tmpDir, 'godot', rel));
        }
      }

      // 4. Credentials: copied still encrypted, only when explicitly requested
      const includeCredentials = Boolean(opts.includeCredentials);
      if (includeCredentials && existsSync(this.paths.secretsDir)) {
        for (const rel of walkFiles(this.paths.secretsDir)) {
          if (!rel.endsWith('.enc') || rel.includes('/')) continue;
          mkdirSync(join(tmpDir, 'secrets'), { recursive: true });
          copyFileSync(join(this.paths.secretsDir, rel), join(tmpDir, 'secrets', rel));
        }
      }

      const files: BackupFileEntry[] = walkFiles(tmpDir).map(rel => {
        const full = join(tmpDir, rel);
        return { path: rel, sizeBytes: statSync(full).size, sha256: sha256File(full) };
      });

      const manifest: BackupManifest = {
        format: 'ai-mansion-backup',
        formatVersion: 1,
        id,
        kind,
        label: opts.label?.trim() ? opts.label.trim().slice(0, 120) : null,
        createdAt: Date.now(),
        appVersion: this.options.appVersion,
        schemaVersion: this.readSchemaVersion(join(tmpDir, DB_FILE)),
        includesCredentials: includeCredentials,
        files,
        stats: this.readStats(join(tmpDir, DB_FILE)),
      };
      writeFileSync(join(tmpDir, MANIFEST), JSON.stringify(manifest, null, 2));
      renameSync(tmpDir, dir);
      this.options.log?.('backup_created', { id, kind, files: files.length });
      if (AUTO_KINDS.includes(kind)) this.pruneAutomatic();
      return this.toSummary(dir, manifest);
    } catch (err) {
      rmSync(tmpDir, { recursive: true, force: true });
      throw err;
    }
  }

  /** Creates an automatic backup if the newest backup is older than `maxAgeMs`. */
  async ensureRecentBackup(maxAgeMs = 24 * 60 * 60 * 1000): Promise<BackupSummary | null> {
    const newest = this.listBackups()[0];
    if (newest && Date.now() - newest.createdAt < maxAgeMs) return null;
    return this.createBackup('automatic');
  }

  // -------------------------------------------------------------------------
  // List / validate / delete
  // -------------------------------------------------------------------------

  listBackups(): BackupSummary[] {
    const out: BackupSummary[] = [];
    for (const entry of readdirSync(this.paths.backupsDir)) {
      const dir = join(this.paths.backupsDir, entry);
      if (entry.endsWith('.partial') || !statSync(dir).isDirectory()) continue;
      const manifest = this.readManifest(dir);
      if (manifest) out.push(this.toSummary(dir, manifest));
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  validateBackup(idOrPath: string): BackupValidationResult {
    const dir = this.resolveBackupDir(idOrPath);
    const problems: string[] = [];
    if (!dir || !existsSync(dir)) {
      return { ok: false, id: null, problems: ['Backup não encontrado'], manifest: null };
    }
    const manifest = this.readManifest(dir);
    if (!manifest) {
      return {
        ok: false,
        id: null,
        problems: ['manifest.json ausente ou inválido'],
        manifest: null,
      };
    }
    for (const f of manifest.files) {
      const full = resolve(dir, f.path);
      if (!full.startsWith(resolve(dir) + sep)) {
        problems.push(`Caminho inválido no manifesto: ${f.path}`);
        continue;
      }
      if (!existsSync(full)) {
        problems.push(`Arquivo ausente: ${f.path}`);
        continue;
      }
      if (statSync(full).size !== f.sizeBytes || sha256File(full) !== f.sha256) {
        problems.push(`Arquivo alterado ou corrompido: ${f.path}`);
      }
    }
    const dbFile = join(dir, DB_FILE);
    if (!manifest.files.some(f => f.path === DB_FILE)) {
      problems.push('Backup não contém o banco de dados');
    } else if (existsSync(dbFile)) {
      try {
        const db = new Database(dbFile, { readonly: true, fileMustExist: true });
        try {
          const rows = db.pragma('integrity_check', { simple: false }) as Array<{
            integrity_check: string;
          }>;
          const bad = rows.map(r => r.integrity_check).filter(v => v !== 'ok');
          if (bad.length) problems.push(`integrity_check: ${bad.slice(0, 3).join('; ')}`);
        } finally {
          db.close();
        }
      } catch (err) {
        problems.push(`Banco ilegível: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (manifest.schemaVersion > LATEST_SCHEMA_VERSION) {
      problems.push(
        `Backup criado por uma versão mais nova (schema ${manifest.schemaVersion} > ${LATEST_SCHEMA_VERSION}); atualize o aplicativo antes de restaurar`
      );
    }
    return { ok: problems.length === 0, id: manifest.id, problems, manifest };
  }

  deleteBackup(id: string): boolean {
    if (!isSafeId(id)) return false;
    const dir = join(this.paths.backupsDir, id);
    if (!existsSync(join(dir, MANIFEST))) return false;
    rmSync(dir, { recursive: true, force: true });
    this.options.log?.('backup_deleted', { id });
    return true;
  }

  /** Copies a backup folder to a user-chosen location (export / off-machine copy). */
  exportBackup(id: string, targetParentDir: string): string {
    const dir = this.resolveBackupDir(id);
    if (!dir) throw new Error('Backup não encontrado');
    const target = join(targetParentDir, `AI-MANSION-backup-${basename(dir)}`);
    if (existsSync(target)) throw new Error(`Destino já existe: ${target}`);
    cpSync(dir, target, { recursive: true });
    return target;
  }

  /** Imports a backup folder (e.g. from another disk) after validating it. */
  importBackup(sourceDir: string): BackupValidationResult {
    const check = this.validateBackupAt(sourceDir);
    if (!check.ok || !check.manifest) return check;
    const id = `${new Date().toISOString().replace(/[:.]/g, '-')}_imported_${randomUUID().slice(0, 8)}`;
    const target = join(this.paths.backupsDir, id);
    cpSync(sourceDir, target, { recursive: true });
    const manifest = { ...check.manifest, id, kind: 'imported' as const };
    writeFileSync(join(target, MANIFEST), JSON.stringify(manifest, null, 2));
    return { ...check, id, manifest };
  }

  private validateBackupAt(dir: string): BackupValidationResult {
    return this.validateBackup(resolve(dir));
  }

  // -------------------------------------------------------------------------
  // Restore (two-phase)
  // -------------------------------------------------------------------------

  async requestRestore(
    id: string,
    opts: { confirm: string; restoreCredentials?: boolean }
  ): Promise<RestoreRequestResult> {
    if (opts.confirm !== 'RESTAURAR') {
      return {
        ok: false,
        restartRequired: false,
        error: 'Confirmação ausente: digite RESTAURAR para confirmar a restauração',
      };
    }
    const validation = this.validateBackup(id);
    if (!validation.ok || !validation.manifest) {
      return {
        ok: false,
        restartRequired: false,
        error: 'Backup inválido',
        problems: validation.problems,
      };
    }
    // Safety net: current state is backed up (with credentials) before anything changes.
    const safety = await this.createBackup('pre-restore', {
      label: `Antes de restaurar ${validation.manifest.id}`,
      includeCredentials: true,
    });
    const dir = this.resolveBackupDir(id);
    writeFileSync(
      join(this.paths.userData, PENDING_RESTORE),
      JSON.stringify(
        {
          backupId: validation.manifest.id,
          backupDir: dir,
          restoreCredentials: Boolean(opts.restoreCredentials),
          safetyBackupId: safety.id,
          requestedAt: Date.now(),
        },
        null,
        2
      )
    );
    this.options.log?.('restore_requested', { id: validation.manifest.id, safety: safety.id });
    return { ok: true, restartRequired: true, safetyBackupId: safety.id };
  }

  hasPendingRestore(): boolean {
    return existsSync(join(this.paths.userData, PENDING_RESTORE));
  }

  cancelPendingRestore(): boolean {
    const p = join(this.paths.userData, PENDING_RESTORE);
    if (!existsSync(p)) return false;
    rmSync(p, { force: true });
    return true;
  }

  /**
   * Called at startup BEFORE the database is opened. Swaps the database and
   * settings with the pending backup. On any failure the previous files are
   * put back and the outcome is recorded for the UI.
   */
  applyPendingRestore(): PendingRestoreOutcome | null {
    const pendingPath = join(this.paths.userData, PENDING_RESTORE);
    if (!existsSync(pendingPath)) return null;
    let pending: {
      backupId: string;
      backupDir: string;
      restoreCredentials?: boolean;
      safetyBackupId?: string;
    };
    try {
      pending = JSON.parse(readFileSync(pendingPath, 'utf8')) as typeof pending;
    } catch {
      rmSync(pendingPath, { force: true });
      return this.recordOutcome({
        backupId: 'unknown',
        appliedAt: Date.now(),
        ok: false,
        error: 'restore-pending.json ilegível',
      });
    }
    rmSync(pendingPath, { force: true });

    const validation = this.validateBackup(pending.backupDir);
    if (!validation.ok) {
      return this.recordOutcome({
        backupId: pending.backupId,
        appliedAt: Date.now(),
        ok: false,
        error: `Backup inválido: ${validation.problems.join('; ')}`,
        safetyBackupId: pending.safetyBackupId ?? null,
      });
    }

    const rollbackDir = join(this.paths.userData, `restore-rollback-${Date.now()}`);
    const moved: Array<{ from: string; to: string }> = [];
    const moveAside = (file: string) => {
      if (!existsSync(file)) return;
      mkdirSync(rollbackDir, { recursive: true });
      const to = join(rollbackDir, basename(file));
      renameSync(file, to);
      moved.push({ from: file, to });
    };

    try {
      for (const suffix of ['', '-wal', '-shm']) moveAside(`${this.paths.dbPath}${suffix}`);
      mkdirSync(dirname(this.paths.dbPath), { recursive: true });
      copyFileSync(join(pending.backupDir, DB_FILE), this.paths.dbPath);

      const settingsSrc = join(pending.backupDir, 'config', 'settings.json');
      if (existsSync(settingsSrc)) {
        const settingsDst = join(this.paths.configDir, 'settings.json');
        moveAside(settingsDst);
        mkdirSync(this.paths.configDir, { recursive: true });
        copyFileSync(settingsSrc, settingsDst);
      }

      const godotSrc = join(pending.backupDir, 'godot');
      if (existsSync(godotSrc)) {
        mkdirSync(this.paths.godotUserDir, { recursive: true });
        for (const rel of walkFiles(godotSrc)) {
          copyFileSync(join(godotSrc, rel), join(this.paths.godotUserDir, rel));
        }
      }

      const secretsSrc = join(pending.backupDir, 'secrets');
      if (pending.restoreCredentials && existsSync(secretsSrc)) {
        mkdirSync(this.paths.secretsDir, { recursive: true });
        for (const rel of walkFiles(secretsSrc)) {
          copyFileSync(join(secretsSrc, rel), join(this.paths.secretsDir, rel));
        }
      }

      // Sanity check: the restored DB must open.
      const db = new Database(this.paths.dbPath, { fileMustExist: true });
      db.pragma('quick_check');
      db.close();

      rmSync(rollbackDir, { recursive: true, force: true });
      this.options.log?.('restore_applied', { id: pending.backupId });
      return this.recordOutcome({
        backupId: pending.backupId,
        appliedAt: Date.now(),
        ok: true,
        safetyBackupId: pending.safetyBackupId ?? null,
      });
    } catch (err) {
      // Roll back to the files that were in place before.
      for (const suffix of ['', '-wal', '-shm']) {
        rmSync(`${this.paths.dbPath}${suffix}`, { force: true });
      }
      for (const m of moved.reverse()) {
        try {
          rmSync(m.from, { force: true });
          renameSync(m.to, m.from);
        } catch {
          // leave rollbackDir in place for manual recovery
        }
      }
      return this.recordOutcome({
        backupId: pending.backupId,
        appliedAt: Date.now(),
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        safetyBackupId: pending.safetyBackupId ?? null,
      });
    }
  }

  readLastRestoreOutcome(): PendingRestoreOutcome | null {
    const p = join(this.paths.userData, RESTORE_OUTCOME);
    if (!existsSync(p)) return null;
    try {
      return JSON.parse(readFileSync(p, 'utf8')) as PendingRestoreOutcome;
    } catch {
      return null;
    }
  }

  private recordOutcome(outcome: PendingRestoreOutcome): PendingRestoreOutcome {
    try {
      writeFileSync(join(this.paths.userData, RESTORE_OUTCOME), JSON.stringify(outcome, null, 2));
    } catch {
      // non-fatal
    }
    return outcome;
  }

  // -------------------------------------------------------------------------
  // History export
  // -------------------------------------------------------------------------

  exportHistory(
    targetDir: string,
    format: HistoryExportFormat,
    filter: { characterId?: string } = {}
  ): HistoryExportResult {
    const db = this.requireDb().raw;
    const sessions = (
      filter.characterId
        ? db
            .prepare(
              'SELECT id, character_id, title, created_at, updated_at FROM sessions WHERE character_id = ? ORDER BY created_at ASC'
            )
            .all(filter.characterId)
        : db
            .prepare(
              'SELECT id, character_id, title, created_at, updated_at FROM sessions ORDER BY created_at ASC'
            )
            .all()
    ) as Array<{
      id: string;
      character_id: string;
      title: string | null;
      created_at: number;
      updated_at: number;
    }>;
    const messageStmt = db.prepare(
      'SELECT role, content, timestamp FROM conversations WHERE session_id = ? ORDER BY timestamp ASC'
    );
    const characters = new Map(
      (
        db.prepare('SELECT id, name FROM characters').all() as Array<{ id: string; name: string }>
      ).map(c => [c.id, c.name])
    );

    let messageCount = 0;
    const exported = sessions.map(s => {
      const messages = messageStmt.all(s.id) as Array<{
        role: string;
        content: string;
        timestamp: number;
      }>;
      messageCount += messages.length;
      return {
        sessionId: s.id,
        characterId: s.character_id,
        characterName: characters.get(s.character_id) ?? s.character_id,
        title: s.title,
        createdAt: new Date(s.created_at).toISOString(),
        updatedAt: new Date(s.updated_at).toISOString(),
        messages: messages.map(m => ({
          role: m.role,
          content: m.content,
          timestamp: new Date(m.timestamp).toISOString(),
        })),
      };
    });

    mkdirSync(targetDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const suffix = filter.characterId
      ? `-${filter.characterId.replace(/[^A-Za-z0-9_-]/g, '')}`
      : '';
    const file = join(
      targetDir,
      `ai-mansion-historico${suffix}-${stamp}.${format === 'json' ? 'json' : 'md'}`
    );
    if (format === 'json') {
      writeFileSync(
        file,
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            appVersion: this.options.appVersion,
            sessions: exported,
          },
          null,
          2
        )
      );
    } else {
      const lines: string[] = [
        `# AI MANSION — histórico de conversas`,
        '',
        `Exportado em ${new Date().toLocaleString('pt-BR')} (versão ${this.options.appVersion})`,
        '',
      ];
      for (const s of exported) {
        lines.push(`## ${s.characterName} — ${s.title ?? s.sessionId}`, '');
        lines.push(`Sessão \`${s.sessionId}\`, criada em ${s.createdAt}`, '');
        for (const m of s.messages) {
          const who = m.role === 'user' ? 'Master' : s.characterName;
          lines.push(`**${who}** (${m.timestamp}):`, '', m.content, '');
        }
      }
      writeFileSync(file, lines.join('\n'));
    }
    this.options.log?.('history_exported', {
      file,
      sessions: exported.length,
      messages: messageCount,
    });
    return { ok: true, path: file, sessions: exported.length, messages: messageCount };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private requireDb(): MansionDatabase {
    if (!this.options.database) throw new Error('Database not available');
    return this.options.database;
  }

  private resolveBackupDir(idOrPath: string): string | null {
    if (isSafeId(idOrPath)) {
      const dir = join(this.paths.backupsDir, idOrPath);
      return existsSync(dir) ? dir : null;
    }
    const abs = resolve(idOrPath);
    return existsSync(join(abs, MANIFEST)) ? abs : null;
  }

  private readManifest(dir: string): BackupManifest | null {
    try {
      const m = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8')) as BackupManifest;
      return (m.format as string) === 'ai-mansion-backup' && Array.isArray(m.files) ? m : null;
    } catch {
      return null;
    }
  }

  private toSummary(dir: string, m: BackupManifest): BackupSummary {
    return {
      id: basename(dir),
      kind: m.kind,
      label: m.label,
      createdAt: m.createdAt,
      appVersion: m.appVersion,
      schemaVersion: m.schemaVersion,
      sizeBytes: m.files.reduce((n, f) => n + f.sizeBytes, 0),
      includesCredentials: m.includesCredentials,
      path: dir,
      stats: m.stats,
    };
  }

  private readSchemaVersion(dbFile: string): number {
    try {
      const db = new Database(dbFile, { readonly: true });
      try {
        const row = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as {
          v: number | null;
        };
        return row.v ?? 0;
      } finally {
        db.close();
      }
    } catch {
      return 0;
    }
  }

  private readStats(dbFile: string): BackupManifest['stats'] {
    const stats = { characters: 0, sessions: 0, messages: 0, tasks: 0 };
    try {
      const db = new Database(dbFile, { readonly: true });
      try {
        const count = (table: string) =>
          (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
        stats.characters = count('characters');
        stats.sessions = count('sessions');
        stats.messages = count('conversations');
        stats.tasks = count('tasks');
      } finally {
        db.close();
      }
    } catch {
      // keep zeros
    }
    return stats;
  }

  private pruneAutomatic(): void {
    const auto = this.listBackups().filter(b => AUTO_KINDS.includes(b.kind));
    for (const b of auto.slice(this.keepAutomatic)) {
      this.deleteBackup(b.id);
    }
  }
}
