/** Workflow agenda persistence (v13): queued topics and the per-workflow switch. */

import type Database from 'better-sqlite3';
import type { AgendaItem, AgendaItemStatus, AgendaSettings } from '@shared/types';

interface ItemRow {
  id: string;
  workflow_id: string;
  topic: string;
  briefing: string;
  status: string;
  position: number;
  project_id: string | null;
  workflow_run_id: string | null;
  created_at: number;
  updated_at: number;
  started_at: number | null;
  finished_at: number | null;
}

function hydrate(r: ItemRow): AgendaItem {
  return {
    id: r.id,
    workflowId: r.workflow_id,
    topic: r.topic,
    briefing: r.briefing,
    status: r.status as AgendaItemStatus,
    position: r.position,
    projectId: r.project_id ?? undefined,
    workflowRunId: r.workflow_run_id ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    startedAt: r.started_at ?? undefined,
    finishedAt: r.finished_at ?? undefined,
  };
}

export class AgendaRepository {
  constructor(private readonly db: Database.Database) {}

  listItems(workflowId?: string): AgendaItem[] {
    const rows = (
      workflowId
        ? this.db
            .prepare('SELECT * FROM workflow_agenda_items WHERE workflow_id = ? ORDER BY position')
            .all(workflowId)
        : this.db.prepare('SELECT * FROM workflow_agenda_items ORDER BY position').all()
    ) as ItemRow[];
    return rows.map(hydrate);
  }

  getItem(id: string): AgendaItem | null {
    const row = this.db.prepare('SELECT * FROM workflow_agenda_items WHERE id = ?').get(id) as
      ItemRow | undefined;
    return row ? hydrate(row) : null;
  }

  nextPosition(workflowId: string): number {
    const row = this.db
      .prepare('SELECT MAX(position) AS p FROM workflow_agenda_items WHERE workflow_id = ?')
      .get(workflowId) as { p: number | null };
    return (row.p ?? 0) + 1;
  }

  saveItem(item: AgendaItem): AgendaItem {
    const saved = { ...item, updatedAt: Date.now() };
    this.db
      .prepare(
        `INSERT INTO workflow_agenda_items (
           id, workflow_id, topic, briefing, status, position, project_id, workflow_run_id,
           created_at, updated_at, started_at, finished_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           topic = excluded.topic, briefing = excluded.briefing, status = excluded.status,
           position = excluded.position, project_id = excluded.project_id,
           workflow_run_id = excluded.workflow_run_id, updated_at = excluded.updated_at,
           started_at = excluded.started_at, finished_at = excluded.finished_at`
      )
      .run(
        saved.id,
        saved.workflowId,
        saved.topic,
        saved.briefing,
        saved.status,
        saved.position,
        saved.projectId ?? null,
        saved.workflowRunId ?? null,
        saved.createdAt,
        saved.updatedAt,
        saved.startedAt ?? null,
        saved.finishedAt ?? null
      );
    return saved;
  }

  saveItems(items: readonly AgendaItem[]): void {
    this.db.transaction(() => items.forEach(i => this.saveItem(i)))();
  }

  deleteItem(id: string): boolean {
    return this.db.prepare('DELETE FROM workflow_agenda_items WHERE id = ?').run(id).changes > 0;
  }

  getSettings(workflowId: string): AgendaSettings {
    const row = this.db
      .prepare('SELECT enabled, paused_reason FROM workflow_agendas WHERE workflow_id = ?')
      .get(workflowId) as { enabled: number; paused_reason: string | null } | undefined;
    return {
      workflowId,
      enabled: row?.enabled === 1,
      pausedReason: row?.paused_reason ?? undefined,
    };
  }

  saveSettings(settings: AgendaSettings): void {
    this.db
      .prepare(
        `INSERT INTO workflow_agendas (workflow_id, enabled, paused_reason, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(workflow_id) DO UPDATE SET enabled = excluded.enabled,
           paused_reason = excluded.paused_reason, updated_at = excluded.updated_at`
      )
      .run(
        settings.workflowId,
        settings.enabled ? 1 : 0,
        settings.pausedReason ?? null,
        Date.now()
      );
  }
}
