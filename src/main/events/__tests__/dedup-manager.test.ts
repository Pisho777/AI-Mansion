/**
 * DedupManager Tests — AI MANSION Bloco G
 * Tests for event deduplication and ordering.
 */

import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import { DedupManager, createDedupManager } from '../dedup-manager';
import type { TypedAgentEvent } from '@shared/types';

function createTestEvent(overrides: Partial<TypedAgentEvent> = {}): TypedAgentEvent {
  return {
    type: 'status_change',
    payload: { status: 'idle' as const, previous: 'offline' as const },
    source: 'test-adapter',
    timestamp: Date.now(),
    ...overrides,
  } as TypedAgentEvent;
}

describe('DedupManager', () => {
  let dedup: DedupManager;

  beforeEach(() => {
    dedup = new DedupManager({
      maxHistorySize: 1000,
      sequenceTolerance: 10,
      enableSequenceTracking: true,
    });
  });

  afterEach(() => {
    dedup.shutdown();
  });

  test('should allow first event through', () => {
    const result = dedup.check({
      streamId: 'stream-1',
      sequence: 1,
      id: 'evt-1',
      event: createTestEvent(),
    });

    expect(result.shouldProcess).toBe(true);
    expect(result.isDuplicate).toBe(false);
  });

  test('should reject duplicate sequence', () => {
    dedup.check({ streamId: 'stream-1', sequence: 1, id: 'evt-1', event: createTestEvent() });
    const result = dedup.check({
      streamId: 'stream-1',
      sequence: 1,
      id: 'evt-2',
      event: createTestEvent(),
    });

    expect(result.isDuplicate).toBe(true);
    expect(result.shouldProcess).toBe(false);
  });

  test('should process sequential events in order', () => {
    const results: DedupResult[] = [];
    for (let i = 1; i <= 10; i++) {
      const result = dedup.check({
        streamId: 'stream-1',
        sequence: i,
        id: `evt-${i}`,
        event: createTestEvent(),
      });
      results.push(result);
    }

    expect(results.every(r => r.shouldProcess)).toBe(true);
    expect(results.every(r => !r.isDuplicate)).toBe(true);
  });

  test('should detect out-of-order events', () => {
    dedup.check({ streamId: 'stream-1', sequence: 5, id: 'evt-1', event: createTestEvent() });
    const result = dedup.check({
      streamId: 'stream-1',
      sequence: 3,
      id: 'evt-2',
      event: createTestEvent(),
    });

    expect(result.isOutOfOrder).toBe(true);
  });

  test('should detect out-of-order within tolerance', () => {
    dedup.check({ streamId: 'stream-1', sequence: 10, id: 'evt-1', event: createTestEvent() });
    const result = dedup.check({
      streamId: 'stream-1',
      sequence: 8,
      id: 'evt-2',
      event: createTestEvent(),
    });

    expect(result.isOutOfOrder).toBe(true);
    expect(result.sequenceGap).toBe(2);
  });

  test('should track separate streams independently', () => {
    dedup.check({ streamId: 'stream-a', sequence: 1, id: 'evt-1', event: createTestEvent() });
    const result = dedup.check({
      streamId: 'stream-b',
      sequence: 1,
      id: 'evt-2',
      event: createTestEvent(),
    });

    expect(result.shouldProcess).toBe(true);
    expect(result.isDuplicate).toBe(false);
  });

  test('should handle events without sequence', () => {
    const result = dedup.check({ streamId: 'stream-1', event: createTestEvent() });
    expect(result.shouldProcess).toBe(true);
  });

  test('should track active streams', () => {
    dedup.check({ streamId: 'stream-1', sequence: 1, id: 'evt-1', event: createTestEvent() });
    dedup.check({ streamId: 'stream-2', sequence: 1, id: 'evt-2', event: createTestEvent() });

    const streams = dedup.getActiveStreams();
    expect(streams).toContain('stream-1');
    expect(streams).toContain('stream-2');
  });

  test('should get stream stats', () => {
    dedup.check({ streamId: 'stream-1', sequence: 1, id: 'evt-1', event: createTestEvent() });
    dedup.check({ streamId: 'stream-1', sequence: 2, id: 'evt-2', event: createTestEvent() });

    const stats = dedup.getStreamStats('stream-1');
    expect(stats).not.toBeNull();
    expect(stats!.lastSequence).toBe(2);
    expect(stats!.seenCount).toBe(2);
  });

  test('should return null for unknown stream', () => {
    expect(dedup.getStreamStats('unknown')).toBeNull();
  });

  test('should reset stream', () => {
    dedup.check({ streamId: 'stream-1', sequence: 1, id: 'evt-1', event: createTestEvent() });
    dedup.resetStream('stream-1');

    const result = dedup.check({
      streamId: 'stream-1',
      sequence: 1,
      id: 'evt-2',
      event: createTestEvent(),
    });
    expect(result.shouldProcess).toBe(true);
    expect(result.isDuplicate).toBe(false);
  });

  test('should reset all streams', () => {
    dedup.check({ streamId: 'stream-1', sequence: 1, id: 'evt-1', event: createTestEvent() });
    dedup.reset();

    const result = dedup.check({
      streamId: 'stream-1',
      sequence: 1,
      id: 'evt-2',
      event: createTestEvent(),
    });
    expect(result.shouldProcess).toBe(true);
  });
});
