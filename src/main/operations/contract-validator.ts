/**
 * Independent Contract Validator — AI MANSION (OPS-AUTO)
 *
 * Deterministic validator that never trusts what the executor says about its work: it resolves
 * each contract file inside the task workspace, opens it, reads it, extracts the required fields,
 * checks premises of the Master and consistency with earlier steps, and returns evidence
 * (path, size, SHA-256, extracted values, excerpt). The executor never approves itself: this
 * runs in the orchestrator, outside the agent's turn.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import type {
  ContractFileRequirement,
  ContractValidationResult,
  EvidenceItem,
  FailureClass,
  TaskContract,
} from '@shared/types';
import { isPathInside } from '../channels/channel-scope';
import { PathValidator } from '../security/path-validator';
import {
  extractFields,
  findField,
  isPlaceholderValue,
  normalizeKey,
  normalizeText,
} from './field-extractor';

const MAX_READ_BYTES = 2 * 1024 * 1024;
const EXCERPT_CHARS = 1200;

export interface ResolvedContractFile {
  requirement: ContractFileRequirement;
  absolutePath?: string;
  denied?: string;
}

export interface FileReadResult {
  path: string;
  absolutePath?: string;
  status: 'ok' | 'missing' | 'empty' | 'denied' | 'invalid';
  detail: string;
  content?: string;
  sha256?: string;
  sizeBytes?: number;
}

export interface ValidateContractParams {
  contract: TaskContract;
  /** Folder contract paths are relative to (project/channel workspace) */
  baseDir: string | undefined;
  /** Roots the task may touch; a path outside them is denied, never read */
  allowedRoots: string[];
  /** Agent's final answer (only used for evidence keys, never as proof of a file) */
  outputText: string;
  /** stepKey -> relative path -> field -> value, from earlier passed validations of the run */
  upstreamFields?: ReadonlyMap<string, Record<string, Record<string, string>>>;
  executionId?: string;
  pathValidator?: PathValidator;
  additionalProtectedPaths?: string[];
}

/** Resolve a contract path inside the workspace; absolute paths and escapes are refused. */
export function resolveContractPath(
  relPath: string,
  baseDir: string | undefined,
  allowedRoots: string[],
  pathValidator: PathValidator,
  additionalProtectedPaths: string[] = []
): { absolutePath?: string; denied?: string } {
  if (!baseDir) return { denied: 'Workspace da tarefa não configurado.' };
  if (isAbsolute(relPath) || /^[a-zA-Z]:/.test(relPath)) {
    return { denied: `Caminho absoluto não permitido no contrato: ${relPath}` };
  }
  const candidate = resolve(baseDir, relPath);
  if (!isPathInside(baseDir, candidate)) {
    return { denied: `Caminho fora do workspace da tarefa: ${relPath}` };
  }
  const check = pathValidator.validatePath(candidate, {
    allowedRoots,
    additionalProtectedPaths,
    allowNonExistent: true,
  });
  if (!check.safe) {
    return {
      denied: `Acesso negado (${check.violation ?? 'política'}): ${check.reason ?? relPath}`,
    };
  }
  if (existsSync(candidate)) {
    // A junction/symlink inside the workspace that points elsewhere is an escape.
    const real = realpathSync.native(candidate);
    const realBase = existsSync(baseDir) ? realpathSync.native(baseDir) : baseDir;
    if (!isPathInside(realBase, real)) {
      return { denied: `Link aponta para fora do workspace: ${relPath}` };
    }
  }
  return { absolutePath: candidate };
}

/** Open and read one file with the same guards the validator uses. */
export function readContractFile(
  relPath: string,
  baseDir: string | undefined,
  allowedRoots: string[],
  pathValidator: PathValidator = new PathValidator(),
  additionalProtectedPaths: string[] = []
): FileReadResult {
  const resolved = resolveContractPath(
    relPath,
    baseDir,
    allowedRoots,
    pathValidator,
    additionalProtectedPaths
  );
  if (resolved.denied !== undefined || !resolved.absolutePath) {
    return { path: relPath, status: 'denied', detail: resolved.denied ?? 'negado' };
  }
  const abs = resolved.absolutePath;
  if (!existsSync(abs)) {
    return { path: relPath, absolutePath: abs, status: 'missing', detail: 'Arquivo não existe.' };
  }
  const st = statSync(abs);
  if (!st.isFile()) {
    return { path: relPath, absolutePath: abs, status: 'invalid', detail: 'Não é um arquivo.' };
  }
  if (st.size === 0) {
    return {
      path: relPath,
      absolutePath: abs,
      status: 'empty',
      detail: 'Arquivo vazio (0 bytes).',
      sizeBytes: 0,
    };
  }
  const buf = readFileSync(abs);
  const content = buf.subarray(0, MAX_READ_BYTES).toString('utf-8');
  return {
    path: relPath,
    absolutePath: abs,
    status: 'ok',
    detail: `${st.size} bytes lidos`,
    content,
    sizeBytes: st.size,
    sha256: createHash('sha256').update(buf).digest('hex'),
  };
}

function excerptOf(content: string): string {
  const flat = content.replace(/\r\n?/g, '\n').trim();
  return flat.length > EXCERPT_CHARS ? `${flat.slice(0, EXCERPT_CHARS)}…` : flat;
}

function meaningfulChars(content: string): number {
  return content.replace(/[#*_`>|\-\s:]/g, '').length;
}

/** Run every deterministic check of the contract and return evidence for each one. */
export function validateContract(params: ValidateContractParams): ContractValidationResult {
  const { contract } = params;
  const pathValidator = params.pathValidator ?? new PathValidator();
  const evidence: EvidenceItem[] = [];
  const issues: string[] = [];
  const extractedFields: Record<string, Record<string, string>> = {};
  const fileContents = new Map<string, string>();
  const classes = new Set<FailureClass>();

  const hasRules =
    contract.deliverables.length > 0 ||
    contract.premises.length > 0 ||
    contract.requiredEvidence.length > 0 ||
    contract.consistency.length > 0;
  if (!hasRules) {
    return {
      taskId: contract.taskId,
      contractVersion: contract.version,
      executionId: params.executionId,
      status: 'not_applicable',
      validator: 'deterministic',
      issues: [],
      evidence: [],
      extractedFields: {},
      checkedAt: Date.now(),
    };
  }

  // 1-6. Files: exist, open, read, required fields, values, content
  for (const req of contract.deliverables) {
    const read = readContractFile(
      req.path,
      params.baseDir,
      params.allowedRoots,
      pathValidator,
      params.additionalProtectedPaths
    );
    if (read.status !== 'ok' || read.content === undefined) {
      const status: EvidenceItem['status'] =
        read.status === 'denied' ? 'denied' : read.status === 'empty' ? 'empty' : 'missing';
      evidence.push({ kind: 'file', target: req.path, status, detail: read.detail });
      issues.push(
        status === 'denied'
          ? `Arquivo "${req.path}" fora das permissões da tarefa: ${read.detail}`
          : status === 'empty'
            ? `Arquivo "${req.path}" existe, mas está vazio.`
            : `Arquivo obrigatório "${req.path}" não foi encontrado no workspace.`
      );
      classes.add(status === 'denied' ? 'permission' : 'content');
      continue;
    }

    const content = read.content;
    fileContents.set(req.path, content);
    const minChars = req.minChars ?? 20;
    const chars = meaningfulChars(content);
    evidence.push({
      kind: 'file',
      target: req.path,
      status: chars < minChars ? 'empty' : 'ok',
      detail:
        chars < minChars
          ? `Conteúdo insuficiente (${chars} < ${minChars} caracteres úteis).`
          : read.detail,
      sha256: read.sha256,
      sizeBytes: read.sizeBytes,
      excerpt: excerptOf(content),
    });
    if (chars < minChars) {
      issues.push(`Arquivo "${req.path}" sem conteúdo útil (${chars} caracteres).`);
      classes.add('content');
    }

    const fields = extractFields(content, req.format);
    const extracted: Record<string, string> = {};
    for (const rule of req.requiredFields ?? []) {
      const found = findField(fields, rule.name, rule.aliases);
      if (!found) {
        evidence.push({
          kind: 'field',
          target: `${req.path}#${rule.name}`,
          status: 'missing',
          detail: `Campo obrigatório "${rule.name}" não encontrado no arquivo.`,
        });
        issues.push(`Campo obrigatório "${rule.name}" ausente em "${req.path}".`);
        classes.add('content');
        continue;
      }
      const minLength = rule.minLength ?? 3;
      const value = found.value.trim();
      let problem: string | null = null;
      if (isPlaceholderValue(value)) problem = 'valor vazio ou de preenchimento';
      else if (value.length < minLength)
        problem = `valor curto demais (${value.length} < ${minLength})`;
      else if (rule.pattern) {
        try {
          if (!new RegExp(rule.pattern, 'i').test(value))
            problem = `não segue o padrão ${rule.pattern}`;
        } catch {
          problem = null;
        }
      }
      extracted[normalizeKey(rule.name)] = value;
      evidence.push({
        kind: 'field',
        target: `${req.path}#${rule.name}`,
        status: problem ? 'invalid' : 'ok',
        detail: problem ? `Campo "${rule.name}": ${problem}.` : `Campo "${rule.name}" presente.`,
        value: value.slice(0, 500),
      });
      if (problem) {
        issues.push(`Campo "${rule.name}" em "${req.path}" inválido: ${problem}.`);
        classes.add('content');
      }
    }
    // Keep every recognised field so later steps can check consistency against it.
    for (const [k, v] of fields) {
      if (!(k in extracted) && Object.keys(extracted).length < 64) extracted[k] = v.slice(0, 500);
    }
    extractedFields[req.path] = extracted;

    for (const term of req.mustContain ?? []) {
      const ok = normalizeText(content).includes(normalizeText(term));
      evidence.push({
        kind: 'field',
        target: `${req.path}~${term}`,
        status: ok ? 'ok' : 'missing',
        detail: ok ? `Contém "${term}".` : `Não contém "${term}".`,
      });
      if (!ok) {
        issues.push(`"${req.path}" deveria conter "${term}".`);
        classes.add('content');
      }
    }
  }

  // 7. Premises of the Master
  for (const premise of contract.premises) {
    const targets =
      premise.appliesTo && premise.appliesTo.length > 0
        ? premise.appliesTo
        : [...fileContents.keys()];
    const haystack = normalizeText(
      targets.map(t => fileContents.get(t) ?? '').join('\n') ||
        (contract.deliverables.length === 0 ? params.outputText : '')
    );
    const missing = (premise.requiredTerms ?? []).filter(t => !haystack.includes(normalizeText(t)));
    const forbidden = (premise.forbiddenTerms ?? []).filter(t =>
      haystack.includes(normalizeText(t))
    );
    const violated = missing.length > 0 || forbidden.length > 0;
    evidence.push({
      kind: 'premise',
      target: premise.id,
      status: violated ? 'violated' : 'ok',
      detail: violated
        ? [
            missing.length > 0 ? `faltam: ${missing.join(', ')}` : '',
            forbidden.length > 0 ? `proibidos presentes: ${forbidden.join(', ')}` : '',
          ]
            .filter(Boolean)
            .join('; ')
        : `Premissa respeitada: ${premise.description}`,
    });
    if (violated) {
      issues.push(
        `Premissa do Master ignorada (${premise.description})${
          missing.length > 0 ? `; faltam: ${missing.join(', ')}` : ''
        }${forbidden.length > 0 ? `; termos proibidos: ${forbidden.join(', ')}` : ''}.`
      );
      classes.add('content');
    }
  }

  // 8. Required evidence: a field in a deliverable or a `chave:` line in the answer
  const answerFields = extractFields(params.outputText);
  for (const key of contract.requiredEvidence) {
    const inFiles = Object.values(extractedFields).some(f => normalizeKey(key) in f);
    const inAnswer = findField(answerFields, key) !== null;
    const ok = inFiles || inAnswer;
    evidence.push({
      kind: 'evidence',
      target: key,
      status: ok ? 'ok' : 'missing',
      detail: ok
        ? `Evidência "${key}" encontrada ${inFiles ? 'no arquivo' : 'na resposta'}.`
        : `Evidência obrigatória "${key}" não apresentada.`,
    });
    if (!ok) {
      issues.push(`Evidência obrigatória "${key}" não apresentada.`);
      classes.add('content');
    }
  }

  // 9. Consistency with earlier steps
  for (const rule of contract.consistency) {
    const upstream = params.upstreamFields?.get(rule.withStepKey);
    const fieldKey = normalizeKey(rule.field);
    const otherKey = normalizeKey(rule.withField ?? rule.field);
    const mine = Object.values(extractedFields)
      .map(f => f[fieldKey])
      .find((v): v is string => typeof v === 'string');
    const theirs = upstream
      ? Object.values(upstream)
          .map(f => f[otherKey])
          .find((v): v is string => typeof v === 'string')
      : undefined;
    if (theirs === undefined || mine === undefined) {
      evidence.push({
        kind: 'consistency',
        target: `${rule.field}=${rule.withStepKey}.${rule.withField ?? rule.field}`,
        status: 'missing',
        detail:
          theirs === undefined
            ? `Etapa "${rule.withStepKey}" ainda não tem valor validado; verificação adiada.`
            : `Campo "${rule.field}" não encontrado nesta entrega.`,
      });
      if (mine === undefined && theirs !== undefined) {
        issues.push(
          `Campo "${rule.field}" ausente; deveria repetir o valor da etapa "${rule.withStepKey}".`
        );
        classes.add('content');
      }
      continue;
    }
    const same = normalizeText(mine).trim() === normalizeText(theirs).trim();
    evidence.push({
      kind: 'consistency',
      target: `${rule.field}=${rule.withStepKey}.${rule.withField ?? rule.field}`,
      status: same ? 'ok' : 'violated',
      detail: same
        ? 'Valores consistentes entre as etapas.'
        : `Conflito: "${mine}" aqui e "${theirs}" na etapa "${rule.withStepKey}".`,
      value: mine,
    });
    if (!same) {
      issues.push(
        `Entrega conflita com a etapa "${rule.withStepKey}": ${rule.field} = "${mine}", esperado "${theirs}".`
      );
      classes.add('content');
    }
  }

  const failureClass: FailureClass | undefined = classes.has('permission')
    ? 'permission'
    : classes.size > 0
      ? 'content'
      : undefined;
  return {
    taskId: contract.taskId,
    contractVersion: contract.version,
    executionId: params.executionId,
    status: issues.length > 0 ? 'failed' : 'passed',
    validator: 'deterministic',
    issues,
    evidence,
    extractedFields,
    failureClass,
    checkedAt: Date.now(),
  };
}

/** Human-readable evidence block (for reviewers, logs and Master reports). */
export function formatEvidence(result: ContractValidationResult, title: string): string {
  const lines = [
    `${title} — validação determinística v${result.contractVersion}: ${result.status.toUpperCase()}`,
  ];
  for (const item of result.evidence) {
    const extra = [
      item.sizeBytes !== undefined ? `${item.sizeBytes} bytes` : '',
      item.sha256 ? `sha256 ${item.sha256.slice(0, 16)}` : '',
      item.value ? `valor: "${item.value.slice(0, 200)}"` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    lines.push(
      `- [${item.status}] ${item.kind} ${item.target}: ${item.detail}${extra ? ` (${extra})` : ''}`
    );
    if (item.kind === 'file' && item.excerpt) {
      lines.push(`  Trecho lido do arquivo:\n  ${item.excerpt.split('\n').join('\n  ')}`);
    }
  }
  if (result.issues.length > 0) {
    lines.push(`Problemas: ${result.issues.join(' | ')}`);
  }
  return lines.join('\n');
}
