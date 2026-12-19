import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEPENDENCY_CATALOG } from '../dependency-catalog';
import { DependencyService } from '../dependency-service';

describe('DependencyService', () => {
  let base: string;
  let programs: string;
  const run = vi.fn<[string, string[], boolean], Promise<number | null>>();
  const openExternal = vi.fn(async () => undefined);

  const service = () =>
    new DependencyService({
      configDir: join(base, 'config'),
      kitSource: join(process.cwd(), 'build-resources', 'video-kit'),
      programsDir: () => programs,
      openExternal,
      env: { LOCALAPPDATA: join(base, 'local'), SystemRoot: 'C:\\Windows', PATH: '' },
      run,
    });
  const put = (file: string) => {
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, '');
  };
  const get = (id: string) =>
    service()
      .list()
      .find(d => d.id === id)!;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'aim-dep-'));
    programs = join(base, 'Programas');
    run.mockReset();
    openExternal.mockClear();
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it('reports nothing installed on a clean computer', () => {
    expect(
      service()
        .list()
        .filter(d => d.installed)
    ).toEqual([]);
  });

  it('finds tools by wildcard folder and in the chosen programs folder', () => {
    put(join(base, 'local/Microsoft/WinGet/Packages/Gyan.FFmpeg_x/ffmpeg-9.1-full/bin/ffmpeg.exe'));
    put(join(programs, 'blender/blender.exe'));
    expect(get('ffmpeg').installed).toBe(true);
    expect(get('blender').path).toBe(join(programs, 'blender', 'blender.exe'));
  });

  it('installs the catalog package into the chosen folder', async () => {
    run.mockImplementation(async (_file, args) => {
      put(join(args[args.indexOf('--location') + 1]!, 'uv.exe'));
      return 0;
    });
    const done = await service().install('uv');
    expect(done.installed).toBe(true);
    expect(run.mock.calls[0]![1]).toEqual(expect.arrayContaining(['--id', 'astral-sh.uv']));
  });

  it('asks for what is missing first and refuses ids outside the catalog', async () => {
    await expect(service().install('depthflow')).rejects.toThrow(/Instale primeiro: uv.*FFmpeg/);
    await expect(service().install('calc & del')).rejects.toThrow(/desconhecida/);
    expect(run).not.toHaveBeenCalled();
  });

  it('runs the shipped script for a kit tool and reports a failed install', async () => {
    put(join(programs, 'nodejs/node.exe'));
    run.mockResolvedValue(1);
    await expect(service().install('remotion')).rejects.toThrow(/código 1/);
    const args = run.mock.calls[0]![1];
    expect(existsSync(args[args.indexOf('-File') + 1]!)).toBe(true);
    expect(args[args.indexOf('-NodeDir') + 1]).toBe(join(programs, 'nodejs'));
  });

  it('accepts a located folder only when the tool is in it', () => {
    const folder = join(base, 'meu blender');
    mkdirSync(folder);
    expect(() => service().setPath('blender', folder)).toThrow(/Não achei/);
    put(join(folder, 'blender.exe'));
    expect(service().setPath('blender', folder).installed).toBe(true);
    expect(get('blender').installed).toBe(true);
  });

  it('lists requirements that exist', () => {
    const ids = new Set(DEPENDENCY_CATALOG.map(d => d.id));
    for (const d of DEPENDENCY_CATALOG) {
      expect(d.requires.every(r => ids.has(r))).toBe(true);
      expect(d.officialUrl).toMatch(/^https:\/\//);
      expect(d.install === 'winget').toBe(Boolean(d.wingetId));
    }
  });
});
