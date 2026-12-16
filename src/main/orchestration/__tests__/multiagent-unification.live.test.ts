/**
 * Block F (ADR-012) live check: a real two-agent production line.
 *
 * Two operational agents on two different accounts / runtimes / models:
 *  - "Redatora" on an LM Studio account (native LM Studio adapter);
 *  - "Revisora" on an OpenAI-protocol account (cloud adapter pointed at the same loopback server).
 * The workflow hands the writer's deliverable to the reviewer, who must return a structured
 * review decision. Everything is persisted (tasks, executions, deliverables, handoffs, review).
 *
 * Runs only with AI_MANSION_LIVE_LMSTUDIO=1 and LM Studio serving on 127.0.0.1:1234.
 */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { sleep } from '@shared/utils';
import { AdapterRegistry } from '../../adapters';
import { ProviderManager } from '../../adapters/provider-manager';
import { MansionDatabase } from '../../persistence/database';
import { ApprovalManager } from '../../security/approval-manager';
import { PermissionManager } from '../../security/permission-manager';
import { SecretsManager, type SafeStorageLike } from '../../security/secrets-manager';
import { HandoffManager } from '../handoff-manager';
import { OrchestratorEngine } from '../orchestrator-engine';
import { OrganizationService } from '../organization-service';

const LIVE = process.env.AI_MANSION_LIVE_LMSTUDIO === '1';
const LMSTUDIO_URL = process.env.AI_MANSION_LMSTUDIO_URL ?? 'http://127.0.0.1:1234/v1';
const WRITER_MODEL = process.env.AI_MANSION_LIVE_MODEL_B ?? 'google/gemma-4-e4b';
const REVIEWER_MODEL = process.env.AI_MANSION_LIVE_MODEL_A ?? 'nvidia/nemotron-3-nano-4b';

function fakeSafeStorage(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: plain => Buffer.from(`enc:${Buffer.from(plain, 'utf8').toString('base64')}`),
    decryptString: buf => Buffer.from(buf.toString('utf8').slice(4), 'base64').toString('utf8'),
  };
}

describe.skipIf(!LIVE)('ADR-012 live: two different agents in one orchestrated flow', () => {
  const dirs: string[] = [];
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    for (const fn of cleanups.splice(0).reverse()) await fn();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('writer (LM Studio) hands off to reviewer (OpenAI protocol) and the review is persisted', async () => {
    const dir = mkdtempSync(join(process.cwd(), '.vitest-unification-flow-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'workspace'), { recursive: true });
    const db = new MansionDatabase(join(dir, 'mansion.sqlite'));
    db.seedDefaultCharacters();
    const registry = new AdapterRegistry();
    const approvals = new ApprovalManager();
    const permissions = new PermissionManager({ approvalManager: approvals });
    const secrets = new SecretsManager({ userDataPath: dir, safeStorage: fakeSafeStorage() });
    for (const native of ['claude', 'codex', 'antigravity']) {
      db.central.setNativeAgentAuthorized(native, true);
    }
    const providers = new ProviderManager(db, registry, secrets);
    const org = new OrganizationService({
      database: db,
      registry,
      permissionManager: permissions,
      allowedRoots: [dir],
    });
    const orchestrator = new OrchestratorEngine({
      registry,
      database: db,
      permissionManager: permissions,
      approvalManager: approvals,
      organizationService: org,
      handoffManager: new HandoffManager(db),
      allowedRoots: [dir],
      projectRoot: dir,
      maxConcurrentExecutions: 2,
      defaultStepTimeoutMs: 240_000,
    });
    cleanups.push(() => db.close());
    cleanups.push(() => registry.shutdownAll().catch(() => undefined));
    cleanups.push(() => orchestrator.shutdown());

    const lmAccount = await providers.saveProvider({
      providerKind: 'lmstudio',
      name: 'LM Studio local',
      baseURL: LMSTUDIO_URL,
      defaultModel: WRITER_MODEL,
      enabled: true,
    });
    const apiAccount = await providers.saveProvider({
      providerKind: 'openai',
      name: 'API compatível OpenAI (loopback)',
      baseURL: LMSTUDIO_URL,
      defaultModel: REVIEWER_MODEL,
      enabled: true,
    });
    expect(lmAccount.adapterId).not.toBe(apiAccount.adapterId);
    for (const acct of [lmAccount, apiAccount]) {
      permissions.registerProfile({
        id: acct.adapterId,
        name: acct.name,
        permissions: { allowRead: [dir], allowTools: ['orchestration:delegate', 'agent:chat'] },
        approvalRequired: [],
      });
    }
    await registry.healthCheckAll();

    const dept = org.saveDepartment({
      name: 'Conteúdo',
      settings: { requireSupervisorApproval: false },
    });
    const writerRole = org.saveRole({
      name: 'Redatora',
      roleCategory: 'executor',
      departmentId: dept.id,
    });
    const reviewerRole = org.saveRole({
      name: 'Revisora',
      roleCategory: 'reviewer',
      departmentId: dept.id,
      canReviewDeliverables: true,
    });
    const writer = org.saveAgentProfile({
      name: 'Redatora',
      departmentId: dept.id,
      roleId: writerRole.id,
      providerAdapterId: lmAccount.adapterId,
      providerConfigId: lmAccount.id,
      modelId: WRITER_MODEL,
      systemPrompt: 'Você escreve textos curtos e claros em português.',
    });
    const reviewer = org.saveAgentProfile({
      name: 'Revisora',
      departmentId: dept.id,
      roleId: reviewerRole.id,
      providerAdapterId: apiAccount.adapterId,
      providerConfigId: apiAccount.id,
      modelId: REVIEWER_MODEL,
      systemPrompt:
        'Você revisa textos. Responda apenas com o JSON de decisão pedido, sem texto fora dele.',
    });

    const wf = org.saveWorkflow({
      name: 'Redação com revisão',
      departmentId: dept.id,
      steps: [
        {
          key: 'draft',
          name: 'Escrever o parágrafo',
          orderIndex: 0,
          assigneeType: 'agent_profile',
          assigneeProfileId: writer.id,
        },
        {
          key: 'review',
          name: 'Revisar o parágrafo',
          orderIndex: 1,
          stepType: 'review',
          dependsOnStepKeys: ['draft'],
          assigneeType: 'agent_profile',
          assigneeProfileId: reviewer.id,
        },
      ],
    });
    const project = org.saveProject({
      name: 'Apresentação da mansão',
      objective:
        'Escrever um parágrafo de 3 frases apresentando a AI MANSION, um escritório virtual de agentes de IA.',
      departmentId: dept.id,
      workflowId: wf.id,
      workspaceRoot: dir,
      memberProfileIds: [writer.id, reviewer.id],
    });

    const started = orchestrator.startProjectWorkflow({ projectId: project.id, autoExecute: true });
    const draftTask = started.tasks.find(t => t.stepKey === 'draft')!;
    const reviewTask = started.tasks.find(t => t.stepKey === 'review')!;

    // Wait until the reviewer has produced a decision (any honest outcome is accepted).
    const deadline = Date.now() + 480_000;
    while (Date.now() < deadline) {
      if (db.org.listReviewDecisions({ taskId: reviewTask.id }).length > 0) break;
      const p = db.org.getProject(project.id);
      if (p && ['completed', 'failed', 'cancelled'].includes(p.status)) break;
      await sleep(1000);
    }

    // Both real agents executed on their own runtime
    const draftExec = db.listExecutions(draftTask.id, 5);
    const reviewExec = db.listExecutions(reviewTask.id, 5);
    expect(draftExec.length).toBeGreaterThan(0);
    expect(reviewExec.length).toBeGreaterThan(0);
    expect(db.getTask(draftTask.id)?.assignee).toBe(lmAccount.adapterId);
    expect(db.getTask(reviewTask.id)?.assignee).toBe(apiAccount.adapterId);

    // Writer deliverable persisted and handed off to the reviewer
    const drafts = db.org.listDeliverableVersions({ taskId: draftTask.id });
    expect(drafts.length).toBeGreaterThan(0);
    const handoffs = db.org.listHandoffs({ toTaskId: reviewTask.id });
    expect(handoffs.length).toBeGreaterThan(0);

    // Review decision recorded (approved, revision_requested or escalated: fail-closed parser)
    const reviews = db.org.listReviewDecisions({ taskId: reviewTask.id });
    expect(reviews.length).toBeGreaterThan(0);
    // eslint-disable-next-line no-console
    console.info(
      `[live-flow] draft=${JSON.stringify(drafts[0]?.output.slice(0, 160) ?? '')}\n` +
        `[live-flow] review=${reviews[0]?.decision} :: ${reviews[0]?.summary?.slice(0, 160) ?? ''}\n` +
        `[live-flow] project=${db.org.getProject(project.id)?.status} reviewTask=${db.getTask(reviewTask.id)?.status} handoffs=${handoffs
          .map(h => h.status)
          .join(',')}`
    );
  }, 600_000);
});
