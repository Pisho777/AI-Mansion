/**
 * Pure model for the "IAs & Workflows" Central tab (contrato-sessoes-workflows §2 and §3).
 * Builds the payloads the existing org IPC expects; no new protocol, no React, testable.
 */
import type {
  OrganizationalAgentInput,
  OrganizationalAgentProfile,
  PermissionSet,
  WorkflowDefinition,
  WorkflowInput,
  WorkflowStepInput,
} from '@shared/types';

// ---------------------------------------------------------------------------
// Linear workflow: AI X finishes -> AI Y -> ... -> final AI accepts or refuses
// ---------------------------------------------------------------------------

export interface LinearStepDraft {
  name: string;
  agentProfileId: string;
  instructions: string;
}

export interface LinearReviewerDraft extends LinearStepDraft {
  acceptanceCriteria: string[];
}

export interface LinearWorkflowDraft {
  id?: string;
  name: string;
  description: string;
  /** Execution steps, in order. Each one depends on the previous. */
  steps: LinearStepDraft[];
  /** Final AI: a `review` step that accepts (approved) or refuses (rejected). */
  reviewer: LinearReviewerDraft;
  maxRevisions: number;
}

export const FINAL_STEP_KEY = 'final';

export const DEFAULT_REVIEW_INSTRUCTIONS =
  'Avalie a entrega da etapa anterior contra os critérios de aceite. Aceite se estiver correta; ' +
  'recuse explicando o motivo; peça revisão se der para corrigir.';

export function executionStepKey(index: number): string {
  return `passo_${index + 1}`;
}

export function emptyLinearDraft(): LinearWorkflowDraft {
  return {
    name: '',
    description: '',
    steps: [{ name: 'Executar', agentProfileId: '', instructions: '' }],
    reviewer: {
      name: 'Aceitar ou recusar',
      agentProfileId: '',
      instructions: DEFAULT_REVIEW_INSTRUCTIONS,
      acceptanceCriteria: [],
    },
    maxRevisions: 2,
  };
}

/** Problems that would make the backend refuse the workflow, in Portuguese for the Master. */
export function validateLinearWorkflow(draft: LinearWorkflowDraft): string[] {
  const errors: string[] = [];
  if (!draft.name.trim()) errors.push('Dê um nome ao workflow.');
  if (draft.steps.length === 0) errors.push('Adicione pelo menos uma etapa antes da IA final.');
  draft.steps.forEach((step, idx) => {
    if (!step.agentProfileId) errors.push(`Etapa ${idx + 1}: escolha a IA responsável.`);
  });
  if (!draft.reviewer.agentProfileId) errors.push('Escolha a IA final que aceita ou recusa.');
  if (draft.steps.length + 1 > 32) errors.push('Máximo de 32 etapas por workflow.');
  return errors;
}

/**
 * Turns the linear draft into a `WorkflowInput` (contract §3): ordered steps, each depending on
 * the previous one, all assigned to an agent profile, the last one a `review` step.
 */
export function buildLinearWorkflowInput(draft: LinearWorkflowDraft): WorkflowInput {
  const revisions = Math.max(0, Math.min(10, Math.trunc(draft.maxRevisions) || 0));
  const steps: WorkflowStepInput[] = draft.steps.map((step, idx) => ({
    key: executionStepKey(idx),
    name: step.name.trim() || `Etapa ${idx + 1}`,
    orderIndex: idx,
    stepType: 'execution',
    assigneeType: 'agent_profile',
    assigneeProfileId: step.agentProfileId,
    dependsOnStepKeys: idx === 0 ? [] : [executionStepKey(idx - 1)],
    instructions: step.instructions.trim(),
  }));
  const lastKey = steps.length > 0 ? steps[steps.length - 1]!.key : undefined;
  const criteria = draft.reviewer.acceptanceCriteria.map(c => c.trim()).filter(c => c.length > 0);
  steps.push({
    key: FINAL_STEP_KEY,
    name: draft.reviewer.name.trim() || 'Aceitar ou recusar',
    orderIndex: steps.length,
    stepType: 'review',
    assigneeType: 'agent_profile',
    assigneeProfileId: draft.reviewer.agentProfileId,
    dependsOnStepKeys: lastKey ? [lastKey] : [],
    instructions: draft.reviewer.instructions.trim() || DEFAULT_REVIEW_INSTRUCTIONS,
    acceptanceCriteria: criteria,
    retryPolicy: { maxRevisions: revisions },
  });

  return {
    ...(draft.id ? { id: draft.id } : {}),
    name: draft.name.trim(),
    description: draft.description.trim(),
    active: true,
    maxRevisions: revisions,
    changelog: draft.id ? 'Editado no construtor linear' : 'Criado no construtor linear',
    createdBy: 'master',
    steps,
  };
}

/**
 * Loads a saved workflow back into the linear editor, or returns null when it is not a simple
 * chain (branches, roles as assignee…): those stay editable in Organização → Workflows (DAG).
 */
export function linearDraftFromWorkflow(wf: WorkflowDefinition): LinearWorkflowDraft | null {
  const ordered = [...wf.steps].sort((a, b) => a.orderIndex - b.orderIndex);
  if (ordered.length < 2) return null;
  for (let i = 0; i < ordered.length; i += 1) {
    const step = ordered[i]!;
    if (step.assigneeType !== 'agent_profile' || !step.assigneeProfileId) return null;
    const expectedDeps = i === 0 ? [] : [ordered[i - 1]!.key];
    if (
      step.dependsOnStepKeys.length !== expectedDeps.length ||
      step.dependsOnStepKeys.some((k, j) => k !== expectedDeps[j])
    ) {
      return null;
    }
    const isLast = i === ordered.length - 1;
    if (isLast && step.stepType === 'execution') return null;
    if (!isLast && step.stepType !== 'execution') return null;
  }
  const final = ordered[ordered.length - 1]!;
  return {
    id: wf.id,
    name: wf.name,
    description: wf.description,
    maxRevisions: wf.maxRevisions,
    steps: ordered.slice(0, -1).map(s => ({
      name: s.name,
      agentProfileId: s.assigneeProfileId ?? '',
      instructions: s.instructions,
    })),
    reviewer: {
      name: final.name,
      agentProfileId: final.assigneeProfileId ?? '',
      instructions: final.instructions,
      acceptanceCriteria: [...final.acceptanceCriteria],
    },
  };
}

// ---------------------------------------------------------------------------
// Agent work profile: Cargo, Função, Ferramentas, Diretórios (contract §2)
// ---------------------------------------------------------------------------

export interface AgentWorkPatch {
  roleId: string;
  /** Função (short description shown everywhere) */
  description: string;
  /** Função instructions (system prompt of the agent) */
  systemPrompt: string;
  /** Ferramentas habilitadas */
  tools: string[];
  denyTools: string[];
  /** Diretório principal */
  workingDirectory: string;
  allowRead: string[];
  allowWrite: string[];
  denyPaths: string[];
}

export function workPatchFromProfile(profile: OrganizationalAgentProfile): AgentWorkPatch {
  return {
    roleId: profile.roleId ?? '',
    description: profile.description,
    systemPrompt: profile.systemPrompt,
    tools: [...profile.tools],
    denyTools: [...(profile.permissions.denyTools ?? [])],
    workingDirectory: profile.workingDirectory ?? '',
    allowRead: [...(profile.permissions.allowRead ?? [])],
    allowWrite: [...(profile.permissions.allowWrite ?? [])],
    denyPaths: [...(profile.permissions.denyPaths ?? [])],
  };
}

function cleanList(list: string[]): string[] | undefined {
  const out = Array.from(new Set(list.map(v => v.trim()).filter(v => v.length > 0)));
  return out.length > 0 ? out : undefined;
}

function optional(value: string | undefined): string | undefined {
  const v = value?.trim();
  return v ? v : undefined;
}

/**
 * `org.saveAgent` replaces the whole profile (no server-side merge), so the input carries every
 * existing field and only the work fields change. Empty strings become undefined because the
 * schema refuses empty optional ids.
 */
export function buildAgentProfileInput(
  profile: OrganizationalAgentProfile,
  patch: AgentWorkPatch
): OrganizationalAgentInput {
  const tools = cleanList(patch.tools) ?? [];
  const permissions: PermissionSet = { ...profile.permissions };
  const setList = (
    key: 'allowRead' | 'allowWrite' | 'denyPaths' | 'allowTools' | 'denyTools',
    list: string[]
  ) => {
    const cleaned = cleanList(list);
    if (cleaned) permissions[key] = cleaned;
    else delete permissions[key];
  };
  setList('allowRead', patch.allowRead);
  setList('allowWrite', patch.allowWrite);
  setList('denyPaths', patch.denyPaths);
  setList('allowTools', tools);
  setList('denyTools', patch.denyTools);

  return {
    id: profile.id,
    name: profile.name,
    description: patch.description.trim(),
    departmentId: optional(profile.departmentId),
    roleId: optional(patch.roleId),
    providerAdapterId: profile.providerAdapterId,
    providerConfigId: optional(profile.providerConfigId),
    workingDirectory: optional(patch.workingDirectory),
    externalAgentId: optional(profile.externalAgentId),
    modelId: optional(profile.modelId),
    systemPrompt: patch.systemPrompt,
    sessionConfig: profile.sessionConfig,
    skills: profile.skills,
    tools,
    permissions,
    supervisorProfileId: optional(profile.supervisorProfileId),
    executionLimits: profile.executionLimits,
    availability: profile.availability,
    workstationId: optional(profile.workstationId),
    characterId: optional(profile.characterId),
    active: profile.active,
  };
}

/** Splits tool names (one per line or comma separated) into a clean list. */
export function splitEntries(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map(v => v.trim())
    .filter(v => v.length > 0);
}

/** Splits directories: one per line only (a path may contain commas). */
export function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(v => v.trim())
    .filter(v => v.length > 0);
}
