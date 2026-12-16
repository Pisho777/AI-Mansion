/**
 * Runtime binding of conversations to native agent sessions — AI MANSION
 * The runtime decides whether a conversation keeps, resumes or replaces its native session.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionConfig } from '@shared/types';
import { AdapterRegistry } from '../../adapters';
import MockAdapter from '../../adapters/mock-adapter';
import { EventBus } from '../../events/event-bus';
import { AgentIPCHandlers } from '../../ipc/handlers';
import { StructuredLogger } from '../../observability/structured-logger';
import { OrganizationService } from '../../orchestration/organization-service';
import { OrchestratorEngine } from '../../orchestration/orchestrator-engine';
import { MansionDatabase } from '../../persistence/database';
import { ApprovalManager } from '../../security/approval-manager';
import { PermissionManager } from '../../security/permission-manager';
import { MansionRuntime } from '../mansion-runtime';

class NativeAgent extends MockAdapter {
  readonly bound: SessionConfig[] = [];
  readonly native = new Map<string, string>();
  forgetStored = false;

  override async createSession(config: SessionConfig): Promise<string> {
    this.bound.push(config);
    const stored = config.metadata?.threadId;
    const keep = !config.metadata?.freshNativeSession && typeof stored === 'string';
    if (keep && !this.forgetStored) this.native.set(config.sessionId, stored);
    else this.native.set(config.sessionId, `native-${this.bound.length}`);
    return super.createSession(config);
  }

  getResumeState(sessionId: string): Record<string, string> | null {
    const threadId = this.native.get(sessionId);
    return threadId ? { threadId } : null;
  }

  hasSession(sessionId: string): boolean {
    return this.native.has(sessionId);
  }
}

describe('MansionRuntime native sessions', () => {
  let dir: string;
  let database: MansionDatabase;
  let agent: NativeAgent;
  let runtime: MansionRuntime;
  let registry: AdapterRegistry;

  async function boot(): Promise<void> {
    const logger = new StructuredLogger({ component: 'test', minLevel: 'FATAL' });
    const eventBus = new EventBus();
    const approvalManager = new ApprovalManager({ logger });
    const permissionManager = new PermissionManager({
      approvalManager,
      logger,
      defaultProfiles: [
        {
          id: 'mock',
          name: 'Mock',
          permissions: { allowTools: ['agent:chat'] },
          approvalRequired: [],
        },
      ],
    });
    registry = new AdapterRegistry({ logger, eventBus });
    agent = new NativeAgent();
    registry.registerFactory('mock', () => agent);
    await registry.initialize([{ id: 'mock', name: 'Mock', enabled: true }]);
    runtime = new MansionRuntime({
      database,
      registry,
      handlers: new AgentIPCHandlers({
        registry,
        approvalManager,
        logger,
        getEventSender: () => null,
        eventBus,
      }),
      orchestrator: new OrchestratorEngine({
        registry,
        database,
        permissionManager,
        approvalManager,
        logger,
      }),
      approvalManager,
      permissionManager,
      eventBus,
      logger,
    });
    runtime.start();
  }

  async function say(sessionId: string, content: string, model?: string): Promise<void> {
    await runtime.sendConversationMessage(sessionId, { content, model });
    await vi.waitFor(() => {
      const last = runtime.getSessionMessages(sessionId).at(-1);
      expect(last?.role).toBe('assistant');
      expect(last?.status).toBe('completed');
      expect(runtime['activeTurnsBySession'].size).toBe(0);
    });
  }

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'mansion-native-binding-'));
    database = new MansionDatabase(join(dir, 'mansion.sqlite'));
    database.seedDefaultCharacters();
    await boot();
  });

  afterEach(async () => {
    await registry.shutdownAll();
    database.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps the native session when only the model changes', async () => {
    const { id } = await runtime.createSession({ characterId: 'mock' });
    await say(id, 'oi', 'modelo-a');
    const before = agent.getResumeState(id)?.threadId;
    await say(id, 'e agora?', 'modelo-b');

    expect(agent.bound.at(-1)).toMatchObject({
      model: 'modelo-b',
      metadata: { threadId: before },
    });
    expect(agent.bound.at(-1)?.metadata).not.toHaveProperty('freshNativeSession');
    expect(agent.getResumeState(id)?.threadId).toBe(before);
  });

  it('asks for a fresh native session, with history, when another agent takes over', async () => {
    const { id } = await runtime.createSession({ characterId: 'mock' });
    await say(id, 'oi');
    const profile = new OrganizationService({ database, registry }).saveAgentProfile({
      name: 'Outro agente',
      providerAdapterId: 'mock',
      workingDirectory: dir,
    });
    database.setSessionBinding(id, { agentId: 'another-account', agentProfileId: profile.id });
    await say(id, 'e agora?');

    const config = agent.bound.at(-1);
    expect(config?.metadata).toMatchObject({ freshNativeSession: true });
    expect(config?.metadata).not.toHaveProperty('threadId');
    expect(config?.metadata?.priorHistory).toHaveLength(2);
    expect(config?.cwd).toBe(dir);
  });

  it('binds again when the agent process lost the session', async () => {
    const { id } = await runtime.createSession({ characterId: 'mock' });
    await say(id, 'oi');
    const before = agent.getResumeState(id)?.threadId;
    agent.native.clear();
    await say(id, 'e agora?');

    expect(agent.bound.at(-1)?.metadata).toMatchObject({ threadId: before });
    expect(agent.getResumeState(id)?.threadId).toBe(before);
  });

  it('only reports a resumed session when the agent really reopened it', async () => {
    const { id } = await runtime.createSession({ characterId: 'mock' });
    await say(id, 'oi');
    const statuses: string[] = [];
    const record = database.setSessionResumeState.bind(database);
    vi.spyOn(database, 'setSessionResumeState').mockImplementation((sid, status, state) => {
      statuses.push(status);
      record(sid, status, state);
    });

    agent.native.clear();
    await say(id, 'retomada');
    agent.native.clear();
    agent.forgetStored = true;
    await say(id, 'perdida');

    expect(statuses).toEqual([
      'provider_resumed',
      'provider_resumable',
      'history_only',
      'provider_resumable',
    ]);
  });

  it('gives the agent its operational prompt from the very first message', async () => {
    const profile = new OrganizationService({ database, registry }).saveAgentProfile({
      name: 'Revisora',
      providerAdapterId: 'mock',
      systemPrompt: 'Revise com rigor.',
    });
    const { id } = await runtime.createSession({
      characterId: 'mock',
      agentProfileId: profile.id,
    });
    await say(id, 'oi');
    expect(agent.bound.at(-1)?.instructions).toContain('Revise com rigor.');
  });
});
