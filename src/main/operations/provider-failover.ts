/**
 * Provider failover decided by the CEO — AI MANSION (OPS-AUTO)
 *
 * When an agent's execution fails for a reason outside the content (timeout, provider down,
 * quota or rate limit, model error), the CEO is told why and decides: continue with the same
 * agent, wait for the quota to reset, switch model, hand the task to another agent with the same
 * role, run the same agent on another provider, or escalate to the Master. The decision weighs the
 * task (a heavy step needs more quota) and the user's quotas as the providers report them.
 *
 * Pure functions, no LLM call: a provider that just failed may be the CEO's own provider, so the
 * decision cannot depend on a model being reachable. The OperationsSupervisor gathers the inputs,
 * records the decision in the CEO's name and executes it.
 */

export type OutageKind =
  'quota_exhausted' | 'provider_down' | 'timeout_active' | 'timeout_silent' | 'model_error';

export interface OutageDiagnosis {
  kind: OutageKind;
  /** One line, in Portuguese, for the CEO and the Master */
  summary: string;
  /** When the provider said the limit resets (epoch ms) */
  resetAt?: number;
  /** How long before the failure the agent last produced anything */
  lastActivityAgoMs?: number;
}

export interface OutageSignals {
  error: string;
  output: string;
  timedOut: boolean;
  /** Last event received from the agent (epoch ms) */
  lastActivityAt?: number;
  startedAt: number;
  now: number;
  adapterHealthy: boolean;
  /** Quota of the account that failed, when the provider reports it */
  quota?: QuotaReading;
}

export interface QuotaReading {
  /** 0–100, the tightest limit that applies to the model */
  remainingPercent?: number;
  /** epoch ms of the reset of that limit */
  resetsAt?: number;
}

const QUOTA_RE =
  /quota (?:reached|exceeded)|limite do provedor|upgrade your subscription|rate.?limit|usage limit|limite de uso|too many requests|\b429\b|resets? in \d/i;
const DOWN_RE =
  /econnrefused|enotfound|econnreset|fetch failed|socket hang up|offline|indispon[íi]vel|not enabled|não está habilitado|unavailable|\b50[234]\b|gateway|binary_not_found|spawn .*enoent|não está conectado/i;
const MODEL_RE =
  /model(?:o)? (?:not found|não encontrado|unavailable|indispon)|invalid model|unknown model|overloaded|\b529\b|model_not_found/i;

/** Minutes without any event that make a timeout "silent". */
export const ACTIVE_WINDOW_MS = 15 * 60_000;

/** "Resets in 8h24m35s" → epoch ms. */
export function parseResetHint(text: string, now: number): number | undefined {
  const m = /resets? in\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?/i.exec(text);
  if (!m || (!m[1] && !m[2] && !m[3])) return undefined;
  const ms = (Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) * 1000;
  return ms > 0 ? now + ms : undefined;
}

export function diagnoseOutage(s: OutageSignals): OutageDiagnosis {
  const text = `${s.error} ${s.output.slice(-2000)}`;
  const ago = s.lastActivityAt !== undefined ? s.now - s.lastActivityAt : undefined;
  const mins = (ms: number) => Math.max(1, Math.round(ms / 60_000));

  if (QUOTA_RE.test(text) || (s.quota?.remainingPercent ?? 100) <= 0) {
    const resetAt = parseResetHint(text, s.now) ?? s.quota?.resetsAt;
    return {
      kind: 'quota_exhausted',
      summary: `Cota ou limite de uso do provedor atingido${resetAt ? `; volta em cerca de ${mins(resetAt - s.now)} min` : ''}.`,
      ...(resetAt ? { resetAt } : {}),
    };
  }
  if (MODEL_RE.test(text)) {
    return { kind: 'model_error', summary: `O modelo recusou ou não está disponível: ${s.error}` };
  }
  if (!s.adapterHealthy || (DOWN_RE.test(text) && !s.timedOut)) {
    return {
      kind: 'provider_down',
      summary: `O provedor não respondeu ou está fora do ar: ${s.error}`,
    };
  }
  if (s.timedOut) {
    const active = ago !== undefined && ago < ACTIVE_WINDOW_MS;
    return active
      ? {
          kind: 'timeout_active',
          summary: `O tempo da etapa acabou com o agente ainda trabalhando (última atividade há ${mins(ago)} min). Não foi queda do modelo.`,
          lastActivityAgoMs: ago,
        }
      : {
          kind: 'timeout_silent',
          summary: `O agente ficou sem responder${ago !== undefined ? ` por ${mins(ago)} min` : ''} até o tempo da etapa acabar.`,
          ...(ago !== undefined ? { lastActivityAgoMs: ago } : {}),
        };
  }
  if (DOWN_RE.test(text)) {
    return {
      kind: 'provider_down',
      summary: `O provedor não respondeu ou está fora do ar: ${s.error}`,
    };
  }
  return { kind: 'model_error', summary: `A execução falhou no provedor: ${s.error}` };
}

export interface FailoverOption {
  kind: 'switch_agent' | 'switch_provider' | 'switch_model';
  /** Adapter that would run the task */
  adapterId: string;
  /** For switch_agent: the other agent with the same role */
  profileId?: string;
  modelId?: string;
  label: string;
  healthy: boolean;
  quota?: QuotaReading;
  /** Billing account behind the adapter (e.g. "antigravity:default"): models of one account share its quota */
  account?: string;
  /** The adapter already runs agents of this task's team (preferred over providers the team does not use) */
  sameTeam?: boolean;
}

export type FailoverAction =
  | 'continue_same'
  | 'retry_same'
  | 'wait_quota'
  | 'switch_model'
  | 'switch_agent'
  | 'switch_provider'
  | 'escalate';

export interface CeoFailoverDecision {
  action: FailoverAction;
  /** Why, in Portuguese: shown to the Master and kept in the incident */
  reason: string;
  target?: FailoverOption;
  /** wait_quota: run again at this time (epoch ms) */
  retryNotBefore?: number;
  /** continue_same: new time limit for the step */
  stepTimeoutMs?: number;
  considered: string[];
}

export interface FailoverInput {
  diagnosis: OutageDiagnosis;
  /** Executions of this task that already failed on the current adapter (this one included) */
  failuresOnCurrent: number;
  /** Failovers the CEO already decided for this task */
  failoversSoFar: number;
  maxFailovers: number;
  stepTimeoutMs: number;
  /** Upper bound for a step that keeps working (policy wall clock) */
  maxStepTimeoutMs: number;
  currentQuota?: QuotaReading;
  /** Billing account of the adapter that failed */
  currentAccount?: string;
  options: FailoverOption[];
  now: number;
}

/** A step of 30 min or more is heavy: it needs more of the account's quota left. */
export function minQuotaFor(stepTimeoutMs: number): number {
  return stepTimeoutMs >= 30 * 60_000 ? 25 : 10;
}

/** Wait instead of switching when the quota comes back within this time. */
export const SHORT_WAIT_MS = 45 * 60_000;
/** Longest wait the CEO accepts before asking the Master. */
export const MAX_WAIT_MS = 6 * 3_600_000;

export function decideFailover(input: FailoverInput): CeoFailoverDecision {
  const { diagnosis: d, now } = input;
  const considered: string[] = [];
  const minQuota = minQuotaFor(input.stepTimeoutMs);

  const usable = (o: FailoverOption): boolean => {
    if (!o.healthy) {
      considered.push(`${o.label}: provedor fora do ar`);
      return false;
    }
    if (sameAccount(o)) {
      considered.push(`${o.label}: mesma conta, com a cota esgotada`);
      return false;
    }
    const left = o.quota?.remainingPercent;
    if (left !== undefined && left < minQuota) {
      considered.push(`${o.label}: só ${Math.round(left)}% da cota (a tarefa pede ${minQuota}%)`);
      return false;
    }
    return true;
  };
  // An exhausted quota usually belongs to the account, not the model: the other models and adapters
  // of that account hit the same limit. One of them is an alternative only when its own reading shows
  // more room than the one that ran out (a separate model group, like Claude inside Antigravity).
  // OPS-FAILOVER-02.
  const sameAccount = (o: FailoverOption): boolean => {
    if (d.kind !== 'quota_exhausted' || input.currentAccount === undefined) return false;
    if (o.account !== input.currentAccount) return false;
    const mine = input.currentQuota?.remainingPercent;
    const theirs = o.quota?.remainingPercent;
    return !(mine !== undefined && theirs !== undefined && theirs > mine);
  };
  // The team's own providers first, then known quota (most left), unknown quota after.
  const rank = (list: FailoverOption[]) =>
    [...list].sort(
      (a, b) =>
        Number(b.sameTeam === true) - Number(a.sameTeam === true) ||
        (b.quota?.remainingPercent ?? -1) - (a.quota?.remainingPercent ?? -1)
    );
  const pick = (...kinds: FailoverOption['kind'][]): FailoverOption | undefined => {
    for (const kind of kinds) {
      // Every candidate is checked, so the decision records why each one was left out.
      const fit = rank(input.options.filter(o => o.kind === kind)).filter(usable);
      if (fit[0]) return fit[0];
    }
    return undefined;
  };
  const switchTo = (o: FailoverOption, why: string): CeoFailoverDecision => ({
    action: o.kind,
    reason: `${why} Escolhido: ${o.label}${o.quota?.remainingPercent !== undefined ? ` (${Math.round(o.quota.remainingPercent)}% da cota livre)` : ''}.`,
    target: o,
    considered,
  });
  const escalate = (why: string): CeoFailoverDecision => ({
    action: 'escalate',
    reason: why,
    considered,
  });
  const waitUntil = (at: number, why: string): CeoFailoverDecision => ({
    action: 'wait_quota',
    reason: why,
    retryNotBefore: at,
    considered,
  });

  if (input.failoversSoFar >= input.maxFailovers) {
    return escalate(
      `Já foram ${input.failoversSoFar} trocas ou novas tentativas por falha de provedor nesta tarefa. ${d.summary}`
    );
  }

  switch (d.kind) {
    case 'timeout_active': {
      // The agent was working: give it more time once before blaming the provider.
      const longer = Math.min(input.stepTimeoutMs * 2, input.maxStepTimeoutMs);
      if (input.failuresOnCurrent <= 1 && longer > input.stepTimeoutMs) {
        return {
          action: 'continue_same',
          reason: `${d.summary} O mesmo agente continua, com prazo de ${Math.round(longer / 60_000)} min.`,
          stepTimeoutMs: longer,
          considered,
        };
      }
      const other = pick('switch_agent', 'switch_provider');
      return other
        ? switchTo(other, `${d.summary} Já houve mais tempo antes e não bastou.`)
        : escalate(`${d.summary} Sem outro agente ou provedor com cota para assumir.`);
    }
    case 'timeout_silent': {
      if (input.failuresOnCurrent <= 1) {
        return {
          action: 'retry_same',
          reason: `${d.summary} Pode ter sido uma queda passageira: nova tentativa com o mesmo agente.`,
          considered,
        };
      }
      const other = pick('switch_model', 'switch_agent', 'switch_provider');
      return other
        ? switchTo(other, `${d.summary} Segunda vez sem resposta neste provedor.`)
        : escalate(`${d.summary} Nenhuma alternativa saudável com cota suficiente.`);
    }
    case 'model_error': {
      const other = pick('switch_model', 'switch_agent', 'switch_provider');
      if (other) return switchTo(other, d.summary);
      return input.failuresOnCurrent <= 1
        ? {
            action: 'retry_same',
            reason: `${d.summary} Sem alternativa: nova tentativa.`,
            considered,
          }
        : escalate(`${d.summary} Sem alternativa e a nova tentativa também falhou.`);
    }
    case 'provider_down': {
      const other = pick('switch_agent', 'switch_provider');
      if (other) return switchTo(other, d.summary);
      if (input.failuresOnCurrent <= 2) {
        return waitUntil(
          now + 10 * 60_000,
          `${d.summary} Sem alternativa saudável: a tarefa volta a ser tentada em 10 min.`
        );
      }
      return escalate(`${d.summary} O provedor segue fora e não há alternativa.`);
    }
    case 'quota_exhausted': {
      const resetAt = d.resetAt ?? input.currentQuota?.resetsAt;
      if (resetAt !== undefined && resetAt - now <= SHORT_WAIT_MS) {
        return waitUntil(
          resetAt + 60_000,
          `${d.summary} A cota volta logo: esperar sai mais barato que trocar de agente.`
        );
      }
      const other = pick('switch_model', 'switch_agent', 'switch_provider');
      if (other) return switchTo(other, d.summary);
      if (resetAt !== undefined && resetAt - now <= MAX_WAIT_MS) {
        return waitUntil(
          resetAt + 60_000,
          `${d.summary} Nenhuma alternativa com cota suficiente: a tarefa espera a cota voltar.`
        );
      }
      return escalate(`${d.summary} Sem alternativa com cota e sem previsão de volta.`);
    }
  }
}

/** Tightest remaining percentage among the limits that apply to a model. */
export function quotaForModel(
  limits: Array<{
    remainingPercent?: number;
    resetsAt?: string;
    inactive?: boolean;
    scope?: string;
    modelIds?: string[];
  }>,
  modelId?: string
): QuotaReading | undefined {
  const active = limits.filter(l => !l.inactive && l.remainingPercent !== undefined);
  const forModel = modelId
    ? active.filter(l => l.modelIds?.some(m => modelMatches(m, modelId)))
    : [];
  const pool =
    forModel.length > 0
      ? forModel
      : active.filter(l => l.scope === 'account' || !l.modelIds || l.modelIds.length === 0);
  if (pool.length === 0) return undefined;
  const tightest = pool.reduce((a, b) =>
    (b.remainingPercent ?? 100) < (a.remainingPercent ?? 100) ? b : a
  );
  const resetsAt = tightest.resetsAt ? Date.parse(tightest.resetsAt) : NaN;
  return {
    remainingPercent: tightest.remainingPercent,
    ...(Number.isFinite(resetsAt) ? { resetsAt } : {}),
  };
}

const tokens = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/**
 * A provider names the models of a limit for people ("Gemini Neon", "Claude Opus 5.5") while the
 * app uses ids ("gemini-4-neon-xhigh", "claude-opus-5-5"): every word of the name must appear in
 * the id.
 */
export function modelMatches(limitModel: string, modelId: string): boolean {
  if (limitModel === modelId || modelId.startsWith(limitModel)) return true;
  const want = tokens(limitModel);
  const have = tokens(modelId);
  return want.length > 0 && want.every(t => have.includes(t));
}
