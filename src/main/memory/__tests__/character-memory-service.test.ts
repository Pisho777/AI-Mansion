import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { MansionDatabase } from '../../persistence/database';
import { CharacterMemoryService, MemoryAccessError } from '../character-memory-service';

describe('CharacterMemoryService (J-HER-004)', () => {
  let db: MansionDatabase;
  let memory: CharacterMemoryService;

  beforeEach(() => {
    db = new MansionDatabase(':memory:');
    db.seedDefaultCharacters();
    memory = new CharacterMemoryService(db.raw, id => db.getCharacter(id)?.memory.facts ?? null);
  });

  afterEach(() => {
    db.close();
  });

  it('keeps character memory and runtime memory in separate scopes', () => {
    memory.addCharacterMemory('hermes', { content: 'Prefere relatórios curtos', tags: ['estilo'] });
    memory.upsertRuntimeMemory('hermes', 'hermes', 'mem-1', { content: 'Projeto X usa Rust' });
    const view = memory.getView('hermes');
    expect(view.character.map(e => e.content)).toEqual(['Prefere relatórios curtos']);
    expect(view.runtime).toHaveLength(1);
    expect(view.runtime[0]).toMatchObject({ source: 'hermes', sourceRef: 'mem-1' });
  });

  it('updates runtime mirrors by provider reference instead of duplicating them', () => {
    memory.upsertRuntimeMemory('hermes', 'hermes', 'mem-1', { content: 'v1' });
    memory.upsertRuntimeMemory('hermes', 'hermes', 'mem-1', { content: 'v2' });
    const runtime = memory.getView('hermes').runtime;
    expect(runtime).toHaveLength(1);
    expect(runtime[0]?.content).toBe('v2');
  });

  it('isolates characters: no cross reads, edits or deletes', () => {
    const own = memory.addCharacterMemory('hermes', { content: 'segredo do Hermes' });
    expect(memory.getView('mock').character).toHaveLength(0);
    expect(() => memory.updateCharacterMemory('mock', own.id, { content: 'x' })).toThrow(
      MemoryAccessError
    );
    expect(() => memory.deleteMemory('mock', own.id)).toThrow(MemoryAccessError);
    expect(memory.deleteMemory('hermes', own.id)).toBe(true);
  });

  it('refuses edits to runtime memory and lists only shared character memory globally', () => {
    const rt = memory.upsertRuntimeMemory('hermes', 'hermes', 'mem-9', { content: 'do provedor' });
    expect(() => memory.updateCharacterMemory('hermes', rt.id, { content: 'alterado' })).toThrow(
      /somente leitura/
    );
    memory.addCharacterMemory('hermes', { content: 'privada' });
    memory.addCharacterMemory('mock', { content: 'regra da casa', visibility: 'shared' });
    expect(memory.listShared().map(e => e.content)).toEqual(['regra da casa']);
  });
});
