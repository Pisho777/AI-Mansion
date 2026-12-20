/**
 * Activity normalizer — OBS-ACTIVITY-01.
 *
 * Turns real adapter/orchestrator events into AgentActivityEvent drafts. Pure and
 * deterministic so it can be unit-tested per provider. Nothing here invents work:
 * every draft comes from one received event. File references parsed out of a tool
 * input are marked `inferred` (the provider reported the tool, AI MANSION read the
 * path out of its arguments).
 */

import type { TypedAgentEvent } from '@shared/types';
import {
  ACTIVITY_SUMMARY_MAX,
  type AgentActivityFileRef,
  type AgentActivityKind,
  type AgentActivityReliability,
  type AgentActivityStatus,
  type AgentFileOperation,
} from '@shared/types/activity';
import { sanitizeErrorMessage } from '@shared/utils';

/** Correlation the runtime resolved for one event. */
export interface ActivityContext {
  agentId: string | null;
  profileId: string | null;
  characterId: string | null;
  providerKind: string | null;
  /** conversation session, only when the event belongs to a conversation */
  sessionId: string | null;
  /** adapter session the event came from (always set when known) */
  executionSessionId: string | null;
  runId: string | null;
  taskId: string | null;
  executionId: string | null;
  channelId: string | null;
  cwd: string | null;
}

export interface ActivityDraft {
  id: string;
  timestamp: number;
  kind: AgentActivityKind;
  status: AgentActivityStatus;
  toolName: string | null;
  toolCallId: string | null;
  durationMs: number | null;
  exitCode: number | null;
  files: AgentActivityFileRef[];
  summary: string;
  reliability: AgentActivityReliability;
  /** true when the files came from parsing a tool input (not a structured field) */
  filesInferred: boolean;
  /** same id may arrive again with more detail (Claude streams the tool name first) */
  upsert: boolean;
}

const READ_TOOLS =
  /^(read|view|cat|open|grep|glob|ls|list|search|find|notebookread|read_file|view_file|list_dir|file_search)/i;
const WRITE_TOOLS =
  /^(write|edit|multiedit|notebookedit|create|apply_patch|patch|file_change|str_replace|write_file|edit_file|replace|insert)/i;
const DELETE_TOOLS = /^(delete|remove|rm|unlink|delete_file)/i;

/** Collapse whitespace, redact secrets, cap length. */
export function sanitizeActivityText(raw: unknown, max = ACTIVITY_SUMMARY_MAX): string {
  if (raw === null || raw === undefined) return '';
  const text = typeof raw === 'string' ? raw : safeJson(raw);
  const clean = sanitizeErrorMessage(text).replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function safeJson(value: unknown): string {
  try {
    return (JSON.stringify(value) as string | undefined) ?? '';
  } catch {
    return '';
  }
}

export function fileOperationForTool(tool: string): AgentFileOperation {
  const name = tool.replace(/^.*[/:.]/, '').trim();
  if (DELETE_TOOLS.test(name)) return 'delete';
  if (WRITE_TOOLS.test(name)) return 'write';
  if (READ_TOOLS.test(name)) return 'read';
  return 'unknown';
}

const PATH_KEYS = [
  'file_path',
  'filePath',
  'path',
  'notebook_path',
  'target_file',
  'file',
  'filename',
];
const WIN_PATH = /[A-Za-z]:[\\/][^\s"'`<>|*?,;]+/g;
const POSIX_PATH = /(?:^|[\s"'`(])((?:\.{1,2}\/|\/)[\w@.\-/]+\.[A-Za-z0-9]{1,8})/g;

/**
 * Extract file paths from a tool preview/input. JSON inputs (Claude) are read by key;
 * free text (Codex file_change lists "path (+n -m)", Antigravity titles) by pattern.
 */
export function extractFilePaths(preview: string): string[] {
  const found = new Set<string>();
  const trimmed = preview.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      for (const key of PATH_KEYS) {
        const v = parsed[key];
        if (typeof v === 'string' && v.length > 0 && v.length < 400) found.add(v);
      }
      if (Array.isArray(parsed.edits)) {
        for (const e of parsed.edits) {
          if (
            e &&
            typeof e === 'object' &&
            typeof (e as Record<string, unknown>).file_path === 'string'
          ) {
            found.add((e as Record<string, unknown>).file_path as string);
          }
        }
      }
      if (found.size > 0) return [...found].slice(0, 20);
    } catch {
      // Truncated JSON: fall through to pattern matching (keys survive truncation).
      const keyMatch = /"(?:file_path|filePath|path|notebook_path)"\s*:\s*"([^"]+)"/g;
      for (const m of trimmed.matchAll(keyMatch)) found.add(m[1]!.replace(/\\\\/g, '\\'));
      if (found.size > 0) return [...found].slice(0, 20);
    }
  }
  for (const m of preview.matchAll(WIN_PATH)) found.add(m[0].replace(/[).:]+$/, ''));
  for (const m of preview.matchAll(POSIX_PATH)) found.add(m[1]!);
  return [...found].slice(0, 20);
}

function exitCodeFrom(text: string): number | null {
  const m = /exit(?:ed)?(?: with)? code[:\s]+(-?\d+)/i.exec(text);
  return m ? Number(m[1]) : null;
}

function baseId(event: TypedAgentEvent, ctx: ActivityContext, suffix: string): string {
  const scope = ctx.executionSessionId ?? ctx.sessionId ?? 'global';
  return `${event.source}:${scope}:${ctx.runId ?? 'norun'}:${suffix}`;
}

function reliabilityOf(event: TypedAgentEvent): AgentActivityReliability {
  return event.reliability === 'confirmed' || event.reliability === 'inferred'
    ? event.reliability
    : 'unknown';
}

/**
 * Map one event to zero or one activity draft. Deltas and plain status flips are not
 * timeline entries (the conversation keeps the text; the summary keeps the state).
 */
export function normalizeAgentEvent(
  event: TypedAgentEvent,
  ctx: ActivityContext
): ActivityDraft | null {
  const reliability = reliabilityOf(event);
  const draft = (
    kind: AgentActivityKind,
    status: AgentActivityStatus,
    idSuffix: string,
    extra: Partial<ActivityDraft> = {}
  ): ActivityDraft => ({
    id: baseId(event, ctx, idSuffix),
    timestamp: event.timestamp || Date.now(),
    kind,
    status,
    toolName: null,
    toolCallId: null,
    durationMs: null,
    exitCode: null,
    files: [],
    summary: '',
    reliability,
    filesInferred: false,
    upsert: false,
    ...extra,
  });

  switch (event.type) {
    case 'tool_start': {
      const { tool, preview, toolCallId } = event.payload;
      const op = fileOperationForTool(tool);
      const paths = preview && preview !== tool ? extractFilePaths(preview) : [];
      return draft('tool_started', 'started', `tool:${toolCallId}:start`, {
        toolName: tool,
        toolCallId,
        files: paths.map(path => ({ path, op })),
        filesInferred: paths.length > 0,
        summary: sanitizeActivityText(preview && preview !== tool ? `${tool} · ${preview}` : tool),
        upsert: true,
      });
    }
    case 'tool_complete': {
      const { tool, duration, preview, error, toolCallId } = event.payload;
      const exitCode = exitCodeFrom(preview);
      const failed = Boolean(error) || (exitCode !== null && exitCode !== 0);
      const op = fileOperationForTool(tool);
      const paths = op === 'write' || op === 'delete' ? extractFilePaths(preview) : [];
      return draft(
        failed ? 'tool_failed' : 'tool_completed',
        failed ? 'failed' : 'completed',
        `tool:${toolCallId}:end`,
        {
          toolName: tool,
          toolCallId,
          durationMs: typeof duration === 'number' && duration > 0 ? Math.round(duration) : null,
          exitCode,
          files: paths.map(path => ({ path, op })),
          filesInferred: paths.length > 0,
          summary: sanitizeActivityText(preview ? `${tool} · ${preview}` : tool),
        }
      );
    }
    case 'tool_error': {
      const { tool, error, toolCallId } = event.payload;
      return draft('tool_failed', 'failed', `tool:${toolCallId}:end`, {
        toolName: tool,
        toolCallId,
        exitCode: exitCodeFrom(error),
        summary: sanitizeActivityText(`${tool} · ${error}`),
      });
    }
    case 'approval_request': {
      const { approvalId, tool, preview, toolCallId } = event.payload;
      return draft('approval_requested', 'pending', `approval:${approvalId}:req`, {
        toolName: tool,
        toolCallId,
        summary: sanitizeActivityText(`${tool} · ${preview}`),
      });
    }
    case 'approval_resolved': {
      const { approvalId, decision, reason } = event.payload;
      const label =
        decision === 'reject'
          ? 'negada'
          : decision === 'approve_always'
            ? 'aprovada (sempre)'
            : 'aprovada';
      return draft(
        'approval_resolved',
        decision === 'reject' ? 'failed' : 'completed',
        `approval:${approvalId}:res`,
        {
          summary: sanitizeActivityText(
            reason ? `Aprovação ${label} · ${reason}` : `Aprovação ${label}`
          ),
        }
      );
    }
    case 'message_complete': {
      const text = event.payload.text;
      if (!text.trim()) return null;
      return draft('message_completed', 'completed', 'msg:final', {
        summary: sanitizeActivityText(text, 200),
      });
    }
    case 'turn_complete': {
      const status = event.payload.status;
      if (status === 'cancelled') {
        return draft('run_cancelled', 'info', 'run:end', { summary: 'Execução cancelada' });
      }
      if (status === 'failed') {
        return draft('run_failed', 'failed', 'run:end', { summary: 'Execução falhou' });
      }
      return draft('run_completed', 'completed', 'run:end', { summary: 'Turno concluído' });
    }
    case 'execution:started':
      return draft('run_started', 'started', 'run:start', {
        summary: event.payload.tool
          ? `Execução iniciada · ${event.payload.tool}`
          : 'Execução iniciada',
      });
    case 'execution:completed':
      return draft('run_completed', 'completed', 'run:end', { summary: 'Execução concluída' });
    case 'execution:failed':
      return draft('run_failed', 'failed', 'run:end', {
        summary: sanitizeActivityText(event.payload.error),
      });
    case 'error': {
      const { message, code } = event.payload;
      return draft('error', 'failed', `err:${event.sequence ?? event.timestamp}`, {
        summary: sanitizeActivityText(code ? `${code} · ${message}` : message),
      });
    }
    case 'search:started':
      return draft('tool_started', 'started', `search:${event.timestamp}`, {
        toolName: 'web_search',
        summary: sanitizeActivityText(`Pesquisa · ${event.payload.query}`),
      });
    default:
      return null;
  }
}
