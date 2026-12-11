/**
 * MansionScene — AI MANSION (Camada A: Mundo Virtual 2D — Visual MVP)
 * Renders extensible multi-map worlds (Garden & Ground Floor), the Master player entity,
 * Follow/Free camera modes (Y toggle), replaceable pixel-art tilesets/spritesheets,
 * day/night dynamic lighting, ambient particles/audio, and live Bloco E/G AI character sync.
 */

import { Scene, type GameObjects, type Input, type Sound } from 'phaser';
import type { AgentStatus, BehavioralState, Character, MasterPlayerState } from '@shared/types';
import {
  ensurePhaserCharacterVisuals,
  mapBehavioralStateToAnimation,
  resolveCharacterIdentity,
  type ResolvedCharacterIdentity,
} from '../visual/character-visuals';
import { preloadMansionAssets, registerLoadedSpritesheetAnimations } from '../visual/asset-loader';
import { MANSION_MAPS, type MapId, type MansionMapDef, type MapPortalDef } from './mansion-maps';
import {
  chooseAmbientRoutine,
  computeCollisionAvoidance,
  LOCATION_ALIASES,
  MansionNavGrid,
  mapAgentStatusToBehavior,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  WorldObjectRegistry,
  type GridPoint,
  type InteractiveObjectSpec,
} from './mansion-world-sim';

export { mapAgentStatusToBehavior };

export type CameraMode = 'follow' | 'free';
type FacingDir = 'down' | 'up' | 'left' | 'right';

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
  private activeMapId: MapId = 'garden';
  private mapLayerGroup?: GameObjects.Group;
  private navGrid!: MansionNavGrid;
  private objectRegistry!: WorldObjectRegistry;
  private objectBadgeTexts = new Map<string, GameObjects.Text>();

  // AI Characters (persist across map switches; rendered when activeMapId === 'ground_floor')
  private characterList: Character[] = [];
  private latestAgentStatuses = new Map<string, AgentStatus>();
  private characterNodes = new Map<string, CharacterNode>();

  // Master Player (independent from AI agents)
  private masterState: MasterPlayerState = {
    name: 'Master',
    mapId: 'garden',
    x: 800,
    y: 780,
    facing: 'up',
  };
  private masterContainer?: GameObjects.Container;
  private masterSprite?: GameObjects.Sprite;
  private masterPromptText?: GameObjects.Text;
  private lastMasterPersistAt = 0;
  private masterDirty = false;
  private lastStepSoundAt = 0;

  // Camera
  private cameraMode: CameraMode = 'follow';
  private isDragging = false;
  private dragStart = { x: 0, y: 0 };

  // Input
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: Record<'up' | 'down' | 'left' | 'right', Input.Keyboard.Key>;
  private freeCamKeys!: Record<'up' | 'down' | 'left' | 'right', Input.Keyboard.Key>;
  private keyY!: Input.Keyboard.Key;
  private keyE!: Input.Keyboard.Key;
  private keySpace!: Input.Keyboard.Key;
  private vnOpen = false;

  // Day/Night & Lighting & Particles & Audio
  private timeOfDayHours = 14.5;
  private dayNightCycleEnabled = true;
  private ambientOverlay?: GameObjects.Rectangle;
  private glowSprites: Array<{ sprite: GameObjects.Image; baseAlpha: number; nightOnly: boolean }> =
    [];
  private ambientParticles: Array<{
    sprite: GameObjects.Image;
    vx: number;
    vy: number;
    phase: number;
  }> = [];
  private audioEnabled = true;
  private audioMasterVolume = 0.85;
  private audioAmbientVolume = 0.55;
  private audioSfxVolume = 0.8;
  private currentAmbientSound?: Sound.BaseSound;
  private lastProximityLabel: string | null = null;

  // Window listeners
  private listeners: Array<{ name: string; fn: (ev: Event) => void }> = [];

  constructor() {
    super({ key: 'MansionScene' });
  }

  preload(): void {
    preloadMansionAssets(this);
  }

  create(): void {
    registerLoadedSpritesheetAnimations(this, 'sheet-master', 'master');
    registerLoadedSpritesheetAnimations(this, 'sheet-hermes', 'hermes-official');

    this.setupInput();
    this.setupWindowListeners();

    this.cameras.main.setZoom(1.0);
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.cameras.main.setRoundPixels(true);

    // Load persisted Master position, camera mode & audio preferences before building world
    void this.hydrateConfigAndLoadWorld();

    this.events.once('shutdown', () => {
      for (const { name, fn } of this.listeners) {
        window.removeEventListener(name, fn);
      }
      this.listeners = [];
      this.persistMasterPosition(true);
      this.currentAmbientSound?.stop();
    });

    // Ambient AI routine timer (strictly constrained to idle AI characters on ground_floor)
    this.time.addEvent({
      delay: 7500,
      loop: true,
      callback: () => this.tickAmbientRoutines(),
    });
  }

  private async hydrateConfigAndLoadWorld(): Promise<void> {
    try {
      const cfg = (await window.aiMansion.config.get()) as
        | {
            mansion?: {
              masterPosition?: MasterPlayerState;
              cameraMode?: CameraMode;
              dayNightCycle?: boolean;
              audioEnabled?: boolean;
            };
          }
        | undefined;
      if (cfg?.mansion?.masterPosition) {
        this.masterState = { ...this.masterState, ...cfg.mansion.masterPosition };
      }
      if (cfg?.mansion?.cameraMode === 'free' || cfg?.mansion?.cameraMode === 'follow') {
        this.cameraMode = cfg.mansion.cameraMode;
      }
      if (typeof cfg?.mansion?.dayNightCycle === 'boolean') {
        this.dayNightCycleEnabled = cfg.mansion.dayNightCycle;
      }
      if (typeof cfg?.mansion?.audioEnabled === 'boolean') {
        this.audioEnabled = cfg.mansion.audioEnabled;
      }
    } catch {
      // Defaults remain valid when running outside Electron IPC
    }

    this.loadMap(this.masterState.mapId, { x: this.masterState.x, y: this.masterState.y });
    this.emitWorldState();
  }

  private loadMap(mapId: MapId, spawnOverride?: GridPoint, facingOverride?: FacingDir): void {
    const mapDef = MANSION_MAPS[mapId];
    this.activeMapId = mapDef.id;
    this.masterState.mapId = mapDef.id;

    // Tear down previous map visuals cleanly
    this.characterNodes.clear();
    this.objectBadgeTexts.clear();
    this.glowSprites = [];
    this.ambientParticles = [];
    this.mapLayerGroup?.destroy(true);
    this.mapLayerGroup = this.add.group();

    this.cameras.main.setBackgroundColor(mapDef.backgroundColor);

    const propColliders = mapDef.props
      .filter(p => p.collides && p.colliderWidth && p.colliderHeight)
      .map(p => ({
        x: p.x,
        y: p.y - (p.colliderHeight ?? 20) / 2,
        width: p.colliderWidth ?? 32,
        height: p.colliderHeight ?? 24,
      }));

    this.objectRegistry = new WorldObjectRegistry(mapDef.objects);
    this.navGrid = new MansionNavGrid(this.objectRegistry.list(), {
      walkableMask: mapDef.walkableMask,
      extraObstacles: propColliders,
    });

    this.renderTileLayer(mapDef);
    this.renderRoomsAndPortals(mapDef);
    this.renderInteractiveObjects(mapDef);
    this.renderProps(mapDef);
    this.renderLightingAndParticles(mapDef);

    // Spawn AI characters inside ground_floor
    if (mapDef.id === 'ground_floor') {
      if (this.characterList.length > 0) {
        this.syncCharacterNodes(this.characterList);
      } else {
        this.spawnDefaultAICharacters();
      }
      for (const [agentId, status] of this.latestAgentStatuses.entries()) {
        this.applyAgentStatus(agentId, status);
      }
    }

    // Spawn Master Player at safe walkable point
    const rawSpawn = spawnOverride ?? mapDef.defaultSpawn;
    const safeCell = this.navGrid.findNearestWalkableCell(rawSpawn);
    const spawn = this.navGrid.isWorldPointWalkable(rawSpawn)
      ? rawSpawn
      : safeCell
        ? this.navGrid.cellToWorld(safeCell.c, safeCell.r)
        : mapDef.defaultSpawn;

    this.masterState.x = spawn.x;
    this.masterState.y = spawn.y;
    if (facingOverride) {
      this.masterState.facing = facingOverride;
    }

    this.spawnMasterPlayer();
    this.applyCameraMode(true);
    this.switchAmbientAudio(mapDef);
    this.emitWorldState();
  }

  private renderTileLayer(mapDef: MansionMapDef): void {
    const group = this.mapLayerGroup!;
    if (this.textures.exists(mapDef.tilesetKey)) {
      const tilemap = this.make.tilemap({
        data: mapDef.floorGrid,
        tileWidth: mapDef.tileSize,
        tileHeight: mapDef.tileSize,
      });
      const tileset = tilemap.addTilesetImage(
        mapDef.tilesetKey,
        mapDef.tilesetKey,
        mapDef.tileSize,
        mapDef.tileSize,
        0,
        0
      );
      if (tileset) {
        const layer = tilemap.createLayer(0, tileset, 0, 0);
        if (layer) {
          layer.setDepth(0);
          group.add(layer);
          return;
        }
      }
    }

    // Fallback grid if tileset image failed to load
    const g = this.add.graphics().setDepth(0);
    g.lineStyle(1, 0x26264a, 0.5);
    for (let x = 0; x <= WORLD_WIDTH; x += mapDef.tileSize) g.lineBetween(x, 0, x, WORLD_HEIGHT);
    for (let y = 0; y <= WORLD_HEIGHT; y += mapDef.tileSize) g.lineBetween(0, y, WORLD_WIDTH, y);
    group.add(g);
  }

  private renderRoomsAndPortals(mapDef: MansionMapDef): void {
    const group = this.mapLayerGroup!;
    if (!mapDef.isExterior) {
      for (const room of mapDef.rooms) {
        const label = this.add
          .text(room.x + 16, room.y + 10, room.name.toUpperCase(), {
            fontSize: '12px',
            fontStyle: 'bold',
            color: '#f0e6d2',
            backgroundColor: 'rgba(20, 16, 36, 0.7)',
            padding: { left: 6, right: 6, top: 2, bottom: 2 },
            fontFamily: 'monospace',
          })
          .setDepth(18);
        group.add(label);
      }
    }

    for (const portal of mapDef.portals) {
      const zone = this.add
        .rectangle(portal.x, portal.y, portal.width, portal.height, 0x7c5cff, 0.22)
        .setStrokeStyle(2, 0xffd93d, 0.9)
        .setDepth(12)
        .setInteractive({ useHandCursor: true });

      const tag = this.add
        .text(portal.x, portal.y - portal.height / 2 - 12, `🚪 ${portal.label} [E]`, {
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#ffd93d',
          backgroundColor: 'rgba(15, 15, 35, 0.85)',
          padding: { left: 6, right: 6, top: 2, bottom: 2 },
        })
        .setOrigin(0.5)
        .setDepth(900);

      zone.on('pointerdown', () => {
        this.transitionToMap(portal);
      });

      group.addMultiple([zone, tag]);
    }
  }

  private renderInteractiveObjects(mapDef: MansionMapDef): void {
    const group = this.mapLayerGroup!;
    for (const obj of this.objectRegistry.list()) {
      const hit = this.add
        .rectangle(obj.x, obj.y, obj.width, obj.height, obj.color, 0.08)
        .setStrokeStyle(1, obj.color, 0.45)
        .setDepth(6)
        .setInteractive({ useHandCursor: true });

      const label = this.add
        .text(obj.x, obj.y + obj.height / 2 + 12, obj.label, {
          fontSize: '11px',
          color: '#f0f0f5',
          backgroundColor: 'rgba(15, 15, 35, 0.65)',
          padding: { left: 4, right: 4, top: 1, bottom: 1 },
        })
        .setOrigin(0.5)
        .setDepth(850);

      const occText = this.add
        .text(obj.x, obj.y - obj.height / 2 - 8, `0/${obj.capacity}`, {
          fontSize: '10px',
          color: '#d0d0e8',
          backgroundColor: 'rgba(15, 15, 35, 0.7)',
          padding: { left: 3, right: 3, top: 1, bottom: 1 },
          fontFamily: 'monospace',
        })
        .setOrigin(0.5)
        .setDepth(850);
      this.objectBadgeTexts.set(obj.id, occText);

      hit.on('pointerdown', () => this.handleObjectClick(obj));
      group.addMultiple([hit, label, occText]);
    }
    void mapDef;
  }

  private renderProps(mapDef: MansionMapDef): void {
    const group = this.mapLayerGroup!;
    for (const prop of mapDef.props) {
      if (!this.textures.exists(prop.textureKey)) continue;
      const img = this.add
        .image(prop.x, prop.y, prop.textureKey)
        .setOrigin(prop.originX ?? 0.5, prop.originY ?? 0.85);
      img.setDepth(Math.max(2, Math.round(prop.y + (prop.depthOffset ?? 0))));
      group.add(img);
    }
  }

  private renderLightingAndParticles(mapDef: MansionMapDef): void {
    const group = this.mapLayerGroup!;

    // Ambient day/night tint overlay covering world
    this.ambientOverlay = this.add
      .rectangle(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, WORLD_WIDTH, WORLD_HEIGHT, 0x0d1230, 0)
      .setDepth(1400);
    group.add(this.ambientOverlay);

    // Additive light glows
    if (this.textures.exists('fx-light-glow')) {
      for (const l of mapDef.lights) {
        const glow = this.add
          .image(l.x, l.y, 'fx-light-glow')
          .setTint(l.color)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setDisplaySize(l.radius * 2, l.radius * 2)
          .setAlpha(0.35)
          .setDepth(1410);
        this.glowSprites.push({
          sprite: glow,
          baseAlpha: l.intensity,
          nightOnly: Boolean(l.nightOnly),
        });
        group.add(glow);
      }
    }

    // Subtle ambient particles (leaves/fireflies in garden, arcane dust indoors)
    if (this.textures.exists('fx-particles')) {
      const count = mapDef.isExterior ? 18 : 10;
      for (let i = 0; i < count; i++) {
        const frame = mapDef.isExterior ? (i % 2 === 0 ? 0 : 2) : 1;
        const p = this.add
          .image(
            80 + ((i * 197) % (WORLD_WIDTH - 160)),
            120 + ((i * 131) % (WORLD_HEIGHT - 200)),
            'fx-particles',
            frame
          )
          .setScale(1.6)
          .setAlpha(0.7)
          .setDepth(1420);
        this.ambientParticles.push({
          sprite: p,
          vx: mapDef.isExterior ? 10 + (i % 4) * 4 : 4,
          vy: mapDef.isExterior ? 5 + (i % 3) * 3 : -3,
          phase: i * 0.9,
        });
        group.add(p);
      }
    }

    this.updateDayNightLighting();
  }

  private spawnMasterPlayer(): void {
    const group = this.mapLayerGroup!;
    const container = this.add.container(this.masterState.x, this.masterState.y);

    let sprite: GameObjects.Sprite;
    if (this.textures.exists('sheet-master')) {
      sprite = this.add.sprite(0, -10, 'sheet-master', 0);
    } else {
      const fallbackIdentity = resolveCharacterIdentity({
        id: 'master-player',
        appearance: {
          outfit: 'casual_lounge',
          accessories: ['ribbon'],
          worldSprite: 'procedural:master',
          worldSpriteConfig: { frameWidth: 48, frameHeight: 64, animations: {} },
          vnSprites: {},
          vnBackground: 'hall',
        },
      });
      const texKey = ensurePhaserCharacterVisuals(this, fallbackIdentity);
      sprite = this.add.sprite(0, -10, texKey, 0);
    }

    const badgeBg = this.add
      .rectangle(0, -50, 92, 20, 0x1a122b, 0.92)
      .setStrokeStyle(1.5, 0xffd93d, 0.95);
    const badgeText = this.add
      .text(0, -50, '👑 Master', { fontSize: '11px', fontStyle: 'bold', color: '#ffd93d' })
      .setOrigin(0.5);
    const promptText = this.add
      .text(0, -72, '', {
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#ffffff',
        backgroundColor: '#7c5cff',
        padding: { left: 6, right: 6, top: 2, bottom: 2 },
      })
      .setOrigin(0.5)
      .setVisible(false);

    container.add([sprite, badgeBg, badgeText, promptText]);
    container.setDepth(Math.round(this.masterState.y));
    group.add(container);

    this.masterContainer = container;
    this.masterSprite = sprite;
    this.masterPromptText = promptText;
    this.playMasterAnimation(false);
  }

  private playMasterAnimation(moving: boolean): void {
    if (!this.masterSprite) return;
    const facing = this.masterState.facing;
    const prefix = this.textures.exists('sheet-master') ? 'master' : '';
    if (!prefix) return;

    const dirSuffix = facing === 'left' || facing === 'right' ? 'side' : facing;
    const animKey = `${prefix}:${moving ? 'walk' : 'idle'}_${dirSuffix}`;
    this.masterSprite.setFlipX(facing === 'left');
    if (this.anims.exists(animKey)) {
      this.masterSprite.play(animKey, true);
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
    this.freeCamKeys = {
      up: kb.addKey(Phaser.Input.Keyboard.KeyCodes.I),
      down: kb.addKey(Phaser.Input.Keyboard.KeyCodes.K),
      left: kb.addKey(Phaser.Input.Keyboard.KeyCodes.J),
      right: kb.addKey(Phaser.Input.Keyboard.KeyCodes.L),
    };
    this.keyY = kb.addKey(Phaser.Input.Keyboard.KeyCodes.Y);
    this.keyE = kb.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.keySpace = kb.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);

    this.input.on('wheel', (_p: unknown, _go: unknown, _dx: number, dy: number) => {
      const nextZoom = Phaser.Math.Clamp(this.cameras.main.zoom - dy * 0.001, 0.55, 2.2);
      this.cameras.main.setZoom(nextZoom);
    });

    this.input.on('pointerdown', (pointer: Input.Pointer) => {
      if (pointer.rightButtonDown() || pointer.middleButtonDown()) {
        this.isDragging = true;
        this.dragStart = { x: pointer.x, y: pointer.y };
      }
    });

    this.input.on('pointermove', (pointer: Input.Pointer) => {
      if (!this.isDragging || this.cameraMode !== 'free') return;
      this.cameras.main.scrollX -= (pointer.x - this.dragStart.x) / this.cameras.main.zoom;
      this.cameras.main.scrollY -= (pointer.y - this.dragStart.y) / this.cameras.main.zoom;
      this.dragStart = { x: pointer.x, y: pointer.y };
    });

    this.input.on('pointerup', () => {
      this.isDragging = false;
    });
  }

  private setupWindowListeners(): void {
    const add = (name: string, fn: (ev: Event) => void) => {
      window.addEventListener(name, fn);
      this.listeners.push({ name, fn });
    };

    add('agent:statusUpdate', ev => {
      const detail = (ev as CustomEvent<{ agentId: string; status: AgentStatus }>).detail;
      this.latestAgentStatuses.set(detail.agentId, detail.status);
      this.applyAgentStatus(detail.agentId, detail.status);
    });

    add('world:syncCharacters', ev => {
      const list = (ev as CustomEvent<Character[]>).detail;
      if (Array.isArray(list)) {
        this.characterList = list;
        if (this.activeMapId === 'ground_floor') {
          this.syncCharacterNodes(list);
        }
      }
    });

    add('world:vnState', ev => {
      const detail = (ev as CustomEvent<{ open: boolean } | undefined>).detail;
      this.vnOpen = Boolean(detail?.open);
    });

    add('world:toggleCameraMode', () => {
      this.toggleCameraMode();
    });

    add('world:switchMap', ev => {
      const detail = (ev as CustomEvent<{ mapId: MapId } | undefined>).detail;
      if (detail && detail.mapId !== this.activeMapId) {
        const target = MANSION_MAPS[detail.mapId];
        this.playSfx('sfx-door', 0.45);
        this.loadMap(target.id, target.defaultSpawn, target.defaultFacing);
        this.persistMasterPosition(true);
      }
    });

    add('world:setTimeOfDay', ev => {
      const detail = (ev as CustomEvent<{ hour?: number; toggleCycle?: boolean } | undefined>)
        .detail;
      if (typeof detail?.hour === 'number') {
        this.timeOfDayHours = ((detail.hour % 24) + 24) % 24;
      }
      if (detail?.toggleCycle) {
        this.dayNightCycleEnabled = !this.dayNightCycleEnabled;
        void window.aiMansion.config.set('mansion.dayNightCycle', this.dayNightCycleEnabled);
      }
      this.updateDayNightLighting();
      this.emitWorldState();
    });

    add('world:toggleAudio', () => {
      this.audioEnabled = !this.audioEnabled;
      void window.aiMansion.config.set('mansion.audioEnabled', this.audioEnabled);
      if (!this.audioEnabled) {
        this.currentAmbientSound?.stop();
        this.currentAmbientSound = undefined;
      } else {
        this.switchAmbientAudio(MANSION_MAPS[this.activeMapId]);
      }
      this.emitWorldState();
    });

    add('world:zoom', ev => {
      const detail = (ev as CustomEvent<{ delta?: number; zoom?: number } | undefined>).detail;
      const next =
        typeof detail?.zoom === 'number'
          ? detail.zoom
          : this.cameras.main.zoom + (detail?.delta ?? 0);
      this.cameras.main.setZoom(Phaser.Math.Clamp(next, 0.55, 2.2));
    });

    add('world:applyPreferences', ev => {
      const prefs = (
        ev as CustomEvent<{
          audio?: {
            enabled?: boolean;
            masterVolume?: number;
            ambientVolume?: number;
            sfxVolume?: number;
          };
          controls?: Record<string, { physicalCode?: string }>;
        }>
      ).detail;
      if (prefs.audio) {
        const wasEnabled = this.audioEnabled;
        if (typeof prefs.audio.enabled === 'boolean') this.audioEnabled = prefs.audio.enabled;
        if (typeof prefs.audio.masterVolume === 'number') {
          this.audioMasterVolume = prefs.audio.masterVolume;
        }
        if (typeof prefs.audio.ambientVolume === 'number') {
          this.audioAmbientVolume = prefs.audio.ambientVolume;
        }
        if (typeof prefs.audio.sfxVolume === 'number') {
          this.audioSfxVolume = prefs.audio.sfxVolume;
        }
        if (!this.audioEnabled) {
          this.currentAmbientSound?.stop();
          this.currentAmbientSound = undefined;
        } else if (!wasEnabled || !this.currentAmbientSound) {
          this.switchAmbientAudio(MANSION_MAPS[this.activeMapId]);
        } else if ('setVolume' in this.currentAmbientSound) {
          (this.currentAmbientSound as Sound.WebAudioSound).setVolume(
            0.22 * this.audioMasterVolume * this.audioAmbientVolume
          );
        }
        this.emitWorldState();
      }
      if (prefs.controls && this.input.keyboard) {
        this.applyControlBindings(prefs.controls);
      }
    });
  }

  private resolvePhaserKeyCode(physicalCode?: string): number | null {
    if (!physicalCode) return null;
    if (physicalCode.startsWith('Key') && physicalCode.length === 4) {
      const ch = physicalCode.slice(3).toUpperCase();
      return (Phaser.Input.Keyboard.KeyCodes as Record<string, number>)[ch] ?? null;
    }
    if (physicalCode === 'Space') return Phaser.Input.Keyboard.KeyCodes.SPACE;
    if (physicalCode === 'ArrowUp') return Phaser.Input.Keyboard.KeyCodes.UP;
    if (physicalCode === 'ArrowDown') return Phaser.Input.Keyboard.KeyCodes.DOWN;
    if (physicalCode === 'ArrowLeft') return Phaser.Input.Keyboard.KeyCodes.LEFT;
    if (physicalCode === 'ArrowRight') return Phaser.Input.Keyboard.KeyCodes.RIGHT;
    return null;
  }

  private applyControlBindings(controls: Record<string, { physicalCode?: string }>): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    const rebind = (current: Input.Keyboard.Key, codeStr?: string): Input.Keyboard.Key => {
      const resolved = this.resolvePhaserKeyCode(codeStr);
      return resolved !== null ? kb.addKey(resolved) : current;
    };
    this.wasd.up = rebind(this.wasd.up, controls.move_up?.physicalCode);
    this.wasd.down = rebind(this.wasd.down, controls.move_down?.physicalCode);
    this.wasd.left = rebind(this.wasd.left, controls.move_left?.physicalCode);
    this.wasd.right = rebind(this.wasd.right, controls.move_right?.physicalCode);
    this.keyE = rebind(this.keyE, controls.interact?.physicalCode);
    this.keyY = rebind(this.keyY, controls.toggle_camera?.physicalCode);
  }

  private isTextInputFocused(): boolean {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      (el as HTMLElement).isContentEditable
    );
  }

  override update(time: number, delta: number): void {
    const inputBlocked = this.vnOpen || this.isTextInputFocused();

    if (!inputBlocked) {
      if (Phaser.Input.Keyboard.JustDown(this.keyY)) {
        this.toggleCameraMode();
      }
      if (
        Phaser.Input.Keyboard.JustDown(this.keyE) ||
        Phaser.Input.Keyboard.JustDown(this.keySpace)
      ) {
        this.triggerProximityInteraction();
      }
      this.updateMasterMovement(time, delta);
      this.updateFreeCamera(delta);
    }

    this.updateProximityPrompt();
    this.updateAICharacters(delta);
    this.updateAmbientEffects(time, delta);
  }

  private updateMasterMovement(time: number, delta: number): void {
    if (!this.masterContainer) return;

    let mx = 0;
    let my = 0;
    if (this.wasd.left.isDown || this.cursors.left.isDown) mx -= 1;
    if (this.wasd.right.isDown || this.cursors.right.isDown) mx += 1;
    if (this.wasd.up.isDown || this.cursors.up.isDown) my -= 1;
    if (this.wasd.down.isDown || this.cursors.down.isDown) my += 1;

    if (mx === 0 && my === 0) {
      this.playMasterAnimation(false);
      if (this.masterDirty && time - this.lastMasterPersistAt > 600) {
        this.persistMasterPosition(false);
      }
      return;
    }

    const len = Math.hypot(mx, my);
    const speed = (delta / 1000) * 185;
    const vx = (mx / len) * speed;
    const vy = (my / len) * speed;

    if (Math.abs(mx) >= Math.abs(my)) {
      this.masterState.facing = mx < 0 ? 'left' : 'right';
    } else {
      this.masterState.facing = my < 0 ? 'up' : 'down';
    }

    const curX = this.masterContainer.x;
    const curY = this.masterContainer.y;

    // Axis-separated collision checks for smooth wall sliding
    const nextX = Phaser.Math.Clamp(curX + vx, 24, WORLD_WIDTH - 24);
    if (this.canMasterStandAt(nextX, curY)) {
      this.masterContainer.x = nextX;
    }

    const nextY = Phaser.Math.Clamp(curY + vy, 24, WORLD_HEIGHT - 24);
    if (this.canMasterStandAt(this.masterContainer.x, nextY)) {
      this.masterContainer.y = nextY;
    }

    this.masterState.x = Math.round(this.masterContainer.x);
    this.masterState.y = Math.round(this.masterContainer.y);
    this.masterContainer.setDepth(Math.round(this.masterContainer.y));
    this.masterDirty = true;

    this.playMasterAnimation(true);
    if (time - this.lastStepSoundAt > 320) {
      this.lastStepSoundAt = time;
      this.playSfx('sfx-step', 0.22);
    }
    if (time - this.lastMasterPersistAt > 900) {
      this.persistMasterPosition(false);
    }
  }

  private canMasterStandAt(x: number, y: number): boolean {
    const pad = 10;
    return (
      this.navGrid.isWorldPointWalkable({ x: x - pad, y }) &&
      this.navGrid.isWorldPointWalkable({ x: x + pad, y }) &&
      this.navGrid.isWorldPointWalkable({ x, y: y - 4 }) &&
      this.navGrid.isWorldPointWalkable({ x, y: y + 6 })
    );
  }

  private updateFreeCamera(delta: number): void {
    if (this.cameraMode !== 'free') return;
    const speed = (0.55 * delta) / this.cameras.main.zoom;
    if (this.freeCamKeys.left.isDown) this.cameras.main.scrollX -= speed;
    if (this.freeCamKeys.right.isDown) this.cameras.main.scrollX += speed;
    if (this.freeCamKeys.up.isDown) this.cameras.main.scrollY -= speed;
    if (this.freeCamKeys.down.isDown) this.cameras.main.scrollY += speed;
  }

  private toggleCameraMode(): void {
    this.cameraMode = this.cameraMode === 'follow' ? 'free' : 'follow';
    this.applyCameraMode(false);
    void window.aiMansion.config.set('mansion.cameraMode', this.cameraMode);
    this.emitWorldState();
    window.showNotification(
      this.cameraMode === 'follow'
        ? 'Câmera vinculada ao Master [Y]'
        : 'Câmera livre ativada [Y] — arraste com botão direito ou use IJKL',
      'info'
    );
  }

  private applyCameraMode(snapToPlayer: boolean): void {
    const cam = this.cameras.main;
    if (this.cameraMode === 'follow' && this.masterContainer) {
      if (snapToPlayer) {
        cam.centerOn(this.masterContainer.x, this.masterContainer.y);
      }
      cam.startFollow(this.masterContainer, true, 0.1, 0.1);
    } else {
      cam.stopFollow();
      if (snapToPlayer && this.masterContainer) {
        cam.centerOn(this.masterContainer.x, this.masterContainer.y);
      }
    }
  }

  private getNearestInteractable():
    | { kind: 'portal'; portal: MapPortalDef; label: string }
    | { kind: 'character'; node: CharacterNode; label: string }
    | { kind: 'object'; obj: InteractiveObjectSpec; label: string }
    | null {
    if (!this.masterContainer) return null;
    const mx = this.masterContainer.x;
    const my = this.masterContainer.y;
    const mapDef = MANSION_MAPS[this.activeMapId];

    for (const portal of mapDef.portals) {
      if (Math.hypot(portal.x - mx, portal.y - my) <= 68) {
        return { kind: 'portal', portal, label: `[E] ${portal.label}` };
      }
    }

    for (const node of this.characterNodes.values()) {
      if (Math.hypot(node.container.x - mx, node.container.y - my) <= 78) {
        return { kind: 'character', node, label: `[E] Conversar c/ ${node.name}` };
      }
    }

    for (const obj of this.objectRegistry.list()) {
      if (Math.hypot(obj.interactionPoint.x - mx, obj.interactionPoint.y - my) <= 62) {
        return { kind: 'object', obj, label: `[E] ${obj.label}` };
      }
    }

    return null;
  }

  private updateProximityPrompt(): void {
    if (!this.masterPromptText) return;
    const target = this.getNearestInteractable();
    const nextLabel = target?.label ?? null;
    if (nextLabel) {
      this.masterPromptText.setText(nextLabel).setVisible(true);
    } else {
      this.masterPromptText.setVisible(false);
    }
    if (nextLabel !== this.lastProximityLabel) {
      this.lastProximityLabel = nextLabel;
      window.dispatchEvent(
        new CustomEvent('world:proximityUpdate', { detail: { label: nextLabel } })
      );
    }
  }

  private triggerProximityInteraction(): void {
    const target = this.getNearestInteractable();
    if (!target) return;

    if (target.kind === 'portal') {
      this.transitionToMap(target.portal);
      return;
    }

    if (target.kind === 'character') {
      this.playSfx('sfx-click', 0.4);
      window.dispatchEvent(new CustomEvent('vn:open', { detail: { characterId: target.node.id } }));
      return;
    }

    this.playSfx('sfx-chime', 0.35);
    this.handleObjectClick(target.obj);
  }

  private transitionToMap(portal: MapPortalDef): void {
    this.playSfx('sfx-door', 0.45);
    this.loadMap(portal.targetMap, portal.targetSpawn, portal.targetFacing);
    this.persistMasterPosition(true);
    window.showNotification(`Você entrou em: ${MANSION_MAPS[portal.targetMap].name}`, 'info');
  }

  private persistMasterPosition(force: boolean): void {
    if (!force && !this.masterDirty) return;
    this.masterDirty = false;
    this.lastMasterPersistAt = this.time.now;
    void window.aiMansion.config.set('mansion.masterPosition', { ...this.masterState });
  }

  private updateAmbientEffects(time: number, delta: number): void {
    if (this.dayNightCycleEnabled) {
      // 1 real second = 0.08 game hours (~5 min full 24h cycle)
      this.timeOfDayHours = (this.timeOfDayHours + (delta / 1000) * 0.08) % 24;
      this.updateDayNightLighting();
    }

    for (const p of this.ambientParticles) {
      p.sprite.x += p.vx * (delta / 1000);
      p.sprite.y += (p.vy + Math.sin(time * 0.002 + p.phase) * 6) * (delta / 1000);
      if (p.sprite.x > WORLD_WIDTH - 40) p.sprite.x = 40;
      if (p.sprite.y > WORLD_HEIGHT - 40) p.sprite.y = 80;
      if (p.sprite.y < 60) p.sprite.y = WORLD_HEIGHT - 60;
    }
  }

  private updateDayNightLighting(): void {
    if (!this.ambientOverlay) return;
    const h = this.timeOfDayHours;
    const isExt = MANSION_MAPS[this.activeMapId].isExterior;

    let color = 0x0d1230;
    let alpha = 0;

    if (h >= 5 && h < 8) {
      const t = (h - 5) / 3;
      color = 0xff9e6d;
      alpha = (1 - t) * (isExt ? 0.25 : 0.12);
    } else if (h >= 8 && h < 17) {
      alpha = isExt ? 0 : 0.06;
    } else if (h >= 17 && h < 20) {
      const t = (h - 17) / 3;
      color = t < 0.5 ? 0xff7b54 : 0x261d4d;
      alpha = t * (isExt ? 0.42 : 0.24);
    } else {
      color = 0x0b102c;
      alpha = isExt ? 0.48 : 0.28;
    }

    this.ambientOverlay.setFillStyle(color, alpha);

    const nightFactor = alpha > 0.15 ? Math.min(1, alpha * 2) : 0.15;
    for (const g of this.glowSprites) {
      const targetAlpha = g.nightOnly
        ? g.baseAlpha * nightFactor
        : g.baseAlpha * (0.35 + nightFactor * 0.65);
      g.sprite.setAlpha(targetAlpha);
    }
  }

  private switchAmbientAudio(mapDef: MansionMapDef): void {
    this.currentAmbientSound?.stop();
    this.currentAmbientSound = undefined;
    if (!this.audioEnabled || !this.cache.audio.exists(mapDef.ambientAudioKey)) {
      return;
    }
    try {
      this.currentAmbientSound = this.sound.add(mapDef.ambientAudioKey, {
        loop: true,
        volume: 0.22 * this.audioMasterVolume * this.audioAmbientVolume,
      });
      this.currentAmbientSound.play();
    } catch {
      // Autoplay or audio device blocked
    }
  }

  private playSfx(key: string, volume = 0.35): void {
    if (!this.audioEnabled || !this.cache.audio.exists(key)) return;
    try {
      this.sound.play(key, { volume: volume * this.audioMasterVolume * this.audioSfxVolume });
    } catch {
      // Ignore audio errors
    }
  }

  private emitWorldState(): void {
    window.dispatchEvent(
      new CustomEvent('world:stateUpdate', {
        detail: {
          mapId: this.activeMapId,
          mapName: MANSION_MAPS[this.activeMapId].name,
          cameraMode: this.cameraMode,
          timeOfDayHours: this.timeOfDayHours,
          dayNightCycleEnabled: this.dayNightCycleEnabled,
          audioEnabled: this.audioEnabled,
        },
      })
    );
  }

  // ============================================================================
  // AI Characters (Bloco E + Bloco G) — strictly separated from Master Player
  // ============================================================================

  private updateAICharacters(delta: number): void {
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

  private spawnDefaultAICharacters(): void {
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
        this.latestAgentStatuses.get(char.agentId) ?? 'offline',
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
    const useOfficialHermes = char.id === 'hermes' && this.textures.exists('sheet-hermes');
    const texKey = useOfficialHermes
      ? 'sheet-hermes'
      : ensurePhaserCharacterVisuals(this, identity);
    const animPrefix = useOfficialHermes ? 'hermes-official' : identity.visualId;

    const spawn = spawnOverride ?? LOCATION_ALIASES[char.workstation] ?? { x: 800, y: 510 };
    const behavior = mapAgentStatusToBehavior(initialStatus);

    const container = this.add.container(spawn.x, spawn.y);
    const sprite = this.add.sprite(0, -10, texKey, 0);
    const animRow = mapBehavioralStateToAnimation(behavior, identity.animationConfig);
    if (this.anims.exists(`${animPrefix}:${animRow}`)) {
      sprite.play(`${animPrefix}:${animRow}`);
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
    this.mapLayerGroup?.add(container);

    container.on('pointerdown', () => {
      this.playSfx('sfx-click', 0.35);
      window.dispatchEvent(new CustomEvent('vn:open', { detail: { characterId: char.id } }));
    });

    this.characterNodes.set(char.id, {
      id: char.id,
      agentId: char.agentId,
      name: char.name,
      identity: {
        ...identity,
        visualId: animPrefix,
      },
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
    if (this.activeMapId !== 'ground_floor') return;

    for (const node of this.characterNodes.values()) {
      if (node.agentId !== agentId && node.id !== agentId) {
        continue;
      }
      node.status = status;
      node.isSimulatedBehavior = false;
      node.speechBadge.setVisible(false);
      node.statusDot.setFillStyle(STATUS_HEX[status] ?? 0x6e6e8c);
      node.statusLabel.setText(status === 'disconnected' ? 'desconectado' : status);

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
        this.objectRegistry.releaseCharacter(node.id);
        this.updateNodeBehavior(node, targetBehavior, false);
      }
    }
    this.refreshObjectBadges();
  }

  private tickAmbientRoutines(): void {
    if (this.activeMapId !== 'ground_floor') return;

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
