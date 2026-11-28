/**
 * Safe Visual Novel Attachment Preview — AI MANSION (Bloco F)
 * Validates paths via PathValidator + PermissionManager without ever executing files.
 */

import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import type { ConversationAttachmentStatus, VNAttachmentPreview } from '@shared/types';
import type { MansionDatabase } from '../persistence/database';
import type { PathValidator } from '../security/path-validator';
import type { PermissionManager } from '../security/permission-manager';

const MAX_PREVIEW_BYTES = 262_144; // 256 KB safe inspect limit
const MAX_IMAGE_BYTES = 2_097_152; // 2 MB raster image preview limit

const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.css',
  '.html',
  '.yml',
  '.yaml',
  '.toml',
  '.xml',
  '.csv',
  '.log',
  '.svg', // Inspect SVG strictly as text, never rendered as active image/script
  '.py',
]);

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export interface ReadVNAttachmentPreviewParams {
  requestedPath: string;
  allowedRoots: string[];
  pathValidator: PathValidator;
  permissionManager?: PermissionManager;
  database?: MansionDatabase;
  expectedStatus?: ConversationAttachmentStatus;
}

function inferMimeType(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  if (IMAGE_MIME_BY_EXT[ext]) return IMAGE_MIME_BY_EXT[ext];
  if (ext === '.json') return 'application/json';
  if (ext === '.md' || ext === '.markdown') return 'text/markdown';
  if (ext === '.svg') return 'image/svg+xml';
  if (TEXT_EXTENSIONS.has(ext)) return 'text/plain';
  return 'application/octet-stream';
}

export function readVNAttachmentPreview(
  params: ReadVNAttachmentPreviewParams
): VNAttachmentPreview {
  const rawPath = params.requestedPath.trim();
  const fileName = basename(rawPath || 'anexo');

  if (!rawPath) {
    return {
      safe: false,
      status: 'invalid',
      path: params.requestedPath,
      name: fileName,
      mimeType: 'application/octet-stream',
      error: 'Caminho de anexo vazio.',
    };
  }

  const validation = params.pathValidator.validatePath(rawPath, {
    allowedRoots: params.allowedRoots,
    allowNonExistent: false,
  });

  if (!validation.safe || !validation.resolvedPath) {
    const status: ConversationAttachmentStatus =
      validation.violation === 'invalid_path' && validation.reason?.includes('exist')
        ? 'unavailable'
        : 'invalid';
    return {
      safe: false,
      status,
      path: rawPath,
      name: fileName,
      mimeType: inferMimeType(rawPath),
      error: validation.reason ?? 'Caminho inválido ou fora do diretório permitido.',
    };
  }

  const resolvedPath = resolve(validation.resolvedPath);

  if (params.permissionManager) {
    const perm = params.permissionManager.check('system', {
      type: 'file_read',
      resource: resolvedPath,
    });
    if (!perm.allowed) {
      return {
        safe: false,
        status: perm.requiresApproval ? 'waiting_approval' : 'invalid',
        path: rawPath,
        resolvedPath,
        name: basename(resolvedPath),
        mimeType: inferMimeType(resolvedPath),
        error: perm.reason ?? 'Leitura não autorizada pelo PermissionManager.',
      };
    }
  }

  try {
    const lstat = lstatSync(resolvedPath);
    if (lstat.isSymbolicLink()) {
      return {
        safe: false,
        status: 'invalid',
        path: rawPath,
        resolvedPath,
        name: basename(resolvedPath),
        mimeType: inferMimeType(resolvedPath),
        error: 'Links simbólicos não são permitidos na inspeção de anexos.',
      };
    }

    const stats = statSync(resolvedPath);
    if (!stats.isFile()) {
      return {
        safe: false,
        status: 'invalid',
        path: rawPath,
        resolvedPath,
        name: basename(resolvedPath),
        mimeType: 'application/octet-stream',
        error: 'O caminho selecionado não é um arquivo regular.',
      };
    }

    const ext = extname(resolvedPath).toLowerCase();
    const mimeType = inferMimeType(resolvedPath);
    const buffer = readFileSync(resolvedPath);
    const sha256 = createHash('sha256').update(buffer).digest('hex');

    let status: ConversationAttachmentStatus = params.expectedStatus ?? 'received';
    if (params.database) {
      const normalized = resolvedPath.toLowerCase();
      const tasks = params.database.listTasks();
      for (const task of tasks) {
        const items = task.result?.deliverableVerification?.items ?? [];
        const matched = items.find(
          item =>
            item.resolvedPath?.toLowerCase() === normalized ||
            item.requestedPath.toLowerCase() === rawPath.toLowerCase()
        );
        if (matched) {
          if (task.status === 'waiting_approval') {
            status = 'waiting_approval';
          } else {
            status =
              matched.status === 'valid' && task.result?.validationStatus !== 'failed'
                ? 'verified'
                : 'produced';
          }
          break;
        }
      }
    }

    if (IMAGE_MIME_BY_EXT[ext]) {
      if (stats.size > MAX_IMAGE_BYTES) {
        return {
          safe: true,
          status,
          path: rawPath,
          resolvedPath,
          name: basename(resolvedPath),
          mimeType,
          sizeBytes: stats.size,
          sha256,
          previewText: `[Imagem grande demais para prévia inline (${stats.size} bytes). SHA-256: ${sha256}]`,
        };
      }
      return {
        safe: true,
        status,
        path: rawPath,
        resolvedPath,
        name: basename(resolvedPath),
        mimeType,
        sizeBytes: stats.size,
        sha256,
        dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
      };
    }

    if (TEXT_EXTENSIONS.has(ext) || stats.size <= 32_768) {
      const sliced = buffer.subarray(0, MAX_PREVIEW_BYTES);
      // Detect likely binary buffer via NUL byte
      if (sliced.includes(0)) {
        return {
          safe: true,
          status,
          path: rawPath,
          resolvedPath,
          name: basename(resolvedPath),
          mimeType,
          sizeBytes: stats.size,
          sha256,
          previewText: `[Arquivo binário — ${stats.size} bytes, sem execução automática. SHA-256: ${sha256}]`,
        };
      }
      const truncated = buffer.byteLength > MAX_PREVIEW_BYTES;
      const decoded = sliced.toString('utf8');
      return {
        safe: true,
        status,
        path: rawPath,
        resolvedPath,
        name: basename(resolvedPath),
        mimeType,
        sizeBytes: stats.size,
        sha256,
        previewText: truncated
          ? `${decoded}\n\n... [prévia truncada em ${MAX_PREVIEW_BYTES} bytes de ${stats.size} bytes]`
          : decoded,
      };
    }

    return {
      safe: true,
      status,
      path: rawPath,
      resolvedPath,
      name: basename(resolvedPath),
      mimeType,
      sizeBytes: stats.size,
      sha256,
      previewText: `[Metadados verificados — ${stats.size} bytes (${mimeType}). SHA-256: ${sha256}]`,
    };
  } catch (err) {
    return {
      safe: false,
      status: 'unavailable',
      path: rawPath,
      resolvedPath,
      name: basename(resolvedPath),
      mimeType: inferMimeType(resolvedPath),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
