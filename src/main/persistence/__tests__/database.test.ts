import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { MansionDatabase } from '../database';

describe('Persistence: MansionDatabase (SQLite)', () => {
  let db: MansionDatabase;

  beforeEach(() => {
    db = new MansionDatabase(':memory:');
  });

  afterEach(() => {
    db.close();
  });

  it('seeds default characters idempotently and supports full character CRUD', () => {
    db.seedDefaultCharacters();
    db.seedDefaultCharacters(); // idempotent
    const initial = db.listCharacters();
    expect(initial).toHaveLength(2);
    expect(initial.map(c => c.id)).toContain('hermes');
    expect(initial.map(c => c.id)).toContain('mock');

    const created = db.createCharacter({
      id: 'char-custom',
      name: 'Custom Agent',
      agentId: 'mock',
      department: 'QA',
    });
    expect(db.getCharacter('char-custom')?.name).toBe('Custom Agent');

    const updated = db.updateCharacter(created.id, { name: 'Updated Agent' });
    expect(updated?.name).toBe('Updated Agent');

    expect(db.deleteCharacter(created.id)).toBe(true);
    expect(db.getCharacter(created.id)).toBeNull();
  });

  it('supports task lifecycle CRUD and cancellation', () => {
    const task = db.createTask({
      title: 'Auditar logs',
      description: 'Verificar JSONL',
      priority: 'high',
      assignee: 'hermes',
    });
    expect(task.status).toBe('pending');
    expect(db.listTasks()).toHaveLength(1);

    const updated = db.updateTask(task.id, { status: 'running', startedAt: Date.now() });
    expect(updated?.status).toBe('running');

    expect(db.cancelTask(task.id)).toBe(true);
    expect(db.getTask(task.id)?.status).toBe('cancelled');
  });

  it('persists conversation history and sanitized audit logs', () => {
    db.appendConversationMessage({
      id: 'msg-1',
      characterId: 'hermes',
      sessionId: 'sess-1',
      role: 'user',
      content: 'Olá Hermes',
      timestamp: 1000,
    });
    db.appendConversationMessage({
      id: 'msg-2',
      characterId: 'hermes',
      sessionId: 'sess-1',
      role: 'assistant',
      content: 'Olá Master!',
      timestamp: 2000,
    });

    const history = db.getConversationHistory('hermes');
    expect(history).toHaveLength(2);
    expect(history[1]?.content).toBe('Olá Master!');

    db.appendAuditLog({
      component: 'security',
      action: 'secret_check',
      agentId: 'hermes',
      payload: { apiKey: 'should-be-redacted' },
    });
    const logs = db.listAuditLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]?.payload).toEqual({ apiKey: '[REDACTED]' });

    expect(db.clearConversationHistory('hermes')).toBe(2);
    expect(db.getConversationHistory('hermes')).toHaveLength(0);
  });
});
