/**
 * Cotas e Planos — grading rules and rendered structure. All data is MOCK.
 */

import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { QuotaAccountView, QuotaLimit, QuotaOverview } from '@shared/types';
import { QuotasPlansPanel } from '../components/central/QuotasPlansPanel';
import {
  accountVisualState,
  formatReset,
  groupLimits,
  limitBarTone,
  limitLevel,
  summarize,
} from '../components/central/quota-overview-model';

const thresholds = { warningPercent: 80, criticalPercent: 90 };
const limit = (patch: Partial<QuotaLimit>): QuotaLimit => ({
  id: 'l',
  label: 'Janela de 5 horas',
  scope: 'account',
  source: 'official',
  ...patch,
});
const account = (patch: Partial<QuotaAccountView>): QuotaAccountView => ({
  accountKey: 'codex:default',
  providerId: 'codex',
  providerName: 'Codex',
  accountLabel: 'mo•••@example.test',
  authState: 'signed_in',
  registrations: [],
  refreshing: false,
  snapshot: {
    providerId: 'codex',
    accountId: 'codex:default',
    plan: { name: 'ChatGPT Plus', tier: 'plus', source: 'official' },
    limits: [limit({ id: 'a', usedPercent: 10, remainingPercent: 90 })],
    status: 'available',
    source: 'mock',
    lastUpdatedAt: new Date().toISOString(),
  },
  ...patch,
});

const MOCK_OVERVIEW: QuotaOverview = {
  refreshIntervalMs: 300_000,
  thresholds,
  lastSyncAt: new Date().toISOString(),
  unattributedTokens: 0,
  consumption: [],
  accounts: [
    account({}),
    account({
      accountKey: 'claude:default',
      providerId: 'claude',
      providerName: 'Claude Code',
      snapshot: {
        providerId: 'claude',
        accountId: 'claude:default',
        limits: [
          limit({ id: 'five_hour', usedPercent: 85, remainingPercent: 15 }),
          limit({
            id: 'seven_day',
            label: 'Limite semanal',
            usedPercent: 100,
            remainingPercent: 0,
          }),
          limit({
            id: 'opus',
            label: 'Limite semanal',
            scope: 'model_group',
            groupLabel: 'Opus',
            usedPercent: 92,
            remainingPercent: 8,
          }),
        ],
        status: 'partial',
        source: 'mock',
        lastUpdatedAt: new Date().toISOString(),
      },
    }),
    account({
      accountKey: 'antigravity:default',
      providerId: 'antigravity',
      providerName: 'Antigravity',
      authState: 'not_authorized',
      blockedReason: 'Autorize o uso do Antigravity para consultar as cotas.',
      snapshot: null,
    }),
  ],
};

describe('quota grading', () => {
  it('uses the configured thresholds and reserves red for a spent limit', () => {
    expect(limitLevel(limit({ usedPercent: 79.9 }), thresholds)).toBe('normal');
    expect(limitLevel(limit({ usedPercent: 80 }), thresholds)).toBe('warning');
    expect(limitLevel(limit({ usedPercent: 90 }), thresholds)).toBe('critical');
    expect(limitLevel(limit({ usedPercent: 100 }), thresholds)).toBe('exhausted');
    expect(limitBarTone('critical')).toBe('warning');
    expect(limitBarTone('exhausted')).toBe('danger');
    expect(
      limitLevel(limit({ usedPercent: 50 }), { warningPercent: 40, criticalPercent: 45 })
    ).toBe('critical');
  });

  it('treats missing numbers as unknown, not as zero, and inactive limits apart', () => {
    expect(limitLevel(limit({}), thresholds)).toBe('unknown');
    expect(limitLevel(limit({ remainingPercent: 5 }), thresholds)).toBe('critical');
    expect(limitLevel(limit({ usedPercent: 100, inactive: true }), thresholds)).toBe('inactive');
  });

  it("lets the provider's own grade raise the level, never lower it", () => {
    expect(limitLevel(limit({ usedPercent: 20, providerSeverity: 'critical' }), thresholds)).toBe(
      'critical'
    );
    expect(limitLevel(limit({ usedPercent: 100, providerSeverity: 'normal' }), thresholds)).toBe(
      'exhausted'
    );
  });

  it('gives each account one state, with refresh and failures first', () => {
    expect(accountVisualState(account({ refreshing: true }), thresholds)).toBe('refreshing');
    expect(accountVisualState(account({ snapshot: null }), thresholds)).toBe('unavailable');
    const stale = account({});
    stale.snapshot = { ...stale.snapshot!, status: 'stale', error: 'x' };
    expect(accountVisualState(stale, thresholds)).toBe('stale');
    const failed = account({});
    failed.snapshot = { ...failed.snapshot!, status: 'error', limits: [] };
    expect(accountVisualState(failed, thresholds)).toBe('error');
    expect(accountVisualState(MOCK_OVERVIEW.accounts[1]!, thresholds)).toBe('exhausted');
    expect(accountVisualState(MOCK_OVERVIEW.accounts[0]!, thresholds)).toBe('normal');
  });

  it('counts accounts without adding percentages across providers', () => {
    expect(summarize(MOCK_OVERVIEW)).toEqual({
      connected: 2,
      withQuota: 2,
      nearLimit: 1,
      staleOrUnavailable: 1,
      lastSyncAt: MOCK_OVERVIEW.lastSyncAt,
    });
  });

  it('puts the account windows first and keeps each model group together', () => {
    const groups = groupLimits(MOCK_OVERVIEW.accounts[1]!.snapshot!.limits);
    expect(groups.map(g => [g.group, g.limits.length])).toEqual([
      [undefined, 2],
      ['Opus', 1],
    ]);
  });

  it('shows reset times only when the provider gave one', () => {
    expect(formatReset(undefined)).toBeUndefined();
    const now = Date.parse('2030-01-01T00:00:00Z');
    expect(formatReset('2030-01-01T02:15:00Z', now)).toMatch(/^renova em 2 h 15 min/);
    expect(formatReset('2030-01-03T01:00:00Z', now)).toMatch(/^renova em 2 d 1 h/);
  });
});

describe('Cotas e Planos panel', () => {
  const html = renderToStaticMarkup(
    <QuotasPlansPanel onNotification={() => undefined} initialOverview={MOCK_OVERVIEW} />
  );

  it('shows the consolidated header', () => {
    for (const text of [
      'Contas conectadas',
      'Com cotas disponíveis',
      'Próximas do limite',
      'Desatualizadas ou indisponíveis',
      'Última sincronização',
      'Atualizar todas',
      'a cada 5 min',
    ]) {
      expect(html).toContain(text);
    }
  });

  it('shows one card per account with plan, sign-in state and limit bars', () => {
    expect(html.match(/data-testid="quota-account"/g)).toHaveLength(3);
    expect(html).toContain('ChatGPT Plus');
    expect(html).toContain('Plano não informado');
    expect(html).toContain('10% usado · 90% restante');
    expect(html).toContain('data-state="exhausted"');
    expect(html).toContain('Esgotado');
    expect(html).toContain('Atenção');
    expect(html).toContain('Renovação não informada');
  });

  it('explains an account that cannot be read instead of showing numbers', () => {
    expect(html).toContain('Autorize o uso do Antigravity para consultar as cotas.');
    expect(html).toContain('Uso não autorizado');
  });

  it('keeps model groups for the details unless the account has only group limits', () => {
    expect(html).toContain('Detalhes (+1 cotas)');
    expect(html).not.toContain('cota compartilhada pelo grupo');
    const groupsOnly = renderToStaticMarkup(
      <QuotasPlansPanel
        onNotification={() => undefined}
        initialOverview={{
          ...MOCK_OVERVIEW,
          accounts: [
            account({
              snapshot: {
                ...account({}).snapshot!,
                limits: [
                  limit({
                    id: 'g',
                    scope: 'model_group',
                    groupLabel: 'Mock Gemini',
                    usedPercent: 30,
                    remainingPercent: 70,
                  }),
                ],
              },
            }),
          ],
        }}
      />
    );
    expect(groupsOnly).toContain('Mock Gemini');
    expect(groupsOnly).toContain('cota compartilhada pelo grupo');
  });

  it('shows model groups, method, notes and internal consumption when expanded', () => {
    const expanded = renderToStaticMarkup(
      <QuotasPlansPanel
        onNotification={() => undefined}
        initialExpanded
        initialOverview={{
          ...MOCK_OVERVIEW,
          consumption: [
            {
              accountKey: 'claude:default',
              sinceMs: 0,
              totalTokens: 400,
              agents: [
                {
                  agentProfileId: 'a',
                  agentName: 'Mock Ana',
                  totalTokens: 300,
                  requests: 3,
                  sharePercent: 75,
                },
                {
                  agentProfileId: null,
                  agentName: 'Sem agente identificado',
                  totalTokens: 100,
                  requests: 1,
                  sharePercent: 25,
                },
              ],
            },
          ],
        }}
      />
    );
    expect(expanded).toContain('cota compartilhada pelo grupo');
    expect(expanded).toContain('Opus');
    expect(expanded).toContain('Método: mock');
    expect(expanded).toContain('medição interna, não é a cota oficial');
    expect(expanded).toContain('Mock Ana');
    expect(expanded).toContain('300 tokens · 75%');
    expect(expanded).toContain('Menos detalhes');
  });

  it('lays cards out in a grid that collapses to one column on narrow windows', () => {
    expect(html).toContain('repeat(auto-fill, minmax(min(100%, 420px), 1fr))');
  });

  it('uses only design-system tokens for color', () => {
    for (const file of ['QuotasPlansPanel.tsx', 'quota-overview-model.ts']) {
      const source = fs.readFileSync(path.join(__dirname, '../components/central', file), 'utf8');
      expect(source.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) ?? []).toEqual([]);
    }
  });
});
