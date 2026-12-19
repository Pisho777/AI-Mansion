/**
 * Tolerant reader for the decision a reviewer or supervisor agent returns.
 *
 * Agents answer in slightly different shapes: JSON inside a ```json fence or after some prose,
 * `null` in optional fields, upper-case or Portuguese decisions, issues written as
 * {problem, location} (editorial_review.v1) instead of {description}, or plain "CAMPO: valor"
 * lines. All of these carry a clear decision, so they are normalised here instead of being
 * escalated to the Master as "sem JSON". Anything without an explicit decision still fails
 * closed (never assumes approval), and the reason is returned so the agent can be told exactly
 * what to fix.
 */
import { structuredReviewEvaluationSchema } from '@shared/schemas';
import type { StructuredReviewEvaluation } from '@shared/types';

export type ReviewParseResult =
  | { ok: true; evaluation: StructuredReviewEvaluation; source: 'json' | 'text' }
  | { ok: false; reason: string };

/** Text template the agent can always fall back to. */
export const REVIEW_TEXT_TEMPLATE = [
  'DECISAO: approved | revision_requested | rejected | escalated',
  'RESUMO: uma ou duas frases',
  'JUSTIFICATIVA: obrigatória se rejected',
  'PROBLEMA: [high] o que está errado => o que mudar',
].join('\n');

const DECISIONS: Array<[RegExp, StructuredReviewEvaluation['decision']]> = [
  [/^(approved?|aprovad[oa]|aprovar|ok|pass(ed)?)$/, 'approved'],
  [
    /^(revision[_ -]?requested|request[_ -]?revision|needs[_ -]?revision|revis(a|ã)o[_ -]?solicitada|revisar|revis(a|ã)o)$/,
    'revision_requested',
  ],
  [/^(rejected|reject|rejeitad[oa]|rejeitar|reprovad[oa]|fail(ed)?)$/, 'rejected'],
  [/^(escalated?|escalate[_ -]?to[_ -]?master|escalad[oa]|escalar)$/, 'escalated'],
];

const SEVERITIES: Array<[RegExp, 'low' | 'medium' | 'high' | 'critical']> = [
  [/^(low|baixa?|minor|menor|info|trivial|nit)$/, 'low'],
  [/^(medium|m(e|é)dia|moderate|moderada|normal)$/, 'medium'],
  [/^(high|alta?|major|maior|important[e]?|blocking|bloqueante)$/, 'high'],
  [/^(critical|cr(i|í)tica|blocker|severe|grave)$/, 'critical'],
];

export function normalizeDecision(value: unknown): StructuredReviewEvaluation['decision'] | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  for (const [re, d] of DECISIONS) if (re.test(v)) return d;
  return null;
}

function normalizeSeverity(value: unknown): 'low' | 'medium' | 'high' | 'critical' {
  if (typeof value !== 'string') return 'medium';
  const v = value.trim().toLowerCase();
  for (const [re, s] of SEVERITIES) if (re.test(v)) return s;
  return 'medium';
}

const str = (v: unknown): string | undefined => {
  if (typeof v === 'string') return v.trim() || undefined;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return undefined;
};

const clip = (v: string | undefined, max: number): string | undefined =>
  v && v.length > max ? `${v.slice(0, max - 1)}…` : v;

/** Every top-level {...} block in the text, string-aware, plus fenced json blocks first. */
export function findJsonCandidates(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/```(?:json|JSON)?\s*\n?([\s\S]*?)```/g)) {
    if (m[1]?.trim().startsWith('{')) out.push(m[1].trim());
  }
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"' && depth > 0) inString = true;
    else if (c === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (c === '}' && depth > 0) {
      depth--;
      if (depth === 0 && start >= 0) out.push(text.slice(start, i + 1));
    }
  }
  return out;
}

function parseLooseJson(candidate: string): Record<string, unknown> | null {
  const attempts = [
    candidate,
    candidate.replace(/^\uFEFF/, '').replace(/,\s*([}\]])/g, '$1'),
    candidate.replace(/[\u201C\u201D]/g, '"').replace(/,\s*([}\]])/g, '$1'),
  ];
  for (const a of attempts) {
    try {
      const v = JSON.parse(a) as unknown;
      if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      // try the next repair
    }
  }
  return null;
}

function fromRecord(
  raw: Record<string, unknown>,
  attempt: number
): { evaluation?: StructuredReviewEvaluation; reason?: string } {
  const decisionRaw = raw.decision ?? raw.decisao ?? raw['decisão'] ?? raw.verdict ?? raw.status;
  const decision = normalizeDecision(decisionRaw);
  if (!decision) {
    return {
      reason:
        decisionRaw === undefined
          ? 'o campo "decision" não foi encontrado'
          : `"decision" com valor desconhecido (${JSON.stringify(decisionRaw).slice(0, 40)})`,
    };
  }
  const justification = clip(str(raw.justification ?? raw.justificativa), 2000);
  const summary = clip(
    str(raw.summary ?? raw.resumo ?? raw.notes) ?? justification ?? `Decisão: ${decision}`,
    2000
  );
  const rawIssues = Array.isArray(raw.issues ?? raw.problemas)
    ? ((raw.issues ?? raw.problemas) as unknown[])
    : [];
  const issues = rawIssues
    .map(item => {
      if (typeof item === 'string') {
        return { severity: 'medium' as const, description: item, requiredChange: item };
      }
      if (!item || typeof item !== 'object') return null;
      const r = item as Record<string, unknown>;
      const problem = str(r.description ?? r.problem ?? r.problema ?? r.issue ?? r.descricao);
      const location = str(r.location ?? r.local);
      const description = clip(
        problem ? (location ? `${location}: ${problem}` : problem) : location,
        1000
      );
      if (!description) return null;
      return {
        severity: normalizeSeverity(r.severity ?? r.severidade),
        description,
        requiredChange:
          clip(str(r.requiredChange ?? r.required_change ?? r.fix ?? r.mudanca), 1000) ??
          description,
      };
    })
    .filter((i): i is NonNullable<typeof i> => i !== null)
    .slice(0, 32);

  const candidate = {
    decision,
    summary,
    justification,
    issues,
    nextAssignee: clip(str(raw.nextAssignee ?? raw.next_assignee), 128),
    attempt: typeof raw.attempt === 'number' && raw.attempt >= 1 ? raw.attempt : attempt,
  };
  const parsed = structuredReviewEvaluationSchema.safeParse(candidate);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { reason: `campo "${issue?.path.join('.')}" inválido: ${issue?.message ?? ''}` };
  }
  if (
    parsed.data.decision === 'rejected' &&
    !parsed.data.justification &&
    parsed.data.summary.trim().length < 5
  ) {
    return { reason: 'rejected sem justificativa' };
  }
  return { evaluation: parsed.data };
}

/** "DECISAO: approved" style answers (one field per line). */
function fromTextLines(text: string, attempt: number): StructuredReviewEvaluation | null {
  const field = (names: string): string | undefined => {
    const m = new RegExp(
      `^\\s*[*_#-]*\\s*(?:${names})\\s*[*_]*\\s*[:=]\\s*[*_]*\\s*(.+)$`,
      'imu'
    ).exec(text);
    return m?.[1]?.replace(/[*_`]+$/g, '').trim();
  };
  const decisionText = field('decis(?:a|ã)o|decision|veredito|verdict');
  if (!decisionText) return null;
  const issues: unknown[] = [];
  for (const m of text.matchAll(
    /^\s*[-*]?\s*(?:problema|issue)\s*[:=]\s*(?:\[([^\]]+)\]\s*)?(.+?)(?:\s*=>\s*(.+))?$/gim
  )) {
    issues.push({ severity: m[1], description: m[2], requiredChange: m[3] });
  }
  const result = fromRecord(
    {
      decision: decisionText.split(/[\s|,(]/)[0],
      summary: field('resumo|summary'),
      justification: field('justificativa|justification'),
      nextAssignee: field('pr(?:o|ó)ximo|next ?assignee'),
      issues,
    },
    attempt
  );
  return result.evaluation ?? null;
}

export function parseReviewDecision(rawText: string, attempt: number): ReviewParseResult {
  const text = rawText;
  if (!text.trim()) return { ok: false, reason: 'a resposta veio vazia' };
  let reason = 'nenhum bloco JSON {...} com "decision" foi encontrado';
  const candidates = findJsonCandidates(text);
  // Prefer the block that actually carries a decision (the last one wins on ties: agents tend to
  // put the final answer at the end).
  for (const c of [...candidates].reverse()) {
    const rec = parseLooseJson(c);
    if (!rec) {
      reason = 'o bloco JSON não pôde ser lido (aspas internas sem escape ou vírgula sobrando)';
      continue;
    }
    if (!('decision' in rec) && !('decisao' in rec) && !('decisão' in rec)) continue;
    const r = fromRecord(rec, attempt);
    if (r.evaluation) return { ok: true, evaluation: r.evaluation, source: 'json' };
    reason = r.reason ?? reason;
  }
  const fromText = fromTextLines(text, attempt);
  if (fromText) return { ok: true, evaluation: fromText, source: 'text' };
  return { ok: false, reason };
}

/**
 * A provider notice such as "Individual quota reached… Resets in 8h" is not an answer from the
 * agent: it must be handled as a provider failure (retry later / another agent), never read as
 * a review without JSON.
 */
const PROVIDER_LIMIT_RE =
  /(quota (?:reached|exceeded)|upgrade your subscription|rate.?limit(?:ed)?|usage limit|limite de uso|too many requests|resets? in \d+h|\b429\b)/i;

export function detectProviderLimitNotice(output: string): string | null {
  const t = output.trim();
  if (!t || t.length > 600 || t.includes('{')) return null;
  return PROVIDER_LIMIT_RE.test(t) ? t.replace(/\s+/g, ' ').slice(0, 300) : null;
}
