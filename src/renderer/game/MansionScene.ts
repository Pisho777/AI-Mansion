/**
 * MansionScene — AI MANSION (Camada A: Mundo Virtual 2D)
 * Procedural Phaser 3 mansion environment (placeholder geometry pending ADR-004 art direction).
 * Supports camera pan/zoom, rooms, waypoint navigation, BehavioralState rendering,
 * interactive objects, dynamic character nodes, and live operational status sync.
 */

import { Scene, Cameras, type GameObjects, type Input } from 'phaser';
import type { AgentStatus, BehavioralState, Character } from '@shared/types';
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
  agentId: string;
  name: string;
  container: GameObjects.Container;
  body: GameObjects.Rectangle;
  statusDot: GameObjects.Arc;
  statusLabel: GameObjects.Text;
  behaviorLabel: GameObjects.Text;
  status: AgentStatus;
  behavioralState: BehavioralState;
  workstation: { x: number; y: number };
  restLocation: { x: number; y: number };
  path: Array<{ x: number; y: number }>;
  pendingRestBehavior: BehavioralState;
}

const WORLD_WIDTH = 1600;
const WORLD_HEIGHT = 1000;
const HALL_WAYPOINT = { x: 800, y: 510 };
const COFFEE_POINT = { x: 240, y: 650 };
const LOUNGE_POINT = { x: 1280, y: 675 };
const LIBRARY_POINT = { x: 760, y: 195 };

const STATION_COORDS: Record<string, { x: number; y: number }> = {
  office_desk_1: { x: 260, y: 265 },
  lab_desk_1: { x: 1280, y: 265 },
  bookshelf_1: LIBRARY_POINT,
  cafeteria: COFFEE_POINT,
  lounge: LOUNGE_POINT,
  garden: { x: 800, y: 790 },
};

const PALETTE_CYCLE = [0x7c5cff, 0x00bcd4, 0xff79c6, 0xffb300, 0x00c853];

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

export function mapAgentStatusToBehavior(status: AgentStatus): BehavioralState {
  switch (status) {
    case 'thinking':
    case 'researching':
      return 'reading';
    case 'working':
      return 'working_at_computer';
    case 'waiting_approval':
    case 'waiting_response':
    case 'finalizing':
      return 'interacting_with_object';
    case 'offline':
    case 'disconnected':
      return 'sleeping';
    case 'initializing':
      return 'seated';
    default:
      return 'idle';
  }
}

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
  private syncCharactersHandler?: (event: Event) => void;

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
    this.spawnInitialCharacters();

    this.statusUpdateHandler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ agentId: string; status: AgentStatus }>).detail;
      this.applyAgentStatus(detail.agentId, detail.status);
    };
    window.addEventListener('agent:statusUpdate', this.statusUpdateHandler);

    this.syncCharactersHandler = (ev: Event) => {
      const list = (ev as CustomEvent<Character[]>).detail;
      if (Array.isArray(list)) {
        this.syncCharacterNodes(list);
      }
    };
    window.addEventListener('world:syncCharacters', this.syncCharactersHandler);

    // Ambient routine timer strictly constrained to idle characters (E-012)
    this.time.addEvent({
      delay: 7500,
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
      const nextTarget = node.path[0];
      if (!nextTarget) continue;

      const dx = nextTarget.x - node.container.x;
      const dy = nextTarget.y - node.container.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 5) {
        node.container.setPosition(nextTarget.x, nextTarget.y);
        node.path.shift();
        if (node.path.length === 0) {
          this.updateNodeBehavior(
            node,
            node.status === 'idle'
              ? node.pendingRestBehavior
              : mapAgentStatusToBehavior(node.status)
          );
        }
      } else {
        const step = Math.min(dist, (delta / 1000) * 145);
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

  private spawnInitialCharacters(): void {
    const initialChars = [
      {
        id: 'hermes',
        agentId: 'hermes',
        name: 'Hermes',
        color: 0x7c5cff,
        status: 'offline' as AgentStatus,
        workstation: STATION_COORDS.office_desk_1!,
        restLocation: COFFEE_POINT,
      },
      {
        id: 'mock',
        agentId: 'mock',
        name: 'Aria (Simulada)',
        color: 0x00bcd4,
        status: 'idle' as AgentStatus,
        workstation: STATION_COORDS.lab_desk_1!,
        restLocation: LOUNGE_POINT,
      },
    ];
    for (const def of initialChars) {
      this.upsertCharacterNode(def);
    }
  }

  private syncCharacterNodes(characters: Character[]): void {
    characters.forEach((char, index) => {
      const existing = this.characterNodes.get(char.id);
      const baseStation = STATION_COORDS[char.workstation] ?? STATION_COORDS.lab_desk_1!;
      // Spread characters gently around shared stations to prevent stacking overlap
      const offsetX = ((index % 3) - 1) * 44;
      const workstation = { x: baseStation.x + offsetX, y: baseStation.y };
      const restLocation = STATION_COORDS[char.restLocation] ?? LOUNGE_POINT;

      if (existing) {
        existing.agentId = char.agentId;
        existing.name = char.name;
        existing.workstation = workstation;
        existing.restLocation = restLocation;
        return;
      }

      this.upsertCharacterNode({
        id: char.id,
        agentId: char.agentId,
        name: char.name,
        color: PALETTE_CYCLE[index % PALETTE_CYCLE.length]!,
        status: 'offline',
        workstation,
        restLocation,
      });
    });
  }

  private upsertCharacterNode(def: {
    id: string;
    agentId: string;
    name: string;
    color: number;
    status: AgentStatus;
    workstation: { x: number; y: number };
    restLocation: { x: number; y: number };
  }): void {
    const container = this.add.container(def.workstation.x, def.workstation.y);
    const behavior = mapAgentStatusToBehavior(def.status);

    const shadow = this.add.ellipse(0, 22, 34, 12, 0x000000, 0.45);
    const body = this.add.rectangle(0, 0, 28, 38, def.color, 1);
    body.setStrokeStyle(2, 0xffffff, 0.85);
    const head = this.add.circle(0, -24, 13, 0xffe0bd, 1);
    head.setStrokeStyle(2, def.color, 1);

    const labelBg = this.add.rectangle(0, -48, 136, 20, 0x0f0f23, 0.85);
    const nameText = this.add
      .text(4, -48, def.name, { fontSize: '11px', fontStyle: 'bold', color: '#f0f0f5' })
      .setOrigin(0.5);
    const statusDot = this.add.circle(-58, -48, 4, STATUS_HEX[def.status] ?? 0x6e6e8c);
    const statusLabel = this.add
      .text(0, 32, def.status, { fontSize: '10px', color: '#a0a0b8' })
      .setOrigin(0.5);
    const behaviorLabel = this.add
      .text(0, 44, `[${behavior}]`, { fontSize: '9px', color: '#7e8ba3' })
      .setOrigin(0.5);

    container.add([shadow, body, head, labelBg, nameText, statusDot, statusLabel, behaviorLabel]);
    container.setSize(48, 84);
    container.setInteractive({ useHandCursor: true });
    container.setDepth(Math.round(container.y));

    container.on('pointerdown', () => {
      window.dispatchEvent(new CustomEvent('vn:open', { detail: { characterId: def.id } }));
    });

    this.characterNodes.set(def.id, {
      id: def.id,
      agentId: def.agentId,
      name: def.name,
      container,
      body,
      statusDot,
      statusLabel,
      behaviorLabel,
      status: def.status,
      behavioralState: behavior,
      workstation: def.workstation,
      restLocation: def.restLocation,
      path: [],
      pendingRestBehavior: behavior,
    });
  }

  private routeCharacter(
    node: CharacterNode,
    dest: { x: number; y: number },
    arrivalBehavior: BehavioralState
  ): void {
    const dist = Math.hypot(dest.x - node.container.x, dest.y - node.container.y);
    if (dist < 10) {
      node.path = [];
      this.updateNodeBehavior(node, arrivalBehavior);
      return;
    }

    node.pendingRestBehavior = arrivalBehavior;
    this.updateNodeBehavior(node, 'walking');
    // Route cross-room trips via Central Hall hub to avoid wall clipping
    if (dist > 260) {
      node.path = [{ ...HALL_WAYPOINT }, { ...dest }];
    } else {
      node.path = [{ ...dest }];
    }
  }

  private updateNodeBehavior(node: CharacterNode, behavior: BehavioralState): void {
    node.behavioralState = behavior;
    node.behaviorLabel.setText(`[${behavior}]`);
    node.body.setAlpha(behavior === 'sleeping' ? 0.65 : 1);
  }

  private applyAgentStatus(agentId: string, status: AgentStatus): void {
    for (const node of this.characterNodes.values()) {
      if (node.agentId !== agentId && node.id !== agentId) {
        continue;
      }
      node.status = status;
      node.statusDot.setFillStyle(STATUS_HEX[status] ?? 0x6e6e8c);
      node.statusLabel.setText(status);

      const targetBehavior = mapAgentStatusToBehavior(status);
      if (status === 'researching') {
        this.routeCharacter(node, LIBRARY_POINT, targetBehavior);
      } else if (
        status === 'thinking' ||
        status === 'working' ||
        status === 'waiting_approval' ||
        status === 'waiting_response' ||
        status === 'initializing'
      ) {
        this.routeCharacter(node, node.workstation, targetBehavior);
      } else if (status === 'offline' || status === 'disconnected') {
        this.routeCharacter(node, node.restLocation, 'sleeping');
      } else {
        this.updateNodeBehavior(node, targetBehavior);
      }
    }
  }

  private tickAmbientRoutines(): void {
    for (const node of this.characterNodes.values()) {
      if (node.status !== 'idle' || node.path.length > 0) {
        continue;
      }
      const distToCoffee = Math.hypot(
        node.container.x - COFFEE_POINT.x,
        node.container.y - COFFEE_POINT.y
      );
      if (distToCoffee < 24) {
        this.routeCharacter(node, node.restLocation, 'resting');
      } else {
        const distToWork = Math.hypot(
          node.container.x - node.workstation.x,
          node.container.y - node.workstation.y
        );
        if (distToWork < 24) {
          this.routeCharacter(node, COFFEE_POINT, 'drinking_coffee');
        } else {
          this.routeCharacter(node, node.workstation, 'idle');
        }
      }
    }
  }
}
