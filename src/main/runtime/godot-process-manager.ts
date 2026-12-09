/**
 * GodotProcessManager — AI MANSION
 *
 * Owns the lifecycle of the Godot 4.7 3D client process:
 *  - resolves the runtime (packaged export, local export or dev editor + project)
 *  - launches it with the local bridge discovery metadata (never agent secrets)
 *  - captures stdout/stderr into a size-capped diagnostic log
 *  - restarts after crashes with backoff, falling back to the OpenGL
 *    compatibility renderer, and gives up after repeated failures
 *  - stops it (graceful first, forced after a grace period) on app shutdown
 *
 * A clean exit (code 0) means the user closed the mansion window, which the
 * caller usually maps to "quit the app".
 */

import { spawn, spawnSync, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { createWriteStream, existsSync, renameSync, statSync, type WriteStream } from 'node:fs';
import { join } from 'node:path';

export type GodotRuntimeKind = 'packaged' | 'exported' | 'editor-project';

export interface GodotRuntime {
  kind: GodotRuntimeKind;
  executable: string;
  args: string[];
  cwd: string;
}

export type GodotState = 'idle' | 'starting' | 'running' | 'restarting' | 'stopped' | 'failed';

export interface GodotStatus {
  state: GodotState;
  pid: number | null;
  runtime: GodotRuntimeKind | null;
  executable: string | null;
  restarts: number;
  lastExitCode: number | null;
  lastError: string | null;
  compatibilityRenderer: boolean;
  logFile: string;
}

export interface ResolveGodotRuntimeInput {
  isPackaged: boolean;
  godotDir: string;
  env?: NodeJS.ProcessEnv;
  exists?: (p: string) => boolean;
}

export const GODOT_EXECUTABLE_NAME = 'ai-mansion-godot.exe';
export const GODOT_PACK_NAME = 'ai-mansion-godot.pck';

/** Known developer install locations (dev only; never used by packaged builds). */
function devEditorCandidates(env: NodeJS.ProcessEnv): string[] {
  const out: string[] = [];
  const local = env.LOCALAPPDATA;
  if (local) {
    out.push(
      join(
        local,
        'Microsoft',
        'WinGet',
        'Packages',
        'GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe',
        'Godot_v4.7.2-stable_win64.exe'
      )
    );
  }
  return out;
}

export function resolveGodotRuntime(input: ResolveGodotRuntimeInput): GodotRuntime | null {
  const env = input.env ?? process.env;
  const exists = input.exists ?? existsSync;

  if (input.isPackaged) {
    const exe = join(input.godotDir, GODOT_EXECUTABLE_NAME);
    const pck = join(input.godotDir, GODOT_PACK_NAME);
    if (exists(exe) && exists(pck)) {
      return { kind: 'packaged', executable: exe, args: ['--main-pack', pck], cwd: input.godotDir };
    }
    return null;
  }

  // Dev: prefer a local export (godot/build) so we exercise the same pack as the installer.
  const buildDir = join(input.godotDir, 'build');
  const exportedExe = join(buildDir, GODOT_EXECUTABLE_NAME);
  const exportedPck = join(buildDir, GODOT_PACK_NAME);
  if (env.AI_MANSION_GODOT_USE_EXPORT !== '0' && exists(exportedExe) && exists(exportedPck)) {
    return {
      kind: 'exported',
      executable: exportedExe,
      args: ['--main-pack', exportedPck],
      cwd: buildDir,
    };
  }

  const explicit = env.AI_MANSION_GODOT_PATH?.trim();
  const candidates = [...(explicit ? [explicit] : []), ...devEditorCandidates(env)];
  for (const exe of candidates) {
    if (exe && exists(exe) && exists(join(input.godotDir, 'project.godot'))) {
      return {
        kind: 'editor-project',
        executable: exe,
        args: ['--path', input.godotDir],
        cwd: input.godotDir,
      };
    }
  }
  return null;
}

type SpawnFn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

export interface GodotProcessManagerOptions {
  runtime: GodotRuntime | null;
  logsDir: string;
  /** Extra environment for the client (bridge discovery file, user data dir). */
  env: Record<string, string>;
  maxRestarts?: number;
  restartWindowMs?: number;
  stopGraceMs?: number;
  spawnFn?: SpawnFn;
  log?: (action: string, payload?: Record<string, unknown>) => void;
  /** User closed the client normally (exit code 0). */
  onCleanExit?: () => void;
  /** Client crashed too many times; the caller should present a fallback UI. */
  onGaveUp?: (status: GodotStatus) => void;
  onStatus?: (status: GodotStatus) => void;
  /**
   * Asks the client to save and exit through the bridge. Returns true when the
   * request reached a connected client.
   */
  requestGracefulExit?: () => boolean;
}

const MAX_LOG_BYTES = 5 * 1024 * 1024;

export class GodotProcessManager {
  private child: ChildProcess | null = null;
  private state: GodotState = 'idle';
  private restarts = 0;
  private crashTimes: number[] = [];
  private lastExitCode: number | null = null;
  private lastError: string | null = null;
  private compatibilityRenderer = false;
  private stopping = false;
  private restartTimer: NodeJS.Timeout | null = null;
  private logStream: WriteStream | null = null;
  private readonly logFile: string;
  private readonly spawnFn: SpawnFn;
  private readonly maxRestarts: number;
  private readonly restartWindowMs: number;
  private readonly stopGraceMs: number;

  constructor(private readonly options: GodotProcessManagerOptions) {
    this.logFile = join(options.logsDir, 'godot-client.log');
    this.spawnFn = options.spawnFn ?? ((cmd, args, opts) => spawn(cmd, args, opts));
    this.maxRestarts = options.maxRestarts ?? 3;
    this.restartWindowMs = options.restartWindowMs ?? 120_000;
    this.stopGraceMs = options.stopGraceMs ?? 4_000;
  }

  isAvailable(): boolean {
    return this.options.runtime !== null;
  }

  getStatus(): GodotStatus {
    return {
      state: this.state,
      pid: this.child?.pid ?? null,
      runtime: this.options.runtime?.kind ?? null,
      executable: this.options.runtime?.executable ?? null,
      restarts: this.restarts,
      lastExitCode: this.lastExitCode,
      lastError: this.lastError,
      compatibilityRenderer: this.compatibilityRenderer,
      logFile: this.logFile,
    };
  }

  start(): boolean {
    const runtime = this.options.runtime;
    if (!runtime) {
      this.lastError = 'Godot runtime not found';
      this.setState('failed');
      return false;
    }
    if (this.child) return true;
    this.stopping = false;
    this.setState(this.restarts > 0 ? 'restarting' : 'starting');

    const args = [...runtime.args];
    if (this.compatibilityRenderer) {
      args.push('--rendering-method', 'gl_compatibility');
    }

    this.openLog();
    this.writeLog(
      `\n=== ${new Date().toISOString()} launching ${runtime.kind}: ${runtime.executable} ${args.join(' ')}\n`
    );

    let child: ChildProcess;
    try {
      child = this.spawnFn(runtime.executable, args, {
        cwd: runtime.cwd,
        env: { ...process.env, ...this.options.env },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: false,
        shell: false,
      });
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.options.log?.('godot_spawn_failed', { error: this.lastError });
      this.handleExit(-1);
      return false;
    }

    this.child = child;
    child.stdout?.on('data', (buf: Buffer) => this.writeLog(buf.toString('utf8')));
    child.stderr?.on('data', (buf: Buffer) => this.writeLog(buf.toString('utf8')));
    child.once('error', err => {
      this.lastError = err.message;
      this.options.log?.('godot_process_error', { error: err.message });
    });
    child.once('spawn', () => {
      this.setState('running');
      this.options.log?.('godot_started', { pid: child.pid, runtime: runtime.kind });
    });
    child.once('exit', code => {
      if (this.child === child) {
        this.child = null;
      }
      this.handleExit(code ?? -1);
    });
    return true;
  }

  private handleExit(code: number): void {
    this.lastExitCode = code;
    this.writeLog(`=== ${new Date().toISOString()} exited with code ${code}\n`);
    this.options.log?.('godot_exited', { code, stopping: this.stopping });

    if (this.stopping) {
      this.setState('stopped');
      return;
    }
    if (code === 0) {
      this.setState('stopped');
      this.options.onCleanExit?.();
      return;
    }

    const now = Date.now();
    this.crashTimes = this.crashTimes.filter(t => now - t < this.restartWindowMs);
    this.crashTimes.push(now);
    if (this.crashTimes.length > this.maxRestarts) {
      this.lastError = this.lastError ?? `Godot client crashed ${this.crashTimes.length} times`;
      this.setState('failed');
      this.options.onGaveUp?.(this.getStatus());
      return;
    }

    // Second consecutive crash: try the OpenGL compatibility renderer (no Vulkan GPUs/drivers).
    if (this.crashTimes.length >= 2) {
      this.compatibilityRenderer = true;
    }
    this.restarts += 1;
    this.setState('restarting');
    const delay = Math.min(1000 * 2 ** (this.crashTimes.length - 1), 8000);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.stopping) this.start();
    }, delay);
  }

  /** Restart on demand (diagnostics panel / tray). Resets crash accounting. */
  restart(): void {
    this.crashTimes = [];
    void this.stop().then(() => {
      this.stopping = false;
      this.start();
    });
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    const child = this.child;
    if (!child || child.exitCode !== null) {
      this.child = null;
      this.setState('stopped');
      this.closeLog();
      return;
    }

    const exited = new Promise<void>(resolve => child.once('exit', () => resolve()));
    // Graceful: ask through the bridge first (client saves and quits without prompting);
    // otherwise on Windows taskkill without /F posts WM_CLOSE.
    const askedViaBridge = this.options.requestGracefulExit?.() ?? false;
    if (askedViaBridge) {
      // handled below by the grace timeout
    } else if (process.platform === 'win32' && child.pid) {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T'], { windowsHide: true });
    } else {
      child.kill('SIGTERM');
    }
    const timedOut = await Promise.race([
      exited.then(() => false),
      new Promise<boolean>(resolve => setTimeout(() => resolve(true), this.stopGraceMs)),
    ]);
    if (timedOut && (child.exitCode as number | null) === null) {
      if (process.platform === 'win32' && child.pid) {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
      } else {
        child.kill('SIGKILL');
      }
      await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 2000))]);
    }
    this.child = null;
    this.setState('stopped');
    this.closeLog();
  }

  private setState(state: GodotState): void {
    this.state = state;
    this.options.onStatus?.(this.getStatus());
  }

  private openLog(): void {
    if (this.logStream) return;
    try {
      if (existsSync(this.logFile) && statSync(this.logFile).size > MAX_LOG_BYTES) {
        renameSync(this.logFile, `${this.logFile}.old`);
      }
      this.logStream = createWriteStream(this.logFile, { flags: 'a' });
      this.logStream.on('error', () => {
        this.logStream = null;
      });
    } catch {
      this.logStream = null;
    }
  }

  private writeLog(text: string): void {
    this.logStream?.write(text);
  }

  private closeLog(): void {
    this.logStream?.end();
    this.logStream = null;
  }
}
