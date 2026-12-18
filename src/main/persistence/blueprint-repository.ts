/**
 * Blueprint persistence — AI MANSION
 * Visual layout, organization structure versions, administrative change log and governance
 * policy (migration v11). Organization entities themselves stay in OrganizationRepository.
 */

import type Database from 'better-sqlite3';
import type {
  BlueprintChangeRecord,
  BlueprintNodeLayout,
  GovernancePolicy,
  OrganizationStructureSnapshot,
  OrganizationVersionSummary,
} from '@shared/types';
import { generateUUID } from '@shared/utils';

export function defaultGovernancePolicy(scopeId: string): GovernancePolicy {
  return {
    scopeId,
    // Spec §7.2 mode 1: AIs may only propose until the Master enables more.
    autonomyMode: 'disabled',
    permissions: {},
    budget: {
      maxAgentsCreatedPerDay: 5,
      maxDelegationDepth: 3,
      maxRetries: 2,
      maxRevisions: 2,
      preferEconomicalModels: true,
      fallbackPolicy: 'ask_master',
      allowedModels: [],
      blockedModels: [],
    },
    updatedAt: 0,
  };
}

function countSnapshot(s: OrganizationStructureSnapshot): OrganizationVersionSummary['counts'] {
  return {
    departments: s.departments.length,
    roles: s.roles.length,
    agents: s.agents.length,
    workflows: s.workflows.length,
  };
}

export class BlueprintRepository {
  constructor(private readonly db: Database.Database) {}

  // --------------------------------------------------------------------------
  // Layout
  // --------------------------------------------------------------------------

  getLayout(layoutScope: string): Map<string, BlueprintNodeLayout> {
    const rows = this.db
      .prepare('SELECT * FROM blueprint_layouts WHERE scope_id = ?')
      .all(layoutScope) as Array<Record<string, unknown>>;
    const map = new Map<string, BlueprintNodeLayout>();
    for (const r of rows) {
      map.set(r.node_key as string, {
        x: r.x as number,
        y: r.y as number,
        ...(typeof r.width === 'number' ? { width: r.width } : {}),
        ...(typeof r.height === 'number' ? { height: r.height } : {}),
        ...(r.collapsed ? { collapsed: true } : {}),
        ...(typeof r.group_key === 'string' ? { groupKey: r.group_key } : {}),
      });
    }
    return map;
  }

  saveLayout(
    layoutScope: string,
    positions: Array<{ nodeKey: string } & BlueprintNodeLayout>
  ): void {
    const stmt = this.db.prepare(
      `INSERT INTO blueprint_layouts (scope_id, node_key, x, y, width, height, collapsed, group_key, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(scope_id, node_key) DO UPDATE SET
         x = excluded.x, y = excluded.y, width = excluded.width, height = excluded.height,
         collapsed = excluded.collapsed, group_key = excluded.group_key, updated_at = excluded.updated_at`
    );
    const now = Date.now();
    this.db.transaction(() => {
      for (const p of positions) {
        stmt.run(
          layoutScope,
          p.nodeKey,
          p.x,
          p.y,
          p.width ?? null,
          p.height ?? null,
          p.collapsed ? 1 : 0,
          p.groupKey ?? null,
          now
        );
      }
    })();
  }

  deleteLayoutNodes(layoutScope: string, nodeKeys: string[]): void {
    const stmt = this.db.prepare(
      'DELETE FROM blueprint_layouts WHERE scope_id = ? AND node_key = ?'
    );
    for (const key of nodeKeys) stmt.run(layoutScope, key);
  }

  // --------------------------------------------------------------------------
  // Versions
  // --------------------------------------------------------------------------

  currentVersion(scopeId: string): number {
    const row = this.db
      .prepare('SELECT MAX(version) AS v FROM organization_versions WHERE scope_id = ?')
      .get(scopeId) as { v: number | null };
    return row.v ?? 0;
  }

  insertVersion(input: {
    scopeId: string;
    authorType: OrganizationVersionSummary['authorType'];
    authorId: string;
    summary: string;
    snapshot: OrganizationStructureSnapshot;
    restoredFromVersionId?: string;
  }): OrganizationVersionSummary {
    const version = this.currentVersion(input.scopeId) + 1;
    const record: OrganizationVersionSummary = {
      id: generateUUID(),
      scopeId: input.scopeId,
      version,
      authorType: input.authorType,
      authorId: input.authorId,
      summary: input.summary,
      ...(input.restoredFromVersionId
        ? { restoredFromVersionId: input.restoredFromVersionId }
        : {}),
      createdAt: Date.now(),
      counts: countSnapshot(input.snapshot),
    };
    this.db
      .prepare(
        `INSERT INTO organization_versions
           (id, scope_id, version, author_type, author_id, summary, snapshot_json, restored_from_version_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.scopeId,
        record.version,
        record.authorType,
        record.authorId,
        record.summary,
        JSON.stringify(input.snapshot),
        input.restoredFromVersionId ?? null,
        record.createdAt
      );
    return record;
  }

  listVersions(scopeId: string, limit = 100): OrganizationVersionSummary[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM organization_versions WHERE scope_id = ? ORDER BY version DESC LIMIT ?'
      )
      .all(scopeId, limit) as Array<Record<string, unknown>>;
    return rows.map(r => this.hydrateVersion(r).summary);
  }

  getVersion(
    versionId: string
  ): { summary: OrganizationVersionSummary; snapshot: OrganizationStructureSnapshot } | null {
    const row = this.db
      .prepare('SELECT * FROM organization_versions WHERE id = ?')
      .get(versionId) as Record<string, unknown> | undefined;
    return row ? this.hydrateVersion(row) : null;
  }

  private hydrateVersion(r: Record<string, unknown>): {
    summary: OrganizationVersionSummary;
    snapshot: OrganizationStructureSnapshot;
  } {
    const snapshot = JSON.parse(r.snapshot_json as string) as OrganizationStructureSnapshot;
    return {
      snapshot,
      summary: {
        id: r.id as string,
        scopeId: r.scope_id as string,
        version: r.version as number,
        authorType: r.author_type as OrganizationVersionSummary['authorType'],
        authorId: r.author_id as string,
        summary: r.summary as string,
        ...(typeof r.restored_from_version_id === 'string'
          ? { restoredFromVersionId: r.restored_from_version_id }
          : {}),
        createdAt: r.created_at as number,
        counts: countSnapshot(snapshot),
      },
    };
  }

  // --------------------------------------------------------------------------
  // Change log
  // --------------------------------------------------------------------------

  insertChanges(records: BlueprintChangeRecord[]): void {
    const stmt = this.db.prepare(
      `INSERT INTO organization_changes
         (id, scope_id, version_id, batch_id, actor_type, actor_id, requested_by, entity_type, entity_id,
          operation, before_json, after_json, justification, approval_id, result, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const c of records) {
      stmt.run(
        c.id,
        c.scopeId,
        c.versionId ?? null,
        c.batchId,
        c.actorType,
        c.actorId,
        c.requestedBy ?? null,
        c.entityType,
        c.entityId,
        c.operation,
        c.before === undefined ? null : JSON.stringify(c.before),
        c.after === undefined ? null : JSON.stringify(c.after),
        c.justification ?? null,
        c.approvalId ?? null,
        c.result,
        c.createdAt
      );
    }
  }

  listChanges(
    scopeId: string,
    filter: { batchId?: string; actorType?: 'master' | 'ai'; limit?: number } = {}
  ): BlueprintChangeRecord[] {
    const clauses = ['scope_id = ?'];
    const args: unknown[] = [scopeId];
    if (filter.batchId) {
      clauses.push('batch_id = ?');
      args.push(filter.batchId);
    }
    if (filter.actorType) {
      clauses.push('actor_type = ?');
      args.push(filter.actorType);
    }
    args.push(filter.limit ?? 200);
    const rows = this.db
      .prepare(
        `SELECT * FROM organization_changes WHERE ${clauses.join(' AND ')}
          ORDER BY created_at DESC, rowid DESC LIMIT ?`
      )
      .all(...args) as Array<Record<string, unknown>>;
    return rows.map(r => ({
      id: r.id as string,
      scopeId: r.scope_id as string,
      ...(typeof r.version_id === 'string' ? { versionId: r.version_id } : {}),
      batchId: r.batch_id as string,
      actorType: r.actor_type as 'master' | 'ai',
      actorId: r.actor_id as string,
      ...(typeof r.requested_by === 'string' ? { requestedBy: r.requested_by } : {}),
      entityType: r.entity_type as BlueprintChangeRecord['entityType'],
      entityId: r.entity_id as string,
      operation: r.operation as string,
      before:
        typeof r.before_json === 'string'
          ? (JSON.parse(r.before_json) as Record<string, unknown> | null)
          : null,
      after:
        typeof r.after_json === 'string'
          ? (JSON.parse(r.after_json) as Record<string, unknown> | null)
          : null,
      ...(typeof r.justification === 'string' ? { justification: r.justification } : {}),
      ...(typeof r.approval_id === 'string' ? { approvalId: r.approval_id } : {}),
      result: r.result as BlueprintChangeRecord['result'],
      ...(typeof r.reverted_by_batch_id === 'string'
        ? { revertedByBatchId: r.reverted_by_batch_id }
        : {}),
      createdAt: r.created_at as number,
    }));
  }

  markBatchReverted(batchId: string, revertedByBatchId: string): void {
    this.db
      .prepare('UPDATE organization_changes SET reverted_by_batch_id = ? WHERE batch_id = ?')
      .run(revertedByBatchId, batchId);
  }

  /** Agents created by AIs in a scope since `since` (budget: maxAgentsCreatedPerDay). */
  countAiCreatedAgentsSince(scopeId: string, since: number): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM organization_changes
          WHERE scope_id = ? AND actor_type = 'ai' AND entity_type = 'agent'
            AND operation = 'create' AND result = 'applied' AND created_at >= ?`
      )
      .get(scopeId, since) as { n: number };
    return row.n;
  }

  // --------------------------------------------------------------------------
  // Governance
  // --------------------------------------------------------------------------

  getPolicy(scopeId: string): GovernancePolicy {
    const row = this.db
      .prepare('SELECT data_json FROM governance_policies WHERE scope_id = ?')
      .get(scopeId) as { data_json: string } | undefined;
    const base = defaultGovernancePolicy(scopeId);
    if (!row) return base;
    const stored = JSON.parse(row.data_json) as Partial<GovernancePolicy>;
    return {
      ...base,
      ...stored,
      scopeId,
      permissions: { ...base.permissions, ...(stored.permissions ?? {}) },
      budget: { ...base.budget, ...(stored.budget ?? {}) },
    };
  }

  savePolicy(policy: GovernancePolicy): GovernancePolicy {
    const record = { ...policy, updatedAt: Date.now() };
    this.db
      .prepare(
        `INSERT INTO governance_policies (scope_id, data_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(scope_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
      )
      .run(record.scopeId, JSON.stringify(record), record.updatedAt);
    return record;
  }
}
