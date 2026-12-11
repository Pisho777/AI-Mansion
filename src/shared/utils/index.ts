/**
 * Shared Utilities — AI MANSION
 * Pure utility functions with no external dependencies.
 */

import { setTimeout as nodeSetTimeout } from 'node:timers';
import { join, resolve, sep } from 'node:path';
import { REGEX } from '../constants';

// ============================================================================
// ID Generation
// ============================================================================

/** Generate a UUID v4 */
export function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Generate a short ID (8 chars) for spans, requests, etc. */
export function generateShortId(): string {
  return Math.random().toString(36).substring(2, 10);
}

/** Generate a correlation ID for distributed tracing */
export function generateCorrelationId(): string {
  return `${generateShortId()}-${Date.now().toString(36)}`;
}

// ============================================================================
// Time Utilities
// ============================================================================

/** Get current timestamp in milliseconds */
export function now(): number {
  return Date.now();
}

/** Get current timestamp in seconds */
export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

/** Format timestamp as ISO string */
export function toISO(timestamp: number): string {
  return new Date(timestamp).toISOString();
}

/** Parse ISO string to timestamp */
export function fromISO(iso: string): number {
  return new Date(iso).getTime();
}

/** Sleep for specified milliseconds */
export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => nodeSetTimeout(resolve, ms));
}

/** Retry a function with exponential backoff */
export async function retry<T>(
  fn: () => Promise<T>,
  options: {
    maxAttempts?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
    jitter?: boolean;
    shouldRetry?: (error: unknown) => boolean;
  } = {}
): Promise<T> {
  const {
    maxAttempts = 3,
    baseDelayMs = 1000,
    maxDelayMs = 30000,
    jitter = true,
    shouldRetry = () => true,
  } = options;

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts || !shouldRetry(error)) {
        throw error;
      }

      const delay = Math.min(baseDelayMs * Math.pow(2, attempt - 1), maxDelayMs);
      const finalDelay = jitter ? delay * (0.5 + Math.random() * 0.5) : delay;
      await sleep(finalDelay);
    }
  }

  throw lastError;
}

// ============================================================================
// Object Utilities
// ============================================================================

/** Deep clone an object */
export function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

/** Deep merge two objects */
export function deepMerge<T extends Record<string, unknown>>(target: T, source: Partial<T>): T {
  const result = { ...target } as Record<string, unknown>;
  for (const key of Object.keys(source)) {
    const srcVal = source[key];
    const tgtVal = target[key];
    if (
      srcVal !== null &&
      typeof srcVal === 'object' &&
      !Array.isArray(srcVal) &&
      tgtVal !== null &&
      typeof tgtVal === 'object' &&
      !Array.isArray(tgtVal)
    ) {
      result[key] = deepMerge(tgtVal as Record<string, unknown>, srcVal as Record<string, unknown>);
    } else if (srcVal !== undefined) {
      result[key] = srcVal;
    }
  }
  return result as T;
}

/** Pick keys from an object */
export function pick<T extends Record<string, unknown>, K extends keyof T>(
  obj: T,
  keys: K[]
): Pick<T, K> {
  const result = {} as Pick<T, K>;
  for (const key of keys) {
    if (key in obj) {
      result[key] = obj[key];
    }
  }
  return result;
}

/** Omit keys from an object */
export function omit<T, K extends keyof T>(obj: T, keys: K[]): Omit<T, K> {
  const result = { ...obj };
  for (const key of keys) {
    delete result[key];
  }
  return result;
}

// ============================================================================
// String Utilities
// ============================================================================

/** Generate a slug from a string */
export function slugify(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Truncate string with ellipsis */
export function truncate(str: string, maxLength: number, ellipsis = '…'): string {
  if (str.length <= maxLength) return str;
  return str.slice(0, maxLength - ellipsis.length) + ellipsis;
}

/** Capitalize first letter */
export function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/** Convert camelCase to kebab-case */
export function camelToKebab(str: string): string {
  return str.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
}

/** Convert kebab-case to camelCase */
export function kebabToCamel(str: string): string {
  return str.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

// ============================================================================
// Array Utilities
// ============================================================================

/** Shuffle array in place (Fisher-Yates) */
export function shuffle<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = result[i] as T;
    result[i] = result[j] as T;
    result[j] = temp;
  }
  return result;
}

/** Get random element from array */
export function randomChoice<T>(array: readonly T[]): T | undefined {
  if (array.length === 0) return undefined;
  const index = Math.floor(Math.random() * array.length);
  return array[index] as T;
}

/** Chunk array into smaller arrays */
export function chunk<T>(array: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    result.push(array.slice(i, i + size));
  }
  return result;
}

/** Unique values in array */
export function unique<T>(array: T[]): T[] {
  return [...new Set(array)];
}

/** Group array by key function */
export function groupBy<T, K extends string | number>(
  array: T[],
  keyFn: (item: T) => K
): Record<K, T[]> {
  return array.reduce(
    (groups, item) => {
      const key = keyFn(item);
      const bucket = (groups[key] as T[] | undefined) ?? [];
      bucket.push(item);
      groups[key] = bucket;
      return groups;
    },
    {} as Record<K, T[]>
  );
}

// ============================================================================
// Path Utilities
// ============================================================================

/** Normalize path separators to POSIX */
export function toPosixPath(path: string): string {
  return path.replace(/\\/g, '/');
}

/** Check if path is within allowed root (prevents traversal) */
export function isPathWithinRoot(requestedPath: string, allowedRoots: string[]): boolean {
  const normalized = resolve(requestedPath);
  return allowedRoots.some(root => {
    const resolvedRoot = resolve(root);
    return normalized.startsWith(resolvedRoot + sep) || normalized === resolvedRoot;
  });
}

/** Safe join that prevents directory traversal */
export function safeJoin(base: string, ...segments: string[]): string {
  const joined = join(base, ...segments);
  if (!isPathWithinRoot(joined, [base])) {
    throw new Error(`Path traversal attempt detected: ${joined}`);
  }
  return joined;
}

// ============================================================================
// Validation Utilities
// ============================================================================

/** Validate UUID v4 */
export function isValidUUID(value: string): boolean {
  return REGEX.UUID.test(value);
}

/** Validate ISO 8601 date */
export function isValidISODate(value: string): boolean {
  return REGEX.ISO_DATE.test(value) && !isNaN(Date.parse(value));
}

/** Validate email */
export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** Validate URL */
export function isValidURL(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

/** Sanitize string for logging (remove potential secrets) */
export function sanitizeForLogging(obj: unknown): unknown {
  const sensitiveKeys = [
    'apiKey',
    'token',
    'secret',
    'password',
    'key',
    'authorization',
    'apikey',
    'access_token',
    'refresh_token',
  ];
  const seen = new WeakSet();

  function sanitize(value: unknown): unknown {
    if (value === null || typeof value !== 'object') {
      return value;
    }
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);

    if (Array.isArray(value)) {
      return value.map(sanitize);
    }

    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const lowerKey = key.toLowerCase();
      if (sensitiveKeys.some(k => lowerKey.includes(k))) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = sanitize(val);
      }
    }
    return result;
  }

  return sanitize(obj);
}

/** Sanitize untrusted error messages before returning them over IPC/HTTP/WebSocket */
export function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]')
    .replace(/(?:api[_-]?key|token|secret|password)\s*[:=]\s*["']?[^\s"']+/gi, '[REDACTED_SECRET]');
}

// ============================================================================
// Async Utilities
// ============================================================================

/** Create a deferred promise */
export function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Timeout a promise */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  timeoutError = new Error('Operation timed out')
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(timeoutError), ms)),
  ]);
}

/** Run promises in parallel with concurrency limit */
export async function parallelLimit<T>(
  items: T[],
  fn: (item: T) => Promise<void>,
  limit: number
): Promise<void> {
  const queue = [...items];
  const running: Promise<void>[] = [];

  async function runNext(): Promise<void> {
    if (queue.length === 0) return;
    const item = queue.shift()!;
    const promise = fn(item).finally(() => {
      void running.splice(running.indexOf(promise), 1);
      void runNext();
    });
    running.push(promise);
    if (running.length >= limit) {
      await Promise.race(running);
    }
    return runNext();
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runNext));
  await Promise.all(running);
}

// ============================================================================
// Error Handling
// ============================================================================

export class AppError extends Error {
  public readonly code: string;
  public readonly recoverable: boolean;
  public readonly context?: Record<string, unknown>;

  constructor(
    message: string,
    code: string,
    recoverable = false,
    context?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.recoverable = recoverable;
    this.context = context;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, context?: Record<string, unknown>) {
    super(message, 'VALIDATION_ERROR', true, context);
    this.name = 'ValidationError';
  }
}

export class PermissionError extends AppError {
  constructor(message: string, context?: Record<string, unknown>) {
    super(message, 'PERMISSION_DENIED', false, context);
    this.name = 'PermissionError';
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string, id: string) {
    super(`${resource} not found: ${id}`, 'NOT_FOUND', true, { resource, id });
    this.name = 'NotFoundError';
  }
}

export class AdapterError extends AppError {
  public readonly adapterId: string;

  constructor(
    message: string,
    adapterId: string,
    code: string,
    recoverable = true,
    context?: Record<string, unknown>
  ) {
    super(message, code, recoverable, { adapterId, ...context });
    this.name = 'AdapterError';
    this.adapterId = adapterId;
  }
}

// ============================================================================
// Result Type (for functional error handling)
// ============================================================================

export type Result<T, E = Error> = { ok: true; value: T } | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function isOk<T, E>(result: Result<T, E>): result is { ok: true; value: T } {
  return result.ok;
}

export function isErr<T, E>(result: Result<T, E>): result is { ok: false; error: E } {
  return !result.ok;
}

export async function tryCatch<T, E = Error>(promise: Promise<T>): Promise<Result<T, E>> {
  try {
    const value = await promise;
    return ok(value);
  } catch (error) {
    return err(error as E);
  }
}

export {
  CORRELATION_ID_HEADER,
  SPAN_ID_HEADER,
  TRACE_ID_HEADER,
  createTraceContext,
  extractHeaders,
  generateSpanId,
  generateTraceId,
  injectHeaders,
  type TraceContextData,
} from './trace-context';
