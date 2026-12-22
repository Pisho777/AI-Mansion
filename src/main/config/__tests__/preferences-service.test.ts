/**
 * CTRL-01 — keymap mirror of Godot's InputSettings: F interacts, Q / E rotate the
 * camera, P pets, F1 help; saved controls from before the change migrate once.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ControlBinding } from '@shared/types';
import { MansionDatabase } from '../../persistence/database';
import {
  buildDefaultControls,
  migrateSavedControls,
  PreferencesService,
} from '../preferences-service';

function physicalCodes(controls: Record<string, ControlBinding>): string[] {
  return Object.values(controls).map(b => b.physicalCode.toLowerCase());
}

describe('preferences-service keymap (CTRL-01)', () => {
  const tempDirs: string[] = [];
  const openDbs: MansionDatabase[] = [];

  afterEach(() => {
    for (const db of openDbs.splice(0)) {
      try {
        db.close();
      } catch {
        // already closed
      }
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeDb(): MansionDatabase {
    const dir = mkdtempSync(join(tmpdir(), 'aimansion-prefs-test-'));
    tempDirs.push(dir);
    const db = new MansionDatabase(join(dir, 'mansion.sqlite'));
    openDbs.push(db);
    return db;
  }

  it('defaults: F interacts, Q / E rotate the camera, P pets, L wardrobe, F1 help, no duplicate key', () => {
    const controls = buildDefaultControls();
    expect(controls.interact?.keyLabel).toBe('F');
    expect(controls.interact?.godotKeycode).toBe(70);
    expect(controls.camera_rotate_left?.physicalCode).toBe('KeyQ');
    expect(controls.camera_rotate_right?.physicalCode).toBe('KeyE');
    expect(controls.camera_rotate_right?.category).toBe('camera');
    expect(controls.open_pets?.keyLabel).toBe('P');
    expect(controls.open_wardrobe?.godotKeycode).toBe(76);
    expect(controls.controls_help?.godotKeycode).toBe(4194332);
    const codes = physicalCodes(controls);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('migrates a saved interact=E map to F and keeps E for the camera', () => {
    const legacy = buildDefaultControls();
    delete legacy.camera_rotate_left;
    delete legacy.camera_rotate_right;
    delete legacy.open_pets;
    delete legacy.controls_help;
    legacy.interact = {
      ...legacy.interact!,
      keyLabel: 'E',
      physicalCode: 'KeyE',
      godotKeycode: 69,
    };

    const migrated = migrateSavedControls(legacy);
    expect(migrated.interact?.physicalCode).toBe('KeyF');
    expect(migrated.camera_rotate_right?.physicalCode).toBe('KeyE');
    const codes = physicalCodes(migrated);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('keeps a custom interaction key and never adds a default that collides with it', () => {
    const legacy = buildDefaultControls();
    delete legacy.camera_rotate_left;
    delete legacy.camera_rotate_right;
    legacy.interact = {
      ...legacy.interact!,
      keyLabel: 'Q',
      physicalCode: 'KeyQ',
      godotKeycode: 81,
    };

    const migrated = migrateSavedControls(legacy);
    expect(migrated.interact?.physicalCode).toBe('KeyQ');
    expect(migrated.camera_rotate_left).toBeUndefined();
    expect(migrated.camera_rotate_right?.physicalCode).toBe('KeyE');
  });

  it('getPreferences() applies the migration to stored legacy controls', () => {
    const db = makeDb();
    const service = new PreferencesService(db);
    const initial = service.getPreferences();
    const legacy = { ...initial.controls };
    delete legacy.camera_rotate_left;
    delete legacy.camera_rotate_right;
    legacy.interact = {
      ...legacy.interact!,
      keyLabel: 'E',
      physicalCode: 'KeyE',
      godotKeycode: 69,
    };
    db.central.savePreferencesRaw({ ...initial, controls: legacy });

    const prefs = service.getPreferences();
    expect(prefs.controls.interact?.keyLabel).toBe('F');
    expect(prefs.controls.camera_rotate_right?.keyLabel).toBe('E');
  });

  it('accepts the full map in one patch and still rejects a real duplicate', () => {
    const db = makeDb();
    const service = new PreferencesService(db);
    const controls = buildDefaultControls();
    // Swap interact and camera_rotate_right in a single patch: valid as a whole.
    const swapped = {
      interact: { ...controls.interact!, keyLabel: 'E', physicalCode: 'KeyE', godotKeycode: 69 },
      camera_rotate_right: {
        ...controls.camera_rotate_right!,
        keyLabel: 'F',
        physicalCode: 'KeyF',
        godotKeycode: 70,
      },
    };
    const updated = service.updatePreferences({ controls: swapped });
    expect(updated.controls.interact?.physicalCode).toBe('KeyE');
    expect(updated.controls.camera_rotate_right?.physicalCode).toBe('KeyF');

    expect(() =>
      service.updatePreferences({
        controls: {
          interact: {
            ...controls.interact!,
            keyLabel: 'Q',
            physicalCode: 'KeyQ',
            godotKeycode: 81,
          },
        },
      })
    ).toThrow(/Conflito/i);
  });
});
