/**
 * Ollama Adapter — AI MANSION (ADR-007 Primary Local Provider)
 * Integrates with Ollama (`127.0.0.1:11434` default) using per-request model selection,
 * native `/api/tags`, `/api/version`, `/api/ps`, and OpenAI-compatible `/v1/chat/completions`.
 */

import type { AdapterConfig, HealthCheckResult } from '@shared/types';
import { AdapterError } from '@shared/utils';
import {
  assertSafeLocalEndpoint,
  BaseLocalLLMAdapter,
  type LocalModelInfo,
} from './local-llm-common';

const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';

interface OllamaTagsResponse {
  models?: Array<{
    name: string;
    size?: number;
    details?: {
      quantization_level?: string;
    };
  }>;
}

interface OllamaPsResponse {
  models?: Array<{
    name: string;
    size?: number;
    size_vram?: number;
  }>;
}

export default class OllamaAdapter extends BaseLocalLLMAdapter {
  readonly id = 'ollama';
  readonly name = 'Ollama (Local)';

  private keepAlive?: string | number;
  private detectedVersion?: string;

  async initialize(config: AdapterConfig): Promise<void> {
    this.setStatus('initializing');
    const ollamaCfg = config.ollama;
    this.baseUrl = assertSafeLocalEndpoint(
      ollamaCfg?.baseURL ?? DEFAULT_OLLAMA_URL,
      this.id,
      ollamaCfg?.allowRemoteHost ?? false
    ).replace(/\/v1$/i, '');
    this.defaultModel = ollamaCfg?.defaultModel ?? 'llama3.2';
    this.keepAlive = ollamaCfg?.keepAlive;
    this.requestTimeoutMs = ollamaCfg?.requestTimeoutMs ?? 120_000;

    const health = await this.healthCheck();
    if (!health.healthy) {
      this.setStatus('error');
      throw new AdapterError(
        health.details ?? 'Ollama is not reachable',
        this.id,
        'INIT_FAILED',
        true
      );
    }

    this.setStatus('idle');
  }

  async healthCheck(): Promise<HealthCheckResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const tagsRes = await this.fetchFn(`${this.baseUrl}/api/tags`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!tagsRes.ok) {
        return {
          healthy: false,
          details: `Ollama /api/tags returned HTTP ${tagsRes.status}`,
          checkedAt: Date.now(),
        };
      }

      const verRes = await this.fetchFn(`${this.baseUrl}/api/version`, {
        method: 'GET',
        signal: controller.signal,
      }).catch(() => null);
      if (verRes?.ok) {
        const verJson = (await verRes.json().catch(() => ({}))) as { version?: string };
        this.detectedVersion = verJson.version;
      }

      return {
        healthy: true,
        details: 'Ollama service operational',
        version: this.detectedVersion,
        capabilities: this.capabilities,
        checkedAt: Date.now(),
      };
    } catch (error) {
      return {
        healthy: false,
        details: error instanceof Error ? error.message : 'Failed to reach Ollama',
        checkedAt: Date.now(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(): Promise<LocalModelInfo[]> {
    const [tagsRes, psRes] = await Promise.all([
      this.fetchFn(`${this.baseUrl}/api/tags`, { method: 'GET' }),
      this.fetchFn(`${this.baseUrl}/api/ps`, { method: 'GET' }).catch(() => null),
    ]);

    if (!tagsRes.ok) {
      throw new AdapterError(
        `Failed to list Ollama models: HTTP ${tagsRes.status}`,
        this.id,
        'LIST_MODELS_FAILED',
        true
      );
    }

    const tagsData = (await tagsRes.json()) as OllamaTagsResponse;
    const loadedMap = new Map<string, { size?: number; size_vram?: number }>();
    if (psRes?.ok) {
      const psData = (await psRes.json().catch(() => ({}))) as OllamaPsResponse;
      for (const m of psData.models ?? []) {
        loadedMap.set(m.name, { size: m.size, size_vram: m.size_vram });
      }
    }

    return (tagsData.models ?? []).map(m => {
      const loaded = loadedMap.get(m.name);
      return {
        id: m.name,
        name: m.name,
        provider: 'ollama',
        sizeBytes: m.size,
        vramBytes: loaded?.size_vram,
        quantization: m.details?.quantization_level,
        loaded: Boolean(loaded),
        measuredByProvider: Boolean(loaded?.size_vram !== undefined),
      };
    });
  }

  async getLoadedModels(): Promise<LocalModelInfo[]> {
    const psRes = await this.fetchFn(`${this.baseUrl}/api/ps`, { method: 'GET' });
    if (!psRes.ok) {
      return [];
    }
    const psData = (await psRes.json()) as OllamaPsResponse;
    return (psData.models ?? []).map(m => ({
      id: m.name,
      name: m.name,
      provider: 'ollama',
      sizeBytes: m.size,
      vramBytes: m.size_vram,
      loaded: true,
      measuredByProvider: m.size_vram !== undefined,
    }));
  }

  protected override getExtraRequestBody(): Record<string, unknown> {
    return this.keepAlive !== undefined ? { keep_alive: this.keepAlive } : {};
  }
}
