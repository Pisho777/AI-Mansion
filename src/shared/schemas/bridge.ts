/**
 * Shared Bridge Zod Validation Schemas — AI MANSION
 * Strict input validation for local HTTP + WebSocket bridge commands,
 * semantic environment reports, and validated agent world actions.
 */

import { z } from 'zod';

export const bridgeApprovalDecisionSchema = z.enum(['approve', 'reject', 'approve_always']);

export const environmentEventTypeSchema = z.enum([
  'environment.room.created',
  'environment.room.removed',
  'environment.wall.created',
  'environment.wall.removed',
  'environment.door.created',
  'environment.door.removed',
  'environment.window.created',
  'environment.window.removed',
  'environment.stair.created',
  'environment.stair.removed',
  'environment.object.placed',
  'environment.object.moved',
  'environment.object.removed',
  'environment.navigation.updated',
  'environment.floor.changed',
  'environment.context.updated',
  'environment.action.requested',
  'environment.action.completed',
  'environment.action.rejected',
]);

/**
 * Building storey index (see docs/Planejamento/Contrato-Espacial-Niveis.md):
 * negative values are basements (-1 = Subterrâneo), 0 = ground floor.
 */
export const floorIndexSchema = z.number().int().min(-5).max(10);

export const environmentPoint3DSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});

export const environmentContextSnapshotSchema = z.object({
  revision: z.number().int().nonnegative(),
  timestamp: z.number().finite(),
  environment_id: z.string().trim().min(1).max(128),
  active_floor: floorIndexSchema,
  view_mode: z.string().trim().min(1).max(64),
  floors: z
    .array(
      z.object({
        index: floorIndexSchema,
        id: z.string().trim().min(1).max(128),
        name: z.string().trim().min(1).max(128),
        elevation_m: z.number().finite(),
        builder_elevation_m: z.number().finite().optional(),
        ceiling_height_m: z.number().finite(),
        active: z.boolean(),
        void_zones: z.array(
          z.object({
            id: z.string().trim().min(1).max(128),
            x: z.number().finite(),
            z: z.number().finite(),
            width: z.number().finite().nonnegative(),
            depth: z.number().finite().nonnegative(),
          })
        ),
      })
    )
    .max(16),
  rooms: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(128),
        name: z.string().trim().min(1).max(128),
        floor: floorIndexSchema,
        category: z.string().trim().min(1).max(64),
        source: z.enum(['estate', 'builder']),
        bounds: z.object({
          min_x: z.number().finite(),
          max_x: z.number().finite(),
          min_z: z.number().finite(),
          max_z: z.number().finite(),
          width_m: z.number().finite().nonnegative(),
          depth_m: z.number().finite().nonnegative(),
          center: environmentPoint3DSchema,
        }),
        accessible: z.boolean(),
        building_id: z.string().trim().max(128).optional(),
        zone_type: z.string().trim().max(64).optional(),
        owner_channel_id: z.string().trim().max(128).nullable().optional(),
        workstation_ids: z.array(z.string().trim().max(128)).max(128).optional(),
        seat_ids: z.array(z.string().trim().max(128)).max(128).optional(),
        poi_ids: z.array(z.string().trim().max(128)).max(128).optional(),
      })
    )
    .max(256),
  doors_and_passages: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(128),
        wall_id: z.string().max(128).optional(),
        kind: z.enum(['door', 'archway', 'portal', 'window']),
        floor: floorIndexSchema,
        position: environmentPoint3DSchema,
        width_m: z.number().finite().nonnegative(),
        height_m: z.number().finite().nonnegative(),
        sill_y: z.number().finite().nonnegative(),
        connected_rooms: z.array(z.string().max(128)).max(8),
        source: z.enum(['estate', 'builder']),
      })
    )
    .max(512),
  stairs_and_connections: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(128),
        name: z.string().max(128).optional(),
        from_floor: floorIndexSchema,
        to_floor: floorIndexSchema,
        start: environmentPoint3DSchema,
        end: environmentPoint3DSchema,
        width_m: z.number().finite().positive(),
        clear_landing: z.boolean(),
        accessible: z.boolean(),
        source: z.enum(['estate', 'builder']),
      })
    )
    .max(64),
  installed_objects: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(128),
        asset_id: z.string().trim().min(1).max(128),
        name: z.string().trim().min(1).max(128),
        category: z.string().trim().min(1).max(64),
        floor: floorIndexSchema,
        room_id: z.string().trim().min(1).max(128),
        position: environmentPoint3DSchema,
        rotation_deg: z.number().finite(),
        interaction_kinds: z.array(z.string().max(64)).max(16),
        occupied_by: z.string().max(128).nullable(),
        available: z.boolean(),
        source: z.enum(['estate', 'builder']),
      })
    )
    .max(1024),
  workstations: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(128),
        object_id: z.string().trim().min(1).max(128),
        label: z.string().trim().min(1).max(160),
        room_id: z.string().trim().min(1).max(128),
        floor: floorIndexSchema,
        position: environmentPoint3DSchema,
        interaction_kind: z.string().trim().min(1).max(64),
        occupied_by: z.string().max(128).nullable(),
        available: z.boolean(),
        assigned_character_id: z.string().max(128).nullable().optional(),
        building_id: z.string().trim().max(128).optional(),
        tier: z.string().trim().max(64).optional(),
        zone_type: z.string().trim().max(64).optional(),
        owner_channel_id: z.string().trim().max(128).nullable().optional(),
      })
    )
    .max(128),
  accessible_areas: z.object({
    floors: z.array(floorIndexSchema).max(16),
    rooms_by_floor: z.record(z.array(z.string().max(128)).max(128)),
    navigation_ready: z.boolean(),
  }),
  navigation: z.object({
    map_ready: z.boolean(),
    region_count: z.number().int().nonnegative(),
    last_baked_at: z.number().finite(),
    active_floor: floorIndexSchema,
    view_mode: z.string().trim().min(1).max(64),
    custom_wall_count: z.number().int().nonnegative(),
    custom_door_count: z.number().int().nonnegative(),
    custom_stair_count: z.number().int().nonnegative(),
    custom_object_count: z.number().int().nonnegative(),
  }),
  occupancy: z
    .array(
      z.object({
        entity_id: z.string().trim().min(1).max(128),
        kind: z.enum(['master', 'agent', 'ambient']),
        floor: floorIndexSchema,
        room_id: z.string().trim().min(1).max(128),
        position: environmentPoint3DSchema,
        operational_status: z.string().max(64).optional(),
        anchor_id: z.string().max(128).nullable().optional(),
      })
    )
    .max(64),
  summary_text: z.string().max(8192).optional(),
});

export const environmentEventInputSchema = z.object({
  event_type: environmentEventTypeSchema,
  timestamp: z.number().finite().optional(),
  payload: z.record(z.unknown()),
});

export const environmentReportRequestSchema = z
  .object({
    snapshot: environmentContextSnapshotSchema.optional(),
    events: z.array(environmentEventInputSchema).max(64).optional(),
  })
  .refine(val => Boolean(val.snapshot) || Boolean(val.events && val.events.length > 0), {
    message: 'Either snapshot or non-empty events array is required',
  });

export const worldActionTypeSchema = z.enum([
  'move_to_room',
  'use_workstation',
  'sit_on_object',
  'go_to_floor',
  'interact_with_object',
  'return_to_workstation',
]);

export const worldActionRequestSchema = z
  .object({
    characterId: z.string().trim().min(1).max(128),
    actionType: worldActionTypeSchema,
    targetId: z.string().trim().min(1).max(128).optional(),
    targetFloor: floorIndexSchema.optional(),
    reason: z.string().max(500).optional(),
    requestedBy: z.enum(['agent', 'master', 'orchestrator']).optional(),
    sessionId: z.string().trim().min(1).max(256).optional(),
    runId: z.string().trim().min(1).max(256).optional(),
  })
  .refine(
    data => {
      if (data.actionType === 'go_to_floor') {
        return data.targetFloor !== undefined;
      }
      if (data.actionType === 'return_to_workstation') {
        return true;
      }
      return Boolean(data.targetId);
    },
    {
      message: 'targetId (or targetFloor for go_to_floor) is required for this world action',
    }
  );

export const worldActionResultSchema = z.object({
  status: z.enum(['in_progress', 'completed', 'rejected', 'cancelled']),
  code: z.string().trim().max(64).optional(),
  reason: z.string().max(500).optional(),
  finalPosition: environmentPoint3DSchema.optional(),
  finalRoomId: z.string().trim().max(128).optional(),
  finalFloor: floorIndexSchema.optional(),
  occupiedObjectId: z.string().trim().max(128).nullable().optional(),
  snapshot: environmentContextSnapshotSchema.optional(),
});

export const createSessionRequestSchema = z.object({
  characterId: z.string().trim().min(1).max(128),
  title: z.string().trim().min(1).max(200).optional(),
  systemPrompt: z.string().max(32000).optional(),
  agentProfileId: z.string().trim().min(1).max(128).optional(),
});

/** ADR-012: pick the operational agent of a conversation; null returns to the character's agent */
export const setSessionAgentRequestSchema = z.object({
  agentProfileId: z.string().trim().min(1).max(128).nullable(),
});

export const sendConversationMessageRequestSchema = z.object({
  characterId: z.string().trim().min(1).max(128).optional(),
  content: z
    .string()
    .refine(val => val.trim().length > 0, { message: 'Message content cannot be empty' })
    .refine(val => val.length <= 100_000, {
      message: 'Message content exceeds 100,000 characters',
    }),
  model: z.string().trim().min(1).max(200).optional(),
  orchestrate: z.boolean().optional(),
});

export const resolveApprovalBridgeRequestSchema = z.object({
  decision: bridgeApprovalDecisionSchema,
  reason: z.string().max(2000).optional(),
  adapterId: z.string().trim().min(1).max(128).optional(),
});

export const orchestrationGoalBridgeRequestSchema = z.object({
  goal: z
    .string()
    .refine(val => val.trim().length > 0, { message: 'Goal cannot be empty' })
    .refine(val => val.length <= 32_000, { message: 'Goal exceeds 32,000 characters' }),
  characterId: z.string().trim().min(1).max(128).optional(),
  sessionId: z.string().trim().min(1).max(256).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const bridgeWsClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ping'),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('subscribe'),
    characterId: z.string().trim().min(1).max(128).optional(),
    sessionId: z.string().trim().min(1).max(256).optional(),
    lastSequence: z.number().int().min(0).optional(),
  }),
  z.object({
    type: z.literal('request_snapshot'),
  }),
  z.object({
    type: z.literal('environment_sync'),
    snapshot: environmentContextSnapshotSchema.optional(),
    events: z.array(environmentEventInputSchema).max(64).optional(),
  }),
  z.object({
    type: z.literal('world_action_result'),
    actionId: z.string().trim().min(1).max(128),
    result: worldActionResultSchema,
  }),
]);

export type CreateSessionRequestSchema = z.infer<typeof createSessionRequestSchema>;
export type SendConversationMessageRequestSchema = z.infer<
  typeof sendConversationMessageRequestSchema
>;
export type ResolveApprovalBridgeRequestSchema = z.infer<typeof resolveApprovalBridgeRequestSchema>;
export type OrchestrationGoalBridgeRequestSchema = z.infer<
  typeof orchestrationGoalBridgeRequestSchema
>;
export type BridgeWsClientMessage = z.infer<typeof bridgeWsClientMessageSchema>;

// ============================================================================
// OBS-ACTIVITY-01 — agent activity timeline queries (bridge + IPC)
// ============================================================================

const optionalId = z.string().trim().min(1).max(200).optional();

export const agentActivityQuerySchema = z
  .object({
    profileId: optionalId,
    characterId: optionalId,
    sessionId: optionalId,
    taskId: optionalId,
    executionId: optionalId,
    channelId: optionalId,
    sinceSequence: z.coerce.number().int().min(0).optional(),
    beforeSequence: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(500).optional(),
  })
  .strict();

export const activitySummaryTargetSchema = z
  .object({ profileId: optionalId, characterId: optionalId })
  .strict()
  .refine(v => Boolean(v.profileId ?? v.characterId), {
    message: 'profileId or characterId is required',
  });
