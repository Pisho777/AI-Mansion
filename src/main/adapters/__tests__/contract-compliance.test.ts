import { describe, it, expect } from 'vitest';
import type { AgentAdapter, HealthCheckResult } from '@shared/types';
import AntigravityAdapter from '../antigravity-adapter';
import ClaudeCodeAdapter from '../claude-code-adapter';
import CodexAdapter from '../codex-adapter';
import HermesAdapter from '../hermes-adapter';
import LMStudioAdapter from '../lmstudio-adapter';
import MockAdapter from '../mock-adapter';
import OllamaAdapter from '../ollama-adapter';
import { AdapterRegistry } from '../index';

describe('Adapter Contract Uniformity & Connection Monitoring (C-012, C-013)', () => {
  it('verifies all concrete adapters expose valid capabilities and safe pre-init healthCheck', async () => {
    const adapters: AgentAdapter[] = [
      new MockAdapter(),
      new HermesAdapter(),
      new OllamaAdapter(),
      new LMStudioAdapter(),
      new CodexAdapter(),
      new AntigravityAdapter(),
      new ClaudeCodeAdapter(),
    ];

    const seenIds = new Set<string>();
    for (const adapter of adapters) {
      expect(adapter.id.length).toBeGreaterThan(0);
      expect(adapter.name.length).toBeGreaterThan(0);
      expect(seenIds.has(adapter.id)).toBe(false);
      seenIds.add(adapter.id);

      expect(typeof adapter.capabilities.streaming).toBe('boolean');
      expect(typeof adapter.capabilities.tools).toBe('boolean');
      expect(typeof adapter.capabilities.approvals).toBe('boolean');
      expect(typeof adapter.capabilities.cancellation).toBe('boolean');

      const health = await adapter.healthCheck();
      expect(typeof health.healthy).toBe('boolean');
      expect(health.healthy).toBe(false);
      await adapter.shutdown();
    }
  });

  it('monitors adapter connection transitions via AdapterRegistry.startHealthMonitor', async () => {
    const registry = new AdapterRegistry();
    let simulatedHealthy = true;

    const monitoredAdapter: AgentAdapter = {
      id: 'monitored-mock',
      name: 'Monitored Mock',
      capabilities: new MockAdapter().capabilities,
      initialize: async () => undefined,
      healthCheck: async (): Promise<HealthCheckResult> => ({
        healthy: simulatedHealthy,
        details: simulatedHealthy ? 'OK' : 'Offline',
        checkedAt: Date.now(),
      }),
      shutdown: async () => undefined,
      createSession: async cfg => cfg.sessionId,
      sendMessage: async () => ({
        async *[Symbol.asyncIterator]() {
          // no-op
        },
      }),
      resolveApproval: async () => undefined,
      cancelTurn: async () => undefined,
      onEvent: () => () => undefined,
    };

    registry.registerAdapter(monitoredAdapter, {
      id: 'monitored-mock',
      name: 'Monitored Mock',
      enabled: true,
    });

    // Seed initial healthy baseline
    await registry.healthCheckAll();

    const transitions: Array<{ id: string; healthy: boolean; prev: boolean }> = [];
    registry.startHealthMonitor(20, (id, health, previousHealthy) => {
      transitions.push({ id, healthy: health.healthy, prev: previousHealthy });
    });

    simulatedHealthy = false;
    await new Promise(r => setTimeout(r, 45));
    simulatedHealthy = true;
    await new Promise(r => setTimeout(r, 45));

    await registry.shutdownAll();

    expect(transitions.some(t => t.id === 'monitored-mock' && t.prev && !t.healthy)).toBe(true);
    expect(transitions.some(t => t.id === 'monitored-mock' && !t.prev && t.healthy)).toBe(true);
  });
});
