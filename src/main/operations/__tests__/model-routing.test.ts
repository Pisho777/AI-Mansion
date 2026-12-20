import { describe, expect, it } from 'vitest';
import { decideRoute, modelTier, stepDemand, type RouteOption } from '../model-routing';
import { modelMatches, quotaForModel } from '../provider-failover';

const opt = (
  over: Partial<RouteOption> & { adapterId: string; modelId?: string }
): RouteOption => ({
  label: over.modelId ?? over.adapterId,
  tier: modelTier(over.modelId),
  healthy: true,
  ...over,
});

const HOUR = 60 * 60 * 1000;

describe('model routing by the CEO', () => {
  it('matches provider model names to app model ids', () => {
    expect(modelMatches('Gemini Neon', 'gemini-4-neon-xhigh')).toBe(true);
    expect(modelMatches('Claude Opus 5.5', 'claude-opus-5-5-high')).toBe(true);
    expect(modelMatches('Gemini Neon', 'gemini-4-carbon-high')).toBe(false);
    const limits = [
      { remainingPercent: 99, modelIds: ['Gemini Neon', 'Gemini Carbon'] },
      { remainingPercent: 3, modelIds: ['Claude Opus 5.5', 'Claude Sonnet 5.5'] },
    ];
    expect(quotaForModel(limits, 'gemini-4-neon-xhigh')?.remainingPercent).toBe(99);
    expect(quotaForModel(limits, 'claude-opus-5-5-high')?.remainingPercent).toBe(3);
  });

  it('rates steps and models', () => {
    expect(stepDemand({ title: 'Roteiro do vídeo', stepTimeoutMs: HOUR })).toBe(3);
    expect(stepDemand({ title: 'Animar planos', stepTimeoutMs: HOUR })).toBe(2);
    expect(stepDemand({ title: 'x', stepType: 'review', stepTimeoutMs: HOUR })).toBe(3);
    expect(modelTier('claude-opus-5-5')).toBe(3);
    expect(modelTier('gemini-4-neon-xhigh')).toBe(3);
    expect(modelTier('claude-sonnet-5-5-medium')).toBe(2);
    expect(modelTier('claude-haiku-4-5')).toBe(1);
  });

  it('keeps a fixed model that has quota', () => {
    const d = decideRoute({
      step: { title: 'Animar', stepTimeoutMs: HOUR },
      auto: false,
      current: opt({ adapterId: 'hermes', label: 'Hermes' }),
      options: [opt({ adapterId: 'claude', modelId: 'claude-opus-5-5' })],
    });
    expect(d.changed).toBe(false);
  });

  it('moves a fixed model without quota, preferring the same account', () => {
    const d = decideRoute({
      step: { title: 'Roteiro', stepTimeoutMs: HOUR },
      auto: false,
      current: opt({
        adapterId: 'ag',
        modelId: 'claude-opus-5-5-high',
        quota: { remainingPercent: 3 },
      }),
      options: [
        opt({ adapterId: 'ag', modelId: 'gemini-4-neon-xhigh', quota: { remainingPercent: 99 } }),
        opt({ adapterId: 'claude', modelId: 'claude-opus-5-5', quota: { remainingPercent: 60 } }),
      ],
    });
    expect(d.changed).toBe(true);
    expect(d.target.modelId).toBe('gemini-4-neon-xhigh');
    expect(d.considered.join(' ')).toContain('3%');
  });

  it('in auto, gives a demanding step a top model and a production step a capable one', () => {
    const options = [
      opt({ adapterId: 'claude', modelId: 'claude-opus-5-5', quota: { remainingPercent: 43 } }),
      opt({ adapterId: 'claude', modelId: 'claude-sonnet-4-6', quota: { remainingPercent: 43 } }),
      opt({ adapterId: 'ag', modelId: 'gemini-4-neon-medium', quota: { remainingPercent: 99 } }),
      opt({ adapterId: 'ag', modelId: 'claude-opus-5-5-high', quota: { remainingPercent: 3 } }),
    ];
    const current = opt({
      adapterId: 'claude',
      modelId: 'claude-sonnet-4-6',
      quota: { remainingPercent: 43 },
    });
    const top = decideRoute({
      step: { title: 'Revisar roteiro', stepTimeoutMs: HOUR },
      auto: true,
      current,
      options,
    });
    expect(top.target.modelId).toBe('claude-opus-5-5');
    const prod = decideRoute({
      step: { title: 'Animar planos', stepTimeoutMs: HOUR },
      auto: true,
      current,
      options,
    });
    expect(prod.target.tier).toBe(2);
    expect(prod.target.modelId).toBe('gemini-4-neon-medium');
  });

  it('skips unhealthy providers', () => {
    const d = decideRoute({
      step: { title: 'Roteiro', stepTimeoutMs: HOUR },
      auto: true,
      current: opt({ adapterId: 'claude', modelId: 'claude-opus-5-5', healthy: false }),
      options: [opt({ adapterId: 'ag', modelId: 'gemini-4-neon-xhigh' })],
    });
    expect(d.target.adapterId).toBe('ag');
  });
});
