/**
 * Provider → reader → normalization → service → persistence → IPC payload → renderer.
 * The "providers" are small fake programs (MOCK) speaking the same protocols as the real
 * agents; nothing here touches a real account.
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NativeAgentStatus, QuotaOverview } from '@shared/types';
import { quotaAccountKeySchema } from '@shared/schemas';
import { MansionDatabase } from '../../persistence/database';
import { QUOTA_HISTORY_LIMIT } from '../../persistence/quota-repository';
import type { AgentProcess } from '../../native-agents/agent-process';
import { readQuota, type QuotaLauncher } from '../quota-readers';
import { ProviderQuotaService, codexHomeAccountKey } from '../quota-service';
import { QuotasPlansPanel } from '../../../renderer/components/central/QuotasPlansPanel';
import {
  MOCK_ANTIGRAVITY_USAGE,
  MOCK_CLAUDE_USAGE,
  MOCK_CODEX_RATE_LIMITS,
  MOCK_CODEX_RATE_LIMITS_FREE,
} from './quota-fixtures';

const FAKE_AGENT = `
const fs = require('node:fs');
const [log, kind, ...args] = process.argv.slice(2);
const note = m => fs.appendFileSync(log, kind + ' ' + m + '\\n');
const send = m => process.stdout.write(JSON.stringify(m) + '\\n');
const onLine = f => require('node:readline').createInterface({ input: process.stdin }).on('line', l => f(JSON.parse(l)));
note(args.join(' ') + (process.env.CODEX_HOME ? ' home=' + process.env.CODEX_HOME : ''));
if (process.env.FAKE_FAIL === kind) process.exit(3);
if (kind === 'claude') {
  send({ type: 'system', subtype: 'hook_started' });
  onLine(m => {
    note('stdin ' + m.type + ' ' + (m.request && m.request.subtype) + ' skip=' + (m.request && m.request.skip_behaviors));
    if (m.type !== 'control_request') return;
    if (m.request.subtype === 'initialize') send({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } });
    if (m.request.subtype === 'get_usage') send({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: ${JSON.stringify(MOCK_CLAUDE_USAGE)} } });
  });
} else if (kind === 'codex') {
  const work = Boolean(process.env.CODEX_HOME);
  onLine(({ id, method }) => {
    note('rpc ' + method);
    if (method === 'initialize') send({ id, result: {} });
    if (method === 'account/read') send({ id, result: { account: { type: 'chatgpt', email: work ? 'work.mock@example.test' : 'home.mock@example.test', planType: work ? 'free' : 'plus' } } });
    if (method === 'account/rateLimits/read') send({ id, result: work ? ${JSON.stringify(MOCK_CODEX_RATE_LIMITS_FREE)} : ${JSON.stringify(MOCK_CODEX_RATE_LIMITS)} });
  });
} else if (kind === 'antigravity') {
  process.stdout.write(JSON.stringify(${JSON.stringify(MOCK_ANTIGRAVITY_USAGE)}));
}
`;

function agent(kind: NativeAgentStatus['kind']): NativeAgentStatus {
  return {
    kind,
    name: kind,
    installed: true,
    authorized: true,
    access: [],
    signIn: 'signed_in',
    ready: true,
    registrations: 1,
  };
}

describe('quota flow from the agent programs to the screen', () => {
  let dir: string;
  let db: MansionDatabase;
  let log: string;
  let fail = '';
  const homeFolder = 'C:\\mock\\codex-work';

  const launch: QuotaLauncher = (kind, args, options) =>
    spawn(process.execPath, [join(dir, 'fake.cjs'), log, kind, ...args], {
      env: {
        ...(options?.codexHome ? { CODEX_HOME: options.codexHome } : {}),
        ...(fail ? { FAKE_FAIL: fail } : {}),
        SYSTEMROOT: process.env.SYSTEMROOT ?? '',
      },
      stdio: 'pipe',
      windowsHide: true,
    }) as AgentProcess;

  const makeService = (updates: QuotaOverview[] = []) =>
    new ProviderQuotaService({
      listAgents: async () => [agent('claude'), agent('codex'), agent('antigravity')],
      listProviderConfigs: () => [
        {
          id: 'cfg-work',
          adapterId: 'codex-work',
          providerKind: 'codex',
          name: 'Codex trabalho',
          settings: { codexHome: homeFolder },
        },
      ],
      read: target => readQuota(target, launch),
      store: db.quotas,
      onUpdate: overview => updates.push(overview),
    });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cotas '));
    log = join(dir, 'calls.log');
    writeFileSync(join(dir, 'fake.cjs'), FAKE_AGENT);
    writeFileSync(log, '');
    db = new MansionDatabase(join(dir, 'app.db'));
    fail = '';
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('reads all accounts through the official channels, persists them and renders them', async () => {
    const updates: QuotaOverview[] = [];
    const service = makeService(updates);
    const results = await service.refreshAll();
    expect(results.map(r => r.ok)).toEqual([true, true, true, true]);

    const calls = readFileSync(log, 'utf8');
    // Claude: only control requests, no user message, behaviors report skipped.
    expect(calls).toContain('claude stdin control_request initialize');
    expect(calls).toContain('claude stdin control_request get_usage skip=true');
    expect(calls).not.toMatch(/claude stdin user/);
    expect(calls).toContain('--no-session-persistence');
    // Codex: the separate home is read with its own folder.
    expect(calls).toContain(`codex app-server home=${homeFolder}`);
    expect(calls).toContain('codex rpc account/rateLimits/read');
    expect(calls).toContain('antigravity usage --json');

    // IPC: what Electron sends is a structured clone of the overview.
    const payload = structuredClone(await service.overview());
    expect(payload.accounts.map(a => a.accountKey)).toEqual([
      'claude:default',
      'codex:default',
      codexHomeAccountKey(homeFolder),
      'antigravity:default',
    ]);
    for (const account of payload.accounts) {
      expect(quotaAccountKeySchema.safeParse(account.accountKey).success).toBe(true);
    }
    expect(JSON.stringify(payload)).not.toContain(homeFolder.replaceAll('\\', '\\\\'));
    expect(updates.length).toBeGreaterThan(0);

    // Persistence: a new service (app restart) shows the same readings before reading again.
    const restarted = makeService();
    const restored = await restarted.overview();
    expect(
      restored.accounts.find(a => a.accountKey === 'codex:default')?.snapshot?.plan?.tier
    ).toBe('plus');
    expect(
      restored.accounts.find(a => a.accountKey === codexHomeAccountKey(homeFolder))?.snapshot?.plan
        ?.tier
    ).toBe('free');

    // Renderer.
    const html = renderToStaticMarkup(
      React.createElement(QuotasPlansPanel, {
        onNotification: () => undefined,
        initialOverview: payload,
      })
    );
    expect(html).toContain('Cotas e Planos');
    expect(html).toContain('Claude Max');
    expect(html).toContain('ChatGPT Plus');
    expect(html).toContain('ChatGPT Free');
    expect(html).toContain('Janela de 5 horas');
    expect(html).toContain('Limite diário');
    expect(html).toContain('Mock Gemini Models');
    expect(html).toContain('41.5% usado · 58.5% restante');
  });

  it('keeps the persisted reading, marked stale, when the agent stops answering', async () => {
    await makeService().refreshAll();
    fail = 'antigravity';
    const service = makeService();
    const result = await service.refresh('antigravity:default');
    expect(result.status).toBe('stale');
    const agy = (await service.overview()).accounts.find(
      a => a.accountKey === 'antigravity:default'
    )!;
    expect(agy.snapshot?.status).toBe('stale');
    expect(agy.snapshot?.limits.length).toBeGreaterThan(0);
    expect(db.quotas.getSnapshot('antigravity:default')?.status).toBe('stale');
  });

  it('keeps a short history with only readings that changed', () => {
    const base = {
      providerId: 'codex' as const,
      accountId: 'codex:default',
      status: 'available' as const,
      source: 'mock',
    };
    const reading = (used: number) => ({
      ...base,
      limits: [
        {
          id: 'a',
          label: 'A',
          scope: 'account' as const,
          usedPercent: used,
          remainingPercent: 100 - used,
          source: 'official' as const,
        },
      ],
    });
    db.quotas.saveSnapshot('codex:default', reading(10), 1);
    db.quotas.saveSnapshot('codex:default', reading(10), 2);
    db.quotas.saveSnapshot('codex:default', { ...reading(10), status: 'stale' }, 3);
    db.quotas.saveSnapshot('codex:default', reading(20), 4);
    expect(db.quotas.listHistory('codex:default').map(h => h.recordedAt)).toEqual([4, 1]);
    for (let i = 0; i < QUOTA_HISTORY_LIMIT + 20; i++) {
      db.quotas.saveSnapshot('codex:default', reading(i % 100), 10 + i);
    }
    expect(db.quotas.listHistory('codex:default', 1000)).toHaveLength(QUOTA_HISTORY_LIMIT);
    expect(() =>
      db.quotas.saveSnapshot('codex:default', { ...base, limits: [], status: 'bogus' } as never)
    ).toThrow();
  });
});
