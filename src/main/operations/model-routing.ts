/**
 * Model routing by the CEO — AI MANSION (OPS-AUTO)
 *
 * Before a workflow step runs, the CEO picks the model for it, from how demanding the step is and
 * the user's quotas (Cotas e Planos): a demanding step (orchestration, script, review, QA) gets a
 * top model; a long tool-driving step (render, animation, polling a job) a capable model with
 * plenty of quota left, so the top models' quota stays for the steps that need them.
 *
 * - Agent with model "auto": the CEO chooses provider and model for every step.
 * - Agent with a fixed model (or the account default): kept while it has quota for the step; when
 *   it does not, the CEO moves the step to another model, preferring the same account.
 *
 * Pure functions, no model call. The OperationsSupervisor gathers the options and records the choice.
 */

import { minQuotaFor, type QuotaReading } from './provider-failover';

/** The agent asks the CEO to choose its model for each step. */
export const AUTO_MODEL = 'auto';

/** 3 = top (Opus, xhigh), 2 = capable (Sonnet, high/medium), 1 = light (Haiku, low, mini). */
export type ModelTier = 1 | 2 | 3;

export function modelTier(modelId: string | undefined): ModelTier {
  const id = (modelId ?? '').toLowerCase();
  if (/haiku|-mini|flash|-lite|-low\b|hydrogen|helium/.test(id)) return 1;
  if (/opus|xhigh|orchestrator|gpt-5(?!.*mini)/.test(id)) return 3;
  return 2;
}

export interface StepProfile {
  title: string;
  stepType?: string;
  roleName?: string;
  stepTimeoutMs: number;
}

/** How demanding a step is: reasoning and judgment (3), production (2). */
export function stepDemand(step: StepProfile): ModelTier {
  if (step.stepType === 'review' || step.stepType === 'supervisor_approval') return 3;
  const text = `${step.title} ${step.roleName ?? ''}`.toLowerCase();
  if (/orquestr|ceo|diretor|roteir|revis|\bqa\b|qualidade|planej|estrat/.test(text)) return 3;
  return 2;
}

export interface RouteOption {
  adapterId: string;
  providerConfigId?: string;
  modelId?: string;
  label: string;
  tier: ModelTier;
  healthy: boolean;
  quota?: QuotaReading;
}

export interface RouteInput {
  step: StepProfile;
  auto: boolean;
  current: RouteOption;
  options: RouteOption[];
}

export interface RouteDecision {
  changed: boolean;
  target: RouteOption;
  reason: string;
  considered: string[];
}

const pct = (q?: QuotaReading) =>
  q?.remainingPercent !== undefined
    ? `${Math.round(q.remainingPercent)}% da cota livre`
    : 'cota não informada';

export function decideRoute(input: RouteInput): RouteDecision {
  const demand = stepDemand(input.step);
  const minQuota = minQuotaFor(input.step.stepTimeoutMs);
  const considered: string[] = [];
  const hasQuota = (o: RouteOption) =>
    o.quota?.remainingPercent === undefined || o.quota.remainingPercent >= minQuota;
  const usable = (o: RouteOption): boolean => {
    if (!o.healthy) {
      considered.push(`${o.label}: provedor fora do ar`);
      return false;
    }
    if (!hasQuota(o)) {
      considered.push(`${o.label}: só ${pct(o.quota)} (a etapa pede ${minQuota}%)`);
      return false;
    }
    return true;
  };
  const need =
    demand === 3 ? 'exige raciocínio (modelo de topo)' : 'é de produção (modelo capaz basta)';
  const keep = (reason: string): RouteDecision => ({
    changed: false,
    target: input.current,
    reason,
    considered,
  });

  if (!input.auto && input.current.healthy && hasQuota(input.current)) {
    return keep(`Modelo do agente mantido (${input.current.label}, ${pct(input.current.quota)}).`);
  }

  const same = (o: RouteOption) => o.adapterId === input.current.adapterId;
  const pool = [
    input.current,
    ...input.options.filter(o => !(same(o) && o.modelId === input.current.modelId)),
  ];
  const fit = pool.filter(usable);
  if (fit.length === 0) {
    return keep(
      `Nenhum modelo com cota suficiente para a etapa; segue com ${input.current.label}.`
    );
  }
  // Closest tier to the demand (never below it when possible), then the same account, then the
  // most quota left (known quota first).
  const score = (o: RouteOption) =>
    (o.tier >= demand ? 0 : 10 * (demand - o.tier)) +
    (o.tier - Math.min(o.tier, demand)) * 3 +
    (input.auto ? 0 : same(o) ? 0 : 1) -
    (o.quota?.remainingPercent ?? 30) / 100;
  const best = [...fit].sort((a, b) => score(a) - score(b))[0]!;
  const changed =
    best.adapterId !== input.current.adapterId ||
    (best.modelId ?? '') !== (input.current.modelId ?? '');
  const why = input.auto
    ? `A etapa ${need}; escolhido ${best.label} (${pct(best.quota)}).`
    : `${input.current.label} não tem cota para esta etapa (${pct(input.current.quota)}); a etapa ${need}, então vai para ${best.label} (${pct(best.quota)}).`;
  return changed ? { changed, target: best, reason: why, considered } : keep(why);
}
