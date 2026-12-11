/**
 * Deliverable Verifier — AI MANSION (F09-QA-003)
 * Verifies produced files/directories on disk without trusting raw agent paths
 * and without ever executing produced artifacts.
 */

import { createHash } from 'node:crypto';
import {
  accessSync,
  constants as fsConstants,
  createReadStream,
  lstatSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { basename, extname, isAbsolute, resolve } from 'node:path';
import type {
  AdapterId,
  DeliverableCheckItem,
  DeliverableCheckStatus,
  DeliverableSpec,
  DeliverableVerificationSummary,
  Task,
} from '@shared/types';
import type { StructuredLogger } from '../observability/structured-logger';
import type { MansionDatabase } from '../persistence/database';
import { PathValidator } from '../security/path-validator';
import type { PermissionManager } from '../security/permission-manager';

const TEMP_EXTENSIONS = new Set(['.tmp', '.temp', '.part', '.crdownload', '.swp', '.swo', '.bak']);

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.txt',
  '.py',
  '.java',
  '.yaml',
  '.yml',
  '.css',
  '.html',
]);

export interface VerifyDeliverablesParams {
  task: Task;
  agentId: AdapterId;
  outputText: string;
  allowedRoots: string[];
  additionalProtectedPaths?: string[];
  pathValidator?: PathValidator;
  permissionManager?: PermissionManager;
  database?: MansionDatabase;
  logger?: StructuredLogger;
  maxHashBytes?: number;
}

function isTemporaryFilename(filePath: string): boolean {
  const name = basename(filePath);
  const lower = name.toLowerCase();
  if (name.startsWith('~$') || name.endsWith('~')) {
    return true;
  }
  return TEMP_EXTENSIONS.has(extname(lower));
}

function normalizeSpec(raw: unknown, defaultRequired: boolean): DeliverableSpec | null {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return { path: raw.trim(), required: defaultRequired };
  }
  if (raw && typeof raw === 'object' && 'path' in raw) {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.path !== 'string' || obj.path.trim().length === 0) return null;
    return {
      path: obj.path.trim(),
      kind: obj.kind === 'directory' ? 'directory' : 'file',
      required: typeof obj.required === 'boolean' ? obj.required : defaultRequired,
      expectedExtensions: Array.isArray(obj.expectedExtensions)
        ? obj.expectedExtensions.filter((e): e is string => typeof e === 'string')
        : undefined,
      minBytes: typeof obj.minBytes === 'number' ? obj.minBytes : undefined,
      description: typeof obj.description === 'string' ? obj.description : undefined,
    };
  }
  return null;
}

/** Extract expected and agent-declared deliverables from task metadata and agent output */
export function extractDeclaredDeliverables(task: Task, outputText: string): DeliverableSpec[] {
  const specs = new Map<string, DeliverableSpec>();

  const metaExpected = Array.isArray(task.metadata.expectedDeliverables)
    ? task.metadata.expectedDeliverables
    : [];
  for (const item of metaExpected) {
    const parsed = normalizeSpec(item, true);
    if (parsed) specs.set(parsed.path, parsed);
  }

  const metaDeliverables = Array.isArray(task.metadata.deliverables)
    ? task.metadata.deliverables
    : [];
  for (const item of metaDeliverables) {
    const parsed = normalizeSpec(item, true);
    if (parsed && !specs.has(parsed.path)) {
      specs.set(parsed.path, parsed);
    }
  }

  if (Array.isArray(task.result?.files)) {
    for (const f of task.result.files) {
      const parsed = normalizeSpec(f, true);
      if (parsed && !specs.has(parsed.path)) {
        specs.set(parsed.path, parsed);
      }
    }
  }

  const lineRegex = /^(?:DELIVERABLE|ENTREG[AÁ]VEL)\s*:\s*(.+)$/gim;
  let match: RegExpExecArray | null;
  while ((match = lineRegex.exec(outputText)) !== null) {
    const rawCandidate = match[1]
      ?.trim()
      .replace(/^[`'"]+|[`'"]+$/g, '')
      .trim();
    if (rawCandidate && !specs.has(rawCandidate)) {
      specs.set(rawCandidate, {
        path: rawCandidate,
        required: task.metadata.requireDeliverables === true,
      });
    }
  }

  return Array.from(specs.values());
}

async function computeFileHashAndPreview(
  filePath: string,
  maxBytes: number
): Promise<{ sha256?: string; hasNonWhitespaceText: boolean; bytesRead: number }> {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256');
    let bytesRead = 0;
    let firstChunk = '';
    const stream = createReadStream(filePath);

    stream.on('data', chunk => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytesRead += buf.length;
      if (bytesRead <= maxBytes) {
        hash.update(buf);
      }
      if (firstChunk.length < 4096) {
        firstChunk += buf.subarray(0, 4096 - firstChunk.length).toString('utf-8');
      }
    });

    stream.on('end', () => {
      resolvePromise({
        sha256: bytesRead <= maxBytes ? hash.digest('hex') : undefined,
        hasNonWhitespaceText: firstChunk.trim().length > 0,
        bytesRead,
      });
    });

    stream.on('error', err => reject(err));
  });
}

function resolveCandidatePath(rawPath: string, baseDir: string): string {
  if (!rawPath || rawPath.includes('\0')) return rawPath;
  return isAbsolute(rawPath) ? resolve(rawPath) : resolve(baseDir, rawPath);
}

function summarizeStatus(items: DeliverableCheckItem[]): DeliverableCheckStatus {
  const relevant = items.filter(i => i.required || i.status !== 'valid');
  const priority: DeliverableCheckStatus[] = [
    'access_denied',
    'invalid_path',
    'validation_error',
    'missing',
    'empty_or_invalid',
    'inconclusive',
  ];
  for (const status of priority) {
    if (relevant.some(i => i.required && i.status === status)) {
      return status;
    }
  }
  for (const status of priority) {
    if (relevant.some(i => i.status === status)) {
      return status;
    }
  }
  return 'valid';
}

export async function verifyDeliverables(
  params: VerifyDeliverablesParams
): Promise<DeliverableVerificationSummary> {
  const checkedAt = Date.now();
  const pathValidator = params.pathValidator ?? new PathValidator(params.logger);
  const maxHashBytes = params.maxHashBytes ?? 50 * 1024 * 1024;
  const specs = extractDeclaredDeliverables(params.task, params.outputText);

  if (specs.length === 0) {
    if (params.task.metadata.requireDeliverables === true) {
      return {
        status: 'missing',
        checkedAt,
        totalExpected: 1,
        validCount: 0,
        failedCount: 1,
        inconclusiveCount: 0,
        items: [],
        notes: 'Entregáveis obrigatórios exigidos, mas nenhum caminho foi declarado ou fornecido.',
      };
    }
    return {
      status: 'valid',
      checkedAt,
      totalExpected: 0,
      validCount: 0,
      failedCount: 0,
      inconclusiveCount: 0,
      items: [],
      notes: 'Nenhum entregável de arquivo exigido para esta tarefa.',
    };
  }

  if (params.allowedRoots.length === 0) {
    const deniedItems: DeliverableCheckItem[] = specs.map(s => ({
      requestedPath: s.path,
      kind: s.kind ?? 'file',
      status: 'access_denied',
      required: s.required !== false,
      readable: false,
      error: 'Nenhum diretório autorizado configurado para verificar entregáveis.',
    }));
    return {
      status: 'access_denied',
      checkedAt,
      totalExpected: specs.length,
      validCount: 0,
      failedCount: specs.length,
      inconclusiveCount: 0,
      items: deniedItems,
      notes: 'Verificação bloqueada: allowedRoots vazio (default-deny).',
    };
  }

  let baseWorkDir = resolve(params.allowedRoots[0]!);
  if (
    typeof params.task.metadata.workingDirectory === 'string' &&
    params.task.metadata.workingDirectory.trim().length > 0
  ) {
    const wdCheck = pathValidator.validatePath(params.task.metadata.workingDirectory, {
      allowedRoots: params.allowedRoots,
      additionalProtectedPaths: params.additionalProtectedPaths,
      allowNonExistent: false,
    });
    if (wdCheck.safe && wdCheck.resolvedPath) {
      baseWorkDir = wdCheck.resolvedPath;
    }
  }

  const items: DeliverableCheckItem[] = [];

  for (const spec of specs) {
    const required = spec.required !== false;
    const expectedKind = spec.kind ?? 'file';

    if (!spec.path || spec.path.includes('\0')) {
      items.push({
        requestedPath: spec.path,
        kind: expectedKind,
        status: 'invalid_path',
        required,
        readable: false,
        error: 'Caminho vazio ou contendo byte NUL.',
      });
      continue;
    }

    const candidate = resolveCandidatePath(spec.path, baseWorkDir);

    // 1. Security validation (prevents traversal, symlink escapes, and protected OS paths)
    const secCheck = pathValidator.validatePath(candidate, {
      allowedRoots: params.allowedRoots,
      additionalProtectedPaths: params.additionalProtectedPaths,
      allowNonExistent: true,
    });
    if (!secCheck.safe) {
      const mappedStatus: DeliverableCheckStatus =
        secCheck.violation === 'invalid_path' ? 'invalid_path' : 'access_denied';
      items.push({
        requestedPath: spec.path,
        resolvedPath: secCheck.resolvedPath,
        kind: expectedKind,
        status: mappedStatus,
        required,
        readable: false,
        error: secCheck.reason ?? 'Caminho rejeitado pela política de segurança.',
      });
      continue;
    }

    // 2. Real existence validation on disk
    const existCheck = pathValidator.validatePath(candidate, {
      allowedRoots: params.allowedRoots,
      additionalProtectedPaths: params.additionalProtectedPaths,
      allowNonExistent: false,
    });
    if (!existCheck.safe || !existCheck.resolvedPath) {
      const mappedStatus: DeliverableCheckStatus =
        existCheck.violation === 'symlink_escape' || existCheck.violation === 'protected_path'
          ? 'access_denied'
          : 'missing';
      items.push({
        requestedPath: spec.path,
        resolvedPath: existCheck.resolvedPath,
        kind: expectedKind,
        status: mappedStatus,
        required,
        readable: false,
        error:
          mappedStatus === 'missing'
            ? `Entregável não encontrado no disco: ${spec.path}`
            : (existCheck.reason ?? 'Acesso negado ao entregável.'),
      });
      continue;
    }

    const resolvedPath = existCheck.resolvedPath;

    // 3. PermissionManager check (file_read)
    if (params.permissionManager) {
      const perm = await params.permissionManager.enforce(params.agentId, {
        type: 'file_read',
        resource: resolvedPath,
      });
      if (!perm.allowed) {
        items.push({
          requestedPath: spec.path,
          resolvedPath,
          kind: expectedKind,
          status: 'access_denied',
          required,
          readable: false,
          error: perm.reason ?? 'Permissão de leitura negada pelo PermissionManager.',
        });
        continue;
      }
    }

    // 4. Filesystem inspection, integrity & non-empty check
    try {
      const lstat = lstatSync(candidate);
      const stat = statSync(resolvedPath);

      if (lstat.isSymbolicLink()) {
        // Already validated via PathValidator realpath check above, record normally
      }

      if (expectedKind === 'directory') {
        if (!stat.isDirectory()) {
          items.push({
            requestedPath: spec.path,
            resolvedPath,
            kind: expectedKind,
            status: 'empty_or_invalid',
            required,
            readable: false,
            error: 'Esperado diretório, mas caminho aponta para arquivo.',
          });
          continue;
        }
        accessSync(resolvedPath, fsConstants.R_OK);
        const entries = readdirSync(resolvedPath);
        if (entries.length === 0) {
          items.push({
            requestedPath: spec.path,
            resolvedPath,
            kind: expectedKind,
            status: 'empty_or_invalid',
            required,
            readable: true,
            error: 'Diretório entregável está vazio.',
          });
          continue;
        }
        items.push({
          requestedPath: spec.path,
          resolvedPath,
          kind: expectedKind,
          status: 'valid',
          required,
          sizeBytes: entries.length,
          readable: true,
        });
        continue;
      }

      if (!stat.isFile()) {
        items.push({
          requestedPath: spec.path,
          resolvedPath,
          kind: expectedKind,
          status: 'empty_or_invalid',
          required,
          readable: false,
          error: 'Esperado arquivo regular, mas o alvo é diretório ou tipo especial.',
        });
        continue;
      }

      const extension = extname(resolvedPath).toLowerCase();
      const tempFlag = isTemporaryFilename(resolvedPath);
      if (tempFlag) {
        items.push({
          requestedPath: spec.path,
          resolvedPath,
          kind: expectedKind,
          status: 'empty_or_invalid',
          required,
          sizeBytes: stat.size,
          extension,
          isTemporary: true,
          readable: false,
          error: `Arquivo temporário/incompleto rejeitado (${basename(resolvedPath)}).`,
        });
        continue;
      }

      if (spec.expectedExtensions && spec.expectedExtensions.length > 0) {
        const normalizedExts = spec.expectedExtensions.map(e =>
          e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`
        );
        if (!normalizedExts.includes(extension)) {
          items.push({
            requestedPath: spec.path,
            resolvedPath,
            kind: expectedKind,
            status: 'empty_or_invalid',
            required,
            sizeBytes: stat.size,
            extension,
            readable: false,
            error: `Extensão "${extension || '(sem extensão)'}" diverge das esperadas (${normalizedExts.join(', ')}).`,
          });
          continue;
        }
      }

      const minBytes = spec.minBytes ?? 1;
      if (stat.size < minBytes) {
        items.push({
          requestedPath: spec.path,
          resolvedPath,
          kind: expectedKind,
          status: 'empty_or_invalid',
          required,
          sizeBytes: stat.size,
          extension,
          readable: true,
          error: `Arquivo vazio ou menor que mínimo (${stat.size} < ${minBytes} bytes).`,
        });
        continue;
      }

      accessSync(resolvedPath, fsConstants.R_OK);
      const readInfo = await computeFileHashAndPreview(resolvedPath, maxHashBytes);

      if (TEXT_EXTENSIONS.has(extension) && !readInfo.hasNonWhitespaceText) {
        items.push({
          requestedPath: spec.path,
          resolvedPath,
          kind: expectedKind,
          status: 'empty_or_invalid',
          required,
          sizeBytes: stat.size,
          extension,
          sha256: readInfo.sha256,
          readable: true,
          error: 'Arquivo textual contém apenas espaços em branco.',
        });
        continue;
      }

      if (!readInfo.sha256) {
        items.push({
          requestedPath: spec.path,
          resolvedPath,
          kind: expectedKind,
          status: 'inconclusive',
          required,
          sizeBytes: stat.size,
          extension,
          readable: true,
          error: `Arquivo excede limite de hash (${maxHashBytes} bytes); integridade SHA-256 inconclusiva.`,
        });
        continue;
      }

      items.push({
        requestedPath: spec.path,
        resolvedPath,
        kind: expectedKind,
        status: 'valid',
        required,
        sizeBytes: stat.size,
        extension,
        sha256: readInfo.sha256,
        readable: true,
      });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const mappedStatus: DeliverableCheckStatus =
        code === 'EACCES' || code === 'EPERM'
          ? 'access_denied'
          : code === 'ENOENT'
            ? 'missing'
            : 'validation_error';
      items.push({
        requestedPath: spec.path,
        resolvedPath,
        kind: expectedKind,
        status: mappedStatus,
        required,
        readable: false,
        error: error instanceof Error ? error.message : 'Erro interno ao verificar arquivo.',
      });
    }
  }

  const validCount = items.filter(i => i.status === 'valid').length;
  const inconclusiveCount = items.filter(i => i.status === 'inconclusive').length;
  const failedCount = items.filter(i => i.status !== 'valid' && i.status !== 'inconclusive').length;
  const status = summarizeStatus(items);

  const summary: DeliverableVerificationSummary = {
    status,
    checkedAt,
    totalExpected: specs.length,
    validCount,
    failedCount,
    inconclusiveCount,
    items,
    notes:
      status === 'valid'
        ? `${validCount}/${specs.length} entregável(is) verificado(s) com integridade SHA-256.`
        : `Verificação de entregáveis retornou "${status}" (${validCount} válidos, ${failedCount} falhos, ${inconclusiveCount} inconclusivos).`,
  };

  params.logger?.info({
    action: 'deliverables_verified',
    agentId: params.agentId,
    payload: {
      taskId: params.task.id,
      status,
      validCount,
      failedCount,
      inconclusiveCount,
    },
  });
  params.database?.appendAuditLog({
    component: 'deliverable-verifier',
    action: 'deliverables_verified',
    agentId: params.agentId,
    payload: {
      taskId: params.task.id,
      status,
      totalExpected: specs.length,
      validCount,
      failedCount,
      inconclusiveCount,
    },
  });

  return summary;
}
