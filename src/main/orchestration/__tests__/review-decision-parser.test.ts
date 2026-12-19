/**
 * Reviewer answers that were escalated to the Master as "sem decisão JSON" (Charles Ponzi run,
 * Etapa 3, 2026-12-19) plus the shapes agents commonly use. Real answers in fixtures/.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectProviderLimitNotice,
  findJsonCandidates,
  parseReviewDecision,
} from '../review-decision-parser';
import { parseStructuredReviewJson } from '../supervisor-planner';

const real = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'review-answers-ponzi.json'), 'utf8')
) as Record<'attempt3' | 'attempt4' | 'attempt6', string>;

describe('leitura tolerante da decisão de revisão', () => {
  it('tentativa #6 (Hermes): JSON com "justification": null e "nextAssignee": null é aceito', () => {
    const r = parseReviewDecision(real.attempt6, 6);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.evaluation.decision).toBe('approved');
    expect(r.evaluation.justification).toBeUndefined();
    expect(r.evaluation.issues[0]?.severity).toBe('low');
    expect(parseStructuredReviewJson(real.attempt6, 6)?.decision).toBe('approved');
  });

  it('tentativa #3 (Antigravity, editorial_review.v1 com location) continua aceita', () => {
    const r = parseReviewDecision(real.attempt3, 3);
    expect(r.ok && r.evaluation.decision).toBe('revision_requested');
    if (r.ok) expect(r.evaluation.issues.length).toBeGreaterThan(0);
  });

  it('tentativas #4 e #5: aviso de cota do provedor não é resposta de revisão', () => {
    expect(detectProviderLimitNotice(real.attempt4)).toMatch(/quota reached/i);
    expect(parseReviewDecision(real.attempt4, 4).ok).toBe(false);
    expect(detectProviderLimitNotice(real.attempt6)).toBeNull();
    expect(detectProviderLimitNotice('O roteiro está bom.')).toBeNull();
  });

  it('JSON dentro de ```json com texto antes e depois, e vírgula sobrando', () => {
    const text = [
      'Li os arquivos. Segue a decisão:',
      '```json',
      '{"decision":"REVISION_REQUESTED","summary":"Cena 7 confusa.","issues":[{"severity":"alta","location":"Cena 7","problem":"Cronologia ambígua","requiredChange":"Separar 2 e 11 de agosto",}],}',
      '```',
      'Fico à disposição {se precisar}.',
    ].join('\n');
    const r = parseReviewDecision(text, 1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.evaluation.decision).toBe('revision_requested');
    expect(r.evaluation.issues[0]).toEqual({
      severity: 'high',
      description: 'Cena 7: Cronologia ambígua',
      requiredChange: 'Separar 2 e 11 de agosto',
    });
  });

  it('decisões em português e ESCALATE_TO_MASTER', () => {
    const d = (v: string) => {
      const r = parseReviewDecision(JSON.stringify({ decision: v, summary: 'ok ok' }), 1);
      return r.ok ? r.evaluation.decision : null;
    };
    expect(d('Aprovado')).toBe('approved');
    expect(d('REJECTED')).toBe('rejected');
    expect(d('revisão solicitada')).toBe('revision_requested');
    expect(d('ESCALATE_TO_MASTER')).toBe('escalated');
    expect(d('talvez')).toBeNull();
  });

  it('formato em texto, uma linha por campo', () => {
    const r = parseReviewDecision(
      [
        '**DECISÃO:** revision_requested',
        'RESUMO: Falta fonte para a frase da Cena 4.',
        'PROBLEMA: [high] Cena 4 cita frase não confirmada => remover ou citar o link',
      ].join('\n'),
      2
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.source).toBe('text');
    expect(r.evaluation.decision).toBe('revision_requested');
    expect(r.evaluation.summary).toBe('Falta fonte para a frase da Cena 4.');
    expect(r.evaluation.issues[0]?.requiredChange).toBe('remover ou citar o link');
  });

  it('sem decisão explícita continua falhando fechado, com o motivo', () => {
    const none = parseReviewDecision('O roteiro parece bom, mas não tenho certeza.', 1);
    expect(none).toEqual({ ok: false, reason: expect.stringContaining('decision') as string });
    const broken = parseReviewDecision('{"decision":"approved","summary":"diz "oi" aqui"}', 1);
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.reason).toMatch(/aspas/);
    expect(parseReviewDecision('', 1)).toEqual({ ok: false, reason: 'a resposta veio vazia' });
  });

  it('acha blocos JSON sem confundir chaves dentro de strings', () => {
    expect(findJsonCandidates('a {"x":"}"} b {"y":1}')).toEqual(['{"x":"}"}', '{"y":1}']);
  });
});
