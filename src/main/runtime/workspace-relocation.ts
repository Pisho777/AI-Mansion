/**
 * Moves the workspace to another folder: copies, checks every file by hash and rewrites the
 * stored paths. The old folder is never deleted here.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { cp, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type Database from 'better-sqlite3';

async function listFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true, recursive: true });
  return entries
    .filter(e => e.isFile())
    .map(e => relative(root, join(e.parentPath, e.name)))
    .sort();
}

function hashFile(file: string): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', chunk => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolvePromise(hash.digest('hex')));
  });
}

/** Copies without replacing anything different at the destination; throws when a file differs. */
export async function copyVerified(from: string, to: string): Promise<{ files: number }> {
  if (!existsSync(from)) return { files: 0 };
  await cp(from, to, { recursive: true, force: false, errorOnExist: false });
  const files = await listFiles(from);
  for (const file of files) {
    const target = join(to, file);
    if (!existsSync(target) || (await hashFile(join(from, file))) !== (await hashFile(target))) {
      throw new Error(`A cópia não confere em "${file}". Nada foi alterado na pasta original.`);
    }
  }
  return { files: files.length };
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Replaces a folder path inside free text or (nested) JSON, keeping the separator style found:
 * `C:\a`, `C:\\a`, `C:\\\\a` or `C:/a`. `C:\ab` is not a match for `C:\a`.
 */
export function replacePath(text: string, from: string, to: string): string {
  const parts = (p: string): string[] => p.split(/[\\/]+/).filter(Boolean);
  const source = parts(from);
  if (source.length < 2) return text;
  const sep = '(\\\\{1,16}|/)';
  const pattern = new RegExp(
    `${escapeRegExp(source[0]!)}${sep}${source.slice(1).map(escapeRegExp).join('(?:\\\\{1,16}|/)')}(?![\\p{L}\\p{N}_-])`,
    'giu'
  );
  return text.replace(pattern, (_m, used: string) => parts(to).join(used));
}

/** The audit trail stays as it was written. */
const UNTOUCHED_TABLES = new Set(['audit_logs', 'schema_migrations']);

export function rewriteStoredPaths(db: Database.Database, from: string, to: string): number {
  const quote = (name: string): string => `"${name.replace(/"/g, '""')}"`;
  const lastFolder =
    from
      .split(/[\\/]+/)
      .filter(Boolean)
      .pop() ?? from;
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>;
  let changed = 0;
  db.transaction(() => {
    for (const { name } of tables) {
      if (UNTOUCHED_TABLES.has(name)) continue;
      const columns = db.prepare(`PRAGMA table_info(${quote(name)})`).all() as Array<{
        name: string;
        type: string;
        pk: number;
      }>;
      for (const column of columns.filter(c => c.pk === 0 && /TEXT|JSON/i.test(c.type))) {
        const col = quote(column.name);
        const rows = db
          .prepare(
            `SELECT rowid AS id, ${col} AS value FROM ${quote(name)} WHERE instr(lower(${col}), lower(?)) > 0`
          )
          .all(lastFolder) as Array<{ id: number; value: unknown }>;
        const update = db.prepare(`UPDATE ${quote(name)} SET ${col} = ? WHERE rowid = ?`);
        for (const row of rows) {
          if (typeof row.value !== 'string') continue;
          const next = replacePath(row.value, from, to);
          if (next === row.value) continue;
          update.run(next, row.id);
          changed++;
          if (name === 'prompt_versions' && column.name === 'content') {
            db.prepare('UPDATE prompt_versions SET content_hash = ? WHERE rowid = ?').run(
              createHash('sha256').update(next, 'utf8').digest('hex'),
              row.id
            );
          }
        }
      }
    }
  })();
  return changed;
}
