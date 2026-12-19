import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type {
  AgentAdapter,
  AgentCapabilities,
  HealthCheckResult,
  MessageOptions,
  SessionConfig,
  TypedAgentEvent,
} from '@shared/types';
import { AdapterRegistry } from '../../adapters';
import MockAdapter from '../../adapters/mock-adapter';
import { StructuredLogger } from '../../observability/structured-logger';
import { MansionDatabase } from '../../persistence/database';
import { ApprovalManager } from '../../security/approval-manager';
import { PermissionManager } from '../../security/permission-manager';
import { OrchestratorEngine } from '../orchestrator-engine';
import { findDependencyCycle, validateDelegationHop } from '../task-graph';

class ScriptedSupervisorAdapter implements AgentAdapter {
  readonly id = 'hermes';
  readonly name = 'Hermes Supervisor';
  readonly capabilities: AgentCapabilities = {
    streaming: true,
    tools: true,
    approvals: true,
    fileOperations: true,
    webSearch: true,
    subagents: true,
    reasoning: false,
    sessionPersistence: true,
    cancellation: true,
  };

  readonly receivedPrompts: string[] = [];
  cancelledSessions: string[] = [];
  private listeners = new Set<(ev: TypedAgentEvent) => void>();

  constructor(
    private readonly behavior: (
      prompt: string,
      sessionId: string
    ) => AsyncGenerator<TypedAgentEvent>
  ) {}

  async initialize(): Promise<void> {}
  async healthCheck(): Promise<HealthCheckResult> {
    return { healthy: true, details: 'Hermes test ready', checkedAt: Date.now() };
  }
  async shutdown(): Promise<void> {}
  async createSession(cfg: SessionConfig): Promise<string> {
    return cfg.sessionId;
  }
  async sendMessage(
    sessionId: string,
    message: string,
    _options?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    this.receivedPrompts.push(message);
    return this.behavior(message, sessionId);
  }
  async resolveApproval(): Promise<void> {}
  async cancelTurn(sessionId: string): Promise<void> {
    this.cancelledSessions.push(sessionId);
  }
  onEvent(handler: (ev: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }
}

describe('Bloco H: Multi-Agent Orchestration Engine', () => {
  let db: MansionDatabase;
  let logger: StructuredLogger;
  let approvalManager: ApprovalManager;
  let permissionManager: PermissionManager;

  beforeEach(() => {
    db = new MansionDatabase(':memory:');
    logger = new StructuredLogger({ component: 'test-orchestration' });
    approvalManager = new ApprovalManager({
      logger,
      defaultTimeoutsMs: { command_exec: 50 },
    });
    permissionManager = new PermissionManager({ approvalManager, logger });
  });

  afterEach(() => {
    db.close();
  });

  it('prevents circular dependencies and delegation loops before execution', () => {
    const cycle = findDependencyCycle([
      { id: 't1', dependencies: ['t2'] },
      { id: 't2', dependencies: ['t1'] },
    ]);
    expect(cycle).not.toBeNull();

    const hopSame = validateDelegationHop(['master', 'hermes', 'codex'], 'hermes');
    expect(hopSame.allowed).toBe(false);

    const hopDepth = validateDelegationHop(['a', 'b', 'c'], 'd', 3);
    expect(hopDepth.allowed).toBe(false);

    const registry = new AdapterRegistry({ logger });
    const engine = new OrchestratorEngine({ registry, database: db, logger });
    engine.createOrchestratedTask({ id: 'a', title: 'Task A', dependencies: [] });
    engine.createOrchestratedTask({ id: 'b', title: 'Task B', dependencies: ['a'] });
    expect(() =>
      engine.createOrchestratedTask({ id: 'a', title: 'Cycle', dependencies: ['b'] })
    ).toThrow(/Circular/i);
  });

  it('decomposes goal via Hermes supervisor, respects DAG ordering, shares outputs, and attaches runId/sessionId/sequence', async () => {
    const registry = new AdapterRegistry({ logger });
    await registry.initialize([
      { id: 'mock', name: 'Worker Mock', enabled: true, mock: { latencyMs: 2 } },
    ]);

    const hermesSupervisor = new ScriptedSupervisorAdapter(async function* (prompt) {
      if (prompt.includes('Retorne JSON estrito')) {
        const jsonPlan = JSON.stringify({
          summary: 'Pesquisa no mock e consolidação pela Hermes',
          steps: [
            {
              key: 'gather',
              title: 'Coletar dados iniciais',
              description: 'Executar coleta inicial no agente worker',
              assignee: 'mock',
              dependencies: [],
              acceptanceCriteria: ['Deve conter resposta textual'],
            },
            {
              key: 'review',
              title: 'Consolidar relatório',
              description: 'Consolidar resultado recebido da etapa anterior',
              assignee: 'hermes',
              dependencies: ['gather'],
              acceptanceCriteria: ['Consolidado final presente'],
            },
          ],
        });
        yield {
          type: 'message_complete',
          payload: { text: jsonPlan },
          source: 'hermes',
          timestamp: Date.now(),
        };
        yield {
          type: 'turn_complete',
          payload: { status: 'completed' },
          source: 'hermes',
          timestamp: Date.now(),
        };
      } else {
        yield {
          type: 'message_delta',
          payload: { text: 'Relatório consolidado final aprovado.', alreadyStreamed: false },
          source: 'hermes',
          timestamp: Date.now(),
        };
        yield {
          type: 'message_complete',
          payload: { text: 'Relatório consolidado final aprovado.' },
          source: 'hermes',
          timestamp: Date.now(),
        };
        yield {
          type: 'turn_complete',
          payload: { status: 'completed' },
          source: 'hermes',
          timestamp: Date.now(),
        };
      }
    });

    registry.registerAdapter(hermesSupervisor, { id: 'hermes', name: 'Hermes', enabled: true });
    await registry.healthCheckAll();

    const orchPermissions = new PermissionManager({
      approvalManager,
      logger,
      defaultProfiles: ['mock', 'hermes'].map(id => ({
        id,
        name: id,
        permissions: { allowTools: ['orchestration:delegate'] },
        approvalRequired: [
          'file_write',
          'command_exec',
          'network_request',
          'delete',
          'spend_credits',
        ],
      })),
    });

    const streamedEvents: TypedAgentEvent[] = [];
    const engine = new OrchestratorEngine({
      registry,
      database: db,
      permissionManager: orchPermissions,
      logger,
      onAgentEvent: ev => streamedEvents.push(ev),
    });

    const submission = await engine.submitGoal({
      title: 'Auditoria multiagente',
      description: 'Coletar e consolidar entregas',
      priority: 'high',
      autoExecute: true,
    });

    expect(submission.plannerSource).toBe('hermes');
    expect(submission.tasks).toHaveLength(2);

    // Wait for sequential DAG completion (step 1 mock -> step 2 hermes)
    for (let i = 0; i < 40; i++) {
      const snap = engine.getStatusSnapshot();
      if (snap.completedCount === 2) break;
      await new Promise(r => setTimeout(r, 20));
    }

    const finalTasks = db.listTasks();
    const gather = finalTasks.find(t => t.title === 'Coletar dados iniciais')!;
    const review = finalTasks.find(t => t.title === 'Consolidar relatório')!;

    expect(gather.status).toBe('completed');
    expect(review.status).toBe('completed');
    expect(review.result?.output).toContain('Relatório consolidado final aprovado');

    // Step 2 prompt MUST include Step 1 output (F09-COM-002)
    expect(
      hermesSupervisor.receivedPrompts.some(p => p.includes('Resultados das etapas anteriores'))
    ).toBe(true);

    // ADR-009 envelope traceability: every forwarded event preserves sessionId, runId, sequence
    expect(streamedEvents.length).toBeGreaterThan(0);
    expect(
      streamedEvents.every(
        e => Boolean(e.sessionId) && Boolean(e.runId) && typeof e.sequence === 'number'
      )
    ).toBe(true);

    // Execution history & messages persisted in SQLite
    expect(engine.listExecutions().length).toBeGreaterThanOrEqual(2);
    expect(engine.listMessages().length).toBeGreaterThanOrEqual(2);

    await registry.shutdownAll();
  });

  it('only waits for the Master when the CEO gate escalates a tool approval', async () => {
    const runWith = async (delegated: boolean) => {
      const title = `Com ferramenta ${delegated ? 'CEO' : 'Master'}`;
      const registry = new AdapterRegistry({ logger });
      const statuses: string[] = [];
      const asked: string[] = [];
      let answer: () => void = () => undefined;
      const answered = new Promise<void>(r => (answer = r));
      const manager = new ApprovalManager({
        logger,
        delegate: () =>
          delegated ? { decision: 'approve', reason: 'rotina', decidedBy: 'ceo' } : null,
        onRequest: r => {
          asked.push(r.id);
          setTimeout(() => {
            statuses.push(db.listTasks().find(t => t.title === title)!.status);
            manager.resolve(r.id, 'approve');
          }, 5);
        },
      });
      const adapter = new ScriptedSupervisorAdapter(async function* () {
        yield {
          type: 'approval_request',
          payload: { approvalId: 'apr-1', tool: 'Bash', preview: 'ls', toolCallId: 'tc' },
          source: 'hermes',
          timestamp: Date.now(),
        };
        await answered;
        statuses.push(db.listTasks().find(t => t.title === title)!.status);
        yield {
          type: 'message_complete',
          payload: { text: 'Entrega pronta com a ferramenta.' },
          source: 'hermes',
          timestamp: Date.now(),
        };
        yield {
          type: 'turn_complete',
          payload: { status: 'completed' },
          source: 'hermes',
          timestamp: Date.now(),
        };
      });
      adapter.resolveApproval = async () => answer();
      registry.registerAdapter(adapter, { id: 'hermes', name: 'Hermes', enabled: true });
      await registry.healthCheckAll();
      const engine = new OrchestratorEngine({
        registry,
        database: db,
        approvalManager: manager,
        logger,
      });
      const task = engine.createOrchestratedTask({ title, assignee: 'hermes' });
      await engine.executeTask(task.id);
      return { statuses, asked };
    };

    expect(await runWith(true)).toEqual({ statuses: ['running'], asked: [] });
    expect(await runWith(false)).toEqual({
      statuses: ['waiting_approval', 'running'],
      asked: ['apr-1'],
    });
  });

  it('handles security deny, timeout, cancellation, revision retry, reassignment, and crash recovery', async () => {
    const registry = new AdapterRegistry({ logger });
    const hangingAdapter = new ScriptedSupervisorAdapter(async function* () {
      await new Promise(r => setTimeout(r, 300));
      yield {
        type: 'turn_complete',
        payload: { status: 'completed' },
        source: 'hermes',
        timestamp: Date.now(),
      };
    });
    registry.registerAdapter(hangingAdapter, { id: 'hermes', name: 'Hermes', enabled: true });
    registry.registerAdapter(new MockAdapter(), { id: 'mock', name: 'Mock', enabled: true });
    await registry.healthCheckAll();

    // Default-deny PermissionManager (no allowTools) blocks execution cleanly
    const blockedEngine = new OrchestratorEngine({
      registry,
      database: db,
      permissionManager,
      logger,
    });
    const blockedTask = blockedEngine.createOrchestratedTask({
      title: 'Blocked Task',
      assignee: 'mock',
      metadata: { permissions: { denyTools: ['orchestration:delegate'] } },
    });
    const afterBlocked = await blockedEngine.executeTask(blockedTask.id);
    expect(afterBlocked?.status).toBe('failed');
    expect(afterBlocked?.result?.error).toMatch(/Bloqueado por permissão/i);

    // Reassign to Hermes with tiny timeout -> triggers timeout & cancelTurn
    const timedOutTask = blockedEngine.createOrchestratedTask({
      title: 'Slow Task',
      assignee: 'hermes',
      metadata: { stepTimeoutMs: 40, permissions: { allowTools: ['orchestration:delegate'] } },
    });
    const afterTimeout = await blockedEngine.executeTask(timedOutTask.id);
    expect(afterTimeout?.status).toBe('failed');
    expect(afterTimeout?.result?.error).toMatch(/Timeout/i);
    expect(hangingAdapter.cancelledSessions.length).toBe(1);

    // Master reassignment & review workflow
    const reassigned = blockedEngine.reassignTask(timedOutTask.id, 'mock');
    expect(reassigned?.assignee).toBe('mock');
    await new Promise(r => setTimeout(r, 40));

    const reviewedReject = blockedEngine.reviewTask(timedOutTask.id, 'reject', 'Refazer');
    expect(reviewedReject?.status).toBe('rejected');

    // Persisted crash recovery after restart
    const orphanTask = db.createTask({ title: 'In-flight before crash', status: 'running' });
    db.saveExecution({
      executionId: 'exec-orphan',
      taskId: orphanTask.id,
      runId: 'run-orphan',
      agentId: 'mock',
      attempt: 1,
      status: 'running',
      delegationChain: ['master', 'mock'],
      startedAt: Date.now(),
    });
    const recoveredCount = blockedEngine.recoverOnStartup();
    expect(recoveredCount).toBe(1);
    expect(db.getTask(orphanTask.id)?.status).toBe('failed');
    expect(db.getExecution('exec-orphan')?.status).toBe('failed');

    await registry.shutdownAll();
  });
});
