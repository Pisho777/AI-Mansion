/**
 * Browser signals from MCP tool calls — AI MANSION (WS-CAP-01)
 *
 * Reads what an agent really does in its browser from the tool calls it already makes:
 * screenshots returned by browser MCP tools (Playwright, Chrome DevTools, Claude in Chrome,
 * Puppeteer, other "browser" servers), navigations, clicks with coordinates, typing, scrolls.
 * Nothing is captured here: the images are the ones the MCP tool returned to the agent.
 *
 * Desktop tools (computer-use) are excluded on purpose: their screenshots show the whole
 * desktop, and the workstation must only show the agent's browser.
 *
 * The tracker can also hold the agent's browser tool permission requests while the Master
 * controls the station (mutual exclusion) and hand them back when control is returned.
 */

import type { WorkstationActionKind, WorkstationSignal } from '@shared/types';

/** Largest base64 image accepted from a tool result (about 6 MB of image bytes). */
export const MAX_FRAME_BASE64 = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

const BROWSER_SERVER_PATTERN =
  /^mcp__(?:[^_]*playwright[^_]*|chrome[-_]?devtools|claude[-_]in[-_]chrome|puppeteer|[^_]*browser[^_]*)__/i;
const DESKTOP_SERVER_PATTERN = /^mcp__(?:computer[-_]?use|desktop[^_]*|windows[-_]?mcp)__/i;

export function isDesktopTool(tool: string): boolean {
  return DESKTOP_SERVER_PATTERN.test(tool);
}

export function isBrowserTool(tool: string): boolean {
  return !isDesktopTool(tool) && BROWSER_SERVER_PATTERN.test(tool);
}

/** Keeps scheme, host and path. Query and fragment can carry tokens and are dropped. */
export function sanitizeUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.trim().length === 0) return undefined;
  try {
    const u = new URL(raw.trim());
    if (!['http:', 'https:', 'file:', 'about:'].includes(u.protocol)) return undefined;
    if (u.protocol === 'about:') return `about:${u.pathname}`;
    return `${u.protocol}//${u.host}${u.pathname}`.slice(0, 300);
  } catch {
    return undefined;
  }
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function coordPair(v: unknown): { x?: number; y?: number } {
  if (Array.isArray(v) && v.length >= 2) return { x: num(v[0]), y: num(v[1]) };
  return {};
}

export interface ParsedBrowserAction {
  action: WorkstationActionKind;
  x?: number;
  y?: number;
  url?: string;
  textLength?: number;
}

/**
 * Maps one browser tool call to the action it represents. Returns null for tools that do not
 * act on the page (snapshots, console reads...). Coordinates are only reported when the tool
 * call carries them: a click on an element reference has no position and none is invented.
 */
export function parseBrowserAction(tool: string, rawInput: unknown): ParsedBrowserAction | null {
  if (!isBrowserTool(tool)) return null;
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Record<
    string,
    unknown
  >;
  const name = tool.slice(tool.lastIndexOf('__') + 2).toLowerCase();

  // Claude in Chrome style "computer" tool: one tool, many actions.
  if (name === 'computer') {
    const act = String(input.action ?? '').toLowerCase();
    const pos = coordPair(input.coordinate);
    if (
      act === 'left_click' ||
      act === 'right_click' ||
      act === 'middle_click' ||
      act === 'triple_click'
    )
      return { action: 'click', ...pos };
    if (act === 'double_click') return { action: 'double_click', ...pos };
    if (act === 'mouse_move' || act === 'hover') return { action: 'move', ...pos };
    if (act === 'scroll' || act === 'scroll_to') return { action: 'scroll', ...pos };
    if (act === 'left_click_drag') return { action: 'drag', ...pos };
    if (act === 'type') return { action: 'type', textLength: String(input.text ?? '').length };
    if (act === 'key') return { action: 'key' };
    if (act === 'screenshot' || act === 'zoom') return { action: 'screenshot' };
    return null;
  }

  if (/navigate|goto|new_page|open_url/.test(name)) {
    const url = sanitizeUrl(input.url ?? input.href);
    return { action: 'navigate', url };
  }
  if (/navigate_back|go_back|go_forward/.test(name)) return { action: 'navigate' };
  if (/screenshot/.test(name)) return { action: 'screenshot' };
  if (/double_click|dblclick/.test(name)) {
    return { action: 'double_click', x: num(input.x), y: num(input.y) };
  }
  if (/click/.test(name)) {
    const pos = input.coordinate
      ? coordPair(input.coordinate)
      : { x: num(input.x), y: num(input.y) };
    return { action: 'click', ...pos };
  }
  if (/mouse_move|hover/.test(name)) {
    return { action: 'move', x: num(input.x), y: num(input.y) };
  }
  if (/drag/.test(name)) return { action: 'drag' };
  if (/scroll|mouse_wheel/.test(name))
    return { action: 'scroll', x: num(input.x), y: num(input.y) };
  if (/type|fill|press_key|keyboard/.test(name)) {
    const text =
      typeof input.text === 'string'
        ? input.text
        : typeof input.value === 'string'
          ? input.value
          : '';
    return /press_key|keyboard/.test(name) && !text
      ? { action: 'key' }
      : { action: 'type', textLength: text.length };
  }
  if (/tab|select_page|switch_page|close_page/.test(name)) return { action: 'tab' };
  return null;
}

export interface ExtractedImage {
  mediaType: string;
  data: string;
}

/**
 * Images inside a tool_result content: Anthropic blocks ({type:'image', source:{base64}})
 * and raw MCP blocks ({type:'image', data, mimeType}). Oversized or unknown types are skipped.
 */
export function extractImages(content: unknown): ExtractedImage[] {
  const out: ExtractedImage[] = [];
  const visit = (block: unknown, depth: number): void => {
    if (!block || typeof block !== 'object' || depth > 3) return;
    if (Array.isArray(block)) {
      for (const b of block) visit(b, depth + 1);
      return;
    }
    const b = block as Record<string, unknown>;
    if (b.type === 'image') {
      const src = (b.source && typeof b.source === 'object' ? b.source : b) as Record<
        string,
        unknown
      >;
      const data = typeof src.data === 'string' ? src.data : null;
      const mediaType = String(src.media_type ?? src.mimeType ?? src.mime_type ?? '').toLowerCase();
      if (data && data.length <= MAX_FRAME_BASE64 && ALLOWED_IMAGE_TYPES.has(mediaType)) {
        out.push({ mediaType: mediaType === 'image/jpg' ? 'image/jpeg' : mediaType, data });
      }
      return;
    }
    if (Array.isArray(b.content)) visit(b.content, depth + 1);
  };
  visit(content, 0);
  return out;
}

/** Text of a tool result, used to find the page URL Playwright prints after an action. */
function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map(b =>
        b && typeof b === 'object' && typeof (b as { text?: unknown }).text === 'string'
          ? (b as { text: string }).text
          : ''
      )
      .join('\n');
  }
  return '';
}

const PAGE_URL_PATTERN = /Page URL:\s*(\S+)/i;

interface HeldRequest {
  msg: Record<string, unknown>;
  tool: string;
  queuedAt: number;
}

/** Longest time a browser tool request waits for the Master before it is refused. */
export const MAX_HOLD_MS = 15 * 60 * 1000;

/**
 * Per-adapter tracker. Feed it every stream-json message of a session with observe();
 * it emits workstation signals and decides whether a control request must wait.
 */
export class BrowserSignalTracker {
  private readonly calls = new Map<string, { tool: string; sessionId: string }>();
  private readonly holds = new Map<string, { reason: string; since: number }>();
  private readonly held = new Map<string, HeldRequest[]>();
  private readonly lastUrl = new Map<string, string>();

  constructor(
    private readonly adapterId: () => string,
    private readonly emit: (signal: WorkstationSignal) => void
  ) {}

  /** Returns 'held' when the message is a browser permission request that must wait. */
  observe(sessionId: string, msg: Record<string, unknown>): 'held' | 'pass' {
    try {
      const type = msg.type;
      if (type === 'assistant') this.onAssistant(sessionId, msg);
      else if (type === 'user') this.onToolResults(sessionId, msg);
      else if (type === 'control_request') return this.onControlRequest(sessionId, msg);
    } catch {
      // Never let signal parsing break the agent's turn.
    }
    return 'pass';
  }

  processStarted(sessionId: string, pid: number | undefined): void {
    this.emit({
      kind: 'process',
      adapterId: this.adapterId(),
      sessionId,
      pid: typeof pid === 'number' ? pid : null,
      state: 'started',
      timestamp: Date.now(),
    });
  }

  processExited(sessionId: string): void {
    for (const [id, c] of this.calls) if (c.sessionId === sessionId) this.calls.delete(id);
    // A held request belongs to the process that asked; it cannot be answered any more.
    this.held.delete(sessionId);
    this.emit({
      kind: 'process',
      adapterId: this.adapterId(),
      sessionId,
      pid: null,
      state: 'exited',
      timestamp: Date.now(),
    });
  }

  isHeld(sessionId: string): boolean {
    return this.holds.has(sessionId);
  }

  /** Starts holding browser tool requests of a session. */
  hold(sessionId: string, reason: string): void {
    this.holds.set(sessionId, { reason, since: Date.now() });
  }

  /** Stops holding; returns the requests that waited, oldest first, to be processed now. */
  release(sessionId: string): Record<string, unknown>[] {
    this.holds.delete(sessionId);
    const queued = this.held.get(sessionId) ?? [];
    this.held.delete(sessionId);
    for (const q of queued) {
      this.emit({
        kind: 'hold',
        adapterId: this.adapterId(),
        sessionId,
        state: 'released',
        tool: q.tool,
        timestamp: Date.now(),
      });
    }
    return queued.map(q => q.msg);
  }

  /** Requests that waited longer than MAX_HOLD_MS, removed from the queue. */
  takeExpired(
    now = Date.now()
  ): Array<{ sessionId: string; msg: Record<string, unknown>; reason: string }> {
    const out: Array<{ sessionId: string; msg: Record<string, unknown>; reason: string }> = [];
    for (const [sessionId, list] of this.held) {
      const keep: HeldRequest[] = [];
      for (const q of list) {
        if (now - q.queuedAt > MAX_HOLD_MS) {
          out.push({ sessionId, msg: q.msg, reason: this.holds.get(sessionId)?.reason ?? '' });
          this.emit({
            kind: 'hold',
            adapterId: this.adapterId(),
            sessionId,
            state: 'expired',
            tool: q.tool,
            timestamp: now,
          });
        } else keep.push(q);
      }
      if (keep.length > 0) this.held.set(sessionId, keep);
      else this.held.delete(sessionId);
    }
    return out;
  }

  holdReason(sessionId: string): string | null {
    return this.holds.get(sessionId)?.reason ?? null;
  }

  private onAssistant(sessionId: string, msg: Record<string, unknown>): void {
    const inner = msg.message as { content?: Array<Record<string, unknown>> } | undefined;
    for (const block of inner?.content ?? []) {
      if (block.type !== 'tool_use') continue;
      const tool = typeof block.name === 'string' ? block.name : '';
      const toolCallId = typeof block.id === 'string' ? block.id : '';
      if (!tool || !toolCallId || !isBrowserTool(tool) || this.calls.has(toolCallId)) continue;
      this.calls.set(toolCallId, { tool, sessionId });
      const parsed = parseBrowserAction(tool, block.input);
      if (!parsed) continue;
      if (parsed.url) this.lastUrl.set(sessionId, parsed.url);
      this.emit({
        kind: 'action',
        adapterId: this.adapterId(),
        sessionId,
        toolCallId,
        tool,
        action: parsed.action,
        timestamp: Date.now(),
        x: parsed.x,
        y: parsed.y,
        url: parsed.url,
        textLength: parsed.textLength,
      });
    }
  }

  private onToolResults(sessionId: string, msg: Record<string, unknown>): void {
    const inner = msg.message as { content?: Array<Record<string, unknown>> } | undefined;
    for (const block of inner?.content ?? []) {
      if (block.type !== 'tool_result') continue;
      const toolCallId = typeof block.tool_use_id === 'string' ? block.tool_use_id : '';
      const call = this.calls.get(toolCallId);
      if (!call) continue;
      this.calls.delete(toolCallId);
      if (block.is_error) continue;
      const urlMatch = PAGE_URL_PATTERN.exec(resultText(block.content));
      const url = sanitizeUrl(urlMatch?.[1]);
      if (url) this.lastUrl.set(sessionId, url);
      for (const img of extractImages(block.content)) {
        this.emit({
          kind: 'frame',
          adapterId: this.adapterId(),
          sessionId,
          toolCallId,
          tool: call.tool,
          mediaType: img.mediaType,
          data: img.data,
          timestamp: Date.now(),
          url: this.lastUrl.get(sessionId),
        });
      }
    }
  }

  private onControlRequest(sessionId: string, msg: Record<string, unknown>): 'held' | 'pass' {
    if (!this.holds.has(sessionId)) return 'pass';
    const nested = (msg.request as Record<string, unknown> | undefined) ?? msg;
    if (nested.subtype !== 'can_use_tool') return 'pass';
    const tool = typeof nested.tool_name === 'string' ? nested.tool_name : '';
    if (!isBrowserTool(tool)) return 'pass';
    const list = this.held.get(sessionId) ?? [];
    list.push({ msg, tool, queuedAt: Date.now() });
    this.held.set(sessionId, list);
    this.emit({
      kind: 'hold',
      adapterId: this.adapterId(),
      sessionId,
      state: 'queued',
      tool,
      timestamp: Date.now(),
    });
    return 'held';
  }
}
