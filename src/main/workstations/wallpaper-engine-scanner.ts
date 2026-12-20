/**
 * WallpaperLibraryScanner — AI MANSION (WS-WALL-02)
 *
 * Reads the local Wallpaper Engine library ONLY when the user turned on
 * "Sincronizar com Wallpaper Engine" (that switch is the consent). It reads Steam's library
 * list, each project's project.json and its preview image, and nothing else:
 *   - no wallpaper is started, no Wallpaper Engine process is touched or launched;
 *   - scene/web/application files, scripts and HTML are never opened or executed;
 *   - nothing is written inside the Wallpaper Engine or Steam folders;
 *   - nothing is uploaded anywhere.
 * Projects rated "Mature" are skipped, since the monitors are visible all over the mansion.
 */

import { execFile } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';

export const WALLPAPER_ENGINE_APP_ID = '431960';
const PREVIEW_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.bmp']);
const MAX_PREVIEW_BYTES = 25 * 1024 * 1024;
const MAX_PROJECT_JSON_BYTES = 512 * 1024;
const MAX_PROJECTS = 5000;

export interface WallpaperEngineProject {
  /** Stable id: workshop id, or folder name for local projects. */
  projectId: string;
  title: string;
  previewPath: string;
  previewExt: string;
  origin: 'workshop' | 'local_project';
}

export interface WallpaperEngineScanResult {
  installed: boolean;
  installPath: string | null;
  libraryPaths: string[];
  projects: WallpaperEngineProject[];
  found: number;
  skipped: number;
  skippedReasons: Record<string, number>;
}

export interface ScannerFs {
  exists(path: string): Promise<boolean>;
  readDir(path: string): Promise<string[]>;
  readText(path: string, maxBytes: number): Promise<string | null>;
  fileSize(path: string): Promise<number | null>;
  readHead(path: string, bytes: number): Promise<Buffer | null>;
}

export const nodeScannerFs: ScannerFs = {
  async exists(p) {
    try {
      await fsp.access(p);
      return true;
    } catch {
      return false;
    }
  },
  async readDir(p) {
    try {
      return await fsp.readdir(p);
    } catch {
      return [];
    }
  },
  async readText(p, maxBytes) {
    try {
      const st = await fsp.stat(p);
      if (!st.isFile() || st.size > maxBytes) return null;
      return await fsp.readFile(p, 'utf8');
    } catch {
      return null;
    }
  },
  async fileSize(p) {
    try {
      const st = await fsp.stat(p);
      return st.isFile() ? st.size : null;
    } catch {
      return null;
    }
  },
  async readHead(p, bytes) {
    let fh: Awaited<ReturnType<typeof fsp.open>> | null = null;
    try {
      fh = await fsp.open(p, 'r');
      const buf = Buffer.alloc(bytes);
      const { bytesRead } = await fh.read(buf, 0, bytes, 0);
      return buf.subarray(0, bytesRead);
    } catch {
      return null;
    } finally {
      await fh?.close();
    }
  },
};

/** Steam install folder from the current user's registry (read-only `reg query`). */
export function readSteamPathFromRegistry(): Promise<string | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  return new Promise(resolvePromise => {
    execFile(
      'reg',
      ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
      { windowsHide: true, timeout: 4000 },
      (err, stdout) => {
        if (err) return resolvePromise(null);
        const m = /SteamPath\s+REG_SZ\s+(.+)/i.exec(stdout);
        resolvePromise(m?.[1] ? m[1].trim().replace(/\//g, '\\') : null);
      }
    );
  });
}

/** Library folders listed in steamapps/libraryfolders.vdf ("path" keys). */
export function parseLibraryFoldersVdf(text: string): string[] {
  const out: string[] = [];
  const re = /"path"\s+"([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const p = (m[1] ?? '').replace(/\\\\/g, '\\');
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

/** Image type from magic bytes; the extension alone is not trusted. */
export function sniffImageType(head: Buffer): 'png' | 'jpeg' | 'gif' | 'bmp' | null {
  if (head.length >= 8 && head.readUInt32BE(0) === 0x89504e47) return 'png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (head.length >= 6 && head.subarray(0, 4).toString('ascii') === 'GIF8') return 'gif';
  if (head.length >= 2 && head[0] === 0x42 && head[1] === 0x4d) return 'bmp';
  return null;
}

function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel.length > 0 && !rel.startsWith('..') && !isAbsolute(rel);
}

export interface ScanOptions {
  fs?: ScannerFs;
  steamPath?: string | null;
  extraSteamPaths?: string[];
}

export async function scanWallpaperEngine(
  options: ScanOptions = {}
): Promise<WallpaperEngineScanResult> {
  const fs = options.fs ?? nodeScannerFs;
  const result: WallpaperEngineScanResult = {
    installed: false,
    installPath: null,
    libraryPaths: [],
    projects: [],
    found: 0,
    skipped: 0,
    skippedReasons: {},
  };
  const skip = (reason: string): void => {
    result.skipped += 1;
    result.skippedReasons[reason] = (result.skippedReasons[reason] ?? 0) + 1;
  };

  const steamCandidates = [
    options.steamPath === undefined ? await readSteamPathFromRegistry() : options.steamPath,
    ...(options.extraSteamPaths ?? ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam']),
  ].filter((p): p is string => typeof p === 'string' && p.length > 0);

  const libraries: string[] = [];
  for (const steam of steamCandidates) {
    if (!(await fs.exists(steam))) continue;
    if (!libraries.includes(steam)) libraries.push(steam);
    const vdf = await fs.readText(join(steam, 'steamapps', 'libraryfolders.vdf'), 1024 * 1024);
    for (const lib of vdf ? parseLibraryFoldersVdf(vdf) : []) {
      if (!libraries.includes(lib) && (await fs.exists(lib))) libraries.push(lib);
    }
  }
  result.libraryPaths = libraries;

  const projectDirs: Array<{ dir: string; id: string; origin: WallpaperEngineProject['origin'] }> =
    [];
  for (const lib of libraries) {
    const install = join(lib, 'steamapps', 'common', 'wallpaper_engine');
    if (!result.installPath && (await fs.exists(install))) {
      result.installed = true;
      result.installPath = install;
    }
    const workshop = join(lib, 'steamapps', 'workshop', 'content', WALLPAPER_ENGINE_APP_ID);
    for (const id of await fs.readDir(workshop)) {
      if (/^\d+$/.test(id)) projectDirs.push({ dir: join(workshop, id), id, origin: 'workshop' });
    }
  }
  if (result.installPath) {
    const mine = join(result.installPath, 'projects', 'myprojects');
    for (const name of await fs.readDir(mine)) {
      projectDirs.push({ dir: join(mine, name), id: `local-${name}`, origin: 'local_project' });
    }
  }

  const seen = new Set<string>();
  for (const pd of projectDirs.slice(0, MAX_PROJECTS)) {
    if (seen.has(pd.id)) continue;
    seen.add(pd.id);
    result.found += 1;
    const raw = await fs.readText(join(pd.dir, 'project.json'), MAX_PROJECT_JSON_BYTES);
    if (!raw) {
      skip('sem project.json');
      continue;
    }
    let project: Record<string, unknown>;
    try {
      project = JSON.parse(raw.replace(/^\uFEFF/, '')) as Record<string, unknown>;
    } catch {
      skip('project.json inválido');
      continue;
    }
    const rating = String(project.contentrating ?? '').toLowerCase();
    if (rating === 'mature') {
      skip('classificação adulta');
      continue;
    }
    const preview = typeof project.preview === 'string' ? project.preview.trim() : '';
    if (!preview) {
      skip('sem preview');
      continue;
    }
    const previewPath = resolve(pd.dir, preview);
    const ext = previewPath.slice(previewPath.lastIndexOf('.')).toLowerCase();
    if (!isInside(pd.dir, previewPath) || !PREVIEW_EXTENSIONS.has(ext)) {
      skip('preview fora do projeto ou de tipo não suportado');
      continue;
    }
    const size = await fs.fileSize(previewPath);
    if (size === null || size === 0 || size > MAX_PREVIEW_BYTES) {
      skip('preview ausente ou grande demais');
      continue;
    }
    const head = await fs.readHead(previewPath, 16);
    if (!head || !sniffImageType(head)) {
      skip('preview não é uma imagem válida');
      continue;
    }
    const title =
      typeof project.title === 'string' && project.title.trim()
        ? project.title.trim().slice(0, 120)
        : basename(pd.dir);
    result.projects.push({
      projectId: pd.id,
      title,
      previewPath,
      previewExt: ext,
      origin: pd.origin,
    });
  }
  return result;
}
