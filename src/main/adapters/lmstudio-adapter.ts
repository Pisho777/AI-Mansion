/**
 * LM Studio Adapter — AI MANSION (ADR-007 First-Class Alternative Local Provider)
 * Integrates with LM Studio local server (`127.0.0.1:1234` default) using per-request
 * model selection, `/v1/models`, optional `/api/v0/models` state probing, and OpenAI SSE.
 */

import type { AdapterConfig, HealthCheckResult } from '@shared/types';
import { AdapterError } from '@shared/utils';
import {
  assertSafeLocalEndpoint,
  BaseLocalLLMAdapter,
  type LocalModelInfo,
} from './local-llm-common';

const DEFAULT_LMSTUDIO_URL = 'http://127.0.0.1:1234';

interface LMStudioModelsResponse {
  data?: Array<{
    id: string;
    state?: string;
    quantization?: string;
    max_context_length?: number;
  }>;
}

export default class LMStudioAdapter extends BaseLocalLLMAdapter {
  readonly id = 'lmstudio';
  readonly name = 'LM Studio (Local)';

  async initialize(config: AdapterConfig): Promise<void> {
    this.setStatus('initializing');
    const lmCfg = config.lmstudio;
    this.baseUrl = assertSafeLocalEndpoint(
      lmCfg?.baseURL ?? DEFAULT_LMSTUDIO_URL,
      this.id,
      lmCfg?.allowRemoteHost ?? false
    ).replace(/\/v1$/i, '');
    this.defaultModel = lmCfg?.defaultModel ?? 'default';
    this.requestTimeoutMs = lmCfg?.requestTimeoutMs ?? 120_000;

    const health = await this.healthCheck();
    if (!health.healthy) {
      this.setStatus('error');
      throw new AdapterError(
        health.details ?? 'LM Studio server is not reachable',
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
      const res = await this.fetchFn(`${this.baseUrl}/v1/models`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) {
        return {
          healthy: false,
          details: `LM Studio /v1/models returned HTTP ${res.status}`,
          checkedAt: Date.now(),
        };
      }
      return {
        healthy: true,
        details: 'LM Studio server operational',
        capabilities: this.capabilities,
        checkedAt: Date.now(),
      };
    } catch (error) {
      return {
        healthy: false,
        details: error instanceof Error ? error.message : 'Failed to reach LM Studio',
        checkedAt: Date.now(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(): Promise<LocalModelInfo[]> {
    // Prefer /api/v0/models when available (exposes loaded state, quantization, max_context_length)
    const v0Res = await this.fetchFn(`${this.baseUrl}/api/v0/models`, { method: 'GET' }).catch(
      () => null
    );
    if (v0Res?.ok) {
      const v0Data = (await v0Res.json().catch(() => ({}))) as LMStudioModelsResponse;
      if (Array.isArray(v0Data.data)) {
        return v0Data.data.map(m => ({
          id: m.id,
          name: m.id,
          provider: 'lmstudio',
          quantization: m.quantization,
          contextLength: m.max_context_length,
          loaded: m.state === 'loaded',
          measuredByProvider: m.state !== undefined,
        }));
      }
    }

    const v1Res = await this.fetchFn(`${this.baseUrl}/v1/models`, { method: 'GET' });
    if (!v1Res.ok) {
      throw new AdapterError(
        `Failed to list LM Studio models: HTTP ${v1Res.status}`,
        this.id,
        'LIST_MODELS_FAILED',
        true
      );
    }
    const v1Data = (await v1Res.json()) as LMStudioModelsResponse;
    return (v1Data.data ?? []).map(m => ({
      id: m.id,
      name: m.id,
      provider: 'lmstudio',
      loaded: undefined,
      measuredByProvider: false,
    }));
  }
}
