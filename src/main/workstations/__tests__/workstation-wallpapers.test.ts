import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  parseLibraryFoldersVdf,
  scanWallpaperEngine,
  sniffImageType,
} from '../wallpaper-engine-scanner';
import { WallpaperService, type WallpaperImageConverter } from '../wallpaper-service';
import { BUILTIN_WALLPAPERS } from '@shared/constants/workstation-wallpapers';

const PNG_HEAD = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0,
]);
const JPG_HEAD = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

const fakeConverter: WallpaperImageConverter = {
  toJpeg(path) {
    return Promise.resolve({ bytes: Buffer.from(`jpeg-of:${path}`), width: 640, height: 320 });
  },
};

let root: string;

function makeProject(
  workshop: string,
  id: string,
  project: Record<string, unknown> | string | null,
  files: Record<string, Buffer> = {}
): void {
  const dir = join(workshop, id);
  mkdirSync(dir, { recursive: true });
  if (project !== null) {
    writeFileSync(
      join(dir, 'project.json'),
      typeof project === 'string' ? project : JSON.stringify(project)
    );
  }
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes);
}

/** A fake Steam folder with one library and a few Wallpaper Engine projects. */
function makeSteam(): string {
  const steam = join(root, 'Steam');
  mkdirSync(join(steam, 'steamapps', 'common', 'wallpaper_engine', 'projects', 'myprojects'), {
    recursive: true,
  });
  const workshop = join(steam, 'steamapps', 'workshop', 'content', '431960');
  makeProject(
    workshop,
    '1001',
    { title: 'Cidade à noite', preview: 'preview.jpg' },
    {
      'preview.jpg': JPG_HEAD,
    }
  );
  makeProject(
    workshop,
    '1002',
    { title: 'Praia', preview: 'preview.gif' },
    {
      'preview.gif': Buffer.from('GIF89a0000000000'),
    }
  );
  makeProject(
    workshop,
    '1003',
    { title: 'Adulto', preview: 'p.png', contentrating: 'Mature' },
    {
      'p.png': PNG_HEAD,
    }
  );
  makeProject(workshop, '1004', { title: 'Fora', preview: '../../evil.png' });
  makeProject(
    workshop,
    '1005',
    { title: 'Falso', preview: 'p.png' },
    {
      'p.png': Buffer.from('<html>not an image'),
    }
  );
  makeProject(workshop, '1006', '{ broken json');
  makeProject(workshop, '1007', null);
  makeProject(workshop, 'not-a-number', { title: 'x', preview: 'p.png' }, { 'p.png': PNG_HEAD });
  return steam;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ws-wall-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('wallpaper engine scanner', () => {
  it('parses library folders and sniffs image magic bytes', () => {
    const vdf = `"libraryfolders"\n{\n "0"\n {\n  "path"  "C:\\\\Program Files (x86)\\\\Steam"\n }\n "1" { "path" "F:\\\\Games\\\\Steam2" }\n}`;
    expect(parseLibraryFoldersVdf(vdf)).toEqual([
      'C:\\Program Files (x86)\\Steam',
      'F:\\Games\\Steam2',
    ]);
    expect(sniffImageType(PNG_HEAD)).toBe('png');
    expect(sniffImageType(JPG_HEAD)).toBe('jpeg');
    expect(sniffImageType(Buffer.from('<html>aaaaaaaaaa'))).toBeNull();
  });

  it('keeps only safe static previews inside each project', async () => {
    const steam = makeSteam();
    const scan = await scanWallpaperEngine({ steamPath: steam, extraSteamPaths: [] });
    expect(scan.installed).toBe(true);
    expect(scan.projects.map(p => p.title).sort()).toEqual(['Cidade à noite', 'Praia']);
    // mature, outside path, fake image, broken json, missing project.json
    expect(scan.skipped).toBe(5);
    expect(scan.skippedReasons['classificação adulta']).toBe(1);
  });

  it('reports not installed when there is no Steam', async () => {
    const scan = await scanWallpaperEngine({ steamPath: join(root, 'nope'), extraSteamPaths: [] });
    expect(scan.installed).toBe(false);
    expect(scan.projects).toEqual([]);
  });
});

describe('WallpaperService', () => {
  function service(steam?: string, random: () => number = Math.random): WallpaperService {
    return new WallpaperService({
      rootDir: join(root, 'state'),
      converter: fakeConverter,
      scanOptions: { steamPath: steam ?? join(root, 'nope'), extraSteamPaths: [] },
      random,
    });
  }

  it('starts with sync on and refuses to read the library once it is turned off', async () => {
    const svc = service(makeSteam());
    expect(svc.getPreferences().wallpaperEngineSync).toBe(true);
    expect(svc.listEntries()).toHaveLength(BUILTIN_WALLPAPERS.length);
    svc.updatePreferences({ wallpaperEngineSync: false });
    // Refused while off: the library is not read.
    const status = await svc.syncWallpaperEngine();
    expect(status.enabled).toBe(false);
    expect(status.found).toBe(0);
  });

  it('turns sync on for state saved by 1.5.7, where off was only the old default', () => {
    mkdirSync(join(root, 'state'), { recursive: true });
    writeFileSync(
      join(root, 'state', 'workstations.json'),
      JSON.stringify({ version: 1, preferences: { wallpaperEngineSync: false, liveCaptureFps: 5 } })
    );
    const svc = service();
    expect(svc.getPreferences().wallpaperEngineSync).toBe(true);
    expect(svc.getPreferences().liveCaptureFps).toBe(5);
    // A choice saved by this version is kept.
    svc.updatePreferences({ wallpaperEngineSync: false });
    expect(service().getPreferences().wallpaperEngineSync).toBe(false);
  });

  it('moves stations off the dark built-in set once the user wallpapers arrive', async () => {
    const svc = service(makeSteam());
    svc.ensureAssigned(['a', 'b', 'c', 'd']);
    for (const id of Object.values(svc.getAssignments()))
      expect(id.startsWith('builtin:')).toBe(true);
    await svc.syncWallpaperEngine();
    const after = Object.values(svc.getAssignments());
    expect(after.every(id => id.startsWith('we:'))).toBe(true);
    // Two previews for four stations: each used twice, no more.
    expect(new Set(after).size).toBe(2);
  });

  it('reuses converted previews instead of decoding them again', async () => {
    let calls = 0;
    const counting = {
      toJpeg: (p: string, w: number) => {
        calls += 1;
        return fakeConverter.toJpeg(p, w);
      },
    };
    const steam = makeSteam();
    const mk = () =>
      new WallpaperService({
        rootDir: join(root, 'state'),
        converter: counting,
        scanOptions: { steamPath: steam, extraSteamPaths: [] },
      });
    await mk().syncWallpaperEngine();
    expect(calls).toBe(2);
    await mk().syncWallpaperEngine();
    expect(calls).toBe(2);
  });

  it('keeps the built-in set after "Restaurar padrão" even when the library syncs again', async () => {
    const svc = service(makeSteam());
    await svc.syncWallpaperEngine();
    svc.ensureAssigned(['a', 'b']);
    svc.restoreDefaults();
    await svc.syncWallpaperEngine();
    for (const id of Object.values(svc.getAssignments()))
      expect(id.startsWith('builtin:')).toBe(true);
  });

  it('imports previews after consent and forgets them when turned off', async () => {
    const svc = service(makeSteam());
    svc.updatePreferences({ wallpaperEngineSync: true });
    const status = await svc.syncWallpaperEngine();
    expect(status.installed).toBe(true);
    expect(status.usable).toBe(2);
    const we = svc.listEntries().filter(e => e.source === 'wallpaper_engine');
    expect(we).toHaveLength(2);
    expect(await svc.readImage(we[0]!.id)).not.toBeNull();
    const cacheDir = join(root, 'state', 'wallpaper-cache');
    expect(readdirSync(cacheDir).length).toBe(2);

    svc.ensureAssigned(['a', 'b', 'c']);
    svc.updatePreferences({ wallpaperEngineSync: false });
    expect(svc.listEntries().every(e => e.source === 'builtin')).toBe(true);
    expect(readdirSync(cacheDir)).toEqual([]);
    for (const id of Object.values(svc.getAssignments()))
      expect(id.startsWith('builtin:')).toBe(true);
  });

  it('distributes wallpapers persistently with few repeats', () => {
    const ids = Array.from({ length: BUILTIN_WALLPAPERS.length }, (_, i) => `ws-${i}`);
    const svc = service();
    svc.ensureAssigned(ids);
    const first = svc.getAssignments();
    expect(new Set(Object.values(first)).size).toBe(BUILTIN_WALLPAPERS.length);
    // Persisted: a new instance keeps the same distribution.
    const again = service();
    expect(again.getAssignments()).toEqual(first);
    again.redistribute(ids);
    expect(new Set(Object.values(again.getAssignments())).size).toBe(BUILTIN_WALLPAPERS.length);
  });

  it('restores defaults to built-in wallpapers', async () => {
    const svc = service(makeSteam());
    svc.updatePreferences({ wallpaperEngineSync: true });
    await svc.syncWallpaperEngine();
    svc.redistribute(['x', 'y', 'z', 'w', 'v', 'u', 't', 's', 'r', 'q']);
    svc.restoreDefaults();
    for (const id of Object.values(svc.getAssignments()))
      expect(id.startsWith('builtin:')).toBe(true);
  });

  it('clamps capture preferences', () => {
    const svc = service();
    const p = svc.updatePreferences({
      liveCaptureFps: 99,
      liveCaptureMaxWidth: 10,
      frameTtlMinutes: 0,
    });
    expect(p.liveCaptureFps).toBe(15);
    expect(p.liveCaptureMaxWidth).toBe(480);
    expect(p.frameTtlMinutes).toBe(1);
  });
});
