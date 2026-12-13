/**
 * Deliverable contracts of the Video Production Farm roles (spec §4).
 * Every stage hands over a JSON object validated by one of these schemas; files referenced in a
 * contract are paths RELATIVE to the channel workspace.
 */
import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);
/** Relative path inside the channel workspace (no drive letter, no `..`). */
export const workspaceRelativePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(400)
  .refine(p => !/^[a-zA-Z]:|^[\\/]/.test(p) && !p.split(/[\\/]/).includes('..'), {
    message: 'Caminho precisa ser relativo ao workspace do canal',
  });

export const researchBriefingSchema = z.object({
  contract: z.literal('research_briefing.v1'),
  topic: text(300),
  angle: text(1000),
  audienceFit: text(1000),
  keyPoints: z.array(text(1000)).min(3).max(20),
  sources: z
    .array(
      z.object({
        title: text(300),
        url: z.string().url(),
        publisher: z.string().max(200).optional(),
        supportsClaims: z.array(text(500)).min(1).max(10),
        reliability: z.enum(['primary', 'secondary', 'unverified']),
      })
    )
    .min(1)
    .max(30),
  doubtfulClaims: z.array(z.object({ claim: text(500), reason: text(500) })).max(20),
  suggestedTitles: z.array(text(150)).max(10).default([]),
});

export const videoScriptSchema = z.object({
  contract: z.literal('video_script.v1'),
  title: text(150),
  targetDurationSec: z.number().int().min(10).max(7200),
  estimatedDurationSec: z.number().int().min(5).max(7200),
  hook: text(1000),
  scenes: z
    .array(
      z.object({
        index: z.number().int().min(1),
        purpose: z.enum(['intro', 'development', 'closing']),
        narration: text(4000),
        onScreenText: z.string().max(300).optional(),
        visualNotes: text(1000),
        estimatedSec: z.number().min(1).max(600),
      })
    )
    .min(3)
    .max(80),
  callToAction: z.string().max(500).default(''),
  sourcesUsed: z.array(z.string().url()).max(30).default([]),
});

export const VIDEO_REVIEW_DECISIONS = [
  'APPROVED',
  'REJECTED',
  'REVISION_REQUESTED',
  'ESCALATE_TO_MASTER',
] as const;

export const editorialReviewSchema = z.object({
  contract: z.literal('editorial_review.v1'),
  decision: z.enum(VIDEO_REVIEW_DECISIONS),
  summary: text(2000),
  justification: text(4000),
  issues: z
    .array(
      z.object({
        severity: z.enum(['low', 'medium', 'high', 'critical']),
        location: text(200),
        problem: text(1000),
        requiredChange: text(1000),
      })
    )
    .max(50),
  checkedClaims: z
    .array(
      z.object({
        claim: text(500),
        status: z.enum(['confirmed', 'unsupported', 'contradicted']),
        sourceUrl: z.string().url().optional(),
      })
    )
    .max(50),
});

export const audiovisualPlanSchema = z.object({
  contract: z.literal('audiovisual_plan.v1'),
  pacing: text(1000),
  scenes: z
    .array(
      z.object({
        sceneIndex: z.number().int().min(1),
        durationSec: z.number().min(1).max(600),
        visualType: z.enum(['image', 'video', 'text_card', 'licensed_stock', 'generated']),
        description: text(1000),
        generationPrompt: z.string().max(2000).optional(),
        assetRef: workspaceRelativePathSchema.optional(),
        transition: z.enum(['cut', 'fade', 'crossfade', 'slide', 'zoom']),
      })
    )
    .min(1)
    .max(120),
  requiredAssets: z
    .array(
      z.object({
        id: text(80),
        type: z.enum(['image', 'video', 'audio', 'font']),
        description: text(500),
        source: z.enum(['generate', 'own', 'licensed']),
        license: z.string().max(300).optional(),
      })
    )
    .max(200),
  musicNotes: z.string().max(1000).optional(),
});

export const narrationPackageSchema = z.object({
  contract: z.literal('narration_package.v1'),
  audioFile: workspaceRelativePathSchema,
  durationSec: z.number().positive().max(7200),
  voice: text(120),
  sampleRateHz: z.number().int().min(8000).max(192000),
  textSha256: z.string().regex(/^[a-f0-9]{64}$/),
  pronunciationNotes: z.array(text(300)).max(50).default([]),
});

export const editPackageSchema = z.object({
  contract: z.literal('edit_package.v1'),
  videoFile: workspaceRelativePathSchema,
  subtitlesFile: workspaceRelativePathSchema.optional(),
  durationSec: z.number().positive().max(7200),
  width: z.number().int().min(144).max(7680),
  height: z.number().int().min(144).max(4320),
  fps: z.number().positive().max(120),
  assetsUsed: z.array(workspaceRelativePathSchema).max(500),
  renderLog: workspaceRelativePathSchema,
});

export const thumbnailPackageSchema = z.object({
  contract: z.literal('thumbnail_package.v1'),
  imageFile: workspaceRelativePathSchema,
  width: z.number().int().min(640),
  height: z.number().int().min(360),
  conceptText: text(500),
  legibilityChecked: z.literal(true),
});

export const seoPackageSchema = z.object({
  contract: z.literal('seo_package.v1'),
  titles: z.array(text(100)).min(1).max(5),
  description: text(5000),
  tags: z.array(text(60)).max(30),
  chapters: z
    .array(z.object({ timeSec: z.number().min(0), title: text(100) }))
    .max(50)
    .default([]),
  language: text(16),
  madeForKids: z.boolean(),
});

export const qaReportSchema = z.object({
  contract: z.literal('qa_report.v1'),
  decision: z.enum(VIDEO_REVIEW_DECISIONS),
  checks: z
    .array(
      z.object({
        id: text(60),
        name: text(200),
        passed: z.boolean(),
        measured: z.string().max(300).optional(),
        expected: z.string().max(300).optional(),
        note: z.string().max(1000).optional(),
      })
    )
    .min(1)
    .max(100),
  issues: z.array(text(1000)).max(50),
  summary: text(2000),
});

export const publicationRecordSchema = z.object({
  contract: z.literal('publication_record.v1'),
  platform: z.enum(['youtube']),
  status: z.enum(['awaiting_approval', 'approved', 'published', 'failed']),
  approvedBy: z.literal('master').optional(),
  approvedAt: z.number().int().optional(),
  platformVideoId: z.string().max(64).optional(),
  url: z.string().url().optional(),
  error: z.string().max(2000).optional(),
});

export const VIDEO_DELIVERABLE_CONTRACTS = {
  'research_briefing.v1': researchBriefingSchema,
  'video_script.v1': videoScriptSchema,
  'editorial_review.v1': editorialReviewSchema,
  'audiovisual_plan.v1': audiovisualPlanSchema,
  'narration_package.v1': narrationPackageSchema,
  'edit_package.v1': editPackageSchema,
  'thumbnail_package.v1': thumbnailPackageSchema,
  'seo_package.v1': seoPackageSchema,
  'qa_report.v1': qaReportSchema,
  'publication_record.v1': publicationRecordSchema,
} as const;

export type VideoDeliverableContractId = keyof typeof VIDEO_DELIVERABLE_CONTRACTS;

/** Map farm review decisions onto the existing review_decisions vocabulary. */
export function toReviewDecisionStatus(
  decision: (typeof VIDEO_REVIEW_DECISIONS)[number]
): 'approved' | 'rejected' | 'revision_requested' | 'escalated' {
  switch (decision) {
    case 'APPROVED':
      return 'approved';
    case 'REJECTED':
      return 'rejected';
    case 'REVISION_REQUESTED':
      return 'revision_requested';
    default:
      return 'escalated';
  }
}

/**
 * Extract and validate a contract from an agent's raw answer (the JSON may be wrapped in prose
 * or a ```json fence). Returns the first issue on failure so the reviewer can ask for a fix.
 */
export function parseVideoDeliverable(
  contractId: VideoDeliverableContractId,
  raw: string
): { ok: true; value: unknown } | { ok: false; error: string } {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced?.[1] ?? raw).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return { ok: false, error: 'Nenhum objeto JSON encontrado' };
  let json: unknown;
  try {
    json = JSON.parse(candidate.slice(start, end + 1));
  } catch (err) {
    return { ok: false, error: `JSON inválido: ${(err as Error).message}` };
  }
  const result = VIDEO_DELIVERABLE_CONTRACTS[contractId].safeParse(json);
  if (!result.success) {
    const issue = result.error.issues[0];
    return {
      ok: false,
      error: `${issue && issue.path.length > 0 ? issue.path.join('.') : 'raiz'}: ${issue?.message ?? 'inválido'}`,
    };
  }
  return { ok: true, value: result.data };
}
