/**
 * Autonomous Operations persistence — AI MANSION (OPS-AUTO, migration v12)
 * Versioned task contracts, independent validation results, Supervisor incidents, operational
 * memory and the Supervisor checkpoint. Writes are append-only except incident status and the
 * checkpoint, so the history of decisions is never rewritten.
 */

import type Database from 'better-sqlite3';
import type {
  ContractValidationResult,
  IncidentStatus,
  OperationalMemoryEntry,
  OperationalMemoryKind,
  OperationalMemoryScope,
  OperationsIncident,
  TaskContract,
} from '@shared/types';
import { generateUUID } from '@shared/utils';

type Row = Record<string, unknown>;

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Corrupted row: never crash the Supervisor because of one bad record.
    return fallback;
  }
}

export class OperationsRepository {
  constructor(private readonly db: Database.Database) {}

  // --------------------------------------------------------------------------
  // Contracts (versioned, append-only)
  // --------------------------------------------------------------------------

  saveContractVersion(contract: TaskContract): TaskContract {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO task_contracts (task_id, version, reason, data_json, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        contract.taskId,
        contract.version,
        contract.changeReason,
        JSON.stringify(contract),
        contract.updatedAt
      );
    return contract;
  }

  getLatestContract(taskId: string): TaskContract | null {
    const row = this.db
      .prepare(
        'SELECT data_json FROM task_contracts WHERE task_id = ? ORDER BY version DESC LIMIT 1'
      )
      .get(taskId) as Row | undefined;
    return row ? parseJson<TaskContract | null>(row.data_json, null) : null;
  }

  listContractVersions(taskId: string): TaskContract[] {
    const rows = this.db
      .prepare('SELECT data_json FROM task_contracts WHERE task_id = ? ORDER BY version ASC')
      .all(taskId) as Row[];
    return rows
      .map(r => parseJson<TaskContract | null>(r.data_json, null))
      .filter((c): c is TaskContract => c !== null);
  }

  // --------------------------------------------------------------------------
  // Independent validation results
  // --------------------------------------------------------------------------

  appendValidation(result: ContractValidationResult): string {
    const id = generateUUID();
    this.db
      .prepare(
        `INSERT INTO contract_validations (id, task_id, contract_version, execution_id, status, data_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        result.taskId,
        result.contractVersion,
        result.executionId ?? null,
        result.status,
        JSON.stringify(result),
        result.checkedAt
      );
    return id;
  }

  listValidations(taskId: string, limit = 50): ContractValidationResult[] {
    const rows = this.db
      .prepare(
        'SELECT data_json FROM contract_validations WHERE task_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?'
      )
      .all(taskId, limit) as Row[];
    return rows
      .map(r => parseJson<ContractValidationResult | null>(r.data_json, null))
      .filter((v): v is ContractValidationResult => v !== null);
  }

  // --------------------------------------------------------------------------
  // Incidents (idempotent by dedupe key)
  // --------------------------------------------------------------------------

  /** Insert unless an incident with the same dedupe key exists; returns the stored one. */
  upsertIncident(
    incident: Omit<OperationsIncident, 'id' | 'detectedAt' | 'updatedAt'> & { id?: string }
  ): { incident: OperationsIncident; created: boolean } {
    const existing = this.getIncidentByKey(incident.dedupeKey);
    if (existing) return { incident: existing, created: false };
    const now = Date.now();
    const full: OperationsIncident = {
      ...incident,
      id: incident.id ?? generateUUID(),
      detectedAt: now,
      updatedAt: now,
    };
    this.writeIncident(full);
    return { incident: full, created: true };
  }

  updateIncident(id: string, patch: Partial<OperationsIncident>): OperationsIncident | null {
    const current = this.getIncident(id);
    if (!current) return null;
    const next: OperationsIncident = { ...current, ...patch, id, updatedAt: Date.now() };
    if (
      (next.status === 'resolved' || next.status === 'escalated') &&
      next.resolvedAt === undefined
    ) {
      next.resolvedAt = next.updatedAt;
    }
    this.writeIncident(next);
    return next;
  }

  private writeIncident(i: OperationsIncident): void {
    this.db
      .prepare(
        `INSERT INTO operations_incidents (id, dedupe_key, scope_id, channel_id, project_id, workflow_run_id,
           task_id, kind, failure_class, severity, status, data_json, detected_at, updated_at, resolved_at)
         VALUES (@id, @dedupe_key, @scope_id, @channel_id, @project_id, @workflow_run_id, @task_id, @kind,
           @failure_class, @severity, @status, @data_json, @detected_at, @updated_at, @resolved_at)
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, failure_class = excluded.failure_class,
           severity = excluded.severity, data_json = excluded.data_json, updated_at = excluded.updated_at,
           resolved_at = excluded.resolved_at`
      )
      .run({
        id: i.id,
        dedupe_key: i.dedupeKey,
        scope_id: i.scopeId,
        channel_id: i.channelId ?? null,
        project_id: i.projectId ?? null,
        workflow_run_id: i.workflowRunId ?? null,
        task_id: i.taskId ?? null,
        kind: i.kind,
        failure_class: i.failureClass ?? null,
        severity: i.severity,
        status: i.status,
        data_json: JSON.stringify(i),
        detected_at: i.detectedAt,
        updated_at: i.updatedAt,
        resolved_at: i.resolvedAt ?? null,
      });
  }

  getIncident(id: string): OperationsIncident | null {
    const row = this.db
      .prepare('SELECT data_json FROM operations_incidents WHERE id = ?')
      .get(id) as Row | undefined;
    return row ? parseJson<OperationsIncident | null>(row.data_json, null) : null;
  }

  getIncidentByKey(dedupeKey: string): OperationsIncident | null {
    const row = this.db
      .prepare('SELECT data_json FROM operations_incidents WHERE dedupe_key = ?')
      .get(dedupeKey) as Row | undefined;
    return row ? parseJson<OperationsIncident | null>(row.data_json, null) : null;
  }

  listIncidents(
    filter: {
      status?: IncidentStatus[];
      taskId?: string;
      workflowRunId?: string;
      limit?: number;
    } = {}
  ): OperationsIncident[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.status && filter.status.length > 0) {
      where.push(`status IN (${filter.status.map(() => '?').join(',')})`);
      params.push(...filter.status);
    }
    if (filter.taskId) {
      where.push('task_id = ?');
      params.push(filter.taskId);
    }
    if (filter.workflowRunId) {
      where.push('workflow_run_id = ?');
      params.push(filter.workflowRunId);
    }
    const sql = `SELECT data_json FROM operations_incidents ${
      where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    } ORDER BY detected_at DESC, rowid DESC LIMIT ?`;
    params.push(filter.limit ?? 500);
    return (this.db.prepare(sql).all(...params) as Row[])
      .map(r => parseJson<OperationsIncident | null>(r.data_json, null))
      .filter((i): i is OperationsIncident => i !== null);
  }

  countRecoveriesForRun(workflowRunId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM operations_incidents
         WHERE workflow_run_id = ? AND json_extract(data_json, '$.decision.action') IS NOT NULL
           AND json_extract(data_json, '$.decision.action') NOT IN ('escalate', 'none')
           AND status IN ('recovering', 'resolved')`
      )
      .get(workflowRunId) as { n: number };
    return row.n;
  }

  // --------------------------------------------------------------------------
  // Operational memory (append-only)
  // --------------------------------------------------------------------------

  remember(entry: Omit<OperationalMemoryEntry, 'id' | 'createdAt'>): OperationalMemoryEntry {
    const full: OperationalMemoryEntry = { ...entry, id: generateUUID(), createdAt: Date.now() };
    this.db
      .prepare(
        `INSERT INTO operational_memory (id, scope_kind, scope_id, kind, mem_key, data_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        full.id,
        full.scopeKind,
        full.scopeId,
        full.kind,
        full.key,
        JSON.stringify(full.data),
        full.createdAt
      );
    return full;
  }

  recall(filter: {
    scopeKind?: OperationalMemoryScope;
    scopeId?: string;
    kind?: OperationalMemoryKind | OperationalMemoryKind[];
    key?: string;
    limit?: number;
  }): OperationalMemoryEntry[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.scopeKind) {
      where.push('scope_kind = ?');
      params.push(filter.scopeKind);
    }
    if (filter.scopeId) {
      where.push('scope_id = ?');
      params.push(filter.scopeId);
    }
    if (filter.kind) {
      const kinds = Array.isArray(filter.kind) ? filter.kind : [filter.kind];
      where.push(`kind IN (${kinds.map(() => '?').join(',')})`);
      params.push(...kinds);
    }
    if (filter.key) {
      where.push('mem_key = ?');
      params.push(filter.key);
    }
    params.push(filter.limit ?? 200);
    const rows = this.db
      .prepare(
        `SELECT * FROM operational_memory ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY created_at DESC, rowid DESC LIMIT ?`
      )
      .all(...params) as Row[];
    return rows.map(r => ({
      id: r.id as string,
      scopeKind: r.scope_kind as OperationalMemoryScope,
      scopeId: r.scope_id as string,
      kind: r.kind as OperationalMemoryKind,
      key: r.mem_key as string,
      data: parseJson<Record<string, unknown>>(r.data_json, {}),
      createdAt: r.created_at as number,
    }));
  }

  // --------------------------------------------------------------------------
  // Supervisor checkpoint
  // --------------------------------------------------------------------------

  getState<T>(key: string, fallback: T): T {
    const row = this.db
      .prepare('SELECT value_json FROM supervisor_state WHERE key = ?')
      .get(key) as Row | undefined;
    return row ? parseJson<T>(row.value_json, fallback) : fallback;
  }

  setState(key: string, value: unknown): void {
    this.db
      .prepare(
        `INSERT INTO supervisor_state (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run(key, JSON.stringify(value), Date.now());
  }

  /** Executions started since `since` for the given scope (null channel = global scope). */
  countExecutionsSince(since: number, channelId: string | null): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM orchestration_executions e
         JOIN tasks t ON t.id = e.task_id
         WHERE e.started_at >= ? AND ${channelId ? 't.channel_id = ?' : 't.channel_id IS NULL'}`
      )
      .get(...(channelId ? [since, channelId] : [since])) as { n: number };
    return row.n;
  }
}
