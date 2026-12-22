/**
 * Pure UI Model & Helpers for Mansion Noir Office Space, Capacities,
 * Workstation Selection, and 3D NPC Simulation Controls.
 */
import type {
  BuildingFloorCapacityView,
  FloorChannelAssignment,
  OfficeAgentPresenceView,
  OfficeSpaceConfig,
  OfficeWorldActivity,
  OrganizationalAgentRuntimeState,
  OrganizationalRole,
  RoomZoneOverride,
  WorldSimulationPreferences,
} from '@shared/types';
import type { OfficePresenceSnapshot } from '../../vite-env';

export const DEFAULT_WORLD_SIMULATION: WorldSimulationPreferences = {
  npcLimitMode: 'unlimited',
  maxVisibleNpcs: 24,
  showIdleRoster: true,
};

export const DEFAULT_OFFICE_SPACE: OfficeSpaceConfig = {
  floorAssignments: [],
  roomOverrides: [],
};

export function normalizeWorldSimulation(
  raw?: Partial<WorldSimulationPreferences> | null
): WorldSimulationPreferences {
  const mode = raw?.npcLimitMode === 'custom' ? 'custom' : 'unlimited';
  const max =
    typeof raw?.maxVisibleNpcs === 'number' && Number.isFinite(raw.maxVisibleNpcs)
      ? Math.max(1, Math.min(500, Math.floor(raw.maxVisibleNpcs)))
      : DEFAULT_WORLD_SIMULATION.maxVisibleNpcs;
  const showIdle =
    typeof raw?.showIdleRoster === 'boolean'
      ? raw.showIdleRoster
      : DEFAULT_WORLD_SIMULATION.showIdleRoster;
  return {
    npcLimitMode: mode,
    maxVisibleNpcs: max,
    showIdleRoster: showIdle,
  };
}

export function validateMaxVisibleNpcs(
  raw: string
): { valid: true; value: number } | { valid: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return { valid: false, error: 'Informe um número inteiro maior ou igual a 1.' };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return { valid: false, error: 'O limite mínimo é de 1 NPC visível.' };
  }
  if (parsed > 500) {
    return { valid: false, error: 'O limite máximo suportado é de 500 NPCs.' };
  }
  return { valid: true, value: parsed };
}

export interface ZoneTypeDefinition {
  id: string;
  label: string;
  corporate: boolean;
}

export const CANONICAL_ZONE_TYPES: readonly ZoneTypeDefinition[] = [
  { id: 'ceo_office', label: 'Sala do CEO / Chefe', corporate: true },
  { id: 'manager_office', label: 'Sala de Gestão', corporate: true },
  { id: 'open_office', label: 'Escritório Open Space', corporate: true },
  { id: 'focus_booth', label: 'Cabine de Foco', corporate: true },
  { id: 'qa_review', label: 'Sala de QA / Revisão', corporate: true },
  { id: 'meeting_room', label: 'Sala de Reuniões / War Room', corporate: true },
  { id: 'reception', label: 'Recepção & Lobby', corporate: true },
  { id: 'server_room', label: 'Servidores & Infra', corporate: true },
  { id: 'coffee_lounge', label: 'Coffee Lounge & Copa', corporate: true },
  { id: 'pool_resort', label: 'Piscina & Resort', corporate: false },
  { id: 'gym', label: 'Academia & Wellness', corporate: false },
  { id: 'spa', label: 'Spa & Sauna', corporate: false },
  { id: 'cinema', label: 'Cinema Privativo', corporate: false },
  { id: 'library', label: 'Biblioteca & Leitura', corporate: false },
  { id: 'living_lounge', label: 'Sala de Estar & Lounge', corporate: false },
  { id: 'garden_patio', label: 'Jardim & Pátio', corporate: false },
  { id: 'dining_gourmet', label: 'Jantar & Gourmet', corporate: false },
  { id: 'bedroom', label: 'Quarto & Suíte', corporate: false },
  { id: 'corridor', label: 'Corredor & Hall', corporate: false },
];

export function normalizeZoneTypeForDisplay(zoneType: string): string {
  if (zoneType === 'ceo_suite') return 'ceo_office';
  return zoneType;
}

export function getZoneLabel(zoneType: string): string {
  const normalized = normalizeZoneTypeForDisplay(zoneType);
  return CANONICAL_ZONE_TYPES.find(z => z.id === normalized)?.label ?? zoneType;
}

export interface OfficeRoomView {
  roomId: string;
  name: string;
  buildingId: string;
  buildingName: string;
  floor: number;
  floorLabel: string;
  defaultZoneType: string;
  zoneType: string;
  ownerChannelId: string | null;
  hasOverride: boolean;
  customLabel?: string;
}

interface CanonicalRoomDef {
  roomId: string;
  name: string;
  buildingId: string;
  floor: number;
  defaultZoneType: string;
}

export const CANONICAL_OFFICE_ROOMS: readonly CanonicalRoomDef[] = [
  {
    roomId: 'office_ceo_suite',
    name: 'Sala do Chefe',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'ceo_office',
  },
  {
    roomId: 'office_mgr_creative',
    name: 'Gestão 1 — Criativo',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'manager_office',
  },
  {
    roomId: 'office_mgr_tech',
    name: 'Gestão 2 — Técnico',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'manager_office',
  },
  {
    roomId: 'office_mgr_projects',
    name: 'Gestão 3 — Projetos',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'manager_office',
  },
  {
    roomId: 'office_open_space',
    name: 'Área de IAs Conjuntas (Open Space)',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'open_office',
  },
  {
    roomId: 'office_focus_1',
    name: 'Cabine de Foco 1',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'focus_booth',
  },
  {
    roomId: 'office_focus_2',
    name: 'Cabine de Foco 2',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'focus_booth',
  },
  {
    roomId: 'office_focus_3',
    name: 'Cabine de Foco 3',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'focus_booth',
  },
  {
    roomId: 'office_qa_room',
    name: 'Sala de Revisão / QA',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'qa_review',
  },
  {
    roomId: 'office_war_room',
    name: 'Sala de Reuniões / War Room',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'meeting_room',
  },
  {
    roomId: 'office_lobby',
    name: 'Recepção & Lobby',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'reception',
  },
  {
    roomId: 'office_server_room',
    name: 'Servidores / Infra',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'server_room',
  },
  {
    roomId: 'office_coffee_lounge',
    name: 'Coffee Lounge & Copa',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'coffee_lounge',
  },
  {
    roomId: 'office_exec_corridor',
    name: 'Corredor Executivo',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'corridor',
  },
  {
    roomId: 'office_alameda_entry',
    name: 'Acesso da Ponte',
    buildingId: 'office_hq',
    floor: 0,
    defaultZoneType: 'corridor',
  },
];

export function formatBuildingName(buildingId: string): string {
  if (buildingId === 'office_hq') return 'Sede Corporativa (Office HQ)';
  if (buildingId === 'mansion') return 'Mansão Principal';
  return buildingId;
}

export function formatFloorLabel(buildingId: string, floor: number): string {
  if (buildingId === 'office_hq') {
    if (floor === 0) return '1º Andar (Térreo HQ)';
    if (floor > 0) return `${floor + 1}º Andar (HQ)`;
    return `Subsolo ${Math.abs(floor)} (HQ)`;
  }
  if (floor === 0) return 'Térreo';
  if (floor > 0) return `${floor + 1}º Andar`;
  return `Subsolo ${Math.abs(floor)}`;
}

export function buildRoomCatalog(presence: OfficePresenceSnapshot | null): OfficeRoomView[] {
  const overridesByRoom = new Map<string, RoomZoneOverride>(
    (presence?.officeSpace.roomOverrides ?? []).map(o => [o.roomId, o] as const)
  );
  const seen = new Set<string>();
  const rooms: OfficeRoomView[] = [];

  for (const def of CANONICAL_OFFICE_ROOMS) {
    seen.add(def.roomId);
    const ov = overridesByRoom.get(def.roomId);
    const buildingId = ov?.buildingId ?? def.buildingId;
    const floor = ov?.floor ?? def.floor;
    rooms.push({
      roomId: def.roomId,
      name: ov?.customLabel?.trim() ? ov.customLabel.trim() : def.name,
      buildingId,
      buildingName: formatBuildingName(buildingId),
      floor,
      floorLabel: formatFloorLabel(buildingId, floor),
      defaultZoneType: def.defaultZoneType,
      zoneType: normalizeZoneTypeForDisplay(ov?.zoneType ?? def.defaultZoneType),
      ownerChannelId: ov ? ov.ownerChannelId : null,
      hasOverride: Boolean(ov),
      customLabel: ov?.customLabel,
    });
  }

  for (const ov of presence?.officeSpace.roomOverrides ?? []) {
    if (seen.has(ov.roomId)) continue;
    seen.add(ov.roomId);
    const buildingId = ov.buildingId ?? 'office_hq';
    const floor = ov.floor ?? 0;
    const zoneType = normalizeZoneTypeForDisplay(ov.zoneType ?? 'open_office');
    rooms.push({
      roomId: ov.roomId,
      name: ov.customLabel?.trim() ? ov.customLabel.trim() : ov.roomId,
      buildingId,
      buildingName: formatBuildingName(buildingId),
      floor,
      floorLabel: formatFloorLabel(buildingId, floor),
      defaultZoneType: zoneType,
      zoneType,
      ownerChannelId: ov.ownerChannelId,
      hasOverride: true,
      customLabel: ov.customLabel,
    });
  }

  return rooms;
}

export type WorkstationTier =
  'chief' | 'manager' | 'reviewer' | 'focus' | 'open_space' | 'reception' | 'mansion';

export interface WorkstationOption {
  id: string;
  label: string;
  buildingId: string;
  buildingName: string;
  floor: number;
  floorLabel: string;
  roomId: string;
  roomName: string;
  tier: WorkstationTier;
  tierLabel: string;
  assignedToProfileId: string | null;
  assignedToName: string | null;
  isOccupiedByOther: boolean;
  optionText: string;
}

interface CanonicalWorkstationDef {
  id: string;
  label: string;
  roomId: string;
  tier: WorkstationTier;
}

const CANONICAL_WORKSTATIONS: readonly CanonicalWorkstationDef[] = [
  {
    id: 'office_ceo_desk',
    label: 'Mesa Executiva (CEO)',
    roomId: 'office_ceo_suite',
    tier: 'chief',
  },
  {
    id: 'office_mgr_01',
    label: 'Gestão 1 — Criativo',
    roomId: 'office_mgr_creative',
    tier: 'manager',
  },
  { id: 'office_mgr_02', label: 'Gestão 2 — Técnico', roomId: 'office_mgr_tech', tier: 'manager' },
  {
    id: 'office_mgr_03',
    label: 'Gestão 3 — Projetos',
    roomId: 'office_mgr_projects',
    tier: 'manager',
  },
  {
    id: 'office_qa_01',
    label: 'Estação QA / Revisão 01',
    roomId: 'office_qa_room',
    tier: 'reviewer',
  },
  {
    id: 'office_qa_02',
    label: 'Estação QA / Revisão 02',
    roomId: 'office_qa_room',
    tier: 'reviewer',
  },
  { id: 'office_focus_01', label: 'Cabine de Foco 01', roomId: 'office_focus_1', tier: 'focus' },
  { id: 'office_focus_02', label: 'Cabine de Foco 02', roomId: 'office_focus_2', tier: 'focus' },
  { id: 'office_focus_03', label: 'Cabine de Foco 03', roomId: 'office_focus_3', tier: 'focus' },
  ...Array.from({ length: 16 }, (_, idx): CanonicalWorkstationDef => {
    const padded = String(idx + 1).padStart(2, '0');
    return {
      id: `office_ws_${padded}`,
      label: `Estação Open Space ${padded}`,
      roomId: 'office_open_space',
      tier: 'open_space',
    };
  }),
  { id: 'office_reception_01', label: 'Recepção 01', roomId: 'office_lobby', tier: 'reception' },
];

const TIER_LABELS: Record<WorkstationTier, string> = {
  chief: 'CEO / Chefe',
  manager: 'Gestor',
  reviewer: 'Revisor / QA',
  focus: 'Foco',
  open_space: 'Open Space',
  reception: 'Recepção',
  mansion: 'Mansão',
};

const TIER_ORDER: Record<WorkstationTier, number> = {
  chief: 0,
  manager: 1,
  reviewer: 2,
  focus: 3,
  open_space: 4,
  reception: 5,
  mansion: 6,
};

function inferTierFromWorkstationId(wsId: string): WorkstationTier {
  const lower = wsId.toLowerCase();
  if (lower.includes('ceo') || lower.includes('chief')) return 'chief';
  if (lower.includes('mgr') || lower.includes('manager')) return 'manager';
  if (lower.includes('qa') || lower.includes('review')) return 'reviewer';
  if (lower.includes('focus')) return 'focus';
  if (lower.includes('reception') || lower.includes('lobby')) return 'reception';
  if (lower.startsWith('anchor_') || lower.includes('mansion')) return 'mansion';
  return 'open_space';
}

export function buildWorkstationOptions(params: {
  capacities?: BuildingFloorCapacityView[];
  roster?: OfficeAgentPresenceView[];
  profiles?: OrganizationalAgentRuntimeState[];
  editingProfileId?: string;
}): WorkstationOption[] {
  const { capacities = [], roster = [], profiles = [], editingProfileId } = params;

  const roomsById = new Map(CANONICAL_OFFICE_ROOMS.map(r => [r.roomId, r] as const));
  const canonicalWsById = new Map(CANONICAL_WORKSTATIONS.map(w => [w.id, w] as const));

  // Map workstationId -> occupying profile
  const occupantByWs = new Map<string, { profileId: string; name: string }>();
  for (const r of roster) {
    if (r.workstationId && !occupantByWs.has(r.workstationId)) {
      occupantByWs.set(r.workstationId, { profileId: r.profileId, name: r.displayName });
    }
  }
  for (const st of profiles) {
    if (
      st.profile.active &&
      st.profile.workstationId &&
      !occupantByWs.has(st.profile.workstationId)
    ) {
      occupantByWs.set(st.profile.workstationId, {
        profileId: st.profile.id,
        name: st.profile.name,
      });
    }
  }

  // Collect all unique workstation IDs from capacities + canonical list + assigned profiles
  const wsMetaById = new Map<
    string,
    { buildingId: string; buildingName: string; floor: number; floorLabel: string }
  >();
  for (const cap of capacities) {
    for (const wsId of cap.workstationIds) {
      wsMetaById.set(wsId, {
        buildingId: cap.buildingId,
        buildingName: cap.buildingName,
        floor: cap.floor,
        floorLabel: cap.floorLabel,
      });
    }
  }
  for (const def of CANONICAL_WORKSTATIONS) {
    if (!wsMetaById.has(def.id)) {
      wsMetaById.set(def.id, {
        buildingId: 'office_hq',
        buildingName: formatBuildingName('office_hq'),
        floor: 0,
        floorLabel: formatFloorLabel('office_hq', 0),
      });
    }
  }
  for (const wsId of occupantByWs.keys()) {
    if (!wsMetaById.has(wsId)) {
      wsMetaById.set(wsId, {
        buildingId: 'office_hq',
        buildingName: formatBuildingName('office_hq'),
        floor: 0,
        floorLabel: formatFloorLabel('office_hq', 0),
      });
    }
  }

  const options: WorkstationOption[] = [];
  for (const [wsId, meta] of wsMetaById.entries()) {
    const canonical = canonicalWsById.get(wsId);
    const room = canonical ? roomsById.get(canonical.roomId) : undefined;
    const tier = canonical?.tier ?? inferTierFromWorkstationId(wsId);
    const tierLabel = TIER_LABELS[tier];
    const label = canonical?.label ?? wsId;
    const roomId =
      canonical?.roomId ?? (meta.floor === 0 ? 'office_open_space' : `floor_${meta.floor}`);
    const roomName = room?.name ?? (meta.floor > 0 ? `Andar ${meta.floor + 1}` : 'Escritório');
    const occupant = occupantByWs.get(wsId) ?? null;
    const isOccupiedByOther = Boolean(
      occupant && (!editingProfileId || occupant.profileId !== editingProfileId)
    );
    const occupiedText = occupant
      ? occupant.profileId === editingProfileId
        ? ' · sua estação atual'
        : ` · ocupada por ${occupant.name}`
      : ' · livre';

    options.push({
      id: wsId,
      label,
      buildingId: meta.buildingId,
      buildingName: meta.buildingName,
      floor: meta.floor,
      floorLabel: meta.floorLabel,
      roomId,
      roomName,
      tier,
      tierLabel,
      assignedToProfileId: occupant?.profileId ?? null,
      assignedToName: occupant?.name ?? null,
      isOccupiedByOther,
      optionText: `${label} · ${meta.buildingName} / ${meta.floorLabel} / ${roomName} [${tierLabel}]${occupiedText}`,
    });
  }

  return options.sort((a, b) => {
    if (a.buildingId !== b.buildingId) {
      if (a.buildingId === 'office_hq') return -1;
      if (b.buildingId === 'office_hq') return 1;
      return a.buildingId.localeCompare(b.buildingId);
    }
    if (a.floor !== b.floor) return a.floor - b.floor;
    const tierDiff = TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
    if (tierDiff !== 0) return tierDiff;
    return a.id.localeCompare(b.id);
  });
}

export function isCeoOrSupervisorRole(
  role?: OrganizationalRole | null,
  rosterEntry?: OfficeAgentPresenceView | null
): boolean {
  if (rosterEntry?.isCeo) return true;
  if (!role) return false;
  if (role.roleCategory === 'supervisor' || role.isSupervisorRole) return true;
  const text = `${role.id} ${role.name}`.toLowerCase();
  return (
    text.includes('ceo') ||
    text.includes('chefe') ||
    text.includes('orquestrador') ||
    text.includes('channel_orchestrator') ||
    text.includes('supervisor')
  );
}

export function toggleFloorChannelAssignment(
  config: OfficeSpaceConfig,
  buildingId: string,
  floor: number,
  channelId: string,
  label?: string
): OfficeSpaceConfig {
  const existingIdx = config.floorAssignments.findIndex(
    fa => fa.buildingId === buildingId && fa.floor === floor
  );
  const nextAssignments = [...config.floorAssignments];

  if (existingIdx >= 0) {
    const current = nextAssignments[existingIdx]!;
    const hasChannel = current.channelIds.includes(channelId);
    const updatedChannelIds = hasChannel
      ? current.channelIds.filter(id => id !== channelId)
      : [...current.channelIds, channelId];
    if (updatedChannelIds.length === 0 && !current.label) {
      nextAssignments.splice(existingIdx, 1);
    } else {
      nextAssignments[existingIdx] = {
        ...current,
        channelIds: updatedChannelIds,
      };
    }
  } else {
    const entry: FloorChannelAssignment = {
      buildingId,
      floor,
      channelIds: [channelId],
      ...(label ? { label } : {}),
    };
    nextAssignments.push(entry);
  }

  return {
    floorAssignments: nextAssignments,
    roomOverrides: [...config.roomOverrides],
  };
}

export function upsertFloorAssignment(
  config: OfficeSpaceConfig,
  assignment: FloorChannelAssignment
): OfficeSpaceConfig {
  const filtered = config.floorAssignments.filter(
    fa => !(fa.buildingId === assignment.buildingId && fa.floor === assignment.floor)
  );
  return {
    floorAssignments: [...filtered, assignment],
    roomOverrides: [...config.roomOverrides],
  };
}

export function upsertRoomOverride(
  config: OfficeSpaceConfig,
  override: RoomZoneOverride
): OfficeSpaceConfig {
  const filtered = config.roomOverrides.filter(r => r.roomId !== override.roomId);
  return {
    floorAssignments: [...config.floorAssignments],
    roomOverrides: [...filtered, override],
  };
}

export function removeRoomOverride(config: OfficeSpaceConfig, roomId: string): OfficeSpaceConfig {
  return {
    floorAssignments: [...config.floorAssignments],
    roomOverrides: config.roomOverrides.filter(r => r.roomId !== roomId),
  };
}

export const WORLD_ACTIVITY_META: Record<
  OfficeWorldActivity,
  { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' | 'info' }
> = {
  talking_to_master: { label: 'Conversando com o Master', tone: 'info' },
  executing_at_desk: { label: 'Executando na mesa', tone: 'success' },
  deep_focus_work: { label: 'Foco / Pesquisa', tone: 'info' },
  reviewing_deliverable: { label: 'Revisando entrega (QA)', tone: 'warning' },
  revising_work: { label: 'Corrigindo revisão', tone: 'warning' },
  waiting_briefing: { label: 'Aguardando briefing (War Room)', tone: 'info' },
  handoff_sync: { label: 'Sincronizando handoff', tone: 'info' },
  waiting_master_approval: { label: 'Aguardando aprovação do Master', tone: 'warning' },
  blocked_error: { label: 'Bloqueado / Erro', tone: 'error' },
  project_standby: { label: 'Em espera no projeto (Copa)', tone: 'neutral' },
  leisure_free: { label: 'Lazer livre (Mansão/Piscina)', tone: 'neutral' },
  off_duty: { label: 'Fora de serviço', tone: 'neutral' },
};
