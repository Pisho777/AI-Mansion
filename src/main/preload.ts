/**
 * Preload Script — AI MANSION
 * Secure bridge between main and renderer processes.
 * Exposes only explicitly allowed APIs via contextBridge.
 */

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  ApprovalDecision,
  Character,
  SessionConfig,
  Task,
  TypedAgentEvent,
} from '@shared/types';

// ============================================================================
// Type-Safe IPC Wrapper
// ============================================================================

const createIpc = () => {
  const invoke = <T>(channel: string, ...args: unknown[]): Promise<T> => {
    return ipcRenderer.invoke(channel, ...args) as Promise<T>;
  };

  const on = (
    channel: string,
    listener: (event: IpcRendererEvent, ...args: unknown[]) => void
  ): (() => void) => {
    const wrapper = (_event: IpcRendererEvent, ...args: unknown[]) => listener(_event, ...args);
    ipcRenderer.on(channel, wrapper);
    return () => ipcRenderer.removeListener(channel, wrapper);
  };

  const once = (
    channel: string,
    listener: (event: IpcRendererEvent, ...args: unknown[]) => void
  ): (() => void) => {
    const wrapper = (_event: IpcRendererEvent, ...args: unknown[]) => listener(_event, ...args);
    ipcRenderer.once(channel, wrapper);
    return () => ipcRenderer.removeListener(channel, wrapper);
  };

  const send = (channel: string, ...args: unknown[]): void => {
    ipcRenderer.send(channel, ...args);
  };

  return { invoke, on, once, send };
};

const ipc = createIpc();

// ============================================================================
// Exposed APIs
// ============================================================================

contextBridge.exposeInMainWorld('aiMansion', {
  // Version info
  version: '0.1.0',
  platform: process.platform,

  // ========================================
  // Character Management
  // ========================================
  characters: {
    list: () => ipc.invoke('character:list'),
    get: (id: string) => ipc.invoke('character:get', id),
    create: (data: Partial<Character>) => ipc.invoke('character:create', data),
    update: (id: string, data: Partial<Character>) => ipc.invoke('character:update', id, data),
    delete: (id: string) => ipc.invoke('character:delete', id),
  },

  // ========================================
  // Agent Management
  // ========================================
  agents: {
    list: () => ipc.invoke('agent:list'),
    get: (id: string) => ipc.invoke('agent:get', id),
    health: (id: string) => ipc.invoke('agent:health', id),
    sendMessage: (sessionId: string, message: string, options?: unknown, adapterId?: string) =>
      ipc.invoke('agent:sendMessage', { sessionId, message, options, adapterId }),
    resolveApproval: (approvalId: string, decision: ApprovalDecision, reason?: string) =>
      ipc.invoke('agent:resolveApproval', { approvalId, decision, reason }),
    cancelTurn: (sessionId: string) => ipc.invoke('agent:cancelTurn', sessionId),
    reconnect: (id: string) => ipc.invoke('agent:reconnect', id),
    configureHermes: (payload: { baseURL: string; apiKey?: string; enabled: boolean }) =>
      ipc.invoke('agent:configureHermes', payload),
    configureCodex: (payload: {
      binaryPath?: string;
      codexHome?: string;
      defaultModel?: string;
      approvalPolicy?: 'untrusted' | 'on-request' | 'never';
      sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access';
      enabled: boolean;
    }) => ipc.invoke('agent:configureCodex', payload),
    configureLocalLLM: (payload: {
      provider: 'ollama' | 'lmstudio';
      baseURL: string;
      defaultModel: string;
      enabled: boolean;
      keepAlive?: string | number;
    }) => ipc.invoke('agent:configureLocalLLM', payload),
    listLocalModels: (payload: { provider: 'ollama' | 'lmstudio'; baseURL?: string }) =>
      ipc.invoke('agent:listLocalModels', payload),

    // Events
    onEvent: (listener: (event: TypedAgentEvent) => void) => {
      return ipc.on('agent:event', (_event, payload) => {
        listener(payload as TypedAgentEvent);
      });
    },
  },

  // ========================================
  // Approvals
  // ========================================
  approvals: {
    onRequest: (listener: (request: unknown) => void) =>
      ipc.on('approval:request', (_e, req) => listener(req)),
    onResolved: (listener: (resolution: unknown) => void) =>
      ipc.on('approval:resolved', (_e, res) => listener(res)),
  },

  // ========================================
  // Session Management
  // ========================================
  sessions: {
    create: (config: SessionConfig) => ipc.invoke('session:create', config),
    close: (sessionId: string) => ipc.invoke('session:close', sessionId),
  },

  // ========================================
  // Task Management & Orchestration
  // ========================================
  tasks: {
    list: () => ipc.invoke('task:list'),
    create: (data: Partial<Task>) => ipc.invoke('task:create', data),
    update: (id: string, data: Partial<Task>) => ipc.invoke('task:update', id, data),
    cancel: (id: string) => ipc.invoke('task:cancel', id),
    submitGoal: (payload: {
      title: string;
      description: string;
      priority: 'low' | 'normal' | 'high' | 'critical';
      supervisorId?: string;
      acceptanceCriteria?: string[];
      autoExecute?: boolean;
    }) => ipc.invoke('orchestration:submitGoal', payload),
    run: (taskId: string) => ipc.invoke('orchestration:runTask', taskId),
    reassign: (taskId: string, agentId: string) =>
      ipc.invoke('orchestration:reassignTask', { taskId, agentId }),
    review: (taskId: string, decision: 'approve' | 'reject' | 'request_revision', notes?: string) =>
      ipc.invoke('orchestration:reviewTask', { taskId, decision, notes }),
    status: () => ipc.invoke('orchestration:status'),
    listExecutions: (taskId?: string) => ipc.invoke('orchestration:listExecutions', taskId),
    listMessages: (taskId?: string) => ipc.invoke('orchestration:listMessages', taskId),
    listValidations: (taskId?: string) => ipc.invoke('orchestration:listValidations', taskId),
    onOrchestrationEvent: (listener: (event: unknown) => void) =>
      ipc.on('orchestration:event', (_e, ev) => listener(ev)),
  },

  // ========================================
  // Conversations & Audit Logs
  // ========================================
  conversations: {
    list: (characterId: string, limit?: number, sessionId?: string) =>
      ipc.invoke('conversation:list', { characterId, limit, sessionId }),
    append: (entry: unknown) => ipc.invoke('conversation:append', entry),
    update: (characterId: string, messageId: string, patch: unknown) =>
      ipc.invoke('conversation:update', { characterId, messageId, patch }),
    clear: (characterId: string) => ipc.invoke('conversation:clear', characterId),
  },
  logs: {
    list: (limit?: number) => ipc.invoke('audit:list', limit),
  },

  // ========================================
  // Configuration
  // ========================================
  config: {
    get: () => ipc.invoke('config:get'),
    set: (key: string, value: unknown) => ipc.invoke('config:set', key, value),
  },

  // ========================================
  // VN Overlay
  // ========================================
  vn: {
    open: (data: { characterId: string; sessionId: string }) => ipc.send('vn:open', data),
    close: () => ipc.send('vn:close'),
    sendMessage: (data: unknown) => ipc.send('vn:message', data),
    readAttachmentPreview: (payload: { path: string; expectedStatus?: string }) =>
      ipc.invoke('vn:readAttachmentPreview', payload),
    onOpened: (listener: (data: unknown) => void) =>
      ipc.on('vn:opened', (_e, data) => listener(data)),
    onClosed: (listener: () => void) => ipc.on('vn:closed', () => listener()),
    onMessage: (listener: (data: unknown) => void) =>
      ipc.on('vn:message', (_e, data) => listener(data)),
  },

  // ========================================
  // World / Mansion Events
  // ========================================
  world: {
    onCharacterMoved: (listener: (data: unknown) => void) =>
      ipc.on('world:characterMoved', (_e, data) => listener(data)),
    onCharacterStateChanged: (listener: (data: unknown) => void) =>
      ipc.on('world:characterStateChanged', (_e, data) => listener(data)),
    sendCharacterMoved: (data: unknown) => ipc.send('world:characterMoved', data),
    sendCharacterStateChanged: (data: unknown) => ipc.send('world:characterStateChanged', data),
  },

  // ========================================
  // System
  // ========================================
  system: {
    shutdown: () => ipc.invoke('system:shutdown'),
    restart: () => ipc.invoke('system:restart'),
    openExternalApp: (appId: 'hermes' | 'codex' | 'antigravity' | 'lmstudio') =>
      ipc.invoke('system:openExternalApp', appId),
  },

  // ========================================
  // Utilities
  // ========================================
  utils: {
    // Sanitize object for logging (removes secrets)
    sanitizeForLogging: (obj: unknown) => {
      // This runs in renderer, so we can't use node:safeStorage
      // Just a basic sanitizer
      const sensitiveKeys = ['apiKey', 'token', 'secret', 'password', 'key', 'authorization'];
      const seen = new WeakSet();
      function sanitize(value: unknown): unknown {
        if (value === null || typeof value !== 'object') return value;
        if (seen.has(value)) return '[Circular]';
        seen.add(value);
        if (Array.isArray(value)) return value.map(sanitize);
        const result: Record<string, unknown> = {};
        for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
          const lowerKey = key.toLowerCase();
          if (sensitiveKeys.some(k => lowerKey.includes(k))) {
            result[key] = '[REDACTED]';
          } else {
            result[key] = sanitize(val);
          }
        }
        return result;
      }
      return sanitize(obj);
    },

    generateUUID: () =>
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      }),

    now: () => Date.now(),
  },
});

// ============================================================================
// Type Declaration for Window.aiMansion
// ============================================================================

declare global {
  interface Window {
    aiMansion: ReturnType<typeof createIpc> & {
      version: string;
      platform: string;
      characters: {
        list: () => Promise<unknown[]>;
        get: (id: string) => Promise<unknown>;
        create: (data: Partial<Character>) => Promise<unknown>;
        update: (id: string, data: Partial<Character>) => Promise<unknown>;
        delete: (id: string) => Promise<boolean>;
      };
      agents: {
        list: () => Promise<unknown[]>;
        get: (id: string) => Promise<unknown>;
        health: (id: string) => Promise<unknown>;
        sendMessage: (sessionId: string, message: string, options?: unknown) => Promise<unknown>;
        resolveApproval: (
          approvalId: string,
          decision: 'approve' | 'reject',
          reason?: string
        ) => Promise<unknown>;
        cancelTurn: (sessionId: string) => Promise<unknown>;
        onEvent: (listener: (event: TypedAgentEvent) => void) => () => void;
      };
      sessions: {
        create: (config: SessionConfig) => Promise<string>;
        close: (sessionId: string) => Promise<boolean>;
      };
      tasks: {
        list: () => Promise<unknown[]>;
        create: (data: Partial<Task>) => Promise<unknown>;
        update: (id: string, data: Partial<Task>) => Promise<unknown>;
        cancel: (id: string) => Promise<boolean>;
      };
      config: {
        get: () => Promise<unknown>;
        set: (key: string, value: unknown) => Promise<boolean>;
      };
      vn: {
        open: (data: { characterId: string; sessionId: string }) => void;
        close: () => void;
        sendMessage: (data: unknown) => void;
        onOpened: (listener: (data: unknown) => void) => () => void;
        onClosed: (listener: () => void) => () => void;
        onMessage: (listener: (data: unknown) => void) => () => void;
      };
      world: {
        onCharacterMoved: (listener: (data: unknown) => void) => () => void;
        onCharacterStateChanged: (listener: (data: unknown) => void) => () => void;
        sendCharacterMoved: (data: unknown) => void;
        sendCharacterStateChanged: (data: unknown) => void;
      };
      system: {
        shutdown: () => Promise<void>;
        restart: () => Promise<void>;
      };
      utils: {
        sanitizeForLogging: (obj: unknown) => unknown;
        generateUUID: () => string;
        now: () => number;
      };
    };
  }
}
