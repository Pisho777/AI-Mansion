/**
 * Blueprint graph projection — pure functions.
 * Turns persisted organization entities into nodes, typed ports, edges and validation issues.
 * Nothing here is stored: edges are read from entity fields (see connection rules).
 */

import type {
  BlueprintEdge,
  BlueprintEdgeKind,
  BlueprintGraph,
  BlueprintNode,
  BlueprintNodeLayout,
  BlueprintNodeStatus,
  BlueprintScopeKind,
  BlueprintValidationIssue,
  Department,
  OrganizationalAgentProfile,
  OrganizationalRole,
  WorkflowDefinition,
  WorkflowStep,
} from '@shared/types';
import { NODE_PORTS, extractContracts, nodeKey, stepPorts } from '@shared/constants/blueprint';

export {
  CONNECTION_RULES,
  NODE_PORTS,
  extractContracts,
  findConnectionRule,
  nodeKey,
  parseNodeKey,
  stepPorts,
  type ConnectionRule,
} from '@shared/constants/blueprint';

// ============================================================================
// Inputs
// ============================================================================

export interface AgentReadiness {
  ready: boolean;
  status: BlueprintNodeStatus;
}

export interface ProjectionInput {
  scopeId: string;
  scopeName: string;
  scopeKind: BlueprintScopeKind;
  channelId?: string;
  version: number;
  departments: Department[];
  /** Every role the scope may use (its own + shared library) */
  roles: OrganizationalRole[];
  /** Every agent profile (the projection filters the scope itself) */
  agents: OrganizationalAgentProfile[];
  workflows: WorkflowDefinition[];
  orchestratorProfileId?: string;
  layout: Map<string, BlueprintNodeLayout>;
  readiness: (agent: OrganizationalAgentProfile) => AgentReadiness;
}

const inScope = (channelId: string | undefined, entityChannel: string | undefined): boolean =>
  (channelId ?? null) === (entityChannel ?? null);

/** Agent blocks show five ports: rows closer than this overlap. */
const AGENT_ROW = 180;

function place(
  layout: Map<string, BlueprintNodeLayout>,
  key: string,
  fallback: { x: number; y: number }
): { layout: BlueprintNodeLayout; placed: boolean } {
  const stored = layout.get(key);
  return stored ? { layout: stored, placed: true } : { layout: { ...fallback }, placed: false };
}

function agentSubtitle(
  agent: OrganizationalAgentProfile,
  roles: Map<string, OrganizationalRole>
): string {
  const role = agent.roleId ? roles.get(agent.roleId)?.name : undefined;
  const model =
    agent.modelId === 'auto' ? 'automático (CEO)' : (agent.modelId ?? 'modelo padrão da conta');
  return [role, model].filter(Boolean).join(' · ');
}

// ============================================================================
// Organization view
// ============================================================================

export function projectOrganizationGraph(input: ProjectionInput): BlueprintGraph {
  const { channelId, layout } = input;
  const nodes: BlueprintNode[] = [];
  const edges: BlueprintEdge[] = [];
  const issues: BlueprintValidationIssue[] = [];

  const roleById = new Map(input.roles.map(r => [r.id, r]));
  const allAgentsById = new Map(input.agents.map(a => [a.id, a]));
  const agents = input.agents.filter(a => a.active && inScope(channelId, a.channelId));
  const agentIds = new Set(agents.map(a => a.id));
  const deptById = new Map(input.departments.map(d => [d.id, d]));
  // Departments of the scope, plus shared departments its agents still belong to (pre-v11 data).
  const departments = input.departments.filter(
    d =>
      d.active &&
      (inScope(channelId, d.channelId) ||
        (!d.channelId && agents.some(a => a.departmentId === d.id)))
  );
  const deptIds = new Set(departments.map(d => d.id));
  const usedRoleIds = new Set(agents.map(a => a.roleId).filter((x): x is string => Boolean(x)));
  const roles = input.roles.filter(
    r => r.active && ((channelId ? r.channelId === channelId : false) || usedRoleIds.has(r.id))
  );
  const roleIds = new Set(roles.map(r => r.id));
  const workflows = input.workflows.filter(w => w.active && inScope(channelId, w.channelId));
  const orchestrator =
    input.orchestratorProfileId && agentIds.has(input.orchestratorProfileId)
      ? input.orchestratorProfileId
      : undefined;

  // ---- nodes -----------------------------------------------------------------
  const orgKey = `organization:${input.scopeId}`;
  const orgPlace = place(layout, orgKey, { x: 0, y: 0 });
  nodes.push({
    key: orgKey,
    kind: 'organization',
    entityId: input.scopeId,
    label: input.scopeName,
    subtitle:
      input.scopeKind === 'video_channel'
        ? 'Canal de vídeo'
        : input.scopeKind === 'main'
          ? 'Organização principal'
          : 'Organização',
    ports: NODE_PORTS.organization,
    ...orgPlace,
    badges: [`${agents.length} agentes`, `${departments.length} departamentos`],
  });

  const COL = 320;
  departments.forEach((d, i) => {
    const key = nodeKey('department', d.id);
    const members = agents.filter(a => a.departmentId === d.id).length;
    nodes.push({
      key,
      kind: 'department',
      entityId: d.id,
      label: d.name,
      subtitle:
        d.channelId !== undefined || !channelId
          ? `${members} funcionário(s)`
          : 'Departamento compartilhado',
      ports: NODE_PORTS.department,
      ...place(layout, key, { x: i * COL, y: 360 }),
    });
    if (members === 0) {
      issues.push({
        severity: 'info',
        code: 'department_empty',
        message: `Departamento "${d.name}" ainda não tem funcionários.`,
        nodeKey: key,
      });
    }
  });

  const columnOf = (a: OrganizationalAgentProfile): number => {
    const idx = departments.findIndex(d => d.id === a.departmentId);
    return idx >= 0 ? idx : departments.length;
  };
  const rowCounter = new Map<number, number>();
  for (const a of agents) {
    const isOrch = a.id === orchestrator;
    const key = nodeKey('agent', a.id);
    const col = columnOf(a);
    const row = rowCounter.get(col) ?? 0;
    if (!isOrch) rowCounter.set(col, row + 1);
    const readiness = input.readiness(a);
    nodes.push({
      key,
      kind: isOrch ? 'orchestrator' : 'agent',
      entityId: a.id,
      label: a.name,
      subtitle: agentSubtitle(a, roleById),
      status: readiness.status,
      ports: isOrch ? NODE_PORTS.orchestrator : NODE_PORTS.agent,
      ...place(layout, key, isOrch ? { x: 0, y: 180 } : { x: col * COL, y: 540 + row * AGENT_ROW }),
      ...(a.characterId ? { badges: ['Personagem 3D'] } : {}),
    });
    if (!readiness.ready) {
      issues.push({
        severity: 'warning',
        code: 'agent_not_ready',
        message: `${a.name}: ${readiness.status.text}`,
        nodeKey: key,
      });
    }
  }

  roles.forEach((r, i) => {
    const key = nodeKey('role', r.id);
    nodes.push({
      key,
      kind: 'role',
      entityId: r.id,
      label: r.name,
      subtitle: r.channelId ? 'Cargo da organização' : 'Biblioteca de cargos',
      ports: NODE_PORTS.role,
      ...place(layout, key, { x: -420, y: 360 + i * 110 }),
    });
  });

  workflows.forEach((w, i) => {
    const key = nodeKey('workflow', w.id);
    const problems = validateWorkflowSteps(w, {
      roles: roleById,
      agents: allAgentsById,
      scopeAgents: agents,
      channelId,
      readiness: input.readiness,
    }).filter(p => p.severity === 'error').length;
    nodes.push({
      key,
      kind: 'workflow',
      entityId: w.id,
      label: w.name,
      subtitle: `${w.steps.length} etapa(s) · v${w.currentVersion}`,
      status:
        problems > 0
          ? { tone: 'error', text: `${problems} problema(s) no fluxo` }
          : { tone: 'ok', text: 'Fluxo válido' },
      ports: NODE_PORTS.workflow,
      ...place(layout, key, { x: (departments.length + 1) * COL + 120, y: 360 + i * 130 }),
    });
    if (problems > 0) {
      issues.push({
        severity: 'error',
        code: 'workflow_invalid',
        message: `Workflow "${w.name}" tem ${problems} problema(s); abra-o para ver.`,
        nodeKey: key,
      });
    }
  });

  // ---- edges -----------------------------------------------------------------
  const edgeKey = (k: BlueprintEdgeKind, s: string, sp: string, t: string, tp: string): string =>
    `${k}|${s}.${sp}->${t}.${tp}`;
  const pushEdge = (e: Omit<BlueprintEdge, 'key' | 'valid'> & { valid?: boolean }): void => {
    edges.push({
      ...e,
      valid: e.valid ?? true,
      key: edgeKey(e.kind, e.source, e.sourcePort, e.target, e.targetPort),
    });
  };

  if (orchestrator) {
    pushEdge({
      kind: 'hierarchy',
      source: orgKey,
      sourcePort: 'orchestrator',
      target: nodeKey('agent', orchestrator),
      targetPort: 'supervisor',
    });
  } else {
    issues.push({
      severity: 'info',
      code: 'no_orchestrator',
      message: 'Ligue um agente à saída "Orquestrador" da organização para coordenar a equipe.',
      nodeKey: orgKey,
    });
  }

  for (const a of agents) {
    const target = nodeKey('agent', a.id);
    if (a.supervisorProfileId) {
      const sup = allAgentsById.get(a.supervisorProfileId);
      if (sup && agentIds.has(sup.id)) {
        pushEdge({
          kind: 'hierarchy',
          source: nodeKey('agent', sup.id),
          sourcePort: 'subordinates',
          target,
          targetPort: 'supervisor',
        });
      } else {
        issues.push({
          severity: 'error',
          code: 'broken_supervisor',
          message: sup
            ? `${a.name}: o supervisor "${sup.name}" está inativo ou em outra organização.`
            : `${a.name}: o supervisor indicado não existe mais.`,
          nodeKey: target,
        });
      }
    }
    if (a.departmentId) {
      if (deptIds.has(a.departmentId)) {
        pushEdge({
          kind: 'membership',
          source: nodeKey('department', a.departmentId),
          sourcePort: 'members',
          target,
          targetPort: 'department',
        });
      } else {
        const dept = deptById.get(a.departmentId);
        issues.push({
          severity: 'warning',
          code: 'broken_department',
          message: `${a.name}: o departamento ${dept ? `"${dept.name}" está inativo` : 'indicado não existe'}.`,
          nodeKey: target,
        });
      }
    }
    if (a.roleId) {
      if (roleIds.has(a.roleId)) {
        pushEdge({
          kind: 'occupies',
          source: nodeKey('role', a.roleId),
          sourcePort: 'holders',
          target,
          targetPort: 'role',
        });
      } else {
        issues.push({
          severity: 'warning',
          code: 'broken_role',
          message: `${a.name}: o cargo indicado está inativo ou não existe.`,
          nodeKey: target,
        });
      }
    }
  }

  for (const d of departments) {
    if (d.managerProfileId) {
      if (agentIds.has(d.managerProfileId)) {
        pushEdge({
          kind: 'hierarchy',
          source: nodeKey('agent', d.managerProfileId),
          sourcePort: 'manages',
          target: nodeKey('department', d.id),
          targetPort: 'manager',
        });
      } else {
        issues.push({
          severity: 'warning',
          code: 'broken_manager',
          message: `Departamento "${d.name}": o responsável está inativo ou em outra organização.`,
          nodeKey: nodeKey('department', d.id),
        });
      }
    }
  }

  for (const w of workflows) {
    if (w.departmentId && deptIds.has(w.departmentId)) {
      pushEdge({
        kind: 'membership',
        source: nodeKey('department', w.departmentId),
        sourcePort: 'workflows',
        target: nodeKey('workflow', w.id),
        targetPort: 'department',
      });
    }
  }

  const cycle = findSupervisorCycle(agents);
  if (cycle) {
    const names = cycle.map(id => allAgentsById.get(id)?.name ?? id);
    issues.push({
      severity: 'error',
      code: 'hierarchy_cycle',
      message: `Hierarquia circular: ${names.join(' → ')}.`,
      nodeKey: nodeKey('agent', cycle[0] ?? ''),
    });
  }

  return {
    view: 'organization',
    scopeId: input.scopeId,
    scopeName: input.scopeName,
    scopeKind: input.scopeKind,
    version: input.version,
    nodes,
    edges,
    issues,
    generatedAt: Date.now(),
  };
}

/** First supervisor cycle found, as agent ids (A → B → A), or null. */
export function findSupervisorCycle(
  agents: ReadonlyArray<Pick<OrganizationalAgentProfile, 'id' | 'supervisorProfileId'>>
): string[] | null {
  const sup = new Map(agents.map(a => [a.id, a.supervisorProfileId]));
  for (const start of sup.keys()) {
    const seen: string[] = [];
    let cur: string | undefined = start;
    while (cur && sup.has(cur)) {
      const at = seen.indexOf(cur);
      if (at >= 0) return [...seen.slice(at), cur];
      seen.push(cur);
      cur = sup.get(cur);
    }
  }
  return null;
}

// ============================================================================
// Workflow view
// ============================================================================

export interface StepContext {
  roles: Map<string, OrganizationalRole>;
  agents: Map<string, OrganizationalAgentProfile>;
  /** Active agents of the workflow's organization */
  scopeAgents: OrganizationalAgentProfile[];
  channelId?: string;
  readiness: (agent: OrganizationalAgentProfile) => AgentReadiness;
}

function stepRole(step: WorkflowStep, ctx: StepContext): OrganizationalRole | undefined {
  if (step.roleId) return ctx.roles.get(step.roleId);
  const agent = step.assigneeProfileId ? ctx.agents.get(step.assigneeProfileId) : undefined;
  return agent?.roleId ? ctx.roles.get(agent.roleId) : undefined;
}

export function stepContracts(
  step: WorkflowStep,
  ctx: StepContext
): { inputs: string[]; outputs: string[] } {
  const role = stepRole(step, ctx);
  return {
    inputs: extractContracts(role?.expectedInputFormat),
    outputs: extractContracts(role?.expectedOutputFormat),
  };
}

/** Topological depth of each step (cycles fall back to order index). */
function stepLevels(steps: WorkflowStep[]): Map<string, number> {
  const byKey = new Map(steps.map(s => [s.key, s]));
  const memo = new Map<string, number>();
  const visit = (key: string, trail: Set<string>): number => {
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    if (trail.has(key)) return 0;
    trail.add(key);
    const step = byKey.get(key);
    const deps = (step?.dependsOnStepKeys ?? []).filter(k => byKey.has(k));
    const level = deps.length === 0 ? 0 : 1 + Math.max(...deps.map(d => visit(d, trail)));
    trail.delete(key);
    memo.set(key, level);
    return level;
  };
  for (const s of steps) visit(s.key, new Set());
  return memo;
}

export function findStepCycle(
  steps: ReadonlyArray<Pick<WorkflowStep, 'key' | 'dependsOnStepKeys'>>
): string[] | null {
  const deps = new Map(steps.map(s => [s.key, s.dependsOnStepKeys]));
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const dfs = (k: string): string[] | null => {
    state.set(k, 'visiting');
    stack.push(k);
    for (const d of deps.get(k) ?? []) {
      if (!deps.has(d)) continue;
      if (state.get(d) === 'visiting') return [...stack.slice(stack.indexOf(d)), d];
      if (!state.has(d)) {
        const found = dfs(d);
        if (found) return found;
      }
    }
    stack.pop();
    state.set(k, 'done');
    return null;
  };
  for (const k of deps.keys()) {
    if (!state.has(k)) {
      const found = dfs(k);
      if (found) return found;
    }
  }
  return null;
}

export function validateWorkflowSteps(
  workflow: WorkflowDefinition,
  ctx: StepContext
): BlueprintValidationIssue[] {
  const issues: BlueprintValidationIssue[] = [];
  const keys = new Set(workflow.steps.map(s => s.key));
  const scopeAgentIds = new Set(ctx.scopeAgents.map(a => a.id));
  const stepKey = (s: WorkflowStep): string => `step:${workflow.id}:${s.key}`;

  if (workflow.steps.length === 0) {
    issues.push({
      severity: 'error',
      code: 'workflow_empty',
      message: 'O workflow não tem etapas.',
    });
  }

  for (const s of workflow.steps) {
    const nk = stepKey(s);
    for (const dep of s.dependsOnStepKeys) {
      if (!keys.has(dep)) {
        issues.push({
          severity: 'error',
          code: 'missing_dependency',
          message: `Etapa "${s.name}" depende de "${dep}", que não existe.`,
          nodeKey: nk,
        });
      }
    }
    if (s.assigneeType === 'agent_profile') {
      const agent = s.assigneeProfileId ? ctx.agents.get(s.assigneeProfileId) : undefined;
      if (!agent) {
        issues.push({
          severity: 'error',
          code: 'missing_assignee',
          message: `Etapa "${s.name}" não tem agente responsável.`,
          nodeKey: nk,
        });
      } else if (!agent.active || !scopeAgentIds.has(agent.id)) {
        issues.push({
          severity: 'error',
          code: 'assignee_out_of_scope',
          message: `Etapa "${s.name}": ${agent.name} está inativo ou em outra organização.`,
          nodeKey: nk,
        });
      } else {
        const ready = ctx.readiness(agent);
        if (!ready.ready) {
          issues.push({
            severity: 'warning',
            code: 'assignee_not_ready',
            message: `Etapa "${s.name}": ${agent.name} — ${ready.status.text}`,
            nodeKey: nk,
          });
        }
      }
    } else {
      const role = s.roleId ? ctx.roles.get(s.roleId) : undefined;
      if (!role || !role.active) {
        issues.push({
          severity: 'error',
          code: 'missing_role',
          message: `Etapa "${s.name}" não tem cargo válido.`,
          nodeKey: nk,
        });
      } else {
        const holders = ctx.scopeAgents.filter(a => a.roleId === role.id);
        if (holders.length === 0) {
          issues.push({
            severity: 'warning',
            code: 'role_without_agent',
            message: `Etapa "${s.name}": nenhum agente desta organização ocupa o cargo "${role.name}".`,
            nodeKey: nk,
          });
        } else if (!holders.some(a => ctx.readiness(a).ready)) {
          issues.push({
            severity: 'warning',
            code: 'role_agents_not_ready',
            message: `Etapa "${s.name}": nenhum agente com o cargo "${role.name}" tem modelo disponível.`,
            nodeKey: nk,
          });
        }
      }
    }
  }

  // Typed data contracts between dependent steps (spec §4.3).
  const byKey = new Map(workflow.steps.map(s => [s.key, s]));
  for (const s of workflow.steps) {
    const needs = stepContracts(s, ctx).inputs;
    if (needs.length === 0) continue;
    const upstream = s.dependsOnStepKeys
      .map(k => byKey.get(k))
      .filter((x): x is WorkflowStep => Boolean(x));
    const declaring = upstream.filter(u => stepContracts(u, ctx).outputs.length > 0);
    if (declaring.length === 0) continue;
    const offered = new Set(declaring.flatMap(u => stepContracts(u, ctx).outputs));
    // Review steps pass the reviewed deliverable through; follow them to the producer.
    for (const u of upstream.filter(u => u.stepType !== 'execution')) {
      for (const k of u.dependsOnStepKeys) {
        const p = byKey.get(k);
        if (p) stepContracts(p, ctx).outputs.forEach(c => offered.add(c));
      }
    }
    if (!needs.some(n => offered.has(n))) {
      issues.push({
        severity: 'error',
        code: 'contract_mismatch',
        message: `Etapa "${s.name}" exige ${needs.join(' ou ')}, mas as etapas anteriores entregam ${[...offered].join(', ')}.`,
        nodeKey: stepKey(s),
      });
    }
  }

  const cycle = findStepCycle(workflow.steps);
  if (cycle) {
    issues.push({
      severity: 'error',
      code: 'workflow_cycle',
      message: `Ciclo entre etapas (${cycle.join(' → ')}). Revisões repetidas usam o limite de revisões da etapa, não uma conexão de volta.`,
    });
  }
  return issues;
}

export function projectWorkflowGraph(
  input: ProjectionInput,
  workflow: WorkflowDefinition
): BlueprintGraph {
  const roleById = new Map(input.roles.map(r => [r.id, r]));
  const agentById = new Map(input.agents.map(a => [a.id, a]));
  const scopeAgents = input.agents.filter(a => a.active && inScope(input.channelId, a.channelId));
  const ctx: StepContext = {
    roles: roleById,
    agents: agentById,
    scopeAgents,
    channelId: input.channelId,
    readiness: input.readiness,
  };
  const levels = stepLevels(workflow.steps);
  const perLevel = new Map<number, number>();
  const issues = validateWorkflowSteps(workflow, ctx);
  const issueByNode = new Map<string, BlueprintValidationIssue[]>();
  for (const i of issues) {
    if (!i.nodeKey) continue;
    issueByNode.set(i.nodeKey, [...(issueByNode.get(i.nodeKey) ?? []), i]);
  }

  const nodes: BlueprintNode[] = workflow.steps.map(s => {
    const key = `step:${workflow.id}:${s.key}`;
    const level = levels.get(s.key) ?? s.orderIndex;
    const row = perLevel.get(level) ?? 0;
    perLevel.set(level, row + 1);
    const contracts = stepContracts(s, ctx);
    const assignee =
      s.assigneeType === 'role'
        ? s.roleId
          ? `Cargo: ${roleById.get(s.roleId)?.name ?? s.roleId}`
          : 'Sem cargo'
        : s.assigneeProfileId
          ? (agentById.get(s.assigneeProfileId)?.name ?? s.assigneeProfileId)
          : 'Sem agente';
    const own = issueByNode.get(key) ?? [];
    const worst = own.find(i => i.severity === 'error') ?? own.find(i => i.severity === 'warning');
    const typeLabel =
      s.stepType === 'review'
        ? 'Revisão'
        : s.stepType === 'supervisor_approval'
          ? 'Aprovação'
          : 'Execução';
    return {
      key,
      kind: 'step' as const,
      entityId: s.key,
      label: s.name,
      subtitle: `${typeLabel} · ${assignee}`,
      ...(worst
        ? {
            status: {
              tone: worst.severity === 'error' ? 'error' : 'warning',
              text: worst.message,
            } as BlueprintNodeStatus,
          }
        : {}),
      ports: stepPorts(contracts.inputs, contracts.outputs),
      ...place(input.layout, key, { x: level * 300, y: row * 150 }),
      badges: [
        ...(s.retryPolicy.maxRevisions > 0 && s.stepType === 'review'
          ? [`até ${s.retryPolicy.maxRevisions} revisões`]
          : []),
      ],
    };
  });

  const edges: BlueprintEdge[] = [];
  const byKey = new Map(workflow.steps.map(s => [s.key, s]));
  for (const s of workflow.steps) {
    for (const dep of s.dependsOnStepKeys) {
      if (!byKey.has(dep)) continue;
      const source = `step:${workflow.id}:${dep}`;
      const target = `step:${workflow.id}:${s.key}`;
      edges.push({
        key: `execution|${source}.next->${target}.after`,
        kind: 'execution',
        source,
        sourcePort: 'next',
        target,
        targetPort: 'after',
        valid: true,
      });
      const up = stepContracts(byKey.get(dep) as WorkflowStep, ctx).outputs;
      const down = stepContracts(s, ctx).inputs;
      if (up.length > 0 && down.length > 0) {
        const shared = up.filter(c => down.includes(c));
        edges.push({
          key: `data|${source}.output->${target}.input`,
          kind: 'data',
          source,
          sourcePort: 'output',
          target,
          targetPort: 'input',
          label: shared.length > 0 ? shared.join(', ') : `${up.join(', ')} ≠ ${down.join(', ')}`,
          valid: shared.length > 0 || byKey.get(dep)?.stepType !== 'execution',
          ...(shared.length === 0
            ? {
                issue: `Contrato incompatível: entrega ${up.join(', ')}, exige ${down.join(', ')}.`,
              }
            : {}),
        });
      }
    }
  }

  return {
    view: 'workflow',
    scopeId: input.scopeId,
    scopeName: input.scopeName,
    scopeKind: input.scopeKind,
    workflowId: workflow.id,
    version: input.version,
    nodes,
    edges,
    issues,
    generatedAt: Date.now(),
  };
}
