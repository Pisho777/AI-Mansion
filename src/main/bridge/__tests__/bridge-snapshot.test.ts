import { describe, expect, it } from 'vitest';
import type { BridgeSnapshot } from '@shared/types';
import { BRIDGE_FINISHED_TASKS, BRIDGE_TEXT_LIMIT, bridgeSnapshot } from '../bridge-snapshot';

const task = (i: number, status: string, big = false) =>
  ({
    id: `t${i}`,
    title: `Tarefa ${i}`,
    status,
    updatedAt: i,
    description: big ? 'd'.repeat(5000) : 'curta',
    metadata: big
      ? {
          promptSnapshot: { composedSystemPrompt: 'p'.repeat(10000) },
          lastReviewFeedback: 'r'.repeat(5000),
          ceoRoute: { adapterId: 'codex' },
        }
      : {},
    result: big ? { success: true, output: 'o'.repeat(20000) } : undefined,
  }) as never;

describe('bridgeSnapshot (3D client payload)', () => {
  it('keeps active tasks and only the most recent finished ones', () => {
    const tasks = [
      ...Array.from({ length: 40 }, (_, i) => task(i, 'completed')),
      task(100, 'running'),
      task(101, 'assigned'),
    ];
    const out = bridgeSnapshot({ tasks } as unknown as BridgeSnapshot);
    const ids = out.tasks.map(t => (t as { id: string }).id);
    expect(ids).toContain('t100');
    expect(ids).toContain('t101');
    expect(out.tasks.length).toBe(BRIDGE_FINISHED_TASKS + 2);
    expect(ids).toContain('t39');
    expect(ids).not.toContain('t0');
  });

  it('drops the prompt snapshot and cuts long text, keeping the rest', () => {
    const out = bridgeSnapshot({ tasks: [task(1, 'running', true)] } as unknown as BridgeSnapshot);
    const t = out.tasks[0] as unknown as {
      description: string;
      metadata: Record<string, unknown>;
      result: { success: boolean; output: string };
    };
    expect(t.metadata.promptSnapshot).toBeUndefined();
    expect(t.metadata.ceoRoute).toEqual({ adapterId: 'codex' });
    expect((t.metadata.lastReviewFeedback as string).length).toBeLessThanOrEqual(
      BRIDGE_TEXT_LIMIT + 1
    );
    expect(t.description.length).toBeLessThanOrEqual(BRIDGE_TEXT_LIMIT + 1);
    expect(t.result.output.length).toBeLessThanOrEqual(BRIDGE_TEXT_LIMIT + 1);
    expect(t.result.success).toBe(true);
  });
});
