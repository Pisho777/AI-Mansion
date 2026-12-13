/**
 * ChannelWorkspaceManager — per-channel file area of the Video Production Farm (ADR-013).
 *
 *   <workspacesRoot>/<channelId>/{research,scripts,voice,assets,editing,thumbnails,exports,published}
 *
 * Every path handed out is checked lexically AND against the real path on disk, so `..`,
 * absolute paths, other channels' folders and symlinks/junctions that leave the channel are
 * refused with ChannelScopeError.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { CHANNEL_WORKSPACE_FOLDERS, type ChannelWorkspaceFolder } from '@shared/types';
import { ChannelScopeError, assertChannelIdFormat, isPathInside } from './channel-scope';

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

export interface ChannelFileInfo {
  relativePath: string;
  absolutePath: string;
  sizeBytes: number;
  modifiedAt: number;
}

export class ChannelWorkspaceManager {
  constructor(private readonly workspacesRoot: string) {
    if (!isAbsolute(workspacesRoot)) {
      throw new Error(`workspacesRoot precisa ser absoluto: ${workspacesRoot}`);
    }
  }

  get root(): string {
    return this.workspacesRoot;
  }

  channelRoot(channelId: string): string {
    assertChannelIdFormat(channelId);
    return join(this.workspacesRoot, channelId);
  }

  /** Create the channel folder tree (idempotent). Returns the channel root. */
  ensure(channelId: string): string {
    const root = this.channelRoot(channelId);
    for (const folder of CHANNEL_WORKSPACE_FOLDERS) {
      mkdirSync(join(root, folder), { recursive: true });
    }
    return root;
  }

  folderPath(channelId: string, folder: ChannelWorkspaceFolder): string {
    if (!(CHANNEL_WORKSPACE_FOLDERS as readonly string[]).includes(folder)) {
      throw new ChannelScopeError(`Pasta de workspace desconhecida: ${folder}`, { folder });
    }
    return join(this.channelRoot(channelId), folder);
  }

  /**
   * Resolve a path relative to the channel root, refusing anything that could leave it.
   * The deepest existing ancestor is resolved with realpath so a junction/symlink inside the
   * channel that points elsewhere is caught even when the final file does not exist yet.
   */
  resolveInside(channelId: string, relativePath: string): string {
    const root = this.channelRoot(channelId);
    const deny = (why: string): never => {
      throw new ChannelScopeError(`Caminho recusado no canal ${channelId}: ${why}`, {
        channelId,
        relativePath,
      });
    };
    if (typeof relativePath !== 'string' || relativePath.trim().length === 0) deny('vazio');
    if (relativePath.includes('\0')) deny('caractere nulo');
    if (
      isAbsolute(relativePath) ||
      /^[a-zA-Z]:/.test(relativePath) ||
      relativePath.startsWith('\\\\')
    ) {
      deny('caminho absoluto');
    }
    const segments = relativePath.split(/[\\/]+/).filter(s => s.length > 0);
    for (const segment of segments) {
      if (segment === '..') deny('segmento ".."');
      if (WINDOWS_RESERVED.test(segment)) deny(`nome reservado do Windows "${segment}"`);
      if (/[<>:"|?*]/.test(segment)) deny(`caractere inválido em "${segment}"`);
    }
    const candidate = join(root, ...segments);
    if (!isPathInside(root, candidate)) deny('fora do workspace');

    if (existsSync(root)) {
      const realRoot = realpathSync.native(root);
      let probe = candidate;
      while (!existsSync(probe) && probe !== root) {
        const parent = dirname(probe);
        if (parent === probe) break;
        probe = parent;
      }
      if (existsSync(probe)) {
        const realProbe = realpathSync.native(probe);
        if (!isPathInside(realRoot, realProbe)) deny('link ou junção aponta para fora do canal');
      }
    }
    return candidate;
  }

  writeFile(channelId: string, relativePath: string, data: string | Buffer): string {
    const target = this.resolveInside(channelId, relativePath);
    mkdirSync(dirname(target), { recursive: true });
    // Re-check after creating parents (a parent could have been swapped for a junction).
    this.resolveInside(channelId, relativePath);
    writeFileSync(target, data);
    return target;
  }

  readFile(channelId: string, relativePath: string): Buffer {
    return readFileSync(this.resolveInside(channelId, relativePath));
  }

  /** Validate an absolute path someone claims is inside the channel (e.g. a tool output). */
  assertAbsoluteInside(channelId: string, absolutePath: string): string {
    const root = this.channelRoot(channelId);
    if (!isPathInside(root, absolutePath)) {
      throw new ChannelScopeError(`Arquivo fora do workspace do canal ${channelId}.`, {
        channelId,
        absolutePath,
      });
    }
    const rel = relative(root, absolutePath);
    return rel.length === 0 ? root : this.resolveInside(channelId, rel);
  }

  listFiles(channelId: string, folder?: ChannelWorkspaceFolder): ChannelFileInfo[] {
    const root = this.channelRoot(channelId);
    const start = folder ? this.folderPath(channelId, folder) : root;
    if (!existsSync(start)) return [];
    const realRoot = realpathSync.native(root);
    const out: ChannelFileInfo[] = [];
    const walk = (dir: string, depth: number): void => {
      if (depth > 8) return;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const abs = join(dir, entry.name);
        if (entry.isSymbolicLink()) continue; // never follow links while listing
        if (entry.isDirectory()) {
          if (!isPathInside(realRoot, realpathSync.native(abs))) continue;
          walk(abs, depth + 1);
        } else if (entry.isFile()) {
          const st = statSync(abs);
          out.push({
            relativePath: relative(root, abs).split(sep).join('/'),
            absolutePath: abs,
            sizeBytes: st.size,
            modifiedAt: st.mtimeMs,
          });
        }
      }
    };
    walk(start, 0);
    return out.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  }
}
