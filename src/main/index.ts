/**
 * Main Process Entry Point — AI MANSION
 * Electron main process with security-hardened configuration.
 */

import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import type { AppConfig, SessionConfig, TypedAgentEvent } from '@shared/types';
import {
  DEFAULT_WINDOW_CONFIG,
  DEFAULT_MANSION_CONFIG,
  DEFAULT_SECURITY_CONFIG,
  DEFAULT_VN_CONFIG,
  DEFAULT_PERFORMANCE_CONFIG,
} from '@shared/constants';
import { sanitizeForLogging } from '@shared/utils';
import { appConfigSchema } from '@shared/schemas';
import { AdapterRegistry } from './adapters';
import { resolveCodexExecutable } from './adapters/codex-protocol';
import LMStudioAdapter from './adapters/lmstudio-adapter';
import OllamaAdapter from './adapters/ollama-adapter';
import { ResourceMonitor } from './adapters/local-llm-manager';
import { AgentIPCHandlers } from './ipc/handlers';
import { AGENT_IPC_CHANNELS } from './ipc/channels';
import { readVNAttachmentPreview } from './ipc/attachment-preview';
import { StructuredLogger } from './observability/structured-logger';
import { MansionDatabase, type StoredConversationMessage } from './persistence/database';
import { OrchestratorEngine } from './orchestration/orchestrator-engine';
import { ApprovalManager } from './security/approval-manager';
import { PathValidator } from './security/path-validator';
import { PermissionManager } from './security/permission-manager';
import { SecretsManager } from './security/secrets-manager';

// ============================================================================
// Global State
// ============================================================================

let mainWindow: BrowserWindow | null = null;
let config: AppConfig;
let isQuitting = false;
let shutdownCompleted = false;
let logger: StructuredLogger;
let database: MansionDatabase;
let secretsManager: SecretsManager;
let adapterRegistry: AdapterRegistry;
let approvalManager: ApprovalManager;
let permissionManager: PermissionManager;
let orchestratorEngine: OrchestratorEngine;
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
  ipcMain.handle('agent:reconnect', handleAgentReconnect);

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
    acceptanceCriteria?: string[];
    autoExecute?: boolean;
  }
): Promise<unknown> {
  return orchestratorEngine.submitGoal(payload);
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
    allowedRoots: [process.cwd()],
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
    if (payload.apiKey && payload.apiKey.trim().length > 0) {
      await secretsManager.store('hermes_api_key', payload.apiKey.trim());
    }
    config.agents.hermes = {
      id: 'hermes',
      name: 'Hermes Agent',
      enabled: payload.enabled,
      hermes: {
        baseURL: payload.baseURL.trim(),
        apiKey: '', // Never persist plaintext apiKey in settings.json
      },
    };
    await writeConfig(config);

    if (payload.enabled) {
      const storedKey = (await secretsManager.retrieve('hermes_api_key').catch(() => null)) ?? '';
      await adapterRegistry.initialize([
        {
          id: 'hermes',
          name: 'Hermes Agent',
          enabled: true,
          hermes: { baseURL: payload.baseURL.trim(), apiKey: storedKey },
        },
      ]);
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
    config.agents.codex = {
      id: 'codex',
      name: 'Codex CLI',
      enabled: payload.enabled,
      codex: {
        binaryPath: payload.binaryPath?.trim().length ? payload.binaryPath.trim() : undefined,
        codexHome: payload.codexHome?.trim().length ? payload.codexHome.trim() : undefined,
        defaultModel: payload.defaultModel?.trim().length ? payload.defaultModel.trim() : undefined,
        approvalPolicy: payload.approvalPolicy ?? 'on-request',
        sandbox: payload.sandbox ?? 'workspace-write',
      },
    };
    await writeConfig(config);

    if (payload.enabled) {
      await adapterRegistry.initialize([config.agents.codex]);
    }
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
    if (payload.provider === 'ollama') {
      config.agents.ollama = {
        id: 'ollama',
        name: 'Ollama (Local)',
        enabled: payload.enabled,
        ollama: { baseURL, defaultModel, keepAlive: payload.keepAlive },
      };
    } else {
      config.agents.lmstudio = {
        id: 'lmstudio',
        name: 'LM Studio (Local)',
        enabled: payload.enabled,
        lmstudio: { baseURL, defaultModel },
      };
    }
    await writeConfig(config);

    if (payload.enabled) {
      await adapterRegistry.initialize([config.agents[payload.provider]!]);
    }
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
  (config as unknown as Record<string, unknown>)[key] = value;
  await writeConfig(config);
  return true;
}

async function handleAgentReconnect(
  _event: Electron.IpcMainInvokeEvent,
  id: string
): Promise<{ success: boolean; healthy?: boolean; error?: string }> {
  try {
    const agentCfg = (
      config.agents as Record<string, AppConfig['agents'][keyof AppConfig['agents']] | undefined>
    )[id];
    if (!agentCfg) {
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

function handleSystemShutdown(): void {
  app.quit();
}

function handleSystemRestart(): void {
  app.relaunch();
  app.quit();
}

async function handleSystemOpenExternalApp(
  _event: Electron.IpcMainInvokeEvent,
  appId: 'hermes' | 'codex' | 'antigravity' | 'lmstudio'
): Promise<{ success: boolean; error?: string }> {
  try {
    if (appId === 'antigravity') {
      const agyExe = join(
        process.env.LOCALAPPDATA ?? '',
        'Programs',
        'antigravity',
        'Antigravity.exe'
      );
      if (!existsSync(agyExe)) {
        return { success: false, error: 'Antigravity.exe não encontrado em %LOCALAPPDATA%' };
      }
      const child = spawn(agyExe, [], { detached: true, stdio: 'ignore', shell: false });
      child.unref();
      return { success: true };
    }

    if (appId === 'codex') {
      const codexBin = resolveCodexExecutable(config.agents.codex?.codex?.binaryPath);
      const result = await shell.openPath(dirname(codexBin));
      return result ? { success: false, error: result } : { success: true };
    }

    if (appId === 'lmstudio') {
      const lmsExe = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'LM Studio', 'LM Studio.exe');
      if (existsSync(lmsExe)) {
        const child = spawn(lmsExe, [], { detached: true, stdio: 'ignore', shell: false });
        child.unref();
        return { success: true };
      }
      const fallbackDir = join(process.env.USERPROFILE ?? '', '.lmstudio');
      if (existsSync(fallbackDir)) {
        await shell.openPath(fallbackDir);
        return { success: true };
      }
      return { success: false, error: 'LM Studio não localizado neste computador' };
    }

    // Hermes: open loopback API docs or local install dir
    const hermesUrl = config.agents.hermes?.hermes?.baseURL ?? 'http://127.0.0.1:8642';
    if (hermesUrl.startsWith('http://127.0.0.1') || hermesUrl.startsWith('http://localhost')) {
      await shell.openExternal(`${hermesUrl.replace(/\/$/, '')}/docs`);
      return { success: true };
    }
    return { success: false, error: 'Endpoint Hermes fora de loopback bloqueado' };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Falha ao abrir aplicação externa',
    };
  }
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
  const dbPath = join(app.getPath('userData'), 'data', 'ai-mansion.sqlite');

  database = new MansionDatabase(dbPath);
  database.seedDefaultCharacters();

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
    onRequest: request => {
      mainWindow?.webContents.send(AGENT_IPC_CHANNELS.APPROVAL_REQUEST, request);
    },
    onResolved: resolution => {
      mainWindow?.webContents.send(AGENT_IPC_CHANNELS.APPROVAL_RESOLVED, resolution);
    },
  });

  permissionManager = new PermissionManager({
    approvalManager,
    logger: logger.child('permission-manager'),
    defaultProfiles: [
      ...['hermes', 'codex', 'ollama', 'lmstudio', 'mock'].map(id => ({
        id,
        name: id,
        permissions: {
          allowTools: ['orchestration:delegate'],
          allowRead: [process.cwd()],
          allowCommands: ['doc_check', 'config_check'],
        },
        approvalRequired: [
          'file_write' as const,
          'command_exec' as const,
          'network_request' as const,
          'delete' as const,
          'spend_credits' as const,
        ],
      })),
      {
        id: 'system',
        name: 'System Read-Only Preview',
        permissions: {
          allowRead: [process.cwd()],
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
  });

  adapterRegistry = new AdapterRegistry({
    logger: logger.child('adapter-registry'),
    useUtilityProcess: true,
  });

  orchestratorEngine = new OrchestratorEngine({
    registry: adapterRegistry,
    database,
    permissionManager,
    approvalManager,
    logger: logger.child('orchestrator'),
    allowedRoots: [process.cwd()],
    projectRoot: process.cwd(),
    onAgentEvent: event => {
      mainWindow?.webContents.send(AGENT_IPC_CHANNELS.AGENT_EVENT, event);
    },
    onOrchestrationEvent: orchEvent => {
      mainWindow?.webContents.send('orchestration:event', orchEvent);
    },
  });
  orchestratorEngine.recoverOnStartup();

  agentIPCHandlers = new AgentIPCHandlers({
    registry: adapterRegistry,
    approvalManager,
    logger: logger.child('ipc-handlers'),
    getEventSender: () => mainWindow?.webContents ?? null,
  });

  secretsManager = new SecretsManager({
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
    adapterRegistry.startHealthMonitor(15_000, (id, health, previousHealthy) => {
      const statusEvent: TypedAgentEvent = {
        type: 'status_change',
        payload: {
          status: health.healthy ? 'idle' : 'disconnected',
          previous: previousHealthy ? 'idle' : 'disconnected',
        },
        source: id,
        timestamp: Date.now(),
      };
      mainWindow?.webContents.send(AGENT_IPC_CHANNELS.AGENT_EVENT, statusEvent);
    });
  })().catch(err => {
    logger.error({
      action: 'adapter_registry_init_failed',
      payload: { error: err instanceof Error ? err.message : 'Unknown error' },
    });
  });
}

async function shutdownBackgroundServices(): Promise<void> {
  approvalManager.cancelAll('Application shutting down');
  await Promise.race([
    adapterRegistry.shutdownAll(),
    new Promise<void>(resolve => setTimeout(resolve, 4000)),
  ]);
  database.close();
}
