/**
 * Main Process Trace Context — AI MANSION
 * AsyncLocalStorage-backed distributed trace propagation for Main & Adapter IPC.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import {
  createTraceContext,
  extractHeaders as sharedExtractHeaders,
  generateSpanId,
  generateTraceId,
  injectHeaders as sharedInjectHeaders,
  type TraceContextData,
} from '@shared/utils';

const storage = new AsyncLocalStorage<TraceContextData>();

export class TraceContext {
  static generateTraceId(): string {
    return generateTraceId();
  }

  static generateSpanId(): string {
    return generateSpanId();
  }

  static current(): TraceContextData | undefined {
    return storage.getStore();
  }

  static getOrCreate(): TraceContextData {
    return storage.getStore() ?? createTraceContext();
  }

  static runWith<T>(context: Partial<TraceContextData>, fn: () => T): T {
    const parent = storage.getStore();
    const resolved = createTraceContext({
      traceId: context.traceId ?? parent?.traceId,
      spanId: context.spanId,
      correlationId: context.correlationId ?? parent?.correlationId,
    });
    return storage.run(resolved, fn);
  }

  static injectHeaders(
    headers: Record<string, string> = {},
    context?: TraceContextData
  ): Record<string, string> {
    const active = context ?? this.getOrCreate();
    return sharedInjectHeaders(headers, active);
  }

  static extractHeaders(
    headers: Record<string, string | string[] | undefined>
  ): TraceContextData | null {
    return sharedExtractHeaders(headers);
  }
}
