import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfficeAgentPresenceView, WorkstationSignal } from '@shared/types';
import {
  BrowserSignalTracker,
  extractImages,
  parseBrowserAction,
  sanitizeUrl,
} from '../../adapters/browser-signals';
import { ScreenFrameCache, readImageSize } from '../frame-cache';
import { WallpaperService } from '../wallpaper-service';
import {
  WorkstationService,
  type LiveCaptureController,
  type WorkstationServiceDeps,
} from '../workstation-service';

/** Minimal valid PNG header (IHDR with the given size); enough for readImageSize. */
function png(width: number, height: number, salt = 0): Buffer {
  const b = Buffer.alloc(40);
  b.writeUInt32BE(0x89504e47, 0);
  b.writeUInt32BE(0x0d0a1a0a, 4);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  b[39] = salt;
  return b;
}

function agent(overrides: Partial<OfficeAgentPresenceView> = {}): OfficeAgentPresenceView {
  return {
    profileId: 'p-ilustrador',
    characterId: 'claude',
    characterName: 'Claude',
    displayName: 'Ilustrador',
    providerAdapterId: 'claude-main',
    providerKind: 'claude',
    roleId: null,
    roleName: null,
    roleCategory: null,
    isCeo: false,
    channelId: 'arte',
    channelName: 'Arte',
    workstationId: 'ws-arte-1',
    assignedFloor: 1,
    assignedBuildingId: null,
    activeProjectId: null,
    activeProjectName: null,
    activeTaskId: 't-1',
    activeTaskTitle: 'Capa do vídeo',
    workflowStepKey: null,
    taskStatus: null,
    reviewStatus: null,
    handoffStatus: null,
    operationalStatus: 'working',
    worldActivity: 'executing_at_desk',
    targetZoneType: 'desk',
    targetRoomHint: null,
    waitingForProfileId: null,
    waitingReason: null,
    sessionId: 's-1',
    connected: true,
    busy: true,
    availability: 'available',
    lastError: null,
    updatedAt: 1000,
    ...overrides,
  };
}

let root: string;
let roster: OfficeAgentPresenceView[];
let published: Array<{ type: string; payload: Record<string, unknown> }>;

function makeService(extra: Partial<WorkstationServiceDeps> = {}): WorkstationService {
  const wallpapers = new WallpaperService({ rootDir: root });
  const deps: WorkstationServiceDeps = {
    getRoster: () => roster,
    getProviderKind: () => 'claude',
    setHold: vi.fn(() => Promise.resolve({ held: true, released: 0 })),
    publish: (type, payload) => published.push({ type, payload }),
    wallpapers,
    platform: 'win32',
    ...extra,
  };
  const svc = new WorkstationService(deps);
  svc.registerStations([
    { workstationId: 'ws-arte-1', label: 'Arte 1', roomId: 'arte' },
    { workstationId: 'ws-arte-2', label: 'Arte 2', roomId: 'arte' },
  ]);
  return svc;
}

function frameSignal(sessionId: string, bytes: Buffer, toolCallId = 'tc-1'): WorkstationSignal {
  return {
    kind: 'frame',
    adapterId: 'claude-main',
    sessionId,
    toolCallId,
    tool: 'mcp__playwright__browser_take_screenshot',
    mediaType: 'image/png',
    data: bytes.toString('base64'),
    timestamp: 2000,
  };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ws-svc-'));
  roster = [agent()];
  published = [];
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('browser signals', () => {
  it('maps browser tool calls to real actions only', () => {
    expect(
      parseBrowserAction('mcp__claude-in-chrome__computer', {
        action: 'left_click',
        coordinate: [120, 44],
      })
    ).toEqual({ action: 'click', x: 120, y: 44 });
    // A click on an element ref has no position, and none is invented.
    const refClick = parseBrowserAction('mcp__playwright__browser_click', { ref: 'e12' });
    expect(refClick?.action).toBe('click');
    expect(refClick?.x).toBeUndefined();
    expect(parseBrowserAction('mcp__playwright__browser_type', { text: 'segredo123' })).toEqual({
      action: 'type',
      textLength: 10,
    });
    expect(parseBrowserAction('mcp__computer-use__left_click', { coordinate: [1, 2] })).toBeNull();
    expect(parseBrowserAction('Bash', { command: 'ls' })).toBeNull();
  });

  it('drops query strings and fragments from urls', () => {
    expect(sanitizeUrl('https://site.com/login?token=abc#x')).toBe('https://site.com/login');
    expect(sanitizeUrl('javascript:alert(1)')).toBeUndefined();
  });

  it('extracts MCP image blocks', () => {
    const img = png(10, 10).toString('base64');
    const out = extractImages([
      { type: 'text', text: 'ok' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: img } },
      { type: 'image', data: img, mimeType: 'image/jpeg' },
    ]);
    expect(out).toHaveLength(2);
  });

  it('emits actions and frames from a stream-json turn and holds browser permission requests', () => {
    const signals: WorkstationSignal[] = [];
    const tracker = new BrowserSignalTracker(
      () => 'claude-main',
      s => signals.push(s)
    );
    tracker.observe('s-1', {
      type: 'assistant',
      message: {
        content: [
          {
            type: 'tool_use',
            id: 'tc-9',
            name: 'mcp__playwright__browser_navigate',
            input: { url: 'https://example.com/a?b=c' },
          },
        ],
      },
    });
    tracker.observe('s-1', {
      type: 'user',
      message: {
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'tc-9',
            content: [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: 'image/png',
                  data: png(4, 4).toString('base64'),
                },
              },
            ],
          },
        ],
      },
    });
    expect(signals.map(s => s.kind)).toEqual(['action', 'frame']);
    expect(signals[0]).toMatchObject({ action: 'navigate', url: 'https://example.com/a' });

    const request = {
      type: 'control_request',
      request_id: 'r1',
      request: { subtype: 'can_use_tool', tool_name: 'mcp__playwright__browser_click', input: {} },
    };
    expect(tracker.observe('s-1', request)).toBe('pass');
    tracker.hold('s-1', 'Master no controle');
    expect(tracker.observe('s-1', request)).toBe('held');
    // Non-browser tools are never held.
    expect(
      tracker.observe('s-1', {
        type: 'control_request',
        request: { subtype: 'can_use_tool', tool_name: 'Bash' },
      })
    ).toBe('pass');
    expect(tracker.release('s-1')).toEqual([request]);
    expect(tracker.isHeld('s-1')).toBe(false);
  });

  it('expires requests held for too long', () => {
    const tracker = new BrowserSignalTracker(
      () => 'a',
      () => undefined
    );
    tracker.hold('s', 'x');
    tracker.observe('s', {
      type: 'control_request',
      request: { subtype: 'can_use_tool', tool_name: 'mcp__playwright__browser_click' },
    });
    expect(tracker.takeExpired(Date.now())).toHaveLength(0);
    expect(tracker.takeExpired(Date.now() + 16 * 60_000)).toHaveLength(1);
  });
});

describe('ScreenFrameCache', () => {
  it('dedups identical frames, expires by TTL and caps memory', () => {
    let now = 0;
    const cache = new ScreenFrameCache({ ttlMs: 60_000, maxTotalBytes: 100, now: () => now });
    const input = {
      bytes: png(2, 2),
      format: 'png' as const,
      width: 2,
      height: 2,
      source: 'mcp_screenshot' as const,
      sessionId: 's',
      agentId: 'a',
    };
    const first = cache.put('k1', input);
    expect(first?.meta.sequence).toBe(1);
    expect(cache.put('k1', input)).toBeNull();
    expect(cache.put('k1', { ...input, bytes: png(2, 2, 1) })?.meta.sequence).toBe(2);
    cache.put('k2', { ...input, bytes: png(2, 2, 2) });
    cache.put('k3', { ...input, bytes: png(2, 2, 3) });
    expect(cache.stats().bytes).toBeLessThanOrEqual(100);
    expect(cache.get('k1')).toBeNull(); // oldest evicted
    now = 120_000;
    expect(cache.get('k3')).toBeNull();
  });

  it('reads png and jpeg sizes from headers', () => {
    expect(readImageSize(png(800, 600))).toEqual({ format: 'png', width: 800, height: 600 });
    expect(readImageSize(Buffer.from('nope nope nope nope nope nope'))).toBeNull();
  });
});

describe('WorkstationService', () => {
  it('derives station status from the real roster', () => {
    const svc = makeService();
    expect(svc.getStation('ws-arte-1')?.status).toBe('working');
    expect(svc.getStation('ws-arte-2')?.status).toBe('free');
    roster = [
      agent({
        busy: false,
        operationalStatus: 'waiting_approval',
        worldActivity: 'waiting_master_approval',
      }),
    ];
    expect(svc.getStation('ws-arte-1')?.status).toBe('waiting_approval');
    roster = [agent({ connected: false })];
    expect(svc.getStation('ws-arte-1')?.status).toBe('disconnected');
    svc.setMaintenance('ws-arte-2', true);
    expect(svc.getStation('ws-arte-2')?.status).toBe('maintenance');
  });

  it('binds MCP screenshots to the agent station and never to another one', () => {
    const svc = makeService();
    svc.ingestSignal(frameSignal('s-1', png(1280, 720)));
    const frame = svc.getFrame('ws-arte-1');
    expect(frame?.meta.source).toBe('mcp_screenshot');
    expect(frame?.meta.width).toBe(1280);
    expect(svc.getFrame('ws-arte-2')).toBeNull();
    // Another station cannot fetch the frame even knowing its id.
    expect(svc.getFrame('ws-arte-2', frame!.meta.frameId)).toBeNull();
    expect(published.some(p => p.type === 'workstation.frame')).toBe(true);
    // No base64 in frequent events.
    const ev = published.find(p => p.type === 'workstation.frame')!;
    expect(JSON.stringify(ev.payload)).not.toContain(
      png(1280, 720).toString('base64').slice(0, 30)
    );
  });

  it('ignores frames from unknown sessions when the owner is ambiguous', () => {
    roster = [agent(), agent({ profileId: 'p-2', workstationId: 'ws-arte-2', sessionId: 's-2' })];
    const svc = makeService();
    svc.ingestSignal(frameSignal('s-unknown', png(10, 10)));
    expect(svc.getFrame('ws-arte-1')).toBeNull();
    expect(svc.getFrame('ws-arte-2')).toBeNull();
  });

  it('publishes real actions once, with coordinate space from the screenshot', () => {
    const svc = makeService();
    svc.ingestSignal(frameSignal('s-1', png(1280, 720)));
    const action: WorkstationSignal = {
      kind: 'action',
      adapterId: 'claude-main',
      sessionId: 's-1',
      toolCallId: 'tc-2',
      tool: 'mcp__claude-in-chrome__computer',
      action: 'click',
      x: 640,
      y: 360,
      timestamp: 3000,
    };
    svc.ingestSignal(action);
    svc.ingestSignal(action); // duplicate
    const actions = published.filter(p => p.type === 'workstation.action');
    expect(actions).toHaveLength(1);
    expect(actions[0]!.payload.event).toMatchObject({
      workstationId: 'ws-arte-1',
      x: 640,
      spaceWidth: 1280,
      spaceHeight: 720,
    });
  });

  it('explains honestly when live capture is not possible', async () => {
    const svc = makeService(); // no capture controller
    const view = await svc.setDisplayMode('ws-arte-1', 'interactive');
    expect(view?.captureStatus).toBe('screenshots');
    expect(view?.capabilities.takeControl).toBe(false);
    const res = await svc.control('ws-arte-1', 'take');
    expect(res.ok).toBe(false);
  });

  it('runs one live capture at a time and takes/returns control with a real hold', async () => {
    const started: string[] = [];
    const stopped: string[] = [];
    const capture: LiveCaptureController = {
      start: opts => {
        started.push(opts.key);
        opts.onFrame(Buffer.from([0xff, 0xd8, 1, 2, 3]), 640, 360);
        return Promise.resolve({ ok: true, windowTitle: 'Chromium' });
      },
      stop: key => stopped.push(key),
      focus: () => Promise.resolve(true),
      stopAll: () => undefined,
    };
    const setHold = vi.fn(() => Promise.resolve({ held: true, released: 2 }));
    roster = [agent(), agent({ profileId: 'p-2', workstationId: 'ws-arte-2', sessionId: 's-2' })];
    const svc = makeService({ capture, setHold });
    svc.ingestSignal({
      kind: 'process',
      adapterId: 'claude-main',
      sessionId: 's-1',
      pid: 111,
      state: 'started',
      timestamp: 1,
    });
    svc.ingestSignal({
      kind: 'process',
      adapterId: 'claude-main',
      sessionId: 's-2',
      pid: 222,
      state: 'started',
      timestamp: 1,
    });

    const v1 = await svc.setDisplayMode('ws-arte-1', 'interactive');
    expect(v1?.captureStatus).toBe('live');
    expect(svc.getFrame('ws-arte-1')?.meta.source).toBe('window_capture');

    const taken = await svc.control('ws-arte-1', 'take');
    expect(taken.ok).toBe(true);
    expect(taken.view?.controlMode).toBe('master');
    expect(setHold).toHaveBeenCalledWith('claude-main', 's-1', true, expect.any(String));

    // Opening another station ends the first one (and gives control back).
    await svc.setDisplayMode('ws-arte-2', 'interactive');
    expect(setHold).toHaveBeenCalledWith('claude-main', 's-1', false);
    expect(svc.getStation('ws-arte-1')?.controlMode).toBe('agent');
    expect(stopped).toContain('capture:ws-arte-1');
    expect(started).toEqual(['capture:ws-arte-1', 'capture:ws-arte-2']);
    // The capture frame of station 1 was dropped right away.
    expect(svc.getFrame('ws-arte-1')).toBeNull();
  });

  it('refuses control when the runtime cannot pause the agent', async () => {
    const capture: LiveCaptureController = {
      start: () => Promise.resolve({ ok: true }),
      stop: () => undefined,
      focus: () => Promise.resolve(true),
      stopAll: () => undefined,
    };
    roster = [agent({ providerKind: 'codex', providerAdapterId: 'codex-main' })];
    const svc = makeService({ capture, getProviderKind: () => 'codex' });
    const res = await svc.control('ws-arte-1', 'take');
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/screenshots|pausar/);
  });

  it('stops all capture and forgets frames immediately', () => {
    const svc = makeService();
    svc.ingestSignal(frameSignal('s-1', png(10, 10)));
    expect(svc.getFrame('ws-arte-1')).not.toBeNull();
    svc.stopAllCapture();
    expect(svc.getFrame('ws-arte-1')).toBeNull();
  });
});
