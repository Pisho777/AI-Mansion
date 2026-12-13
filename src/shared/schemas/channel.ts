import { z } from 'zod';

const trimmed = (max: number) => z.string().trim().min(1).max(max);
const hexColour = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor precisa estar em #RRGGBB');

export const channelSlugSchema = z
  .string()
  .trim()
  .min(3)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug: letras minúsculas, números e hífens');

export const channelInputSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  name: trimmed(120),
  slug: channelSlugSchema.optional(),
  description: z.string().max(4000).default(''),
  status: z.enum(['active', 'paused', 'archived']).default('active'),
  settings: z
    .object({
      niche: z.string().max(500).default(''),
      targetAudience: z.string().max(1000).default(''),
      brand: z
        .object({
          voiceAndTone: z.string().max(2000).default(''),
          visualIdentity: z.string().max(2000).default(''),
          palette: z.array(hexColour).max(12).default([]),
          language: z.string().trim().min(2).max(16).default('pt-BR'),
        })
        .default({}),
      editorial: z
        .object({
          rules: z.array(trimmed(500)).max(64).default([]),
          forbiddenTopics: z.array(trimmed(200)).max(64).default([]),
          targetDurationSec: z.number().int().min(10).max(7200).default(480),
          format: z.enum(['long_16x9', 'short_9x16']).default('long_16x9'),
        })
        .default({}),
      goals: z
        .object({
          videosPerWeek: z.number().int().min(0).max(100).default(0),
          maxConcurrentProductions: z.number().int().min(1).max(10).default(1),
        })
        .default({}),
      publishing: z
        .object({
          platform: z.enum(['none', 'youtube']).default('none'),
          requireHumanApproval: z.boolean().default(true),
          autoPublishAuthorization: z
            .object({
              authorizedBy: z.literal('master'),
              authorizedAt: z.number().int().positive(),
              note: trimmed(500),
            })
            .optional(),
          defaultVisibility: z.enum(['private', 'unlisted', 'public']).default('private'),
        })
        .default({}),
    })
    .default({}),
});

export const channelKnowledgeInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  kind: z.enum(['memory', 'reference', 'style_guide', 'source', 'lesson']),
  title: trimmed(200),
  content: trimmed(16_000),
  sourceRef: z.string().trim().min(1).max(2000).optional(),
  pinned: z.boolean().default(false),
  createdBy: trimmed(120).default('master'),
});

export const channelToolConfigSchema = z.record(
  z.string().trim().min(1).max(64),
  z.union([z.string().max(1000), z.number(), z.boolean()])
);
