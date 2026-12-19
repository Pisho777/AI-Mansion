/**
 * Quota repository — AI MANSION
 * Last valid quota reading per signed-in account, plus a short history of readings that changed.
 * Snapshots are validated on the way in and on the way out: a row that no longer matches the
 * contract is ignored instead of reaching the screen.
 */

import type Database from 'better-sqlite3';
import type { AccountQuotaSnapshot } from '@shared/types';
import { accountQuotaSnapshotSchema } from '@shared/schemas';

/** Readings kept per account; enough to see the last days of change, never an unbounded log. */
export const QUOTA_HISTORY_LIMIT = 200;

export interface QuotaHistoryEntry {
  recordedAt: number;
  snapshot: AccountQuotaSnapshot;
}

/** What makes two readings different: values, not the time they were read. */
export function quotaFingerprint(snapshot: AccountQuotaSnapshot): string {
  return JSON.stringify({
    plan: snapshot.plan?.tier ?? snapshot.plan?.name ?? null,
    limits: snapshot.limits.map(l => [
      l.id,
      l.usedPercent ?? null,
      l.resetsAt ?? null,
      !!l.inactive,
    ]),
  });
}

function parse(json: string): AccountQuotaSnapshot | null {
  try {
    const result = accountQuotaSnapshotSchema.safeParse(JSON.parse(json));
    return result.success ? (result.data as AccountQuotaSnapshot) : null;
  } catch {
    return null;
  }
}

export class QuotaRepository {
  constructor(private readonly db: Database.Database) {}

  listSnapshots(): Array<{ accountKey: string; snapshot: AccountQuotaSnapshot }> {
    const rows = this.db
      .prepare('SELECT account_key, data_json FROM account_quota_snapshots')
      .all() as Array<{ account_key: string; data_json: string }>;
    return rows.flatMap(row => {
      const snapshot = parse(row.data_json);
      return snapshot ? [{ accountKey: row.account_key, snapshot }] : [];
    });
  }

  getSnapshot(accountKey: string): AccountQuotaSnapshot | null {
    const row = this.db
      .prepare('SELECT data_json FROM account_quota_snapshots WHERE account_key = ?')
      .get(accountKey) as { data_json: string } | undefined;
    return row ? parse(row.data_json) : null;
  }

  /** Saves the reading and, when its values changed, appends it to the capped history. */
  saveSnapshot(accountKey: string, snapshot: AccountQuotaSnapshot, now = Date.now()): void {
    const valid = accountQuotaSnapshotSchema.parse(snapshot) as AccountQuotaSnapshot;
    const json = JSON.stringify(valid);
    const fingerprint = quotaFingerprint(valid);
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO account_quota_snapshots (account_key, provider_id, data_json, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(account_key) DO UPDATE SET
             provider_id = excluded.provider_id,
             data_json = excluded.data_json,
             updated_at = excluded.updated_at`
        )
        .run(accountKey, valid.providerId, json, now);

      if (valid.status === 'stale' || valid.status === 'error') return;
      const last = this.db
        .prepare(
          `SELECT fingerprint FROM account_quota_history
           WHERE account_key = ? ORDER BY id DESC LIMIT 1`
        )
        .get(accountKey) as { fingerprint: string } | undefined;
      if (last?.fingerprint === fingerprint) return;
      this.db
        .prepare(
          `INSERT INTO account_quota_history (account_key, fingerprint, data_json, recorded_at)
           VALUES (?, ?, ?, ?)`
        )
        .run(accountKey, fingerprint, json, now);
      this.db
        .prepare(
          `DELETE FROM account_quota_history
           WHERE account_key = ? AND id NOT IN (
             SELECT id FROM account_quota_history WHERE account_key = ?
             ORDER BY id DESC LIMIT ?
           )`
        )
        .run(accountKey, accountKey, QUOTA_HISTORY_LIMIT);
    });
    tx();
  }

  listHistory(accountKey: string, limit = 50): QuotaHistoryEntry[] {
    const rows = this.db
      .prepare(
        `SELECT data_json, recorded_at FROM account_quota_history
         WHERE account_key = ? ORDER BY id DESC LIMIT ?`
      )
      .all(accountKey, Math.min(QUOTA_HISTORY_LIMIT, Math.max(1, limit))) as Array<{
      data_json: string;
      recorded_at: number;
    }>;
    return rows.flatMap(row => {
      const snapshot = parse(row.data_json);
      return snapshot ? [{ recordedAt: row.recorded_at, snapshot }] : [];
    });
  }

  deleteSnapshot(accountKey: string): void {
    this.db.prepare('DELETE FROM account_quota_snapshots WHERE account_key = ?').run(accountKey);
  }
}
