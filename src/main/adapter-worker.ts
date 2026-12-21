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
  WorkstationSignal,
} from '@shared/types';
import AntigravityAdapter from './adapters/antigravity-adapter';
import ClaudeCodeAdapter from './adapters/claude-code-adapter';
import AnthropicMessagesAdapter from './adapters/anthropic-adapter';
import GeminiAdapter from './adapters/gemini-adapter';
import OpenAIChatAdapter, { NvidiaNimAdapter } from './adapters/openai-chat-adapter';
import CodexAdapter from './adapters/codex-adapter';
import HermesAdapter from './adapters/hermes-adapter';
import LMStudioAdapter from './adapters/lmstudio-adapter';
import MockAdapter from './adapters/mock-adapter';
import OllamaAdapter from './adapters/ollama-adapter';

export type WorkerMethod =
  | 'initialize'
  | 'healthCheck'
  | 'diagnose'
  | 'listModels'
  | 'createSession'
  | 'sendMessage'
  | 'resolveApproval'
  | 'cancelTurn'
  | 'setWorkstationHold'
  | 'shutdown';

export interface WorkerRequestMessage {
  requestId: string;
  method: WorkerMethod;
  payload?: unknown;
  traceId?: string;
}

export type WorkerResponseMessage =
  | { type: 'response'; requestId: string; result?: unknown; error?: string; code?: string }
  | { type: 'stream_event'; requestId: string; event: TypedAgentEvent }
  | { type: 'stream_end'; requestId: string }
  | { type: 'adapter_event'; event: TypedAgentEvent }
  | { type: 'resume_state'; sessionId: string; state: Record<string, string> | null }
  | { type: 'workstation_signal'; signal: WorkstationSignal };

export interface ParentPortLike {
  postMessage(message: WorkerResponseMessage): void;
  on(event: 'message', listener: (ev: { data: unknown }) => void): void;
}

export type WorkerAdapterFactory = () => AgentAdapter;

const SAFE_ADAPTER_ID_PATTERN = /^[a-z0-9_-]+$/i;

const WORKER_ADAPTER_FACTORIES = new Map<string, WorkerAdapterFactory>([
  ['mock', () => new MockAdapter()],
  ['hermes', () => new HermesAdapter()],
  ['ollama', () => new OllamaAdapter()],
  ['lmstudio', () => new LMStudioAdapter()],
  ['codex', () => new CodexAdapter()],
  ['antigravity', () => new AntigravityAdapter()],
  ['claude', () => new ClaudeCodeAdapter()],
  ['openai', () => new OpenAIChatAdapter()],
  ['nvidia', () => new NvidiaNimAdapter()],
  ['anthropic', () => new AnthropicMessagesAdapter()],
  ['google', () => new GeminiAdapter()],
]);

export function registerWorkerAdapterFactory(id: string, factory: WorkerAdapterFactory): void {
  WORKER_ADAPTER_FACTORIES.set(id, factory);
}

export function resolveAdapterById(adapterId: string): AgentAdapter {
  const factory = WORKER_ADAPTER_FACTORIES.get(adapterId);
  if (factory) {
    return factory();
  }
  throw new Error(`Adapter "${adapterId}" is not available or pending ADR approval`);
}

export async function resolveAdapterByIdAsync(adapterId: string): Promise<AgentAdapter> {
  const existing = WORKER_ADAPTER_FACTORIES.get(adapterId);
  if (existing) {
    return existing();
  }
  if (!SAFE_ADAPTER_ID_PATTERN.test(adapterId)) {
    throw new Error(`Invalid adapter identifier "${adapterId}"`);
  }
  try {
    const mod = (await import(`./adapters/${adapterId}-adapter.js`)) as {
      default?: new () => AgentAdapter;
    };
    if (typeof mod.default === 'function') {
      const AdapterClass = mod.default;
      WORKER_ADAPTER_FACTORIES.set(adapterId, () => new AdapterClass());
      return new AdapterClass();
    }
  } catch {
    // Fall through to uniform error
  }
  throw new Error(`Adapter "${adapterId}" is not available or pending ADR approval`);
}

export function createWorkerMessageHandler(
  adapter: AgentAdapter,
  postMessage: (msg: WorkerResponseMessage) => void
): (raw: unknown) => Promise<void> {
  // The host answers getResumeState synchronously, so every change is pushed ahead of the message
  // that could make the runtime read it (session created, turn settled).
  const lastResumeState = new Map<string, string>();
  const publishResumeState = (sessionId: string | undefined): void => {
    if (!sessionId || typeof adapter.getResumeState !== 'function') return;
    const state = adapter.getResumeState(sessionId);
    const serialized = JSON.stringify(state);
    if (lastResumeState.get(sessionId) === serialized) return;
    lastResumeState.set(sessionId, serialized);
    postMessage({ type: 'resume_state', sessionId, state });
  };

  adapter.onEvent(event => {
    publishResumeState(event.sessionId);
    postMessage({ type: 'adapter_event', event });
  });
  adapter.onWorkstationSignal?.(signal => {
    postMessage({ type: 'workstation_signal', signal });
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
        case 'diagnose': {
          if (typeof adapter.diagnose === 'function') {
            const diagnostics = await adapter.diagnose();
            postMessage({ type: 'response', requestId, result: diagnostics });
          } else {
            const health = await adapter.healthCheck();
            postMessage({
              type: 'response',
              requestId,
              result: health.diagnostics ?? {
                adapterId: adapter.id,
                installed: health.healthy,
                authenticated: health.healthy,
                authStatus: health.healthy ? 'unknown' : 'unauthenticated',
                version: health.version,
                errorMessage: health.healthy ? undefined : health.details,
                checkedAt: Date.now(),
              },
            });
          }
          break;
        }
        case 'listModels': {
          if (typeof adapter.listModels === 'function') {
            const rawModels = await adapter.listModels();
            const normalized = rawModels.map(m => {
              const raw = m as {
                id: string;
                name?: string;
                loaded?: boolean;
                quantization?: string;
                contextWindow?: number;
                contextLength?: number;
              };
              return {
                id: raw.id,
                name: raw.name ?? raw.id,
                loaded: raw.loaded,
                quantization: raw.quantization,
                contextWindow: raw.contextWindow ?? raw.contextLength,
              };
            });
            postMessage({ type: 'response', requestId, result: normalized });
          } else {
            postMessage({ type: 'response', requestId, result: [] });
          }
          break;
        }
        case 'createSession': {
          const sessionId = await adapter.createSession(payload as SessionConfig);
          publishResumeState(sessionId);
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
          try {
            for await (const event of stream) {
              const enrichedEvent: TypedAgentEvent = traceId
                ? { ...event, correlationId: event.correlationId ?? traceId }
                : event;
              publishResumeState(sessionId);
              postMessage({ type: 'stream_event', requestId, event: enrichedEvent });
            }
          } catch (streamError) {
            postMessage({
              type: 'stream_event',
              requestId,
              event: {
                type: 'error',
                payload: {
                  message:
                    streamError instanceof Error ? streamError.message : 'Stream execution failed',
                  code: 'STREAM_ERROR',
                  recoverable: true,
                },
                source: adapter.id,
                timestamp: Date.now(),
                sessionId,
                correlationId: traceId,
              },
            });
          } finally {
            publishResumeState(sessionId);
            postMessage({ type: 'stream_end', requestId });
          }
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
        case 'setWorkstationHold': {
          const { sessionId, hold, reason } = payload as {
            sessionId: string;
            hold: boolean;
            reason?: string;
          };
          const result =
            typeof adapter.setWorkstationHold === 'function'
              ? await adapter.setWorkstationHold(sessionId, hold, reason)
              : null;
          postMessage({ type: 'response', requestId, result });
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
        // Keep the adapter's error code (SESSION_NOT_FOUND...) so the host can react to it.
        ...(error instanceof Error && typeof (error as { code?: unknown }).code === 'string'
          ? { code: (error as Error & { code: string }).code }
          : {}),
      });
    }
  };
}

// Bootstrap when executed inside an Electron UtilityProcess
const runtimePort = (process as unknown as { parentPort?: ParentPortLike }).parentPort;
if (runtimePort) {
  const providerKind = process.env.PROVIDER_KIND ?? process.env.ADAPTER_ID ?? 'mock';
  void resolveAdapterByIdAsync(providerKind).then(adapter => {
    const handler = createWorkerMessageHandler(adapter, msg => runtimePort.postMessage(msg));
    runtimePort.on('message', ev => {
      void handler(ev.data);
    });
  });
}
