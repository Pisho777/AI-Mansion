/**
 * Runtime binding of conversations to native agent sessions — AI MANSION
 * The runtime decides whether a conversation keeps, resumes or replaces its native session.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  MessageOptions,
  NativeSessionDetail,
  SessionConfig,
  TypedAgentEvent,
} from '@shared/types';
import { AdapterRegistry } from '../../adapters';
import MockAdapter from '../../adapters/mock-adapter';
import { EventBus } from '../../events/event-bus';
import { AgentIPCHandlers } from '../../ipc/handlers';
import { StructuredLogger } from '../../observability/structured-logger';
import { NativeSessionAdoption } from '../../native-agents/native-session-adoption';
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
  context?: { used: number; size: number };

  override async sendMessage(
    sessionId: string,
    message: string,
    options?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    const events = await super.sendMessage(sessionId, message, options);
    const { context } = this;
    return (async function* () {
      for await (const event of events) {
        // Same order as the real agents: the execution ends before the turn does.
        if (event.type === 'turn_complete') {
          yield {
            type: 'execution:completed',
            payload: { runId: 'r', sessionId, status: 'success', adapterId: 'mock' },
            source: 'mock',
            timestamp: Date.now(),
            sessionId,
          };
        }
        yield event.type === 'message_complete'
          ? { ...event, payload: { ...event.payload, context } }
          : event;
      }
    })();
  }

  override async createSession(config: SessionConfig): Promise<string> {
    this.bound.push(config);
    const stored = config.metadata?.codexThreadId;
    const keep = !config.metadata?.freshNativeSession && typeof stored === 'string';
    if (keep && !this.forgetStored) this.native.set(config.sessionId, stored);
    else this.native.set(config.sessionId, `native-${this.bound.length}`);
    return super.createSession(config);
  }

  getResumeState(sessionId: string): Record<string, string> | null {
    const codexThreadId = this.native.get(sessionId);
    return codexThreadId ? { codexThreadId } : null;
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
    const before = agent.getResumeState(id)?.codexThreadId;
    await say(id, 'e agora?', 'modelo-b');

    expect(agent.bound.at(-1)).toMatchObject({
      model: 'modelo-b',
      metadata: { codexThreadId: before },
    });
    expect(agent.bound.at(-1)?.metadata).not.toHaveProperty('freshNativeSession');
    expect(agent.getResumeState(id)?.codexThreadId).toBe(before);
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
    expect(config?.metadata).not.toHaveProperty('codexThreadId');
    expect(config?.metadata?.priorHistory).toHaveLength(2);
    expect(config?.cwd).toBe(dir);
  });

  it('binds again when the agent process lost the session', async () => {
    const { id } = await runtime.createSession({ characterId: 'mock' });
    await say(id, 'oi');
    const before = agent.getResumeState(id)?.codexThreadId;
    agent.native.clear();
    await say(id, 'e agora?');

    expect(agent.bound.at(-1)?.metadata).toMatchObject({ codexThreadId: before });
    expect(agent.getResumeState(id)?.codexThreadId).toBe(before);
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

  it('says in the conversation when the agent had to start over', async () => {
    const { id } = await runtime.createSession({ characterId: 'mock' });
    const restarted = () =>
      runtime.getSessionMessages(id).at(-1)?.metadata?.nativeSessionRestarted === true;
    await say(id, 'oi');
    expect(restarted()).toBe(false);
    agent.native.clear();
    await say(id, 'retomada');
    expect(restarted()).toBe(false);
    agent.native.clear();
    agent.forgetStored = true;
    await say(id, 'perdida');
    expect(restarted()).toBe(true);
  });

  it('keeps with the answer how full the context was', async () => {
    const { id } = await runtime.createSession({ characterId: 'mock' });
    agent.context = { used: 90, size: 100 };
    await say(id, 'oi');
    expect(runtime.getSessionMessages(id).at(-1)?.metadata?.context).toEqual(agent.context);
  });

  it('never hands the previous agent session to the new one, even after a failed turn', async () => {
    const { id } = await runtime.createSession({ characterId: 'mock' });
    await say(id, 'oi');
    database.setSessionBinding(id, { agentId: 'another-account' });
    vi.spyOn(agent, 'createSession').mockRejectedValueOnce(new Error('fora do ar'));
    await runtime.sendConversationMessage(id, { content: 'e agora?' }).catch(() => undefined);
    await say(id, 'de novo');
    expect(agent.bound.at(-1)?.metadata).not.toHaveProperty('codexThreadId');
    expect(runtime.getSessionMessages(id).at(-1)?.metadata?.nativeSessionRestarted).toBeFalsy();
  });

  it('starts a new native session after the user picks another agent', async () => {
    const { id } = await runtime.createSession({ characterId: 'mock' });
    await say(id, 'oi');
    const other = new OrganizationService({ database, registry }).saveAgentProfile({
      name: 'Outro agente',
      providerAdapterId: 'mock',
    });
    runtime.setSessionAgent(id, other.id);
    await say(id, 'e agora?');
    expect(agent.bound.at(-1)?.metadata).not.toHaveProperty('codexThreadId');
    expect(agent.bound.at(-1)?.metadata?.priorHistory).toHaveLength(2);
  });

  describe('continuing a conversation started outside', () => {
    let adoption: NativeSessionAdoption;
    let detail: NativeSessionDetail;

    beforeEach(() => {
      const now = Date.now();
      database.central.saveProviderConfig({
        id: 'conta-codex',
        name: 'Codex',
        providerKind: 'codex',
        adapterId: 'mock',
        enabled: true,
        defaultModel: '',
        settings: {},
        createdAt: now,
        updatedAt: now,
      });
      adoption = new NativeSessionAdoption({
        database,
        org: new OrganizationService({ database, registry }),
        createSession: input => runtime.createSession(input),
      });
      detail = {
        session: {
          kind: 'codex',
          id: 'de-fora',
          title: 'Corrigir login',
          cwd: dir,
          updatedAt: 1000,
        },
        messages: [
          { role: 'user', text: 'arrume o login' },
          { role: 'agent', text: 'arrumado' },
        ],
        resumable: true,
      };
    });

    it('shows its messages and sends the next one to the same native session', async () => {
      const session = await adoption.adopt(detail);
      expect(session.title).toBe('Corrigir login');
      expect(runtime.getSessionMessages(session.id).map(m => [m.role, m.content])).toEqual([
        ['user', 'arrume o login'],
        ['assistant', 'arrumado'],
      ]);
      await say(session.id, 'e o logout?');
      expect(agent.bound.at(-1)?.metadata).toMatchObject({
        codexThreadId: 'de-fora',
        nativeCwd: dir,
      });
      expect(agent.getResumeState(session.id)?.codexThreadId).toBe('de-fora');
    });

    it('never opens one native session in two conversations', async () => {
      const [first, second] = await Promise.all([adoption.adopt(detail), adoption.adopt(detail)]);
      expect(second.id).toBe(first.id);
      expect((await adoption.adopt(detail)).id).toBe(first.id);
      expect(adoption.find('codex', 'de-fora')?.id).toBe(first.id);
      expect(adoption.find('codex', 'de-for')).toBeNull();

      const own = await runtime.createSession({ characterId: 'mock' });
      await say(own.id, 'oi');
      const native = agent.getResumeState(own.id)!.codexThreadId!;
      expect(adoption.find('codex', native)?.id).toBe(own.id);
    });

    it('answers with a plain agent, leaving the ones the user configured alone', async () => {
      const org = new OrganizationService({ database, registry });
      const custom = org.saveAgentProfile({
        name: 'Revisora',
        providerAdapterId: 'mock',
        providerConfigId: 'conta-codex',
        systemPrompt: 'Revise com rigor.',
      });
      const first = await adoption.adopt(detail);
      const second = await adoption.adopt({
        ...detail,
        session: { ...detail.session, id: 'outra-de-fora' },
      });
      expect(first.agentProfileId).toBeTruthy();
      expect(first.agentProfileId).not.toBe(custom.id);
      expect(second.agentProfileId).toBe(first.agentProfileId);
    });

    it('refuses a conversation the agent cannot reopen', async () => {
      await expect(
        adoption.adopt({ ...detail, resumable: false, reason: 'A pasta não existe mais.' })
      ).rejects.toThrow('A pasta não existe mais.');
      expect(adoption.find('codex', 'de-fora')).toBeNull();
    });
  });
});
