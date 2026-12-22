/**
 * Test harness for the Autonomous Operations acceptance suite (OPS-AUTO).
 * Real SQLite file, real OrchestratorEngine, OrganizationService and OperationsSupervisor;
 * the agents are scripted adapters that really write (or fail to write) files on disk.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type {
  AdapterConfig,
  AdapterId,
  AgentAdapter,
  AgentCapabilities,
  AgentStatus,
  HealthCheckResult,
  MessageOptions,
  OperationsPolicyInput,
  PermissionSet,
  SessionConfig,
  StepContractSpec,
  TypedAgentEvent,
  WorkflowStep,
} from '@shared/types';
import { AdapterRegistry } from '../../adapters';
import { MansionDatabase } from '../../persistence/database';
import { ApprovalManager } from '../../security/approval-manager';
import { PermissionManager } from '../../security/permission-manager';
import { HandoffManager } from '../../orchestration/handoff-manager';
import { OrchestratorEngine } from '../../orchestration/orchestrator-engine';
import { OrganizationService } from '../../orchestration/organization-service';
import { OperationsSupervisor } from '../operations-supervisor';

const CAPS: AgentCapabilities = {
  streaming: true,
  tools: true,
  approvals: true,
  fileOperations: true,
  webSearch: false,
  subagents: true,
  reasoning: true,
  sessionPersistence: true,
  cancellation: true,
};

export type AgentBehavior =
  | string
  | { text: string; delayMs?: number }
  | { hang: true }
  | { throwError: string }
  /** Keeps reporting progress (a long job it is polling) before answering */
  | { text: string; ticks: number; everyMs: number };

export interface AgentCallContext {
  message: string;
  instructions: string;
  call: number;
}

export class FakeAgentAdapter implements AgentAdapter {
  healthy = true;
  readonly calls: AgentCallContext[] = [];
  private readonly sessions = new Map<string, SessionConfig>();

  constructor(
    readonly id: AdapterId,
    readonly name: string,
    private readonly behavior: (ctx: AgentCallContext) => AgentBehavior | Promise<AgentBehavior>
  ) {}

  get capabilities(): AgentCapabilities {
    return { ...CAPS };
  }
  getStatus(): AgentStatus {
    return 'idle';
  }
  async initialize(_config: AdapterConfig): Promise<void> {
    await Promise.resolve();
  }
  async healthCheck(): Promise<HealthCheckResult> {
    await Promise.resolve();
    return {
      healthy: this.healthy,
      details: this.healthy ? 'ok' : 'offline',
      version: 'test',
      capabilities: this.capabilities,
      checkedAt: Date.now(),
    };
  }
  async shutdown(): Promise<void> {
    await Promise.resolve();
  }
  async createSession(cfg: SessionConfig): Promise<string> {
    await Promise.resolve();
    this.sessions.set(cfg.sessionId, cfg);
    return cfg.sessionId;
  }
  async sendMessage(
    sessionId: string,
    message: string,
    _o?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    const cfg = this.sessions.get(sessionId);
    const ctx: AgentCallContext = {
      message,
      instructions: cfg?.instructions ?? '',
      call: this.calls.length + 1,
    };
    this.calls.push(ctx);
    const b = await this.behavior(ctx);
    if (typeof b === 'object' && 'throwError' in b) {
      throw new Error(b.throwError);
    }
    if (typeof b === 'object' && 'hang' in b) {
      // eslint-disable-next-line require-yield -- a stream that never produces anything
      return (async function* hang(): AsyncGenerator<TypedAgentEvent> {
        await new Promise<never>(() => undefined);
      })();
    }
    if (typeof b === 'object' && 'ticks' in b) {
      const id = this.id;
      return (async function* working(): AsyncGenerator<TypedAgentEvent> {
        for (let i = 0; i < b.ticks; i++) {
          await new Promise(r => setTimeout(r, b.everyMs));
          yield {
            type: 'message_delta',
            payload: { text: `aguardando o render (${i + 1})\n`, alreadyStreamed: false },
            source: id,
            timestamp: Date.now(),
          };
        }
        yield {
          type: 'message_complete',
          payload: { text: b.text },
          source: id,
          timestamp: Date.now(),
        };
        yield {
          type: 'turn_complete',
          payload: { status: 'completed' },
          source: id,
          timestamp: Date.now(),
        };
      })();
    }
    const text = typeof b === 'string' ? b : b.text;
    const delay = typeof b === 'string' ? 0 : (b.delayMs ?? 0);
    const id = this.id;
    return (async function* stream(): AsyncGenerator<TypedAgentEvent> {
      if (delay > 0) await new Promise(r => setTimeout(r, delay));
      const now = Date.now();
      yield {
        type: 'message_delta',
        payload: { text, alreadyStreamed: false },
        source: id,
        timestamp: now,
      };
      yield { type: 'message_complete', payload: { text }, source: id, timestamp: now };
      yield { type: 'turn_complete', payload: { status: 'completed' }, source: id, timestamp: now };
    })();
  }
  async resolveApproval(): Promise<void> {
    await Promise.resolve();
  }
  async cancelTurn(): Promise<void> {
    await Promise.resolve();
  }
  onEvent(): () => void {
    return () => undefined;
  }
}

export const ADAPTER_IDS = ['hermes', 'claude', 'gemini', 'antigravity', 'codex'] as const;

export interface OpsHarness {
  tempRoot: string;
  workspace: string;
  dbPath: string;
  db: MansionDatabase;
  registry: AdapterRegistry;
  org: OrganizationService;
  engine: OrchestratorEngine;
  supervisor: OperationsSupervisor;
  deptId: string;
  roleId: string;
  reviewRoleId: string;
  addAgent(adapter: FakeAgentAdapter, name: string, opts?: { roleId?: string }): Promise<string>;
  startWorkflow(
    steps: Array<Partial<WorkflowStep> & { key: string; contract?: StepContractSpec }>,
    objective?: string
  ): {
    projectId: string;
    runId: string;
    taskId(stepKey: string): string;
  };
  /** Rebuild engine/supervisor on the same database file (simulated restart) */
  restart(adapters: FakeAgentAdapter[]): Promise<void>;
  dispose(): Promise<void>;
}

const PERMISSIONS = (root: string): PermissionSet => ({
  allowRead: [root],
  allowWrite: [root],
  denyPaths: ['.env'],
  allowCommands: [],
  denyCommands: [],
  allowDomains: [],
  allowPorts: [],
  denyAllNetwork: true,
  allowTools: ['read_file', 'write_file', 'orchestration:delegate', 'agent:communicate'],
  denyTools: [],
});

export async function createOpsHarness(
  policy: OperationsPolicyInput = {},
  engineOptions: { defaultStepTimeoutMs?: number } = {}
): Promise<OpsHarness> {
  const base = join(process.cwd(), '.tmp-vitest-ops');
  mkdirSync(base, { recursive: true });
  const tempRoot = mkdtempSync(join(base, 'run-'));
  const workspace = join(tempRoot, 'projeto');
  mkdirSync(workspace, { recursive: true });
  const dbPath = join(tempRoot, 'mansion.sqlite');
  const effectivePolicy: OperationsPolicyInput = { stalePendingMs: 1_000, ...policy };

  const h = { tempRoot, workspace, dbPath } as OpsHarness;
  const build = (): void => {
    const db = new MansionDatabase(dbPath);
    const registry = new AdapterRegistry({});
    const permissionManager = new PermissionManager({
      defaultProfiles: ADAPTER_IDS.map(id => ({
        id,
        name: id,
        permissions: PERMISSIONS(tempRoot),
        approvalRequired: [],
      })),
    });
    const org = new OrganizationService({
      database: db,
      registry,
      permissionManager,
      allowedRoots: [tempRoot],
    });
    const engine = new OrchestratorEngine({
      registry,
      database: db,
      permissionManager,
      approvalManager: new ApprovalManager({}),
      organizationService: org,
      handoffManager: new HandoffManager(db),
      allowedRoots: [tempRoot],
      projectRoot: tempRoot,
      maxConcurrentExecutions: 4,
      defaultStepTimeoutMs: engineOptions.defaultStepTimeoutMs ?? 5_000,
    });
    const supervisor = new OperationsSupervisor({
      database: db,
      engine,
      registry,
      organizationService: org,
      allowedRoots: [tempRoot],
      policyOverride: effectivePolicy,
    });
    supervisor.attach();
    Object.assign(h, { db, registry, org, engine, supervisor });
  };
  build();

  const dept = h.org.saveDepartment({ name: 'Canal Teste' });
  const role = h.org.saveRole({
    name: 'Roteirista',
    departmentId: dept.id,
    systemInstructions: 'CARGO_ROTEIRISTA',
  });
  const reviewRole = h.org.saveRole({
    name: 'Revisor',
    departmentId: dept.id,
    systemInstructions: 'CARGO_REVISOR',
  });
  h.deptId = dept.id;
  h.roleId = role.id;
  h.reviewRoleId = reviewRole.id;

  h.addAgent = async (adapter, name, opts = {}) => {
    if (!h.registry.getAdapter(adapter.id)) {
      h.registry.registerAdapter(adapter, { id: adapter.id, name: adapter.name, enabled: true });
    }
    await h.registry.checkAdapterHealth(adapter.id);
    return h.org.saveAgentProfile({
      name,
      departmentId: h.deptId,
      roleId: opts.roleId ?? h.roleId,
      providerAdapterId: adapter.id,
    }).id;
  };

  h.startWorkflow = (steps, objective = 'Produzir a pauta do vídeo sobre Gregor MacGregor') => {
    const wf = h.org.saveWorkflow({
      name: `Fluxo ${Date.now()}-${Math.random()}`,
      departmentId: h.deptId,
      maxRevisions: 2,
      steps: steps.map((s, i) => ({
        name: s.key,
        orderIndex: i,
        stepType: 'execution',
        dependsOnStepKeys: [],
        assigneeType: 'agent_profile',
        instructions: `Executar ${s.key}`,
        ...s,
        retryPolicy: {
          maxRetries: 0,
          maxRevisions: 1,
          timeoutMs: 5_000,
          onFailure: 'retry',
          escalateToSupervisor: true,
          ...(s.retryPolicy ?? {}),
        },
      })) as WorkflowStep[],
    });
    const project = h.org.saveProject({
      name: `Projeto ${wf.id.slice(0, 6)}`,
      objective,
      departmentId: h.deptId,
      workflowId: wf.id,
      workspaceRoot: h.workspace,
    });
    const started = h.engine.startProjectWorkflow({ projectId: project.id, autoExecute: true });
    const byKey = new Map(started.tasks.map(t => [t.stepKey, t.id]));
    return {
      projectId: project.id,
      runId: started.workflowRunId,
      taskId: (k: string) => byKey.get(k)!,
    };
  };

  h.restart = async adapters => {
    h.supervisor.stop();
    h.engine.shutdown();
    h.db.close();
    build();
    for (const a of adapters) {
      h.registry.registerAdapter(a, { id: a.id, name: a.name, enabled: true });
      await h.registry.checkAdapterHealth(a.id);
    }
  };

  h.dispose = async () => {
    h.supervisor.stop();
    h.engine.shutdown();
    await h.registry.shutdownAll().catch(() => undefined);
    h.db.close();
    rmSync(tempRoot, { recursive: true, force: true });
  };
  return Promise.resolve(h);
}

export async function waitUntil(
  predicate: () => boolean,
  timeoutMs = 8_000,
  describe?: () => string
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(r => setTimeout(r, 15));
  }
  throw new Error(`Condition not met within ${timeoutMs}ms${describe ? `: ${describe()}` : ''}`);
}

export const PAUTA_CONTRACT: StepContractSpec = {
  files: [
    {
      path: 'roteiro/pauta.md',
      requiredFields: [
        { name: 'topic', aliases: ['tema'] },
        { name: 'angle', aliases: ['angulo'] },
        { name: 'gancho_0_10s', aliases: ['gancho'] },
      ],
    },
  ],
};

export const GOOD_PAUTA = [
  '# Pauta',
  'topic: Gregor MacGregor e o país inventado de Poyais',
  'angle: Como um golpista vendeu terras de uma nação que nunca existiu',
  'gancho_0_10s: Em 1822, centenas de pessoas compraram terras em um país que não existia.',
  '',
].join('\n');
