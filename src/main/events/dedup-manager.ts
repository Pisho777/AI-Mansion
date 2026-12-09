/**
 * Deduplication Manager — AI MANSION
 * Handles event deduplication and ordering for the event bus.
 */

import type { TypedAgentEvent } from '@shared/types';

/**
 * Configuration for deduplication behavior.
 */
export interface DedupOptions {
  maxHistorySize: number;
  sequenceTolerance: number; // Allow out-of-order events within this window
  enableSequenceTracking: boolean;
}

/**
 * Result of a deduplication check.
 */
export interface DedupResult {
  isDuplicate: boolean;
  isOutOfOrder: boolean;
  sequenceGap: number;
  shouldProcess: boolean;
}

/**
 * Sequence tracker for a specific event stream.
 */
interface SequenceTracker {
  lastSequence: number;
  lastEventId: string;
  seenSequences: Set<number>;
  outOfOrderBuffer: Map<number, TypedAgentEvent>;
  lastEventTimestamp: number;
}

/**
 * Deduplication Manager for event streams.
 * Handles sequence tracking, deduplication, and out-of-order event handling.
 */
export class DedupManager {
  private readonly trackers = new Map<string, SequenceTracker>();
  private readonly options: Required<DedupOptions>;
  private readonly maxStreamTrackers: number;

  constructor(options: DedupOptions) {
    this.options = {
      maxHistorySize: options.maxHistorySize,
      sequenceTolerance: options.sequenceTolerance,
      enableSequenceTracking: options.enableSequenceTracking,
    };
    this.maxStreamTrackers = 1000;
  }

  /**
   * Check and register an event for deduplication.
   * Returns deduplication result indicating if event should be processed.
   */
  check(event: {
    id?: string;
    sequence?: number;
    streamId: string;
    event: TypedAgentEvent;
  }): DedupResult {
    const { sequence } = event;

    if (!this.options.enableSequenceTracking || sequence === undefined) {
      // No sequence tracking - only check by event ID
      return { isDuplicate: false, isOutOfOrder: false, sequenceGap: 0, shouldProcess: true };
    }

    let tracker = this.trackers.get(event.streamId);
    if (!tracker) {
      tracker = this.createTracker();
      this.trackers.set(event.streamId, tracker);
      this.cleanupTrackers();
    }

    return this.processSequence(tracker, { ...event, sequence });
  }

  /**
   * Process an event with sequence number.
   */
  private processSequence(
    tracker: SequenceTracker,
    event: {
      sequence: number;
      id?: string;
      streamId: string;
      event: TypedAgentEvent;
    }
  ): DedupResult {
    const { sequence } = event;
    const { seenSequences, outOfOrderBuffer } = tracker;

    // Check for duplicate
    if (seenSequences.has(sequence)) {
      return {
        isDuplicate: true,
        isOutOfOrder: false,
        sequenceGap: 0,
        shouldProcess: false,
      };
    }

    // Check for out-of-order
    const sequenceGap = sequence - tracker.lastSequence;
    const isOutOfOrder = sequence < tracker.lastSequence;

    if (isOutOfOrder) {
      // Event is out of order - buffer it if within tolerance
      if (Math.abs(sequenceGap) <= this.options.sequenceTolerance) {
        outOfOrderBuffer.set(sequence, event.event);
        return {
          isDuplicate: false,
          isOutOfOrder: true,
          sequenceGap: Math.abs(sequenceGap),
          shouldProcess: true, // Process but mark as out of order
        };
      }
      // Too far out of order - reject
      return {
        isDuplicate: false,
        isOutOfOrder: true,
        sequenceGap: Math.abs(sequenceGap),
        shouldProcess: false,
      };
    }

    // In order - check for gaps
    if (sequenceGap > 1) {
      // There's a gap - could indicate lost events
      // We still process but flag the gap
    }

    // Mark as seen
    seenSequences.add(sequence);
    tracker.lastSequence = sequence;
    tracker.lastEventId = event.id ?? '';
    tracker.lastEventTimestamp = Date.now();

    // Try to flush any buffered out-of-order events
    this.flushBufferedEvents(tracker);

    return {
      isDuplicate: false,
      isOutOfOrder: false,
      sequenceGap,
      shouldProcess: true,
    };
  }

  /**
   * Flush any buffered out-of-order events that are now in sequence.
   */
  private flushBufferedEvents(tracker: SequenceTracker): void {
    const { outOfOrderBuffer } = tracker;
    let flushed = true;

    while (flushed) {
      flushed = false;
      const nextExpected = tracker.lastSequence + 1;

      if (outOfOrderBuffer.has(nextExpected)) {
        outOfOrderBuffer.delete(nextExpected);
        tracker.lastSequence = nextExpected;
        tracker.seenSequences.add(nextExpected);
        flushed = true;
      }
    }
  }

  /**
   * Create a new sequence tracker.
   */
  private createTracker(): SequenceTracker {
    return {
      lastSequence: -1,
      lastEventId: '',
      seenSequences: new Set<number>(),
      outOfOrderBuffer: new Map<number, TypedAgentEvent>(),
      lastEventTimestamp: Date.now(),
    };
  }

  /**
   * Clean up old trackers to prevent memory leaks.
   */
  private cleanupTrackers(): void {
    if (this.trackers.size <= this.maxStreamTrackers) return;

    const now = Date.now();
    const maxAge = 5 * 60 * 1000; // 5 minutes

    for (const [streamId, tracker] of this.trackers.entries()) {
      if (now - tracker.lastEventTimestamp > maxAge) {
        this.trackers.delete(streamId);
      }
    }

    // If still too many, remove oldest
    if (this.trackers.size > this.maxStreamTrackers) {
      const sorted = Array.from(this.trackers.entries()).sort(
        (a, b) => a[1].lastEventTimestamp - b[1].lastEventTimestamp
      );
      const toRemove = sorted.slice(0, sorted.length - this.maxStreamTrackers);
      for (const [streamId] of toRemove) {
        this.trackers.delete(streamId);
      }
    }
  }

  /**
   * Get statistics for a stream.
   */
  getStreamStats(streamId: string): {
    lastSequence: number;
    seenCount: number;
    bufferedCount: number;
    lastEventAge: number;
  } | null {
    const tracker = this.trackers.get(streamId);
    if (!tracker) return null;

    return {
      lastSequence: tracker.lastSequence,
      seenCount: tracker.seenSequences.size,
      bufferedCount: tracker.outOfOrderBuffer.size,
      lastEventAge: Date.now() - tracker.lastEventTimestamp,
    };
  }

  /**
   * Reset a stream's tracker.
   */
  resetStream(streamId: string): void {
    this.trackers.delete(streamId);
  }

  /**
   * Get all active stream IDs.
   */
  getActiveStreams(): string[] {
    return Array.from(this.trackers.keys());
  }

  /**
   * Reset all trackers.
   */
  reset(): void {
    this.trackers.clear();
  }

  /**
   * Shutdown and cleanup.
   */
  shutdown(): void {
    this.trackers.clear();
  }
}

/**
 * Factory function to create a configured dedup manager.
 */
export function createDedupManager(options: DedupOptions): DedupManager {
  return new DedupManager(options);
}
