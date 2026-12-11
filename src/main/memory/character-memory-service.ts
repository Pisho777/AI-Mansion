/**
 * CharacterMemoryService — J-HER-004.
 *
 * Keeps two kinds of memory apart:
 *  - `character`: what the Mansion knows about a character (persona facts, Master notes).
 *    Owned and editable by the Master; never sent to a provider unless explicitly composed.
 *  - `runtime`: what an agent/provider reported about its own memory (e.g. a Hermes memory
 *    entry). Read-only mirror tagged with its source adapter; the provider remains the source
 *    of truth, and it is never copied into the character scope automatically.
 *
 * Access control: every read is scoped to one character id; `private` entries are only
 * returned to that character, `shared` entries may be listed for the whole mansion.
 */
import type Database from 'better-sqlite3';
import { generateUUID } from '@shared/utils';

export type MemoryScope = 'character' | 'runtime';
export type MemoryVisibility = 'private' | 'shared';

export interface MemoryEntry {
  id: string;
  characterId: string;
  scope: MemoryScope;
  source: string;
  sourceRef: string | null;
  content: string;
  tags: string[];
  visibility: MemoryVisibility;
  createdAt: number;
  updatedAt: number;
}

export interface CharacterMemoryView {
  characterId: string;
  character: MemoryEntry[];
  runtime: MemoryEntry[];
  /** Legacy `Character.memory.facts`, shown as character-scope, read-only here. */
  legacyFacts: string[];
}

interface Row {
  id: string;
  character_id: string;
  scope: string;
  source: string;
  source_ref: string | null;
  content: string;
  tags_json: string | null;
  visibility: string;
  created_at: number;
  updated_at: number;
}

const MAX_CONTENT = 8_000;
const MAX_TAGS = 16;

function toEntry(r: Row): MemoryEntry {
  let tags: string[] = [];
  try {
    const parsed = r.tags_json ? (JSON.parse(r.tags_json) as unknown) : [];
    if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === 'string');
  } catch {
    tags = [];
  }
  return {
    id: r.id,
    characterId: r.character_id,
    scope: r.scope === 'runtime' ? 'runtime' : 'character',
    source: r.source,
    sourceRef: r.source_ref,
    content: r.content,
    tags,
    visibility: r.visibility === 'shared' ? 'shared' : 'private',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export class MemoryAccessError extends Error {}

export class CharacterMemoryService {
  constructor(
    private readonly db: Database.Database,
    private readonly getLegacyFacts: (characterId: string) => string[] | null
  ) {}

  /** Master-authored memory for a character. */
  addCharacterMemory(
    characterId: string,
    input: { content: string; tags?: string[]; visibility?: MemoryVisibility }
  ): MemoryEntry {
    return this.insert(characterId, 'character', 'master', null, input);
  }

  /**
   * Mirrors a provider/runtime memory item. `source` must be the adapter id reporting it,
   * and `sourceRef` its id on the provider side so later syncs update instead of duplicating.
   */
  upsertRuntimeMemory(
    characterId: string,
    source: string,
    sourceRef: string,
    input: { content: string; tags?: string[] }
  ): MemoryEntry {
    const existing = this.db
      .prepare(
        "SELECT * FROM character_memories WHERE character_id = ? AND scope = 'runtime' AND source = ? AND source_ref = ?"
      )
      .get(characterId, source, sourceRef) as Row | undefined;
    if (existing) {
      const content = this.cleanContent(input.content);
      const now = Date.now();
      this.db
        .prepare(
          'UPDATE character_memories SET content = ?, tags_json = ?, updated_at = ? WHERE id = ?'
        )
        .run(content, JSON.stringify(this.cleanTags(input.tags)), now, existing.id);
      return toEntry({
        ...existing,
        content,
        tags_json: JSON.stringify(this.cleanTags(input.tags)),
        updated_at: now,
      });
    }
    return this.insert(characterId, 'runtime', source, sourceRef, {
      ...input,
      visibility: 'private',
    });
  }

  /** Everything one character may see about itself, split by scope. */
  getView(characterId: string): CharacterMemoryView {
    const rows = this.db
      .prepare(
        'SELECT * FROM character_memories WHERE character_id = ? ORDER BY updated_at DESC LIMIT 500'
      )
      .all(characterId) as Row[];
    const entries = rows.map(toEntry);
    return {
      characterId,
      character: entries.filter(e => e.scope === 'character'),
      runtime: entries.filter(e => e.scope === 'runtime'),
      legacyFacts: this.getLegacyFacts(characterId) ?? [],
    };
  }

  /** Shared character-scope memory of the whole mansion (never runtime entries). */
  listShared(limit = 200): MemoryEntry[] {
    return (
      this.db
        .prepare(
          "SELECT * FROM character_memories WHERE visibility = 'shared' AND scope = 'character' ORDER BY updated_at DESC LIMIT ?"
        )
        .all(limit) as Row[]
    ).map(toEntry);
  }

  /**
   * Updates a character-scope entry. Runtime entries are read-only mirrors: editing them
   * here would diverge from the provider, so it is refused.
   */
  updateCharacterMemory(
    characterId: string,
    id: string,
    patch: { content?: string; tags?: string[]; visibility?: MemoryVisibility }
  ): MemoryEntry {
    const row = this.getOwned(characterId, id);
    if (row.scope !== 'character') {
      throw new MemoryAccessError('Memória do runtime é somente leitura no AI MANSION');
    }
    const content = patch.content !== undefined ? this.cleanContent(patch.content) : row.content;
    const tags = patch.tags !== undefined ? this.cleanTags(patch.tags) : toEntry(row).tags;
    const visibility = patch.visibility ?? (row.visibility === 'shared' ? 'shared' : 'private');
    const now = Date.now();
    this.db
      .prepare(
        'UPDATE character_memories SET content = ?, tags_json = ?, visibility = ?, updated_at = ? WHERE id = ?'
      )
      .run(content, JSON.stringify(tags), visibility, now, id);
    return toEntry({
      ...row,
      content,
      tags_json: JSON.stringify(tags),
      visibility,
      updated_at: now,
    });
  }

  /** Deletes an entry of this character (runtime mirrors can be dropped locally). */
  deleteMemory(characterId: string, id: string): boolean {
    this.getOwned(characterId, id);
    return this.db.prepare('DELETE FROM character_memories WHERE id = ?').run(id).changes > 0;
  }

  private getOwned(characterId: string, id: string): Row {
    const row = this.db.prepare('SELECT * FROM character_memories WHERE id = ?').get(id) as
      Row | undefined;
    if (!row) throw new MemoryAccessError('Memória não encontrada');
    if (row.character_id !== characterId) {
      throw new MemoryAccessError('Memória pertence a outra personagem');
    }
    return row;
  }

  private insert(
    characterId: string,
    scope: MemoryScope,
    source: string,
    sourceRef: string | null,
    input: { content: string; tags?: string[]; visibility?: MemoryVisibility }
  ): MemoryEntry {
    if (!characterId.trim()) throw new MemoryAccessError('Personagem inválida');
    const now = Date.now();
    const row: Row = {
      id: generateUUID(),
      character_id: characterId,
      scope,
      source,
      source_ref: sourceRef,
      content: this.cleanContent(input.content),
      tags_json: JSON.stringify(this.cleanTags(input.tags)),
      visibility: input.visibility === 'shared' ? 'shared' : 'private',
      created_at: now,
      updated_at: now,
    };
    this.db
      .prepare(
        `INSERT INTO character_memories
           (id, character_id, scope, source, source_ref, content, tags_json, visibility, created_at, updated_at)
         VALUES (@id, @character_id, @scope, @source, @source_ref, @content, @tags_json, @visibility, @created_at, @updated_at)`
      )
      .run(row);
    return toEntry(row);
  }

  private cleanContent(content: string): string {
    const text = String(content).trim();
    if (!text) throw new MemoryAccessError('Conteúdo vazio');
    return text.slice(0, MAX_CONTENT);
  }

  private cleanTags(tags: string[] | undefined): string[] {
    return [...new Set((tags ?? []).map(t => String(t).trim()).filter(Boolean))]
      .slice(0, MAX_TAGS)
      .map(t => t.slice(0, 40));
  }
}
