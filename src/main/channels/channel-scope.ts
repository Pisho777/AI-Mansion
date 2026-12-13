/**
 * Channel scope primitives (ADR-013). Kept dependency-free so the persistence layer can use
 * them without importing services.
 */
import { isAbsolute, relative, resolve } from 'node:path';
import { PermissionError } from '@shared/utils';

/** A resource of one channel was used from another channel (or from global scope). */
export class ChannelScopeError extends PermissionError {
  constructor(message: string, context?: Record<string, unknown>) {
    super(message, context);
    this.name = 'ChannelScopeError';
  }
}

function normalizeForCompare(p: string): string {
  const resolved = resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * True when `candidate` is `root` itself or a descendant of it, comparing resolved paths
 * (case-insensitive on Windows). Purely lexical: callers that touch the disk must also
 * check the real path (see ChannelWorkspaceManager.resolveInside).
 */
export function isPathInside(root: string, candidate: string): boolean {
  const r = normalizeForCompare(root);
  const c = normalizeForCompare(candidate);
  if (r === c) return true;
  const rel = relative(r, c);
  return rel.length > 0 && !rel.startsWith('..') && !isAbsolute(rel);
}

/** Channel ids are `ch_` + 32 hex chars (uuid without dashes) or a test-friendly slug. */
export const CHANNEL_ID_PATTERN = /^ch_[a-z0-9][a-z0-9_-]{2,63}$/;

export function assertChannelIdFormat(channelId: string): void {
  if (!CHANNEL_ID_PATTERN.test(channelId)) {
    throw new ChannelScopeError(`Identificador de canal inválido: "${channelId}".`, { channelId });
  }
}
