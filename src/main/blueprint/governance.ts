/**
 * Administrative autonomy rules (Blueprint spec §7 and §8).
 * Pure functions: which permissions a batch needs and whether an AI may apply it now.
 * The Master is never checked here; AIs always are, in the backend.
 */

import type {
  AdministrativePermission,
  AutonomyMode,
  BlueprintOperation,
  GovernanceDecision,
  GovernancePolicy,
} from '@shared/types';

/** Need their own approval in every mode (spec §7.3: critical deletes, sensitive permissions). */
export const PROTECTED_PERMISSIONS: ReadonlySet<AdministrativePermission> = new Set([
  'delete_structures',
  'change_permissions',
  'change_budget',
  'external_actions',
]);

/** Additionally protected in "limited" mode (spec §7.2, mode 3 cannot remove structures). */
const LIMITED_MODE_PROTECTED: ReadonlySet<AdministrativePermission> = new Set([
  'delete_agents',
  ...PROTECTED_PERMISSIONS,
]);

const MODEL_FIELDS = ['providerConfigId', 'providerAdapterId', 'modelId'];
const PERMISSION_FIELDS = [
  'permissions',
  'tools',
  'permissionBaseline',
  'allowedTools',
  'farmTools',
];
const HIERARCHY_FIELDS = ['supervisorProfileId', 'departmentId', 'managerProfileId', 'roleId'];

export const PERMISSION_LABELS: Record<AdministrativePermission, string> = {
  create_agents: 'criar agentes',
  edit_agents: 'editar agentes',
  delete_agents: 'excluir agentes',
  create_roles: 'criar cargos',
  create_departments: 'criar departamentos',
  change_hierarchy: 'alterar hierarquia',
  create_workflows: 'criar workflows',
  edit_workflows: 'editar workflows',
  change_models: 'alterar modelos',
  request_tools: 'solicitar ferramentas',
  change_permissions: 'alterar permissões',
  change_budget: 'modificar orçamento',
  delete_structures: 'excluir estruturas',
  external_actions: 'publicar ou executar ações externas',
};

function touches(fields: string[], data: Record<string, unknown>): boolean {
  return fields.some(f => Object.prototype.hasOwnProperty.call(data, f));
}

export function requiredPermissions(ops: BlueprintOperation[]): AdministrativePermission[] {
  const need = new Set<AdministrativePermission>();
  for (const op of ops) {
    switch (op.op) {
      case 'create': {
        const data = op.data as unknown as Record<string, unknown>;
        if (op.entity === 'agent') need.add('create_agents');
        if (op.entity === 'role') need.add('create_roles');
        if (op.entity === 'department') need.add('create_departments');
        if (op.entity === 'workflow') need.add('create_workflows');
        if (op.entity === 'agent' && touches(MODEL_FIELDS, data)) need.add('change_models');
        if (touches(HIERARCHY_FIELDS, data) && op.entity !== 'workflow')
          need.add('change_hierarchy');
        if (touches(['permissions', 'permissionBaseline'], data)) need.add('change_permissions');
        if (touches(['tools', 'allowedTools', 'farmTools'], data)) need.add('request_tools');
        break;
      }
      case 'update':
      case 'restore': {
        const data = op.op === 'update' ? op.patch : op.snapshot;
        if (op.entity === 'agent') need.add('edit_agents');
        if (op.entity === 'role') need.add('create_roles');
        if (op.entity === 'department') need.add('create_departments');
        if (op.entity === 'workflow') need.add('edit_workflows');
        if (touches(MODEL_FIELDS, data)) need.add('change_models');
        if (touches(HIERARCHY_FIELDS, data)) need.add('change_hierarchy');
        if (touches(PERMISSION_FIELDS, data)) {
          need.add(
            touches(['permissions', 'permissionBaseline'], data)
              ? 'change_permissions'
              : 'request_tools'
          );
        }
        if (data.active === false)
          need.add(op.entity === 'agent' ? 'delete_agents' : 'delete_structures');
        break;
      }
      case 'delete':
        need.add(op.entity === 'agent' ? 'delete_agents' : 'delete_structures');
        break;
      case 'connect':
      case 'disconnect':
        need.add(op.workflowId ? 'edit_workflows' : 'change_hierarchy');
        break;
      case 'setOrchestrator':
        need.add('change_hierarchy');
        need.add('change_permissions');
        break;
    }
  }
  return [...need];
}

export interface GovernanceContext {
  /** Agent profile of the acting AI (must belong to the organization) */
  actorAgentId: string;
  actorInScope: boolean;
  /** Agents the AI would create in this batch */
  agentsToCreate: number;
  /** Agents AIs already created in the organization in the last 24 h */
  agentsCreatedToday: number;
  /** Models the batch assigns (checked against allowed/blocked lists) */
  modelsAssigned: string[];
  /** An approval granted by the Master for exactly this batch */
  approved: boolean;
}

export function evaluateGovernance(
  policy: GovernancePolicy,
  ops: BlueprintOperation[],
  ctx: GovernanceContext
): GovernanceDecision {
  const required = requiredPermissions(ops);
  const reasons: string[] = [];

  if (!ctx.actorInScope) {
    return {
      outcome: 'denied',
      required,
      reasons: ['A IA não pertence a esta organização e não pode alterá-la.'],
    };
  }

  const mode: AutonomyMode = policy.agentOverrides?.[ctx.actorAgentId] ?? policy.autonomyMode;
  if (mode === 'disabled') {
    return {
      outcome: 'denied',
      required,
      reasons: ['Autonomia administrativa desativada: a IA só pode sugerir propostas.'],
    };
  }

  const budget = policy.budget;
  if (
    ctx.agentsToCreate > 0 &&
    typeof budget.maxAgentsCreatedPerDay === 'number' &&
    ctx.agentsCreatedToday + ctx.agentsToCreate > budget.maxAgentsCreatedPerDay
  ) {
    return {
      outcome: 'denied',
      required,
      reasons: [
        `Limite de ${budget.maxAgentsCreatedPerDay} agentes criados por IA em 24 h atingido (${ctx.agentsCreatedToday} já criados).`,
      ],
    };
  }
  for (const model of ctx.modelsAssigned) {
    if (budget.blockedModels?.includes(model)) {
      return {
        outcome: 'denied',
        required,
        reasons: [`Modelo "${model}" está proibido nesta organização.`],
      };
    }
    if (
      budget.allowedModels &&
      budget.allowedModels.length > 0 &&
      !budget.allowedModels.includes(model)
    ) {
      return {
        outcome: 'denied',
        required,
        reasons: [`Modelo "${model}" não está na lista de modelos permitidos.`],
      };
    }
  }

  if (mode === 'with_approval') {
    return ctx.approved
      ? { outcome: 'allowed', required, reasons: ['Aprovado pelo Master.'] }
      : {
          outcome: 'needs_approval',
          required,
          reasons: ['Modo com aprovação: o Master precisa aprovar.'],
        };
  }

  const missing = required.filter(p => policy.permissions[p] !== true);
  if (missing.length > 0) {
    return {
      outcome: 'denied',
      required,
      reasons: [`Sem permissão para: ${missing.map(p => PERMISSION_LABELS[p]).join(', ')}.`],
    };
  }

  const protectedSet = mode === 'limited' ? LIMITED_MODE_PROTECTED : PROTECTED_PERMISSIONS;
  const guarded = required.filter(p => protectedSet.has(p));
  if (guarded.length > 0 && !ctx.approved) {
    reasons.push(
      `Ação protegida (${guarded.map(p => PERMISSION_LABELS[p]).join(', ')}) exige aprovação do Master.`
    );
    return { outcome: 'needs_approval', required, reasons };
  }

  return { outcome: 'allowed', required, reasons };
}
