import { describe, expect, it } from 'vitest';
import { listAgentWindows, pickBrowserWindow } from '../window-capture';

describe('window capture (agent process tree only)', () => {
  it('picks only browser windows, never consoles or other apps', () => {
    expect(
      pickBrowserWindow([
        { hwnd: '1', pid: 10, processName: 'node.exe', title: 'node' },
        { hwnd: '2', pid: 11, processName: 'WindowsTerminal.exe', title: 'Terminal' },
        { hwnd: '3', pid: 12, processName: 'chrome.exe', title: 'Example - Chromium' },
      ])?.hwnd
    ).toBe('3');
    expect(
      pickBrowserWindow([{ hwnd: '9', pid: 1, processName: 'Code.exe', title: 'Editor' }])
    ).toBeNull();
  });

  it.runIf(process.platform === 'win32')(
    'lists no window for a process tree without visible windows',
    async () => {
      // This test process has no top-level window of its own.
      expect(await listAgentWindows(process.pid)).toEqual([]);
    },
    30_000
  );

  it('refuses invalid pids', async () => {
    expect(await listAgentWindows(0)).toEqual([]);
    expect(await listAgentWindows(-5)).toEqual([]);
  });
});
