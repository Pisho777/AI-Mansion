/**
 * Main Process Entry Point — AI MANSION
 * Electron main process with security-hardened configuration.
 */

import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { join } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import type { AppConfig, SessionConfig } from '@shared/types';
import {
  DEFAULT_WINDOW_CONFIG,
  DEFAULT_MANSION_CONFIG,
  DEFAULT_SECURITY_CONFIG,
  DEFAULT_VN_CONFIG,
  DEFAULT_PERFORMANCE_CONFIG,
} from '@shared/constants';
import { generateUUID, sanitizeForLogging } from '@shared/utils';
import { appConfigSchema } from '@shared/schemas';
import { AdapterRegistry } from './adapters';
import { AgentIPCHandlers } from './ipc/handlers';
import { AGENT_IPC_CHANNELS } from './ipc/channels';
import { StructuredLogger } from './observability/structured-logger';
import { ApprovalManager } from './security/approval-manager';
import { SecretsManager } from './security/secrets-manager';

// ============================================================================
// Global State
// ============================================================================

let mainWindow: BrowserWindow | null = null;
let config: AppConfig;
let isQuitting = false;
let logger: StructuredLogger;
let adapterRegistry: AdapterRegistry;
let approvalManager: ApprovalManager;
let agentIPCHandlers: AgentIPCHandlers;

// ============================================================================
// Security: Context Isolation & CSP
// ============================================================================

app.commandLine.appendSwitch('disable-features', 'OutOfBlinkCors');
app.commandLine.appendSwitch('enable-features', 'WebContentsForceDark');

// ============================================================================
// App Lifecycle
// ============================================================================

void app.whenReady().then(async () => {
  // Initialize config
  await initializeConfig();

  // Create main window
  createMainWindow();

  // Register IPC handlers
  registerIPCHandlers();

  // App protocol handlers
  setupProtocolHandlers();

  // Start background services
  startBackgroundServices();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (!isQuitting && process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  shutdownBackgroundServices();
});

// ============================================================================
// Configuration Management
// ============================================================================

async function initializeConfig(): Promise<void> {
  const configDir = join(app.getPath('userData'), 'config');
  const dataDir = join(app.getPath('userData'), 'data');
  const logsDir = join(app.getPath('userData'), 'logs');

  [configDir, dataDir, logsDir].forEach(dir => {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  });

  const configPath = join(configDir, 'settings.json');

  // Default config
  const defaultConfig: AppConfig = {
    version: '0.1.0',
    window: DEFAULT_WINDOW_CONFIG,
    mansion: DEFAULT_MANSION_CONFIG,
    agents: {},
    security: DEFAULT_SECURITY_CONFIG,
    vn: DEFAULT_VN_CONFIG,
    performance: DEFAULT_PERFORMANCE_CONFIG,
  };

  if (existsSync(configPath)) {
    try {
      const fileConfig = JSON.parse(await readFile(configPath)) as Partial<AppConfig>;
      config = mergeDeep(defaultConfig, fileConfig);
    } catch {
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
  const { writeFile } = await import('node:fs/promises');
  const configDir = join(app.getPath('userData'), 'config');
  const configPath = join(configDir, 'settings.json');
  await writeFile(configPath, JSON.stringify(config, null, 2), 'utf-8');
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
    icon: join(__dirname, '..', 'renderer', 'assets', icon),
    show: false,
    backgroundColor: '#1a1a2e',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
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
    void mainWindow.loadFile(join(__dirname, '..', 'renderer', 'index.html'));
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

  // Agent management
  ipcMain.handle('agent:list', handleAgentList);
  ipcMain.handle('agent:get', handleAgentGet);
  ipcMain.handle('agent:health', handleAgentHealth);
  ipcMain.handle('agent:sendMessage', handleAgentSendMessage);
  ipcMain.handle('agent:resolveApproval', handleAgentResolveApproval);
  ipcMain.handle('agent:cancelTurn', handleAgentCancelTurn);

  // Session management
  ipcMain.handle('session:create', handleSessionCreate);
  ipcMain.handle('session:close', handleSessionClose);

  // Task management
  ipcMain.handle('task:list', handleTaskList);
  ipcMain.handle('task:create', handleTaskCreate);
  ipcMain.handle('task:update', handleTaskUpdate);
  ipcMain.handle('task:cancel', handleTaskCancel);

  // Config
  ipcMain.handle('config:get', handleConfigGet);
  ipcMain.handle('config:set', handleConfigSet);

  // System
  ipcMain.handle('system:shutdown', handleSystemShutdown);
  ipcMain.handle('system:restart', handleSystemRestart);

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
  // TODO: Implement with persistence layer
  return [];
}

function handleCharacterGet(_event: Electron.IpcMainInvokeEvent, _id: string): unknown {
  return null;
}

function handleCharacterCreate(
  _event: Electron.IpcMainInvokeEvent,
  data: Record<string, unknown>
): Record<string, unknown> {
  const character = {
    ...data,
    id: generateUUID(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  // TODO: Persist
  return character;
}

function handleCharacterUpdate(
  _event: Electron.IpcMainInvokeEvent,
  id: string,
  data: Record<string, unknown>
): Record<string, unknown> {
  return { ...data, id, updatedAt: Date.now() };
}

function handleCharacterDelete(_event: Electron.IpcMainInvokeEvent, _id: string): boolean {
  return true;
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
  return [];
}

function handleTaskCreate(
  _event: Electron.IpcMainInvokeEvent,
  data: Record<string, unknown>
): Record<string, unknown> {
  return { ...data, id: generateUUID(), createdAt: Date.now() };
}

function handleTaskUpdate(
  _event: Electron.IpcMainInvokeEvent,
  id: string,
  data: Record<string, unknown>
): Record<string, unknown> {
  return { ...data, id };
}

function handleTaskCancel(_event: Electron.IpcMainInvokeEvent, _id: string): boolean {
  return true;
}

function handleConfigGet(): unknown {
  return sanitizeForLogging(config);
}

async function handleConfigSet(
  _event: Electron.IpcMainInvokeEvent,
  key: string,
  value: unknown
): Promise<boolean> {
  (config as unknown as Record<string, unknown>)[key] = value;
  await writeConfig(config);
  return true;
}

function handleSystemShutdown(): void {
  app.quit();
}

function handleSystemRestart(): void {
  app.relaunch();
  app.quit();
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
  const logsPath = join(app.getPath('userData'), 'logs', 'ai-mansion.jsonl');
  logger = new StructuredLogger({
    component: 'main',
    logFilePath: logsPath,
  });

  approvalManager = new ApprovalManager({
    logger: logger.child('approval-manager'),
    onRequest: request => {
      mainWindow?.webContents.send(AGENT_IPC_CHANNELS.APPROVAL_REQUEST, request);
    },
    onResolved: resolution => {
      mainWindow?.webContents.send(AGENT_IPC_CHANNELS.APPROVAL_RESOLVED, resolution);
    },
  });

  adapterRegistry = new AdapterRegistry({
    logger: logger.child('adapter-registry'),
    useUtilityProcess: true,
  });

  agentIPCHandlers = new AgentIPCHandlers({
    registry: adapterRegistry,
    approvalManager,
    logger: logger.child('ipc-handlers'),
    getEventSender: () => mainWindow?.webContents ?? null,
  });

  const secretsManager = new SecretsManager({
    userDataPath: app.getPath('userData'),
    logger: logger.child('secrets-manager'),
  });

  void (async () => {
    const configuredAdapters = await Promise.all(
      Object.values(config.agents).map(async agentCfg => {
        if (agentCfg.id === 'hermes' && agentCfg.enabled && agentCfg.hermes) {
          const storedKey = await secretsManager.retrieve('hermes_api_key').catch(() => null);
          return {
            ...agentCfg,
            hermes: {
              ...agentCfg.hermes,
              apiKey: storedKey ?? agentCfg.hermes.apiKey,
            },
          };
        }
        return agentCfg;
      })
    );
    await adapterRegistry.initialize(configuredAdapters);
  })().catch(err => {
    logger.error({
      action: 'adapter_registry_init_failed',
      payload: { error: err instanceof Error ? err.message : 'Unknown error' },
    });
  });
}

function shutdownBackgroundServices(): void {
  approvalManager.cancelAll('Application shutting down');
  void adapterRegistry.shutdownAll();
}
