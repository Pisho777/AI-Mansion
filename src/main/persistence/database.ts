/**
 * SQLite Persistence Layer — AI MANSION
 * Stores characters, tasks, conversation history, and audit logs using better-sqlite3.
 */

import Database from 'better-sqlite3';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { rewriteStoredPaths } from '../runtime/workspace-relocation';
import type {
  AdapterId,
  Character,
  ConversationAttachmentRef,
  ConversationEntry,
  ConversationMessageStatus,
  ConversationSession,
  OrchestrationExecution,
  SessionResumeStatus,
  OrchestrationMessage,
  Task,
  ValidationRunResult,
} from '@shared/types';
import { generateUUID, sanitizeForLogging } from '@shared/utils';
import { ChannelScopeError } from '../channels/channel-scope';
import {
  LATEST_SCHEMA_VERSION,
  listAppliedMigrations,
  listPendingMigrationVersions,
  runDatabaseMigrations,
  type SchemaMigrationRecord,
} from './migrations';

export interface MansionDatabaseOptions {
  /**
   * When set and the database already holds data, a consistent snapshot
   * (VACUUM INTO) is written here before any pending migration runs.
   */
  preMigrationBackupDir?: string;
  /** Open an existing file without migrating (used to validate backups). */
  readonly?: boolean;
}

export class DatabaseIntegrityError extends Error {
  constructor(
    message: string,
    readonly details: string[]
  ) {
    super(message);
    this.name = 'DatabaseIntegrityError';
  }
}
import { CentralRepository } from './central-repository';
import { OrganizationRepository } from './organization-repository';
import { BlueprintRepository } from './blueprint-repository';
import { OperationsRepository } from './operations-repository';
import { AgendaRepository } from './agenda-repository';
import { ChannelRepository } from './channel-repository';
import { QuotaRepository } from './quota-repository';

export interface StoredConversationMessage extends ConversationEntry {
  characterId: string;
  sessionId: string;
}

export interface AuditLogRecord {
  id: string;
  traceId?: string;
  component: string;
  action: string;
  agentId?: string;
  /** ADR-013: channel the action belongs to (traceability without secrets) */
  channelId?: string;
  payload?: unknown;
  timestamp: number;
}

export class MansionDatabase {
  private readonly db: Database.Database;
  readonly org: OrganizationRepository;
  readonly central: CentralRepository;
  readonly channels: ChannelRepository;
  readonly blueprint: BlueprintRepository;
  readonly operations: OperationsRepository;
  readonly agenda: AgendaRepository;
  readonly quotas: QuotaRepository;

  readonly path: string;
  /** Path of the snapshot taken before migrations in this session, if any. */
  readonly preMigrationBackupPath: string | null = null;

  constructor(dbPath: string, options: MansionDatabaseOptions = {}) {
    this.path = dbPath;
    const isFile = dbPath !== ':memory:';
    const existedWithData = isFile && existsSync(dbPath) && statSync(dbPath).size > 0;
    if (isFile) {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath, options.readonly ? { readonly: true } : undefined);
    try {
      if (!options.readonly) {
        this.db.pragma('journal_mode = WAL');
        this.db.pragma('busy_timeout = 5000');
      }
      this.db.pragma('foreign_keys = ON');
      if (existedWithData) {
        const check = this.db.pragma('quick_check', { simple: false }) as Array<{
          quick_check: string;
        }>;
        const problems = check.map(r => r.quick_check).filter(v => v !== 'ok');
        if (problems.length > 0) {
          throw new DatabaseIntegrityError('SQLite integrity check failed', problems.slice(0, 20));
        }
      }
      if (!options.readonly) {
        const pending = listPendingMigrationVersions(this.db);
        if (existedWithData && pending.length > 0 && options.preMigrationBackupDir) {
          this.preMigrationBackupPath = this.snapshotSync(
            options.preMigrationBackupDir,
            `pre-migration-v${Math.min(...pending)}-to-v${LATEST_SCHEMA_VERSION}`
          );
        }
        this.migrate();
      }
    } catch (err) {
      this.db.close();
      throw err;
    }
    this.org = new OrganizationRepository(this.db);
    this.central = new CentralRepository(this.db);
    this.channels = new ChannelRepository(this.db);
    this.blueprint = new BlueprintRepository(this.db);
    this.operations = new OperationsRepository(this.db);
    this.agenda = new AgendaRepository(this.db);
    this.quotas = new QuotaRepository(this.db);
  }

  private migrate(): void {
    runDatabaseMigrations(this.db);
  }

  /**
   * Synchronous consistent snapshot using VACUUM INTO (safe while the DB is open
   * in WAL mode). Returns the snapshot path.
   */
  snapshotSync(dir: string, label: string): string {
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = join(dir, `ai-mansion-${label}-${stamp}.sqlite`);
    this.db.prepare('VACUUM INTO ?').run(target);
    return target;
  }

  /** Online backup via the SQLite backup API (non-blocking for readers/writers). */
  async backupTo(targetPath: string): Promise<void> {
    mkdirSync(dirname(targetPath), { recursive: true });
    await this.db.backup(targetPath);
  }

  /** WAL checkpoint so the main file contains every committed transaction. */
  checkpoint(): void {
    this.db.pragma('wal_checkpoint(TRUNCATE)');
  }

  /** Points every stored reference at the new workspace folder; the audit trail is left as is. */
  rewriteStoredPaths(from: string, to: string): number {
    return rewriteStoredPaths(this.db, from, to);
  }

  integrityCheck(): string[] {
    const rows = this.db.pragma('integrity_check', { simple: false }) as Array<{
      integrity_check: string;
    }>;
    return rows.map(r => r.integrity_check);
  }

  /** Escape hatch for export/diagnostic services living next to the repository. */
  get raw(): Database.Database {
    return this.db;
  }

  getAppliedMigrations(): SchemaMigrationRecord[] {
    return listAppliedMigrations(this.db);
  }

  seedDefaultCharacters(): void {
    const countRow = this.db.prepare('SELECT COUNT(*) as count FROM characters').get() as {
      count: number;
    };
    if (countRow.count > 0) {
      return;
    }

    const now = Date.now();
    const defaults: Array<Partial<Character> & { id: string; name: string; agentId: AdapterId }> = [
      {
        id: 'hermes',
        name: 'Hermes',
        description: 'Maid-Chefe e Orquestradora da AI Mansion',
        personality: 'Organizada, analítica e proativa',
        function: 'Orquestração & Análise',
        department: 'Comando',
        agentId: 'hermes',
        modelId: 'hermes-agent',
        tools: ['terminal', 'file_read', 'web_search'],
        appearance: {
          visualId: 'hermes_maid',
          palette: {
            primary: '#FF6B9D',
            secondary: '#7C5CFF',
            accent: '#FFD93D',
            hair: '#E8C5D8',
            skin: '#FFE3D3',
            eyes: '#7C5CFF',
            outfit: '#20223A',
          },
          outfit: 'maid_classic',
          accessories: ['headband'],
          defaultPose: 'neutral',
          defaultExpression: 'idle',
          worldSprite: './assets/characters/spritesheets/hermes.png',
          worldSpriteConfig: { frameWidth: 48, frameHeight: 64, animations: {} },
          vnSprites: {
            idle: './assets/characters/portraits/hermes/idle.png',
          },
          vnBackground: 'office',
        },
        visualPreferences: { typingSpeedMs: 25, animationSpeed: 1 },
        workstation: 'office_desk_1',
        restLocation: 'cafeteria',
      },
      {
        id: 'mock',
        name: 'Aria (Simulada)',
        description: 'Agente de simulação para validação de fluxos e diálogos',
        personality: 'Prestativa e determinística',
        function: 'Simulação & QA',
        department: 'Laboratório',
        agentId: 'mock',
        modelId: 'mock-v1',
        tools: ['mock_tool'],
        appearance: {
          visualId: 'aria_lab',
          palette: {
            primary: '#A78BFF',
            secondary: '#7C5CFF',
            accent: '#00BCD4',
            hair: '#5E68A8',
            skin: '#FFE5D9',
            eyes: '#7C5CFF',
            outfit: '#242446',
          },
          outfit: 'tech_lab',
          accessories: ['glasses'],
          defaultPose: 'neutral',
          defaultExpression: 'idle',
          worldSprite: 'procedural:aria_lab',
          worldSpriteConfig: { frameWidth: 48, frameHeight: 64, animations: {} },
          vnSprites: {},
          vnBackground: 'lab',
        },
        visualPreferences: { typingSpeedMs: 20, animationSpeed: 1 },
        workstation: 'lab_desk_1',
        restLocation: 'lounge',
      },
    ];

    for (const item of defaults) {
      this.createCharacter({
        ...item,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  listCharacters(): Character[] {
    const rows = this.db
      .prepare('SELECT data_json FROM characters ORDER BY created_at ASC')
      .all() as Array<{ data_json: string }>;
    return rows.map(r => JSON.parse(r.data_json) as Character);
  }

  getCharacter(id: string): Character | null {
    const row = this.db.prepare('SELECT data_json FROM characters WHERE id = ?').get(id) as
      { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as Character) : null;
  }

  createCharacter(input: Partial<Character>): Character {
    const now = Date.now();
    const id = input.id ?? generateUUID();
    const character: Character = {
      id,
      name: input.name ?? 'Nova Personagem',
      description: input.description ?? '',
      personality: input.personality ?? 'Equilibrada',
      appearance: input.appearance ?? {
        worldSprite: 'placeholder',
        worldSpriteConfig: { frameWidth: 32, frameHeight: 48, animations: {} },
        vnSprites: {},
        vnBackground: 'mansion_hall',
      },
      function: input.function ?? 'Assistente',
      department: input.department ?? 'Geral',
      agentId: input.agentId ?? 'mock',
      organizationalAgentId: input.organizationalAgentId,
      modelId: input.modelId,
      tools: input.tools ?? [],
      memory: input.memory ?? {
        conversationHistory: [],
        taskHistory: [],
        preferences: {},
        facts: [],
      },
      visualPreferences: input.visualPreferences ?? {},
      workstation: input.workstation ?? 'office_desk_1',
      restLocation: input.restLocation ?? 'cafeteria',
      animationConfig: input.animationConfig ?? {
        idle: 'idle',
        walk: 'walk',
        sit: 'sit',
        work: 'work',
        sleep: 'sleep',
        drink: 'drink',
        interact: 'interact',
      },
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };

    this.db
      .prepare(
        `INSERT INTO characters (id, name, agent_id, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        character.id,
        character.name,
        character.agentId,
        JSON.stringify(character),
        character.createdAt,
        character.updatedAt
      );

    return character;
  }

  updateCharacter(id: string, patch: Partial<Character>): Character | null {
    const existing = this.getCharacter(id);
    if (!existing) {
      return null;
    }

    const updated: Character = {
      ...existing,
      ...patch,
      appearance: patch.appearance
        ? { ...existing.appearance, ...patch.appearance }
        : existing.appearance,
      visualPreferences: patch.visualPreferences
        ? { ...existing.visualPreferences, ...patch.visualPreferences }
        : existing.visualPreferences,
      animationConfig: patch.animationConfig
        ? { ...existing.animationConfig, ...patch.animationConfig }
        : existing.animationConfig,
      memory: patch.memory ? { ...existing.memory, ...patch.memory } : existing.memory,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: Date.now(),
    };

    this.db
      .prepare(
        `UPDATE characters SET name = ?, agent_id = ?, data_json = ?, updated_at = ? WHERE id = ?`
      )
      .run(updated.name, updated.agentId, JSON.stringify(updated), updated.updatedAt, id);

    return updated;
  }

  deleteCharacter(id: string): boolean {
    const total = (
      this.db.prepare('SELECT COUNT(*) as count FROM characters').get() as { count: number }
    ).count;
    if (total <= 1) {
      return false;
    }
    const res = this.db.prepare('DELETE FROM characters WHERE id = ?').run(id);
    if (res.changes > 0) {
      this.clearConversationHistory(id);
      return true;
    }
    return false;
  }

  listTasks(): Task[] {
    const rows = this.db
      .prepare('SELECT data_json FROM tasks ORDER BY created_at DESC')
      .all() as Array<{ data_json: string }>;
    return rows.map(r => JSON.parse(r.data_json) as Task);
  }

  getTask(id: string): Task | null {
    const row = this.db.prepare('SELECT data_json FROM tasks WHERE id = ?').get(id) as
      { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as Task) : null;
  }

  createTask(input: Partial<Task>): Task {
    const now = Date.now();
    const task: Task = {
      id: input.id ?? generateUUID(),
      title: input.title ?? 'Nova Tarefa',
      description: input.description ?? '',
      priority: input.priority ?? 'normal',
      status: input.status ?? 'pending',
      assignee: input.assignee,
      assigneeProfileId: input.assigneeProfileId,
      departmentId: input.departmentId,
      roleId: input.roleId,
      supervisorProfileId: input.supervisorProfileId,
      projectId: input.projectId,
      workflowId: input.workflowId,
      workflowVersion: input.workflowVersion,
      workflowRunId: input.workflowRunId,
      workflowStepKey: input.workflowStepKey,
      reviewStatus: input.reviewStatus,
      creator: input.creator ?? 'master',
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
      startedAt: input.startedAt,
      completedAt: input.completedAt,
      dueAt: input.dueAt,
      dependencies: input.dependencies ?? [],
      subtasks: input.subtasks ?? [],
      acceptanceCriteria: input.acceptanceCriteria ?? [],
      result: input.result,
      metadata: input.metadata ?? {},
      ...(input.channelId ? { channelId: input.channelId } : {}),
    };

    this.db
      .prepare(
        `INSERT INTO tasks (id, title, status, assignee, data_json, created_at, updated_at, channel_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        task.id,
        task.title,
        task.status,
        task.assignee ?? null,
        JSON.stringify(task),
        task.createdAt,
        task.updatedAt,
        task.channelId ?? null
      );

    return task;
  }

  updateTask(id: string, patch: Partial<Task>): Task | null {
    const existing = this.getTask(id);
    if (!existing) {
      return null;
    }

    // ADR-013: a task never changes channel after creation.
    if ('channelId' in patch && (patch.channelId ?? null) !== (existing.channelId ?? null)) {
      throw new ChannelScopeError(`A tarefa ${id} não pode mudar de canal.`, {
        taskId: id,
        from: existing.channelId,
        to: patch.channelId,
      });
    }
    const updated: Task = {
      ...existing,
      ...patch,
      id: existing.id,
      channelId: existing.channelId,
      createdAt: existing.createdAt,
      updatedAt: Date.now(),
    };

    this.db
      .prepare(
        `UPDATE tasks SET title = ?, status = ?, assignee = ?, data_json = ?, updated_at = ? WHERE id = ?`
      )
      .run(
        updated.title,
        updated.status,
        updated.assignee ?? null,
        JSON.stringify(updated),
        updated.updatedAt,
        id
      );

    return updated;
  }

  cancelTask(id: string): boolean {
    const updated = this.updateTask(id, { status: 'cancelled', completedAt: Date.now() });
    return updated !== null;
  }

  private serializeConversationMetadata(entry: {
    metadata?: Record<string, unknown>;
    status?: ConversationMessageStatus;
    starred?: boolean;
    attachments?: ConversationAttachmentRef[];
    errorDetail?: string;
  }): string | null {
    const combined: Record<string, unknown> = { ...(entry.metadata ?? {}) };
    if (entry.status !== undefined) combined.__status = entry.status;
    if (entry.starred !== undefined) combined.__starred = entry.starred;
    if (entry.attachments !== undefined) combined.__attachments = entry.attachments;
    if (entry.errorDetail !== undefined) combined.__errorDetail = entry.errorDetail;
    return Object.keys(combined).length > 0 ? JSON.stringify(sanitizeForLogging(combined)) : null;
  }

  private hydrateConversationRow(r: {
    id: string;
    character_id: string;
    session_id: string;
    role: 'user' | 'assistant';
    content: string;
    metadata_json: string | null;
    timestamp: number;
  }): StoredConversationMessage {
    const rawMeta = r.metadata_json
      ? (JSON.parse(r.metadata_json) as Record<string, unknown>)
      : undefined;
    const status =
      rawMeta && typeof rawMeta.__status === 'string'
        ? (rawMeta.__status as ConversationMessageStatus)
        : undefined;
    const starred =
      rawMeta && typeof rawMeta.__starred === 'boolean' ? rawMeta.__starred : undefined;
    const attachments =
      rawMeta && Array.isArray(rawMeta.__attachments)
        ? (rawMeta.__attachments as ConversationAttachmentRef[])
        : undefined;
    const errorDetail =
      rawMeta && typeof rawMeta.__errorDetail === 'string' ? rawMeta.__errorDetail : undefined;

    let cleanMeta: Record<string, unknown> | undefined;
    if (rawMeta) {
      const rest: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rawMeta)) {
        if (!k.startsWith('__')) {
          rest[k] = v;
        }
      }
      if (Object.keys(rest).length > 0) {
        cleanMeta = rest;
      }
    }

    return {
      id: r.id,
      characterId: r.character_id,
      sessionId: r.session_id,
      role: r.role,
      content: r.content,
      status,
      starred,
      attachments,
      errorDetail,
      metadata: cleanMeta,
      timestamp: r.timestamp,
    };
  }

  appendConversationMessage(entry: StoredConversationMessage): StoredConversationMessage {
    this.db
      .prepare(
        `INSERT INTO conversations (id, character_id, session_id, role, content, metadata_json, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.characterId,
        entry.sessionId,
        entry.role,
        entry.content,
        this.serializeConversationMetadata(entry),
        entry.timestamp
      );

    // Keep parent session timestamp synchronized cleanly
    this.db
      .prepare(
        `UPDATE sessions
         SET updated_at = MAX(updated_at, ?),
             last_message_at = MAX(last_message_at, ?)
         WHERE id = ?`
      )
      .run(entry.timestamp, entry.timestamp, entry.sessionId);

    return entry;
  }

  createSessionRecord(input: {
    id: string;
    characterId: string;
    agentId: string;
    modelId?: string;
    title?: string;
    externalSessionId?: string;
    status?: 'active' | 'archived';
    createdAt?: number;
    /** ADR-013: conversation belongs to a channel; immutable after creation */
    channelId?: string;
  }): ConversationSession {
    const now = input.createdAt ?? Date.now();
    const title = input.title?.trim() ?? 'Nova conversa';
    const modelId = input.modelId ?? '';
    const status = input.status ?? 'active';

    this.db
      .prepare(
        `INSERT OR IGNORE INTO sessions
         (id, character_id, agent_id, model_id, title, external_session_id, status, created_at, updated_at, last_message_at, channel_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.id,
        input.characterId,
        input.agentId,
        modelId,
        title,
        input.externalSessionId ?? null,
        status,
        now,
        now,
        now,
        input.channelId ?? null
      );

    const stored = this.getSessionRecord(input.id);
    if (!stored) {
      throw new Error(`Failed to persist session record: ${input.id}`);
    }
    return stored;
  }

  getSessionRecord(sessionId: string): ConversationSession | null {
    const row = this.db
      .prepare(
        `SELECT
           s.id,
           s.character_id,
           s.agent_id,
           s.model_id,
           s.title,
           s.external_session_id,
           s.resume_status,
           s.agent_profile_id,
           s.provider_config_id,
           s.channel_id,
           s.status,
           s.created_at,
           s.updated_at,
           s.last_message_at,
           (SELECT COUNT(*) FROM conversations c WHERE c.session_id = s.id) AS message_count
         FROM sessions s
         WHERE s.id = ?`
      )
      .get(sessionId) as
      | {
          id: string;
          character_id: string;
          agent_id: string;
          model_id: string;
          title: string;
          external_session_id: string | null;
          resume_status: string | null;
          agent_profile_id: string | null;
          provider_config_id: string | null;
          channel_id: string | null;
          status: string;
          created_at: number;
          updated_at: number;
          last_message_at: number;
          message_count: number;
        }
      | undefined;

    if (row) {
      return {
        id: row.id,
        characterId: row.character_id,
        agentId: row.agent_id,
        modelId: row.model_id,
        title: row.title,
        externalSessionId: row.external_session_id ?? undefined,
        resumeStatus: (row.resume_status ?? undefined) as SessionResumeStatus | undefined,
        agentProfileId: row.agent_profile_id ?? undefined,
        providerConfigId: row.provider_config_id ?? undefined,
        ...(row.channel_id ? { channelId: row.channel_id } : {}),
        status: row.status === 'archived' ? 'archived' : 'active',
        messageCount: Number(row.message_count),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        lastMessageAt: row.last_message_at,
      };
    }

    // Legacy fallback: backfill session metadata if messages exist without a sessions row
    const convSummary = this.db
      .prepare(
        `SELECT
           c.session_id,
           c.character_id,
           MIN(c.timestamp) AS first_ts,
           MAX(c.timestamp) AS last_ts,
           COUNT(*) AS message_count
         FROM conversations c
         WHERE c.session_id = ?
         GROUP BY c.session_id, c.character_id`
      )
      .get(sessionId) as
      | {
          session_id: string;
          character_id: string;
          first_ts: number;
          last_ts: number;
          message_count: number;
        }
      | undefined;

    if (!convSummary) {
      return null;
    }

    const character = this.getCharacter(convSummary.character_id);
    const created = this.createSessionRecord({
      id: convSummary.session_id,
      characterId: convSummary.character_id,
      agentId: character?.agentId ?? convSummary.character_id,
      modelId: character?.modelId ?? '',
      title: 'Conversa anterior',
      createdAt: convSummary.first_ts,
    });
    this.touchSessionRecord(created.id, convSummary.last_ts);
    return {
      ...created,
      updatedAt: convSummary.last_ts,
      lastMessageAt: convSummary.last_ts,
      messageCount: Number(convSummary.message_count),
    };
  }

  /** Individual pause flag of a character (F12-CTL-005); survives restarts. */
  setCharacterPaused(characterId: string, paused: boolean, reason?: string): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO character_controls (character_id, paused, paused_at, reason, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(character_id) DO UPDATE SET
           paused = excluded.paused, paused_at = excluded.paused_at,
           reason = excluded.reason, updated_at = excluded.updated_at`
      )
      .run(characterId, paused ? 1 : 0, paused ? now : null, paused ? (reason ?? null) : null, now);
  }

  listPausedCharacters(): Array<{ characterId: string; pausedAt: number; reason: string | null }> {
    return (
      this.db
        .prepare('SELECT character_id, paused_at, reason FROM character_controls WHERE paused = 1')
        .all() as Array<{ character_id: string; paused_at: number | null; reason: string | null }>
    ).map(r => ({ characterId: r.character_id, pausedAt: r.paused_at ?? 0, reason: r.reason }));
  }

  /** Stores provider resume identifiers (JSON) and the resume status of a session. */
  setSessionResumeState(
    sessionId: string,
    status: SessionResumeStatus,
    providerState?: Record<string, string> | null
  ): void {
    if (providerState === undefined) {
      this.db
        .prepare('UPDATE sessions SET resume_status = ?, resume_checked_at = ? WHERE id = ?')
        .run(status, Date.now(), sessionId);
      return;
    }
    this.db
      .prepare(
        'UPDATE sessions SET resume_status = ?, resume_checked_at = ?, external_session_id = ? WHERE id = ?'
      )
      .run(status, Date.now(), providerState ? JSON.stringify(providerState) : null, sessionId);
  }

  /** Provider resume identifiers stored for a session, or null. */
  getSessionProviderState(sessionId: string): Record<string, string> | null {
    const row = this.db
      .prepare('SELECT external_session_id FROM sessions WHERE id = ?')
      .get(sessionId) as { external_session_id: string | null } | undefined;
    if (!row?.external_session_id) return null;
    try {
      const parsed = JSON.parse(row.external_session_id) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string') out[k] = v;
      }
      return Object.keys(out).length > 0 ? out : null;
    } catch {
      return null;
    }
  }

  listSessions(characterId?: string, limit = 50): ConversationSession[] {
    // Sync any orphaned conversation session_ids created by legacy callers
    const orphanQuery = characterId
      ? this.db
          .prepare(
            `SELECT DISTINCT c.session_id, c.character_id, MIN(c.timestamp) AS first_ts, MAX(c.timestamp) AS last_ts
             FROM conversations c
             LEFT JOIN sessions s ON s.id = c.session_id
             WHERE s.id IS NULL AND c.character_id = ?
             GROUP BY c.session_id, c.character_id`
          )
          .all(characterId)
      : this.db
          .prepare(
            `SELECT DISTINCT c.session_id, c.character_id, MIN(c.timestamp) AS first_ts, MAX(c.timestamp) AS last_ts
             FROM conversations c
             LEFT JOIN sessions s ON s.id = c.session_id
             WHERE s.id IS NULL
             GROUP BY c.session_id, c.character_id`
          )
          .all();

    const orphans = orphanQuery as Array<{
      session_id: string;
      character_id: string;
      first_ts: number;
      last_ts: number;
    }>;
    for (const orphan of orphans) {
      const char = this.getCharacter(orphan.character_id);
      this.createSessionRecord({
        id: orphan.session_id,
        characterId: orphan.character_id,
        agentId: char?.agentId ?? orphan.character_id,
        modelId: char?.modelId ?? '',
        title: 'Conversa anterior',
        createdAt: orphan.first_ts,
      });
      this.touchSessionRecord(orphan.session_id, orphan.last_ts);
    }

    const rows = (
      characterId
        ? this.db
            .prepare(
              `SELECT
                 s.id,
                 s.character_id,
                 s.agent_id,
                 s.model_id,
                 s.title,
                 s.external_session_id,
                 s.resume_status,
                 s.agent_profile_id,
                 s.provider_config_id,
                 s.channel_id,
                 s.status,
                 s.created_at,
                 s.updated_at,
                 s.last_message_at,
                 (SELECT COUNT(*) FROM conversations c WHERE c.session_id = s.id) AS message_count
               FROM sessions s
               WHERE s.character_id = ?
               ORDER BY s.last_message_at DESC, s.updated_at DESC
               LIMIT ?`
            )
            .all(characterId, limit)
        : this.db
            .prepare(
              `SELECT
                 s.id,
                 s.character_id,
                 s.agent_id,
                 s.model_id,
                 s.title,
                 s.external_session_id,
                 s.resume_status,
                 s.agent_profile_id,
                 s.provider_config_id,
                 s.channel_id,
                 s.status,
                 s.created_at,
                 s.updated_at,
                 s.last_message_at,
                 (SELECT COUNT(*) FROM conversations c WHERE c.session_id = s.id) AS message_count
               FROM sessions s
               ORDER BY s.last_message_at DESC, s.updated_at DESC
               LIMIT ?`
            )
            .all(limit)
    ) as Array<{
      id: string;
      character_id: string;
      agent_id: string;
      model_id: string;
      title: string;
      external_session_id: string | null;
      resume_status: string | null;
      agent_profile_id: string | null;
      provider_config_id: string | null;
      channel_id: string | null;
      status: string;
      created_at: number;
      updated_at: number;
      last_message_at: number;
      message_count: number;
    }>;

    return rows.map(row => ({
      id: row.id,
      characterId: row.character_id,
      agentId: row.agent_id,
      modelId: row.model_id,
      title: row.title,
      externalSessionId: row.external_session_id ?? undefined,
      resumeStatus: (row.resume_status ?? undefined) as SessionResumeStatus | undefined,
      agentProfileId: row.agent_profile_id ?? undefined,
      providerConfigId: row.provider_config_id ?? undefined,
      ...(row.channel_id ? { channelId: row.channel_id } : {}),
      status: row.status === 'archived' ? 'archived' : 'active',
      messageCount: Number(row.message_count),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastMessageAt: row.last_message_at,
    }));
  }

  /**
   * Records which operational agent / account / runtime / model a conversation uses now
   * (ADR-012). Only the session row changes: earlier messages keep their own metadata.
   */
  setSessionBinding(
    sessionId: string,
    binding: {
      agentId: string;
      modelId?: string;
      agentProfileId?: string | null;
      providerConfigId?: string | null;
    }
  ): void {
    this.db
      .prepare(
        // A native session belongs to the agent that opened it, so another agent never inherits it.
        `UPDATE sessions
         SET external_session_id = CASE
               WHEN agent_id = ? AND agent_profile_id IS ? THEN external_session_id END,
             agent_id = ?, model_id = ?, agent_profile_id = ?, provider_config_id = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        binding.agentId,
        binding.agentProfileId ?? null,
        binding.agentId,
        binding.modelId ?? '',
        binding.agentProfileId ?? null,
        binding.providerConfigId ?? null,
        Date.now(),
        sessionId
      );
  }

  /** Conversation that uses a native agent session, whatever its status. */
  findSessionByProviderState(key: string, nativeId: string): ConversationSession | null {
    const row = this.db
      .prepare(
        `SELECT id FROM sessions
         WHERE json_valid(external_session_id)
           AND json_extract(external_session_id, '$.' || ?) = ?
         ORDER BY last_message_at DESC LIMIT 1`
      )
      .get(key, nativeId) as { id: string } | undefined;
    return row ? this.getSessionRecord(row.id) : null;
  }

  touchSessionRecord(
    sessionId: string,
    timestamp = Date.now(),
    title?: string,
    externalSessionId?: string
  ): void {
    this.db
      .prepare(
        `UPDATE sessions
         SET updated_at = MAX(updated_at, ?),
             last_message_at = MAX(last_message_at, ?),
             title = COALESCE(?, title),
             external_session_id = COALESCE(?, external_session_id)
         WHERE id = ?`
      )
      .run(timestamp, timestamp, title ?? null, externalSessionId ?? null, sessionId);
  }

  /**
   * ADR-013: history of one conversation of a channel. Refuses sessions of another channel or
   * global sessions, and never falls back to "every session of the character".
   */
  getChannelConversationHistory(
    channelId: string,
    sessionId: string,
    limit = 100
  ): StoredConversationMessage[] {
    const row = this.db
      .prepare('SELECT character_id, channel_id FROM sessions WHERE id = ?')
      .get(sessionId) as { character_id: string; channel_id: string | null } | undefined;
    if (!row) return [];
    if (row.channel_id !== channelId) {
      throw new ChannelScopeError(`A conversa ${sessionId} não pertence ao canal ${channelId}.`, {
        channelId,
        sessionId,
        sessionChannelId: row.channel_id,
      });
    }
    return this.getConversationHistory(row.character_id, limit, sessionId);
  }

  /** Sessions of one channel (metadata only). */
  listChannelSessionIds(channelId: string): string[] {
    return (
      this.db
        .prepare('SELECT id FROM sessions WHERE channel_id = ? ORDER BY updated_at DESC')
        .all(channelId) as Array<{ id: string }>
    ).map(r => r.id);
  }

  getConversationHistory(
    characterId: string,
    limit = 100,
    sessionId?: string
  ): StoredConversationMessage[] {
    const rows = (
      sessionId
        ? this.db
            .prepare(
              `SELECT id, character_id, session_id, role, content, metadata_json, timestamp
               FROM conversations
               WHERE character_id = ? AND session_id = ?
               ORDER BY timestamp ASC
               LIMIT ?`
            )
            .all(characterId, sessionId, limit)
        : this.db
            .prepare(
              `SELECT id, character_id, session_id, role, content, metadata_json, timestamp
               FROM conversations
               WHERE character_id = ?
               ORDER BY timestamp ASC
               LIMIT ?`
            )
            .all(characterId, limit)
    ) as Array<{
      id: string;
      character_id: string;
      session_id: string;
      role: 'user' | 'assistant';
      content: string;
      metadata_json: string | null;
      timestamp: number;
    }>;

    return rows.map(r => this.hydrateConversationRow(r));
  }

  updateConversationEntry(
    characterId: string,
    messageId: string,
    patch: {
      status?: ConversationMessageStatus;
      starred?: boolean;
      content?: string;
      errorDetail?: string;
      attachments?: ConversationAttachmentRef[];
      metadata?: Record<string, unknown>;
    }
  ): StoredConversationMessage | null {
    const row = this.db
      .prepare(
        `SELECT id, character_id, session_id, role, content, metadata_json, timestamp
         FROM conversations
         WHERE character_id = ? AND id = ?`
      )
      .get(characterId, messageId) as
      | {
          id: string;
          character_id: string;
          session_id: string;
          role: 'user' | 'assistant';
          content: string;
          metadata_json: string | null;
          timestamp: number;
        }
      | undefined;

    if (!row) {
      return null;
    }

    const existing = this.hydrateConversationRow(row);
    const updated: StoredConversationMessage = {
      ...existing,
      content: patch.content ?? existing.content,
      status: patch.status ?? existing.status,
      starred: patch.starred ?? existing.starred,
      errorDetail: patch.errorDetail ?? existing.errorDetail,
      attachments: patch.attachments ?? existing.attachments,
      metadata:
        patch.metadata !== undefined
          ? { ...(existing.metadata ?? {}), ...patch.metadata }
          : existing.metadata,
    };

    this.db
      .prepare(
        `UPDATE conversations SET content = ?, metadata_json = ? WHERE character_id = ? AND id = ?`
      )
      .run(updated.content, this.serializeConversationMetadata(updated), characterId, messageId);

    return updated;
  }

  clearConversationHistory(characterId: string): number {
    const res = this.db
      .prepare('DELETE FROM conversations WHERE character_id = ?')
      .run(characterId);
    return res.changes;
  }

  appendAuditLog(
    record: Omit<AuditLogRecord, 'id' | 'timestamp'> & { id?: string; timestamp?: number }
  ): AuditLogRecord {
    const entry: AuditLogRecord = {
      id: record.id ?? generateUUID(),
      traceId: record.traceId,
      component: record.component,
      action: record.action,
      agentId: record.agentId,
      ...(record.channelId ? { channelId: record.channelId } : {}),
      payload: record.payload !== undefined ? sanitizeForLogging(record.payload) : undefined,
      timestamp: record.timestamp ?? Date.now(),
    };

    this.db
      .prepare(
        `INSERT INTO audit_logs (id, trace_id, component, action, agent_id, payload_json, timestamp, channel_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.traceId ?? null,
        entry.component,
        entry.action,
        entry.agentId ?? null,
        entry.payload !== undefined ? JSON.stringify(entry.payload) : null,
        entry.timestamp,
        entry.channelId ?? null
      );

    return entry;
  }

  savePermissionProfile(agentId: string, profile: unknown): void {
    this.db
      .prepare(
        `INSERT INTO permission_profiles (agent_id, profile_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(agent_id) DO UPDATE SET profile_json = excluded.profile_json, updated_at = excluded.updated_at`
      )
      .run(agentId, JSON.stringify(profile), Date.now());
  }

  listPermissionProfiles(): Array<{ agentId: string; profile: unknown; updatedAt: number }> {
    const rows = this.db
      .prepare('SELECT agent_id, profile_json, updated_at FROM permission_profiles')
      .all() as Array<{ agent_id: string; profile_json: string; updated_at: number }>;
    const out: Array<{ agentId: string; profile: unknown; updatedAt: number }> = [];
    for (const r of rows) {
      try {
        out.push({
          agentId: r.agent_id,
          profile: JSON.parse(r.profile_json),
          updatedAt: r.updated_at,
        });
      } catch {
        // skip unreadable rows
      }
    }
    return out;
  }

  /** How many times a channel recorded an action since a timestamp (farm daily limits). */
  countChannelAuditActions(channelId: string, action: string, since: number): number {
    const row = this.db
      .prepare(
        'SELECT COUNT(*) AS n FROM audit_logs WHERE channel_id = ? AND action = ? AND timestamp >= ?'
      )
      .get(channelId, action, since) as { n: number };
    return row.n;
  }

  /** Audit entries filtered by action names (approval / permission history). */
  listAuditLogsByActions(actions: string[], limit = 200, agentId?: string): AuditLogRecord[] {
    if (actions.length === 0) return [];
    const placeholders = actions.map(() => '?').join(', ');
    const params: unknown[] = [...actions];
    let sql = `SELECT id, trace_id, component, action, agent_id, payload_json, timestamp
               FROM audit_logs WHERE action IN (${placeholders})`;
    if (agentId) {
      sql += ' AND agent_id = ?';
      params.push(agentId);
    }
    sql += ' ORDER BY timestamp DESC LIMIT ?';
    params.push(Math.min(1000, Math.max(1, limit)));
    const rows = this.db.prepare(sql).all(...params) as Array<{
      id: string;
      trace_id: string | null;
      component: string;
      action: string;
      agent_id: string | null;
      payload_json: string | null;
      timestamp: number;
    }>;
    return rows.map(r => ({
      id: r.id,
      traceId: r.trace_id ?? undefined,
      component: r.component,
      action: r.action,
      agentId: r.agent_id ?? undefined,
      payload: r.payload_json ? (JSON.parse(r.payload_json) as unknown) : undefined,
      timestamp: r.timestamp,
    }));
  }

  listAuditLogs(limit = 100): AuditLogRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, trace_id, component, action, agent_id, channel_id, payload_json, timestamp
         FROM audit_logs
         ORDER BY timestamp DESC
         LIMIT ?`
      )
      .all(limit) as Array<{
      id: string;
      trace_id: string | null;
      component: string;
      action: string;
      agent_id: string | null;
      channel_id: string | null;
      payload_json: string | null;
      timestamp: number;
    }>;

    return rows.map(r => ({
      id: r.id,
      traceId: r.trace_id ?? undefined,
      component: r.component,
      action: r.action,
      agentId: r.agent_id ?? undefined,
      channelId: r.channel_id ?? undefined,
      payload: r.payload_json ? (JSON.parse(r.payload_json) as unknown) : undefined,
      timestamp: r.timestamp,
    }));
  }

  saveExecution(exec: OrchestrationExecution): OrchestrationExecution {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO orchestration_executions (
           execution_id, task_id, run_id, agent_id, session_id, status, data_json, started_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(execution_id) DO UPDATE SET
           session_id = excluded.session_id,
           status = excluded.status,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      )
      .run(
        exec.executionId,
        exec.taskId,
        exec.runId,
        exec.agentId,
        exec.sessionId ?? null,
        exec.status,
        JSON.stringify(exec),
        exec.startedAt,
        now
      );
    return exec;
  }

  getExecution(executionId: string): OrchestrationExecution | null {
    const row = this.db
      .prepare('SELECT data_json FROM orchestration_executions WHERE execution_id = ?')
      .get(executionId) as { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as OrchestrationExecution) : null;
  }

  listExecutions(taskId?: string, limit = 100): OrchestrationExecution[] {
    const rows = taskId
      ? (this.db
          .prepare(
            `SELECT data_json FROM orchestration_executions WHERE task_id = ? ORDER BY started_at DESC LIMIT ?`
          )
          .all(taskId, limit) as Array<{ data_json: string }>)
      : (this.db
          .prepare(
            `SELECT data_json FROM orchestration_executions ORDER BY started_at DESC LIMIT ?`
          )
          .all(limit) as Array<{ data_json: string }>);
    return rows.map(r => JSON.parse(r.data_json) as OrchestrationExecution);
  }

  appendOrchestrationMessage(msg: OrchestrationMessage): OrchestrationMessage {
    this.db
      .prepare(
        `INSERT INTO orchestration_messages (
           id, task_id, execution_id, from_agent_id, to_agent_id, role, content, status, timestamp
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        msg.id,
        msg.taskId,
        msg.executionId,
        msg.fromAgentId,
        msg.toAgentId,
        msg.role,
        msg.content,
        msg.status,
        msg.timestamp
      );
    return msg;
  }

  listOrchestrationMessages(taskId?: string, limit = 200): OrchestrationMessage[] {
    const rows = taskId
      ? (this.db
          .prepare(
            `SELECT id, task_id, execution_id, from_agent_id, to_agent_id, role, content, status, timestamp
             FROM orchestration_messages WHERE task_id = ? ORDER BY timestamp ASC LIMIT ?`
          )
          .all(taskId, limit) as Array<Record<string, unknown>>)
      : (this.db
          .prepare(
            `SELECT id, task_id, execution_id, from_agent_id, to_agent_id, role, content, status, timestamp
             FROM orchestration_messages ORDER BY timestamp DESC LIMIT ?`
          )
          .all(limit) as Array<Record<string, unknown>>);

    return rows.map(r => ({
      id: r.id as string,
      taskId: r.task_id as string,
      executionId: r.execution_id as string,
      fromAgentId: r.from_agent_id as OrchestrationMessage['fromAgentId'],
      toAgentId: r.to_agent_id as OrchestrationMessage['toAgentId'],
      role: r.role as OrchestrationMessage['role'],
      content: r.content as string,
      status: r.status as OrchestrationMessage['status'],
      timestamp: r.timestamp as number,
    }));
  }

  saveValidationRun(run: ValidationRunResult): ValidationRunResult {
    this.db
      .prepare(
        `INSERT INTO orchestration_validations (
           id, task_id, execution_id, command_id, status, data_json, started_at, completed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           data_json = excluded.data_json,
           completed_at = excluded.completed_at`
      )
      .run(
        run.id,
        run.taskId,
        run.executionId ?? null,
        run.commandId,
        run.status,
        JSON.stringify(run),
        run.startedAt,
        run.completedAt
      );
    return run;
  }

  listValidationRuns(taskId?: string, limit = 100): ValidationRunResult[] {
    const rows = taskId
      ? (this.db
          .prepare(
            `SELECT data_json FROM orchestration_validations WHERE task_id = ? ORDER BY started_at DESC LIMIT ?`
          )
          .all(taskId, limit) as Array<{ data_json: string }>)
      : (this.db
          .prepare(
            `SELECT data_json FROM orchestration_validations ORDER BY started_at DESC LIMIT ?`
          )
          .all(limit) as Array<{ data_json: string }>);
    return rows.map(r => JSON.parse(r.data_json) as ValidationRunResult);
  }

  /** Reconcile interrupted in-flight tasks, executions, and dangling VN streams after restart */
  recoverInterruptedOrchestrations(): number {
    let recovered = 0;
    const now = Date.now();
    for (const task of this.listTasks()) {
      // Preserve waiting_approval & escalated tasks awaiting Master intervention across restarts
      if (task.status === 'running') {
        this.updateTask(task.id, {
          status: 'failed',
          completedAt: now,
          metadata: {
            ...task.metadata,
            recoveredFromCrash: true,
            recoveredAt: now,
          },
          result: {
            success: false,
            error: 'Execução interrompida por reinicialização da aplicação',
          },
        });
        recovered++;
      }
    }
    const execs = this.listExecutions(undefined, 200);
    for (const exec of execs) {
      if (exec.status === 'running') {
        this.saveExecution({
          ...exec,
          status: 'failed',
          completedAt: now,
          error: 'Execução interrompida por reinicialização da aplicação',
        });
      }
    }

    // Repair dangling VN conversation turns stuck in "streaming" across unexpected restart
    const streamingRows = this.db
      .prepare(
        `SELECT id, character_id, session_id, role, content, metadata_json, timestamp
         FROM conversations
         WHERE metadata_json LIKE '%"__status":"streaming"%'`
      )
      .all() as Array<{
      id: string;
      character_id: string;
      session_id: string;
      role: 'user' | 'assistant';
      content: string;
      metadata_json: string | null;
      timestamp: number;
    }>;

    for (const row of streamingRows) {
      const hydrated = this.hydrateConversationRow(row);
      const patched: StoredConversationMessage = {
        ...hydrated,
        status: 'interrupted',
        errorDetail: 'Conversa interrompida por reinicialização da aplicação',
      };
      this.db
        .prepare(`UPDATE conversations SET metadata_json = ? WHERE character_id = ? AND id = ?`)
        .run(this.serializeConversationMetadata(patched), row.character_id, row.id);
      // The cut turn is not re-executed: the session says so instead of pretending to resume.
      this.db
        .prepare(
          "UPDATE sessions SET resume_status = 'interrupted', resume_checked_at = ? WHERE id = ?"
        )
        .run(now, row.session_id);
    }

    return recovered;
  }

  close(): void {
    this.db.close();
  }
}
