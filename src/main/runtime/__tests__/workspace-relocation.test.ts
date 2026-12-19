import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveAppPaths } from '../app-paths';
import { readWorkspaceConfig, saveWorkspaceConfig } from '../workspace-config';
import { copyVerified, replacePath, rewriteStoredPaths } from '../workspace-relocation';

const FROM = 'C:\\Users\\ana\\Documents\\AI MANSION Workspace';
const TO = 'D:\\AI MANSION Workspace';

describe('replacePath', () => {
  it('keeps the separator style of plain text, JSON, nested JSON and forward slashes', () => {
    expect(replacePath(`Pasta: ${FROM}\\Canal A.`, FROM, TO)).toBe(`Pasta: ${TO}\\Canal A.`);
    const json = JSON.stringify({ dir: `${FROM}\\Canal A` });
    expect(JSON.parse(replacePath(json, FROM, TO))).toEqual({ dir: `${TO}\\Canal A` });
    const nested = JSON.stringify({ body: json });
    const back = JSON.parse(replacePath(nested, FROM, TO)) as { body: string };
    expect(JSON.parse(back.body)).toEqual({ dir: `${TO}\\Canal A` });
    expect(replacePath('c:/users/ana/documents/AI MANSION Workspace/x.png', FROM, TO)).toBe(
      'D:/AI MANSION Workspace/x.png'
    );
  });

  it('leaves other folders alone', () => {
    for (const text of [`${FROM}2\\a`, `${FROM}-antigo`, 'C:\\Users\\ana\\Documents\\Outra']) {
      expect(replacePath(text, FROM, TO)).toBe(text);
    }
  });
});

describe('rewriteStoredPaths', () => {
  it('updates records and prompt hashes but not the audit trail', () => {
    const db = new Database(':memory:');
    db.exec(`
      CREATE TABLE organizational_agents (id TEXT PRIMARY KEY, data_json TEXT);
      CREATE TABLE prompt_versions (id TEXT PRIMARY KEY, content TEXT, content_hash TEXT);
      CREATE TABLE audit_logs (id TEXT PRIMARY KEY, payload TEXT);
    `);
    const data = JSON.stringify({ workingDirectory: `${FROM}\\Canal A` });
    db.prepare('INSERT INTO organizational_agents VALUES (?, ?)').run('a', data);
    db.prepare('INSERT INTO prompt_versions VALUES (?, ?, ?)').run('p', `Use ${FROM}`, 'velho');
    db.prepare('INSERT INTO audit_logs VALUES (?, ?)').run('l', data);

    expect(rewriteStoredPaths(db, FROM, TO)).toBe(2);
    const agent = db.prepare('SELECT data_json AS j FROM organizational_agents').get() as {
      j: string;
    };
    expect(JSON.parse(agent.j)).toEqual({ workingDirectory: `${TO}\\Canal A` });
    expect(db.prepare('SELECT content, content_hash FROM prompt_versions').get()).toEqual({
      content: `Use ${TO}`,
      content_hash: createHash('sha256').update(`Use ${TO}`).digest('hex'),
    });
    expect(db.prepare('SELECT payload FROM audit_logs').get()).toEqual({ payload: data });
    db.close();
  });
});

describe('workspace folder', () => {
  let base: string;
  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'aim-ws-'));
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it('copies and checks files, and refuses when the destination has a different one', async () => {
    const from = join(base, 'a');
    const to = join(base, 'b');
    mkdirSync(join(from, 'video'), { recursive: true });
    writeFileSync(join(from, 'video', 'final.mp4'), 'conteudo');
    await expect(copyVerified(from, to)).resolves.toEqual({ files: 1 });
    writeFileSync(join(to, 'video', 'final.mp4'), 'diferente');
    await expect(copyVerified(from, to)).rejects.toThrow(/não confere/);
    expect(readFileSync(join(to, 'video', 'final.mp4'), 'utf8')).toBe('diferente');
    expect(existsSync(join(from, 'video', 'final.mp4'))).toBe(true);
  });

  it('uses the saved folder, and the default when the file is broken or the drive is gone', () => {
    const paths = () =>
      resolveAppPaths({
        isPackaged: true,
        appDataDir: base,
        documentsDir: join(base, 'Documents'),
        resourcesPath: base,
        env: {},
      });
    const standard = join(base, 'Documents', 'AI MANSION Workspace');
    expect(paths().workspaceRoot).toBe(standard);
    expect(paths().channelWorkspacesRoot).toBe(join(base, 'ai-mansion', 'channel-workspaces'));

    const config = paths().configDir;
    const chosen = join(base, 'Escolhida');
    saveWorkspaceConfig(config, { workspaceRoot: chosen });
    expect(paths().workspaceRoot).toBe(chosen);
    expect(paths().libraryDir).toBe(join(chosen, 'Biblioteca'));
    expect(paths().channelWorkspacesRoot).toBe(join(base, 'Escolhida - Canais'));

    mkdirSync(join(base, 'ai-mansion', 'channel-workspaces'));
    expect(paths().channelWorkspacesRoot).toBe(join(base, 'ai-mansion', 'channel-workspaces'));

    if (process.platform === 'win32') {
      const gone = 'BEFGHIJKLMNOPQRSTUVWXYZ'
        .split('')
        .map(l => `${l}:\\`)
        .find(root => !existsSync(root) && parse(base).root.toUpperCase() !== root);
      saveWorkspaceConfig(config, { workspaceRoot: `${gone}x` });
      expect(paths().workspaceRoot).toBe(standard);
    }
    writeFileSync(join(config, 'workspace.json'), '{ quebrado');
    expect(readWorkspaceConfig(config)).toEqual({ workspaceRoot: '', programsDir: '' });
    expect(paths().workspaceRoot).toBe(standard);
  });
});
