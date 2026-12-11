/**
 * State Recovery Manager — AI MANSION
 * Handles recovery of agent state after reconnection or restart.
 * Tracks last known state per session/execution for consistent recovery.
 */

import { generateUUID } from '@shared/utils';
import type { AdapterId, TypedAgentEvent, AgentStatus } from '@shared/types';

/**
 * Represents the last known state of an agent session.
 */
export interface SessionState {
  sessionId: string;
  adapterId: AdapterId;
  status: AgentStatus;
  lastEvent?: TypedAgentEvent;
  lastEventTimestamp?: number;
  createdAt: number;
  updatedAt: number;
  metadata: Record<string, unknown>;
}

/**
 * Represents the last known state of an agent execution/run.
 */
export interface ExecutionState {
  runId: string;
  sessionId: string;
  adapterId: AdapterId;
  status: AgentStatus;
  lastEvent?: TypedAgentEvent;
  lastEventTimestamp?: number;
  progress?: number; // 0-100
  error?: string;
  createdAt: number;
  updatedAt: number;
  metadata: Record<string, unknown>;
}

/**
 * Represents the recovery result for an agent.
 */
export interface AgentRecoveryState {
  agentId: AdapterId;
  isConnected: boolean;
  status: AgentStatus;
  activeSessions: SessionState[];
  activeExecutions: ExecutionState[];
  lastKnownState?: TypedAgentEvent;
  recoveryTimestamp: number;
  recoverable: boolean;
  missingExecutions: string[]; // Run IDs that were active but may have been lost
}

/**
 * Configuration for state recovery.
 */
export interface RecoveryConfig {
  maxSessionsPerAgent: number;
  maxExecutionsPerSession: number;
  stateRetentionMs: number;
  enableAutoCleanup: boolean;
  cleanupIntervalMs: number;
}

/**
 * Recovery event types.
 */
export type RecoveryEventType =
  | 'state_saved'
  | 'state_restored'
  | 'state_recovered'
  | 'state_lost'
  | 'session_restored'
  | 'execution_restored'
  | 'cleanup_performed';

/**
 * Recovery event payload.
 */
export interface RecoveryEvent {
  type: RecoveryEventType;
  agentId: AdapterId;
  timestamp: number;
  payload: Record<string, unknown>;
  correlationId?: string;
}

/**
 * Recovery statistics.
 */
export interface RecoveryStats {
  totalSessions: number;
  activeSessions: number;
  totalExecutions: number;
  activeExecutions: number;
  recoveredExecutions: number;
  lostExecutions: number;
  cleanupCount: number;
}

/**
 * State Recovery Manager - tracks and recovers agent execution state.
 */
export class StateRecoveryManager {
  private readonly sessions = new Map<string, SessionState>();
  private readonly executions = new Map<string, ExecutionState>();
  private readonly agentSessions = new Map<AdapterId, Set<string>>(); // agentId -> sessionIds
  private readonly sessionExecutions = new Map<string, Set<string>>(); // sessionId -> runIds
  private readonly recoveryListeners = new Map<string, (event: RecoveryEvent) => void>();
  private readonly options: Required<RecoveryConfig>;
  private stats: RecoveryStats = {
    totalSessions: 0,
    activeSessions: 0,
    totalExecutions: 0,
    activeExecutions: 0,
    recoveredExecutions: 0,
    lostExecutions: 0,
    cleanupCount: 0,
  };
  private cleanupInterval?: NodeJS.Timeout;

  constructor(options: Partial<RecoveryConfig> = {}) {
    this.options = {
      maxSessionsPerAgent: options.maxSessionsPerAgent ?? 50,
      maxExecutionsPerSession: options.maxExecutionsPerSession ?? 100,
      stateRetentionMs: options.stateRetentionMs ?? 24 * 60 * 60 * 1000,
      enableAutoCleanup: options.enableAutoCleanup ?? true,
      cleanupIntervalMs: options.cleanupIntervalMs ?? 60 * 60 * 1000,
    };

    if (this.options.enableAutoCleanup) {
      this.startCleanupInterval();
    }
  }

  /**
   * Register or update a session state.
   */
  registerSession(state: SessionState): void {
    const session: SessionState = {
      ...state,
      updatedAt: Date.now(),
    };

    this.sessions.set(session.sessionId, session);

    // Track agent -> sessions mapping
    let agentSessions = this.agentSessions.get(session.adapterId);
    if (!agentSessions) {
      agentSessions = new Set();
      this.agentSessions.set(session.adapterId, agentSessions);
    }
    agentSessions.add(session.sessionId);

    // Enforce max sessions per agent
    if (agentSessions.size > this.options.maxSessionsPerAgent) {
      const sortedSessions = Array.from(agentSessions.values())
        .map(sid => this.sessions.get(sid)!)
        .sort((a, b) => a.updatedAt - b.updatedAt);
      const toRemove = sortedSessions.slice(
        0,
        agentSessions.size - this.options.maxSessionsPerAgent
      );
      for (const sessionToRemove of toRemove) {
        this.removeSession(sessionToRemove.sessionId);
      }
    }

    this.emitEvent({
      type: 'state_saved',
      agentId: session.adapterId,
      timestamp: session.updatedAt,
      payload: { sessionId: session.sessionId, status: session.status },
    });

    this.updateStats();
  }

  /**
   * Get session state by ID.
   */
  getSession(sessionId: string): SessionState | null {
    return this.sessions.get(sessionId) ?? null;
  }

  /**
   * Get all sessions for an agent.
   */
  getSessionsForAgent(agentId: AdapterId): SessionState[] {
    const sessionIds = this.agentSessions.get(agentId);
    if (!sessionIds) return [];

    return Array.from(sessionIds)
      .map(sid => this.sessions.get(sid))
      .filter((s): s is SessionState => s !== undefined);
  }

  /**
   * Register or update an execution state.
   */
  registerExecution(state: ExecutionState): void {
    const execution: ExecutionState = {
      ...state,
      updatedAt: Date.now(),
    };

    this.executions.set(execution.runId, execution);

    // Track session -> executions mapping
    let executionsForSession = this.sessionExecutions.get(execution.sessionId);
    if (!executionsForSession) {
      executionsForSession = new Set();
      this.sessionExecutions.set(execution.sessionId, executionsForSession);
    }
    executionsForSession.add(execution.runId);

    // Enforce max executions per session
    if (executionsForSession.size > this.options.maxExecutionsPerSession) {
      const sortedExecs = Array.from(executionsForSession.values())
        .map(rid => this.executions.get(rid)!)
        .sort((a, b) => a.updatedAt - b.updatedAt);
      const toRemove = sortedExecs.slice(
        0,
        executionsForSession.size - this.options.maxExecutionsPerSession
      );
      for (const execToRemove of toRemove) {
        this.removeExecution(execToRemove.runId);
      }
    }

    this.emitEvent({
      type: 'state_saved',
      agentId: execution.adapterId,
      timestamp: execution.updatedAt,
      payload: { runId: execution.runId, sessionId: execution.sessionId, status: execution.status },
    });

    this.updateStats();
  }

  /**
   * Get execution state by run ID.
   */
  getExecution(runId: string): ExecutionState | null {
    return this.executions.get(runId) ?? null;
  }

  /**
   * Get all executions for a session.
   */
  getExecutionsForSession(sessionId: string): ExecutionState[] {
    const runIds = this.sessionExecutions.get(sessionId);
    if (!runIds) return [];

    return Array.from(runIds)
      .map(rid => this.executions.get(rid))
      .filter((e): e is ExecutionState => e !== undefined);
  }

  /**
   * Get all executions for an agent.
   */
  getExecutionsForAgent(agentId: AdapterId): ExecutionState[] {
    return Array.from(this.executions.values()).filter(e => e.adapterId === agentId);
  }

  /**
   * Get full recovery state for an agent.
   */
  getRecoveryState(agentId: AdapterId): AgentRecoveryState | null {
    const sessions = this.getSessionsForAgent(agentId);
    const executions = this.getExecutionsForAgent(agentId);

    if (sessions.length === 0 && executions.length === 0) {
      return null;
    }

    const lastKnownState = sessions.reduce(
      (latest, s) => {
        const ts = s.lastEventTimestamp ?? 0;
        const latestTs = latest
          ? ((latest as { lastEventTimestamp?: number }).lastEventTimestamp ?? 0)
          : 0;
        if (!latest || ts > latestTs) {
          return s.lastEvent;
        }
        return latest;
      },
      undefined as TypedAgentEvent | undefined
    );

    const agentStatus = sessions.length > 0 ? sessions[0]!.status : 'offline';

    const isConnected = sessions.some(s => s.status !== 'disconnected' && s.status !== 'offline');

    const recoverableExecutions = executions.filter(
      e =>
        e.status === 'working' || e.status === 'waiting_response' || e.status === 'waiting_approval'
    );

    const missingExecutions = executions
      .filter(e => e.status === 'error' || e.status === 'disconnected')
      .map(e => e.runId);

    return {
      agentId,
      isConnected,
      status: agentStatus,
      activeSessions: sessions,
      activeExecutions: executions,
      lastKnownState,
      recoveryTimestamp: Date.now(),
      recoverable:
        recoverableExecutions.length > 0 || recoverableExecutions.length === executions.length,
      missingExecutions,
    };
  }

  /**
   * Remove a session and its executions.
   */
  removeSession(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;

    // Remove executions associated with this session
    const runIds = this.sessionExecutions.get(sessionId);
    if (runIds) {
      for (const runId of runIds) {
        this.removeExecution(runId);
      }
      this.sessionExecutions.delete(sessionId);
    }

    // Remove from agent mapping
    const agentSessions = this.agentSessions.get(session.adapterId);
    if (agentSessions) {
      agentSessions.delete(sessionId);
      if (agentSessions.size === 0) {
        this.agentSessions.delete(session.adapterId);
      }
    }

    this.sessions.delete(sessionId);
    this.emitEvent({
      type: 'state_recovered', // session removed is also state recovery
      agentId: session.adapterId,
      timestamp: Date.now(),
      payload: { sessionId, action: 'removed' },
    });

    this.updateStats();
    return true;
  }

  /**
   * Remove an execution.
   */
  removeExecution(runId: string): boolean {
    const execution = this.executions.get(runId);
    if (!execution) return false;

    // Remove from session mapping
    const runIds = this.sessionExecutions.get(execution.sessionId);
    if (runIds) {
      runIds.delete(runId);
      if (runIds.size === 0) {
        this.sessionExecutions.delete(execution.sessionId);
      }
    }

    this.executions.delete(runId);
    this.updateStats();
    return true;
  }

  /**
   * Mark an execution as recovered after reconnection.
   */
  markExecutionRecovered(runId: string): boolean {
    const execution = this.executions.get(runId);
    if (!execution) return false;

    execution.status = 'idle'; // Reset to idle after recovery
    execution.updatedAt = Date.now();

    this.emitEvent({
      type: 'execution_restored',
      agentId: execution.adapterId,
      timestamp: execution.updatedAt,
      payload: { runId, sessionId: execution.sessionId },
    });

    this.updateStats();
    return true;
  }

  /**
   * Perform cleanup of expired states.
   */
  cleanupExpiredStates(): number {
    const now = Date.now();
    const retentionMs = this.options.stateRetentionMs;
    let removedCount = 0;

    // Remove expired sessions
    for (const [sessionId, session] of this.sessions.entries()) {
      if (now - session.updatedAt > retentionMs) {
        this.removeSession(sessionId);
        removedCount++;
      }
    }

    // Remove expired executions (orphaned ones not tied to active sessions)
    for (const [runId, execution] of this.executions.entries()) {
      if (now - execution.updatedAt > retentionMs) {
        // Check if session is still active
        const session = this.sessions.get(execution.sessionId);
        if (!session || now - session.updatedAt > retentionMs) {
          this.removeExecution(runId);
          removedCount++;
        }
      }
    }

    if (removedCount > 0) {
      this.emitEvent({
        type: 'cleanup_performed',
        agentId: 'system',
        timestamp: now,
        payload: { removedCount },
      });
    }

    this.stats.cleanupCount += removedCount;
    this.updateStats();
    return removedCount;
  }

  /**
   * Get recovery statistics.
   */
  getStats(): RecoveryStats {
    return { ...this.stats };
  }

  /**
   * Subscribe to recovery events.
   */
  onRecoveryEvent(listener: (event: RecoveryEvent) => void): string {
    const id = generateUUID();
    this.recoveryListeners.set(id, listener);
    return id;
  }

  /**
   * Unsubscribe from recovery events.
   */
  offRecoveryEvent(listenerId: string): boolean {
    return this.recoveryListeners.delete(listenerId);
  }

  /**
   * Shutdown and cleanup.
   */
  shutdown(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = undefined;
    }
    this.sessions.clear();
    this.executions.clear();
    this.agentSessions.clear();
    this.sessionExecutions.clear();
    this.recoveryListeners.clear();
  }

  // Private methods

  private emitEvent(event: RecoveryEvent): void {
    for (const listener of this.recoveryListeners.values()) {
      try {
        listener(event);
      } catch (error) {
        console.error('[StateRecoveryManager] Listener error:', error);
      }
    }
  }

  private updateStats(): void {
    let activeSessions = 0;
    let activeExecutions = 0;
    let recoveredExecutions = 0;
    let lostExecutions = 0;

    for (const session of this.sessions.values()) {
      if (session.status !== 'disconnected' && session.status !== 'offline') {
        activeSessions++;
      }
    }

    for (const execution of this.executions.values()) {
      if (execution.status !== 'disconnected' && execution.status !== 'offline') {
        activeExecutions++;
      }
      if (execution.status === 'error') {
        lostExecutions++;
      }
      if (execution.status === 'idle' || execution.status === 'working') {
        recoveredExecutions++;
      }
    }

    this.stats = {
      totalSessions: this.sessions.size,
      activeSessions,
      totalExecutions: this.executions.size,
      activeExecutions,
      recoveredExecutions,
      lostExecutions,
      cleanupCount: this.stats.cleanupCount,
    };
  }

  private startCleanupInterval(): void {
    this.cleanupInterval = setInterval(() => {
      this.cleanupExpiredStates();
    }, this.options.cleanupIntervalMs);
  }
}

/**
 * Factory function to create a configured state recovery manager.
 */
export function createStateRecoveryManager(options: RecoveryConfig): StateRecoveryManager {
  return new StateRecoveryManager(options);
}
