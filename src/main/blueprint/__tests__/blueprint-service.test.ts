/**
 * Blueprint Visual Organization — stage B foundation.
 * Real SQLite file, real OrganizationService/ChannelService; no provider is called.
 */
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BlueprintGraph, BlueprintOperation, Channel } from '@shared/types';
import { createFarmHarness, type FarmHarness } from '../../channels/__tests__/farm-harness';
import { runDatabaseMigrations } from '../../persistence/migrations';
import { MansionDatabase } from '../../persistence/database';
import { seedVideoProductionRoles } from '../../farm/video-roles';
import { buildVideoPipelineWorkflow } from '../../farm/video-pipeline';
import { BlueprintService, GovernanceDeniedError } from '../blueprint-service';

const GLOBAL = 'global';

function service(h: FarmHarness): BlueprintService {
  return new BlueprintService({ database: h.db, organization: h.org });
}

const edge = (g: BlueprintGraph, kind: string, source: string, target: string) =>
  g.edges.find(e => e.kind === kind && e.source === source && e.target === target);

function addAccount(h: FarmHarness, id: string): void {
  const now = Date.now();
  h.db.central.saveProviderConfig({
    id,
    adapterId: id,
    providerKind: 'hermes',
    name: id,
    enabled: true,
    defaultModel: 'model-default',
    settings: {},
    createdAt: now,
    updatedAt: now,
  });
}

describe('Blueprint — migração v11', () => {
  it('reconstrói departamentos e cargos sem perder linhas nem referências', () => {
    const dir = mkdtempSync(join(process.cwd(), '.tmp-vitest-farm', 'v11-'));
    const path = join(dir, 'old.sqlite');
    mkdirSync(dir, { recursive: true });
    const raw = new Database(path);
    raw.pragma('foreign_keys = ON');
    runDatabaseMigrations(raw, { upToVersion: 10 });
    const now = Date.now();
    raw
      .prepare(
        `INSERT INTO departments (id, name, description, workflow_ids_json, settings_json, active, created_at, updated_at)
         VALUES ('d1', 'Pesquisa', '', '[]', '{}', 1, ?, ?)`
      )
      .run(now, now);
    raw
      .prepare(
        `INSERT INTO organizational_roles (id, name, description, department_id, data_json, active, created_at, updated_at)
         VALUES ('r1', 'Pesquisador', '', 'd1', ?, 1, ?, ?)`
      )
      .run(JSON.stringify({ id: 'r1', name: 'Pesquisador', departmentId: 'd1' }), now, now);
    raw
      .prepare(
        `INSERT INTO organizational_agents (id, name, department_id, role_id, provider_adapter_id, data_json, active, created_at, updated_at)
         VALUES ('a1', 'Ana', 'd1', 'r1', 'mock', '{}', 1, ?, ?)`
      )
      .run(now, now);
    raw.close();

    const db = new MansionDatabase(path);
    const r = db.raw;
    expect(db.getAppliedMigrations().at(-1)?.name).toBe('v15_agent_activity_events');
    expect(
      r.prepare("SELECT department_id, role_id FROM organizational_agents WHERE id = 'a1'").get()
    ).toEqual({
      department_id: 'd1',
      role_id: 'r1',
    });
    expect(
      r.prepare("SELECT department_id FROM organizational_roles WHERE id = 'r1'").get()
    ).toEqual({ department_id: 'd1' });
    expect(r.pragma('foreign_key_check')).toEqual([]);
    expect(Number(r.pragma('foreign_keys', { simple: true }))).toBe(1);
    // FK still enforced after the rebuild.
    expect(() =>
      r.prepare("UPDATE organizational_agents SET department_id = 'missing' WHERE id = 'a1'").run()
    ).toThrow();
    db.close();
  });
});

describe('Blueprint — serviço', () => {
  let h: FarmHarness;
  let bp: BlueprintService;
  let ch: Channel;

  beforeEach(() => {
    h = createFarmHarness();
    addAccount(h, 'acct_a');
    bp = service(h);
    ch = h.channels.saveChannel({ name: 'História Militar', settings: { niche: 'história' } });
    h.channels.grantAccount(ch.id, 'acct_a');
  });

  afterEach(async () => {
    await h.dispose();
  });

  function buildTeam(scopeId: string) {
    const res = bp.applyOperations({
      scopeId,
      operations: [
        {
          op: 'create',
          entity: 'department',
          data: { name: 'Pesquisa e Roteiro' },
          position: { x: 10, y: 20 },
        },
        {
          op: 'create',
          entity: 'role',
          data: { name: 'Pesquisador', expectedOutputFormat: 'research_briefing.v1' },
        },
        {
          op: 'create',
          entity: 'agent',
          data: { name: 'Orquestra', providerAdapterId: 'acct_a', providerConfigId: 'acct_a' },
        },
        {
          op: 'create',
          entity: 'agent',
          data: {
            name: 'Pesquisadora',
            providerAdapterId: 'acct_a',
            providerConfigId: 'acct_a',
            modelId: 'm1',
          },
        },
      ],
      summary: 'Equipe inicial',
    });
    const id = (i: number) => res.createdIds.find(c => c.index === i)?.id as string;
    return { res, dept: id(0), role: id(1), orch: id(2), researcher: id(3) };
  }

  it('Teste 1: organização manual persiste blocos, conexões e posições após reiniciar', () => {
    const t = buildTeam(ch.id);
    const ops: BlueprintOperation[] = [
      {
        op: 'connect',
        from: { nodeKey: `organization:${ch.id}`, port: 'orchestrator' },
        to: { nodeKey: `agent:${t.orch}`, port: 'supervisor' },
      },
      {
        op: 'connect',
        from: { nodeKey: `agent:${t.orch}`, port: 'subordinates' },
        to: { nodeKey: `agent:${t.researcher}`, port: 'supervisor' },
      },
      {
        op: 'connect',
        from: { nodeKey: `department:${t.dept}`, port: 'members' },
        to: { nodeKey: `agent:${t.researcher}`, port: 'department' },
      },
      {
        op: 'connect',
        from: { nodeKey: `role:${t.role}`, port: 'holders' },
        to: { nodeKey: `agent:${t.researcher}`, port: 'role' },
      },
      {
        op: 'connect',
        from: { nodeKey: `agent:${t.orch}`, port: 'manages' },
        to: { nodeKey: `department:${t.dept}`, port: 'manager' },
      },
    ];
    bp.applyOperations({ scopeId: ch.id, operations: ops });
    bp.saveLayout({
      scopeId: ch.id,
      positions: [{ nodeKey: `agent:${t.researcher}`, x: 500, y: 600 }],
    });

    h.reopen();
    bp = service(h);
    const g = bp.getGraph(ch.id);
    expect(g.nodes.find(n => n.key === `agent:${t.orch}`)?.kind).toBe('orchestrator');
    expect(edge(g, 'hierarchy', `organization:${ch.id}`, `agent:${t.orch}`)).toBeDefined();
    // UI-SIMPLE-01: no hierarchy/membership/role wires; the overview shows org, CEO and
    // departments, and each department tab shows its orchestrator and its agents.
    expect(g.edges.filter(e => e.kind !== 'hierarchy')).toEqual([]);
    expect(g.nodes.some(n => n.kind === 'role')).toBe(false);
    expect(g.departmentTabs?.find(tab => tab.id === t.dept)).toMatchObject({
      members: 2,
      orchestratorName: 'Orquestra',
    });
    const tab = bp.getGraph(ch.id, t.dept);
    const card = tab.nodes.find(n => n.key === `agent:${t.researcher}`);
    expect(card?.fields).toEqual([
      { label: 'Cargo', value: 'Pesquisador' },
      { label: 'Modelo', value: 'm1' },
    ]);
    expect(tab.nodes.find(n => n.key === `agent:${t.orch}`)?.heading).toBe('Orquestrador');
    bp.saveLayout({
      scopeId: ch.id,
      view: `dept:${ch.id}:${t.dept}`,
      positions: [{ nodeKey: `agent:${t.researcher}`, x: 500, y: 600 }],
    });
    expect(
      bp.getGraph(ch.id, t.dept).nodes.find(n => n.key === `agent:${t.researcher}`)?.layout
    ).toMatchObject({ x: 500, y: 600 });
    expect(g.nodes.find(n => n.key === `department:${t.dept}`)?.layout).toMatchObject({
      x: 10,
      y: 20,
    });
    // The persisted entities are the source of truth, not the graph.
    const agent = h.db.org.getAgentProfile(t.researcher);
    expect(agent).toMatchObject({
      supervisorProfileId: t.orch,
      departmentId: t.dept,
      roleId: t.role,
      channelId: ch.id,
    });
    expect(g.issues.filter(i => i.severity === 'error')).toEqual([]);
  });

  it('quem está no departamento responde ao orquestrador dele, e o orquestrador ao CEO', () => {
    const t = buildTeam(ch.id);
    const ceo = bp.applyOperations({
      scopeId: ch.id,
      operations: [
        {
          op: 'create',
          entity: 'agent',
          data: { name: 'Chefe', providerAdapterId: 'acct_a', providerConfigId: 'acct_a' },
        },
      ],
    }).createdIds[0]!.id;
    const res = bp.applyOperations({
      scopeId: ch.id,
      operations: [
        { op: 'setOrchestrator', agentId: ceo },
        { op: 'update', entity: 'department', id: t.dept, patch: { managerProfileId: t.orch } },
        { op: 'update', entity: 'agent', id: t.researcher, patch: { departmentId: t.dept } },
      ],
    });
    expect(h.db.org.getAgentProfile(t.researcher)?.supervisorProfileId).toBe(t.orch);
    expect(h.db.org.getAgentProfile(t.orch)?.supervisorProfileId).toBe(ceo);
    // The automatic change is part of the batch, so undo brings the old supervisor back.
    bp.applyOperations({ scopeId: ch.id, operations: res.inverse });
    expect(h.db.org.getAgentProfile(t.researcher)?.supervisorProfileId).toBeUndefined();
  });

  it('avisa, sem impedir, quando um departamento tem dois agentes com o mesmo cargo', () => {
    const t = buildTeam(ch.id);
    const second = bp.applyOperations({
      scopeId: ch.id,
      operations: [
        {
          op: 'create',
          entity: 'agent',
          data: {
            name: 'Pesquisador 2',
            providerAdapterId: 'acct_a',
            providerConfigId: 'acct_a',
            departmentId: t.dept,
            roleId: t.role,
          },
        },
        {
          op: 'update',
          entity: 'agent',
          id: t.researcher,
          patch: { departmentId: t.dept, roleId: t.role },
        },
      ],
    });
    expect(second.createdIds).toHaveLength(1);
    const warn = bp.getGraph(ch.id).issues.find(i => i.code === 'duplicate_role_in_department');
    expect(warn?.severity).toBe('warning');
    expect(warn?.message).toContain('Pesquisador');
  });

  it('desfaz e refaz um lote com as operações inversas', () => {
    const t = buildTeam(ch.id);
    const rename = bp.applyOperations({
      scopeId: ch.id,
      operations: [
        { op: 'update', entity: 'agent', id: t.researcher, patch: { name: 'Pesquisadora Sênior' } },
        {
          op: 'connect',
          from: { nodeKey: `agent:${t.orch}`, port: 'subordinates' },
          to: { nodeKey: `agent:${t.researcher}`, port: 'supervisor' },
        },
      ],
    });
    expect(h.db.org.getAgentProfile(t.researcher)).toMatchObject({
      name: 'Pesquisadora Sênior',
      supervisorProfileId: t.orch,
    });

    const undo = bp.applyOperations({ scopeId: ch.id, operations: rename.inverse, intent: 'undo' });
    const back = h.db.org.getAgentProfile(t.researcher);
    expect(back?.name).toBe('Pesquisadora');
    expect(back?.supervisorProfileId).toBeUndefined();

    bp.applyOperations({ scopeId: ch.id, operations: undo.inverse, intent: 'redo' });
    expect(h.db.org.getAgentProfile(t.researcher)).toMatchObject({
      name: 'Pesquisadora Sênior',
      supervisorProfileId: t.orch,
    });

    // Undo of the creation batch removes what was created.
    bp.applyOperations({
      scopeId: ch.id,
      operations: t.res.inverse.filter(o => o.op === 'delete' && o.entity !== 'agent'),
    });
    expect(h.db.org.getDepartment(t.dept)).toBeNull();
  });

  it('renomear preserva identificadores e relações', () => {
    const t = buildTeam(ch.id);
    bp.applyOperations({
      scopeId: ch.id,
      operations: [
        {
          op: 'connect',
          from: { nodeKey: `department:${t.dept}`, port: 'members' },
          to: { nodeKey: `agent:${t.researcher}`, port: 'department' },
        },
      ],
    });
    bp.applyOperations({
      scopeId: ch.id,
      operations: [{ op: 'update', entity: 'department', id: t.dept, patch: { name: 'Pesquisa' } }],
    });
    expect(h.db.org.getDepartment(t.dept)?.name).toBe('Pesquisa');
    expect(h.db.org.getAgentProfile(t.researcher)?.departmentId).toBe(t.dept);
  });

  it('recusa portas incompatíveis, ciclos de hierarquia e conexões com outra organização', () => {
    const t = buildTeam(ch.id);
    expect(() =>
      bp.applyOperations({
        scopeId: ch.id,
        operations: [
          {
            op: 'connect',
            from: { nodeKey: `role:${t.role}`, port: 'holders' },
            to: { nodeKey: `department:${t.dept}`, port: 'manager' },
          },
        ],
      })
    ).toThrow(/incompatível/);

    bp.applyOperations({
      scopeId: ch.id,
      operations: [
        {
          op: 'connect',
          from: { nodeKey: `agent:${t.orch}`, port: 'subordinates' },
          to: { nodeKey: `agent:${t.researcher}`, port: 'supervisor' },
        },
      ],
    });
    expect(() =>
      bp.applyOperations({
        scopeId: ch.id,
        operations: [
          {
            op: 'connect',
            from: { nodeKey: `agent:${t.researcher}`, port: 'subordinates' },
            to: { nodeKey: `agent:${t.orch}`, port: 'supervisor' },
          },
        ],
      })
    ).toThrow(/circular/);

    const other = buildTeam(GLOBAL);
    expect(() =>
      bp.applyOperations({
        scopeId: ch.id,
        operations: [
          {
            op: 'connect',
            from: { nodeKey: `agent:${other.orch}`, port: 'subordinates' },
            to: { nodeKey: `agent:${t.researcher}`, port: 'supervisor' },
          },
        ],
      })
    ).toThrow(/outra organização/);
    expect(() =>
      bp.applyOperations({
        scopeId: ch.id,
        operations: [{ op: 'update', entity: 'agent', id: other.orch, patch: { name: 'x' } }],
      })
    ).toThrow(/Organização principal/);
    // A failed batch changes nothing (single transaction).
    expect(h.db.org.getAgentProfile(t.orch)?.supervisorProfileId).toBeUndefined();
  });

  it('o mesmo nome de departamento vale em duas organizações, mas não duas vezes na mesma', () => {
    buildTeam(ch.id);
    const second = h.channels.saveChannel({ name: 'Astronomia', settings: { niche: 'astro' } });
    bp.applyOperations({
      scopeId: second.id,
      operations: [{ op: 'create', entity: 'department', data: { name: 'Pesquisa e Roteiro' } }],
    });
    expect(() =>
      bp.applyOperations({
        scopeId: second.id,
        operations: [{ op: 'create', entity: 'department', data: { name: 'pesquisa e roteiro' } }],
      })
    ).toThrow(/Já existe/);
  });

  it('excluir agente limpa referências e o inverso as recupera', () => {
    const t = buildTeam(ch.id);
    bp.applyOperations({
      scopeId: ch.id,
      operations: [
        {
          op: 'connect',
          from: { nodeKey: `agent:${t.researcher}`, port: 'subordinates' },
          to: { nodeKey: `agent:${t.orch}`, port: 'supervisor' },
        },
        {
          op: 'connect',
          from: { nodeKey: `agent:${t.researcher}`, port: 'manages' },
          to: { nodeKey: `department:${t.dept}`, port: 'manager' },
        },
      ],
    });
    const del = bp.applyOperations({
      scopeId: ch.id,
      operations: [{ op: 'delete', entity: 'agent', id: t.researcher }],
    });
    expect(h.db.org.getAgentProfile(t.researcher)).toBeNull();
    expect(h.db.org.getAgentProfile(t.orch)?.supervisorProfileId).toBeUndefined();
    expect(h.db.org.getDepartment(t.dept)?.managerProfileId).toBeUndefined();

    bp.applyOperations({ scopeId: ch.id, operations: del.inverse, intent: 'undo' });
    expect(h.db.org.getAgentProfile(t.researcher)?.name).toBe('Pesquisadora');
    expect(h.db.org.getAgentProfile(t.orch)?.supervisorProfileId).toBe(t.researcher);
    expect(h.db.org.getDepartment(t.dept)?.managerProfileId).toBe(t.researcher);
  });

  it('versiona a estrutura, compara e restaura versões', () => {
    const t = buildTeam(ch.id);
    const versions = bp.listVersions(ch.id);
    expect(versions.map(v => v.summary)).toEqual(['Equipe inicial', 'Estado inicial']);
    const v2 = versions[0]?.id as string;

    bp.applyOperations({
      scopeId: ch.id,
      operations: [{ op: 'update', entity: 'agent', id: t.orch, patch: { name: 'Diretor' } }],
    });
    bp.applyOperations({
      scopeId: ch.id,
      operations: [{ op: 'create', entity: 'department', data: { name: 'Produção' } }],
    });
    const diff = bp.diffVersions(ch.id, v2);
    expect(diff).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entity: 'agent',
          id: t.orch,
          change: 'changed',
          fields: ['name'],
        }),
        expect.objectContaining({ entity: 'department', name: 'Produção', change: 'added' }),
      ])
    );

    const restored = bp.restoreVersion(ch.id, v2);
    expect(h.db.org.getAgentProfile(t.orch)?.name).toBe('Orquestra');
    const prod = h.org.listDepartments(true).find(d => d.name === 'Produção');
    expect(prod?.active).toBe(false); // deactivated, not deleted
    expect(bp.listVersions(ch.id)[0]).toMatchObject({
      restoredFromVersionId: v2,
      version: restored.version,
    });
  });

  it('registra alterações e reverte um lote só quando é seguro', () => {
    const t = buildTeam(ch.id);
    const rename = bp.applyOperations({
      scopeId: ch.id,
      operations: [{ op: 'update', entity: 'agent', id: t.orch, patch: { name: 'Gerente' } }],
      justification: 'Nome mais claro',
    });
    const log = bp.listChanges(ch.id, { batchId: rename.batchId });
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      actorType: 'master',
      entityId: t.orch,
      justification: 'Nome mais claro',
    });
    expect(log[0]?.before?.name).toBe('Orquestra');
    expect(log[0]?.after?.name).toBe('Gerente');

    bp.revertBatch(ch.id, rename.batchId);
    expect(h.db.org.getAgentProfile(t.orch)?.name).toBe('Orquestra');
    expect(() => bp.revertBatch(ch.id, rename.batchId)).toThrow(/já foi revertida/);

    const again = bp.applyOperations({
      scopeId: ch.id,
      operations: [{ op: 'update', entity: 'agent', id: t.orch, patch: { name: 'A' } }],
    });
    bp.applyOperations({
      scopeId: ch.id,
      operations: [{ op: 'update', entity: 'agent', id: t.orch, patch: { name: 'B' } }],
    });
    expect(() => bp.revertBatch(ch.id, again.batchId)).toThrow(/mudou depois/);
  });

  it('workflow: dependências, ciclo recusado e contratos de dados tipados', () => {
    seedVideoProductionRoles(h.org);
    const wf = bp.applyOperations({
      scopeId: ch.id,
      operations: [{ op: 'create', entity: 'workflow', data: buildVideoPipelineWorkflow(ch.id) }],
    }).createdIds[0]?.id as string;
    const g = bp.getWorkflowGraph(ch.id, wf);
    expect(g.nodes.length).toBe(10);
    const exec = g.edges.filter(e => e.kind === 'execution');
    expect(exec.length).toBeGreaterThan(8);
    expect(g.issues.some(i => i.code === 'contract_mismatch')).toBe(false);
    // No agent holds the roles yet: visible warning, not a fake "ready".
    expect(g.issues.some(i => i.code === 'role_without_agent')).toBe(true);

    const research = `step:${wf}:research`;
    const qa = `step:${wf}:final_qa`;
    expect(() =>
      bp.applyOperations({
        scopeId: ch.id,
        operations: [
          {
            op: 'connect',
            workflowId: wf,
            from: { nodeKey: qa, port: 'next' },
            to: { nodeKey: research, port: 'after' },
          },
        ],
      })
    ).toThrow(/ciclo/);

    // Data contract mismatch: a step that needs video_script.v1 fed only by research.
    const role = bp.applyOperations({
      scopeId: ch.id,
      operations: [
        {
          op: 'create',
          entity: 'role',
          data: { name: 'Locutor', expectedInputFormat: 'video_script.v1 aprovado' },
        },
      ],
    }).createdIds[0]?.id as string;
    const mismatch = bp.applyOperations({
      scopeId: ch.id,
      operations: [
        {
          op: 'create',
          entity: 'workflow',
          data: {
            name: 'Curto',
            steps: [
              {
                key: 'a',
                name: 'Pesquisa',
                orderIndex: 0,
                assigneeType: 'role',
                roleId: 'role_vpf_researcher',
              },
              {
                key: 'b',
                name: 'Locução',
                orderIndex: 1,
                assigneeType: 'role',
                roleId: role,
                dependsOnStepKeys: ['a'],
              },
            ],
          },
        },
      ],
    }).createdIds[0]?.id as string;
    const mg = bp.getWorkflowGraph(ch.id, mismatch);
    expect(mg.issues.find(i => i.code === 'contract_mismatch')?.message).toMatch(
      /video_script\.v1/
    );
    expect(mg.edges.find(e => e.kind === 'data')?.valid).toBe(false);
    expect(bp.getGraph(ch.id).issues.some(i => i.code === 'workflow_invalid')).toBe(true);
  });

  describe('Teste 7: autonomia administrativa verificada no backend', () => {
    function aiCreate(agentProfileId: string, n = 1) {
      return () =>
        bp.applyOperations(
          {
            scopeId: ch.id,
            operations: Array.from({ length: n }, (_, i) => ({
              op: 'create' as const,
              entity: 'agent' as const,
              data: { name: `Novo ${i}`, providerAdapterId: 'acct_a', providerConfigId: 'acct_a' },
            })),
            justification: 'Equipe precisa de roteirista',
          },
          { type: 'ai', agentProfileId, requestedBy: 'master' }
        );
    }

    it('modo desativado recusa e registra a tentativa', () => {
      const t = buildTeam(ch.id);
      expect(aiCreate(t.orch)).toThrow(GovernanceDeniedError);
      const log = bp.listChanges(ch.id, { actorType: 'ai' });
      expect(log[0]).toMatchObject({ result: 'rejected', actorId: t.orch });
    });

    it('modo com aprovação pede aprovação; limitado aplica só o que foi permitido', () => {
      const t = buildTeam(ch.id);
      bp.savePolicy({ scopeId: ch.id, autonomyMode: 'with_approval' });
      expect(aiCreate(t.orch)).toThrow(/aprovar/);
      expect(bp.listChanges(ch.id, { actorType: 'ai' })[0]?.result).toBe('pending_approval');

      bp.savePolicy({
        scopeId: ch.id,
        autonomyMode: 'limited',
        permissions: { create_agents: true },
      });
      expect(aiCreate(t.orch)).toThrow(/alterar modelos/);
      bp.savePolicy({ scopeId: ch.id, permissions: { change_models: true } });
      const ok = aiCreate(t.orch)();
      expect(ok.changes[0]).toMatchObject({
        actorType: 'ai',
        actorId: t.orch,
        requestedBy: 'master',
        justification: 'Equipe precisa de roteirista',
      });

      // Deleting stays protected in limited mode even with the permission.
      bp.savePolicy({ scopeId: ch.id, permissions: { delete_agents: true } });
      expect(() =>
        bp.applyOperations(
          {
            scopeId: ch.id,
            operations: [{ op: 'delete', entity: 'agent', id: ok.createdIds[0]?.id as string }],
          },
          { type: 'ai', agentProfileId: t.orch }
        )
      ).toThrow(/aprovação/);
    });

    it('respeita o limite de agentes criados por dia e não age em outra organização', () => {
      const t = buildTeam(ch.id);
      bp.savePolicy({
        scopeId: ch.id,
        autonomyMode: 'advanced',
        permissions: { create_agents: true, change_models: true },
        budget: { maxAgentsCreatedPerDay: 2 },
      });
      aiCreate(t.orch, 2)();
      expect(aiCreate(t.orch)).toThrow(/Limite de 2 agentes/);

      const outsider = buildTeam(GLOBAL);
      expect(aiCreate(outsider.orch)).toThrow(/não pertence a esta organização/);
    });
  });
});
