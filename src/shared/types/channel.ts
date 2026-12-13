/**
 * Video Production Farm — channel domain (ADR-013).
 * A Channel is the isolation boundary: team, memory, files, accounts, tools and queue.
 */

export type ChannelStatus = 'active' | 'paused' | 'archived';

/** Fixed workspace sub-folders, one per production stage. */
export const CHANNEL_WORKSPACE_FOLDERS = [
  'research',
  'scripts',
  'voice',
  'assets',
  'editing',
  'thumbnails',
  'exports',
  'published',
] as const;
export type ChannelWorkspaceFolder = (typeof CHANNEL_WORKSPACE_FOLDERS)[number];

export interface ChannelBrand {
  /** Short editorial voice description ("didático, bem-humorado, sem gírias") */
  voiceAndTone: string;
  /** Visual identity notes: palette, fonts, logo usage */
  visualIdentity: string;
  /** Hex colours used by thumbnails and captions */
  palette: string[];
  /** Language of the produced content, BCP-47 (e.g. pt-BR) */
  language: string;
}

export interface ChannelEditorialRules {
  /** Rules every script must follow */
  rules: string[];
  /** Topics the channel never covers */
  forbiddenTopics: string[];
  /** Target duration of a video in seconds */
  targetDurationSec: number;
  /** Video format: horizontal long-form or vertical short */
  format: 'long_16x9' | 'short_9x16';
}

export interface ChannelProductionGoals {
  /** Videos per week the Master wants (0 = no goal) */
  videosPerWeek: number;
  /** Maximum productions running at the same time for this channel */
  maxConcurrentProductions: number;
}

export interface ChannelPublishingSettings {
  /** Target platform; publishing needs an authorized account (none by default) */
  platform: 'none' | 'youtube';
  /**
   * Always true until the Master explicitly authorizes auto-publishing for this channel
   * after real tests. The repository refuses `false` without `autoPublishAuthorization`.
   */
  requireHumanApproval: boolean;
  autoPublishAuthorization?: {
    authorizedBy: 'master';
    authorizedAt: number;
    note: string;
  };
  defaultVisibility: 'private' | 'unlisted' | 'public';
}

export interface ChannelSettings {
  niche: string;
  targetAudience: string;
  brand: ChannelBrand;
  editorial: ChannelEditorialRules;
  goals: ChannelProductionGoals;
  publishing: ChannelPublishingSettings;
}

export interface Channel {
  /** Permanent id, `ch_<uuid>` */
  id: string;
  /** Immutable, filesystem-safe slug */
  slug: string;
  name: string;
  description: string;
  status: ChannelStatus;
  settings: ChannelSettings;
  /** Absolute path of the channel workspace on disk */
  workspaceRoot: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChannelInput {
  id?: string;
  name: string;
  slug?: string;
  description?: string;
  status?: ChannelStatus;
  settings?: Partial<Omit<ChannelSettings, 'brand' | 'editorial' | 'goals' | 'publishing'>> & {
    brand?: Partial<ChannelBrand>;
    editorial?: Partial<ChannelEditorialRules>;
    goals?: Partial<ChannelProductionGoals>;
    publishing?: Partial<ChannelPublishingSettings>;
  };
}

export type ChannelKnowledgeKind = 'memory' | 'reference' | 'style_guide' | 'source' | 'lesson';

/** Channel memory / knowledge base entry. Never shared implicitly with other channels. */
export interface ChannelKnowledgeEntry {
  id: string;
  channelId: string;
  kind: ChannelKnowledgeKind;
  title: string;
  content: string;
  /** URL or task/deliverable reference the entry came from */
  sourceRef?: string;
  /** Include in the channel prompt layer of every task */
  pinned: boolean;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChannelKnowledgeInput {
  id?: string;
  kind: ChannelKnowledgeKind;
  title: string;
  content: string;
  sourceRef?: string;
  pinned?: boolean;
  createdBy?: string;
}

/** A provider account (provider_configs.id) authorized for a channel. */
export interface ChannelAccountGrant {
  channelId: string;
  providerConfigId: string;
  grantedAt: number;
}

/** A farm tool enabled for a channel, with channel-specific configuration. */
export interface ChannelToolGrant {
  channelId: string;
  toolId: string;
  enabled: boolean;
  /** Non-secret configuration (e.g. voice name). Secrets stay in SecretsManager. */
  config: Record<string, string | number | boolean>;
  updatedAt: number;
}

/** Metadata-only view the Global Farm Orchestrator is allowed to see. */
export interface FarmChannelSummary {
  channelId: string;
  name: string;
  status: ChannelStatus;
  niche: string;
  agents: { total: number; busy: number; available: number };
  productions: { active: number; completed: number; failed: number; paused: number };
  tasks: {
    pending: number;
    running: number;
    waitingApproval: number;
    failed: number;
    completed: number;
  };
  /** Titles are metadata; task content, deliverables and conversations are not included */
  blockedTasks: Array<{ taskId: string; title: string; reason: string }>;
  lastActivityAt?: number;
}

export interface FarmOverviewSnapshot {
  generatedAt: number;
  channels: FarmChannelSummary[];
  totals: {
    channels: number;
    activeChannels: number;
    activeProductions: number;
    completedProductions: number;
    failedTasks: number;
  };
}

export interface ChannelContentAccessGrant {
  channelId: string;
  /** Who asked for full content (e.g. 'global_orchestrator') */
  requester: string;
  reason: string;
  grantedBy: 'master';
}
