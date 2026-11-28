/**
 * MansionScene — AI MANSION (Camada A: Mundo Virtual 2D — Bloco E)
 * Renders procedural 2.5-head Chibi Pixel-Art characters with modular outfits/accessories,
 * A* grid pathfinding around walls & furniture, object/workstation reservations,
 * collision avoidance, ambient simulated routines, and live operational state sync.
 */

import { Scene, Cameras, type GameObjects, type Input } from 'phaser';
import type { AgentStatus, BehavioralState, Character } from '@shared/types';
import { DEFAULT_MANSION_CONFIG } from '@shared/constants';
import {
  ensurePhaserCharacterVisuals,
  mapBehavioralStateToAnimation,
  resolveCharacterIdentity,
  type ResolvedCharacterIdentity,
} from '../visual/character-visuals';
import {
  chooseAmbientRoutine,
  computeCollisionAvoidance,
  INITIAL_OBJECTS,
  LOCATION_ALIASES,
  MANSION_ROOMS,
  MansionNavGrid,
  mapAgentStatusToBehavior,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  WorldObjectRegistry,
  type GridPoint,
  type InteractiveObjectSpec,
} from './mansion-world-sim';

export { mapAgentStatusToBehavior };

interface CharacterNode {
  id: string;
  agentId: string;
  name: string;
  identity: ResolvedCharacterIdentity;
  container: GameObjects.Container;
  sprite: GameObjects.Sprite;
  statusDot: GameObjects.Arc;
  statusLabel: GameObjects.Text;
  behaviorLabel: GameObjects.Text;
  speechBadge: GameObjects.Text;
  status: AgentStatus;
  behavioralState: BehavioralState;
  workstationId: string;
  restLocationId: string;
  reservedObjectId?: string;
  path: GridPoint[];
  pendingRestBehavior: BehavioralState;
  isSimulatedBehavior: boolean;
  routineStep: number;
}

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
  private navGrid!: MansionNavGrid;
  private objectRegistry!: WorldObjectRegistry;
  private objectBadgeTexts = new Map<string, GameObjects.Text>();
  private isDragging = false;
  private dragStart = { x: 0, y: 0 };
  private statusUpdateHandler?: (event: Event) => void;
  private syncCharactersHandler?: (event: Event) => void;

  constructor() {
    super({ key: 'MansionScene' });
  }

  create(): void {
    this.cameras.main.setBackgroundColor(0x0f0f23);
    this.objectRegistry = new WorldObjectRegistry(INITIAL_OBJECTS);
    this.navGrid = new MansionNavGrid(this.objectRegistry.list());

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

    this.events.once('shutdown', () => {
      if (this.statusUpdateHandler) {
        window.removeEventListener('agent:statusUpdate', this.statusUpdateHandler);
      }
      if (this.syncCharactersHandler) {
        window.removeEventListener('world:syncCharacters', this.syncCharactersHandler);
      }
    });

    // Ambient routine timer strictly constrained to idle characters (E-010, E-011, E-012)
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

    const allNodes = Array.from(this.characterNodes.values());

    for (const node of allNodes) {
      const nextTarget = node.path[0];
      if (!nextTarget) continue;

      const dx = nextTarget.x - node.container.x;
      const dy = nextTarget.y - node.container.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 6) {
        node.container.setPosition(nextTarget.x, nextTarget.y);
        node.path.shift();
        if (node.path.length === 0) {
          this.updateNodeBehavior(
            node,
            node.status === 'idle'
              ? node.pendingRestBehavior
              : mapAgentStatusToBehavior(node.status),
            node.status === 'idle' && node.isSimulatedBehavior
          );
        }
      } else {
        const speed = (delta / 1000) * 145;
        const step = Math.min(dist, speed);
        const vx = (dx / dist) * step;
        const vy = (dy / dist) * step;

        // Avoid walking directly on top of another character
        const peers = allNodes
          .filter(other => other.id !== node.id)
          .map(other => ({ x: other.container.x, y: other.container.y }));
        const avoid = computeCollisionAvoidance(
          { x: node.container.x, y: node.container.y },
          peers,
          30
        );
        const candX = node.container.x + vx + avoid.x * (speed * 0.35);
        const candY = node.container.y + vy + avoid.y * (speed * 0.35);

        if (this.navGrid.isWorldPointWalkable({ x: candX, y: candY })) {
          node.container.x = candX;
          node.container.y = candY;
        } else {
          node.container.x += vx;
          node.container.y += vy;
        }
        node.sprite.setFlipX(vx < -0.1);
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
    for (const room of MANSION_ROOMS) {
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
    for (const obj of this.objectRegistry.list()) {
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

      const occText = this.add
        .text(obj.x, obj.y, `0/${obj.capacity}`, {
          fontSize: '10px',
          color: '#d0d0e8',
          fontFamily: 'monospace',
        })
        .setOrigin(0.5)
        .setDepth(6);
      this.objectBadgeTexts.set(obj.id, occText);

      box.on('pointerdown', () => this.handleObjectClick(obj));
    }
  }

  private handleObjectClick(obj: InteractiveObjectSpec): void {
    if (obj.agentId) {
      window.dispatchEvent(new CustomEvent('vn:open', { detail: { characterId: obj.agentId } }));
      return;
    }
    const occList = obj.occupants.length > 0 ? obj.occupants.join(', ') : 'livre';
    window.showNotification(`${obj.label} (${obj.kind}) • Ocupação: ${occList}`, 'info');
  }

  private refreshObjectBadges(): void {
    for (const obj of this.objectRegistry.list()) {
      const txt = this.objectBadgeTexts.get(obj.id);
      if (txt) {
        txt.setText(`${obj.occupants.length}/${obj.capacity}`);
      }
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
    const defaults: Array<
      Pick<Character, 'id' | 'agentId' | 'name' | 'workstation' | 'restLocation'>
    > = [
      {
        id: 'hermes',
        agentId: 'hermes',
        name: 'Hermes',
        workstation: 'office_desk_1',
        restLocation: 'cafeteria',
      },
      {
        id: 'mock',
        agentId: 'mock',
        name: 'Aria (Simulada)',
        workstation: 'lab_desk_1',
        restLocation: 'lounge',
      },
    ];
    for (const def of defaults) {
      this.upsertCharacterNode(def, def.id === 'mock' ? 'idle' : 'offline');
    }
  }

  private syncCharacterNodes(characters: Character[]): void {
    const activeIds = new Set(characters.map(c => c.id));

    // Remove deleted characters safely (E-001)
    for (const [id, node] of this.characterNodes.entries()) {
      if (!activeIds.has(id)) {
        this.objectRegistry.releaseCharacter(id);
        node.container.destroy();
        this.characterNodes.delete(id);
      }
    }

    characters.forEach((char, index) => {
      const existing = this.characterNodes.get(char.id);
      const identity = resolveCharacterIdentity(char);

      if (existing) {
        const identityChanged = existing.identity.visualId !== identity.visualId;
        existing.agentId = char.agentId;
        existing.name = char.name;
        existing.workstationId = char.workstation;
        existing.restLocationId = char.restLocation;
        existing.identity = identity;

        if (identityChanged) {
          ensurePhaserCharacterVisuals(this, identity);
          const animRow = mapBehavioralStateToAnimation(
            existing.behavioralState,
            identity.animationConfig
          );
          existing.sprite.play(`${identity.visualId}:${animRow}`, true);
          existing.statusDot.setFillStyle(STATUS_HEX[existing.status] ?? 0x6e6e8c);
        }
        return;
      }

      const startCoords = LOCATION_ALIASES[char.workstation] ?? LOCATION_ALIASES.lab_desk_1!;
      this.upsertCharacterNode(
        {
          ...char,
          workstation: char.workstation || (index % 2 === 0 ? 'office_desk_1' : 'lab_desk_1'),
          restLocation: char.restLocation || 'lounge',
        },
        'offline',
        startCoords
      );
    });
    this.refreshObjectBadges();
  }

  private upsertCharacterNode(
    char: Pick<Character, 'id' | 'agentId' | 'name' | 'workstation' | 'restLocation'> &
      Partial<Pick<Character, 'appearance' | 'animationConfig'>>,
    initialStatus: AgentStatus,
    spawnOverride?: GridPoint
  ): void {
    const identity = resolveCharacterIdentity(char);
    const texKey = ensurePhaserCharacterVisuals(this, identity);
    const spawn = spawnOverride ?? LOCATION_ALIASES[char.workstation] ?? { x: 800, y: 510 };
    const behavior = mapAgentStatusToBehavior(initialStatus);

    const container = this.add.container(spawn.x, spawn.y);
    const sprite = this.add.sprite(0, -10, texKey, 0);
    const animRow = mapBehavioralStateToAnimation(behavior, identity.animationConfig);
    if (this.anims.exists(`${identity.visualId}:${animRow}`)) {
      sprite.play(`${identity.visualId}:${animRow}`);
    }

    const labelBg = this.add.rectangle(0, -50, 146, 20, 0x0f0f23, 0.88);
    labelBg.setStrokeStyle(
      1,
      Phaser.Display.Color.HexStringToColor(identity.palette.primary).color,
      0.85
    );
    const nameText = this.add
      .text(6, -50, char.name, { fontSize: '11px', fontStyle: 'bold', color: '#f0f0f5' })
      .setOrigin(0.5);
    const statusDot = this.add.circle(-62, -50, 4, STATUS_HEX[initialStatus] ?? 0x6e6e8c);
    const statusLabel = this.add
      .text(0, 26, initialStatus, { fontSize: '10px', color: '#a0a0b8' })
      .setOrigin(0.5);
    const behaviorLabel = this.add
      .text(0, 38, `[${behavior}]`, { fontSize: '9px', color: '#7e8ba3' })
      .setOrigin(0.5);
    const speechBadge = this.add
      .text(0, -68, '', {
        fontSize: '9px',
        color: '#ffecb3',
        backgroundColor: '#1f1f3a',
        padding: { left: 4, right: 4, top: 2, bottom: 2 },
      })
      .setOrigin(0.5)
      .setVisible(false);

    container.add([sprite, labelBg, nameText, statusDot, statusLabel, behaviorLabel, speechBadge]);
    container.setSize(52, 86);
    container.setInteractive({ useHandCursor: true });
    container.setDepth(Math.round(container.y));

    container.on('pointerdown', () => {
      window.dispatchEvent(new CustomEvent('vn:open', { detail: { characterId: char.id } }));
    });

    this.characterNodes.set(char.id, {
      id: char.id,
      agentId: char.agentId,
      name: char.name,
      identity,
      container,
      sprite,
      statusDot,
      statusLabel,
      behaviorLabel,
      speechBadge,
      status: initialStatus,
      behavioralState: behavior,
      workstationId: char.workstation,
      restLocationId: char.restLocation,
      path: [],
      pendingRestBehavior: behavior,
      isSimulatedBehavior: false,
      routineStep: 0,
    });
  }

  private routeCharacter(
    node: CharacterNode,
    dest: GridPoint,
    arrivalBehavior: BehavioralState,
    isSimulated: boolean
  ): void {
    const dist = Math.hypot(dest.x - node.container.x, dest.y - node.container.y);
    if (dist < 10) {
      node.path = [];
      node.isSimulatedBehavior = isSimulated;
      this.updateNodeBehavior(node, arrivalBehavior, isSimulated);
      return;
    }

    node.pendingRestBehavior = arrivalBehavior;
    node.isSimulatedBehavior = isSimulated;
    this.updateNodeBehavior(node, 'walking', isSimulated);
    node.path = this.navGrid.findPath({ x: node.container.x, y: node.container.y }, dest);
  }

  private updateNodeBehavior(
    node: CharacterNode,
    behavior: BehavioralState,
    isSimulated = false
  ): void {
    node.behavioralState = behavior;
    node.behaviorLabel.setText(isSimulated ? `[${behavior} • simulação]` : `[${behavior}]`);
    const animRow = mapBehavioralStateToAnimation(behavior, node.identity.animationConfig);
    const animKey = `${node.identity.visualId}:${animRow}`;
    if (this.anims.exists(animKey)) {
      node.sprite.play(animKey, true);
    }
    node.sprite.setAlpha(behavior === 'sleeping' ? 0.72 : 1);
    if (!isSimulated || behavior !== 'conversing') {
      node.speechBadge.setVisible(false);
    }
  }

  private applyAgentStatus(agentId: string, status: AgentStatus): void {
    for (const node of this.characterNodes.values()) {
      if (node.agentId !== agentId && node.id !== agentId) {
        continue;
      }
      node.status = status;
      node.isSimulatedBehavior = false;
      node.speechBadge.setVisible(false);
      node.statusDot.setFillStyle(STATUS_HEX[status] ?? 0x6e6e8c);
      node.statusLabel.setText(status);

      const targetBehavior = mapAgentStatusToBehavior(status);
      if (status === 'researching') {
        const shelf = this.objectRegistry.reserve('bookshelf_1', node.id);
        const dest = shelf
          ? this.objectRegistry.getSlottedPosition(shelf, node.id)
          : LOCATION_ALIASES.bookshelf_1!;
        this.routeCharacter(node, dest, targetBehavior, false);
      } else if (
        status === 'thinking' ||
        status === 'working' ||
        status === 'waiting_approval' ||
        status === 'waiting_response' ||
        status === 'initializing'
      ) {
        const station = this.objectRegistry.reserveWorkstation(node.workstationId, node.id);
        const dest = station
          ? this.objectRegistry.getSlottedPosition(station, node.id)
          : (LOCATION_ALIASES[node.workstationId] ?? { x: 800, y: 510 });
        this.routeCharacter(node, dest, targetBehavior, false);
      } else if (status === 'offline' || status === 'disconnected') {
        const restObj = this.objectRegistry.reserveForBehavior('sleeping', node.id, 'bed_1');
        const dest = restObj
          ? this.objectRegistry.getSlottedPosition(restObj, node.id)
          : LOCATION_ALIASES.bed_1!;
        this.routeCharacter(node, dest, 'sleeping', false);
      } else {
        // Released from active workstation on idle/error/finalizing (E-008)
        this.objectRegistry.releaseCharacter(node.id);
        this.updateNodeBehavior(node, targetBehavior, false);
      }
    }
    this.refreshObjectBadges();
  }

  private tickAmbientRoutines(): void {
    const allNodes = Array.from(this.characterNodes.values());
    const idlePeers = allNodes
      .filter(n => n.status === 'idle')
      .map(n => ({ id: n.id, name: n.name, pos: { x: n.container.x, y: n.container.y } }));

    for (const node of allNodes) {
      if (node.status !== 'idle' || node.path.length > 0) {
        continue;
      }
      node.routineStep += 1;
      const choice = chooseAmbientRoutine({
        characterId: node.id,
        currentPos: { x: node.container.x, y: node.container.y },
        preferredRestId: node.restLocationId,
        registry: this.objectRegistry,
        idlePeers,
        stepCounter: node.routineStep,
      });
      if (!choice) continue;

      if (choice.behavior === 'conversing' && choice.socialPartnerName) {
        node.speechBadge.setText(`💬 simulação c/ ${choice.socialPartnerName}`).setVisible(true);
      } else {
        node.speechBadge.setVisible(false);
      }

      this.routeCharacter(node, choice.destination, choice.behavior, true);
    }
    this.refreshObjectBadges();
  }
}
