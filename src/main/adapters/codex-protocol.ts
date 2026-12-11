/**
 * Codex App Server Protocol & Stdio JSON-RPC Transport — AI MANSION (ADR-006)
 * Versioned isolated protocol types + bidirectional JSONL transport over stdio.
 * Compatible with codex-cli 0.162.0-alpha.17.2 (`codex app-server --listen stdio://`).
 */

import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface, type Interface as ReadlineInterface } from 'node:readline';
import { AdapterError } from '@shared/utils';

export const CODEX_PROTOCOL_VERSION = '0.162.0-alpha.17.2';

// ============================================================================
// Isolated Wire Protocol Types (decoupled from @shared/types per ADR-006 §12)
// ============================================================================

export type CodexRequestId = string | number;

export interface CodexRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface CodexInitializeResult {
  userAgent: string;
  codexHome?: string;
  platformFamily?: string;
  platformOs?: string;
}

export interface CodexThread {
  id: string;
  sessionId: string;
  modelProvider?: string;
  model?: string | null;
}

export interface CodexThreadStartResult {
  thread: CodexThread;
  model: string;
  modelProvider: string;
}

export interface CodexTurnError {
  message: string;
  codexErrorInfo?: unknown;
  additionalDetails?: string | null;
}

export type CodexTurnStatus = 'completed' | 'interrupted' | 'failed' | 'inProgress';

export interface CodexThreadItem {
  type: string;
  id: string;
  text?: string;
  command?: string;
  tool?: string;
  server?: string;
  aggregatedOutput?: string | null;
  exitCode?: number | null;
  durationMs?: number | null;
  status?: string;
  error?: { message?: string } | null;
  changes?: Array<{ path?: string }>;
}

export interface CodexTurn {
  id: string;
  items?: CodexThreadItem[];
  status: CodexTurnStatus;
  error?: CodexTurnError | null;
  durationMs?: number | null;
}

export interface CodexTurnStartResult {
  turn: CodexTurn;
}

export interface CodexModelInfo {
  id: string;
  model?: string;
  displayName?: string;
  description?: string;
  isDefault?: boolean;
}

export interface CodexModelListResult {
  data: CodexModelInfo[];
  nextCursor?: string | null;
}

export interface CodexTokenUsageBreakdown {
  totalTokens: number;
  inputTokens: number;
  cachedInputTokens?: number;
  cacheWriteInputTokens?: number;
  outputTokens: number;
  reasoningOutputTokens?: number;
}

export interface CodexTokenUsageNotification {
  threadId: string;
  turnId: string;
  tokenUsage: {
    total: CodexTokenUsageBreakdown;
    last: CodexTokenUsageBreakdown;
  };
}

export type CodexCommandApprovalDecision = 'accept' | 'acceptForSession' | 'decline' | 'cancel';
export type CodexFileApprovalDecision = 'accept' | 'acceptForSession' | 'decline' | 'cancel';

export interface CodexServerNotification {
  method: string;
  params?: Record<string, unknown>;
}

export interface CodexServerRequest {
  id: CodexRequestId;
  method: string;
  params?: Record<string, unknown>;
}

export interface CodexProcessStreams {
  pid?: number;
  stdin: NodeJS.WritableStream;
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream;
  kill(signal?: NodeJS.Signals | number): boolean;
  on(event: 'spawn', listener: () => void): this;
  on(event: 'error', listener: (err: Error) => void): this;
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  once(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  removeAllListeners?(event?: string): this;
}

export type CodexProcessSpawner = (
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env: Record<string, string>;
    stdio: ['pipe', 'pipe', 'pipe'];
    shell: false;
  }
) => CodexProcessStreams | ChildProcessWithoutNullStreams;

// ============================================================================
// Executable & Environment Resolution (ADR-006 §11.1)
// ============================================================================

const SHELL_META_PATTERN = /[;&|><`$]/;

export function resolveCodexExecutable(explicitPath?: string): string {
  if (explicitPath && explicitPath.trim().length > 0) {
    const trimmed = explicitPath.trim();
    if (SHELL_META_PATTERN.test(trimmed)) {
      throw new AdapterError(
        'Invalid Codex binary path: shell metacharacters are forbidden',
        'codex',
        'INVALID_BINARY_PATH',
        false
      );
    }
    if (!existsSync(trimmed)) {
      throw new AdapterError(
        `Configured Codex binary not found at "${trimmed}"`,
        'codex',
        'BINARY_NOT_FOUND',
        false
      );
    }
    return trimmed;
  }

  // Probe standard PATH entries
  const pathEnv = process.env.PATH ?? '';
  const pathEntries = pathEnv.split(process.platform === 'win32' ? ';' : ':').filter(Boolean);
  const exeName = process.platform === 'win32' ? 'codex.exe' : 'codex';
  for (const dir of pathEntries) {
    const candidate = join(dir, exeName);
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  // Probe Windows Codex Desktop installation (%LOCALAPPDATA%\OpenAI\Codex\bin\<hash>\codex.exe)
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      const codexBinRoot = join(localAppData, 'OpenAI', 'Codex', 'bin');
      if (existsSync(codexBinRoot)) {
        for (const sub of readdirSync(codexBinRoot)) {
          const candidate = join(codexBinRoot, sub, 'codex.exe');
          if (existsSync(candidate)) {
            return candidate;
          }
        }
      }
    }

    // Probe VS Code OpenAI extension binary
    const userProfile = process.env.USERPROFILE;
    if (userProfile) {
      const vscodeExtRoot = join(userProfile, '.vscode', 'extensions');
      if (existsSync(vscodeExtRoot)) {
        const openaiExts = readdirSync(vscodeExtRoot)
          .filter(name => name.startsWith('openai.chatgpt-'))
          .sort()
          .reverse();
        for (const ext of openaiExts) {
          const candidate = join(vscodeExtRoot, ext, 'bin', 'windows-x86_64', 'codex.exe');
          if (existsSync(candidate)) {
            return candidate;
          }
        }
      }
    }
  }

  throw new AdapterError(
    'Codex CLI executable not found on PATH or standard install locations',
    'codex',
    'BINARY_NOT_FOUND',
    false
  );
}

export function createCodexProcessEnv(codexHome?: string): Record<string, string> {
  const allowedKeys = [
    'PATH',
    'SYSTEMROOT',
    'COMSPEC',
    'TEMP',
    'TMP',
    'USERPROFILE',
    'HOMEDRIVE',
    'HOMEPATH',
    'APPDATA',
    'LOCALAPPDATA',
    'HOME',
  ];

  const env: Record<string, string> = {};
  for (const key of allowedKeys) {
    const val = process.env[key];
    if (val !== undefined) {
      env[key] = val;
    }
  }

  if (codexHome && codexHome.trim().length > 0) {
    env.CODEX_HOME = codexHome.trim();
  } else if (process.env.CODEX_HOME) {
    env.CODEX_HOME = process.env.CODEX_HOME;
  }

  return env;
}

// ============================================================================
// Bidirectional JSON-RPC over JSONL Transport (ADR-006 §5 & §10)
// ============================================================================

interface PendingRpc {
  method: string;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface CodexTransportOptions {
  requestTimeoutMs?: number;
  maxPendingRequests?: number;
  onNotification: (notification: CodexServerNotification) => void;
  onServerRequest: (request: CodexServerRequest) => Promise<void> | void;
  onStderrLine?: (line: string) => void;
  onProtocolError?: (message: string, rawLine?: string) => void;
}

export class CodexJsonRpcTransport {
  private readonly stdin: NodeJS.WritableStream;
  private readonly stdoutReader: ReadlineInterface;
  private readonly stderrReader: ReadlineInterface;
  private readonly requestTimeoutMs: number;
  private readonly maxPendingRequests: number;
  private readonly options: CodexTransportOptions;

  private nextId = 1;
  private readonly pending = new Map<CodexRequestId, PendingRpc>();
  private closed = false;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(
    streams: Pick<CodexProcessStreams, 'stdin' | 'stdout' | 'stderr'>,
    options: CodexTransportOptions
  ) {
    this.stdin = streams.stdin;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000;
    this.maxPendingRequests = options.maxPendingRequests ?? 64;
    this.options = options;

    this.stdoutReader = createInterface({
      input: streams.stdout,
      crlfDelay: Infinity,
    });
    this.stdoutReader.on('line', line => {
      this.handleStdoutLine(line);
    });

    this.stderrReader = createInterface({
      input: streams.stderr,
      crlfDelay: Infinity,
    });
    this.stderrReader.on('line', line => {
      if (line.trim().length > 0) {
        this.options.onStderrLine?.(line);
      }
    });
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  async request<T = unknown>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    if (this.closed) {
      throw new AdapterError('Codex transport is closed', 'codex', 'TRANSPORT_CLOSED', true);
    }
    if (this.pending.size >= this.maxPendingRequests) {
      throw new AdapterError(
        `Codex backpressure limit reached (${this.maxPendingRequests} in-flight requests)`,
        'codex',
        'BACKPRESSURE',
        true
      );
    }

    const id = this.nextId++;
    if (this.pending.has(id)) {
      throw new AdapterError(`Duplicate JSON-RPC request id ${id}`, 'codex', 'DUPLICATE_ID', false);
    }

    const effectiveTimeout = timeoutMs ?? this.requestTimeoutMs;
    const responsePromise = new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new AdapterError(
            `Codex JSON-RPC request "${method}" timed out after ${effectiveTimeout}ms`,
            'codex',
            'RPC_TIMEOUT',
            true
          )
        );
      }, effectiveTimeout);

      this.pending.set(id, {
        method,
        resolve: val => resolve(val as T),
        reject,
        timer,
      });
    });

    const envelope = params === undefined ? { id, method } : { id, method, params };
    try {
      await this.writeLine(envelope);
    } catch (error) {
      const pending = this.pending.get(id);
      if (pending) {
        clearTimeout(pending.timer);
        this.pending.delete(id);
      }
      throw error;
    }

    return responsePromise;
  }

  async notify(method: string, params?: unknown): Promise<void> {
    if (this.closed) {
      throw new AdapterError('Codex transport is closed', 'codex', 'TRANSPORT_CLOSED', true);
    }
    const envelope = params === undefined ? { method } : { method, params };
    await this.writeLine(envelope);
  }

  async respond(id: CodexRequestId, result: unknown): Promise<void> {
    if (this.closed) return;
    await this.writeLine({ id, result });
  }

  async respondError(id: CodexRequestId, error: CodexRpcError): Promise<void> {
    if (this.closed) return;
    await this.writeLine({ id, error });
  }

  close(reason = 'Codex transport closed'): void {
    if (this.closed) return;
    this.closed = true;
    this.stdoutReader.close();
    this.stderrReader.close();

    const err = new AdapterError(reason, 'codex', 'TRANSPORT_CLOSED', true);
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }

  private writeLine(payload: unknown): Promise<void> {
    const serialized = `${JSON.stringify(payload)}\n`;
    const run = async (): Promise<void> => {
      if (this.closed) {
        throw new AdapterError('Codex transport is closed', 'codex', 'TRANSPORT_CLOSED', true);
      }
      await new Promise<void>((resolve, reject) => {
        let writeCompleted = false;
        let drained = false;
        let settled = false;

        const finish = (): void => {
          if (settled || !writeCompleted || !drained) return;
          settled = true;
          this.stdin.removeListener('error', onError);
          resolve();
        };

        const onError = (err: Error): void => {
          if (settled) return;
          settled = true;
          reject(new AdapterError(err.message, 'codex', 'STDIN_WRITE_ERROR', true));
        };

        this.stdin.once('error', onError);
        const canContinue = this.stdin.write(serialized, 'utf8', writeErr => {
          if (writeErr) {
            if (!settled) {
              settled = true;
              this.stdin.removeListener('error', onError);
              reject(new AdapterError(writeErr.message, 'codex', 'STDIN_WRITE_ERROR', true));
            }
            return;
          }
          writeCompleted = true;
          finish();
        });

        if (canContinue) {
          drained = true;
          finish();
        } else {
          this.stdin.once('drain', () => {
            drained = true;
            finish();
          });
        }
      });
    };

    this.writeChain = this.writeChain.then(run, run);
    return this.writeChain;
  }

  private handleStdoutLine(rawLine: string): void {
    const trimmed = rawLine.trim();
    if (!trimmed) return;

    let parsed: Record<string, unknown>;
    try {
      const value = JSON.parse(trimmed) as unknown;
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        this.options.onProtocolError?.('Received non-object JSONL message', trimmed);
        return;
      }
      parsed = value as Record<string, unknown>;
    } catch {
      this.options.onProtocolError?.('Malformed JSONL frame from Codex stdout', trimmed);
      return;
    }

    const hasId =
      Object.prototype.hasOwnProperty.call(parsed, 'id') &&
      (typeof parsed.id === 'string' || typeof parsed.id === 'number');
    const hasMethod = typeof parsed.method === 'string' && parsed.method.length > 0;

    // Strict 3-way message classification per ADR-006 §5.1
    if (hasId && !hasMethod) {
      this.handleResponseMessage(parsed);
      return;
    }

    if (hasId && hasMethod) {
      const request: CodexServerRequest = {
        id: parsed.id as CodexRequestId,
        method: parsed.method as string,
        params:
          parsed.params && typeof parsed.params === 'object'
            ? (parsed.params as Record<string, unknown>)
            : undefined,
      };
      void Promise.resolve(this.options.onServerRequest(request)).catch(err => {
        const msg = err instanceof Error ? err.message : 'Server request handler error';
        this.options.onProtocolError?.(msg, trimmed);
      });
      return;
    }

    if (hasMethod && !hasId) {
      this.options.onNotification({
        method: parsed.method as string,
        params:
          parsed.params && typeof parsed.params === 'object'
            ? (parsed.params as Record<string, unknown>)
            : undefined,
      });
      return;
    }

    this.options.onProtocolError?.('Unclassified JSON-RPC frame (missing method and id)', trimmed);
  }

  private handleResponseMessage(parsed: Record<string, unknown>): void {
    const id = parsed.id as CodexRequestId;
    const pending = this.pending.get(id);
    if (!pending) {
      this.options.onProtocolError?.(`Received response for unknown request id ${String(id)}`);
      return;
    }
    this.pending.delete(id);
    clearTimeout(pending.timer);

    if (parsed.error && typeof parsed.error === 'object') {
      const rpcErr = parsed.error as Partial<CodexRpcError>;
      const codeNum = typeof rpcErr.code === 'number' ? rpcErr.code : -32000;
      const errCode = codeNum === -32001 ? 'SERVER_OVERLOADED' : `RPC_ERROR_${codeNum}`;
      pending.reject(
        new AdapterError(
          typeof rpcErr.message === 'string' ? rpcErr.message : 'Codex JSON-RPC error',
          'codex',
          errCode,
          codeNum === -32001
        )
      );
      return;
    }

    pending.resolve(parsed.result);
  }
}
