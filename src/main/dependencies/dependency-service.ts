/**
 * Finds and installs the tools of the Dependencies page. Only entries of the catalog can be
 * installed: the renderer sends an id, never a command, a link or a package name.
 */
import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import type { DependencyStatus } from '@shared/types';
import { ValidationError } from '@shared/utils';
import { DEPENDENCY_CATALOG, getDependency, type DependencyDefinition } from './dependency-catalog';

const INSTALL_TIMEOUT_MS = 60 * 60_000;
/** Same word instalar.ps1 expects. */
const NO_TOOL = 'nenhum';
/** Stands for a Windows variable that does not exist; never part of a real path. */
const UNKNOWN = '<?>';

export interface DependencyServiceDeps {
  configDir: string;
  /** Folder with instalar.ps1 and the tool templates shipped with the app */
  kitSource: string;
  /** Chosen programs folder; empty = installer default */
  programsDir: () => string;
  openExternal: (url: string) => Promise<void>;
  env?: NodeJS.ProcessEnv;
  /** Runs a program and resolves with its exit code (null when it could not start) */
  run?: (file: string, args: string[], visible: boolean) => Promise<number | null>;
  audit?: (action: string, payload: Record<string, unknown>) => void;
}

function runProcess(file: string, args: string[], visible: boolean): Promise<number | null> {
  return new Promise(done => {
    // `detached` gives a console program its own window on Windows, so the user sees the download.
    const child = nodeSpawn(file, args, {
      shell: false,
      stdio: 'ignore',
      detached: visible,
      windowsHide: !visible,
    });
    const timer = visible ? null : setTimeout(() => child.kill(), INSTALL_TIMEOUT_MS);
    const finish = (code: number | null): void => {
      if (timer) clearTimeout(timer);
      done(code);
    };
    child.once('error', () => finish(null));
    child.once('exit', code => finish(code));
  });
}

/** Folders and files on disk that match a path in which a name may contain one `*`. */
function expandWildcards(pattern: string): string[] {
  let found = [''];
  for (const part of pattern.split(/[\\/]+/)) {
    found = found.flatMap(base => {
      const at = (name: string): string => (base ? join(base, name) : `${name}/`);
      if (!part.includes('*')) return [at(part)];
      const [start = '', end = ''] = part.split('*');
      try {
        return readdirSync(base)
          .filter(name => name.startsWith(start) && name.endsWith(end))
          .map(at);
      } catch {
        return [];
      }
    });
  }
  return found;
}

export class DependencyService {
  private readonly running = new Set<string>();

  constructor(private readonly deps: DependencyServiceDeps) {}

  private get env(): NodeJS.ProcessEnv {
    return this.deps.env ?? process.env;
  }

  /** Tools installed by the app's own scripts live together in one folder. */
  kitDir(): string {
    const programs = this.deps.programsDir();
    return programs
      ? join(programs, 'AI MANSION Ferramentas')
      : join(this.env.LOCALAPPDATA ?? dirname(this.deps.configDir), 'AI MANSION Ferramentas');
  }

  private get pathsFile(): string {
    return join(this.deps.configDir, 'dependencies.json');
  }

  private savedPaths(): Record<string, string> {
    try {
      const raw: unknown = JSON.parse(readFileSync(this.pathsFile, 'utf8').replace(/^\uFEFF/, ''));
      if (!raw || typeof raw !== 'object') return {};
      return Object.fromEntries(
        Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string')
      );
    } catch {
      return {};
    }
  }

  private expand(pattern: string): string[] {
    const programs = this.deps.programsDir();
    if (pattern.includes('{programs}') && !programs) return [];
    const full = pattern
      .replace('{programs}', () => programs)
      .replace('{kit}', () => this.kitDir())
      .replace(/%([^%]+)%/g, (_m, name: string) => {
        return this.env[name] ?? UNKNOWN;
      });
    if (full.includes(UNKNOWN)) return [];
    return expandWildcards(full);
  }

  private markerIn(def: DependencyDefinition, folder: string): string | null {
    for (const marker of def.markers) {
      const hit = expandWildcards(join(folder, marker)).find(file => existsSync(file));
      if (hit) return resolve(hit);
    }
    return null;
  }

  private find(def: DependencyDefinition): string | null {
    const saved = this.savedPaths()[def.id];
    const folders = [
      ...(saved ? [saved] : []),
      ...def.folders.flatMap(f => this.expand(f)),
      ...(def.searchPath ? (this.env.PATH ?? this.env.Path ?? '').split(delimiter) : []),
    ];
    for (const folder of folders) {
      const hit = folder ? this.markerIn(def, folder) : null;
      if (hit) return hit;
    }
    return null;
  }

  private status(def: DependencyDefinition): DependencyStatus {
    const path = this.find(def);
    return {
      id: def.id,
      name: def.name,
      category: def.category,
      purpose: def.purpose,
      license: def.license,
      needs: def.needs,
      officialUrl: def.officialUrl,
      install: def.install,
      requires: def.requires,
      installed: path !== null,
      ...(path ? { path } : {}),
    };
  }

  list(): DependencyStatus[] {
    return DEPENDENCY_CATALOG.map(def => this.status(def));
  }

  private require(id: string): DependencyDefinition {
    const def = getDependency(id);
    if (!def) throw new ValidationError(`Ferramenta desconhecida: ${id}`);
    return def;
  }

  async openPage(id: string): Promise<void> {
    await this.deps.openExternal(this.require(id).officialUrl);
  }

  /** The user points at a folder where the tool already is. */
  setPath(id: string, folder: string): DependencyStatus {
    const def = this.require(id);
    if (!this.markerIn(def, folder)) {
      throw new ValidationError(
        `Não achei o ${def.name} nessa pasta. Escolha a pasta que contém ${def.markers.join(' ou ')}.`
      );
    }
    mkdirSync(this.deps.configDir, { recursive: true });
    const next = { ...this.savedPaths(), [id]: folder };
    writeFileSync(this.pathsFile, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    return this.status(def);
  }

  async install(id: string): Promise<DependencyStatus> {
    const def = this.require(id);
    if (this.find(def)) return this.status(def);
    if (def.install === 'page') {
      await this.openPage(id);
      return this.status(def);
    }
    const missing = def.requires.map(r => this.require(r)).filter(r => !this.find(r));
    if (missing.length > 0) {
      throw new ValidationError(`Instale primeiro: ${missing.map(m => m.name).join(', ')}.`);
    }
    if (this.running.has(id)) throw new ValidationError(`O ${def.name} já está sendo instalado.`);
    this.running.add(id);
    this.deps.audit?.('dependency_install_started', { id });
    try {
      const code = await (def.install === 'winget' ? this.winget(def) : this.kit(def));
      const status = this.status(def);
      this.deps.audit?.(
        status.installed ? 'dependency_installed' : 'dependency_install_not_found',
        { id, code }
      );
      if (status.installed) return status;
      if (code === null) {
        throw new ValidationError(
          def.install === 'winget'
            ? 'Não foi possível usar o winget neste computador. Atualize o "Instalador de Aplicativo" na Microsoft Store ou use a página oficial.'
            : 'Não foi possível abrir o instalador.'
        );
      }
      throw new ValidationError(
        code === 0
          ? `A instalação terminou, mas não achei o ${def.name}. Use "Já tenho, localizar" para indicar a pasta.`
          : `A instalação do ${def.name} não terminou (código ${code}). Tente de novo ou use a página oficial.`
      );
    } finally {
      this.running.delete(id);
    }
  }

  private runner(): NonNullable<DependencyServiceDeps['run']> {
    return this.deps.run ?? runProcess;
  }

  private winget(def: DependencyDefinition): Promise<number | null> {
    const programs = this.deps.programsDir();
    return this.runner()(
      join(this.env.LOCALAPPDATA ?? '', 'Microsoft', 'WindowsApps', 'winget.exe'),
      [
        ...['install', '--id', def.wingetId ?? def.id, '--exact', '--source', 'winget'],
        ...['--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'],
        ...(programs ? ['--location', join(programs, def.id)] : []),
      ],
      false
    );
  }

  private kit(def: DependencyDefinition): Promise<number | null> {
    const script = join(this.deps.kitSource, 'instalar.ps1');
    if (!existsSync(script)) {
      throw new ValidationError('Os arquivos de instalação não vieram nesta versão do aplicativo.');
    }
    const tool = (id: string): string => {
      const def2 = getDependency(id);
      const found = def2 ? this.find(def2) : null;
      return found ? dirname(found) : '';
    };
    return this.runner()(
      join(this.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      [
        ...['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script],
        ...['-Item', def.id, '-Destino', this.kitDir()],
        // Empty arguments would be dropped, so a missing tool is sent by name.
        ...['-NodeDir', tool('nodejs') || NO_TOOL, '-UvDir', tool('uv') || NO_TOOL],
        ...['-FfmpegDir', tool('ffmpeg') || NO_TOOL],
      ],
      true
    );
  }
}
