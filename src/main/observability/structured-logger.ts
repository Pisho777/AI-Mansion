/**
 * Structured JSONL Logger — AI MANSION
 * Emits sanitized JSON Lines logs with automatic traceId/spanId correlation.
 */

import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { sanitizeForLogging } from '@shared/utils';
import { TraceContext } from './trace-context';

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  traceId: string;
  spanId: string;
  component: string;
  action: string;
  agentId?: string;
  sessionId?: string;
  payload?: unknown;
  userId?: string;
}

export interface LogRecordInput {
  action: string;
  component?: string;
  agentId?: string;
  sessionId?: string;
  payload?: unknown;
  traceId?: string;
  spanId?: string;
  userId?: string;
}

export type LogSink = (line: string, entry: StructuredLogEntry) => void;

export interface StructuredLoggerOptions {
  component: string;
  minLevel?: LogLevel;
  logFilePath?: string;
  sink?: LogSink;
  userId?: string;
}

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
};

export class StructuredLogger {
  private readonly component: string;
  private readonly minLevel: LogLevel;
  private readonly logFilePath?: string;
  private readonly sink?: LogSink;
  private readonly userId?: string;
  private dirEnsured = false;

  constructor(options: StructuredLoggerOptions) {
    this.component = options.component;
    this.minLevel = options.minLevel ?? 'INFO';
    this.logFilePath = options.logFilePath;
    this.sink = options.sink;
    this.userId = options.userId;
  }

  child(component: string): StructuredLogger {
    return new StructuredLogger({
      component,
      minLevel: this.minLevel,
      logFilePath: this.logFilePath,
      sink: this.sink,
      userId: this.userId,
    });
  }

  debug(input: LogRecordInput): void {
    this.log('DEBUG', input);
  }

  info(input: LogRecordInput): void {
    this.log('INFO', input);
  }

  warn(input: LogRecordInput): void {
    this.log('WARN', input);
  }

  error(input: LogRecordInput): void {
    this.log('ERROR', input);
  }

  log(level: LogLevel, input: LogRecordInput): void {
    if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[this.minLevel]) {
      return;
    }

    const activeTrace = TraceContext.current();
    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      level,
      traceId: input.traceId ?? activeTrace?.traceId ?? TraceContext.generateTraceId(),
      spanId: input.spanId ?? activeTrace?.spanId ?? TraceContext.generateSpanId(),
      component: input.component ?? this.component,
      action: input.action,
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(input.payload !== undefined ? { payload: sanitizeForLogging(input.payload) } : {}),
      ...((input.userId ?? this.userId) ? { userId: input.userId ?? this.userId } : {}),
    };

    const line = JSON.stringify(entry);

    if (this.sink) {
      this.sink(line, entry);
    }

    if (this.logFilePath) {
      void this.writeToFile(this.logFilePath, line);
    }
  }

  private async writeToFile(filePath: string, line: string): Promise<void> {
    try {
      if (!this.dirEnsured) {
        await mkdir(dirname(filePath), { recursive: true });
        this.dirEnsured = true;
      }
      await appendFile(filePath, `${line}\n`, 'utf-8');
    } catch {
      // Never crash the main process on log write failure
    }
  }
}
