/**
 * Extensible Multi-Map / Multi-Floor World Definitions — AI MANSION (Visual MVP: VMVP-005 / VMVP-006)
 * Defines the Garden (exterior) and Ground Floor (interior) maps using a unified 40x40 tile schema
 * so additional floors or wings can be added declaratively without rewriting the scene engine.
 */

import {
  INITIAL_OBJECTS,
  MANSION_ROOMS,
  NAV_CELL_SIZE,
  NAV_COLS,
  NAV_ROWS,
  type GridPoint,
  type InteractiveObjectSpec,
  type MansionRoomDef,
} from './mansion-world-sim';

export type MapId = 'garden' | 'ground_floor';

export interface MapPortalDef {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  targetMap: MapId;
  targetSpawn: GridPoint;
  targetFacing: 'down' | 'up' | 'left' | 'right';
}

export interface MapPropPlacement {
  textureKey: string;
  x: number;
  y: number;
  originX?: number;
  originY?: number;
  depthOffset?: number;
  collides?: boolean;
  colliderWidth?: number;
  colliderHeight?: number;
}

export interface MapLightDef {
  x: number;
  y: number;
  radius: number;
  color: number;
  intensity: number;
  nightOnly?: boolean;
}

export interface MansionMapDef {
  id: MapId;
  name: string;
  subtitle: string;
  cols: number;
  rows: number;
  tileSize: number;
  tilesetKey: string;
  tilesetColumns: number;
  backgroundColor: number;
  ambientAudioKey: string;
  defaultSpawn: GridPoint;
  defaultFacing: 'down' | 'up' | 'left' | 'right';
  rooms: MansionRoomDef[];
  floorGrid: number[][];
  overlayGrid?: number[][];
  walkableMask?: boolean[][];
  objects: Omit<InteractiveObjectSpec, 'occupants'>[];
  props: MapPropPlacement[];
  portals: MapPortalDef[];
  lights: MapLightDef[];
  isExterior: boolean;
}

function makeGrid(rows: number, cols: number, fill: number): number[][] {
  return Array.from({ length: rows }, () => Array<number>(cols).fill(fill));
}

function fillRect(
  grid: number[][],
  c0: number,
  r0: number,
  w: number,
  h: number,
  val: number | ((c: number, r: number) => number)
): void {
  for (let r = r0; r < r0 + h; r++) {
    for (let c = c0; c < c0 + w; c++) {
      if (r >= 0 && r < grid.length && c >= 0 && c < (grid[0]?.length ?? 0)) {
        grid[r]![c] = typeof val === 'function' ? val(c, r) : val;
      }
    }
  }
}

function buildGardenMap(): MansionMapDef {
  const cols = NAV_COLS; // 40
  const rows = NAV_ROWS; // 25
  const floorGrid = makeGrid(rows, cols, 0);
  const walkableMask = Array.from({ length: rows }, () => Array<boolean>(cols).fill(true));

  // Textured grass variation across the lawn
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const h = (c * 7 + r * 13) % 11;
      floorGrid[r]![c] = h === 0 ? 3 : h % 3;
    }
  }

  // Perimeter hedges (blocked)
  for (let c = 0; c < cols; c++) {
    floorGrid[rows - 1]![c] = 12;
    walkableMask[rows - 1]![c] = false;
  }
  for (let r = 6; r < rows; r++) {
    floorGrid[r]![0] = 12;
    floorGrid[r]![cols - 1] = 12;
    walkableMask[r]![0] = false;
    walkableMask[r]![cols - 1] = false;
  }
  // South gate opening in hedge
  fillRect(floorGrid, 18, rows - 1, 4, 1, 4);
  for (let c = 18; c < 22; c++) walkableMask[rows - 1]![c] = true;

  // Mansion Grand Facade across north edge (rows 0..5)
  fillRect(floorGrid, 0, 0, cols, 6, 0);
  // Roof (rows 0..2, cols 5..34)
  fillRect(floorGrid, 5, 0, 30, 2, 20);
  fillRect(floorGrid, 5, 2, 30, 1, 21);
  // Facade stone wall (rows 3..4) & plinth (row 5)
  fillRect(floorGrid, 6, 3, 28, 2, 16);
  fillRect(floorGrid, 6, 5, 28, 1, 22);
  // Windows along facade
  for (const wc of [8, 11, 14, 25, 28, 31]) {
    floorGrid[4]![wc] = 17;
  }
  // Grand double doors at cols 19..20, row 5 + stone steps at row 6
  floorGrid[5]![19] = 18;
  floorGrid[5]![20] = 19;
  floorGrid[4]![18] = 23;
  floorGrid[4]![21] = 23;
  floorGrid[5]![18] = 23;
  floorGrid[5]![21] = 23;
  fillRect(floorGrid, 18, 6, 4, 1, 14);

  // Block facade footprint (rows 0..5)
  for (let r = 0; r <= 5; r++) {
    for (let c = 0; c < cols; c++) {
      walkableMask[r]![c] = false;
    }
  }
  // Allow stepping onto doorway steps (row 6, cols 18..21)
  for (let c = 18; c <= 21; c++) {
    walkableMask[6]![c] = true;
  }

  // Cobblestone avenue from south gate (row 24) -> central plaza (rows 11..16) -> mansion steps (row 6)
  fillRect(floorGrid, 18, 7, 4, 17, 4);
  // Central Plaza (cols 15..24, rows 11..17)
  fillRect(floorGrid, 15, 11, 10, 7, 5);
  // Side garden paths (west & east)
  fillRect(floorGrid, 5, 13, 10, 2, 4);
  fillRect(floorGrid, 25, 13, 10, 2, 4);

  // Symmetrical flowerbeds
  fillRect(floorGrid, 11, 9, 4, 2, 8); // red roses
  fillRect(floorGrid, 25, 9, 4, 2, 9); // violet blooms
  fillRect(floorGrid, 11, 17, 4, 2, 10); // gold marigolds
  fillRect(floorGrid, 25, 17, 4, 2, 11); // mixed

  // Reflective garden pond on west lawn
  fillRect(floorGrid, 4, 18, 5, 4, 7);
  for (let r = 18; r < 22; r++) {
    for (let c = 4; c < 9; c++) {
      walkableMask[r]![c] = false;
    }
  }

  const objects: Omit<InteractiveObjectSpec, 'occupants'>[] = [
    {
      id: 'garden_fountain_ext',
      label: 'Fonte da Mansão',
      kind: 'decor',
      roomId: 'garden_plaza',
      x: 800,
      y: 575,
      width: 112,
      height: 76,
      color: 0x3c7fb0,
      interactionPoint: { x: 800, y: 640 },
      capacity: 4,
      allowedBehaviors: ['idle', 'conversing', 'interacting_with_object'],
    },
    {
      id: 'garden_bench_west',
      label: 'Banco Oeste do Jardim',
      kind: 'garden_bench',
      roomId: 'garden_lawn',
      x: 520,
      y: 560,
      width: 88,
      height: 36,
      color: 0x8a5a3b,
      interactionPoint: { x: 520, y: 600 },
      capacity: 2,
      allowedBehaviors: ['resting', 'seated', 'conversing'],
    },
    {
      id: 'garden_bench_east',
      label: 'Banco Leste do Jardim',
      kind: 'garden_bench',
      roomId: 'garden_lawn',
      x: 1080,
      y: 560,
      width: 88,
      height: 36,
      color: 0x8a5a3b,
      interactionPoint: { x: 1080, y: 600 },
      capacity: 2,
      allowedBehaviors: ['resting', 'seated', 'conversing'],
    },
  ];

  const props: MapPropPlacement[] = [
    { textureKey: 'prop-fountain', x: 800, y: 605, originY: 0.9, collides: false },
    { textureKey: 'prop-bench', x: 520, y: 575, originY: 0.85, collides: false },
    { textureKey: 'prop-bench', x: 1080, y: 575, originY: 0.85, collides: false },
    // Trees (framing the estate)
    {
      textureKey: 'prop-tree-oak',
      x: 140,
      y: 340,
      originY: 0.92,
      collides: true,
      colliderWidth: 44,
      colliderHeight: 36,
    },
    {
      textureKey: 'prop-tree-blossom',
      x: 260,
      y: 460,
      originY: 0.92,
      collides: true,
      colliderWidth: 44,
      colliderHeight: 36,
    },
    {
      textureKey: 'prop-tree-oak',
      x: 1460,
      y: 340,
      originY: 0.92,
      collides: true,
      colliderWidth: 44,
      colliderHeight: 36,
    },
    {
      textureKey: 'prop-tree-blossom',
      x: 1340,
      y: 460,
      originY: 0.92,
      collides: true,
      colliderWidth: 44,
      colliderHeight: 36,
    },
    {
      textureKey: 'prop-tree-blossom',
      x: 180,
      y: 860,
      originY: 0.92,
      collides: true,
      colliderWidth: 44,
      colliderHeight: 36,
    },
    {
      textureKey: 'prop-tree-oak',
      x: 1420,
      y: 860,
      originY: 0.92,
      collides: true,
      colliderWidth: 44,
      colliderHeight: 36,
    },
    // Bushes & Statues
    {
      textureKey: 'prop-bush-roses',
      x: 640,
      y: 310,
      originY: 0.85,
      collides: true,
      colliderWidth: 36,
      colliderHeight: 28,
    },
    {
      textureKey: 'prop-bush-roses',
      x: 960,
      y: 310,
      originY: 0.85,
      collides: true,
      colliderWidth: 36,
      colliderHeight: 28,
    },
    {
      textureKey: 'prop-bush-yellow',
      x: 410,
      y: 440,
      originY: 0.85,
      collides: true,
      colliderWidth: 36,
      colliderHeight: 28,
    },
    {
      textureKey: 'prop-bush',
      x: 1190,
      y: 440,
      originY: 0.85,
      collides: true,
      colliderWidth: 36,
      colliderHeight: 28,
    },
    {
      textureKey: 'prop-statue',
      x: 630,
      y: 740,
      originY: 0.92,
      collides: true,
      colliderWidth: 36,
      colliderHeight: 28,
    },
    {
      textureKey: 'prop-statue',
      x: 970,
      y: 740,
      originY: 0.92,
      collides: true,
      colliderWidth: 36,
      colliderHeight: 28,
    },
    // Lamp posts along the main walkway
    {
      textureKey: 'prop-lamp-post',
      x: 700,
      y: 360,
      originY: 0.94,
      collides: true,
      colliderWidth: 20,
      colliderHeight: 20,
    },
    {
      textureKey: 'prop-lamp-post',
      x: 900,
      y: 360,
      originY: 0.94,
      collides: true,
      colliderWidth: 20,
      colliderHeight: 20,
    },
    {
      textureKey: 'prop-lamp-post',
      x: 700,
      y: 780,
      originY: 0.94,
      collides: true,
      colliderWidth: 20,
      colliderHeight: 20,
    },
    {
      textureKey: 'prop-lamp-post',
      x: 900,
      y: 780,
      originY: 0.94,
      collides: true,
      colliderWidth: 20,
      colliderHeight: 20,
    },
  ];

  const lights: MapLightDef[] = [
    { x: 700, y: 292, radius: 190, color: 0xffd27d, intensity: 0.8, nightOnly: true },
    { x: 900, y: 292, radius: 190, color: 0xffd27d, intensity: 0.8, nightOnly: true },
    { x: 700, y: 712, radius: 190, color: 0xffd27d, intensity: 0.8, nightOnly: true },
    { x: 900, y: 712, radius: 190, color: 0xffd27d, intensity: 0.8, nightOnly: true },
    { x: 800, y: 560, radius: 170, color: 0x99ccff, intensity: 0.45, nightOnly: true },
  ];

  return {
    id: 'garden',
    name: 'Jardim da Mansão',
    subtitle: 'Área Externa • Entrada Principal',
    cols,
    rows,
    tileSize: NAV_CELL_SIZE,
    tilesetKey: 'tileset-garden',
    tilesetColumns: 8,
    backgroundColor: 0x16291b,
    ambientAudioKey: 'ambient-garden',
    defaultSpawn: { x: 800, y: 780 },
    defaultFacing: 'up',
    rooms: [
      {
        id: 'garden_lawn',
        name: 'Jardim da Mansão',
        x: 40,
        y: 240,
        width: 1520,
        height: 700,
        floorColor: 0x264428,
        borderColor: 0x3f8743,
      },
    ],
    floorGrid,
    walkableMask,
    objects,
    props,
    portals: [
      {
        id: 'portal_enter_mansion',
        label: 'Entrar na Mansão',
        x: 800,
        y: 264,
        width: 96,
        height: 44,
        targetMap: 'ground_floor',
        targetSpawn: { x: 800, y: 630 },
        targetFacing: 'up',
      },
    ],
    lights,
    isExterior: true,
  };
}

function buildGroundFloorMap(): MansionMapDef {
  const cols = NAV_COLS; // 40
  const rows = NAV_ROWS; // 25
  const floorGrid = makeGrid(rows, cols, 8); // solid wall top outside rooms

  // Paint room floors matching MANSION_ROOMS
  const paintRoom = (id: string, tileIdx: number) => {
    const room = MANSION_ROOMS.find(r => r.id === id);
    if (!room) return;
    const c0 = Math.floor(room.x / NAV_CELL_SIZE);
    const r0 = Math.floor(room.y / NAV_CELL_SIZE);
    const w = Math.floor(room.width / NAV_CELL_SIZE);
    const h = Math.floor(room.height / NAV_CELL_SIZE);
    fillRect(floorGrid, c0, r0, w, h, tileIdx);
    // North interior wall face along top row of each room
    fillRect(floorGrid, c0, r0, w, 1, c => (c % 3 === 1 ? 10 : 9));
  };

  paintRoom('hall', 2); // marble checkerboard
  paintRoom('office', 0); // light wood
  paintRoom('library', 13); // library parquet
  paintRoom('lab', 6); // lab floor
  paintRoom('cafeteria', 5); // terracotta
  paintRoom('lounge', 7); // lounge green carpet
  paintRoom('garden', 15); // stone foyer porch

  // Hall central red/gold carpet runner
  fillRect(floorGrid, 18, 10, 4, 6, 3);
  fillRect(floorGrid, 19, 16, 2, 1, 14); // entrance welcome mat

  // Corridors / doorways
  fillRect(floorGrid, 12, 9, 2, 2, 11); // Office <-> Hall
  fillRect(floorGrid, 26, 9, 2, 2, 11); // Lab <-> Hall
  fillRect(floorGrid, 19, 7, 2, 2, 11); // Library <-> Hall
  fillRect(floorGrid, 12, 14, 2, 2, 11); // Cafeteria <-> Hall
  fillRect(floorGrid, 26, 14, 2, 2, 11); // Lounge <-> Hall
  fillRect(floorGrid, 19, 17, 2, 1, 11); // Hall <-> South Exit

  const props: MapPropPlacement[] = [
    { textureKey: 'prop-rug', x: 800, y: 500, originY: 0.5, depthOffset: -480 },
    { textureKey: 'prop-emblem', x: 800, y: 508, originY: 0.72 },
    { textureKey: 'prop-piano', x: 600, y: 420, originY: 0.85 },
    { textureKey: 'prop-chandelier', x: 800, y: 400, originY: 0.5, depthOffset: 450 },
    { textureKey: 'prop-desk-computer', x: 260, y: 204, originY: 0.75 },
    { textureKey: 'prop-table', x: 360, y: 304, originY: 0.75 },
    { textureKey: 'prop-pot-plant', x: 120, y: 150, originY: 0.85 },
    { textureKey: 'prop-desk-computer-lab', x: 1280, y: 204, originY: 0.75 },
    { textureKey: 'prop-desk-computer-lab', x: 1410, y: 204, originY: 0.75 },
    { textureKey: 'prop-lab-cabinet', x: 1150, y: 160, originY: 0.82 },
    { textureKey: 'prop-bookshelf', x: 760, y: 126, originY: 0.8 },
    { textureKey: 'prop-pot-plant', x: 620, y: 136, originY: 0.85 },
    { textureKey: 'prop-coffee-machine', x: 200, y: 584, originY: 0.78 },
    { textureKey: 'prop-cafe-table', x: 340, y: 664, originY: 0.75 },
    { textureKey: 'prop-sofa', x: 1280, y: 604, originY: 0.78 },
    { textureKey: 'prop-bed', x: 1280, y: 774, originY: 0.78 },
  ];

  const lights: MapLightDef[] = [
    { x: 800, y: 500, radius: 260, color: 0xffdf9e, intensity: 0.7 },
    { x: 260, y: 200, radius: 170, color: 0x99bbff, intensity: 0.55 },
    { x: 1340, y: 200, radius: 190, color: 0x7ce8ff, intensity: 0.55 },
    { x: 760, y: 160, radius: 190, color: 0xffd27d, intensity: 0.55 },
    { x: 260, y: 620, radius: 180, color: 0xffc67d, intensity: 0.5 },
    { x: 1280, y: 640, radius: 180, color: 0xa7f3d0, intensity: 0.45 },
  ];

  return {
    id: 'ground_floor',
    name: 'Térreo da Mansão',
    subtitle: 'Andar Principal • 6 Salas Conectadas',
    cols,
    rows,
    tileSize: NAV_CELL_SIZE,
    tilesetKey: 'tileset-interior',
    tilesetColumns: 8,
    backgroundColor: 0x161326,
    ambientAudioKey: 'ambient-interior',
    defaultSpawn: { x: 800, y: 630 },
    defaultFacing: 'up',
    rooms: MANSION_ROOMS.filter(r => r.id !== 'garden'),
    floorGrid,
    objects: INITIAL_OBJECTS.filter(o => o.roomId !== 'garden'),
    props,
    portals: [
      {
        id: 'portal_exit_garden',
        label: 'Sair para o Jardim',
        x: 800,
        y: 676,
        width: 96,
        height: 44,
        targetMap: 'garden',
        targetSpawn: { x: 800, y: 310 },
        targetFacing: 'down',
      },
    ],
    lights,
    isExterior: false,
  };
}

export const GARDEN_MAP: MansionMapDef = buildGardenMap();
export const GROUND_FLOOR_MAP: MansionMapDef = buildGroundFloorMap();

export const MANSION_MAPS: Record<MapId, MansionMapDef> = {
  garden: GARDEN_MAP,
  ground_floor: GROUND_FLOOR_MAP,
};
