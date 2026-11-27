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
        sendMessage: (sessionId: string, message: string, options?: unknown) => Promise<unknown>;
        resolveApproval: (
          approvalId: string,
          decision: 'approve' | 'reject',
          reason?: string
        ) => Promise<unknown>;
        cancelTurn: (sessionId: string) => Promise<unknown>;
        onEvent: (listener: (event: unknown) => void) => () => void;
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
    showNotification: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;
    __GAME__: Phaser.Game;
  }
}

export {};
