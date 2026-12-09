/**
 * Event Bus Types — AI MANSION
 * Core types for the central event bus system.
 */

import type { TypedAgentEvent, AdapterId } from '@shared/types';

/**
 * Represents an event subscription in the bus.
 */
export interface EventSubscription {
  id: string;
  listener: EventListener;
  filter?: EventFilter;
  once: boolean;
  createdAt: number;
}

/**
 * Filter for event subscriptions.
 */
export interface EventFilter {
  type?: string | string[];
  source?: AdapterId | AdapterId[];
  sessionId?: string;
  runId?: string;
}

/**
 * Event listener function type.
 */
export type EventListener = (event: TypedAgentEvent) => unknown;

/**
 * Internal event structure for the bus.
 */
export interface BusEvent {
  event: TypedAgentEvent;
  timestamp: number;
  metadata: EventMetadata;
}

/**
 * Metadata for bus events.
 */
export interface EventMetadata {
  source: 'adapter' | 'orchestrator' | 'registry' | 'approval' | 'system';
  traceId?: string;
  correlationId?: string;
}

/**
 * Event bus statistics.
 */
export interface EventBusStats {
  totalEvents: number;
  activeListeners: number;
  eventsByType: Record<string, number>;
  eventsBySource: Record<string, number>;
  errors: number;
  uptime: number;
}

/**
 * Health check result for the event bus.
 */
export interface EventBusHealth {
  healthy: boolean;
  listeners: number;
  pendingEvents: number;
  lastEventTimestamp?: number;
  errors: number;
  uptime: number;
}
