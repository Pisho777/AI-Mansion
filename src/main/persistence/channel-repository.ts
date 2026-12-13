/**
 * Channel repository (ADR-013) — channels, authorized accounts, tool grants and channel
 * knowledge/memory. Every read of channel-owned rows takes the channel id and filters by it;
 * there is no "list everything" accessor for knowledge.
 */
import type Database from 'better-sqlite3';
import type {
  Channel,
  ChannelAccountGrant,
  ChannelInput,
  ChannelKnowledgeEntry,
  ChannelKnowledgeInput,
  ChannelSettings,
  ChannelStatus,
  ChannelToolGrant,
} from '@shared/types';
import {
  channelInputSchema,
  channelKnowledgeInputSchema,
  channelToolConfigSchema,
} from '@shared/schemas';
import { NotFoundError, ValidationError, generateUUID } from '@shared/utils';
import { ChannelScopeError, assertChannelIdFormat } from '../channels/channel-scope';

interface ChannelRow {
  id: string;
  slug: string;
  name: string;
  status: string;
  workspace_root: string;
  data_json: string;
  created_at: number;
  updated_at: number;
}

interface KnowledgeRow {
  id: string;
  channel_id: string;
  kind: string;
  title: string;
  content: string;
  source_ref: string | null;
  pinned: number;
  created_by: string;
  created_at: number;
  updated_at: number;
}

function slugify(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base.length >= 3 ? base : `canal-${base || 'novo'}`;
}

export class ChannelRepository {
  constructor(private readonly db: Database.Database) {}

  // --------------------------------------------------------------------------
  // Channels
  // --------------------------------------------------------------------------

  private hydrate(row: ChannelRow): Channel {
    const data = JSON.parse(row.data_json) as { description: string; settings: ChannelSettings };
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: data.description,
      status: row.status as ChannelStatus,
      settings: data.settings,
      workspaceRoot: row.workspace_root,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listChannels(includeArchived = true): Channel[] {
    const rows = this.db
      .prepare(
        includeArchived
          ? 'SELECT * FROM channels ORDER BY name ASC'
          : "SELECT * FROM channels WHERE status != 'archived' ORDER BY name ASC"
      )
      .all() as ChannelRow[];
    return rows.map(r => this.hydrate(r));
  }

  getChannel(id: string): Channel | null {
    const row = this.db.prepare('SELECT * FROM channels WHERE id = ?').get(id) as
      ChannelRow | undefined;
    return row ? this.hydrate(row) : null;
  }

  requireChannel(id: string): Channel {
    const channel = this.getChannel(id);
    if (!channel) throw new NotFoundError('Channel', id);
    return channel;
  }

  /**
   * Create or update a channel. `workspaceRootFor` maps the permanent id to its folder (owned by
   * ChannelWorkspaceManager); the slug and the workspace never change after creation.
   */
  saveChannel(raw: ChannelInput, workspaceRootFor: (channelId: string) => string): Channel {
    const parsed = channelInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Canal inválido');
    }
    const input = parsed.data;
    const publishing = input.settings.publishing;
    if (!publishing.requireHumanApproval && !publishing.autoPublishAuthorization) {
      throw new ValidationError(
        'Publicação automática exige autorização explícita do Master registrada no canal.'
      );
    }

    const existing = input.id ? this.getChannel(input.id) : null;
    const now = Date.now();
    const id = existing?.id ?? input.id ?? `ch_${generateUUID().replace(/-/g, '')}`;
    assertChannelIdFormat(id);
    if (existing && input.slug && input.slug !== existing.slug) {
      throw new ValidationError('O slug do canal é permanente e não pode ser alterado.');
    }
    const slug = existing?.slug ?? input.slug ?? this.uniqueSlug(slugify(input.name));
    if (!existing) {
      const clash = this.db.prepare('SELECT id FROM channels WHERE slug = ?').get(slug);
      if (clash) throw new ValidationError(`Já existe um canal com o slug "${slug}".`);
    }
    const workspaceRoot = existing?.workspaceRoot ?? workspaceRootFor(id);

    const channel: Channel = {
      id,
      slug,
      name: input.name,
      description: input.description,
      status: input.status,
      settings: input.settings as ChannelSettings,
      workspaceRoot,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.db
      .prepare(
        `INSERT INTO channels (id, slug, name, status, workspace_root, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           status = excluded.status,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      )
      .run(
        channel.id,
        channel.slug,
        channel.name,
        channel.status,
        channel.workspaceRoot,
        JSON.stringify({ description: channel.description, settings: channel.settings }),
        channel.createdAt,
        channel.updatedAt
      );
    return channel;
  }

  setChannelStatus(id: string, status: ChannelStatus): Channel {
    const channel = this.requireChannel(id);
    this.db
      .prepare('UPDATE channels SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, Date.now(), id);
    return { ...channel, status, updatedAt: Date.now() };
  }

  private uniqueSlug(base: string): string {
    let slug = base;
    for (let i = 2; this.db.prepare('SELECT 1 FROM channels WHERE slug = ?').get(slug); i++) {
      slug = `${base}-${i}`;
    }
    return slug;
  }

  // --------------------------------------------------------------------------
  // Authorized provider accounts
  // --------------------------------------------------------------------------

  grantAccount(channelId: string, providerConfigId: string): ChannelAccountGrant {
    this.requireChannel(channelId);
    const account = this.db
      .prepare('SELECT id FROM provider_configs WHERE id = ?')
      .get(providerConfigId);
    if (!account) throw new NotFoundError('ProviderConfig', providerConfigId);
    const grantedAt = Date.now();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO channel_accounts (channel_id, provider_config_id, granted_at)
         VALUES (?, ?, ?)`
      )
      .run(channelId, providerConfigId, grantedAt);
    return { channelId, providerConfigId, grantedAt };
  }

  /** Refuses while an active agent of the channel still runs on that account. */
  revokeAccount(channelId: string, providerConfigId: string): boolean {
    const inUse = (
      this.db
        .prepare('SELECT data_json FROM organizational_agents WHERE channel_id = ? AND active = 1')
        .all(channelId) as Array<{ data_json: string }>
    ).some(
      r =>
        (JSON.parse(r.data_json) as { providerConfigId?: string }).providerConfigId ===
        providerConfigId
    );
    if (inUse) {
      throw new ValidationError(
        'A conta ainda é usada por agentes ativos do canal; troque a conta deles antes de revogar.'
      );
    }
    return (
      this.db
        .prepare('DELETE FROM channel_accounts WHERE channel_id = ? AND provider_config_id = ?')
        .run(channelId, providerConfigId).changes > 0
    );
  }

  listAccountGrants(channelId: string): ChannelAccountGrant[] {
    return (
      this.db
        .prepare(
          'SELECT channel_id, provider_config_id, granted_at FROM channel_accounts WHERE channel_id = ? ORDER BY granted_at ASC'
        )
        .all(channelId) as Array<{
        channel_id: string;
        provider_config_id: string;
        granted_at: number;
      }>
    ).map(r => ({
      channelId: r.channel_id,
      providerConfigId: r.provider_config_id,
      grantedAt: r.granted_at,
    }));
  }

  isAccountGranted(channelId: string, providerConfigId: string): boolean {
    return Boolean(
      this.db
        .prepare('SELECT 1 FROM channel_accounts WHERE channel_id = ? AND provider_config_id = ?')
        .get(channelId, providerConfigId)
    );
  }

  // --------------------------------------------------------------------------
  // Tool grants
  // --------------------------------------------------------------------------

  setToolGrant(
    channelId: string,
    toolId: string,
    enabled: boolean,
    config: Record<string, string | number | boolean> = {}
  ): ChannelToolGrant {
    this.requireChannel(channelId);
    if (!/^[a-z0-9][a-z0-9._:-]{1,63}$/.test(toolId)) {
      throw new ValidationError(`Identificador de ferramenta inválido: ${toolId}`);
    }
    const parsedConfig = channelToolConfigSchema.safeParse(config);
    if (!parsedConfig.success) {
      throw new ValidationError(parsedConfig.error.issues[0]?.message ?? 'Configuração inválida');
    }
    const updatedAt = Date.now();
    this.db
      .prepare(
        `INSERT INTO channel_tool_grants (channel_id, tool_id, enabled, config_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(channel_id, tool_id) DO UPDATE SET
           enabled = excluded.enabled, config_json = excluded.config_json, updated_at = excluded.updated_at`
      )
      .run(channelId, toolId, enabled ? 1 : 0, JSON.stringify(parsedConfig.data), updatedAt);
    return { channelId, toolId, enabled, config: parsedConfig.data, updatedAt };
  }

  listToolGrants(channelId: string): ChannelToolGrant[] {
    return (
      this.db
        .prepare(
          'SELECT tool_id, enabled, config_json, updated_at FROM channel_tool_grants WHERE channel_id = ? ORDER BY tool_id'
        )
        .all(channelId) as Array<{
        tool_id: string;
        enabled: number;
        config_json: string;
        updated_at: number;
      }>
    ).map(r => ({
      channelId,
      toolId: r.tool_id,
      enabled: r.enabled === 1,
      config: JSON.parse(r.config_json) as Record<string, string | number | boolean>,
      updatedAt: r.updated_at,
    }));
  }

  /** Enabled tool ids of a channel (default-deny: a tool with no grant is not enabled). */
  enabledToolIds(channelId: string): Set<string> {
    return new Set(
      this.listToolGrants(channelId)
        .filter(g => g.enabled)
        .map(g => g.toolId)
    );
  }

  // --------------------------------------------------------------------------
  // Knowledge / memory (always scoped by channel)
  // --------------------------------------------------------------------------

  private hydrateKnowledge(r: KnowledgeRow): ChannelKnowledgeEntry {
    return {
      id: r.id,
      channelId: r.channel_id,
      kind: r.kind as ChannelKnowledgeEntry['kind'],
      title: r.title,
      content: r.content,
      sourceRef: r.source_ref ?? undefined,
      pinned: r.pinned === 1,
      createdBy: r.created_by,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  saveKnowledge(channelId: string, raw: ChannelKnowledgeInput): ChannelKnowledgeEntry {
    const channel = this.requireChannel(channelId);
    if (channel.status === 'archived') {
      throw new ChannelScopeError(`Canal ${channelId} arquivado.`, { channelId });
    }
    const parsed = channelKnowledgeInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Entrada de memória inválida');
    }
    const input = parsed.data;
    const now = Date.now();
    if (input.id) {
      const owner = this.db
        .prepare('SELECT channel_id FROM channel_knowledge WHERE id = ?')
        .get(input.id) as { channel_id: string } | undefined;
      if (owner && owner.channel_id !== channelId) {
        throw new ChannelScopeError(`A memória ${input.id} pertence a outro canal.`, {
          channelId,
          entryId: input.id,
        });
      }
    }
    const id = input.id ?? generateUUID();
    const prev = this.getKnowledge(channelId, id);
    this.db
      .prepare(
        `INSERT INTO channel_knowledge
           (id, channel_id, kind, title, content, source_ref, pinned, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           kind = excluded.kind, title = excluded.title, content = excluded.content,
           source_ref = excluded.source_ref, pinned = excluded.pinned, updated_at = excluded.updated_at`
      )
      .run(
        id,
        channelId,
        input.kind,
        input.title,
        input.content,
        input.sourceRef ?? null,
        input.pinned ? 1 : 0,
        input.createdBy,
        prev?.createdAt ?? now,
        now
      );
    return this.getKnowledge(channelId, id)!;
  }

  /** Returns null for entries of other channels (no existence oracle across channels). */
  getKnowledge(channelId: string, id: string): ChannelKnowledgeEntry | null {
    const row = this.db
      .prepare('SELECT * FROM channel_knowledge WHERE id = ? AND channel_id = ?')
      .get(id, channelId) as KnowledgeRow | undefined;
    return row ? this.hydrateKnowledge(row) : null;
  }

  listKnowledge(
    channelId: string,
    filter?: { pinnedOnly?: boolean; kind?: ChannelKnowledgeEntry['kind']; limit?: number }
  ): ChannelKnowledgeEntry[] {
    const clauses = ['channel_id = ?'];
    const args: unknown[] = [channelId];
    if (filter?.pinnedOnly) clauses.push('pinned = 1');
    if (filter?.kind) {
      clauses.push('kind = ?');
      args.push(filter.kind);
    }
    return (
      this.db
        .prepare(
          `SELECT * FROM channel_knowledge WHERE ${clauses.join(' AND ')} ORDER BY pinned DESC, updated_at DESC LIMIT ?`
        )
        .all(...args, filter?.limit ?? 200) as KnowledgeRow[]
    ).map(r => this.hydrateKnowledge(r));
  }

  deleteKnowledge(channelId: string, id: string): boolean {
    return (
      this.db
        .prepare('DELETE FROM channel_knowledge WHERE id = ? AND channel_id = ?')
        .run(id, channelId).changes > 0
    );
  }
}
