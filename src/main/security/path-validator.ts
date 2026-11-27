/**
 * Path Validator — AI MANSION
 * Protects against path traversal, symlink/junction escapes, and Windows critical system paths.
 */

import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import type { PathValidationOptions, PathValidationResult } from '@shared/types';
import type { StructuredLogger } from '../observability/structured-logger';

function normalizeForComparison(targetPath: string): string {
  const resolved = resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isWithinDirectory(candidatePath: string, rootPath: string): boolean {
  const normalizedCandidate = normalizeForComparison(candidatePath);
  const normalizedRoot = normalizeForComparison(rootPath);
  const rootWithSep = normalizedRoot.endsWith(sep) ? normalizedRoot : `${normalizedRoot}${sep}`;
  return normalizedCandidate === normalizedRoot || normalizedCandidate.startsWith(rootWithSep);
}

function resolveRealPathOrAncestor(targetPath: string, allowNonExistent: boolean): string | null {
  const resolved = resolve(targetPath);
  if (existsSync(resolved)) {
    return realpathSync.native(resolved);
  }

  if (!allowNonExistent) {
    return null;
  }

  const missingSegments: string[] = [];
  let current = resolved;

  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) {
      return null;
    }
    missingSegments.unshift(current.slice(parent.length).replace(/^[/\\]+/, ''));
    current = parent;
  }

  const realAncestor = realpathSync.native(current);
  return join(realAncestor, ...missingSegments);
}

export function getDefaultProtectedPaths(): string[] {
  const paths: string[] = [];

  if (process.platform === 'win32') {
    const windir = process.env.WINDIR ?? 'C:\\Windows';
    paths.push(windir);

    if (process.env.PROGRAMFILES) {
      paths.push(process.env.PROGRAMFILES);
    }
    if (process.env['PROGRAMFILES(X86)']) {
      paths.push(process.env['PROGRAMFILES(X86)']);
    }
    if (process.env.PROGRAMDATA) {
      paths.push(join(process.env.PROGRAMDATA, 'Microsoft', 'Windows'));
    }
    if (process.env.USERPROFILE) {
      paths.push(join(process.env.USERPROFILE, 'AppData'));
    }
  } else {
    paths.push('/etc', '/usr', '/bin', '/sbin', '/boot', '/sys', '/proc');
  }

  return paths.map(p => resolve(p));
}

export class PathValidator {
  private readonly logger?: StructuredLogger;

  constructor(logger?: StructuredLogger) {
    this.logger = logger;
  }

  validatePath(requestedPath: string, options: PathValidationOptions): PathValidationResult {
    if (!requestedPath || typeof requestedPath !== 'string' || requestedPath.includes('\0')) {
      return this.reject(requestedPath, 'invalid_path', 'Invalid or empty path');
    }

    if (options.allowedRoots.length === 0) {
      return this.reject(requestedPath, 'outside_allowed_roots', 'No allowed roots configured');
    }

    const resolvedRequested = resolve(requestedPath);
    const resolvedRoots = options.allowedRoots.map(root => resolve(root));

    const inAllowedRoot = resolvedRoots.some(root => isWithinDirectory(resolvedRequested, root));
    if (!inAllowedRoot) {
      return this.reject(
        requestedPath,
        'outside_allowed_roots',
        'Path is outside allowed root directories'
      );
    }

    let realPath: string | null;
    try {
      realPath = resolveRealPathOrAncestor(resolvedRequested, options.allowNonExistent ?? false);
    } catch {
      return this.reject(requestedPath, 'invalid_path', 'Failed to resolve real path');
    }

    if (!realPath) {
      return this.reject(requestedPath, 'invalid_path', 'Target path does not exist');
    }

    const realRoots = resolvedRoots.map(root => {
      try {
        return existsSync(root) ? realpathSync.native(root) : root;
      } catch {
        return root;
      }
    });

    const realInAllowed = realRoots.some(root => isWithinDirectory(realPath, root));
    if (!realInAllowed) {
      return this.reject(
        requestedPath,
        'symlink_escape',
        'Resolved path escapes allowed root directories (symlink/junction escape)',
        realPath
      );
    }

    const protectedPaths = [
      ...getDefaultProtectedPaths(),
      ...(options.additionalProtectedPaths ?? []).map(p => resolve(p)),
    ];

    const touchesProtected = protectedPaths.some(protectedPath => {
      const normalizedProtected = existsSync(protectedPath)
        ? realpathSync.native(protectedPath)
        : protectedPath;
      return (
        isWithinDirectory(resolvedRequested, protectedPath) ||
        isWithinDirectory(realPath, normalizedProtected)
      );
    });

    if (touchesProtected) {
      return this.reject(
        requestedPath,
        'protected_path',
        'Access to protected system directory is denied',
        realPath
      );
    }

    return {
      safe: true,
      requestedPath,
      resolvedPath: realPath,
    };
  }

  private reject(
    requestedPath: string,
    violation: NonNullable<PathValidationResult['violation']>,
    reason: string,
    resolvedPath?: string
  ): PathValidationResult {
    this.logger?.warn({
      action: 'path_validation_denied',
      payload: {
        requestedPath,
        resolvedPath,
        violation,
        reason,
      },
    });

    return {
      safe: false,
      requestedPath,
      resolvedPath,
      reason,
      violation,
    };
  }
}
