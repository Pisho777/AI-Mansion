import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TraceContext } from '../trace-context';
import { StructuredLogger, type StructuredLogEntry } from '../structured-logger';

describe('Observability: TraceContext & StructuredLogger', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'ai-mansion-obs-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('propagates traceId across async boundaries and nested spans', async () => {
    const outerTraceId = TraceContext.generateTraceId();

    await TraceContext.runWith({ traceId: outerTraceId }, async () => {
      const firstSpan = TraceContext.current();
      expect(firstSpan?.traceId).toBe(outerTraceId);

      await Promise.resolve();
      expect(TraceContext.current()?.traceId).toBe(outerTraceId);

      TraceContext.runWith({}, () => {
        const childSpan = TraceContext.current();
        expect(childSpan?.traceId).toBe(outerTraceId);
        expect(childSpan?.spanId).not.toBe(firstSpan?.spanId);
      });
    });

    expect(TraceContext.current()).toBeUndefined();
  });

  it('injects and extracts trace headers case-insensitively', () => {
    const ctx = {
      traceId: '11111111-1111-4111-8111-111111111111',
      spanId: 'abcd1234',
      correlationId: 'corr-1',
    };
    const headers = TraceContext.injectHeaders({ 'Content-Type': 'application/json' }, ctx);
    expect(headers['x-trace-id']).toBe(ctx.traceId);
    expect(headers['x-span-id']).toBe(ctx.spanId);

    const extracted = TraceContext.extractHeaders({
      'X-Trace-Id': ctx.traceId,
      'X-Span-Id': ctx.spanId,
    });
    expect(extracted?.traceId).toBe(ctx.traceId);
    expect(extracted?.spanId).toBe(ctx.spanId);
  });

  it('logs structured JSONL with trace correlation and sanitizes secrets', async () => {
    const entries: StructuredLogEntry[] = [];
    const logPath = join(tempDir, 'logs', 'test.jsonl');
    const logger = new StructuredLogger({
      component: 'test-component',
      minLevel: 'INFO',
      logFilePath: logPath,
      sink: (_line, entry) => entries.push(entry),
    });

    const traceId = TraceContext.generateTraceId();
    TraceContext.runWith({ traceId }, () => {
      logger.debug({ action: 'should_be_filtered' });
      logger.info({
        action: 'agent_connect',
        agentId: 'hermes',
        sessionId: 'sess-1',
        payload: {
          baseURL: 'http://localhost:8080',
          apiKey: 'super-secret-key',
          nested: { token: 'bearer-123', password: 'pw' },
        },
      });
    });

    expect(entries).toHaveLength(1);
    const entry = entries[0]!;
    expect(entry.traceId).toBe(traceId);
    expect(entry.component).toBe('test-component');
    expect(entry.action).toBe('agent_connect');
    expect(entry.payload).toEqual({
      baseURL: 'http://localhost:8080',
      apiKey: '[REDACTED]',
      nested: { token: '[REDACTED]', password: '[REDACTED]' },
    });

    // Allow async file append to flush
    await new Promise(resolve => setTimeout(resolve, 50));
    const fileContent = readFileSync(logPath, 'utf-8').trim();
    const parsed = JSON.parse(fileContent) as StructuredLogEntry;
    expect(parsed.traceId).toBe(traceId);
    expect(fileContent).not.toContain('super-secret-key');
    expect(fileContent).not.toContain('bearer-123');
  });
});
