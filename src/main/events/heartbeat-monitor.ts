/**
 * Heartbeat Monitor — AI MANSION
 * Monitors agent availability and connection health via heartbeat signals.
 */

import { generateUUID } from '@shared/utils';
import type { AdapterId, HealthCheckResult } from '@shared/types';

/**
 * Configuration for heartbeat monitoring.
 */
export interface HeartbeatOptions {
  defaultIntervalMs: number;
  timeoutMultiplier: number;
  maxConsecutiveFailures: number;
  enableAutoRecovery: boolean;
}

/**
 * Heartbeat status for an agent.
 */
export interface HeartbeatStatus {
  agentId: AdapterId;
  status: 'healthy' | 'degraded' | 'unhealthy' | 'unknown';
  lastHeartbeat: number;
  lastHealthCheck?: HealthCheckResult;
  consecutiveFailures: number;
  missedHeartbeats: number;
  expectedInterval: number;
  lastStatusChange: number;
  metadata: Record<string, unknown>;
}

/**
 * Heartbeat configuration per agent.
 */
export interface AgentHeartbeatConfig {
  agentId: AdapterId;
  intervalMs: number;
  timeoutMultiplier: number;
  maxConsecutiveFailures: number;
  enableAutoRecovery: boolean;
  customHealthCheck?: () => Promise<HealthCheckResult>;
  /**
   * Run customHealthCheck on this cadence even while the agent is idle. For cheap HTTP
   * providers whose process can stay alive while the remote service goes down (Hermes):
   * without it an idle agent kept showing "connected" until the next message failed.
   */
  probeIntervalMs?: number;
}

/**
 * Heartbeat event types.
 */
export type HeartbeatEventType =
  | 'heartbeat_received'
  | 'heartbeat_missed'
  | 'health_check_passed'
  | 'health_check_failed'
  | 'status_changed'
  | 'recovery_attempted'
  | 'recovery_succeeded'
  | 'recovery_failed'
  | 'agent_registered'
  | 'agent_unregistered';

/**
 * Heartbeat event payload.
 */
export interface HeartbeatEvent {
  type: HeartbeatEventType;
  agentId: AdapterId;
  timestamp: number;
  payload: Record<string, unknown>;
  correlationId?: string;
}

/**
 * Heartbeat statistics.
 */
export interface HeartbeatStats {
  totalAgents: number;
  healthy: number;
  degraded: number;
  unhealthy: number;
  unknown: number;
  totalMissed: number;
  totalRecoveries: number;
  avgResponseTime: number;
}

/**
 * Heartbeat Monitor - tracks agent availability via heartbeats and health checks.
 */
export class HeartbeatMonitor {
  private readonly configs = new Map<AdapterId, AgentHeartbeatConfig>();
  private readonly statuses = new Map<AdapterId, HeartbeatStatus>();
  private readonly intervals = new Map<AdapterId, NodeJS.Timeout>();
  private readonly lastProbeAt = new Map<AdapterId, number>();
  private readonly probing = new Set<AdapterId>();
  private readonly eventListeners = new Map<string, (event: HeartbeatEvent) => void>();
  private readonly options: Required<{
    defaultIntervalMs: number;
    timeoutMultiplier: number;
    maxConsecutiveFailures: number;
    enableAutoRecovery: boolean;
  }>;
  private stats: HeartbeatStats = {
    totalAgents: 0,
    healthy: 0,
    degraded: 0,
    unhealthy: 0,
    unknown: 0,
    totalMissed: 0,
    totalRecoveries: 0,
    avgResponseTime: 0,
  };
  private responseTimes: number[] = [];

  constructor(options: Partial<HeartbeatOptions> = {}) {
    this.options = {
      defaultIntervalMs: options.defaultIntervalMs ?? 15000,
      timeoutMultiplier: options.timeoutMultiplier ?? 3,
      maxConsecutiveFailures: options.maxConsecutiveFailures ?? 3,
      enableAutoRecovery: options.enableAutoRecovery ?? true,
    };
  }

  /**
   * Register an agent for heartbeat monitoring.
   */
  registerAgent(config: AgentHeartbeatConfig): void {
    if (this.configs.has(config.agentId)) {
      this.unregisterAgent(config.agentId);
    }

    const intervalMs = config.intervalMs;

    const status: HeartbeatStatus = {
      agentId: config.agentId,
      status: 'unknown',
      lastHeartbeat: 0,
      consecutiveFailures: 0,
      missedHeartbeats: 0,
      expectedInterval: intervalMs,
      lastStatusChange: Date.now(),
      metadata: {},
    };

    this.configs.set(config.agentId, config);
    this.statuses.set(config.agentId, status);
    this.updateStats();

    this.startMonitoring(config.agentId);

    if (config.customHealthCheck) {
      void this.performHealthCheck(config.agentId);
    }

    this.emitEvent({
      type: 'agent_registered',
      agentId: config.agentId,
      timestamp: Date.now(),
      payload: { config },
      correlationId: config.agentId,
    });
  }

  /**
   * Unregister an agent from monitoring.
   */
  unregisterAgent(agentId: AdapterId): void {
    const interval = this.intervals.get(agentId);
    if (interval) {
      clearInterval(interval);
      this.intervals.delete(agentId);
    }

    this.configs.delete(agentId);
    this.statuses.delete(agentId);
    this.updateStats();
    this.emitEvent({
      type: 'agent_unregistered',
      agentId,
      timestamp: Date.now(),
      payload: {},
    });
  }

  /**
   * Record a heartbeat from an agent.
   */
  receiveHeartbeat(agentId: AdapterId, metadata: Record<string, unknown> = {}): boolean {
    const config = this.configs.get(agentId);
    const status = this.statuses.get(agentId);

    if (!config || !status) {
      return false;
    }

    const now = Date.now();
    const timeSinceLastHeartbeat = status.lastHeartbeat > 0 ? now - status.lastHeartbeat : 0;

    status.lastHeartbeat = now;
    status.missedHeartbeats = 0;
    status.metadata = { ...status.metadata, ...metadata };

    if (status.lastHeartbeat > 0) {
      const responseTime = timeSinceLastHeartbeat;
      this.responseTimes.push(responseTime);
      if (this.responseTimes.length > 100) {
        this.responseTimes.shift();
      }
    }

    if (status.status !== 'healthy') {
      this.updateAgentStatus(agentId, 'healthy');
    }

    this.emitEvent({
      type: 'heartbeat_received',
      agentId,
      timestamp: now,
      payload: {
        interval: timeSinceLastHeartbeat,
        metadata,
      },
    });

    this.restartMonitoring(agentId);
    return true;
  }

  /**
   * Perform a health check on an agent.
   */
  async performHealthCheck(agentId: AdapterId): Promise<HealthCheckResult | null> {
    const config = this.configs.get(agentId);
    const status = this.statuses.get(agentId);

    if (!config || !status) {
      return null;
    }

    const startTime = Date.now();
    let result: HealthCheckResult;

    try {
      if (config.customHealthCheck) {
        result = await config.customHealthCheck();
      } else {
        const timeSinceHeartbeat = Date.now() - status.lastHeartbeat;
        const isHealthy =
          status.lastHeartbeat > 0 &&
          timeSinceHeartbeat < config.intervalMs * this.options.timeoutMultiplier;

        result = {
          healthy: isHealthy,
          details: isHealthy ? 'Heartbeat within expected interval' : 'No recent heartbeat',
          checkedAt: Date.now(),
        };
      }
    } catch (error) {
      result = {
        healthy: false,
        details: error instanceof Error ? error.message : 'Health check failed',
        checkedAt: Date.now(),
      };
    }

    const responseTime = Date.now() - startTime;
    this.responseTimes.push(responseTime);
    if (this.responseTimes.length > 100) {
      this.responseTimes.shift();
    }

    status.lastHealthCheck = result;

    if (result.healthy) {
      status.consecutiveFailures = 0;
      this.emitEvent({
        type: 'health_check_passed',
        agentId: status.agentId,
        timestamp: Date.now(),
        payload: { responseTime, details: result.details },
      });

      if (status.status !== 'healthy') {
        this.updateAgentStatus(agentId, 'healthy');
      }
    } else {
      status.consecutiveFailures++;
      this.emitEvent({
        type: 'health_check_failed',
        agentId: status.agentId,
        timestamp: Date.now(),
        payload: {
          failureCount: status.consecutiveFailures,
          details: result.details,
        },
      });

      if (status.consecutiveFailures >= this.options.maxConsecutiveFailures) {
        this.updateAgentStatus(agentId, 'unhealthy');

        if (this.options.enableAutoRecovery) {
          void this.attemptRecovery(agentId);
        }
      } else if (status.consecutiveFailures >= Math.ceil(this.options.maxConsecutiveFailures / 2)) {
        this.updateAgentStatus(agentId, 'degraded');
      }
    }

    this.updateStats();
    return result;
  }

  /**
   * Attempt to recover an unhealthy agent.
   */
  async attemptRecovery(agentId: AdapterId): Promise<boolean> {
    const config = this.configs.get(agentId);
    const status = this.statuses.get(agentId);

    if (!config || !status) {
      return false;
    }

    this.emitEvent({
      type: 'recovery_attempted',
      agentId,
      timestamp: Date.now(),
      payload: { attemptNumber: status.consecutiveFailures },
    });

    if (config.customHealthCheck) {
      try {
        const result = await config.customHealthCheck();
        if (result.healthy) {
          status.consecutiveFailures = 0;
          this.updateAgentStatus(agentId, 'healthy');

          this.emitEvent({
            type: 'recovery_succeeded',
            agentId,
            timestamp: Date.now(),
            payload: {},
          });

          this.stats.totalRecoveries++;
          this.updateStats();
          return true;
        }
      } catch {
        // Recovery failed
      }
    }

    this.emitEvent({
      type: 'recovery_failed',
      agentId,
      timestamp: Date.now(),
      payload: {},
    });

    return false;
  }

  /**
   * Get current status of an agent.
   */
  getAgentStatus(agentId: AdapterId): HeartbeatStatus | null {
    return this.statuses.get(agentId) ?? null;
  }

  /**
   * Get all agent statuses.
   */
  getAllStatuses(): HeartbeatStatus[] {
    return Array.from(this.statuses.values());
  }

  /**
   * Get overall heartbeat statistics.
   */
  getStats(): HeartbeatStats {
    return { ...this.stats };
  }

  /**
   * Get agents by status.
   */
  getAgentsByStatus(status: HeartbeatStatus['status']): HeartbeatStatus[] {
    return Array.from(this.statuses.values()).filter(s => s.status === status);
  }

  /**
   * Subscribe to heartbeat events.
   */
  onHeartbeatEvent(listener: (event: HeartbeatEvent) => void): string {
    const id = generateUUID();
    this.eventListeners.set(id, listener);
    return id;
  }

  /**
   * Unsubscribe from heartbeat events.
   */
  offHeartbeatEvent(listenerId: string): boolean {
    return this.eventListeners.delete(listenerId);
  }

  /**
   * Shutdown the monitor and cleanup.
   */
  shutdown(): void {
    for (const interval of this.intervals.values()) {
      clearInterval(interval);
    }
    this.intervals.clear();
    this.configs.clear();
    this.statuses.clear();
    this.eventListeners.clear();
    this.responseTimes.length = 0;
  }

  // Private methods

  private startMonitoring(agentId: AdapterId): void {
    const config = this.configs.get(agentId);
    if (!config) return;

    const intervalMs = config.intervalMs;
    const timeoutMs = intervalMs * config.timeoutMultiplier;

    const check = () => {
      const status = this.statuses.get(agentId);
      if (!status) return;

      if (config.probeIntervalMs && config.customHealthCheck && !this.probing.has(agentId)) {
        const last = this.lastProbeAt.get(agentId) ?? 0;
        if (Date.now() - last >= config.probeIntervalMs) {
          this.lastProbeAt.set(agentId, Date.now());
          this.probing.add(agentId);
          void this.performHealthCheck(agentId).finally(() => this.probing.delete(agentId));
        }
      }

      const timeSinceHeartbeat = Date.now() - status.lastHeartbeat;

      if (status.lastHeartbeat > 0 && timeSinceHeartbeat > timeoutMs) {
        status.missedHeartbeats++;
        this.stats.totalMissed++;

        this.emitEvent({
          type: 'heartbeat_missed',
          agentId: status.agentId,
          timestamp: Date.now(),
          payload: {
            missedCount: status.missedHeartbeats,
            timeSinceHeartbeat,
            timeoutMs,
          },
        });

        if (status.missedHeartbeats >= this.options.timeoutMultiplier) {
          if (status.status !== 'unhealthy') {
            this.updateAgentStatus(agentId, 'unhealthy');
          }
        } else if (status.missedHeartbeats >= Math.ceil(this.options.timeoutMultiplier / 2)) {
          if (status.status === 'healthy') {
            this.updateAgentStatus(agentId, 'degraded');
          }
        }
      }
    };

    check();
    const interval = setInterval(
      check,
      config.probeIntervalMs
        ? Math.min(config.intervalMs, config.probeIntervalMs)
        : config.intervalMs
    );
    this.intervals.set(agentId, interval);
  }

  private restartMonitoring(agentId: AdapterId): void {
    const interval = this.intervals.get(agentId);
    if (interval) {
      clearInterval(interval);
    }
    this.startMonitoring(agentId);
  }

  private updateAgentStatus(agentId: AdapterId, newStatus: HeartbeatStatus['status']): void {
    const status = this.statuses.get(agentId);
    if (!status) return;

    const oldStatus = status.status;
    if (oldStatus === newStatus) return;

    status.status = newStatus;
    status.lastStatusChange = Date.now();
    this.updateStats();

    this.emitEvent({
      type: 'status_changed',
      agentId,
      timestamp: Date.now(),
      payload: {
        previousStatus: oldStatus,
        newStatus,
      },
    });
  }

  private updateStats(): void {
    let healthy = 0,
      degraded = 0,
      unhealthy = 0,
      unknown = 0;

    for (const status of this.statuses.values()) {
      switch (status.status) {
        case 'healthy':
          healthy++;
          break;
        case 'degraded':
          degraded++;
          break;
        case 'unhealthy':
          unhealthy++;
          break;
        case 'unknown':
          unknown++;
          break;
      }
    }

    this.stats = {
      totalAgents: this.statuses.size,
      healthy,
      degraded,
      unhealthy,
      unknown,
      totalMissed: this.stats.totalMissed,
      totalRecoveries: this.stats.totalRecoveries,
      avgResponseTime:
        this.responseTimes.length > 0
          ? this.responseTimes.reduce((a, b) => a + b, 0) / this.responseTimes.length
          : 0,
    };
  }

  private emitEvent(event: HeartbeatEvent): void {
    for (const listener of this.eventListeners.values()) {
      try {
        listener(event);
      } catch (error) {
        console.error('[HeartbeatMonitor] Listener error:', error);
      }
    }
  }
}

/**
 * Factory function to create a configured heartbeat monitor.
 */
export function createHeartbeatMonitor(options?: HeartbeatOptions): HeartbeatMonitor {
  return new HeartbeatMonitor(options);
}
