/**
 * Blueprint Visual Organization — Zod contracts for the IPC boundary.
 * Entity payloads are validated again by the organization schemas when applied.
 */
import { z } from 'zod';

const id = z.string().trim().min(1).max(160);
const coord = z.number().finite().min(-1_000_000).max(1_000_000);
const position = z.object({ x: coord, y: coord });
const entityKind = z.enum(['department', 'role', 'agent', 'workflow']);
const nodeRef = z.object({ nodeKey: id, port: z.string().trim().min(1).max(64) });
const payload = z.record(z.unknown());

export const blueprintOperationSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('create'),
    entity: entityKind,
    data: payload,
    position: position.optional(),
  }),
  z.object({ op: z.literal('update'), entity: entityKind, id, patch: payload }),
  z.object({ op: z.literal('delete'), entity: entityKind, id }),
  z.object({ op: z.literal('restore'), entity: entityKind, id, snapshot: payload }),
  z.object({ op: z.literal('connect'), from: nodeRef, to: nodeRef, workflowId: id.optional() }),
  z.object({ op: z.literal('disconnect'), from: nodeRef, to: nodeRef, workflowId: id.optional() }),
  z.object({ op: z.literal('setOrchestrator'), agentId: id.nullable() }),
]);

export const blueprintApplyRequestSchema = z.object({
  scopeId: id,
  operations: z.array(blueprintOperationSchema).min(1).max(200),
  summary: z.string().max(500).optional(),
  justification: z.string().max(4000).optional(),
  intent: z.enum(['edit', 'undo', 'redo', 'revert', 'restore_version']).optional(),
  approvalId: id.optional(),
});

export const blueprintLayoutUpdateSchema = z.object({
  scopeId: id,
  view: z.string().trim().min(1).max(200).optional(),
  positions: z
    .array(
      z.object({
        nodeKey: id,
        x: coord,
        y: coord,
        width: z.number().positive().max(4000).optional(),
        height: z.number().positive().max(4000).optional(),
        collapsed: z.boolean().optional(),
        groupKey: id.optional(),
      })
    )
    .max(2000),
});

const autonomyMode = z.enum(['disabled', 'with_approval', 'limited', 'advanced']);
const nullableLimit = z.number().nonnegative().max(1e12).nullable().optional();

export const administrativePermissionSchema = z.enum([
  'create_agents',
  'edit_agents',
  'delete_agents',
  'create_roles',
  'create_departments',
  'change_hierarchy',
  'create_workflows',
  'edit_workflows',
  'change_models',
  'request_tools',
  'change_permissions',
  'change_budget',
  'delete_structures',
  'external_actions',
]);

export const governancePolicyInputSchema = z.object({
  scopeId: id,
  autonomyMode: autonomyMode.optional(),
  permissions: z.record(administrativePermissionSchema, z.boolean()).optional(),
  orchestratorProfileId: id.nullable().optional(),
  agentOverrides: z.record(id, autonomyMode).optional(),
  budget: z
    .object({
      maxTokensPerTask: nullableLimit,
      maxCostPerTaskUsd: nullableLimit,
      maxCostPerOrganizationUsd: nullableLimit,
      dailyCostUsd: nullableLimit,
      monthlyCostUsd: nullableLimit,
      maxAgentsCreatedPerDay: nullableLimit,
      maxModelCallsPerDay: nullableLimit,
      maxRetries: nullableLimit,
      maxRevisions: nullableLimit,
      maxDelegationDepth: nullableLimit,
      allowedModels: z.array(z.string().max(200)).max(200).optional(),
      blockedModels: z.array(z.string().max(200)).max(200).optional(),
      preferEconomicalModels: z.boolean().optional(),
      fallbackPolicy: z.enum(['none', 'cheaper_model', 'ask_master']).optional(),
    })
    .optional(),
  /** OPS-AUTO: autonomy level and limits of the Autonomous Operations Manager */
  operations: z
    .object({
      autonomyLevel: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
      supervisorIntervalMs: z.number().int().min(1_000).max(3_600_000).optional(),
      maxRecoveryAttemptsPerTask: z.number().int().min(0).max(20).optional(),
      maxRecoveryDepthPerRun: z.number().int().min(0).max(200).optional(),
      maxTaskWallClockMs: z
        .number()
        .int()
        .min(10_000)
        .max(7 * 24 * 3_600_000)
        .optional(),
      stalePendingMs: z
        .number()
        .int()
        .min(1_000)
        .max(24 * 3_600_000)
        .optional(),
      maxModelCallsPerDay: z.number().int().min(0).max(1_000_000).nullable().optional(),
    })
    .optional(),
});

export type GovernancePolicyInput = z.infer<typeof governancePolicyInputSchema>;
