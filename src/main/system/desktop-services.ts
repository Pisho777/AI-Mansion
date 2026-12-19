/**
 * Desktop services — composition of updates, backups, diagnostics and
 * external-app shortcuts, exposed to the React Central (IPC) and to the Godot
 * client (bridge API). All filesystem choices made by the user go through
 * native dialogs in the main process; the renderer never sends raw paths for
 * restore/import/export targets.
 */

import { existsSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { BrowserWindow, Dialog, IpcMain, Shell } from 'electron';
import type {
  BackupKind,
  BackupSummary,
  DiagnosticCheck,
  DiagnosticsReport,
  HistoryExportFormat,
  UpdatePreferences,
  UpdateStatus,
  UpdateInstallResult,
  WorkspaceLocationInfo,
  WorkspaceMoveResult,
} from '@shared/types';
import type { BackupService } from '../backup/backup-service';
import type { MansionDatabase } from '../persistence/database';
import { LATEST_SCHEMA_VERSION } from '../persistence/migrations';
import type { AdapterRegistry } from '../adapters';
import type { GodotProcessManager } from '../runtime/godot-process-manager';
import { SHARED_LIBRARY_DIR_NAME, type AppPaths } from '../runtime/app-paths';
import { readWorkspaceConfig, saveWorkspaceConfig } from '../runtime/workspace-config';
import { copyVerified } from '../runtime/workspace-relocation';
import { isPathInside } from '../channels/channel-scope';
import { PathValidator } from '../security/path-validator';
import type { DependencyService } from '../dependencies/dependency-service';
import type { SharedLibrary } from '../library/shared-library';
import type { UpdateService } from '../update/update-service';
import {
  detectExternalApps,
  openExternalApp,
  type ExternalAppId,
  type ExternalAppsContext,
} from './external-apps';

export interface DesktopServicesDeps {
  appVersion: string;
  electronVersion: string;
  isPackaged: boolean;
  clientMode: string;
  paths: AppPaths;
  database: () => MansionDatabase | undefined;
  registry: () => AdapterRegistry | undefined;
  godot: () => GodotProcessManager | null;
  bridge: () => { running: boolean; clients: number; url: string | null };
  backups: BackupService;
  updates: UpdateService;
  library: SharedLibrary;
  dependencies: DependencyService;
  externalAppsContext: () => ExternalAppsContext;
  shell: Pick<Shell, 'openPath' | 'openExternal' | 'showItemInFolder'>;
  dialog: Pick<Dialog, 'showOpenDialog' | 'showMessageBox'>;
  getWindow: () => BrowserWindow | null;
  relaunch: () => void;
}

/** API consumed by the bridge (Godot) — read-mostly and confirmation-free operations. */
export interface DesktopSystemApi {
  getDiagnostics(): Promise<DiagnosticsReport>;
  getUpdateStatus(): UpdateStatus;
  checkUpdates(): Promise<UpdateStatus>;
  downloadUpdate(): Promise<UpdateStatus>;
  /** Installs a downloaded update; refuses while work runs unless forced by the user. */
  installUpdate(force: boolean): Promise<UpdateInstallResult>;
  listBackups(): BackupSummary[];
  createBackup(label?: string): Promise<BackupSummary>;
  restartGodot(): boolean;
}

export class DesktopServices implements DesktopSystemApi {
  constructor(private readonly deps: DesktopServicesDeps) {}

  // ---------------------------------------------------------------- diagnostics

  async getDiagnostics(): Promise<DiagnosticsReport> {
    const { deps } = this;
    const db = deps.database();
    const checks: DiagnosticCheck[] = [];

    let dbSize = 0;
    try {
      dbSize = existsSync(deps.paths.dbPath) ? statSync(deps.paths.dbPath).size : 0;
    } catch {
      dbSize = 0;
    }
    let integrity = 'indisponível';
    let schemaVersion = 0;
    if (db) {
      try {
        const res = db.integrityCheck();
        integrity = res.length === 1 && res[0] === 'ok' ? 'ok' : res.slice(0, 3).join('; ');
        schemaVersion = Math.max(0, ...db.getAppliedMigrations().map(m => m.version));
      } catch (err) {
        integrity = err instanceof Error ? err.message : String(err);
      }
    }
    checks.push({
      id: 'database',
      label: 'Banco de dados',
      level: integrity === 'ok' ? 'ok' : 'error',
      detail:
        integrity === 'ok'
          ? `Íntegro, schema v${schemaVersion}/${LATEST_SCHEMA_VERSION}, ${(dbSize / 1e6).toFixed(1)} MB`
          : `Problema: ${integrity}`,
    });

    const godot = deps.godot()?.getStatus() ?? null;
    if (deps.clientMode === 'godot') {
      checks.push({
        id: 'godot',
        label: 'Mansão 3D (Godot)',
        level: godot?.state === 'running' ? 'ok' : godot?.state === 'failed' ? 'error' : 'warning',
        detail: godot
          ? `${godot.state}${godot.compatibilityRenderer ? ' (renderizador de compatibilidade)' : ''}, reinícios: ${godot.restarts}`
          : 'não iniciado',
      });
    }

    const bridge = deps.bridge();
    checks.push({
      id: 'bridge',
      label: 'Ponte local',
      level: bridge.running ? 'ok' : 'error',
      detail: bridge.running ? `${bridge.url ?? ''} — ${bridge.clients} cliente(s)` : 'parada',
    });

    const agents =
      deps
        .registry()
        ?.listPublicInfo()
        .map(info => ({
          id: info.id,
          name: info.name,
          enabled: info.enabled,
          connected: info.healthy,
          detail: info.healthy
            ? `conectado${info.version ? ` (${info.version})` : ''}`
            : (info.lastError ?? info.status),
        })) ?? [];
    for (const a of agents) {
      checks.push({
        id: `agent:${a.id}`,
        label: a.name,
        level: !a.enabled ? 'info' : a.connected ? 'ok' : 'warning',
        detail: a.enabled ? a.detail : 'desativado',
      });
    }

    const externalApps = await detectExternalApps(deps.externalAppsContext());
    const backups = deps.backups.listBackups();
    const newest = backups[0];
    checks.push({
      id: 'backups',
      label: 'Backups',
      level: newest && Date.now() - newest.createdAt < 7 * 86400_000 ? 'ok' : 'warning',
      detail: newest
        ? `${backups.length} backup(s); último em ${new Date(newest.createdAt).toLocaleString('pt-BR')}`
        : 'Nenhum backup ainda',
    });
    const upd = deps.updates.getStatus();
    checks.push({
      id: 'updates',
      label: 'Atualizações',
      level: upd.phase === 'error' ? 'warning' : upd.phase === 'disabled' ? 'info' : 'ok',
      detail:
        upd.phase === 'disabled'
          ? (upd.disabledReason ?? 'desativadas')
          : (upd.error ?? `${upd.phase}${upd.available ? ` → ${upd.available.version}` : ''}`),
    });

    return {
      generatedAt: Date.now(),
      appVersion: deps.appVersion,
      electron: deps.electronVersion,
      isPackaged: deps.isPackaged,
      clientMode: deps.clientMode,
      paths: {
        userData: deps.paths.userData,
        logs: deps.paths.logsDir,
        backups: deps.paths.backupsDir,
        workspace: deps.paths.workspaceRoot,
      },
      godot: godot
        ? {
            state: godot.state,
            runtime: godot.runtime,
            restarts: godot.restarts,
            lastExitCode: godot.lastExitCode,
            compatibilityRenderer: godot.compatibilityRenderer,
            logFile: godot.logFile,
          }
        : null,
      database: { path: deps.paths.dbPath, sizeBytes: dbSize, schemaVersion, integrity },
      bridge,
      agents,
      externalApps,
      checks,
    };
  }

  // ---------------------------------------------------------------- updates

  getUpdateStatus(): UpdateStatus {
    return this.deps.updates.getStatus();
  }
  checkUpdates(): Promise<UpdateStatus> {
    return this.deps.updates.checkNow(true);
  }
  downloadUpdate(): Promise<UpdateStatus> {
    return this.deps.updates.download();
  }

  installUpdate(force: boolean): Promise<UpdateInstallResult> {
    return this.deps.updates.install({ force });
  }

  // ---------------------------------------------------------------- backups

  listBackups(): BackupSummary[] {
    return this.deps.backups.listBackups();
  }
  createBackup(label?: string, includeCredentials = false): Promise<BackupSummary> {
    return this.deps.backups.createBackup('manual', { label, includeCredentials });
  }

  restartGodot(): boolean {
    const g = this.deps.godot();
    if (!g?.isAvailable()) return false;
    g.restart();
    return true;
  }

  // ---------------------------------------------------------------- folders

  workspaceInfo(): WorkspaceLocationInfo {
    const { paths, library } = this.deps;
    return {
      workspaceRoot: paths.workspaceRoot,
      libraryDir: paths.libraryDir,
      channelWorkspacesRoot: paths.channelWorkspacesRoot,
      programsDir: readWorkspaceConfig(paths.configDir).programsDir,
      libraryItems: library.list().length,
    };
  }

  /** Copies the workspace to a folder the user picks, checks it, updates the records, restarts. */
  async moveWorkspace(): Promise<WorkspaceMoveResult> {
    const { paths, backups, updates } = this.deps;
    const pick = await this.pickFolder('Escolha onde ficará a pasta de trabalho');
    if (!pick) return { moved: false };
    const from = paths.workspaceRoot;
    const name = 'AI MANSION Workspace';
    const to =
      basename(pick).toLowerCase() === name.toLowerCase() ? resolve(pick) : join(pick, name);
    if (isPathInside(from, to) || isPathInside(to, from)) {
      throw new Error('Escolha uma pasta fora da pasta de trabalho atual.');
    }
    const check = new PathValidator().validatePath(to, {
      allowedRoots: [to],
      allowNonExistent: true,
    });
    if (!check.safe) throw new Error('Essa pasta é do Windows ou de programas. Escolha outra.');
    if (updates.getInstallBlockers().runningTasksCount > 0) {
      throw new Error('Há tarefas em execução. Espere terminarem antes de mudar a pasta.');
    }
    const db = this.deps.database();
    if (!db) throw new Error('O banco de dados ainda não abriu. Tente de novo em instantes.');
    const { files } = await copyVerified(from, to);
    await backups.createBackup('manual', { label: 'Antes de mudar a pasta de trabalho' });
    // A task may have started while the files were being copied.
    if (updates.getInstallBlockers().runningTasksCount > 0) {
      throw new Error('Uma tarefa começou durante a cópia. Tente de novo quando ela terminar.');
    }
    db.rewriteStoredPaths(from, to);
    saveWorkspaceConfig(paths.configDir, { workspaceRoot: to });
    this.deps.relaunch();
    return { moved: true, files, from, to };
  }

  // ---------------------------------------------------------------- IPC

  registerIpc(ipcMain: IpcMain): void {
    const { deps } = this;
    const handle = (channel: string, fn: (...args: unknown[]) => unknown) => {
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, (_e, ...args: unknown[]) => fn(...args));
    };

    handle('desktop:diagnostics', () => this.getDiagnostics());
    handle('desktop:openLogsFolder', () => deps.shell.openPath(deps.paths.logsDir));
    handle('desktop:openDataFolder', () => deps.shell.openPath(deps.paths.userData));
    handle('desktop:openWorkspaceFolder', () => deps.shell.openPath(deps.paths.workspaceRoot));
    handle('desktop:restartGodot', () => this.restartGodot());

    // Folders, shared library and dependencies
    handle('workspace:info', () => this.workspaceInfo());
    handle('workspace:move', () => this.moveWorkspace());
    handle('workspace:openLibrary', () => {
      deps.library.ensure();
      return deps.shell.openPath(join(deps.paths.workspaceRoot, SHARED_LIBRARY_DIR_NAME));
    });
    handle('workspace:chooseProgramsDir', async () => {
      const pick = await this.pickFolder('Escolha a pasta onde instalar os programas');
      if (pick) saveWorkspaceConfig(deps.paths.configDir, { programsDir: pick });
      return this.workspaceInfo();
    });
    handle('dependencies:list', () => deps.dependencies.list());
    handle('dependencies:install', id => deps.dependencies.install(String(id)));
    handle('dependencies:openPage', id => deps.dependencies.openPage(String(id)));
    handle('dependencies:locate', async id => {
      const pick = await this.pickFolder('Escolha a pasta onde a ferramenta está');
      return pick ? deps.dependencies.setPath(String(id), pick) : null;
    });
    handle('desktop:externalApps', () => detectExternalApps(deps.externalAppsContext()));
    handle('desktop:openExternalApp', appId =>
      openExternalApp(
        String(appId) as ExternalAppId,
        {
          openPath: p => deps.shell.openPath(p),
          openExternal: url => deps.shell.openExternal(url),
        },
        deps.externalAppsContext()
      )
    );

    // Updates
    handle('update:status', () => deps.updates.getStatus());
    handle('update:check', () => deps.updates.checkNow(true));
    handle('update:download', () => deps.updates.download());
    handle('update:blockers', () => deps.updates.getInstallBlockers());
    handle('update:install', opts =>
      deps.updates.install({ force: Boolean((opts as { force?: boolean } | undefined)?.force) })
    );
    handle('update:postpone', hours => deps.updates.postpone(Number(hours) || 24));
    handle('update:skip', version => deps.updates.skipVersion(String(version)));
    handle('update:setPreferences', patch =>
      deps.updates.updatePreferences((patch ?? {}) as Partial<UpdatePreferences>)
    );

    // Backups
    handle('backup:list', () => deps.backups.listBackups());
    handle('backup:create', opts => {
      const o = (opts ?? {}) as { label?: string; includeCredentials?: boolean };
      return deps.backups.createBackup('manual', {
        label: typeof o.label === 'string' ? o.label : undefined,
        includeCredentials: Boolean(o.includeCredentials),
      });
    });
    handle('backup:validate', id => deps.backups.validateBackup(String(id)));
    handle('backup:delete', id => deps.backups.deleteBackup(String(id)));
    handle('backup:lastRestoreOutcome', () => deps.backups.readLastRestoreOutcome());
    handle('backup:pendingRestore', () => deps.backups.hasPendingRestore());
    handle('backup:cancelPendingRestore', () => deps.backups.cancelPendingRestore());
    handle('backup:restore', async opts => {
      const o = (opts ?? {}) as { id?: string; confirm?: string; restoreCredentials?: boolean };
      const result = await deps.backups.requestRestore(String(o.id ?? ''), {
        confirm: String(o.confirm ?? ''),
        restoreCredentials: Boolean(o.restoreCredentials),
      });
      if (result.ok) {
        const win = deps.getWindow();
        const answer = await deps.dialog.showMessageBox(
          ...((win ? [win] : []) as [BrowserWindow]),
          {
            type: 'question',
            title: 'Restaurar backup',
            message: 'A restauração será aplicada ao reiniciar o AI MANSION.',
            detail: `Um backup de segurança do estado atual foi criado (${result.safetyBackupId ?? ''}).`,
            buttons: ['Reiniciar agora', 'Depois'],
            defaultId: 0,
            cancelId: 1,
          }
        );
        if (answer.response === 0) setTimeout(() => deps.relaunch(), 200);
      }
      return result;
    });
    handle('backup:export', async id => {
      const pick = await this.pickFolder('Escolha onde salvar a cópia do backup');
      if (!pick) return { ok: false, cancelled: true };
      try {
        const path = deps.backups.exportBackup(String(id), pick);
        return { ok: true, path };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    });
    handle('backup:import', async () => {
      const pick = await this.pickFolder('Escolha a pasta de um backup do AI MANSION');
      if (!pick) return { ok: false, cancelled: true };
      return deps.backups.importBackup(pick);
    });
    handle('backup:revealFolder', () => deps.shell.openPath(deps.paths.backupsDir));
    handle('history:export', async opts => {
      const o = (opts ?? {}) as { format?: HistoryExportFormat; characterId?: string };
      const pick = await this.pickFolder('Escolha a pasta para exportar o histórico');
      if (!pick) return { ok: false, cancelled: true };
      try {
        const result = deps.backups.exportHistory(pick, o.format === 'json' ? 'json' : 'markdown', {
          characterId: o.characterId,
        });
        if (result.path) deps.shell.showItemInFolder(result.path);
        return result;
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    });
  }

  private async pickFolder(title: string): Promise<string | null> {
    const win = this.deps.getWindow();
    const res = await this.deps.dialog.showOpenDialog(...((win ? [win] : []) as [BrowserWindow]), {
      title,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0] ?? null;
  }
}

export type { BackupKind };
