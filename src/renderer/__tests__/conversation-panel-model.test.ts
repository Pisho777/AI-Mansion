import { describe, expect, it } from 'vitest';
import type {
  ActiveSessionView,
  OperationalAgentSummary,
  ProviderConfigRecord,
} from '@shared/types';
import {
  accountState,
  agentBlockReason,
  defaultConversationTitle,
  groupByProvider,
  resolveProviderKind,
  sessionStatusTone,
  upsertSession,
} from '../components/central/conversation-panel-model';

function session(over: Partial<ActiveSessionView>): ActiveSessionView {
  return {
    sessionId: 's1',
    characterId: 'c1',
    characterName: 'Helena',
    agentId: 'codex',
    agentProfileId: null,
    providerId: null,
    providerKind: 'codex',
    modelId: '',
    title: 'Conversa',
    operationalStatus: 'idle',
    activeTool: null,
    connected: true,
    running: false,
    lastError: null,
    lastMessageAt: 0,
    updatedAt: 0,
    ...over,
  };
}

function agent(over: Partial<OperationalAgentSummary>): OperationalAgentSummary {
  return {
    id: 'ag1',
    name: 'Agente',
    description: '',
    adapterId: 'codex',
    providerKind: 'codex',
    active: true,
    connected: true,
    operationalStatus: 'idle',
    executable: true,
    ...over,
  };
}

function account(over: Partial<ProviderConfigRecord>): ProviderConfigRecord {
  return {
    id: 'prov_1',
    adapterId: 'prov_1',
    providerKind: 'antigravity',
    name: 'Antigravity',
    enabled: true,
    defaultModel: '',
    settings: {},
    hasSecret: false,
    status: 'idle',
    connectionState: 'connected',
    healthy: true,
    capabilities: {} as ProviderConfigRecord['capabilities'],
    createdAt: 0,
    updatedAt: 0,
    ...over,
  };
}

describe('conversation panel model', () => {
  it('groups sessions by providerKind in the requested provider order', () => {
    const groups = groupByProvider(
      [
        session({ sessionId: 'a', providerKind: 'openai', title: 'GPT' }),
        session({ sessionId: 'b', providerKind: 'lmstudio', title: 'Local' }),
        session({ sessionId: 'c', providerKind: 'claude', title: 'Claude 1' }),
        session({ sessionId: 'd', providerKind: 'claude', title: 'Claude 2', running: true }),
      ],
      []
    );
    expect(groups.map(g => g.kind)).toEqual(['lmstudio', 'claude', 'openai']);
    const claude = groups.find(g => g.kind === 'claude')!;
    expect(claude.label).toBe('Claude Code');
    // running bots come first inside the group
    expect(claude.sessions.map(s => s.sessionId)).toEqual(['d', 'c']);
    expect(claude.runningCount).toBe(1);
  });

  it('shows providers that only have agents or accounts so a conversation can be started', () => {
    const groups = groupByProvider(
      [],
      [agent({ id: 'x', providerKind: 'hermes', adapterId: 'hermes' })],
      [account({ providerKind: 'antigravity', healthy: false, connectionState: 'unauthenticated' })]
    );
    expect(groups.map(g => g.kind)).toEqual(['hermes', 'antigravity']);
    const anti = groups.find(g => g.kind === 'antigravity')!;
    expect(anti.accounts[0]!.problem).toBe('sem login');
    expect(anti.anyExecutable).toBe(false);
    expect(groups.find(g => g.kind === 'hermes')!.anyExecutable).toBe(true);
  });

  it('falls back to the runtime id, then to "other", when providerKind is missing', () => {
    expect(resolveProviderKind(null, 'hermes')).toBe('hermes');
    expect(resolveProviderKind(undefined, 'prov_abc')).toBe('other');
    expect(resolveProviderKind('nvidia', 'prov_abc')).toBe('nvidia');
    const groups = groupByProvider([session({ providerKind: null, agentId: 'prov_zz' })], []);
    expect(groups[0]!.kind).toBe('other');
  });

  it('replaces a bot by sessionId on session.state_changed (full view, not delta)', () => {
    const list = [session({ sessionId: 'a', lastMessageAt: 5 }), session({ sessionId: 'b' })];
    const next = upsertSession(
      list,
      session({ sessionId: 'b', running: true, operationalStatus: 'working', activeTool: 'web' })
    );
    expect(next).toHaveLength(2);
    expect(next[0]!.sessionId).toBe('b');
    expect(next[0]!.activeTool).toBe('web');
    const added = upsertSession(next, session({ sessionId: 'c', lastMessageAt: 9 }));
    expect(added.map(s => s.sessionId)).toEqual(['b', 'c', 'a']);
  });

  it('maps operational status to the five panel tones (contract §1.2)', () => {
    expect(sessionStatusTone('researching', true)).toBe('busy');
    expect(sessionStatusTone('finalizing', true)).toBe('busy');
    expect(sessionStatusTone('waiting_approval', true)).toBe('approval');
    expect(sessionStatusTone('error', true)).toBe('error');
    expect(sessionStatusTone('disconnected', false)).toBe('offline');
    expect(sessionStatusTone('idle', false)).toBe('offline');
    expect(sessionStatusTone('idle', true)).toBe('idle');
  });

  it('explains why an agent cannot run instead of failing silently', () => {
    expect(agentBlockReason(agent({ executable: true }))).toBeNull();
    expect(
      agentBlockReason(agent({ executable: false, unavailableReason: 'Conta desativada' }))
    ).toBe('Conta desativada');
    expect(agentBlockReason(agent({ executable: false }))).toMatch(/sem login/);
    expect(accountState(account({ enabled: false })).problem).toBe('conta desativada');
    expect(accountState(account({})).problem).toBeUndefined();
  });

  it('names new conversations after the agent without duplicating titles', () => {
    expect(defaultConversationTitle({ name: 'Revisor' }, [])).toBe('Revisor');
    expect(defaultConversationTitle({ name: 'Revisor' }, ['Revisor', 'Revisor #2'])).toBe(
      'Revisor #3'
    );
  });
});
