/**
 * Agent & Session IPC Handlers — AI MANSION
 * Bridges Electron IPC to AdapterRegistry, ApprovalManager, and TraceContext.
 * Never exposes secrets or raw credentials to the Renderer.
 */

import { z } from 'zod';
import type {
  AdapterPublicInfo,
  ApprovalDecision,
  HealthCheckResult,
  MessageOptions,
  SessionConfig,
  TypedAgentEvent,
} from '@shared/types';
import { messageOptionsSchema, permissionSetSchema } from '@shared/schemas';
import { generateUUID } from '@shared/utils';
import type { AdapterRegistry } from '../adapters';
import type { StructuredLogger } from '../observability/structured-logger';
import { TraceContext } from '../observability/trace-context';
import type { ApprovalManager } from '../security/approval-manager';
import { AGENT_IPC_CHANNELS } from './channels';

const nonEmptyStringSchema = z.string().trim().min(1);

const createSessionInputSchema = z.object({
  sessionId: nonEmptyStringSchema.optional(),
  characterId: nonEmptyStringSchema,
  model: z.string().optional(),
  instructions: z.string().optional(),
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

export interface EventSender {
  send(channel: string, payload: unknown): void;
}

export interface AgentIPCHandlersDeps {
  registry: AdapterRegistry;
  approvalManager: ApprovalManager;
  logger: StructuredLogger;
  getEventSender: () => EventSender | null;
}

interface SessionMapping {
  sessionId: string;
  adapterId: string;
}

export class AgentIPCHandlers {
  private readonly registry: AdapterRegistry;
  private readonly approvalManager: ApprovalManager;
  private readonly logger: StructuredLogger;
  private readonly getEventSender: () => EventSender | null;
  private readonly sessions = new Map<string, SessionMapping>();

  constructor(deps: AgentIPCHandlersDeps) {
    this.registry = deps.registry;
    this.approvalManager = deps.approvalManager;
    this.logger = deps.logger;
    this.getEventSender = deps.getEventSender;
  }

  listAgents(): AdapterPublicInfo[] {
    return this.registry.listPublicInfo();
  }

  getAgent(id: string): AdapterPublicInfo | null {
    const parsedId = nonEmptyStringSchema.safeParse(id);
    if (!parsedId.success) return null;
    return this.registry.listPublicInfo().find(info => info.id === parsedId.data) ?? null;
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

      this.sessions.set(internalId, { sessionId: internalId, adapterId: parsedAdapterId });
      this.logger.info({
        action: 'session_created',
        agentId: parsedAdapterId,
        sessionId: internalId,
      });

      return internalId;
    });
  }

  closeSession(sessionId: string): boolean {
    const parsedId = nonEmptyStringSchema.safeParse(sessionId);
    if (!parsedId.success) return false;
    const existed = this.sessions.delete(parsedId.data);
    if (existed) {
      this.logger.info({
        action: 'session_closed',
        sessionId: parsedId.data,
      });
    }
    return existed;
  }

  async sendMessage(payload: {
    sessionId: string;
    message: string;
    options?: MessageOptions;
    adapterId?: string;
  }): Promise<{ success: boolean; traceId: string; eventsCount?: number; error?: string }> {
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
      const mapping = this.sessions.get(parsed.data.sessionId);
      const adapterId = parsed.data.adapterId ?? mapping?.adapterId;

      if (!adapterId) {
        return {
          success: false,
          traceId,
          error: `No adapter associated with session "${parsed.data.sessionId}"`,
        };
      }

      const adapter = this.registry.getAdapter(adapterId);
      if (!adapter) {
        return {
          success: false,
          traceId,
          error: `Adapter "${adapterId}" is not available`,
        };
      }

      const stream = await adapter.sendMessage(
        parsed.data.sessionId,
        parsed.data.message,
        parsed.data.options
      );

      let eventsCount = 0;
      const sender = this.getEventSender();
      for await (const rawEvent of stream) {
        eventsCount++;
        const event: TypedAgentEvent = {
          ...rawEvent,
          correlationId: rawEvent.correlationId ?? traceId,
        };
        sender?.send(AGENT_IPC_CHANNELS.AGENT_EVENT, event);
      }

      return { success: true, traceId, eventsCount };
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
      const resolvedInManager = this.approvalManager.resolve(
        parsed.data.approvalId,
        parsed.data.decision,
        parsed.data.reason
      );

      if (parsed.data.adapterId) {
        const adapter = this.registry.getAdapter(parsed.data.adapterId);
        if (adapter) {
          const adapterDecision = parsed.data.decision === 'reject' ? 'reject' : 'approve';
          await adapter.resolveApproval(
            parsed.data.approvalId,
            adapterDecision,
            parsed.data.reason
          );
        }
      }

      return { success: resolvedInManager || Boolean(parsed.data.adapterId) };
    });
  }

  async cancelTurn(sessionId: string): Promise<{ success: boolean; error?: string }> {
    const parsedId = nonEmptyStringSchema.safeParse(sessionId);
    if (!parsedId.success) {
      return { success: false, error: 'Invalid sessionId' };
    }

    return TraceContext.runWith({}, async () => {
      const mapping = this.sessions.get(parsedId.data);
      if (!mapping) {
        return { success: false, error: `Session "${parsedId.data}" not found` };
      }

      const adapter = this.registry.getAdapter(mapping.adapterId);
      if (!adapter) {
        return { success: false, error: `Adapter "${mapping.adapterId}" not found` };
      }

      await adapter.cancelTurn(parsedId.data);
      return { success: true };
    });
  }
}
