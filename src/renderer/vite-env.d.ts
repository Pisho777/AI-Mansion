/// <reference types="vite/client" />
/// <reference types="vite-plugin-electron/renderer" />

import type React from 'react';

declare module '*.css' {
  const content: string;
  export default content;
}

declare module '*.png' {
  const src: string;
  export default src;
}

declare module '*.jpg' {
  const src: string;
  export default src;
}

declare module '*.svg' {
  export const ReactComponent: React.FC<React.SVGProps<SVGSVGElement>>;
  const src: string;
  export default src;
}

declare global {
  interface Window {
    aiMansion: {
      version: string;
      platform: string;
      characters: {
        list: () => Promise<unknown[]>;
        get: (id: string) => Promise<unknown>;
        create: (data: unknown) => Promise<unknown>;
        update: (id: string, data: unknown) => Promise<unknown>;
        delete: (id: string) => Promise<boolean>;
      };
      agents: {
        list: () => Promise<unknown[]>;
        get: (id: string) => Promise<unknown>;
        health: (id: string) => Promise<unknown>;
        sendMessage: (
          sessionId: string,
          message: string,
          options?: unknown,
          adapterId?: string
        ) => Promise<{
          success: boolean;
          traceId: string;
          runId?: string;
          streamingSupported?: boolean;
          eventsCount?: number;
          error?: string;
        }>;
        resolveApproval: (
          approvalId: string,
          decision: 'approve' | 'reject' | 'approve_always',
          reason?: string
        ) => Promise<unknown>;
        cancelTurn: (sessionId: string) => Promise<{
          success: boolean;
          status: 'cancelled' | 'unsupported' | 'failed' | 'already_completed';
          message: string;
          error?: string;
        }>;
        reconnect: (id: string) => Promise<{ success: boolean; healthy?: boolean; error?: string }>;
        configureHermes: (payload: {
          baseURL: string;
          apiKey?: string;
          enabled: boolean;
        }) => Promise<{ success: boolean; error?: string }>;
        configureCodex: (payload: {
          binaryPath?: string;
          codexHome?: string;
          defaultModel?: string;
          approvalPolicy?: 'untrusted' | 'on-request' | 'never';
          sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access';
          enabled: boolean;
        }) => Promise<{ success: boolean; error?: string }>;
        configureLocalLLM: (payload: {
          provider: 'ollama' | 'lmstudio';
          baseURL: string;
          defaultModel: string;
          enabled: boolean;
          keepAlive?: string | number;
        }) => Promise<{ success: boolean; error?: string }>;
        listLocalModels: (payload: {
          provider: 'ollama' | 'lmstudio';
          baseURL?: string;
        }) => Promise<{ success: boolean; models: unknown[]; resources?: unknown; error?: string }>;
        onEvent: (listener: (event: unknown) => void) => () => void;
      };
      approvals: {
        onRequest: (listener: (request: unknown) => void) => () => void;
        onResolved: (listener: (resolution: unknown) => void) => () => void;
      };
      sessions: {
        create: (config: unknown) => Promise<string>;
        close: (sessionId: string) => Promise<boolean>;
      };
      tasks: {
        list: () => Promise<unknown[]>;
        create: (data: unknown) => Promise<unknown>;
        update: (id: string, data: unknown) => Promise<unknown>;
        cancel: (id: string) => Promise<boolean>;
        submitGoal: (payload: {
          title: string;
          description: string;
          priority: 'low' | 'normal' | 'high' | 'critical';
          supervisorId?: string;
          acceptanceCriteria?: string[];
          autoExecute?: boolean;
        }) => Promise<{
          rootGroupId: string;
          plannerSource: 'hermes' | 'capability_fallback';
          summary: string;
          tasks: unknown[];
        }>;
        run: (taskId: string) => Promise<unknown>;
        reassign: (taskId: string, agentId: string) => Promise<unknown>;
        review: (
          taskId: string,
          decision: 'approve' | 'reject' | 'request_revision',
          notes?: string
        ) => Promise<unknown>;
        status: () => Promise<unknown>;
        listExecutions: (taskId?: string) => Promise<unknown[]>;
        listMessages: (taskId?: string) => Promise<unknown[]>;
        listValidations: (taskId?: string) => Promise<unknown[]>;
        onOrchestrationEvent: (listener: (event: unknown) => void) => () => void;
      };
      conversations: {
        list: (characterId: string, limit?: number, sessionId?: string) => Promise<unknown[]>;
        append: (entry: unknown) => Promise<unknown>;
        update: (characterId: string, messageId: string, patch: unknown) => Promise<unknown>;
        clear: (characterId: string) => Promise<number>;
      };
      logs: {
        list: (limit?: number) => Promise<unknown[]>;
      };
      config: {
        get: () => Promise<unknown>;
        set: (key: string, value: unknown) => Promise<boolean>;
      };
      vn: {
        open: (data: { characterId: string; sessionId: string }) => void;
        close: () => void;
        sendMessage: (data: unknown) => void;
        readAttachmentPreview: (payload: {
          path: string;
          expectedStatus?: string;
        }) => Promise<unknown>;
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
        openExternalApp: (
          appId: 'hermes' | 'codex' | 'antigravity' | 'lmstudio'
        ) => Promise<{ success: boolean; error?: string }>;
      };
      utils: {
        sanitizeForLogging: (obj: unknown) => unknown;
        generateUUID: () => string;
        now: () => number;
      };
    };
    showNotification: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;
    __GAME__: Phaser.Game;
  }
}

export {};
