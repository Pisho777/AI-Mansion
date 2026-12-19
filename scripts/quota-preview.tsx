/**
 * Cotas e Planos — static preview for visual checks and screenshots.
 *
 *   npx vite-node --config vitest.config.ts scripts/quota-preview.tsx -- <out-dir> [--real]
 *
 * Without --real it renders MOCK data only. With --real it reads the quotas of the agents
 * signed in on this computer through the same official readers the app uses (read-only: no
 * message is sent) and renders them with masked account labels.
 * Writes <out-dir>/quota-<mock|real>.html and, for --real, quota-real.json (masked overview).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { NativeAgentKind, NativeAgentStatus, QuotaOverview } from '../src/shared/types';
import { QuotasPlansPanel } from '../src/renderer/components/central/QuotasPlansPanel';
import { createAntigravityProcessEnv } from '../src/main/adapters/antigravity-protocol';
import { createClaudeProcessEnv } from '../src/main/adapters/claude-code-protocol';
import { createCodexProcessEnv } from '../src/main/adapters/codex-protocol';
import { findConfiguredOrInstalled } from '../src/main/native-agents/executable-discovery';
import type { AgentProcess } from '../src/main/native-agents/agent-process';
import { readQuota } from '../src/main/quotas/quota-readers';
import { ProviderQuotaService } from '../src/main/quotas/quota-service';
import {
  normalizeAntigravityUsage,
  normalizeClaudeUsage,
  normalizeCodexRateLimits,
} from '../src/main/quotas/quota-normalizers';
import {
  MOCK_ANTIGRAVITY_USAGE,
  MOCK_CLAUDE_USAGE,
  MOCK_CODEX_ACCOUNT,
  MOCK_CODEX_RATE_LIMITS,
} from '../src/main/quotas/__tests__/quota-fixtures';

const args = process.argv.slice(2).filter(a => a !== '--');
const outDir = resolve(args.find(a => !a.startsWith('--')) ?? join(tmpdir(), 'quota-preview'));
const real = args.includes('--real');
const KINDS: NativeAgentKind[] = ['claude', 'codex', 'antigravity'];

function status(kind: NativeAgentKind, installed: boolean): NativeAgentStatus {
  return {
    kind,
    name: { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' }[kind],
    installed,
    authorized: true,
    access: [],
    signIn: 'signed_in',
    ready: installed,
    registrations: 1,
  };
}

async function realOverview(): Promise<QuotaOverview> {
  const found = new Map(KINDS.map(kind => [kind, findConfiguredOrInstalled(kind, [])]));
  const cwd = join(tmpdir(), 'ai-mansion-quota-reads');
  mkdirSync(cwd, { recursive: true });
  const service = new ProviderQuotaService({
    listAgents: async () => KINDS.map(kind => status(kind, Boolean(found.get(kind)))),
    listProviderConfigs: () => [],
    read: target =>
      readQuota(target, (kind, argv, options) => {
        const env =
          kind === 'codex'
            ? createCodexProcessEnv(options?.codexHome)
            : kind === 'claude'
              ? createClaudeProcessEnv()
              : createAntigravityProcessEnv();
        return spawn(found.get(kind)!.path, argv, {
          env,
          cwd,
          shell: false,
          windowsHide: true,
          stdio: 'pipe',
        }) as AgentProcess;
      }),
    store: { listSnapshots: () => [], saveSnapshot: () => undefined },
  });
  const results = await service.refreshAll();
  console.log(results.map(r => `${r.accountKey}: ${r.status} — ${r.message}`).join('\n'));
  return service.overview();
}

async function mockOverview(): Promise<QuotaOverview> {
  const now = Date.now();
  const service = new ProviderQuotaService({
    listAgents: async () => [
      { ...status('claude', true), account: 'mock.claude@example.test' },
      status('codex', true),
      status('antigravity', true),
    ],
    listProviderConfigs: () => [
      {
        id: 'mock-1',
        adapterId: 'claude',
        providerKind: 'claude',
        name: 'Claude (mock)',
        settings: {},
      },
    ],
    read: async ({ kind }) => {
      if (kind === 'codex') throw new Error('MOCK: o Codex não respondeu a tempo.');
      return kind === 'claude'
        ? { ...normalizeClaudeUsage(MOCK_CLAUDE_USAGE), source: 'MOCK claude get_usage' }
        : { ...normalizeAntigravityUsage(MOCK_ANTIGRAVITY_USAGE), source: 'MOCK agy usage --json' };
    },
    store: {
      // The Codex account had a valid MOCK reading before, so its failure shows it as stale.
      listSnapshots: () => [
        {
          accountKey: 'codex:default',
          snapshot: {
            providerId: 'codex',
            accountId: 'codex:default',
            plan: { name: 'ChatGPT Plus', tier: 'plus', source: 'official' },
            limits: normalizeCodexRateLimits(MOCK_CODEX_RATE_LIMITS, MOCK_CODEX_ACCOUNT).limits,
            status: 'available',
            source: 'MOCK codex account/rateLimits/read',
            lastUpdatedAt: new Date(now - 25 * 60_000).toISOString(),
          },
        },
      ],
      saveSnapshot: () => undefined,
    },
    listUsageRecords: () =>
      [
        ['ag-1', 5200],
        ['ag-2', 2100],
        ['', 400],
      ].map(([agentProfileId, totalTokens], i) => ({
        id: `mock-${i}`,
        adapterId: 'claude',
        agentProfileId: agentProfileId || undefined,
        modelId: 'mock',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: Number(totalTokens),
        costUsd: null,
        usageSource: 'provider_reported' as const,
        isLocal: false,
        recordedAt: now,
      })),
    agentNames: () =>
      new Map([
        ['ag-1', 'Mock Arquiteta'],
        ['ag-2', 'Mock Revisor'],
      ]),
  });
  await service.refreshAll();
  return service.overview();
}

function page(overview: QuotaOverview, label: string, expanded: boolean): string {
  const css = ['tokens.css', 'main.css']
    .map(file => readFileSync(join(__dirname, '../src/renderer/styles', file), 'utf8'))
    .join('\n');
  const body = renderToStaticMarkup(
    <QuotasPlansPanel
      onNotification={() => undefined}
      initialOverview={overview}
      initialExpanded={expanded}
    />
  );
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${label}</title>
<style>${css}
body{margin:0;background:var(--color-canvas);font-family:var(--font-sans);color:var(--color-text-primary)}
.preview{padding:20px;background:var(--surface-main-background);min-height:100vh;box-sizing:border-box}
.preview-label{font-size:11px;color:var(--color-text-muted);margin-bottom:10px;letter-spacing:.04em}</style></head>
<body><div class="preview"><div class="preview-label">${label}</div>${body}</div></body></html>`;
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  const name = real ? 'real' : 'mock';
  const overview = real ? await realOverview() : await mockOverview();
  if (real) writeFileSync(join(outDir, 'quota-real.json'), JSON.stringify(overview, null, 2));
  const label = real
    ? 'AI MANSION · Cotas e Planos · leitura real deste computador (contas mascaradas)'
    : 'AI MANSION · Cotas e Planos · DADOS SIMULADOS (MOCK)';
  writeFileSync(join(outDir, `quota-${name}.html`), page(overview, label, false));
  writeFileSync(join(outDir, `quota-${name}-detalhes.html`), page(overview, label, true));
  console.log(`preview written to ${outDir}`);
}

void main();
