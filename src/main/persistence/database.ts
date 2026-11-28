/**
 * SQLite Persistence Layer — AI MANSION
 * Stores characters, tasks, conversation history, and audit logs using better-sqlite3.
 */

import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
  AdapterId,
  Character,
  ConversationAttachmentRef,
  ConversationEntry,
  ConversationMessageStatus,
  OrchestrationExecution,
  OrchestrationMessage,
  Task,
  ValidationRunResult,
} from '@shared/types';
import { generateUUID, sanitizeForLogging } from '@shared/utils';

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
  payload?: unknown;
  timestamp: number;
}

export class MansionDatabase {
  private readonly db: Database.Database;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS characters (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        status TEXT NOT NULL,
        assignee TEXT,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        metadata_json TEXT,
        timestamp INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_conversations_char_ts
        ON conversations(character_id, timestamp);

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        trace_id TEXT,
        component TEXT NOT NULL,
        action TEXT NOT NULL,
        agent_id TEXT,
        payload_json TEXT,
        timestamp INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_logs_ts
        ON audit_logs(timestamp DESC);

      CREATE TABLE IF NOT EXISTS orchestration_executions (
        execution_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        run_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        session_id TEXT,
        status TEXT NOT NULL,
        data_json TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_orch_exec_task
        ON orchestration_executions(task_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS orchestration_messages (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        execution_id TEXT NOT NULL,
        from_agent_id TEXT NOT NULL,
        to_agent_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        status TEXT NOT NULL,
        timestamp INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_orch_msg_task
        ON orchestration_messages(task_id, timestamp ASC);

      CREATE TABLE IF NOT EXISTS orchestration_validations (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        execution_id TEXT,
        command_id TEXT NOT NULL,
        status TEXT NOT NULL,
        data_json TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        completed_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_orch_val_task
        ON orchestration_validations(task_id, started_at DESC);
    `);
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
          worldSprite: 'procedural:hermes_maid',
          worldSpriteConfig: { frameWidth: 48, frameHeight: 64, animations: {} },
          vnSprites: {},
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
    };

    this.db
      .prepare(
        `INSERT INTO tasks (id, title, status, assignee, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        task.id,
        task.title,
        task.status,
        task.assignee ?? null,
        JSON.stringify(task),
        task.createdAt,
        task.updatedAt
      );

    return task;
  }

  updateTask(id: string, patch: Partial<Task>): Task | null {
    const existing = this.getTask(id);
    if (!existing) {
      return null;
    }

    const updated: Task = {
      ...existing,
      ...patch,
      id: existing.id,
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
    return entry;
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
      payload: record.payload !== undefined ? sanitizeForLogging(record.payload) : undefined,
      timestamp: record.timestamp ?? Date.now(),
    };

    this.db
      .prepare(
        `INSERT INTO audit_logs (id, trace_id, component, action, agent_id, payload_json, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.traceId ?? null,
        entry.component,
        entry.action,
        entry.agentId ?? null,
        entry.payload !== undefined ? JSON.stringify(entry.payload) : null,
        entry.timestamp
      );

    return entry;
  }

  listAuditLogs(limit = 100): AuditLogRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, trace_id, component, action, agent_id, payload_json, timestamp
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

  /** Reconcile interrupted in-flight tasks & executions after app restart */
  recoverInterruptedOrchestrations(): number {
    let recovered = 0;
    const now = Date.now();
    for (const task of this.listTasks()) {
      if (task.status === 'running' || task.status === 'waiting_approval') {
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
      if (exec.status === 'running' || exec.status === 'waiting_approval') {
        this.saveExecution({
          ...exec,
          status: 'failed',
          completedAt: now,
          error: 'Execução interrompida por reinicialização da aplicação',
        });
      }
    }
    return recovered;
  }

  close(): void {
    this.db.close();
  }
}
