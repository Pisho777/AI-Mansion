/**
 * Activity service — OBS-ACTIVITY-01.
 *
 * Single place that records the agent activity timeline and answers "what is this agent
 * doing right now?". Fed by MansionRuntime with real events only (adapter streams through
 * the EventBus, orchestrator task events). Conversations stay in `conversations`; this
 * keeps the execution side, linked by sessionId / taskId / executionId / profileId.
 *
 * Executions started by the orchestrator run on adapter sessions that are not
 * conversations; `registerExecution` links such a session to its task, profile, character
 * and working directory so its events are attributed correctly (and survive restarts via
 * the persisted events + orchestration_executions).
 */

import {
  ACTIVITY_STALE_MS,
  type AgentActivityApprovalView,
  type AgentActivityEvent,
  type AgentActivityExecutionView,
  type AgentActivityFileView,
  type AgentActivityPage,
  type AgentActivityQuery,
  type AgentActivitySummary,
  type AgentActivityTaskView,
  type AgentActivityToolView,
  type AgentDisplayState,
} from '@shared/types/activity';
import type { AgentStatus } from '@shared/types';
import type { ActivityRepository } from '../persistence/activity-repository';
import {
  sanitizeActivityText,
  type ActivityContext,
  type ActivityDraft,
} from './activity-normalizer';

export interface ExecutionContextRecord {
  executionSessionId: string;
  taskId: string;
  executionId: string | null;
  runId: string | null;
  profileId: string | null;
  characterId: string | null;
  agentId: string;
  channelId: string | null;
  cwd: string | null;
  startedAt: number;
  endedAt: number | null;
  status: AgentActivityExecutionView['status'];
}

/** Live view the runtime already keeps (never invented here). */
export interface ActivityLiveState {
  connected: boolean;
  operationalStatus: AgentStatus | null;
  activeTool: string | null;
  /** a conversation turn is running for this agent */
  conversationRunning: boolean;
  conversationSessionId: string | null;
  /** cwd stored for the conversation session (provider resume state) */
  sessionCwd: string | null;
}

export interface ActivityServiceDeps {
  /** Task currently assigned to the agent (running / waiting approval / blocked), if any. */
  resolveTask: (target: {
    profileId: string | null;
    characterId: string | null;
  }) => AgentActivityTaskView | null;
  now?: () => number;
}

/** What each provider integration can and cannot report (checked against the adapters). */
export const PROVIDER_LIMITATIONS: Record<string, string[]> = {
  claude: [
    'Arquivos são lidos dos argumentos das ferramentas (inferidos).',
    'O Claude Code não informa código de saída de comandos.',
  ],
  codex: ['Arquivos vêm da lista de alterações do Codex (fileChange) e dos comandos executados.'],
  hermes: [
    'Arquivos são lidos da prévia das ferramentas (inferidos).',
    'O Hermes não informa código de saída de comandos.',
  ],
  antigravity: [
    'Ferramentas chegam pelo título ACP; arquivos são inferidos do título ou da entrada.',
    'O Antigravity não informa código de saída de comandos.',
  ],
  ollama: [
    'Modelo local: só texto e chamadas de ferramenta declaradas; sem arquivos nem comandos.',
  ],
  lmstudio: [
    'Modelo local: só texto e chamadas de ferramenta declaradas; sem arquivos nem comandos.',
  ],
  openai: ['API de nuvem: só texto; o provedor não informa ferramentas, arquivos nem comandos.'],
  anthropic: ['API de nuvem: só texto; o provedor não informa ferramentas, arquivos nem comandos.'],
  google: ['API de nuvem: só texto; o provedor não informa ferramentas, arquivos nem comandos.'],
  nvidia: ['API de nuvem: só texto; o provedor não informa ferramentas, arquivos nem comandos.'],
  mock: ['Provedor de teste.'],
};

const RECENT_COMPLETION_MS = 2 * 60_000;
const SUMMARY_WINDOW = 300;

type Listener = (event: AgentActivityEvent) => void;

export class ActivityService {
  private readonly executions = new Map<string, ExecutionContextRecord>();
  private readonly listeners = new Set<Listener>();
  private readonly now: () => number;

  constructor(
    private readonly repo: ActivityRepository,
    private readonly deps: ActivityServiceDeps
  ) {
    this.now = deps.now ?? Date.now;
  }

  onAppended(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  registerExecution(record: ExecutionContextRecord): void {
    this.executions.set(record.executionSessionId, record);
  }

  finishExecution(executionSessionId: string, status: ExecutionContextRecord['status']): void {
    const rec = this.executions.get(executionSessionId);
    if (rec) {
      rec.status = status;
      rec.endedAt = this.now();
    }
  }

  getExecution(executionSessionId: string | null | undefined): ExecutionContextRecord | undefined {
    return executionSessionId ? this.executions.get(executionSessionId) : undefined;
  }

  findExecutionForTask(taskId: string): ExecutionContextRecord | undefined {
    let best: ExecutionContextRecord | undefined;
    for (const rec of this.executions.values()) {
      if (rec.taskId === taskId && (!best || rec.startedAt > best.startedAt)) best = rec;
    }
    return best;
  }

  /** Persist one normalized draft. Returns the stored event, or null for a duplicate. */
  record(draft: ActivityDraft, ctx: ActivityContext): AgentActivityEvent | null {
    const reliability = draft.reliability;
    let stored: AgentActivityEvent | null = this.repo.insert({
      id: draft.id,
      timestamp: draft.timestamp,
      kind: draft.kind,
      status: draft.status,
      profileId: ctx.profileId,
      characterId: ctx.characterId,
      agentId: ctx.agentId,
      providerKind: ctx.providerKind,
      sessionId: ctx.sessionId,
      executionSessionId: ctx.executionSessionId,
      runId: ctx.runId,
      taskId: ctx.taskId,
      executionId: ctx.executionId,
      channelId: ctx.channelId,
      toolName: draft.toolName,
      toolCallId: draft.toolCallId,
      durationMs: draft.durationMs,
      exitCode: draft.exitCode,
      files: draft.files,
      cwd: ctx.cwd,
      summary: draft.summary,
      reliability,
    });
    if (!stored && draft.upsert) {
      stored = this.repo.enrich(draft.id, {
        summary: draft.summary,
        files: draft.files,
        cwd: ctx.cwd,
      });
    }
    if (stored) this.emit(stored);
    return stored;
  }

  /** Task lifecycle entries (from orchestrator events). */
  recordTask(
    kind: 'task_received' | 'task_completed' | 'task_failed',
    input: { taskId: string; title: string; executionId: string | null; detail?: string | null },
    ctx: ActivityContext
  ): AgentActivityEvent | null {
    const status =
      kind === 'task_received' ? 'started' : kind === 'task_completed' ? 'completed' : 'failed';
    const label =
      kind === 'task_received'
        ? 'Tarefa recebida'
        : kind === 'task_completed'
          ? 'Tarefa concluída'
          : 'Tarefa falhou';
    return this.record(
      {
        id: `task:${input.taskId}:${input.executionId ?? 'noexec'}:${kind}`,
        timestamp: this.now(),
        kind,
        status,
        toolName: null,
        toolCallId: null,
        durationMs: null,
        exitCode: null,
        files: [],
        summary: sanitizeActivityText(
          input.detail ? `${label} · ${input.title} · ${input.detail}` : `${label} · ${input.title}`
        ),
        reliability: 'confirmed',
        filesInferred: false,
        upsert: false,
      },
      { ...ctx, taskId: input.taskId, executionId: input.executionId }
    );
  }

  list(query: AgentActivityQuery): AgentActivityPage {
    return { events: this.repo.list(query), latestSequence: this.repo.latestSequence() };
  }

  summary(
    target: {
      profileId: string | null;
      characterId: string | null;
      agentId: string | null;
      providerKind: string | null;
    },
    live: ActivityLiveState
  ): AgentActivitySummary {
    const now = this.now();
    const query: AgentActivityQuery = target.profileId
      ? { profileId: target.profileId, limit: SUMMARY_WINDOW }
      : target.characterId
        ? { characterId: target.characterId, limit: SUMMARY_WINDOW }
        : { limit: 0 };
    const events = (target.profileId ?? target.characterId) ? this.repo.list(query) : [];
    const lastEvent = events.at(-1) ?? null;

    // Current execution: the live registry first, then the timeline (after a restart).
    let exec: ExecutionContextRecord | undefined;
    for (const rec of this.executions.values()) {
      const mine = target.profileId
        ? rec.profileId === target.profileId
        : target.characterId !== null && rec.characterId === target.characterId;
      if (mine && (!exec || rec.startedAt > exec.startedAt)) exec = rec;
    }
    const task = this.deps.resolveTask({
      profileId: target.profileId,
      characterId: target.characterId,
    });

    // Segment = events since the last run/task start.
    let segmentStart = 0;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const k = events[i]!.kind;
      if (k === 'run_started' || k === 'task_received' || k === 'message_sent') {
        segmentStart = i;
        break;
      }
    }
    const segment = events.slice(segmentStart);
    const segmentEnded = segment.some(e =>
      ['run_completed', 'run_failed', 'run_cancelled', 'task_completed', 'task_failed'].includes(
        e.kind
      )
    );

    // Open tools: started without an end in this segment.
    const ended = new Set(
      segment
        .filter(e => e.kind === 'tool_completed' || e.kind === 'tool_failed')
        .map(e => e.toolCallId)
    );
    const openTool = [...segment]
      .reverse()
      .find(e => e.kind === 'tool_started' && e.toolCallId && !ended.has(e.toolCallId));
    const activeTool: AgentActivityToolView | null =
      openTool && !segmentEnded
        ? {
            name: openTool.toolName ?? 'ferramenta',
            toolCallId: openTool.toolCallId,
            startedAt: openTool.timestamp,
            summary: openTool.summary,
          }
        : live.activeTool
          ? {
              name: live.activeTool,
              toolCallId: null,
              startedAt: lastEvent?.timestamp ?? now,
              summary: live.activeTool,
            }
          : null;

    // Pending approvals: requested with no resolution (approval id is part of the event id).
    const resolved = new Set(
      events.filter(e => e.kind === 'approval_resolved').map(e => approvalIdOf(e.id))
    );
    const pendingApprovals: AgentActivityApprovalView[] = events
      .filter(e => e.kind === 'approval_requested' && !resolved.has(approvalIdOf(e.id)))
      .filter(e => now - e.timestamp < 30 * 60_000)
      .map(e => ({
        approvalId: approvalIdOf(e.id),
        tool: e.toolName ?? '',
        summary: e.summary,
        requestedAt: e.timestamp,
      }));

    // Files, newest first, unique by path.
    const files: AgentActivityFileView[] = [];
    const seen = new Set<string>();
    for (let i = events.length - 1; i >= 0 && files.length < 50; i -= 1) {
      const e = events[i]!;
      for (const f of e.files) {
        if (seen.has(f.path)) continue;
        seen.add(f.path);
        files.push({ ...f, lastAt: e.timestamp, reliability: 'inferred' });
      }
    }
    // Codex fileChange lists come straight from the provider.
    for (const f of files) {
      const src = events.find(e => e.files.some(x => x.path === f.path));
      if (src?.toolName === 'file_change') f.reliability = 'confirmed';
    }

    const cwdEvent = [...events].reverse().find(e => e.cwd);
    const cwd = exec?.cwd ?? cwdEvent?.cwd ?? live.sessionCwd ?? null;
    const cwdSource: AgentActivitySummary['cwdSource'] = exec?.cwd
      ? 'task'
      : cwdEvent?.cwd
        ? 'event'
        : live.sessionCwd
          ? 'session'
          : null;

    const execRunning = Boolean(exec && exec.endedAt === null);
    const currentExecution: AgentActivityExecutionView | null = exec
      ? {
          executionId: exec.executionId,
          runId: exec.runId,
          executionSessionId: exec.executionSessionId,
          status: exec.status,
          startedAt: exec.startedAt,
          endedAt: exec.endedAt,
        }
      : null;

    const lastErr = [...segment]
      .reverse()
      .find(e => e.kind === 'error' || e.kind === 'run_failed' || e.kind === 'task_failed');
    let displayState: AgentDisplayState;
    let stateReliability: AgentActivitySummary['stateReliability'] = 'confirmed';
    if (
      pendingApprovals.length > 0 ||
      task?.status === 'waiting_approval' ||
      live.operationalStatus === 'waiting_approval'
    ) {
      displayState = 'waiting_approval';
    } else if (task && (task.status === 'blocked' || task.status === 'escalated')) {
      displayState = 'blocked';
    } else if (lastErr && segmentEnded && lastEvent && lastErr.sequence >= lastEvent.sequence - 1) {
      displayState = 'error';
    } else if (live.operationalStatus === 'error' && !execRunning && !live.conversationRunning) {
      displayState = 'error';
    } else if (activeTool && (execRunning || live.conversationRunning || !segmentEnded)) {
      displayState = 'using_tool';
    } else if (execRunning || task?.status === 'running') {
      displayState = 'executing_task';
      if (!execRunning) stateReliability = 'inferred';
    } else if (live.conversationRunning) {
      displayState =
        live.operationalStatus === 'thinking' || live.operationalStatus === 'researching'
          ? 'thinking'
          : 'responding';
    } else if (live.operationalStatus === 'waiting_response') {
      displayState = 'waiting_user';
    } else if (
      lastEvent &&
      ['run_completed', 'task_completed'].includes(lastEvent.kind) &&
      now - lastEvent.timestamp < RECENT_COMPLETION_MS
    ) {
      displayState = 'completed';
    } else if (!live.connected) {
      displayState = 'offline';
      stateReliability = 'inferred';
    } else if (live.conversationSessionId) {
      displayState = 'conversing';
      stateReliability = 'inferred';
    } else {
      displayState = 'idle';
    }

    const active = ['using_tool', 'executing_task', 'thinking', 'responding'].includes(
      displayState
    );
    const stale = Boolean(active && lastEvent && now - lastEvent.timestamp > ACTIVITY_STALE_MS);

    return {
      profileId: target.profileId,
      characterId: target.characterId,
      agentId: target.agentId,
      providerKind: target.providerKind,
      displayState,
      stateReliability,
      currentTask: task,
      currentExecution,
      activeTool,
      cwd,
      cwdSource,
      files,
      pendingApprovals,
      lastEvent,
      completedSteps: segment.filter(e => e.kind === 'tool_completed').length,
      conversationSessionId: live.conversationSessionId,
      providerLimitations: PROVIDER_LIMITATIONS[target.providerKind ?? ''] ?? [
        'Este provedor não declara quais eventos de execução informa.',
      ],
      stale,
      updatedAt: now,
    };
  }

  private emit(event: AgentActivityEvent): void {
    for (const l of this.listeners) {
      try {
        l(event);
      } catch {
        // A listener failure never blocks recording.
      }
    }
  }
}

/** Event ids for approvals end with `approval:<approvalId>:req|res`. */
export function approvalIdOf(eventId: string): string {
  const m = /approval:(.+):(?:req|res)$/.exec(eventId);
  return m ? m[1]! : eventId;
}
