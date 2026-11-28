import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  AgentAdapter,
  AgentCapabilities,
  HealthCheckResult,
  MessageOptions,
  SessionConfig,
  Task,
  TypedAgentEvent,
} from '@shared/types';
import { AdapterRegistry } from '../../adapters';
import { StructuredLogger } from '../../observability/structured-logger';
import { MansionDatabase } from '../../persistence/database';
import { ApprovalManager } from '../../security/approval-manager';
import { PermissionManager } from '../../security/permission-manager';
import { verifyDeliverables } from '../deliverable-verifier';
import { OrchestratorEngine } from '../orchestrator-engine';
import { createSanitizedValidationEnv, runPostDeliveryValidations } from '../validation-runner';

class ConfigurableTestAdapter implements AgentAdapter {
  readonly capabilities: AgentCapabilities = {
    streaming: true,
    tools: true,
    approvals: true,
    fileOperations: true,
    webSearch: false,
    subagents: true,
    reasoning: false,
    sessionPersistence: true,
    cancellation: true,
  };

  readonly cancelledSessions: string[] = [];

  constructor(
    readonly id: string,
    readonly name: string,
    private readonly healthyState: boolean,
    private readonly behavior: (
      prompt: string,
      sessionId: string
    ) => AsyncGenerator<TypedAgentEvent>
  ) {}

  async initialize(): Promise<void> {}
  async healthCheck(): Promise<HealthCheckResult> {
    return {
      healthy: this.healthyState,
      details: this.healthyState ? 'Healthy' : 'Gateway offline',
      checkedAt: Date.now(),
    };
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
    return this.behavior(message, sessionId);
  }
  async resolveApproval(): Promise<void> {}
  async cancelTurn(sessionId: string): Promise<void> {
    this.cancelledSessions.push(sessionId);
  }
  onEvent(): () => void {
    return () => undefined;
  }
}

function makeTask(overrides: Partial<Task> = {}): Task {
  const now = Date.now();
  return {
    id: 'task-qa-1',
    title: 'QA Task',
    description: 'Verify outputs',
    priority: 'normal',
    status: 'running',
    assignee: 'codex',
    creator: 'hermes',
    createdAt: now,
    updatedAt: now,
    dependencies: [],
    subtasks: [],
    acceptanceCriteria: ['Entregáveis e testes aprovados'],
    metadata: {},
    ...overrides,
  };
}

describe('Bloco H QA (F09-QA-003, F09-QA-004) & Resilience', () => {
  let tempRoot: string;
  let workDir: string;
  let outsideDir: string;
  let db: MansionDatabase;
  let logger: StructuredLogger;

  beforeEach(() => {
    tempRoot = mkdtempSync(join(process.cwd(), '.tmp-vitest-qa-'));
    workDir = join(tempRoot, 'work');
    outsideDir = join(tempRoot, 'outside');
    mkdirSync(workDir, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
    db = new MansionDatabase(':memory:');
    logger = new StructuredLogger({ component: 'test-qa', minLevel: 'WARN' });
  });

  afterEach(() => {
    db.close();
    rmSync(tempRoot, { recursive: true, force: true });
  });

  describe('F09-QA-003: Deliverable verification on real disk', () => {
    it('verifies valid files with SHA-256 and directory deliverables', async () => {
      const codeFile = join(workDir, 'calc.js');
      const subDir = join(workDir, 'docs');
      mkdirSync(subDir, { recursive: true });
      writeFileSync(codeFile, 'exports.add = (a, b) => a + b;\n', 'utf-8');
      writeFileSync(join(subDir, 'README.md'), '# Calc\nOk\n', 'utf-8');

      const task = makeTask({
        metadata: {
          expectedDeliverables: [
            { path: 'calc.js', kind: 'file', expectedExtensions: ['.js'], required: true },
            { path: 'docs', kind: 'directory', required: true },
          ],
        },
      });

      const approvalManager = new ApprovalManager({ logger });
      const permManager = new PermissionManager({
        approvalManager,
        logger,
        defaultProfiles: [
          {
            id: 'codex',
            name: 'Codex',
            permissions: { allowRead: [workDir], allowTools: ['orchestration:delegate'] },
            approvalRequired: ['file_write', 'command_exec', 'delete'],
          },
        ],
      });

      const summary = await verifyDeliverables({
        task,
        agentId: 'codex',
        outputText: 'Concluído.',
        allowedRoots: [workDir],
        permissionManager: permManager,
        database: db,
        logger,
      });

      expect(summary.status).toBe('valid');
      expect(summary.validCount).toBe(2);
      expect(summary.failedCount).toBe(0);
      expect(summary.items[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(summary.items[0]?.readable).toBe(true);
    });

    it('rejects missing, empty, wrong-extension, temporary, NUL, and PermissionManager-denied files', async () => {
      writeFileSync(join(workDir, 'empty.ts'), '   \n  ', 'utf-8');
      writeFileSync(join(workDir, 'draft.tmp'), 'partial data', 'utf-8');
      writeFileSync(join(workDir, 'notes.txt'), 'wrong ext', 'utf-8');

      const deniedPm = new PermissionManager({
        approvalManager: new ApprovalManager({ logger }),
        logger,
      });

      const task = makeTask({
        metadata: {
          expectedDeliverables: [
            { path: 'missing.ts', required: true },
            { path: 'empty.ts', required: true },
            { path: 'draft.tmp', required: true },
            { path: 'notes.txt', expectedExtensions: ['.md'], required: true },
            { path: 'bad\0path.ts', required: true },
          ],
        },
      });

      const summary = await verifyDeliverables({
        task,
        agentId: 'codex',
        outputText: 'ok',
        allowedRoots: [workDir],
        database: db,
        logger,
      });

      expect(summary.status).not.toBe('valid');
      expect(summary.items.find(i => i.requestedPath === 'missing.ts')?.status).toBe('missing');
      expect(summary.items.find(i => i.requestedPath === 'empty.ts')?.status).toBe(
        'empty_or_invalid'
      );
      const tmpItem = summary.items.find(i => i.requestedPath === 'draft.tmp');
      expect(tmpItem?.status).toBe('empty_or_invalid');
      expect(tmpItem?.isTemporary).toBe(true);
      expect(summary.items.find(i => i.requestedPath === 'notes.txt')?.status).toBe(
        'empty_or_invalid'
      );
      expect(summary.items.find(i => i.requestedPath === 'bad\0path.ts')?.status).toBe(
        'invalid_path'
      );

      const validFile = join(workDir, 'ok.txt');
      writeFileSync(validFile, 'allowed', 'utf-8');
      const blockedSummary = await verifyDeliverables({
        task: makeTask({ metadata: { expectedDeliverables: ['ok.txt'] } }),
        agentId: 'codex',
        outputText: 'ok',
        allowedRoots: [workDir],
        permissionManager: deniedPm,
      });
      expect(blockedSummary.status).toBe('access_denied');
    });

    it('blocks path traversal, protected OS paths, and symlink/junction escapes outside allowedRoots', async () => {
      writeFileSync(join(outsideDir, 'secret.txt'), 'do not read', 'utf-8');
      const junctionPath = join(workDir, 'escape-link');
      let junctionCreated = false;
      try {
        if (process.platform === 'win32') {
          execFileSync('cmd.exe', ['/c', 'mklink', '/J', junctionPath, outsideDir], {
            stdio: 'ignore',
          });
          junctionCreated = true;
        }
      } catch {
        junctionCreated = false;
      }

      const expectedList = [
        { path: '../outside.txt', required: true },
        { path: join(outsideDir, 'secret.txt'), required: true },
        ...(junctionCreated ? [{ path: join('escape-link', 'secret.txt'), required: true }] : []),
      ];

      const summary = await verifyDeliverables({
        task: makeTask({ metadata: { expectedDeliverables: expectedList } }),
        agentId: 'codex',
        outputText: 'done',
        allowedRoots: [workDir],
      });

      expect(summary.status).toBe('access_denied');
      expect(summary.items.every(i => i.status === 'access_denied')).toBe(true);
    });
  });

  describe('F09-QA-004: Safe post-delivery validation execution', () => {
    it('strips secret environment variables from child processes', () => {
      const env = createSanitizedValidationEnv({
        PATH: 'C:\\Windows\\System32',
        OPENAI_API_KEY: 'sk-secret',
        HERMES_API_KEY: 'hermes-secret',
        DB_PASSWORD: 'pw',
        NODE_ENV: 'test',
      });
      expect(env.PATH).toBe('C:\\Windows\\System32');
      expect(env.NODE_ENV).toBe('test');
      expect(env.OPENAI_API_KEY).toBeUndefined();
      expect(env.HERMES_API_KEY).toBeUndefined();
      expect(env.DB_PASSWORD).toBeUndefined();
    });

    it('runs allowlisted node_check, doc_check, config_check and blocks arbitrary commands', async () => {
      const jsOk = join(workDir, 'app.js');
      const docOk = join(workDir, 'GUIDE.md');
      const cfgOk = join(workDir, 'meta.json');
      writeFileSync(jsOk, 'const x = 1 + 2;\nconsole.log(x);\n', 'utf-8');
      writeFileSync(docOk, '# Guia\n\nVeja [código](./app.js).\n', 'utf-8');
      writeFileSync(cfgOk, JSON.stringify({ name: 'demo', ok: true }), 'utf-8');

      const approvalManager = new ApprovalManager({ logger });
      const pm = new PermissionManager({
        approvalManager,
        logger,
        defaultProfiles: [
          {
            id: 'codex',
            name: 'Codex',
            permissions: {
              allowRead: [workDir],
              allowCommands: ['node_check', 'doc_check', 'config_check'],
            },
            approvalRequired: ['file_write', 'delete'],
          },
        ],
      });

      const task = makeTask({
        metadata: {
          expectedDeliverables: ['app.js', 'GUIDE.md', 'meta.json'],
          validationCommands: ['node_check', 'doc_check', 'config_check'],
        },
      });

      const deliv = await verifyDeliverables({
        task,
        agentId: 'codex',
        outputText: 'ok',
        allowedRoots: [workDir],
        permissionManager: pm,
      });
      expect(deliv.status).toBe('valid');

      const suite = await runPostDeliveryValidations({
        task,
        agentId: 'codex',
        deliverableSummary: deliv,
        allowedRoots: [workDir],
        permissionManager: pm,
        approvalManager,
        database: db,
        logger,
      });

      expect(suite.status).toBe('passed');
      expect(suite.passedCount).toBe(3);
      expect(db.listValidationRuns(task.id)).toHaveLength(3);

      // Arbitrary shell injection blocked
      const injSuite = await runPostDeliveryValidations({
        task: makeTask({
          id: 'task-inj',
          metadata: { validationCommands: ['cmd.exe /c whoami'] },
        }),
        agentId: 'codex',
        allowedRoots: [workDir],
        database: db,
      });
      expect(injSuite.status).toBe('failed');
      expect(injSuite.runs[0]?.status).toBe('denied');
    });

    it('keeps inconclusive checks as inconclusive and enforces PermissionManager/ApprovalManager', async () => {
      // Missing pom.xml for maven_test -> must stay inconclusive, NOT pass
      const incSuite = await runPostDeliveryValidations({
        task: makeTask({
          id: 'task-inc',
          metadata: { validationCommands: ['maven_test'], requireValidation: true },
        }),
        agentId: 'codex',
        allowedRoots: [workDir],
        database: db,
      });
      expect(incSuite.status).toBe('inconclusive');
      expect(incSuite.runs[0]?.status).toBe('inconclusive');

      // Approval rejection blocks command execution
      const jsFile = join(workDir, 'sample.js');
      writeFileSync(jsFile, 'const a = 1;\n', 'utf-8');
      const approvalManager = new ApprovalManager({
        logger,
        onRequest: req => {
          setTimeout(() => approvalManager.resolve(req.id, 'reject', 'Negado no teste'), 5);
        },
      });
      const restrictedPm = new PermissionManager({
        approvalManager,
        logger,
        defaultProfiles: [
          {
            id: 'codex',
            name: 'Codex',
            permissions: { allowRead: [workDir] },
            approvalRequired: ['command_exec'],
          },
        ],
      });

      const taskApproval = makeTask({
        id: 'task-app-deny',
        metadata: {
          expectedDeliverables: ['sample.js'],
          validationCommands: ['node_check'],
        },
      });
      const deliv = await verifyDeliverables({
        task: taskApproval,
        agentId: 'codex',
        outputText: 'ok',
        allowedRoots: [workDir],
        permissionManager: restrictedPm,
      });
      const deniedSuite = await runPostDeliveryValidations({
        task: taskApproval,
        agentId: 'codex',
        deliverableSummary: deliv,
        allowedRoots: [workDir],
        permissionManager: restrictedPm,
        approvalManager,
        database: db,
      });
      expect(deniedSuite.status).toBe('failed');
      expect(deniedSuite.runs[0]?.status).toBe('denied');
    });
  });

  describe('OrchestratorEngine QA integration & Resilience', () => {
    it('blocks completion when expected deliverables are missing or post-delivery tests fail, and preserves inconclusive waiting_approval', async () => {
      const registry = new AdapterRegistry({ logger });
      await registry.initialize([
        {
          id: 'mock',
          name: 'Mock',
          enabled: true,
          mock: { latencyMs: 2 },
        },
      ]);
      await registry.healthCheckAll();

      const approvalManager = new ApprovalManager({ logger });
      const pm = new PermissionManager({
        approvalManager,
        logger,
        defaultProfiles: [
          {
            id: 'mock',
            name: 'Mock',
            permissions: {
              allowTools: ['orchestration:delegate'],
              allowRead: [workDir],
              allowCommands: ['node_check', 'doc_check'],
            },
            approvalRequired: ['file_write', 'delete'],
          },
        ],
      });

      const engine = new OrchestratorEngine({
        registry,
        database: db,
        permissionManager: pm,
        approvalManager,
        allowedRoots: [workDir],
        maxRevisions: 0,
        logger,
      });

      // 1. Missing required deliverable -> task fails cleanly (never completed)
      const missingTask = engine.createOrchestratedTask({
        title: 'Must produce missing file',
        assignee: 'mock',
        metadata: { expectedDeliverables: [{ path: 'never-created.js', required: true }] },
      });
      const missingDone = await engine.executeTask(missingTask.id);
      expect(missingDone?.status).toBe('failed');
      expect(missingDone?.result?.deliverableVerification?.status).toBe('missing');
      expect(missingDone?.result?.success).toBe(false);

      // 2. Broken JS syntax fails node_check -> task fails cleanly
      writeFileSync(join(workDir, 'broken.js'), 'const x = (;\n', 'utf-8');
      const brokenTestTask = engine.createOrchestratedTask({
        title: 'Broken JS fails node_check',
        assignee: 'mock',
        metadata: {
          expectedDeliverables: ['broken.js'],
          validationCommands: ['node_check'],
        },
      });
      const brokenDone = await engine.executeTask(brokenTestTask.id);
      expect(brokenDone?.status).toBe('failed');
      expect(brokenDone?.result?.validationStatus).toBe('failed');
      expect(db.listValidationRuns(brokenTestTask.id)[0]?.status).toBe('failed');

      // 3. Inconclusive validation stops at waiting_approval (not completed)
      const inconclusiveTask = engine.createOrchestratedTask({
        title: 'Inconclusive maven check',
        assignee: 'mock',
        metadata: {
          validationCommands: ['maven_test'],
          requireValidation: true,
        },
      });
      const incDone = await engine.executeTask(inconclusiveTask.id);
      expect(incDone?.status).toBe('waiting_approval');
      expect(incDone?.result?.qaDecision).toBe('inconclusive');
      expect(incDone?.result?.success).toBe(false);

      await registry.shutdownAll();
    });

    it('handles offline Hermes fallback, worker disconnect mid-turn, downstream dependency blocking, and crash recovery flag', async () => {
      const registry = new AdapterRegistry({ logger });
      const offlineHermes = new ConfigurableTestAdapter(
        'hermes',
        'Hermes Offline',
        false,
        async function* () {
          yield {
            type: 'error',
            payload: { message: 'Offline', code: 'CONN_ERR', recoverable: true },
            source: 'hermes',
            timestamp: Date.now(),
          };
        }
      );
      const crashingWorker = new ConfigurableTestAdapter(
        'codex',
        'Codex Crash',
        true,
        async function* () {
          yield {
            type: 'message_delta',
            payload: { text: 'partial ', alreadyStreamed: false },
            source: 'codex',
            timestamp: Date.now(),
          };
          yield {
            type: 'error',
            payload: { message: 'Worker disconnected unexpectedly', recoverable: false },
            source: 'codex',
            timestamp: Date.now(),
          };
          yield {
            type: 'turn_complete',
            payload: { status: 'failed' },
            source: 'codex',
            timestamp: Date.now(),
          };
        }
      );

      registry.registerAdapter(offlineHermes, { id: 'hermes', name: 'Hermes', enabled: true });
      registry.registerAdapter(crashingWorker, { id: 'codex', name: 'Codex', enabled: true });
      await registry.healthCheckAll();

      const engine = new OrchestratorEngine({
        registry,
        database: db,
        maxRevisions: 0,
        logger,
      });

      const sub = await engine.submitGoal({
        title: 'Goal while Hermes offline',
        description: 'Run on codex worker',
        priority: 'high',
        autoExecute: false,
      });
      expect(sub.plannerSource).toBe('capability_fallback');
      const rootTask = sub.tasks[0]!;

      const downstream = engine.createOrchestratedTask({
        title: 'Downstream dependent',
        assignee: 'codex',
        dependencies: [rootTask.id],
      });

      const failedRoot = await engine.executeTask(rootTask.id);
      expect(failedRoot?.status).toBe('failed');

      await engine.processQueue();
      const updatedDownstream = db.getTask(downstream.id);
      expect(updatedDownstream?.status).toBe('failed');
      expect(Array.isArray(updatedDownstream?.metadata.blockedByDependency)).toBe(true);

      // Crash recovery sets recoveredFromCrash flag cleanly
      const interrupted = db.createTask({ title: 'Interrupted run', status: 'running' });
      const rec = engine.recoverOnStartup();
      expect(rec).toBe(1);
      const recoveredTask = db.getTask(interrupted.id);
      expect(recoveredTask?.status).toBe('failed');
      expect(recoveredTask?.metadata.recoveredFromCrash).toBe(true);

      await registry.shutdownAll();
    });
  });
});
