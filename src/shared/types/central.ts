/**
 * Central Command Center, Store, Usage Monitoring, Provider Credentials,
 * Personality Separation, and App Preferences Contracts — AI MANSION
 */

import type { AdapterDiagnostics } from './agent-adapter';
import type { AdapterId, AgentCapabilities, AgentStatus } from './index';

// ============================================================================
// 1. Personality (Strictly Social/Conversational — Decoupled from Role/Cargo)
// ============================================================================

export type PersonalityFormality = 'casual' | 'balanced' | 'formal' | 'noble';

export interface AgentPersonalityProfile {
  id: string;
  /** Optional link to an organizational agent profile or mansion character */
  agentProfileId?: string;
  characterId?: string;
  templateId?: string;
  socialName: string;
  formOfAddress: string;
  tone: string;
  formality: PersonalityFormality;
  humor: string;
  behavioralTraits: string[];
  communicationPreferences: string[];
  narrativeStyle: string;
  conversationInstructions: string;
  responseStyle: string;
  updatedAt: number;
}

export interface PersonalityTemplate {
  id: string;
  name: string;
  description: string;
  formOfAddress: string;
  tone: string;
  formality: PersonalityFormality;
  humor: string;
  behavioralTraits: string[];
  communicationPreferences: string[];
  narrativeStyle: string;
  conversationInstructions: string;
  responseStyle: string;
  isDefault?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AgentPersonalityInput {
  id?: string;
  agentProfileId?: string;
  characterId?: string;
  templateId?: string;
  socialName: string;
  formOfAddress?: string;
  tone?: string;
  formality?: PersonalityFormality;
  humor?: string;
  behavioralTraits?: string[];
  communicationPreferences?: string[];
  narrativeStyle?: string;
  conversationInstructions?: string;
  responseStyle?: string;
}

export interface PersonalityTemplateInput {
  id?: string;
  name: string;
  description?: string;
  formOfAddress?: string;
  tone?: string;
  formality?: PersonalityFormality;
  humor?: string;
  behavioralTraits?: string[];
  communicationPreferences?: string[];
  narrativeStyle?: string;
  conversationInstructions?: string;
  responseStyle?: string;
}

// ============================================================================
// 2. Provider Configurations, Models & Protected Credentials
// ============================================================================

export type ProviderKind =
  | 'hermes'
  | 'codex'
  | 'antigravity'
  | 'claude'
  | 'ollama'
  | 'lmstudio'
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'nvidia'
  | 'mock';

export type ProviderAuthMethod = 'api_key' | 'oauth' | 'cli' | 'local' | 'none';

export type ProviderConnectionState =
  | 'not_configured'
  | 'not_installed'
  | 'installed'
  | 'unauthenticated'
  | 'authenticating'
  | 'connected'
  | 'disconnected'
  | 'limit_reached'
  | 'auth_error'
  | 'connection_error'
  | 'unavailable';

export type DataOriginKind =
  | 'official_api'
  | 'official_cli'
  | 'authorized_integration'
  | 'local_telemetry'
  | 'mansion_estimated'
  | 'unavailable';

export interface ProviderModelCapabilities {
  text?: boolean;
  vision?: boolean;
  audio?: boolean;
  tools?: boolean;
  codeExecution?: boolean;
  streaming?: boolean;
}

export interface ProviderModelDescriptor {
  id: string;
  name: string;
  providerConfigId: string;
  providerKind: ProviderKind;
  contextWindow?: number | null;
  capabilities: ProviderModelCapabilities;
  available: boolean;
  loaded?: boolean;
  quantization?: string;
  source: DataOriginKind;
  discoveredAt: number;
}

export interface QuotaWindowMetric {
  windowType: '5h' | 'weekly' | 'daily' | 'monthly' | 'session';
  label: string;
  usedPct: number | null;
  remainingPct: number | null;
  resetAt?: number | null;
  resetText?: string | null;
  source: DataOriginKind;
  note?: string;
}

export interface ProviderQuotaSnapshot {
  providerConfigId: string;
  origin: DataOriginKind;
  subscriptionSupported: boolean;
  subscriptionNote: string;
  windows: QuotaWindowMetric[];
  apiUsage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    requests: number;
    estimatedCostUsd: number;
    confirmedCostUsd: number;
    creditsRemainingUsd?: number | null;
    budgetLimitUsd?: number | null;
  };
  limitStatus: 'ok' | 'near_limit' | 'limit_reached' | 'unavailable';
  lastUpdatedAt: number;
  nextRefreshAt?: number | null;
  error?: string | null;
}

export interface ProviderCatalogEntry {
  kind: ProviderKind;
  displayName: string;
  icon: string;
  integrationType: 'daemon' | 'cli' | 'local_server' | 'cloud_api' | 'mock';
  description: string;
  supportedAuthMethods: ProviderAuthMethod[];
  defaultBaseURL?: string;
  defaultModel?: string;
  supportsEndpointUrl: boolean;
  supportsBinaryPath: boolean;
  supportsModelDiscovery: boolean;
  supportsSubscriptionQuota: boolean;
  supportsApiUsage: boolean;
  loginCommandHint?: string;
  installHint?: string;
}

export interface ProviderDependentsInfo {
  providerConfigId: string;
  characterCount: number;
  agentProfileCount: number;
  affectedCharacters: Array<{ id: string; name: string }>;
  affectedAgentProfiles: Array<{ id: string; name: string }>;
}

export interface ProviderAuthActionResult {
  providerId: string;
  ok: boolean;
  authMethod: ProviderAuthMethod;
  status: 'authenticated' | 'action_required' | 'error';
  message: string;
  commandHint?: string;
}

export interface AdapterExtendedCapabilities extends AgentCapabilities {
  modelSelection: boolean;
  usageReporting: 'provider' | 'adapter' | 'estimated' | 'none';
  supportsApiKey: boolean;
  supportsEndpointUrl: boolean;
  contextWindow?: number;
  rateLimitNote?: string;
}

export interface ProviderConfigRecord {
  id: string;
  adapterId: AdapterId;
  providerKind: ProviderKind;
  name: string;
  accountLabel?: string;
  authMethod?: ProviderAuthMethod;
  enabled: boolean;
  baseURL?: string;
  binaryPath?: string;
  defaultModel: string;
  settings: Record<string, unknown>;
  /** True only when a secret exists in SecretsManager (DPAPI). Never exposes raw value. */
  hasSecret: boolean;
  /** Masked display preview such as ••••3a9f */
  secretMask?: string | null;
  status: AgentStatus;
  connectionState: ProviderConnectionState;
  healthy: boolean;
  capabilities: AdapterExtendedCapabilities;
  lastTestedAt?: number | null;
  lastTestOk?: boolean | null;
  lastError?: string | null;
  version?: string | null;
  resolvedBinaryPath?: string | null;
  authStatus?: string | null;
  diagnostics?: AdapterDiagnostics | null;
  modelsCount?: number;
  models?: ProviderModelDescriptor[];
  quotaSnapshot?: ProviderQuotaSnapshot | null;
  createdAt: number;
  updatedAt: number;
}

export interface ProviderConfigInput {
  id?: string;
  adapterId?: AdapterId;
  providerKind: ProviderKind;
  name: string;
  accountLabel?: string;
  authMethod?: ProviderAuthMethod;
  enabled?: boolean;
  baseURL?: string;
  binaryPath?: string;
  defaultModel?: string;
  settings?: Record<string, unknown>;
  /** Write-only raw API key. Stripped immediately into SecretsManager; never persisted in SQLite. */
  apiKey?: string;
  clearApiKey?: boolean;
}

export interface ProviderTestResult {
  providerId: string;
  adapterId: AdapterId;
  ok: boolean;
  status: AgentStatus;
  details: string;
  version?: string;
  resolvedBinaryPath?: string;
  authStatus?: string;
  authDetails?: string;
  diagnostics?: AdapterDiagnostics;
  models?: Array<{ id: string; name?: string; loaded?: boolean; quantization?: string }>;
  testedAt: number;
}

export interface AgentProviderBindingInput {
  agentProfileId?: string;
  characterId?: string;
  providerConfigId: string;
  modelId: string;
}

// ============================================================================
// 3. Usage Monitoring, Costs & Limits
// ============================================================================

export type UsageSource =
  'provider_reported' | 'adapter_calculated' | 'estimated' | 'unavailable' | 'local';

export type UsageLimitScope = 'agent' | 'provider_config' | 'model' | 'global';
export type UsageLimitAction = 'notify' | 'confirm' | 'block';

export interface UsageRecord {
  id: string;
  sessionId?: string;
  executionId?: string;
  taskId?: string;
  projectId?: string;
  agentProfileId?: string;
  adapterId: AdapterId;
  providerConfigId?: string;
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number | null;
  usageSource: UsageSource;
  isLocal: boolean;
  recordedAt: number;
}

export interface ProviderPricingRule {
  id: string;
  providerId: string;
  modelPattern: string;
  inputPer1mUsd: number;
  outputPer1mUsd: number;
  updatedAt: number;
}

export interface UsageLimitConfig {
  id: string;
  scopeType: UsageLimitScope;
  targetId: string;
  dailyTokenLimit?: number | null;
  monthlyTokenLimit?: number | null;
  dailyRequestLimit?: number | null;
  monthlyBudgetUsd?: number | null;
  alertThresholdPct: number;
  onLimitAction: UsageLimitAction;
  masterOverrideUntil?: number | null;
  active: boolean;
  updatedAt: number;
}

export interface UsageLimitWarning {
  limitId: string;
  scopeType: UsageLimitScope;
  targetId: string;
  metric: 'daily_tokens' | 'monthly_tokens' | 'daily_requests' | 'monthly_budget_usd';
  currentValue: number;
  limitValue: number;
  percentUsed: number;
  severity: 'warning' | 'exceeded';
  action: UsageLimitAction;
  message: string;
}

export interface UsageLimitEvaluation {
  allowed: boolean;
  requiresConfirmation: boolean;
  warnings: UsageLimitWarning[];
  blockingReason?: string;
}

export interface UsageFilterParams {
  agentProfileId?: string;
  adapterId?: string;
  modelId?: string;
  providerConfigId?: string;
  projectId?: string;
  sessionId?: string;
  since?: number;
  until?: number;
  limit?: number;
}

export interface UsageAggregateBucket {
  key: string;
  label: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  requestCount: number;
  confirmedCostUsd: number;
  estimatedCostUsd: number;
  isLocalOnly: boolean;
  sources: UsageSource[];
  lastUsedAt: number;
}

export interface UsageMonitoringSummary {
  records: UsageRecord[];
  byAgent: UsageAggregateBucket[];
  byModel: UsageAggregateBucket[];
  byProvider: UsageAggregateBucket[];
  byProject: UsageAggregateBucket[];
  overall: {
    totalPromptTokens: number;
    totalCompletionTokens: number;
    totalTokens: number;
    totalRequests: number;
    confirmedCostUsd: number;
    estimatedCostUsd: number;
    localTokens: number;
    unavailableCount: number;
  };
  limits: UsageLimitConfig[];
  pricing: ProviderPricingRule[];
  evaluations: UsageLimitWarning[];
}

// ============================================================================
// 4. Unified Store & Shared Build Catalog (Godot Assets Source of Truth)
// ============================================================================

export type StoreCategory =
  | 'Móveis'
  | 'Iluminação'
  | 'Arquitetura'
  | 'Decoração'
  | 'Eletrônicos'
  | 'Cozinha'
  | 'Banheiro'
  | 'Natureza'
  | 'Outros';

export interface StoreCatalogItem {
  id: string;
  assetId: string;
  name: string;
  description: string;
  rawCategory: string;
  storeCategory: StoreCategory;
  kind: 'object' | 'surface';
  price: number;
  ownedQuantity: number;
  installedCount: number;
  modelPath: string;
  modelValid: boolean;
  supportType: string;
  dimensions: { x: number; y: number; z: number };
  allowedFloors: number[];
  interactionHints: string[];
  thumbnailPath: string;
}

export interface StoreWallet {
  balanceCredits: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
  updatedAt: number;
}

export interface StoreTransaction {
  id: string;
  itemId: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  kind: 'purchase' | 'starter_grant' | 'install' | 'uninstall';
  createdAt: number;
}

export interface StoreSnapshot {
  wallet: StoreWallet;
  items: StoreCatalogItem[];
  transactions: StoreTransaction[];
}

// ============================================================================
// 5. Unified App Preferences, Controls, i18n, Audio & Safe Shutdown
// ============================================================================

export type SupportedLocale = 'pt-BR' | 'en-US';

export interface ControlBinding {
  action: string;
  category: 'movement' | 'camera' | 'interaction' | 'interface' | 'builder';
  labelKey: string;
  keyLabel: string;
  physicalCode: string;
  modifiers?: string[];
  godotKeycode?: number;
}

export interface AudioPreferences {
  enabled: boolean;
  masterVolume: number; // 0..1
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  ambientVolume: number; // 0..1
  vnSoundEnabled: boolean;
}

export interface GraphicsPreferencesSnapshot {
  renderStyle: 'native' | 'pixelated';
  pixelScale: number;
  displayMode: 'windowed' | 'borderless' | 'fullscreen';
  resolutionPreset: string;
  qualityPreset: 'low' | 'medium' | 'high' | 'ultra';
  msaaOverride: 'auto' | 'off' | '2x' | '4x' | '8x';
  vsync: boolean;
  renderScale: number;
  shadowQuality: 'low' | 'medium' | 'high';
  /** Frame-rate cap (Godot Engine.max_fps); 0 = unlimited. Independent from VSync. */
  maxFps: 0 | 30 | 60 | 120 | 144 | 240;
}

export type WorldTimeMode = 'game' | 'realtime';
export type WorldTimeSpeed = 'paused' | 'slow' | 'normal' | 'fast';

export interface WorldTimePreferences {
  mode: WorldTimeMode;
  speed: WorldTimeSpeed;
}

export interface WorldSimulationPreferences {
  npcLimitMode: 'unlimited' | 'custom';
  maxVisibleNpcs: number;
  showIdleRoster: boolean;
}

export interface FloorChannelAssignment {
  buildingId: string;
  floor: number;
  channelIds: string[];
  label?: string;
}

export interface RoomZoneOverride {
  roomId: string;
  buildingId?: string;
  floor?: number;
  zoneType?: string;
  ownerChannelId: string | null;
  customLabel?: string;
}

export interface OfficeSpaceConfig {
  floorAssignments: FloorChannelAssignment[];
  roomOverrides: RoomZoneOverride[];
}

export interface AppPreferences {
  language: SupportedLocale;
  audio: AudioPreferences;
  graphics: GraphicsPreferencesSnapshot;
  worldTime?: WorldTimePreferences;
  worldSimulation?: WorldSimulationPreferences;
  officeSpace?: OfficeSpaceConfig;
  controls: Record<string, ControlBinding>;
  ui: {
    centralLastTab?: string;
    uiScale?: number;
  };
  updatedAt: number;
}

export interface ActiveWorkItemSummary {
  kind: 'active_turn' | 'running_task' | 'active_workflow' | 'pending_approval';
  id: string;
  label: string;
}

export interface ShutdownStatus {
  safeToQuit: boolean;
  activeTurnsCount: number;
  runningTasksCount: number;
  activeWorkflowRunsCount: number;
  pendingApprovalsCount: number;
  items: ActiveWorkItemSummary[];
}

export interface CentralWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CentralWindowState {
  open: boolean;
  initialTab?: string;
  initialAgentId?: string;
  companionHostAvailable: boolean;
  bounds?: CentralWindowBounds | null;
  visible?: boolean;
}
