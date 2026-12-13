/**
 * Test harness for the Video Production Farm channel tests: real SQLite file, real
 * OrchestratorEngine/OrganizationService, scripted adapter standing in for a provider.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type {
  AdapterApprovalDecision,
  AdapterConfig,
  AdapterId,
  AgentAdapter,
  AgentCapabilities,
  AgentStatus,
  HealthCheckResult,
  MessageOptions,
  PermissionSet,
  SessionConfig,
  TypedAgentEvent,
} from '@shared/types';
import { AdapterRegistry } from '../../adapters';
import { MansionDatabase } from '../../persistence/database';
import { PermissionManager } from '../../security/permission-manager';
import { ApprovalManager } from '../../security/approval-manager';
import { HandoffManager } from '../../orchestration/handoff-manager';
import { OrchestratorEngine } from '../../orchestration/orchestrator-engine';
import { OrganizationService } from '../../orchestration/organization-service';
import { ChannelService } from '../channel-service';
import { ChannelWorkspaceManager } from '../channel-workspace';
import { createFarmDeliverableProcessor } from '../../farm/deliverable-processor';
import { FarmMediaService, type MediaRunner } from '../../farm/media-service';

export interface RecordedCall {
  adapterId: AdapterId;
  sessionId: string;
  sessionConfig: SessionConfig;
  message: string;
}

export type Responder = (call: RecordedCall, index: number) => Promise<string> | string;

export class ScriptedFarmAdapter implements AgentAdapter {
  readonly name: string;
  healthy = true;
  status: AgentStatus = 'idle';
  readonly calls: RecordedCall[] = [];
  readonly cancelled: string[] = [];
  private readonly sessions = new Map<string, SessionConfig>();
  private readonly listeners = new Set<(event: TypedAgentEvent) => void>();

  constructor(
    readonly id: AdapterId,
    private readonly responder: Responder,
    private readonly delayMs = 0
  ) {
    this.name = id;
  }

  get capabilities(): AgentCapabilities {
    return {
      streaming: true,
      tools: false,
      approvals: false,
      fileOperations: false,
      webSearch: false,
      subagents: false,
      reasoning: false,
      sessionPersistence: false,
      cancellation: true,
    };
  }

  getStatus(): AgentStatus {
    return this.status;
  }
  async initialize(_c: AdapterConfig): Promise<void> {
    await Promise.resolve();
  }
  async healthCheck(): Promise<HealthCheckResult> {
    await Promise.resolve();
    return {
      healthy: this.healthy,
      details: 'scripted',
      version: 'test',
      capabilities: this.capabilities,
      checkedAt: Date.now(),
    };
  }
  async shutdown(): Promise<void> {
    await Promise.resolve();
  }
  async createSession(config: SessionConfig): Promise<string> {
    await Promise.resolve();
    this.sessions.set(config.sessionId, config);
    return config.sessionId;
  }
  async sendMessage(
    sessionId: string,
    message: string,
    _o?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    const sessionConfig = this.sessions.get(sessionId);
    if (!sessionConfig) throw new Error(`unknown session ${sessionId}`);
    const call = { adapterId: this.id, sessionId, sessionConfig, message };
    this.calls.push(call);
    const text = await this.responder(call, this.calls.length);
    return this.stream(sessionId, text);
  }
  private async *stream(sessionId: string, text: string): AsyncGenerator<TypedAgentEvent> {
    if (this.delayMs > 0) await new Promise(r => setTimeout(r, this.delayMs));
    if (this.cancelled.includes(sessionId)) {
      yield {
        type: 'turn_complete',
        payload: { status: 'cancelled' },
        source: this.id,
        timestamp: Date.now(),
      };
      return;
    }
    const now = Date.now();
    const events: TypedAgentEvent[] = [
      {
        type: 'message_delta',
        payload: { text, alreadyStreamed: false },
        source: this.id,
        timestamp: now,
      },
      { type: 'message_complete', payload: { text }, source: this.id, timestamp: now },
      { type: 'turn_complete', payload: { status: 'completed' }, source: this.id, timestamp: now },
    ];
    for (const ev of events) {
      for (const l of this.listeners) l(ev);
      yield ev;
    }
  }
  async resolveApproval(_a: string, _d: AdapterApprovalDecision, _r?: string): Promise<void> {
    await Promise.resolve();
  }
  async cancelTurn(sessionId: string): Promise<void> {
    await Promise.resolve();
    this.cancelled.push(sessionId);
  }
  onEvent(handler: (event: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }
}

export interface FarmHarness {
  tempRoot: string;
  dbPath: string;
  db: MansionDatabase;
  registry: AdapterRegistry;
  org: OrganizationService;
  orchestrator: OrchestratorEngine;
  workspaces: ChannelWorkspaceManager;
  channels: ChannelService;
  media: FarmMediaService;
  reopen(): void;
  dispose(): Promise<void>;
}

export interface FarmHarnessOptions {
  /** Runner for the media tools (scripted in unit tests, real in live tests) */
  mediaRunner?: MediaRunner;
  toolPaths?: () => { artcraftDir?: string; ffmpegDir?: string };
}

export function createFarmHarness(options: FarmHarnessOptions = {}): FarmHarness {
  const baseTmp = join(process.cwd(), '.tmp-vitest-farm');
  mkdirSync(baseTmp, { recursive: true });
  const tempRoot = mkdtempSync(join(baseTmp, 'run-'));
  const dbPath = join(tempRoot, 'mansion.sqlite');
  const workspaces = new ChannelWorkspaceManager(join(tempRoot, 'workspaces'));
  mkdirSync(workspaces.root, { recursive: true });

  const permissions: PermissionSet = {
    allowRead: [tempRoot],
    allowWrite: [tempRoot],
    denyPaths: ['.env'],
    allowCommands: [],
    denyCommands: [],
    allowDomains: [],
    allowPorts: [],
    denyAllNetwork: true,
    allowTools: ['orchestration:delegate', 'agent:communicate'],
    denyTools: [],
  };

  const h = {} as FarmHarness;
  const build = (): void => {
    const db = new MansionDatabase(dbPath);
    const registry = new AdapterRegistry({});
    const permissionManager = new PermissionManager({
      defaultProfiles: ['hermes', 'codex'].map(id => ({
        id,
        name: id,
        permissions,
        approvalRequired: [],
      })),
    });
    const org = new OrganizationService({
      database: db,
      registry,
      permissionManager,
      allowedRoots: [tempRoot],
      channelWorkspacesRoot: workspaces.root,
    });
    const channels = new ChannelService({ database: db, workspaces, organizationService: org });
    const media = new FarmMediaService({
      database: db,
      workspaces,
      runner: options.mediaRunner,
      toolPaths: options.toolPaths,
    });
    const orchestrator = new OrchestratorEngine({
      registry,
      database: db,
      permissionManager,
      approvalManager: new ApprovalManager({}),
      organizationService: org,
      handoffManager: new HandoffManager(db),
      allowedRoots: [tempRoot],
      channelWorkspacesRoot: workspaces.root,
      deliverableProcessor: createFarmDeliverableProcessor({ channels, media }),
      projectRoot: tempRoot,
      maxConcurrentExecutions: 6,
    });
    Object.assign(h, {
      db,
      registry,
      org,
      orchestrator,
      channels,
      media,
    });
  };
  build();
  Object.assign(h, {
    tempRoot,
    dbPath,
    workspaces,
    reopen: () => {
      h.orchestrator.shutdown();
      h.db.close();
      build();
    },
    dispose: async () => {
      h.orchestrator.shutdown();
      await h.registry.shutdownAll().catch(() => undefined);
      h.db.close();
      rmSync(tempRoot, { recursive: true, force: true });
    },
  });
  return h;
}

export async function waitUntil(predicate: () => boolean, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(r => setTimeout(r, 20));
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}
