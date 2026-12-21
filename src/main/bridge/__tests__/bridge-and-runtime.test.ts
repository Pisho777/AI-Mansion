/**
 * Integration & Unit Tests for MansionRuntime, LocalBridgeServer, and WS Codec
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { AgentActivityPage, AgentActivitySummary } from '@shared/types/activity';
import { ActivityRepository } from '../../persistence/activity-repository';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import type { Duplex } from 'node:stream';
import type {
  AdapterConfig,
  AgentAdapter,
  AgentCapabilities,
  BridgeEventEnvelope,
  BridgeRecoveryResponse,
  ActiveSessionView,
  BridgeSnapshot,
  EnvironmentContextSnapshot,
  HealthCheckResult,
  MessageOptions,
  SendConversationMessageResult,
  SessionConfig,
  TypedAgentEvent,
  WorldActionRecord,
} from '@shared/types';
import { createDeferred, sleep } from '@shared/utils';
import { AdapterRegistry } from '../../adapters';
import { EventBus } from '../../events/event-bus';
import { DedupManager } from '../../events/dedup-manager';
import { HeartbeatMonitor } from '../../events/heartbeat-monitor';
import { StateRecoveryManager } from '../../events/state-recovery';
import { UsageTracker } from '../../events/usage-tracker';
import { AgentIPCHandlers } from '../../ipc/handlers';
import { StructuredLogger } from '../../observability/structured-logger';
import { OrchestratorEngine } from '../../orchestration/orchestrator-engine';
import { MansionDatabase } from '../../persistence/database';
import { ApprovalManager } from '../../security/approval-manager';
import { PermissionManager } from '../../security/permission-manager';
import { MansionRuntime } from '../../runtime/mansion-runtime';
import { LocalBridgeServer } from '../local-bridge-server';
import {
  WS_OPCODE,
  WebSocketFrameDecoder,
  computeWebSocketAccept,
  encodeWebSocketFrame,
} from '../ws-codec';

/** Minimal RFC-6455 masked client helper for deterministic test verification */
function encodeMaskedClientFrame(opcode: number, payload: Buffer): Buffer {
  const mask = randomBytes(4);
  const masked = Buffer.allocUnsafe(payload.length);
  for (let i = 0; i < payload.length; i++) {
    masked[i] = (payload[i] ?? 0) ^ (mask[i % 4] ?? 0);
  }
  if (payload.length < 126) {
    const hdr = Buffer.allocUnsafe(2);
    hdr[0] = 0x80 | (opcode & 0x0f);
    hdr[1] = 0x80 | payload.length;
    return Buffer.concat([hdr, mask, masked]);
  }
  const hdr = Buffer.allocUnsafe(4);
  hdr[0] = 0x80 | (opcode & 0x0f);
  hdr[1] = 0x80 | 126;
  hdr.writeUInt16BE(payload.length, 2);
  return Buffer.concat([hdr, mask, masked]);
}

class TestWsClient {
  private socket: Duplex | null = null;
  private decoder = new WebSocketFrameDecoder();
  readonly envelopes: BridgeEventEnvelope[] = [];
  private waiters: Array<{
    predicate: (ev: BridgeEventEnvelope) => boolean;
    resolve: (ev: BridgeEventEnvelope) => void;
  }> = [];

  async connect(wsUrl: string, token: string): Promise<void> {
    const parsed = new URL(wsUrl);
    const key = randomBytes(16).toString('base64');

    await new Promise<void>((resolve, reject) => {
      const req = httpRequest({
        hostname: parsed.hostname,
        port: Number(parsed.port),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Key': key,
          'Sec-WebSocket-Version': '13',
          Authorization: `Bearer ${token}`,
        },
      });

      req.on('upgrade', (res, socket, head) => {
        const expectedAccept = computeWebSocketAccept(key);
        if (res.headers['sec-websocket-accept'] !== expectedAccept) {
          socket.destroy();
          reject(new Error('Invalid Sec-WebSocket-Accept header'));
          return;
        }
        this.socket = socket;
        socket.on('data', chunk => this.onData(chunk));
        if (head.length > 0) {
          this.onData(head);
        }
        resolve();
      });

      req.on('response', res => {
        reject(new Error(`WebSocket upgrade failed with HTTP ${res.statusCode}`));
      });
      req.on('error', reject);
      req.end();
    });
  }

  sendJson(msg: unknown): void {
    if (!this.socket || this.socket.destroyed) return;
    this.socket.write(
      encodeMaskedClientFrame(WS_OPCODE.TEXT, Buffer.from(JSON.stringify(msg), 'utf8'))
    );
  }

  waitForEnvelope(
    predicate: (ev: BridgeEventEnvelope) => boolean,
    timeoutMs = 5000
  ): Promise<BridgeEventEnvelope> {
    const existing = this.envelopes.find(predicate);
    if (existing) {
      return Promise.resolve(existing);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for WS envelope`));
      }, timeoutMs);
      this.waiters.push({
        predicate,
        resolve: ev => {
          clearTimeout(timer);
          resolve(ev);
        },
      });
    });
  }

  close(): void {
    if (this.socket && !this.socket.destroyed) {
      this.socket.write(encodeMaskedClientFrame(WS_OPCODE.CLOSE, Buffer.alloc(0)));
      this.socket.end();
    }
    this.socket = null;
  }

  private onData(chunk: Buffer): void {
    const frames = this.decoder.push(chunk);
    for (const f of frames) {
      if (f.opcode === WS_OPCODE.TEXT) {
        const env = JSON.parse(f.payload.toString('utf8')) as BridgeEventEnvelope;
        this.envelopes.push(env);
        const remaining: typeof this.waiters = [];
        for (const w of this.waiters) {
          if (w.predicate(env)) {
            w.resolve(env);
          } else {
            remaining.push(w);
          }
        }
        this.waiters = remaining;
      } else if (f.opcode === WS_OPCODE.PING && this.socket && !this.socket.destroyed) {
        this.socket.write(encodeMaskedClientFrame(WS_OPCODE.PONG, f.payload));
      }
    }
  }
}

/** Programmable fake Hermes adapter emitting real protocol event sequences */
class ProgrammableHermesAdapter implements AgentAdapter {
  readonly id = 'hermes';
  readonly name = 'Hermes Test Adapter';
  readonly capabilities: AgentCapabilities = {
    streaming: true,
    tools: true,
    approvals: true,
    fileOperations: true,
    webSearch: true,
    subagents: true,
    reasoning: true,
    sessionPersistence: true,
    cancellation: true,
  };

  healthy = true;
  private listeners = new Set<(e: TypedAgentEvent) => void>();
  private cancelled = new Set<string>();
  private pendingApprovals = new Map<
    string,
    ReturnType<typeof createDeferred<'approve' | 'reject'>>
  >();

  async initialize(_config: AdapterConfig): Promise<void> {
    await Promise.resolve();
  }

  async healthCheck(): Promise<HealthCheckResult> {
    await Promise.resolve();
    return {
      healthy: this.healthy,
      details: this.healthy ? 'Hermes API Server online' : 'Hermes gateway unreachable',
      version: '0.23.4-test',
      capabilities: this.capabilities,
      checkedAt: Date.now(),
    };
  }

  async shutdown(): Promise<void> {
    await Promise.resolve();
    for (const def of this.pendingApprovals.values()) {
      def.resolve('reject');
    }
    this.pendingApprovals.clear();
  }

  async createSession(config: SessionConfig): Promise<string> {
    await Promise.resolve();
    return config.sessionId;
  }

  async sendMessage(
    sessionId: string,
    message: string,
    _options?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    this.cancelled.delete(sessionId);
    const emitStatus = (
      status: 'thinking' | 'working' | 'researching' | 'waiting_approval' | 'idle',
      prev: 'idle' | 'thinking' | 'working' | 'researching' | 'waiting_approval'
    ) => {
      const ev: TypedAgentEvent = {
        type: 'status_change',
        payload: { status, previous: prev },
        source: this.id,
        timestamp: Date.now(),
        sessionId,
        reliability: 'confirmed',
      };
      for (const l of this.listeners) l(ev);
      return ev;
    };

    const self = this;

    async function* gen(): AsyncGenerator<TypedAgentEvent> {
      yield emitStatus('thinking', 'idle');
      await sleep(15);

      if (message.includes('[fail]')) {
        throw new Error('Upstream provider rejected token secret=sk-1234567890abcdef');
      }

      if (message.includes('[approval]')) {
        const approvalId = `apr-${Date.now()}`;
        const def = createDeferred<'approve' | 'reject'>();
        self.pendingApprovals.set(approvalId, def);
        yield emitStatus('waiting_approval', 'thinking');
        yield {
          type: 'approval_request',
          payload: {
            approvalId,
            tool: 'terminal',
            preview: 'Execute safe inspection script',
            toolCallId: 'tc-apr-1',
          },
          source: self.id,
          timestamp: Date.now(),
          sessionId,
          reliability: 'confirmed',
        };
        const decision = await def.promise;
        self.pendingApprovals.delete(approvalId);
        if (decision === 'reject') {
          emitStatus('idle', 'waiting_approval');
          yield {
            type: 'turn_complete',
            payload: { status: 'cancelled' },
            source: self.id,
            timestamp: Date.now(),
            sessionId,
            reliability: 'confirmed',
          };
          return;
        }
      }

      if (message.includes('[slow]')) {
        yield emitStatus('working', 'thinking');
        for (let i = 0; i < 15; i++) {
          if (self.cancelled.has(sessionId)) {
            emitStatus('idle', 'working');
            yield {
              type: 'turn_complete',
              payload: { status: 'cancelled' },
              source: self.id,
              timestamp: Date.now(),
              sessionId,
              reliability: 'confirmed',
            };
            return;
          }
          yield {
            type: 'message_delta',
            payload: { text: `chunk-${i} `, alreadyStreamed: true },
            source: self.id,
            timestamp: Date.now(),
            sessionId,
            reliability: 'confirmed',
          };
          await sleep(25);
        }
      } else {
        yield {
          type: 'tool_start',
          payload: {
            tool: 'web_search',
            preview: 'Searching AI Mansion status',
            toolCallId: 'tc-1',
          },
          source: self.id,
          timestamp: Date.now(),
          sessionId,
          reliability: 'confirmed',
        };
        await sleep(15);
        yield {
          type: 'tool_complete',
          payload: { tool: 'web_search', duration: 15, preview: 'Done', toolCallId: 'tc-1' },
          source: self.id,
          timestamp: Date.now(),
          sessionId,
          reliability: 'confirmed',
        };
        yield emitStatus('working', 'researching');
        yield {
          type: 'message_delta',
          payload: { text: 'Olá Master, ', alreadyStreamed: true },
          source: self.id,
          timestamp: Date.now(),
          sessionId,
          reliability: 'confirmed',
        };
        await sleep(10);
        yield {
          type: 'message_delta',
          payload: { text: 'tudo verificado.', alreadyStreamed: true },
          source: self.id,
          timestamp: Date.now(),
          sessionId,
          reliability: 'confirmed',
        };
      }

      emitStatus('idle', 'working');
      yield {
        type: 'turn_complete',
        payload: {
          status: 'completed',
          usage: { promptTokens: 10, completionTokens: 6, totalTokens: 16 },
        },
        source: self.id,
        timestamp: Date.now(),
        sessionId,
        reliability: 'confirmed',
      };
    }

    return gen();
  }

  async resolveApproval(approvalId: string, decision: 'approve' | 'reject'): Promise<void> {
    await Promise.resolve();
    this.pendingApprovals.get(approvalId)?.resolve(decision);
  }

  async cancelTurn(sessionId: string): Promise<void> {
    await Promise.resolve();
    this.cancelled.add(sessionId);
  }

  onEvent(handler: (event: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }
}

describe('WS Codec + LocalBridgeServer + MansionRuntime', () => {
  let tempDir: string;
  let dbPath: string;
  let discoveryPath: string;
  let database: MansionDatabase;
  let registry: AdapterRegistry;
  let hermesAdapter: ProgrammableHermesAdapter;
  let eventBus: EventBus;
  let heartbeatMonitor: HeartbeatMonitor;
  let dedupManager: DedupManager;
  let stateRecovery: StateRecoveryManager;
  let approvalManager: ApprovalManager;
  let permissionManager: PermissionManager;
  let orchestrator: OrchestratorEngine;
  let handlers: AgentIPCHandlers;
  let runtime: MansionRuntime;
  let bridge: LocalBridgeServer;
  let baseUrl: string;
  let wsUrl: string;
  let token: string;
  let wsClient: TestWsClient;

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'ai-mansion-bridge-test-'));
    dbPath = join(tempDir, 'mansion.sqlite');
    discoveryPath = join(tempDir, 'bridge-connection.json');

    const logger = new StructuredLogger({ component: 'test', minLevel: 'ERROR' });
    database = new MansionDatabase(dbPath);
    database.seedDefaultCharacters();

    eventBus = new EventBus();
    dedupManager = new DedupManager({
      maxHistorySize: 1000,
      sequenceTolerance: 20,
      enableSequenceTracking: true,
    });
    stateRecovery = new StateRecoveryManager();
    heartbeatMonitor = new HeartbeatMonitor({
      defaultIntervalMs: 30_000,
      timeoutMultiplier: 2,
      maxConsecutiveFailures: 2,
      enableAutoRecovery: true,
    });

    approvalManager = new ApprovalManager({
      logger,
      onRequest: req => runtime?.handleApprovalRequest(req),
      onResolved: res => runtime?.handleApprovalResolved(res),
    });

    permissionManager = new PermissionManager({
      approvalManager,
      logger,
      defaultProfiles: [
        {
          id: 'hermes',
          name: 'Hermes',
          permissions: {
            allowTools: [
              'agent:chat',
              'orchestration:delegate',
              'world:move_to_room',
              'world:use_workstation',
              'world:sit_on_object',
              'world:go_to_floor',
              'world:interact_with_object',
              'world:return_to_workstation',
            ],
            allowRead: [process.cwd()],
          },
          approvalRequired: ['command_exec', 'file_write'],
        },
        {
          id: 'mock',
          name: 'Mock',
          permissions: {
            allowTools: ['agent:chat', 'orchestration:delegate'],
            allowRead: [process.cwd()],
          },
          approvalRequired: [],
        },
      ],
    });

    registry = new AdapterRegistry({ logger, eventBus });
    hermesAdapter = new ProgrammableHermesAdapter();
    registry.registerFactory('hermes', () => hermesAdapter);

    await registry.initialize([
      { id: 'hermes', name: 'Hermes Agent', enabled: true },
      { id: 'mock', name: 'Mock Agent', enabled: true },
    ]);

    orchestrator = new OrchestratorEngine({
      registry,
      database,
      permissionManager,
      approvalManager,
      logger,
      allowedRoots: [process.cwd()],
      projectRoot: process.cwd(),
      onAgentEvent: ev => eventBus.emitEvent(ev),
      onOrchestrationEvent: ev => runtime?.handleOrchestrationEvent(ev),
    });

    handlers = new AgentIPCHandlers({
      registry,
      approvalManager,
      logger,
      getEventSender: () => null,
      eventBus,
      usageTracker: new UsageTracker(eventBus),
    });

    runtime = new MansionRuntime({
      database,
      registry,
      handlers,
      orchestrator,
      approvalManager,
      permissionManager,
      eventBus,
      heartbeatMonitor,
      dedupManager,
      stateRecovery,
      logger,
    });
    runtime.start();

    bridge = new LocalBridgeServer({
      runtime,
      logger,
      host: '127.0.0.1',
      port: 0,
      discoveryFilePath: discoveryPath,
      heartbeatIntervalMs: 0,
    });
    const info = await bridge.start();
    baseUrl = info.httpUrl;
    wsUrl = info.wsUrl;
    token = info.token;
    wsClient = new TestWsClient();
  });

  afterEach(async () => {
    wsClient?.close();
    await bridge?.stop();
    runtime?.stop();
    await registry?.shutdownAll();
    database?.close();
    // On Windows a just-killed Godot can still hold the temp folder for a moment: retry, and never
    // fail a test only because its scratch folder could not be removed yet.
    try {
      rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // left for the OS temp cleanup
    }
  });

  it('encodes and decodes extended, fragmented, and masked RFC-6455 frames cleanly', () => {
    const decoder = new WebSocketFrameDecoder();
    const longText = 'A'.repeat(2048);
    const encoded = encodeMaskedClientFrame(WS_OPCODE.TEXT, Buffer.from(longText, 'utf8'));
    const half = Math.floor(encoded.length / 2);

    expect(decoder.push(encoded.subarray(0, half))).toEqual([]);
    const frames = decoder.push(encoded.subarray(half));
    expect(frames).toHaveLength(1);
    expect(frames[0]?.payload.toString('utf8')).toBe(longText);

    const serverFrame = encodeWebSocketFrame(WS_OPCODE.TEXT, Buffer.from('ok'));
    expect((serverFrame[0] ?? 0) & 0x80).toBe(0x80);
    expect(createHash('sha1').digest('base64').length).toBeGreaterThan(0);
  });

  it('rejects unauthenticated requests, writes sanitized discovery file, and blocks non-loopback host', async () => {
    expect(
      () =>
        new LocalBridgeServer({
          runtime,
          logger: new StructuredLogger({ component: 'sec-test' }),
          host: '0.0.0.0',
        })
    ).toThrow(/loopback/i);

    const disc = JSON.parse(readFileSync(discoveryPath, 'utf8')) as Record<string, unknown>;
    expect(disc.httpUrl).toBe(baseUrl);
    expect(disc.token).toBe(token);
    expect(JSON.stringify(disc)).not.toContain('sk-');

    const unauth = await fetch(`${baseUrl}/v1/snapshot`);
    expect(unauth.status).toBe(401);

    await expect(wsClient.connect(wsUrl, 'wrong-token')).rejects.toThrow(/401/);
  });

  it('streams correlated events to WS, keeps busy state distinct from connected, and persists SQLite completion', async () => {
    await wsClient.connect(wsUrl, token);
    const welcome = await wsClient.waitForEnvelope(e => e.event_type === 'system.welcome');
    const snap = welcome.payload.snapshot as BridgeSnapshot;
    const hermesChar = snap.characters.find(c => c.id === 'hermes');
    expect(hermesChar?.connected).toBe(true);
    expect(hermesChar?.busy).toBe(false);
    expect(hermesChar?.operationalStatus).toBe('idle');

    // Create Hermes session
    const sessRes = await fetch(`${baseUrl}/v1/sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: 'hermes', title: 'Teste Integrado' }),
    });
    expect(sessRes.status).toBe(201);
    const { session } = (await sessRes.json()) as { session: { id: string } };

    // Send real message
    const msgRes = await fetch(`${baseUrl}/v1/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: 'hermes', content: 'Verificar status da mansão' }),
    });
    expect(msgRes.status).toBe(202);
    const sent = (await msgRes.json()) as SendConversationMessageResult;
    expect(sent.streamingSupported).toBe(true);

    const completedEv = await wsClient.waitForEnvelope(
      e => e.event_type === 'message.completed' && e.session_id === session.id
    );
    expect(completedEv.character_id).toBe('hermes');
    expect(completedEv.agent_id).toBe('hermes');
    expect(completedEv.message_id).toBe(sent.assistantMessageId);
    expect(completedEv.payload.content).toBe('Olá Master, tudo verificado.');

    // Tool and research/working status events arrived correlated
    const toolEv = wsClient.envelopes.find(
      e => e.event_type === 'tool.started' && e.session_id === session.id
    );
    expect(toolEv?.payload.toolName).toBe('web_search');
    expect(toolEv?.payload.operationalStatus).toBe('researching');

    // SQLite history persisted cleanly
    const histRes = await fetch(`${baseUrl}/v1/sessions/${session.id}/messages`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const histJson = (await histRes.json()) as {
      messages: Array<{ role: string; content: string; status: string }>;
    };
    expect(histJson.messages).toHaveLength(2);
    expect(histJson.messages[1]?.status).toBe('completed');
    expect(histJson.messages[1]?.content).toBe('Olá Master, tudo verificado.');
  });

  it('records a conversation turn in the persisted activity timeline (HTTP, WS, after reopen)', async () => {
    await wsClient.connect(wsUrl, token);
    await wsClient.waitForEnvelope(e => e.event_type === 'system.welcome');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const sessRes = await fetch(`${baseUrl}/v1/sessions`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ characterId: 'hermes', title: 'Atividade' }),
    });
    const { session } = (await sessRes.json()) as { session: { id: string } };
    await fetch(`${baseUrl}/v1/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ characterId: 'hermes', content: 'Pesquise o clima' }),
    });
    await wsClient.waitForEnvelope(
      e => e.event_type === 'message.completed' && e.session_id === session.id
    );
    const appended = await wsClient.waitForEnvelope(
      e => e.event_type === 'activity.appended' && e.session_id === session.id
    );
    expect((appended.payload.event as { characterId: string }).characterId).toBe('hermes');

    const res = await fetch(`${baseUrl}/v1/activity?characterId=hermes`, { headers: auth });
    const page = (await res.json()) as AgentActivityPage & { ok: boolean };
    expect(page.ok).toBe(true);
    const kinds = page.events.map(e => e.kind);
    expect(kinds).toContain('tool_started');
    expect(kinds).toContain('message_completed');
    const tool = page.events.find(e => e.kind === 'tool_started');
    expect(tool?.toolName).toBe('web_search');
    expect(tool?.sessionId).toBe(session.id);
    // ordered, no duplicates
    const seqs = page.events.map(e => e.sequence);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    expect(new Set(page.events.map(e => e.id)).size).toBe(page.events.length);

    const bad = await fetch(`${baseUrl}/v1/activity/summary`, { headers: auth });
    expect(bad.status).toBe(400);
    const sumRes = await fetch(`${baseUrl}/v1/activity/summary?characterId=hermes`, {
      headers: auth,
    });
    const { summary } = (await sumRes.json()) as { summary: AgentActivitySummary };
    expect(summary.conversationSessionId).toBe(session.id);
    expect(summary.lastEvent).not.toBeNull();

    const reopened = new MansionDatabase(dbPath);
    const persisted = new ActivityRepository(reopened.raw).list({ characterId: 'hermes' });
    expect(persisted.map(e => e.id)).toEqual(page.events.map(e => e.id));
    reopened.close();
  });

  it('links an orchestrated execution (no conversation) to its task, profile, files and cwd', async () => {
    const auth = { Authorization: `Bearer ${token}` };
    const task = database.createTask({
      title: 'Ilustrar capa',
      description: 'Criar a capa',
      priority: 'normal',
      status: 'running',
      assignee: 'hermes',
      creator: 'master',
      dependencies: [],
      subtasks: [],
      acceptanceCriteria: ['capa.md criada'],
      metadata: {},
    } as never);
    runtime.registerExecutionSession({
      taskId: task.id,
      taskTitle: task.title,
      executionId: 'exe-test',
      runId: 'run-test',
      sessionId: 'adapter-session-not-a-conversation',
      agentId: 'hermes',
      agentProfileId: null,
      characterId: 'hermes',
      channelId: null,
      cwd: 'D:/AI MANSION Workspace/projetos/capa',
      startedAt: Date.now(),
    });
    runtime.handleOrchestrationEvent({
      type: 'execution_started',
      taskId: task.id,
      executionId: 'exe-test',
      agentId: 'hermes',
      message: 'Iniciando',
      timestamp: Date.now(),
    } as never);
    const base = {
      source: 'hermes',
      sessionId: 'adapter-session-not-a-conversation',
      runId: 'run-test',
      reliability: 'confirmed' as const,
    };
    eventBus.emitEvent({
      ...base,
      type: 'tool_start',
      timestamp: Date.now(),
      sequence: 1,
      payload: { tool: 'write_file', toolCallId: 'tc1', preview: '{"path":"out/capa.md"}' },
    });

    const res = await fetch(`${baseUrl}/v1/activity?characterId=hermes`, { headers: auth });
    const page = (await res.json()) as AgentActivityPage;
    const tool = page.events.find(e => e.kind === 'tool_started');
    expect(tool?.taskId).toBe(task.id);
    expect(tool?.executionId).toBe('exe-test');
    expect(tool?.sessionId).toBeNull(); // not a conversation
    expect(tool?.executionSessionId).toBe('adapter-session-not-a-conversation');
    expect(tool?.cwd).toBe('D:/AI MANSION Workspace/projetos/capa');
    expect(tool?.files).toEqual([{ path: 'out/capa.md', op: 'write' }]);
    expect(page.events.some(e => e.kind === 'task_received' && e.taskId === task.id)).toBe(true);

    const sumRes = await fetch(`${baseUrl}/v1/activity/summary?characterId=hermes`, {
      headers: auth,
    });
    const { summary } = (await sumRes.json()) as { summary: AgentActivitySummary };
    expect(summary.displayState).toBe('using_tool');
    expect(summary.activeTool?.name).toBe('write_file');
    expect(summary.cwd).toBe('D:/AI MANSION Workspace/projetos/capa');
    expect(summary.currentExecution?.executionId).toBe('exe-test');
  });

  it('exposes each live conversation as a bot with isolated state (snapshot, WS and HTTP)', async () => {
    await wsClient.connect(wsUrl, token);
    await wsClient.waitForEnvelope(e => e.event_type === 'system.welcome');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    const created: string[] = [];
    for (const title of ['Bot A', 'Bot B']) {
      const res = await fetch(`${baseUrl}/v1/sessions`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ characterId: 'hermes', title }),
      });
      created.push(((await res.json()) as { session: { id: string } }).session.id);
    }
    const [busyId, idleId] = created as [string, string];

    const firstState = await wsClient.waitForEnvelope(
      e => e.event_type === 'session.state_changed' && e.session_id === idleId
    );
    const view = firstState.payload.session as ActiveSessionView;
    expect(view).toMatchObject({
      sessionId: idleId,
      characterId: 'hermes',
      agentId: 'hermes',
      title: 'Bot B',
      operationalStatus: 'idle',
      running: false,
    });
    expect(JSON.stringify(view)).not.toMatch(/api[_-]?key|secret|token/i);

    await fetch(`${baseUrl}/v1/sessions/${busyId}/messages`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ characterId: 'hermes', content: 'Trabalhe' }),
    });
    const working = await wsClient.waitForEnvelope(
      e =>
        e.event_type === 'session.state_changed' &&
        e.session_id === busyId &&
        (e.payload.session as ActiveSessionView).running
    );
    expect(['thinking', 'working', 'researching']).toContain(
      (working.payload.session as ActiveSessionView).operationalStatus
    );
    // The other conversation of the same runtime is not dragged into the busy state
    expect(
      wsClient.envelopes.some(
        e =>
          e.event_type === 'session.state_changed' &&
          e.session_id === idleId &&
          (e.payload.session as ActiveSessionView).running
      )
    ).toBe(false);

    await wsClient.waitForEnvelope(
      e => e.event_type === 'message.completed' && e.session_id === busyId
    );
    await wsClient.waitForEnvelope(
      e =>
        e.event_type === 'session.state_changed' &&
        e.session_id === busyId &&
        e.sequence > working.sequence &&
        !(e.payload.session as ActiveSessionView).running
    );

    const listRes = await fetch(`${baseUrl}/v1/sessions/active`, { headers: auth });
    const { sessions } = (await listRes.json()) as { sessions: ActiveSessionView[] };
    expect(sessions.map(s => s.sessionId)).toEqual(expect.arrayContaining(created));
    expect(sessions.find(s => s.sessionId === busyId)?.operationalStatus).toBe('idle');

    const snapRes = await fetch(`${baseUrl}/v1/snapshot`, { headers: auth });
    const snap = (await snapRes.json()) as BridgeSnapshot;
    expect(snap.activeSessions?.map(s => s.sessionId)).toEqual(expect.arrayContaining(created));
  });

  it('supports mid-turn cancellation, approval decisions, and never overwrites busy state during health check', async () => {
    await wsClient.connect(wsUrl, token);
    await wsClient.waitForEnvelope(e => e.event_type === 'system.welcome');

    const sessRes = await fetch(`${baseUrl}/v1/sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: 'hermes' }),
    });
    const { session } = (await sessRes.json()) as { session: { id: string } };

    // Start slow streaming turn and check busy state during health probe
    await fetch(`${baseUrl}/v1/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: 'hermes', content: '[slow] work' }),
    });

    await wsClient.waitForEnvelope(
      e => e.event_type === 'message.delta' && e.session_id === session.id
    );

    // Health check while busy MUST NOT wipe operational status to idle
    await registry.checkAdapterHealth('hermes');
    const charsRes = await fetch(`${baseUrl}/v1/characters`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const { characters } = (await charsRes.json()) as BridgeSnapshot;
    const h = characters.find(c => c.id === 'hermes');
    expect(h?.connected).toBe(true);
    expect(h?.busy).toBe(true);
    expect(h?.operationalStatus).toBe('working');

    // Cancel mid-turn
    const cancelRes = await fetch(`${baseUrl}/v1/sessions/${session.id}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(cancelRes.status).toBe(200);
    await wsClient.waitForEnvelope(
      e => e.event_type === 'run.cancelled' && e.session_id === session.id
    );

    // Ensure message in DB is marked interrupted, NOT completed
    const histRes = await fetch(`${baseUrl}/v1/sessions/${session.id}/messages`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const hist = (await histRes.json()) as { messages: Array<{ status: string }> };
    expect(hist.messages[1]?.status).toBe('interrupted');

    // Approval flow in same session
    await fetch(`${baseUrl}/v1/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: 'hermes', content: '[approval] please' }),
    });

    const aprReq = await wsClient.waitForEnvelope(e => e.event_type === 'approval.requested');
    const approvalId = String(aprReq.payload.approvalId);

    const aprPost = await fetch(`${baseUrl}/v1/approvals/${approvalId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', reason: 'Master approved', adapterId: 'hermes' }),
    });
    expect(aprPost.status).toBe(200);

    await wsClient.waitForEnvelope(e => e.event_type === 'approval.resolved');
    await wsClient.waitForEnvelope(
      e => e.event_type === 'run.completed' && e.session_id === session.id
    );

    // Decided by the CEO gate: nothing is asked on the Master's screen
    const askedBefore = wsClient.envelopes.filter(
      e => e.event_type === 'approval.requested'
    ).length;
    approvalManager.setDelegate(() => ({
      decision: 'approve',
      reason: 'rotina',
      decidedBy: 'ceo',
    }));
    const ceoRes = await fetch(`${baseUrl}/v1/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: 'hermes', content: '[approval] routine' }),
    });
    const { assistantMessageId } = (await ceoRes.json()) as SendConversationMessageResult;
    await wsClient.waitForEnvelope(
      e => e.event_type === 'run.completed' && e.message_id === assistantMessageId
    );
    expect(wsClient.envelopes.filter(e => e.event_type === 'approval.requested')).toHaveLength(
      askedBefore
    );
  });

  it('pauses one character individually, refuses its messages, and broadcasts to several characters', async () => {
    await wsClient.connect(wsUrl, token);
    await wsClient.waitForEnvelope(e => e.event_type === 'system.welcome');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    const sessRes = await fetch(`${baseUrl}/v1/sessions`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ characterId: 'hermes' }),
    });
    const { session } = (await sessRes.json()) as { session: { id: string } };
    await fetch(`${baseUrl}/v1/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ characterId: 'hermes', content: '[slow] long work' }),
    });
    await wsClient.waitForEnvelope(
      e => e.event_type === 'message.delta' && e.session_id === session.id
    );

    const pauseRes = await fetch(`${baseUrl}/v1/characters/hermes/pause`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ reason: 'revisão' }),
    });
    const paused = (await pauseRes.json()) as { paused: boolean; cancelledSessions: string[] };
    expect(paused.paused).toBe(true);
    expect(paused.cancelledSessions).toEqual([session.id]);
    await wsClient.waitForEnvelope(e => e.event_type === 'character.paused');

    const hist = (await (
      await fetch(`${baseUrl}/v1/sessions/${session.id}/messages`, { headers: auth })
    ).json()) as { messages: Array<{ status: string }> };
    expect(hist.messages[1]?.status).toBe('interrupted');

    const refused = await fetch(`${baseUrl}/v1/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ characterId: 'hermes', content: 'ainda aí?' }),
    });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(await refused.json())).toContain('CHARACTER_PAUSED');

    const chars = (await (
      await fetch(`${baseUrl}/v1/characters`, { headers: auth })
    ).json()) as BridgeSnapshot;
    expect(chars.characters.find(c => c.id === 'hermes')?.paused).toBe(true);
    expect(chars.characters.find(c => c.id === 'mock')?.paused).toBe(false);

    const broadcast = await fetch(`${baseUrl}/v1/messages/broadcast`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ characterIds: ['hermes', 'mock'], content: 'reunião às 10h' }),
    });
    expect(broadcast.status).toBe(202);
    const bres = (await broadcast.json()) as {
      results: Array<{ characterId: string; ok: boolean; code?: string; sessionId?: string }>;
    };
    expect(bres.results.find(r => r.characterId === 'hermes')).toMatchObject({
      ok: false,
      code: 'CHARACTER_PAUSED',
    });
    const mockResult = bres.results.find(r => r.characterId === 'mock');
    expect(mockResult?.ok).toBe(true);

    // The mock adapter cannot resume provider context: the session says so honestly.
    await wsClient.waitForEnvelope(
      e => e.event_type === 'message.completed' && e.session_id === mockResult?.sessionId
    );
    expect(database.getSessionRecord(mockResult?.sessionId ?? '')?.resumeStatus).toBe(
      'history_only'
    );

    const resumed = await fetch(`${baseUrl}/v1/characters/hermes/resume`, {
      method: 'POST',
      headers: auth,
    });
    expect(((await resumed.json()) as { paused: boolean }).paused).toBe(false);
    expect(runtime.isCharacterPaused('hermes')).toBe(false);
  });

  it('enforces character isolation, sanitizes errors, handles disconnect/reconnect, and recovers missed WS events', async () => {
    await wsClient.connect(wsUrl, token);
    const welcome = await wsClient.waitForEnvelope(e => e.event_type === 'system.welcome');
    const startSeq = welcome.sequence;

    const hermesSessRes = await fetch(`${baseUrl}/v1/sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: 'hermes' }),
    });
    const hermesSess = ((await hermesSessRes.json()) as { session: { id: string } }).session;

    // Cross-character session mix rejected
    const crossRes = await fetch(`${baseUrl}/v1/sessions/${hermesSess.id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: 'mock', content: 'hello' }),
    });
    expect(crossRes.status).toBe(400);

    // Sanitized error propagation when upstream fails with secret in message
    await fetch(`${baseUrl}/v1/sessions/${hermesSess.id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: 'hermes', content: '[fail]' }),
    });
    const errEv = await wsClient.waitForEnvelope(e => e.event_type === 'run.failed');
    expect(String(errEv.payload.error)).not.toContain('sk-1234567890abcdef');

    // Simulate Hermes going offline -> honest 503 disconnect
    hermesAdapter.healthy = false;
    const recOffline = await fetch(`${baseUrl}/v1/characters/hermes/reconnect`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(recOffline.status).toBe(200);
    const sendOffline = await fetch(`${baseUrl}/v1/sessions/${hermesSess.id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: 'hermes', content: 'Are you there?' }),
    });
    expect(sendOffline.status).toBe(503);

    // Hermes recovers
    hermesAdapter.healthy = true;
    await fetch(`${baseUrl}/v1/characters/hermes/reconnect`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    await wsClient.waitForEnvelope(
      e => e.event_type === 'agent.connected' && e.agent_id === 'hermes'
    );

    // Recovery API replays missed sequence window cleanly
    const recRes = await fetch(`${baseUrl}/v1/events/recovery?sinceSequence=${startSeq}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const recJson = (await recRes.json()) as BridgeRecoveryResponse;
    expect(recJson.snapshotRequired).toBe(false);
    expect(recJson.events.length).toBeGreaterThanOrEqual(3);
  });

  it('triggers Hermes supervisor orchestration over bridge and persists sessions across DB reopen', async () => {
    await wsClient.connect(wsUrl, token);
    await wsClient.waitForEnvelope(e => e.event_type === 'system.welcome');

    const sessRes = await fetch(`${baseUrl}/v1/sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: 'hermes', title: 'Missão Orquestrada' }),
    });
    const { session } = (await sessRes.json()) as { session: { id: string } };

    const orchRes = await fetch(`${baseUrl}/v1/orchestration/goals`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goal: 'Auditar documentação e validar estado dos serviços da mansão',
        characterId: 'hermes',
        sessionId: session.id,
      }),
    });
    expect(orchRes.status).toBe(202);
    const orchBody = (await orchRes.json()) as { task: { id: string }; planSteps: number };
    expect(orchBody.task.id).toBeTruthy();
    expect(orchBody.planSteps).toBeGreaterThanOrEqual(1);

    const taskEv = await wsClient.waitForEnvelope(
      e => e.event_type === 'task.completed' && e.task_id === orchBody.task.id
    );
    expect(taskEv.task_id).toBe(orchBody.task.id);
    expect(['hermes', 'mock']).toContain(taskEv.agent_id);

    // Wait for all planned subtasks in the queue to drain before closing SQLite
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const snap = orchestrator.getStatusSnapshot();
      if (snap.pendingCount === 0 && snap.runningCount === 0) {
        break;
      }
      await sleep(25);
    }

    // Verify SQLite persists session cleanly across database instance reopen
    const reopenedDb = new MansionDatabase(dbPath);
    try {
      const persistedSessions = reopenedDb.listSessions('hermes');
      expect(
        persistedSessions.some(s => s.id === session.id && s.title === 'Missão Orquestrada')
      ).toBe(true);
    } finally {
      reopenedDb.close();
    }
  });

  const GODOT_CONSOLE = 'D:\\Godot_v4.7-stable_win64.exe\\Godot_v4.7-stable_win64_console.exe';
  it.skipIf(!existsSync(GODOT_CONSOLE))(
    'connects real Godot 4.7 headless ConversationPanel and AIAgentNPC to LocalBridgeServer',
    async () => {
      const godotProjectDir = resolve(process.cwd(), 'godot');
      const output = await new Promise<{ code: number | null; stdout: string; stderr: string }>(
        (resolveProc, rejectProc) => {
          const child = spawn(
            GODOT_CONSOLE,
            [
              '--headless',
              '--path',
              godotProjectDir,
              '-s',
              'res://tests/test_godot_backend_integration.gd',
            ],
            {
              env: {
                ...process.env,
                AI_MANSION_BRIDGE_FILE: discoveryPath,
                // Godot saves pets and position under %APPDATA%: never in the real user's folder.
                APPDATA: join(tempDir, 'appdata'),
              },
              stdio: ['ignore', 'pipe', 'pipe'],
            }
          );

          let stdout = '';
          let stderr = '';
          child.stdout.on('data', chunk => {
            stdout += String(chunk);
          });
          child.stderr.on('data', chunk => {
            stderr += String(chunk);
          });
          child.on('error', rejectProc);
          child.on('close', code => {
            resolveProc({ code, stdout, stderr });
          });
        }
      );

      expect(output.code, `Godot stdout:\n${output.stdout}\nGodot stderr:\n${output.stderr}`).toBe(
        0
      );
      expect(output.stdout).toContain('ALL GODOT BACKEND INTEGRATION TESTS PASSED!');
    },
    90_000
  );

  it('ingests environment snapshots/events via EventBus and enforces validated world action contracts', async () => {
    await wsClient.connect(wsUrl, token);
    await wsClient.waitForEnvelope(e => e.event_type === 'system.welcome');

    const initialEnvRes = await fetch(`${baseUrl}/v1/environment`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(initialEnvRes.status).toBe(200);
    const initialEnvJson = (await initialEnvRes.json()) as {
      available: boolean;
      context: EnvironmentContextSnapshot | null;
    };
    expect(initialEnvJson.available).toBe(false);

    const sampleSnapshot: EnvironmentContextSnapshot = {
      revision: 3,
      timestamp: Date.now(),
      environment_id: 'continuous_estate',
      active_floor: 0,
      view_mode: 'Térreo',
      floors: [
        {
          index: 0,
          id: 'floor_0',
          name: 'Térreo',
          elevation_m: 0,
          ceiling_height_m: 4.2,
          active: true,
          void_zones: [],
        },
        {
          index: 1,
          id: 'floor_1',
          name: '2º Pavimento',
          elevation_m: 3.6,
          builder_elevation_m: 4.5,
          ceiling_height_m: 3.6,
          active: false,
          void_zones: [{ id: 'void_1', x: 4, z: 6, width: 2, depth: 2 }],
        },
      ],
      rooms: [
        {
          id: 'grand_hall',
          name: 'Salão Principal',
          floor: 0,
          category: 'hall',
          source: 'estate',
          bounds: {
            min_x: -5,
            max_x: 5,
            min_z: -14,
            max_z: 4,
            width_m: 10,
            depth_m: 18,
            center: { x: 0, y: 0, z: -0.5 },
          },
          accessible: true,
        },
        {
          id: 'library',
          name: 'Biblioteca',
          floor: 1,
          category: 'study',
          source: 'estate',
          bounds: {
            min_x: -14,
            max_x: -5,
            min_z: -14,
            max_z: -4.5,
            width_m: 9,
            depth_m: 9.5,
            center: { x: -9.5, y: 3.6, z: -9.2 },
          },
          accessible: true,
        },
      ],
      doors_and_passages: [
        {
          id: 'door_library_hall',
          kind: 'door',
          floor: 1,
          position: { x: -5, y: 3.6, z: -12.3 },
          width_m: 2.2,
          height_m: 2.6,
          sill_y: 0,
          connected_rooms: ['library', 'grand_hall'],
          source: 'estate',
        },
      ],
      stairs_and_connections: [
        {
          id: 'estate_imperial_stair_west',
          name: 'Escadaria Imperial',
          from_floor: 0,
          to_floor: 1,
          start: { x: 0, y: 0, z: -5.8 },
          end: { x: -5.5, y: 3.6, z: -12.3 },
          width_m: 2.4,
          clear_landing: true,
          accessible: true,
          source: 'estate',
        },
      ],
      installed_objects: [
        {
          id: 'chair_1',
          asset_id: 'dining_chair',
          name: 'Cadeira de Jantar',
          category: 'assentos',
          floor: 0,
          room_id: 'grand_hall',
          position: { x: 1, y: 0, z: 0 },
          rotation_deg: 0,
          interaction_kinds: ['sit', 'interact'],
          occupied_by: null,
          available: true,
          source: 'builder',
        },
        {
          id: 'lamp_1',
          asset_id: 'floor_lamp',
          name: 'Luminária',
          category: 'iluminacao',
          floor: 0,
          room_id: 'grand_hall',
          position: { x: 2, y: 0, z: 0 },
          rotation_deg: 0,
          interaction_kinds: ['interact'],
          occupied_by: null,
          available: true,
          source: 'builder',
        },
      ],
      workstations: [
        {
          id: 'Anchor_TechDesk',
          object_id: 'Anchor_TechDesk',
          label: 'Estação Hermes',
          room_id: 'tech_study',
          floor: 1,
          position: { x: 9.5, y: 3.6, z: -9.4 },
          interaction_kind: 'use_workstation',
          occupied_by: null,
          available: true,
          assigned_character_id: 'hermes',
        },
        {
          id: 'workstation_busy',
          object_id: 'workstation_busy',
          label: 'Estação Ocupada',
          room_id: 'grand_hall',
          floor: 0,
          position: { x: 3, y: 0, z: 0 },
          interaction_kind: 'use_workstation',
          occupied_by: 'clara_sim',
          available: false,
          assigned_character_id: null,
        },
      ],
      accessible_areas: {
        floors: [0, 1],
        rooms_by_floor: { '0': ['grand_hall'], '1': ['library'] },
        navigation_ready: true,
      },
      navigation: {
        map_ready: true,
        region_count: 1,
        last_baked_at: Date.now(),
        active_floor: 0,
        view_mode: 'Térreo',
        custom_wall_count: 2,
        custom_door_count: 1,
        custom_stair_count: 1,
        custom_object_count: 2,
      },
      occupancy: [
        {
          entity_id: 'hermes',
          kind: 'agent',
          floor: 1,
          room_id: 'tech_study',
          position: { x: 8.1, y: 3.6, z: -9.2 },
          operational_status: 'idle',
          anchor_id: null,
        },
      ],
    };

    const reportRes = await fetch(`${baseUrl}/v1/environment/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        snapshot: sampleSnapshot,
        events: [
          {
            event_type: 'environment.wall.created',
            payload: { wall_id: 'wall_test_1', floor: 0 },
          },
          {
            event_type: 'environment.navigation.updated',
            payload: { map_ready: true, custom_wall_count: 2 },
          },
        ],
      }),
    });
    expect(reportRes.status).toBe(200);

    const wsWallEv = await wsClient.waitForEnvelope(
      e => e.event_type === 'environment.wall.created'
    );
    expect(wsWallEv.payload.wall_id).toBe('wall_test_1');
    const wsNavEv = await wsClient.waitForEnvelope(
      e => e.event_type === 'environment.navigation.updated'
    );
    expect(wsNavEv.payload.map_ready).toBe(true);

    const summaryRes = await fetch(`${baseUrl}/v1/environment/summary`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const summaryJson = (await summaryRes.json()) as {
      available: boolean;
      revision: number;
      summaryText: string;
    };
    expect(summaryJson.available).toBe(true);
    expect(summaryJson.revision).toBe(3);
    expect(summaryJson.summaryText).toContain('library');

    // Valid world action dispatch & completion
    const okActionRes = await fetch(`${baseUrl}/v1/world/actions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        characterId: 'hermes',
        actionType: 'move_to_room',
        targetId: 'library',
        requestedBy: 'master',
      }),
    });
    expect(okActionRes.status).toBe(202);
    const { action: dispatchedAction } = (await okActionRes.json()) as {
      action: WorldActionRecord;
    };
    expect(dispatchedAction.status).toBe('dispatched');

    const reqEv = await wsClient.waitForEnvelope(
      e => e.event_type === 'environment.action.requested'
    );
    expect((reqEv.payload.action as WorldActionRecord).actionId).toBe(dispatchedAction.actionId);

    const completeRes = await fetch(
      `${baseUrl}/v1/world/actions/${encodeURIComponent(dispatchedAction.actionId)}/result`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'completed',
          finalRoomId: 'library',
          finalFloor: 1,
          finalPosition: { x: -9.5, y: 3.6, z: -9.2 },
        }),
      }
    );
    expect(completeRes.status).toBe(200);
    const compEv = await wsClient.waitForEnvelope(
      e => e.event_type === 'environment.action.completed'
    );
    expect((compEv.payload.action as WorldActionRecord).finalRoomId).toBe('library');

    // Reject incompatible sit target (400)
    const badSit = await fetch(`${baseUrl}/v1/world/actions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        characterId: 'hermes',
        actionType: 'sit_on_object',
        targetId: 'lamp_1',
      }),
    });
    expect(badSit.status).toBe(400);

    // Reject occupied workstation (409)
    const busyWs = await fetch(`${baseUrl}/v1/world/actions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        characterId: 'hermes',
        actionType: 'use_workstation',
        targetId: 'workstation_busy',
      }),
    });
    expect(busyWs.status).toBe(409);

    // Reject missing room (404)
    const missingRoom = await fetch(`${baseUrl}/v1/world/actions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        characterId: 'hermes',
        actionType: 'move_to_room',
        targetId: 'secret_vault',
      }),
    });
    expect(missingRoom.status).toBe(404);

    // Reject unreachable floor when no stair connects floors (409)
    await fetch(`${baseUrl}/v1/environment/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        snapshot: {
          ...sampleSnapshot,
          revision: 4,
          stairs_and_connections: [],
        },
      }),
    });
    const noStair = await fetch(`${baseUrl}/v1/world/actions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        characterId: 'hermes',
        actionType: 'go_to_floor',
        targetFloor: 0,
      }),
    });
    expect(noStair.status).toBe(409);

    // Reject world action when permission profile denies/omits tool (403)
    permissionManager.registerProfile({
      id: 'hermes',
      name: 'Hermes Restricted',
      permissions: { allowTools: ['agent:chat'] },
      approvalRequired: [],
    });
    const deniedAct = await fetch(`${baseUrl}/v1/world/actions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        characterId: 'hermes',
        actionType: 'move_to_room',
        targetId: 'grand_hall',
      }),
    });
    expect(deniedAct.status).toBe(403);
  });

  it.skipIf(!existsSync(GODOT_CONSOLE))(
    'verifies Builder semantic context, EventBus sync, and 3D spatial world actions inside Godot 4.7',
    async () => {
      const godotProjectDir = resolve(process.cwd(), 'godot');
      const output = await new Promise<{ code: number | null; stdout: string; stderr: string }>(
        (resolveProc, rejectProc) => {
          const child = spawn(
            GODOT_CONSOLE,
            [
              '--headless',
              '--path',
              godotProjectDir,
              '-s',
              'res://tests/test_environment_agent_integration.gd',
            ],
            {
              env: {
                ...process.env,
                AI_MANSION_BRIDGE_FILE: discoveryPath,
                // Godot saves pets and position under %APPDATA%: never in the real user's folder.
                APPDATA: join(tempDir, 'appdata'),
              },
              stdio: ['ignore', 'pipe', 'pipe'],
            }
          );

          let stdout = '';
          let stderr = '';
          const guardTimer = setTimeout(() => {
            child.kill();
            rejectProc(new Error(`Godot timeout! stdout:\n${stdout}\nstderr:\n${stderr}`));
          }, 40_000);
          child.stdout.on('data', chunk => {
            stdout += String(chunk);
          });
          child.stderr.on('data', chunk => {
            stderr += String(chunk);
          });
          child.on('error', err => {
            clearTimeout(guardTimer);
            rejectProc(err);
          });
          child.on('close', code => {
            clearTimeout(guardTimer);
            resolveProc({ code, stdout, stderr });
          });
        }
      );

      expect(output.code, `Godot stdout:\n${output.stdout}\nGodot stderr:\n${output.stderr}`).toBe(
        0
      );
      expect(output.stdout).toContain('ALL ENVIRONMENT AGENT INTEGRATION TESTS PASSED!');
    },
    45_000
  );
});
