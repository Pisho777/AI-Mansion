/**
 * Renderer Entry Point — AI MANSION
 * Phaser game + React VN Overlay
 */

import React from 'react';
import { createRoot } from 'react-dom/client';
import { Game, Scene, Cameras, type GameObjects, type Input, type Tilemaps } from 'phaser';
import { DEFAULT_MANSION_CONFIG } from '@shared/constants';
import { App } from './App';
import './styles/main.css';

// ============================================================================
// Phaser Scene: Mansion (Camada A - Mundo Principal)
// ============================================================================

class MansionScene extends Scene {
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: {
    up: Input.Keyboard.Key;
    down: Input.Keyboard.Key;
    left: Input.Keyboard.Key;
    right: Input.Keyboard.Key;
  };
  private map!: Tilemaps.Tilemap;
  private groundLayer!: Tilemaps.TilemapLayer;
  private objectsLayer!: Tilemaps.TilemapLayer;
  private characters: Map<string, GameObjects.Container> = new Map();
  private camera!: Cameras.Scene2D.Camera;
  private controls!: Cameras.Controls.SmoothedKeyControl;
  private vnOverlayOpen = false;

  constructor() {
    super({ key: 'MansionScene' });
  }

  preload(): void {
    // Tilemap
    this.load.tilemapTiledJSON('mansion_main', 'assets/tilesets/mansion_main.json');
    this.load.image('tileset_mansion', 'assets/tilesets/mansion_interior.png');

    // Character sprites (placeholder)
    this.load.spritesheet('character_hermes', 'assets/sprites/world/hermes_sheet.png', {
      frameWidth: 64,
      frameHeight: 128,
    });
    this.load.spritesheet('character_codex', 'assets/sprites/world/codex_sheet.png', {
      frameWidth: 64,
      frameHeight: 128,
    });

    // VN assets (will be loaded on demand)
    // this.load.image('vn_hermes_idle', 'assets/sprites/vn/hermes/idle.png');
  }

  create(): void {
    // Create tilemap
    this.map = this.make.tilemap({ key: 'mansion_main' });
    const tileset = this.map.addTilesetImage('mansion_interior', 'tileset_mansion');

    if (!tileset) {
      console.error('Failed to load tileset');
      return;
    }

    // Ground layer
    const groundLayer = this.map.createLayer('Ground', tileset, 0, 0);
    if (groundLayer) {
      this.groundLayer = groundLayer;
      this.groundLayer.setDepth(10);
    }

    // Objects layer (collision)
    const objectsLayer = this.map.createLayer('Objects', tileset, 0, 0);
    if (objectsLayer) {
      this.objectsLayer = objectsLayer;
      this.objectsLayer.setDepth(20);
      this.objectsLayer.setCollisionByProperty({ collides: true });
    }

    // Camera
    this.camera = this.cameras.main;
    this.camera.setZoom(DEFAULT_MANSION_CONFIG.camera.zoom);
    this.camera.setBounds(0, 0, this.map.widthInPixels, this.map.heightInPixels);
    this.camera.setRoundPixels(true);

    // Input
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.wasd = {
      up: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      down: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      left: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };

    // Camera controls
    const controlConfig = {
      camera: this.camera,
      left: this.cursors.left,
      right: this.cursors.right,
      up: this.cursors.up,
      down: this.cursors.down,
      acceleration: 0.04,
      drag: 0.0005,
      maxSpeed: 0.7,
    };
    this.controls = new Cameras.Controls.SmoothedKeyControl(controlConfig);

    // Spawn characters
    this.spawnCharacters();

    // Listen for VN overlay events
    window.addEventListener('vn:open', this.handleVNOpen.bind(this) as EventListener);
    window.addEventListener('vn:close', this.handleVNClose.bind(this));

    // Keyboard shortcuts
    this.input.keyboard!.on('keydown-ESC', () => {
      if (this.vnOverlayOpen) {
        window.dispatchEvent(new CustomEvent('vn:close'));
      }
    });

    // Click on character to open VN
    this.input.on(
      'gameobjectdown',
      (_pointer: Input.Pointer, gameObject: GameObjects.GameObject) => {
        const characterId = gameObject.getData('characterId') as string | undefined;
        if (characterId) {
          this.openVN(characterId);
        }
      }
    );
  }

  override update(_time: number, delta: number): void {
    if (this.vnOverlayOpen) return;

    // Camera controls update
    this.controls.update(delta);

    // Character movement (if player-controlled)
    // TODO: Implement character movement logic
  }

  private spawnCharacters(): void {
    // Spawn Hermes
    const hermes = this.add.container(400, 300);
    const hermesSprite = this.add.sprite(0, 0, 'character_hermes', 0);
    hermesSprite.setScale(1.5);
    hermes.add(hermesSprite);
    hermes.setData('characterId', 'hermes');
    hermes.setInteractive(
      new Phaser.Geom.Rectangle(-32, -64, 64, 128),
      (hitArea: Phaser.Geom.Rectangle, x: number, y: number) =>
        Phaser.Geom.Rectangle.Contains(hitArea, x, y)
    );
    hermes.setDepth(30);
    this.characters.set('hermes', hermes);

    // Spawn Codex
    const codex = this.add.container(500, 300);
    const codexSprite = this.add.sprite(0, 0, 'character_codex', 0);
    codexSprite.setScale(1.5);
    codex.add(codexSprite);
    codex.setData('characterId', 'codex');
    codex.setInteractive(
      new Phaser.Geom.Rectangle(-32, -64, 64, 128),
      (hitArea: Phaser.Geom.Rectangle, x: number, y: number) =>
        Phaser.Geom.Rectangle.Contains(hitArea, x, y)
    );
    codex.setDepth(30);
    this.characters.set('codex', codex);
  }

  private handleVNOpen(_event: CustomEvent): void {
    this.vnOverlayOpen = true;
    this.controls.active = false;
    this.scene.pause();
  }

  private handleVNClose(): void {
    this.vnOverlayOpen = false;
    this.controls.active = true;
    this.scene.resume();
  }

  private openVN(characterId: string): void {
    const sessionId = window.aiMansion.utils.generateUUID();
    window.aiMansion.vn.open({ characterId, sessionId });
  }
}

// ============================================================================
// Game Configuration
// ============================================================================

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.WEBGL,
  parent: 'game-container',
  backgroundColor: '#1a1a2e',
  pixelArt: true,
  antialias: false,
  roundPixels: true,
  physics: {
    default: 'arcade',
    arcade: {
      debug: false,
      gravity: { x: 0, y: 0 },
    },
  },
  render: {
    antialias: false,
    pixelArt: true,
    roundPixels: true,
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: 1920,
    height: 1080,
  },
  input: {
    keyboard: true,
    mouse: true,
    touch: true,
    gamepad: false,
  },
  scene: [MansionScene],
};

// ============================================================================
// Initialize Game + React Overlay
// ============================================================================

// Initialize Phaser Game
const game = new Game(config);

// Initialize React Root for VN Overlay
const reactRoot = createRoot(document.getElementById('vn-overlay')!);

// Render React App
reactRoot.render(<App game={game} />);

// Global reference for debugging
window.__GAME__ = game;
