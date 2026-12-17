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

// ---------------------------------------------------------------------------
// Tool requests (FARM-E): an agent never claims to have produced a file. It emits one of these
// requests; the farm media layer executes the real tool inside the channel workspace and answers
// with the matching *_package contract built from the actual file.
// ---------------------------------------------------------------------------

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor no formato #rrggbb');

export const narrationRequestSchema = z.object({
  contract: z.literal('narration_request.v1'),
  /** Exact narration text (approved script); hashed into the package */
  text: text(20_000),
  voice: z.string().trim().max(120).optional(),
  /** SAPI rate, -10..10 */
  rate: z.number().int().min(-10).max(10).default(0),
  outFile: workspaceRelativePathSchema.refine(p => /\.wav$/i.test(p), {
    message: 'A narração é gravada em .wav',
  }),
  pronunciationNotes: z.array(text(300)).max(50).default([]),
});

export const editRequestSchema = z.object({
  contract: z.literal('edit_request.v1'),
  width: z.number().int().min(144).max(3840).default(1920),
  height: z.number().int().min(144).max(2160).default(1080),
  fps: z.number().positive().max(60).default(30),
  narrationFile: workspaceRelativePathSchema,
  scenes: z
    .array(
      z
        .object({
          /** Existing image in the workspace (generated or licensed asset) */
          image: workspaceRelativePathSchema.optional(),
          /** Or a text card rendered by the farm (requires farm.image.pillow) */
          card: z
            .object({
              title: text(60),
              subtitle: z.string().trim().max(80).optional(),
              backgroundColor: hexColor.default('#101828'),
              textColor: hexColor.default('#ffffff'),
              accentColor: hexColor.default('#f5b301'),
            })
            .optional(),
          durationSec: z.number().min(0.5).max(600),
        })
        .refine(s => Boolean(s.image) !== Boolean(s.card), {
          message: 'Cada cena tem exatamente uma imagem ou um cartão',
        })
    )
    .min(1)
    .max(120),
  captions: z
    .array(
      z.object({
        text: text(300),
        startSec: z.number().min(0),
        durationSec: z.number().min(0.3).max(30),
      })
    )
    .max(2000)
    .default([]),
  burnCaptions: z.boolean().default(true),
  loudnessLufs: z.number().min(-30).max(-5).default(-14),
  outFile: workspaceRelativePathSchema.refine(p => /\.mp4$/i.test(p), {
    message: 'O vídeo final é exportado em .mp4',
  }),
});

export const thumbnailRequestSchema = z.object({
  contract: z.literal('thumbnail_request.v1'),
  title: text(60),
  subtitle: z.string().trim().max(80).optional(),
  background: workspaceRelativePathSchema.optional(),
  backgroundColor: hexColor.default('#101828'),
  textColor: hexColor.default('#ffffff'),
  accentColor: hexColor.default('#f5b301'),
  width: z.number().int().min(640).max(3840).default(1280),
  height: z.number().int().min(360).max(2160).default(720),
  conceptText: text(500),
  outFile: workspaceRelativePathSchema.refine(p => /\.(png|jpg|jpeg)$/i.test(p), {
    message: 'A thumbnail é exportada em .png ou .jpg',
  }),
});

export const imageRequestSchema = z.object({
  contract: z.literal('image_request.v1'),
  images: z
    .array(
      z.object({
        /** Prompt sent to the image generator; no real people, logos or copyrighted characters */
        prompt: text(2000),
        aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:3']).default('16:9'),
        outFile: workspaceRelativePathSchema.refine(p => /\.(png|jpg|jpeg|webp)$/i.test(p), {
          message: 'Imagem em .png, .jpg ou .webp',
        }),
      })
    )
    .min(1)
    .max(12),
});

export const FARM_TOOL_REQUEST_CONTRACTS = {
  'narration_request.v1': narrationRequestSchema,
  'edit_request.v1': editRequestSchema,
  'thumbnail_request.v1': thumbnailRequestSchema,
  'image_request.v1': imageRequestSchema,
} as const;

export type FarmToolRequestContractId = keyof typeof FARM_TOOL_REQUEST_CONTRACTS;
export type NarrationRequest = z.infer<typeof narrationRequestSchema>;
export type EditRequest = z.infer<typeof editRequestSchema>;
export type ThumbnailRequest = z.infer<typeof thumbnailRequestSchema>;
export type ImageRequest = z.infer<typeof imageRequestSchema>;

/** Find a tool request in an agent's answer, if it contains one. */
export function parseFarmToolRequest(
  raw: string
):
  | { found: false }
  | { found: true; ok: true; contract: FarmToolRequestContractId; value: unknown }
  | { found: true; ok: false; contract: FarmToolRequestContractId; error: string } {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced?.[1] ?? raw).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return { found: false };
  let json: unknown;
  try {
    json = JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return { found: false };
  }
  const contract = (json as { contract?: unknown }).contract;
  if (typeof contract !== 'string' || !(contract in FARM_TOOL_REQUEST_CONTRACTS)) {
    return { found: false };
  }
  const id = contract as FarmToolRequestContractId;
  const result = FARM_TOOL_REQUEST_CONTRACTS[id].safeParse(json);
  if (!result.success) {
    const issue = result.error.issues[0];
    return {
      found: true,
      ok: false,
      contract: id,
      error: `${issue && issue.path.length > 0 ? issue.path.join('.') : 'raiz'}: ${issue?.message ?? 'inválido'}`,
    };
  }
  return { found: true, ok: true, contract: id, value: result.data };
}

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
