/**
 * BRIDGE-SNAPSHOT-01 — the snapshot the local bridge sends to the 3D client.
 *
 * The full runtime snapshot carries every task with its prompt snapshot, review notes and the agent's whole
 * answer. A few long productions made it pass 1 MB, the 3D client's WebSocket buffer, so the welcome message
 * was dropped, the client reconnected in a loop and the Central never opened. The 3D client only needs task
 * titles and status, so the bridge sends a trimmed copy: finished tasks beyond the most recent ones are left
 * out, and long text fields are cut. The Electron renderer keeps reading the full data over IPC.
 */
import type { BridgeSnapshot } from '@shared/types';

/** Finished tasks kept in the bridge snapshot (the active ones are always kept). */
export const BRIDGE_FINISHED_TASKS = 20;
/** Longest text kept for a task's description, result output or review notes. */
export const BRIDGE_TEXT_LIMIT = 1500;
/** Task metadata keys that only matter to the desktop UI and can be large. */
const HEAVY_METADATA = new Set(['promptSnapshot']);
const CUT_METADATA = new Set(['lastReviewFeedback', 'lastReviewIssues']);
const FINISHED = new Set(['completed', 'failed', 'cancelled']);

function cut(text: string): string {
  return text.length > BRIDGE_TEXT_LIMIT ? `${text.slice(0, BRIDGE_TEXT_LIMIT)}…` : text;
}

function cutValue(value: unknown): unknown {
  if (typeof value === 'string') return cut(value);
  const json = JSON.stringify(value) as string | undefined;
  return typeof json === 'string' && json.length > BRIDGE_TEXT_LIMIT ? cut(json) : value;
}

type BridgeTask = BridgeSnapshot['tasks'][number];

function slimTask(task: BridgeTask): BridgeTask {
  const out: Record<string, unknown> = { ...task };
  if (typeof out.description === 'string') out.description = cut(out.description);
  const metadata = out.metadata;
  if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
    const slim: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(metadata as Record<string, unknown>)) {
      if (HEAVY_METADATA.has(key)) continue;
      slim[key] = CUT_METADATA.has(key) ? cutValue(value) : value;
    }
    out.metadata = slim;
  }
  const result = out.result;
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const r = { ...(result as Record<string, unknown>) };
    if (typeof r.output === 'string') r.output = cut(r.output);
    out.result = r;
  }
  return out as unknown as BridgeTask;
}

function updatedAt(task: BridgeTask): number {
  const t = task as { updatedAt?: unknown; createdAt?: unknown };
  return typeof t.updatedAt === 'number'
    ? t.updatedAt
    : typeof t.createdAt === 'number'
      ? t.createdAt
      : 0;
}

export function bridgeSnapshot(snapshot: BridgeSnapshot): BridgeSnapshot {
  const tasks = Array.isArray(snapshot.tasks) ? snapshot.tasks : [];
  const finished = tasks
    .filter(t => FINISHED.has(String((t as { status?: unknown }).status)))
    .sort((a, b) => updatedAt(b) - updatedAt(a))
    .slice(0, BRIDGE_FINISHED_TASKS);
  const keep = new Set<BridgeTask>([
    ...tasks.filter(t => !FINISHED.has(String((t as { status?: unknown }).status))),
    ...finished,
  ]);
  return { ...snapshot, tasks: tasks.filter(t => keep.has(t)).map(slimTask) };
}
