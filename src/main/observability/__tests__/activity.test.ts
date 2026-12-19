/**
 * OBS-ACTIVITY-01 — normalizer (per provider), repository (dedupe/order/replay) and
 * summary state derivation. Uses a real SQLite database with the real migrations.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TypedAgentEvent } from '@shared/types';
import { MansionDatabase } from '../../persistence/database';
import { ActivityRepository } from '../../persistence/activity-repository';
import {
  extractFilePaths,
  fileOperationForTool,
  normalizeAgentEvent,
  sanitizeActivityText,
  type ActivityContext,
} from '../activity-normalizer';
import { ActivityService, approvalIdOf, type ActivityLiveState } from '../activity-service';

const ctx = (over: Partial<ActivityContext> = {}): ActivityContext => ({
  agentId: 'claude',
  profileId: 'prof_ilustrador',
  characterId: 'char_ilustrador',
  providerKind: 'claude',
  sessionId: null,
  executionSessionId: 'exec-sess-1',
  runId: 'run-1',
  taskId: 'task-1',
  executionId: 'exe-1',
  channelId: null,
  cwd: 'D:/AI MANSION Workspace/projetos/p1',
  ...over,
});

const ev = (e: Partial<TypedAgentEvent> & { type: TypedAgentEvent['type'] }): TypedAgentEvent =>
  ({ source: 'claude', timestamp: 1_000, reliability: 'confirmed', ...e }) as TypedAgentEvent;

const idleLive: ActivityLiveState = {
  connected: true,
  operationalStatus: 'idle',
  activeTool: null,
  conversationRunning: false,
  conversationSessionId: null,
  sessionCwd: null,
};

describe('activity normalizer', () => {
  it('maps Claude tool inputs to file references marked inferred', () => {
    const d = normalizeAgentEvent(
      ev({
        type: 'tool_start',
        payload: {
          tool: 'Read',
          toolCallId: 'tu_1',
          preview: JSON.stringify({ file_path: 'D:\\proj\\briefing.md' }),
        },
      }),
      ctx()
    );
    expect(d?.kind).toBe('tool_started');
    expect(d?.files).toEqual([{ path: 'D:\\proj\\briefing.md', op: 'read' }]);
    expect(d?.filesInferred).toBe(true);
    expect(d?.upsert).toBe(true);
    expect(d?.reliability).toBe('confirmed');
  });

  it('reads truncated JSON inputs and Codex file_change lists', () => {
    expect(extractFilePaths('{"file_path":"src/app.ts","content":"aaaaaaaa')).toEqual([
      'src/app.ts',
    ]);
    expect(extractFilePaths('Apply file changes: D:\\w\\out\\roteiro.md (+12 -0)')).toEqual([
      'D:\\w\\out\\roteiro.md',
    ]);
    expect(fileOperationForTool('file_change')).toBe('write');
    expect(fileOperationForTool('Edit')).toBe('write');
    expect(fileOperationForTool('Glob')).toBe('read');
    expect(fileOperationForTool('command_exec')).toBe('unknown');
  });

  it('marks a finished command with a non-zero exit code as failed', () => {
    const d = normalizeAgentEvent(
      ev({
        type: 'tool_complete',
        source: 'codex',
        payload: {
          tool: 'command_exec',
          toolCallId: 'c1',
          duration: 1200,
          preview: 'npm test … Command exited with code 2',
        },
      }),
      ctx({ agentId: 'codex', providerKind: 'codex' })
    );
    expect(d?.kind).toBe('tool_failed');
    expect(d?.exitCode).toBe(2);
    expect(d?.durationMs).toBe(1200);
  });

  it('never records deltas or status flips, and redacts secrets', () => {
    expect(
      normalizeAgentEvent(
        ev({ type: 'message_delta', payload: { text: 'oi', alreadyStreamed: true } }),
        ctx()
      )
    ).toBeNull();
    expect(sanitizeActivityText('token=abc123 Bearer xyz.secret')).not.toMatch(
      /abc123|xyz\.secret/
    );
    expect(sanitizeActivityText('x'.repeat(500)).length).toBeLessThanOrEqual(280);
  });

  it('gives start and end of the same run the same run id key so they never duplicate', () => {
    const a = normalizeAgentEvent(
      ev({ type: 'turn_complete', payload: { status: 'completed' } }),
      ctx()
    );
    const b = normalizeAgentEvent(
      ev({
        type: 'execution:completed',
        payload: { runId: 'run-1', sessionId: 'exec-sess-1', adapterId: 'claude' },
      } as unknown as TypedAgentEvent),
      ctx()
    );
    expect(a?.id).toBe(b?.id);
  });
});

describe('activity repository + service', () => {
  let dir: string;
  let db: MansionDatabase;
  let repo: ActivityRepository;
  let service: ActivityService;
  let now = 10_000;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'aim-activity-'));
    db = new MansionDatabase(join(dir, 'm.sqlite'));
    repo = new ActivityRepository(db.raw);
    now = 10_000;
    service = new ActivityService(repo, {
      now: () => now,
      resolveTask: () => ({
        taskId: 'task-1',
        title: 'Ilustrar capa',
        status: 'running',
        description: 'Criar a capa do episódio',
        expectedOutput: 'capa.png',
        assigneeProfileId: 'prof_ilustrador',
        dependencies: [],
        deliverables: [],
        createdAt: 1,
        startedAt: 2,
      }),
    });
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('persists in order, deduplicates by id and replays since a sequence', () => {
    const appended: string[] = [];
    service.onAppended(e => appended.push(e.kind));
    const c = ctx();
    const start = normalizeAgentEvent(
      ev({ type: 'tool_start', payload: { tool: 'Read', toolCallId: 't1', preview: 'Read' } }),
      c
    )!;
    const first = service.record(start, c);
    expect(service.record(start, c)).toBeNull(); // exact duplicate
    // Same tool start again with the input: enriches, keeps sequence
    const enriched = normalizeAgentEvent(
      ev({
        type: 'tool_start',
        payload: { tool: 'Read', toolCallId: 't1', preview: '{"file_path":"a/briefing.md"}' },
      }),
      c
    )!;
    const second = service.record(enriched, c);
    expect(second?.sequence).toBe(first?.sequence);
    expect(second?.files[0]?.path).toBe('a/briefing.md');
    service.record(
      normalizeAgentEvent(
        ev({
          type: 'tool_complete',
          payload: { tool: 'Read', toolCallId: 't1', duration: 30, preview: 'ok' },
        }),
        c
      )!,
      c
    );
    expect(appended).toEqual(['tool_started', 'tool_started', 'tool_completed']);
    const all = service.list({ profileId: 'prof_ilustrador' });
    expect(all.events.map(e => e.kind)).toEqual(['tool_started', 'tool_completed']);
    expect(all.events[0]!.sequence).toBeLessThan(all.events[1]!.sequence);
    expect(
      service.list({ profileId: 'prof_ilustrador', sinceSequence: all.events[0]!.sequence }).events
    ).toHaveLength(1);
    // Channel/agent isolation by filter
    expect(service.list({ profileId: 'someone_else' }).events).toHaveLength(0);
  });

  it('derives real states: executing, using tool, waiting approval, completed, stale', () => {
    service.registerExecution({
      executionSessionId: 'exec-sess-1',
      taskId: 'task-1',
      executionId: 'exe-1',
      runId: 'run-1',
      profileId: 'prof_ilustrador',
      characterId: 'char_ilustrador',
      agentId: 'claude',
      channelId: null,
      cwd: 'D:/w/p1',
      startedAt: now,
      endedAt: null,
      status: 'running',
    });
    const c = ctx();
    const target = {
      profileId: 'prof_ilustrador',
      characterId: 'char_ilustrador',
      agentId: 'claude',
      providerKind: 'claude',
    };
    service.recordTask(
      'task_received',
      { taskId: 'task-1', title: 'Ilustrar capa', executionId: 'exe-1' },
      c
    );
    let s = service.summary(target, idleLive);
    expect(s.displayState).toBe('executing_task');
    expect(s.cwd).toBe('D:/w/p1');
    expect(s.cwdSource).toBe('task');
    expect(s.currentTask?.title).toBe('Ilustrar capa');
    expect(s.providerLimitations.length).toBeGreaterThan(0);

    service.record(
      normalizeAgentEvent(
        ev({
          type: 'tool_start',
          timestamp: now,
          payload: { tool: 'Write', toolCallId: 'w1', preview: '{"file_path":"out/capa.md"}' },
        }),
        c
      )!,
      c
    );
    s = service.summary(target, idleLive);
    expect(s.displayState).toBe('using_tool');
    expect(s.activeTool?.name).toBe('Write');
    expect(s.files[0]).toMatchObject({ path: 'out/capa.md', op: 'write', reliability: 'inferred' });

    now += 6 * 60_000;
    expect(service.summary(target, idleLive).stale).toBe(true);

    service.record(
      normalizeAgentEvent(
        ev({
          type: 'approval_request',
          timestamp: now,
          payload: { approvalId: 'ap1', tool: 'Bash', preview: 'rm x', toolCallId: 'b1' },
        }),
        c
      )!,
      c
    );
    s = service.summary(target, idleLive);
    expect(s.displayState).toBe('waiting_approval');
    expect(s.pendingApprovals[0]?.approvalId).toBe('ap1');
    expect(approvalIdOf('claude:x:y:approval:ap1:req')).toBe('ap1');

    service.record(
      normalizeAgentEvent(
        ev({
          type: 'approval_resolved',
          timestamp: now,
          payload: { approvalId: 'ap1', decision: 'approve' },
        }),
        c
      )!,
      c
    );
    service.record(
      normalizeAgentEvent(
        ev({
          type: 'tool_complete',
          timestamp: now,
          payload: { tool: 'Write', toolCallId: 'w1', duration: 5, preview: 'ok' },
        }),
        c
      )!,
      c
    );
    service.finishExecution('exec-sess-1', 'completed');
    service.recordTask(
      'task_completed',
      { taskId: 'task-1', title: 'Ilustrar capa', executionId: 'exe-1' },
      c
    );
    const done = new ActivityService(repo, { now: () => now, resolveTask: () => null });
    // A fresh service (after restart) rebuilds from the persisted timeline.
    s = done.summary(target, idleLive);
    expect(s.displayState).toBe('completed');
    expect(s.completedSteps).toBe(1);
    expect(s.pendingApprovals).toHaveLength(0);
    expect(s.files.map(f => f.path)).toContain('out/capa.md');
  });

  it('never claims work for an agent with nothing recorded', () => {
    const empty = new ActivityService(repo, { resolveTask: () => null });
    const s = empty.summary(
      { profileId: 'nobody', characterId: null, agentId: null, providerKind: null },
      { ...idleLive, connected: false }
    );
    expect(s.displayState).toBe('offline');
    expect(s.activeTool).toBeNull();
    expect(s.lastEvent).toBeNull();
  });
});
