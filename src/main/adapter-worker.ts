/**
 * Adapter Worker — AI MANSION
 * Isolated UtilityProcess entry point hosting a single AgentAdapter instance (ADR-009).
 */

import type {
  AdapterApprovalDecision,
  AdapterConfig,
  AgentAdapter,
  MessageOptions,
  SessionConfig,
  TypedAgentEvent,
} from '@shared/types';
import HermesAdapter from './adapters/hermes-adapter';
import LMStudioAdapter from './adapters/lmstudio-adapter';
import MockAdapter from './adapters/mock-adapter';
import OllamaAdapter from './adapters/ollama-adapter';

export type WorkerMethod =
  | 'initialize'
  | 'healthCheck'
  | 'createSession'
  | 'sendMessage'
  | 'resolveApproval'
  | 'cancelTurn'
  | 'shutdown';

export interface WorkerRequestMessage {
  requestId: string;
  method: WorkerMethod;
  payload?: unknown;
  traceId?: string;
}

export type WorkerResponseMessage =
  | { type: 'response'; requestId: string; result?: unknown; error?: string }
  | { type: 'stream_event'; requestId: string; event: TypedAgentEvent }
  | { type: 'stream_end'; requestId: string }
  | { type: 'adapter_event'; event: TypedAgentEvent };

export interface ParentPortLike {
  postMessage(message: WorkerResponseMessage): void;
  on(event: 'message', listener: (ev: { data: unknown }) => void): void;
}

export function resolveAdapterById(adapterId: string): AgentAdapter {
  switch (adapterId) {
    case 'mock':
      return new MockAdapter();
    case 'hermes':
      return new HermesAdapter();
    case 'ollama':
      return new OllamaAdapter();
    case 'lmstudio':
      return new LMStudioAdapter();
    default:
      throw new Error(`Adapter "${adapterId}" is not available or pending ADR approval`);
  }
}

export function createWorkerMessageHandler(
  adapter: AgentAdapter,
  postMessage: (msg: WorkerResponseMessage) => void
): (raw: unknown) => Promise<void> {
  adapter.onEvent(event => {
    postMessage({ type: 'adapter_event', event });
  });

  return async (raw: unknown): Promise<void> => {
    if (!raw || typeof raw !== 'object') {
      return;
    }
    const req = raw as Partial<WorkerRequestMessage>;
    if (typeof req.requestId !== 'string' || typeof req.method !== 'string') {
      return;
    }
    const { requestId, method, payload, traceId } = req as WorkerRequestMessage;

    try {
      switch (method) {
        case 'initialize': {
          await adapter.initialize(payload as AdapterConfig);
          postMessage({ type: 'response', requestId, result: { ok: true } });
          break;
        }
        case 'healthCheck': {
          const result = await adapter.healthCheck();
          postMessage({ type: 'response', requestId, result });
          break;
        }
        case 'createSession': {
          const sessionId = await adapter.createSession(payload as SessionConfig);
          postMessage({ type: 'response', requestId, result: sessionId });
          break;
        }
        case 'sendMessage': {
          const { sessionId, message, options } = payload as {
            sessionId: string;
            message: string;
            options?: MessageOptions;
          };
          const stream = await adapter.sendMessage(sessionId, message, options);
          postMessage({ type: 'response', requestId, result: { streaming: true } });
          for await (const event of stream) {
            const enrichedEvent: TypedAgentEvent = traceId
              ? { ...event, correlationId: event.correlationId ?? traceId }
              : event;
            postMessage({ type: 'stream_event', requestId, event: enrichedEvent });
          }
          postMessage({ type: 'stream_end', requestId });
          break;
        }
        case 'resolveApproval': {
          const { approvalId, decision, reason } = payload as {
            approvalId: string;
            decision: AdapterApprovalDecision;
            reason?: string;
          };
          await adapter.resolveApproval(approvalId, decision, reason);
          postMessage({ type: 'response', requestId, result: { ok: true } });
          break;
        }
        case 'cancelTurn': {
          const { sessionId } = payload as { sessionId: string };
          await adapter.cancelTurn(sessionId);
          postMessage({ type: 'response', requestId, result: { ok: true } });
          break;
        }
        case 'shutdown': {
          await adapter.shutdown();
          postMessage({ type: 'response', requestId, result: { ok: true } });
          break;
        }
      }
    } catch (error) {
      postMessage({
        type: 'response',
        requestId,
        error: error instanceof Error ? error.message : 'Unknown worker error',
      });
    }
  };
}

// Bootstrap when executed inside an Electron UtilityProcess
const runtimePort = (process as unknown as { parentPort?: ParentPortLike }).parentPort;
if (runtimePort) {
  const adapterId = process.env.ADAPTER_ID ?? 'mock';
  const adapter = resolveAdapterById(adapterId);
  const handler = createWorkerMessageHandler(adapter, msg => runtimePort.postMessage(msg));
  runtimePort.on('message', ev => {
    void handler(ev.data);
  });
}
