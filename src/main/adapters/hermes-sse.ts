/**
 * Hermes SSE Stream Reader — AI MANSION
 * Authenticated fetch + ReadableStream SSE parser with chunk reassembly,
 * sequence deduplication, and Last-Event-ID reconnection.
 */

import { sleep } from '@shared/utils';

export interface SSEFrame {
  id?: string;
  event?: string;
  data: string;
  retry?: number;
}

export interface HermesSSEEnvelope {
  event: string;
  run_id: string;
  timestamp: number;
  seq?: number;
  [key: string]: unknown;
}

export type FetchLike = typeof fetch;

export interface HermesSSEStreamOptions {
  url: string;
  apiKey?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  fetchFn?: FetchLike;
  maxReconnects?: number;
  reconnectDelayMs?: number;
  onMalformedFrame?: (rawData: string, error: unknown) => void;
}

const TERMINAL_RUN_EVENTS = new Set([
  'run.completed',
  'run.failed',
  'run.cancelled',
  'run.interrupted',
]);

export class HermesHttpError extends Error {
  readonly status: number;
  readonly bodyText: string;

  constructor(status: number, message: string, bodyText = '') {
    super(message);
    this.name = 'HermesHttpError';
    this.status = status;
    this.bodyText = bodyText;
  }
}

/** Parse a raw SSE byte stream into discrete SSE frames, handling fragmented chunks. */
export async function* parseSSEStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<SSEFrame> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');

  let buffer = '';
  let eventName: string | undefined;
  let eventId: string | undefined;
  let retryMs: number | undefined;
  let dataLines: string[] = [];

  const flushFrame = (): SSEFrame | null => {
    if (dataLines.length === 0 && eventName === undefined && eventId === undefined) {
      return null;
    }
    const frame: SSEFrame = {
      data: dataLines.join('\n'),
      ...(eventName !== undefined ? { event: eventName } : {}),
      ...(eventId !== undefined ? { id: eventId } : {}),
      ...(retryMs !== undefined ? { retry: retryMs } : {}),
    };
    eventName = undefined;
    eventId = undefined;
    retryMs = undefined;
    dataLines = [];
    return frame;
  };

  const processLine = (rawLine: string): SSEFrame | null => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      return flushFrame();
    }
    if (line.startsWith(':')) {
      return null;
    }

    const colonIdx = line.indexOf(':');
    const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
    let value = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
    if (value.startsWith(' ')) {
      value = value.slice(1);
    }

    switch (field) {
      case 'event':
        eventName = value;
        break;
      case 'data':
        dataLines.push(value);
        break;
      case 'id':
        if (!value.includes('\0')) {
          eventId = value;
        }
        break;
      case 'retry': {
        const parsed = Number.parseInt(value, 10);
        if (!Number.isNaN(parsed) && parsed >= 0) {
          retryMs = parsed;
        }
        break;
      }
      default:
        break;
    }

    return null;
  };

  try {
    let doneReading = false;
    while (!doneReading) {
      if (signal?.aborted) {
        break;
      }

      const { done, value } = await reader.read();
      if (done) {
        doneReading = true;
        buffer += decoder.decode();
      } else {
        buffer += decoder.decode(value, { stream: true });
      }

      let newlineIdx = buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        const frame = processLine(line);
        if (frame) {
          yield frame;
        }
        newlineIdx = buffer.indexOf('\n');
      }
    }

    if (buffer.length > 0 && !signal?.aborted) {
      const trailingFrame = processLine(buffer);
      if (trailingFrame) {
        yield trailingFrame;
      }
    }

    if (!signal?.aborted) {
      const finalFrame = flushFrame();
      if (finalFrame) {
        yield finalFrame;
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancel errors on already-closed streams
    }
    reader.releaseLock();
  }
}

/**
 * Connect to Hermes `/v1/runs/{run_id}/events` via authenticated `fetch`,
 * yielding parsed JSON envelopes with Last-Event-ID reconnection & seq deduplication.
 */
export async function* streamHermesSSE(
  options: HermesSSEStreamOptions
): AsyncGenerator<HermesSSEEnvelope> {
  const fetchFn = options.fetchFn ?? fetch;
  const maxReconnects = options.maxReconnects ?? 3;
  const baseDelayMs = options.reconnectDelayMs ?? 250;

  let lastEventId: string | undefined;
  let lastSeq = -1;
  let reconnectAttempt = 0;
  let sawTerminal = false;

  while (!(options.signal?.aborted ?? false)) {
    const requestHeaders: Record<string, string> = {
      Accept: 'text/event-stream',
      ...options.headers,
    };

    if (options.apiKey) {
      requestHeaders.Authorization = `Bearer ${options.apiKey}`;
    }
    if (lastEventId !== undefined) {
      requestHeaders['Last-Event-ID'] = lastEventId;
    }

    const requestUrl = buildReconnectUrl(options.url, lastSeq);
    const response = await fetchFn(requestUrl, {
      method: 'GET',
      headers: requestHeaders,
      signal: options.signal,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new HermesHttpError(
        response.status,
        `Hermes SSE request failed with HTTP ${response.status}`,
        text
      );
    }

    if (!response.body) {
      throw new HermesHttpError(500, 'Hermes SSE response had no readable body');
    }

    try {
      for await (const frame of parseSSEStream(response.body, options.signal)) {
        if (frame.id !== undefined) {
          lastEventId = frame.id;
        }
        if (!frame.data) {
          continue;
        }

        let rawParsed: unknown;
        try {
          rawParsed = JSON.parse(frame.data);
        } catch (err) {
          options.onMalformedFrame?.(frame.data, err);
          continue;
        }

        if (
          rawParsed === null ||
          typeof rawParsed !== 'object' ||
          typeof (rawParsed as { event?: unknown }).event !== 'string'
        ) {
          continue;
        }
        const parsed = rawParsed as HermesSSEEnvelope;

        if (typeof parsed.seq === 'number') {
          if (parsed.seq <= lastSeq) {
            continue;
          }
          lastSeq = parsed.seq;
          if (lastEventId === undefined) {
            lastEventId = String(parsed.seq);
          }
        }

        reconnectAttempt = 0;
        yield parsed;

        if (TERMINAL_RUN_EVENTS.has(parsed.event)) {
          sawTerminal = true;
          break;
        }
      }
    } catch (err) {
      if (options.signal?.aborted) {
        break;
      }
      if (reconnectAttempt >= maxReconnects) {
        throw err;
      }
    }

    if (sawTerminal || options.signal?.aborted) {
      break;
    }

    reconnectAttempt++;
    if (reconnectAttempt > maxReconnects) {
      break;
    }
    await sleep(baseDelayMs * reconnectAttempt);
  }
}

function buildReconnectUrl(rawUrl: string, lastSeq: number): string {
  if (lastSeq < 0) {
    return rawUrl;
  }
  const separator = rawUrl.includes('?') ? '&' : '?';
  return `${rawUrl}${separator}last_seq=${lastSeq}`;
}
