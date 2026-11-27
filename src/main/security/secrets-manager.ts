/**
 * Secrets Manager — AI MANSION
 * Secure credential storage using Electron safeStorage (Windows DPAPI).
 * Never falls back to plaintext when encryption is unavailable.
 */

import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { sanitizeForLogging } from '@shared/utils';
import type { StructuredLogger } from '../observability/structured-logger';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface SecretsManagerOptions {
  userDataPath: string;
  safeStorage?: SafeStorageLike;
  cacheTtlMs?: number;
  logger?: StructuredLogger;
}

const VALID_KEY_PATTERN = /^[a-zA-Z0-9._-]+$/;
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;

export class SecretsManager {
  private readonly cache = new Map<string, { value: string; expires: number }>();
  private readonly secretsDir: string;
  private readonly cacheTtlMs: number;
  private readonly storageOverride?: SafeStorageLike;
  private readonly logger?: StructuredLogger;

  constructor(options: SecretsManagerOptions) {
    this.secretsDir = join(options.userDataPath, 'secrets');
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.storageOverride = options.safeStorage;
    this.logger = options.logger;
  }

  async store(key: string, value: string): Promise<void> {
    this.assertValidKey(key);
    const storage = this.requireAvailableStorage();
    const encrypted = storage.encryptString(value);
    const storePath = this.getStorePath(key);

    await mkdir(dirname(storePath), { recursive: true });
    await writeFile(storePath, encrypted);

    this.cache.set(key, { value, expires: Date.now() + this.cacheTtlMs });
    this.logger?.info({
      action: 'secret_stored',
      payload: { key },
    });
  }

  async retrieve(key: string): Promise<string | null> {
    this.assertValidKey(key);
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) {
      return cached.value;
    }

    const storage = this.requireAvailableStorage();
    const storePath = this.getStorePath(key);

    try {
      const encrypted = await readFile(storePath);
      const decrypted = storage.decryptString(encrypted);
      this.cache.set(key, { value: decrypted, expires: Date.now() + this.cacheTtlMs });
      return decrypted;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      this.logger?.error({
        action: 'secret_retrieve_failed',
        payload: { key, error: error instanceof Error ? error.message : 'Unknown error' },
      });
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    this.assertValidKey(key);
    const storePath = this.getStorePath(key);
    await unlink(storePath).catch(() => undefined);
    this.cache.delete(key);
    this.logger?.info({
      action: 'secret_deleted',
      payload: { key },
    });
  }

  clearCache(): void {
    this.cache.clear();
  }

  sanitizeForLogging(obj: unknown): unknown {
    return sanitizeForLogging(obj);
  }

  private getStorePath(key: string): string {
    return join(this.secretsDir, `${key}.enc`);
  }

  private assertValidKey(key: string): void {
    if (!key || !VALID_KEY_PATTERN.test(key) || key.includes('..')) {
      throw new Error(`Invalid secret key format: ${key}`);
    }
  }

  private requireAvailableStorage(): SafeStorageLike {
    const storage = this.storageOverride ?? this.loadElectronSafeStorage();
    if (!storage.isEncryptionAvailable()) {
      throw new Error('DPAPI/safeStorage encryption is unavailable; refusing plaintext fallback');
    }
    return storage;
  }

  private loadElectronSafeStorage(): SafeStorageLike {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron') as { safeStorage?: SafeStorageLike };
    if (!electron.safeStorage) {
      throw new Error('Electron safeStorage is not available in this context');
    }
    return electron.safeStorage;
  }
}
