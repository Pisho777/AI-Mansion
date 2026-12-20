/**
 * Workstation contracts — AI MANSION (WS-SYS-01)
 *
 * A workstation is a computer in the world. It is not the agent, the character or the
 * session: it is linked to them through the office presence (agent profile -> workstation)
 * and shows what the linked agent really does. Shared by Main, the bridge and the Renderer.
 */

/** Operational state of a station, derived from backend data only. */
export type WorkstationStatus =
  | 'free' // no agent linked
  | 'idle' // agent linked, connected, not working
  | 'working' // agent executing a task / turn
  | 'waiting_input' // agent waits for an answer from the Master
  | 'waiting_approval' // agent waits for a permission decision
  | 'error'
  | 'disconnected' // linked agent's provider is offline
  | 'maintenance'; // station disabled by the Master

/** What the Godot client shows on the screen, decided by distance and interaction. */
export type WorkstationDisplayMode = 'far' | 'near' | 'interactive';

/** Who drives the station's browser/window. */
export type WorkstationControlMode = 'agent' | 'observing' | 'master';

/** State of the frame source for a station. */
export type WorkstationCaptureStatus =
  | 'idle' // nothing requested
  | 'screenshots' // only the agent's own MCP screenshots
  | 'live' // live window capture running (interactive mode)
  | 'unavailable' // live capture asked but not possible (reason given)
  | 'stopped';

/** Where a frame came from. Never shown as live unless source is window_capture and fresh. */
export type WorkstationFrameSource = 'mcp_screenshot' | 'window_capture';

export interface WorkstationFrameMeta {
  frameId: string;
  workstationId: string;
  sessionId: string | null;
  agentId: string | null;
  sequence: number;
  capturedAt: number;
  width: number;
  height: number;
  format: 'png' | 'jpeg';
  byteLength: number;
  source: WorkstationFrameSource;
  /** Tool that produced it (e.g. mcp__playwright__browser_take_screenshot). */
  tool?: string;
  /** Page URL when the agent reported one. */
  url?: string;
}

/** A real agent action on its browser, as reported by the agent's tool calls. */
export type WorkstationActionKind =
  | 'navigate'
  | 'click'
  | 'double_click'
  | 'move'
  | 'scroll'
  | 'type'
  | 'key'
  | 'tab'
  | 'screenshot'
  | 'drag';

export interface WorkstationActionEvent {
  eventId: string;
  workstationId: string;
  sessionId: string | null;
  agentId: string | null;
  kind: WorkstationActionKind;
  timestamp: number;
  tool: string;
  toolCallId: string;
  /** Pixel coordinates in the space of the screenshot the agent was looking at. */
  x?: number;
  y?: number;
  /** Size of that coordinate space, when known (last frame of the session). */
  spaceWidth?: number;
  spaceHeight?: number;
  /** Navigation target. Query strings are dropped (they can carry tokens). */
  url?: string;
  /** Typed text is never forwarded: only its length. */
  textLength?: number;
}

export interface WorkstationView {
  workstationId: string;
  label: string;
  roomId: string | null;
  kind: 'office' | 'mansion' | 'builder';
  agentId: string | null; // organisational agent profile id
  agentName: string | null;
  characterId: string | null;
  departmentId: string | null; // channel / department
  departmentName: string | null;
  providerAdapterId: string | null;
  sessionId: string | null;
  taskId: string | null;
  taskTitle: string | null;
  workingDirectory: string | null;
  status: WorkstationStatus;
  displayMode: WorkstationDisplayMode;
  controlMode: WorkstationControlMode;
  captureStatus: WorkstationCaptureStatus;
  captureReason: string | null;
  wallpaperId: string;
  lastFrame: WorkstationFrameMeta | null;
  lastFrameTimestamp: number | null;
  lastActivityAt: number | null;
  capabilities: WorkstationCapabilities;
}

/** What the linked runtime really supports; the UI offers nothing beyond this. */
export interface WorkstationCapabilities {
  screenshots: boolean;
  liveCapture: boolean;
  takeControl: boolean;
  /** Human-readable limits shown in the station panel. */
  limitations: string[];
}

/** Station registered by the Godot client (ids are the world's own ids). */
export interface WorkstationRegistration {
  workstationId: string;
  label?: string;
  roomId?: string;
  kind?: 'office' | 'mansion' | 'builder';
  /** Other workstation ids that mean the same seat (e.g. builder desk id vs monitor id). */
  aliases?: string[];
}

// -------------------------------------------------------------------------- wallpapers

export type WallpaperSourceKind = 'builtin' | 'local' | 'wallpaper_engine';

export interface WallpaperEntry {
  id: string;
  name: string;
  source: WallpaperSourceKind;
  category: string;
  /** Built-in only: drawn by the Godot client from this spec. */
  spec?: BuiltinWallpaperSpec;
  /** Image wallpapers: size of the cached image served by the bridge. */
  width?: number;
  height?: number;
}

export interface BuiltinWallpaperSpec {
  id: string;
  style: 'horizon' | 'arches' | 'grid' | 'diagonal' | 'glow' | 'dots' | 'gradient';
  colors: [string, string, string];
}

export interface WallpaperEngineStatus {
  enabled: boolean;
  installed: boolean;
  installPath: string | null;
  libraryPaths: string[];
  found: number;
  usable: number;
  skipped: number;
  lastSyncAt: number | null;
  lastError: string | null;
}

export interface WorkstationPreferences {
  /** Off by default: turning it on is the user's consent to read the local WE library. */
  wallpaperEngineSync: boolean;
  /** Off = every station shows the built-in collection only. */
  customWallpapers: boolean;
  liveCaptureFps: number;
  liveCaptureMaxWidth: number;
  /** Agent screenshots kept in memory per station, then dropped. */
  frameTtlMinutes: number;
}

export interface WorkstationSettingsView {
  preferences: WorkstationPreferences;
  wallpaperEngine: WallpaperEngineStatus;
  wallpapers: { total: number; builtin: number; local: number; wallpaperEngine: number };
  localFolder: string;
  assignments: Record<string, string>;
}

// -------------------------------------------------------------------------- adapter signals

/**
 * Out-of-band signal from an adapter about the agent's browser. It never travels through the
 * agent event stream or the EventBus history: frames are large and only the workstation
 * service consumes them (adapter worker -> AdapterHost -> AdapterRegistry -> service).
 */
export type WorkstationSignal =
  | {
      kind: 'frame';
      adapterId: string;
      sessionId: string;
      toolCallId: string;
      tool: string;
      mediaType: string;
      /** base64 image bytes as the MCP tool returned them */
      data: string;
      timestamp: number;
      url?: string;
    }
  | {
      kind: 'action';
      adapterId: string;
      sessionId: string;
      toolCallId: string;
      tool: string;
      action: WorkstationActionKind;
      timestamp: number;
      x?: number;
      y?: number;
      url?: string;
      textLength?: number;
    }
  | {
      kind: 'process';
      adapterId: string;
      sessionId: string;
      pid: number | null;
      state: 'started' | 'exited';
      timestamp: number;
    }
  | {
      kind: 'hold';
      adapterId: string;
      sessionId: string;
      /** A browser tool call is waiting because the Master holds the station. */
      state: 'queued' | 'released' | 'expired';
      tool: string;
      timestamp: number;
    };
