/**
 * Activity repository — OBS-ACTIVITY-01.
 * Persisted, ordered agent activity timeline (table `agent_activity_events`, migration v15).
 * `id` deduplicates; `sequence` (AUTOINCREMENT) is the global order used for replay.
 */

import type Database from 'better-sqlite3';
import {
  ACTIVITY_DEFAULT_LIMIT,
  ACTIVITY_MAX_LIMIT,
  type AgentActivityEvent,
  type AgentActivityFileRef,
  type AgentActivityQuery,
} from '@shared/types/activity';

/** Rows kept in total; older rows are pruned in batches. Enough for weeks of normal use. */
export const ACTIVITY_RETENTION_ROWS = 50_000;
const PRUNE_EVERY_INSERTS = 500;

interface ActivityRow {
  sequence: number;
  id: string;
  timestamp: number;
  kind: string;
  status: string;
  profile_id: string | null;
  character_id: string | null;
  agent_id: string | null;
  provider_kind: string | null;
  session_id: string | null;
  execution_session_id: string | null;
  run_id: string | null;
  task_id: string | null;
  execution_id: string | null;
  channel_id: string | null;
  tool_name: string | null;
  tool_call_id: string | null;
  duration_ms: number | null;
  exit_code: number | null;
  files_json: string;
  cwd: string | null;
  summary: string;
  reliability: string;
}

function parseFiles(json: string): AgentActivityFileRef[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap(f =>
      f && typeof f === 'object' && typeof (f as AgentActivityFileRef).path === 'string'
        ? [
            {
              path: (f as AgentActivityFileRef).path,
              op: (f as Partial<AgentActivityFileRef>).op ?? 'unknown',
            },
          ]
        : []
    );
  } catch {
    return [];
  }
}

function toEvent(row: ActivityRow): AgentActivityEvent {
  return {
    id: row.id,
    sequence: row.sequence,
    timestamp: row.timestamp,
    kind: row.kind as AgentActivityEvent['kind'],
    status: row.status as AgentActivityEvent['status'],
    profileId: row.profile_id,
    characterId: row.character_id,
    agentId: row.agent_id,
    providerKind: row.provider_kind,
    sessionId: row.session_id,
    executionSessionId: row.execution_session_id,
    runId: row.run_id,
    taskId: row.task_id,
    executionId: row.execution_id,
    channelId: row.channel_id,
    toolName: row.tool_name,
    toolCallId: row.tool_call_id,
    durationMs: row.duration_ms,
    exitCode: row.exit_code,
    files: parseFiles(row.files_json),
    cwd: row.cwd,
    summary: row.summary,
    reliability: row.reliability as AgentActivityEvent['reliability'],
  };
}

export type ActivityInsert = Omit<AgentActivityEvent, 'sequence'>;

export class ActivityRepository {
  private insertsSincePrune = 0;

  constructor(private readonly db: Database.Database) {}

  getById(id: string): AgentActivityEvent | null {
    const row = this.db.prepare('SELECT * FROM agent_activity_events WHERE id = ?').get(id) as
      ActivityRow | undefined;
    return row ? toEvent(row) : null;
  }

  /** Insert a new event. Returns null when the id already exists (duplicate). */
  insert(event: ActivityInsert): AgentActivityEvent | null {
    const info = this.db
      .prepare(
        `INSERT OR IGNORE INTO agent_activity_events (
          id, timestamp, kind, status, profile_id, character_id, agent_id, provider_kind,
          session_id, execution_session_id, run_id, task_id, execution_id, channel_id,
          tool_name, tool_call_id, duration_ms, exit_code, files_json, cwd, summary, reliability
        ) VALUES (
          @id, @timestamp, @kind, @status, @profileId, @characterId, @agentId, @providerKind,
          @sessionId, @executionSessionId, @runId, @taskId, @executionId, @channelId,
          @toolName, @toolCallId, @durationMs, @exitCode, @filesJson, @cwd, @summary, @reliability
        )`
      )
      .run({ ...event, filesJson: JSON.stringify(event.files) });
    if (info.changes === 0) return null;
    this.maybePrune();
    return { ...event, sequence: Number(info.lastInsertRowid) };
  }

  /**
   * Enrich an existing event (e.g. a tool start that first arrived with only its name).
   * Keeps the original sequence and timestamp. Returns the updated event, or null if nothing
   * changed.
   */
  enrich(
    id: string,
    patch: { summary?: string; files?: AgentActivityFileRef[]; cwd?: string | null }
  ): AgentActivityEvent | null {
    const current = this.getById(id);
    if (!current) return null;
    const summary =
      patch.summary && patch.summary.length > current.summary.length
        ? patch.summary
        : current.summary;
    const files =
      patch.files && patch.files.length > current.files.length ? patch.files : current.files;
    const cwd = current.cwd ?? patch.cwd ?? null;
    if (summary === current.summary && files === current.files && cwd === current.cwd) return null;
    this.db
      .prepare('UPDATE agent_activity_events SET summary = ?, files_json = ?, cwd = ? WHERE id = ?')
      .run(summary, JSON.stringify(files), cwd, id);
    return { ...current, summary, files, cwd };
  }

  list(query: AgentActivityQuery): AgentActivityEvent[] {
    const where: string[] = [];
    const params: Record<string, unknown> = {};
    const add = (col: string, key: keyof AgentActivityQuery) => {
      const v = query[key];
      if (typeof v === 'string' && v.length > 0) {
        where.push(`${col} = @${key}`);
        params[key] = v;
      }
    };
    add('profile_id', 'profileId');
    add('character_id', 'characterId');
    add('session_id', 'sessionId');
    add('task_id', 'taskId');
    add('execution_id', 'executionId');
    add('channel_id', 'channelId');
    const limit = Math.max(
      1,
      Math.min(ACTIVITY_MAX_LIMIT, Math.floor(query.limit ?? ACTIVITY_DEFAULT_LIMIT))
    );
    params.limit = limit;
    if (typeof query.sinceSequence === 'number') {
      where.push('sequence > @sinceSequence');
      params.sinceSequence = query.sinceSequence;
      const sql = `SELECT * FROM agent_activity_events ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY sequence ASC LIMIT @limit`;
      return (this.db.prepare(sql).all(params) as ActivityRow[]).map(toEvent);
    }
    if (typeof query.beforeSequence === 'number') {
      where.push('sequence < @beforeSequence');
      params.beforeSequence = query.beforeSequence;
    }
    // Latest page, returned ascending.
    const sql = `SELECT * FROM agent_activity_events ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY sequence DESC LIMIT @limit`;
    return (this.db.prepare(sql).all(params) as ActivityRow[]).map(toEvent).reverse();
  }

  latestSequence(): number {
    const row = this.db.prepare('SELECT MAX(sequence) AS s FROM agent_activity_events').get() as {
      s: number | null;
    };
    return row.s ?? 0;
  }

  private maybePrune(): void {
    this.insertsSincePrune += 1;
    if (this.insertsSincePrune < PRUNE_EVERY_INSERTS) return;
    this.insertsSincePrune = 0;
    this.db
      .prepare(
        'DELETE FROM agent_activity_events WHERE sequence <= (SELECT MAX(sequence) FROM agent_activity_events) - ?'
      )
      .run(ACTIVITY_RETENTION_ROWS);
  }
}
