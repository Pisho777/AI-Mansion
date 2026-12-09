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
  'hermes' | 'codex' | 'antigravity' | 'claude' | 'ollama' | 'lmstudio' | 'mock';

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
  healthy: boolean;
  capabilities: AdapterExtendedCapabilities;
  lastTestedAt?: number | null;
  lastTestOk?: boolean | null;
  lastError?: string | null;
  version?: string | null;
  resolvedBinaryPath?: string | null;
  authStatus?: string | null;
  diagnostics?: AdapterDiagnostics | null;
  createdAt: number;
  updatedAt: number;
}

export interface ProviderConfigInput {
  id?: string;
  adapterId?: AdapterId;
  providerKind: ProviderKind;
  name: string;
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
}

export interface AppPreferences {
  language: SupportedLocale;
  audio: AudioPreferences;
  graphics: GraphicsPreferencesSnapshot;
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

export interface CentralWindowState {
  open: boolean;
  initialTab?: string;
  initialAgentId?: string;
  companionHostAvailable: boolean;
}
