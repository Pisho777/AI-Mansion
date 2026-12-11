import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GARDEN_MAP, GROUND_FLOOR_MAP } from '../mansion-maps';
import { MansionNavGrid } from '../mansion-world-sim';
import { validateSpritesheetDimensions } from '../../visual/asset-loader';
import { useMansionStore } from '../../store/useMansionStore';

describe('Visual MVP: Maps, Master Navigation, Asset Validation & Bloco G Store Sync', () => {
  it('validates Garden and Ground Floor maps, portals, and walkable spawn points', () => {
    const gardenGrid = new MansionNavGrid(GARDEN_MAP.objects, {
      walkableMask: GARDEN_MAP.walkableMask,
      extraObstacles: GARDEN_MAP.props
        .filter(p => p.collides && p.colliderWidth && p.colliderHeight)
        .map(p => ({
          x: p.x,
          y: p.y - (p.colliderHeight ?? 20) / 2,
          width: p.colliderWidth ?? 32,
          height: p.colliderHeight ?? 24,
        })),
    });

    // Mansion facade is blocked; front steps & default spawn are walkable
    expect(gardenGrid.isWorldPointWalkable({ x: 800, y: 120 })).toBe(false);
    expect(gardenGrid.isWorldPointWalkable(GARDEN_MAP.defaultSpawn)).toBe(true);
    expect(gardenGrid.isWorldPointWalkable(GARDEN_MAP.portals[0]!)).toBe(true);

    // Path from default spawn to mansion entrance portal is valid
    const pathToDoor = gardenGrid.findPath(GARDEN_MAP.defaultSpawn, GARDEN_MAP.portals[0]!);
    expect(pathToDoor.length).toBeGreaterThanOrEqual(1);

    const floorGrid = new MansionNavGrid(GROUND_FLOOR_MAP.objects);
    expect(floorGrid.isWorldPointWalkable(GROUND_FLOOR_MAP.defaultSpawn)).toBe(true);
    expect(floorGrid.isWorldPointWalkable(GROUND_FLOOR_MAP.portals[0]!)).toBe(true);
  });

  it('validates spritesheet dimensions and verifies all manifest assets exist on disk', () => {
    expect(validateSpritesheetDimensions(192, 704).valid).toBe(true);
    expect(validateSpritesheetDimensions(192, 1088)).toEqual({
      valid: true,
      rows: 17,
      columns: 4,
    });
    expect(validateSpritesheetDimensions(100, 100).valid).toBe(false);
    expect(validateSpritesheetDimensions(192, 640).valid).toBe(false);

    const publicAssetsDir = join(process.cwd(), 'public', 'assets');
    const manifest = JSON.parse(readFileSync(join(publicAssetsDir, 'manifest.json'), 'utf-8')) as {
      characters: {
        spritesheets: Record<string, string>;
        portraits: Record<string, Record<string, string>>;
      };
      environment: {
        tilesets: Record<string, { path: string }>;
        props: Record<string, string>;
        animations: Record<string, string>;
      };
      audio: Record<string, string>;
    };

    const allPaths = [
      ...Object.values(manifest.characters.spritesheets),
      ...Object.values(manifest.characters.portraits).flatMap(p => Object.values(p)),
      ...Object.values(manifest.environment.tilesets).map(t => t.path),
      ...Object.values(manifest.environment.props),
      ...Object.values(manifest.environment.animations),
      ...Object.values(manifest.audio),
    ];

    expect(allPaths.length).toBeGreaterThanOrEqual(30);
    for (const rel of allPaths) {
      const normalized = rel.replace(/^\.\/assets\//, '');
      expect(existsSync(join(publicAssetsDir, normalized)), `Missing asset: ${rel}`).toBe(true);
    }
  });

  it('synchronizes Bloco G events in useMansionStore and distinguishes idle from disconnected', () => {
    const store = useMansionStore.getState();

    store.handleAgentEvent({
      type: 'agent:connected',
      payload: { adapterId: 'hermes', capabilities: ['streaming'], connectedAt: Date.now() },
      source: 'hermes',
      timestamp: Date.now(),
      reliability: 'confirmed',
    });
    expect(useMansionStore.getState().agentStatuses.hermes).toBe('idle');
    expect(useMansionStore.getState().agentEventMeta.hermes?.connected).toBe(true);
    expect(useMansionStore.getState().agentEventMeta.hermes?.reliability).toBe('confirmed');

    store.handleAgentEvent({
      type: 'search:started',
      payload: { query: 'test', adapterId: 'hermes' },
      source: 'hermes',
      timestamp: Date.now(),
      reliability: 'confirmed',
    });
    expect(useMansionStore.getState().agentStatuses.hermes).toBe('researching');

    store.handleAgentEvent({
      type: 'agent:disconnected',
      payload: { adapterId: 'hermes', reason: 'lost', disconnectedAt: Date.now() },
      source: 'hermes',
      timestamp: Date.now(),
      reliability: 'confirmed',
    });
    expect(useMansionStore.getState().agentStatuses.hermes).toBe('disconnected');
    expect(useMansionStore.getState().agentEventMeta.hermes?.connected).toBe(false);
  });
});
