/**
 * App Paths — AI MANSION
 *
 * Single source of truth for every filesystem location the desktop app uses.
 * Mutable data (database, config, logs, backups, Godot user data) always lives
 * under the per-user data directory, never inside the installation directory,
 * so installer updates can replace the program files without touching data.
 */

import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/** Stable folder name under %APPDATA%. Kept identical to the pre-1.0 dev builds. */
export const USER_DATA_DIR_NAME = 'ai-mansion';

export interface AppPathsInput {
  /** Electron app.isPackaged */
  isPackaged: boolean;
  /** Electron app.getPath('appData') */
  appDataDir: string;
  /** Electron app.getPath('documents') */
  documentsDir?: string;
  /** process.resourcesPath (packaged) */
  resourcesPath?: string;
  /** Repository root when running from source (defaults to process.cwd()) */
  devRoot?: string;
  env?: NodeJS.ProcessEnv;
}

export interface AppPaths {
  isPackaged: boolean;
  userData: string;
  configDir: string;
  dataDir: string;
  logsDir: string;
  backupsDir: string;
  dbPath: string;
  bridgeDiscoveryFile: string;
  /** Default working directory handed to agents (file reads/writes, validations). */
  workspaceRoot: string;
  /** Directory with the Godot project sources (dev) or exported runtime (packaged). */
  godotDir: string;
  /** Root folder containing the Godot build catalog JSON files. */
  godotCatalogDir: string;
  /** Root used to resolve res:// paths for catalog validation. */
  godotResRoot: string;
  /** Optional manifest of res:// files shipped inside the exported pck. */
  godotResManifest: string;
  /**
   * Godot client user:// directory. Fixed by project.godot
   * (config/custom_user_dir_name="ai-mansion/godot"), independent of AI_MANSION_USER_DATA.
   */
  godotUserDir: string;
  /** Renderer static assets root. */
  rendererDir: string;
}

export function resolveAppPaths(input: AppPathsInput): AppPaths {
  const env = input.env ?? process.env;
  const custom = env.AI_MANSION_USER_DATA?.trim();
  const userData = custom ? resolve(custom) : join(input.appDataDir, USER_DATA_DIR_NAME);
  const devRoot = input.devRoot ?? process.cwd();

  const configDir = join(userData, 'config');
  const dataDir = join(userData, 'data');
  const logsDir = join(userData, 'logs');
  const backupsDir = join(userData, 'backups');

  const workspaceOverride = env.AI_MANSION_WORKSPACE?.trim();
  const documents = input.documentsDir ?? join(homedir(), 'Documents');
  const workspaceRoot = workspaceOverride
    ? resolve(workspaceOverride)
    : input.isPackaged
      ? join(documents, 'AI MANSION Workspace')
      : devRoot;

  let godotDir: string;
  let godotCatalogDir: string;
  let godotResRoot: string;
  let godotResManifest: string;
  if (input.isPackaged && input.resourcesPath) {
    godotDir = join(input.resourcesPath, 'godot');
    godotResRoot = join(godotDir, 'res');
    godotCatalogDir = join(godotResRoot, 'assets', 'build_catalog');
    godotResManifest = join(godotDir, 'res-manifest.json');
  } else {
    godotDir = join(devRoot, 'godot');
    godotResRoot = godotDir;
    godotCatalogDir = join(godotDir, 'assets', 'build_catalog');
    godotResManifest = join(godotDir, 'build', 'res-manifest.json');
  }

  return {
    isPackaged: input.isPackaged,
    userData,
    configDir,
    dataDir,
    logsDir,
    backupsDir,
    dbPath: join(dataDir, 'ai-mansion.sqlite'),
    bridgeDiscoveryFile: env.AI_MANSION_BRIDGE_FILE?.trim()
      ? resolve(env.AI_MANSION_BRIDGE_FILE.trim())
      : join(userData, 'bridge-connection.json'),
    workspaceRoot,
    godotDir,
    godotCatalogDir,
    godotResRoot,
    godotResManifest,
    godotUserDir: join(input.appDataDir, USER_DATA_DIR_NAME, 'godot'),
    rendererDir: join(__dirname, '..', 'renderer'),
  };
}

export function ensureAppDirectories(paths: AppPaths): void {
  for (const dir of [
    paths.userData,
    paths.configDir,
    paths.dataDir,
    paths.logsDir,
    paths.backupsDir,
    paths.workspaceRoot,
  ]) {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  }
}
