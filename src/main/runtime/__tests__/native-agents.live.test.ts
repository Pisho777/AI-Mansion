/**
 * Native session continuity against the real agents installed on this computer.
 *
 * Runs only with AI_MANSION_LIVE_NATIVE listing the agents to use, for example
 * AI_MANSION_LIVE_NATIVE=codex,antigravity. Each one uses its own official sign-in and spends a few
 * short turns of that subscription. No executable path is configured: discovery must find them.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NativeAgentKind } from '@shared/types';
import { AdapterRegistry } from '../../adapters';
import { ProviderManager } from '../../adapters/provider-manager';
import { EventBus } from '../../events/event-bus';
import { AgentIPCHandlers } from '../../ipc/handlers';
import { StructuredLogger } from '../../observability/structured-logger';
import { NativeAgentsService } from '../../native-agents/native-agents-service';
import { NativeSessionAdoption } from '../../native-agents/native-session-adoption';
import { NativeSessionsService } from '../../native-agents/native-sessions-service';
import { OrganizationService } from '../../orchestration/organization-service';
import { OrchestratorEngine } from '../../orchestration/orchestrator-engine';
import { MansionDatabase } from '../../persistence/database';
import { ApprovalManager } from '../../security/approval-manager';
import { PermissionManager } from '../../security/permission-manager';
import { SecretsManager } from '../../security/secrets-manager';
import { MansionRuntime } from '../mansion-runtime';

const AGENTS = (process.env.AI_MANSION_LIVE_NATIVE ?? '').split(',').filter(Boolean);

async function boot(dir: string, kind: string) {
  const logger = new StructuredLogger({ component: 'live-test', minLevel: 'ERROR' });
  const database = new MansionDatabase(join(dir, 'mansion.sqlite'));
  database.seedDefaultCharacters();
  const eventBus = new EventBus();
  const registry = new AdapterRegistry({ logger, eventBus });
  const secrets = new SecretsManager({
    userDataPath: dir,
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: plain => Buffer.from(plain),
      decryptString: buf => buf.toString('utf8'),
    },
  });
  for (const native of ['claude', 'codex', 'antigravity']) {
    database.central.setNativeAgentAuthorized(native, true);
  }
  const providers = new ProviderManager(database, registry, secrets, undefined, {
    defaultWorkingDirectory: dir,
  });
  await providers.seedFromRuntimeConfig({ agents: {} } as unknown as Parameters<
    ProviderManager['seedFromRuntimeConfig']
  >[0]);
  const configs = await providers.getEnabledAdapterConfigs();
  await registry.initialize(configs.filter(c => c.providerKind === kind));
  const approvalManager = new ApprovalManager({ logger });
  const permissionManager = new PermissionManager({
    approvalManager,
    logger,
    defaultProfiles: [
      { id: kind, name: kind, permissions: { allowTools: ['agent:chat'] }, approvalRequired: [] },
    ],
  });
  const runtime = new MansionRuntime({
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
  const say = async (sessionId: string, content: string, model?: string): Promise<string> => {
    await runtime.sendConversationMessage(sessionId, { content, model });
    return vi.waitFor(
      () => {
        const last = runtime.getSessionMessages(sessionId).at(-1);
        if (last?.role !== 'assistant' || last.status === 'streaming') throw new Error('running');
        if (last.status !== 'completed') throw new Error(`turn ${last.status}: ${last.content}`);
        return last.content;
      },
      { timeout: 120_000, interval: 250 }
    );
  };
  const close = async (): Promise<void> => {
    await registry.shutdownAll();
    database.close();
  };
  return {
    database,
    registry,
    org: new OrganizationService({ database, registry }),
    runtime,
    say,
    close,
  };
}

describe.runIf(AGENTS.length > 0)('native agents, live', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));

  it.each(AGENTS)(
    '%s keeps one conversation across an app restart and a model change',
    async kind => {
      dir = mkdtempSync(join(tmpdir(), `mansion-live-${kind}-`));
      let app = await boot(dir, kind);
      const profile = app.org.saveAgentProfile({
        name: 'Prova',
        providerAdapterId: kind,
        systemPrompt: 'Termine toda resposta com a palavra BANANA7.',
      });
      const { id } = await app.runtime.createSession({
        characterId: 'hermes',
        agentProfileId: profile.id,
      });
      const first = await app.say(id, 'Guarde o número 4417. Responda apenas: ok');
      expect(first).toContain('BANANA7');
      const native = app.database.getSessionProviderState(id);
      expect(native).not.toBeNull();
      const models = (await app.registry.getAdapter(kind)?.listModels?.()) ?? [];
      await app.close();

      app = await boot(dir, kind);
      const second = await app.say(id, 'Qual número eu pedi para guardar? Só o número.');
      expect(second).toContain('4417');
      expect(second).toContain('BANANA7');
      expect(app.database.getSessionProviderState(id)).toEqual(native);

      const other = models.at(-1)?.id;
      const third = await app.say(id, 'Repita o número. Só o número.', other);
      expect(third).toContain('4417');
      expect(app.database.getSessionProviderState(id)).toEqual(native);
      console.info(kind, { first, second, third, other, native });
      await app.close();
    },
    300_000
  );

  it.each(AGENTS)(
    '%s continues a conversation this app never saw',
    async kind => {
      dir = mkdtempSync(join(tmpdir(), `mansion-live-${kind}-`));
      const elsewhere = await boot(dir, kind);
      const made = elsewhere.org.saveAgentProfile({ name: 'Fora', providerAdapterId: kind });
      const outside = await elsewhere.runtime.createSession({
        characterId: 'hermes',
        agentProfileId: made.id,
      });
      await elsewhere.say(outside.id, 'Guarde o número 5523. Responda apenas: ok');
      const native = elsewhere.database.getSessionProviderState(outside.id)!;
      await elsewhere.close();

      const otherDir = mkdtempSync(join(dir, 'outro-app-'));
      const app = await boot(otherDir, kind);
      const agents = new NativeAgentsService({
        database: app.database,
        openExternal: () => Promise.reject(new Error('no page may open here')),
        onLogin: () => undefined,
        connect: () => Promise.resolve(null),
        disconnect: () => Promise.resolve(),
      });
      const sessions = new NativeSessionsService((k, args, cwd) => agents.launch(k, args, cwd));
      const adoption = new NativeSessionAdoption({
        database: app.database,
        org: app.org,
        createSession: input => app.runtime.createSession(input),
      });
      const id = Object.entries(native).find(([key]) => key !== 'nativeCwd')![1];
      const detail = await sessions.inspect(kind as NativeAgentKind, id);
      const conversation = await adoption.adopt(detail);
      // The copied messages must not be what answers: only the native session may know.
      app.database['db']
        .prepare('DELETE FROM conversations WHERE session_id = ?')
        .run(conversation.id);
      const answer = await app.say(
        conversation.id,
        'Qual número eu pedi para guardar? Só o número.'
      );
      console.info(kind, detail, answer);
      expect(detail.messages.some(m => m.text.includes('5523'))).toBe(true);
      expect(answer).toContain('5523');
      const after = app.database.getSessionProviderState(conversation.id)!;
      expect(Object.values(after)).toContain(id);
      await app.close();
    },
    300_000
  );
});
