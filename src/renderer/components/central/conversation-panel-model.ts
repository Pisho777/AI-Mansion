/**
 * Pure model for the Central conversations side panel (contrato-sessoes-workflows §1).
 * Each conversation is a bot; bots are grouped by provider kind. No React, no IPC: testable.
 */
import type {
  ActiveSessionView,
  OperationalAgentSummary,
  ProviderConfigRecord,
} from '@shared/types';

/** Display order requested by the Master: local runtimes, CLIs, then cloud APIs. */
export const PROVIDER_ORDER = [
  'lmstudio',
  'ollama',
  'claude',
  'codex',
  'hermes',
  'antigravity',
  'openai',
  'anthropic',
  'google',
  'nvidia',
  'mock',
  'other',
] as const;

const PROVIDER_LABELS: Record<string, string> = {
  lmstudio: 'LM Studio',
  ollama: 'Ollama',
  claude: 'Claude Code',
  codex: 'Codex',
  hermes: 'Hermes',
  antigravity: 'Antigravity',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  nvidia: 'NVIDIA',
  mock: 'Mock (teste)',
  other: 'Outros',
};

const KNOWN_KINDS = new Set<string>(PROVIDER_ORDER);

export function providerLabel(kind: string): string {
  return PROVIDER_LABELS[kind] ?? kind;
}

/**
 * Provider kind used for grouping. The explicit kind wins; otherwise a runtime id that is itself
 * a known kind (`hermes`, `codex`…) is used; anything else (e.g. `prov_xxx` without account)
 * falls into "other".
 */
export function resolveProviderKind(
  kind: string | null | undefined,
  fallbackId?: string | null
): string {
  const trimmed = kind?.trim();
  if (trimmed) return trimmed;
  if (fallbackId && KNOWN_KINDS.has(fallbackId)) return fallbackId;
  return 'other';
}

export type StatusTone = 'idle' | 'busy' | 'approval' | 'error' | 'offline';

/** Maps the session AgentStatus to the five tones the panel draws (contract §1.2). */
export function sessionStatusTone(status: string, connected: boolean): StatusTone {
  switch (status) {
    case 'thinking':
    case 'working':
    case 'researching':
    case 'waiting_response':
    case 'finalizing':
      return 'busy';
    case 'waiting_approval':
      return 'approval';
    case 'error':
      return 'error';
    case 'disconnected':
    case 'offline':
    case 'initializing':
      return 'offline';
    default:
      return connected ? 'idle' : 'offline';
  }
}

const STATUS_LABELS: Record<string, string> = {
  idle: 'pronto',
  thinking: 'pensando',
  working: 'trabalhando',
  researching: 'pesquisando',
  waiting_response: 'aguardando resposta',
  waiting_approval: 'aguardando sua aprovação',
  finalizing: 'finalizando',
  error: 'erro',
  disconnected: 'desconectado',
  offline: 'offline',
  initializing: 'iniciando',
};

export function sessionStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

/** Replaces the bot by `sessionId` (events are full views, not deltas) and keeps the order. */
export function upsertSession(
  list: ActiveSessionView[],
  session: ActiveSessionView
): ActiveSessionView[] {
  const next = list.filter(s => s.sessionId !== session.sessionId);
  next.push(session);
  return sortSessions(next);
}

/** Running first, then most recent message (same order as the backend, contract §1.1). */
export function sortSessions(list: ActiveSessionView[]): ActiveSessionView[] {
  return [...list].sort((a, b) => {
    if (a.running !== b.running) return a.running ? -1 : 1;
    return b.lastMessageAt - a.lastMessageAt;
  });
}

export interface ProviderAccountState {
  id: string;
  adapterId: string;
  name: string;
  enabled: boolean;
  healthy: boolean;
  /** Human reason when the account cannot run turns now (not logged in, disabled…). */
  problem?: string;
}

export interface ProviderGroup {
  kind: string;
  label: string;
  sessions: ActiveSessionView[];
  agents: OperationalAgentSummary[];
  accounts: ProviderAccountState[];
  runningCount: number;
  /** True when at least one agent of this provider can take a turn now. */
  anyExecutable: boolean;
}

const CONNECTION_PROBLEMS: Record<string, string> = {
  not_configured: 'não configurado',
  not_installed: 'CLI não instalada',
  installed: 'instalado, sem login verificado',
  unauthenticated: 'sem login',
  authenticating: 'login em andamento',
  disconnected: 'desconectado',
  limit_reached: 'limite de uso atingido',
  auth_error: 'erro de login',
  connection_error: 'erro de conexão',
  unavailable: 'indisponível',
};

export function accountState(account: ProviderConfigRecord): ProviderAccountState {
  let problem: string | undefined;
  if (!account.enabled) problem = 'conta desativada';
  else if (!account.healthy) {
    problem =
      CONNECTION_PROBLEMS[account.connectionState] ??
      account.authStatus ??
      account.lastError ??
      'desconectado';
  }
  return {
    id: account.id,
    adapterId: account.adapterId,
    name: account.name,
    enabled: account.enabled,
    healthy: account.healthy,
    problem,
  };
}

/**
 * Builds the provider groups for the side panel: every provider that has a session, an agent or
 * an account appears, so the Master always sees where to start a conversation.
 */
export function groupByProvider(
  sessions: ActiveSessionView[],
  agents: OperationalAgentSummary[],
  accounts: ProviderConfigRecord[] = []
): ProviderGroup[] {
  const groups = new Map<string, ProviderGroup>();
  const ensure = (kind: string): ProviderGroup => {
    let group = groups.get(kind);
    if (!group) {
      group = {
        kind,
        label: providerLabel(kind),
        sessions: [],
        agents: [],
        accounts: [],
        runningCount: 0,
        anyExecutable: false,
      };
      groups.set(kind, group);
    }
    return group;
  };

  for (const account of accounts) {
    ensure(resolveProviderKind(account.providerKind, account.adapterId)).accounts.push(
      accountState(account)
    );
  }
  for (const agent of agents) {
    const group = ensure(resolveProviderKind(agent.providerKind, agent.adapterId));
    group.agents.push(agent);
    if (agent.executable) group.anyExecutable = true;
  }
  for (const session of sortSessions(sessions)) {
    const group = ensure(resolveProviderKind(session.providerKind, session.agentId));
    group.sessions.push(session);
    if (session.running) group.runningCount += 1;
  }

  const rank = (kind: string) => {
    const idx = (PROVIDER_ORDER as readonly string[]).indexOf(kind);
    return idx === -1 ? PROVIDER_ORDER.length : idx;
  };
  return [...groups.values()].sort(
    (a, b) => rank(a.kind) - rank(b.kind) || a.label.localeCompare(b.label)
  );
}

/** Why an agent cannot start a turn, in plain words for the Master (never silent). */
export function agentBlockReason(agent: OperationalAgentSummary): string | null {
  if (agent.executable) return null;
  const reason = agent.unavailableReason?.trim();
  return reason ? reason : 'Provedor desconectado ou sem login';
}

/** Default title for a new conversation (the conversation name is the bot name). */
export function defaultConversationTitle(
  agent: Pick<OperationalAgentSummary, 'name'>,
  existingTitles: string[]
): string {
  const base = agent.name.trim() || 'Conversa';
  if (!existingTitles.includes(base)) return base;
  let n = 2;
  while (existingTitles.includes(`${base} #${n}`)) n += 1;
  return `${base} #${n}`;
}
