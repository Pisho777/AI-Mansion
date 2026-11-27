/**
 * Local LLM ModelManager & ResourceMonitor — AI MANSION (ADR-007 §5.5, §5.6, §7.2)
 * Separates measured provider telemetry from OS host memory estimates,
 * and enforces explicit PermissionManager + ApprovalManager authorization for downloads/deletions.
 */

import { freemem, totalmem } from 'node:os';
import type { PermissionManager } from '../security/permission-manager';
import type { BaseLocalLLMAdapter, LocalModelInfo } from './local-llm-common';

export interface ResourceSnapshot {
  providerId: string;
  hostRamTotalBytes: number;
  hostRamFreeBytes: number;
  providerVramBytesMeasured: number | null;
  loadedModels: LocalModelInfo[];
  recommendations: string[];
}

export class ResourceMonitor {
  async inspectProvider(adapter: BaseLocalLLMAdapter): Promise<ResourceSnapshot> {
    const hostRamTotalBytes = totalmem();
    const hostRamFreeBytes = freemem();

    let models: LocalModelInfo[] = [];
    try {
      models = await adapter.listModels();
    } catch {
      models = [];
    }

    const loadedModels = models.filter(m => m.loaded);
    const measuredVramValues = loadedModels
      .map(m => m.vramBytes)
      .filter((v): v is number => typeof v === 'number');

    const providerVramBytesMeasured =
      measuredVramValues.length > 0 ? measuredVramValues.reduce((sum, v) => sum + v, 0) : null;

    const recommendations: string[] = [];
    if (hostRamFreeBytes < 4 * 1024 * 1024 * 1024) {
      recommendations.push(
        'Memória RAM livre baixa (<4 GB): prefira quantização menor (Q4_K_M), contexto reduzido ou execução sequencial.'
      );
    }
    if (loadedModels.length > 1) {
      recommendations.push(
        'Múltiplos modelos carregados simultaneamente: monitore VRAM/RAM e descarregue modelos ociosos se houver contenção.'
      );
    }

    return {
      providerId: adapter.id,
      hostRamTotalBytes,
      hostRamFreeBytes,
      providerVramBytesMeasured,
      loadedModels,
      recommendations,
    };
  }
}

export class ModelManager {
  private readonly permissionManager: PermissionManager;

  constructor(permissionManager: PermissionManager) {
    this.permissionManager = permissionManager;
  }

  async authorizeModelDownload(
    providerId: 'ollama' | 'lmstudio',
    modelName: string,
    registryDomain = 'registry.ollama.ai'
  ): Promise<{ authorized: boolean; reason?: string }> {
    const result = await this.permissionManager.enforce(
      providerId,
      {
        type: 'network_request',
        resource: registryDomain,
        metadata: { action: 'model_download', modelName },
      },
      providerId
    );
    return { authorized: result.allowed, reason: result.reason };
  }

  async authorizeModelDelete(
    providerId: 'ollama' | 'lmstudio',
    modelPathOrName: string
  ): Promise<{ authorized: boolean; reason?: string }> {
    const result = await this.permissionManager.enforce(
      providerId,
      {
        type: 'file_delete',
        resource: modelPathOrName,
        metadata: { action: 'model_delete', modelName: modelPathOrName },
      },
      providerId
    );
    return { authorized: result.allowed, reason: result.reason };
  }
}
