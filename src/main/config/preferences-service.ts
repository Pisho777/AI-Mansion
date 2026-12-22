/**
 * App Preferences & Safe Shutdown Service — AI MANSION
 * Persists language, remappable controls, audio volumes, graphics preferences, and UI state.
 * Also aggregates live runs/tasks/workflows/approvals before allowing exit.
 */

import type {
  ActiveWorkItemSummary,
  AppPreferences,
  ControlBinding,
  OfficeSpaceConfig,
  ShutdownStatus,
  WorldSimulationPreferences,
} from '@shared/types';
import { appPreferencesPatchSchema } from '@shared/schemas';
import { ValidationError } from '@shared/utils';
import type { MansionDatabase } from '../persistence/database';

export function buildDefaultControls(): Record<string, ControlBinding> {
  return {
    move_up: {
      action: 'move_up',
      category: 'movement',
      labelKey: 'controls.move_up',
      keyLabel: 'W',
      physicalCode: 'KeyW',
      godotKeycode: 87,
    },
    move_down: {
      action: 'move_down',
      category: 'movement',
      labelKey: 'controls.move_down',
      keyLabel: 'S',
      physicalCode: 'KeyS',
      godotKeycode: 83,
    },
    move_left: {
      action: 'move_left',
      category: 'movement',
      labelKey: 'controls.move_left',
      keyLabel: 'A',
      physicalCode: 'KeyA',
      godotKeycode: 65,
    },
    move_right: {
      action: 'move_right',
      category: 'movement',
      labelKey: 'controls.move_right',
      keyLabel: 'D',
      physicalCode: 'KeyD',
      godotKeycode: 68,
    },
    run: {
      action: 'run',
      category: 'movement',
      labelKey: 'controls.run',
      keyLabel: 'SHIFT',
      physicalCode: 'ShiftLeft',
      godotKeycode: 4194325,
    },
    slow_walk: {
      action: 'slow_walk',
      category: 'movement',
      labelKey: 'controls.slow_walk',
      keyLabel: 'ALT',
      physicalCode: 'AltLeft',
      godotKeycode: 4194328,
    },
    jump: {
      action: 'jump',
      category: 'movement',
      labelKey: 'controls.jump',
      keyLabel: 'SPACE',
      physicalCode: 'Space',
      godotKeycode: 32,
    },
    interact: {
      action: 'interact',
      category: 'interaction',
      labelKey: 'controls.interact',
      keyLabel: 'F',
      physicalCode: 'KeyF',
      godotKeycode: 70,
    },
    camera_rotate_left: {
      action: 'camera_rotate_left',
      category: 'camera',
      labelKey: 'controls.camera_rotate_left',
      keyLabel: 'Q',
      physicalCode: 'KeyQ',
      godotKeycode: 81,
    },
    camera_rotate_right: {
      action: 'camera_rotate_right',
      category: 'camera',
      labelKey: 'controls.camera_rotate_right',
      keyLabel: 'E',
      physicalCode: 'KeyE',
      godotKeycode: 69,
    },
    pause_menu: {
      action: 'pause_menu',
      category: 'interface',
      labelKey: 'controls.pause_menu',
      keyLabel: 'ESC',
      physicalCode: 'Escape',
      godotKeycode: 4194305,
    },
    master_central: {
      action: 'master_central',
      category: 'interface',
      labelKey: 'controls.master_central',
      keyLabel: 'TAB',
      physicalCode: 'Tab',
      godotKeycode: 4194306,
    },
    toggle_builder: {
      action: 'toggle_builder',
      category: 'builder',
      labelKey: 'controls.toggle_builder',
      keyLabel: 'B',
      physicalCode: 'KeyB',
      godotKeycode: 66,
    },
    toggle_camera: {
      action: 'toggle_camera',
      category: 'camera',
      labelKey: 'controls.toggle_camera',
      keyLabel: 'Y',
      physicalCode: 'KeyY',
      godotKeycode: 89,
    },
    smart_walls: {
      action: 'smart_walls',
      category: 'camera',
      labelKey: 'controls.smart_walls',
      keyLabel: 'V',
      physicalCode: 'KeyV',
      godotKeycode: 86,
    },
    builder_rotate: {
      action: 'builder_rotate',
      category: 'builder',
      labelKey: 'controls.builder_rotate',
      keyLabel: 'R',
      physicalCode: 'KeyR',
      godotKeycode: 82,
    },
    open_pets: {
      action: 'open_pets',
      category: 'interface',
      labelKey: 'controls.open_pets',
      keyLabel: 'P',
      physicalCode: 'KeyP',
      godotKeycode: 80,
    },
    open_wardrobe: {
      action: 'open_wardrobe',
      category: 'interface',
      labelKey: 'controls.open_wardrobe',
      keyLabel: 'L',
      physicalCode: 'KeyL',
      godotKeycode: 76,
    },
    controls_help: {
      action: 'controls_help',
      category: 'interface',
      labelKey: 'controls.controls_help',
      keyLabel: 'F1',
      physicalCode: 'F1',
      godotKeycode: 4194332,
    },
  };
}

/**
 * Saved controls from before CTRL-01 had interaction on E and no camera rotation
 * actions. Interaction moves to F (E now rotates the camera), unless the Master had
 * chosen another key; a new default that collides with a saved key is left out, so no
 * two actions ever share a key. Mirrors InputSettings.load_from_disk() in Godot.
 */
export function migrateSavedControls(
  saved: Record<string, ControlBinding> | undefined
): Record<string, ControlBinding> {
  const defaults = buildDefaultControls();
  if (!saved || Object.keys(saved).length === 0) {
    return defaults;
  }
  const result: Record<string, ControlBinding> = { ...saved };
  const legacy = !('camera_rotate_right' in saved) && !('camera_rotate_left' in saved);
  const sameKey = (a: ControlBinding, b: ControlBinding): boolean =>
    a.physicalCode.toLowerCase() === b.physicalCode.toLowerCase();
  if (legacy && result.interact && result.interact.physicalCode.toLowerCase() === 'keye') {
    const fTaken = Object.values(result).some(
      binding => binding.action !== 'interact' && sameKey(binding, defaults.interact!)
    );
    if (!fTaken) {
      result.interact = defaults.interact!;
    }
  }
  for (const [action, binding] of Object.entries(defaults)) {
    if (action in result) continue;
    const collides = Object.values(result).some(existing => sameKey(existing, binding));
    if (!collides) {
      result[action] = binding;
    }
  }
  return result;
}

export function buildDefaultPreferences(): AppPreferences {
  return {
    language: 'pt-BR',
    audio: {
      enabled: true,
      masterVolume: 0.85,
      musicVolume: 0.7,
      sfxVolume: 0.85,
      ambientVolume: 0.75,
      vnSoundEnabled: true,
    },
    graphics: {
      renderStyle: 'native',
      pixelScale: 3,
      displayMode: 'windowed',
      resolutionPreset: 'native',
      qualityPreset: 'high',
      msaaOverride: 'auto',
      vsync: true,
      renderScale: 1.0,
      shadowQuality: 'high',
      maxFps: 0,
    },
    worldTime: {
      mode: 'game',
      speed: 'normal',
    },
    worldSimulation: {
      npcLimitMode: 'unlimited',
      maxVisibleNpcs: 24,
      showIdleRoster: true,
    },
    officeSpace: {
      floorAssignments: [],
      roomOverrides: [],
    },
    controls: buildDefaultControls(),
    ui: {
      centralLastTab: 'overview',
      uiScale: 1.0,
    },
    updatedAt: Date.now(),
  };
}

export class PreferencesService {
  constructor(private readonly database: MansionDatabase) {}

  getPreferences(): AppPreferences {
    const defaults = buildDefaultPreferences();
    const saved = this.database.central.getPreferencesRaw();
    if (!saved) {
      return this.database.central.savePreferencesRaw(defaults);
    }
    return {
      language: saved.language,
      audio: { ...defaults.audio, ...saved.audio },
      graphics: { ...defaults.graphics, ...saved.graphics },
      worldTime: { ...defaults.worldTime!, ...(saved.worldTime ?? {}) },
      worldSimulation: { ...defaults.worldSimulation!, ...(saved.worldSimulation ?? {}) },
      officeSpace: {
        floorAssignments:
          saved.officeSpace?.floorAssignments ?? defaults.officeSpace!.floorAssignments,
        roomOverrides: saved.officeSpace?.roomOverrides ?? defaults.officeSpace!.roomOverrides,
      },
      controls: migrateSavedControls(saved.controls),
      ui: { ...defaults.ui, ...saved.ui },
      updatedAt: saved.updatedAt,
    };
  }

  updatePreferences(rawPatch: unknown): AppPreferences {
    const parsed = appPreferencesPatchSchema.safeParse(rawPatch);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Preferências inválidas');
    }

    const patch = parsed.data;
    const current = this.getPreferences();

    let mergedControls: Record<string, ControlBinding> = { ...current.controls };
    if (patch.controls) {
      const incomingControls = patch.controls as Record<string, ControlBinding>;
      // The whole patch is applied first, so swapping two keys in one patch (or the
      // full map Godot sends) is checked against the final map, not the old one.
      mergedControls = { ...mergedControls, ...incomingControls };
      for (const [action, binding] of Object.entries(incomingControls)) {
        // Detect duplicate physical key assignments cleanly
        const conflict = Object.entries(mergedControls).find(
          ([otherAction, existing]) =>
            otherAction !== action &&
            existing.physicalCode.toLowerCase() === binding.physicalCode.toLowerCase()
        );
        if (conflict) {
          throw new ValidationError(
            `Conflito de atalho: "${binding.keyLabel}" já está atribuído a "${conflict[0]}".`
          );
        }
      }
    }

    const currentWorldTime = current.worldTime ?? { mode: 'game', speed: 'normal' };
    const currentWorldSimulation: WorldSimulationPreferences = current.worldSimulation ?? {
      npcLimitMode: 'unlimited',
      maxVisibleNpcs: 24,
      showIdleRoster: true,
    };
    const currentOfficeSpace: OfficeSpaceConfig = current.officeSpace ?? {
      floorAssignments: [],
      roomOverrides: [],
    };
    const updated: AppPreferences = {
      language: patch.language ?? current.language,
      audio: { ...current.audio, ...(patch.audio ?? {}) },
      graphics: { ...current.graphics, ...(patch.graphics ?? {}) },
      worldTime: { ...currentWorldTime, ...(patch.worldTime ?? {}) },
      worldSimulation: { ...currentWorldSimulation, ...(patch.worldSimulation ?? {}) },
      officeSpace: {
        floorAssignments:
          patch.officeSpace?.floorAssignments ?? currentOfficeSpace.floorAssignments,
        roomOverrides: patch.officeSpace?.roomOverrides ?? currentOfficeSpace.roomOverrides,
      },
      controls: mergedControls,
      ui: { ...current.ui, ...(patch.ui ?? {}) },
      updatedAt: Date.now(),
    };

    return this.database.central.savePreferencesRaw(updated);
  }

  resetControls(): AppPreferences {
    const current = this.getPreferences();
    return this.database.central.savePreferencesRaw({
      ...current,
      controls: buildDefaultControls(),
      updatedAt: Date.now(),
    });
  }

  buildShutdownStatus(deps: {
    activeTurnsCount?: number;
    pendingApprovals?: Array<{ id: string; agentId: string; resource: string }>;
  }): ShutdownStatus {
    const tasks = this.database.listTasks();
    const runningTasks = tasks.filter(
      t => t.status === 'running' || t.status === 'waiting_approval'
    );
    const activeWorkflowRuns = new Set(
      runningTasks.map(t => t.workflowRunId).filter((v): v is string => Boolean(v))
    );
    const pendingApprovals = deps.pendingApprovals ?? [];
    const activeTurnsCount = deps.activeTurnsCount ?? 0;

    const items: ActiveWorkItemSummary[] = [];
    for (const task of runningTasks.slice(0, 12)) {
      items.push({
        kind: task.workflowRunId ? 'active_workflow' : 'running_task',
        id: task.id,
        label: task.title,
      });
    }
    for (const app of pendingApprovals.slice(0, 8)) {
      items.push({
        kind: 'pending_approval',
        id: app.id,
        label: `${app.agentId}: ${app.resource}`,
      });
    }

    const safeToQuit =
      activeTurnsCount === 0 && runningTasks.length === 0 && pendingApprovals.length === 0;

    return {
      safeToQuit,
      activeTurnsCount,
      runningTasksCount: runningTasks.length,
      activeWorkflowRunsCount: activeWorkflowRuns.size,
      pendingApprovalsCount: pendingApprovals.length,
      items,
    };
  }
}
