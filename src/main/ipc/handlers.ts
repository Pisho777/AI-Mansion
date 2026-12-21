/**
 * Agent & Session IPC Handlers — AI MANSION
 * Bridges Electron IPC to AdapterRegistry, ApprovalManager, and TraceContext.
 * Never exposes secrets or raw credentials to the Renderer.
 */

import { z } from 'zod';
import type {
  AdapterId,
  AdapterPublicInfo,
  ApprovalDecision,
  BuildingFloorCapacityView,
  HealthCheckResult,
  MessageOptions,
  OfficeSpaceConfig,
  OrganizationalAgentProfile,
  SessionConfig,
  TypedAgentEvent,
  VNCancelResult,
} from '@shared/types';
import {
  messageOptionsSchema,
  officeSpaceConfigInputSchema,
  permissionSetSchema,
} from '@shared/schemas';
import { ValidationError, generateUUID } from '@shared/utils';
import type { OfficePresenceSnapshot } from '../orchestration/office-presence-service';
import type { AdapterRegistry } from '../adapters';
import type { EventBus } from '../events/event-bus';
import type { UsageTracker } from '../events/usage-tracker';
import type { StructuredLogger } from '../observability/structured-logger';
import { TraceContext } from '../observability/trace-context';
import type { ApprovalManager } from '../security/approval-manager';
import { inferAdapterApprovalType } from '../security/ceo-approval-gate';
import { AGENT_IPC_CHANNELS } from './channels';

const nonEmptyStringSchema = z.string().trim().min(1);

const createSessionInputSchema = z.object({
  sessionId: nonEmptyStringSchema.optional(),
  characterId: nonEmptyStringSchema,
  model: z.string().optional(),
  instructions: z.string().optional(),
  cwd: nonEmptyStringSchema.optional(),
  tools: z.array(z.string()).optional(),
  permissions: permissionSetSchema.optional(),
  metadata: z.record(z.unknown()).optional(),
});

const sendMessageInputSchema = z.object({
  sessionId: nonEmptyStringSchema,
  message: z.string(),
  options: messageOptionsSchema.optional(),
  adapterId: nonEmptyStringSchema.optional(),
});

const resolveApprovalInputSchema = z.object({
  approvalId: nonEmptyStringSchema,
  decision: z.enum(['approve', 'reject', 'approve_always']),
  reason: z.string().optional(),
  adapterId: nonEmptyStringSchema.optional(),
});

const locateInWorldInputSchema = z.object({
  sessionId: nonEmptyStringSchema.optional(),
  characterId: nonEmptyStringSchema.optional(),
  agentId: nonEmptyStringSchema.optional(),
  mode: z.enum(['focus', 'teleport']).default('focus'),
});

const assignWorkstationInputSchema = z.object({
  profileId: nonEmptyStringSchema,
  workstationId: nonEmptyStringSchema.nullable(),
});

const autoAssignWorkstationsInputSchema = z.string().trim().min(1).max(128).optional();

export interface OfficePresenceHandlers {
  getOfficePresence: () => OfficePresenceSnapshot;
  getOfficeCapacities: () => BuildingFloorCapacityView[];
  updateOfficeSpace: (config: OfficeSpaceConfig) => OfficeSpaceConfig;
  assignWorkstation: (
    profileId: string,
    workstationId: string | null
  ) => OrganizationalAgentProfile;
  autoAssignWorkstations: (channelId?: string) => OrganizationalAgentProfile[];
}

export interface WorldLocateRequest {
  sessionId?: string;
  characterId?: string;
  agentId?: string;
  mode: 'focus' | 'teleport';
}

export interface WorldLocateResult {
  ok: boolean;
  deliveredClients: number;
  message: string;
}

export interface EventSender {
  send(channel: string, payload: unknown): void;
}

export interface AgentIPCHandlersDeps {
  registry: AdapterRegistry;
  approvalManager: ApprovalManager;
  logger: StructuredLogger;
  getEventSender: () => EventSender | null;
  eventBus?: EventBus;
  usageTracker?: UsageTracker;
  onLocateInWorld?: (req: WorldLocateRequest) => WorldLocateResult;
}

export interface SessionMapping {
  sessionId: string;
  adapterId: string;
  /** How the session was opened, so it can be reopened when the adapter forgets it */
  config?: Omit<SessionConfig, 'sessionId'>;
}

/** The adapter no longer knows the session (it restarted, reconnected or dropped it). */
function isSessionNotFound(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'SESSION_NOT_FOUND'
  );
}

export class AgentIPCHandlers {
  private readonly registry: AdapterRegistry;
  private readonly approvalManager: ApprovalManager;
  private readonly logger: StructuredLogger;
  /** Builds the config of a stored conversation (agent prompt, folder, history) for reopening. */
  private sessionConfigResolver:
    ((sessionId: string) => Omit<SessionConfig, 'sessionId'> | null) | null = null;
  private readonly getEventSender: () => EventSender | null;
  private readonly eventBus?: EventBus;
  private readonly usageTracker?: UsageTracker;
  private worldLocateHandler?: (req: WorldLocateRequest) => WorldLocateResult;
  private officePresenceHandlers?: OfficePresenceHandlers;
  private readonly sessions = new Map<string, SessionMapping>();
  private readonly activeTurnSessions = new Map<string, { runId: string; adapterId: AdapterId }>();
  private readonly completedTurnSessions = new Set<string>();
  private readonly pendingExternalApprovals = new Map<
    string,
    { adapterId: AdapterId; resolved: boolean }
  >();

  constructor(deps: AgentIPCHandlersDeps) {
    this.registry = deps.registry;
    this.approvalManager = deps.approvalManager;
    this.logger = deps.logger;
    this.getEventSender = deps.getEventSender;
    this.eventBus = deps.eventBus;
    this.usageTracker = deps.usageTracker;
    this.worldLocateHandler = deps.onLocateInWorld;
  }

  setWorldLocateHandler(handler: (req: WorldLocateRequest) => WorldLocateResult): void {
    this.worldLocateHandler = handler;
  }

  setOfficePresenceHandlers(handlers: OfficePresenceHandlers): void {
    this.officePresenceHandlers = handlers;
  }

  getOfficePresence(): OfficePresenceSnapshot {
    if (!this.officePresenceHandlers) {
      throw new ValidationError('Serviço de presença do escritório ainda não inicializado.');
    }
    return this.officePresenceHandlers.getOfficePresence();
  }

  getOfficeCapacities(): BuildingFloorCapacityView[] {
    if (!this.officePresenceHandlers) {
      throw new ValidationError('Serviço de presença do escritório ainda não inicializado.');
    }
    return this.officePresenceHandlers.getOfficeCapacities();
  }

  updateOfficeSpace(rawConfig: unknown): OfficeSpaceConfig {
    if (!this.officePresenceHandlers) {
      throw new ValidationError('Serviço de presença do escritório ainda não inicializado.');
    }
    const parsed = officeSpaceConfigInputSchema.safeParse(rawConfig);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Configuração espacial do escritório inválida.'
      );
    }
    return this.officePresenceHandlers.updateOfficeSpace(parsed.data);
  }

  assignWorkstation(rawPayload: unknown): OrganizationalAgentProfile {
    if (!this.officePresenceHandlers) {
      throw new ValidationError('Serviço de presença do escritório ainda não inicializado.');
    }
    const parsed = assignWorkstationInputSchema.safeParse(rawPayload);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Parâmetros inválidos para atribuir estação.'
      );
    }
    return this.officePresenceHandlers.assignWorkstation(
      parsed.data.profileId,
      parsed.data.workstationId
    );
  }

  autoAssignWorkstations(rawChannelId?: unknown): OrganizationalAgentProfile[] {
    if (!this.officePresenceHandlers) {
      throw new ValidationError('Serviço de presença do escritório ainda não inicializado.');
    }
    const parsed = autoAssignWorkstationsInputSchema.safeParse(
      rawChannelId === null || rawChannelId === '' ? undefined : rawChannelId
    );
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'channelId inválido para auto-atribuição.'
      );
    }
    return this.officePresenceHandlers.autoAssignWorkstations(parsed.data);
  }

  locateInWorld(rawPayload: unknown): WorldLocateResult {
    const parsed = locateInWorldInputSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return {
        ok: false,
        deliveredClients: 0,
        message: parsed.error.issues[0]?.message ?? 'Parâmetros inválidos para localizar agente.',
      };
    }
    if (!this.worldLocateHandler) {
      return {
        ok: false,
        deliveredClients: 0,
        message: 'Ponte do mundo 3D indisponível no momento.',
      };
    }
    return this.worldLocateHandler(parsed.data);
  }

  listAgents(): AdapterPublicInfo[] {
    return this.registry.listPublicInfo();
  }

  getAgent(id: string): AdapterPublicInfo | null {
    const parsedId = nonEmptyStringSchema.safeParse(id);
    if (!parsedId.success) return null;
    return this.registry.listPublicInfo().find(info => info.id === parsedId.data) ?? null;
  }

  /**
   * Retorna uso agregado por modelo (I-HER-004).
   */
  getUsageByModel(): {
    models: Array<{
      model: string;
      totalPromptTokens: number;
      totalCompletionTokens: number;
      totalTokens: number;
      requestCount: number;
      lastUsedAt: number;
    }>;
    overall: {
      totalPromptTokens: number;
      totalCompletionTokens: number;
      totalTokens: number;
      totalRequests: number;
    };
  } {
    return (
      this.usageTracker?.getUsageByModel() ?? {
        models: [],
        overall: {
          totalPromptTokens: 0,
          totalCompletionTokens: 0,
          totalTokens: 0,
          totalRequests: 0,
        },
      }
    );
  }

  /**
   * Retorna uso agregado por agente (I-HER-004).
   */
  getUsageByAgent(): {
    agents: Array<{
      adapterId: string;
      totalPromptTokens: number;
      totalCompletionTokens: number;
      totalTokens: number;
      requestCount: number;
      lastUsedAt: number;
    }>;
    overall: {
      totalPromptTokens: number;
      totalCompletionTokens: number;
      totalTokens: number;
      totalRequests: number;
    };
  } {
    return (
      this.usageTracker?.getUsageByAgent() ?? {
        agents: [],
        overall: {
          totalPromptTokens: 0,
          totalCompletionTokens: 0,
          totalTokens: 0,
          totalRequests: 0,
        },
      }
    );
  }

  /**
   * Retorna uso agregado por sessão (I-HER-004).
   */
  getUsageBySession(): {
    sessions: Array<{
      sessionId: string;
      totalPromptTokens: number;
      totalCompletionTokens: number;
      totalTokens: number;
      requestCount: number;
      lastUsedAt: number;
    }>;
    overall: {
      totalPromptTokens: number;
      totalCompletionTokens: number;
      totalTokens: number;
      totalRequests: number;
    };
  } {
    return (
      this.usageTracker?.getUsageBySession() ?? {
        sessions: [],
        overall: {
          totalPromptTokens: 0,
          totalCompletionTokens: 0,
          totalTokens: 0,
          totalRequests: 0,
        },
      }
    );
  }

  /**
   * Retorna todas as estatísticas de uso (I-HER-004).
   */
  getAllUsage() {
    return (
      this.usageTracker?.getAllUsage() ?? {
        byModel: {
          models: [],
          overall: {
            totalPromptTokens: 0,
            totalCompletionTokens: 0,
            totalTokens: 0,
            totalRequests: 0,
          },
        },
        byAgent: {
          agents: [],
          overall: {
            totalPromptTokens: 0,
            totalCompletionTokens: 0,
            totalTokens: 0,
            totalRequests: 0,
          },
        },
        bySession: {
          sessions: [],
          overall: {
            totalPromptTokens: 0,
            totalCompletionTokens: 0,
            totalTokens: 0,
            totalRequests: 0,
          },
        },
      }
    );
  }

  async checkHealth(id: string): Promise<HealthCheckResult> {
    const parsedId = nonEmptyStringSchema.safeParse(id);
    if (!parsedId.success) {
      return { healthy: false, details: 'Invalid adapter id' };
    }
    return TraceContext.runWith({}, async () => {
      const adapter = this.registry.getAdapter(parsedId.data);
      if (!adapter) {
        return { healthy: false, details: `Adapter "${parsedId.data}" not found` };
      }
      return adapter.healthCheck();
    });
  }

  async createSession(
    adapterId: string,
    config: Omit<SessionConfig, 'sessionId'> & { sessionId?: string }
  ): Promise<string> {
    const parsedAdapterId = nonEmptyStringSchema.parse(adapterId);
    const parsedConfig = createSessionInputSchema.parse(config);

    return TraceContext.runWith({}, async () => {
      const adapter = this.registry.getAdapter(parsedAdapterId);
      if (!adapter) {
        throw new Error(`Adapter "${parsedAdapterId}" is not registered or enabled`);
      }

      const sessionId = parsedConfig.sessionId ?? generateUUID();
      const internalId = await adapter.createSession({
        ...parsedConfig,
        sessionId,
      });

      const openConfig: Omit<SessionConfig, 'sessionId'> = { ...parsedConfig };
      delete (openConfig as { sessionId?: string }).sessionId;
      this.sessions.set(internalId, {
        sessionId: internalId,
        adapterId: parsedAdapterId,
        config: openConfig,
      });
      this.logger.info({
        action: 'session_created',
        agentId: parsedAdapterId,
        sessionId: internalId,
      });

      // Emit session:started event via EventBus
      this.eventBus?.emitEvent({
        type: 'session:started',
        payload: {
          sessionId: internalId,
          characterId: parsedConfig.characterId,
          model: parsedConfig.model,
          adapterId: parsedAdapterId,
        },
        source: parsedAdapterId,
        timestamp: Date.now(),
        sessionId: internalId,
        reliability: 'confirmed',
      });

      return internalId;
    });
  }

  setSessionConfigResolver(
    resolver: ((sessionId: string) => Omit<SessionConfig, 'sessionId'> | null) | null
  ): void {
    this.sessionConfigResolver = resolver;
  }

  getSessionMapping(sessionId: string): SessionMapping | null {
    return this.sessions.get(sessionId) ?? null;
  }

  isTurnActive(sessionId: string): boolean {
    return this.activeTurnSessions.has(sessionId);
  }

  async ensureSession(
    adapterId: string,
    config: Omit<SessionConfig, 'sessionId'> & { sessionId?: string }
  ): Promise<string> {
    if (config.sessionId && this.sessions.has(config.sessionId)) {
      return config.sessionId;
    }
    return this.createSession(adapterId, config);
  }

  private resolveStoredSessionConfig(sessionId: string): Omit<SessionConfig, 'sessionId'> | null {
    try {
      return this.sessionConfigResolver?.(sessionId) ?? null;
    } catch {
      return null;
    }
  }

  closeSession(sessionId: string): boolean {
    const parsedId = nonEmptyStringSchema.safeParse(sessionId);
    if (!parsedId.success) return false;
    const mapping = this.sessions.get(parsedId.data);
    const existed = this.sessions.delete(parsedId.data);
    if (existed && mapping) {
      this.logger.info({
        action: 'session_closed',
        sessionId: parsedId.data,
      });

      // Emit session:completed event via EventBus
      this.eventBus?.emitEvent({
        type: 'session:completed',
        payload: {
          sessionId: parsedId.data,
          status: 'completed',
          adapterId: mapping.adapterId,
        },
        source: mapping.adapterId,
        timestamp: Date.now(),
        sessionId: parsedId.data,
        reliability: 'confirmed',
      });
    }
    return existed;
  }

  async sendMessage(payload: {
    sessionId: string;
    message: string;
    options?: MessageOptions;
    adapterId?: string;
  }): Promise<{
    success: boolean;
    traceId: string;
    runId?: string;
    streamingSupported?: boolean;
    eventsCount?: number;
    error?: string;
  }> {
    const parsed = sendMessageInputSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        traceId: TraceContext.getOrCreate().traceId,
        error: 'Invalid sendMessage payload',
      };
    }

    return TraceContext.runWith({}, async () => {
      const traceId = TraceContext.getOrCreate().traceId;
      const runId = generateUUID();
      const sessionId = parsed.data.sessionId;
      const mapping = this.sessions.get(sessionId);
      const adapterId = parsed.data.adapterId ?? mapping?.adapterId;

      if (!adapterId) {
        return {
          success: false,
          traceId,
          runId,
          error: `No adapter associated with session "${sessionId}"`,
        };
      }

      const adapter = this.registry.getAdapter(adapterId);
      if (!adapter) {
        return {
          success: false,
          traceId,
          runId,
          error: this.registry.describeUnavailable(adapterId),
        };
      }

      const streamingSupported = adapter.capabilities.streaming;
      this.completedTurnSessions.delete(sessionId);
      this.activeTurnSessions.set(sessionId, { runId, adapterId });

      // Emit execution:started event via EventBus
      this.eventBus?.emitEvent({
        type: 'execution:started',
        payload: {
          runId,
          sessionId,
          adapterId,
        },
        source: adapterId,
        timestamp: Date.now(),
        sessionId,
        runId,
        reliability: 'confirmed',
      });

      const sender = this.getEventSender();
      let eventsCount = 0;
      let sequence = 0;

      try {
        let stream: AsyncIterable<TypedAgentEvent>;
        try {
          stream = await adapter.sendMessage(sessionId, parsed.data.message, parsed.data.options);
        } catch (err) {
          if (!isSessionNotFound(err)) throw err;
          // The adapter lost the session (restart or reconnect). Reopen it under the same id,
          // so providers that keep history by session id (Hermes) carry on, and send again once.
          await adapter.createSession({
            ...(mapping?.config ??
              this.resolveStoredSessionConfig(sessionId) ?? { characterId: adapterId }),
            sessionId,
          });
          if (!mapping) {
            this.sessions.set(sessionId, {
              sessionId,
              adapterId,
              config: this.resolveStoredSessionConfig(sessionId) ?? undefined,
            });
          }
          this.logger.warn({
            action: 'session_reopened',
            agentId: adapterId,
            sessionId,
          });
          stream = await adapter.sendMessage(sessionId, parsed.data.message, parsed.data.options);
        }

        for await (const rawEvent of stream) {
          eventsCount++;
          sequence++;
          const event: TypedAgentEvent = {
            ...rawEvent,
            sessionId: rawEvent.sessionId ?? sessionId,
            runId: rawEvent.runId ?? runId,
            sequence: rawEvent.sequence ?? sequence,
            correlationId: rawEvent.correlationId ?? traceId,
          };
          if (event.type === 'approval_request') {
            this.registerExternalApproval(event, adapterId);
          }
          this.eventBus?.emitEvent(event);
          sender?.send(AGENT_IPC_CHANNELS.AGENT_EVENT, event);
        }

        // Emit execution:completed event via EventBus
        this.eventBus?.emitEvent({
          type: 'execution:completed',
          payload: {
            runId,
            sessionId,
            status: 'success',
            adapterId,
          },
          source: adapterId,
          timestamp: Date.now(),
          sessionId,
          runId,
          reliability: 'confirmed',
        });

        return {
          success: true,
          traceId,
          runId,
          streamingSupported,
          eventsCount,
        };
      } catch (err) {
        const safeError = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
        sequence++;

        // Emit execution:failed event via EventBus
        this.eventBus?.emitEvent({
          type: 'execution:failed',
          payload: {
            runId,
            sessionId,
            error: safeError,
            adapterId,
          },
          source: adapterId,
          timestamp: Date.now(),
          sessionId,
          runId,
          reliability: 'confirmed',
        });

        const errorEvent: TypedAgentEvent = {
          type: 'error',
          payload: {
            message: safeError,
            code: 'STREAM_ERROR',
            recoverable: true,
          },
          source: adapterId,
          timestamp: Date.now(),
          sessionId,
          runId,
          sequence,
          correlationId: traceId,
        };
        this.eventBus?.emitEvent(errorEvent);
        sender?.send(AGENT_IPC_CHANNELS.AGENT_EVENT, errorEvent);
        return {
          success: false,
          traceId,
          runId,
          streamingSupported,
          eventsCount,
          error: safeError,
        };
      } finally {
        this.activeTurnSessions.delete(sessionId);
        this.completedTurnSessions.add(sessionId);
      }
    });
  }

  async resolveApproval(payload: {
    approvalId: string;
    decision: ApprovalDecision;
    reason?: string;
    adapterId?: string;
  }): Promise<{ success: boolean; error?: string }> {
    const parsed = resolveApprovalInputSchema.safeParse(payload);
    if (!parsed.success) {
      return { success: false, error: 'Invalid resolveApproval payload' };
    }

    return TraceContext.runWith({}, async () => {
      const tracked = this.pendingExternalApprovals.get(parsed.data.approvalId);
      const resolvedInManager = this.approvalManager.resolve(
        parsed.data.approvalId,
        parsed.data.decision,
        parsed.data.reason
      );

      // If tracked through registerExternalApproval, resolve in adapter when not yet forwarded
      const targetAdapterId = parsed.data.adapterId ?? tracked?.adapterId;
      if (targetAdapterId && (!tracked || !tracked.resolved)) {
        if (tracked) {
          tracked.resolved = true;
          this.pendingExternalApprovals.delete(parsed.data.approvalId);
        }
        const adapter = this.registry.getAdapter(targetAdapterId);
        if (adapter) {
          const adapterDecision = parsed.data.decision === 'reject' ? 'reject' : 'approve';
          await adapter.resolveApproval(
            parsed.data.approvalId,
            adapterDecision,
            parsed.data.reason
          );
        }
      }

      // Emit approval_resolved event via EventBus
      this.eventBus?.emitEvent({
        type: 'approval_resolved',
        payload: {
          approvalId: parsed.data.approvalId,
          decision: parsed.data.decision,
          reason: parsed.data.reason,
        },
        source: targetAdapterId ?? 'system',
        timestamp: Date.now(),
        reliability: 'confirmed',
      });

      return { success: resolvedInManager || Boolean(targetAdapterId) };
    });
  }

  private registerExternalApproval(
    event: Extract<TypedAgentEvent, { type: 'approval_request' }>,
    adapterId: AdapterId
  ): void {
    const { approvalId, tool, preview } = event.payload;
    if (this.pendingExternalApprovals.has(approvalId)) return;

    this.pendingExternalApprovals.set(approvalId, { adapterId, resolved: false });

    void this.approvalManager
      .requestDetailed({
        id: approvalId,
        agentId: event.source,
        type: inferAdapterApprovalType(tool),
        resource: tool,
        preview,
        details: event.payload.input ? { input: event.payload.input } : undefined,
        correlationId: event.correlationId,
      })
      .then(async ({ decision, reason }) => {
        const entry = this.pendingExternalApprovals.get(approvalId);
        if (!entry || entry.resolved) return;
        entry.resolved = true;
        this.pendingExternalApprovals.delete(approvalId);

        const adapter = this.registry.getAdapter(entry.adapterId);
        if (!adapter) return;
        const adapterDecision = decision === 'reject' ? 'reject' : 'approve';
        try {
          await adapter.resolveApproval(
            approvalId,
            adapterDecision,
            reason ?? 'ApprovalManager resolution'
          );
        } catch (err) {
          this.logger.warn({
            action: 'external_approval_forward_failed',
            agentId: entry.adapterId,
            payload: {
              approvalId,
              error: err instanceof Error ? err.message : 'Unknown error',
            },
          });
        }
      });
  }

  async cancelTurn(sessionId: string): Promise<VNCancelResult> {
    const parsedId = nonEmptyStringSchema.safeParse(sessionId);
    if (!parsedId.success) {
      return {
        success: false,
        status: 'failed',
        message: 'ID de sessão inválido para cancelamento.',
        error: 'Invalid sessionId',
      };
    }

    return TraceContext.runWith({}, async () => {
      const mapping = this.sessions.get(parsedId.data);
      if (!mapping) {
        return {
          success: false,
          status: 'failed',
          message: `Sessão "${parsedId.data}" não encontrada.`,
          error: `Session "${parsedId.data}" not found`,
        };
      }

      const adapter = this.registry.getAdapter(mapping.adapterId);
      if (!adapter) {
        return {
          success: false,
          status: 'failed',
          message: `Adaptador "${mapping.adapterId}" não encontrado.`,
          error: `Adapter "${mapping.adapterId}" not found`,
        };
      }

      if (!adapter.capabilities.cancellation) {
        return {
          success: false,
          status: 'unsupported',
          message: `O adaptador ${adapter.name} não suporta cancelamento remoto de turno.`,
          error: 'Cancellation not supported by adapter capabilities',
        };
      }

      if (
        !this.activeTurnSessions.has(parsedId.data) &&
        this.completedTurnSessions.has(parsedId.data)
      ) {
        return {
          success: false,
          status: 'already_completed',
          message: 'O turno já foi concluído antes da solicitação de cancelamento.',
        };
      }

      try {
        await adapter.cancelTurn(parsedId.data);
        return {
          success: true,
          status: 'cancelled',
          message: `Cancelamento confirmado pelo adaptador ${adapter.name}.`,
        };
      } catch (err) {
        const safeError = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
        return {
          success: false,
          status: 'failed',
          message: `Falha ao cancelar turno em ${adapter.name}: ${safeError}`,
          error: safeError,
        };
      }
    });
  }
}

function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(sk|hermes|api|token)[_-]?[A-Za-z0-9]{12,}\b/gi, '[REDACTED_SECRET]')
    .slice(0, 600);
}
