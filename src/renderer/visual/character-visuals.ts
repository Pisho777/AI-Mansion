/**
 * Character Visual Identity & Procedural Chibi Spritesheet Generator — AI MANSION (Bloco E: E-002 / E-003)
 * Aligns Camada A (2.5-head Chibi Pixel Art in Phaser) and Camada B (6.5-head Semi-Realistic Anime in VN)
 * around a single persistent CharacterAppearance identity per character.
 */

import type { Scene } from 'phaser';
import type {
  AnimationConfig,
  BehavioralState,
  Character,
  CharacterAccessoryId,
  CharacterOutfitId,
  CharacterVisualPalette,
  VNExpression,
  VNPose,
} from '@shared/types';

export interface ResolvedCharacterIdentity {
  visualId: string;
  palette: CharacterVisualPalette;
  outfit: CharacterOutfitId;
  accessories: CharacterAccessoryId[];
  defaultPose: VNPose;
  defaultExpression: VNExpression;
  animationConfig: AnimationConfig;
}

export const WORLD_FRAME_WIDTH = 48;
export const WORLD_FRAME_HEIGHT = 64;
export const WORLD_FRAMES_PER_ROW = 4;

export const WORLD_ANIMATION_ROWS = [
  'idle',
  'walk',
  'run',
  'sit',
  'work',
  'talk',
  'read',
  'rest',
  'sleep',
  'drink',
  'interact',
] as const;

export type WorldAnimationKey = (typeof WORLD_ANIMATION_ROWS)[number];

export const PALETTE_PRESETS: Record<string, CharacterVisualPalette> = {
  hermes: {
    primary: '#FF6B9D',
    secondary: '#7C5CFF',
    accent: '#FFD93D',
    hair: '#E8C5D8',
    skin: '#FFE3D3',
    eyes: '#7C5CFF',
    outfit: '#20223A',
  },
  codex: {
    primary: '#4ECDC4',
    secondary: '#2B7A78',
    accent: '#A78BFF',
    hair: '#3A4F7A',
    skin: '#FFE4D6',
    eyes: '#00BCD4',
    outfit: '#1B2D3E',
  },
  local: {
    primary: '#6BCB77',
    secondary: '#2E7D32',
    accent: '#FFB86B',
    hair: '#6B4E3D',
    skin: '#F9D8C4',
    eyes: '#4CAF50',
    outfit: '#26382E',
  },
  aria: {
    primary: '#A78BFF',
    secondary: '#7C5CFF',
    accent: '#00BCD4',
    hair: '#5E68A8',
    skin: '#FFE5D9',
    eyes: '#7C5CFF',
    outfit: '#242446',
  },
  sunset: {
    primary: '#FFB86B',
    secondary: '#E89542',
    accent: '#FF6B9D',
    hair: '#8D4B38',
    skin: '#FFE0C8',
    eyes: '#E65100',
    outfit: '#3D2723',
  },
};

const DEFAULT_ANIMATION_CONFIG: AnimationConfig = {
  idle: 'idle',
  walk: 'walk',
  run: 'run',
  sit: 'sit',
  work: 'work',
  talk: 'talk',
  read: 'read',
  rest: 'rest',
  sleep: 'sleep',
  drink: 'drink',
  interact: 'interact',
};

function selectPresetForCharacter(
  char: Pick<Character, 'id'> & Partial<Pick<Character, 'agentId'>>
): CharacterVisualPalette {
  if (char.id === 'hermes' || char.agentId === 'hermes') return PALETTE_PRESETS.hermes!;
  if (char.agentId === 'codex') return PALETTE_PRESETS.codex!;
  if (char.agentId === 'ollama' || char.agentId === 'lmstudio') return PALETTE_PRESETS.local!;
  if (char.id === 'mock' || char.agentId === 'mock') return PALETTE_PRESETS.aria!;

  const keys = Object.keys(PALETTE_PRESETS);
  let hash = 0;
  for (let i = 0; i < char.id.length; i++) {
    hash = (hash * 31 + char.id.charCodeAt(i)) >>> 0;
  }
  const key = keys[hash % keys.length]!;
  return PALETTE_PRESETS[key]!;
}

function defaultOutfitForCharacter(
  char: Pick<Character, 'id'> & Partial<Pick<Character, 'agentId'>>
): CharacterOutfitId {
  if (char.id === 'hermes' || char.agentId === 'hermes') return 'maid_classic';
  if (char.agentId === 'codex' || char.agentId === 'mock') return 'tech_lab';
  if (char.agentId === 'ollama' || char.agentId === 'lmstudio') return 'scholar_robe';
  return 'casual_lounge';
}

function defaultAccessoriesForCharacter(
  char: Pick<Character, 'id'> & Partial<Pick<Character, 'agentId'>>
): CharacterAccessoryId[] {
  if (char.id === 'hermes' || char.agentId === 'hermes') return ['headband'];
  if (char.agentId === 'codex') return ['headphones'];
  if (char.id === 'mock' || char.agentId === 'mock') return ['glasses'];
  return ['ribbon'];
}

export function resolveCharacterIdentity(
  char: Pick<Character, 'id'> &
    Partial<Pick<Character, 'agentId' | 'appearance' | 'animationConfig'>>
): ResolvedCharacterIdentity {
  const preset = selectPresetForCharacter(char);
  const app = char.appearance;
  const palette: CharacterVisualPalette = {
    primary: app?.palette?.primary ?? preset.primary,
    secondary: app?.palette?.secondary ?? preset.secondary,
    accent: app?.palette?.accent ?? preset.accent,
    hair: app?.palette?.hair ?? preset.hair,
    skin: app?.palette?.skin ?? preset.skin,
    eyes: app?.palette?.eyes ?? preset.eyes,
    outfit: app?.palette?.outfit ?? preset.outfit,
  };

  const outfit = app?.outfit ?? defaultOutfitForCharacter(char);
  const accessories =
    app?.accessories && app.accessories.length > 0
      ? app.accessories
      : defaultAccessoriesForCharacter(char);

  const signature = [
    char.id,
    palette.primary,
    palette.hair,
    palette.outfit,
    outfit,
    accessories.join('_'),
  ].join('|');

  let sigHash = 0;
  for (let i = 0; i < signature.length; i++) {
    sigHash = (sigHash * 33 + signature.charCodeAt(i)) >>> 0;
  }

  return {
    visualId: app?.visualId
      ? `${app.visualId}_${sigHash.toString(16)}`
      : `vis_${char.id}_${sigHash.toString(16)}`,
    palette,
    outfit,
    accessories,
    defaultPose: app?.defaultPose ?? 'neutral',
    defaultExpression: app?.defaultExpression ?? 'idle',
    animationConfig: {
      ...DEFAULT_ANIMATION_CONFIG,
      ...char.animationConfig,
    },
  };
}

const BEHAVIOR_TO_ANIMATION: Record<BehavioralState, WorldAnimationKey> = {
  walking: 'walk',
  seated: 'sit',
  working_at_computer: 'work',
  conversing: 'talk',
  reading: 'read',
  resting: 'rest',
  sleeping: 'sleep',
  drinking_coffee: 'drink',
  interacting_with_object: 'interact',
  idle: 'idle',
};

export function mapBehavioralStateToAnimation(
  behavior: BehavioralState,
  animConfig?: AnimationConfig
): WorldAnimationKey {
  const defaultKey = BEHAVIOR_TO_ANIMATION[behavior];
  const configured = animConfig?.[defaultKey];
  return configured && WORLD_ANIMATION_ROWS.includes(configured as WorldAnimationKey)
    ? (configured as WorldAnimationKey)
    : defaultKey;
}

export function mapBehavioralStateToVNExpression(behavior: BehavioralState): VNExpression {
  switch (behavior) {
    case 'working_at_computer':
      return 'concentration';
    case 'reading':
      return 'thinking';
    case 'conversing':
    case 'drinking_coffee':
      return 'happiness';
    case 'sleeping':
      return 'sleep';
    case 'interacting_with_object':
      return 'surprise';
    default:
      return 'idle';
  }
}

function drawChibiFrame(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  row: WorldAnimationKey,
  frameIdx: number,
  identity: ResolvedCharacterIdentity
): void {
  const { palette, outfit, accessories } = identity;
  const cx = ox + WORLD_FRAME_WIDTH / 2;

  // Compute subtle pixel-art animation offsets per state & frame (2.5 heads Chibi scale)
  const bob =
    row === 'idle'
      ? frameIdx % 2 === 0
        ? 0
        : 1
      : row === 'walk' || row === 'run'
        ? frameIdx % 2 === 0
          ? -2
          : 0
        : 0;
  const legSpread =
    row === 'walk' || row === 'run' ? (frameIdx === 0 ? -3 : frameIdx === 2 ? 3 : 0) : 0;
  const isSeated = row === 'sit' || row === 'work' || row === 'read' || row === 'rest';
  const bodyDrop = isSeated ? 5 : 0;

  if (row === 'sleep') {
    // Horizontal sleeping chibi pose with Zzz pixels
    ctx.fillStyle = '#0D0D1A';
    ctx.fillRect(ox + 6, oy + 42, 36, 14);
    ctx.fillStyle = palette.outfit;
    ctx.fillRect(ox + 8, oy + 44, 22, 10);
    ctx.fillStyle = palette.skin;
    ctx.fillRect(ox + 28, oy + 40, 12, 12);
    ctx.fillStyle = palette.hair;
    ctx.fillRect(ox + 29, oy + 38, 12, 6);
    ctx.fillStyle = '#A78BFF';
    const zFloat = frameIdx * 3;
    ctx.fillRect(ox + 34, oy + 28 - zFloat, 5, 2);
    ctx.fillRect(ox + 37, oy + 26 - zFloat, 2, 4);
    ctx.fillRect(ox + 34, oy + 32 - zFloat, 5, 2);
    return;
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(cx - 10, oy + 57, 20, 4);

  // Legs / shoes (hidden/shortened when seated)
  if (!isSeated) {
    ctx.fillStyle = '#18182C';
    ctx.fillRect(cx - 6 + legSpread, oy + 49, 5, 9);
    ctx.fillRect(cx + 1 - legSpread, oy + 49, 5, 9);
  } else {
    ctx.fillStyle = '#18182C';
    ctx.fillRect(cx - 7, oy + 52, 6, 6);
    ctx.fillRect(cx + 1, oy + 52, 6, 6);
  }

  // Torso / Outfit with 1px dark outline (#0D0D1A)
  const torsoTop = oy + 30 + bob + bodyDrop;
  ctx.fillStyle = '#0D0D1A';
  ctx.fillRect(cx - 10, torsoTop - 1, 20, 21);
  ctx.fillStyle = palette.outfit;
  ctx.fillRect(cx - 9, torsoTop, 18, 19);

  if (outfit === 'maid_classic') {
    // Crisp white apron + primary collar ribbon
    ctx.fillStyle = '#F5F5FA';
    ctx.fillRect(cx - 6, torsoTop + 4, 12, 14);
    ctx.fillStyle = palette.primary;
    ctx.fillRect(cx - 3, torsoTop + 1, 6, 4);
  } else if (outfit === 'tech_lab') {
    // Lab coat lapels + glowing tech badge
    ctx.fillStyle = '#E8EEF5';
    ctx.fillRect(cx - 8, torsoTop + 1, 5, 17);
    ctx.fillRect(cx + 3, torsoTop + 1, 5, 17);
    ctx.fillStyle = palette.accent;
    ctx.fillRect(cx + 4, torsoTop + 5, 3, 3);
  } else if (outfit === 'scholar_robe') {
    // Layered trim + sash
    ctx.fillStyle = palette.primary;
    ctx.fillRect(cx - 9, torsoTop + 11, 18, 4);
    ctx.fillStyle = palette.accent;
    ctx.fillRect(cx - 2, torsoTop + 2, 4, 15);
  } else {
    // Casual scarf / sweater accent
    ctx.fillStyle = palette.primary;
    ctx.fillRect(cx - 8, torsoTop + 1, 16, 5);
  }

  // Arms (animated for work typing, drinking coffee, reading, talking, or walking)
  const armWave =
    row === 'work'
      ? frameIdx % 2 === 0
        ? -2
        : 1
      : row === 'talk' || row === 'interact'
        ? frameIdx % 2 === 0
          ? -4
          : 0
        : 0;

  ctx.fillStyle = palette.skin;
  ctx.fillRect(cx - 12, torsoTop + 3 + armWave, 3, 9);
  ctx.fillRect(cx + 9, torsoTop + 3 - armWave, 3, 9);

  // Prop badges in hand for explicit behaviors
  if (row === 'drink') {
    // Pixel coffee cup
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(cx + 9, torsoTop + 4, 6, 6);
    ctx.fillStyle = '#C97B42';
    ctx.fillRect(cx + 10, torsoTop + 4, 4, 2);
  } else if (row === 'read') {
    // Open pixel book
    ctx.fillStyle = '#D7CCC8';
    ctx.fillRect(cx - 7, torsoTop + 8, 14, 7);
    ctx.fillStyle = '#7C5CFF';
    ctx.fillRect(cx - 1, torsoTop + 8, 2, 7);
  } else if (row === 'talk') {
    // Small dialogue sparkle indicator
    ctx.fillStyle = frameIdx % 2 === 0 ? palette.accent : '#FFFFFF';
    ctx.fillRect(cx + 12, oy + 8, 4, 4);
  } else if (row === 'work' && frameIdx % 2 === 1) {
    ctx.fillStyle = '#60A5FA';
    ctx.fillRect(cx + 11, torsoTop - 1, 3, 3);
  }

  // Back Hair + Chibi Head (2.5 heads proportions -> ~22px head)
  const headTop = oy + 8 + bob + bodyDrop;
  ctx.fillStyle = '#0D0D1A';
  ctx.fillRect(cx - 11, headTop - 1, 22, 22);
  ctx.fillStyle = palette.hair;
  ctx.fillRect(cx - 10, headTop, 20, 20);

  // Face
  ctx.fillStyle = palette.skin;
  ctx.fillRect(cx - 8, headTop + 6, 16, 13);

  // Bangs
  ctx.fillStyle = palette.hair;
  ctx.fillRect(cx - 9, headTop + 1, 18, 7);
  ctx.fillRect(cx - 9, headTop + 7, 3, 5);
  ctx.fillRect(cx + 6, headTop + 7, 3, 5);

  // Expressive anime chibi eyes (blink on frame 3 of idle/rest)
  const isBlinking = (row === 'idle' || row === 'rest') && frameIdx === 3;
  if (isBlinking) {
    ctx.fillStyle = '#2A223A';
    ctx.fillRect(cx - 6, headTop + 12, 4, 1);
    ctx.fillRect(cx + 2, headTop + 12, 4, 1);
  } else {
    ctx.fillStyle = '#141428';
    ctx.fillRect(cx - 6, headTop + 10, 4, 4);
    ctx.fillRect(cx + 2, headTop + 10, 4, 4);
    ctx.fillStyle = palette.eyes;
    ctx.fillRect(cx - 5, headTop + 11, 2, 3);
    ctx.fillRect(cx + 3, headTop + 11, 2, 3);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(cx - 6, headTop + 10, 1, 1);
    ctx.fillRect(cx + 2, headTop + 10, 1, 1);
  }

  // Blush / mouth for friendly behaviors
  if (row === 'talk' || row === 'drink') {
    ctx.fillStyle = '#FF8A9E';
    ctx.fillRect(cx - 7, headTop + 15, 2, 1);
    ctx.fillRect(cx + 5, headTop + 15, 2, 1);
  }

  // Accessories
  for (const acc of accessories) {
    if (acc === 'headband') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(cx - 9, headTop - 1, 18, 3);
      ctx.fillStyle = palette.primary;
      ctx.fillRect(cx - 2, headTop - 2, 4, 2);
    } else if (acc === 'glasses') {
      ctx.fillStyle = '#B8E8FF';
      ctx.fillRect(cx - 7, headTop + 9, 6, 5);
      ctx.fillRect(cx + 1, headTop + 9, 6, 5);
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(cx - 1, headTop + 11, 2, 1);
    } else if (acc === 'headphones') {
      ctx.fillStyle = palette.primary;
      ctx.fillRect(cx - 12, headTop + 5, 3, 8);
      ctx.fillRect(cx + 9, headTop + 5, 3, 8);
      ctx.fillRect(cx - 10, headTop - 2, 20, 2);
    } else if (acc === 'ribbon') {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(cx + 5, headTop - 2, 6, 4);
    }
  }
}

/** Generate or reuse Phaser CanvasTexture spritesheet + modular animations for a character */
export function ensurePhaserCharacterVisuals(
  scene: Scene,
  identity: ResolvedCharacterIdentity
): string {
  const texKey = `char-sheet-${identity.visualId}`;
  if (scene.textures.exists(texKey)) {
    return texKey;
  }

  const sheetWidth = WORLD_FRAME_WIDTH * WORLD_FRAMES_PER_ROW;
  const sheetHeight = WORLD_FRAME_HEIGHT * WORLD_ANIMATION_ROWS.length;
  const canvasTex = scene.textures.createCanvas(texKey, sheetWidth, sheetHeight);
  if (!canvasTex) {
    return texKey;
  }

  const ctx = canvasTex.getContext();
  ctx.clearRect(0, 0, sheetWidth, sheetHeight);

  WORLD_ANIMATION_ROWS.forEach((rowKey, rowIndex) => {
    for (let col = 0; col < WORLD_FRAMES_PER_ROW; col++) {
      const ox = col * WORLD_FRAME_WIDTH;
      const oy = rowIndex * WORLD_FRAME_HEIGHT;
      drawChibiFrame(ctx, ox, oy, rowKey, col, identity);
      const frameIndex = rowIndex * WORLD_FRAMES_PER_ROW + col;
      canvasTex.add(frameIndex, 0, ox, oy, WORLD_FRAME_WIDTH, WORLD_FRAME_HEIGHT);
    }
  });
  canvasTex.refresh();

  WORLD_ANIMATION_ROWS.forEach((rowKey, rowIndex) => {
    const animKey = `${identity.visualId}:${rowKey}`;
    if (scene.anims.exists(animKey)) return;

    const startFrame = rowIndex * WORLD_FRAMES_PER_ROW;
    const endFrame = startFrame + WORLD_FRAMES_PER_ROW - 1;
    const frameRate = rowKey === 'walk' || rowKey === 'run' || rowKey === 'work' ? 7 : 3;

    scene.anims.create({
      key: animKey,
      frames: scene.anims.generateFrameNumbers(texKey, { start: startFrame, end: endFrame }),
      frameRate,
      repeat: -1,
    });
  });

  return texKey;
}
