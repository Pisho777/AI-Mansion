import { describe, expect, it } from 'vitest';
import type { OrganizationalAgentProfile, WorkflowDefinition, WorkflowStep } from '@shared/types';
import { organizationalAgentInputSchema, workflowInputSchema } from '@shared/schemas/organization';
import {
  FINAL_STEP_KEY,
  buildAgentProfileInput,
  buildLinearWorkflowInput,
  emptyLinearDraft,
  linearDraftFromWorkflow,
  splitEntries,
  splitLines,
  validateLinearWorkflow,
  workPatchFromProfile,
  type LinearWorkflowDraft,
} from '../components/central/team-workflow-model';

function draft(): LinearWorkflowDraft {
  return {
    name: ' Feature com revisão ',
    description: 'dev -> qa -> final',
    maxRevisions: 3,
    steps: [
      { name: 'Implementar', agentProfileId: 'ag_codex', instructions: 'faça' },
      { name: 'Testar', agentProfileId: 'ag_claude', instructions: '' },
    ],
    reviewer: {
      name: 'Aceitar ou recusar',
      agentProfileId: 'ag_hermes',
      instructions: '',
      acceptanceCriteria: ['testes passam', '  '],
    },
  };
}

function asDefinition(id: string, d: LinearWorkflowDraft): WorkflowDefinition {
  const parsed = workflowInputSchema.parse(buildLinearWorkflowInput(d));
  return {
    id,
    name: parsed.name,
    description: parsed.description,
    isTemplate: false,
    active: true,
    currentVersion: 1,
    maxRevisions: parsed.maxRevisions,
    steps: parsed.steps as WorkflowStep[],
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('linear workflow builder (contract §3)', () => {
  it('chains every step to the previous one and ends with a review step', () => {
    const input = buildLinearWorkflowInput(draft());
    expect(input.name).toBe('Feature com revisão');
    expect(input.steps.map(s => s.key)).toEqual(['passo_1', 'passo_2', FINAL_STEP_KEY]);
    expect(input.steps.map(s => s.orderIndex)).toEqual([0, 1, 2]);
    expect(input.steps.map(s => s.dependsOnStepKeys)).toEqual([[], ['passo_1'], ['passo_2']]);
    expect(input.steps.map(s => s.stepType)).toEqual(['execution', 'execution', 'review']);
    expect(input.steps.every(s => s.assigneeType === 'agent_profile')).toBe(true);
    expect(input.steps.map(s => s.assigneeProfileId)).toEqual([
      'ag_codex',
      'ag_claude',
      'ag_hermes',
    ]);
    const final = input.steps[2]!;
    expect(final.acceptanceCriteria).toEqual(['testes passam']);
    expect(final.instructions).toMatch(/Aceite/);
    expect(input.maxRevisions).toBe(3);
    expect(input.id).toBeUndefined();
  });

  it('produces a payload the backend schema accepts', () => {
    expect(workflowInputSchema.safeParse(buildLinearWorkflowInput(draft())).success).toBe(true);
  });

  it('validates what the Master must fill before saving', () => {
    expect(validateLinearWorkflow(draft())).toEqual([]);
    const errors = validateLinearWorkflow(emptyLinearDraft());
    expect(errors).toContain('Dê um nome ao workflow.');
    expect(errors).toContain('Etapa 1: escolha a IA responsável.');
    expect(errors).toContain('Escolha a IA final que aceita ou recusa.');
    expect(validateLinearWorkflow({ ...draft(), steps: [] })).toContain(
      'Adicione pelo menos uma etapa antes da IA final.'
    );
  });

  it('round-trips a saved linear workflow back into the editor', () => {
    const loaded = linearDraftFromWorkflow(asDefinition('wf_1', draft()));
    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe('wf_1');
    expect(loaded!.steps.map(s => s.agentProfileId)).toEqual(['ag_codex', 'ag_claude']);
    expect(loaded!.reviewer.agentProfileId).toBe('ag_hermes');
    expect(buildLinearWorkflowInput(loaded!).id).toBe('wf_1');
  });

  it('refuses to load non-linear workflows into the linear editor', () => {
    const def = asDefinition('wf_2', draft());
    def.steps[2] = { ...def.steps[2]!, dependsOnStepKeys: ['passo_1'] };
    expect(linearDraftFromWorkflow(def)).toBeNull();
    const byRole = asDefinition('wf_3', draft());
    byRole.steps[0] = { ...byRole.steps[0]!, assigneeType: 'role', assigneeProfileId: undefined };
    expect(linearDraftFromWorkflow(byRole)).toBeNull();
  });
});

describe('agent work profile (contract §2)', () => {
  const profile: OrganizationalAgentProfile = {
    id: 'ag_1',
    name: 'Revisor',
    description: 'revisa',
    providerAdapterId: 'prov_x',
    providerConfigId: 'prov_x',
    modelId: 'gpt-x',
    systemPrompt: 'antigo',
    sessionConfig: { isolateSession: true, memoryScope: 'isolated' },
    skills: ['review'],
    tools: ['file_read'],
    permissions: { allowRead: ['D:/a'], allowCommands: ['git'] },
    executionLimits: { maxConcurrentTasks: 2, timeoutMs: 5000, maxRetries: 1 },
    availability: 'available',
    characterId: 'c1',
    active: true,
    createdAt: 1,
    updatedAt: 2,
  };

  it('keeps every existing field and changes only cargo, função, tools and directories', () => {
    const patch = workPatchFromProfile(profile);
    patch.roleId = 'role_qa';
    patch.description = ' QA final ';
    patch.systemPrompt = 'novo';
    patch.tools = ['file_read', 'web_search', 'file_read', ' '];
    patch.denyTools = [];
    patch.workingDirectory = 'D:/proj';
    patch.allowRead = ['D:/proj'];
    patch.allowWrite = ['D:/proj/out'];
    patch.denyPaths = [];
    const input = buildAgentProfileInput(profile, patch);
    expect(input).toMatchObject({
      id: 'ag_1',
      name: 'Revisor',
      roleId: 'role_qa',
      description: 'QA final',
      systemPrompt: 'novo',
      providerConfigId: 'prov_x',
      modelId: 'gpt-x',
      characterId: 'c1',
      workingDirectory: 'D:/proj',
      tools: ['file_read', 'web_search'],
      skills: ['review'],
      executionLimits: { maxConcurrentTasks: 2, timeoutMs: 5000, maxRetries: 1 },
    });
    expect(input.permissions).toEqual({
      allowRead: ['D:/proj'],
      allowWrite: ['D:/proj/out'],
      allowCommands: ['git'],
      allowTools: ['file_read', 'web_search'],
    });
    expect(organizationalAgentInputSchema.safeParse(input).success).toBe(true);
  });

  it('turns empty cargo / directory into undefined so the schema accepts it', () => {
    const patch = { ...workPatchFromProfile(profile), roleId: '', workingDirectory: '  ' };
    const input = buildAgentProfileInput(profile, patch);
    expect(input.roleId).toBeUndefined();
    expect(input.workingDirectory).toBeUndefined();
    expect(organizationalAgentInputSchema.safeParse(input).success).toBe(true);
  });

  it('splits tool lists by comma/line and directories by line only', () => {
    expect(splitEntries('a, b\nc')).toEqual(['a', 'b', 'c']);
    expect(splitLines('D:/x,y\r\n\nD:/z')).toEqual(['D:/x,y', 'D:/z']);
  });
});
