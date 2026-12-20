import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { OfficeAgentPresenceView } from '@shared/types';
import { WallpaperService } from '../wallpaper-service';
import { WorkstationService } from '../workstation-service';
import { createWorkstationRoutes, type WorkstationRouteContext } from '../workstation-routes';

function png(width: number, height: number): Buffer {
  const b = Buffer.alloc(32);
  b.writeUInt32BE(0x89504e47, 0);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ws-routes-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function setup() {
  const roster = [
    {
      profileId: 'p1',
      characterId: 'claude',
      characterName: 'Claude',
      displayName: 'Ilustrador',
      providerAdapterId: 'claude-main',
      providerKind: 'claude',
      workstationId: 'ws-1',
      sessionId: 's-1',
      connected: true,
      busy: false,
      operationalStatus: 'idle',
      worldActivity: 'idle',
      updatedAt: 1,
    } as unknown as OfficeAgentPresenceView,
  ];
  const wallpapers = new WallpaperService({ rootDir: root });
  const service = new WorkstationService({
    getRoster: () => roster,
    getProviderKind: () => 'claude',
    setHold: () => Promise.resolve(null),
    publish: () => undefined,
    wallpapers,
  });
  const routes = createWorkstationRoutes(service, wallpapers);
  const call = async (method: string, path: string, body: unknown = {}) => {
    const out: {
      status?: number;
      json?: Record<string, unknown>;
      bytes?: Buffer;
      headers?: Record<string, string>;
    } = {};
    const url = new URL(path, 'http://127.0.0.1');
    const ctx: WorkstationRouteContext = {
      method,
      pathname: url.pathname,
      url,
      readJson: () => Promise.resolve(body),
      sendJson: (status, data) => {
        out.status = status;
        out.json = data as Record<string, unknown>;
      },
      sendBytes: (status, _type, bytes, headers) => {
        out.status = status;
        out.bytes = bytes;
        out.headers = headers;
      },
    };
    const handled = await routes(ctx);
    return { handled, ...out };
  };
  return { service, call };
}

describe('workstation routes', () => {
  it('registers stations and validates input', async () => {
    const { call } = setup();
    const bad = await call('POST', '/v1/workstations/register', {
      stations: [{ workstationId: '../x' }],
    });
    expect(bad.status).toBe(400);
    const ok = await call('POST', '/v1/workstations/register', {
      stations: [{ workstationId: 'ws-1', label: 'Arte' }, { workstationId: 'ws-2' }],
    });
    expect(ok.status).toBe(200);
    expect((ok.json?.stations as unknown[]).length).toBe(2);
    expect(Object.keys(ok.json?.assignments as object)).toEqual(['ws-1', 'ws-2']);
  });

  it('serves frame bytes only for the station that owns them', async () => {
    const { service, call } = setup();
    await call('POST', '/v1/workstations/register', {
      stations: [{ workstationId: 'ws-1' }, { workstationId: 'ws-2' }],
    });
    expect((await call('GET', '/v1/workstations/ws-1/frame')).status).toBe(404);
    service.ingestSignal({
      kind: 'frame',
      adapterId: 'claude-main',
      sessionId: 's-1',
      toolCallId: 't',
      tool: 'mcp__playwright__browser_take_screenshot',
      mediaType: 'image/png',
      data: png(320, 200).toString('base64'),
      timestamp: 5,
    });
    const own = await call('GET', '/v1/workstations/ws-1/frame');
    expect(own.status).toBe(200);
    expect(own.headers?.['X-Frame-Source']).toBe('mcp_screenshot');
    expect(own.headers?.['X-Frame-Width']).toBe('320');
    const frameId = own.headers?.['X-Frame-Id'] ?? '';
    const other = await call('GET', `/v1/workstations/ws-2/frame?frameId=${frameId}`);
    expect(other.status).toBe(404);
  });

  it('rejects unknown modes and stations, and ignores other routes', async () => {
    const { call } = setup();
    await call('POST', '/v1/workstations/register', { stations: [{ workstationId: 'ws-1' }] });
    expect((await call('POST', '/v1/workstations/ws-1/view', { mode: 'spy' })).status).toBe(400);
    expect((await call('POST', '/v1/workstations/nope/view', { mode: 'near' })).status).toBe(404);
    expect((await call('POST', '/v1/workstations/ws-1/view', { mode: 'near' })).status).toBe(200);
    expect((await call('GET', '/v1/sessions')).handled).toBe(false);
  });
});
