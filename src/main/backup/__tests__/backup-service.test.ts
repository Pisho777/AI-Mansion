import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MansionDatabase } from '../../persistence/database';
import { BackupService, type BackupServicePaths } from '../backup-service';

function makePaths(root: string): BackupServicePaths {
  const paths: BackupServicePaths = {
    userData: root,
    backupsDir: join(root, 'backups'),
    dbPath: join(root, 'data', 'ai-mansion.sqlite'),
    configDir: join(root, 'config'),
    godotUserDir: join(root, 'godot'),
    secretsDir: join(root, 'secrets'),
  };
  for (const d of [paths.backupsDir, join(root, 'data'), paths.configDir, paths.godotUserDir]) {
    mkdirSync(d, { recursive: true });
  }
  return paths;
}

function seedConversation(db: MansionDatabase, content: string): void {
  db.seedDefaultCharacters();
  db.createSessionRecord({ id: 'sess-1', characterId: 'mock', agentId: 'mock', title: 'Teste' });
  db.appendConversationMessage({
    id: `msg-${content}`,
    sessionId: 'sess-1',
    characterId: 'mock',
    role: 'user',
    content,
    timestamp: Date.now(),
  });
}

function countMessages(dbPath: string): number {
  const db = new MansionDatabase(dbPath);
  try {
    const row = db.raw.prepare('SELECT COUNT(*) AS n FROM conversations').get() as {
      n: number;
    };
    return row.n;
  } finally {
    db.close();
  }
}

describe('BackupService', () => {
  let root: string;
  let paths: BackupServicePaths;
  let db: MansionDatabase;
  let service: BackupService;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'aim-backup-'));
    paths = makePaths(root);
    db = new MansionDatabase(paths.dbPath);
    seedConversation(db, 'primeira mensagem');
    writeFileSync(join(paths.configDir, 'settings.json'), JSON.stringify({ theme: 'dark' }));
    writeFileSync(join(paths.godotUserDir, 'godot_state.json'), JSON.stringify({ pets: 1 }));
    service = new BackupService({ paths, appVersion: '1.0.0', database: db });
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      /* already closed */
    }
    rmSync(root, { recursive: true, force: true });
  });

  it('creates a hashed backup with database, settings and Godot state, and validates it', async () => {
    const backup = await service.createBackup('manual', { label: 'antes do teste' });
    expect(existsSync(join(backup.path, 'ai-mansion.sqlite'))).toBe(true);
    expect(existsSync(join(backup.path, 'config', 'settings.json'))).toBe(true);
    expect(existsSync(join(backup.path, 'godot', 'godot_state.json'))).toBe(true);
    expect(backup.includesCredentials).toBe(false);
    expect(service.listBackups().map(b => b.id)).toContain(backup.id);

    const validation = service.validateBackup(backup.id);
    expect(validation.problems).toEqual([]);
    expect(validation.ok).toBe(true);
  });

  it('detects a tampered backup through its sha256 manifest', async () => {
    const backup = await service.createBackup('manual');
    writeFileSync(join(backup.path, 'config', 'settings.json'), '{"theme":"tampered"}');
    const validation = service.validateBackup(backup.id);
    expect(validation.ok).toBe(false);
    expect(validation.problems.join(' ')).toMatch(/settings\.json/);
  });

  it('refuses a restore without the typed confirmation', async () => {
    const backup = await service.createBackup('manual');
    const res = await service.requestRestore(backup.id, { confirm: 'sim' });
    expect(res.ok).toBe(false);
    expect(service.hasPendingRestore()).toBe(false);
  });

  it('restores in two phases (request, then apply before the DB opens) with a safety backup', async () => {
    const backup = await service.createBackup('manual');
    db.appendConversationMessage({
      id: 'msg-after',
      sessionId: 'sess-1',
      characterId: 'mock',
      role: 'assistant',
      content: 'mensagem posterior ao backup',
      timestamp: Date.now(),
    });
    writeFileSync(join(paths.configDir, 'settings.json'), JSON.stringify({ theme: 'light' }));

    const req = await service.requestRestore(backup.id, { confirm: 'RESTAURAR' });
    expect(req.ok).toBe(true);
    expect(req.restartRequired).toBe(true);
    expect(service.hasPendingRestore()).toBe(true);
    expect(service.listBackups().some(b => b.kind === 'pre-restore')).toBe(true);

    db.close(); // simulates the app restart
    const startup = new BackupService({ paths, appVersion: '1.0.0' });
    const outcome = startup.applyPendingRestore();
    expect(outcome?.ok).toBe(true);
    expect(startup.hasPendingRestore()).toBe(false);
    expect(countMessages(paths.dbPath)).toBe(1);
    expect(JSON.parse(readFileSync(join(paths.configDir, 'settings.json'), 'utf8'))).toEqual({
      theme: 'dark',
    });
    expect(startup.readLastRestoreOutcome()?.backupId).toBe(backup.id);
  });

  it('rolls back to the current data when the backup database is corrupt at apply time', async () => {
    const backup = await service.createBackup('manual');
    await service.requestRestore(backup.id, { confirm: 'RESTAURAR' });
    db.close();
    // Corrupts the backup after the request was validated.
    writeFileSync(join(backup.path, 'ai-mansion.sqlite'), 'not a sqlite database');

    const startup = new BackupService({ paths, appVersion: '1.0.0' });
    const outcome = startup.applyPendingRestore();
    expect(outcome?.ok).toBe(false);
    expect(countMessages(paths.dbPath)).toBe(1); // original data kept
  });

  it('exports conversation history as JSON and Markdown', () => {
    const out = join(root, 'export');
    const json = service.exportHistory(out, 'json');
    expect(json.ok).toBe(true);
    expect(json.messages).toBe(1);
    const parsed = JSON.parse(readFileSync(json.path as string, 'utf8')) as {
      sessions: Array<{ messages: Array<{ content: string }> }>;
    };
    expect(parsed.sessions[0]?.messages[0]?.content).toBe('primeira mensagem');

    const md = service.exportHistory(out, 'markdown', { characterId: 'mock' });
    expect(md.ok).toBe(true);
    expect(readFileSync(md.path as string, 'utf8')).toContain('primeira mensagem');
  });

  it('prunes old automatic backups but keeps manual ones', async () => {
    const small = new BackupService({ paths, appVersion: '1.0.0', database: db, keepAutomatic: 2 });
    const manual = await small.createBackup('manual');
    for (let i = 0; i < 4; i += 1) await small.createBackup('automatic');
    const list = small.listBackups();
    expect(list.filter(b => b.kind === 'automatic')).toHaveLength(2);
    expect(list.some(b => b.id === manual.id)).toBe(true);
  });
});
