/**
 * Google Antigravity ACP Protocol & Stdio JSON-RPC Transport — AI MANSION
 * Isolated wire contract & bidirectional NDJSON transport over stdio (`agy acp`).
 * Validated against Antigravity CLI v1.5.27 (JSON-RPC 2.0 ACP v1).
 */

import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface, type Interface as ReadlineInterface } from 'node:readline';
import type { AdapterModelInfo } from '@shared/types';
import { AdapterError } from '@shared/utils';

export const ANTIGRAVITY_PROTOCOL_VERSION = 1;

export type AntigravityRequestId = string | number;

export interface AntigravityRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface AntigravityInitializeResult {
  protocolVersion: number;
  agentCapabilities?: {
    loadSession?: boolean;
    sessionCapabilities?: Record<string, unknown>;
    _meta?: { antigravity?: { systemPrompt?: { append?: boolean } } };
    [key: string]: unknown;
  };
  agentInfo?: {
    name?: string;
    version?: string;
  };
  authMethods?: Array<{
    id?: string;
    name?: string;
    description?: string;
  }>;
}

export interface AntigravitySessionNewResult {
  sessionId: string;
  models?: {
    availableModels?: Array<{
      modelId: string;
      name?: string;
      description?: string;
    }>;
    currentModelId?: string;
  };
  modes?: {
    currentModeId?: string;
    availableModes?: Array<{ id: string; name?: string }>;
  };
  configOptions?: Array<{
    id: string;
    name?: string;
    currentValue?: unknown;
    options?: Array<{ value?: unknown; name?: string }>;
  }>;
  _meta?: {
    antigravity?: {
      tier?: { id?: string; name?: string };
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
}

export interface AntigravityUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedReadTokens?: number;
  cachedWriteTokens?: number;
  thoughtTokens?: number;
  totalTokens?: number;
}

export interface AntigravityPromptResult {
  stopReason: string;
  usage?: AntigravityUsage;
}

export interface AntigravityServerNotification {
  method: string;
  params?: Record<string, unknown>;
}

export interface AntigravityServerRequest {
  id: AntigravityRequestId;
  method: string;
  params?: Record<string, unknown>;
}

export interface AntigravityProcessStreams {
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

export type AntigravityProcessSpawner = (
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env: Record<string, string>;
    stdio: ['pipe', 'pipe', 'pipe'];
    shell: false;
  }
) => AntigravityProcessStreams | ChildProcessWithoutNullStreams;

export type AntigravityCliRunner = (
  command: string,
  args: string[],
  env: Record<string, string>,
  timeoutMs?: number
) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

const SHELL_META_PATTERN = /[;&|><`$]/;

export function resolveAntigravityExecutable(
  explicitPath?: string,
  adapterId = 'antigravity'
): string {
  if (explicitPath && explicitPath.trim().length > 0) {
    const trimmed = explicitPath.trim();
    if (SHELL_META_PATTERN.test(trimmed)) {
      throw new AdapterError(
        'Invalid Antigravity binary path: shell metacharacters are forbidden',
        adapterId,
        'INVALID_BINARY_PATH',
        false
      );
    }
    if (!existsSync(trimmed)) {
      throw new AdapterError(
        `Configured Antigravity CLI binary not found at "${trimmed}"`,
        adapterId,
        'BINARY_NOT_FOUND',
        false
      );
    }
    return trimmed;
  }

  const exeName = process.platform === 'win32' ? 'agy.exe' : 'agy';
  const pathEnv = process.env.PATH ?? '';
  const pathEntries = pathEnv.split(process.platform === 'win32' ? ';' : ':').filter(Boolean);
  for (const dir of pathEntries) {
    const candidate = join(dir, exeName);
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  const extraDirs: string[] = [];
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) {
      extraDirs.push(join(process.env.LOCALAPPDATA, 'agy', 'bin'));
    }
    if (process.env.USERPROFILE) {
      extraDirs.push(join(process.env.USERPROFILE, '.local', 'bin'));
      extraDirs.push(join(process.env.USERPROFILE, 'AppData', 'Local', 'agy', 'bin'));
    }
  } else {
    const home = process.env.HOME;
    if (home) {
      extraDirs.push(join(home, '.local', 'bin'));
      extraDirs.push(join(home, '.agy', 'bin'));
    }
    extraDirs.push('/usr/local/bin');
  }

  for (const dir of extraDirs) {
    const candidate = join(dir, exeName);
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new AdapterError(
    'Antigravity CLI executable (agy) not found on PATH or standard install locations',
    adapterId,
    'BINARY_NOT_FOUND',
    false
  );
}

export function createAntigravityProcessEnv(): Record<string, string> {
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
    'XDG_CONFIG_HOME',
    'XDG_DATA_HOME',
  ];

  const env: Record<string, string> = {};
  for (const key of allowedKeys) {
    const val = process.env[key];
    if (val !== undefined) {
      env[key] = val;
    }
  }
  return env;
}

export function defaultRunAntigravityCli(
  command: string,
  args: string[],
  env: Record<string, string>,
  timeoutMs = 8000
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        env,
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error) {
          const errObj = error as NodeJS.ErrnoException & { code?: number | string };
          if (typeof errObj.code === 'number') {
            resolve({ stdout, stderr, exitCode: errObj.code });
            return;
          }
          reject(error);
          return;
        }
        resolve({ stdout, stderr, exitCode: 0 });
      }
    );
  });
}

export function defaultSpawnAntigravity(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env: Record<string, string>;
    stdio: ['pipe', 'pipe', 'pipe'];
    shell: false;
  }
): ChildProcessWithoutNullStreams {
  return spawn(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: options.stdio,
    shell: false,
    windowsHide: true,
  });
}

export function parseAgyModelsTextOutput(output: string): AdapterModelInfo[] {
  const models: AdapterModelInfo[] = [];
  const seen = new Set<string>();
  const lines = output.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (
      !trimmed ||
      trimmed.startsWith('Available') ||
      trimmed.startsWith('Model') ||
      trimmed.startsWith('---')
    ) {
      continue;
    }
    const token = /^([a-z0-9._:/-]+)(?:\s+(.+))?$/i.exec(trimmed);
    if (!token) continue;
    const id = token[1]!;
    if (seen.has(id)) continue;
    if (!id.includes('-')) continue;
    seen.add(id);
    models.push({
      id,
      name: token[2] ? `${id} (${token[2].trim()})` : id,
    });
  }
  return models;
}

interface PendingRpc {
  method: string;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface AntigravityTransportOptions {
  adapterId?: string;
  requestTimeoutMs?: number;
  onNotification: (notification: AntigravityServerNotification) => void;
  onServerRequest: (request: AntigravityServerRequest) => Promise<void> | void;
  onStderrLine?: (line: string) => void;
  onProtocolError?: (message: string, rawLine?: string) => void;
}

export class AntigravityJsonRpcTransport {
  private readonly adapterId: string;
  private readonly stdin: NodeJS.WritableStream;
  private readonly stdoutReader: ReadlineInterface;
  private readonly stderrReader: ReadlineInterface;
  private readonly requestTimeoutMs: number;
  private readonly options: AntigravityTransportOptions;

  private nextId = 1;
  private readonly pending = new Map<AntigravityRequestId, PendingRpc>();
  private closed = false;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(
    streams: Pick<AntigravityProcessStreams, 'stdin' | 'stdout' | 'stderr'>,
    options: AntigravityTransportOptions
  ) {
    this.adapterId = options.adapterId ?? 'antigravity';
    this.stdin = streams.stdin;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 120_000;
    this.options = options;

    this.stdoutReader = createInterface({ input: streams.stdout, crlfDelay: Infinity });
    this.stderrReader = createInterface({ input: streams.stderr, crlfDelay: Infinity });

    this.stdoutReader.on('line', line => {
      this.handleStdoutLine(line);
    });
    this.stderrReader.on('line', line => {
      const trimmed = line.trim();
      if (trimmed.length > 0) {
        this.options.onStderrLine?.(trimmed);
      }
    });
  }

  request<T>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    if (this.closed) {
      return Promise.reject(
        new AdapterError(
          `Cannot send "${method}": Antigravity ACP transport is closed`,
          this.adapterId,
          'TRANSPORT_CLOSED',
          true
        )
      );
    }

    const id = this.nextId++;
    const effectiveTimeout = timeoutMs ?? this.requestTimeoutMs;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new AdapterError(
            `Antigravity ACP request "${method}" timed out after ${effectiveTimeout}ms`,
            this.adapterId,
            'TIMEOUT',
            true
          )
        );
      }, effectiveTimeout);

      this.pending.set(id, {
        method,
        resolve: value => resolve(value as T),
        reject,
        timer,
      });

      this.sendRaw({
        jsonrpc: '2.0',
        id,
        method,
        ...(params !== undefined ? { params } : {}),
      }).catch(err => {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      });
    });
  }

  notify(method: string, params?: unknown): Promise<void> {
    if (this.closed) {
      return Promise.resolve();
    }
    return this.sendRaw({
      jsonrpc: '2.0',
      method,
      ...(params !== undefined ? { params } : {}),
    });
  }

  respond(id: AntigravityRequestId, result: unknown): Promise<void> {
    if (this.closed) {
      return Promise.resolve();
    }
    return this.sendRaw({ jsonrpc: '2.0', id, result });
  }

  respondError(id: AntigravityRequestId, code: number, message: string): Promise<void> {
    if (this.closed) {
      return Promise.resolve();
    }
    return this.sendRaw({ jsonrpc: '2.0', id, error: { code, message } });
  }

  close(reason?: Error): void {
    if (this.closed) return;
    this.closed = true;
    const err =
      reason ??
      new AdapterError(
        'Antigravity ACP transport closed',
        this.adapterId,
        'TRANSPORT_CLOSED',
        true
      );

    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }

    this.stdoutReader.close();
    this.stderrReader.close();
  }

  private sendRaw(payload: Record<string, unknown>): Promise<void> {
    const serialized = `${JSON.stringify(payload)}\n`;
    this.writeChain = this.writeChain.then(
      () =>
        new Promise<void>((resolve, reject) => {
          if (this.closed) {
            resolve();
            return;
          }
          const ok = this.stdin.write(serialized, err => {
            if (err) {
              reject(err);
            } else {
              resolve();
            }
          });
          if (!ok && !this.stdin.writable) {
            reject(new Error('Antigravity ACP stdin stream is not writable'));
          }
        })
    );
    return this.writeChain;
  }

  private handleStdoutLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      this.options.onProtocolError?.('Malformed JSON line on Antigravity ACP stdout', trimmed);
      return;
    }

    const hasId = typeof msg.id === 'string' || typeof msg.id === 'number';
    const hasMethod = typeof msg.method === 'string';

    // Response to our RPC request
    if (hasId && !hasMethod) {
      const id = msg.id as AntigravityRequestId;
      const pending = this.pending.get(id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(id);

      const rpcErr = msg.error as AntigravityRpcError | undefined;
      if (rpcErr && typeof rpcErr.message === 'string') {
        const isAuth =
          rpcErr.code === -32000 || /auth|login|credential|unauthorized/i.test(rpcErr.message);
        pending.reject(
          new AdapterError(
            rpcErr.message,
            this.adapterId,
            isAuth ? 'AUTH_ERROR' : `ACP_RPC_${rpcErr.code}`,
            !isAuth
          )
        );
      } else {
        pending.resolve(msg.result);
      }
      return;
    }

    // Reverse server request (e.g. session/request_permission)
    if (hasId && hasMethod) {
      const req: AntigravityServerRequest = {
        id: msg.id as AntigravityRequestId,
        method: msg.method as string,
        params:
          msg.params && typeof msg.params === 'object'
            ? (msg.params as Record<string, unknown>)
            : undefined,
      };
      void Promise.resolve(this.options.onServerRequest(req)).catch(err => {
        void this.respondError(
          req.id,
          -32603,
          err instanceof Error ? err.message : 'Internal handler error'
        );
      });
      return;
    }

    // Server notification (e.g. session/update)
    if (!hasId && hasMethod) {
      this.options.onNotification({
        method: msg.method as string,
        params:
          msg.params && typeof msg.params === 'object'
            ? (msg.params as Record<string, unknown>)
            : undefined,
      });
    }
  }
}
