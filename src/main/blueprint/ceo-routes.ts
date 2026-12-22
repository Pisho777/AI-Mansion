/**
 * CEO routes — AI MANSION
 *
 * Lets the organization's CEO (the orchestrator chosen in the global policy) run the channels
 * from its own terminal, through the authenticated loopback bridge. Nothing here is a second
 * orchestration: it reads the organization and calls the same services the Master uses.
 * Structure changes go through BlueprintService as an AI actor, so the governance policy
 * decides what the CEO may do alone and what waits for the Master.
 *
 *   GET  /v1/ceo/visao                       channels, agents, workflows, roles, accounts, agenda
 *   POST /v1/ceo/blueprint                   { operations, justification? } as the CEO
 *   POST /v1/ceo/agenda                      { workflowId, items: [{ topic, briefing? }] }
 *   POST /v1/ceo/agenda/ligar                { workflowId, enabled }
 *   POST /v1/ceo/agenda/iniciar              { workflowId }  start the next queued topic now
 *   GET  /v1/ceo/tarefas[?workflowId=]       productions and their steps
 *   POST /v1/ceo/tarefas/pausar|retomar      { taskId }
 */
import { z } from 'zod';
import type { BlueprintOperation, Task } from '@shared/types';
import { GovernanceDeniedError, type BlueprintService } from './blueprint-service';
import type { MansionDatabase } from '../persistence/database';
import type { AgendaService } from '../orchestration/agenda-service';
import type { OrchestratorEngine } from '../orchestration/orchestrator-engine';
import type { WorkstationRouteContext } from '../workstations/workstation-routes';

export type CeoRouteContext = WorkstationRouteContext;

export interface CeoRoutesDeps {
  database: MansionDatabase;
  blueprint: BlueprintService;
  agenda: () => AgendaService | null;
  orchestrator: OrchestratorEngine;
  onChanged: (message: string) => void;
}

const SCOPE = 'global';

const blueprintBody = z.object({
  operations: z.array(z.record(z.unknown())).min(1).max(64),
  justification: z.string().max(2000).optional(),
});
const agendaBody = z.object({
  workflowId: z.string().min(1),
  items: z
    .array(
      z.object({ topic: z.string().min(1).max(300), briefing: z.string().max(20000).optional() })
    )
    .min(1)
    .max(20),
});
const switchBody = z.object({ workflowId: z.string().min(1), enabled: z.boolean() });
const workflowBody = z.object({ workflowId: z.string().min(1) });
const taskBody = z.object({ taskId: z.string().min(1) });

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`Pedido inválido: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`);
  }
  return parsed.data;
}

export function createCeoRoutes(deps: CeoRoutesDeps) {
  const { database: db, blueprint } = deps;

  const ceoId = (): string | null => blueprint.getPolicy(SCOPE).orchestratorProfileId ?? null;
  const name = (id?: string | null): string | null =>
    id ? (db.org.getAgentProfile(id)?.name ?? id) : null;

  const visao = () => {
    const agents = db.org.listAgentProfiles().filter(a => a.active);
    const roles = db.org.listRoles();
    const roleName = (id?: string | null) => roles.find(r => r.id === id)?.name ?? id ?? null;
    const workflows = db.org.listWorkflows().filter(w => w.active);
    const departments = db.org.listDepartments().filter(d => d.active);
    const agendas = deps.agenda()?.list() ?? [];
    const agentView = (a: (typeof agents)[number]) => ({
      id: a.id,
      nome: a.name,
      cargo: roleName(a.roleId),
      roleId: a.roleId,
      provedor: a.providerAdapterId,
      conta: a.providerConfigId ?? null,
      modelo: a.modelId ?? null,
      respondeA: name(a.supervisorProfileId),
    });
    const workflowView = (w: (typeof workflows)[number]) => {
      const agenda = agendas.find(x => x.workflowId === w.id);
      return {
        id: w.id,
        nome: w.name,
        etapas: w.steps
          .slice()
          .sort((a, b) => a.orderIndex - b.orderIndex)
          .map(s => ({
            key: s.key,
            nome: s.name,
            tipo: s.stepType,
            responsavel: name(s.assigneeProfileId),
            dependeDe: s.dependsOnStepKeys,
          })),
        agenda: agenda
          ? {
              ligada: agenda.enabled,
              pausadaPorque: agenda.pausedReason ?? null,
              producaoEmAndamento: agenda.activeRunId ?? null,
              fila: agenda.items
                .filter(i => i.status === 'queued')
                .map(i => ({ id: i.id, tema: i.topic })),
              recentes: agenda.items
                .filter(i => i.status !== 'queued')
                .slice(-5)
                .map(i => ({ tema: i.topic, situacao: i.status })),
            }
          : null,
      };
    };
    const id = ceoId();
    return {
      ceo: id ? { id, nome: name(id) } : null,
      politica: (() => {
        const p = blueprint.getPolicy(SCOPE);
        return {
          autonomia: p.autonomyMode,
          permissoes: Object.entries(p.permissions)
            .filter(([, v]) => v === true)
            .map(([k]) => k),
        };
      })(),
      canais: departments.map(d => ({
        id: d.id,
        nome: d.name,
        descricao: d.description,
        orquestrador: name(d.managerProfileId),
        agentes: agents.filter(a => a.departmentId === d.id).map(agentView),
        workflows: workflows.filter(w => w.departmentId === d.id).map(workflowView),
      })),
      semDepartamento: agents.filter(a => !a.departmentId).map(agentView),
      cargos: roles.filter(r => r.active).map(r => ({ id: r.id, nome: r.name })),
      contas: db.central
        .listProviderConfigs()
        .filter(p => p.enabled)
        .map(p => ({
          id: p.id,
          provedor: p.adapterId,
          nome: p.name,
          modeloPadrao: p.defaultModel,
        })),
    };
  };

  const tarefas = (workflowId?: string | null) => {
    const tasks: Task[] = db.listTasks();
    const wfName = new Map(db.org.listWorkflows().map(w => [w.id, w.name]));
    const byRun = new Map<string, Task[]>();
    for (const t of tasks) {
      const runId = t.workflowRunId;
      if (!runId) continue;
      if (workflowId && t.workflowId !== workflowId) continue;
      byRun.set(runId, [...(byRun.get(runId) ?? []), t]);
    }
    return [...byRun.entries()]
      .map(([runId, list]) => {
        const first = list[0]!;
        return {
          producao: runId,
          workflow: wfName.get(first.workflowId ?? '') ?? first.workflowId,
          inicio: Math.min(...list.map(t => t.createdAt)),
          etapas: list
            .slice()
            .sort((a, b) => a.createdAt - b.createdAt)
            .map(t => ({
              taskId: t.id,
              titulo: t.title,
              situacao: t.status,
              responsavel: name(t.assigneeProfileId),
            })),
        };
      })
      .sort((a, b) => b.inicio - a.inicio)
      .slice(0, 15);
  };

  return async (ctx: CeoRouteContext): Promise<boolean> => {
    const { method, pathname } = ctx;
    if (!pathname.startsWith('/v1/ceo')) return false;
    try {
      if (method === 'GET' && pathname === '/v1/ceo/visao') {
        ctx.sendJson(200, visao());
        return true;
      }
      if (method === 'POST' && pathname === '/v1/ceo/blueprint') {
        const id = ceoId();
        if (!id) {
          ctx.sendJson(409, { ok: false, erro: 'Não há CEO definido na política da organização.' });
          return true;
        }
        const body = parse(blueprintBody, await ctx.readJson());
        try {
          const result = blueprint.applyOperations(
            {
              scopeId: SCOPE,
              operations: body.operations as unknown as BlueprintOperation[],
              ...(body.justification ? { justification: body.justification } : {}),
            },
            { type: 'ai', agentProfileId: id, requestedBy: 'master' }
          );
          if (result.changes.length > 0)
            deps.onChanged(`CEO alterou a organização (${result.changes.length})`);
          ctx.sendJson(200, {
            ok: true,
            criados: result.createdIds,
            mudancas: result.changes.length,
          });
        } catch (err) {
          if (err instanceof GovernanceDeniedError) {
            const d = err.decision;
            ctx.sendJson(d.outcome === 'needs_approval' ? 202 : 403, {
              ok: false,
              situacao:
                d.outcome === 'needs_approval' ? 'aguardando aprovação do Master' : 'negado',
              motivos: d.reasons,
            });
            deps.onChanged('Pedido do CEO para alterar a organização');
            return true;
          }
          throw err;
        }
        return true;
      }
      if (method === 'POST' && pathname === '/v1/ceo/agenda') {
        const body = parse(agendaBody, await ctx.readJson());
        const agenda = deps.agenda();
        if (!agenda) throw new Error('Agenda ainda não inicializada');
        const items = agenda.addItems(body.workflowId, body.items);
        deps.onChanged('CEO colocou temas na agenda');
        ctx.sendJson(200, { ok: true, itens: items.map(i => ({ id: i.id, tema: i.topic })) });
        return true;
      }
      if (method === 'POST' && pathname === '/v1/ceo/agenda/ligar') {
        const body = parse(switchBody, await ctx.readJson());
        const agenda = deps.agenda();
        if (!agenda) throw new Error('Agenda ainda não inicializada');
        agenda.setEnabled(body.workflowId, body.enabled);
        deps.onChanged(body.enabled ? 'CEO ligou a agenda' : 'CEO desligou a agenda');
        ctx.sendJson(200, { ok: true });
        return true;
      }
      if (method === 'POST' && pathname === '/v1/ceo/agenda/iniciar') {
        const body = parse(workflowBody, await ctx.readJson());
        const agenda = deps.agenda();
        if (!agenda) throw new Error('Agenda ainda não inicializada');
        const item = agenda.startNext(body.workflowId);
        deps.onChanged(`CEO iniciou "${item.topic}"`);
        ctx.sendJson(200, { ok: true, tema: item.topic, producao: item.workflowRunId ?? null });
        return true;
      }
      if (method === 'GET' && pathname === '/v1/ceo/tarefas') {
        ctx.sendJson(200, { producoes: tarefas(ctx.url.searchParams.get('workflowId')) });
        return true;
      }
      const taskAction = /^\/v1\/ceo\/tarefas\/(pausar|retomar)$/.exec(pathname);
      if (method === 'POST' && taskAction) {
        const body = parse(taskBody, await ctx.readJson());
        const task =
          taskAction[1] === 'pausar'
            ? deps.orchestrator.pauseTask(body.taskId)
            : deps.orchestrator.resumeTask(body.taskId);
        deps.onChanged(
          taskAction[1] === 'pausar' ? 'CEO pausou uma etapa' : 'CEO retomou uma etapa'
        );
        ctx.sendJson(200, { ok: Boolean(task), situacao: task?.status ?? null });
        return true;
      }
      ctx.sendJson(404, { ok: false, erro: `Rota desconhecida: ${method} ${pathname}` });
      return true;
    } catch (err) {
      ctx.sendJson(400, { ok: false, erro: err instanceof Error ? err.message : String(err) });
      return true;
    }
  };
}
