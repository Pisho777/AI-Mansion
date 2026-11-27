/**
 * Trace Context Utilities — AI MANSION
 * Pure helpers for distributed traceId/spanId generation and header propagation.
 */

import { generateShortId, generateUUID } from './index';

export const TRACE_ID_HEADER = 'x-trace-id';
export const SPAN_ID_HEADER = 'x-span-id';
export const CORRELATION_ID_HEADER = 'x-correlation-id';

export interface TraceContextData {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  correlationId?: string;
}

/** Generate a new UUID v4 trace ID */
export function generateTraceId(): string {
  return generateUUID();
}

/** Generate a short 8-char span ID */
export function generateSpanId(): string {
  return generateShortId();
}

/** Create a new root or child trace context */
export function createTraceContext(parent?: Partial<TraceContextData>): TraceContextData {
  const traceId = parent?.traceId ?? generateTraceId();
  const spanId = generateSpanId();
  return {
    traceId,
    spanId,
    parentSpanId: parent?.spanId,
    correlationId: parent?.correlationId ?? traceId,
  };
}

/** Inject trace context into a headers/metadata dictionary */
export function injectHeaders(
  headers: Record<string, string>,
  context: TraceContextData
): Record<string, string> {
  return {
    ...headers,
    [TRACE_ID_HEADER]: context.traceId,
    [SPAN_ID_HEADER]: context.spanId,
    ...(context.correlationId ? { [CORRELATION_ID_HEADER]: context.correlationId } : {}),
  };
}

/** Extract trace context from a headers/metadata dictionary (case-insensitive) */
export function extractHeaders(
  headers: Record<string, string | string[] | undefined>
): TraceContextData | null {
  const normalized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    const first = Array.isArray(value) ? value[0] : value;
    normalized[key.toLowerCase()] = first;
  }

  const traceId = normalized[TRACE_ID_HEADER];
  if (!traceId) {
    return null;
  }

  return {
    traceId,
    spanId: normalized[SPAN_ID_HEADER] ?? generateSpanId(),
    correlationId: normalized[CORRELATION_ID_HEADER] ?? traceId,
  };
}
