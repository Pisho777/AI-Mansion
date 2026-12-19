/**
 * Shared Schemas — AI MANSION
 * Zod schemas for validation, shared across main, renderer, and adapters.
 */

import { z } from 'zod';

// ============================================================================
// Primitive Schemas
// ============================================================================

const uuidSchema = z.string().uuid({ message: 'Invalid UUID format' });
const positiveIntSchema = z.number().int().positive();
const nonNegativeIntSchema = z.number().int().nonnegative();
const portSchema = z.number().int().min(1).max(65535);

// ============================================================================
// Agent & Adapter Schemas
// ============================================================================

export const adapterIdSchema = z
  .enum(['hermes', 'codex', 'antigravity', 'claude', 'ollama', 'lmstudio', 'mock'])
  .or(z.string());
export type AdapterIdSchema = z.infer<typeof adapterIdSchema>;

export const agentStatusSchema = z.enum([
  'offline',
  'initializing',
  'idle',
  'thinking',
  'working',
  'researching',
  'waiting_response',
  'waiting_approval',
  'finalizing',
  'error',
  'disconnected',
]);
export type AgentStatusSchema = z.infer<typeof agentStatusSchema>;

export const behavioralStateSchema = z.enum([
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
]);
export type BehavioralStateSchema = z.infer<typeof behavioralStateSchema>;

export const agentCapabilitiesSchema = z.object({
  streaming: z.boolean(),
  tools: z.boolean(),
  approvals: z.boolean(),
  fileOperations: z.boolean(),
  webSearch: z.boolean(),
  subagents: z.boolean(),
  reasoning: z.boolean(),
  sessionPersistence: z.boolean(),
  cancellation: z.boolean(),
});
export type AgentCapabilitiesSchema = z.infer<typeof agentCapabilitiesSchema>;

export const typedAgentEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('status_change'),
    payload: z.object({ status: agentStatusSchema, previous: agentStatusSchema }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
  }),
  z.object({
    type: z.literal('message_delta'),
    payload: z.object({ text: z.string(), alreadyStreamed: z.boolean() }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
  }),
  z.object({
    type: z.literal('message_complete'),
    payload: z.object({
      text: z.string(),
      context: z.object({ used: z.number(), size: z.number() }).optional(),
      usage: z
        .object({ promptTokens: z.number(), completionTokens: z.number(), totalTokens: z.number() })
        .optional(),
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
  }),
  z.object({
    type: z.literal('tool_start'),
    payload: z.object({ tool: z.string(), preview: z.string(), toolCallId: z.string() }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
  }),
  z.object({
    type: z.literal('tool_complete'),
    payload: z.object({
      tool: z.string(),
      duration: z.number(),
      preview: z.string(),
      error: z.boolean().optional(),
      toolCallId: z.string(),
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
  }),
  z.object({
    type: z.literal('tool_error'),
    payload: z.object({ tool: z.string(), error: z.string(), toolCallId: z.string() }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
  }),
  z.object({
    type: z.literal('approval_request'),
    payload: z.object({
      approvalId: z.string(),
      tool: z.string(),
      preview: z.string(),
      toolCallId: z.string(),
      input: z.string().optional(),
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('approval_resolved'),
    payload: z.object({
      approvalId: z.string(),
      decision: z.enum(['approve', 'reject', 'approve_always']),
      reason: z.string().optional(),
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('turn_complete'),
    payload: z.object({
      status: z.enum(['completed', 'failed', 'cancelled']),
      usage: z
        .object({ promptTokens: z.number(), completionTokens: z.number(), totalTokens: z.number() })
        .optional(),
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
  }),
  z.object({
    type: z.literal('error'),
    payload: z.object({
      message: z.string(),
      code: z.string().optional(),
      recoverable: z.boolean(),
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('agent:connected'),
    payload: z.object({
      adapterId: adapterIdSchema,
      capabilities: z.array(z.string()),
      connectedAt: z.number(),
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('agent:disconnected'),
    payload: z.object({
      adapterId: adapterIdSchema,
      reason: z.string().optional(),
      disconnectedAt: z.number(),
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('session:started'),
    payload: z.object({
      sessionId: z.string(),
      characterId: z.string(),
      model: z.string().optional(),
      adapterId: adapterIdSchema,
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('session:completed'),
    payload: z.object({
      sessionId: z.string(),
      status: z.enum(['completed', 'failed', 'cancelled']),
      adapterId: adapterIdSchema,
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('execution:started'),
    payload: z.object({
      runId: z.string(),
      sessionId: z.string(),
      adapterId: adapterIdSchema,
      tool: z.string().optional(),
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string(),
    runId: z.string(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('execution:completed'),
    payload: z.object({
      runId: z.string(),
      sessionId: z.string(),
      status: z.enum(['success', 'failed', 'cancelled']),
      adapterId: adapterIdSchema,
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string(),
    runId: z.string(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('execution:failed'),
    payload: z.object({
      runId: z.string(),
      sessionId: z.string(),
      error: z.string(),
      adapterId: adapterIdSchema,
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string(),
    runId: z.string(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('search:started'),
    payload: z.object({
      query: z.string(),
      sessionId: z.string().optional(),
      adapterId: adapterIdSchema,
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('search:completed'),
    payload: z.object({
      query: z.string(),
      results: z.number(),
      sessionId: z.string().optional(),
      adapterId: adapterIdSchema,
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
    reliability: z.enum(['confirmed', 'inferred', 'unknown']).optional(),
  }),
  z.object({
    type: z.literal('environment:event'),
    payload: z.object({
      eventType: z.string(),
      data: z.record(z.unknown()),
      revision: z.number().optional(),
      characterId: z.string().optional(),
      roomId: z.string().optional(),
      floor: z.number().int().optional(),
    }),
    source: adapterIdSchema,
    timestamp: z.number(),
    sessionId: z.string().optional(),
    runId: z.string().optional(),
    sequence: z.number().int().nonnegative().optional(),
    correlationId: z.string().optional(),
  }),
]);
export type TypedAgentEventSchema = z.infer<typeof typedAgentEventSchema>;

export const tokenUsageSchema = z.object({
  promptTokens: z.number(),
  completionTokens: z.number(),
  totalTokens: z.number(),
});

export const sessionConfigSchema = z.object({
  sessionId: uuidSchema,
  characterId: uuidSchema,
  model: z.string().optional(),
  instructions: z.string().optional(),
  tools: z.array(z.string()).optional(),
  permissions: z
    .object({
      allowRead: z.array(z.string()).optional(),
      allowWrite: z.array(z.string()).optional(),
      denyPaths: z.array(z.string()).optional(),
      allowCommands: z.array(z.string()).optional(),
      denyCommands: z.array(z.string()).optional(),
      allowDomains: z.array(z.string()).optional(),
      allowPorts: z.array(portSchema).optional(),
      denyAllNetwork: z.boolean().optional(),
      allowTools: z.array(z.string()).optional(),
      denyTools: z.array(z.string()).optional(),
    })
    .optional(),
  metadata: z.record(z.unknown()).optional(),
});
export type SessionConfigSchema = z.infer<typeof sessionConfigSchema>;

export const messageOptionsSchema = z.object({
  attachments: z
    .array(
      z.object({
        name: z.string(),
        mimeType: z.string(),
        data: z.union([z.string(), z.instanceof(Uint8Array)]),
      })
    )
    .optional(),
  priority: z.enum(['normal', 'high']).optional(),
  stream: z.boolean().optional(),
});

export const permissionSetSchema = z.object({
  allowRead: z.array(z.string()).optional(),
  allowWrite: z.array(z.string()).optional(),
  denyPaths: z.array(z.string()).optional(),
  allowCommands: z.array(z.string()).optional(),
  denyCommands: z.array(z.string()).optional(),
  allowDomains: z.array(z.string()).optional(),
  allowPorts: z.array(portSchema).optional(),
  denyAllNetwork: z.boolean().optional(),
  allowTools: z.array(z.string()).optional(),
  denyTools: z.array(z.string()).optional(),
});

export const adapterConfigSchema = z.object({
  id: adapterIdSchema,
  name: z.string(),
  enabled: z.boolean(),
  providerKind: z
    .enum([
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
    ])
    .optional(),
  hermes: z.object({ baseURL: z.string().url(), apiKey: z.string() }).optional(),
  cloud: z
    .object({
      baseURL: z.string().url().optional(),
      apiKey: z.string(),
      defaultModel: z.string().optional(),
      requestTimeoutMs: z.number().int().positive().optional(),
      maxOutputTokens: z.number().int().positive().optional(),
    })
    .optional(),
  codex: z
    .object({
      codexHome: z.string().optional(),
      binaryPath: z.string().optional(),
      defaultModel: z.string().optional(),
      cwd: z.string().optional(),
      approvalPolicy: z.enum(['untrusted', 'on-request', 'never']).optional(),
      sandbox: z.enum(['read-only', 'workspace-write', 'danger-full-access']).optional(),
      requestTimeoutMs: z.number().int().positive().optional(),
      maxPendingRequests: z.number().int().positive().optional(),
    })
    .optional(),
  antigravity: z
    .object({
      binaryPath: z.string().optional(),
      defaultModel: z.string().optional(),
      cwd: z.string().optional(),
      addDirs: z.array(z.string()).optional(),
      agentName: z.string().optional(),
      mode: z.string().optional(),
      thoughtLevel: z.string().optional(),
      sandbox: z.boolean().optional(),
      requestTimeoutMs: z.number().int().positive().optional(),
    })
    .optional(),
  claude: z
    .object({
      binaryPath: z.string().optional(),
      apiKey: z.string().optional(),
      defaultModel: z.string().optional(),
      cwd: z.string().optional(),
      addDirs: z.array(z.string()).optional(),
      permissionMode: z.enum(['default', 'acceptEdits', 'plan', 'dontAsk']).optional(),
      allowedTools: z.array(z.string()).optional(),
      disallowedTools: z.array(z.string()).optional(),
      maxTurns: z.number().int().positive().optional(),
      requestTimeoutMs: z.number().int().positive().optional(),
    })
    .optional(),
  ollama: z
    .object({
      baseURL: z.string().url(),
      defaultModel: z.string(),
      keepAlive: z.union([z.string(), z.number()]).optional(),
      requestTimeoutMs: z.number().int().positive().optional(),
      allowRemoteHost: z.boolean().optional(),
    })
    .optional(),
  lmstudio: z
    .object({
      baseURL: z.string().url(),
      defaultModel: z.string(),
      requestTimeoutMs: z.number().int().positive().optional(),
      allowRemoteHost: z.boolean().optional(),
    })
    .optional(),
  mock: z
    .object({
      latencyMs: z.number().optional(),
      errorRate: z.number().optional(),
      capabilities: agentCapabilitiesSchema.partial().optional(),
      version: z.string().optional(),
    })
    .optional(),
});

// ============================================================================
// Character Schemas
// ============================================================================

export const spriteSheetConfigSchema = z.object({
  frameWidth: positiveIntSchema,
  frameHeight: positiveIntSchema,
  animations: z.record(
    z.object({
      frames: z.array(positiveIntSchema),
      frameRate: positiveIntSchema,
      repeat: z.boolean(),
      directions: z.number().int().min(1).max(8).optional(),
    })
  ),
});

export const characterVisualPaletteSchema = z.object({
  primary: z.string(),
  secondary: z.string(),
  accent: z.string(),
  hair: z.string(),
  skin: z.string(),
  eyes: z.string(),
  outfit: z.string(),
});

export const characterAppearanceSchema = z.object({
  visualId: z.string().optional(),
  palette: characterVisualPaletteSchema.optional(),
  outfit: z.enum(['maid_classic', 'tech_lab', 'scholar_robe', 'casual_lounge']).optional(),
  accessories: z.array(z.enum(['none', 'headband', 'glasses', 'headphones', 'ribbon'])).optional(),
  defaultPose: z
    .enum(['neutral', 'thinking', 'working', 'greeting', 'celebrating', 'resting'])
    .optional(),
  defaultExpression: z
    .enum([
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
    ])
    .optional(),
  worldSprite: z.string(),
  worldSpriteConfig: spriteSheetConfigSchema,
  vnSprites: z.record(z.string()),
  vnBackground: z.string(),
  vnPoses: z.record(z.string()).optional(),
});

export const animationConfigSchema = z.object({
  idle: z.string(),
  walk: z.string(),
  run: z.string().optional(),
  sit: z.string(),
  work: z.string(),
  talk: z.string().optional(),
  read: z.string().optional(),
  rest: z.string().optional(),
  sleep: z.string(),
  drink: z.string(),
  interact: z.string(),
});

export const characterMemorySchema = z.object({
  conversationHistory: z.array(
    z.object({
      id: uuidSchema,
      timestamp: z.number(),
      role: z.enum(['user', 'assistant']),
      content: z.string(),
      sessionId: z.string().optional(),
      status: z.enum(['sent', 'streaming', 'completed', 'interrupted', 'error']).optional(),
      starred: z.boolean().optional(),
      errorDetail: z.string().optional(),
      metadata: z.record(z.unknown()).optional(),
    })
  ),
  taskHistory: z.array(
    z.object({
      id: uuidSchema,
      timestamp: z.number(),
      description: z.string(),
      status: z.enum(['pending', 'running', 'completed', 'failed', 'cancelled']),
      result: z.string().optional(),
      agentId: adapterIdSchema,
    })
  ),
  preferences: z.record(z.unknown()),
  facts: z.array(z.string()),
});

export const visualPreferencesSchema = z.object({
  theme: z.enum(['dark', 'light', 'auto']).optional(),
  animationSpeed: z.number().positive().optional(),
  typingSpeedMs: z.number().int().min(0).max(200).optional(),
  reducedMotion: z.boolean().optional(),
  highContrast: z.boolean().optional(),
});

export const characterSchema = z.object({
  id: uuidSchema,
  name: z.string().min(1).max(100),
  description: z.string().max(1000),
  personality: z.string().max(2000),
  appearance: characterAppearanceSchema,
  function: z.string().max(200),
  department: z.string().max(100),
  agentId: adapterIdSchema,
  modelId: z.string().optional(),
  tools: z.array(z.string()),
  memory: characterMemorySchema,
  visualPreferences: visualPreferencesSchema.optional(),
  workstation: uuidSchema,
  restLocation: uuidSchema,
  animationConfig: animationConfigSchema,
  createdAt: z.number(),
  updatedAt: z.number(),
});

// ============================================================================
// Mansion / World Schemas
// ============================================================================

export const tilemapConfigSchema = z.object({
  width: positiveIntSchema,
  height: positiveIntSchema,
  tileWidth: positiveIntSchema,
  tileHeight: positiveIntSchema,
  layers: z.array(
    z.object({
      name: z.string(),
      data: z.array(z.number().int()),
      visible: z.boolean(),
      collision: z.boolean().optional(),
    })
  ),
  tilesets: z.array(
    z.object({
      name: z.string(),
      image: z.string(),
      firstGid: positiveIntSchema,
      tileWidth: positiveIntSchema,
      tileHeight: positiveIntSchema,
      spacing: nonNegativeIntSchema,
      margin: nonNegativeIntSchema,
    })
  ),
});

export const rectangleSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});

export const pointSchema = z.object({
  x: z.number(),
  y: z.number(),
});

export const locationSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  type: z.enum(['room', 'corridor', 'outdoor', 'special']),
  bounds: rectangleSchema,
  properties: z.record(z.unknown()),
  connectedLocations: z.array(uuidSchema),
});

export const spawnPointSchema = z.object({
  id: uuidSchema,
  locationId: uuidSchema,
  position: pointSchema,
  direction: z.number(),
  characterTypes: z.array(z.string()).optional(),
});

export const navigationNodeSchema = z.object({
  id: uuidSchema,
  position: pointSchema,
  locationId: uuidSchema,
  type: z.enum(['waypoint', 'door', 'interactable', 'spawn']),
});

export const navigationEdgeSchema = z.object({
  from: uuidSchema,
  to: uuidSchema,
  cost: z.number().positive(),
  bidirectional: z.boolean(),
});

export const navigationGraphSchema = z.object({
  nodes: z.array(navigationNodeSchema),
  edges: z.array(navigationEdgeSchema),
});

export const mansionMapSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  tilemap: tilemapConfigSchema,
  locations: z.array(locationSchema),
  spawnPoints: z.array(spawnPointSchema),
  navigationGraph: navigationGraphSchema,
});

// ============================================================================
// Task Schemas
// ============================================================================

export const taskStatusSchema = z.enum([
  'pending',
  'assigned',
  'running',
  'waiting_approval',
  'paused',
  'completed',
  'failed',
  'cancelled',
  'rejected',
]);

export const deliverableCheckStatusSchema = z.enum([
  'valid',
  'missing',
  'invalid_path',
  'access_denied',
  'empty_or_invalid',
  'inconclusive',
  'validation_error',
]);

export const deliverableCheckItemSchema = z.object({
  requestedPath: z.string(),
  resolvedPath: z.string().optional(),
  kind: z.enum(['file', 'directory']),
  status: deliverableCheckStatusSchema,
  required: z.boolean(),
  sizeBytes: z.number().optional(),
  sha256: z.string().optional(),
  isTemporary: z.boolean().optional(),
  extension: z.string().optional(),
  readable: z.boolean(),
  error: z.string().optional(),
});

export const deliverableVerificationSummarySchema = z.object({
  status: deliverableCheckStatusSchema,
  checkedAt: z.number(),
  totalExpected: z.number().int().nonnegative(),
  validCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  inconclusiveCount: z.number().int().nonnegative(),
  items: z.array(deliverableCheckItemSchema),
  notes: z.string(),
});

export const validationRunStatusSchema = z.enum([
  'passed',
  'failed',
  'timed_out',
  'cancelled',
  'denied',
  'inconclusive',
  'skipped',
]);

export const validationRunResultSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  executionId: z.string().optional(),
  commandId: z.string(),
  executable: z.string(),
  args: z.array(z.string()),
  cwd: z.string(),
  status: validationRunStatusSchema,
  exitCode: z.number().nullable().optional(),
  stdout: z.string(),
  stderr: z.string(),
  durationMs: z.number(),
  startedAt: z.number(),
  completedAt: z.number(),
  notes: z.string().optional(),
});

export const taskResultSchema = z.object({
  success: z.boolean(),
  output: z.string().optional(),
  files: z.array(z.string()).optional(),
  error: z.string().optional(),
  reviewedBy: z.string().optional(),
  reviewedAt: z.number().optional(),
  reviewNotes: z.string().optional(),
  deliverableVerification: deliverableVerificationSummarySchema.optional(),
  validationRuns: z.array(validationRunResultSchema).optional(),
  validationStatus: z.enum(['passed', 'failed', 'inconclusive']).optional(),
  qaDecision: z.enum(['approved', 'rejected', 'revision_requested', 'inconclusive']).optional(),
});

export const subtaskSchema = z.object({
  id: uuidSchema,
  taskId: uuidSchema,
  title: z.string(),
  description: z.string(),
  assignee: adapterIdSchema.optional(),
  status: taskStatusSchema,
  acceptanceCriteria: z.array(z.string()),
  result: taskResultSchema.optional(),
});

export const taskSchema = z.object({
  id: uuidSchema,
  title: z.string().min(1).max(200),
  description: z.string(),
  priority: z.enum(['low', 'normal', 'high', 'critical']),
  status: taskStatusSchema,
  assignee: adapterIdSchema.optional(),
  creator: z.enum(['master', 'hermes', 'system', 'supervisor', 'workflow']),
  createdAt: z.number(),
  updatedAt: z.number(),
  startedAt: z.number().optional(),
  completedAt: z.number().optional(),
  dueAt: z.number().optional(),
  dependencies: z.array(uuidSchema),
  subtasks: z.array(subtaskSchema),
  acceptanceCriteria: z.array(z.string()),
  result: taskResultSchema.optional(),
  metadata: z.record(z.unknown()),
});

// ============================================================================
// Configuration Schemas
// ============================================================================

export const windowConfigSchema = z.object({
  width: positiveIntSchema,
  height: positiveIntSchema,
  minWidth: positiveIntSchema,
  minHeight: positiveIntSchema,
  fullscreen: z.boolean(),
  resizable: z.boolean(),
  title: z.string(),
  icon: z.string(),
});

export const cameraConfigSchema = z.object({
  zoom: z.number().positive(),
  minZoom: z.number().positive(),
  maxZoom: z.number().positive(),
  smoothing: z.number().min(0).max(1),
  bounds: rectangleSchema.optional(),
});

export const masterPlayerStateSchema = z.object({
  name: z.string().min(1),
  mapId: z.enum(['garden', 'ground_floor']),
  x: z.number(),
  y: z.number(),
  facing: z.enum(['down', 'up', 'left', 'right']),
});

export const mansionConfigSchema = z.object({
  defaultMap: z.string(),
  tileSize: positiveIntSchema,
  camera: cameraConfigSchema,
  dayNightCycle: z.boolean(),
  timeScale: z.number().positive(),
  cameraMode: z.enum(['follow', 'free']).optional(),
  masterPosition: masterPlayerStateSchema.optional(),
  audioEnabled: z.boolean().optional(),
});

export const securityConfigSchema = z.object({
  permissionProfiles: z.record(permissionSetSchema),
  approvalTimeoutMs: positiveIntSchema,
  defaultDeny: z.boolean(),
  auditLogEnabled: z.boolean(),
  auditLogRetentionDays: positiveIntSchema,
});

export const vnConfigSchema = z.object({
  typingSpeedMin: positiveIntSchema,
  typingSpeedMax: positiveIntSchema,
  defaultExpression: z.string(),
  transitionDuration: positiveIntSchema,
  historyLimit: positiveIntSchema,
  autoScroll: z.boolean(),
  soundEnabled: z.boolean(),
});

export const performanceConfigSchema = z.object({
  targetFPS: positiveIntSchema,
  maxCharacters: positiveIntSchema,
  textureAtlasSize: positiveIntSchema,
  chunkLoadRadius: positiveIntSchema,
  gcIntervalMs: positiveIntSchema,
});

export const appConfigSchema = z.object({
  version: z.string(),
  window: windowConfigSchema,
  mansion: mansionConfigSchema,
  agents: z.record(adapterConfigSchema),
  security: securityConfigSchema,
  vn: vnConfigSchema,
  performance: performanceConfigSchema,
});

// ============================================================================
// Type Exports
// ============================================================================

export type PermissionSetSchema = z.infer<typeof permissionSetSchema>;
export type AdapterConfigSchema = z.infer<typeof adapterConfigSchema>;
export type CharacterSchema = z.infer<typeof characterSchema>;
export type CharacterAppearanceSchema = z.infer<typeof characterAppearanceSchema>;
export type MansionMapSchema = z.infer<typeof mansionMapSchema>;
export type TaskSchema = z.infer<typeof taskSchema>;
export type AppConfigSchema = z.infer<typeof appConfigSchema>;

export * from './bridge';
export * from './organization';
export * from './central';
export * from './channel';
export * from './video-deliverables';
export * from './blueprint';
export * from './provider-quota';
