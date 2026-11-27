import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import type { TypedAgentEvent } from '@shared/types';
import { AdapterHost, type UtilityProcessLike } from '../../adapter-host';
import { createWorkerMessageHandler, resolveAdapterByIdAsync } from '../../adapter-worker';
import { AgentIPCHandlers } from '../../ipc/handlers';
import { StructuredLogger } from '../../observability/structured-logger';
import { TraceContext } from '../../observability/trace-context';
import { ApprovalManager } from '../../security/approval-manager';
import { AdapterRegistry } from '../index';
import MockAdapter from '../mock-adapter';

class FakeUtilityProcess extends EventEmitter implements UtilityProcessLike {
  pid = 9999;
  killed = false;
  capturedEnv: Record<string, string>;
  private readonly handler: (raw: unknown) => Promise<void>;

  constructor(adapter: MockAdapter, env: Record<string, string>) {
    super();
    this.capturedEnv = env;
    this.handler = createWorkerMessageHandler(adapter, msg => {
      this.emit('message', msg);
    });
  }

  postMessage(message: unknown): void {
    void this.handler(message);
  }

  kill(): boolean {
    this.killed = true;
    return true;
  }
}

describe('Adapters: MockAdapter, AdapterHost, AdapterRegistry & IPC', () => {
  it('runs full MockAdapter lifecycle including streaming, tools, approval, and cancellation', async () => {
    const adapter = new MockAdapter();
    const observed: TypedAgentEvent[] = [];
    const unsubscribe = adapter.onEvent(ev => observed.push(ev));

    await adapter.initialize({
      id: 'mock',
      name: 'Mock Agent',
      enabled: true,
      mock: { latencyMs: 1 },
    });

    const health = await adapter.healthCheck();
    expect(health.healthy).toBe(true);
    expect(health.capabilities?.streaming).toBe(true);

    const sessionId = await adapter.createSession({
      sessionId: '11111111-1111-4111-8111-111111111111',
      characterId: '22222222-2222-4222-8222-222222222222',
    });

    // Basic streaming message
    const stream = await adapter.sendMessage(sessionId, 'Hello Mansion');
    const events: TypedAgentEvent[] = [];
    for await (const ev of stream) {
      events.push(ev);
    }
    expect(events.some(e => e.type === 'message_delta')).toBe(true);
    expect(events.some(e => e.type === 'message_complete')).toBe(true);
    expect(events.some(e => e.type === 'turn_complete' && e.payload.status === 'completed')).toBe(
      true
    );

    // Tool + approval flow
    const approvalStream = await adapter.sendMessage(sessionId, 'Run [tool] [approval]');
    const approvalEvents: TypedAgentEvent[] = [];
    for await (const ev of approvalStream) {
      approvalEvents.push(ev);
      if (ev.type === 'approval_request') {
        await adapter.resolveApproval(ev.payload.approvalId, 'approve');
      }
    }
    expect(approvalEvents.some(e => e.type === 'tool_start')).toBe(true);
    expect(approvalEvents.some(e => e.type === 'tool_complete')).toBe(true);

    // Error simulation
    const errStream = await adapter.sendMessage(sessionId, 'Trigger [error]');
    const errEvents: TypedAgentEvent[] = [];
    for await (const ev of errStream) {
      errEvents.push(ev);
    }
    expect(errEvents.some(e => e.type === 'error')).toBe(true);
    expect(errEvents.some(e => e.type === 'turn_complete' && e.payload.status === 'failed')).toBe(
      true
    );

    unsubscribe();
    await adapter.shutdown();
    expect((await adapter.healthCheck()).healthy).toBe(false);
    expect(observed.length).toBeGreaterThan(0);
  });

  it('isolates adapter in AdapterHost over IPC, propagates traceId, sanitizes env, and handles worker crash', async () => {
    process.env.SENSITIVE_TEST_SECRET = 'do-not-leak';
    let fakeProc: FakeUtilityProcess | null = null;

    const host = new AdapterHost({
      adapterId: 'mock',
      name: 'Mock Agent',
      capabilities: new MockAdapter().capabilities,
      forker: (_modulePath, _args, options) => {
        fakeProc = new FakeUtilityProcess(new MockAdapter(), options.env);
        return fakeProc;
      },
    });

    await host.initialize({
      id: 'mock',
      name: 'Mock Agent',
      enabled: true,
      mock: { latencyMs: 1 },
    });
    expect(fakeProc).not.toBeNull();
    expect(fakeProc!.capturedEnv.SENSITIVE_TEST_SECRET).toBeUndefined();
    expect(fakeProc!.capturedEnv.ADAPTER_ID).toBe('mock');

    const sessionId = await host.createSession({
      sessionId: '33333333-3333-4333-8333-333333333333',
      characterId: '44444444-4444-4444-8444-444444444444',
    });

    const traceId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const collected: TypedAgentEvent[] = [];
    await TraceContext.runWith({ traceId }, async () => {
      const stream = await host.sendMessage(sessionId, 'IPC test');
      for await (const ev of stream) {
        collected.push(ev);
      }
    });

    expect(collected.some(e => e.type === 'message_complete')).toBe(true);
    expect(collected.every(e => e.correlationId === traceId)).toBe(true);

    // Simulate worker crash
    const disconnectEvents: TypedAgentEvent[] = [];
    host.onEvent(ev => disconnectEvents.push(ev));
    fakeProc!.emit('exit', 1);

    expect(host.isAlive()).toBe(false);
    expect((await host.healthCheck()).healthy).toBe(false);
    expect(
      disconnectEvents.some(e => e.type === 'status_change' && e.payload.status === 'disconnected')
    ).toBe(true);

    delete process.env.SENSITIVE_TEST_SECRET;
  });

  it('initializes only enabled adapters in AdapterRegistry and wires AgentIPCHandlers', async () => {
    const sentEvents: Array<{ channel: string; payload: unknown }> = [];
    const logger = new StructuredLogger({ component: 'test-ipc' });
    const approvalManager = new ApprovalManager({ logger });
    const registry = new AdapterRegistry({ logger, useUtilityProcess: false });

    await registry.initialize([
      { id: 'mock', name: 'Mock Agent', enabled: true, mock: { latencyMs: 1 } },
      { id: 'hermes', name: 'Hermes (Disabled)', enabled: false },
    ]);

    expect(registry.getAllAdapters()).toHaveLength(1);
    expect(registry.getByCapability('streaming')).toHaveLength(1);
    expect(registry.getAdapter('hermes')).toBeUndefined();

    const ipc = new AgentIPCHandlers({
      registry,
      approvalManager,
      logger,
      getEventSender: () => ({
        send: (channel, payload) => sentEvents.push({ channel, payload }),
      }),
    });

    expect(ipc.listAgents()).toHaveLength(1);
    expect(ipc.getAgent('mock')?.healthy).toBe(true);
    expect((await ipc.checkHealth('mock')).healthy).toBe(true);

    const sessionId = await ipc.createSession('mock', {
      characterId: '55555555-5555-4555-8555-555555555555',
    });
    const result = await ipc.sendMessage({ sessionId, message: 'Hello via IPC' });

    expect(result.success).toBe(true);
    expect(result.traceId).toBeTruthy();
    expect(result.eventsCount).toBeGreaterThan(0);
    expect(sentEvents.some(e => e.channel === 'agent:event')).toBe(true);

    expect(ipc.closeSession(sessionId)).toBe(true);

    // Regression: malformed IPC payloads are rejected cleanly
    const badSend = await ipc.sendMessage({ sessionId: '   ', message: 'hi' });
    expect(badSend.success).toBe(false);
    expect(badSend.error).toMatch(/Invalid sendMessage/i);

    const badApproval = await ipc.resolveApproval({
      approvalId: '',
      decision: 'approve',
    });
    expect(badApproval.success).toBe(false);

    await registry.shutdownAll();
  });

  it('recovers crashed AdapterHost worker via autoRestart and centralizes approvals in ApprovalManager', async () => {
    let forks = 0;
    const procs: FakeUtilityProcess[] = [];

    const host = new AdapterHost({
      adapterId: 'mock',
      name: 'Mock Agent',
      capabilities: new MockAdapter().capabilities,
      autoRestart: true,
      maxRestarts: 2,
      restartBaseDelayMs: 10,
      forker: (_modulePath, _args, options) => {
        forks++;
        const proc = new FakeUtilityProcess(new MockAdapter(), options.env);
        procs.push(proc);
        return proc;
      },
    });

    await host.initialize({
      id: 'mock',
      name: 'Mock Agent',
      enabled: true,
      mock: { latencyMs: 1 },
    });

    const states: string[] = [];
    host.onEvent(ev => {
      if (ev.type === 'status_change') states.push(ev.payload.status);
    });

    procs[0]!.emit('exit', 1);
    expect(host.isAlive()).toBe(false);

    await new Promise(r => setTimeout(r, 80));
    expect(forks).toBe(2);
    expect(host.isAlive()).toBe(true);
    expect(states).toContain('disconnected');
    expect(states).toContain('idle');
    await host.shutdown();

    // R-01: async worker resolution rejects unknown / unsafe IDs
    const resolvedMock = await resolveAdapterByIdAsync('mock');
    expect(resolvedMock.id).toBe('mock');
    await expect(resolveAdapterByIdAsync('../evil')).rejects.toThrow();

    // R-02: AgentIPCHandlers forwards ApprovalManager decisions/timeouts to adapter
    const logger = new StructuredLogger({ component: 'test-r02' });
    const approvalManager = new ApprovalManager({
      logger,
      defaultTimeoutsMs: { command_exec: 25, file_write: 25 },
    });
    const registry = new AdapterRegistry({ logger, useUtilityProcess: false });
    await registry.initialize([
      { id: 'mock', name: 'Mock', enabled: true, mock: { latencyMs: 1 } },
    ]);

    const ipc = new AgentIPCHandlers({
      registry,
      approvalManager,
      logger,
      getEventSender: () => null,
    });

    const sid = await ipc.createSession('mock', {
      characterId: '66666666-6666-4666-8666-666666666666',
    });
    const sendPromise = ipc.sendMessage({ sessionId: sid, message: 'Run [approval]' });
    // Do not answer manually — ApprovalManager timeout (25ms) rejects and unblocks adapter cleanly
    const timedOutResult = await sendPromise;
    expect(timedOutResult.success).toBe(true);

    await registry.shutdownAll();
  });
});
