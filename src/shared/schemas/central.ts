/**
 * Central Zod Validation Schemas — AI MANSION
 */

import { z } from 'zod';

export const personalityFormalitySchema = z.enum(['casual', 'balanced', 'formal', 'noble']);

export const agentPersonalityInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  agentProfileId: z.string().trim().min(1).max(128).optional(),
  characterId: z.string().trim().min(1).max(128).optional(),
  templateId: z.string().trim().min(1).max(128).optional(),
  socialName: z.string().trim().min(1).max(120),
  formOfAddress: z.string().trim().max(120).optional(),
  tone: z.string().trim().max(160).optional(),
  formality: personalityFormalitySchema.optional(),
  humor: z.string().trim().max(160).optional(),
  behavioralTraits: z.array(z.string().trim().min(1).max(120)).max(24).optional(),
  communicationPreferences: z.array(z.string().trim().min(1).max(160)).max(24).optional(),
  narrativeStyle: z.string().trim().max(240).optional(),
  conversationInstructions: z.string().max(12000).optional(),
  responseStyle: z.string().trim().max(240).optional(),
});

export const personalityTemplateInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1000).optional(),
  formOfAddress: z.string().trim().max(120).optional(),
  tone: z.string().trim().max(160).optional(),
  formality: personalityFormalitySchema.optional(),
  humor: z.string().trim().max(160).optional(),
  behavioralTraits: z.array(z.string().trim().min(1).max(120)).max(24).optional(),
  communicationPreferences: z.array(z.string().trim().min(1).max(160)).max(24).optional(),
  narrativeStyle: z.string().trim().max(240).optional(),
  conversationInstructions: z.string().max(12000).optional(),
  responseStyle: z.string().trim().max(240).optional(),
});

export const providerKindSchema = z.enum([
  'hermes',
  'codex',
  'antigravity',
  'claude',
  'ollama',
  'lmstudio',
  'openai',
  'anthropic',
  'google',
  'nvidia',
  'mock',
]);

export const providerAuthMethodSchema = z.enum(['api_key', 'oauth', 'cli', 'local', 'none']);

export const providerConfigInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  adapterId: z.string().trim().min(1).max(128).optional(),
  providerKind: providerKindSchema,
  name: z.string().trim().min(1).max(140),
  accountLabel: z.string().trim().max(120).optional(),
  authMethod: providerAuthMethodSchema.optional(),
  enabled: z.boolean().optional(),
  baseURL: z.string().trim().max(500).optional(),
  binaryPath: z.string().trim().max(500).optional(),
  defaultModel: z.string().trim().max(240).optional(),
  settings: z.record(z.unknown()).optional(),
  apiKey: z.string().max(2048).optional(),
  clearApiKey: z.boolean().optional(),
});

export const agentProviderBindingInputSchema = z.object({
  agentProfileId: z.string().trim().min(1).max(128).optional(),
  characterId: z.string().trim().min(1).max(128).optional(),
  providerConfigId: z.string().trim().min(1).max(128),
  modelId: z.string().trim().min(1).max(240),
});

export const usageFilterSchema = z.object({
  agentProfileId: z.string().trim().max(128).optional(),
  adapterId: z.string().trim().max(128).optional(),
  modelId: z.string().trim().max(240).optional(),
  providerConfigId: z.string().trim().max(128).optional(),
  projectId: z.string().trim().max(128).optional(),
  sessionId: z.string().trim().max(256).optional(),
  since: z.number().finite().optional(),
  until: z.number().finite().optional(),
  limit: z.number().int().min(1).max(1000).optional(),
});

export const usageLimitInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  scopeType: z.enum(['agent', 'provider_config', 'model', 'global']),
  targetId: z.string().trim().min(1).max(240),
  dailyTokenLimit: z.number().int().positive().nullable().optional(),
  monthlyTokenLimit: z.number().int().positive().nullable().optional(),
  dailyRequestLimit: z.number().int().positive().nullable().optional(),
  monthlyBudgetUsd: z.number().nonnegative().nullable().optional(),
  alertThresholdPct: z.number().min(10).max(100).default(80),
  onLimitAction: z.enum(['notify', 'confirm', 'block']).default('notify'),
  masterOverrideUntil: z.number().finite().nullable().optional(),
  active: z.boolean().default(true),
});

export const providerPricingInputSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  providerId: z.string().trim().min(1).max(128),
  modelPattern: z.string().trim().min(1).max(240),
  inputPer1mUsd: z.number().nonnegative(),
  outputPer1mUsd: z.number().nonnegative(),
});

export const storePurchaseInputSchema = z.object({
  itemId: z.string().trim().min(1).max(128),
  quantity: z.number().int().min(1).max(50).default(1),
});

export const storeInstallSyncSchema = z.object({
  installedCounts: z.record(z.number().int().min(0).max(10_000)),
});

export const controlBindingSchema = z.object({
  action: z.string().trim().min(1).max(80),
  category: z.enum(['movement', 'camera', 'interaction', 'interface', 'builder']),
  labelKey: z.string().trim().min(1).max(120),
  keyLabel: z.string().trim().min(1).max(64),
  physicalCode: z.string().trim().min(1).max(64),
  modifiers: z.array(z.string().trim().max(32)).max(4).optional(),
  godotKeycode: z.number().int().nonnegative().optional(),
});

export const worldSimulationPreferencesSchema = z.object({
  npcLimitMode: z.enum(['unlimited', 'custom']).optional(),
  maxVisibleNpcs: z.number().int().min(1).max(500).optional(),
  showIdleRoster: z.boolean().optional(),
});

export const floorChannelAssignmentSchema = z.object({
  buildingId: z.string().trim().min(1).max(128),
  floor: z.number().int().min(-5).max(20),
  channelIds: z.array(z.string().trim().min(1).max(128)).max(64),
  label: z.string().trim().max(128).optional(),
});

export const roomZoneOverrideSchema = z.object({
  roomId: z.string().trim().min(1).max(128),
  buildingId: z.string().trim().min(1).max(128).optional(),
  floor: z.number().int().min(-5).max(20).optional(),
  zoneType: z.string().trim().min(1).max(64).optional(),
  ownerChannelId: z.string().trim().min(1).max(128).nullable(),
  customLabel: z.string().trim().max(128).optional(),
});

export const officeSpaceConfigSchema = z.object({
  floorAssignments: z.array(floorChannelAssignmentSchema).max(64).optional(),
  roomOverrides: z.array(roomZoneOverrideSchema).max(256).optional(),
});

export const officeSpaceConfigInputSchema = z.object({
  floorAssignments: z.array(floorChannelAssignmentSchema).max(64).default([]),
  roomOverrides: z.array(roomZoneOverrideSchema).max(256).default([]),
});

export const appPreferencesPatchSchema = z.object({
  language: z.enum(['pt-BR', 'en-US']).optional(),
  audio: z
    .object({
      enabled: z.boolean().optional(),
      masterVolume: z.number().min(0).max(1).optional(),
      musicVolume: z.number().min(0).max(1).optional(),
      sfxVolume: z.number().min(0).max(1).optional(),
      ambientVolume: z.number().min(0).max(1).optional(),
      vnSoundEnabled: z.boolean().optional(),
    })
    .optional(),
  graphics: z
    .object({
      renderStyle: z.enum(['native', 'pixelated']).optional(),
      pixelScale: z.number().int().min(2).max(4).optional(),
      displayMode: z.enum(['windowed', 'borderless', 'fullscreen']).optional(),
      resolutionPreset: z.string().trim().min(1).max(40).optional(),
      qualityPreset: z.enum(['low', 'medium', 'high', 'ultra']).optional(),
      msaaOverride: z.enum(['auto', 'off', '2x', '4x', '8x']).optional(),
      vsync: z.boolean().optional(),
      renderScale: z.number().min(0.5).max(1.0).optional(),
      shadowQuality: z.enum(['low', 'medium', 'high']).optional(),
      // Frame-rate cap chosen in the Godot graphics menu (0 = unlimited).
      maxFps: z
        .union([
          z.literal(0),
          z.literal(30),
          z.literal(60),
          z.literal(120),
          z.literal(144),
          z.literal(240),
        ])
        .optional(),
    })
    .optional(),
  controls: z.record(controlBindingSchema).optional(),
  worldTime: z
    .object({
      mode: z.enum(['game', 'realtime']).optional(),
      speed: z.enum(['paused', 'slow', 'normal', 'fast']).optional(),
    })
    .optional(),
  worldSimulation: worldSimulationPreferencesSchema.optional(),
  officeSpace: officeSpaceConfigSchema.optional(),
  ui: z
    .object({
      centralLastTab: z.string().trim().max(64).optional(),
      uiScale: z.number().min(0.8).max(1.5).optional(),
    })
    .optional(),
});
