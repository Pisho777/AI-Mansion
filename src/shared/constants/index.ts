/**
 * Shared Constants — AI MANSION
 * Centralized constants to avoid magic values across the codebase.
 */

// ============================================================================
// Application Metadata
// ============================================================================

export const APP_NAME = 'AI MANSION';
export const APP_VERSION = '0.1.0';
export const APP_DESCRIPTION = 'Desktop app for AI agent ecosystem visualization';

// ============================================================================
// IPC Channels (mirrored in shared/types/index.ts for type safety)
// ============================================================================

export const IPC_CHANNELS = {
  // Character management
  CHARACTER_LIST: 'character:list',
  CHARACTER_GET: 'character:get',
  CHARACTER_CREATE: 'character:create',
  CHARACTER_UPDATE: 'character:update',
  CHARACTER_DELETE: 'character:delete',

  // Agent management
  AGENT_LIST: 'agent:list',
  AGENT_GET: 'agent:get',
  AGENT_HEALTH: 'agent:health',
  AGENT_SEND_MESSAGE: 'agent:sendMessage',
  AGENT_RESOLVE_APPROVAL: 'agent:resolveApproval',
  AGENT_CANCEL_TURN: 'agent:cancelTurn',

  // Session management
  SESSION_CREATE: 'session:create',
  SESSION_CLOSE: 'session:close',

  // Task management
  TASK_LIST: 'task:list',
  TASK_CREATE: 'task:create',
  TASK_UPDATE: 'task:update',
  TASK_CANCEL: 'task:cancel',

  // World/Mansion
  WORLD_STATE: 'world:state',
  WORLD_CHARACTER_MOVED: 'world:characterMoved',
  WORLD_CHARACTER_STATE_CHANGED: 'world:characterStateChanged',

  // VN Overlay
  VN_OPEN: 'vn:open',
  VN_CLOSE: 'vn:close',
  VN_MESSAGE: 'vn:message',

  // Config
  CONFIG_GET: 'config:get',
  CONFIG_SET: 'config:set',

  // System
  SYSTEM_SHUTDOWN: 'system:shutdown',
  SYSTEM_RESTART: 'system:restart',

  // Usage / metrics (Bloco I — I-HER-004 & Central)
  USAGE_LIST: 'usage:list',
  USAGE_AGGREGATE: 'usage:aggregate',
  USAGE_SUMMARY: 'usage:summary',
  USAGE_LIMIT_SAVE: 'usage:saveLimit',
  USAGE_LIMIT_DELETE: 'usage:deleteLimit',
  USAGE_LIMIT_OVERRIDE: 'usage:grantOverride',
  USAGE_PRICING_SAVE: 'usage:savePricing',

  // Personalities (Social / Conversation — decoupled from Roles)
  PERSONALITY_LIST: 'personality:list',
  PERSONALITY_GET: 'personality:get',
  PERSONALITY_SAVE: 'personality:save',
  PERSONALITY_TEMPLATE_LIST: 'personality:listTemplates',
  PERSONALITY_TEMPLATE_SAVE: 'personality:saveTemplate',
  PERSONALITY_TEMPLATE_DELETE: 'personality:deleteTemplate',

  // Providers & Protected Credentials (SecretsManager DPAPI backed)
  PROVIDER_LIST: 'provider:list',
  PROVIDER_SAVE: 'provider:save',
  PROVIDER_DELETE: 'provider:delete',
  PROVIDER_TEST: 'provider:test',
  PROVIDER_CLEAR_KEY: 'provider:clearKey',
  PROVIDER_BIND_AGENT: 'provider:bindAgent',

  // Store & Shared Catalog
  STORE_SNAPSHOT: 'store:snapshot',
  STORE_PURCHASE: 'store:purchase',
  STORE_SYNC_INSTALLED: 'store:syncInstalled',

  // Preferences, Shutdown Check & Central Window Coordination
  PREFS_GET: 'prefs:get',
  PREFS_UPDATE: 'prefs:update',
  PREFS_RESET_CONTROLS: 'prefs:resetControls',
  SYSTEM_SHUTDOWN_STATUS: 'system:shutdownStatus',
  UI_CENTRAL_CLOSE: 'ui:centralClose',
  UI_CENTRAL_STATE: 'ui:centralState',
  AGENT_CHAT_LOCATE: 'agentChat:locateInWorld',
} as const;

// ============================================================================
// Default Configuration Values
// ============================================================================

export const DEFAULT_WINDOW_CONFIG = {
  width: 1920,
  height: 1080,
  minWidth: 1280,
  minHeight: 720,
  fullscreen: false,
  resizable: true,
  title: 'AI MANSION',
  icon: 'assets/icon.png',
} as const;

export const DEFAULT_MANSION_CONFIG = {
  defaultMap: 'garden',
  tileSize: 40,
  camera: {
    zoom: 1.0,
    minZoom: 0.55,
    maxZoom: 2.2,
    smoothing: 0.1,
  },
  dayNightCycle: true,
  timeScale: 60, // 1 real minute = 1 game hour
  cameraMode: 'follow' as const,
  masterPosition: {
    name: 'Master',
    mapId: 'garden' as const,
    x: 800,
    y: 780,
    facing: 'up' as const,
  },
  audioEnabled: true,
} as const;

export const DEFAULT_CAMERA_CONFIG = {
  zoom: 1.5,
  minZoom: 0.5,
  maxZoom: 3.0,
  smoothing: 0.1,
} as const;

export const DEFAULT_SECURITY_CONFIG = {
  permissionProfiles: {},
  approvalTimeoutMs: 60000,
  defaultDeny: true,
  auditLogEnabled: true,
  auditLogRetentionDays: 30,
} as const;

export const DEFAULT_VN_CONFIG = {
  typingSpeedMin: 20,
  typingSpeedMax: 80,
  defaultExpression: 'idle',
  transitionDuration: 200,
  historyLimit: 1000,
  autoScroll: true,
  soundEnabled: false,
} as const;

export const DEFAULT_PERFORMANCE_CONFIG = {
  targetFPS: 60,
  maxCharacters: 20,
  textureAtlasSize: 2048,
  chunkLoadRadius: 3,
  gcIntervalMs: 30000,
} as const;

// ============================================================================
// Agent Status Mapping (Operational → Behavioral)
// ============================================================================

export const AGENT_STATUS_TO_BEHAVIORAL: Record<string, string> = {
  offline: 'sleeping',
  initializing: 'walking', // moving to workstation
  idle: 'idle',
  thinking: 'reading',
  working: 'working_at_computer',
  researching: 'reading',
  waiting_response: 'seated',
  waiting_approval: 'seated',
  finalizing: 'working_at_computer',
  error: 'idle', // with error expression
  disconnected: 'sleeping',
} as const;

export const BEHAVIORAL_STATES = [
  'idle',
  'walking',
  'seated',
  'working_at_computer',
  'conversing',
  'reading',
  'resting',
  'sleeping',
  'drinking_coffee',
  'interacting_with_object',
] as const;

// ============================================================================
// Event Names (for internal event bus)
// ============================================================================

export const INTERNAL_EVENTS = {
  // Agent lifecycle
  AGENT_INITIALIZED: 'agent:initialized',
  AGENT_CONNECTED: 'agent:connected',
  AGENT_DISCONNECTED: 'agent:disconnected',
  AGENT_ERROR: 'agent:error',

  // Session
  SESSION_CREATED: 'session:created',
  SESSION_CLOSED: 'session:closed',

  // Messages
  MESSAGE_SENT: 'message:sent',
  MESSAGE_RECEIVED: 'message:received',
  MESSAGE_DELTA: 'message:delta',

  // Tools
  TOOL_STARTED: 'tool:started',
  TOOL_COMPLETED: 'tool:completed',
  TOOL_ERROR: 'tool:error',

  // Approvals
  APPROVAL_REQUESTED: 'approval:requested',
  APPROVAL_RESOLVED: 'approval:resolved',

  // Tasks
  TASK_CREATED: 'task:created',
  TASK_ASSIGNED: 'task:assigned',
  TASK_STARTED: 'task:started',
  TASK_COMPLETED: 'task:completed',
  TASK_FAILED: 'task:failed',
  TASK_CANCELLED: 'task:cancelled',

  // Character/World
  CHARACTER_MOVED: 'character:moved',
  CHARACTER_STATE_CHANGED: 'character:state_changed',
  CHARACTER_SPAWNED: 'character:spawned',
  CHARACTER_DESPAWNED: 'character:despawned',

  // VN
  VN_OPENED: 'vn:opened',
  VN_CLOSED: 'vn:closed',

  // Config
  CONFIG_CHANGED: 'config:changed',

  // System
  SYSTEM_SHUTDOWN: 'system:shutdown',
} as const;

// ============================================================================
// File Paths
// ============================================================================

export const PATHS = {
  CONFIG_DIR: 'config',
  DATA_DIR: 'data',
  LOGS_DIR: 'logs',
  ASSETS_DIR: 'assets',
  SPRITES_DIR: 'assets/sprites',
  TILESETS_DIR: 'assets/tilesets',
  BACKGROUNDS_DIR: 'assets/backgrounds',
  UI_DIR: 'assets/ui',
  FONTS_DIR: 'assets/fonts',
  AUDIO_DIR: 'assets/audio',
  DATABASE: 'data/ai-mansion.sqlite',
  SETTINGS: 'config/settings.json',
  PERMISSIONS: 'config/permissions.json',
  CHARACTERS: 'data/characters/',
  SESSIONS: 'data/sessions/',
  TASKS: 'data/tasks/',
} as const;

// ============================================================================
// Z-Index Layers (for rendering order)
// ============================================================================

export const Z_LAYERS = {
  BACKGROUND: 0,
  TILEMAP_GROUND: 10,
  TILEMAP_OBJECTS: 20,
  CHARACTERS: 30,
  CHARACTER_EFFECTS: 35,
  UI_HUD: 40,
  VN_OVERLAY: 1000,
  MODAL: 1100,
  TOAST: 1200,
  DEBUG: 9999,
} as const;

// ============================================================================
// Animation Keys (standardized across characters)
// ============================================================================

export const ANIMATION_KEYS = {
  IDLE: 'idle',
  WALK: 'walk',
  WALK_N: 'walk_n',
  WALK_NE: 'walk_ne',
  WALK_E: 'walk_e',
  WALK_SE: 'walk_se',
  WALK_S: 'walk_s',
  WALK_SW: 'walk_sw',
  WALK_W: 'walk_w',
  WALK_NW: 'walk_nw',
  SIT: 'sit',
  SIT_WORK: 'sit_work',
  SLEEP: 'sleep',
  DRINK: 'drink',
  INTERACT: 'interact',
  WORK: 'work',
} as const;

// ============================================================================
// VN Expression Keys (standardized)
// ============================================================================

export const VN_EXPRESSIONS = [
  'idle',
  'happiness',
  'sadness',
  'surprise',
  'confusion',
  'irritation',
  'embarrassment',
  'thinking',
  'concentration',
  'celebration',
  'concern',
  'sleep',
] as const;

export type VNExpression = (typeof VN_EXPRESSIONS)[number];

// ============================================================================
// Regex Patterns
// ============================================================================

export const REGEX = {
  UUID: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  ISO_DATE: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/,
  BASE64: /^[A-Za-z0-9+/]+={0,2}$/,
  FILE_PATH: /^[a-zA-Z]:[\\/].*$/,
  URL: /^https?:\/\/.+/,
} as const;

// ============================================================================
// Type Guards
// ============================================================================

export function isVNExpression(value: string): value is VNExpression {
  return VN_EXPRESSIONS.includes(value as VNExpression);
}

export function isValidUUID(value: string): boolean {
  return REGEX.UUID.test(value);
}

export function isValidISODate(value: string): boolean {
  return REGEX.ISO_DATE.test(value);
}
