/**
 * Adapter Registry — AI MANSION
 * Discovers, initializes, monitors, and manages modular AgentAdapter instances (ADR-009).
 */

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type {
  AdapterConfig,
  AdapterId,
  AdapterPublicInfo,
  AgentAdapter,
  AgentAdapterConstructor,
  AgentCapabilities,
  HealthCheckResult,
} from '@shared/types';
import { AdapterHost, type UtilityProcessForker } from '../adapter-host';
import type { StructuredLogger } from '../observability/structured-logger';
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
}

export class AdapterRegistry {
  private readonly factories = new Map<AdapterId, AdapterFactory>();
  private readonly adapters = new Map<AdapterId, AgentAdapter>();
  private readonly configs = new Map<AdapterId, AdapterConfig>();
  private readonly healthCache = new Map<AdapterId, HealthCheckResult>();
  private readonly logger?: StructuredLogger;
  private readonly useUtilityProcess: boolean;
  private readonly forker?: UtilityProcessForker;
  private readonly adaptersDir: string;
  private healthMonitorTimer: ReturnType<typeof setInterval> | null = null;
  private monitoringInFlight = false;

  constructor(options: AdapterRegistryOptions = {}) {
    this.logger = options.logger;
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
  }

  registerFactory(id: AdapterId, factory: AdapterFactory): void {
    this.factories.set(id, factory);
  }

  /** Register a pre-built adapter instance (useful for testing or custom wiring) */
  registerAdapter(adapter: AgentAdapter, config?: AdapterConfig): void {
    this.adapters.set(adapter.id, adapter);
    if (config) {
      this.configs.set(adapter.id, config);
    }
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

  /** Initialize all enabled adapters from config */
  async initialize(configs: AdapterConfig[]): Promise<void> {
    await this.discoverAdapters();

    for (const config of configs) {
      if (!config.enabled) {
        this.logger?.debug({
          action: 'adapter_skipped_disabled',
          agentId: config.id,
        });
        continue;
      }

      const adapter = this.createAdapterInstance(config);
      if (!adapter) {
        this.logger?.warn({
          action: 'adapter_not_found',
          agentId: config.id,
        });
        continue;
      }

      await adapter.initialize(config);
      const health = await adapter.healthCheck();

      this.adapters.set(config.id, adapter);
      this.configs.set(config.id, config);
      this.healthCache.set(config.id, health);

      this.logger?.info({
        action: 'adapter_initialized',
        agentId: config.id,
        payload: {
          healthy: health.healthy,
          version: health.version,
          isolatedProcess: this.useUtilityProcess,
        },
      });
    }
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

  listPublicInfo(): AdapterPublicInfo[] {
    return this.getAllAdapters().map(adapter => {
      const cfg = this.configs.get(adapter.id);
      const health = this.healthCache.get(adapter.id);
      return {
        id: adapter.id,
        name: adapter.name,
        enabled: cfg?.enabled ?? true,
        status: health?.healthy ? 'idle' : 'offline',
        capabilities: adapter.capabilities,
        healthy: health?.healthy ?? false,
        version: health?.version,
      };
    });
  }

  async healthCheckAll(): Promise<Record<AdapterId, HealthCheckResult>> {
    const results: Record<AdapterId, HealthCheckResult> = {};
    for (const [id, adapter] of this.adapters.entries()) {
      const res = await adapter.healthCheck();
      this.healthCache.set(id, res);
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
        if (prevHealthy) {
          onTransition?.(id, errRes, prevHealthy);
        }
      }
    }
  }

  async shutdownAll(): Promise<void> {
    this.stopHealthMonitor();
    for (const [id, adapter] of this.adapters.entries()) {
      try {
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
  }

  private createAdapterInstance(config: AdapterConfig): AgentAdapter | null {
    const factory = this.factories.get(config.id);
    if (!factory) {
      return null;
    }

    if (this.useUtilityProcess) {
      const template = factory();
      return new AdapterHost({
        adapterId: config.id,
        name: config.name || template.name,
        capabilities: template.capabilities,
        forker: this.forker,
        logger: this.logger,
      });
    }

    return factory();
  }
}
