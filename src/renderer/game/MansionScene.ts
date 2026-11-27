/**
 * MansionScene — AI MANSION (Camada A: Mundo Virtual 2D)
 * Procedural Phaser 3 mansion environment (placeholder geometry pending ADR-004 art direction).
 * Supports camera pan/zoom, rooms, interactive objects, character sprites, and live status sync.
 */

import { Scene, Cameras, type GameObjects, type Input } from 'phaser';
import type { AgentStatus } from '@shared/types';
import { DEFAULT_MANSION_CONFIG } from '@shared/constants';

interface RoomDef {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  floorColor: number;
  borderColor: number;
}

interface InteractiveObjectDef {
  id: string;
  label: string;
  type: 'computer' | 'coffee' | 'sofa' | 'bookshelf' | 'bed';
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  agentId?: string;
}

interface CharacterNode {
  id: string;
  name: string;
  container: GameObjects.Container;
  statusDot: GameObjects.Arc;
  statusLabel: GameObjects.Text;
  status: AgentStatus;
  workstation: { x: number; y: number };
  restLocation: { x: number; y: number };
  target: { x: number; y: number } | null;
}

const WORLD_WIDTH = 1600;
const WORLD_HEIGHT = 1000;

const ROOMS: RoomDef[] = [
  {
    id: 'hall',
    name: 'Salão Principal',
    x: 520,
    y: 340,
    width: 560,
    height: 340,
    floorColor: 0x262642,
    borderColor: 0x48487a,
  },
  {
    id: 'office',
    name: 'Escritório das Maids',
    x: 80,
    y: 80,
    width: 420,
    height: 340,
    floorColor: 0x1f2a44,
    borderColor: 0x4c6ef5,
  },
  {
    id: 'library',
    name: 'Biblioteca',
    x: 520,
    y: 60,
    width: 560,
    height: 260,
    floorColor: 0x2b2238,
    borderColor: 0x7c5cff,
  },
  {
    id: 'lab',
    name: 'Laboratório de IA',
    x: 1100,
    y: 80,
    width: 420,
    height: 340,
    floorColor: 0x1d313a,
    borderColor: 0x00bcd4,
  },
  {
    id: 'cafeteria',
    name: 'Cafeteria',
    x: 80,
    y: 460,
    width: 420,
    height: 420,
    floorColor: 0x332620,
    borderColor: 0xffb300,
  },
  {
    id: 'lounge',
    name: 'Sala de Descanso',
    x: 1100,
    y: 460,
    width: 420,
    height: 420,
    floorColor: 0x242e38,
    borderColor: 0x00c853,
  },
  {
    id: 'garden',
    name: 'Jardim',
    x: 520,
    y: 700,
    width: 560,
    height: 220,
    floorColor: 0x1a3324,
    borderColor: 0x2e7d32,
  },
];

const OBJECTS: InteractiveObjectDef[] = [
  {
    id: 'office_desk_1',
    label: 'Estação Hermes',
    type: 'computer',
    x: 260,
    y: 200,
    width: 96,
    height: 48,
    color: 0x4c6ef5,
    agentId: 'hermes',
  },
  {
    id: 'lab_desk_1',
    label: 'Terminal Laboratório',
    type: 'computer',
    x: 1280,
    y: 200,
    width: 96,
    height: 48,
    color: 0x00bcd4,
    agentId: 'mock',
  },
  {
    id: 'bookshelf_1',
    label: 'Acervo Técnico',
    type: 'bookshelf',
    x: 760,
    y: 120,
    width: 140,
    height: 40,
    color: 0x7c5cff,
  },
  {
    id: 'coffee_1',
    label: 'Máquina de Café',
    type: 'coffee',
    x: 200,
    y: 580,
    width: 56,
    height: 56,
    color: 0xffb300,
  },
  {
    id: 'sofa_1',
    label: 'Sofá Lounge',
    type: 'sofa',
    x: 1280,
    y: 600,
    width: 120,
    height: 52,
    color: 0x00c853,
  },
  {
    id: 'bed_1',
    label: 'Área de Repouso',
    type: 'bed',
    x: 1280,
    y: 740,
    width: 100,
    height: 56,
    color: 0x5c6bc0,
  },
];

const STATUS_HEX: Record<string, number> = {
  idle: 0x00c853,
  thinking: 0x7c5cff,
  working: 0x2196f3,
  researching: 0x00bcd4,
  waiting_approval: 0xffb300,
  waiting_response: 0xffb300,
  error: 0xff5252,
  offline: 0x6e6e8c,
  disconnected: 0xff5252,
  initializing: 0xff9800,
  finalizing: 0x00c853,
};

export class MansionScene extends Scene {
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: {
    up: Input.Keyboard.Key;
    down: Input.Keyboard.Key;
    left: Input.Keyboard.Key;
    right: Input.Keyboard.Key;
  };
  private camera!: Cameras.Scene2D.Camera;
  private controls!: Cameras.Controls.SmoothedKeyControl;
  private characterNodes = new Map<string, CharacterNode>();
  private isDragging = false;
  private dragStart = { x: 0, y: 0 };
  private statusUpdateHandler?: (event: Event) => void;

  constructor() {
    super({ key: 'MansionScene' });
  }

  create(): void {
    this.cameras.main.setBackgroundColor(0x0f0f23);
    this.drawWorldGrid();
    this.drawRooms();
    this.drawInteractiveObjects();

    this.camera = this.cameras.main;
    this.camera.setZoom(1.0);
    this.camera.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.camera.centerOn(WORLD_WIDTH / 2, WORLD_HEIGHT / 2);
    this.camera.setRoundPixels(true);

    this.setupInput();
    this.spawnCharacterNodes();

    this.statusUpdateHandler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ agentId: string; status: AgentStatus }>).detail;
      this.applyAgentStatus(detail.agentId, detail.status);
    };
    window.addEventListener('agent:statusUpdate', this.statusUpdateHandler);

    // Ambient routine timer for idle characters
    this.time.addEvent({
      delay: 7000,
      loop: true,
      callback: () => this.tickAmbientRoutines(),
    });
  }

  override update(_time: number, delta: number): void {
    this.controls.update(delta);

    if (this.wasd.up.isDown) this.camera.scrollY -= 0.45 * delta;
    if (this.wasd.down.isDown) this.camera.scrollY += 0.45 * delta;
    if (this.wasd.left.isDown) this.camera.scrollX -= 0.45 * delta;
    if (this.wasd.right.isDown) this.camera.scrollX += 0.45 * delta;

    for (const node of this.characterNodes.values()) {
      if (!node.target) continue;
      const dx = node.target.x - node.container.x;
      const dy = node.target.y - node.container.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) {
        node.container.setPosition(node.target.x, node.target.y);
        node.target = null;
      } else {
        const step = Math.min(dist, (delta / 1000) * 140);
        node.container.x += (dx / dist) * step;
        node.container.y += (dy / dist) * step;
      }
      node.container.setDepth(Math.round(node.container.y));
    }
  }

  private drawWorldGrid(): void {
    const g = this.add.graphics();
    g.lineStyle(1, 0x1a1a35, 0.7);
    const tile = DEFAULT_MANSION_CONFIG.tileSize;
    for (let x = 0; x <= WORLD_WIDTH; x += tile) {
      g.lineBetween(x, 0, x, WORLD_HEIGHT);
    }
    for (let y = 0; y <= WORLD_HEIGHT; y += tile) {
      g.lineBetween(0, y, WORLD_WIDTH, y);
    }
    g.setDepth(0);
  }

  private drawRooms(): void {
    for (const room of ROOMS) {
      const rect = this.add.rectangle(
        room.x + room.width / 2,
        room.y + room.height / 2,
        room.width,
        room.height,
        room.floorColor,
        0.92
      );
      rect.setStrokeStyle(2, room.borderColor, 0.9);
      rect.setDepth(1);

      this.add
        .text(room.x + 14, room.y + 12, room.name.toUpperCase(), {
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#c4c4e0',
          fontFamily: 'monospace',
        })
        .setDepth(2);
    }
  }

  private drawInteractiveObjects(): void {
    for (const obj of OBJECTS) {
      const box = this.add.rectangle(obj.x, obj.y, obj.width, obj.height, obj.color, 0.35);
      box.setStrokeStyle(2, obj.color, 0.95);
      box.setDepth(5);
      box.setInteractive({ useHandCursor: true });

      this.add
        .text(obj.x, obj.y + obj.height / 2 + 12, obj.label, {
          fontSize: '11px',
          color: '#e0e0f5',
          fontFamily: 'sans-serif',
        })
        .setOrigin(0.5)
        .setDepth(6);

      box.on('pointerdown', () => {
        if (obj.agentId) {
          window.dispatchEvent(
            new CustomEvent('vn:open', { detail: { characterId: obj.agentId } })
          );
        } else {
          window.showNotification(`Interagindo com: ${obj.label}`, 'info');
        }
      });
    }
  }

  private setupInput(): void {
    const kb = this.input.keyboard!;
    this.cursors = kb.createCursorKeys();
    this.wasd = {
      up: kb.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      down: kb.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      left: kb.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: kb.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };

    this.controls = new Cameras.Controls.SmoothedKeyControl({
      camera: this.camera,
      left: this.cursors.left,
      right: this.cursors.right,
      up: this.cursors.up,
      down: this.cursors.down,
      acceleration: 0.04,
      drag: 0.0005,
      maxSpeed: 0.65,
    });

    this.input.on('wheel', (_p: unknown, _go: unknown, _dx: number, dy: number) => {
      const nextZoom = Phaser.Math.Clamp(this.camera.zoom - dy * 0.001, 0.55, 2.2);
      this.camera.setZoom(nextZoom);
    });

    this.input.on('pointerdown', (pointer: Input.Pointer) => {
      if (pointer.rightButtonDown() || pointer.middleButtonDown()) {
        this.isDragging = true;
        this.dragStart = { x: pointer.x, y: pointer.y };
      }
    });

    this.input.on('pointermove', (pointer: Input.Pointer) => {
      if (!this.isDragging) return;
      this.camera.scrollX -= (pointer.x - this.dragStart.x) / this.camera.zoom;
      this.camera.scrollY -= (pointer.y - this.dragStart.y) / this.camera.zoom;
      this.dragStart = { x: pointer.x, y: pointer.y };
    });

    this.input.on('pointerup', () => {
      this.isDragging = false;
    });
  }

  private spawnCharacterNodes(): void {
    const initialChars = [
      {
        id: 'hermes',
        name: 'Hermes',
        color: 0x7c5cff,
        status: 'offline' as AgentStatus,
        workstation: { x: 260, y: 265 },
        restLocation: { x: 240, y: 660 },
      },
      {
        id: 'mock',
        name: 'Aria (Simulada)',
        color: 0x00bcd4,
        status: 'idle' as AgentStatus,
        workstation: { x: 1280, y: 265 },
        restLocation: { x: 1280, y: 675 },
      },
    ];

    for (const def of initialChars) {
      const container = this.add.container(def.workstation.x, def.workstation.y);

      const shadow = this.add.ellipse(0, 22, 34, 12, 0x000000, 0.45);
      const body = this.add.rectangle(0, 0, 28, 38, def.color, 1);
      body.setStrokeStyle(2, 0xffffff, 0.85);
      const head = this.add.circle(0, -24, 13, 0xffe0bd, 1);
      head.setStrokeStyle(2, def.color, 1);

      const labelBg = this.add.rectangle(0, -48, 126, 20, 0x0f0f23, 0.85);
      const nameText = this.add
        .text(0, -48, def.name, { fontSize: '11px', fontStyle: 'bold', color: '#f0f0f5' })
        .setOrigin(0.5);
      const statusDot = this.add.circle(-54, -48, 4, STATUS_HEX[def.status] ?? 0x6e6e8c);
      const statusLabel = this.add
        .text(0, 32, def.status, { fontSize: '10px', color: '#a0a0b8' })
        .setOrigin(0.5);

      container.add([shadow, body, head, labelBg, nameText, statusDot, statusLabel]);
      container.setSize(48, 84);
      container.setInteractive({ useHandCursor: true });
      container.setDepth(Math.round(container.y));

      container.on('pointerdown', () => {
        window.dispatchEvent(new CustomEvent('vn:open', { detail: { characterId: def.id } }));
      });

      this.characterNodes.set(def.id, {
        id: def.id,
        name: def.name,
        container,
        statusDot,
        statusLabel,
        status: def.status,
        workstation: def.workstation,
        restLocation: def.restLocation,
        target: null,
      });
    }
  }

  private applyAgentStatus(agentId: string, status: AgentStatus): void {
    const node = this.characterNodes.get(agentId);
    if (!node) return;
    node.status = status;
    node.statusDot.setFillStyle(STATUS_HEX[status] ?? 0x6e6e8c);
    node.statusLabel.setText(status);

    if (
      status === 'thinking' ||
      status === 'working' ||
      status === 'researching' ||
      status === 'waiting_approval'
    ) {
      node.target = node.workstation;
    } else if (status === 'offline' || status === 'disconnected') {
      node.target = node.restLocation;
    }
  }

  private tickAmbientRoutines(): void {
    for (const node of this.characterNodes.values()) {
      if (node.status !== 'idle' || node.target !== null) {
        continue;
      }
      const distToWork = Math.hypot(
        node.container.x - node.workstation.x,
        node.container.y - node.workstation.y
      );
      node.target = distToWork < 20 ? node.restLocation : node.workstation;
    }
  }
}
