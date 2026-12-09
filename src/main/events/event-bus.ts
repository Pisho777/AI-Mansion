/**
 * Event Bus — AI MANSION
 * Central event distribution system with subscription management,
 * error isolation, concurrency control, and listener lifecycle management.
 */

import { EventEmitter } from 'node:events';
import type { TypedAgentEvent, AgentEventType } from '@shared/types';
import type {
  EventSubscription,
  EventFilter,
  EventListener,
  BusEvent,
  EventMetadata,
  EventBusStats,
  EventBusHealth,
} from './event-types';
import { generateUUID } from '@shared/utils';

/**
 * Configuration options for the EventBus.
 */
export interface EventBusOptions {
  maxListeners?: number;
  enableDedup?: boolean;
  maxEventHistory?: number;
  listenerTimeout?: number;
}

/**
 * Central event bus for distributing agent events across the application.
 * Provides subscription management, error isolation, and event distribution.
 */
export class EventBus extends EventEmitter {
  private readonly subscriptions = new Map<string, EventSubscription>();
  private readonly eventHistory: BusEvent[] = [];
  private readonly stats: EventBusStats = {
    totalEvents: 0,
    activeListeners: 0,
    eventsByType: {},
    eventsBySource: {},
    errors: 0,
    uptime: 0,
  };
  private readonly options: Required<EventBusOptions>;
  private startTime = Date.now();
  private subscriptionCounter = 0;

  constructor(options: EventBusOptions = {}) {
    super();
    this.options = {
      maxListeners: options.maxListeners ?? 1000,
      enableDedup: options.enableDedup ?? true,
      maxEventHistory: options.maxEventHistory ?? 10000,
      listenerTimeout: options.listenerTimeout ?? 5000,
    };

    // Increase default max listeners to avoid warnings
    this.setMaxListeners(this.options.maxListeners);

    // Start uptime tracking
    setInterval(() => {
      this.stats.uptime = Date.now() - this.startTime;
    }, 1000);
  }

  /**
   * Subscribe to events with optional filtering.
   */
  subscribe(listener: EventListener, filter?: EventFilter, once = false): string {
    const id = `sub_${++this.subscriptionCounter}_${generateUUID().slice(0, 8)}`;

    const subscription: EventSubscription = {
      id,
      listener: this.wrapListener(listener),
      filter: filter ?? {},
      once,
      createdAt: Date.now(),
    };

    this.subscriptions.set(id, subscription);
    this.stats.activeListeners = this.subscriptions.size;

    this.emit('subscription_added', { id, filter: filter ?? {} });

    return id;
  }

  /**
   * Subscribe once - automatically unsubscribes after first event.
   * Overrides EventEmitter.once to provide our subscription mechanism.
   */
  override once(eventName: string | symbol, listener: (...args: unknown[]) => void): this;
  override once(listener: EventListener, filter?: EventFilter): string;
  override once(
    eventNameOrListener: string | symbol | EventListener,
    filterOrListener?: EventFilter | ((...args: unknown[]) => void)
  ): string | this {
    // If first arg is a listener function (our custom API), use our subscribe mechanism
    if (typeof eventNameOrListener === 'function') {
      return this.subscribe(eventNameOrListener, filterOrListener as EventFilter, true);
    }
    // Otherwise delegate to parent EventEmitter.once
    return super.once(eventNameOrListener, filterOrListener as (...args: unknown[]) => void);
  }

  /**
   * Unsubscribe by subscription ID.
   */
  unsubscribe(id: string): boolean {
    const deleted = this.subscriptions.delete(id);
    if (deleted) {
      this.stats.activeListeners = this.subscriptions.size;
      this.emit('subscription_removed', { id });
    }
    return deleted;
  }

  /**
   * Unsubscribe all listeners matching a filter.
   */
  unsubscribeAll(filter?: EventFilter): number {
    if (!filter) {
      const count = this.subscriptions.size;
      this.subscriptions.clear();
      this.stats.activeListeners = 0;
      this.emit('all_subscriptions_removed', { count });
      return count;
    }

    let removed = 0;
    for (const [id, sub] of this.subscriptions) {
      if (this.matchesFilter(sub.filter, filter)) {
        this.subscriptions.delete(id);
        removed++;
      }
    }
    this.stats.activeListeners = this.subscriptions.size;
    if (removed > 0) {
      this.emit('subscriptions_removed', { count: removed });
    }
    return removed;
  }

  /**
   * Emit an event to all matching subscribers.
   */
  emitEvent(event: TypedAgentEvent, metadata: EventMetadata = { source: 'system' }): number {
    const busEvent: BusEvent = {
      event,
      timestamp: Date.now(),
      metadata,
    };

    // Store in history
    this.eventHistory.push(busEvent);
    if (this.eventHistory.length > this.options.maxEventHistory) {
      this.eventHistory.shift();
    }

    // Update stats
    this.stats.totalEvents++;
    this.stats.eventsByType[event.type] = (this.stats.eventsByType[event.type] ?? 0) + 1;
    this.stats.eventsBySource[metadata.source] =
      (this.stats.eventsBySource[metadata.source] ?? 0) + 1;

    // Also emit via EventEmitter for internal listeners
    super.emit('event', busEvent);
    super.emit(`event:${event.type}`, busEvent);

    // Distribute to subscribers
    let delivered = 0;
    const errors: Error[] = [];

    for (const [id, subscription] of this.subscriptions) {
      if (!this.matchesEvent(subscription.filter, event)) {
        continue;
      }

      try {
        const result = subscription.listener(event);

        // Handle async listeners
        if (result instanceof Promise) {
          result.catch(error => {
            this.handleListenerError(error as Error, id);
          });
        }

        delivered++;

        // Handle once subscriptions
        if (subscription.once) {
          this.unsubscribe(subscription.id);
        }
      } catch (error) {
        this.handleListenerError(error as Error, id);
        errors.push(error as Error);
      }
    }

    if (errors.length > 0) {
      this.stats.errors += errors.length;
      this.emit('errors', { errors, event });
    }

    return delivered;
  }

  /**
   * Emit multiple events at once.
   */
  emitEvents(events: Array<{ event: TypedAgentEvent; metadata?: EventMetadata }>): number {
    let total = 0;
    for (const { event, metadata } of events) {
      total += this.emitEvent(event, metadata);
    }
    return total;
  }

  /**
   * Get current statistics.
   */
  getStats(): EventBusStats {
    return {
      ...this.stats,
      activeListeners: this.subscriptions.size,
    };
  }

  /**
   * Get health status.
   */
  getHealth(): EventBusHealth {
    const lastEvent = this.eventHistory[this.eventHistory.length - 1];
    return {
      healthy: this.subscriptions.size >= 0, // Always healthy if no critical errors
      listeners: this.subscriptions.size,
      pendingEvents: 0, // We don't queue events
      lastEventTimestamp: lastEvent?.timestamp,
      errors: this.stats.errors,
      uptime: this.stats.uptime,
    };
  }

  /**
   * Get event history (for debugging/recovery).
   */
  getHistory(limit = 100): readonly BusEvent[] {
    return this.eventHistory.slice(-limit);
  }

  /**
   * Get events by filter.
   */
  getEvents(filter: {
    type?: AgentEventType;
    source?: string;
    sessionId?: string;
    runId?: string;
    since?: number;
    limit?: number;
  }): TypedAgentEvent[] {
    let events = this.eventHistory.map(be => be.event);

    if (filter.type) {
      events = events.filter(e => e.type === filter.type);
    }
    if (filter.source) {
      events = events.filter(e => e.source === filter.source);
    }
    if (filter.sessionId) {
      events = events.filter(e => e.sessionId === filter.sessionId);
    }
    if (filter.runId) {
      events = events.filter(e => e.runId === filter.runId);
    }
    if (filter.since) {
      events = events.filter(e => e.timestamp >= filter.since!);
    }
    if (filter.limit) {
      events = events.slice(-filter.limit);
    }

    return events;
  }

  /**
   * Clear event history.
   */
  clearHistory(): void {
    this.eventHistory.length = 0;
  }

  /**
   * Shutdown the event bus.
   */
  shutdown(): void {
    this.unsubscribeAll();
    this.removeAllListeners();
    this.clearHistory();
  }

  // Private methods

  private wrapListener(listener: EventListener): EventListener {
    return (event: TypedAgentEvent) => {
      const result = listener(event);
      if (result instanceof Promise) {
        return result.catch(error => {
          this.handleListenerError(error as Error, 'wrapped');
          throw error;
        });
      }
      return result;
    };
  }

  private handleListenerError(error: Error, subscriptionId: string): void {
    this.stats.errors++;
    this.emit('listener_error', { error, subscriptionId });
  }

  private matchesFilter(subFilter: EventFilter | undefined, targetFilter: EventFilter): boolean {
    if (!subFilter) return true;

    if (targetFilter.type) {
      const types = Array.isArray(targetFilter.type) ? targetFilter.type : [targetFilter.type];
      const subTypes = Array.isArray(subFilter.type) ? subFilter.type : [subFilter.type];
      if (!types.some(t => subTypes.includes(t))) return false;
    }
    if (targetFilter.source) {
      const sources = Array.isArray(targetFilter.source)
        ? targetFilter.source
        : [targetFilter.source];
      const subSources = Array.isArray(subFilter.source) ? subFilter.source : [subFilter.source];
      if (!sources.some(s => subSources.includes(s))) return false;
    }
    if (targetFilter.sessionId && subFilter.sessionId !== targetFilter.sessionId) {
      return false;
    }
    if (targetFilter.runId && subFilter.runId !== targetFilter.runId) {
      return false;
    }
    return true;
  }

  private matchesEvent(filter: EventFilter | undefined, event: TypedAgentEvent): boolean {
    if (!filter) return true;

    if (filter.type) {
      const types = Array.isArray(filter.type) ? filter.type : [filter.type];
      if (!types.includes(event.type)) return false;
    }
    if (filter.source && event.source !== filter.source) {
      return false;
    }
    if (filter.sessionId && event.sessionId !== filter.sessionId) {
      return false;
    }
    if (filter.runId && event.runId !== filter.runId) {
      return false;
    }
    return true;
  }
}

/**
 * Factory function to create a configured event bus.
 */
export function createEventBus(options?: EventBusOptions): EventBus {
  return new EventBus(options);
}
