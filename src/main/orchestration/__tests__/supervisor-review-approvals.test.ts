/**
 * A reviewer that asks to run a tool (Claude Code, Codex, Antigravity) must get an answer during
 * the supervisor review. Before this, the request went unanswered and every review waited out
 * the step timeout, ending "inconclusive" and sending the step back to be redone.
 */
import { describe, expect, it } from 'vitest';
import type { AgentAdapter, Task, TypedAgentEvent } from '@shared/types';
import { evaluateWithFormalReview } from '../supervisor-planner';

function makeTask(): Task {
  const now = Date.now();
  return {
    id: 'task-review-1',
    title: 'Storyboard',
    description: 'Make the storyboard',
    priority: 'normal',
    status: 'running',
    assignee: 'claude',
    creator: 'supervisor',
    createdAt: now,
    updatedAt: now,
    dependencies: [],
    subtasks: [],
    acceptanceCriteria: ['Storyboard pronto'],
    metadata: {},
  };
}

/** A reviewer that asks to run one tool and only answers after the request is resolved. */
function reviewerAskingForATool(): {
  adapter: AgentAdapter;
  resolved: { id: string; decision: string }[];
} {
  const resolved: { id: string; decision: string }[] = [];
  let release: () => void = () => undefined;
  const answered = new Promise<void>(r => (release = r));
  const adapter = {
    id: 'prov_claude_test',
    healthCheck: () => Promise.resolve({ healthy: true }),
    createSession: () => Promise.resolve(),
    resolveApproval: (id: string, decision: string) => {
      resolved.push({ id, decision });
      release();
      return Promise.resolve();
    },
    sendMessage: () =>
      Promise.resolve(
        (async function* (): AsyncGenerator<TypedAgentEvent> {
          yield {
            type: 'approval_request',
            payload: {
              approvalId: 'app-1',
              tool: 'PowerShell',
              preview: 'canal_c.cmd validar',
              toolCallId: 't1',
            },
            source: 'prov_claude_test',
            timestamp: Date.now(),
          } as TypedAgentEvent;
          await answered;
          yield {
            type: 'message_complete',
            payload: { text: '{"decision":"approved","summary":"Conferido"}' },
            source: 'prov_claude_test',
            timestamp: Date.now(),
          } as unknown as TypedAgentEvent;
        })()
      ),
  } as unknown as AgentAdapter;
  return { adapter, resolved };
}

const OUTPUT = 'Storyboard entregue com todos os planos conferidos e validados sem problemas.';

describe('supervisor review answers the reviewer tool requests', () => {
  it('routes the request through the approval handler and finishes the review', async () => {
    const { adapter, resolved } = reviewerAskingForATool();
    const asked: string[] = [];
    const result = await evaluateWithFormalReview({
      task: makeTask(),
      output: OUTPUT,
      isReviewStage: false,
      requireSupervisorEvaluation: true,
      supervisorAdapter: adapter,
      attempt: 1,
      timeoutMs: 5_000,
      onApprovalRequest: request => {
        asked.push(request.tool);
        return Promise.resolve({ decision: 'approve' as const, reason: 'CEO aprovou' });
      },
    });
    expect(asked).toEqual(['PowerShell']);
    expect(resolved).toEqual([{ id: 'app-1', decision: 'approve' }]);
    expect(result.evaluation.decision).toBe('approved');
  });

  it('refuses the request at once when no handler is given, instead of waiting', async () => {
    const { adapter, resolved } = reviewerAskingForATool();
    const result = await evaluateWithFormalReview({
      task: makeTask(),
      output: OUTPUT,
      isReviewStage: false,
      requireSupervisorEvaluation: true,
      supervisorAdapter: adapter,
      attempt: 1,
      timeoutMs: 5_000,
    });
    expect(resolved).toEqual([{ id: 'app-1', decision: 'reject' }]);
    expect(result.evaluation.decision).toBe('approved');
  });
});
