/**
 * Main Process Entry Point — AI MANSION
 * Electron main process with security-hardened configuration.
 */

import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  ipcMain,
  nativeImage,
  screen,
  shell,
} from 'electron';
import { basename, dirname, join } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import type {
  BlueprintApplyRequest,
  BlueprintLayoutUpdate,
  NativeAgentKind,
  ProviderKind,
  PermissionProfile,
  AgentAvailability,
  AgentPersonalityInput,
  AgentProviderBindingInput,
  AppConfig,
  CentralWindowBounds,
  CentralWindowState,
  ChannelInput,
  ChannelKnowledgeInput,
  ChannelStatus,
  DepartmentInput,
  MasterReviewSubmission,
  OrganizationalAgentInput,
  OfficeAgentPresenceView,
  OrganizationalRoleInput,
  PersonalityTemplateInput,
  ProjectInput,
  ProjectRunStartRequest,
  PromptRestoreInput,
  PromptSaveInput,
  PromptScope,
  ProviderConfigInput,
  ReviewDecisionStatus,
  SessionConfig,
  TypedAgentEvent,
  UsageFilterParams,
  WorkScheduleInput,
  AgendaItemInput,
  WorkflowInput,
} from '@shared/types';
import {
  appConfigSchema,
  createSessionRequestSchema,
  agentActivityQuerySchema,
  activitySummaryTargetSchema,
  sendConversationMessageRequestSchema,
  setSessionAgentRequestSchema,
  providerPricingInputSchema,
  storeInstallSyncSchema,
  storePurchaseInputSchema,
  usageLimitInputSchema,
  quotaAccountKeySchema,
} from '@shared/schemas';
import {
  IPC_CHANNELS,
  DEFAULT_WINDOW_CONFIG,
  DEFAULT_MANSION_CONFIG,
  DEFAULT_SECURITY_CONFIG,
  DEFAULT_VN_CONFIG,
  DEFAULT_PERFORMANCE_CONFIG,
} from '@shared/constants';
import { sanitizeForLogging } from '@shared/utils';
import { AdapterRegistry } from './adapters';
import LMStudioAdapter from './adapters/lmstudio-adapter';
import OllamaAdapter from './adapters/ollama-adapter';
import { ResourceMonitor } from './adapters/local-llm-manager';
import { isNativeAgentKind, ProviderManager } from './adapters/provider-manager';
import { NATIVE_AGENT_KINDS, NativeAgentsService } from './native-agents/native-agents-service';
import { ProviderQuotaService } from './quotas/quota-service';
import { readQuota } from './quotas/quota-readers';
import {
  createWorkstationHost,
  nativeImageConverter,
  browserImageDecoder,
  type WorkstationHost,
} from './workstations/workstation-host';
import { WindowsLiveCapture } from './workstations/window-capture';
import { NativeSessionAdoption } from './native-agents/native-session-adoption';
import { NativeSessionsService } from './native-agents/native-sessions-service';
import { PreferencesService } from './config/preferences-service';
import { AgentIPCHandlers } from './ipc/handlers';
import { AGENT_IPC_CHANNELS } from './ipc/channels';
import { readVNAttachmentPreview } from './ipc/attachment-preview';
import { EventBus } from './events/event-bus';
import { DedupManager } from './events/dedup-manager';
import { HeartbeatMonitor } from './events/heartbeat-monitor';
import { StateRecoveryManager } from './events/state-recovery';
import { UsageTracker } from './events/usage-tracker';
import { MansionRuntime } from './runtime/mansion-runtime';
import { CharacterMemoryService } from './memory/character-memory-service';
import { LocalBridgeServer } from './bridge/local-bridge-server';
import { StructuredLogger } from './observability/structured-logger';
import { MansionDatabase, type StoredConversationMessage } from './persistence/database';
import { HandoffManager } from './orchestration/handoff-manager';
import {
  OrchestratorEngine,
  type OrchestratorExecutionSessionContext,
} from './orchestration/orchestrator-engine';
import { OperationsSupervisor } from './operations/operations-supervisor';
import { OrganizationService } from './orchestration/organization-service';
import { BlueprintService } from './blueprint/blueprint-service';
import { ChannelService } from './channels/channel-service';
import { ChannelWorkspaceManager } from './channels/channel-workspace';
import { seedVideoProductionRoles } from './farm/video-roles';
import { probeFarmTools } from './farm-tools/tool-probe';
import { FarmMediaService } from './farm/media-service';
import { ChromeCdpDriver, findChrome } from './farm/chrome-cdp-driver';
import { NanoBananaWebTool } from './farm/nanobanana-web';
import { createFarmDeliverableProcessor } from './farm/deliverable-processor';
import { FarmToolPathsStore, type FarmToolPaths } from './farm/tool-paths';
import { PersonalityService } from './orchestration/personality-service';
import { ScheduleManager } from './orchestration/schedule-manager';
import { createCeoRoutes } from './blueprint/ceo-routes';
import { AgendaService } from './orchestration/agenda-service';
import { ApprovalManager } from './security/approval-manager';
import { ceoVerdictToDecision, evaluateApprovalAsCeo } from './security/ceo-approval-gate';
import { resolveOperationsPolicy } from './operations/operations-policy';
import { PathValidator } from './security/path-validator';
import { PermissionManager, type PermissionProfileUpdate } from './security/permission-manager';
import { SecretsManager } from './security/secrets-manager';
import { StoreService } from './store/store-service';
import { ensureAppDirectories, resolveAppPaths, type AppPaths } from './runtime/app-paths';
import { readWorkspaceConfig } from './runtime/workspace-config';
import { SharedLibrary } from './library/shared-library';
import { DependencyService } from './dependencies/dependency-service';
import { GodotProcessManager, resolveGodotRuntime } from './runtime/godot-process-manager';
import { migrateLegacyGodotUserData } from './runtime/godot-user-data';
import { BackupService } from './backup/backup-service';
import { UpdateService, type UpdaterLike } from './update/update-service';
import { DesktopServices } from './system/desktop-services';
import { openExternalApp, type ExternalAppsContext } from './system/external-apps';

// ============================================================================
// Global State
// ============================================================================

let mainWindow: BrowserWindow | null = null;
let centralWindow: BrowserWindow | null = null;
let config: AppConfig;
let isQuitting = false;
let shutdownCompleted = false;
let logger: StructuredLogger;
let database: MansionDatabase;
let secretsManager: SecretsManager;
let adapterRegistry: AdapterRegistry;
let eventBus: EventBus;
let usageTracker: UsageTracker;
let approvalManager: ApprovalManager;
let permissionManager: PermissionManager;
let organizationService: OrganizationService;
let personalityService: PersonalityService;
let providerManager: ProviderManager;
let nativeAgents: NativeAgentsService;
let providerQuotas: ProviderQuotaService | null = null;
let workstationHost: WorkstationHost | null = null;
let nativeSessions: NativeSessionsService;
let nativeAdoption: NativeSessionAdoption;
let storeService: StoreService;
let preferencesService: PreferencesService;
let handoffManager: HandoffManager;
let orchestratorEngine: OrchestratorEngine;
let operationsSupervisor: OperationsSupervisor | null = null;
let channelService: ChannelService;
let blueprintService: BlueprintService;
let farmToolPaths: FarmToolPathsStore;
/** Dedicated Chrome profile for Nano Banana; the Master signs in himself (FARM-E7). */
let nanoBananaProfileDir = '';
let nanoBananaDriver: ChromeCdpDriver | null = null;
let scheduleManager: ScheduleManager | null = null;
let agendaService: AgendaService | null = null;
let agentIPCHandlers: AgentIPCHandlers;
let mansionRuntime: MansionRuntime | null = null;
/** Execution sessions announced before the runtime started (OBS-ACTIVITY-01) */
const pendingExecutionSessions: OrchestratorExecutionSessionContext[] = [];
let bridgeServer: LocalBridgeServer | null = null;

const isHeadlessMode =
  process.argv.includes('--headless') ||
  process.argv.includes('--backend-only') ||
  process.env.AI_MANSION_HEADLESS === '1';

/**
 * Client mode:
 *  - 'godot'    : Electron runs the backend and supervises the Godot 3D client (installed default)
 *  - 'electron' : Electron window with the React/Phaser mansion (dev default, fallback)
 *  - 'headless' : backend only; the Godot client is started externally (scripts/launch-mansion.ps1)
 */
type ClientMode = 'godot' | 'electron' | 'headless';
function resolveClientMode(): ClientMode {
  if (isHeadlessMode) return 'headless';
  const env = process.env.AI_MANSION_CLIENT?.trim().toLowerCase();
  if (process.argv.includes('--electron-ui') || env === 'electron') return 'electron';
  if (process.argv.includes('--godot') || env === 'godot') return 'godot';
  return app.isPackaged ? 'godot' : 'electron';
}
const clientMode: ClientMode = resolveClientMode();
/** True while the Electron main window is the primary UI (electron mode or Godot fallback). */
let electronWindowIsPrimary = clientMode === 'electron';

/**
 * Folder of the main bundle (dist/main), where preload.js lives next to ../renderer. Since the
 * main bundle is code-split (a7ce7b8), this file runs from dist/main/chunks/, so a bare
 * `__dirname` pointed the windows at dist/main/chunks/preload.js and dist/main/renderer/ — both
 * missing: the Central opened as a blank error page with no `window.aiMansion`.
 */
const MAIN_DIST_DIR = basename(__dirname) === 'chunks' ? dirname(__dirname) : __dirname;
const RENDERER_DIR = join(MAIN_DIST_DIR, '..', 'renderer');
const PRELOAD_PATH = join(MAIN_DIST_DIR, 'preload.js');

/** Windows gives no answer when the Documents folder is missing; the app must still open. */
function documentsFolder(): string {
  try {
    return app.getPath('documents');
  } catch {
    return join(app.getPath('home'), 'Documents');
  }
}

const appPaths: AppPaths = resolveAppPaths({
  isPackaged: app.isPackaged,
  appDataDir: app.getPath('appData'),
  documentsDir: documentsFolder(),
  resourcesPath: process.resourcesPath,
});
app.setPath('userData', appPaths.userData);
const sharedLibrary = new SharedLibrary(appPaths.libraryDir);
let godotManager: GodotProcessManager | null = null;
let backupService: BackupService;
let updateService: UpdateService;
let desktopServices: DesktopServices;
/** Set once services were stopped for an update install; skips the normal quit path. */
let preparedForUpdate = false;

const UPDATE_FEED_LABEL = 'github: Pisho777/AI-Mansion';

const gotSingleInstanceLock = process.env.NODE_ENV === 'test' || app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      return;
    }
    if (godotManager && godotManager.getStatus().state === 'stopped') {
      godotManager.restart();
      return;
    }
    centralUiController.openCentral();
  });
}

const allowCompanionWindow =
  !process.argv.includes('--no-ui') &&
  process.env.AI_MANSION_NO_UI !== '1' &&
  process.env.NODE_ENV !== 'test';

let centralState: CentralWindowState = {
  open: false,
  companionHostAvailable: clientMode === 'electron' || allowCompanionWindow,
};

// ============================================================================
// Security: Context Isolation & CSP
// ============================================================================

app.commandLine.appendSwitch('disable-features', 'OutOfBlinkCors');
app.commandLine.appendSwitch('enable-features', 'WebContentsForceDark');

// ============================================================================
// App Lifecycle
// ============================================================================

void app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  // 1-2. Directories and configuration
  ensureAppDirectories(appPaths);
  await initializeConfig();

  // Create main window only when Electron is the primary UI
  if (electronWindowIsPrimary) {
    createMainWindow();
  }

  // Initialize event bus
  eventBus = new EventBus();

  // Initialize usage tracker
  usageTracker = new UsageTracker(eventBus);

  // Register IPC handlers
  registerIPCHandlers();

  // App protocol handlers
  setupProtocolHandlers();

  // Start background services
  startBackgroundServices();

  app.on('activate', () => {
    if (electronWindowIsPrimary && BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (!electronWindowIsPrimary) {
    // Godot (or an external client) is the primary UI; closing the Central keeps the app alive.
    return;
  }
  if (!isQuitting && process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', event => {
  if (shutdownCompleted) {
    return;
  }
  isQuitting = true;
  event.preventDefault();
  void shutdownBackgroundServices().finally(() => {
    shutdownCompleted = true;
    app.quit();
  });
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    if (!isQuitting) {
      app.quit();
    }
  });
}

// ============================================================================
// Configuration Management
// ============================================================================

async function initializeConfig(): Promise<void> {
  const configDir = appPaths.configDir;
  const configPath = join(configDir, 'settings.json');

  // Default config
  const defaultConfig: AppConfig = {
    version: app.getVersion(),
    window: DEFAULT_WINDOW_CONFIG,
    mansion: DEFAULT_MANSION_CONFIG,
    agents: {
      mock: {
        id: 'mock',
        name: 'Mock Agent',
        enabled: true,
        mock: { latencyMs: 10 },
      },
    },
    security: DEFAULT_SECURITY_CONFIG,
    vn: DEFAULT_VN_CONFIG,
    performance: DEFAULT_PERFORMANCE_CONFIG,
  };

  if (existsSync(configPath)) {
    try {
      const fileConfig = JSON.parse(await readFile(configPath)) as Partial<AppConfig>;
      config = mergeDeep(defaultConfig, fileConfig);
      config.version = app.getVersion();
    } catch (err) {
      // Keep the unreadable file for diagnosis instead of overwriting the user's settings.
      const { copyFile } = await import('node:fs/promises');
      await copyFile(configPath, `${configPath}.corrupt-${Date.now()}`).catch(() => undefined);
      console.error('Config file unreadable, using defaults:', err);
      config = defaultConfig;
    }
  } else {
    config = defaultConfig;
    await writeConfig(config);
  }

  // Validate with Zod
  const result = appConfigSchema.safeParse(config);
  if (!result.success) {
    console.error('Config validation failed:', result.error);
    config = defaultConfig;
  }
}

function mergeDeep<T extends object>(target: T, source: Partial<T>): T {
  const result = { ...target } as Record<string, unknown>;
  for (const key of Object.keys(source)) {
    const srcVal = source[key as keyof T];
    const tgtVal = target[key as keyof T];
    if (
      srcVal !== null &&
      typeof srcVal === 'object' &&
      !Array.isArray(srcVal) &&
      tgtVal !== null &&
      typeof tgtVal === 'object' &&
      !Array.isArray(tgtVal)
    ) {
      result[key] = mergeDeep(tgtVal as Record<string, unknown>, srcVal as Record<string, unknown>);
    } else if (srcVal !== undefined) {
      result[key] = srcVal;
    }
  }
  return result as T;
}

async function readFile(filePath: string): Promise<string> {
  const { readFile } = await import('node:fs/promises');
  return readFile(filePath, 'utf-8');
}

async function writeConfig(config: AppConfig): Promise<void> {
  const { writeFile, rename } = await import('node:fs/promises');
  const configPath = join(appPaths.configDir, 'settings.json');
  // Atomic write: a crash mid-write never leaves a truncated settings.json behind.
  const tmpPath = `${configPath}.tmp`;
  await writeFile(tmpPath, JSON.stringify(config, null, 2), 'utf-8');
  await rename(tmpPath, configPath);
}

// ============================================================================
// Main Window Creation
// ============================================================================

function createMainWindow(): void {
  const { width, height, minWidth, minHeight, fullscreen, resizable, title, icon } = config.window;

  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth,
    minHeight,
    fullscreen,
    resizable,
    title,
    icon: join(RENDERER_DIR, icon),
    show: false,
    backgroundColor: '#1a1a2e',
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      spellcheck: false,
    },
  });

  // Load renderer
  if (process.env.NODE_ENV === 'development') {
    void mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    void mainWindow.loadFile(join(RENDERER_DIR, 'index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Handle external links
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
}

function broadcastToRenderers(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
  if (centralWindow && !centralWindow.isDestroyed()) {
    centralWindow.webContents.send(channel, payload);
  }
}

function requireWorkstations(): WorkstationHost {
  if (!workstationHost) throw new Error('Estações de trabalho ainda não disponíveis');
  return workstationHost;
}

function requireQuotas(): ProviderQuotaService {
  if (!providerQuotas) throw new Error('Cotas ainda não disponíveis');
  return providerQuotas;
}

function nativeAgentKindArg(raw: unknown): NativeAgentKind {
  const kind = NATIVE_AGENT_KINDS.find(k => k === raw);
  if (!kind) throw new Error('Agente desconhecido');
  return kind;
}

let centralBoundsTimer: ReturnType<typeof setTimeout> | null = null;

function getCentralPhysicalBounds(win: BrowserWindow | null): CentralWindowBounds | null {
  if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) {
    return null;
  }
  const dip = win.getBounds();
  if (process.platform === 'win32') {
    const phys = screen.dipToScreenRect(win, dip);
    return {
      x: Math.round(phys.x),
      y: Math.round(phys.y),
      width: Math.round(phys.width),
      height: Math.round(phys.height),
    };
  }
  const scale = screen.getDisplayMatching(dip).scaleFactor || 1;
  return {
    x: Math.round(dip.x * scale),
    y: Math.round(dip.y * scale),
    width: Math.round(dip.width * scale),
    height: Math.round(dip.height * scale),
  };
}

function flushCentralBoundsUpdate(): void {
  if (!centralState.open) return;
  const win = centralWindow && !centralWindow.isDestroyed() ? centralWindow : null;
  const visible = Boolean(win && win.isVisible() && !win.isMinimized());
  const bounds = visible ? getCentralPhysicalBounds(win) : null;
  centralState = {
    ...centralState,
    visible,
    bounds,
  };
  mansionRuntime?.notifyCentralBoundsChanged(centralState);
}

function emitCentralBoundsUpdate(immediate = false): void {
  if (centralBoundsTimer !== null) {
    clearTimeout(centralBoundsTimer);
    centralBoundsTimer = null;
  }
  if (!centralState.open) return;
  if (immediate) {
    flushCentralBoundsUpdate();
    return;
  }
  centralBoundsTimer = setTimeout(() => {
    centralBoundsTimer = null;
    flushCentralBoundsUpdate();
  }, 30);
}

function ensureCompanionCentralWindow(): BrowserWindow | null {
  if (!allowCompanionWindow || !app.isReady()) return null;
  if (centralWindow && !centralWindow.isDestroyed()) {
    return centralWindow;
  }

  centralWindow = new BrowserWindow({
    width: Math.min(1480, config.window.width),
    height: Math.min(920, config.window.height),
    minWidth: 1120,
    minHeight: 700,
    title: 'AI MANSION — Central do Master',
    show: false,
    transparent: true,
    frame: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      spellcheck: false,
    },
  });

  if (process.env.NODE_ENV === 'development') {
    void centralWindow.loadURL('http://localhost:5173/?mode=central');
  } else {
    void centralWindow.loadFile(join(RENDERER_DIR, 'index.html'), {
      query: { mode: 'central' },
    });
  }

  centralWindow.on('move', () => emitCentralBoundsUpdate(false));
  centralWindow.on('resize', () => emitCentralBoundsUpdate(false));
  centralWindow.on('show', () => emitCentralBoundsUpdate(true));
  centralWindow.on('restore', () => emitCentralBoundsUpdate(true));
  centralWindow.on('hide', () => emitCentralBoundsUpdate(true));
  centralWindow.on('minimize', () => emitCentralBoundsUpdate(true));

  centralWindow.on('close', event => {
    if (!isQuitting) {
      event.preventDefault();
      mansionRuntime?.closeCentralUi();
    }
  });

  centralWindow.on('closed', () => {
    if (centralBoundsTimer !== null) {
      clearTimeout(centralBoundsTimer);
      centralBoundsTimer = null;
    }
    centralWindow = null;
  });

  centralWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  return centralWindow;
}

/**
 * Brings a window in front of the Godot client. Godot is another process and holds the
 * foreground, so Windows' focus-steal lock lets a plain show()/focus() only flash the taskbar
 * (UNI-E2). A brief always-on-top raise is the supported way past it; it is released at once.
 */
function bringWindowToFront(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.moveTop();
  win.focus();
  win.webContents.focus();
  setTimeout(() => {
    if (!win.isDestroyed()) win.setAlwaysOnTop(false);
  }, 150);
}

function isCentralInFront(): boolean {
  const win =
    centralWindow && !centralWindow.isDestroyed()
      ? centralWindow
      : mainWindow && !mainWindow.isDestroyed()
        ? mainWindow
        : null;
  return Boolean(win?.isVisible() && !win.isMinimized() && win.isFocused());
}

const centralUiController = {
  openCentral(initialTab?: string, initialAgentId?: string): CentralWindowState {
    if (mainWindow && !mainWindow.isDestroyed()) {
      centralState = {
        open: true,
        initialTab,
        initialAgentId,
        companionHostAvailable: true,
      };
      bringWindowToFront(mainWindow);
      mainWindow.webContents.send('ui:centralState', centralState);
      return centralState;
    }

    if (!allowCompanionWindow) {
      centralState = {
        open: false,
        initialTab,
        initialAgentId,
        companionHostAvailable: false,
      };
      return centralState;
    }

    const win = ensureCompanionCentralWindow();
    if (!win) {
      centralState = { open: false, companionHostAvailable: false };
      return centralState;
    }

    centralState = {
      open: true,
      initialTab,
      initialAgentId,
      companionHostAvailable: true,
    };

    const dispatchState = () => {
      if (!win.isDestroyed()) {
        win.webContents.send('ui:centralState', centralState);
      }
    };

    if (win.webContents.isLoading()) {
      win.webContents.once('did-finish-load', () => {
        dispatchState();
        bringWindowToFront(win);
        emitCentralBoundsUpdate(true);
      });
    } else {
      dispatchState();
      bringWindowToFront(win);
      const visible = !win.isDestroyed() && win.isVisible() && !win.isMinimized();
      centralState = {
        ...centralState,
        visible,
        bounds: visible ? getCentralPhysicalBounds(win) : null,
      };
    }

    return centralState;
  },

  closeCentral(): CentralWindowState {
    if (centralBoundsTimer !== null) {
      clearTimeout(centralBoundsTimer);
      centralBoundsTimer = null;
    }
    centralState = {
      ...centralState,
      open: false,
      visible: false,
      bounds: null,
      companionHostAvailable:
        Boolean(mainWindow && !mainWindow.isDestroyed()) || allowCompanionWindow,
    };
    if (centralWindow && !centralWindow.isDestroyed()) {
      centralWindow.hide();
    }
    broadcastToRenderers('ui:centralState', centralState);
    return centralState;
  },

  toggleCentral(initialTab?: string, initialAgentId?: string): CentralWindowState {
    // Open but hidden behind Godot (or minimized): the click means "show it", not "close it".
    if (centralState.open && isCentralInFront()) {
      return this.closeCentral();
    }
    return this.openCentral(initialTab, initialAgentId);
  },

  getState(): CentralWindowState {
    if (centralWindow && !centralWindow.isDestroyed()) {
      const visible = centralWindow.isVisible() && !centralWindow.isMinimized();
      centralState = {
        ...centralState,
        visible,
        bounds: visible ? getCentralPhysicalBounds(centralWindow) : null,
      };
    }
    return centralState;
  },
};

// ============================================================================
// IPC Handlers Registration
// ============================================================================

function registerIPCHandlers(): void {
  // Character management
  ipcMain.handle('character:list', handleCharacterList);
  ipcMain.handle('character:get', handleCharacterGet);
  ipcMain.handle('character:create', handleCharacterCreate);
  ipcMain.handle('character:update', handleCharacterUpdate);
  ipcMain.handle('character:delete', handleCharacterDelete);
  // Individual pause (F12-CTL-005) and multi-character message (F12-CTL-002)
  const runtimeCall = async <T>(fn: (rt: MansionRuntime) => T | Promise<T>) => {
    const rt = maybe(mansionRuntime);
    if (!rt) return { ok: false, error: 'Runtime indisponível' };
    try {
      return await fn(rt);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
  ipcMain.handle('character:pause', (_e, characterId: string, reason?: string) =>
    runtimeCall(rt => rt.pauseCharacter(String(characterId), reason ? String(reason) : undefined))
  );
  ipcMain.handle('character:resume', (_e, characterId: string) =>
    runtimeCall(rt => rt.resumeCharacter(String(characterId)))
  );
  ipcMain.handle('character:paused', () =>
    runtimeCall(rt =>
      rt
        .listCharacters()
        .filter(c => c.paused)
        .map(c => c.id)
    )
  );
  ipcMain.handle('message:broadcast', (_e, characterIds: unknown, content: unknown) =>
    runtimeCall(rt =>
      rt.broadcastMessage({
        characterIds: Array.isArray(characterIds) ? characterIds.map(String) : [],
        content: typeof content === 'string' ? content.slice(0, 20_000) : '',
      })
    )
  );

  // Agent management
  ipcMain.handle('agent:list', handleAgentList);
  ipcMain.handle('agent:get', handleAgentGet);
  ipcMain.handle('agent:health', handleAgentHealth);
  ipcMain.handle('agent:sendMessage', handleAgentSendMessage);
  ipcMain.handle('agent:resolveApproval', handleAgentResolveApproval);
  ipcMain.handle('agent:cancelTurn', handleAgentCancelTurn);
  ipcMain.handle('agent:reconnect', handleAgentReconnect);
  ipcMain.handle('usage:list', handleUsageList);
  ipcMain.handle('usage:aggregate', handleUsageAggregate);
  ipcMain.handle('usage:summary', (_e, filters?: UsageFilterParams) =>
    usageTracker.getMonitoringSummary(filters ?? {})
  );
  ipcMain.handle('usage:saveLimit', (_e, rawInput: unknown) => {
    const parsed = usageLimitInputSchema.parse(rawInput);
    return usageTracker.saveLimit({
      id: parsed.id ?? `ulim_${Date.now()}`,
      scopeType: parsed.scopeType,
      targetId: parsed.targetId,
      dailyTokenLimit: parsed.dailyTokenLimit,
      monthlyTokenLimit: parsed.monthlyTokenLimit,
      dailyRequestLimit: parsed.dailyRequestLimit,
      monthlyBudgetUsd: parsed.monthlyBudgetUsd,
      alertThresholdPct: parsed.alertThresholdPct,
      onLimitAction: parsed.onLimitAction,
      masterOverrideUntil: parsed.masterOverrideUntil,
      active: parsed.active,
    });
  });
  ipcMain.handle('usage:deleteLimit', (_e, id: string) => usageTracker.deleteLimit(id));
  ipcMain.handle('usage:grantOverride', (_e, payload: { limitId: string; durationMs?: number }) =>
    usageTracker.grantOverride(payload.limitId, payload.durationMs)
  );
  ipcMain.handle('usage:savePricing', (_e, rawInput: unknown) => {
    const parsed = providerPricingInputSchema.parse(rawInput);
    return usageTracker.savePricingRule({
      id: parsed.id ?? `price_${parsed.providerId}_${Date.now()}`,
      providerId: parsed.providerId,
      modelPattern: parsed.modelPattern,
      inputPer1mUsd: parsed.inputPer1mUsd,
      outputPer1mUsd: parsed.outputPer1mUsd,
    });
  });

  // Personalities (Social only — decoupled from Cargo)
  ipcMain.handle('personality:list', () => personalityService.listPersonalities());
  ipcMain.handle(
    'personality:get',
    (_e, lookup: { id?: string; agentProfileId?: string; characterId?: string }) =>
      personalityService.getForAgent(lookup)
  );
  ipcMain.handle('personality:save', (_e, input: AgentPersonalityInput) =>
    personalityService.savePersonality(input)
  );
  ipcMain.handle('personality:listTemplates', () => personalityService.listTemplates());
  ipcMain.handle('personality:saveTemplate', (_e, input: PersonalityTemplateInput) =>
    personalityService.saveTemplate(input)
  );
  ipcMain.handle('personality:deleteTemplate', (_e, id: string) =>
    personalityService.deleteTemplate(id)
  );

  // Providers & Masked Credentials (DPAPI SecretsManager backed)
  ipcMain.handle('provider:catalog', () => providerManager.getProviderCatalog());
  ipcMain.handle('provider:list', () => providerManager.listProviders());
  ipcMain.handle('provider:save', (_e, input: ProviderConfigInput) =>
    providerManager.saveProvider(input)
  );
  ipcMain.handle('provider:dependents', (_e, id: string) =>
    providerManager.getProviderDependents(id)
  );
  ipcMain.handle('provider:delete', (_e, id: string, force?: boolean) =>
    providerManager.deleteProvider(id, Boolean(force))
  );
  ipcMain.handle('provider:test', (_e, id: string) => providerManager.testProvider(id));
  ipcMain.handle('provider:clearKey', (_e, id: string) => providerManager.clearProviderKey(id));
  ipcMain.handle('provider:refreshModels', (_e, id: string) =>
    providerManager.refreshProviderModels(id)
  );
  ipcMain.handle('provider:listModels', () => providerManager.listAllModels());
  ipcMain.handle('provider:refreshQuota', (_e, id: string) =>
    providerManager.queryProviderQuota(id, usageTracker)
  );
  ipcMain.handle('provider:refreshAll', () => providerManager.refreshAllProviders(usageTracker));
  ipcMain.handle('provider:authFlow', (_e, id: string) => providerManager.launchProviderAuth(id));
  ipcMain.handle('nativeAgents:list', () => nativeAgents.list());
  ipcMain.handle('nativeAgents:authorize', (_e, kind: unknown) =>
    nativeAgents.authorize(nativeAgentKindArg(kind))
  );
  ipcMain.handle('nativeAgents:revoke', (_e, kind: unknown) =>
    nativeAgents.revoke(nativeAgentKindArg(kind))
  );
  ipcMain.handle('nativeAgents:login', (_e, kind: unknown) =>
    nativeAgents.startLogin(nativeAgentKindArg(kind))
  );
  ipcMain.handle('nativeAgents:loginCode', (_e, kind: unknown, code: unknown) =>
    nativeAgents.submitLoginCode(nativeAgentKindArg(kind), typeof code === 'string' ? code : '')
  );
  ipcMain.handle('nativeAgents:openLoginPage', (_e, kind: unknown) =>
    nativeAgents.reopenLoginPage(nativeAgentKindArg(kind))
  );
  ipcMain.handle('nativeAgents:install', (_e, kind: unknown) =>
    nativeAgents.install(nativeAgentKindArg(kind))
  );
  ipcMain.handle('nativeAgents:quota', (_e, kind: unknown) =>
    requireQuotas().compactWindows(nativeAgentKindArg(kind))
  );
  ipcMain.handle('quotas:overview', () => requireQuotas().overview());
  ipcMain.handle('quotas:refresh', (_e, accountKey: unknown) =>
    requireQuotas().refresh(quotaAccountKeySchema.parse(accountKey))
  );
  ipcMain.handle('quotas:refreshAll', () => requireQuotas().refreshAll());
  ipcMain.handle('workstations:settings', () => requireWorkstations().getSettings());
  ipcMain.handle('workstations:updatePreferences', (_e, patch: unknown) =>
    requireWorkstations().updatePreferences(
      patch && typeof patch === 'object' ? (patch as Record<string, unknown>) : {}
    )
  );
  ipcMain.handle('workstations:syncWallpaperEngine', () =>
    requireWorkstations().syncWallpaperEngine()
  );
  ipcMain.handle('workstations:refreshLocal', () => requireWorkstations().refreshLocalFolder());
  ipcMain.handle('workstations:redistribute', () => requireWorkstations().redistribute());
  ipcMain.handle('workstations:restoreDefaults', () => requireWorkstations().restoreDefaults());
  ipcMain.handle('workstations:stopCapture', () => {
    requireWorkstations().stopAllCapture();
    return requireWorkstations().getSettings();
  });
  ipcMain.handle('workstations:openLocalFolder', async () => {
    const err = await shell.openPath(requireWorkstations().wallpapers.localFolder);
    return err === '';
  });
  ipcMain.handle('nativeAgents:sessions', (_e, kind: unknown) =>
    nativeSessions.list(nativeAgentKindArg(kind))
  );
  ipcMain.handle('nativeAgents:inspectSession', (_e, kind: unknown, id: unknown) =>
    nativeSessions.inspect(nativeAgentKindArg(kind), String(id))
  );
  ipcMain.handle(
    'nativeAgents:continueSession',
    async (_e, rawKind: unknown, id: unknown, copy: unknown) => {
      const kind = nativeAgentKindArg(rawKind);
      if (copy === true) return nativeAdoption.adopt(await nativeSessions.copy(kind, String(id)));
      return (
        nativeAdoption.find(kind, String(id)) ??
        nativeAdoption.adopt(await nativeSessions.inspect(kind, String(id)))
      );
    }
  );
  ipcMain.handle('nativeAgents:cancelLogin', (_e, kind: unknown) =>
    nativeAgents.cancelLogin(nativeAgentKindArg(kind))
  );
  ipcMain.handle('provider:bindAgent', (_e, input: AgentProviderBindingInput) =>
    providerManager.bindAgentToProvider(input)
  );

  // ADR-012 — conversations through the runtime (same path as the Godot bridge), so the
  // Central can pick the operational agent, chat, cancel and read the persisted history.
  const requireRuntime = (): MansionRuntime => {
    if (!mansionRuntime) throw new Error('Runtime ainda não iniciado');
    return mansionRuntime;
  };
  const sessionIdArg = (raw: unknown): string => {
    if (typeof raw !== 'string' || raw.trim().length === 0 || raw.length > 128) {
      throw new Error('sessionId inválido');
    }
    return raw.trim();
  };
  ipcMain.handle('conversation:agents', () => mansionRuntime?.listOperationalAgents() ?? []);
  ipcMain.handle('conversation:sessions', (_e, characterId?: unknown) =>
    requireRuntime().listSessions(typeof characterId === 'string' ? characterId : undefined, 50)
  );
  ipcMain.handle('conversation:activeSessions', () => mansionRuntime?.listActiveSessions() ?? []);
  // OBS-ACTIVITY-01 — agent activity timeline (read-only)
  ipcMain.handle(
    'activity:list',
    (_e, raw: unknown) =>
      mansionRuntime?.listActivity(agentActivityQuerySchema.parse(raw ?? {})) ?? {
        events: [],
        latestSequence: 0,
      }
  );
  ipcMain.handle('activity:summary', (_e, raw: unknown) => {
    const target = activitySummaryTargetSchema.parse(raw ?? {});
    return mansionRuntime?.getActivitySummary(target) ?? null;
  });
  ipcMain.handle('conversation:createSession', (_e, raw: unknown) =>
    requireRuntime().createSession(createSessionRequestSchema.parse(raw))
  );
  ipcMain.handle('conversation:setAgent', (_e, sessionId: unknown, raw: unknown) =>
    requireRuntime().setSessionAgent(
      sessionIdArg(sessionId),
      setSessionAgentRequestSchema.parse(raw).agentProfileId
    )
  );
  ipcMain.handle('conversation:send', (_e, sessionId: unknown, raw: unknown) =>
    requireRuntime().sendConversationMessage(
      sessionIdArg(sessionId),
      sendConversationMessageRequestSchema.parse(raw)
    )
  );
  ipcMain.handle('conversation:cancel', (_e, sessionId: unknown) =>
    requireRuntime().cancelSessionTurn(sessionIdArg(sessionId))
  );
  ipcMain.handle('conversation:messages', (_e, sessionId: unknown) =>
    requireRuntime().getSessionMessages(sessionIdArg(sessionId), 200)
  );
  ipcMain.handle(IPC_CHANNELS.AGENT_CHAT_LOCATE, (_e, raw: unknown) =>
    agentIPCHandlers.locateInWorld(raw)
  );

  // Store & Shared Catalog
  ipcMain.handle('store:snapshot', () => storeService.getSnapshot());
  ipcMain.handle('store:purchase', (_e, rawInput: unknown) => {
    const parsed = storePurchaseInputSchema.parse(rawInput);
    return mansionRuntime
      ? mansionRuntime.purchaseStoreItem(parsed.itemId, parsed.quantity)
      : storeService.purchaseItem(parsed.itemId, parsed.quantity);
  });
  ipcMain.handle('store:syncInstalled', (_e, rawInput: unknown) => {
    const parsed = storeInstallSyncSchema.parse(rawInput);
    return mansionRuntime
      ? mansionRuntime.syncStoreInstalledCounts(parsed.installedCounts)
      : storeService.syncInstalledCounts(parsed.installedCounts);
  });

  // Preferences & Safe Shutdown
  ipcMain.handle('prefs:get', () => preferencesService.getPreferences());
  ipcMain.handle('prefs:update', (_e, patch: unknown) =>
    mansionRuntime
      ? mansionRuntime.updatePreferences(patch)
      : preferencesService.updatePreferences(patch)
  );
  ipcMain.handle('prefs:resetControls', () =>
    mansionRuntime ? mansionRuntime.resetControls() : preferencesService.resetControls()
  );
  ipcMain.handle('system:shutdownStatus', () =>
    mansionRuntime
      ? mansionRuntime.getShutdownStatus()
      : preferencesService.buildShutdownStatus({
          pendingApprovals: approvalManager.getPending(),
        })
  );
  ipcMain.handle('ui:centralClose', () =>
    mansionRuntime ? mansionRuntime.closeCentralUi() : centralUiController.closeCentral()
  );
  ipcMain.handle('ui:centralState', () =>
    mansionRuntime ? mansionRuntime.getCentralUiState() : centralUiController.getState()
  );

  // Session management
  ipcMain.handle('session:create', handleSessionCreate);
  ipcMain.handle('session:close', handleSessionClose);

  // Task management & Multi-Agent Orchestration
  ipcMain.handle('task:list', handleTaskList);
  ipcMain.handle('task:create', handleTaskCreate);
  ipcMain.handle('task:update', handleTaskUpdate);
  ipcMain.handle('task:cancel', handleTaskCancel);
  ipcMain.handle('orchestration:submitGoal', handleOrchestrationSubmitGoal);
  ipcMain.handle('orchestration:runTask', handleOrchestrationRunTask);
  ipcMain.handle('orchestration:reassignTask', handleOrchestrationReassignTask);
  ipcMain.handle('orchestration:reviewTask', handleOrchestrationReviewTask);
  ipcMain.handle('orchestration:status', handleOrchestrationStatus);
  ipcMain.handle('orchestration:listExecutions', handleOrchestrationListExecutions);
  ipcMain.handle('orchestration:listMessages', handleOrchestrationListMessages);
  ipcMain.handle('orchestration:listValidations', handleOrchestrationListValidations);
  ipcMain.handle('operations:status', () => operationsSupervisor?.getStatus() ?? null);
  ipcMain.handle('operations:listIncidents', () => operationsSupervisor?.listIncidents() ?? []);
  ipcMain.handle('operations:getContract', (_e, taskId: unknown) =>
    typeof taskId === 'string' ? (operationsSupervisor?.getContract(taskId) ?? null) : null
  );
  ipcMain.handle('operations:approveIncident', (_e, incidentId: unknown) =>
    typeof incidentId === 'string'
      ? (operationsSupervisor?.approveIncident(incidentId) ?? null)
      : null
  );

  // Organizational Structure, Prompts, Workflows, Projects, Reviews & Continuous Schedules
  registerOrganizationIPCHandlers();

  // Video Production Farm channels (ADR-013)
  registerFarmIPCHandlers();
  registerBlueprintIPCHandlers();

  // Conversations & Audit Logs
  ipcMain.handle('conversation:list', handleConversationList);
  ipcMain.handle('conversation:append', handleConversationAppend);
  ipcMain.handle('conversation:update', handleConversationUpdate);
  ipcMain.handle('conversation:clear', handleConversationClear);
  ipcMain.handle('vn:readAttachmentPreview', handleVNReadAttachmentPreview);
  ipcMain.handle('audit:list', handleAuditList);
  ipcMain.handle('agent:configureHermes', handleConfigureHermes);
  ipcMain.handle('agent:configureCodex', handleConfigureCodex);
  ipcMain.handle('agent:configureLocalLLM', handleConfigureLocalLLM);
  ipcMain.handle('agent:listLocalModels', handleListLocalModels);

  // Config
  ipcMain.handle('config:get', handleConfigGet);
  ipcMain.handle('config:set', handleConfigSet);

  // System
  ipcMain.handle('system:shutdown', handleSystemShutdown);
  ipcMain.handle('system:restart', handleSystemRestart);
  ipcMain.handle('system:openExternalApp', handleSystemOpenExternalApp);

  // VN Overlay
  ipcMain.on('vn:open', handleVNOpen);
  ipcMain.on('vn:close', handleVNClose);
  ipcMain.on('vn:message', handleVNMessage);

  // World events (from renderer)
  ipcMain.on('world:characterMoved', handleWorldCharacterMoved);
  ipcMain.on('world:characterStateChanged', handleWorldCharacterStateChanged);
}

// ============================================================================
// Handler Implementations (Stubs for Fase 1)
// ============================================================================

function handleCharacterList(): unknown[] {
  return database.listCharacters();
}

function handleCharacterGet(_event: Electron.IpcMainInvokeEvent, id: string): unknown {
  return database.getCharacter(id);
}

function handleCharacterCreate(
  _event: Electron.IpcMainInvokeEvent,
  data: Record<string, unknown>
): unknown {
  return database.createCharacter(data);
}

function handleCharacterUpdate(
  _event: Electron.IpcMainInvokeEvent,
  id: string,
  data: Record<string, unknown>
): unknown {
  return database.updateCharacter(id, data);
}

function handleCharacterDelete(_event: Electron.IpcMainInvokeEvent, id: string): boolean {
  return database.deleteCharacter(id);
}

function handleAgentList(): unknown[] {
  return agentIPCHandlers.listAgents();
}

function handleAgentGet(_event: Electron.IpcMainInvokeEvent, id: string): unknown {
  return agentIPCHandlers.getAgent(id);
}

function handleAgentHealth(_event: Electron.IpcMainInvokeEvent, id: string): Promise<unknown> {
  return agentIPCHandlers.checkHealth(id);
}

function handleAgentSendMessage(
  _event: Electron.IpcMainInvokeEvent,
  payload: {
    sessionId: string;
    message: string;
    options?: Record<string, unknown>;
    adapterId?: string;
  }
): Promise<unknown> {
  return agentIPCHandlers.sendMessage(payload);
}

function handleAgentResolveApproval(
  _event: Electron.IpcMainInvokeEvent,
  payload: {
    approvalId: string;
    decision: 'approve' | 'reject';
    reason?: string;
    adapterId?: string;
  }
): Promise<unknown> {
  return agentIPCHandlers.resolveApproval(payload);
}

function handleAgentCancelTurn(
  _event: Electron.IpcMainInvokeEvent,
  sessionId: string
): Promise<unknown> {
  return agentIPCHandlers.cancelTurn(sessionId);
}

function handleSessionCreate(
  _event: Electron.IpcMainInvokeEvent,
  data: Omit<SessionConfig, 'sessionId'> & { sessionId?: string; adapterId?: string }
): Promise<string> {
  const adapterId = data.adapterId ?? 'mock';
  return agentIPCHandlers.createSession(adapterId, data);
}

function handleSessionClose(_event: Electron.IpcMainInvokeEvent, sessionId: string): boolean {
  return agentIPCHandlers.closeSession(sessionId);
}

function handleTaskList(): unknown[] {
  return database.listTasks();
}

function handleTaskCreate(
  _event: Electron.IpcMainInvokeEvent,
  data: Record<string, unknown>
): unknown {
  return orchestratorEngine.createOrchestratedTask(data);
}

function handleTaskUpdate(
  _event: Electron.IpcMainInvokeEvent,
  id: string,
  data: Record<string, unknown>
): unknown {
  return database.updateTask(id, data);
}

function handleTaskCancel(_event: Electron.IpcMainInvokeEvent, id: string): Promise<boolean> {
  return orchestratorEngine.cancelTask(id);
}

function handleOrchestrationSubmitGoal(
  _event: Electron.IpcMainInvokeEvent,
  payload: {
    title: string;
    description: string;
    priority: 'low' | 'normal' | 'high' | 'critical';
    supervisorId?: string;
    supervisorProfileId?: string;
    departmentId?: string;
    projectId?: string;
    targetProfileId?: string;
    acceptanceCriteria?: string[];
    autoExecute?: boolean;
  }
): Promise<unknown> {
  return orchestratorEngine.submitGoal(payload);
}

function emitOrganizationUpdated(message = 'Estado organizacional atualizado'): void {
  mainWindow?.webContents.send('orchestration:event', {
    type: 'organization_updated',
    taskId: 'org',
    message,
    timestamp: Date.now(),
  });
  mansionRuntime?.publishOfficePresenceUpdated('organization_updated');
}

/** Blueprint Visual Organization: every write goes through BlueprintService.applyOperations. */
function registerBlueprintIPCHandlers(): void {
  ipcMain.handle('blueprint:scopes', () => blueprintService.listScopes());
  ipcMain.handle('blueprint:graph', (_e, scopeId: string, departmentId?: unknown) =>
    blueprintService.getGraph(
      scopeId,
      typeof departmentId === 'string' && departmentId ? departmentId : undefined
    )
  );
  ipcMain.handle('blueprint:workflowGraph', (_e, p: { scopeId: string; workflowId: string }) =>
    blueprintService.getWorkflowGraph(p.scopeId, p.workflowId)
  );
  // The renderer is always the Master. AI batches never come through IPC (stage E runs them
  // in the main process with their own actor and governance check).
  ipcMain.handle('blueprint:apply', (_e, request: BlueprintApplyRequest) => {
    const result = blueprintService.applyOperations(request, { type: 'master' });
    if (result.changes.length > 0) emitOrganizationUpdated('Blueprint atualizado');
    return result;
  });
  ipcMain.handle('blueprint:saveLayout', (_e, update: BlueprintLayoutUpdate) =>
    blueprintService.saveLayout(update)
  );
  ipcMain.handle('blueprint:versions', (_e, p: { scopeId: string; limit?: number }) =>
    blueprintService.listVersions(p.scopeId, p.limit)
  );
  ipcMain.handle(
    'blueprint:diff',
    (_e, p: { scopeId: string; fromVersionId: string; toVersionId?: string }) =>
      blueprintService.diffVersions(p.scopeId, p.fromVersionId, p.toVersionId)
  );
  ipcMain.handle('blueprint:restoreVersion', (_e, p: { scopeId: string; versionId: string }) => {
    const result = blueprintService.restoreVersion(p.scopeId, p.versionId);
    emitOrganizationUpdated('Versão da organização restaurada');
    return result;
  });
  ipcMain.handle(
    'blueprint:changes',
    (_e, p: { scopeId: string; batchId?: string; actorType?: 'master' | 'ai'; limit?: number }) =>
      blueprintService.listChanges(p.scopeId, p)
  );
  ipcMain.handle('blueprint:revert', (_e, p: { scopeId: string; batchId: string }) => {
    const result = blueprintService.revertBatch(p.scopeId, p.batchId);
    emitOrganizationUpdated('Alteração revertida');
    return result;
  });
  ipcMain.handle('blueprint:policy:get', (_e, scopeId: string) =>
    blueprintService.getPolicy(scopeId)
  );
  ipcMain.handle('blueprint:policy:save', (_e, input: unknown) => {
    const saved = blueprintService.savePolicy(input);
    emitOrganizationUpdated('Política da organização salva');
    return saved;
  });
}

function registerFarmIPCHandlers(): void {
  ipcMain.handle('farm:channels:list', (_e, includeArchived?: boolean) =>
    channelService.listChannels(includeArchived ?? true)
  );
  ipcMain.handle('farm:channels:get', (_e, channelId: string) =>
    channelService.getChannel(channelId)
  );
  ipcMain.handle('farm:channels:save', (_e, input: ChannelInput) => {
    const saved = channelService.saveChannel(input);
    emitOrganizationUpdated(`Canal "${saved.name}" salvo`);
    return saved;
  });
  ipcMain.handle(
    'farm:channels:setStatus',
    (_e, payload: { channelId: string; status: ChannelStatus }) =>
      channelService.setChannelStatus(payload.channelId, payload.status)
  );
  ipcMain.handle('farm:overview', () => channelService.getFarmOverview());
  ipcMain.handle(
    'farm:channels:openContent',
    (_e, payload: { channelId: string; reason: string }) =>
      // The Master is the person using Central; the access is audited by the service.
      channelService.getChannelContent({
        channelId: payload.channelId,
        requester: 'central',
        reason: payload.reason,
        grantedBy: 'master',
      })
  );
  ipcMain.handle('farm:team:list', (_e, channelId: string) => channelService.listTeam(channelId));
  ipcMain.handle(
    'farm:team:create',
    (_e, payload: { channelId: string; input: Omit<OrganizationalAgentInput, 'channelId'> }) => {
      const saved = channelService.createAgent(payload.channelId, payload.input);
      emitOrganizationUpdated(`Agente "${saved.name}" criado no canal`);
      return saved;
    }
  );
  ipcMain.handle(
    'farm:team:duplicate',
    (
      _e,
      payload: { channelId: string; profileId: string; name: string; targetChannelId?: string }
    ) => {
      const saved = channelService.duplicateAgent(payload.channelId, payload.profileId, {
        name: payload.name,
        targetChannelId: payload.targetChannelId,
      });
      emitOrganizationUpdated(`Agente "${saved.name}" duplicado`);
      return saved;
    }
  );
  ipcMain.handle(
    'farm:accounts:grant',
    (_e, payload: { channelId: string; providerConfigId: string }) =>
      channelService.grantAccount(payload.channelId, payload.providerConfigId)
  );
  ipcMain.handle(
    'farm:accounts:revoke',
    (_e, payload: { channelId: string; providerConfigId: string }) =>
      channelService.revokeAccount(payload.channelId, payload.providerConfigId)
  );
  ipcMain.handle('farm:tools:list', (_e, channelId: string) =>
    channelService.listChannelTools(channelId)
  );
  ipcMain.handle(
    'farm:tools:setGrant',
    (
      _e,
      payload: {
        channelId: string;
        toolId: string;
        enabled: boolean;
        config?: Record<string, string | number | boolean>;
      }
    ) =>
      channelService.setToolGrant(
        payload.channelId,
        payload.toolId,
        payload.enabled,
        payload.config
      )
  );
  ipcMain.handle('farm:tools:probe', () => {
    const paths = farmToolPaths.get();
    return probeFarmTools({
      ffmpegDir: paths.ffmpegDir,
      artcraftDir: paths.artcraftDir,
    });
  });
  ipcMain.handle('farm:tools:getPaths', () => farmToolPaths.get());
  ipcMain.handle('farm:image:openLogin', async () => {
    if (!findChrome()) throw new Error('Chrome ou Edge não encontrado nesta máquina.');
    // The automation browser must be closed so the Master's window owns the profile.
    await nanoBananaDriver?.close();
    nanoBananaDriver = null;
    await new ChromeCdpDriver({ profileDir: nanoBananaProfileDir }).openLoginWindow();
    return { closed: true };
  });
  ipcMain.handle('farm:image:status', async () => {
    nanoBananaDriver ??= new ChromeCdpDriver({ profileDir: nanoBananaProfileDir });
    return { state: await new NanoBananaWebTool({ driver: nanoBananaDriver }).status() };
  });
  ipcMain.handle('farm:tools:setPaths', (_e, input: Partial<FarmToolPaths>) =>
    farmToolPaths.save(input)
  );
  ipcMain.handle('farm:production:missingRoles', (_e, channelId: string) =>
    channelService.missingPipelineRoles(channelId)
  );
  ipcMain.handle(
    'farm:production:createPipeline',
    (_e, payload: { channelId: string; name?: string }) => {
      const wf = channelService.createProductionPipeline(payload.channelId, payload.name);
      emitOrganizationUpdated(`Pipeline "${wf.name}" criado no canal`);
      return wf;
    }
  );
  ipcMain.handle(
    'farm:production:start',
    (_e, payload: { channelId: string; name: string; objective: string; workflowId: string }) => {
      const project = channelService.createProductionProject(payload.channelId, payload);
      const run = orchestratorEngine.startProjectWorkflow({ projectId: project.id });
      emitOrganizationUpdated(`Produção "${project.name}" iniciada`);
      return run;
    }
  );
  ipcMain.handle('farm:knowledge:list', (_e, channelId: string) =>
    channelService.listKnowledge(channelId)
  );
  ipcMain.handle(
    'farm:knowledge:save',
    (_e, payload: { channelId: string; input: ChannelKnowledgeInput }) =>
      channelService.saveKnowledge(payload.channelId, payload.input)
  );
}

function registerOrganizationIPCHandlers(): void {
  ipcMain.handle('org:monitoring', () =>
    organizationService.getMonitoringSnapshot(orchestratorEngine.getActiveProfileLoad())
  );
  ipcMain.handle(AGENT_IPC_CHANNELS.ORG_GET_OFFICE_PRESENCE, () =>
    agentIPCHandlers.getOfficePresence()
  );
  ipcMain.handle(AGENT_IPC_CHANNELS.ORG_GET_OFFICE_CAPACITIES, () =>
    agentIPCHandlers.getOfficeCapacities()
  );
  ipcMain.handle(AGENT_IPC_CHANNELS.ORG_UPDATE_OFFICE_SPACE, (_e, config: unknown) => {
    const updated = agentIPCHandlers.updateOfficeSpace(config);
    emitOrganizationUpdated('Configuração espacial do escritório atualizada');
    return updated;
  });
  ipcMain.handle(AGENT_IPC_CHANNELS.ORG_ASSIGN_WORKSTATION, (_e, payload: unknown) => {
    const updated = agentIPCHandlers.assignWorkstation(payload);
    emitOrganizationUpdated(`Estação atribuída a "${updated.name}"`);
    return updated;
  });
  ipcMain.handle(AGENT_IPC_CHANNELS.ORG_AUTO_ASSIGN_WORKSTATIONS, (_e, channelId?: unknown) => {
    const updated = agentIPCHandlers.autoAssignWorkstations(channelId);
    if (updated.length > 0) {
      emitOrganizationUpdated(`${updated.length} estação(ões) atribuída(s) automaticamente`);
    }
    return updated;
  });
  ipcMain.handle('org:departments:list', (_e, includeInactive?: boolean) =>
    organizationService.listDepartments(includeInactive)
  );
  ipcMain.handle('org:departments:save', (_e, input: DepartmentInput) => {
    const saved = organizationService.saveDepartment(input);
    emitOrganizationUpdated(`Departamento "${saved.name}" salvo`);
    return saved;
  });
  ipcMain.handle('org:departments:setActive', (_e, payload: { id: string; active: boolean }) => {
    const updated = organizationService.setDepartmentActive(payload.id, payload.active);
    emitOrganizationUpdated();
    return updated;
  });
  ipcMain.handle('org:departments:delete', (_e, id: string) => {
    const removed = organizationService.deleteDepartment(id);
    if (removed) emitOrganizationUpdated();
    return removed;
  });

  ipcMain.handle('org:roles:list', (_e, includeInactive?: boolean) =>
    organizationService.listRoles(includeInactive)
  );
  ipcMain.handle('org:roles:save', (_e, input: OrganizationalRoleInput) => {
    const saved = organizationService.saveRole(input);
    emitOrganizationUpdated(`Cargo "${saved.name}" salvo`);
    return saved;
  });
  ipcMain.handle('org:roles:setActive', (_e, payload: { id: string; active: boolean }) => {
    const updated = organizationService.setRoleActive(payload.id, payload.active);
    emitOrganizationUpdated();
    return updated;
  });
  ipcMain.handle('org:roles:clone', (_e, payload: { id: string; newName?: string }) => {
    const cloned = organizationService.cloneRole(payload.id, payload.newName);
    emitOrganizationUpdated(`Cargo "${cloned.name}" clonado`);
    return cloned;
  });
  ipcMain.handle('org:roles:delete', (_e, id: string) => {
    const removed = organizationService.deleteRole(id);
    if (removed) emitOrganizationUpdated();
    return removed;
  });

  ipcMain.handle('org:agents:list', (_e, includeInactive?: boolean) =>
    organizationService.listAgentProfiles({ includeInactive })
  );
  ipcMain.handle(
    'org:agents:listStates',
    () =>
      organizationService.getMonitoringSnapshot(orchestratorEngine.getActiveProfileLoad())
        .agentProfiles
  );
  ipcMain.handle('org:agents:save', (_e, input: OrganizationalAgentInput) => {
    const saved = organizationService.saveAgentProfile(input);
    emitOrganizationUpdated(`Agente "${saved.name}" salvo`);
    return saved;
  });
  ipcMain.handle(
    'org:agents:setAvailability',
    (_e, payload: { id: string; availability: AgentAvailability }) => {
      const updated = organizationService.setAgentAvailability(payload.id, payload.availability);
      emitOrganizationUpdated();
      return updated;
    }
  );
  ipcMain.handle('org:agents:setActive', (_e, payload: { id: string; active: boolean }) => {
    const updated = organizationService.setAgentActive(payload.id, payload.active);
    emitOrganizationUpdated();
    return updated;
  });
  ipcMain.handle('org:agents:delete', (_e, id: string) => {
    const removed = organizationService.deleteAgentProfile(id);
    if (removed) emitOrganizationUpdated();
    return removed;
  });

  ipcMain.handle('org:prompts:list', (_e, payload?: { scope?: PromptScope; targetId?: string }) =>
    organizationService.prompts.listVersions(payload?.scope, payload?.targetId)
  );
  ipcMain.handle('org:prompts:save', (_e, input: PromptSaveInput) => {
    const saved = organizationService.prompts.saveVersion(input);
    emitOrganizationUpdated('Nova versão de prompt salva');
    return saved;
  });
  ipcMain.handle('org:prompts:restore', (_e, input: PromptRestoreInput) => {
    const restored = organizationService.prompts.restoreVersion(input);
    emitOrganizationUpdated('Versão de prompt restaurada');
    return restored;
  });
  ipcMain.handle(
    'org:prompts:compare',
    (_e, payload: { fromVersionId: string; toVersionId: string }) =>
      organizationService.prompts.compareVersions(payload.fromVersionId, payload.toVersionId)
  );
  ipcMain.handle(
    'org:prompts:preview',
    (
      _e,
      payload: {
        profileId?: string;
        departmentId?: string;
        roleId?: string;
        taskInstructions?: string;
      }
    ) => {
      return organizationService.prompts.composeSnapshot({
        agentProfileId: payload.profileId,
        departmentId: payload.departmentId,
        roleId: payload.roleId,
        taskInstructions: payload.taskInstructions,
      });
    }
  );
  ipcMain.handle('org:prompts:taskSnapshot', (_e, taskId: string) => {
    const task = database.getTask(taskId);
    return task?.metadata.promptSnapshot ?? null;
  });

  ipcMain.handle('org:workflows:list', (_e, includeInactive?: boolean) =>
    organizationService.listWorkflows(includeInactive)
  );
  ipcMain.handle('org:workflows:save', (_e, input: WorkflowInput) => {
    const saved = organizationService.saveWorkflow(input);
    emitOrganizationUpdated(`Workflow "${saved.name}" salvo (v${saved.currentVersion})`);
    return saved;
  });
  ipcMain.handle(
    'org:workflows:cloneTemplate',
    (
      _e,
      payload: {
        templateId: string;
        overrides?: { name?: string; departmentId?: string; isTemplate?: boolean };
      }
    ) => {
      const cloned = organizationService.cloneWorkflowTemplate(
        payload.templateId,
        payload.overrides
      );
      emitOrganizationUpdated(`Workflow clonado "${cloned.name}"`);
      return cloned;
    }
  );
  ipcMain.handle('org:workflows:versions', (_e, workflowId: string) =>
    database.org.listWorkflowVersions(workflowId)
  );
  ipcMain.handle('org:workflows:setActive', (_e, payload: { id: string; active: boolean }) => {
    const updated = organizationService.setWorkflowActive(payload.id, payload.active);
    emitOrganizationUpdated();
    return updated;
  });

  ipcMain.handle('org:projects:list', () => organizationService.listProjects());
  ipcMain.handle('org:projects:save', (_e, input: ProjectInput) => {
    const saved = organizationService.saveProject(input);
    emitOrganizationUpdated(`Projeto "${saved.name}" salvo`);
    return saved;
  });
  ipcMain.handle('org:projects:startWorkflow', (_e, req: ProjectRunStartRequest) =>
    orchestratorEngine.startProjectWorkflow(req)
  );

  ipcMain.handle(
    'org:handoffs:list',
    (_e, filter?: { projectId?: string; workflowRunId?: string; taskId?: string }) =>
      database.org.listHandoffs(filter)
  );
  ipcMain.handle(
    'org:deliverables:list',
    (_e, filter?: { projectId?: string; workflowRunId?: string; taskId?: string }) =>
      database.org.listDeliverableVersions(filter)
  );
  ipcMain.handle(
    'org:reviews:list',
    (
      _e,
      filter?: {
        projectId?: string;
        workflowRunId?: string;
        taskId?: string;
        decision?: ReviewDecisionStatus;
      }
    ) => database.org.listReviewDecisions(filter)
  );
  ipcMain.handle('org:reviews:submitMaster', (_e, submission: MasterReviewSubmission) =>
    orchestratorEngine.submitMasterReview(submission)
  );

  ipcMain.handle(
    'org:tasks:reassignProfile',
    (_e, payload: { taskId: string; profileId: string }) =>
      orchestratorEngine.reassignTaskProfile(payload.taskId, payload.profileId)
  );
  ipcMain.handle('org:tasks:pause', (_e, taskId: string) => orchestratorEngine.pauseTask(taskId));
  ipcMain.handle('org:tasks:resume', (_e, taskId: string) => orchestratorEngine.resumeTask(taskId));
  ipcMain.handle('org:workflows:resume', (_e, workflowRunId: string) =>
    orchestratorEngine.resumeInterruptedWorkflow(workflowRunId)
  );

  ipcMain.handle(
    'org:schedules:list',
    (_e, onlyActive?: boolean) => scheduleManager?.listSchedules(onlyActive) ?? []
  );
  ipcMain.handle(
    'org:schedules:executions',
    (_e, payload?: { scheduleId?: string; limit?: number }) =>
      scheduleManager?.listExecutions(payload?.scheduleId, payload?.limit) ?? []
  );
  ipcMain.handle('org:schedules:save', (_e, input: WorkScheduleInput) => {
    if (!scheduleManager) {
      throw new Error('ScheduleManager ainda não inicializado');
    }
    const saved = scheduleManager.saveSchedule(input);
    emitOrganizationUpdated(`Agendamento "${saved.name}" salvo`);
    return saved;
  });
  ipcMain.handle('org:schedules:setActive', (_e, payload: { id: string; active: boolean }) => {
    if (!scheduleManager) {
      throw new Error('ScheduleManager ainda não inicializado');
    }
    const updated = scheduleManager.setScheduleActive(payload.id, payload.active);
    emitOrganizationUpdated();
    return updated;
  });
  ipcMain.handle('org:schedules:delete', (_e, id: string) => {
    const removed = scheduleManager?.deleteSchedule(id) ?? false;
    if (removed) emitOrganizationUpdated();
    return removed;
  });
  ipcMain.handle('org:schedules:trigger', (_e, id: string) => {
    if (!scheduleManager) {
      throw new Error('ScheduleManager ainda não inicializado');
    }
    return scheduleManager.triggerSchedule(id, { manual: true });
  });

  // Workflow agenda: topics queued by the Master, started in sequence by the CEO
  const agenda = (): AgendaService => {
    if (!agendaService) throw new Error('Agenda ainda não inicializada');
    return agendaService;
  };
  ipcMain.handle('org:agenda:list', () => agendaService?.list() ?? []);
  ipcMain.handle('org:agenda:add', (_e, p: { workflowId: string; items: AgendaItemInput[] }) =>
    agenda().addItems(p.workflowId, p.items)
  );
  ipcMain.handle('org:agenda:update', (_e, p: { id: string; input: AgendaItemInput }) =>
    agenda().updateItem(p.id, p.input)
  );
  ipcMain.handle('org:agenda:remove', (_e, id: string) => agenda().removeItem(id));
  ipcMain.handle('org:agenda:move', (_e, p: { id: string; direction: 'up' | 'down' }) =>
    agenda().moveItem(p.id, p.direction)
  );
  ipcMain.handle('org:agenda:setEnabled', (_e, p: { workflowId: string; enabled: boolean }) =>
    agenda().setEnabled(p.workflowId, p.enabled)
  );
  ipcMain.handle('org:agenda:startNext', (_e, workflowId: string) =>
    agenda().startNext(workflowId)
  );
}

function handleOrchestrationRunTask(
  _event: Electron.IpcMainInvokeEvent,
  taskId: string
): Promise<unknown> {
  return orchestratorEngine.executeTask(taskId);
}

function handleOrchestrationReassignTask(
  _event: Electron.IpcMainInvokeEvent,
  payload: { taskId: string; agentId: string }
): unknown {
  return orchestratorEngine.reassignTask(payload.taskId, payload.agentId);
}

function handleOrchestrationReviewTask(
  _event: Electron.IpcMainInvokeEvent,
  payload: { taskId: string; decision: 'approve' | 'reject' | 'request_revision'; notes?: string }
): unknown {
  return orchestratorEngine.reviewTask(payload.taskId, payload.decision, payload.notes);
}

function handleOrchestrationStatus(): unknown {
  return orchestratorEngine.getStatusSnapshot();
}

function handleOrchestrationListExecutions(
  _event: Electron.IpcMainInvokeEvent,
  taskId?: string
): unknown[] {
  return orchestratorEngine.listExecutions(taskId);
}

function handleOrchestrationListMessages(
  _event: Electron.IpcMainInvokeEvent,
  taskId?: string
): unknown[] {
  return orchestratorEngine.listMessages(taskId);
}

function handleOrchestrationListValidations(
  _event: Electron.IpcMainInvokeEvent,
  taskId?: string
): unknown[] {
  return orchestratorEngine.listValidationRuns(taskId);
}

function handleConversationList(
  _event: Electron.IpcMainInvokeEvent,
  payload: string | { characterId: string; limit?: number; sessionId?: string }
): StoredConversationMessage[] {
  if (typeof payload === 'string') {
    return database.getConversationHistory(payload);
  }
  return database.getConversationHistory(payload.characterId, payload.limit, payload.sessionId);
}

function handleConversationAppend(
  _event: Electron.IpcMainInvokeEvent,
  entry: StoredConversationMessage
): StoredConversationMessage {
  return database.appendConversationMessage(entry);
}

function handleConversationUpdate(
  _event: Electron.IpcMainInvokeEvent,
  payload: {
    characterId: string;
    messageId: string;
    patch: {
      status?: 'streaming' | 'completed' | 'interrupted' | 'error';
      starred?: boolean;
      content?: string;
      errorDetail?: string;
    };
  }
): StoredConversationMessage | null {
  return database.updateConversationEntry(payload.characterId, payload.messageId, payload.patch);
}

function handleConversationClear(_event: Electron.IpcMainInvokeEvent, characterId: string): number {
  return database.clearConversationHistory(characterId);
}

function handleVNReadAttachmentPreview(
  _event: Electron.IpcMainInvokeEvent,
  payload: {
    path: string;
    expectedStatus?:
      'received' | 'produced' | 'verified' | 'waiting_approval' | 'invalid' | 'unavailable';
  }
) {
  return readVNAttachmentPreview({
    requestedPath: payload.path,
    allowedRoots: [appPaths.workspaceRoot],
    pathValidator: new PathValidator(logger),
    permissionManager,
    database,
    expectedStatus: payload.expectedStatus,
  });
}

function handleAuditList(_event: Electron.IpcMainInvokeEvent, limit?: number): unknown[] {
  return database.listAuditLogs(limit ?? 100);
}

async function handleConfigureHermes(
  _event: Electron.IpcMainInvokeEvent,
  payload: { baseURL: string; apiKey?: string; enabled: boolean }
): Promise<{ success: boolean; error?: string }> {
  try {
    const trimmedKey = payload.apiKey?.trim();
    await providerManager.saveProvider({
      id: 'prov_hermes_default',
      adapterId: 'hermes',
      providerKind: 'hermes',
      name: 'Hermes Agent',
      baseURL: payload.baseURL.trim(),
      defaultModel: 'hermes-agent',
      enabled: payload.enabled,
      apiKey: trimmedKey && trimmedKey.length > 0 ? trimmedKey : undefined,
    });
    if (payload.enabled) {
      await mansionRuntime?.reconnectCharacterAgent('hermes').catch(() => undefined);
    }
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to configure Hermes',
    };
  }
}

async function handleConfigureCodex(
  _event: Electron.IpcMainInvokeEvent,
  payload: {
    binaryPath?: string;
    codexHome?: string;
    defaultModel?: string;
    approvalPolicy?: 'untrusted' | 'on-request' | 'never';
    sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access';
    enabled: boolean;
  }
): Promise<{ success: boolean; error?: string }> {
  try {
    const trimmedModel = payload.defaultModel?.trim();
    await providerManager.saveProvider({
      id: 'prov_codex_default',
      adapterId: 'codex',
      providerKind: 'codex',
      name: 'OpenAI Codex CLI',
      binaryPath: payload.binaryPath?.trim() ?? '',
      defaultModel: trimmedModel ?? '',
      enabled: payload.enabled,
      settings: {
        codexHome: payload.codexHome?.trim() ?? '',
        approvalPolicy: payload.approvalPolicy ?? 'on-request',
        sandbox: payload.sandbox ?? 'workspace-write',
      },
    });
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to configure Codex',
    };
  }
}

async function handleConfigureLocalLLM(
  _event: Electron.IpcMainInvokeEvent,
  payload: {
    provider: 'ollama' | 'lmstudio';
    baseURL: string;
    defaultModel: string;
    enabled: boolean;
    keepAlive?: string | number;
  }
): Promise<{ success: boolean; error?: string }> {
  try {
    const baseURL = payload.baseURL.trim();
    const defaultModel = payload.defaultModel.trim();
    await providerManager.saveProvider({
      id: payload.provider === 'ollama' ? 'prov_ollama_default' : 'prov_lmstudio_default',
      adapterId: payload.provider,
      providerKind: payload.provider,
      name: payload.provider === 'ollama' ? 'Ollama Local' : 'LM Studio Local',
      baseURL,
      defaultModel,
      enabled: payload.enabled,
      settings:
        payload.provider === 'ollama' && payload.keepAlive ? { keepAlive: payload.keepAlive } : {},
    });
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to configure local LLM provider',
    };
  }
}

async function handleListLocalModels(
  _event: Electron.IpcMainInvokeEvent,
  payload: { provider: 'ollama' | 'lmstudio'; baseURL?: string }
): Promise<{ success: boolean; models: unknown[]; resources?: unknown; error?: string }> {
  try {
    const adapter = payload.provider === 'ollama' ? new OllamaAdapter() : new LMStudioAdapter();
    const baseURL =
      payload.baseURL?.trim() ??
      (payload.provider === 'ollama' ? 'http://127.0.0.1:11434' : 'http://127.0.0.1:1234');

    await adapter.initialize(
      payload.provider === 'ollama'
        ? {
            id: 'ollama',
            name: 'Ollama',
            enabled: true,
            ollama: { baseURL, defaultModel: 'llama3.2' },
          }
        : {
            id: 'lmstudio',
            name: 'LM Studio',
            enabled: true,
            lmstudio: { baseURL, defaultModel: 'default' },
          }
    );
    const models = await adapter.listModels();
    const resources = await new ResourceMonitor().inspectProvider(adapter);
    await adapter.shutdown();
    return { success: true, models, resources };
  } catch (error) {
    return {
      success: false,
      models: [],
      error: error instanceof Error ? error.message : 'Provider unreachable',
    };
  }
}

function handleConfigGet(): unknown {
  return sanitizeForLogging(config);
}

async function handleConfigSet(
  _event: Electron.IpcMainInvokeEvent,
  key: string,
  value: unknown
): Promise<boolean> {
  const parts = key.split('.').filter(Boolean);
  if (
    parts.length === 0 ||
    parts.some(p => p === '__proto__' || p === 'constructor' || p === 'prototype')
  ) {
    return false;
  }

  let cursor = config as unknown as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i]!;
    const next = cursor[part];
    if (next === null || typeof next !== 'object' || Array.isArray(next)) {
      cursor[part] = {};
    }
    cursor = cursor[part] as Record<string, unknown>;
  }
  cursor[parts[parts.length - 1]!] = value;
  await writeConfig(config);
  return true;
}

async function handleAgentReconnect(
  _event: Electron.IpcMainInvokeEvent,
  id: string
): Promise<{ success: boolean; healthy?: boolean; error?: string }> {
  try {
    const account = database.central.listProviderConfigs().find(row => row.adapterId === id);
    if (account && isNativeAgentKind(account.providerKind)) {
      const result = await providerManager.testProvider(account.id);
      return {
        success: result.ok,
        healthy: result.ok,
        error: result.ok ? undefined : result.details,
      };
    }
    const agentCfg = (
      config.agents as Record<string, AppConfig['agents'][keyof AppConfig['agents']] | undefined>
    )[id];
    if (!agentCfg) {
      // Agents set up as provider accounts (Hermes since the account screen) live in the
      // database, not in the config file: test the account, or the running adapter.
      if (account) {
        const result = await providerManager.testProvider(account.id);
        return {
          success: result.ok,
          healthy: result.ok,
          error: result.ok ? undefined : result.details,
        };
      }
      const running = adapterRegistry.getAdapter(id);
      if (running) {
        const health = await running.healthCheck();
        return {
          success: health.healthy,
          healthy: health.healthy,
          error: health.healthy ? undefined : health.details,
        };
      }
      return { success: false, error: `Configuração para "${id}" não encontrada` };
    }
    const hydratedCfg =
      agentCfg.id === 'hermes' && agentCfg.hermes
        ? {
            ...agentCfg,
            enabled: true,
            hermes: {
              ...agentCfg.hermes,
              apiKey:
                (await secretsManager.retrieve('hermes_api_key').catch(() => null)) ??
                agentCfg.hermes.apiKey,
            },
          }
        : { ...agentCfg, enabled: true };

    await adapterRegistry.initialize([hydratedCfg]);
    const health = await adapterRegistry.getAdapter(id)?.healthCheck();
    return { success: true, healthy: health?.healthy ?? false };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to reconnect agent',
    };
  }
}

function handleUsageList(): unknown {
  return agentIPCHandlers.getAllUsage();
}

function handleUsageAggregate(
  _event: Electron.IpcMainInvokeEvent,
  groupBy: 'model' | 'agent' | 'session' = 'model'
): unknown {
  switch (groupBy) {
    case 'model':
      return agentIPCHandlers.getUsageByModel();
    case 'agent':
      return agentIPCHandlers.getUsageByAgent();
    case 'session':
      return agentIPCHandlers.getUsageBySession();
    default:
      return agentIPCHandlers.getUsageByModel();
  }
}

function handleSystemShutdown(): void {
  app.quit();
}

function handleSystemRestart(): void {
  app.relaunch();
  app.quit();
}

async function handleSystemOpenExternalApp(
  _event: Electron.IpcMainInvokeEvent,
  appId: 'hermes' | 'codex' | 'antigravity' | 'lmstudio' | 'ollama' | 'claude'
): Promise<{ success: boolean; error?: string }> {
  try {
    return await openExternalApp(
      appId,
      { openPath: p => shell.openPath(p), openExternal: url => shell.openExternal(url) },
      externalAppsContext()
    );
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function externalAppsContext(): ExternalAppsContext {
  return {
    hermesBaseUrl: config.agents.hermes?.hermes?.baseURL,
    codexBinaryPath: config.agents.codex?.codex?.binaryPath,
  };
}

function handleVNOpen(_event: Electron.IpcMainEvent, data: unknown): void {
  mainWindow?.webContents.send('vn:opened', data);
}

function handleVNClose(_event: Electron.IpcMainEvent): void {
  mainWindow?.webContents.send('vn:closed', {});
}

function handleVNMessage(_event: Electron.IpcMainEvent, _data: unknown): void {
  // Forward to agent handler
}

function handleWorldCharacterMoved(_event: Electron.IpcMainEvent, _data: unknown): void {
  // Broadcast to other windows if multi-window
}

function handleWorldCharacterStateChanged(_event: Electron.IpcMainEvent, _data: unknown): void {
  // Broadcast state change
}

// ============================================================================
// Protocol Handlers
// ============================================================================

function setupProtocolHandlers(): void {
  // Custom protocol for deep linking (future)
  // protocol.registerSchemesAsPrivileged([{ scheme: 'ai-mansion', privileges: { standard: true, secure: true } }]);
}

// ============================================================================
// Background Services
// ============================================================================

function startBackgroundServices(): void {
  const logsPath = join(appPaths.logsDir, 'ai-mansion.jsonl');
  const dbPath = appPaths.dbPath;

  // 3a. A restore requested in the previous session is applied before the DB opens.
  const backupPaths = {
    userData: appPaths.userData,
    backupsDir: appPaths.backupsDir,
    dbPath,
    configDir: appPaths.configDir,
    godotUserDir: appPaths.godotUserDir,
    secretsDir: join(appPaths.userData, 'secrets'),
  };
  const restoreOutcome = new BackupService({
    paths: backupPaths,
    appVersion: app.getVersion(),
  }).applyPendingRestore();
  if (restoreOutcome) {
    console.warn('[AI MANSION] pending restore applied:', restoreOutcome);
    if (!restoreOutcome.ok) {
      void dialog.showMessageBox({
        type: 'error',
        title: 'AI MANSION — restauração',
        message: 'A restauração do backup não pôde ser aplicada.',
        detail: `${restoreOutcome.error ?? ''}\n\nOs dados anteriores foram mantidos.`,
      });
    }
  }

  // 3-4. Open the database and apply pending migrations (backed up first).
  try {
    database = new MansionDatabase(dbPath, { preMigrationBackupDir: appPaths.backupsDir });
  } catch (err) {
    handleDatabaseStartupFailure(dbPath, err);
    return;
  }
  database.seedDefaultCharacters();
  usageTracker.attachDatabase(database);
  backupService = new BackupService({
    paths: backupPaths,
    appVersion: app.getVersion(),
    database,
    log: (action, payload) => logger.info({ action, payload }),
  });

  logger = new StructuredLogger({
    component: 'main',
    logFilePath: logsPath,
    sink: (_line, entry) => {
      try {
        database.appendAuditLog({
          traceId: entry.traceId,
          component: entry.component,
          action: entry.action,
          agentId: entry.agentId,
          payload: entry.payload,
        });
      } catch {
        // Never crash on audit log persistence
      }
    },
  });

  approvalManager = new ApprovalManager({
    logger: logger.child('approval-manager'),
    // CEO gate: routine tool permissions are decided by the CEO on the Master's behalf; only
    // irreversible/external actions (publish, payments, deletion, system changes) reach the
    // Master. The autonomy level is the OPS-AUTO operations policy (Blueprint governance).
    delegate: request => {
      const verdict = evaluateApprovalAsCeo(
        request,
        resolveOperationsPolicy(database).autonomyLevel
      );
      const decision = ceoVerdictToDecision(verdict);
      return decision
        ? { decision, reason: verdict.reason, decidedBy: 'ceo', rule: verdict.rule }
        : null;
    },
    onRequest: request => {
      broadcastToRenderers(AGENT_IPC_CHANNELS.APPROVAL_REQUEST, request);
      mansionRuntime?.handleApprovalRequest(request);
    },
    onResolved: resolution => {
      broadcastToRenderers(AGENT_IPC_CHANNELS.APPROVAL_RESOLVED, resolution);
      mansionRuntime?.handleApprovalResolved(resolution);
    },
  });

  // Same minimal chat profile for every runtime instance: talk, delegate and act in the world;
  // writes, commands, network and spending still require the Master's approval.
  const chatRuntimeProfile = (id: string): PermissionProfile => ({
    id,
    name: id,
    permissions: {
      allowRead: [appPaths.workspaceRoot],
      allowWrite: [],
      denyPaths: [],
      allowCommands: ['doc_check', 'config_check'],
      denyCommands: [],
      allowDomains: [],
      allowPorts: [],
      denyAllNetwork: false,
      allowTools: [
        'orchestration:delegate',
        'agent:chat',
        'world:move_to_room',
        'world:use_workstation',
        'world:sit_on_object',
        'world:go_to_floor',
        'world:interact_with_object',
        'world:return_to_workstation',
      ],
      denyTools: [],
    },
    approvalRequired: ['file_write', 'command_exec', 'network_request', 'delete', 'spend_credits'],
  });

  permissionManager = new PermissionManager({
    approvalManager,
    // Extra accounts of a provider get their own runtime id (ADR-012). Only ids that belong
    // to a registered account receive the chat template; anything else stays default-deny.
    resolveFallbackProfile: agentId =>
      database.central.listProviderConfigs().some(row => row.adapterId === agentId)
        ? chatRuntimeProfile(agentId)
        : undefined,
    logger: logger.child('permission-manager'),
    defaultProfiles: [
      ...[
        'hermes',
        'codex',
        'antigravity',
        'claude',
        'ollama',
        'lmstudio',
        'mock',
        'openai',
        'anthropic',
        'google',
        'nvidia',
      ].map(id => chatRuntimeProfile(id)),
      {
        id: 'system',
        name: 'System Read-Only Preview',
        permissions: {
          allowRead: [appPaths.workspaceRoot],
          allowWrite: [],
          denyPaths: [],
          allowCommands: [],
          denyCommands: [],
          allowDomains: [],
          allowPorts: [],
          denyAllNetwork: true,
          allowTools: [],
          denyTools: [],
        },
        approvalRequired: [],
      },
    ],
    onProfileChanged: profile => {
      try {
        database.savePermissionProfile(profile.id, profile);
      } catch (err) {
        logger.warn({
          action: 'permission_profile_persist_failed',
          payload: { error: err instanceof Error ? err.message : String(err) },
        });
      }
    },
  });
  // Restore profiles edited by the Master in previous sessions.
  for (const stored of database.listPermissionProfiles()) {
    const profile = stored.profile as PermissionProfile | null;
    if (profile && typeof profile === 'object' && profile.id === stored.agentId) {
      permissionManager.registerProfile(profile);
    }
  }
  registerPermissionIpc();
  registerMemoryIpc();

  updateService = new UpdateService({
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    configDir: appPaths.configDir,
    feedLabel: UPDATE_FEED_LABEL,
    feedOverride:
      (process.env.AI_MANSION_UPDATE_FEED ?? '').trim() === ''
        ? undefined
        : process.env.AI_MANSION_UPDATE_FEED?.trim(),
    getUpdater: () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
      const mod = require('electron-updater') as { autoUpdater: UpdaterLike };
      return mod.autoUpdater;
    },
    getInstallBlockers: () => {
      const st = mansionRuntime?.getShutdownStatus();
      const reasons: string[] = [];
      if (st?.activeTurnsCount) reasons.push(`${st.activeTurnsCount} conversa(s) em andamento`);
      if (st?.runningTasksCount) reasons.push(`${st.runningTasksCount} tarefa(s) em execução`);
      if (st?.pendingApprovalsCount)
        reasons.push(`${st.pendingApprovalsCount} aprovação(ões) pendente(s)`);
      return {
        safeToInstall: st ? st.safeToQuit : true,
        activeTurnsCount: st?.activeTurnsCount ?? 0,
        runningTasksCount: st?.runningTasksCount ?? 0,
        pendingApprovalsCount: st?.pendingApprovalsCount ?? 0,
        reasons,
      };
    },
    createPreUpdateBackup: async () => {
      const b = await backupService.createBackup('pre-update', {
        label: `Antes de atualizar de ${app.getVersion()}`,
        includeCredentials: true,
      });
      return b.path;
    },
    prepareForInstall: async () => {
      isQuitting = true;
      await shutdownBackgroundServices();
      preparedForUpdate = true;
      shutdownCompleted = true;
    },
    onStatus: status => {
      broadcastToRenderers('update:status', status);
      if (status.phase === 'downloaded' && !electronWindowIsPrimary) {
        void promptInstallDownloadedUpdate();
      }
    },
    log: (action, payload) => logger.info({ action, payload }),
  });

  adapterRegistry = new AdapterRegistry({
    logger: logger.child('adapter-registry'),
    useUtilityProcess: true,
    eventBus,
  });

  // Video Production Farm (ADR-013): every channel workspace lives under one root, separate from
  // the global workspace, so global agents never receive a channel folder.
  const channelWorkspacesRoot = appPaths.channelWorkspacesRoot;
  try {
    sharedLibrary.ensure();
  } catch (err) {
    logger.error({ action: 'shared_library_unavailable', payload: { error: String(err) } });
  }
  organizationService = new OrganizationService({
    database,
    registry: adapterRegistry,
    permissionManager,
    logger: logger.child('organization-service'),
    allowedRoots: [appPaths.workspaceRoot],
    channelWorkspacesRoot,
    sharedLibrary: {
      root: appPaths.libraryDir,
      promptLayer: () => sharedLibrary.promptLayer(),
    },
  });
  blueprintService = new BlueprintService({
    database,
    organization: organizationService,
    logger: logger.child('blueprint'),
    isAdapterHealthy: id => {
      if (!adapterRegistry.getAdapter(id)) return false;
      return adapterRegistry.getCachedHealth(id)?.healthy;
    },
  });
  const channelWorkspaces = new ChannelWorkspaceManager(channelWorkspacesRoot);
  channelService = new ChannelService({
    database,
    workspaces: channelWorkspaces,
    organizationService,
  });
  farmToolPaths = new FarmToolPathsStore(appPaths.configDir);
  nanoBananaProfileDir = join(appPaths.userData, 'farm-browser', 'nanobanana');
  const farmMedia = new FarmMediaService({
    database,
    workspaces: channelWorkspaces,
    toolPaths: () => farmToolPaths.get(),
    imageTool: () => {
      nanoBananaDriver ??= new ChromeCdpDriver({ profileDir: nanoBananaProfileDir });
      return new NanoBananaWebTool({ driver: nanoBananaDriver });
    },
  });
  const farmDeliverableProcessor = createFarmDeliverableProcessor({
    channels: channelService,
    media: farmMedia,
  });
  try {
    const seeded = seedVideoProductionRoles(organizationService);
    if (seeded.created.length > 0) {
      logger.info({ action: 'video_roles_seeded', payload: { created: seeded.created.length } });
    }
  } catch (err) {
    logger.error({ action: 'video_roles_seed_failed', payload: { error: String(err) } });
  }
  handoffManager = new HandoffManager(database);

  orchestratorEngine = new OrchestratorEngine({
    registry: adapterRegistry,
    database,
    permissionManager,
    approvalManager,
    organizationService,
    handoffManager,
    logger: logger.child('orchestrator'),
    allowedRoots: [appPaths.workspaceRoot],
    channelWorkspacesRoot,
    deliverableProcessor: farmDeliverableProcessor,
    projectRoot: appPaths.workspaceRoot,
    onAgentEvent: event => {
      eventBus.emitEvent(event);
      broadcastToRenderers(AGENT_IPC_CHANNELS.AGENT_EVENT, event);
    },
    onExecutionSession: ctx => {
      // OBS-ACTIVITY-01: executions resumed before the runtime exists are linked once it starts.
      if (mansionRuntime) mansionRuntime.registerExecutionSession(ctx);
      else pendingExecutionSessions.push(ctx);
    },
    onOrchestrationEvent: orchEvent => {
      broadcastToRenderers('orchestration:event', orchEvent);
      mansionRuntime?.handleOrchestrationEvent(orchEvent);
    },
    onCharacterActivity: activity => {
      mansionRuntime?.handleCharacterActivity(activity);
    },
  });
  orchestratorEngine.recoverAndResumePending(false);

  // OPS-AUTO: continuous operations supervisor (contracts, independent validation, recovery).
  // AI_MANSION_OPERATIONS_SUPERVISOR=0 turns it off without touching the database.
  if (process.env.AI_MANSION_OPERATIONS_SUPERVISOR !== '0') {
    try {
      operationsSupervisor = new OperationsSupervisor({
        database,
        engine: orchestratorEngine,
        registry: adapterRegistry,
        organizationService,
        logger: logger.child('operations-supervisor'),
        allowedRoots: [appPaths.workspaceRoot],
        writeEvidenceFiles: true,
        onIncident: incident => {
          broadcastToRenderers('operations:incident', incident);
        },
      }).attach();
      operationsSupervisor.start();
    } catch (err) {
      operationsSupervisor = null;
      logger.error({
        action: 'operations_supervisor_start_failed',
        payload: { error: String(err) },
      });
    }
  }

  scheduleManager = new ScheduleManager({
    database,
    orchestrator: orchestratorEngine,
    logger: logger.child('schedule-manager'),
    onScheduleActivity: () => {
      emitOrganizationUpdated('Ciclo de agendamento executado');
    },
  });
  agendaService = new AgendaService({
    database,
    orchestrator: orchestratorEngine,
    organization: organizationService,
    logger: logger.child('agenda'),
    onChanged: message => emitOrganizationUpdated(message),
  });

  agentIPCHandlers = new AgentIPCHandlers({
    registry: adapterRegistry,
    approvalManager,
    logger: logger.child('ipc-handlers'),
    getEventSender: () => ({
      send: (channel, payload) => broadcastToRenderers(channel, payload),
    }),
    eventBus,
    usageTracker,
  });

  secretsManager = new SecretsManager({
    userDataPath: app.getPath('userData'),
    logger: logger.child('secrets-manager'),
  });

  desktopServices = new DesktopServices({
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    isPackaged: app.isPackaged,
    clientMode,
    paths: appPaths,
    database: () => maybe(database),
    registry: () => maybe(adapterRegistry),
    godot: () => godotManager,
    bridge: () => {
      const info = bridgeServer?.isRunning() ? bridgeServer.getDiscoveryInfo() : null;
      return {
        running: Boolean(info),
        clients: bridgeServer?.getClientCount() ?? 0,
        url: info?.httpUrl ?? null,
      };
    },
    backups: backupService,
    updates: updateService,
    library: sharedLibrary,
    dependencies: new DependencyService({
      configDir: appPaths.configDir,
      kitSource: app.isPackaged
        ? join(process.resourcesPath, 'video-kit')
        : join(process.cwd(), 'build-resources', 'video-kit'),
      programsDir: () => readWorkspaceConfig(appPaths.configDir).programsDir,
      openExternal: url => shell.openExternal(url),
      audit: (action, payload) => logger.info({ action, payload }),
    }),
    externalAppsContext,
    shell,
    dialog,
    getWindow: () =>
      centralWindow && !centralWindow.isDestroyed()
        ? centralWindow
        : mainWindow && !mainWindow.isDestroyed()
          ? mainWindow
          : null,
    relaunch: () => {
      app.relaunch();
      app.quit();
    },
  });
  desktopServices.registerIpc(ipcMain);
  updateService.start();
  // Daily automatic backup (kept: last 10 automatic backups).
  setTimeout(() => {
    void backupService.ensureRecentBackup().catch(err =>
      logger.warn({
        action: 'automatic_backup_failed',
        payload: { error: err instanceof Error ? err.message : String(err) },
      })
    );
  }, 30_000).unref();

  personalityService = new PersonalityService(database);
  storeService = new StoreService(database, {
    godotResRoot: appPaths.godotResRoot,
    catalogDir: appPaths.godotCatalogDir,
    resManifestPath: appPaths.godotResManifest,
  });
  preferencesService = new PreferencesService(database);
  providerManager = new ProviderManager(
    database,
    adapterRegistry,
    secretsManager,
    async cfg => {
      const safeCopy: typeof cfg = {
        ...cfg,
        hermes: cfg.hermes ? { ...cfg.hermes, apiKey: '' } : undefined,
        claude: cfg.claude ? { ...cfg.claude, apiKey: '' } : undefined,
      };
      config.agents[cfg.id] = safeCopy;
      await writeConfig(config);
    },
    { defaultWorkingDirectory: appPaths.workspaceRoot }
  );
  nativeAgents = new NativeAgentsService({
    database,
    openExternal: url => shell.openExternal(url),
    onLogin: state => broadcastToRenderers('nativeAgents:loginState', state),
    connect: kind => providerManager.connectNativeAgent(kind),
    disconnect: kind => providerManager.disconnectNativeAgent(kind),
  });
  nativeSessions = new NativeSessionsService((kind, args, cwd) =>
    nativeAgents.launch(kind, args, cwd)
  );
  // Quota reads run in a folder of their own, so no project's settings or hooks apply to them.
  const quotaReadDir = join(appPaths.dataDir, 'quota-reads');
  mkdirSync(quotaReadDir, { recursive: true });
  providerQuotas = new ProviderQuotaService({
    listAgents: () => nativeAgents.list(),
    listProviderConfigs: () => database.central.listProviderConfigs(),
    read: target =>
      readQuota(target, (kind, args, options) =>
        nativeAgents.launch(kind, args, quotaReadDir, options)
      ),
    store: database.quotas,
    listUsageRecords: since => database.central.queryUsageRecords({ since, limit: 1000 }),
    providerConfigOfSession: sessionId => database.getSessionRecord(sessionId)?.providerConfigId,
    agentNames: () =>
      new Map(database.org.listAgentProfiles().map(profile => [profile.id, profile.name])),
    onUpdate: overview => broadcastToRenderers('quotas:updated', overview),
    log: (message, error) =>
      logger.warn({ action: 'provider_quota', payload: { message, error: String(error ?? '') } }),
  });
  providerQuotas.start();
  nativeAdoption = new NativeSessionAdoption({
    database,
    org: { saveAgentProfile: input => organizationService.saveAgentProfile(input) },
    createSession: input => {
      if (!mansionRuntime) throw new Error('Runtime ainda não iniciado');
      return mansionRuntime.createSession(input);
    },
  });

  void (async () => {
    await providerManager.seedFromRuntimeConfig(config);
    const envHermesUrl = process.env.AI_MANSION_HERMES_BASE_URL?.trim();
    const envHermesKey = process.env.AI_MANSION_HERMES_API_KEY?.trim();
    const envHermesEnabled = process.env.AI_MANSION_HERMES_ENABLED === '1';

    const dbConfigs = await providerManager.getEnabledAdapterConfigs().catch(() => []);
    const mergedById = new Map<string, (typeof config.agents)[string]>();
    for (const cfg of Object.values(config.agents)) {
      // Native agents come only from the database, which knows whether the user authorized them.
      if (!isNativeAgentKind(cfg.providerKind ?? (cfg.id as ProviderKind))) {
        mergedById.set(cfg.id, cfg);
      }
    }
    for (const cfg of dbConfigs) {
      mergedById.set(cfg.id, cfg);
    }

    const rawConfigs = [...mergedById.values()];
    if (
      !rawConfigs.some(cfg => cfg.id === 'hermes') &&
      (envHermesEnabled || Boolean(envHermesUrl))
    ) {
      rawConfigs.push({
        id: 'hermes',
        name: 'Hermes Agent',
        enabled: true,
        providerKind: 'hermes',
        hermes: {
          baseURL: envHermesUrl ?? 'http://127.0.0.1:8642',
          apiKey: envHermesKey ?? '',
        },
      });
    }

    const configuredAdapters = await Promise.all(
      rawConfigs.map(async agentCfg => {
        if (agentCfg.id === 'hermes' || agentCfg.providerKind === 'hermes') {
          const baseConfig = agentCfg.hermes ?? {
            baseURL: 'http://127.0.0.1:8642',
            apiKey: '',
          };
          const storedKey =
            agentCfg.id === 'hermes'
              ? await secretsManager.retrieve('hermes_api_key').catch(() => null)
              : null;
          const effectiveEnabled = agentCfg.enabled || envHermesEnabled || Boolean(envHermesUrl);
          if (effectiveEnabled) {
            return {
              ...agentCfg,
              enabled: true,
              hermes: {
                ...baseConfig,
                baseURL: envHermesUrl ?? baseConfig.baseURL,
                apiKey: envHermesKey ?? storedKey ?? baseConfig.apiKey,
              },
            };
          }
        }
        return agentCfg;
      })
    );
    // 6. Adapters: an offline provider must never prevent the mansion from opening.
    try {
      await adapterRegistry.initialize(configuredAdapters);
    } catch (err) {
      logger.error({
        action: 'adapter_registry_partial_init',
        payload: { error: err instanceof Error ? err.message : String(err) },
      });
    }

    const dedupManager = new DedupManager({
      maxHistorySize: 5000,
      sequenceTolerance: 50,
      enableSequenceTracking: true,
    });
    const stateRecovery = new StateRecoveryManager();
    const heartbeatMonitor = new HeartbeatMonitor({
      defaultIntervalMs: 15_000,
      timeoutMultiplier: 2,
      maxConsecutiveFailures: 2,
      enableAutoRecovery: true,
    });

    mansionRuntime = new MansionRuntime({
      database,
      registry: adapterRegistry,
      handlers: agentIPCHandlers,
      orchestrator: orchestratorEngine,
      organizationService,
      personalityService,
      providerManager,
      usageTracker,
      storeService,
      preferencesService,
      sharedLibraryLayer: () => sharedLibrary.promptLayer(),
      uiHostController: centralUiController,
      approvalManager,
      permissionManager,
      eventBus,
      heartbeatMonitor,
      dedupManager,
      stateRecovery,
      logger: logger.child('runtime'),
    });
    mansionRuntime.start();
    const runtimeForSessions = mansionRuntime;
    agentIPCHandlers.setSessionConfigResolver(id => runtimeForSessions.sessionConfigFor(id));
    for (const ctx of pendingExecutionSessions.splice(0))
      mansionRuntime.registerExecutionSession(ctx);
    mansionRuntime.onActivityAppended(event => broadcastToRenderers('activity:appended', event));
    agentIPCHandlers.setWorldLocateHandler(req => {
      if (!mansionRuntime) {
        return { ok: false, deliveredClients: 0, message: 'Runtime ainda não iniciado.' };
      }
      return mansionRuntime.requestWorldLocateAgent(req);
    });
    agentIPCHandlers.setOfficePresenceHandlers({
      getOfficePresence: () => {
        if (!mansionRuntime) throw new Error('Runtime ainda não iniciado.');
        return mansionRuntime.getOfficePresenceSnapshot();
      },
      getOfficeCapacities: () => {
        if (!mansionRuntime) throw new Error('Runtime ainda não iniciado.');
        return mansionRuntime.getOfficeCapacities();
      },
      updateOfficeSpace: config => {
        if (!mansionRuntime) throw new Error('Runtime ainda não iniciado.');
        return mansionRuntime.updateOfficeSpaceConfig(config);
      },
      assignWorkstation: (profileId, workstationId) => {
        if (!mansionRuntime) throw new Error('Runtime ainda não iniciado.');
        return mansionRuntime.assignAgentWorkstation(profileId, workstationId);
      },
      autoAssignWorkstations: channelId => {
        if (!mansionRuntime) throw new Error('Runtime ainda não iniciado.');
        return mansionRuntime.autoAssignChannelWorkstations(channelId);
      },
    });
    // Each conversation is a bot: push its live state to the Central (contract §1.3)
    mansionRuntime.subscribe(envelope => {
      if (envelope.event_type === 'session.state_changed') {
        broadcastToRenderers('conversation:sessionState', envelope.payload);
      }
    });
    scheduleManager.start();
    agendaService.start();
    void orchestratorEngine.processQueue();

    // Forward connection state changes to Electron renderer without overwriting busy states
    eventBus.subscribe(
      event => {
        if (event.type === 'agent:connected' || event.type === 'agent:disconnected') {
          const isConnected = event.type === 'agent:connected';
          const statusEvent: TypedAgentEvent = {
            type: 'status_change',
            payload: {
              status: isConnected ? 'idle' : 'disconnected',
              previous: isConnected ? 'disconnected' : 'idle',
            },
            source: event.source,
            timestamp: event.timestamp,
          };
          broadcastToRenderers(AGENT_IPC_CHANNELS.AGENT_EVENT, statusEvent);
        }
      },
      { type: ['agent:connected', 'agent:disconnected'] }
    );

    const bridgePortEnv = process.env.AI_MANSION_BRIDGE_PORT
      ? Number.parseInt(process.env.AI_MANSION_BRIDGE_PORT, 10)
      : undefined;
    const bridgePort =
      bridgePortEnv !== undefined && Number.isFinite(bridgePortEnv) ? bridgePortEnv : 19470;
    const bridgeDiscoveryFile = appPaths.bridgeDiscoveryFile;

    bridgeServer = new LocalBridgeServer({
      runtime: mansionRuntime,
      logger,
      host: '127.0.0.1',
      port: bridgePort,
      token: process.env.AI_MANSION_BRIDGE_TOKEN,
      discoveryFilePath: bridgeDiscoveryFile,
      onQuitRequested: () => {
        logger.info({ action: 'quit_requested_via_bridge' });
        if (!isQuitting) app.quit();
      },
      getSystemInfo: () => getSystemInfo(),
      systemApi: desktopServices,
    });
    // Workstations (WS-SYS-01): monitors, agent screenshots, single-window live capture.
    {
      const runtime = mansionRuntime;
      const bridge = bridgeServer;
      let roster: OfficeAgentPresenceView[] | null = null;
      const getRoster = (): OfficeAgentPresenceView[] => {
        if (!roster) {
          try {
            roster = runtime.getOfficePresenceSnapshot().officeRoster;
          } catch {
            return [];
          }
        }
        return roster;
      };
      workstationHost = createWorkstationHost({
        userDataDir: app.getPath('userData'),
        registry: adapterRegistry,
        getRoster,
        resolveSessionCharacter: sessionId =>
          database.getSessionRecord(sessionId)?.characterId ?? null,
        getWorkingDirectory: profileId =>
          organizationService
            .listAgentProfiles({ includeInactive: true })
            .find(p => p.id === profileId)?.workingDirectory ?? null,
        broadcast: input => bridge.broadcastTransient(input),
        converter: nativeImageConverter(nativeImage, browserImageDecoder(BrowserWindow)),
        capture:
          process.platform === 'win32'
            ? new WindowsLiveCapture({ BrowserWindow, desktopCapturer })
            : undefined,
      });
      bridge.setWorkstationRoutes(workstationHost.routes);
      bridge.setCeoRoutes(
        createCeoRoutes({
          database,
          blueprint: blueprintService,
          agenda: () => agendaService,
          orchestrator: orchestratorEngine,
          onChanged: message => emitOrganizationUpdated(message),
        })
      );
      runtime.subscribe(envelope => {
        if (envelope.event_type !== 'office.presence_updated') return;
        const next = envelope.payload.officeRoster;
        if (Array.isArray(next)) roster = next as OfficeAgentPresenceView[];
        workstationHost?.onRosterUpdated();
      });
    }
    // 7. Local bridge (HTTP + WebSocket on loopback, token-authenticated)
    const bridgeInfo = await bridgeServer.start();
    // 8-9. Godot 3D client, supervised by Electron
    if (clientMode === 'godot') {
      startGodotClient(bridgeDiscoveryFile);
    }
    if (isHeadlessMode) {
      logger.info({
        action: 'headless_backend_ready',
        payload: {
          httpUrl: bridgeInfo.httpUrl,
          wsUrl: bridgeInfo.wsUrl,
          discoveryFile: bridgeDiscoveryFile,
        },
      });
    }
  })().catch(err => {
    logger.error({
      action: 'backend_startup_failed',
      payload: { error: err instanceof Error ? err.message : 'Unknown error' },
    });
    if (clientMode === 'godot') {
      // Without the bridge the 3D client cannot work: show the Electron UI with diagnostics.
      fallbackToElectronWindow(
        `O serviço local da mansão não pôde ser iniciado. ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  });
}

/**
 * Services are assigned during startup and stay unassigned when startup aborts
 * (e.g. database failure); shutdown and diagnostics must tolerate that.
 */
function maybe<T>(value: T): T | undefined {
  return value as T | undefined;
}

function getSystemInfo(): Record<string, unknown> {
  return {
    appVersion: app.getVersion(),
    electron: process.versions.electron,
    node: process.versions.node,
    isPackaged: app.isPackaged,
    clientMode,
    electronWindowIsPrimary,
    userData: appPaths.userData,
    workspaceRoot: appPaths.workspaceRoot,
    godot: godotManager?.getStatus() ?? null,
    schemaMigrations:
      maybe(database)
        ?.getAppliedMigrations()
        .map(m => m.version) ?? [],
  };
}

function startGodotClient(bridgeDiscoveryFile: string): void {
  // The Godot client keeps user:// in %APPDATA%/ai-mansion/godot (project.godot custom_user_dir).
  migrateLegacyGodotUserData(app.getPath('appData'), appPaths.godotUserDir);
  const runtime = resolveGodotRuntime({ isPackaged: app.isPackaged, godotDir: appPaths.godotDir });
  godotManager = new GodotProcessManager({
    runtime,
    logsDir: appPaths.logsDir,
    env: { AI_MANSION_BRIDGE_FILE: bridgeDiscoveryFile },
    log: (action, payload) => logger.info({ action, payload }),
    onCleanExit: () => {
      // The user closed the mansion window: shut the whole app down cleanly.
      if (!isQuitting) app.quit();
    },
    onGaveUp: status => {
      fallbackToElectronWindow(
        `O cliente 3D (Godot) falhou repetidamente (código ${status.lastExitCode ?? '?'}). ` +
          `Detalhes em ${status.logFile}.`
      );
    },
    onStatus: status => broadcastToRenderers('system:godotStatus', status),
    requestGracefulExit: () => (bridgeServer?.requestClientShutdown('electron_shutdown') ?? 0) > 0,
  });
  if (!godotManager.isAvailable()) {
    logger.warn({ action: 'godot_runtime_missing', payload: { godotDir: appPaths.godotDir } });
    fallbackToElectronWindow(
      'O cliente 3D (Godot) não foi encontrado nesta instalação. Abrindo a mansão 2D.'
    );
    return;
  }
  godotManager.start();
}

let updatePromptOpen = false;
async function promptInstallDownloadedUpdate(): Promise<void> {
  if (updatePromptOpen) return;
  const status = updateService.getStatus();
  if (status.phase !== 'downloaded' || !status.available) return;
  updatePromptOpen = true;
  try {
    const blockers = updateService.getInstallBlockers();
    const answer = await dialog.showMessageBox({
      type: 'info',
      title: 'AI MANSION — atualização pronta',
      message: `A versão ${status.available.version} foi baixada e verificada.`,
      detail: `${
        blockers.safeToInstall
          ? 'Instalar agora? O aplicativo será fechado, atualizado e aberto novamente.'
          : `Há trabalho em andamento (${blockers.reasons.join(', ')}).`
      } Um backup completo é feito antes da instalação.`,
      buttons: blockers.safeToInstall
        ? ['Instalar e reiniciar', 'Lembrar em 4 horas', 'Agora não']
        : ['Instalar mesmo assim', 'Lembrar em 4 horas', 'Agora não'],
      defaultId: blockers.safeToInstall ? 0 : 1,
      cancelId: 2,
    });
    if (answer.response === 0) {
      const res = await updateService.install({ force: true });
      if (!res.ok) {
        void dialog.showMessageBox({
          type: 'error',
          title: 'AI MANSION — atualização',
          message: 'A atualização não pôde ser instalada.',
          detail: res.error ?? '',
        });
      }
    } else if (answer.response === 1) {
      updateService.postpone(4);
    }
  } finally {
    updatePromptOpen = false;
  }
}

const PERMISSION_HISTORY_ACTIONS = [
  'approval_requested',
  'approval_resolved',
  'permission_denied',
  'permission_allowlist_updated',
  'permission_profile_updated',
];

/** Character vs runtime memory (J-HER-004), scoped per character. */
function registerMemoryIpc(): void {
  const memory = new CharacterMemoryService(
    database.raw,
    id => database.getCharacter(id)?.memory.facts ?? null
  );
  const safe = <T>(fn: () => T) => {
    try {
      return { ok: true, result: fn() };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
  const vis = (v: unknown) => (v === 'shared' ? 'shared' : 'private') as 'shared' | 'private';
  const tags = (v: unknown) => (Array.isArray(v) ? v.map(String) : undefined);
  ipcMain.removeHandler('memory:view');
  ipcMain.handle('memory:view', (_e, characterId: unknown) =>
    safe(() => memory.getView(String(characterId)))
  );
  ipcMain.removeHandler('memory:add');
  ipcMain.handle('memory:add', (_e, characterId: unknown, input: Record<string, unknown>) =>
    safe(() =>
      memory.addCharacterMemory(String(characterId), {
        content: String(input.content ?? ''),
        tags: tags(input.tags),
        visibility: vis(input.visibility),
      })
    )
  );
  ipcMain.removeHandler('memory:update');
  ipcMain.handle(
    'memory:update',
    (_e, characterId: unknown, id: unknown, patch: Record<string, unknown>) =>
      safe(() =>
        memory.updateCharacterMemory(String(characterId), String(id), {
          content: typeof patch.content === 'string' ? patch.content : undefined,
          tags: tags(patch.tags),
          visibility: patch.visibility === undefined ? undefined : vis(patch.visibility),
        })
      )
  );
  ipcMain.removeHandler('memory:delete');
  ipcMain.handle('memory:delete', (_e, characterId: unknown, id: unknown) =>
    safe(() => memory.deleteMemory(String(characterId), String(id)))
  );
}

function registerPermissionIpc(): void {
  const handle = (channel: string, fn: (...args: unknown[]) => unknown) => {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, (_e, ...args: unknown[]) => fn(...args));
  };
  handle('permissions:list', () => {
    const agents = maybe(adapterRegistry)?.listPublicInfo() ?? [];
    const known = new Set(permissionManager.listProfiles().map(p => p.id));
    for (const a of agents) if (!known.has(a.id)) permissionManager.loadProfile(a.id);
    return {
      profiles: permissionManager.listProfiles(),
      agents: agents.map(a => ({ id: a.id, name: a.name, providerKind: a.providerKind })),
      workspaceRoot: appPaths.workspaceRoot,
    };
  });
  handle('permissions:update', (agentId, update) =>
    permissionManager.updateProfile(String(agentId), (update ?? {}) as PermissionProfileUpdate)
  );
  handle('permissions:history', (opts: unknown) => {
    const o = (opts ?? {}) as { agentId?: string; limit?: number };
    return database.listAuditLogsByActions(
      PERMISSION_HISTORY_ACTIONS,
      typeof o.limit === 'number' ? o.limit : 200,
      typeof o.agentId === 'string' && o.agentId ? o.agentId : undefined
    );
  });
  handle('permissions:pickFolder', async () => {
    const win =
      centralWindow && !centralWindow.isDestroyed()
        ? centralWindow
        : mainWindow && !mainWindow.isDestroyed()
          ? mainWindow
          : null;
    const options: Electron.OpenDialogOptions = {
      title: 'Escolha uma pasta para o agente',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: appPaths.workspaceRoot,
    };
    const res = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });
  handle('permissions:pendingApprovals', () => approvalManager.getPending());
}

function fallbackToElectronWindow(reason: string): void {
  maybe(logger)?.warn({ action: 'electron_ui_fallback', payload: { reason } });
  electronWindowIsPrimary = true;
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  }
  void dialog.showMessageBox({
    type: 'warning',
    title: 'AI MANSION',
    message: 'A mansão 3D não está disponível',
    detail: `${reason}

A interface 2D foi aberta para que você continue usando seus agentes e dados.`,
  });
}

function handleDatabaseStartupFailure(dbPath: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  console.error('[AI MANSION] database open failed:', message);
  // Never delete or recreate the database automatically: show diagnostics and recovery paths.
  const choice = dialog.showMessageBoxSync({
    type: 'error',
    title: 'AI MANSION — erro no banco de dados',
    message: 'Não foi possível abrir o banco de dados da mansão.',
    detail:
      `${message}

Arquivo: ${dbPath}

Seus dados não foram alterados. ` +
      `Você pode abrir a pasta de dados para restaurar um backup (pasta "backups") ` +
      `ou fechar o aplicativo e tentar novamente.`,
    buttons: ['Abrir pasta de dados', 'Fechar'],
    defaultId: 0,
    cancelId: 1,
  });
  if (choice === 0) {
    void shell.openPath(appPaths.userData);
  }
  shutdownCompleted = true;
  app.exit(1);
}

async function shutdownBackgroundServices(): Promise<void> {
  if (preparedForUpdate) return;
  maybe(updateService)?.stop();
  providerQuotas?.stop();
  maybe(nativeAgents)?.dispose();
  await nanoBananaDriver?.close().catch(() => undefined);
  nanoBananaDriver = null;
  if (centralWindow && !centralWindow.isDestroyed()) {
    centralWindow.destroy();
    centralWindow = null;
  }
  // Every step is bounded: a stuck socket or worker must never keep the app alive
  // after the user (or the updater) asked it to quit.
  const bounded = (name: string, p: Promise<unknown> | undefined, ms: number) =>
    new Promise<void>(resolve => {
      const timer = setTimeout(() => {
        logger.warn({ action: 'shutdown_step_timeout', payload: { step: name, ms } });
        resolve();
      }, ms);
      void Promise.resolve(p)
        .catch(() => undefined)
        .finally(() => {
          clearTimeout(timer);
          resolve();
        });
    });
  // Stop the Godot client first so it can still talk to the bridge while saving its state.
  await bounded('godot', godotManager?.stop(), 8000);
  // Stop window capture and release any held agent before the adapters go away.
  workstationHost?.dispose();
  workstationHost = null;
  scheduleManager?.stop();
  agendaService?.stop();
  operationsSupervisor?.stop();
  maybe(orchestratorEngine)?.shutdown();
  maybe(approvalManager)?.cancelAll('Application shutting down');
  await Promise.allSettled([
    bounded('bridge', bridgeServer?.stop(), 3000),
    bounded('runtime', Promise.resolve(mansionRuntime?.stop()), 3000),
    bounded('adapters', maybe(adapterRegistry)?.shutdownAll(), 4000),
  ]);
  logger.info({ action: 'shutdown_services_stopped' });
  try {
    maybe(database)?.close();
  } catch {
    // already closed
  }
}
