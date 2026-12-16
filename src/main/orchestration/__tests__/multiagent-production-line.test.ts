/**
 * Multi-Agent Platform & Task Production Line Integration Suite — AI MANSION
 * Validates honest provider capabilities, LM Studio /v1 normalization, ProviderManager error capture,
 * Roles/Cargos clone & version-aware deletion, strict capability & skill matching,
 * parallel fan-out/fan-in handoffs, multi-hop DAG revision reset, crash/restart survival
 * (including VN streaming recovery & waiting_approval preservation), and live Antigravity E2E.
 */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  AdapterApprovalDecision,
  AdapterConfig,
  AdapterId,
  AgentAdapter,
  AgentCapabilities,
  AgentStatus,
  HealthCheckResult,
  SessionConfig,
  TypedAgentEvent,
} from '@shared/types';
import { AdapterRegistry } from '../../adapters';
import AntigravityAdapter from '../../adapters/antigravity-adapter';
import { resolveAntigravityExecutable } from '../../adapters/antigravity-protocol';
import ClaudeCodeAdapter from '../../adapters/claude-code-adapter';
import LMStudioAdapter from '../../adapters/lmstudio-adapter';
import OllamaAdapter from '../../adapters/ollama-adapter';
import { ProviderManager } from '../../adapters/provider-manager';
import { MansionDatabase } from '../../persistence/database';
import { ApprovalManager } from '../../security/approval-manager';
import { PermissionManager } from '../../security/permission-manager';
import { SecretsManager, type SafeStorageLike } from '../../security/secrets-manager';
import { HandoffManager } from '../handoff-manager';
import { OrchestratorEngine } from '../orchestrator-engine';
import { OrganizationService } from '../organization-service';

class ScriptedTestAdapter implements AgentAdapter {
  readonly id: AdapterId;
  readonly name: string;
  healthy = true;
  status: AgentStatus = 'idle';
  private readonly _caps: AgentCapabilities;
  private readonly listeners = new Set<(ev: TypedAgentEvent) => void>();
  private readonly sessions = new Map<string, SessionConfig>();
  readonly calls: Array<{ sessionId: string; message: string }> = [];

  constructor(
    id: AdapterId,
    name: string,
    caps: Partial<AgentCapabilities>,
    private readonly handler: (ctx: {
      sessionId: string;
      message: string;
      callIndex: number;
    }) => Promise<string> | string
  ) {
    this.id = id;
    this.name = name;
    this._caps = {
      streaming: true,
      tools: true,
      approvals: false,
      fileOperations: true,
      webSearch: false,
      subagents: false,
      reasoning: true,
      sessionPersistence: false,
      cancellation: true,
      ...caps,
    };
  }

  get capabilities(): AgentCapabilities {
    return { ...this._caps };
  }

  async initialize(_config: AdapterConfig): Promise<void> {
    await Promise.resolve();
    this.status = 'idle';
  }

  async healthCheck(): Promise<HealthCheckResult> {
    await Promise.resolve();
    return {
      healthy: this.healthy,
      details: this.healthy ? `${this.name} OK` : `${this.name} offline`,
      capabilities: this.capabilities,
      checkedAt: Date.now(),
    };
  }

  async shutdown(): Promise<void> {
    await Promise.resolve();
    this.status = 'offline';
  }

  async createSession(config: SessionConfig): Promise<string> {
    await Promise.resolve();
    this.sessions.set(config.sessionId, config);
    return config.sessionId;
  }

  async sendMessage(sessionId: string, message: string): Promise<AsyncIterable<TypedAgentEvent>> {
    this.calls.push({ sessionId, message });
    const callIndex = this.calls.length;
    const text = await Promise.resolve(this.handler({ sessionId, message, callIndex }));
    const source = this.id;
    const emit = (ev: TypedAgentEvent): void => {
      for (const l of this.listeners) l(ev);
    };

    return {
      async *[Symbol.asyncIterator]() {
        const startEv: TypedAgentEvent = {
          type: 'status_change',
          payload: { status: 'working', previous: 'idle' },
          source,
          sessionId,
          timestamp: Date.now(),
        };
        emit(startEv);
        yield startEv;

        const msgEv: TypedAgentEvent = {
          type: 'message_complete',
          payload: {
            text,
            usage: { promptTokens: 40, completionTokens: 20, totalTokens: 60 },
          },
          source,
          sessionId,
          timestamp: Date.now(),
        };
        emit(msgEv);
        yield msgEv;

        const doneEv: TypedAgentEvent = {
          type: 'turn_complete',
          payload: { status: 'completed' },
          source,
          sessionId,
          timestamp: Date.now(),
        };
        emit(doneEv);
        yield doneEv;
      },
    };
  }

  async resolveApproval(_id: string, _d: AdapterApprovalDecision): Promise<void> {
    await Promise.resolve();
  }

  async cancelTurn(_sessionId: string): Promise<void> {
    await Promise.resolve();
  }

  onEvent(handler: (event: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }
}

function createFakeSafeStorage(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: plain => Buffer.from(`enc:${Buffer.from(plain, 'utf8').toString('base64')}`),
    decryptString: buf => {
      const raw = buf.toString('utf8');
      return Buffer.from(raw.slice(4), 'base64').toString('utf8');
    },
  };
}

function hasLiveAuthenticatedAgy(): boolean {
  try {
    resolveAntigravityExecutable();
    return true;
  } catch {
    return false;
  }
}

async function waitUntil(predicate: () => boolean, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Condition not met within ${timeoutMs}ms`);
    }
    await new Promise(r => setTimeout(r, 25));
  }
}

describe('Multi-Agent Platform, Roles & Production Line End-to-End', () => {
  let tempDir: string;
  let db: MansionDatabase;
  let registry: AdapterRegistry;
  let permissions: PermissionManager;
  let approvals: ApprovalManager;
  let orgService: OrganizationService;
  let handoffManager: HandoffManager;
  let orchestrator: OrchestratorEngine;

  beforeEach(() => {
    tempDir = mkdtempSync(join(process.cwd(), '.vitest-prodline-'));
    mkdirSync(join(tempDir, 'workspace'), { recursive: true });
    db = new MansionDatabase(join(tempDir, 'mansion.sqlite'));
    db.seedDefaultCharacters();
    registry = new AdapterRegistry();
    approvals = new ApprovalManager();
    permissions = new PermissionManager({ approvalManager: approvals });
    orgService = new OrganizationService({
      database: db,
      registry,
      permissionManager: permissions,
      allowedRoots: [tempDir],
    });
    handoffManager = new HandoffManager(db);
    orchestrator = new OrchestratorEngine({
      registry,
      database: db,
      permissionManager: permissions,
      approvalManager: approvals,
      organizationService: orgService,
      handoffManager,
      allowedRoots: [tempDir],
      projectRoot: tempDir,
      maxConcurrentExecutions: 4,
    });
  });

  afterEach(async () => {
    orchestrator.shutdown();
    await registry.shutdownAll().catch(() => undefined);
    db.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('reports honest capabilities for Ollama/LMStudio, fixes LMStudio /v1 normalization, and retains ProviderManager test error causes', async () => {
    const server: Server = createServer((req, res) => {
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'nvidia-nemotron-nano' }] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));

    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Failed to bind test HTTP port');
      const urlWithV1 = `http://127.0.0.1:${addr.port}/v1`;

      const lms = new LMStudioAdapter();
      const ollama = new OllamaAdapter();
      expect(lms.capabilities.tools).toBe(false);
      expect(lms.capabilities.reasoning).toBe(false);
      expect(ollama.capabilities.tools).toBe(false);
      expect(ollama.capabilities.reasoning).toBe(false);

      // Should strip trailing /v1 so /v1/models does NOT hit /v1/v1/models
      await lms.initialize({
        id: 'lmstudio',
        name: 'LM Studio',
        enabled: true,
        lmstudio: { baseURL: urlWithV1, defaultModel: 'nvidia-nemotron-nano' },
      });
      const health = await lms.healthCheck();
      expect(health.healthy).toBe(true);
      await lms.shutdown();

      // ProviderManager should retain real error details when testing unauthenticated Claude adapter
      const unauthClaude = new ClaudeCodeAdapter({
        cliRunner: async (_cmd, args) =>
          args[0] === '--version'
            ? { stdout: '2.1.340 (Claude Code)\n', stderr: '', exitCode: 0 }
            : { stdout: '{"loggedIn":false,"authMethod":"none"}\n', stderr: '', exitCode: 0 },
      });
      registry.registerFactory('claude', () => unauthClaude);

      const secrets = new SecretsManager({
        userDataPath: tempDir,
        safeStorage: createFakeSafeStorage(),
      });
      db.central.setNativeAgentAuthorized('claude', true);
      const provMgr = new ProviderManager(db, registry, secrets);
      const savedClaude = await provMgr.saveProvider({
        providerKind: 'claude',
        adapterId: 'claude',
        name: 'Claude Code Test',
        binaryPath: process.execPath,
        defaultModel: 'claude-sonnet-4-6',
        enabled: true,
      });

      const testRes = await provMgr.testProvider(savedClaude.id);
      expect(testRes.ok).toBe(false);
      expect(testRes.details).toMatch(/não autenticado|AUTH_ERROR/i);
      expect(testRes.diagnostics?.installed).toBe(true);
      expect(testRes.diagnostics?.authenticated).toBe(false);
      expect(testRes.diagnostics?.version).toContain('Claude Code');
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });

  it('supports cloning/version-aware deletion of Roles and enforces strict capability & skill matching', async () => {
    const basicLocal = new ScriptedTestAdapter(
      'ollama',
      'Local Chat Only',
      { tools: false, fileOperations: false, reasoning: false },
      () => 'Resposta simples'
    );
    const fullAgent = new ScriptedTestAdapter(
      'antigravity',
      'Antigravity Full',
      { tools: true, fileOperations: true, reasoning: true, webSearch: true },
      () => 'Código entregue com ferramentas'
    );
    registry.registerAdapter(basicLocal, { id: 'ollama', name: 'Ollama', enabled: true });
    registry.registerAdapter(fullAgent, { id: 'antigravity', name: 'Antigravity', enabled: true });
    permissions.registerProfile({
      id: 'ollama',
      name: 'Local Chat Only',
      permissions: { allowTools: ['orchestration:delegate'] },
      approvalRequired: [],
    });
    permissions.registerProfile({
      id: 'antigravity',
      name: 'Antigravity Full',
      permissions: {
        allowRead: [tempDir],
        allowWrite: [tempDir],
        allowTools: ['orchestration:delegate', 'read_file', 'write_file'],
      },
      approvalRequired: [],
    });
    await registry.healthCheckAll();

    const dept = orgService.saveDepartment({ name: 'P&D' });
    const devRole = orgService.saveRole({
      name: 'Engenheiro Fullstack',
      roleCategory: 'executor',
      departmentId: dept.id,
      requiredCapabilities: ['tools', 'fileOperations'],
      requiredSkills: ['typescript'],
      allowedTools: ['read_file', 'write_file'],
      systemInstructions: 'Escreva código TypeScript testado.',
    });
    const clonedRole = orgService.cloneRole(devRole.id);
    expect(clonedRole.name).toContain('Cópia');
    expect(clonedRole.requiredCapabilities).toEqual(['tools', 'fileOperations']);

    // Workflow v1 uses clonedRole; workflow v2 drops it -> deleting clonedRole must now succeed!
    const wf = orgService.saveWorkflow({
      name: 'Fluxo Teste Deleção Cargo',
      departmentId: dept.id,
      steps: [
        {
          key: 's1',
          name: 'Passo 1',
          orderIndex: 0,
          assigneeType: 'role',
          roleId: clonedRole.id,
          acceptanceCriteria: ['OK'],
        },
      ],
    });
    orgService.saveWorkflow({
      id: wf.id,
      name: 'Fluxo Teste Deleção Cargo',
      departmentId: dept.id,
      steps: [
        {
          key: 's1',
          name: 'Passo 1',
          orderIndex: 0,
          assigneeType: 'role',
          roleId: devRole.id,
          acceptanceCriteria: ['OK'],
        },
      ],
    });
    expect(orgService.deleteRole(clonedRole.id)).toBe(true);

    // Assign Ollama (no tools, missing typescript skill) to devRole -> MUST be blocked with reason
    const localProfile = orgService.saveAgentProfile({
      name: 'Local Bot',
      departmentId: dept.id,
      roleId: devRole.id,
      providerAdapterId: 'ollama',
      skills: ['chat'],
    });
    expect(localProfile.id).toBeTruthy();

    const stepBlocked = orgService.selectEligibleAgentForStep({
      step: {
        key: 'build',
        name: 'Build Code',
        description: 'Write TS',
        orderIndex: 0,
        stepType: 'execution',
        dependsOnStepKeys: [],
        routingCondition: 'always',
        assigneeType: 'role',
        roleId: devRole.id,
        instructions: '',
        entryCriteria: [],
        acceptanceCriteria: [],
        retryPolicy: {
          maxRetries: 0,
          maxRevisions: 1,
          timeoutMs: 30_000,
          onFailure: 'retry',
          escalateToSupervisor: true,
        },
      },
      departmentId: dept.id,
      activeProfileLoad: new Map(),
    });
    expect(stepBlocked.profile).toBeNull();
    expect(stepBlocked.reason).toMatch(/capacidade obrigatória "tools"|tools/i);

    // Add capable Antigravity agent with 'typescript' skill -> eligible!
    const agyProfile = orgService.saveAgentProfile({
      name: 'Engenheira Antigravity',
      departmentId: dept.id,
      roleId: devRole.id,
      providerAdapterId: 'antigravity',
      skills: ['TypeScript', 'vitest'],
      tools: ['read_file', 'write_file'],
    });

    const stepSelected = orgService.selectEligibleAgentForStep({
      step: {
        key: 'build',
        name: 'Build Code',
        description: 'Write TS',
        orderIndex: 0,
        stepType: 'execution',
        dependsOnStepKeys: [],
        routingCondition: 'always',
        assigneeType: 'role',
        roleId: devRole.id,
        instructions: '',
        entryCriteria: [],
        acceptanceCriteria: [],
        retryPolicy: {
          maxRetries: 0,
          maxRevisions: 1,
          timeoutMs: 30_000,
          onFailure: 'retry',
          escalateToSupervisor: true,
        },
      },
      departmentId: dept.id,
      activeProfileLoad: new Map(),
    });
    expect(stepSelected.profile?.id).toBe(agyProfile.id);

    // Wait: devRole has an active agent assigned -> deleteRole MUST still block
    expect(() => orgService.deleteRole(devRole.id)).toThrow(/referências|histórico/i);
  });

  it('runs parallel fan-out/fan-in pipeline with multi-hop BFS revision reset and objective handoffs', async () => {
    let researchACalls = 0;
    let reviewCalls = 0;

    const agyResearch = new ScriptedTestAdapter(
      'antigravity',
      'Antigravity',
      { webSearch: true },
      () => {
        researchACalls++;
        return researchACalls === 1
          ? 'PESQUISA_A_V1: rascunho inicial sem benchmarks.'
          : 'PESQUISA_A_V2: benchmarks reais confirmados [V2_OK].';
      }
    );
    const mockResearch = new ScriptedTestAdapter(
      'mock',
      'Mock',
      {},
      () => 'PESQUISA_B: arquitetura validada.'
    );
    const claudeDev = new ScriptedTestAdapter(
      'claude',
      'Claude Code',
      {},
      () => 'CODIGO_CONSOLIDADO_FINAL'
    );
    const hermesQa = new ScriptedTestAdapter('hermes', 'Hermes', {}, () => {
      reviewCalls++;
      if (reviewCalls === 1) {
        return JSON.stringify({
          decision: 'revision_requested',
          summary: 'Pesquisa A faltando benchmarks.',
          issues: [
            {
              severity: 'high',
              description: 'Faltam benchmarks verificáveis.',
              requiredChange: 'Incluir benchmarks na Pesquisa A.',
            },
          ],
          nextAssignee: 'research_a',
        });
      }
      return JSON.stringify({
        decision: 'approved',
        summary: 'Pipeline completo aprovado com benchmarks V2.',
        issues: [],
      });
    });

    for (const adp of [agyResearch, mockResearch, claudeDev, hermesQa]) {
      registry.registerAdapter(adp, { id: adp.id, name: adp.name, enabled: true });
      permissions.registerProfile({
        id: adp.id,
        name: adp.name,
        permissions: {
          allowRead: [tempDir],
          allowWrite: [tempDir],
          allowTools: ['orchestration:delegate', 'read_file', 'write_file'],
        },
        approvalRequired: [],
      });
    }
    await registry.healthCheckAll();

    const dept = orgService.saveDepartment({
      name: 'Produto',
      settings: { requireSupervisorApproval: false },
    });
    const rRes = orgService.saveRole({
      name: 'Pesquisador',
      roleCategory: 'executor',
      departmentId: dept.id,
    });
    const rDev = orgService.saveRole({
      name: 'Desenvolvedor',
      roleCategory: 'executor',
      departmentId: dept.id,
    });
    const rQa = orgService.saveRole({
      name: 'Revisor QA',
      roleCategory: 'reviewer',
      departmentId: dept.id,
      canReviewDeliverables: true,
    });

    const pResA = orgService.saveAgentProfile({
      name: 'Pesq A',
      departmentId: dept.id,
      roleId: rRes.id,
      providerAdapterId: 'antigravity',
    });
    const pResB = orgService.saveAgentProfile({
      name: 'Pesq B',
      departmentId: dept.id,
      roleId: rRes.id,
      providerAdapterId: 'mock',
    });
    const pDev = orgService.saveAgentProfile({
      name: 'Dev Claude',
      departmentId: dept.id,
      roleId: rDev.id,
      providerAdapterId: 'claude',
    });
    const pQa = orgService.saveAgentProfile({
      name: 'QA Hermes',
      departmentId: dept.id,
      roleId: rQa.id,
      providerAdapterId: 'hermes',
    });

    const wf = orgService.saveWorkflow({
      name: 'Fan-out Fan-in com Revisão Multi-hop',
      departmentId: dept.id,
      steps: [
        {
          key: 'research_a',
          name: 'Pesquisa A',
          orderIndex: 0,
          assigneeType: 'agent_profile',
          assigneeProfileId: pResA.id,
        },
        {
          key: 'research_b',
          name: 'Pesquisa B',
          orderIndex: 1,
          assigneeType: 'agent_profile',
          assigneeProfileId: pResB.id,
        },
        {
          key: 'implement',
          name: 'Implementação',
          orderIndex: 2,
          dependsOnStepKeys: ['research_a', 'research_b'],
          assigneeType: 'agent_profile',
          assigneeProfileId: pDev.id,
        },
        {
          key: 'qa_review',
          name: 'Revisão Final',
          orderIndex: 3,
          stepType: 'review',
          dependsOnStepKeys: ['implement'],
          assigneeType: 'agent_profile',
          assigneeProfileId: pQa.id,
        },
      ],
    });

    const project = orgService.saveProject({
      name: 'Plataforma Multiagente',
      objective: 'Pesquisar, implementar e revisar solução completa.',
      departmentId: dept.id,
      workflowId: wf.id,
      workspaceRoot: tempDir,
      memberProfileIds: [pResA.id, pResB.id, pDev.id, pQa.id],
    });

    const started = orchestrator.startProjectWorkflow({ projectId: project.id, autoExecute: true });
    await waitUntil(() => db.org.getProject(project.id)?.status === 'completed', 10_000);

    // Multi-hop reset ran: Research A ran twice (v1 -> superseded, v2 -> approved), Dev ran twice (reset after 2-hop revision!), QA ran twice
    expect(researchACalls).toBe(2);
    expect(claudeDev.calls.length).toBe(2);
    expect(reviewCalls).toBe(2);

    // Second Developer call must receive fan-in context with V2 benchmarks (not stale V1 draft) + Research B
    const secondDevPrompt = claudeDev.calls[1]!.message;
    expect(secondDevPrompt).toContain('V2_OK');
    expect(secondDevPrompt).not.toContain('PESQUISA_A_V1');
    expect(secondDevPrompt).toContain('PESQUISA_B: arquitetura validada.');

    // Check deliverable versions status lifecycle (v1 superseded, v2 submitted/approved)
    const resATask = started.tasks.find(t => t.stepKey === 'research_a')!;
    const resADelivs = db.org.listDeliverableVersions({ taskId: resATask.id });
    expect(resADelivs).toHaveLength(2);
    expect(resADelivs.find(d => d.version === 1)?.status).toBe('superseded');
    expect(resADelivs.find(d => d.version === 2)?.status).toBe('approved');

    // All handoffs to Dev should be marked 'accepted' once executed
    const devTask = started.tasks.find(t => t.stepKey === 'implement')!;
    const devHandoffs = db.org.listHandoffs({ toTaskId: devTask.id });
    expect(devHandoffs.some(h => h.status === 'accepted')).toBe(true);
  });

  it('survives crashes cleanly: preserves waiting_approval, repairs dangling VN streaming messages, and resumes downstream tasks', async () => {
    const mockWorker = new ScriptedTestAdapter('mock', 'Worker', {}, () => 'RECOVERED_STEP_OUTPUT');
    registry.registerAdapter(mockWorker, { id: 'mock', name: 'Worker', enabled: true });
    permissions.registerProfile({
      id: 'mock',
      name: 'Worker',
      permissions: {
        allowRead: [tempDir],
        allowWrite: [tempDir],
        allowTools: ['orchestration:delegate'],
      },
      approvalRequired: [],
    });
    await registry.healthCheckAll();

    // 1. Create a waiting_approval task, a running crashed workflow chain, and a dangling VN streaming bubble
    const awaitingTask = db.createTask({
      title: 'Aprovação Pendente Master',
      status: 'waiting_approval',
      reviewStatus: 'pending_review',
    });

    const step1 = db.createTask({
      title: 'Step 1 Interrupted',
      status: 'running',
      assignee: 'mock',
      workflowRunId: 'run-crash-1',
    });
    const step2 = db.createTask({
      title: 'Step 2 Downstream',
      status: 'pending',
      assignee: 'mock',
      workflowRunId: 'run-crash-1',
      dependencies: [step1.id],
    });

    const ses = db.createSessionRecord({
      id: 'vn-crash-sess',
      characterId: 'hermes',
      agentId: 'hermes',
      modelId: 'nemotron',
      title: 'Conversa VN',
    });
    db.appendConversationMessage({
      id: 'msg-dangling-stream',
      characterId: 'hermes',
      sessionId: ses.id,
      role: 'assistant',
      content: 'Texto parcial antes da queda...',
      status: 'streaming',
      timestamp: Date.now(),
    });

    // Simulate backend restart reconciliation + queue processing
    const recovered = orchestrator.recoverAndResumePending(true);
    expect(recovered).toBe(1);

    // waiting_approval MUST remain untouched!
    expect(db.getTask(awaitingTask.id)?.status).toBe('waiting_approval');
    expect(db.getTask(awaitingTask.id)?.reviewStatus).toBe('pending_review');

    // running task became failed with recoveredFromCrash, while pending downstream step STAYED pending (not cascade-failed!)
    expect(db.getTask(step1.id)?.status).toBe('failed');
    expect(db.getTask(step1.id)?.metadata.recoveredFromCrash).toBe(true);
    expect(db.getTask(step2.id)?.status).toBe('pending');

    // VN streaming message was cleanly repaired to 'interrupted'
    const history = db.getConversationHistory('hermes', 10, ses.id);
    expect(history[0]?.status).toBe('interrupted');

    // Resuming interrupted workflow finishes both step1 and step2!
    orchestrator.resumeInterruptedWorkflow('run-crash-1');
    await waitUntil(() => db.getTask(step2.id)?.status === 'completed', 8000);
    expect(db.getTask(step1.id)?.status).toBe('completed');
    expect(db.getTask(step2.id)?.status).toBe('completed');
  });

  // Spends the account's quota and leaves a conversation in its history: only on request.
  it.runIf(
    process.env.AI_MANSION_LIVE_NATIVE?.includes('antigravity') && hasLiveAuthenticatedAgy()
  )(
    'executes a real live Antigravity -> Handoff -> Reviewer multi-agent workflow',
    async () => {
      const realAgy = new AntigravityAdapter();
      await registry.initialize([
        {
          id: 'antigravity',
          name: 'Google Antigravity CLI',
          enabled: true,
          providerKind: 'antigravity',
          antigravity: { cwd: tempDir, mode: 'ask', thoughtLevel: 'low', requestTimeoutMs: 60_000 },
        },
      ]);

      const scriptQa = new ScriptedTestAdapter('hermes', 'Hermes Revisor', {}, ({ message }) => {
        if (!message.includes('ANTIGRAVITY_STAGE_DONE')) {
          return JSON.stringify({
            decision: 'revision_requested',
            summary: 'Falta o token obrigatório.',
            issues: [
              { severity: 'high', description: 'Token ausente', requiredChange: 'Incluir token' },
            ],
          });
        }
        return JSON.stringify({
          decision: 'approved',
          summary: 'Entrega real do Antigravity verificada com sucesso.',
          issues: [],
        });
      });

      registry.registerAdapter(scriptQa, { id: 'hermes', name: 'Hermes Revisor', enabled: true });
      await scriptQa.initialize({ id: 'hermes', name: 'Hermes Revisor', enabled: true });
      await registry.healthCheckAll();

      // Suppress unused warning while asserting real registry instance type/wiring
      expect(realAgy.capabilities.tools).toBe(true);

      permissions.registerProfile({
        id: 'antigravity',
        name: 'Antigravity',
        permissions: {
          allowRead: [tempDir],
          allowWrite: [tempDir],
          allowTools: ['orchestration:delegate', 'read_file'],
        },
        approvalRequired: [],
      });
      permissions.registerProfile({
        id: 'hermes',
        name: 'Hermes Revisor',
        permissions: { allowRead: [tempDir], allowTools: ['orchestration:delegate'] },
        approvalRequired: [],
      });

      const dept = orgService.saveDepartment({ name: 'Pesquisa Live' });
      const resRole = orgService.saveRole({
        name: 'Pesquisador Antigravity',
        roleCategory: 'executor',
        requiredCapabilities: ['streaming', 'tools', 'cancellation'],
        departmentId: dept.id,
      });
      const qaRole = orgService.saveRole({
        name: 'Revisor QA',
        roleCategory: 'reviewer',
        departmentId: dept.id,
        canReviewDeliverables: true,
      });

      const pAgy = orgService.saveAgentProfile({
        name: 'Antigravity Worker',
        departmentId: dept.id,
        roleId: resRole.id,
        providerAdapterId: 'antigravity',
      });
      const pQa = orgService.saveAgentProfile({
        name: 'Hermes QA',
        departmentId: dept.id,
        roleId: qaRole.id,
        providerAdapterId: 'hermes',
      });

      const wf = orgService.saveWorkflow({
        name: 'Pipeline Live Antigravity -> QA',
        departmentId: dept.id,
        steps: [
          {
            key: 'live_step',
            name: 'Execução Live Antigravity',
            orderIndex: 0,
            assigneeType: 'role',
            roleId: resRole.id,
            instructions:
              'Não utilize ferramentas e não leia arquivos. Responda imediatamente apenas com o texto exato: ANTIGRAVITY_STAGE_DONE',
            acceptanceCriteria: ['Conter ANTIGRAVITY_STAGE_DONE'],
          },
          {
            key: 'qa_step',
            name: 'Revisão',
            orderIndex: 1,
            stepType: 'review',
            dependsOnStepKeys: ['live_step'],
            assigneeType: 'agent_profile',
            assigneeProfileId: pQa.id,
          },
        ],
      });

      const proj = orgService.saveProject({
        name: 'Validação Multiagente Real',
        objective: 'Validar execução real do Antigravity com handoff para QA.',
        departmentId: dept.id,
        workflowId: wf.id,
        memberProfileIds: [pAgy.id, pQa.id],
      });

      const approvalTimer = setInterval(() => {
        for (const pending of approvals.getPending()) {
          approvals.resolve(pending.id, 'approve', 'Auto-approved live test');
        }
      }, 150);

      try {
        const run = orchestrator.startProjectWorkflow({ projectId: proj.id, autoExecute: true });
        await waitUntil(() => {
          const st = db.org.getProject(proj.id)?.status;
          return st === 'completed' || st === 'failed';
        }, 65_000);

        const step1Task = run.tasks.find(t => t.stepKey === 'live_step')!;
        expect(db.org.getProject(proj.id)?.status).toBe('completed');

        const step1Delivs = db.org.listDeliverableVersions({ taskId: step1Task.id });
        expect(step1Delivs.length).toBeGreaterThanOrEqual(1);
        expect(step1Delivs[0]!.output).toContain('ANTIGRAVITY_STAGE_DONE');

        const handoffs = db.org.listHandoffs({ workflowRunId: run.workflowRunId });
        expect(
          handoffs.some(h => h.status === 'accepted' && h.output.includes('ANTIGRAVITY_STAGE_DONE'))
        ).toBe(true);
      } finally {
        clearInterval(approvalTimer);
      }
    },
    75_000
  );
});
