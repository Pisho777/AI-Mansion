/**
 * MOCK DATA — simulated provider answers for automated tests. No real account is involved.
 *
 * The shapes follow what the official programs answered on the development machine on
 * 2026-12-19 (Claude Code 2.1.340 `get_usage`, Codex CLI 0.162 `account/rateLimits/read`,
 * Antigravity CLI 1.6.0 `agy usage --json`); every number, date and id here is invented.
 */

export const MOCK_CLAUDE_USAGE = {
  session: { total_cost_usd: 0, model_usage: {} },
  subscription_type: 'max',
  rate_limits_available: true,
  rate_limits: {
    five_hour: {
      utilization: 42,
      utilization_precise: 41.5,
      resets_at: '2030-01-01T05:00:00+00:00',
    },
    seven_day: {
      utilization: 12,
      utilization_precise: 11.8,
      resets_at: '2030-01-06T00:00:00+00:00',
    },
    seven_day_opus: null,
    seven_day_sonnet: null,
    limits: [
      {
        kind: 'session',
        group: 'session',
        percent: 42,
        percent_precise: 41.5,
        severity: 'normal',
        resets_at: '2030-01-01T05:00:00+00:00',
        scope: null,
        is_active: true,
      },
      {
        kind: 'weekly_all',
        group: 'weekly',
        percent: 12,
        percent_precise: 11.8,
        severity: 'normal',
        resets_at: '2030-01-06T00:00:00+00:00',
        scope: null,
        is_active: false,
      },
      {
        kind: 'weekly_scoped',
        group: 'weekly',
        percent: 91,
        severity: 'critical',
        resets_at: '2030-01-06T00:00:00+00:00',
        scope: { type: 'model', display_name: 'Opus' },
        is_active: false,
      },
    ],
    model_scoped: [],
  },
};

/** MOCK — an older Claude Code that only sends the fixed windows */
export const MOCK_CLAUDE_USAGE_LEGACY = {
  subscription_type: 'pro',
  rate_limits_available: true,
  rate_limits: {
    five_hour: { utilization: 100, resets_at: '2030-01-01T05:00:00+00:00' },
    seven_day: { utilization: 3 },
    seven_day_sonnet: { utilization: 50, resets_at: '2030-01-06T00:00:00+00:00' },
  },
};

/** MOCK — API key sign-in: no subscription limits */
export const MOCK_CLAUDE_USAGE_NO_PLAN = {
  subscription_type: null,
  rate_limits_available: false,
  rate_limits: null,
};

export const MOCK_CODEX_ACCOUNT = {
  account: { type: 'chatgpt', email: 'mock.user@example.test', planType: 'plus' },
  requiresOpenaiAuth: true,
};

export const MOCK_CODEX_RATE_LIMITS = {
  ordinaryUsageAllowed: true,
  rateLimits: {
    limitId: 'codex',
    limitName: null,
    normalModelSlug: null,
    primary: { usedPercent: 37, windowDurationMins: 300, resetsAt: 1893474000 },
    secondary: { usedPercent: 8, windowDurationMins: 10080, resetsAt: 1893974000 },
    credits: { hasCredits: false, unlimited: false, balance: null },
    planType: 'plus',
    rateLimitReachedType: null,
  },
  rateLimitsByLimitId: {
    codex: {
      limitId: 'codex',
      limitName: null,
      normalModelSlug: null,
      primary: { usedPercent: 37, windowDurationMins: 300, resetsAt: 1893474000 },
      secondary: { usedPercent: 8, windowDurationMins: 10080, resetsAt: 1893974000 },
      planType: 'plus',
      rateLimitReachedType: null,
    },
    codex_mock_spark: {
      limitId: 'codex_mock_spark',
      limitName: 'Mock Spark',
      normalModelSlug: 'mock-spark-model',
      primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1893474000 },
      secondary: null,
      planType: 'plus',
      rateLimitReachedType: 'rate_limit_reached',
    },
  },
  rateLimitResetCredits: { availableCount: 0, credits: null },
  accountId: '00000000-mock-0000-0000-000000000000',
  rateLimitUpsell: null,
};

/** MOCK — free plan: a daily window instead of 5 hours, single-bucket answer */
export const MOCK_CODEX_RATE_LIMITS_FREE = {
  ordinaryUsageAllowed: false,
  rateLimits: {
    limitId: 'codex',
    primary: { usedPercent: 0, windowDurationMins: 1440, resetsAt: null },
    secondary: { usedPercent: 4, windowDurationMins: 10080, resetsAt: 1893974000 },
    planType: 'free',
  },
  rateLimitsByLimitId: null,
};

export const MOCK_ANTIGRAVITY_USAGE = {
  conversation_id: '',
  status: 'SUCCESS',
  response: 'texto ignorado pelo app',
  usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
  command: {
    name: 'usage',
    data: {
      description: 'Within each group, models share a weekly limit and a 5-hour limit.',
      groups: [
        {
          name: 'Mock Gemini Models',
          description: 'Models within this group: Mock Gemini A, Mock Gemini B',
          buckets: [
            {
              id: 'gemini-weekly',
              name: 'Weekly Limit Remaining',
              description: 'You have hit your weekly limit.',
              window: 'weekly',
              remaining_fraction: 0,
              reset_time: '2030-01-02T00:00:00Z',
            },
            {
              id: 'gemini-5h',
              name: 'Five Hour Limit Remaining',
              description: 'The 5-hour limit does not currently apply.',
              window: '5h',
              disabled: true,
              remaining_fraction: 0.9131863713264465,
            },
          ],
        },
        {
          name: 'Mock Claude and GPT models',
          description: 'Models within this group: Mock Opus, Mock Sonnet',
          buckets: [
            {
              id: '3p-weekly',
              window: 'weekly',
              remaining_fraction: 0.9944127798080444,
              reset_time: '2030-01-05T18:04:14Z',
            },
            { id: '3p-5h', window: '5h', remaining_fraction: 1 },
            { id: '3p-unknown', window: 'monthly' },
          ],
        },
      ],
    },
  },
};
