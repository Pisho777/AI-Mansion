// Vitest Setup — AI MANSION
// Global test configuration and mocks

import { vi } from 'vitest';

// Mock Phaser for tests that don't need the real engine
const mockPhaser = {
  AUTO: 0,
  WEBGL: 1,
  CANVAS: 2,
  Scale: {
    FIT: 3,
    CENTER_BOTH: 4,
    NONE: 0,
    WIDTH: 1,
    HEIGHT: 2,
  },
  Physics: {
    Arcade: {
      DYNAMIC_BODY: 0,
      STATIC_BODY: 1,
    },
  },
  Input: {
    Keyboard: {
      KeyCodes: {
        W: 87,
        A: 65,
        S: 83,
        D: 68,
        UP: 38,
        DOWN: 40,
        LEFT: 37,
        RIGHT: 39,
        ESC: 27,
        SPACE: 32,
      },
    },
  },
  Geom: {
    Rectangle: class Rectangle {
      constructor(public x: number, public y: number, public width: number, public height: number) {}
      static Contains(rect: Rectangle, x: number, y: number): boolean {
        return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
      }
    },
  },
  Cameras: {
    Controls: {
      SmoothedKeyControl: class SmoothedKeyControl {
        constructor(config: any) { this.config = config; }
        config: any;
        enabled = true;
        update(delta: number) {}
      },
    },
    Scene2D: {
      Camera: class Camera {
        setZoom(zoom: number) { return this; }
        setBounds(x: number, y: number, width: number, height: number) { return this; }
        setRoundPixels(value: boolean) { return this; }
      },
    },
  },
  Scene: class Scene {
    constructor(config: any) { this.config = config; }
    config: any;
    load = {
      tilemapTiledJSON: vi.fn(),
      image: vi.fn(),
      spritesheet: vi.fn(),
    };
    make = {
      tilemap: vi.fn(),
    };
    add = {
      container: vi.fn(() => ({
        setDepth: vi.fn(),
        add: vi.fn(),
        setData: vi.fn(),
        setInteractive: vi.fn(),
      })),
      sprite: vi.fn(() => ({
        setScale: vi.fn(),
      })),
    };
    cameras = {
      main: {
        setZoom: vi.fn(),
        setBounds: vi.fn(),
        setRoundPixels: vi.fn(),
      },
    };
    input = {
      keyboard: {
        createCursorKeys: vi.fn(() => ({ left: { isDown: false }, right: { isDown: false }, up: { isDown: false }, down: { isDown: false } })),
        addKey: vi.fn(() => ({ isDown: false })),
        on: vi.fn(),
      },
      on: vi.fn(),
    };
    physics = {
      arcade: {
        debug: false,
        gravity: { x: 0, y: 0 },
      },
    };
    scene = {
      pause: vi.fn(),
      resume: vi.fn(),
    };
    controls = {
      update: vi.fn(),
      enabled: true,
    };
    time = {
      delayedCall: vi.fn(),
    };
    tweens = {
      add: vi.fn(),
    };
  },
  Math: {
    Between: vi.fn((min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1))),
  },
  Display: {
    Color: class Color {
      constructor(r: number, g: number, b: number, a: number) {}
    },
  },
  Game: class Game {
    constructor(config: any) { this.config = config; }
    config: any;
    scene = {
      add: vi.fn(),
      start: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
    };
  },
};

// Make Phaser globally available
(global as any).Phaser = mockPhaser;

// Mock window.aiMansion for tests
if (typeof window !== 'undefined') {
  (window as any).aiMansion = {
    utils: {
      generateUUID: () => 'test-uuid-' + Math.random().toString(36).substr(2, 9),
      now: () => Date.now(),
      sanitizeForLogging: (obj: any) => obj,
    },
    agents: {
      sendMessage: vi.fn(),
    },
    vn: {
      open: vi.fn(),
    },
  };
}

// Suppress console.error in tests unless explicitly testing errors
const originalError = console.error;
console.error = (...args) => {
  if (args[0]?.includes?.('act(...)')) return;
  originalError.apply(console, args);
};