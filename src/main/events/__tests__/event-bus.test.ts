/**
 * EventBus Tests — AI MANSION Bloco G
 * Tests for the central event bus distribution system.
 */

import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventBus, createEventBus } from '../event-bus';
import type { TypedAgentEvent } from '@shared/types';

// Helper to create a test event
function createTestEvent(overrides: Partial<TypedAgentEvent> = {}): TypedAgentEvent {
  return {
    type: 'status_change',
    payload: { status: 'idle' as const, previous: 'offline' as const },
    source: 'test-adapter',
    timestamp: Date.now(),
    correlationId: 'test-correlation',
    ...overrides,
  } as TypedAgentEvent;
}

describe('EventBus', () => {
  let bus: EventBus;

  beforeEach(() => {
    bus = new EventBus({ maxListeners: 100, maxEventHistory: 1000 });
  });

  afterEach(() => {
    bus.shutdown();
  });

  test('should subscribe and receive events', () => {
    const received: TypedAgentEvent[] = [];
    const subId = bus.subscribe(event => received.push(event), { type: 'status_change' });

    bus.emitEvent(createTestEvent({ type: 'status_change' }));
    bus.emitEvent(createTestEvent({ type: 'message_delta' }));

    expect(received.length).toBe(1);
    expect(received[0].type).toBe('status_change');
    bus.unsubscribe(subId);
  });

  test('should support once subscription', () => {
    const received: TypedAgentEvent[] = [];
    const subId = bus.once(event => received.push(event), { type: 'status_change' });

    bus.emitEvent(createTestEvent({ type: 'status_change' }));
    bus.emitEvent(createTestEvent({ type: 'status_change' }));

    expect(received.length).toBe(1);
    // Subscription should be auto-removed
    bus.emitEvent(createTestEvent({ type: 'status_change' }));
    expect(received.length).toBe(1);
  });

  test('should unsubscribe correctly', () => {
    const received: TypedAgentEvent[] = [];
    const subId = bus.subscribe(event => received.push(event));

    bus.emitEvent(createTestEvent());
    expect(received.length).toBe(1);

    bus.unsubscribe(subId);
    bus.emitEvent(createTestEvent());
    expect(received.length).toBe(1);
  });

  test('should filter events by type', () => {
    const received: TypedAgentEvent[] = [];
    bus.subscribe(event => received.push(event), { type: 'tool_start' });

    bus.emitEvent(createTestEvent({ type: 'tool_start' }));
    bus.emitEvent(createTestEvent({ type: 'message_delta' }));
    bus.emitEvent(createTestEvent({ type: 'tool_start' }));

    expect(received.length).toBe(2);
    expect(received.every(e => e.type === 'tool_start')).toBe(true);
  });

  test('should filter events by source', () => {
    const received: TypedAgentEvent[] = [];
    bus.subscribe(event => received.push(event), { source: 'adapter-a' });

    bus.emitEvent(createTestEvent({ source: 'adapter-a' }));
    bus.emitEvent(createTestEvent({ source: 'adapter-b' }));
    bus.emitEvent(createTestEvent({ source: 'adapter-a' }));

    expect(received.length).toBe(2);
    expect(received.every(e => e.source === 'adapter-a')).toBe(true);
  });

  test('should filter events by sessionId', () => {
    const received: TypedAgentEvent[] = [];
    bus.subscribe(event => received.push(event), { sessionId: 'session-1' });

    bus.emitEvent(createTestEvent({ sessionId: 'session-1' }));
    bus.emitEvent(createTestEvent({ sessionId: 'session-2' }));
    bus.emitEvent(createTestEvent({ sessionId: 'session-1' }));

    expect(received.length).toBe(2);
    expect(received.every(e => e.sessionId === 'session-1')).toBe(true);
  });

  test('should handle errors in individual listeners without affecting others', () => {
    const received1: TypedAgentEvent[] = [];
    const received2: TypedAgentEvent[] = [];
    const errorListener: (event: TypedAgentEvent) => void = () => {
      throw new Error('Listener error');
    };

    bus.subscribe(event => received1.push(event));
    bus.subscribe(errorListener);
    bus.subscribe(event => received2.push(event));

    bus.emitEvent(createTestEvent());

    expect(received1.length).toBe(1);
    expect(received2.length).toBe(1);
    expect(bus.getStats().errors).toBeGreaterThan(0);
  });

  test('should track statistics', () => {
    const subId = bus.subscribe(() => {}, { type: 'status_change' });

    bus.emitEvent(createTestEvent({ type: 'status_change' }));
    bus.emitEvent(createTestEvent({ type: 'status_change' }));
    bus.emitEvent(createTestEvent({ type: 'tool_start' }));

    const stats = bus.getStats();
    expect(stats.totalEvents).toBe(3);
    expect(stats.eventsByType['status_change']).toBe(2);
    expect(stats.eventsByType['tool_start']).toBe(1);
    expect(stats.activeListeners).toBe(1);

    bus.unsubscribe(subId);
  });

  test('should support concurrency without losing events', () => {
    const received: TypedAgentEvent[] = [];
    const subId = bus.subscribe(() => {
      // Simulate async processing
      return new Promise(resolve => setTimeout(resolve, 50)).then(() => {
        received.push(createTestEvent());
      });
    });

    // Emit multiple events rapidly
    for (let i = 0; i < 10; i++) {
      bus.emitEvent(createTestEvent());
    }

    // Wait for all async listeners to complete
    return new Promise<void>(resolve => setTimeout(resolve, 200)).then(() => {
      expect(received.length).toBe(10);
      bus.unsubscribe(subId);
    });
  });

  test('should get event history', () => {
    bus.emitEvent(createTestEvent({ type: 'status_change' }));
    bus.emitEvent(createTestEvent({ type: 'message_delta' }));
    bus.emitEvent(createTestEvent({ type: 'tool_start' }));

    const history = bus.getHistory();
    expect(history.length).toBe(3);
    expect(history[0].event.type).toBe('status_change');
    expect(history[2].event.type).toBe('tool_start');
  });

  test('should query events by filter', () => {
    bus.emitEvent(createTestEvent({ type: 'status_change', sessionId: 's1' }));
    bus.emitEvent(createTestEvent({ type: 'message_delta', sessionId: 's1' }));
    bus.emitEvent(createTestEvent({ type: 'tool_start', sessionId: 's2' }));

    const statusChanges = bus.getEvents({ type: 'status_change' });
    expect(statusChanges.length).toBe(1);

    const session1Events = bus.getEvents({ sessionId: 's1' });
    expect(session1Events.length).toBe(2);

    const session2Events = bus.getEvents({ sessionId: 's2' });
    expect(session2Events.length).toBe(1);
  });

  test('should clear history', () => {
    bus.emitEvent(createTestEvent());
    expect(bus.getHistory().length).toBe(1);

    bus.clearHistory();
    expect(bus.getHistory().length).toBe(0);
  });

  test('should report health', () => {
    bus.subscribe(() => {}, { type: 'status_change' });
    bus.emitEvent(createTestEvent({ type: 'status_change' }));

    const health = bus.getHealth();
    expect(health.listeners).toBe(1);
    expect(health.lastEventTimestamp).toBeGreaterThan(0);
    expect(health.healthy).toBe(true);
  });

  test('should factory create bus', () => {
    const factoryBus = createEventBus({ maxListeners: 50 });
    expect(factoryBus.getStats().activeListeners).toBe(0);
    factoryBus.shutdown();
  });
});
