/**
 * SQLite Persistence Layer — AI MANSION
 * Stores characters, tasks, conversation history, and audit logs using better-sqlite3.
 */

import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AdapterId, Character, ConversationEntry, Task } from '@shared/types';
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
    const res = this.db.prepare('DELETE FROM characters WHERE id = ?').run(id);
    return res.changes > 0;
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
        entry.metadata ? JSON.stringify(sanitizeForLogging(entry.metadata)) : null,
        entry.timestamp
      );
    return entry;
  }

  getConversationHistory(characterId: string, limit = 100): StoredConversationMessage[] {
    const rows = this.db
      .prepare(
        `SELECT id, character_id, session_id, role, content, metadata_json, timestamp
         FROM conversations
         WHERE character_id = ?
         ORDER BY timestamp ASC
         LIMIT ?`
      )
      .all(characterId, limit) as Array<{
      id: string;
      character_id: string;
      session_id: string;
      role: 'user' | 'assistant';
      content: string;
      metadata_json: string | null;
      timestamp: number;
    }>;

    return rows.map(r => ({
      id: r.id,
      characterId: r.character_id,
      sessionId: r.session_id,
      role: r.role,
      content: r.content,
      metadata: r.metadata_json
        ? (JSON.parse(r.metadata_json) as Record<string, unknown>)
        : undefined,
      timestamp: r.timestamp,
    }));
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

  close(): void {
    this.db.close();
  }
}
