/**
 * Provider quota schemas — AI MANSION
 * Validates every snapshot before it is cached, persisted or sent to the renderer.
 */

import { z } from 'zod';

const percentSchema = z.number().finite().min(0).max(100);
const isoSchema = z.string().refine(value => !Number.isNaN(Date.parse(value)), 'ISO date');

export const quotaProviderIdSchema = z.enum(['claude', 'codex', 'antigravity']);

export const quotaLimitSchema = z
  .object({
    id: z.string().min(1).max(128),
    label: z.string().min(1).max(160),
    scope: z.enum(['account', 'model', 'model_group']),
    groupLabel: z.string().max(160).optional(),
    modelIds: z.array(z.string().min(1).max(160)).max(64).optional(),
    window: z
      .object({
        durationSeconds: z.number().int().positive().optional(),
        type: z.enum(['rolling', 'fixed', 'unknown']).optional(),
      })
      .optional(),
    usedPercent: percentSchema.optional(),
    remainingPercent: percentSchema.optional(),
    used: z.number().finite().nonnegative().optional(),
    limit: z.number().finite().nonnegative().optional(),
    unit: z.string().max(32).optional(),
    resetsAt: isoSchema.optional(),
    inactive: z.boolean().optional(),
    providerSeverity: z.enum(['normal', 'warning', 'critical']).optional(),
    note: z.string().max(400).optional(),
    source: z.enum(['official', 'estimated']),
  })
  .strict()
  .refine(
    limit =>
      limit.usedPercent === undefined ||
      limit.remainingPercent === undefined ||
      Math.abs(limit.usedPercent + limit.remainingPercent - 100) <= 1,
    { message: 'usedPercent and remainingPercent must add up to 100' }
  );

export const quotaPlanSchema = z
  .object({
    name: z.string().max(80).optional(),
    tier: z.string().max(80).optional(),
    source: z.enum(['official', 'unknown']),
  })
  .strict();

export const accountQuotaSnapshotSchema = z
  .object({
    providerId: quotaProviderIdSchema,
    accountId: z.string().min(1).max(128),
    plan: quotaPlanSchema.optional(),
    limits: z.array(quotaLimitSchema).max(64),
    status: z.enum(['available', 'partial', 'unavailable', 'stale', 'error']),
    source: z.string().min(1).max(200),
    lastUpdatedAt: isoSchema.optional(),
    lastAttemptAt: isoSchema.optional(),
    error: z.string().max(400).optional(),
    notes: z.array(z.string().max(400)).max(16).optional(),
  })
  .strict()
  .refine(snapshot => new Set(snapshot.limits.map(l => l.id)).size === snapshot.limits.length, {
    message: 'limit ids must be unique within an account (shared quotas appear once)',
  });

/** Account key as the renderer may send it back to refresh one account */
export const quotaAccountKeySchema = z
  .string()
  .regex(/^(claude|codex|antigravity):(default|home:[a-f0-9]{12})$/, 'conta desconhecida');

export type AccountQuotaSnapshotSchema = z.infer<typeof accountQuotaSnapshotSchema>;
