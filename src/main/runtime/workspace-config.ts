/**
 * Folders the Master chose for this computer, in <config>/workspace.json.
 * Read before anything else starts, so it never throws: a broken file means "use the defaults".
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

export interface WorkspaceConfig {
  /** Main folder of the agents; empty = Documents\AI MANSION Workspace */
  workspaceRoot: string;
  /** Where tools from the Dependencies page are installed; empty = installer default */
  programsDir: string;
}

const FILE_NAME = 'workspace.json';

function absoluteOrEmpty(value: unknown): string {
  return typeof value === 'string' && isAbsolute(value.trim()) ? value.trim() : '';
}

export function readWorkspaceConfig(configDir: string): WorkspaceConfig {
  const file = join(configDir, FILE_NAME);
  let raw: Record<string, unknown> = {};
  try {
    if (existsSync(file)) {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      if (parsed && typeof parsed === 'object') raw = parsed as Record<string, unknown>;
    }
  } catch {
    raw = {};
  }
  return {
    workspaceRoot: absoluteOrEmpty(raw.workspaceRoot),
    programsDir: absoluteOrEmpty(raw.programsDir),
  };
}

export function saveWorkspaceConfig(
  configDir: string,
  patch: Partial<WorkspaceConfig>
): WorkspaceConfig {
  const next = { ...readWorkspaceConfig(configDir), ...patch };
  mkdirSync(configDir, { recursive: true });
  const file = join(configDir, FILE_NAME);
  const temp = `${file}.tmp`;
  writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  renameSync(temp, file);
  return next;
}
