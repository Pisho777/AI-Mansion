/**
 * One-time migration of the Godot client's user:// data.
 *
 * Before 1.0 the client stored its state under
 *   %APPDATA%/Godot/app_userdata/AI MANSION (Godot 4.7 — 3D Isometric)
 * The project now uses a custom user dir under the app's own data folder
 *   %APPDATA%/ai-mansion/godot
 * so backups and updates cover it. Copies (never moves) the legacy files once.
 */

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const LEGACY_GODOT_PROJECT_DIR = 'AI MANSION (Godot 4.7 — 3D Isometric)';

/**
 * @param appDataDir %APPDATA%
 * @param targetDir where the client now keeps user:// (%APPDATA%/ai-mansion/godot)
 */
export function migrateLegacyGodotUserData(appDataDir: string, targetDir: string): boolean {
  try {
    const target = targetDir;
    const legacy = join(appDataDir, 'Godot', 'app_userdata', LEGACY_GODOT_PROJECT_DIR);
    const marker = join(target, '.migrated-from-legacy');
    if (!existsSync(legacy) || existsSync(marker)) return false;
    mkdirSync(target, { recursive: true });
    // force:false keeps any file the new client already wrote; only missing files are copied.
    cpSync(legacy, target, { recursive: true, errorOnExist: false, force: false });
    writeFileSync(marker, new Date().toISOString());
    return true;
  } catch {
    return false;
  }
}
