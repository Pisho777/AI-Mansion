import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AgentActivityEvent } from '@shared/types/activity';
import { AgentActivityPanel } from '../components/central/AgentActivityPanel';
import {
  DISPLAY_STATE_LABEL,
  belongsTo,
  formatDuration,
  kindTone,
  mergeActivity,
  reliabilityLabel,
} from '../components/central/activity-panel-model';

const ev = (over: Partial<AgentActivityEvent>): AgentActivityEvent => ({
  id: 'e1',
  sequence: 1,
  timestamp: Date.UTC(2026, 11, 19, 14, 42, 3),
  kind: 'tool_started',
  status: 'started',
  profileId: 'p1',
  characterId: 'c1',
  agentId: 'claude',
  providerKind: 'claude',
  sessionId: null,
  executionSessionId: 'x',
  runId: 'r',
  taskId: 't',
  executionId: 'e',
  channelId: null,
  toolName: 'Read',
  toolCallId: 'tc',
  durationMs: null,
  exitCode: null,
  files: [],
  cwd: null,
  summary: 'Read · briefing.md',
  reliability: 'confirmed',
  ...over,
});

describe('activity panel model', () => {
  it('replaces enriched entries by id and keeps sequence order', () => {
    const a = ev({ id: 'a', sequence: 1 });
    const b = ev({ id: 'b', sequence: 3 });
    const merged = mergeActivity(
      [a, b],
      ev({ id: 'a', sequence: 1, summary: 'Read · D:/x/briefing.md' })
    );
    expect(merged.map(e => e.id)).toEqual(['a', 'b']);
    expect(merged[0]!.summary).toContain('D:/x');
    expect(mergeActivity([b], ev({ id: 'c', sequence: 2 })).map(e => e.id)).toEqual(['c', 'b']);
  });

  it('filters events per agent (no cross-agent leakage)', () => {
    expect(belongsTo(ev({ profileId: 'p1' }), { profileId: 'p1', characterId: 'c1' })).toBe(true);
    expect(
      belongsTo(ev({ profileId: 'p2', characterId: 'c1' }), { profileId: 'p1', characterId: 'c1' })
    ).toBe(false);
    expect(
      belongsTo(ev({ profileId: null, characterId: 'c2' }), { profileId: null, characterId: 'c1' })
    ).toBe(false);
  });

  it('labels reliability, states and durations honestly', () => {
    expect(reliabilityLabel('confirmed')).toBeNull();
    expect(reliabilityLabel('inferred')).toBe('inferido');
    expect(DISPLAY_STATE_LABEL.waiting_approval.label).toBe('Aguardando aprovação');
    expect(kindTone('tool_failed')).toBe('error');
    expect(formatDuration(null)).toBeNull();
    expect(formatDuration(1500)).toBe('1.5 s');
  });

  it('renders a clear message when the bridge is unavailable', () => {
    const html = renderToStaticMarkup(
      <AgentActivityPanel profileId="p1" characterId="c1" agentName="Ilustrador" />
    );
    expect(html).toContain('Atividade indisponível');
  });
});
