/**
 * WorkstationManager — AI MANSION (WS-SYS-01)
 *
 * Registry and state of the computers in the world, joined with the office presence
 * (agent profile -> workstation) so each station knows its agent, character, department,
 * session and task. It receives the agents' real browser signals (screenshots and actions
 * from their MCP tools), keeps the newest frame per stream, decides which station may run a
 * live window capture (one at a time by default) and coordinates "observe" / "take control".
 *
 * Godot never talks to processes: it registers stations, reports the display mode it needs
 * (far / near / interactive) and fetches frames over the authenticated loopback bridge.
 * Events for Godot go out as transient bridge events (not kept in the recovery buffer).
 */

import type {
  OfficeAgentPresenceView,
  WorkstationActionEvent,
  WorkstationCapabilities,
  WorkstationCaptureStatus,
  WorkstationControlMode,
  WorkstationDisplayMode,
  WorkstationFrameMeta,
  WorkstationRegistration,
  WorkstationSignal,
  WorkstationStatus,
  WorkstationView,
} from '@shared/types';
import { generateUUID } from '@shared/utils';
import { ScreenFrameCache, readImageSize, type CachedFrame } from './frame-cache';
import type { WallpaperService } from './wallpaper-service';

/** Providers whose adapter can really pause the agent's browser actions (see setWorkstationHold). */
export const HOLD_CAPABLE_PROVIDERS = new Set(['claude']);
/** Providers whose adapter reads screenshots/actions from MCP browser tool calls. */
export const SCREENSHOT_CAPABLE_PROVIDERS = new Set(['claude']);

export interface LiveCaptureStartResult {
  ok: boolean;
  reason?: string;
  windowTitle?: string;
}

/** Window capture of the agent's own browser window (Electron implementation in window-capture.ts). */
export interface LiveCaptureController {
  start(options: {
    key: string;
    pid: number;
    fps: number;
    maxWidth: number;
    onFrame: (jpeg: Buffer, width: number, height: number) => void;
    onStop: (reason: string) => void;
  }): Promise<LiveCaptureStartResult>;
  stop(key: string): void;
  focus(key: string): Promise<boolean>;
  stopAll(): void;
}

export interface WorkstationPublishMeta {
  agentId?: string | null;
  characterId?: string | null;
  sessionId?: string | null;
}

export interface WorkstationServiceDeps {
  getRoster: () => OfficeAgentPresenceView[];
  getProviderKind: (adapterId: string) => string;
  setHold: (
    adapterId: string,
    sessionId: string,
    hold: boolean,
    reason?: string
  ) => Promise<{ held: boolean; released: number } | null>;
  /** Character that owns a Mansion session (sessions table), to bind frames to a station. */
  resolveSessionCharacter?: (sessionId: string) => string | null;
  /** Agent working folder for the station panel. */
  getWorkingDirectory?: (profileId: string) => string | null;
  publish: (
    eventType:
      | 'workstation.status_changed'
      | 'workstation.frame'
      | 'workstation.action'
      | 'workstation.capture'
      | 'workstation.control'
      | 'workstation.wallpapers_changed',
    payload: Record<string, unknown>,
    meta?: WorkstationPublishMeta
  ) => void;
  wallpapers: WallpaperService;
  capture?: LiveCaptureController;
  now?: () => number;
  /** Defaults to process.platform (window capture exists only on Windows). */
  platform?: NodeJS.Platform;
}

interface StationRecord {
  reg: Required<Pick<WorkstationRegistration, 'workstationId'>> & WorkstationRegistration;
  displayMode: WorkstationDisplayMode;
  controlMode: WorkstationControlMode;
  captureStatus: WorkstationCaptureStatus;
  captureReason: string | null;
  maintenance: boolean;
  lastStatus: WorkstationStatus | null;
  lastActivityAt: number | null;
  /** Adapter/session the Master currently holds (to release exactly that). */
  heldSession: { adapterId: string; sessionId: string } | null;
}

export interface ControlResult {
  ok: boolean;
  view: WorkstationView | null;
  message: string;
}

export class WorkstationService {
  readonly frames: ScreenFrameCache;
  private readonly deps: WorkstationServiceDeps;
  private readonly now: () => number;
  private readonly stations = new Map<string, StationRecord>();
  /** alias id (e.g. builder desk) -> station id */
  private readonly aliases = new Map<string, string>();
  /** Mansion session -> organisational profile, learned from the roster (isolation). */
  private readonly sessionOwners = new Map<string, string>();
  /** Running agent turn processes: `${adapterId}:${sessionId}` -> pid */
  private readonly processes = new Map<string, number>();
  /** Newest MCP screenshot stream per profile: profileId -> stream key */
  private readonly lastStreamByProfile = new Map<string, string>();
  private readonly seenActions = new Set<string>();
  private liveStationId: string | null = null;

  constructor(deps: WorkstationServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    const prefs = deps.wallpapers.getPreferences();
    this.frames = new ScreenFrameCache({ ttlMs: prefs.frameTtlMinutes * 60_000, now: this.now });
  }

  // ---------------------------------------------------------------- registry

  registerStations(regs: WorkstationRegistration[]): WorkstationView[] {
    const ids: string[] = [];
    for (const raw of regs) {
      const id = raw.workstationId.trim();
      if (!id) continue;
      ids.push(id);
      const existing = this.stations.get(id);
      const reg = { ...raw, workstationId: id };
      if (existing) existing.reg = reg;
      else {
        this.stations.set(id, {
          reg,
          displayMode: 'far',
          controlMode: 'agent',
          captureStatus: 'idle',
          captureReason: null,
          maintenance: false,
          lastStatus: null,
          lastActivityAt: null,
          heldSession: null,
        });
      }
      for (const alias of raw.aliases ?? []) if (alias && alias !== id) this.aliases.set(alias, id);
    }
    this.deps.wallpapers.ensureAssigned(ids);
    this.learnSessionOwners();
    return this.listStations();
  }

  listStations(): WorkstationView[] {
    const roster = this.deps.getRoster();
    return [...this.stations.keys()]
      .map(id => this.buildView(id, roster))
      .filter((v): v is WorkstationView => v !== null);
  }

  getStation(id: string): WorkstationView | null {
    return this.buildView(this.resolveId(id), this.deps.getRoster());
  }

  setMaintenance(id: string, on: boolean): WorkstationView | null {
    const st = this.stations.get(this.resolveId(id));
    if (!st) return null;
    st.maintenance = on;
    return this.publishStatus(st.reg.workstationId, true);
  }

  /** Office presence changed: refresh owners and publish stations whose status changed. */
  onRosterUpdated(): void {
    this.learnSessionOwners();
    for (const id of this.stations.keys()) this.publishStatus(id, false);
  }

  // ---------------------------------------------------------------- display & capture

  async setDisplayMode(id: string, mode: WorkstationDisplayMode): Promise<WorkstationView | null> {
    const stationId = this.resolveId(id);
    const st = this.stations.get(stationId);
    if (!st) return null;
    if (mode === 'interactive') {
      if (this.liveStationId && this.liveStationId !== stationId) {
        // One heavy capture by default: the previous station goes back to "near".
        await this.endInteraction(this.liveStationId, 'near');
      }
      st.displayMode = 'interactive';
      if (st.controlMode === 'agent') st.controlMode = 'observing';
      await this.startLive(stationId);
    } else {
      if (st.displayMode === 'interactive') await this.endInteraction(stationId, mode);
      st.displayMode = mode;
    }
    return this.publishStatus(stationId, true);
  }

  private async startLive(stationId: string): Promise<void> {
    const st = this.stations.get(stationId);
    if (!st) return;
    const view = this.getStation(stationId);
    const binding = this.binding(stationId);
    const caps = view?.capabilities;
    this.liveStationId = stationId;
    if (!binding) {
      this.setCapture(st, 'unavailable', 'Nenhum agente está associado a esta estação.');
      return;
    }
    const pid = binding.sessionId
      ? this.processes.get(`${binding.adapterId}:${binding.sessionId}`)
      : undefined;
    if (!this.deps.capture || !caps?.liveCapture) {
      this.setCapture(
        st,
        caps?.screenshots ? 'screenshots' : 'unavailable',
        caps?.screenshots
          ? 'Captura ao vivo indisponível: mostrando os screenshots que o próprio agente tira.'
          : 'Este agente não fornece screenshots do navegador.'
      );
      return;
    }
    if (!pid) {
      this.setCapture(
        st,
        caps.screenshots ? 'screenshots' : 'unavailable',
        'O agente não está executando agora: não há janela dele para capturar. Mostrando o último screenshot, se houver.'
      );
      return;
    }
    const prefs = this.deps.wallpapers.getPreferences();
    const key = ScreenFrameCache.captureKey(stationId);
    const result = await this.deps.capture.start({
      key,
      pid,
      fps: prefs.liveCaptureFps,
      maxWidth: prefs.liveCaptureMaxWidth,
      onFrame: (jpeg, width, height) => this.ingestLiveFrame(stationId, jpeg, width, height),
      onStop: reason => {
        const s = this.stations.get(stationId);
        if (!s || s.captureStatus !== 'live') return;
        this.setCapture(s, caps.screenshots ? 'screenshots' : 'stopped', reason);
        this.publishStatus(stationId, true);
      },
    });
    if (this.liveStationId !== stationId || st.displayMode !== 'interactive') {
      this.deps.capture.stop(key);
      return;
    }
    if (result.ok)
      this.setCapture(st, 'live', result.windowTitle ? `Janela: ${result.windowTitle}` : null);
    else
      this.setCapture(
        st,
        caps.screenshots ? 'screenshots' : 'unavailable',
        result.reason ?? 'Captura recusada.'
      );
  }

  private async endInteraction(stationId: string, nextMode: WorkstationDisplayMode): Promise<void> {
    const st = this.stations.get(stationId);
    if (!st) return;
    if (st.controlMode === 'master')
      await this.releaseControl(stationId, 'Encerrou a visualização.');
    st.controlMode = 'agent';
    st.displayMode = nextMode;
    this.deps.capture?.stop(ScreenFrameCache.captureKey(stationId));
    this.frames.drop(ScreenFrameCache.captureKey(stationId));
    if (this.liveStationId === stationId) this.liveStationId = null;
    this.setCapture(st, 'stopped', null);
    this.publishStatus(stationId, true);
  }

  private setCapture(
    st: StationRecord,
    status: WorkstationCaptureStatus,
    reason: string | null
  ): void {
    st.captureStatus = status;
    st.captureReason = reason;
    const b = this.binding(st.reg.workstationId);
    this.deps.publish(
      'workstation.capture',
      { workstationId: st.reg.workstationId, captureStatus: status, reason },
      { agentId: b?.adapterId ?? null, sessionId: b?.sessionId ?? null }
    );
  }

  private ingestLiveFrame(stationId: string, jpeg: Buffer, width: number, height: number): void {
    const st = this.stations.get(stationId);
    if (!st || st.displayMode !== 'interactive' || this.liveStationId !== stationId) return;
    const b = this.binding(stationId);
    const frame = this.frames.put(ScreenFrameCache.captureKey(stationId), {
      bytes: jpeg,
      format: 'jpeg',
      width,
      height,
      source: 'window_capture',
      sessionId: b?.sessionId ?? null,
      agentId: b?.adapterId ?? null,
    });
    if (frame) this.publishFrame(stationId, frame);
  }

  // ---------------------------------------------------------------- control

  async control(
    id: string,
    action: 'observe' | 'take' | 'release' | 'end'
  ): Promise<ControlResult> {
    const stationId = this.resolveId(id);
    const st = this.stations.get(stationId);
    if (!st) return { ok: false, view: null, message: 'Estação desconhecida.' };
    if (action === 'observe') {
      if (st.controlMode === 'master') await this.releaseControl(stationId, 'Voltou a observar.');
      await this.setDisplayMode(stationId, 'interactive');
      st.controlMode = 'observing';
      return {
        ok: true,
        view: this.publishStatus(stationId, true),
        message: 'Observando sem interferir no agente.',
      };
    }
    if (action === 'end') {
      await this.endInteraction(stationId, 'near');
      return { ok: true, view: this.getStation(stationId), message: 'Visualização encerrada.' };
    }
    if (action === 'release') {
      const msg = await this.releaseControl(stationId, 'O Master devolveu o controle.');
      return { ok: true, view: this.publishStatus(stationId, true), message: msg };
    }
    return this.takeControl(stationId);
  }

  private async takeControl(stationId: string): Promise<ControlResult> {
    const st = this.stations.get(stationId)!;
    const view = this.getStation(stationId);
    const b = this.binding(stationId);
    this.deps.publish(
      'workstation.control',
      { workstationId: stationId, state: 'requested' },
      { agentId: b?.adapterId }
    );
    const deny = (message: string): ControlResult => {
      this.deps.publish(
        'workstation.control',
        { workstationId: stationId, state: 'denied', controlMode: st.controlMode, message },
        { agentId: b?.adapterId }
      );
      return { ok: false, view: this.getStation(stationId), message };
    };
    if (!view || !b) return deny('Nenhum agente está associado a esta estação.');
    if (!view.capabilities.takeControl) {
      return deny(
        view.capabilities.limitations[0] ??
          'Este agente não permite assumir o controle com segurança.'
      );
    }
    if (st.displayMode !== 'interactive') await this.setDisplayMode(stationId, 'interactive');
    if (st.captureStatus !== 'live') {
      return deny('Não há uma janela do agente aberta para controlar agora.');
    }
    if (b.sessionId) {
      try {
        const res = await this.deps.setHold(
          b.adapterId,
          b.sessionId,
          true,
          'O Master assumiu o controle desta estação.'
        );
        if (!res?.held) return deny('O agente não pôde ser pausado; o controle não foi assumido.');
        st.heldSession = { adapterId: b.adapterId, sessionId: b.sessionId };
      } catch (err) {
        return deny(
          `O agente não pôde ser pausado: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
    st.controlMode = 'master';
    const focused =
      (await this.deps.capture?.focus(ScreenFrameCache.captureKey(stationId))) ?? false;
    const message = focused
      ? 'Controle do Master: a janela real do agente está na frente. As ações de navegador do agente aguardam até você devolver.'
      : 'Controle do Master ativo, mas a janela do agente não pôde ser trazida para frente.';
    this.deps.publish(
      'workstation.control',
      { workstationId: stationId, state: 'granted', controlMode: 'master', message },
      { agentId: b.adapterId, sessionId: b.sessionId }
    );
    return { ok: true, view: this.publishStatus(stationId, true), message };
  }

  private async releaseControl(stationId: string, why: string): Promise<string> {
    const st = this.stations.get(stationId);
    if (!st || st.controlMode !== 'master') return 'O Master não estava no controle.';
    const held = st.heldSession;
    st.heldSession = null;
    st.controlMode = st.displayMode === 'interactive' ? 'observing' : 'agent';
    let released = 0;
    if (held) {
      try {
        released = (await this.deps.setHold(held.adapterId, held.sessionId, false))?.released ?? 0;
      } catch {
        // The turn may have ended meanwhile; nothing is waiting any more.
      }
    }
    const message =
      released > 0
        ? `${why} O agente retomou ${released} ação(ões) que aguardavam.`
        : `${why} O agente voltou a controlar a estação.`;
    this.deps.publish(
      'workstation.control',
      { workstationId: stationId, state: 'released', controlMode: st.controlMode, message },
      { agentId: held?.adapterId, sessionId: held?.sessionId }
    );
    return message;
  }

  // ---------------------------------------------------------------- frames

  /** Frame for a station, from its own streams only (no station can read another's frames). */
  getFrame(id: string, frameId?: string): CachedFrame | null {
    const stationId = this.resolveId(id);
    if (!this.stations.has(stationId)) return null;
    const keys = this.streamKeysFor(stationId);
    if (frameId) return this.frames.findById(keys, frameId);
    let best: CachedFrame | null = null;
    for (const key of keys) {
      const f = this.frames.get(key);
      if (f && (!best || f.meta.capturedAt > best.meta.capturedAt)) best = f;
    }
    return best;
  }

  private streamKeysFor(stationId: string): string[] {
    const keys = [ScreenFrameCache.captureKey(stationId)];
    const b = this.binding(stationId);
    if (b?.sessionId) keys.push(ScreenFrameCache.sessionKey(b.adapterId, b.sessionId));
    if (b) {
      const last = this.lastStreamByProfile.get(b.profileId);
      if (last && !keys.includes(last)) keys.push(last);
    }
    return keys;
  }

  // ---------------------------------------------------------------- adapter signals

  ingestSignal(signal: WorkstationSignal): void {
    if (signal.kind === 'process') {
      const key = `${signal.adapterId}:${signal.sessionId}`;
      if (signal.state === 'started' && signal.pid) this.processes.set(key, signal.pid);
      else this.processes.delete(key);
      if (signal.state === 'exited') this.onProcessExited(signal.adapterId, signal.sessionId);
      return;
    }
    if (signal.kind === 'hold') return;
    const stationId = this.stationForSession(signal.adapterId, signal.sessionId);
    if (signal.kind === 'frame') {
      const bytes = Buffer.from(signal.data, 'base64');
      const size = readImageSize(bytes);
      if (!size) return; // only PNG/JPEG reach Godot
      const key = ScreenFrameCache.sessionKey(signal.adapterId, signal.sessionId);
      const frame = this.frames.put(key, {
        bytes,
        format: size.format,
        width: size.width,
        height: size.height,
        source: 'mcp_screenshot',
        sessionId: signal.sessionId,
        agentId: signal.adapterId,
        capturedAt: signal.timestamp,
        tool: signal.tool,
        url: signal.url,
      });
      const owner = this.ownerOf(signal.adapterId, signal.sessionId);
      if (owner) this.lastStreamByProfile.set(owner, key);
      if (frame && stationId) {
        const st = this.stations.get(stationId);
        if (st) st.lastActivityAt = signal.timestamp;
        // A live capture is the fresher source while it runs; the screenshot still counts as activity.
        if (st?.captureStatus !== 'live') this.publishFrame(stationId, frame);
      }
      return;
    }
    // action
    if (!stationId) return;
    const dedupKey = `${signal.toolCallId}:${signal.action}`;
    if (this.seenActions.has(dedupKey)) return;
    this.seenActions.add(dedupKey);
    if (this.seenActions.size > 2000) this.seenActions.clear();
    const st = this.stations.get(stationId);
    if (st) st.lastActivityAt = signal.timestamp;
    const lastFrame = this.getFrame(stationId);
    const event: WorkstationActionEvent = {
      eventId: generateUUID(),
      workstationId: stationId,
      sessionId: signal.sessionId,
      agentId: signal.adapterId,
      kind: signal.action,
      timestamp: signal.timestamp,
      tool: signal.tool,
      toolCallId: signal.toolCallId,
      x: signal.x,
      y: signal.y,
      // Coordinates are in the agent's screenshot space: the newest MCP screenshot of the session.
      spaceWidth:
        signal.x !== undefined
          ? this.sessionFrameSize(signal.adapterId, signal.sessionId)?.width
          : undefined,
      spaceHeight:
        signal.y !== undefined
          ? this.sessionFrameSize(signal.adapterId, signal.sessionId)?.height
          : undefined,
      url: signal.url,
      textLength: signal.textLength,
    };
    this.deps.publish(
      'workstation.action',
      { event, frameSequence: lastFrame?.meta.sequence ?? null },
      { agentId: signal.adapterId, sessionId: signal.sessionId }
    );
  }

  private sessionFrameSize(
    adapterId: string,
    sessionId: string
  ): { width: number; height: number } | null {
    const f = this.frames.get(ScreenFrameCache.sessionKey(adapterId, sessionId));
    return f ? { width: f.meta.width, height: f.meta.height } : null;
  }

  private onProcessExited(adapterId: string, sessionId: string): void {
    for (const st of this.stations.values()) {
      if (
        st.heldSession &&
        st.heldSession.adapterId === adapterId &&
        st.heldSession.sessionId === sessionId
      ) {
        st.heldSession = null;
      }
    }
  }

  // ---------------------------------------------------------------- binding helpers

  private resolveId(id: string): string {
    return this.stations.has(id) ? id : (this.aliases.get(id) ?? id);
  }

  private rosterFor(
    stationId: string,
    roster: OfficeAgentPresenceView[]
  ): OfficeAgentPresenceView | null {
    const ids = new Set([
      stationId,
      ...[...this.aliases.entries()].filter(([, s]) => s === stationId).map(([a]) => a),
    ]);
    return roster.find(r => r.workstationId !== null && ids.has(r.workstationId)) ?? null;
  }

  private binding(
    stationId: string
  ): { adapterId: string; sessionId: string | null; profileId: string } | null {
    const r = this.rosterFor(stationId, this.deps.getRoster());
    if (!r) return null;
    return { adapterId: r.providerAdapterId, sessionId: r.sessionId, profileId: r.profileId };
  }

  private learnSessionOwners(): void {
    for (const r of this.deps.getRoster())
      if (r.sessionId) this.sessionOwners.set(r.sessionId, r.profileId);
  }

  private ownerOf(adapterId: string, sessionId: string): string | null {
    const known = this.sessionOwners.get(sessionId);
    if (known) return known;
    const roster = this.deps.getRoster();
    const characterId = this.deps.resolveSessionCharacter?.(sessionId) ?? null;
    if (characterId) {
      const byChar = roster.filter(
        r => r.characterId === characterId && r.providerAdapterId === adapterId
      );
      if (byChar.length === 1 && byChar[0]) {
        this.sessionOwners.set(sessionId, byChar[0].profileId);
        return byChar[0].profileId;
      }
    }
    // Unambiguous provider: exactly one profile on this adapter account.
    const byAdapter = roster.filter(r => r.providerAdapterId === adapterId);
    return byAdapter.length === 1 && byAdapter[0] ? byAdapter[0].profileId : null;
  }

  private stationForSession(adapterId: string, sessionId: string): string | null {
    const owner = this.ownerOf(adapterId, sessionId);
    if (!owner) return null;
    const r = this.deps.getRoster().find(x => x.profileId === owner);
    if (!r?.workstationId) return null;
    const id = this.resolveId(r.workstationId);
    return this.stations.has(id) ? id : null;
  }

  // ---------------------------------------------------------------- views & events

  private deriveStatus(st: StationRecord, r: OfficeAgentPresenceView | null): WorkstationStatus {
    if (st.maintenance) return 'maintenance';
    if (!r) return 'free';
    if (!r.connected) return 'disconnected';
    if (r.operationalStatus === 'error' || r.worldActivity === 'blocked_error') return 'error';
    if (r.operationalStatus === 'waiting_approval' || r.worldActivity === 'waiting_master_approval')
      return 'waiting_approval';
    if (r.operationalStatus === 'waiting_response' || r.worldActivity === 'waiting_briefing')
      return 'waiting_input';
    if (
      r.busy ||
      ['thinking', 'working', 'researching', 'finalizing'].includes(r.operationalStatus) ||
      ['executing_at_desk', 'deep_focus_work', 'reviewing_deliverable', 'revising_work'].includes(
        r.worldActivity
      )
    )
      return 'working';
    return 'idle';
  }

  private capabilitiesFor(r: OfficeAgentPresenceView | null): WorkstationCapabilities {
    if (!r) {
      return {
        screenshots: false,
        liveCapture: false,
        takeControl: false,
        limitations: ['Estação livre: nenhum agente associado.'],
      };
    }
    const kind = (r.providerKind ?? this.deps.getProviderKind(r.providerAdapterId)).toLowerCase();
    const screenshots = SCREENSHOT_CAPABLE_PROVIDERS.has(kind);
    const liveCapture =
      screenshots &&
      Boolean(this.deps.capture) &&
      (this.deps.platform ?? process.platform) === 'win32';
    const takeControl = liveCapture && HOLD_CAPABLE_PROVIDERS.has(kind);
    const limitations: string[] = [];
    if (!screenshots)
      limitations.push(
        `O runtime ${r.providerKind ?? r.providerAdapterId} não fornece screenshots do navegador à AI MANSION.`
      );
    if (screenshots && !liveCapture)
      limitations.push('Captura ao vivo indisponível neste sistema: só os screenshots do agente.');
    if (screenshots && !takeControl)
      limitations.push(
        'Assumir o controle exige pausar o agente, e este runtime não permite isso com segurança.'
      );
    if (takeControl) {
      limitations.push(
        'Assumir o controle pausa as ações de navegador do agente que pedem permissão e traz a janela real dele para frente; o clique é feito na janela, não na textura do monitor.'
      );
    }
    return { screenshots, liveCapture, takeControl, limitations };
  }

  private buildView(id: string, roster: OfficeAgentPresenceView[]): WorkstationView | null {
    const st = this.stations.get(id);
    if (!st) return null;
    const r = this.rosterFor(id, roster);
    const frame = this.getFrame(id);
    const lastFrame: WorkstationFrameMeta | null = frame
      ? { ...frame.meta, workstationId: id }
      : null;
    return {
      workstationId: id,
      label: st.reg.label ?? id,
      roomId: st.reg.roomId ?? null,
      kind: st.reg.kind ?? 'office',
      agentId: r?.profileId ?? null,
      agentName: r ? r.displayName || r.characterName : null,
      characterId: r?.characterId ?? null,
      departmentId: r?.channelId ?? null,
      departmentName: r?.channelName ?? null,
      providerAdapterId: r?.providerAdapterId ?? null,
      sessionId: r?.sessionId ?? null,
      taskId: r?.activeTaskId ?? null,
      taskTitle: r?.activeTaskTitle ?? null,
      workingDirectory: r ? (this.deps.getWorkingDirectory?.(r.profileId) ?? null) : null,
      status: this.deriveStatus(st, r),
      displayMode: st.displayMode,
      controlMode: st.controlMode,
      captureStatus: st.captureStatus,
      captureReason: st.captureReason,
      wallpaperId: this.deps.wallpapers.getAssignment(id),
      lastFrame,
      lastFrameTimestamp: lastFrame?.capturedAt ?? null,
      lastActivityAt: st.lastActivityAt ?? (r ? r.updatedAt : null),
      capabilities: this.capabilitiesFor(r),
    };
  }

  private publishStatus(id: string, force: boolean): WorkstationView | null {
    const view = this.getStation(id);
    const st = this.stations.get(id);
    if (!view || !st) return view;
    if (!force && st.lastStatus === view.status) return view;
    st.lastStatus = view.status;
    this.deps.publish(
      'workstation.status_changed',
      { workstation: view },
      { agentId: view.providerAdapterId, characterId: view.characterId, sessionId: view.sessionId }
    );
    return view;
  }

  private publishFrame(stationId: string, frame: CachedFrame): void {
    const meta: WorkstationFrameMeta = { ...frame.meta, workstationId: stationId };
    this.deps.publish(
      'workstation.frame',
      { frame: meta },
      { agentId: frame.meta.agentId, sessionId: frame.meta.sessionId }
    );
  }

  publishWallpapers(): void {
    this.deps.publish('workstation.wallpapers_changed', {
      assignments: this.deps.wallpapers.getAssignments(),
    });
  }

  /** Stop everything (app quit, privacy stop). */
  shutdown(): void {
    for (const st of this.stations.values()) {
      if (st.heldSession) {
        void this.deps
          .setHold(st.heldSession.adapterId, st.heldSession.sessionId, false)
          .catch(() => undefined);
        st.heldSession = null;
      }
      st.controlMode = 'agent';
      st.displayMode = 'far';
      st.captureStatus = 'stopped';
    }
    this.liveStationId = null;
    this.deps.capture?.stopAll();
    this.frames.clear();
  }

  /** "Parar captura agora": stops live capture and forgets every frame immediately. */
  stopAllCapture(): void {
    for (const st of this.stations.values()) {
      if (st.captureStatus === 'live')
        this.setCapture(st, 'stopped', 'Captura interrompida pelo Master.');
    }
    this.liveStationId = null;
    this.deps.capture?.stopAll();
    this.frames.clear();
  }
}
