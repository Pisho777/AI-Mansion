/**
 * Main Process Entry Point — AI MANSION
 * Electron main process with security-hardened configuration.
 */

import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { join } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import type { AppConfig } from '@shared/types';
import {
  DEFAULT_WINDOW_CONFIG,
  DEFAULT_MANSION_CONFIG,
  DEFAULT_SECURITY_CONFIG,
  DEFAULT_VN_CONFIG,
  DEFAULT_PERFORMANCE_CONFIG,
} from '@shared/constants';
import { generateUUID, sanitizeForLogging } from '@shared/utils';
import { appConfigSchema } from '@shared/schemas';

// ============================================================================
// Global State
// ============================================================================

let mainWindow: BrowserWindow | null = null;
let config: AppConfig;
let isQuitting = false;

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

function handleAgentList(): Array<{ id: string; name: string; enabled: boolean }> {
  // Return configured agents
  return Object.entries(config.agents)
    .filter(([, agentConfig]) => agentConfig.enabled)
    .map(([id, agentConfig]) => ({
      id,
      name: agentConfig.name,
      enabled: agentConfig.enabled,
    }));
}

function handleAgentGet(
  _event: Electron.IpcMainInvokeEvent,
  id: string
): Record<string, unknown> | null {
  const agentConfig = config.agents[id];
  if (!agentConfig) return null;
  return { ...agentConfig };
}

function handleAgentHealth(
  _event: Electron.IpcMainInvokeEvent,
  _id: string
): { healthy: boolean; details: string } {
  // TODO: Implement health check via adapter
  return { healthy: false, details: 'Not implemented' };
}

function handleAgentSendMessage(
  _event: Electron.IpcMainInvokeEvent,
  _payload: { sessionId: string; message: string; options?: unknown }
): { success: boolean; error: string } {
  // TODO: Implement via adapter
  return { success: false, error: 'Not implemented' };
}

function handleAgentResolveApproval(
  _event: Electron.IpcMainInvokeEvent,
  _payload: { approvalId: string; decision: 'approve' | 'reject'; reason?: string }
): { success: boolean; error: string } {
  return { success: false, error: 'Not implemented' };
}

function handleAgentCancelTurn(
  _event: Electron.IpcMainInvokeEvent,
  _sessionId: string
): { success: boolean; error: string } {
  return { success: false, error: 'Not implemented' };
}

function handleSessionCreate(_event: Electron.IpcMainInvokeEvent, _data: unknown): string {
  return generateUUID();
}

function handleSessionClose(_event: Electron.IpcMainInvokeEvent, _sessionId: string): boolean {
  return true;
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
  // Initialize adapter registry
  // Start health check intervals
  // Start auto-save
}

function shutdownBackgroundServices(): void {
  // Cleanup
}
