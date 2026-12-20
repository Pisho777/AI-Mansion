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
import type { WorkstationSignal } from './workstation';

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

/** Authentication state reported by an adapter */
export type AdapterAuthState =
  'authenticated' | 'unauthenticated' | 'api_key' | 'not_required' | 'unknown';

/** Model metadata discovered from an adapter */
export interface AdapterModelInfo {
  id: string;
  name?: string;
  loaded?: boolean;
  quantization?: string;
  contextWindow?: number;
}

/** Structured diagnostic snapshot for an adapter (never contains raw credentials) */
export interface AdapterDiagnostics {
  adapterId: AdapterId;
  providerKind?: string;
  installed: boolean;
  resolvedBinaryPath?: string;
  version?: string;
  authenticated: boolean;
  authStatus: AdapterAuthState;
  authMethod?: string;
  authDetails?: string;
  errorCode?: string;
  errorMessage?: string;
  hint?: string;
  checkedAt: number;
}

/** Result of an adapter health check */
export interface HealthCheckResult {
  healthy: boolean;
  details?: string;
  version?: string;
  capabilities?: Partial<AgentCapabilities>;
  checkedAt?: number;
  diagnostics?: AdapterDiagnostics;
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
  providerKind?: string;
  enabled: boolean;
  status: AgentStatus;
  capabilities: AgentCapabilities;
  healthy: boolean;
  version?: string;
  diagnostics?: AdapterDiagnostics;
  lastError?: string;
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

  /**
   * Provider-side identifiers needed to resume this session after an app restart
   * (passed back through SessionConfig.metadata). Adapters that cannot resume omit it.
   */
  getResumeState?(sessionId: string): Record<string, string> | null;

  /**
   * Whether this instance still knows the session. False after the worker process restarted, so the
   * runtime binds the conversation again instead of sending to a session that no longer exists.
   */
  hasSession?(sessionId: string): boolean;

  /** Subscribe to adapter events; returns an unsubscribe function */
  onEvent(handler: (event: TypedAgentEvent) => void): () => void;

  /** Run extended installation, binary, and authentication diagnostics */
  diagnose?(): Promise<AdapterDiagnostics>;

  /** Discover available models supported by this runtime instance */
  listModels?(): Promise<AdapterModelInfo[]>;

  /**
   * Workstation signals (WS-CAP-01): browser screenshots and actions the agent's MCP tools
   * produced, outside the event stream. Adapters without browser tools omit it.
   */
  onWorkstationSignal?(handler: (signal: WorkstationSignal) => void): () => void;

  /**
   * Holds (true) or releases (false) the agent's browser tool requests of a session while the
   * Master controls its station (WS-CTRL-01). Only adapters that can really pause them implement it.
   */
  setWorkstationHold?(
    sessionId: string,
    hold: boolean,
    reason?: string
  ): { held: boolean; released: number } | Promise<{ held: boolean; released: number }>;

  /** Retrieve conversation history for a session if supported by runtime */
  getHistory?(
    sessionId: string
  ): Promise<Array<{ role: string; content: string; timestamp?: number }>>;
}

/** Constructor type for dynamically discovered adapters */
export type AgentAdapterConstructor = new () => AgentAdapter;
