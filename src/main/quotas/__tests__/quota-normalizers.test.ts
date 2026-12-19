import { describe, expect, it } from 'vitest';
import { accountQuotaSnapshotSchema, quotaAccountKeySchema } from '@shared/schemas';
import {
  normalizeAntigravityUsage,
  normalizeClaudeUsage,
  normalizeCodexRateLimits,
  windowLabel,
} from '../quota-normalizers';
import {
  MOCK_ANTIGRAVITY_USAGE,
  MOCK_CLAUDE_USAGE,
  MOCK_CLAUDE_USAGE_LEGACY,
  MOCK_CLAUDE_USAGE_NO_PLAN,
  MOCK_CODEX_ACCOUNT,
  MOCK_CODEX_RATE_LIMITS,
  MOCK_CODEX_RATE_LIMITS_FREE,
} from './quota-fixtures';

const asSnapshot = (providerId: 'claude' | 'codex' | 'antigravity', n: { limits: unknown[] }) => ({
  providerId,
  accountId: `${providerId}:default`,
  limits: n.limits,
  status: 'available',
  source: 'mock',
});

describe('Claude Code normalization (get_usage)', () => {
  it('reads plan, 5-hour and weekly windows and a model-scoped weekly limit', () => {
    const result = normalizeClaudeUsage(MOCK_CLAUDE_USAGE);
    expect(result.plan).toEqual({ name: 'Claude Max', tier: 'max', source: 'official' });
    expect(result.limits.map(l => l.id)).toEqual(['five_hour', 'seven_day', 'seven_day:opus']);
    const [five, week, opus] = result.limits;
    expect(five).toMatchObject({
      label: 'Janela de 5 horas',
      scope: 'account',
      usedPercent: 41.5,
      remainingPercent: 58.5,
      resetsAt: '2030-01-01T05:00:00.000Z',
      window: { durationSeconds: 18_000, type: 'rolling' },
      source: 'official',
    });
    expect(week!.window?.durationSeconds).toBe(604_800);
    expect(opus).toMatchObject({
      scope: 'model_group',
      groupLabel: 'Opus',
      providerSeverity: 'critical',
    });
  });

  it('does not duplicate the same quota sent both as rows and as fixed windows', () => {
    const ids = normalizeClaudeUsage(MOCK_CLAUDE_USAGE).limits.map(l => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter(id => id === 'five_hour')).toHaveLength(1);
  });

  it('falls back to the fixed windows of older versions, keeping missing resets missing', () => {
    const result = normalizeClaudeUsage(MOCK_CLAUDE_USAGE_LEGACY);
    expect(result.limits.map(l => l.id)).toEqual(['five_hour', 'seven_day', 'seven_day:sonnet']);
    expect(result.limits[0]).toMatchObject({ usedPercent: 100, remainingPercent: 0 });
    expect(result.limits[1]!.resetsAt).toBeUndefined();
    expect(result.limits[2]).toMatchObject({ scope: 'model', groupLabel: 'Sonnet' });
  });

  it('reports no limits, never zero use, for an account without subscription limits', () => {
    const result = normalizeClaudeUsage(MOCK_CLAUDE_USAGE_NO_PLAN);
    expect(result.limits).toEqual([]);
    expect(result.plan).toBeUndefined();
    expect(result.notes.join(' ')).toMatch(/não disponibiliza limites/);
  });

  it('survives an unexpected answer', () => {
    expect(normalizeClaudeUsage(null).limits).toEqual([]);
    expect(
      normalizeClaudeUsage({ rate_limits: { limits: [null, 3, { kind: 'x' }] } }).limits
    ).toEqual([]);
  });
});

describe('Codex normalization (account/rateLimits/read)', () => {
  it('reads every bucket, labels windows by their duration and keeps model groups apart', () => {
    const result = normalizeCodexRateLimits(MOCK_CODEX_RATE_LIMITS, MOCK_CODEX_ACCOUNT);
    expect(result.plan).toEqual({ name: 'ChatGPT Plus', tier: 'plus', source: 'official' });
    expect(result.limits.map(l => l.id)).toEqual([
      'codex:primary',
      'codex:secondary',
      'codex_mock_spark:primary',
    ]);
    expect(result.limits[0]).toMatchObject({
      label: 'Janela de 5 horas',
      scope: 'account',
      usedPercent: 37,
      remainingPercent: 63,
      resetsAt: new Date(1893474000 * 1000).toISOString(),
    });
    expect(result.limits[1]!.label).toBe('Limite semanal');
    expect(result.limits[2]).toMatchObject({
      scope: 'model_group',
      groupLabel: 'Mock Spark',
      modelIds: ['mock-spark-model'],
      usedPercent: 100,
    });
    expect(result.notes).toContain('O Codex informa que o limite de uso foi atingido.');
  });

  it('handles a free plan with a daily window, no reset and blocked included usage', () => {
    const result = normalizeCodexRateLimits(MOCK_CODEX_RATE_LIMITS_FREE);
    expect(result.plan?.tier).toBe('free');
    expect(result.limits[0]).toMatchObject({ label: 'Limite diário', usedPercent: 0 });
    expect(result.limits[0]!.resetsAt).toBeUndefined();
    expect(result.notes.join(' ')).toMatch(/bloqueado/);
  });

  it('says when an API key account has no plan', () => {
    const result = normalizeCodexRateLimits({}, { account: { type: 'apiKey' } });
    expect(result.plan).toBeUndefined();
    expect(result.limits).toEqual([]);
    expect(result.notes[0]).toMatch(/chave de API/);
  });
});

describe('Antigravity normalization (agy usage --json)', () => {
  it('reads each model group with its shared windows, models and inactive buckets', () => {
    const result = normalizeAntigravityUsage(MOCK_ANTIGRAVITY_USAGE);
    expect(result.plan).toBeUndefined();
    expect(result.notes[0]).toMatch(/não informa o plano/);
    const gemini = result.limits.filter(l => l.groupLabel === 'Mock Gemini Models');
    expect(gemini.map(l => l.id)).toEqual(['gemini-weekly', 'gemini-5h']);
    expect(gemini[0]).toMatchObject({
      label: 'Limite semanal',
      scope: 'model_group',
      usedPercent: 100,
      remainingPercent: 0,
      modelIds: ['Mock Gemini A', 'Mock Gemini B'],
      resetsAt: '2030-01-02T00:00:00.000Z',
    });
    expect(gemini[1]).toMatchObject({ inactive: true, remainingPercent: 91.3, usedPercent: 8.7 });
  });

  it('keeps a bucket without a fraction as "not informed", and an unknown window unlabeled', () => {
    const unknown = normalizeAntigravityUsage(MOCK_ANTIGRAVITY_USAGE).limits.find(
      l => l.id === '3p-unknown'
    )!;
    expect(unknown.usedPercent).toBeUndefined();
    expect(unknown.remainingPercent).toBeUndefined();
    expect(unknown.label).toBe('Limite');
  });

  it('returns nothing for an older version without groups', () => {
    const result = normalizeAntigravityUsage({ status: 'SUCCESS', response: 'texto' });
    expect(result.limits).toEqual([]);
  });
});

describe('unified contract', () => {
  it('accepts every normalized answer', () => {
    expect(() =>
      accountQuotaSnapshotSchema.parse(
        asSnapshot('claude', normalizeClaudeUsage(MOCK_CLAUDE_USAGE))
      )
    ).not.toThrow();
    expect(() =>
      accountQuotaSnapshotSchema.parse(
        asSnapshot('codex', normalizeCodexRateLimits(MOCK_CODEX_RATE_LIMITS, MOCK_CODEX_ACCOUNT))
      )
    ).not.toThrow();
    expect(() =>
      accountQuotaSnapshotSchema.parse(
        asSnapshot('antigravity', normalizeAntigravityUsage(MOCK_ANTIGRAVITY_USAGE))
      )
    ).not.toThrow();
  });

  it('accepts a limit with no numbers at all (absence of information)', () => {
    const snapshot = asSnapshot('codex', {
      limits: [{ id: 'x', label: 'Limite', scope: 'account', source: 'official' }],
    });
    expect(accountQuotaSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  it('rejects duplicated limits, inconsistent percentages and unknown fields', () => {
    const limit = { id: 'a', label: 'A', scope: 'account', source: 'official', usedPercent: 10 };
    expect(
      accountQuotaSnapshotSchema.safeParse(asSnapshot('codex', { limits: [limit, limit] })).success
    ).toBe(false);
    expect(
      accountQuotaSnapshotSchema.safeParse(
        asSnapshot('codex', { limits: [{ ...limit, remainingPercent: 50 }] })
      ).success
    ).toBe(false);
    expect(
      accountQuotaSnapshotSchema.safeParse(
        asSnapshot('codex', { limits: [{ ...limit, token: 'x' }] })
      ).success
    ).toBe(false);
    expect(
      accountQuotaSnapshotSchema.safeParse(
        asSnapshot('codex', { limits: [{ ...limit, usedPercent: 140 }] })
      ).success
    ).toBe(false);
  });

  it('accepts only account keys the app creates', () => {
    expect(quotaAccountKeySchema.safeParse('codex:home:0123456789ab').success).toBe(true);
    expect(quotaAccountKeySchema.safeParse('claude:default').success).toBe(true);
    expect(quotaAccountKeySchema.safeParse('codex:C:\\Users\\x').success).toBe(false);
    expect(quotaAccountKeySchema.safeParse(42).success).toBe(false);
  });

  it('names windows by length', () => {
    expect(windowLabel(18_000)).toBe('Janela de 5 horas');
    expect(windowLabel(86_400)).toBe('Limite diário');
    expect(windowLabel(604_800)).toBe('Limite semanal');
    expect(windowLabel(2 * 86_400)).toBe('Janela de 2 dias');
    expect(windowLabel(3_600)).toBe('Janela de 1 hora');
    expect(windowLabel(undefined)).toBe('Limite');
  });
});
