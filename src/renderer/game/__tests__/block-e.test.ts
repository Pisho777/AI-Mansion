import { describe, expect, it } from 'vitest';
import {
  chooseAmbientRoutine,
  computeCollisionAvoidance,
  INITIAL_OBJECTS,
  MansionNavGrid,
  mapAgentStatusToBehavior,
  WorldObjectRegistry,
} from '../mansion-world-sim';
import {
  mapBehavioralStateToAnimation,
  mapBehavioralStateToVNExpression,
  resolveCharacterIdentity,
} from '../../visual/character-visuals';

describe('Bloco E: Character Visual Identity, Navigation, Occupancy & Ambient Life', () => {
  it('resolves consistent visual identity across World (Chibi) and VN (Anime) layers', () => {
    const hermesA = resolveCharacterIdentity({
      id: 'hermes',
      agentId: 'hermes',
      appearance: {
        outfit: 'maid_classic',
        accessories: ['headband'],
        worldSprite: 'procedural:hermes',
        worldSpriteConfig: { frameWidth: 48, frameHeight: 64, animations: {} },
        vnSprites: {},
        vnBackground: 'office',
      },
    });
    const hermesChanged = resolveCharacterIdentity({
      id: 'hermes',
      agentId: 'codex',
      appearance: {
        outfit: 'tech_lab',
        accessories: ['glasses'],
        palette: {
          primary: '#4ECDC4',
          secondary: '#2B7A78',
          accent: '#A78BFF',
          hair: '#3A4F7A',
          skin: '#FFE4D6',
          eyes: '#00BCD4',
          outfit: '#1B2D3E',
        },
        worldSprite: 'procedural:hermes',
        worldSpriteConfig: { frameWidth: 48, frameHeight: 64, animations: {} },
        vnSprites: {},
        vnBackground: 'lab',
      },
    });

    expect(hermesA.outfit).toBe('maid_classic');
    expect(hermesA.accessories).toContain('headband');
    expect(hermesChanged.outfit).toBe('tech_lab');
    expect(hermesA.visualId).not.toBe(hermesChanged.visualId);

    expect(mapBehavioralStateToAnimation('working_at_computer')).toBe('work');
    expect(mapBehavioralStateToAnimation('drinking_coffee')).toBe('drink');
    expect(mapBehavioralStateToVNExpression('working_at_computer')).toBe('concentration');
    expect(mapBehavioralStateToVNExpression('sleeping')).toBe('sleep');
  });

  it('navigates between rooms around walls and furniture without clipping via A*', () => {
    const grid = new MansionNavGrid(INITIAL_OBJECTS);

    // Desk furniture footprint center should be blocked as solid obstacle
    expect(grid.isWorldPointWalkable({ x: 260, y: 200 })).toBe(false);
    // Desk interaction point in front of desk must remain walkable
    expect(grid.isWorldPointWalkable({ x: 260, y: 268 })).toBe(true);

    // Cross-room path from Office Desk -> Cafeteria Coffee goes through Hall doorway cleanly
    const path = grid.findPath({ x: 260, y: 268 }, { x: 248, y: 642 });
    expect(path.length).toBeGreaterThanOrEqual(2);
    for (const step of path.slice(0, -1)) {
      expect(grid.isWorldPointWalkable(step)).toBe(true);
    }
    expect(path[path.length - 1]).toEqual({ x: 248, y: 642 });
  });

  it('enforces interactive object capacity, reserves alternative workstations, and handles character coexistence', () => {
    const registry = new WorldObjectRegistry(INITIAL_OBJECTS);

    // Hermes reserves office_desk_1 (capacity 1)
    const first = registry.reserveWorkstation('office_desk_1', 'hermes');
    expect(first?.id).toBe('office_desk_1');

    // Second character requesting same occupied 1-seat workstation gets redirected to free computer/desk
    const second = registry.reserveWorkstation('office_desk_1', 'luna');
    expect(second).not.toBeNull();
    expect(second?.id).not.toBe('office_desk_1');

    // Release on idle allows next character to use office_desk_1 again
    registry.releaseCharacter('hermes');
    const reused = registry.reserveWorkstation('office_desk_1', 'aria');
    expect(reused?.id).toBe('office_desk_1');

    // Two characters in proximity get non-zero collision separation vector
    const push = computeCollisionAvoidance({ x: 500, y: 500 }, [{ x: 510, y: 500 }], 32);
    expect(push.x).toBeLessThan(0);
  });

  it('separates operational states from simulated ambient/social routines for two idle characters', () => {
    expect(mapAgentStatusToBehavior('working')).toBe('working_at_computer');
    expect(mapAgentStatusToBehavior('offline')).toBe('sleeping');
    expect(mapAgentStatusToBehavior('idle')).toBe('idle');

    const registry = new WorldObjectRegistry(INITIAL_OBJECTS);
    const routine = chooseAmbientRoutine({
      characterId: 'hermes',
      currentPos: { x: 260, y: 268 },
      preferredRestId: 'cafeteria',
      registry,
      idlePeers: [
        { id: 'hermes', name: 'Hermes', pos: { x: 260, y: 268 } },
        { id: 'mock', name: 'Aria', pos: { x: 1280, y: 268 } },
      ],
      stepCounter: 2,
    });

    expect(routine).not.toBeNull();
    expect(routine?.isSimulated).toBe(true);
    expect(routine?.behavior).toBe('conversing');
    expect(routine?.socialPartnerName).toBe('Aria');
  });
});
