/**
 * Mansion World Navigation, Grid Pathfinding, Object Occupancy & Ambient Simulation (Bloco E: E-006..E-012)
 * Pure TypeScript simulation layer decoupled from Phaser rendering so collisions, A* navigation,
 * workstation reservations, and simulated vs operational state isolation are thoroughly unit-tested.
 */

import type { AgentStatus, BehavioralState } from '@shared/types';

export interface GridPoint {
  x: number;
  y: number;
}

export interface MansionRoomDef {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  floorColor: number;
  borderColor: number;
}

export type InteractiveObjectKind =
  | 'computer'
  | 'chair'
  | 'desk'
  | 'sofa'
  | 'bed'
  | 'bookshelf'
  | 'coffee'
  | 'garden_bench'
  | 'decor';

export interface InteractiveObjectSpec {
  id: string;
  label: string;
  kind: InteractiveObjectKind;
  roomId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  interactionPoint: GridPoint;
  capacity: number;
  occupants: string[];
  allowedBehaviors: BehavioralState[];
  agentId?: string;
}

export const WORLD_WIDTH = 1600;
export const WORLD_HEIGHT = 1000;
export const NAV_CELL_SIZE = 40;
export const NAV_COLS = WORLD_WIDTH / NAV_CELL_SIZE; // 40
export const NAV_ROWS = WORLD_HEIGHT / NAV_CELL_SIZE; // 25

export const MANSION_ROOMS: MansionRoomDef[] = [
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

// Corridors/doorways connecting rooms so agents walk cleanly without passing through walls
const CORRIDOR_ZONES = [
  { x: 460, y: 340, width: 100, height: 120 }, // Office <-> Hall
  { x: 1040, y: 340, width: 100, height: 120 }, // Lab <-> Hall
  { x: 740, y: 300, width: 120, height: 80 }, // Library <-> Hall
  { x: 460, y: 540, width: 100, height: 100 }, // Cafeteria <-> Hall
  { x: 1040, y: 540, width: 100, height: 100 }, // Lounge <-> Hall
  { x: 740, y: 660, width: 120, height: 80 }, // Garden <-> Hall
];

export const INITIAL_OBJECTS: Omit<InteractiveObjectSpec, 'occupants'>[] = [
  {
    id: 'office_desk_1',
    label: 'Estação Hermes',
    kind: 'computer',
    roomId: 'office',
    x: 260,
    y: 200,
    width: 96,
    height: 48,
    color: 0x4c6ef5,
    interactionPoint: { x: 260, y: 268 },
    capacity: 1,
    allowedBehaviors: ['working_at_computer', 'seated', 'interacting_with_object'],
    agentId: 'hermes',
  },
  {
    id: 'office_chair_2',
    label: 'Mesa de Planejamento',
    kind: 'desk',
    roomId: 'office',
    x: 360,
    y: 300,
    width: 84,
    height: 44,
    color: 0x7c5cff,
    interactionPoint: { x: 360, y: 356 },
    capacity: 2,
    allowedBehaviors: ['seated', 'conversing', 'reading'],
  },
  {
    id: 'lab_desk_1',
    label: 'Terminal Laboratório',
    kind: 'computer',
    roomId: 'lab',
    x: 1280,
    y: 200,
    width: 96,
    height: 48,
    color: 0x00bcd4,
    interactionPoint: { x: 1280, y: 268 },
    capacity: 1,
    allowedBehaviors: ['working_at_computer', 'seated', 'interacting_with_object'],
    agentId: 'mock',
  },
  {
    id: 'lab_desk_2',
    label: 'Bancada Engenharia',
    kind: 'computer',
    roomId: 'lab',
    x: 1410,
    y: 200,
    width: 88,
    height: 48,
    color: 0x4ecdc4,
    interactionPoint: { x: 1410, y: 268 },
    capacity: 1,
    allowedBehaviors: ['working_at_computer', 'seated', 'interacting_with_object'],
    agentId: 'codex',
  },
  {
    id: 'bookshelf_1',
    label: 'Acervo Técnico',
    kind: 'bookshelf',
    roomId: 'library',
    x: 760,
    y: 120,
    width: 140,
    height: 40,
    color: 0x7c5cff,
    interactionPoint: { x: 760, y: 185 },
    capacity: 3,
    allowedBehaviors: ['reading', 'seated'],
  },
  {
    id: 'coffee_1',
    label: 'Máquina de Café',
    kind: 'coffee',
    roomId: 'cafeteria',
    x: 200,
    y: 580,
    width: 56,
    height: 56,
    color: 0xffb300,
    interactionPoint: { x: 248, y: 642 },
    capacity: 2,
    allowedBehaviors: ['drinking_coffee', 'conversing'],
  },
  {
    id: 'cafeteria_table_1',
    label: 'Mesa Cafeteria',
    kind: 'chair',
    roomId: 'cafeteria',
    x: 340,
    y: 660,
    width: 84,
    height: 48,
    color: 0xe89542,
    interactionPoint: { x: 340, y: 720 },
    capacity: 3,
    allowedBehaviors: ['seated', 'drinking_coffee', 'conversing'],
  },
  {
    id: 'sofa_1',
    label: 'Sofá Lounge',
    kind: 'sofa',
    roomId: 'lounge',
    x: 1280,
    y: 600,
    width: 120,
    height: 52,
    color: 0x00c853,
    interactionPoint: { x: 1280, y: 668 },
    capacity: 2,
    allowedBehaviors: ['resting', 'seated', 'conversing'],
  },
  {
    id: 'bed_1',
    label: 'Área de Repouso',
    kind: 'bed',
    roomId: 'lounge',
    x: 1280,
    y: 770,
    width: 100,
    height: 56,
    color: 0x5c6bc0,
    interactionPoint: { x: 1280, y: 828 },
    capacity: 2,
    allowedBehaviors: ['sleeping', 'resting'],
  },
  {
    id: 'garden_bench_1',
    label: 'Banco do Jardim',
    kind: 'garden_bench',
    roomId: 'garden',
    x: 800,
    y: 820,
    width: 112,
    height: 40,
    color: 0x6bcb77,
    interactionPoint: { x: 800, y: 768 },
    capacity: 2,
    allowedBehaviors: ['resting', 'conversing', 'idle'],
  },
  {
    id: 'hall_fountain_1',
    label: 'Emblema Central',
    kind: 'decor',
    roomId: 'hall',
    x: 800,
    y: 500,
    width: 68,
    height: 68,
    color: 0x7c5cff,
    interactionPoint: { x: 800, y: 564 },
    capacity: 4,
    allowedBehaviors: ['idle', 'conversing', 'interacting_with_object'],
  },
];

export const LOCATION_ALIASES: Record<string, GridPoint> = {
  office_desk_1: { x: 260, y: 268 },
  lab_desk_1: { x: 1280, y: 268 },
  lab_desk_2: { x: 1410, y: 268 },
  bookshelf_1: { x: 760, y: 185 },
  cafeteria: { x: 248, y: 642 },
  coffee_1: { x: 248, y: 642 },
  lounge: { x: 1280, y: 668 },
  sofa_1: { x: 1280, y: 668 },
  bed_1: { x: 1280, y: 828 },
  garden: { x: 800, y: 768 },
  hall: { x: 800, y: 564 },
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

export class MansionNavGrid {
  private readonly walkable: boolean[];

  constructor(
    objects: ReadonlyArray<
      Pick<InteractiveObjectSpec, 'x' | 'y' | 'width' | 'height' | 'interactionPoint'>
    >,
    options?: {
      walkableMask?: boolean[][];
      extraObstacles?: ReadonlyArray<{ x: number; y: number; width: number; height: number }>;
    }
  ) {
    this.walkable = new Array<boolean>(NAV_COLS * NAV_ROWS).fill(false);

    if (options?.walkableMask) {
      for (let r = 0; r < NAV_ROWS; r++) {
        for (let c = 0; c < NAV_COLS; c++) {
          this.walkable[r * NAV_COLS + c] = Boolean(options.walkableMask[r]?.[c]);
        }
      }
    } else {
      // 1. Mark rooms + doorway corridors walkable (leaving interior borders as solid walls)
      for (let r = 0; r < NAV_ROWS; r++) {
        for (let c = 0; c < NAV_COLS; c++) {
          const px = c * NAV_CELL_SIZE + NAV_CELL_SIZE / 2;
          const py = r * NAV_CELL_SIZE + NAV_CELL_SIZE / 2;

          const inRoom = MANSION_ROOMS.some(
            room =>
              px >= room.x + 12 &&
              px <= room.x + room.width - 12 &&
              py >= room.y + 12 &&
              py <= room.y + room.height - 12
          );
          const inCorridor = CORRIDOR_ZONES.some(
            cor => px >= cor.x && px <= cor.x + cor.width && py >= cor.y && py <= cor.y + cor.height
          );

          this.walkable[r * NAV_COLS + c] = inRoom || inCorridor;
        }
      }
    }

    // 2. Block furniture & prop footprints as solid obstacles
    const allObstacles = [
      ...objects.map(o => ({ x: o.x, y: o.y, width: o.width, height: o.height })),
      ...(options?.extraObstacles ?? []),
    ];
    for (const obj of allObstacles) {
      const minC = Math.max(0, Math.floor((obj.x - obj.width / 2) / NAV_CELL_SIZE));
      const maxC = Math.min(NAV_COLS - 1, Math.floor((obj.x + obj.width / 2) / NAV_CELL_SIZE));
      const minR = Math.max(0, Math.floor((obj.y - obj.height / 2) / NAV_CELL_SIZE));
      const maxR = Math.min(NAV_ROWS - 1, Math.floor((obj.y + obj.height / 2) / NAV_CELL_SIZE));
      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          this.walkable[r * NAV_COLS + c] = false;
        }
      }
    }

    // 3. Ensure every interactionPoint is guaranteed walkable
    for (const obj of objects) {
      const cell = this.worldToCell(obj.interactionPoint);
      this.walkable[cell.r * NAV_COLS + cell.c] = true;
    }
  }

  worldToCell(p: GridPoint): { c: number; r: number } {
    return {
      c: Math.max(0, Math.min(NAV_COLS - 1, Math.floor(p.x / NAV_CELL_SIZE))),
      r: Math.max(0, Math.min(NAV_ROWS - 1, Math.floor(p.y / NAV_CELL_SIZE))),
    };
  }

  cellToWorld(c: number, r: number): GridPoint {
    return {
      x: c * NAV_CELL_SIZE + NAV_CELL_SIZE / 2,
      y: r * NAV_CELL_SIZE + NAV_CELL_SIZE / 2,
    };
  }

  isCellWalkable(c: number, r: number): boolean {
    if (c < 0 || c >= NAV_COLS || r < 0 || r >= NAV_ROWS) return false;
    return Boolean(this.walkable[r * NAV_COLS + c]);
  }

  isWorldPointWalkable(p: GridPoint): boolean {
    const cell = this.worldToCell(p);
    return this.isCellWalkable(cell.c, cell.r);
  }

  findNearestWalkableCell(target: GridPoint): { c: number; r: number } | null {
    const start = this.worldToCell(target);
    if (this.isCellWalkable(start.c, start.r)) return start;

    const visited = new Set<number>();
    const queue: Array<{ c: number; r: number }> = [start];
    visited.add(start.r * NAV_COLS + start.c);

    while (queue.length > 0) {
      const cur = queue.shift()!;
      const dirs = [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
      ];
      for (const [dc, dr] of dirs) {
        const nc = cur.c + dc!;
        const nr = cur.r + dr!;
        if (nc < 0 || nc >= NAV_COLS || nr < 0 || nr >= NAV_ROWS) continue;
        const idx = nr * NAV_COLS + nc;
        if (visited.has(idx)) continue;
        visited.add(idx);
        if (this.isCellWalkable(nc, nr)) return { c: nc, r: nr };
        queue.push({ c: nc, r: nr });
      }
    }
    return null;
  }

  /** Compute A* obstacle-avoiding path between two world positions */
  findPath(from: GridPoint, to: GridPoint): GridPoint[] {
    const startCell = this.findNearestWalkableCell(from);
    const goalCell = this.findNearestWalkableCell(to);
    if (!startCell || !goalCell) return [{ ...to }];
    if (startCell.c === goalCell.c && startCell.r === goalCell.r) {
      return [{ ...to }];
    }

    const startIdx = startCell.r * NAV_COLS + startCell.c;
    const goalIdx = goalCell.r * NAV_COLS + goalCell.c;

    const open = new Set<number>([startIdx]);
    const cameFrom = new Map<number, number>();
    const gScore = new Map<number, number>([[startIdx, 0]]);
    const fScore = new Map<number, number>([
      [startIdx, Math.abs(goalCell.c - startCell.c) + Math.abs(goalCell.r - startCell.r)],
    ]);

    const neighbors = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.414],
      [1, -1, 1.414],
      [-1, 1, 1.414],
      [-1, -1, 1.414],
    ] as const;

    while (open.size > 0) {
      let current = -1;
      let bestF = Infinity;
      for (const idx of open) {
        const score = fScore.get(idx) ?? Infinity;
        if (score < bestF) {
          bestF = score;
          current = idx;
        }
      }

      if (current === goalIdx) {
        const rawCells: Array<{ c: number; r: number }> = [];
        let trace: number | undefined = current;
        while (trace !== undefined && trace !== startIdx) {
          rawCells.unshift({ c: trace % NAV_COLS, r: Math.floor(trace / NAV_COLS) });
          trace = cameFrom.get(trace);
        }
        const simplified = simplifyPath(rawCells.map(cell => this.cellToWorld(cell.c, cell.r)));
        if (simplified.length > 0) {
          simplified[simplified.length - 1] = { ...to };
        }
        return simplified;
      }

      open.delete(current);
      const cc = current % NAV_COLS;
      const cr = Math.floor(current / NAV_COLS);

      for (const [dc, dr, cost] of neighbors) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (!this.isCellWalkable(nc, nr)) continue;
        // Prevent corner cutting across diagonal wall edges
        if (
          dc !== 0 &&
          dr !== 0 &&
          (!this.isCellWalkable(cc + dc, cr) || !this.isCellWalkable(cc, cr + dr))
        ) {
          continue;
        }
        const nIdx = nr * NAV_COLS + nc;
        const tentativeG = (gScore.get(current) ?? Infinity) + cost;
        if (tentativeG < (gScore.get(nIdx) ?? Infinity)) {
          cameFrom.set(nIdx, current);
          gScore.set(nIdx, tentativeG);
          const h = Math.hypot(goalCell.c - nc, goalCell.r - nr);
          fScore.set(nIdx, tentativeG + h);
          open.add(nIdx);
        }
      }
    }

    return [{ ...to }];
  }
}

function simplifyPath(points: GridPoint[]): GridPoint[] {
  if (points.length <= 2) return points;
  const out: GridPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const prev = out[out.length - 1];
    const curr = points[i]!;
    const next = points[i + 1];
    if (!prev || !next) {
      out.push(curr);
      continue;
    }
    const dx1 = Math.sign(curr.x - prev.x);
    const dy1 = Math.sign(curr.y - prev.y);
    const dx2 = Math.sign(next.x - curr.x);
    const dy2 = Math.sign(next.y - curr.y);
    if (dx1 !== dx2 || dy1 !== dy2) {
      out.push(curr);
    }
  }
  return out;
}

export class WorldObjectRegistry {
  private readonly objects: InteractiveObjectSpec[];

  constructor(specs: ReadonlyArray<Omit<InteractiveObjectSpec, 'occupants'>> = INITIAL_OBJECTS) {
    this.objects = specs.map(s => ({ ...s, occupants: [] }));
  }

  list(): InteractiveObjectSpec[] {
    return this.objects;
  }

  getById(id: string): InteractiveObjectSpec | undefined {
    return this.objects.find(o => o.id === id);
  }

  releaseCharacter(characterId: string): void {
    for (const obj of this.objects) {
      obj.occupants = obj.occupants.filter(id => id !== characterId);
    }
  }

  reserve(objectId: string, characterId: string): InteractiveObjectSpec | null {
    const target = this.getById(objectId);
    if (!target) return null;
    if (target.occupants.includes(characterId)) return target;
    if (target.occupants.length >= target.capacity) return null;

    this.releaseCharacter(characterId);
    target.occupants.push(characterId);
    return target;
  }

  reserveWorkstation(preferredId: string, characterId: string): InteractiveObjectSpec | null {
    const direct = this.reserve(preferredId, characterId);
    if (direct) return direct;

    const computers = this.objects.filter(
      o =>
        o.kind === 'computer' &&
        !o.occupants.includes(characterId) &&
        o.occupants.length < o.capacity
    );
    if (computers.length > 0) {
      return this.reserve(computers[0]!.id, characterId);
    }

    const desks = this.objects.filter(o => o.kind === 'desk' && o.occupants.length < o.capacity);
    if (desks.length > 0) {
      return this.reserve(desks[0]!.id, characterId);
    }

    return null;
  }

  reserveForBehavior(
    behavior: BehavioralState,
    characterId: string,
    preferredRestId?: string
  ): InteractiveObjectSpec | null {
    if (preferredRestId && (behavior === 'resting' || behavior === 'sleeping')) {
      const pref = this.getById(preferredRestId);
      if (pref && pref.allowedBehaviors.includes(behavior)) {
        const res = this.reserve(pref.id, characterId);
        if (res) return res;
      }
    }

    const candidates = this.objects.filter(
      o => o.allowedBehaviors.includes(behavior) && o.occupants.length < o.capacity
    );
    if (candidates.length === 0) return null;
    return this.reserve(candidates[0]!.id, characterId);
  }

  /** Offset multiple occupants sharing a multi-seat object so sprites never overlap */
  getSlottedPosition(obj: InteractiveObjectSpec, characterId: string): GridPoint {
    const idx = Math.max(0, obj.occupants.indexOf(characterId));
    const offset = obj.capacity <= 1 ? 0 : (idx - (obj.occupants.length - 1) / 2) * 34;
    return {
      x: obj.interactionPoint.x + offset,
      y: obj.interactionPoint.y,
    };
  }
}

export interface AmbientRoutineChoice {
  objectId: string;
  destination: GridPoint;
  behavior: BehavioralState;
  isSimulated: true;
  socialPartnerName?: string;
}

/**
 * Select next ambient routine strictly for idle characters (E-010, E-011, E-012).
 * Never emits operational AI states and explicitly flags social interaction as simulated.
 */
export function chooseAmbientRoutine(params: {
  characterId: string;
  currentPos: GridPoint;
  preferredRestId: string;
  registry: WorldObjectRegistry;
  idlePeers: Array<{ id: string; name: string; pos: GridPoint; roomId?: string }>;
  stepCounter: number;
}): AmbientRoutineChoice | null {
  const { characterId, preferredRestId, registry, idlePeers, stepCounter } = params;

  // Opportunity for simulated ambient social interaction when another idle character is available
  const peer = idlePeers.find(p => p.id !== characterId);
  if (peer && stepCounter % 4 === 2) {
    const socialSpots = ['hall_fountain_1', 'cafeteria_table_1', 'garden_bench_1', 'sofa_1'];
    const spotId = socialSpots[stepCounter % socialSpots.length]!;
    const reserved = registry.reserve(spotId, characterId);
    if (reserved) {
      return {
        objectId: reserved.id,
        destination: registry.getSlottedPosition(reserved, characterId),
        behavior: 'conversing',
        isSimulated: true,
        socialPartnerName: peer.name,
      };
    }
  }

  const cycleBehaviors: BehavioralState[] = ['drinking_coffee', 'reading', 'resting', 'seated'];
  const behavior = cycleBehaviors[stepCounter % cycleBehaviors.length]!;
  const reserved = registry.reserveForBehavior(behavior, characterId, preferredRestId);
  if (!reserved) return null;

  return {
    objectId: reserved.id,
    destination: registry.getSlottedPosition(reserved, characterId),
    behavior,
    isSimulated: true,
  };
}

/** Gentle repulsive separation between moving characters so sprites avoid passing through each other */
export function computeCollisionAvoidance(
  selfPos: GridPoint,
  otherPositions: ReadonlyArray<GridPoint>,
  minDistance = 32
): GridPoint {
  let vx = 0;
  let vy = 0;
  for (const other of otherPositions) {
    const dx = selfPos.x - other.x;
    const dy = selfPos.y - other.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.01 && dist < minDistance) {
      const push = (minDistance - dist) / minDistance;
      vx += (dx / dist) * push;
      vy += (dy / dist) * push;
    }
  }
  return { x: vx, y: vy };
}
