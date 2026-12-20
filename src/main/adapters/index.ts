/**
 * Adapter Registry — AI MANSION
 * Discovers, initializes, monitors, and manages modular AgentAdapter instances (ADR-009).
 */

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { sanitizeErrorMessage } from '@shared/utils';
import type {
  AdapterConfig,
  AdapterDiagnostics,
  AdapterId,
  AdapterModelInfo,
  AdapterPublicInfo,
  AgentAdapter,
  AgentAdapterConstructor,
  AgentCapabilities,
  AgentStatus,
  HealthCheckResult,
  TypedAgentEvent,
  WorkstationSignal,
} from '@shared/types';
import { AdapterHost, type UtilityProcessForker } from '../adapter-host';
import type { StructuredLogger } from '../observability/structured-logger';
import type { EventBus } from '../events/event-bus';
import AntigravityAdapter from './antigravity-adapter';
import ClaudeCodeAdapter from './claude-code-adapter';
import AnthropicMessagesAdapter from './anthropic-adapter';
import GeminiAdapter from './gemini-adapter';
import OpenAIChatAdapter, { NvidiaNimAdapter } from './openai-chat-adapter';
import CodexAdapter from './codex-adapter';
import HermesAdapter from './hermes-adapter';
import LMStudioAdapter from './lmstudio-adapter';
import MockAdapter from './mock-adapter';
import OllamaAdapter from './ollama-adapter';

export type AdapterFactory = () => AgentAdapter;

export interface AdapterRegistryOptions {
  logger?: StructuredLogger;
  useUtilityProcess?: boolean;
  forker?: UtilityProcessForker;
  adaptersDir?: string;
  eventBus?: EventBus;
}

export class AdapterRegistry {
  private readonly factories = new Map<AdapterId, AdapterFactory>();
  private readonly adapters = new Map<AdapterId, AgentAdapter>();
  private readonly configs = new Map<AdapterId, AdapterConfig>();
  private initializedOnce = false;
  private readonly healthCache = new Map<AdapterId, HealthCheckResult>();
  private readonly diagnosticsCache = new Map<AdapterId, AdapterDiagnostics>();
  private readonly initErrors = new Map<AdapterId, string>();
  private readonly statusCache = new Map<AdapterId, AgentStatus>();
  private readonly statusUnsubscribers = new Map<AdapterId, () => void>();
  /** WS-CAP-01: workstation signals of every adapter, re-bound when an adapter is replaced */
  private readonly workstationUnsubscribers = new Map<AdapterId, () => void>();
  private readonly workstationListeners = new Set<(signal: WorkstationSignal) => void>();
  private readonly registrationListeners = new Set<
    (id: AdapterId, adapter: AgentAdapter, config?: AdapterConfig) => void
  >();
  private readonly unregistrationListeners = new Set<(id: AdapterId) => void>();
  private readonly logger?: StructuredLogger;
  private readonly eventBus?: EventBus;
  private readonly useUtilityProcess: boolean;
  private readonly forker?: UtilityProcessForker;
  private readonly adaptersDir: string;
  private healthMonitorTimer: ReturnType<typeof setInterval> | null = null;
  private monitoringInFlight = false;

  constructor(options: AdapterRegistryOptions = {}) {
    this.logger = options.logger;
    this.eventBus = options.eventBus;
    this.useUtilityProcess = options.useUtilityProcess ?? false;
    this.forker = options.forker;
    this.adaptersDir = options.adaptersDir ?? __dirname;

    // Built-in approved adapter factories
    this.registerFactory('mock', () => new MockAdapter());
    this.registerFactory(
      'hermes',
      () => new HermesAdapter({ logger: this.logger?.child('hermes') })
    );
    this.registerFactory(
      'ollama',
      () => new OllamaAdapter({ logger: this.logger?.child('ollama') })
    );
    this.registerFactory(
      'lmstudio',
      () => new LMStudioAdapter({ logger: this.logger?.child('lmstudio') })
    );
    this.registerFactory('codex', () => new CodexAdapter({ logger: this.logger?.child('codex') }));
    this.registerFactory(
      'antigravity',
      () => new AntigravityAdapter({ logger: this.logger?.child('antigravity') })
    );
    this.registerFactory(
      'claude',
      () => new ClaudeCodeAdapter({ logger: this.logger?.child('claude') })
    );
    // Cloud API runtimes (ADR-012): one adapter per wire protocol, one instance per account.
    this.registerFactory(
      'openai',
      () => new OpenAIChatAdapter({ logger: this.logger?.child('openai') })
    );
    this.registerFactory(
      'nvidia',
      () => new NvidiaNimAdapter({ logger: this.logger?.child('nvidia') })
    );
    this.registerFactory(
      'anthropic',
      () => new AnthropicMessagesAdapter({ logger: this.logger?.child('anthropic') })
    );
    this.registerFactory(
      'google',
      () => new GeminiAdapter({ logger: this.logger?.child('google') })
    );
  }

  registerFactory(id: AdapterId, factory: AdapterFactory): void {
    this.factories.set(id, factory);
  }

  /** Register a pre-built adapter instance (useful for testing or custom wiring) */
  registerAdapter(adapter: AgentAdapter, config?: AdapterConfig): void {
    const prevUnsub = this.statusUnsubscribers.get(adapter.id);
    if (prevUnsub) {
      prevUnsub();
      this.statusUnsubscribers.delete(adapter.id);
    }
    this.adapters.set(adapter.id, adapter);
    if (config) {
      this.configs.set(adapter.id, config);
    }
    this.bindAdapterStatusTracking(adapter.id, adapter);

    for (const listener of this.registrationListeners) {
      listener(adapter.id, adapter, config);
    }

    // Emit agent:connected event via EventBus
    this.eventBus?.emitEvent({
      type: 'agent:connected',
      payload: {
        adapterId: adapter.id,
        capabilities: Object.keys(adapter.capabilities).filter(
          k => adapter.capabilities[k as keyof AgentCapabilities]
        ),
        connectedAt: Date.now(),
      },
      source: adapter.id,
      timestamp: Date.now(),
      reliability: 'confirmed',
    });
  }

  /** Discover `*-adapter.ts` / `*-adapter.js` modules in the adapters directory */
  async discoverAdapters(): Promise<string[]> {
    const discovered: string[] = [];
    if (!existsSync(this.adaptersDir)) {
      return discovered;
    }

    const entries = readdirSync(this.adaptersDir);
    for (const file of entries) {
      const match = /^([a-z0-9_-]+)-adapter\.(ts|js)$/i.exec(file);
      if (!match) continue;
      const adapterId = match[1]!;
      if (this.factories.has(adapterId)) {
        discovered.push(adapterId);
        continue;
      }

      try {
        const mod = (await import(join(this.adaptersDir, file))) as {
          default?: AgentAdapterConstructor;
        };
        if (typeof mod.default === 'function') {
          const AdapterClass = mod.default;
          this.registerFactory(adapterId, () => new AdapterClass());
          discovered.push(adapterId);
        }
      } catch (error) {
        this.logger?.warn({
          action: 'adapter_discovery_failed',
          agentId: adapterId,
          payload: { file, error: error instanceof Error ? error.message : 'Unknown error' },
        });
      }
    }

    return discovered;
  }

  onAdapterRegistered(
    listener: (id: AdapterId, adapter: AgentAdapter, config?: AdapterConfig) => void
  ): () => void {
    this.registrationListeners.add(listener);
    return () => {
      this.registrationListeners.delete(listener);
    };
  }

  onAdapterUnregistered(listener: (id: AdapterId) => void): () => void {
    this.unregistrationListeners.add(listener);
    return () => {
      this.unregistrationListeners.delete(listener);
    };
  }

  /**
   * Why an adapter is missing from the registry, in words the user can act on.
   * Distinguishes "never configured", "disabled" and "registry still starting".
   */
  describeUnavailable(id: AdapterId): string {
    const cfg = this.configs.get(id);
    if (!cfg) {
      return this.initializedOnce
        ? `Adaptador "${id}" não registrado: não há provedor habilitado com esse id`
        : `Adaptador "${id}" ainda inicializando: tente novamente em alguns segundos`;
    }
    if (!cfg.enabled) return `Adaptador "${id}" desabilitado nas configurações do provedor`;
    const initError = this.initErrors.get(id);
    return initError
      ? `Adaptador "${id}" não inicializou: ${initError}`
      : `Adaptador "${id}" não pôde ser carregado no worker`;
  }

  getInitError(id: AdapterId): string | undefined {
    return this.initErrors.get(id);
  }

  /** Initialize or reload adapters from config */
  async initialize(configs: AdapterConfig[]): Promise<void> {
    try {
      await this.initializeConfigs(configs);
    } finally {
      this.initializedOnce = true;
    }
  }

  private async initializeConfigs(configs: AdapterConfig[]): Promise<void> {
    await this.discoverAdapters();

    for (const config of configs) {
      const existing = this.adapters.get(config.id);
      if (!config.enabled) {
        this.configs.set(config.id, config);
        if (existing) {
          const prevUnsub = this.statusUnsubscribers.get(config.id);
          if (prevUnsub) {
            prevUnsub();
            this.statusUnsubscribers.delete(config.id);
          }
          await existing.shutdown().catch(() => undefined);
          this.adapters.delete(config.id);
          this.healthCache.delete(config.id);
          this.diagnosticsCache.delete(config.id);
          this.initErrors.delete(config.id);
          this.statusCache.set(config.id, 'offline');
          this.eventBus?.emitEvent({
            type: 'agent:disconnected',
            payload: {
              adapterId: config.id,
              reason: 'disabled',
              disconnectedAt: Date.now(),
            },
            source: config.id,
            timestamp: Date.now(),
            reliability: 'confirmed',
          });
          for (const listener of this.unregistrationListeners) {
            listener(config.id);
          }
        }
        this.logger?.debug({
          action: 'adapter_skipped_disabled',
          agentId: config.id,
        });
        continue;
      }

      if (existing) {
        const prevUnsub = this.statusUnsubscribers.get(config.id);
        if (prevUnsub) {
          prevUnsub();
          this.statusUnsubscribers.delete(config.id);
        }
        await existing.shutdown().catch(() => undefined);
      }

      const adapter = this.createAdapterInstance(config);
      if (!adapter) {
        this.logger?.warn({
          action: 'adapter_not_found',
          agentId: config.id,
          payload: { providerKind: config.providerKind ?? config.id },
        });
        continue;
      }

      this.adapters.set(config.id, adapter);
      this.configs.set(config.id, config);
      this.bindAdapterStatusTracking(config.id, adapter);
      for (const listener of this.registrationListeners) {
        listener(config.id, adapter, config);
      }

      try {
        await adapter.initialize(config);
        const health = await adapter.healthCheck();
        this.healthCache.set(config.id, health);
        if (health.diagnostics) {
          this.diagnosticsCache.set(config.id, health.diagnostics);
        }
        if (health.healthy) {
          this.initErrors.delete(config.id);
        } else if (health.details) {
          this.initErrors.set(config.id, sanitizeErrorMessage(health.details));
        }

        const initialStatus: AgentStatus = health.healthy ? 'idle' : 'disconnected';
        this.statusCache.set(config.id, initialStatus);

        if (health.healthy) {
          this.eventBus?.emitEvent({
            type: 'agent:connected',
            payload: {
              adapterId: config.id,
              capabilities: Object.keys(adapter.capabilities).filter(
                k => adapter.capabilities[k as keyof AgentCapabilities]
              ),
              connectedAt: Date.now(),
            },
            source: config.id,
            timestamp: Date.now(),
            reliability: 'confirmed',
          });
        } else {
          this.eventBus?.emitEvent({
            type: 'agent:disconnected',
            payload: {
              adapterId: config.id,
              reason: health.details ?? 'health_check_failed',
              disconnectedAt: Date.now(),
            },
            source: config.id,
            timestamp: Date.now(),
            reliability: 'confirmed',
          });
        }

        this.logger?.info({
          action: 'adapter_initialized',
          agentId: config.id,
          payload: {
            providerKind: config.providerKind ?? config.id,
            healthy: health.healthy,
            version: health.version,
            isolatedProcess: this.useUtilityProcess,
          },
        });
      } catch (initError) {
        const rawErr = initError instanceof Error ? initError.message : 'Initialization failed';
        const safeErr = sanitizeErrorMessage(rawErr);
        this.initErrors.set(config.id, safeErr);

        let diag: AdapterDiagnostics | undefined;
        if (typeof adapter.diagnose === 'function') {
          diag = await adapter.diagnose().catch(() => undefined);
          if (diag) {
            this.diagnosticsCache.set(config.id, diag);
          }
        }

        const failedHealth: HealthCheckResult = {
          healthy: false,
          details: safeErr,
          version: diag?.version,
          diagnostics: diag,
          checkedAt: Date.now(),
        };
        this.healthCache.set(config.id, failedHealth);
        this.statusCache.set(config.id, 'error');

        this.eventBus?.emitEvent({
          type: 'agent:disconnected',
          payload: {
            adapterId: config.id,
            reason: safeErr,
            disconnectedAt: Date.now(),
          },
          source: config.id,
          timestamp: Date.now(),
          reliability: 'confirmed',
        });

        this.logger?.warn({
          action: 'adapter_init_degraded',
          agentId: config.id,
          payload: {
            error: safeErr,
            isolatedProcess: this.useUtilityProcess,
          },
        });
      }
    }
  }

  /** Browser screenshots/actions from any adapter (out of the event stream). */
  onWorkstationSignal(handler: (signal: WorkstationSignal) => void): () => void {
    this.workstationListeners.add(handler);
    return () => {
      this.workstationListeners.delete(handler);
    };
  }

  /** Provider kind of a registered adapter instance (e.g. "claude" for a Claude Code account). */
  getProviderKind(id: AdapterId): string {
    return this.configs.get(id)?.providerKind ?? id;
  }

  /** Pauses/resumes an adapter's browser tool requests for a session (WS-CTRL-01). */
  async setWorkstationHold(
    id: AdapterId,
    sessionId: string,
    hold: boolean,
    reason?: string
  ): Promise<{ held: boolean; released: number } | null> {
    const adapter = this.adapters.get(id);
    if (!adapter || typeof adapter.setWorkstationHold !== 'function') return null;
    return await adapter.setWorkstationHold(sessionId, hold, reason);
  }

  getAdapter(id: AdapterId): AgentAdapter | undefined {
    return this.adapters.get(id);
  }

  getAllAdapters(): AgentAdapter[] {
    return Array.from(this.adapters.values());
  }

  getByCapability(capability: keyof AgentCapabilities): AgentAdapter[] {
    return this.getAllAdapters().filter(adapter => adapter.capabilities[capability]);
  }

  getOperationalStatus(id: AdapterId): AgentStatus {
    const tracked = this.statusCache.get(id);
    if (tracked) {
      return tracked;
    }
    const health = this.healthCache.get(id);
    if (health) {
      return health.healthy ? 'idle' : 'disconnected';
    }
    return this.adapters.has(id) ? 'idle' : 'offline';
  }

  getCachedHealth(id: AdapterId): HealthCheckResult | undefined {
    return this.healthCache.get(id);
  }

  async checkAdapterHealth(id: AdapterId): Promise<HealthCheckResult | null> {
    const adapter = this.adapters.get(id);
    if (!adapter) {
      return null;
    }
    const prevHealthy = this.healthCache.get(id)?.healthy ?? false;
    const res = await adapter.healthCheck();
    this.healthCache.set(id, res);
    if (res.diagnostics) {
      this.diagnosticsCache.set(id, res.diagnostics);
    }
    if (res.healthy) {
      this.initErrors.delete(id);
    }
    this.applyHealthStatusTransition(id, res, prevHealthy);
    return res;
  }

  async getAdapterDiagnostics(id: AdapterId): Promise<AdapterDiagnostics | null> {
    const adapter = this.adapters.get(id);
    if (!adapter) {
      return this.diagnosticsCache.get(id) ?? null;
    }
    if (typeof adapter.diagnose === 'function') {
      const diag = await adapter.diagnose();
      this.diagnosticsCache.set(id, diag);
      return diag;
    }
    const cached = this.healthCache.get(id);
    return cached?.diagnostics ?? this.diagnosticsCache.get(id) ?? null;
  }

  async getAdapterModels(id: AdapterId): Promise<AdapterModelInfo[]> {
    const adapter = this.adapters.get(id);
    if (!adapter || typeof adapter.listModels !== 'function') {
      return [];
    }
    return await adapter.listModels();
  }

  listPublicInfo(): AdapterPublicInfo[] {
    return Array.from(this.adapters.entries()).map(([id, adapter]) => {
      const cfg = this.configs.get(id);
      const health = this.healthCache.get(id);
      const diagnostics = health?.diagnostics ?? this.diagnosticsCache.get(id);
      const healthy = health?.healthy ?? false;
      const tracked = this.statusCache.get(id);
      const status: AgentStatus = healthy
        ? tracked && tracked !== 'offline' && tracked !== 'disconnected'
          ? tracked
          : 'idle'
        : tracked === 'error'
          ? 'error'
          : tracked === 'disconnected'
            ? 'disconnected'
            : 'offline';

      return {
        id,
        name: cfg?.name ?? adapter.name,
        providerKind: cfg?.providerKind ?? adapter.id,
        enabled: cfg?.enabled ?? true,
        status,
        capabilities: adapter.capabilities,
        healthy,
        version: health?.version ?? diagnostics?.version,
        diagnostics,
        lastError: this.initErrors.get(id) ?? (healthy ? undefined : health?.details),
      };
    });
  }

  async healthCheckAll(): Promise<Record<AdapterId, HealthCheckResult>> {
    const results: Record<AdapterId, HealthCheckResult> = {};
    for (const [id, adapter] of this.adapters.entries()) {
      const prevHealthy = this.healthCache.get(id)?.healthy ?? false;
      const res = await adapter.healthCheck();
      this.healthCache.set(id, res);
      this.applyHealthStatusTransition(id, res, prevHealthy);
      results[id] = res;
    }
    return results;
  }

  startHealthMonitor(
    intervalMs: number,
    onTransition?: (id: AdapterId, health: HealthCheckResult, previousHealthy: boolean) => void
  ): void {
    this.stopHealthMonitor();
    this.healthMonitorTimer = setInterval(() => {
      if (this.monitoringInFlight || this.adapters.size === 0) {
        return;
      }
      this.monitoringInFlight = true;
      void this.runHealthSweep(onTransition).finally(() => {
        this.monitoringInFlight = false;
      });
    }, intervalMs);
  }

  stopHealthMonitor(): void {
    if (this.healthMonitorTimer) {
      clearInterval(this.healthMonitorTimer);
      this.healthMonitorTimer = null;
    }
  }

  private async runHealthSweep(
    onTransition?: (id: AdapterId, health: HealthCheckResult, previousHealthy: boolean) => void
  ): Promise<void> {
    for (const [id, adapter] of this.adapters.entries()) {
      const prevHealthy = this.healthCache.get(id)?.healthy ?? false;
      try {
        const res = await adapter.healthCheck();
        this.healthCache.set(id, res);
        this.applyHealthStatusTransition(id, res, prevHealthy);
        if (prevHealthy !== res.healthy) {
          onTransition?.(id, res, prevHealthy);
        }
      } catch (error) {
        const errRes: HealthCheckResult = {
          healthy: false,
          details: error instanceof Error ? error.message : 'Health monitor error',
          checkedAt: Date.now(),
        };
        this.healthCache.set(id, errRes);
        this.applyHealthStatusTransition(id, errRes, prevHealthy);
        if (prevHealthy) {
          onTransition?.(id, errRes, prevHealthy);
        }
      }
    }
  }

  async shutdownAll(): Promise<void> {
    this.stopHealthMonitor();
    for (const unsub of this.statusUnsubscribers.values()) {
      unsub();
    }
    this.statusUnsubscribers.clear();
    for (const [id, adapter] of this.adapters.entries()) {
      try {
        // Emit agent:disconnected event before shutdown
        this.eventBus?.emitEvent({
          type: 'agent:disconnected',
          payload: {
            adapterId: id,
            reason: 'shutdown',
            disconnectedAt: Date.now(),
          },
          source: id,
          timestamp: Date.now(),
          reliability: 'confirmed',
        });
        await adapter.shutdown();
      } catch (error) {
        this.logger?.error({
          action: 'adapter_shutdown_failed',
          agentId: id,
          payload: { error: error instanceof Error ? error.message : 'Unknown error' },
        });
      }
    }
    this.adapters.clear();
    this.healthCache.clear();
    this.statusCache.clear();
  }

  private bindAdapterStatusTracking(registryId: AdapterId, adapter: AgentAdapter): void {
    const prevUnsub = this.statusUnsubscribers.get(registryId);
    if (prevUnsub) {
      prevUnsub();
      this.statusUnsubscribers.delete(registryId);
    }

    this.workstationUnsubscribers.get(registryId)?.();
    this.workstationUnsubscribers.delete(registryId);
    if (typeof adapter.onWorkstationSignal === 'function') {
      this.workstationUnsubscribers.set(
        registryId,
        adapter.onWorkstationSignal(signal => {
          // Signals carry the registry id, so one provider with several accounts stays apart.
          const tagged = { ...signal, adapterId: registryId };
          for (const listener of this.workstationListeners) {
            try {
              listener(tagged);
            } catch {
              // A broken listener must not break the adapter
            }
          }
        })
      );
    }

    if (typeof adapter.onEvent !== 'function') {
      return;
    }

    const unsub = adapter.onEvent((event: TypedAgentEvent) => {
      if (event.type === 'status_change') {
        this.statusCache.set(registryId, event.payload.status);
        return;
      }
      if (event.type === 'approval_request') {
        this.statusCache.set(registryId, 'waiting_approval');
        return;
      }
      if (event.type === 'approval_resolved') {
        this.statusCache.set(registryId, 'working');
        return;
      }
      if (event.type === 'turn_complete') {
        this.statusCache.set(registryId, event.payload.status === 'failed' ? 'error' : 'idle');
      }
    });

    this.statusUnsubscribers.set(registryId, unsub);
  }

  private isBusyStatus(status: AgentStatus | undefined): boolean {
    return (
      status === 'thinking' ||
      status === 'working' ||
      status === 'researching' ||
      status === 'waiting_approval' ||
      status === 'finalizing'
    );
  }

  private applyHealthStatusTransition(
    id: AdapterId,
    health: HealthCheckResult,
    previousHealthy: boolean
  ): void {
    const current = this.statusCache.get(id);
    if (health.healthy) {
      if (!this.isBusyStatus(current)) {
        this.statusCache.set(id, 'idle');
      }
      if (!previousHealthy) {
        this.eventBus?.emitEvent({
          type: 'agent:connected',
          payload: {
            adapterId: id,
            capabilities: Object.keys(this.adapters.get(id)?.capabilities ?? {}),
            connectedAt: Date.now(),
          },
          source: id,
          timestamp: Date.now(),
          reliability: 'confirmed',
        });
      }
      return;
    }

    this.statusCache.set(id, current === 'error' ? 'error' : 'disconnected');
    if (previousHealthy) {
      this.eventBus?.emitEvent({
        type: 'agent:disconnected',
        payload: {
          adapterId: id,
          reason: health.details ?? 'health_check_failed',
          disconnectedAt: Date.now(),
        },
        source: id,
        timestamp: Date.now(),
        reliability: 'confirmed',
      });
    }
  }

  private createAdapterInstance(config: AdapterConfig): AgentAdapter | null {
    const lookupKey = config.providerKind ?? config.id;
    const factory = this.factories.get(lookupKey) ?? this.factories.get(config.id);
    if (!factory) {
      return null;
    }

    if (this.useUtilityProcess) {
      const template = factory();
      return new AdapterHost({
        adapterId: config.id,
        providerKind: lookupKey,
        name: config.name || template.name,
        capabilities: template.capabilities,
        forker: this.forker,
        logger: this.logger,
      });
    }

    return factory();
  }
}
