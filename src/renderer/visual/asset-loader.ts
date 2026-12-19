/**
 * Asset Loader & Validator — AI MANSION (Visual MVP: VMVP-009 / VMVP-010)
 * Loads replaceable spritesheets, tilesets, props, FX and audio from public/assets/
 * and validates spritesheet dimensions against docs/Arte/AI-MANSION-ART-ASSET-SPECIFICATION.md.
 */

import type { Scene } from 'phaser';
import {
  WORLD_ANIMATION_ROWS,
  WORLD_FRAMES_PER_ROW,
  WORLD_FRAME_HEIGHT,
  WORLD_FRAME_WIDTH,
} from './character-visuals';

export const DIRECTIONAL_ANIMATION_ROWS = [
  'idle_down',
  'idle_up',
  'idle_side',
  'walk_down',
  'walk_up',
  'walk_side',
] as const;

export type DirectionalAnimationKey = (typeof DIRECTIONAL_ANIMATION_ROWS)[number];

export const ALL_SPRITESHEET_ROWS = [
  ...WORLD_ANIMATION_ROWS,
  ...DIRECTIONAL_ANIMATION_ROWS,
] as const;

export interface SpritesheetValidationResult {
  valid: boolean;
  reason?: string;
  rows: number;
  columns: number;
}

export function validateSpritesheetDimensions(
  width: number,
  height: number
): SpritesheetValidationResult {
  if (width <= 0 || height <= 0) {
    return { valid: false, reason: 'Dimensões inválidas (<= 0)', rows: 0, columns: 0 };
  }
  if (width % WORLD_FRAME_WIDTH !== 0 || height % WORLD_FRAME_HEIGHT !== 0) {
    return {
      valid: false,
      reason: `Dimensões ${width}x${height} não são múltiplas de ${WORLD_FRAME_WIDTH}x${WORLD_FRAME_HEIGHT}`,
      rows: Math.floor(height / WORLD_FRAME_HEIGHT),
      columns: Math.floor(width / WORLD_FRAME_WIDTH),
    };
  }
  const columns = width / WORLD_FRAME_WIDTH;
  const rows = height / WORLD_FRAME_HEIGHT;
  if (columns < WORLD_FRAMES_PER_ROW) {
    return {
      valid: false,
      reason: `Esperado ao menos ${WORLD_FRAMES_PER_ROW} colunas, encontrado ${columns}`,
      rows,
      columns,
    };
  }
  if (rows < WORLD_ANIMATION_ROWS.length) {
    return {
      valid: false,
      reason: `Esperado ao menos ${WORLD_ANIMATION_ROWS.length} linhas de animação, encontrado ${rows}`,
      rows,
      columns,
    };
  }
  return { valid: true, rows, columns };
}

export const ASSET_SPRITESHEETS: Record<string, string> = {
  'sheet-master': './assets/characters/spritesheets/master.png',
  'sheet-hermes': './assets/characters/spritesheets/hermes.png',
};

export const ASSET_IMAGES: Record<string, string> = {
  'tileset-garden': './assets/environment/tilesets/garden.png',
  'tileset-interior': './assets/environment/tilesets/mansion-interior.png',
  'prop-tree-oak': './assets/environment/decoration/tree-oak.png',
  'prop-tree-blossom': './assets/environment/decoration/tree-blossom.png',
  'prop-bush': './assets/environment/decoration/bush.png',
  'prop-bush-roses': './assets/environment/decoration/bush-roses.png',
  'prop-bush-yellow': './assets/environment/decoration/bush-yellow.png',
  'prop-fountain': './assets/environment/decoration/fountain.png',
  'prop-bench': './assets/environment/decoration/bench.png',
  'prop-lamp-post': './assets/environment/decoration/lamp-post.png',
  'prop-statue': './assets/environment/decoration/statue.png',
  'prop-pot-plant': './assets/environment/decoration/pot-plant.png',
  'prop-desk-computer': './assets/environment/furniture/desk-computer.png',
  'prop-desk-computer-lab': './assets/environment/furniture/desk-computer-lab.png',
  'prop-table': './assets/environment/furniture/table.png',
  'prop-cafe-table': './assets/environment/furniture/cafe-table.png',
  'prop-bookshelf': './assets/environment/furniture/bookshelf.png',
  'prop-sofa': './assets/environment/furniture/sofa.png',
  'prop-bed': './assets/environment/furniture/bed.png',
  'prop-coffee-machine': './assets/environment/furniture/coffee-machine.png',
  'prop-emblem': './assets/environment/furniture/emblem.png',
  'prop-lab-cabinet': './assets/environment/furniture/lab-cabinet.png',
  'prop-piano': './assets/environment/furniture/piano.png',
  'prop-rug': './assets/environment/furniture/rug.png',
  'prop-chandelier': './assets/environment/furniture/chandelier.png',
  'fx-light-glow': './assets/environment/animations/light-glow.png',
};

export const ASSET_AUDIO: Record<string, string> = {
  'sfx-step': './assets/audio/sfx/step.wav',
  'sfx-click': './assets/audio/sfx/click.wav',
  'sfx-door': './assets/audio/sfx/door.wav',
  'sfx-chime': './assets/audio/sfx/chime.wav',
  'ambient-garden': './assets/audio/ambient/garden.wav',
  'ambient-interior': './assets/audio/ambient/interior_quiet.wav',
};

export function preloadMansionAssets(scene: Scene): void {
  for (const [key, url] of Object.entries(ASSET_SPRITESHEETS)) {
    scene.load.spritesheet(key, url, {
      frameWidth: WORLD_FRAME_WIDTH,
      frameHeight: WORLD_FRAME_HEIGHT,
    });
  }

  scene.load.spritesheet('fx-particles', './assets/environment/animations/particles.png', {
    frameWidth: 8,
    frameHeight: 8,
  });

  for (const [key, url] of Object.entries(ASSET_IMAGES)) {
    scene.load.image(key, url);
  }

  for (const [key, url] of Object.entries(ASSET_AUDIO)) {
    scene.load.audio(key, url);
  }
}

export function registerLoadedSpritesheetAnimations(
  scene: Scene,
  texKey: string,
  animPrefix: string
): boolean {
  if (!scene.textures.exists(texKey)) {
    return false;
  }

  const tex = scene.textures.get(texKey);
  const src = tex.getSourceImage() as { width?: number; height?: number } | null;
  if (!src?.width || !src.height) {
    return false;
  }

  const validation = validateSpritesheetDimensions(src.width, src.height);
  if (!validation.valid) {
    console.warn(`[AssetLoader] Spritesheet "${texKey}" inválido: ${validation.reason}`);
    return false;
  }

  ALL_SPRITESHEET_ROWS.forEach((rowKey, rowIndex) => {
    if (rowIndex >= validation.rows) return;
    const animKey = `${animPrefix}:${rowKey}`;
    if (scene.anims.exists(animKey)) return;

    const startFrame = rowIndex * validation.columns;
    const endFrame = startFrame + WORLD_FRAMES_PER_ROW - 1;
    const isFast =
      rowKey === 'walk' ||
      rowKey === 'run' ||
      rowKey === 'work' ||
      rowKey === 'walk_down' ||
      rowKey === 'walk_up' ||
      rowKey === 'walk_side';
    scene.anims.create({
      key: animKey,
      frames: scene.anims.generateFrameNumbers(texKey, { start: startFrame, end: endFrame }),
      frameRate: isFast ? 9 : 4,
      repeat: -1,
    });
  });

  return true;
}
