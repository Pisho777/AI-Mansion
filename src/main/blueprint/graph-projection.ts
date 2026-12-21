/**
 * Blueprint graph projection — pure functions.
 * Turns persisted organization entities into nodes, typed ports, edges and validation issues.
 * Nothing here is stored: edges are read from entity fields (see connection rules).
 */

import { BLUEPRINT_NO_DEPARTMENT } from '@shared/types/blueprint';
import type {
  BlueprintDepartmentTab,
  BlueprintEdge,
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

/**
 * Organization view (UI-SIMPLE-01). The drawing has no hierarchy wires: the overview shows the
 * organization, its CEO and its departments; a department tab shows that department's
 * orchestrator and agents. Being inside a department is what makes an agent belong to it, and
 * its supervisor is that department's orchestrator (kept in sync by the Blueprint service).
 * Roles are a field of the agent card, workflows live in Tarefas.
 *
 * @param focusDepartmentId undefined = overview; a department id or BLUEPRINT_NO_DEPARTMENT = tab
 */
export function projectOrganizationGraph(
  input: ProjectionInput,
  focusDepartmentId?: string
): BlueprintGraph {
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
  const workflows = input.workflows.filter(w => w.active && inScope(channelId, w.channelId));
  const ceo =
    input.orchestratorProfileId && agentIds.has(input.orchestratorProfileId)
      ? input.orchestratorProfileId
      : undefined;
  const orchestratorOf = (d: Department): OrganizationalAgentProfile | undefined =>
    d.managerProfileId && agentIds.has(d.managerProfileId)
      ? allAgentsById.get(d.managerProfileId)
      : undefined;
  const membersOf = (deptId: string): OrganizationalAgentProfile[] =>
    agents.filter(a =>
      deptId === BLUEPRINT_NO_DEPARTMENT
        ? a.id !== ceo &&
          !departments.some(d => d.managerProfileId === a.id) &&
          (!a.departmentId || !deptIds.has(a.departmentId))
        : a.departmentId === deptId ||
          departments.find(d => d.id === deptId)?.managerProfileId === a.id
    );

  // ---- validation (whole organization, shown on every tab) ------------------
  for (const a of agents) {
    const key = nodeKey('agent', a.id);
    if (!input.readiness(a).ready) {
      issues.push({
        severity: 'warning',
        code: 'agent_not_ready',
        message: `${a.name}: ${input.readiness(a).status.text}`,
        nodeKey: key,
      });
    }
    if (a.departmentId && !deptIds.has(a.departmentId)) {
      const dept = deptById.get(a.departmentId);
      issues.push({
        severity: 'warning',
        code: 'broken_department',
        message: `${a.name}: o departamento ${dept ? `"${dept.name}" está inativo` : 'indicado não existe'}.`,
        nodeKey: key,
      });
    }
    if (a.roleId && !roleById.get(a.roleId)?.active) {
      issues.push({
        severity: 'warning',
        code: 'broken_role',
        message: `${a.name}: o cargo indicado está inativo ou não existe.`,
        nodeKey: key,
      });
    }
  }
  for (const d of departments) {
    const key = nodeKey('department', d.id);
    const members = agents.filter(a => a.departmentId === d.id);
    if (members.length === 0) {
      issues.push({
        severity: 'info',
        code: 'department_empty',
        message: `Departamento "${d.name}" ainda não tem funcionários.`,
        nodeKey: key,
      });
    }
    if (d.managerProfileId && !agentIds.has(d.managerProfileId)) {
      issues.push({
        severity: 'warning',
        code: 'broken_manager',
        message: `Departamento "${d.name}": o orquestrador está inativo ou em outra organização.`,
        nodeKey: key,
      });
    } else if (!d.managerProfileId) {
      issues.push({
        severity: 'info',
        code: 'department_without_orchestrator',
        message: `Departamento "${d.name}" ainda não tem orquestrador: escolha um nas propriedades.`,
        nodeKey: key,
      });
    }
    // One holder per role in a department: a warning, never a block (the person may want two
    // animators to split the work).
    const byRole = new Map<string, OrganizationalAgentProfile[]>();
    for (const a of members) {
      if (!a.roleId || a.id === d.managerProfileId) continue;
      byRole.set(a.roleId, [...(byRole.get(a.roleId) ?? []), a]);
    }
    for (const [roleId, holders] of byRole) {
      if (holders.length < 2) continue;
      const roleName = roleById.get(roleId)?.name ?? 'cargo';
      issues.push({
        severity: 'warning',
        code: 'duplicate_role_in_department',
        message: `"${d.name}" tem ${holders.length} agentes com o cargo "${roleName}" (${holders
          .map(h => h.name)
          .join(', ')}). Tudo bem se for para dividir o trabalho.`,
        nodeKey: nodeKey('agent', holders[0]!.id),
      });
    }
  }
  for (const w of workflows) {
    const problems = validateWorkflowSteps(w, {
      roles: roleById,
      agents: allAgentsById,
      scopeAgents: agents,
      channelId,
      readiness: input.readiness,
    }).filter(p => p.severity === 'error').length;
    if (problems > 0) {
      issues.push({
        severity: 'error',
        code: 'workflow_invalid',
        message: `Workflow "${w.name}" tem ${problems} problema(s); abra-o em Tarefas › Workflows.`,
      });
    }
  }
  if (!ceo) {
    issues.push({
      severity: 'info',
      code: 'no_orchestrator',
      message:
        'Ligue um agente à saída "CEO" da organização: ele fica acima de todos os departamentos.',
      nodeKey: `organization:${input.scopeId}`,
    });
  }

  // ---- tabs -------------------------------------------------------------------
  const departmentTabs: BlueprintDepartmentTab[] = departments.map(d => ({
    id: d.id,
    name: d.name,
    members: membersOf(d.id).length,
    ...(orchestratorOf(d) ? { orchestratorName: orchestratorOf(d)!.name } : {}),
  }));
  const loose = membersOf(BLUEPRINT_NO_DEPARTMENT);
  if (loose.length > 0) {
    departmentTabs.push({
      id: BLUEPRINT_NO_DEPARTMENT,
      name: 'Sem departamento',
      members: loose.length,
    });
  }

  const agentNode = (
    a: OrganizationalAgentProfile,
    fallback: { x: number; y: number },
    extra: Partial<BlueprintNode> = {}
  ): BlueprintNode => {
    const key = nodeKey('agent', a.id);
    const role = a.roleId ? roleById.get(a.roleId)?.name : undefined;
    const model = a.modelId === 'auto' ? 'automático' : (a.modelId ?? 'padrão da conta');
    return {
      key,
      kind: 'agent',
      entityId: a.id,
      label: a.name,
      subtitle: agentSubtitle(a, roleById),
      status: input.readiness(a).status,
      ports: [],
      ...place(layout, key, fallback),
      fields: [
        { label: 'Cargo', value: role ?? 'sem cargo' },
        { label: 'Modelo', value: model },
      ],
      ...(a.departmentId ? { departmentId: a.departmentId } : {}),
      ...(a.characterId ? { badges: ['Personagem 3D'] } : {}),
      ...extra,
    };
  };

  const base = {
    view: 'organization' as const,
    scopeId: input.scopeId,
    scopeName: input.scopeName,
    scopeKind: input.scopeKind,
    version: input.version,
    departmentTabs,
    generatedAt: Date.now(),
  };

  // ---- one department ---------------------------------------------------------
  if (focusDepartmentId !== undefined) {
    const dept = deptById.get(focusDepartmentId);
    const orchestrator = dept ? orchestratorOf(dept) : undefined;
    const COLS = 3;
    const CARD_W = 300;
    const CARD_H = 170;
    if (dept && deptIds.has(dept.id)) {
      const key = nodeKey('department', dept.id);
      nodes.push({
        key,
        kind: 'department',
        entityId: dept.id,
        label: dept.name,
        subtitle: `${membersOf(dept.id).length} funcionário(s)`,
        ports: [],
        ...place(layout, key, { x: 0, y: 0 }),
        fields: [
          { label: 'Funcionários', value: String(membersOf(dept.id).length) },
          {
            label: 'Responsável',
            value: orchestrator ? `${orchestrator.name} (automático)` : 'sem orquestrador',
          },
        ],
        departmentId: dept.id,
      });
    }
    if (orchestrator && dept) {
      nodes.push(
        agentNode(
          orchestrator,
          { x: 0, y: 200 },
          {
            kind: 'orchestrator',
            heading: 'Orquestrador',
            subtitle: 'Orquestrador do departamento',
            departmentId: dept.id,
            fields: [
              { label: 'ADM', value: (dept.settings.adminName?.trim() ?? '') || 'Você' },
              {
                label: 'Modelo',
                value:
                  orchestrator.modelId === 'auto'
                    ? 'automático'
                    : (orchestrator.modelId ?? 'padrão da conta'),
              },
            ],
          }
        )
      );
    }
    const workers = membersOf(focusDepartmentId).filter(a => a.id !== orchestrator?.id);
    workers
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((a, i) => {
        nodes.push(
          agentNode(a, {
            x: (i % COLS) * CARD_W,
            y: 400 + Math.floor(i / COLS) * CARD_H,
          })
        );
      });
    return {
      ...base,
      departmentId: focusDepartmentId,
      nodes,
      edges,
      issues: issues.filter(
        i => !i.nodeKey || nodes.some(n => n.key === i.nodeKey) || i.code === 'workflow_invalid'
      ),
    };
  }

  // ---- overview: organization, CEO, departments ---------------------------------
  const orgKey = `organization:${input.scopeId}`;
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
    ports: [{ ...NODE_PORTS.organization[0]!, label: 'CEO' }],
    ...place(layout, orgKey, { x: 0, y: 0 }),
    badges: [`${agents.length} agentes`, `${departments.length} departamentos`],
  });
  if (ceo) {
    const a = allAgentsById.get(ceo)!;
    nodes.push(
      agentNode(
        a,
        { x: 0, y: 180 },
        {
          kind: 'orchestrator',
          heading: 'CEO',
          subtitle: 'Acima de todos os departamentos',
          ports: NODE_PORTS.orchestrator.filter(p => p.id === 'supervisor'),
          fields: [
            { label: 'Papel', value: 'Define a personalidade das IAs' },
            {
              label: 'Modelo',
              value: a.modelId === 'auto' ? 'automático' : (a.modelId ?? 'padrão da conta'),
            },
          ],
        }
      )
    );
    edges.push({
      key: `hierarchy|${orgKey}.orchestrator->${nodeKey('agent', ceo)}.supervisor`,
      kind: 'hierarchy',
      source: orgKey,
      sourcePort: 'orchestrator',
      target: nodeKey('agent', ceo),
      targetPort: 'supervisor',
      valid: true,
    });
  }
  const COL = 320;
  departments.forEach((d, i) => {
    const key = nodeKey('department', d.id);
    const orchestrator = orchestratorOf(d);
    nodes.push({
      key,
      kind: 'department',
      entityId: d.id,
      label: d.name,
      subtitle:
        d.channelId !== undefined || !channelId
          ? `${membersOf(d.id).length} funcionário(s)`
          : 'Departamento compartilhado',
      ports: [],
      ...place(layout, key, { x: i * COL, y: 380 }),
      fields: [
        { label: 'Funcionários', value: String(membersOf(d.id).length) },
        {
          label: 'Orquestrador',
          value: orchestrator ? orchestrator.name : 'sem orquestrador',
        },
      ],
      departmentId: d.id,
    });
  });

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

  return { ...base, nodes, edges, issues };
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
