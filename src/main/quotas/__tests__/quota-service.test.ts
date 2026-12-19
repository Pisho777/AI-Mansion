import { describe, expect, it, vi } from 'vitest';
import type { AccountQuotaSnapshot, NativeAgentStatus, UsageRecord } from '@shared/types';
import {
  normalizeAntigravityUsage,
  normalizeClaudeUsage,
  normalizeCodexRateLimits,
} from '../quota-normalizers';
import type { QuotaReadTarget, QuotaReading } from '../quota-readers';
import {
  CONSUMPTION_PERIOD_MS,
  DEFAULT_QUOTA_REFRESH_MS,
  ProviderQuotaService,
  codexHomeAccountKey,
  maskEmail,
  type ProviderQuotaServiceDeps,
  type QuotaProviderConfig,
} from '../quota-service';
import {
  MOCK_ANTIGRAVITY_USAGE,
  MOCK_CLAUDE_USAGE,
  MOCK_CODEX_ACCOUNT,
  MOCK_CODEX_RATE_LIMITS,
  MOCK_CODEX_RATE_LIMITS_FREE,
} from './quota-fixtures';

function agent(
  kind: NativeAgentStatus['kind'],
  patch: Partial<NativeAgentStatus> = {}
): NativeAgentStatus {
  return {
    kind,
    name: { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' }[kind],
    installed: true,
    authorized: true,
    access: [],
    signIn: 'signed_in',
    account: `${kind}.mock@example.test`,
    ready: true,
    registrations: 1,
    ...patch,
  };
}

const READINGS: Record<string, () => QuotaReading> = {
  claude: () => ({ ...normalizeClaudeUsage(MOCK_CLAUDE_USAGE), source: 'mock claude' }),
  codex: () => ({
    ...normalizeCodexRateLimits(MOCK_CODEX_RATE_LIMITS, MOCK_CODEX_ACCOUNT),
    source: 'mock codex',
    accountEmail: 'codex.mock@example.test',
  }),
  antigravity: () => ({ ...normalizeAntigravityUsage(MOCK_ANTIGRAVITY_USAGE), source: 'mock agy' }),
};

function memoryStore() {
  const rows = new Map<string, AccountQuotaSnapshot>();
  return {
    rows,
    listSnapshots: () => [...rows].map(([accountKey, snapshot]) => ({ accountKey, snapshot })),
    saveSnapshot: (key: string, snapshot: AccountQuotaSnapshot) => void rows.set(key, snapshot),
  };
}

function setup(patch: Partial<ProviderQuotaServiceDeps> = {}, configs: QuotaProviderConfig[] = []) {
  let now = Date.parse('2030-01-01T00:00:00Z');
  const store = memoryStore();
  const read = vi.fn(async (target: QuotaReadTarget) => READINGS[target.kind]!());
  const updates: unknown[] = [];
  const deps: ProviderQuotaServiceDeps = {
    listAgents: async () => [agent('claude'), agent('codex'), agent('antigravity')],
    listProviderConfigs: () => configs,
    read,
    store,
    now: () => now,
    onUpdate: overview => updates.push(overview),
    ...patch,
  };
  const service = new ProviderQuotaService(deps);
  return { service, store, read, updates, advance: (ms: number) => (now += ms), now: () => now };
}

describe('ProviderQuotaService', () => {
  it('reads every signed-in account once and serves the overview from the cache', async () => {
    const { service, read } = setup();
    await service.refreshAll();
    expect(read).toHaveBeenCalledTimes(3);
    const overview = await service.overview();
    await service.overview();
    expect(read).toHaveBeenCalledTimes(3);
    expect(overview.accounts.map(a => [a.accountKey, a.snapshot?.status])).toEqual([
      ['claude:default', 'available'],
      ['codex:default', 'available'],
      ['antigravity:default', 'partial'],
    ]);
    expect(overview.lastSyncAt).toBe('2030-01-01T00:00:00.000Z');
    expect(overview.refreshIntervalMs).toBe(DEFAULT_QUOTA_REFRESH_MS);
  });

  it('never sends an e-mail or path to the renderer, only a masked label', async () => {
    const { service } = setup({}, [
      {
        id: 'cfg-home',
        adapterId: 'codex',
        providerKind: 'codex',
        name: 'Codex 2',
        settings: { codexHome: 'C:\\Users\\mock\\.codex-2' },
      },
    ]);
    await service.refreshAll();
    const json = JSON.stringify(await service.overview());
    expect(json).not.toContain('codex.mock@example.test');
    expect(json).not.toContain('.codex-2');
    expect(json).toContain('co•••@ex•••.test');
    expect(json).not.toContain('example');
    expect(maskEmail('a@b.c')).toBe('a•••@b•••.c');
    expect(maskEmail('not an email')).toBeUndefined();
  });

  it('runs one read per account even when refreshes overlap', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => (release = resolve));
    const read = vi.fn(async (target: QuotaReadTarget) => {
      await gate;
      return READINGS[target.kind]!();
    });
    const { service } = setup({ read });
    const first = service.refresh('codex:default');
    const second = service.refresh('codex:default');
    await Promise.resolve();
    expect(
      (await service.overview()).accounts.find(a => a.accountKey === 'codex:default')?.refreshing
    ).toBe(true);
    release();
    await Promise.all([first, second]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps the last valid reading, marked stale, when a read fails', async () => {
    const { service, read, advance } = setup();
    await service.refresh('codex:default');
    read.mockRejectedValueOnce(new Error('O Codex não respondeu.'));
    advance(10 * 60_000);
    const result = await service.refresh('codex:default');
    expect(result).toMatchObject({ ok: false, status: 'stale' });
    expect(result.message).toMatch(/últimos dados válidos/);
    const codex = (await service.overview()).accounts.find(a => a.accountKey === 'codex:default')!;
    expect(codex.snapshot?.status).toBe('stale');
    expect(codex.snapshot?.limits.length).toBeGreaterThan(0);
    expect(codex.snapshot?.lastUpdatedAt).toBe('2030-01-01T00:00:00.000Z');
    expect(codex.snapshot?.error).toBe('O Codex não respondeu.');
  });

  it('shows an error, with no numbers, when the very first read fails', async () => {
    const { service, read } = setup();
    read.mockRejectedValueOnce(new Error('falhou'));
    await service.refresh('claude:default');
    const claude = (await service.overview()).accounts.find(
      a => a.accountKey === 'claude:default'
    )!;
    expect(claude.snapshot).toMatchObject({ status: 'error', limits: [], error: 'falhou' });
  });

  it('marks an old reading stale even without a failure', async () => {
    const { service, advance } = setup();
    await service.refresh('claude:default');
    advance(4 * DEFAULT_QUOTA_REFRESH_MS);
    const claude = (await service.overview()).accounts.find(
      a => a.accountKey === 'claude:default'
    )!;
    expect(claude.snapshot?.status).toBe('stale');
  });

  it('restores the last reading saved before a restart', async () => {
    const first = setup();
    await first.service.refreshAll();
    const restarted = new ProviderQuotaService({
      listAgents: async () => [agent('claude'), agent('codex'), agent('antigravity')],
      listProviderConfigs: () => [],
      read: vi.fn(),
      store: first.store,
      now: first.now,
    });
    const overview = await restarted.overview();
    expect(overview.accounts.every(a => a.snapshot?.limits.length)).toBe(true);
  });

  it('automatic refreshes leave a recent reading alone; manual ones read again', async () => {
    const { service, read, advance } = setup();
    await service.refreshAll({ auto: true });
    advance(10_000);
    await service.refreshAll({ auto: true });
    expect(read).toHaveBeenCalledTimes(3);
    await service.refresh('antigravity:default');
    expect(read).toHaveBeenCalledTimes(4);
  });

  it('does not read signed-out, unauthorized or missing agents, and shows none of their data', async () => {
    const { service, read } = setup({
      listAgents: async () => [
        agent('claude', { signIn: 'signed_out', account: undefined }),
        agent('codex', { authorized: false }),
        agent('antigravity', { installed: false }),
      ],
    });
    const results = await service.refreshAll();
    expect(read).not.toHaveBeenCalled();
    expect(results.every(r => r.status === 'skipped')).toBe(true);
    const overview = await service.overview();
    expect(overview.accounts.map(a => a.authState)).toEqual([
      'signed_out',
      'not_authorized',
      'not_installed',
    ]);
    expect(overview.accounts.every(a => a.snapshot === null && a.blockedReason)).toBe(true);
  });

  it('isolates accounts: a separate Codex home is its own account, read with its own folder', async () => {
    const home = 'C:\\Users\\mock\\.codex-trabalho';
    const reads: QuotaReadTarget[] = [];
    const { service } = setup(
      {
        read: async target => {
          reads.push(target);
          if (target.codexHome) {
            return {
              ...normalizeCodexRateLimits(MOCK_CODEX_RATE_LIMITS_FREE),
              source: 'mock',
              accountEmail: 'work.mock@example.test',
            };
          }
          return READINGS[target.kind]!();
        },
      },
      [
        {
          id: 'cfg-a',
          adapterId: 'codex',
          providerKind: 'codex',
          name: 'Codex pessoal',
          settings: { codexHome: '' },
        },
        {
          id: 'cfg-b',
          adapterId: 'codex-work',
          providerKind: 'codex',
          name: 'Codex trabalho',
          settings: { codexHome: home },
        },
        {
          id: 'cfg-c',
          adapterId: 'codex-work-2',
          providerKind: 'codex',
          name: 'Codex trabalho 2',
          settings: { codexHome: home },
        },
      ]
    );
    await service.refreshAll();
    const key = codexHomeAccountKey(home);
    expect(key).toMatch(/^codex:home:[a-f0-9]{12}$/);
    expect(reads.filter(r => r.codexHome === home)).toHaveLength(1);
    const overview = await service.overview();
    const personal = overview.accounts.find(a => a.accountKey === 'codex:default')!;
    const work = overview.accounts.find(a => a.accountKey === key)!;
    expect(personal.snapshot?.plan?.tier).toBe('plus');
    expect(work.snapshot?.plan?.tier).toBe('free');
    expect(work.registrations.map(r => r.providerConfigId)).toEqual(['cfg-b', 'cfg-c']);
    expect(personal.registrations.map(r => r.providerConfigId)).toEqual(['cfg-a']);
    expect(work.accountLabel).toBe('wo•••@ex•••.test');
  });

  it('never shows a stale reading of another identity on the same sign-in', async () => {
    let email = 'first.mock@example.test';
    const { service, read } = setup({
      listAgents: async () => [agent('claude', { account: email })],
    });
    await service.refreshAll();
    email = 'second.mock@example.test';
    read.mockRejectedValueOnce(new Error('falhou'));
    await service.refreshAll();
    const claude = (await service.overview()).accounts.find(
      a => a.accountKey === 'claude:default'
    )!;
    expect(claude.snapshot).toMatchObject({ status: 'error', limits: [] });
  });

  it('serves the agents panel from the same cache', async () => {
    const { service, read } = setup();
    const windows = await service.compactWindows('antigravity');
    expect(read).toHaveBeenCalledTimes(1);
    // The inactive 5-hour bucket and the bucket without numbers are left out.
    expect(windows).toEqual([
      {
        group: 'Mock Gemini Models',
        usedPercent: 100,
        windowMinutes: 10_080,
        resetsAt: Date.parse('2030-01-02T00:00:00Z'),
      },
      {
        group: 'Mock Claude and GPT models',
        usedPercent: 1,
        windowMinutes: 10_080,
        resetsAt: Date.parse('2030-01-05T18:04:14Z'),
      },
      { group: 'Mock Claude and GPT models', usedPercent: 0, windowMinutes: 300 },
    ]);
    await service.compactWindows('antigravity');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('emits the overview to the renderer after each refresh', async () => {
    const { service, updates } = setup();
    await service.refreshAll();
    expect(updates.length).toBeGreaterThan(0);
  });
});

describe('internal consumption per agent', () => {
  const record = (patch: Partial<UsageRecord>): UsageRecord => ({
    id: Math.random().toString(36),
    adapterId: 'claude',
    modelId: 'mock-model',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 100,
    costUsd: null,
    usageSource: 'provider_reported',
    isLocal: false,
    recordedAt: Date.parse('2030-01-01T00:00:00Z'),
    ...patch,
  });

  it('groups measured tokens by account and agent, and never guesses an account', async () => {
    const home = 'C:\\mock\\.codex-b';
    const sinceSeen: number[] = [];
    const { service } = setup(
      {
        listUsageRecords: since => {
          sinceSeen.push(since);
          return [
            record({ adapterId: 'claude', agentProfileId: 'ag-1', totalTokens: 300 }),
            record({ adapterId: 'claude', agentProfileId: 'ag-2', totalTokens: 100 }),
            record({
              adapterId: 'codex',
              providerConfigId: 'cfg-b',
              agentProfileId: 'ag-1',
              totalTokens: 50,
            }),
            record({ adapterId: 'codex', sessionId: 'sess-a', totalTokens: 20 }),
            // Two Codex sign-ins share this adapter id: the run cannot be placed.
            record({ adapterId: 'codex-shared', totalTokens: 7 }),
            record({ adapterId: 'ollama', totalTokens: 9999 }),
          ];
        },
        providerConfigOfSession: id => (id === 'sess-a' ? 'cfg-a' : undefined),
        agentNames: () =>
          new Map([
            ['ag-1', 'Ana'],
            ['ag-2', 'Bruno'],
          ]),
      },
      [
        {
          id: 'cfg-claude',
          adapterId: 'claude',
          providerKind: 'claude',
          name: 'Claude',
          settings: {},
        },
        { id: 'cfg-a', adapterId: 'codex', providerKind: 'codex', name: 'A', settings: {} },
        {
          id: 'cfg-b',
          adapterId: 'codex-b',
          providerKind: 'codex',
          name: 'B',
          settings: { codexHome: home },
        },
        {
          id: 'cfg-s1',
          adapterId: 'codex-shared',
          providerKind: 'codex',
          name: 'S1',
          settings: {},
        },
        {
          id: 'cfg-s2',
          adapterId: 'codex-shared',
          providerKind: 'codex',
          name: 'S2',
          settings: { codexHome: home },
        },
        { id: 'cfg-o', adapterId: 'ollama', providerKind: 'ollama', name: 'O', settings: {} },
      ]
    );
    const overview = await service.overview();
    expect(sinceSeen[0]).toBe(Date.parse('2030-01-01T00:00:00Z') - CONSUMPTION_PERIOD_MS);
    const claude = overview.consumption.find(c => c.accountKey === 'claude:default')!;
    expect(claude.totalTokens).toBe(400);
    expect(claude.agents.map(a => [a.agentName, a.sharePercent])).toEqual([
      ['Ana', 75],
      ['Bruno', 25],
    ]);
    expect(
      overview.consumption.find(c => c.accountKey === codexHomeAccountKey(home))?.totalTokens
    ).toBe(50);
    const codexDefault = overview.consumption.find(c => c.accountKey === 'codex:default')!;
    expect(codexDefault.agents[0]).toMatchObject({
      agentName: 'Sem agente identificado',
      totalTokens: 20,
    });
    expect(overview.unattributedTokens).toBe(7);
  });
});
