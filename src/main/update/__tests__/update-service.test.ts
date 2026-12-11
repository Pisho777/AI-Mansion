import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UpdateInstallBlockers } from '@shared/types';
import {
  UpdateService,
  compareVersions,
  isAllowedFeedUrl,
  type UpdateServiceOptions,
  type UpdaterLike,
} from '../update-service';

class FakeUpdater implements UpdaterLike {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  allowPrerelease = true;
  allowDowngrade = true;
  feed: unknown = null;
  latest = '1.1.0';
  installed = false;
  listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  setFeedURL(options: unknown): void {
    this.feed = options;
  }
  checkForUpdates() {
    return Promise.resolve({ updateInfo: { version: this.latest, releaseNotes: 'notas' } });
  }
  downloadUpdate() {
    for (const l of this.listeners.get('update-downloaded') ?? []) l({ version: this.latest });
    return Promise.resolve([]);
  }
  quitAndInstall(): void {
    this.installed = true;
  }
  on(event: string, listener: (...args: unknown[]) => void) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return this;
  }
}

describe('update helpers', () => {
  it('accepts only https feeds or http on loopback', () => {
    expect(isAllowedFeedUrl('https://github.com/x/y/releases')).toBe(true);
    expect(isAllowedFeedUrl('http://127.0.0.1:8765/')).toBe(true);
    expect(isAllowedFeedUrl('http://localhost:8765/')).toBe(true);
    expect(isAllowedFeedUrl('http://example.com/')).toBe(false);
    expect(isAllowedFeedUrl('file:///C:/feed')).toBe(false);
    expect(isAllowedFeedUrl('not a url')).toBe(false);
  });

  it('compares versions including prereleases', () => {
    expect(compareVersions('1.0.1', '1.0.0')).toBe(1);
    expect(compareVersions('v1.2.0', '1.10.0')).toBe(-1);
    expect(compareVersions('1.0.0', '1.0.0-beta.1')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
  });
});

describe('UpdateService', () => {
  let dir: string;
  let updater: FakeUpdater;
  let blockers: UpdateInstallBlockers;
  let backups: number;
  let prepared: number;

  const make = (over: Partial<UpdateServiceOptions> = {}) =>
    new UpdateService({
      currentVersion: '1.0.0',
      isPackaged: true,
      configDir: dir,
      feedLabel: 'test',
      installDelayMs: 0,
      getUpdater: () => updater,
      getInstallBlockers: () => blockers,
      createPreUpdateBackup: () => {
        backups += 1;
        return Promise.resolve(join(dir, 'backup'));
      },
      prepareForInstall: () => {
        prepared += 1;
        return Promise.resolve();
      },
      ...over,
    });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'aim-update-'));
    updater = new FakeUpdater();
    blockers = {
      safeToInstall: true,
      reasons: [],
      activeTurnsCount: 0,
      runningTasksCount: 0,
      pendingApprovalsCount: 0,
    };
    backups = 0;
    prepared = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  it('is disabled in dev builds without a feed override and rejects insecure feeds', () => {
    expect(make({ isPackaged: false }).getStatus().phase).toBe('disabled');
    expect(make({ feedOverride: 'http://example.com/feed' }).getStatus().phase).toBe('disabled');
  });

  it('forces safe updater settings and never installs on quit implicitly', async () => {
    const svc = make({ feedOverride: 'http://127.0.0.1:9/' });
    await svc.checkNow();
    expect(updater.autoDownload).toBe(false);
    expect(updater.autoInstallOnAppQuit).toBe(false);
    expect(updater.allowDowngrade).toBe(false);
    expect(updater.feed).toEqual({ provider: 'generic', url: 'http://127.0.0.1:9/' });
  });

  it('checks, downloads and installs with a pre-update backup and a journal entry', async () => {
    const svc = make();
    expect((await svc.checkNow()).phase).toBe('available');
    expect((await svc.download()).phase).toBe('downloaded');
    const res = await svc.install();
    expect(res).toEqual({ ok: true, started: true });
    expect(backups).toBe(1);
    expect(prepared).toBe(1);
    expect(updater.installed).toBe(true);
    const journal = JSON.parse(readFileSync(join(dir, 'update-journal.json'), 'utf8')) as {
      fromVersion: string;
      toVersion: string;
      outcome: string;
    };
    expect(journal).toMatchObject({ fromVersion: '1.0.0', toVersion: '1.1.0', outcome: 'pending' });
  });

  it('refuses to install while work is running unless the user forces it', async () => {
    blockers = {
      safeToInstall: false,
      reasons: ['1 tarefa'],
      activeTurnsCount: 0,
      runningTasksCount: 1,
      pendingApprovalsCount: 0,
    };
    const svc = make();
    await svc.checkNow();
    await svc.download();
    const refused = await svc.install();
    expect(refused.started).toBe(false);
    expect(refused.blockers?.safeToInstall).toBe(false);
    expect(updater.installed).toBe(false);
    expect((await svc.install({ force: true })).started).toBe(true);
  });

  it('cancels the install when the pre-update backup fails', async () => {
    const svc = make({ createPreUpdateBackup: () => Promise.reject(new Error('disco cheio')) });
    await svc.checkNow();
    await svc.download();
    const res = await svc.install();
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/disco cheio/);
    expect(updater.installed).toBe(false);
    expect(existsSync(join(dir, 'update-journal.json'))).toBe(false);
  });

  it('reports no update for the same or older versions and honors skipped versions on auto checks', async () => {
    updater.latest = '1.0.0';
    expect((await make().checkNow()).phase).toBe('not_available');
    updater.latest = '1.1.0';
    const svc = make();
    svc.skipVersion('1.1.0');
    expect((await svc.checkNow(false)).phase).toBe('not_available');
    expect((await svc.checkNow(true)).phase).toBe('available');
  });

  it('reconciles a pending journal entry after the new version starts', () => {
    writeFileSync(
      join(dir, 'update-journal.json'),
      JSON.stringify({
        fromVersion: '1.0.0',
        toVersion: '1.1.0',
        startedAt: 1,
        backupPath: null,
        outcome: 'pending',
      })
    );
    const svc = make({ currentVersion: '1.1.0' });
    expect(svc.getStatus().lastUpdate?.outcome).toBe('succeeded');
  });
});
