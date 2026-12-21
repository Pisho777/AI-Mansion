/**
 * Bloco F Tests — Visual Novel & Communication Integrity (F-HER-001..007, F-ANT-005..008)
 * Validates session/run/sequence isolation, structured cancellation outcomes,
 * secret redaction on stream errors, SQLite conversation hydration/stars/session filters,
 * and safe read-only VN attachment preview via PathValidator + PermissionManager.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  AgentCapabilities,
  AgentConfig,
  AgentStatus,
  IAgentAdapter,
  MessageOptions,
  SessionConfig,
  TypedAgentEvent,
} from '@shared/types';
import { AdapterRegistry } from '../../adapters';
import { StructuredLogger } from '../../observability/structured-logger';
import { ApprovalManager } from '../../security/approval-manager';
import { PathValidator } from '../../security/path-validator';
import { PermissionManager } from '../../security/permission-manager';
import { MansionDatabase } from '../../persistence/database';
import { AgentIPCHandlers } from '../handlers';
import { readVNAttachmentPreview } from '../attachment-preview';
import { AdapterError } from '@shared/utils';

function createStubAdapter(opts: {
  id: string;
  capabilities: Partial<AgentCapabilities>;
  onSendMessage: (
    sessionId: string,
    message: string,
    options?: MessageOptions
  ) => AsyncGenerator<TypedAgentEvent>;
  onCancel?: (sessionId: string) => Promise<void>;
}): IAgentAdapter {
  let status: AgentStatus = 'idle';
  return {
    id: opts.id,
    name: `Stub-${opts.id}`,
    capabilities: {
      streaming: true,
      tools: false,
      approvals: false,
      fileOperations: false,
      webSearch: false,
      subagents: false,
      reasoning: false,
      sessionPersistence: true,
      cancellation: true,
      ...opts.capabilities,
    },
    async initialize(_config: AgentConfig) {
      status = 'idle';
    },
    async healthCheck() {
      return { healthy: true };
    },
    async createSession(cfg: SessionConfig) {
      return cfg.sessionId ?? `sess-${opts.id}`;
    },
    sendMessage(sessionId: string, message: string, options?: MessageOptions) {
      return opts.onSendMessage(sessionId, message, options);
    },
    async cancelTurn(sessionId: string) {
      if (opts.onCancel) {
        await opts.onCancel(sessionId);
      }
    },
    async resolveApproval() {},
    async closeSession() {},
    getStatus() {
      return status;
    },
    async shutdown() {
      status = 'offline';
    },
  };
}

describe('Bloco F — VN Communication, Cancellation, Persistence & Safe Attachments', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = mkdtempSync(join(process.cwd(), '.tmp-block-f-'));
  });

  afterEach(() => {
    rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('stamps sessionId, runId and monotonic sequence across concurrent sessions sharing an adapter', async () => {
    const logger = new StructuredLogger(join(tmpRoot, 'logs'), 'error');
    const registry = new AdapterRegistry({ logger });
    const approvalManager = new ApprovalManager(logger);
    const sentEvents: TypedAgentEvent[] = [];

    const sharedAdapter = createStubAdapter({
      id: 'hermes',
      capabilities: { streaming: true, cancellation: true },
      async *onSendMessage(_sid, msg) {
        await new Promise(r => setTimeout(r, 15));
        yield {
          type: 'message_delta',
          payload: { text: `chunk:${msg}`, alreadyStreamed: true },
          source: 'hermes',
          timestamp: Date.now(),
        };
        yield {
          type: 'turn_complete',
          payload: { status: 'completed' },
          source: 'hermes',
          timestamp: Date.now(),
        };
      },
    });
    registry.registerAdapter(sharedAdapter);

    const handlers = new AgentIPCHandlers({
      registry,
      approvalManager,
      logger,
      getEventSender: () => ({
        send: (_ch, ev) => {
          sentEvents.push(ev as TypedAgentEvent);
        },
      }),
    });

    const s1 = await handlers.createSession('hermes', { characterId: 'char-a' });
    const s2 = await handlers.createSession('hermes', { characterId: 'char-b' });

    const [r1, r2] = await Promise.all([
      handlers.sendMessage({ sessionId: s1, message: 'alpha', adapterId: 'hermes' }),
      handlers.sendMessage({ sessionId: s2, message: 'beta', adapterId: 'hermes' }),
    ]);

    expect(r1.success).toBe(true);
    expect(r2.success).toBe(true);
    expect(r1.runId).toBeTruthy();
    expect(r2.runId).toBeTruthy();
    expect(r1.runId).not.toBe(r2.runId);
    expect(r1.streamingSupported).toBe(true);

    const s1Events = sentEvents.filter(e => e.sessionId === s1);
    const s2Events = sentEvents.filter(e => e.sessionId === s2);
    expect(s1Events).toHaveLength(2);
    expect(s2Events).toHaveLength(2);
    expect(s1Events.map(e => e.sequence)).toEqual([1, 2]);
    expect(s2Events.map(e => e.sequence)).toEqual([1, 2]);
    expect(s1Events.every(e => e.runId === r1.runId)).toBe(true);
    expect(s2Events.every(e => e.runId === r2.runId)).toBe(true);
  });

  it('reports non-streaming mode faithfully and redacts secrets when stream fails mid-flight', async () => {
    const logger = new StructuredLogger(join(tmpRoot, 'logs'), 'error');
    const registry = new AdapterRegistry({ logger });
    const approvalManager = new ApprovalManager(logger);
    const sentEvents: TypedAgentEvent[] = [];

    const nonStreamAdapter = createStubAdapter({
      id: 'local-batch',
      capabilities: { streaming: false, cancellation: false },
      async *onSendMessage(_sid, msg) {
        if (msg === 'fail') {
          throw new Error('Upstream rejected Bearer sk-superSecretToken1234567890');
        }
        yield {
          type: 'message_complete',
          payload: { text: 'Full response without streaming chunks' },
          source: 'local-batch',
          timestamp: Date.now(),
        };
        yield {
          type: 'turn_complete',
          payload: { status: 'completed' },
          source: 'local-batch',
          timestamp: Date.now(),
        };
      },
    });
    registry.registerAdapter(nonStreamAdapter);

    const handlers = new AgentIPCHandlers({
      registry,
      approvalManager,
      logger,
      getEventSender: () => ({
        send: (_ch, ev) => sentEvents.push(ev as TypedAgentEvent),
      }),
    });

    const sid = await handlers.createSession('local-batch', { characterId: 'char-c' });
    const okRes = await handlers.sendMessage({
      sessionId: sid,
      message: 'hi',
      adapterId: 'local-batch',
    });
    expect(okRes.success).toBe(true);
    expect(okRes.streamingSupported).toBe(false);

    const errRes = await handlers.sendMessage({
      sessionId: sid,
      message: 'fail',
      adapterId: 'local-batch',
    });
    expect(errRes.success).toBe(false);
    expect(errRes.error).not.toContain('sk-superSecretToken1234567890');
    expect(errRes.error).toContain('[REDACTED');
    const lastEvent = sentEvents[sentEvents.length - 1];
    expect(lastEvent?.type).toBe('error');
    expect(lastEvent?.sessionId).toBe(sid);
  });

  it('returns honest structured VNCancelResult (unsupported, cancelled, already_completed, failed)', async () => {
    const logger = new StructuredLogger(join(tmpRoot, 'logs'), 'error');
    const registry = new AdapterRegistry({ logger });
    const approvalManager = new ApprovalManager(logger);

    let releaseActiveTurn: (() => void) | null = null;
    const unsupportedAdapter = createStubAdapter({
      id: 'no-cancel',
      capabilities: { cancellation: false },
      async *onSendMessage() {},
    });
    const slowAdapter = createStubAdapter({
      id: 'cancellable',
      capabilities: { cancellation: true },
      async *onSendMessage() {
        await new Promise<void>(resolve => {
          releaseActiveTurn = resolve;
        });
        yield {
          type: 'turn_complete',
          payload: { status: 'cancelled' },
          source: 'cancellable',
          timestamp: Date.now(),
        };
      },
      async onCancel(sid) {
        if (sid === 'throw-cancel') {
          throw new Error('Remote stop endpoint unreachable');
        }
        releaseActiveTurn?.();
      },
    });

    registry.registerAdapter(unsupportedAdapter);
    registry.registerAdapter(slowAdapter);

    const handlers = new AgentIPCHandlers({
      registry,
      approvalManager,
      logger,
      getEventSender: () => null,
    });

    const sUnsup = await handlers.createSession('no-cancel', { characterId: 'c1' });
    const unsupRes = await handlers.cancelTurn(sUnsup);
    expect(unsupRes.success).toBe(false);
    expect(unsupRes.status).toBe('unsupported');

    const sActive = await handlers.createSession('cancellable', { characterId: 'c2' });
    const turnPromise = handlers.sendMessage({
      sessionId: sActive,
      message: 'wait',
      adapterId: 'cancellable',
    });
    await new Promise(r => setTimeout(r, 10));

    const cancelOk = await handlers.cancelTurn(sActive);
    expect(cancelOk.success).toBe(true);
    expect(cancelOk.status).toBe('cancelled');
    await turnPromise;

    const alreadyDone = await handlers.cancelTurn(sActive);
    expect(alreadyDone.success).toBe(false);
    expect(alreadyDone.status).toBe('already_completed');

    const sFail = await handlers.createSession('cancellable', {
      sessionId: 'throw-cancel',
      characterId: 'c3',
    });
    const cancelFail = await handlers.cancelTurn(sFail);
    expect(cancelFail.success).toBe(false);
    expect(cancelFail.status).toBe('failed');
  });

  it('persists conversation status, stars, attachments and session filters in SQLite', () => {
    const db = new MansionDatabase(':memory:');
    try {
      db.createCharacter({
        id: 'char-vn-1',
        name: 'Lyra',
        role: 'Analista',
        personality: 'Objetiva',
        agentId: 'hermes',
      });

      db.appendConversationMessage({
        id: 'm1',
        characterId: 'char-vn-1',
        sessionId: 'sess-1',
        role: 'user',
        content: 'Analise o relatório',
        status: 'completed',
        attachments: [
          {
            id: 'a1',
            name: 'report.md',
            path: 'docs/Progress/report.md',
            status: 'received',
          },
        ],
        timestamp: 1000,
      });

      db.appendConversationMessage({
        id: 'm2',
        characterId: 'char-vn-1',
        sessionId: 'sess-2',
        role: 'assistant',
        content: 'Parcial...',
        status: 'interrupted',
        starred: false,
        timestamp: 2000,
      });

      const updated = db.updateConversationEntry('char-vn-1', 'm2', {
        starred: true,
        status: 'completed',
        content: 'Parcial... concluído!',
      });
      expect(updated?.starred).toBe(true);
      expect(updated?.status).toBe('completed');

      const s1Only = db.getConversationHistory('char-vn-1', 50, 'sess-1');
      expect(s1Only).toHaveLength(1);
      expect(s1Only[0]?.attachments?.[0]?.path).toBe('docs/Progress/report.md');

      const all = db.getConversationHistory('char-vn-1', 50);
      expect(all).toHaveLength(2);
      expect(all[1]?.starred).toBe(true);
      expect(all[1]?.content).toBe('Parcial... concluído!');
    } finally {
      db.close();
    }
  });

  it('reads verified workspace attachments safely and blocks traversal, missing, and denied paths', () => {
    const workspace = join(tmpRoot, 'ws');
    mkdirSync(workspace, { recursive: true });
    const validFile = join(workspace, 'deliverable.txt');
    writeFileSync(validFile, 'Entrega validada com sucesso.', 'utf8');

    const pathValidator = new PathValidator();
    const permAllowed = new PermissionManager({
      pathValidator,
      defaultProfiles: [
        {
          id: 'system',
          name: 'System Read',
          permissions: {
            allowRead: [workspace],
            allowWrite: [],
            denyPaths: [],
            allowCommands: [],
            denyCommands: [],
            allowDomains: [],
            allowPorts: [],
            denyAllNetwork: true,
            allowTools: [],
            denyTools: [],
          },
          approvalRequired: [],
        },
      ],
    });

    const okPreview = readVNAttachmentPreview({
      requestedPath: validFile,
      allowedRoots: [workspace],
      pathValidator,
      permissionManager: permAllowed,
    });
    expect(okPreview.safe).toBe(true);
    expect(okPreview.previewText).toContain('Entrega validada com sucesso.');
    expect(okPreview.sha256).toHaveLength(64);

    const traversal = readVNAttachmentPreview({
      requestedPath: join(workspace, '..', 'outside.txt'),
      allowedRoots: [workspace],
      pathValidator,
      permissionManager: permAllowed,
    });
    expect(traversal.safe).toBe(false);
    expect(traversal.status).toBe('invalid');

    const missing = readVNAttachmentPreview({
      requestedPath: join(workspace, 'missing.txt'),
      allowedRoots: [workspace],
      pathValidator,
      permissionManager: permAllowed,
    });
    expect(missing.safe).toBe(false);
    expect(missing.status).toBe('unavailable');

    // PermissionManager default-deny checks out cleanly
    const permDeny = new PermissionManager({ pathValidator });
    const denied = readVNAttachmentPreview({
      requestedPath: validFile,
      allowedRoots: [workspace],
      pathValidator,
      permissionManager: permDeny,
    });
    expect(denied.safe).toBe(false);
    expect(denied.status).toBe('invalid');
  });

  it('reabre a sessão com a mesma configuração quando o adaptador esqueceu dela (Hermes reiniciado)', async () => {
    const logger = new StructuredLogger(join(tmpRoot, 'logs'), 'error');
    const registry = new AdapterRegistry({ logger });
    const approvalManager = new ApprovalManager(logger);
    const known = new Map<string, SessionConfig>();
    const opened: SessionConfig[] = [];
    const base = createStubAdapter({
      id: 'hermes',
      capabilities: {},
      async *onSendMessage() {
        /* replaced below */
      },
    });
    const forgetful: IAgentAdapter = {
      ...base,
      async createSession(cfg: SessionConfig) {
        known.set(cfg.sessionId, cfg);
        opened.push(cfg);
        return cfg.sessionId;
      },
      async sendMessage(sessionId: string) {
        if (!known.has(sessionId)) {
          throw new AdapterError(
            `Session not found: ${sessionId}`,
            'hermes',
            'SESSION_NOT_FOUND',
            true
          );
        }
        return (async function* () {
          yield {
            type: 'turn_complete',
            payload: { status: 'completed' },
            source: 'hermes',
            timestamp: Date.now(),
          } as TypedAgentEvent;
        })();
      },
    };
    registry.registerAdapter(forgetful);
    const handlers = new AgentIPCHandlers({
      registry,
      approvalManager,
      logger,
      getEventSender: () => null,
    });

    const sid = await handlers.createSession('hermes', {
      characterId: 'dark',
      instructions: 'Você é o CEO.',
      model: 'nemotron',
    });
    known.clear(); // the adapter restarted and lost every session

    const res = await handlers.sendMessage({ sessionId: sid, message: 'olá' });
    expect(res.success).toBe(true);
    expect(opened).toHaveLength(2);
    expect(opened[1]).toMatchObject({
      sessionId: sid,
      characterId: 'dark',
      instructions: 'Você é o CEO.',
      model: 'nemotron',
    });

    // A stored conversation the adapter never saw in this run is opened with its agent's prompt
    const stored = new AgentIPCHandlers({
      registry,
      approvalManager,
      logger,
      getEventSender: () => null,
    });
    stored.setSessionConfigResolver(id =>
      id === 'conversa-salva' ? { characterId: 'dark', instructions: 'Prompt do Dark' } : null
    );
    const res3 = await stored.sendMessage({
      sessionId: 'conversa-salva',
      message: 'olá',
      adapterId: 'hermes',
    });
    expect(res3.success).toBe(true);
    expect(opened.at(-1)).toMatchObject({
      sessionId: 'conversa-salva',
      instructions: 'Prompt do Dark',
    });

    // Other failures are not retried
    const other = new AgentIPCHandlers({
      registry,
      approvalManager,
      logger,
      getEventSender: () => null,
    });
    const res2 = await other.sendMessage({ sessionId: 'desconhecida', message: 'olá' });
    expect(res2.success).toBe(false);
  });
});
