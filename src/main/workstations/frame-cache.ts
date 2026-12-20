/**
 * ScreenFrameCache — AI MANSION (WS-CAP-02)
 *
 * Keeps only the newest frame of each stream (an agent session's MCP screenshots, or one
 * station's live capture) in memory. Frames are never written to disk, expire after a TTL,
 * and the whole cache is capped in bytes (oldest streams evicted first). An identical image
 * arriving again does not create a new frame, so a static page costs nothing downstream.
 */

import { createHash } from 'node:crypto';
import type { WorkstationFrameMeta, WorkstationFrameSource } from '@shared/types';
import { generateUUID } from '@shared/utils';

export interface CachedFrame {
  meta: Omit<WorkstationFrameMeta, 'workstationId'>;
  bytes: Buffer;
  digest: string;
  storedAt: number;
}

export interface FrameInput {
  bytes: Buffer;
  format: 'png' | 'jpeg';
  width: number;
  height: number;
  source: WorkstationFrameSource;
  sessionId: string | null;
  agentId: string | null;
  capturedAt?: number;
  tool?: string;
  url?: string;
}

export interface ScreenFrameCacheOptions {
  ttlMs?: number;
  maxTotalBytes?: number;
  now?: () => number;
}

export class ScreenFrameCache {
  private readonly streams = new Map<string, CachedFrame>();
  private readonly sequences = new Map<string, number>();
  private ttlMs: number;
  private readonly maxTotalBytes: number;
  private readonly now: () => number;

  constructor(options: ScreenFrameCacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? 10 * 60_000;
    this.maxTotalBytes = options.maxTotalBytes ?? 64 * 1024 * 1024;
    this.now = options.now ?? Date.now;
  }

  static sessionKey(agentId: string, sessionId: string): string {
    return `agent:${agentId}:${sessionId}`;
  }

  static captureKey(workstationId: string): string {
    return `capture:${workstationId}`;
  }

  setTtl(ttlMs: number): void {
    this.ttlMs = Math.max(30_000, ttlMs);
    this.prune();
  }

  /** Stores a frame; returns null when it is identical to the stream's current frame. */
  put(key: string, input: FrameInput): CachedFrame | null {
    const digest = createHash('sha1').update(input.bytes).digest('hex');
    const current = this.streams.get(key);
    if (current && current.digest === digest) {
      current.storedAt = this.now();
      return null;
    }
    const sequence = (this.sequences.get(key) ?? 0) + 1;
    this.sequences.set(key, sequence);
    const frame: CachedFrame = {
      meta: {
        frameId: generateUUID(),
        sessionId: input.sessionId,
        agentId: input.agentId,
        sequence,
        capturedAt: input.capturedAt ?? this.now(),
        width: input.width,
        height: input.height,
        format: input.format,
        byteLength: input.bytes.length,
        source: input.source,
        tool: input.tool,
        url: input.url,
      },
      bytes: input.bytes,
      digest,
      storedAt: this.now(),
    };
    this.streams.delete(key);
    this.streams.set(key, frame);
    this.prune();
    return frame;
  }

  get(key: string): CachedFrame | null {
    const f = this.streams.get(key);
    if (!f) return null;
    if (this.now() - f.storedAt > this.ttlMs) {
      this.streams.delete(key);
      return null;
    }
    return f;
  }

  /** Finds a frame by id among the given streams only (isolation: no global lookup). */
  findById(keys: string[], frameId: string): CachedFrame | null {
    for (const key of keys) {
      const f = this.get(key);
      if (f && f.meta.frameId === frameId) return f;
    }
    return null;
  }

  drop(key: string): void {
    this.streams.delete(key);
  }

  dropWhere(predicate: (key: string) => boolean): void {
    for (const key of [...this.streams.keys()]) if (predicate(key)) this.streams.delete(key);
  }

  clear(): void {
    this.streams.clear();
  }

  stats(): { streams: number; bytes: number } {
    let bytes = 0;
    for (const f of this.streams.values()) bytes += f.bytes.length;
    return { streams: this.streams.size, bytes };
  }

  private prune(): void {
    const now = this.now();
    for (const [key, f] of this.streams)
      if (now - f.storedAt > this.ttlMs) this.streams.delete(key);
    let total = this.stats().bytes;
    // Map keeps insertion order and put() re-inserts, so the first entries are the oldest.
    for (const [key, f] of this.streams) {
      if (total <= this.maxTotalBytes) break;
      this.streams.delete(key);
      total -= f.bytes.length;
    }
  }
}

/** Width/height from a PNG or JPEG header, without decoding the image. */
export function readImageSize(
  bytes: Buffer
): { format: 'png' | 'jpeg'; width: number; height: number } | null {
  if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47) {
    return { format: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = bytes[i + 1] ?? 0;
      const len = bytes.readUInt16BE(i + 2);
      // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the frame size.
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      ) {
        return {
          format: 'jpeg',
          height: bytes.readUInt16BE(i + 5),
          width: bytes.readUInt16BE(i + 7),
        };
      }
      i += 2 + len;
    }
  }
  return null;
}
