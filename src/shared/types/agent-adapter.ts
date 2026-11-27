/**
 * Agent Adapter Contracts — AI MANSION
 * Modular adapter interface and lifecycle contracts (ADR-009).
 * Shared across Main, Adapter Workers, and Renderer.
 */

import type {
  AdapterConfig,
  AdapterId,
  AgentCapabilities,
  AgentStatus,
  MessageOptions,
  SessionConfig,
  TypedAgentEvent,
} from './index';

export type {
  AdapterConfig,
  AdapterId,
  AgentCapabilities,
  AgentEventType,
  AgentStatus,
  Attachment,
  MessageOptions,
  PermissionSet,
  SessionConfig,
  TokenUsage,
  TypedAgentEvent,
} from './index';

/** Result of an adapter health check */
export interface HealthCheckResult {
  healthy: boolean;
  details?: string;
  version?: string;
  capabilities?: Partial<AgentCapabilities>;
  checkedAt?: number;
}

/** Decision for a pending approval request */
export type AdapterApprovalDecision = 'approve' | 'reject';

/** Configuration specific to MockAdapter for testing and validation */
export interface MockAdapterConfig {
  latencyMs?: number;
  errorRate?: number;
  capabilities?: Partial<AgentCapabilities>;
  simulateApproval?: boolean;
  simulateTools?: boolean;
  streamChunks?: boolean;
  version?: string;
}

/** Safe adapter metadata exposed to Renderer/UI (never includes secrets) */
export interface AdapterPublicInfo {
  id: AdapterId;
  name: string;
  enabled: boolean;
  status: AgentStatus;
  capabilities: AgentCapabilities;
  healthy: boolean;
  version?: string;
}

/** Core contract implemented by every AI agent adapter */
export interface AgentAdapter {
  /** Unique identifier (used in logs, events, config) */
  readonly id: AdapterId;

  /** Human-friendly display name */
  readonly name: string;

  /** Declared capabilities (static or updated dynamically via healthCheck) */
  readonly capabilities: AgentCapabilities;

  /** Initialize adapter (connections, handshakes, validation) */
  initialize(config: AdapterConfig): Promise<void>;

  /** Lightweight health check (ping, version, capabilities) */
  healthCheck(): Promise<HealthCheckResult>;

  /** Graceful shutdown (close connections, terminate child processes) */
  shutdown(): Promise<void>;

  /** Create or resume a conversation session */
  createSession(config: SessionConfig): Promise<string>;

  /** Send a message and receive a stream of normalized events */
  sendMessage(
    sessionId: string,
    message: string,
    options?: MessageOptions
  ): Promise<AsyncIterable<TypedAgentEvent>>;

  /** Resolve a pending human-in-the-loop approval */
  resolveApproval(
    approvalId: string,
    decision: AdapterApprovalDecision,
    reason?: string
  ): Promise<void>;

  /** Cancel an in-progress turn */
  cancelTurn(sessionId: string): Promise<void>;

  /** Subscribe to adapter events; returns an unsubscribe function */
  onEvent(handler: (event: TypedAgentEvent) => void): () => void;
}

/** Constructor type for dynamically discovered adapters */
export type AgentAdapterConstructor = new () => AgentAdapter;
