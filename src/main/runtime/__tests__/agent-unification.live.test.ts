/**
 * ADR-012 end-to-end checks (blocks B, D and E) against a real local model server.
 *
 * Runs only with AI_MANSION_LIVE_LMSTUDIO=1 and LM Studio serving on 127.0.0.1:1234.
 * LM Studio speaks the OpenAI Chat Completions protocol, so the accounts below are real
 * "openai" accounts pointed at a loopback endpoint: no key, no mock, real streaming.
 *
 * Covered:
 *  - two accounts of the same provider get distinct runtime instances;
 *  - two operational agents on the same account, different models and prompts, both answer;
 *  - a conversation switches agent and keeps its history;
 *  - a real cancellation stops generation and is persisted as cancelled;
 *  - after a full restart (new DB handle, registry, runtime) the history, the chosen agent
 *    and the account are recovered and the conversation continues.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { StoredConversationMessage } from '@shared/types';
import { sleep } from '@shared/utils';
import { AdapterRegistry } from '../../adapters';
import { ProviderManager } from '../../adapters/provider-manager';
import { EventBus } from '../../events/event-bus';
import { AgentIPCHandlers } from '../../ipc/handlers';
import { StructuredLogger } from '../../observability/structured-logger';
import { OrganizationService } from '../../orchestration/organization-service';
import { OrchestratorEngine } from '../../orchestration/orchestrator-engine';
import { MansionDatabase } from '../../persistence/database';
import { ApprovalManager } from '../../security/approval-manager';
import { PermissionManager } from '../../security/permission-manager';
import { SecretsManager, type SafeStorageLike } from '../../security/secrets-manager';
import { MansionRuntime } from '../mansion-runtime';

const LIVE = process.env.AI_MANSION_LIVE_LMSTUDIO === '1';
const BASE_URL = process.env.AI_MANSION_LMSTUDIO_URL ?? 'http://127.0.0.1:1234/v1';
const MODEL_A = process.env.AI_MANSION_LIVE_MODEL_A ?? 'nvidia/nemotron-3-nano-4b';
const MODEL_B = process.env.AI_MANSION_LIVE_MODEL_B ?? 'google/gemma-4-e4b';

function fakeSafeStorage(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: plain => Buffer.from(`enc:${Buffer.from(plain, 'utf8').toString('base64')}`),
    decryptString: buf => Buffer.from(buf.toString('utf8').slice(4), 'base64').toString('utf8'),
  };
}

interface Stack {
  database: MansionDatabase;
  registry: AdapterRegistry;
  providers: ProviderManager;
  org: OrganizationService;
  runtime: MansionRuntime;
  close: () => Promise<void>;
}

/** Builds the same main-process stack the app wires in index.ts (minus Electron). */
async function bootStack(dir: string): Promise<Stack> {
  const logger = new StructuredLogger({ component: 'live-test', minLevel: 'ERROR' });
  const database = new MansionDatabase(join(dir, 'mansion.sqlite'));
  database.seedDefaultCharacters();
  const eventBus = new EventBus();
  const registry = new AdapterRegistry({ logger, eventBus });
  const secrets = new SecretsManager({ userDataPath: dir, safeStorage: fakeSafeStorage() });
  for (const native of ['claude', 'codex', 'antigravity']) {
    database.central.setNativeAgentAuthorized(native, true);
  }
  const providers = new ProviderManager(database, registry, secrets);
  // Restart path of the app: every stored account becomes a runtime instance again.
  await registry.initialize(await providers.getEnabledAdapterConfigs());

  let runtime: MansionRuntime | undefined;
  const approvalManager = new ApprovalManager({
    logger,
    onRequest: req => runtime?.handleApprovalRequest(req),
    onResolved: res => runtime?.handleApprovalResolved(res),
  });
  const permissionManager = new PermissionManager({
    approvalManager,
    logger,
    // Same rule as the app: ids that belong to a stored account get the chat template.
    resolveFallbackProfile: id =>
      database.central.listProviderConfigs().some(row => row.adapterId === id)
        ? {
            id,
            name: id,
            permissions: {
              allowRead: [],
              allowWrite: [],
              denyPaths: [],
              allowCommands: [],
              denyCommands: [],
              allowDomains: [],
              allowPorts: [],
              denyAllNetwork: false,
              allowTools: ['agent:chat'],
              denyTools: [],
            },
            approvalRequired: ['file_write', 'command_exec'],
          }
        : undefined,
  });
  const org = new OrganizationService({ database, registry, permissionManager, logger });
  const orchestrator = new OrchestratorEngine({
    registry,
    database,
    permissionManager,
    approvalManager,
    logger,
    allowedRoots: [dir],
    projectRoot: dir,
    onAgentEvent: ev => eventBus.emitEvent(ev),
    onOrchestrationEvent: ev => runtime?.handleOrchestrationEvent(ev),
  });
  const handlers = new AgentIPCHandlers({
    registry,
    approvalManager,
    logger,
    getEventSender: () => null,
    eventBus,
  });
  runtime = new MansionRuntime({
    database,
    registry,
    handlers,
    orchestrator,
    organizationService: org,
    providerManager: providers,
    approvalManager,
    permissionManager,
    eventBus,
    logger,
  });
  runtime.start();
  const rt = runtime;
  return {
    database,
    registry,
    providers,
    org,
    runtime: rt,
    close: async () => {
      rt.stop();
      await registry.shutdownAll();
      database.close();
    },
  };
}

async function waitForSettled(
  stack: Stack,
  sessionId: string,
  messageId: string,
  timeoutMs = 180_000
): Promise<StoredConversationMessage> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const msg = stack.runtime.getSessionMessages(sessionId).find(m => m.id === messageId);
    if (msg && msg.status !== 'streaming' && msg.status !== 'pending') return msg;
    await sleep(250);
  }
  throw new Error(`message ${messageId} did not settle in ${timeoutMs} ms`);
}

describe.skipIf(!LIVE)('ADR-012 live: accounts, operational agents and conversations', () => {
  const dirs: string[] = [];
  const stacks: Stack[] = [];

  afterEach(async () => {
    for (const s of stacks.splice(0)) await s.close().catch(() => undefined);
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('runs two agents on one account, switches agent, cancels and recovers after restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aimansion-unification-live-'));
    dirs.push(dir);
    let stack = await bootStack(dir);
    stacks.push(stack);

    // ---- Block B: two accounts of the same provider, each its own runtime instance
    const acctA = await stack.providers.saveProvider({
      providerKind: 'openai',
      name: 'Conta A (LM Studio, protocolo OpenAI)',
      baseURL: BASE_URL,
      defaultModel: MODEL_A,
      enabled: true,
    });
    const acctB = await stack.providers.saveProvider({
      providerKind: 'openai',
      name: 'Conta B (LM Studio, protocolo OpenAI)',
      baseURL: BASE_URL,
      defaultModel: MODEL_A,
      enabled: true,
    });
    expect(acctA.adapterId).toBe('openai');
    expect(acctB.adapterId).not.toBe(acctA.adapterId);
    expect(stack.registry.getAdapter(acctA.adapterId)).toBeTruthy();
    expect(stack.registry.getAdapter(acctB.adapterId)).toBeTruthy();

    const test = await stack.providers.testProvider(acctA.id);
    expect(test.ok).toBe(true);
    const models = await stack.providers.refreshProviderModels(acctA.id);
    expect(models.map(m => m.id)).toContain(MODEL_A);

    // ---- Block D: two agents, same account, different model and prompt, no character
    const reviewer = stack.org.saveAgentProfile({
      name: 'Revisora',
      providerAdapterId: 'ignored-account-wins',
      providerConfigId: acctA.id,
      modelId: MODEL_A,
      systemPrompt: 'Você é a Revisora. Comece toda resposta com a palavra REVISÃO.',
    });
    const writer = stack.org.saveAgentProfile({
      name: 'Redatora',
      providerAdapterId: 'ignored-account-wins',
      providerConfigId: acctA.id,
      modelId: MODEL_B,
      systemPrompt: 'Você é a Redatora. Comece toda resposta com a palavra TEXTO.',
    });
    expect(reviewer.providerAdapterId).toBe(acctA.adapterId);
    expect(writer.providerAdapterId).toBe(acctA.adapterId);

    const listed = stack.runtime.listOperationalAgents();
    const listedReviewer = listed.find(a => a.id === reviewer.id);
    expect(listedReviewer?.executable).toBe(true);
    expect(listedReviewer?.providerConfigId).toBe(acctA.id);

    // ---- Block E: select agent, send, stream, persist
    const character = stack.database.listCharacters()[0];
    expect(character).toBeTruthy();
    const session = await stack.runtime.createSession({
      characterId: character!.id,
      agentProfileId: reviewer.id,
    });
    expect(session.agentProfileId).toBe(reviewer.id);
    expect(session.providerConfigId).toBe(acctA.id);

    const first = await stack.runtime.sendConversationMessage(session.id, {
      content: 'Em uma frase curta: qual é a capital do Brasil?',
    });
    const firstReply = await waitForSettled(stack, session.id, first.assistantMessageId);
    expect(firstReply.status).toBe('completed');
    expect(firstReply.content.length).toBeGreaterThan(0);
    expect(firstReply.metadata?.agentProfileId).toBe(reviewer.id);
    expect(firstReply.metadata?.model).toBe(MODEL_A);

    // Switch agent in the same conversation: different model, history kept
    const switched = stack.runtime.setSessionAgent(session.id, writer.id);
    expect(switched.agentProfileId).toBe(writer.id);
    const second = await stack.runtime.sendConversationMessage(session.id, {
      content: 'Qual foi a pergunta que eu fiz antes? Responda em uma frase.',
    });
    const secondReply = await waitForSettled(stack, session.id, second.assistantMessageId);
    expect(secondReply.status).toBe('completed');
    expect(secondReply.metadata?.agentProfileId).toBe(writer.id);
    expect(secondReply.metadata?.model).toBe(MODEL_B);

    // Real cancellation, on the first account's agent again (switch back), as soon as text streams
    stack.runtime.setSessionAgent(session.id, reviewer.id);
    let deltas = 0;
    let firstDeltaAt = 0;
    const unsubscribe = stack.runtime.subscribe(env => {
      if (env.event_type === 'message.delta' && env.session_id === session.id) {
        deltas += 1;
        if (!firstDeltaAt) firstDeltaAt = Date.now();
      }
    });
    const long = await stack.runtime.sendConversationMessage(session.id, {
      content: 'Escreva um texto longo, com pelo menos 600 palavras, sobre a história de mansões.',
    });
    const cancelDeadline = Date.now() + 30_000;
    while (deltas < 5 && Date.now() < cancelDeadline) await sleep(50);
    expect(deltas).toBeGreaterThanOrEqual(5); // real streaming observed
    const cancel = await stack.runtime.cancelSessionTurn(session.id);
    unsubscribe();
    expect(cancel).toMatchObject({ success: true, status: 'cancelled' });
    const cancelled = await waitForSettled(stack, session.id, long.assistantMessageId, 30_000);
    expect(cancelled.status).toBe('interrupted');
    expect(cancelled.content.length).toBeGreaterThan(0); // partial text kept
    // eslint-disable-next-line no-console
    console.info(
      `[live] cancelled after ${deltas} deltas, ${Date.now() - firstDeltaAt} ms of streaming, ` +
        `${cancelled.content.length} chars kept`
    );
    // The agent that resumes after restart is the reviewer chosen above
    const resumedAgentId = reviewer.id;

    const before = stack.runtime.getSessionMessages(session.id);

    // ---- Restart: everything rebuilt from disk
    await stack.close();
    stacks.splice(stacks.indexOf(stack), 1);
    stack = await bootStack(dir);
    stacks.push(stack);

    const accounts = await stack.providers.listProviders();
    expect(accounts.map(a => a.id)).toEqual(expect.arrayContaining([acctA.id, acctB.id]));
    expect(stack.registry.getAdapter(acctB.adapterId)).toBeTruthy();
    const reopened = stack.runtime.listSessions(character!.id).find(s => s.id === session.id);
    expect(reopened?.agentProfileId).toBe(resumedAgentId);
    const after = stack.runtime.getSessionMessages(session.id);
    expect(after.map(m => [m.id, m.status])).toEqual(before.map(m => [m.id, m.status]));

    // Conversation continues after restart with the stored history (history_only resume)
    const third = await stack.runtime.sendConversationMessage(session.id, {
      content: 'Responda só com OK.',
    });
    const thirdReply = await waitForSettled(stack, session.id, third.assistantMessageId);
    expect(thirdReply.status).toBe('completed');
    expect(thirdReply.metadata?.agentProfileId).toBe(resumedAgentId);
    // eslint-disable-next-line no-console
    console.info(
      `[live] replies: 1=${JSON.stringify(firstReply.content.slice(0, 80))} 2=${JSON.stringify(secondReply.content.slice(0, 80))} 3=${JSON.stringify(thirdReply.content.slice(0, 40))}`
    );

    // No secret or key-shaped value ever reaches SQLite in plain text (loopback: no key at all)
    const raw = stack.database.central.getProviderConfig(acctA.id);
    expect(JSON.stringify(raw)).not.toMatch(/sk-|nvapi-|AIza/);
  }, 600_000);
});
