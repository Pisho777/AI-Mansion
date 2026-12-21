/**
 * Shared Organizational, Prompt Versioning, Workflow, Handoff, Review, and Schedule Schemas — AI MANSION
 * Strict Zod validation across IPC, local bridge, and main-process repositories.
 */

import { z } from 'zod';

const nonEmptyTrimmed = z.string().trim().min(1);

export const departmentSettingsSchema = z.object({
  maxConcurrentWorkflows: z.number().int().min(1).max(32).optional(),
  defaultPriority: z.enum(['low', 'normal', 'high', 'critical']).optional(),
  allowedWorkspaceRoots: z.array(z.string().trim().min(1)).max(32).optional(),
  requireSupervisorApproval: z.boolean().optional(),
  notes: z.string().max(4000).optional(),
  adminName: z.string().trim().max(80).optional(),
});

export const departmentInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  channelId: z.string().trim().min(1).max(128).optional(),
  name: nonEmptyTrimmed.max(120),
  description: z.string().max(2000).default(''),
  managerProfileId: z.string().trim().min(1).max(128).optional(),
  workflowIds: z.array(z.string().trim().min(1)).max(64).default([]),
  settings: departmentSettingsSchema.default({}),
  active: z.boolean().default(true),
});

export const permissionSetOrgSchema = z.object({
  allowRead: z.array(z.string()).optional(),
  allowWrite: z.array(z.string()).optional(),
  denyPaths: z.array(z.string()).optional(),
  allowCommands: z.array(z.string()).optional(),
  denyCommands: z.array(z.string()).optional(),
  allowDomains: z.array(z.string()).optional(),
  allowPorts: z.array(z.number().int().min(1).max(65535)).optional(),
  denyAllNetwork: z.boolean().optional(),
  allowTools: z.array(z.string()).optional(),
  denyTools: z.array(z.string()).optional(),
});

export const roleExecutionLimitsSchema = z.object({
  maxConcurrentTasks: z.number().int().min(1).max(16).default(1),
  defaultTimeoutMs: z.number().int().min(1000).max(3_600_000).default(120_000),
  maxRevisions: z.number().int().min(0).max(10).default(2),
});

export const agentCapabilityKeySchema = z.enum([
  'streaming',
  'tools',
  'approvals',
  'fileOperations',
  'webSearch',
  'subagents',
  'reasoning',
  'sessionPersistence',
  'cancellation',
]);

export const roleCategorySchema = z.enum(['executor', 'reviewer', 'supervisor', 'hybrid']);

export const organizationalRoleInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  channelId: z.string().trim().min(1).max(128).optional(),
  name: nonEmptyTrimmed.max(120),
  description: z.string().max(2000).default(''),
  roleCategory: roleCategorySchema.optional(),
  responsibilities: z.array(nonEmptyTrimmed.max(500)).max(64).default([]),
  systemInstructions: z.string().max(32_000).default(''),
  requiredCapabilities: z.array(agentCapabilityKeySchema).max(16).optional(),
  requiredSkills: z.array(nonEmptyTrimmed.max(120)).max(64).default([]),
  recommendedSkills: z.array(nonEmptyTrimmed.max(120)).max(64).default([]),
  allowedTools: z.array(nonEmptyTrimmed.max(120)).max(128).default([]),
  farmTools: z.array(nonEmptyTrimmed.max(120)).max(32).optional(),
  permissionBaseline: permissionSetOrgSchema.default({}),
  expectedInputFormat: z.string().max(4000).optional(),
  expectedOutputFormat: z.string().max(4000).optional(),
  completionCriteria: z.array(nonEmptyTrimmed.max(500)).max(32).default([]),
  qualityCriteria: z.array(nonEmptyTrimmed.max(500)).max(32).default([]),
  executionLimits: roleExecutionLimitsSchema.default({
    maxConcurrentTasks: 1,
    defaultTimeoutMs: 120_000,
    maxRevisions: 2,
  }),
  superiorRoleId: z.string().trim().min(1).max(128).optional(),
  substituteRoleIds: z.array(nonEmptyTrimmed.max(128)).max(16).optional(),
  departmentId: z.string().trim().min(1).max(128).optional(),
  isSupervisorRole: z.boolean().optional(),
  canReceiveTasks: z.boolean().optional(),
  canReviewDeliverables: z.boolean().optional(),
  active: z.boolean().default(true),
});

export const agentSessionSettingsSchema = z.object({
  isolateSession: z.boolean().default(true),
  memoryScope: z.enum(['isolated', 'project_only']).default('isolated'),
  maxContextMessages: z.number().int().min(1).max(1000).optional(),
});

export const agentExecutionLimitsSchema = z.object({
  maxConcurrentTasks: z.number().int().min(1).max(16).default(1),
  timeoutMs: z.number().int().min(1000).max(3_600_000).default(120_000),
  maxRetries: z.number().int().min(0).max(10).default(2),
});

export const organizationalAgentInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  channelId: z.string().trim().min(1).max(128).optional(),
  name: nonEmptyTrimmed.max(120),
  description: z.string().max(2000).default(''),
  departmentId: z.string().trim().min(1).max(128).optional(),
  roleId: z.string().trim().min(1).max(128).optional(),
  providerAdapterId: nonEmptyTrimmed.max(64),
  providerConfigId: z.string().trim().min(1).max(128).optional(),
  workingDirectory: z.string().trim().min(1).max(1024).optional(),
  externalAgentId: z.string().trim().min(1).max(128).optional(),
  modelId: z.string().trim().min(1).max(200).optional(),
  systemPrompt: z.string().max(32_000).default(''),
  sessionConfig: agentSessionSettingsSchema.default({
    isolateSession: true,
    memoryScope: 'isolated',
  }),
  skills: z.array(nonEmptyTrimmed.max(120)).max(64).default([]),
  tools: z.array(nonEmptyTrimmed.max(120)).max(128).default([]),
  permissions: permissionSetOrgSchema.default({}),
  supervisorProfileId: z.string().trim().min(1).max(128).optional(),
  executionLimits: agentExecutionLimitsSchema.default({
    maxConcurrentTasks: 1,
    timeoutMs: 120_000,
    maxRetries: 2,
  }),
  availability: z.enum(['available', 'busy', 'offline', 'disabled']).default('available'),
  workstationId: z.string().trim().min(1).max(128).optional(),
  characterId: z.string().trim().min(1).max(128).optional(),
  active: z.boolean().default(true),
});

export const promptScopeSchema = z.enum(['global', 'department', 'role', 'agent']);

export const promptSaveInputSchema = z.object({
  scope: promptScopeSchema,
  targetId: nonEmptyTrimmed.max(128),
  content: nonEmptyTrimmed.max(64_000),
  changeSummary: z.string().trim().max(500).default('Atualização de prompt'),
  author: z.string().trim().min(1).max(120).default('master'),
});

export const promptRestoreInputSchema = z.object({
  versionId: nonEmptyTrimmed.max(128),
  author: z.string().trim().min(1).max(120).default('master'),
  changeSummary: z.string().trim().max(500).optional(),
});

export const workflowStepRetryPolicySchema = z.object({
  maxRetries: z.number().int().min(0).max(10).default(1),
  maxRevisions: z.number().int().min(0).max(10).default(2),
  timeoutMs: z.number().int().min(1000).max(3_600_000).default(120_000),
  onFailure: z.enum(['retry', 'reassign', 'escalate', 'fail']).default('retry'),
  escalateToSupervisor: z.boolean().default(true),
});

export const workflowDeliverableSpecSchema = z.object({
  path: nonEmptyTrimmed.max(500),
  kind: z.enum(['file', 'directory']).optional(),
  required: z.boolean().optional(),
  expectedExtensions: z.array(z.string()).optional(),
  minBytes: z.number().int().nonnegative().optional(),
  description: z.string().optional(),
});

export const workflowStepValidationCommandSchema = z.enum([
  'node_check',
  'tsc_typecheck',
  'eslint_check',
  'prettier_check',
  'vitest_run',
  'python_py_compile',
  'pytest_run',
  'maven_test',
  'doc_check',
  'config_check',
]);

const contractFieldRuleSchema = z.object({
  name: nonEmptyTrimmed.max(120),
  aliases: z.array(nonEmptyTrimmed.max(120)).max(12).optional(),
  minLength: z.number().int().min(1).max(10_000).optional(),
  pattern: z.string().max(500).optional(),
});

/** OPS-AUTO: content contract of a workflow step, checked by the independent validator */
export const stepContractSpecSchema = z.object({
  files: z
    .array(
      z.object({
        path: nonEmptyTrimmed.max(500),
        requiredFields: z.array(contractFieldRuleSchema).max(32).optional(),
        mustContain: z.array(nonEmptyTrimmed.max(200)).max(32).optional(),
        minChars: z.number().int().min(0).max(1_000_000).optional(),
        format: z.enum(['markdown', 'json', 'yaml', 'text']).optional(),
      })
    )
    .max(16)
    .optional(),
  premises: z
    .array(
      z.object({
        id: nonEmptyTrimmed.max(64),
        description: nonEmptyTrimmed.max(1000),
        requiredTerms: z.array(nonEmptyTrimmed.max(200)).max(32).optional(),
        forbiddenTerms: z.array(nonEmptyTrimmed.max(200)).max(32).optional(),
        appliesTo: z.array(nonEmptyTrimmed.max(500)).max(16).optional(),
      })
    )
    .max(32)
    .optional(),
  requiredEvidence: z.array(nonEmptyTrimmed.max(120)).max(16).optional(),
  consistency: z
    .array(
      z.object({
        field: nonEmptyTrimmed.max(120),
        withStepKey: nonEmptyTrimmed.max(64),
        withField: nonEmptyTrimmed.max(120).optional(),
      })
    )
    .max(16)
    .optional(),
  allowedTools: z.array(nonEmptyTrimmed.max(120)).max(64).optional(),
});

export const workflowStepSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Step key must contain only letters, digits, _ or -'),
  name: nonEmptyTrimmed.max(160),
  description: z.string().max(4000).default(''),
  orderIndex: z.number().int().nonnegative(),
  stepType: z.enum(['execution', 'review', 'supervisor_approval']).default('execution'),
  dependsOnStepKeys: z.array(nonEmptyTrimmed.max(64)).max(32).default([]),
  routingCondition: z
    .enum(['always', 'on_upstream_approved', 'on_previous_output_nonempty', 'on_metadata_match'])
    .default('always'),
  conditionKey: z.string().trim().max(128).optional(),
  conditionValue: z.string().max(256).optional(),
  assigneeType: z.enum(['agent_profile', 'role']),
  assigneeProfileId: z.string().trim().min(1).max(128).optional(),
  roleId: z.string().trim().min(1).max(128).optional(),
  substituteProfileIds: z.array(nonEmptyTrimmed.max(128)).max(16).optional(),
  supervisorProfileId: z.string().trim().min(1).max(128).optional(),
  instructions: z.string().max(16_000).default(''),
  entryCriteria: z.array(nonEmptyTrimmed.max(500)).max(32).default([]),
  acceptanceCriteria: z.array(nonEmptyTrimmed.max(500)).max(32).default([]),
  expectedDeliverables: z.array(workflowDeliverableSpecSchema).max(32).optional(),
  validationCommands: z.array(workflowStepValidationCommandSchema).max(16).optional(),
  contract: stepContractSpecSchema.optional(),
  retryPolicy: workflowStepRetryPolicySchema.default({
    maxRetries: 1,
    maxRevisions: 2,
    timeoutMs: 120_000,
    onFailure: 'retry',
    escalateToSupervisor: true,
  }),
});

export const workflowInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  channelId: z.string().trim().min(1).max(128).optional(),
  name: nonEmptyTrimmed.max(160),
  description: z.string().max(2000).default(''),
  departmentId: z.string().trim().min(1).max(128).optional(),
  defaultSupervisorProfileId: z.string().trim().min(1).max(128).optional(),
  isTemplate: z.boolean().default(false),
  active: z.boolean().default(true),
  maxRevisions: z.number().int().min(0).max(10).default(2),
  changelog: z.string().trim().max(500).default('Versão atualizada'),
  createdBy: z.string().trim().min(1).max(120).default('master'),
  steps: z.array(workflowStepSchema).min(1).max(32),
});

export const projectInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  channelId: z.string().trim().min(1).max(128).optional(),
  name: nonEmptyTrimmed.max(160),
  description: z.string().max(4000).default(''),
  objective: nonEmptyTrimmed.max(8000),
  departmentId: z.string().trim().min(1).max(128).optional(),
  supervisorProfileId: z.string().trim().min(1).max(128).optional(),
  workflowId: z.string().trim().min(1).max(128).optional(),
  memberProfileIds: z.array(nonEmptyTrimmed.max(128)).max(64).default([]),
  workspaceRoot: z.string().trim().min(1).max(500).optional(),
  acceptanceCriteria: z.array(nonEmptyTrimmed.max(500)).max(32).default([]),
  status: z
    .enum(['draft', 'active', 'paused', 'completed', 'failed', 'cancelled', 'archived'])
    .default('draft'),
});

export const projectRunStartSchema = z.object({
  projectId: nonEmptyTrimmed.max(128),
  objectiveOverride: z.string().trim().min(1).max(8000).optional(),
  priority: z.enum(['low', 'normal', 'high', 'critical']).default('normal'),
  workflowId: z.string().trim().min(1).max(128).optional(),
  autoExecute: z.boolean().default(true),
});

export const reviewIssueSchema = z.object({
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  description: nonEmptyTrimmed.max(1000),
  requiredChange: nonEmptyTrimmed.max(1000),
});

export const structuredReviewEvaluationSchema = z.object({
  decision: z.enum(['approved', 'rejected', 'revision_requested', 'escalated']),
  summary: nonEmptyTrimmed.max(2000),
  issues: z.array(reviewIssueSchema).max(32).default([]),
  nextAssignee: z.string().trim().min(1).max(128).optional(),
  justification: z.string().trim().max(2000).optional(),
  attempt: z.number().int().min(1).optional(),
});

export const masterReviewSubmissionSchema = z
  .object({
    taskId: nonEmptyTrimmed.max(128),
    decision: z.enum(['approve', 'reject', 'request_revision', 'escalate']),
    summary: nonEmptyTrimmed.max(2000),
    justification: z.string().trim().max(2000).optional(),
    issues: z.array(reviewIssueSchema).max(32).optional(),
    nextAssignee: z.string().trim().min(1).max(128).optional(),
  })
  .superRefine((val, ctx) => {
    if (
      val.decision === 'reject' &&
      (!val.justification || val.justification.trim().length < 3) &&
      val.summary.trim().length < 5
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Justificativa obrigatória ao rejeitar uma entrega.',
      });
    }
  });

export const agendaItemInputSchema = z.object({
  topic: z.string().trim().min(3, 'Escreva o tema do vídeo.').max(160),
  briefing: z.string().trim().max(7000).optional(),
});

export const workScheduleInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  name: nonEmptyTrimmed.max(160),
  description: z.string().max(2000).default(''),
  projectId: z.string().trim().min(1).max(128).optional(),
  workflowId: z.string().trim().min(1).max(128).optional(),
  departmentId: z.string().trim().min(1).max(128).optional(),
  supervisorProfileId: z.string().trim().min(1).max(128).optional(),
  targetProfileId: z.string().trim().min(1).max(128).optional(),
  goalTitle: nonEmptyTrimmed.max(240),
  goalDescription: z.string().max(8000).default(''),
  acceptanceCriteria: z.array(nonEmptyTrimmed.max(500)).max(32).default([]),
  scheduleType: z.enum(['interval', 'daily', 'once']).default('interval'),
  intervalMs: z
    .number()
    .int()
    .min(1000)
    .max(86_400_000 * 30)
    .optional(),
  dailyTimeHHMM: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  runAt: z.number().finite().optional(),
  active: z.boolean().default(true),
  overlapPolicy: z.enum(['skip_if_running', 'queue']).default('skip_if_running'),
});
