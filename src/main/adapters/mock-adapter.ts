/**
 * Mock Adapter — AI MANSION
 * Full AgentAdapter implementation for testing and validating the adapter architecture
 * without external agent dependencies.
 */

import type {
  AdapterApprovalDecision,
  AdapterConfig,
  AgentAdapter,
  AgentCapabilities,
  AgentStatus,
  HealthCheckResult,
  MessageOptions,
  MockAdapterConfig,
  SessionConfig,
  TypedAgentEvent,
} from '@shared/types';
import { AdapterError, createDeferred, sleep } from '@shared/utils';

const DEFAULT_CAPABILITIES: AgentCapabilities = {
  streaming: true,
  tools: true,
  approvals: true,
  fileOperations: true,
  webSearch: true,
  subagents: true,
  reasoning: true,
  sessionPersistence: true,
  cancellation: true,
};

interface PendingApproval {
  approvalId: string;
  resolve: (decision: { decision: AdapterApprovalDecision; reason?: string }) => void;
}

export default class MockAdapter implements AgentAdapter {
  readonly id = 'mock';
  readonly name = 'Mock Agent';
  private _capabilities: AgentCapabilities = { ...DEFAULT_CAPABILITIES };

  private config: AdapterConfig | null = null;
  private mockConfig: MockAdapterConfig = {};
  private status: AgentStatus = 'offline';
  private sessions = new Map<string, SessionConfig>();
  private cancelledTurns = new Set<string>();
  private pendingApprovals = new Map<string, PendingApproval>();
  private listeners = new Set<(event: TypedAgentEvent) => void>();
  private turnCounter = 0;

  get capabilities(): AgentCapabilities {
    return { ...this._capabilities };
  }

  getStatus(): AgentStatus {
    return this.status;
  }

  async initialize(config: AdapterConfig): Promise<void> {
    this.setStatus('initializing');
    this.config = config;
    this.mockConfig = (config.mock as MockAdapterConfig | undefined) ?? {};
    if (this.mockConfig.capabilities) {
      this._capabilities = { ...DEFAULT_CAPABILITIES, ...this.mockConfig.capabilities };
    }
    if (this.mockConfig.latencyMs && this.mockConfig.latencyMs > 0) {
      await sleep(Math.min(this.mockConfig.latencyMs, 50));
    }
    this.setStatus('idle');
  }

  async healthCheck(): Promise<HealthCheckResult> {
    await Promise.resolve();
    const healthy = this.config !== null && this.status !== 'offline' && this.status !== 'error';
    return {
      healthy,
      details: healthy ? 'MockAdapter operational' : `MockAdapter status is ${this.status}`,
      version: this.mockConfig.version ?? '1.0.0-mock',
      capabilities: this.capabilities,
      checkedAt: Date.now(),
    };
  }

  async shutdown(): Promise<void> {
    await Promise.resolve();
    for (const [approvalId, pending] of this.pendingApprovals.entries()) {
      pending.resolve({ decision: 'reject', reason: 'Adapter shutting down' });
      this.pendingApprovals.delete(approvalId);
    }
    this.sessions.clear();
    this.cancelledTurns.clear();
    this.setStatus('offline');
  }

  async createSession(sessionConfig: SessionConfig): Promise<string> {
    await Promise.resolve();
    if (this.status === 'offline') {
      throw new AdapterError('MockAdapter is not initialized', this.id, 'NOT_INITIALIZED', false);
    }
    this.sessions.set(sessionConfig.sessionId, sessionConfig);
    return sessionConfig.sessionId;
  }

  async sendMessage(
    sessionId: string,
    message: string,
    options?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    await Promise.resolve();
    if (!this.sessions.has(sessionId)) {
      throw new AdapterError(`Session not found: ${sessionId}`, this.id, 'SESSION_NOT_FOUND', true);
    }

    this.cancelledTurns.delete(sessionId);
    const turnId = ++this.turnCounter;
    const latency = this.mockConfig.latencyMs ?? 5;
    const shouldFail =
      message.includes('[error]') ||
      (typeof this.mockConfig.errorRate === 'number' &&
        this.mockConfig.errorRate > 0 &&
        Math.random() < this.mockConfig.errorRate);

    const simulateTools = (this.mockConfig.simulateTools ?? false) || message.includes('[tool]');
    const simulateApproval =
      (this.mockConfig.simulateApproval ?? false) || message.includes('[approval]');
    const streamChunks = (options?.stream ?? true) && (this.mockConfig.streamChunks ?? true);

    return this.generateTurnEvents({
      sessionId,
      message,
      turnId,
      latency,
      shouldFail,
      simulateTools,
      simulateApproval,
      streamChunks,
    });
  }

  private async *generateTurnEvents(params: {
    sessionId: string;
    message: string;
    turnId: number;
    latency: number;
    shouldFail: boolean;
    simulateTools: boolean;
    simulateApproval: boolean;
    streamChunks: boolean;
  }): AsyncGenerator<TypedAgentEvent> {
    const {
      sessionId,
      message,
      turnId,
      latency,
      shouldFail,
      simulateTools,
      simulateApproval,
      streamChunks,
    } = params;

    const emit = (event: TypedAgentEvent): TypedAgentEvent => {
      this.notifyListeners(event);
      return event;
    };

    if (shouldFail) {
      this.setStatus('error');
      yield emit({
        type: 'error',
        payload: { message: 'Simulated mock adapter error', code: 'MOCK_ERROR', recoverable: true },
        source: this.id,
        timestamp: Date.now(),
      });
      yield emit({
        type: 'turn_complete',
        payload: { status: 'failed' },
        source: this.id,
        timestamp: Date.now(),
      });
      this.setStatus('idle');
      return;
    }

    this.setStatus('thinking');
    yield emit({
      type: 'status_change',
      payload: { status: 'thinking', previous: 'idle' },
      source: this.id,
      timestamp: Date.now(),
    });

    if (latency > 0) await sleep(latency);
    if (this.cancelledTurns.has(sessionId)) {
      yield* this.emitCancelled(sessionId);
      return;
    }

    if (simulateTools) {
      const toolCallId = `mock-tool-${turnId}`;
      this.setStatus('working');
      yield emit({
        type: 'tool_start',
        payload: { tool: 'mock_tool', preview: `Executing mock tool for: ${message}`, toolCallId },
        source: this.id,
        timestamp: Date.now(),
      });

      if (simulateApproval) {
        const approvalId = `mock-approval-${turnId}`;
        const deferred = createDeferred<{ decision: AdapterApprovalDecision; reason?: string }>();
        this.pendingApprovals.set(approvalId, { approvalId, resolve: deferred.resolve });

        this.setStatus('waiting_approval');
        yield emit({
          type: 'approval_request',
          payload: {
            approvalId,
            tool: 'mock_tool',
            preview: `Approve mock tool execution for turn ${turnId}`,
            toolCallId,
          },
          source: this.id,
          timestamp: Date.now(),
        });

        const resolution = await deferred.promise;
        this.pendingApprovals.delete(approvalId);

        if (resolution.decision === 'reject') {
          yield emit({
            type: 'tool_error',
            payload: {
              tool: 'mock_tool',
              error: resolution.reason ?? 'Approval rejected',
              toolCallId,
            },
            source: this.id,
            timestamp: Date.now(),
          });
          yield emit({
            type: 'turn_complete',
            payload: { status: 'cancelled' },
            source: this.id,
            timestamp: Date.now(),
          });
          this.setStatus('idle');
          return;
        }
      }

      if (latency > 0) await sleep(latency);
      yield emit({
        type: 'tool_complete',
        payload: {
          tool: 'mock_tool',
          duration: latency,
          preview: 'Mock tool succeeded',
          toolCallId,
        },
        source: this.id,
        timestamp: Date.now(),
      });
    }

    if (this.cancelledTurns.has(sessionId)) {
      yield* this.emitCancelled(sessionId);
      return;
    }

    const fullResponse = `Mock response to: ${message}`;
    if (streamChunks) {
      const midpoint = Math.ceil(fullResponse.length / 2);
      const chunks = [fullResponse.slice(0, midpoint), fullResponse.slice(midpoint)];
      for (const chunk of chunks) {
        if (this.cancelledTurns.has(sessionId)) {
          yield* this.emitCancelled(sessionId);
          return;
        }
        yield emit({
          type: 'message_delta',
          payload: { text: chunk, alreadyStreamed: false },
          source: this.id,
          timestamp: Date.now(),
        });
        if (latency > 0) await sleep(Math.max(1, Math.floor(latency / 2)));
      }
    }

    const usage = {
      promptTokens: message.length,
      completionTokens: fullResponse.length,
      totalTokens: message.length + fullResponse.length,
    };

    yield emit({
      type: 'message_complete',
      payload: { text: fullResponse, usage },
      source: this.id,
      timestamp: Date.now(),
    });

    this.setStatus('idle');
    yield emit({
      type: 'turn_complete',
      payload: { status: 'completed', usage },
      source: this.id,
      timestamp: Date.now(),
    });
  }

  async resolveApproval(
    approvalId: string,
    decision: AdapterApprovalDecision,
    reason?: string
  ): Promise<void> {
    await Promise.resolve();
    const pending = this.pendingApprovals.get(approvalId);
    if (pending) {
      pending.resolve({ decision, reason });
    }
  }

  async cancelTurn(sessionId: string): Promise<void> {
    await Promise.resolve();
    this.cancelledTurns.add(sessionId);
  }

  onEvent(handler: (event: TypedAgentEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  private async *emitCancelled(sessionId: string): AsyncGenerator<TypedAgentEvent> {
    await Promise.resolve();
    this.cancelledTurns.delete(sessionId);
    this.setStatus('idle');
    const event: TypedAgentEvent = {
      type: 'turn_complete',
      payload: { status: 'cancelled' },
      source: this.id,
      timestamp: Date.now(),
    };
    this.notifyListeners(event);
    yield event;
  }

  private setStatus(next: AgentStatus): void {
    const previous = this.status;
    if (previous === next) return;
    this.status = next;
    this.notifyListeners({
      type: 'status_change',
      payload: { status: next, previous },
      source: this.id,
      timestamp: Date.now(),
    });
  }

  private notifyListeners(event: TypedAgentEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
