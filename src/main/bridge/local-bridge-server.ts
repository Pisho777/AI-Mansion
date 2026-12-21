/**
 * Local Loopback Bridge Server (HTTP + WebSocket) — AI MANSION
 * Exposes authenticated loopback communication for external visual interfaces (Godot 4.7)
 * while isolating agent secrets, filesystem permissions, and database internals inside Electron.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { dirname } from 'node:path';
import {
  BRIDGE_PROTOCOL_VERSION,
  type BridgeDiscoveryInfo,
  type BridgeEventEnvelope,
  type BridgeEventType,
} from '@shared/types';
import {
  agentActivityQuerySchema,
  activitySummaryTargetSchema,
  agentProviderBindingInputSchema,
  appPreferencesPatchSchema,
  bridgeWsClientMessageSchema,
  createSessionRequestSchema,
  setSessionAgentRequestSchema,
  environmentReportRequestSchema,
  orchestrationGoalBridgeRequestSchema,
  resolveApprovalBridgeRequestSchema,
  sendConversationMessageRequestSchema,
  storeInstallSyncSchema,
  storePurchaseInputSchema,
  worldActionRequestSchema,
  worldActionResultSchema,
} from '@shared/schemas';
import {
  AdapterError,
  AppError,
  NotFoundError,
  PermissionError,
  ValidationError,
  generateUUID,
  sanitizeErrorMessage,
} from '@shared/utils';
import type { StructuredLogger } from '../observability/structured-logger';
import type { MansionRuntime } from '../runtime/mansion-runtime';
import { bridgeSnapshot } from './bridge-snapshot';
import type { DesktopSystemApi } from '../system/desktop-services';
import type { WorkstationRouteContext } from '../workstations/workstation-routes';
import {
  WS_OPCODE,
  WebSocketFrameDecoder,
  computeWebSocketAccept,
  encodeCloseFrame,
  encodePingFrame,
  encodePongFrame,
  encodeTextFrame,
} from './ws-codec';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

interface ConnectedWsClient {
  id: string;
  socket: Duplex;
  decoder: WebSocketFrameDecoder;
  characterFilter?: string;
  sessionFilter?: string;
  closed: boolean;
}

export interface LocalBridgeServerOptions {
  runtime: MansionRuntime;
  logger: StructuredLogger;
  host?: string;
  port?: number;
  token?: string;
  discoveryFilePath?: string;
  heartbeatIntervalMs?: number;
  maxBodyBytes?: number;
  /** Authenticated client asked the whole application to quit (e.g. Godot "Sair"). */
  onQuitRequested?: () => void;
  /** Extra application/system information exposed on GET /v1/system/info. */
  getSystemInfo?: () => Record<string, unknown>;
  /** Desktop services (diagnostics, updates, backups) for the Godot client. */
  systemApi?: DesktopSystemApi;
  /** Workstation routes (/v1/workstations/...); return true when the route was handled. */
  workstationRoutes?: (ctx: WorkstationRouteContext) => Promise<boolean>;
}

export class LocalBridgeServer {
  private readonly runtime: MansionRuntime;
  private readonly logger: StructuredLogger;
  private readonly host: string;
  private readonly requestedPort: number;
  private readonly token: string;
  private readonly tokenDigest: Buffer;
  private readonly discoveryFilePath?: string;
  private readonly onQuitRequested?: () => void;
  private readonly getSystemInfo?: () => Record<string, unknown>;
  private readonly systemApi?: DesktopSystemApi;
  private workstationRoutes?: (ctx: WorkstationRouteContext) => Promise<boolean>;
  private ceoRoutes?: (ctx: WorkstationRouteContext) => Promise<boolean>;
  private readonly heartbeatIntervalMs: number;
  private readonly maxBodyBytes: number;

  private server: Server | null = null;
  private actualPort = 0;
  private readonly wsClients = new Map<string, ConnectedWsClient>();
  private runtimeUnsubscribe: (() => void) | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: LocalBridgeServerOptions) {
    this.runtime = options.runtime;
    this.logger = options.logger.child('local-bridge');
    const host = (options.host ?? '127.0.0.1').trim();
    if (!LOOPBACK_HOSTS.has(host.toLowerCase())) {
      throw new Error(`LocalBridgeServer only supports loopback hosts (received "${host}")`);
    }
    this.host = host;
    this.requestedPort = options.port ?? 19470;
    this.token = options.token?.trim() ? options.token.trim() : randomBytes(32).toString('hex');
    this.tokenDigest = createHash('sha256').update(this.token, 'utf8').digest();
    this.discoveryFilePath = options.discoveryFilePath;
    this.onQuitRequested = options.onQuitRequested;
    this.getSystemInfo = options.getSystemInfo;
    this.systemApi = options.systemApi;
    this.workstationRoutes = options.workstationRoutes;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 20_000;
    this.maxBodyBytes = options.maxBodyBytes ?? 1_048_576;

    this.runtime.setBridgeClientCountProvider(() => this.wsClients.size);
  }

  getDiscoveryInfo(): BridgeDiscoveryInfo {
    const hostForUrl = this.host === '::1' ? '[::1]' : this.host;
    return {
      protocolVersion: BRIDGE_PROTOCOL_VERSION,
      host: this.host,
      port: this.actualPort,
      httpUrl: `http://${hostForUrl}:${this.actualPort}`,
      wsUrl: `ws://${hostForUrl}:${this.actualPort}/v1/ws`,
      token: this.token,
      pid: process.pid,
      startedAt: Date.now(),
    };
  }

  getClientCount(): number {
    return this.wsClients.size;
  }

  isRunning(): boolean {
    return this.server !== null && this.actualPort > 0;
  }

  async start(): Promise<BridgeDiscoveryInfo> {
    if (this.server) {
      return this.getDiscoveryInfo();
    }

    const srv = createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });

    srv.on('upgrade', (req, socket, head) => {
      this.handleWsUpgrade(req, socket, head);
    });

    this.server = srv;

    try {
      this.actualPort = await this.listenOnPort(srv, this.requestedPort);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EADDRINUSE' && this.requestedPort !== 0) {
        this.logger.warn({
          action: 'bridge_port_in_use_fallback',
          payload: { requestedPort: this.requestedPort },
        });
        this.actualPort = await this.listenOnPort(srv, 0);
      } else {
        this.server = null;
        throw error;
      }
    }

    this.runtimeUnsubscribe = this.runtime.subscribe(envelope => {
      this.broadcastEnvelope(envelope);
    });

    if (this.heartbeatIntervalMs > 0) {
      this.heartbeatTimer = setInterval(() => {
        this.sendKeepaliveHeartbeat();
      }, this.heartbeatIntervalMs);
    }

    const discovery = this.getDiscoveryInfo();
    this.writeDiscoveryFile(discovery);

    this.logger.info({
      action: 'local_bridge_started',
      payload: {
        httpUrl: discovery.httpUrl,
        wsUrl: discovery.wsUrl,
        discoveryFileWritten: Boolean(this.discoveryFilePath),
      },
    });

    return discovery;
  }

  async stop(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (this.runtimeUnsubscribe) {
      this.runtimeUnsubscribe();
      this.runtimeUnsubscribe = null;
    }

    for (const client of this.wsClients.values()) {
      this.closeWsClient(client, 1001, 'Server shutting down');
    }
    this.wsClients.clear();

    this.removeDiscoveryFile();

    const srv = this.server;
    this.server = null;
    this.actualPort = 0;

    if (srv) {
      await new Promise<void>(resolve => {
        srv.close(() => resolve());
        // close() waits for every keep-alive socket to end, which a client holding an
        // idle connection never does (seen as a backend that never exits after a load
        // test). Idle sockets go now; busy ones get a short grace period.
        srv.closeIdleConnections();
        const force = setTimeout(() => srv.closeAllConnections(), 1500);
        force.unref();
      });
    }
  }

  private listenOnPort(srv: Server, port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const onError = (err: Error) => {
        srv.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        srv.removeListener('error', onError);
        const addr = srv.address();
        if (!addr || typeof addr === 'string') {
          reject(new Error('Bridge server failed to bind an IP port'));
          return;
        }
        resolve(addr.port);
      };

      srv.once('error', onError);
      srv.once('listening', onListening);
      srv.listen(port, this.host);
    });
  }

  private writeDiscoveryFile(info: BridgeDiscoveryInfo): void {
    if (!this.discoveryFilePath) {
      return;
    }

    try {
      const dir = dirname(this.discoveryFilePath);
      mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.discoveryFilePath}.${process.pid}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(info, null, 2), { encoding: 'utf8', mode: 0o600 });
      renameSync(tmpPath, this.discoveryFilePath);
      try {
        chmodSync(this.discoveryFilePath, 0o600);
      } catch {
        // chmod best-effort on Windows
      }
    } catch (error) {
      this.logger.warn({
        action: 'bridge_discovery_write_failed',
        payload: {
          error: error instanceof Error ? error.message : 'Unknown error',
        },
      });
    }
  }

  private removeDiscoveryFile(): void {
    if (!this.discoveryFilePath) {
      return;
    }
    try {
      rmSync(this.discoveryFilePath, { force: true });
    } catch {
      // Ignore cleanup errors during shutdown
    }
  }

  private isAuthorizedToken(candidate: string | null | undefined): boolean {
    if (!candidate) {
      return false;
    }
    const candidateDigest = createHash('sha256').update(candidate.trim(), 'utf8').digest();
    return timingSafeEqual(candidateDigest, this.tokenDigest);
  }

  private extractBearerFromHeaders(req: IncomingMessage): string | null {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string') {
      return null;
    }
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    return match?.[1]?.trim() ?? null;
  }

  private sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
    const body = JSON.stringify(data);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body, 'utf8'),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(body);
  }

  private sendBytes(
    res: ServerResponse,
    statusCode: number,
    contentType: string,
    bytes: Buffer,
    headers: Record<string, string> = {}
  ): void {
    res.writeHead(statusCode, {
      'Content-Type': contentType,
      'Content-Length': bytes.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    });
    res.end(bytes);
  }

  private sendError(res: ServerResponse, statusCode: number, code: string, message: string): void {
    this.sendJson(res, statusCode, {
      ok: false,
      error: {
        code,
        message: sanitizeErrorMessage(message),
      },
    });
  }

  private async readJsonBody(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      totalBytes += buf.length;
      if (totalBytes > this.maxBodyBytes) {
        throw new ValidationError(`Request body exceeds ${this.maxBodyBytes} bytes`);
      }
      chunks.push(buf);
    }

    if (chunks.length === 0) {
      return {};
    }

    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (raw.length === 0) {
      return {};
    }

    try {
      return JSON.parse(raw) as unknown;
    } catch {
      throw new ValidationError('Invalid JSON payload');
    }
  }

  private async handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.isAuthorizedToken(this.extractBearerFromHeaders(req))) {
      this.sendError(res, 401, 'UNAUTHORIZED', 'Valid bearer token is required');
      return;
    }

    const method = (req.method ?? 'GET').toUpperCase();
    const url = new URL(req.url ?? '/', `http://${this.host}:${this.actualPort || 1}`);
    const pathname = url.pathname;

    try {
      if (method === 'GET' && pathname === '/v1/health') {
        this.sendJson(res, 200, this.runtime.getHealthSummary());
        return;
      }

      if (method === 'GET' && pathname === '/v1/snapshot') {
        this.sendJson(res, 200, bridgeSnapshot(this.runtime.getSnapshot()));
        return;
      }

      if (method === 'GET' && pathname === '/v1/environment') {
        const context = this.runtime.getEnvironmentContext();
        this.sendJson(res, 200, {
          ok: true,
          available: Boolean(context),
          context,
        });
        return;
      }

      if (method === 'GET' && pathname === '/v1/environment/summary') {
        this.sendJson(res, 200, { ok: true, ...this.runtime.getEnvironmentSummary() });
        return;
      }

      if (method === 'POST' && pathname === '/v1/environment/events') {
        const body = await this.readJsonBody(req);
        const parsed = environmentReportRequestSchema.safeParse(body);
        if (!parsed.success) {
          throw new ValidationError(
            parsed.error.issues[0]?.message ?? 'Invalid environment report payload'
          );
        }
        const ingested = this.runtime.ingestEnvironmentReport(parsed.data);
        this.sendJson(res, 200, { ok: true, ...ingested });
        return;
      }

      if (method === 'GET' && pathname === '/v1/world/actions') {
        const characterId = url.searchParams.get('characterId') ?? undefined;
        const pendingOnly = url.searchParams.get('pending') === 'true';
        this.sendJson(res, 200, {
          actions: this.runtime.listWorldActions(characterId, pendingOnly),
        });
        return;
      }

      if (method === 'POST' && pathname === '/v1/world/actions') {
        const body = await this.readJsonBody(req);
        const parsed = worldActionRequestSchema.safeParse(body);
        if (!parsed.success) {
          throw new ValidationError(
            parsed.error.issues[0]?.message ?? 'Invalid world action request payload'
          );
        }
        const action = await this.runtime.requestWorldAction(parsed.data);
        this.sendJson(res, 202, { ok: true, action });
        return;
      }

      const worldActionResultMatch = /^\/v1\/world\/actions\/([^/]+)\/result$/.exec(pathname);
      if (method === 'POST' && worldActionResultMatch?.[1]) {
        const actionId = decodeURIComponent(worldActionResultMatch[1]);
        const body = await this.readJsonBody(req);
        const parsed = worldActionResultSchema.safeParse(body);
        if (!parsed.success) {
          throw new ValidationError(
            parsed.error.issues[0]?.message ?? 'Invalid world action result payload'
          );
        }
        const action = this.runtime.reportWorldActionResult(actionId, parsed.data);
        this.sendJson(res, 200, { ok: true, action });
        return;
      }

      if (method === 'POST' && pathname === '/v1/world/locate') {
        const raw = (await this.readJsonBody(req)) as {
          sessionId?: unknown;
          characterId?: unknown;
          agentId?: unknown;
          mode?: unknown;
        } | null;
        const mode =
          raw?.mode === 'teleport'
            ? 'teleport'
            : raw?.mode === 'focus' || raw?.mode === undefined
              ? 'focus'
              : null;
        if (!mode) {
          throw new ValidationError('mode must be "focus" or "teleport"');
        }
        const result = this.runtime.requestWorldLocateAgent({
          sessionId: typeof raw?.sessionId === 'string' ? raw.sessionId : undefined,
          characterId: typeof raw?.characterId === 'string' ? raw.characterId : undefined,
          agentId: typeof raw?.agentId === 'string' ? raw.agentId : undefined,
          mode,
        });
        this.sendJson(res, 200, result);
        return;
      }

      if (method === 'GET' && pathname === '/v1/events/recovery') {
        const sinceRaw = url.searchParams.get('sinceSequence');
        const sinceSequence = sinceRaw ? Math.max(0, Number.parseInt(sinceRaw, 10) || 0) : 0;
        this.sendJson(res, 200, this.runtime.getEventsSince(sinceSequence));
        return;
      }

      if (method === 'GET' && pathname === '/v1/characters') {
        this.sendJson(res, 200, { characters: this.runtime.listCharacters() });
        return;
      }

      const reconnectMatch = /^\/v1\/characters\/([^/]+)\/reconnect$/.exec(pathname);
      if (method === 'POST' && reconnectMatch?.[1]) {
        const characterId = decodeURIComponent(reconnectMatch[1]);
        const character = await this.runtime.reconnectCharacterAgent(characterId);
        this.sendJson(res, 200, { ok: true, character });
        return;
      }

      if (method === 'GET' && pathname === '/v1/sessions') {
        const characterId = url.searchParams.get('characterId') ?? undefined;
        const limitRaw = url.searchParams.get('limit');
        const limit = limitRaw
          ? Math.min(200, Math.max(1, Number.parseInt(limitRaw, 10) || 50))
          : 50;
        this.sendJson(res, 200, { sessions: this.runtime.listSessions(characterId, limit) });
        return;
      }

      if (method === 'GET' && pathname === '/v1/sessions/active') {
        this.sendJson(res, 200, { sessions: this.runtime.listActiveSessions() });
        return;
      }

      if (method === 'POST' && pathname === '/v1/sessions') {
        const body = await this.readJsonBody(req);
        const parsed = createSessionRequestSchema.safeParse(body);
        if (!parsed.success) {
          throw new ValidationError(
            parsed.error.issues[0]?.message ?? 'Invalid create session body'
          );
        }
        const session = await this.runtime.createSession(parsed.data);
        this.sendJson(res, 201, { ok: true, session });
        return;
      }

      // ADR-012: operational agents (who answers) and per-conversation agent selection
      if (method === 'GET' && pathname === '/v1/agents/operational') {
        this.sendJson(res, 200, { ok: true, agents: this.runtime.listOperationalAgents() });
        return;
      }

      const sessionAgentMatch = /^\/v1\/sessions\/([^/]+)\/agent$/.exec(pathname);
      if (method === 'POST' && sessionAgentMatch?.[1]) {
        const body = await this.readJsonBody(req);
        const parsed = setSessionAgentRequestSchema.safeParse(body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid agent selection');
        }
        const session = this.runtime.setSessionAgent(
          decodeURIComponent(sessionAgentMatch[1]),
          parsed.data.agentProfileId
        );
        this.sendJson(res, 200, { ok: true, session });
        return;
      }

      const sessionMessagesMatch = /^\/v1\/sessions\/([^/]+)\/messages$/.exec(pathname);
      if (sessionMessagesMatch?.[1]) {
        const sessionId = decodeURIComponent(sessionMessagesMatch[1]);
        if (method === 'GET') {
          const limitRaw = url.searchParams.get('limit');
          const limit = limitRaw
            ? Math.min(500, Math.max(1, Number.parseInt(limitRaw, 10) || 200))
            : 200;
          const messages = this.runtime.getSessionMessages(sessionId, limit);
          this.sendJson(res, 200, { sessionId, messages });
          return;
        }
        if (method === 'POST') {
          const body = await this.readJsonBody(req);
          const parsed = sendConversationMessageRequestSchema.safeParse(body);
          if (!parsed.success) {
            throw new ValidationError(
              parsed.error.issues[0]?.message ?? 'Invalid send message payload'
            );
          }
          const result = await this.runtime.sendConversationMessage(sessionId, parsed.data);
          this.sendJson(res, 202, result);
          return;
        }
      }

      const characterPauseMatch = /^\/v1\/characters\/([^/]+)\/(pause|resume)$/.exec(pathname);
      if (method === 'POST' && characterPauseMatch?.[1]) {
        const characterId = decodeURIComponent(characterPauseMatch[1]);
        if (characterPauseMatch[2] === 'pause') {
          const body = (await this.readJsonBody(req)) as { reason?: unknown } | null;
          const reason = typeof body?.reason === 'string' ? body.reason : undefined;
          this.sendJson(res, 200, await this.runtime.pauseCharacter(characterId, reason));
        } else {
          this.sendJson(res, 200, this.runtime.resumeCharacter(characterId));
        }
        return;
      }

      if (method === 'POST' && pathname === '/v1/messages/broadcast') {
        const body = (await this.readJsonBody(req)) as {
          characterIds?: unknown;
          content?: unknown;
        } | null;
        if (!Array.isArray(body?.characterIds) || typeof body.content !== 'string') {
          throw new ValidationError('characterIds (lista) e content (texto) são obrigatórios');
        }
        const result = await this.runtime.broadcastMessage({
          characterIds: body.characterIds.map(String),
          content: body.content.slice(0, 20_000),
        });
        this.sendJson(res, result.ok ? 202 : 409, result);
        return;
      }

      const sessionCancelMatch = /^\/v1\/sessions\/([^/]+)\/cancel$/.exec(pathname);
      if (method === 'POST' && sessionCancelMatch?.[1]) {
        const sessionId = decodeURIComponent(sessionCancelMatch[1]);
        const result = await this.runtime.cancelSessionTurn(sessionId);
        this.sendJson(res, 200, result);
        return;
      }

      if (method === 'GET' && pathname === '/v1/approvals') {
        this.sendJson(res, 200, { approvals: this.runtime.listPendingApprovals() });
        return;
      }

      const approvalResolveMatch = /^\/v1\/approvals\/([^/]+)$/.exec(pathname);
      if (method === 'POST' && approvalResolveMatch?.[1]) {
        const approvalId = decodeURIComponent(approvalResolveMatch[1]);
        const body = await this.readJsonBody(req);
        const parsed = resolveApprovalBridgeRequestSchema.safeParse(body);
        if (!parsed.success) {
          throw new ValidationError(
            parsed.error.issues[0]?.message ?? 'Invalid approval resolution payload'
          );
        }
        const result = await this.runtime.resolveApproval(approvalId, parsed.data);
        this.sendJson(res, 200, result);
        return;
      }

      if (method === 'GET' && pathname === '/v1/tasks') {
        const snapshot = bridgeSnapshot(this.runtime.getSnapshot());
        this.sendJson(res, 200, {
          tasks: snapshot.tasks,
          orchestration: snapshot.orchestration,
        });
        return;
      }

      if (method === 'GET' && pathname === '/v1/organization') {
        const org = this.runtime.getOrganizationSnapshot();
        this.sendJson(res, 200, org ?? { available: false });
        return;
      }

      // OBS-ACTIVITY-01 — persisted agent activity timeline and live summary (read-only)
      if (method === 'GET' && pathname === '/v1/activity') {
        const parsed = agentActivityQuerySchema.safeParse(Object.fromEntries(url.searchParams));
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid activity query');
        }
        this.sendJson(res, 200, { ok: true, ...this.runtime.listActivity(parsed.data) });
        return;
      }

      if (method === 'GET' && pathname === '/v1/activity/summary') {
        const parsed = activitySummaryTargetSchema.safeParse(Object.fromEntries(url.searchParams));
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid activity target');
        }
        const summary = this.runtime.getActivitySummary(parsed.data);
        this.sendJson(res, 200, { ok: summary !== null, summary });
        return;
      }

      if (method === 'GET' && pathname === '/v1/office/presence') {
        this.sendJson(res, 200, { ok: true, ...this.runtime.getOfficePresenceSnapshot() });
        return;
      }

      if (method === 'POST' && pathname === '/v1/orchestration/goals') {
        const body = await this.readJsonBody(req);
        const parsed = orchestrationGoalBridgeRequestSchema.safeParse(body);
        if (!parsed.success) {
          throw new ValidationError(
            parsed.error.issues[0]?.message ?? 'Invalid orchestration goal payload'
          );
        }
        const result = await this.runtime.submitOrchestrationGoal(parsed.data);
        this.sendJson(res, 202, { ok: true, ...result });
        return;
      }

      const taskCancelMatch = /^\/v1\/tasks\/([^/]+)\/cancel$/.exec(pathname);
      if (method === 'POST' && taskCancelMatch?.[1]) {
        const taskId = decodeURIComponent(taskCancelMatch[1]);
        const cancelled = await this.runtime.cancelTask(taskId);
        this.sendJson(res, 200, { ok: cancelled, taskId, cancelled });
        return;
      }

      if (method === 'GET' && pathname === '/v1/usage') {
        const agentId = url.searchParams.get('adapterId') ?? undefined;
        const modelId = url.searchParams.get('modelId') ?? undefined;
        this.sendJson(res, 200, {
          ok: true,
          summary: this.runtime.getUsageMonitoringSummary({ adapterId: agentId, modelId }),
        });
        return;
      }

      if (method === 'GET' && pathname === '/v1/personalities') {
        this.sendJson(res, 200, { ok: true, ...this.runtime.getPersonalitiesSummary() });
        return;
      }

      if (method === 'GET' && pathname === '/v1/providers') {
        const providers = await this.runtime.listSafeProviders();
        this.sendJson(res, 200, { ok: true, providers });
        return;
      }

      if (method === 'POST' && pathname === '/v1/providers/bind-agent') {
        const rawBody = await this.readJsonBody(req);
        const parsed = agentProviderBindingInputSchema.safeParse(rawBody);
        if (!parsed.success) {
          this.sendError(
            res,
            400,
            'INVALID_BINDING',
            parsed.error.issues[0]?.message ?? 'Parâmetros inválidos para vincular modelo'
          );
          return;
        }
        const character = await this.runtime.bindAgentProvider(parsed.data);
        this.sendJson(res, 200, { ok: true, character });
        return;
      }

      if (
        method === 'GET' &&
        (pathname === '/v1/store/catalog' || pathname === '/v1/store/inventory')
      ) {
        const store = this.runtime.getStoreSnapshot();
        this.sendJson(res, 200, { ok: Boolean(store), store });
        return;
      }

      if (method === 'POST' && pathname === '/v1/store/purchase') {
        const body = await this.readJsonBody(req);
        const parsed = storePurchaseInputSchema.safeParse(body);
        if (!parsed.success) {
          throw new ValidationError(
            parsed.error.issues[0]?.message ?? 'Invalid store purchase payload'
          );
        }
        const purchase = this.runtime.purchaseStoreItem(parsed.data.itemId, parsed.data.quantity);
        this.sendJson(res, 200, { ok: true, ...purchase });
        return;
      }

      if (method === 'POST' && pathname === '/v1/store/sync-installed') {
        const body = await this.readJsonBody(req);
        const parsed = storeInstallSyncSchema.safeParse(body);
        if (!parsed.success) {
          throw new ValidationError(
            parsed.error.issues[0]?.message ?? 'Invalid store install sync payload'
          );
        }
        const store = this.runtime.syncStoreInstalledCounts(parsed.data.installedCounts);
        this.sendJson(res, 200, { ok: true, store });
        return;
      }

      if (method === 'GET' && pathname === '/v1/preferences') {
        this.sendJson(res, 200, { ok: true, preferences: this.runtime.getPreferences() });
        return;
      }

      if (method === 'POST' && pathname === '/v1/preferences') {
        const body = await this.readJsonBody(req);
        const parsed = appPreferencesPatchSchema.safeParse(body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid preferences patch');
        }
        const preferences = this.runtime.updatePreferences(parsed.data);
        this.sendJson(res, 200, { ok: true, preferences });
        return;
      }

      if (method === 'POST' && pathname === '/v1/preferences/reset-controls') {
        const preferences = this.runtime.resetControls();
        this.sendJson(res, 200, { ok: true, preferences });
        return;
      }

      if (method === 'GET' && pathname === '/v1/system/info') {
        this.sendJson(res, 200, { ok: true, info: this.getSystemInfo?.() ?? {} });
        return;
      }

      if (this.systemApi && pathname.startsWith('/v1/system/')) {
        const api = this.systemApi;
        const route = `${method} ${pathname}`;
        switch (route) {
          case 'GET /v1/system/diagnostics':
            this.sendJson(res, 200, { ok: true, report: await api.getDiagnostics() });
            return;
          case 'GET /v1/system/update':
            this.sendJson(res, 200, { ok: true, status: api.getUpdateStatus() });
            return;
          case 'POST /v1/system/update/check':
            this.sendJson(res, 200, { ok: true, status: await api.checkUpdates() });
            return;
          case 'POST /v1/system/update/download':
            this.sendJson(res, 202, { ok: true, status: await api.downloadUpdate() });
            return;
          case 'POST /v1/system/update/install': {
            // Explicit user action from the Godot client; blockers are enforced unless force=true.
            const body = (await this.readJsonBody(req)) as { force?: unknown } | null;
            const result = await api.installUpdate(body?.force === true);
            this.sendJson(res, result.started ? 202 : 409, { ok: result.ok, result });
            return;
          }
          case 'GET /v1/system/backups':
            this.sendJson(res, 200, { ok: true, backups: api.listBackups() });
            return;
          case 'POST /v1/system/backups': {
            const body = (await this.readJsonBody(req)) as { label?: unknown } | null;
            const label = typeof body?.label === 'string' ? body.label.slice(0, 120) : undefined;
            this.sendJson(res, 201, { ok: true, backup: await api.createBackup(label) });
            return;
          }
          case 'POST /v1/system/godot/restart':
            this.sendJson(res, 202, { ok: api.restartGodot() });
            return;
          default:
            break;
        }
      }

      if (method === 'POST' && pathname === '/v1/system/quit') {
        if (!this.onQuitRequested) {
          this.sendError(res, 501, 'NOT_SUPPORTED', 'Quit is not available in this host');
          return;
        }
        this.sendJson(res, 202, { ok: true });
        setImmediate(() => this.onQuitRequested?.());
        return;
      }

      if (method === 'GET' && pathname === '/v1/system/shutdown-status') {
        this.sendJson(res, 200, { ok: true, status: this.runtime.getShutdownStatus() });
        return;
      }

      if (method === 'GET' && pathname === '/v1/ui/central/state') {
        this.sendJson(res, 200, { ok: true, state: this.runtime.getCentralUiState() });
        return;
      }

      if (method === 'POST' && pathname === '/v1/ui/central/open') {
        const body = (await this.readJsonBody(req)) as { tab?: string; agentId?: string } | null;
        const state = this.runtime.openCentralUi(body?.tab, body?.agentId);
        this.sendJson(res, 200, { ok: true, state });
        return;
      }

      if (method === 'POST' && pathname === '/v1/ui/central/close') {
        const state = this.runtime.closeCentralUi();
        this.sendJson(res, 200, { ok: true, state });
        return;
      }

      if (method === 'POST' && pathname === '/v1/ui/central/toggle') {
        const body = (await this.readJsonBody(req)) as { tab?: string; agentId?: string } | null;
        const state = this.runtime.toggleCentralUi(body?.tab, body?.agentId);
        this.sendJson(res, 200, { ok: true, state });
        return;
      }

      if (
        this.workstationRoutes &&
        pathname.startsWith('/v1/workstations') &&
        (await this.workstationRoutes({
          method,
          pathname,
          url,
          readJson: () => this.readJsonBody(req),
          sendJson: (status, data) => this.sendJson(res, status, data),
          sendBytes: (status, contentType, bytes, headers) =>
            this.sendBytes(res, status, contentType, bytes, headers),
        }))
      ) {
        return;
      }

      if (
        this.ceoRoutes &&
        pathname.startsWith('/v1/ceo') &&
        (await this.ceoRoutes({
          method,
          pathname,
          url,
          readJson: () => this.readJsonBody(req),
          sendJson: (status, data) => this.sendJson(res, status, data),
          sendBytes: (status, contentType, bytes, headers) =>
            this.sendBytes(res, status, contentType, bytes, headers),
        }))
      ) {
        return;
      }

      this.sendError(res, 404, 'NOT_FOUND', `Unknown route: ${method} ${pathname}`);
    } catch (error) {
      this.handleRouteError(res, error);
    }
  }

  private handleRouteError(res: ServerResponse, error: unknown): void {
    if (error instanceof ValidationError) {
      this.sendError(res, 400, error.code, error.message);
      return;
    }
    if (error instanceof PermissionError) {
      this.sendError(res, 403, error.code, error.message);
      return;
    }
    if (error instanceof NotFoundError) {
      this.sendError(res, 404, error.code, error.message);
      return;
    }
    if (error instanceof AdapterError) {
      const status =
        error.code === 'AGENT_DISCONNECTED' || error.code === 'AGENT_UNAVAILABLE' ? 503 : 502;
      this.sendError(res, status, error.code, error.message);
      return;
    }
    if (error instanceof AppError) {
      const status =
        error.code === 'TURN_IN_PROGRESS' ||
        error.code === 'TARGET_OCCUPIED' ||
        error.code === 'CHARACTER_UNAVAILABLE' ||
        error.code === 'ENVIRONMENT_UNAVAILABLE' ||
        error.code === 'FLOOR_UNREACHABLE' ||
        error.code === 'TARGET_UNREACHABLE'
          ? 409
          : error.code === 'USAGE_LIMIT_REACHED'
            ? 429
            : error.code === 'TARGET_NOT_FOUND'
              ? 404
              : 400;
      this.sendError(res, status, error.code, error.message);
      return;
    }

    const msg = error instanceof Error ? error.message : 'Internal server error';
    this.logger.error({
      action: 'bridge_route_error',
      payload: { error: sanitizeErrorMessage(msg) },
    });
    this.sendError(res, 500, 'INTERNAL_ERROR', msg);
  }

  private handleWsUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(req.url ?? '/', `http://${this.host}:${this.actualPort || 1}`);
    if (url.pathname !== '/v1/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const headerToken = this.extractBearerFromHeaders(req);
    const queryToken = url.searchParams.get('token');
    if (!this.isAuthorizedToken(headerToken ?? queryToken)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const wsKey = req.headers['sec-websocket-key'];
    const upgradeHeader = req.headers.upgrade;
    if (
      typeof wsKey !== 'string' ||
      wsKey.trim().length === 0 ||
      typeof upgradeHeader !== 'string' ||
      upgradeHeader.toLowerCase() !== 'websocket'
    ) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = computeWebSocketAccept(wsKey.trim());
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        '',
      ].join('\r\n')
    );

    const client: ConnectedWsClient = {
      id: generateUUID(),
      socket,
      decoder: new WebSocketFrameDecoder(),
      characterFilter: url.searchParams.get('characterId') ?? undefined,
      sessionFilter: url.searchParams.get('sessionId') ?? undefined,
      closed: false,
    };
    this.wsClients.set(client.id, client);

    const sinceRaw = url.searchParams.get('sinceSequence');
    const sinceSequence = sinceRaw ? Math.max(0, Number.parseInt(sinceRaw, 10) || 0) : 0;

    // Send initial authoritative welcome + snapshot / missed delta envelope
    const recovery = this.runtime.getEventsSince(sinceSequence);
    const welcomeEnvelope: BridgeEventEnvelope = {
      event_id: generateUUID(),
      sequence: recovery.sequence,
      timestamp: Date.now(),
      event_type: 'system.welcome',
      agent_id: 'system',
      character_id: null,
      session_id: null,
      run_id: null,
      task_id: null,
      message_id: null,
      reliability: 'confirmed',
      payload: {
        clientId: client.id,
        protocolVersion: BRIDGE_PROTOCOL_VERSION,
        snapshot:
          recovery.snapshotRequired || sinceSequence === 0
            ? bridgeSnapshot(this.runtime.getSnapshot())
            : undefined,
        // A fresh client (sinceSequence 0) gets the whole snapshot, so the buffered events are redundant;
        // sending both made the welcome pass the 3D client's 1 MB WebSocket buffer (BRIDGE-SNAPSHOT-01).
        missedEvents: sinceSequence === 0 ? [] : recovery.events,
      },
    };
    this.writeWsText(client, JSON.stringify(welcomeEnvelope));

    if (head.length > 0) {
      this.handleWsChunk(client, head);
    }

    socket.on('data', (chunk: Buffer) => {
      this.handleWsChunk(client, chunk);
    });

    const cleanup = () => {
      client.closed = true;
      this.wsClients.delete(client.id);
    };

    socket.on('close', cleanup);
    socket.on('error', cleanup);
    socket.on('end', cleanup);
  }

  private handleWsChunk(client: ConnectedWsClient, chunk: Buffer): void {
    if (client.closed) {
      return;
    }

    try {
      const frames = client.decoder.push(chunk);
      for (const frame of frames) {
        if (frame.opcode === WS_OPCODE.CLOSE) {
          this.closeWsClient(client, 1000, 'Closed');
          return;
        }
        if (frame.opcode === WS_OPCODE.PING) {
          if (!client.socket.destroyed) {
            client.socket.write(encodePongFrame(frame.payload));
          }
          continue;
        }
        if (frame.opcode === WS_OPCODE.TEXT) {
          this.handleWsClientText(client, frame.payload.toString('utf8'));
        }
      }
    } catch (error) {
      this.logger.warn({
        action: 'bridge_ws_decode_error',
        payload: {
          clientId: client.id,
          error: error instanceof Error ? error.message : 'Decode error',
        },
      });
      this.closeWsClient(client, 1009, 'Invalid or oversized WebSocket frame');
    }
  }

  private handleWsClientText(client: ConnectedWsClient, text: string): void {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(text) as unknown;
    } catch {
      return;
    }

    const parsed = bridgeWsClientMessageSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return;
    }

    const msg = parsed.data;
    if (msg.type === 'ping') {
      const pongEnvelope: BridgeEventEnvelope = {
        event_id: generateUUID(),
        sequence: this.runtime.getCurrentSequence(),
        timestamp: Date.now(),
        event_type: 'system.heartbeat',
        agent_id: 'system',
        character_id: null,
        session_id: null,
        run_id: null,
        task_id: null,
        message_id: null,
        reliability: 'confirmed',
        payload: {
          pong: true,
          echoTimestamp: msg.timestamp ?? null,
        },
      };
      this.writeWsText(client, JSON.stringify(pongEnvelope));
      return;
    }

    if (msg.type === 'subscribe') {
      client.characterFilter = msg.characterId;
      client.sessionFilter = msg.sessionId;
      if (msg.lastSequence !== undefined) {
        const rec = this.runtime.getEventsSince(msg.lastSequence);
        for (const ev of rec.events) {
          if (this.matchesClientFilter(client, ev)) {
            this.writeWsText(client, JSON.stringify(ev));
          }
        }
      }
      return;
    }

    if (msg.type === 'environment_sync') {
      try {
        this.runtime.ingestEnvironmentReport({
          snapshot: msg.snapshot,
          events: msg.events,
        });
      } catch (error) {
        this.logger.warn({
          action: 'bridge_ws_environment_sync_failed',
          payload: { error: error instanceof Error ? error.message : 'Unknown error' },
        });
      }
      return;
    }

    if (msg.type === 'world_action_result') {
      try {
        this.runtime.reportWorldActionResult(msg.actionId, msg.result);
      } catch (error) {
        this.logger.warn({
          action: 'bridge_ws_world_action_result_failed',
          payload: {
            actionId: msg.actionId,
            error: error instanceof Error ? error.message : 'Unknown error',
          },
        });
      }
      return;
    }

    // Remaining discriminated union member: 'request_snapshot'
    const snapEnvelope: BridgeEventEnvelope = {
      event_id: generateUUID(),
      sequence: this.runtime.getCurrentSequence(),
      timestamp: Date.now(),
      event_type: 'system.welcome',
      agent_id: 'system',
      character_id: null,
      session_id: null,
      run_id: null,
      task_id: null,
      message_id: null,
      reliability: 'confirmed',
      payload: {
        snapshot: bridgeSnapshot(this.runtime.getSnapshot()),
      },
    };
    this.writeWsText(client, JSON.stringify(snapEnvelope));
  }

  private matchesClientFilter(client: ConnectedWsClient, ev: BridgeEventEnvelope): boolean {
    if (client.characterFilter && ev.character_id && ev.character_id !== client.characterFilter) {
      return false;
    }
    if (client.sessionFilter && ev.session_id && ev.session_id !== client.sessionFilter) {
      return false;
    }
    return true;
  }

  /**
   * Asks connected clients (the Godot mansion) to save their state and exit.
   * Used by the Electron supervisor before app shutdown / update installation.
   * Returns the number of clients notified.
   */
  requestClientShutdown(reason: string): number {
    const message = JSON.stringify({
      event_type: 'system.shutdown_requested',
      sequence: 0,
      timestamp: Date.now(),
      payload: { reason },
    });
    let notified = 0;
    for (const client of this.wsClients.values()) {
      if (client.closed) continue;
      this.writeWsText(client, message);
      notified += 1;
    }
    return notified;
  }

  /** Installs the CEO routes (the CEO runs the channels from its terminal). */
  setCeoRoutes(routes: (ctx: WorkstationRouteContext) => Promise<boolean>): void {
    this.ceoRoutes = routes;
  }

  /** Installs the workstation routes once their services exist (after start-up). */
  setWorkstationRoutes(routes: (ctx: WorkstationRouteContext) => Promise<boolean>): void {
    this.workstationRoutes = routes;
  }

  /**
   * Frequent, disposable events (workstation frames/actions): sent to the connected clients
   * with the current sequence and never stored in the recovery buffer, so a reconnecting
   * client is not flooded with stale frames. They carry metadata only, never image bytes.
   */
  broadcastTransient(input: {
    eventType: BridgeEventType;
    payload: Record<string, unknown>;
    agentId?: string | null;
    characterId?: string | null;
    sessionId?: string | null;
  }): void {
    if (this.wsClients.size === 0) return;
    this.broadcastEnvelope({
      event_id: generateUUID(),
      sequence: this.runtime.getCurrentSequence(),
      timestamp: Date.now(),
      event_type: input.eventType,
      agent_id: input.agentId ?? 'system',
      character_id: input.characterId ?? null,
      session_id: input.sessionId ?? null,
      run_id: null,
      task_id: null,
      message_id: null,
      reliability: 'confirmed',
      payload: input.payload,
    });
  }

  private broadcastEnvelope(envelope: BridgeEventEnvelope): void {
    if (this.wsClients.size === 0) {
      return;
    }
    const serialized = JSON.stringify(envelope);
    for (const client of this.wsClients.values()) {
      if (client.closed) {
        continue;
      }
      if (!this.matchesClientFilter(client, envelope)) {
        continue;
      }
      this.writeWsText(client, serialized);
    }
  }

  private writeWsText(client: ConnectedWsClient, json: string): void {
    if (client.closed || client.socket.destroyed) {
      return;
    }
    try {
      client.socket.write(encodeTextFrame(json));
    } catch {
      this.closeWsClient(client, 1011, 'Write failed');
    }
  }

  private closeWsClient(client: ConnectedWsClient, code: number, reason: string): void {
    if (client.closed) {
      return;
    }
    client.closed = true;
    this.wsClients.delete(client.id);
    if (!client.socket.destroyed) {
      try {
        client.socket.write(encodeCloseFrame(code, reason));
      } catch {
        // Ignore write-on-close error
      }
      client.socket.end();
    }
  }

  private sendKeepaliveHeartbeat(): void {
    if (this.wsClients.size === 0) {
      return;
    }

    const ping = encodePingFrame(Buffer.from('ai-mansion-ping', 'utf8'));
    for (const client of this.wsClients.values()) {
      if (client.closed || client.socket.destroyed) {
        continue;
      }
      try {
        client.socket.write(ping);
      } catch {
        this.closeWsClient(client, 1011, 'Keepalive write failed');
      }
    }
  }
}
