import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveAppPaths } from '../app-paths';
import {
  GodotProcessManager,
  resolveGodotRuntime,
  GODOT_EXECUTABLE_NAME,
  GODOT_PACK_NAME,
} from '../godot-process-manager';
import { migrateLegacyGodotUserData, LEGACY_GODOT_PROJECT_DIR } from '../godot-user-data';
import { MansionDatabase } from '../../persistence/database';

const tmpDirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'aim-rt-'));
  tmpDirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('resolveAppPaths', () => {
  it('keeps mutable data under %APPDATA%/ai-mansion, never in the install dir (packaged)', () => {
    const p = resolveAppPaths({
      isPackaged: true,
      appDataDir: 'C:\\Users\\u\\AppData\\Roaming',
      documentsDir: 'C:\\Users\\u\\Documents',
      resourcesPath: 'C:\\Program Files\\AI MANSION\\resources',
      env: {},
    });
    expect(p.userData).toBe(join('C:\\Users\\u\\AppData\\Roaming', 'ai-mansion'));
    expect(p.dbPath.startsWith(p.userData)).toBe(true);
    expect(p.logsDir.startsWith(p.userData)).toBe(true);
    expect(p.backupsDir.startsWith(p.userData)).toBe(true);
    expect(p.dbPath.includes('Program Files')).toBe(false);
    expect(p.workspaceRoot).toBe(join('C:\\Users\\u\\Documents', 'AI MANSION Workspace'));
    expect(p.godotDir).toBe(join('C:\\Program Files\\AI MANSION\\resources', 'godot'));
    expect(p.godotUserDir).toBe(join('C:\\Users\\u\\AppData\\Roaming', 'ai-mansion', 'godot'));
  });

  it('honours AI_MANSION_USER_DATA and AI_MANSION_WORKSPACE overrides', () => {
    const p = resolveAppPaths({
      isPackaged: true,
      appDataDir: 'C:\\A',
      resourcesPath: 'C:\\R',
      env: { AI_MANSION_USER_DATA: 'D:\\data', AI_MANSION_WORKSPACE: 'D:\\ws' },
    });
    expect(p.userData).toBe('D:\\data');
    expect(p.workspaceRoot).toBe('D:\\ws');
    expect(p.bridgeDiscoveryFile).toBe(join('D:\\data', 'bridge-connection.json'));
  });

  it('uses the repository as workspace in dev', () => {
    const p = resolveAppPaths({
      isPackaged: false,
      appDataDir: 'C:\\A',
      devRoot: 'D:\\repo',
      env: {},
    });
    expect(p.workspaceRoot).toBe('D:\\repo');
    expect(p.godotDir).toBe(join('D:\\repo', 'godot'));
  });
});

describe('resolveGodotRuntime', () => {
  it('requires both the runtime binary and the pack when packaged', () => {
    const dir = tmp();
    expect(resolveGodotRuntime({ isPackaged: true, godotDir: dir })).toBeNull();
    writeFileSync(join(dir, GODOT_EXECUTABLE_NAME), '');
    expect(resolveGodotRuntime({ isPackaged: true, godotDir: dir })).toBeNull();
    writeFileSync(join(dir, GODOT_PACK_NAME), '');
    const rt = resolveGodotRuntime({ isPackaged: true, godotDir: dir });
    expect(rt?.kind).toBe('packaged');
    expect(rt?.args).toEqual(['--main-pack', join(dir, GODOT_PACK_NAME)]);
  });

  it('never falls back to developer paths in a packaged build', () => {
    const rt = resolveGodotRuntime({
      isPackaged: true,
      godotDir: 'Z:\\missing',
      env: { AI_MANSION_GODOT_PATH: 'C:\\godot.exe' },
      exists: p => p === 'C:\\godot.exe',
    });
    expect(rt).toBeNull();
  });

  it('uses editor + project in dev when no export exists', () => {
    const rt = resolveGodotRuntime({
      isPackaged: false,
      godotDir: 'D:\\repo\\godot',
      env: { AI_MANSION_GODOT_PATH: 'C:\\godot.exe' },
      exists: p => p === 'C:\\godot.exe' || p.endsWith('project.godot'),
    });
    expect(rt?.kind).toBe('editor-project');
    expect(rt?.args).toEqual(['--path', 'D:\\repo\\godot']);
  });
});

class FakeChild extends EventEmitter {
  pid = Math.floor(Math.random() * 10000) + 1;
  exitCode: number | null = null;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill(): boolean {
    this.exit(0);
    return true;
  }
  exit(code: number): void {
    this.exitCode = code;
    this.emit('exit', code);
  }
}

describe('GodotProcessManager', () => {
  const runtime = { kind: 'packaged' as const, executable: 'godot.exe', args: [], cwd: '.' };

  it('reports a clean exit (user closed the mansion) without restarting', () => {
    const spawned: FakeChild[] = [];
    let clean = 0;
    const mgr = new GodotProcessManager({
      runtime,
      logsDir: tmp(),
      env: {},
      spawnFn: () => {
        const c = new FakeChild();
        spawned.push(c);
        setImmediate(() => c.emit('spawn'));
        return c as unknown as ChildProcess;
      },
      onCleanExit: () => (clean += 1),
    });
    expect(mgr.start()).toBe(true);
    spawned[0]?.exit(0);
    expect(clean).toBe(1);
    expect(mgr.getStatus().state).toBe('stopped');
    expect(spawned).toHaveLength(1);
  });

  it('restarts after crashes, switches to the compatibility renderer and gives up', async () => {
    const spawned: Array<{ child: FakeChild; args: string[] }> = [];
    let gaveUp = false;
    const mgr = new GodotProcessManager({
      runtime,
      logsDir: tmp(),
      env: {},
      maxRestarts: 2,
      spawnFn: (_cmd, args) => {
        const c = new FakeChild();
        spawned.push({ child: c, args });
        return c as unknown as ChildProcess;
      },
      onGaveUp: () => (gaveUp = true),
    });
    mgr.start();
    spawned[0]?.child.exit(1);
    expect(mgr.getStatus().state).toBe('restarting');
    await new Promise(r => setTimeout(r, 1100));
    expect(spawned).toHaveLength(2);
    spawned[1]?.child.exit(1);
    expect(mgr.getStatus().compatibilityRenderer).toBe(true);
    await new Promise(r => setTimeout(r, 2100));
    expect(spawned).toHaveLength(3);
    expect(spawned[2]?.args).toContain('gl_compatibility');
    spawned[2]?.child.exit(1);
    expect(gaveUp).toBe(true);
    expect(mgr.getStatus().state).toBe('failed');
  }, 10_000);

  it('asks the client to exit through the bridge before forcing it', async () => {
    let asked = 0;
    let child: FakeChild | null = null;
    const mgr = new GodotProcessManager({
      runtime,
      logsDir: tmp(),
      env: {},
      stopGraceMs: 500,
      spawnFn: () => {
        child = new FakeChild();
        return child as unknown as ChildProcess;
      },
      requestGracefulExit: () => {
        asked += 1;
        setTimeout(() => child?.exit(0), 20);
        return true;
      },
    });
    mgr.start();
    await mgr.stop();
    expect(asked).toBe(1);
    expect(mgr.getStatus().state).toBe('stopped');
  });

  it('marks the runtime as failed when no Godot binary is available', () => {
    const mgr = new GodotProcessManager({ runtime: null, logsDir: tmp(), env: {} });
    expect(mgr.isAvailable()).toBe(false);
    expect(mgr.start()).toBe(false);
    expect(mgr.getStatus().state).toBe('failed');
  });
});

describe('migrateLegacyGodotUserData', () => {
  it('copies legacy files once without overwriting newer ones', () => {
    const appData = tmp();
    const legacy = join(appData, 'Godot', 'app_userdata', LEGACY_GODOT_PROJECT_DIR);
    mkdirSync(legacy, { recursive: true });
    writeFileSync(join(legacy, 'godot_state.json'), '{"legacy":true}');
    writeFileSync(join(legacy, 'audio_settings.json'), '{"legacy":true}');
    const target = join(appData, 'ai-mansion', 'godot');
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'audio_settings.json'), '{"new":true}');

    expect(migrateLegacyGodotUserData(appData, target)).toBe(true);
    expect(readdirSync(target).sort()).toEqual(
      ['.migrated-from-legacy', 'audio_settings.json', 'godot_state.json'].sort()
    );
    expect(migrateLegacyGodotUserData(appData, target)).toBe(false);
  });
});

describe('MansionDatabase startup safety', () => {
  it('snapshots an existing database before applying pending migrations', () => {
    const dir = tmp();
    const dbPath = join(dir, 'data', 'ai-mansion.sqlite');
    const first = new MansionDatabase(dbPath);
    first.seedDefaultCharacters();
    // Simulate an older schema: forget the newest migration record.
    first.raw
      .prepare(
        'DELETE FROM schema_migrations WHERE version = (SELECT MAX(version) FROM schema_migrations)'
      )
      .run();
    first.close();

    // Re-applying the last migration may fail on ALTER TABLE ... ADD COLUMN; the
    // snapshot must exist regardless and the original file must remain intact.
    const backups = join(dir, 'backups');
    let db: MansionDatabase | null = null;
    try {
      db = new MansionDatabase(dbPath, { preMigrationBackupDir: backups });
    } catch {
      // acceptable for this synthetic downgrade
    }
    const files = existsSync(backups) ? readdirSync(backups) : [];
    expect(files.some(f => f.startsWith('ai-mansion-pre-migration-'))).toBe(true);
    db?.close();
    expect(existsSync(dbPath)).toBe(true);
  });

  it('refuses to open a corrupted file instead of recreating it', () => {
    const dir = tmp();
    const dbPath = join(dir, 'broken.sqlite');
    writeFileSync(dbPath, Buffer.alloc(8192, 7));
    expect(() => new MansionDatabase(dbPath)).toThrow();
    expect(existsSync(dbPath)).toBe(true);
  });
});
