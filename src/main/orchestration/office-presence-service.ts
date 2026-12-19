/**
 * Office Presence, Capacity & Spatial Assignment Service — AI MANSION
 * Derives real organizational roster presence, active project progress,
 * floor workstation capacity, and conflict-free fixed desk assignments
 * strictly from persisted DB/runtime state (never inventing AI activity).
 */

import type {
  AgentStatus,
  ApprovalRequest,
  BuildingFloorCapacityView,
  Channel,
  Character,
  EnvironmentContextSnapshot,
  EnvironmentRoomInfo,
  EnvironmentWorkstationInfo,
  OfficeAgentPresenceView,
  OfficeProjectProgressView,
  OfficeProjectStepView,
  OfficeSpaceConfig,
  OfficeWorldActivity,
  OrganizationalAgentProfile,
  OrganizationalRole,
  Project,
  Task,
  TaskHandoff,
  WorldSimulationPreferences,
} from '@shared/types';
import { officeSpaceConfigInputSchema } from '@shared/schemas';
import { NotFoundError, ValidationError } from '@shared/utils';
import type { AdapterRegistry } from '../adapters';
import type { PreferencesService } from '../config/preferences-service';
import type { StoredProviderConfigRow } from '../persistence/central-repository';
import type { MansionDatabase } from '../persistence/database';
import type { ApprovalManager } from '../security/approval-manager';
import type { OrganizationService } from './organization-service';

export const DEFAULT_WORLD_SIMULATION: WorldSimulationPreferences = {
  npcLimitMode: 'unlimited',
  maxVisibleNpcs: 24,
  showIdleRoster: true,
};

export const DEFAULT_OFFICE_SPACE: OfficeSpaceConfig = {
  floorAssignments: [],
  roomOverrides: [],
};

export const OFFICE_CAPACITY_RECOMMENDATION =
  'Capacidade atingida neste andar — adicione mesas ou construa o próximo andar';

const RESEARCH_TOOLS = new Set([
  'web_search',
  'web_extract',
  'search_web',
  'fetch_url',
  'browser_navigate',
  'browser_snapshot',
]);

type WorkstationTier =
  'chief' | 'manager' | 'reviewer' | 'focus' | 'open_space' | 'reception' | 'mansion';

interface NormalizedWorkstation {
  id: string;
  roomId: string;
  floor: number;
  buildingId: string;
  tier: WorkstationTier;
  zoneType: string;
  ownerChannelId: string | null;
  islandIndex: number | null;
  deskOrder: number;
  assignedCharacterId: string | null;
}

interface NormalizedRoom {
  id: string;
  name: string;
  floor: number;
  buildingId: string;
  zoneType: string;
  ownerChannelId: string | null;
}

export interface LiveAdapterStateView {
  connected: boolean;
  healthy: boolean;
  operationalStatus: AgentStatus;
  activeSessionId: string | null;
  lastError: string | null;
}

export interface LiveActiveTurnView {
  sessionId: string;
  characterId: string;
  operationalStatus: AgentStatus;
  activeTool: string | null;
}

export interface LiveActiveSessionView {
  sessionId: string;
  running: boolean;
  operationalStatus: AgentStatus;
  lastError: string | null;
}

export interface LiveRuntimeStateProvider {
  getEnvironmentContext(): EnvironmentContextSnapshot | null;
  getAdapterState(adapterId: string): LiveAdapterStateView;
  getActiveTurnForAgent?(params: {
    profileId: string;
    characterId: string | null;
    adapterId: string;
  }): LiveActiveTurnView | null;
  getActiveSessionForAgent?(params: {
    profileId: string;
    characterId: string | null;
    adapterId: string;
  }): LiveActiveSessionView | null;
  getCharacterPaused?(characterId: string): boolean;
}

export interface OfficePresenceSnapshot {
  serverTime: number;
  officeRoster: OfficeAgentPresenceView[];
  activeProjects: OfficeProjectProgressView[];
  officeCapacities: BuildingFloorCapacityView[];
  worldSimulation: WorldSimulationPreferences;
  officeSpace: OfficeSpaceConfig;
}

export interface OfficePresenceServiceOptions {
  database: MansionDatabase;
  organizationService: OrganizationService;
  approvalManager: ApprovalManager;
  preferencesService?: PreferencesService;
  registry?: AdapterRegistry;
  liveState?: LiveRuntimeStateProvider;
}

interface FallbackWsDef {
  id: string;
  roomId: string;
  tier: WorkstationTier;
  zoneType: string;
  islandIndex: number | null;
  deskOrder: number;
}

const OFFICE_HQ_FLOOR_0_WORKSTATIONS: readonly FallbackWsDef[] = [
  {
    id: 'office_ceo_desk',
    roomId: 'office_ceo_suite',
    tier: 'chief',
    zoneType: 'ceo_suite',
    islandIndex: null,
    deskOrder: 1,
  },
  {
    id: 'office_mgr_01',
    roomId: 'office_mgr_creative',
    tier: 'manager',
    zoneType: 'manager_office',
    islandIndex: null,
    deskOrder: 1,
  },
  {
    id: 'office_mgr_02',
    roomId: 'office_mgr_tech',
    tier: 'manager',
    zoneType: 'manager_office',
    islandIndex: null,
    deskOrder: 2,
  },
  {
    id: 'office_mgr_03',
    roomId: 'office_mgr_projects',
    tier: 'manager',
    zoneType: 'manager_office',
    islandIndex: null,
    deskOrder: 3,
  },
  {
    id: 'office_qa_01',
    roomId: 'office_qa_room',
    tier: 'reviewer',
    zoneType: 'qa_review',
    islandIndex: null,
    deskOrder: 1,
  },
  {
    id: 'office_qa_02',
    roomId: 'office_qa_room',
    tier: 'reviewer',
    zoneType: 'qa_review',
    islandIndex: null,
    deskOrder: 2,
  },
  {
    id: 'office_focus_01',
    roomId: 'office_focus_1',
    tier: 'focus',
    zoneType: 'focus_booth',
    islandIndex: null,
    deskOrder: 1,
  },
  {
    id: 'office_focus_02',
    roomId: 'office_focus_2',
    tier: 'focus',
    zoneType: 'focus_booth',
    islandIndex: null,
    deskOrder: 2,
  },
  {
    id: 'office_focus_03',
    roomId: 'office_focus_3',
    tier: 'focus',
    zoneType: 'focus_booth',
    islandIndex: null,
    deskOrder: 3,
  },
  ...Array.from({ length: 16 }, (_, idx): FallbackWsDef => {
    const num = idx + 1;
    const padded = String(num).padStart(2, '0');
    return {
      id: `office_ws_${padded}`,
      roomId: 'office_open_space',
      tier: 'open_space',
      zoneType: 'open_office',
      islandIndex: Math.floor(idx / 4),
      deskOrder: num,
    };
  }),
  {
    id: 'office_reception_01',
    roomId: 'office_lobby',
    tier: 'reception',
    zoneType: 'reception',
    islandIndex: null,
    deskOrder: 1,
  },
];

const OFFICE_HQ_FLOOR_0_ROOMS: readonly NormalizedRoom[] = [
  {
    id: 'office_ceo_suite',
    name: 'Sala do Chefe',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'ceo_suite',
    ownerChannelId: null,
  },
  {
    id: 'office_mgr_creative',
    name: 'Gestão 1 — Criativo',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'manager_office',
    ownerChannelId: null,
  },
  {
    id: 'office_mgr_tech',
    name: 'Gestão 2 — Técnico',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'manager_office',
    ownerChannelId: null,
  },
  {
    id: 'office_mgr_projects',
    name: 'Gestão 3 — Projetos',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'manager_office',
    ownerChannelId: null,
  },
  {
    id: 'office_focus_1',
    name: 'Cabine de Foco 1',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'focus_booth',
    ownerChannelId: null,
  },
  {
    id: 'office_focus_2',
    name: 'Cabine de Foco 2',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'focus_booth',
    ownerChannelId: null,
  },
  {
    id: 'office_focus_3',
    name: 'Cabine de Foco 3',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'focus_booth',
    ownerChannelId: null,
  },
  {
    id: 'office_open_space',
    name: 'Área de IAs Conjuntas (Open Space)',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'open_office',
    ownerChannelId: null,
  },
  {
    id: 'office_qa_room',
    name: 'Sala de Revisão / QA',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'qa_review',
    ownerChannelId: null,
  },
  {
    id: 'office_war_room',
    name: 'Sala de Reuniões / War Room',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'meeting_room',
    ownerChannelId: null,
  },
  {
    id: 'office_lobby',
    name: 'Recepção & Lobby',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'reception',
    ownerChannelId: null,
  },
  {
    id: 'office_coffee_lounge',
    name: 'Coffee Lounge & Copa',
    floor: 0,
    buildingId: 'office_hq',
    zoneType: 'coffee_lounge',
    ownerChannelId: null,
  },
];

export class OfficePresenceService {
  private readonly database: MansionDatabase;
  private readonly organizationService: OrganizationService;
  private readonly approvalManager: ApprovalManager;
  private readonly preferencesService?: PreferencesService;
  private readonly registry?: AdapterRegistry;
  private readonly liveState?: LiveRuntimeStateProvider;

  constructor(options: OfficePresenceServiceOptions) {
    this.database = options.database;
    this.organizationService = options.organizationService;
    this.approvalManager = options.approvalManager;
    this.preferencesService = options.preferencesService;
    this.registry = options.registry;
    this.liveState = options.liveState;
  }

  getWorldSimulationPreferences(): WorldSimulationPreferences {
    const raw = this.preferencesService?.getPreferences().worldSimulation;
    return {
      npcLimitMode: raw?.npcLimitMode === 'custom' ? 'custom' : 'unlimited',
      maxVisibleNpcs:
        typeof raw?.maxVisibleNpcs === 'number' && Number.isFinite(raw.maxVisibleNpcs)
          ? Math.max(1, Math.floor(raw.maxVisibleNpcs))
          : DEFAULT_WORLD_SIMULATION.maxVisibleNpcs,
      showIdleRoster:
        typeof raw?.showIdleRoster === 'boolean'
          ? raw.showIdleRoster
          : DEFAULT_WORLD_SIMULATION.showIdleRoster,
    };
  }

  getOfficeSpaceConfig(): OfficeSpaceConfig {
    const raw = this.preferencesService?.getPreferences().officeSpace;
    return {
      floorAssignments: raw?.floorAssignments ? [...raw.floorAssignments] : [],
      roomOverrides: raw?.roomOverrides ? [...raw.roomOverrides] : [],
    };
  }

  updateOfficeSpaceConfig(rawConfig: unknown): OfficeSpaceConfig {
    if (!this.preferencesService) {
      throw new ValidationError('Serviço de preferências indisponível');
    }
    const parsed = officeSpaceConfigInputSchema.safeParse(rawConfig);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Configuração espacial do escritório inválida'
      );
    }

    const updated = this.preferencesService.updatePreferences({
      officeSpace: parsed.data,
    });
    const nextSpace: OfficeSpaceConfig = updated.officeSpace ?? DEFAULT_OFFICE_SPACE;

    // Reconcile any active profile whose fixed desk now violates the updated floor/room rules
    const { workstationsById } = this.buildSpatialCatalog(nextSpace);
    const profiles = this.organizationService.listAgentProfiles({ includeInactive: true });
    for (const profile of profiles) {
      if (!profile.active || !profile.workstationId) continue;
      const ws = workstationsById.get(profile.workstationId);
      if (ws && !this.isWorkstationAllowedForChannel(ws, profile.channelId ?? null, nextSpace)) {
        this.organizationService.updateAgentProfile(profile.id, { workstationId: null });
      }
    }

    this.autoAssignChannelWorkstations();
    return nextSpace;
  }

  assignAgentWorkstation(
    profileId: string,
    workstationId: string | null
  ): OrganizationalAgentProfile {
    const profile = this.database.org.getAgentProfile(profileId);
    if (!profile) {
      throw new NotFoundError('OrganizationalAgentProfile', profileId);
    }

    if (workstationId !== null) {
      const normalizedId = workstationId.trim();
      if (!normalizedId) {
        return this.organizationService.updateAgentProfile(profileId, { workstationId: null });
      }

      const officeSpace = this.getOfficeSpaceConfig();
      const { workstations, workstationsById } = this.buildSpatialCatalog(officeSpace);
      const targetWs = workstationsById.get(normalizedId);
      if (workstations.length > 0 && !targetWs) {
        throw new ValidationError(`Estação de trabalho "${normalizedId}" não encontrada.`);
      }

      if (
        targetWs &&
        !this.isWorkstationAllowedForChannel(targetWs, profile.channelId ?? null, officeSpace)
      ) {
        throw new ValidationError(
          `Estação "${normalizedId}" pertence a um andar ou sala reservado a outro canal.`
        );
      }

      const allProfiles = this.organizationService.listAgentProfiles({ includeInactive: true });
      const conflicting = allProfiles.find(
        p => p.id !== profileId && p.active && p.workstationId === normalizedId
      );
      if (conflicting) {
        throw new ValidationError(
          `Estação "${normalizedId}" já está atribuída a "${conflicting.name}".`
        );
      }

      return this.organizationService.updateAgentProfile(profileId, {
        workstationId: normalizedId,
      });
    }

    return this.organizationService.updateAgentProfile(profileId, { workstationId: null });
  }

  autoAssignChannelWorkstations(channelId?: string): OrganizationalAgentProfile[] {
    const officeSpace = this.getOfficeSpaceConfig();
    const { workstations, workstationsById } = this.buildSpatialCatalog(officeSpace);
    const allProfiles = this.organizationService.listAgentProfiles({ includeInactive: true });
    const rolesById = new Map(
      this.organizationService.listRoles(true).map(r => [r.id, r] as const)
    );

    const corporateWorkstations = workstations.filter(ws => ws.buildingId !== 'mansion');
    const candidatePool = corporateWorkstations.length > 0 ? corporateWorkstations : workstations;

    // Track valid already-taken workstations across active profiles so we never steal a desk
    const takenByWsId = new Map<string, OrganizationalAgentProfile>();
    const validKeptProfileIds = new Set<string>();
    for (const p of allProfiles) {
      if (!p.active || !p.workstationId) continue;
      if (takenByWsId.has(p.workstationId)) continue;
      const currentWs = workstationsById.get(p.workstationId);
      if (!currentWs) {
        // Custom/unknown station id kept as-is without colliding
        takenByWsId.set(p.workstationId, p);
        validKeptProfileIds.add(p.id);
        continue;
      }
      if (this.isWorkstationAllowedForChannel(currentWs, p.channelId ?? null, officeSpace)) {
        takenByWsId.set(p.workstationId, p);
        validKeptProfileIds.add(p.id);
      }
    }

    const targets = allProfiles
      .filter(p => {
        if (!p.active || p.availability === 'disabled') return false;
        if (channelId !== undefined && (p.channelId ?? null) !== channelId) {
          return false;
        }
        return !validKeptProfileIds.has(p.id);
      })
      .sort((a, b) => {
        const rankA = this.getAssignmentPriorityRank(a, rolesById.get(a.roleId ?? ''));
        const rankB = this.getAssignmentPriorityRank(b, rolesById.get(b.roleId ?? ''));
        if (rankA !== rankB) return rankA - rankB;
        if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
        return a.id.localeCompare(b.id);
      });

    const updated: OrganizationalAgentProfile[] = [];
    for (const profile of targets) {
      const role = profile.roleId ? rolesById.get(profile.roleId) : undefined;
      const isCeo = this.isCeoProfile(profile, role);
      const preferredTiers = this.getPreferredTiersForProfile(profile, role, isCeo);
      const agentChannel = profile.channelId ?? null;

      // Determine islands currently used by same vs other channels in open_space
      const sameChannelIslands = new Set<number>();
      const otherChannelIslands = new Set<number>();
      for (const [wsId, owner] of takenByWsId.entries()) {
        const ws = workstationsById.get(wsId);
        if (!ws || ws.tier !== 'open_space' || ws.islandIndex === null) continue;
        if ((owner.channelId ?? null) === agentChannel) {
          sameChannelIslands.add(ws.islandIndex);
        } else {
          otherChannelIslands.add(ws.islandIndex);
        }
      }

      const available = candidatePool.filter(
        ws =>
          !takenByWsId.has(ws.id) &&
          this.isWorkstationAllowedForChannel(ws, agentChannel, officeSpace)
      );
      if (available.length === 0) {
        continue;
      }

      let chosen: NormalizedWorkstation | undefined;
      for (const tier of preferredTiers) {
        const tierMatches = available.filter(ws => ws.tier === tier);
        if (tierMatches.length === 0) continue;
        tierMatches.sort((a, b) => {
          if (tier === 'open_space') {
            const aSame = a.islandIndex !== null && sameChannelIslands.has(a.islandIndex) ? 1 : 0;
            const bSame = b.islandIndex !== null && sameChannelIslands.has(b.islandIndex) ? 1 : 0;
            if (aSame !== bSame) return bSame - aSame;

            const aClean =
              a.islandIndex !== null && !otherChannelIslands.has(a.islandIndex) ? 1 : 0;
            const bClean =
              b.islandIndex !== null && !otherChannelIslands.has(b.islandIndex) ? 1 : 0;
            if (aClean !== bClean) return bClean - aClean;
          }
          if (a.floor !== b.floor) return a.floor - b.floor;
          if (a.deskOrder !== b.deskOrder) return a.deskOrder - b.deskOrder;
          return a.id.localeCompare(b.id);
        });
        chosen = tierMatches[0];
        if (chosen) break;
      }

      if (!chosen) {
        chosen = available[0];
      }

      if (chosen) {
        const saved = this.organizationService.updateAgentProfile(profile.id, {
          workstationId: chosen.id,
        });
        takenByWsId.set(chosen.id, saved);
        updated.push(saved);
      }
    }

    return updated;
  }

  getOfficeCapacities(): BuildingFloorCapacityView[] {
    const officeSpace = this.getOfficeSpaceConfig();
    const { workstations } = this.buildSpatialCatalog(officeSpace);
    const profiles = this.organizationService.listAgentProfiles({ includeInactive: false });
    return this.computeCapacities(workstations, profiles, officeSpace);
  }

  getSnapshot(): OfficePresenceSnapshot {
    // Implicit fill for unassigned active profiles so newly added agents receive fixed stations
    this.autoAssignChannelWorkstations();

    const now = Date.now();
    const worldSimulation = this.getWorldSimulationPreferences();
    const officeSpace = this.getOfficeSpaceConfig();
    const { workstations, workstationsById, rooms } = this.buildSpatialCatalog(officeSpace);

    const allProfiles = this.organizationService.listAgentProfiles({ includeInactive: true });
    const rolesById = new Map(
      this.organizationService.listRoles(true).map(r => [r.id, r] as const)
    );
    const channelsById = new Map(
      this.database.channels.listChannels(true).map(c => [c.id, c] as const)
    );
    const characters = this.database.listCharacters();
    const charactersById = new Map(characters.map(c => [c.id, c] as const));
    const providers = this.listProviderConfigsSafe();
    const providersById = new Map(providers.map(p => [p.id, p] as const));
    const providersByAdapter = new Map(providers.map(p => [p.adapterId, p] as const));

    const projects = this.database.org.listProjects();
    const projectsById = new Map(projects.map(p => [p.id, p] as const));
    const tasks = this.database.listTasks();
    const tasksById = new Map(tasks.map(t => [t.id, t] as const));
    const handoffs = this.database.org.listHandoffs({ limit: 300 });
    const pendingApprovals = this.approvalManager.getPending();
    const profilesById = new Map(allProfiles.map(p => [p.id, p] as const));

    const fullRoster = allProfiles.map(profile =>
      this.buildAgentPresenceView({
        profile,
        profilesById,
        rolesById,
        channelsById,
        characters,
        charactersById,
        providersById,
        providersByAdapter,
        projects,
        projectsById,
        tasks,
        tasksById,
        handoffs,
        pendingApprovals,
        workstationsById,
        rooms,
        officeSpace,
        now,
      })
    );

    const activeProfiles = allProfiles.filter(
      p => p.active && p.availability !== 'disabled' && p.availability !== 'offline'
    );
    const officeCapacities = this.computeCapacities(workstations, activeProfiles, officeSpace);
    const activeProjects = this.buildActiveProjectsView(
      projects,
      tasks,
      channelsById,
      profilesById
    );
    const officeRoster = this.applyRosterVisibility(fullRoster, worldSimulation);

    return {
      serverTime: now,
      officeRoster,
      activeProjects,
      officeCapacities,
      worldSimulation,
      officeSpace,
    };
  }

  // ==========================================================================
  // Presence Derivation (Strictly from real state — never simulated)
  // ==========================================================================

  private buildAgentPresenceView(ctx: {
    profile: OrganizationalAgentProfile;
    profilesById: ReadonlyMap<string, OrganizationalAgentProfile>;
    rolesById: ReadonlyMap<string, OrganizationalRole>;
    channelsById: ReadonlyMap<string, Channel>;
    characters: Character[];
    charactersById: ReadonlyMap<string, Character>;
    providersById: ReadonlyMap<string, StoredProviderConfigRow>;
    providersByAdapter: ReadonlyMap<string, StoredProviderConfigRow>;
    projects: Project[];
    projectsById: ReadonlyMap<string, Project>;
    tasks: Task[];
    tasksById: ReadonlyMap<string, Task>;
    handoffs: TaskHandoff[];
    pendingApprovals: ApprovalRequest[];
    workstationsById: ReadonlyMap<string, NormalizedWorkstation>;
    rooms: NormalizedRoom[];
    officeSpace: OfficeSpaceConfig;
    now: number;
  }): OfficeAgentPresenceView {
    const {
      profile,
      profilesById,
      rolesById,
      channelsById,
      characters,
      charactersById,
      providersById,
      providersByAdapter,
      projects,
      projectsById,
      tasks,
      tasksById,
      handoffs,
      pendingApprovals,
      workstationsById,
      rooms,
      officeSpace,
      now,
    } = ctx;

    const role = profile.roleId ? (rolesById.get(profile.roleId) ?? null) : null;
    const isCeo = this.isCeoProfile(profile, role);
    const channel = profile.channelId ? (channelsById.get(profile.channelId) ?? null) : null;
    const character =
      (profile.characterId ? charactersById.get(profile.characterId) : undefined) ??
      characters.find(c => c.organizationalAgentId === profile.id) ??
      null;
    const characterId = character?.id ?? profile.characterId ?? null;
    const characterName = character?.name ?? profile.name;
    const displayName = profile.name || characterName;

    const providerConfig =
      (profile.providerConfigId ? providersById.get(profile.providerConfigId) : undefined) ??
      providersByAdapter.get(profile.providerAdapterId);
    const providerKind = providerConfig?.providerKind ?? null;

    const adapterState = this.resolveAdapterState(profile.providerAdapterId, providerConfig);
    const activeTurn =
      this.liveState?.getActiveTurnForAgent?.({
        profileId: profile.id,
        characterId,
        adapterId: profile.providerAdapterId,
      }) ?? null;
    const activeSession =
      this.liveState?.getActiveSessionForAgent?.({
        profileId: profile.id,
        characterId,
        adapterId: profile.providerAdapterId,
      }) ?? null;
    const paused = characterId ? Boolean(this.liveState?.getCharacterPaused?.(characterId)) : false;

    const workstation = profile.workstationId
      ? (workstationsById.get(profile.workstationId) ?? null)
      : null;
    const assignedFloor =
      workstation?.floor ??
      this.inferAssignedFloorForChannel(profile.channelId ?? null, officeSpace);
    const assignedBuildingId =
      workstation?.buildingId ??
      this.inferAssignedBuildingForChannel(profile.channelId ?? null, officeSpace);

    const ownZoneType = workstation?.zoneType ?? (isCeo ? 'ceo_suite' : 'open_office');
    const ownRoomHint = workstation?.roomId ?? null;

    const connected = Boolean(adapterState.connected && adapterState.healthy);
    const baseAvailability = !profile.active ? 'disabled' : profile.availability;

    const activeMemberProjects = projects.filter(
      p =>
        p.status === 'active' &&
        (p.memberProfileIds.includes(profile.id) || p.supervisorProfileId === profile.id)
    );
    const primaryProject = activeMemberProjects[0] ?? null;

    // Gather relevant tasks assigned to this profile
    const assignedTasks = tasks.filter(t => this.isTaskAssignedToProfile(t, profile, character));
    const deliveredHandoff = handoffs.find(h => {
      if (h.status !== 'delivered' || h.toAgentProfileId !== profile.id) return false;
      const toTask = tasksById.get(h.toTaskId);
      return !toTask || (toTask.status !== 'completed' && toTask.status !== 'cancelled');
    });

    const pendingApproval = pendingApprovals.find(req =>
      this.isApprovalForProfile(req, profile, assignedTasks)
    );

    // 1. Explicit off-duty
    if (
      !profile.active ||
      profile.availability === 'disabled' ||
      profile.availability === 'offline' ||
      paused
    ) {
      return {
        profileId: profile.id,
        characterId,
        characterName,
        displayName,
        providerAdapterId: profile.providerAdapterId,
        providerKind,
        roleId: profile.roleId ?? null,
        roleName: role?.name ?? null,
        roleCategory: role?.roleCategory ?? null,
        isCeo,
        channelId: profile.channelId ?? null,
        channelName: channel?.name ?? null,
        workstationId: profile.workstationId ?? null,
        assignedFloor,
        assignedBuildingId,
        activeProjectId: primaryProject?.id ?? null,
        activeProjectName: primaryProject?.name ?? null,
        activeTaskId: null,
        activeTaskTitle: null,
        workflowStepKey: null,
        taskStatus: null,
        reviewStatus: null,
        handoffStatus: null,
        operationalStatus: paused ? 'idle' : baseAvailability === 'offline' ? 'offline' : 'offline',
        worldActivity: 'off_duty',
        targetZoneType: 'off_duty',
        targetRoomHint: null,
        waitingForProfileId: null,
        waitingReason: paused ? 'Pausado pelo Master' : null,
        sessionId: activeSession?.sessionId ?? null,
        connected: false,
        busy: false,
        availability: baseAvailability,
        lastError: adapterState.lastError,
        updatedAt: now,
      };
    }

    // Select primary task by urgency/activity
    const runningTask = assignedTasks.find(t => t.status === 'running') ?? null;
    const waitingApprovalTask =
      assignedTasks.find(t => t.status === 'waiting_approval' || t.reviewStatus === 'escalated') ??
      tasks.find(
        t =>
          t.supervisorProfileId === profile.id &&
          (t.status === 'waiting_approval' || t.reviewStatus === 'escalated')
      ) ??
      null;
    const revisionTask =
      assignedTasks.find(
        t =>
          (t.reviewStatus === 'revision_requested' || t.reviewStatus === 'rejected') &&
          t.status !== 'completed' &&
          t.status !== 'cancelled' &&
          t.status !== 'failed'
      ) ?? null;
    const reviewTask = this.findPendingReviewTaskForProfile(
      profile,
      role,
      tasks,
      tasksById,
      projectsById
    );
    const failedTask =
      assignedTasks.find(t => {
        if (
          t.status !== 'failed' &&
          !(t.status === 'rejected' && t.reviewStatus !== 'revision_requested')
        ) {
          return false;
        }
        const proj = t.projectId ? projectsById.get(t.projectId) : undefined;
        return !proj || proj.status === 'active' || proj.status === 'failed';
      }) ?? null;
    const pendingTask =
      assignedTasks.find(t => t.status === 'pending' || t.status === 'assigned') ?? null;

    const sessionOperationalStatus =
      activeTurn?.operationalStatus ??
      activeSession?.operationalStatus ??
      adapterState.operationalStatus;
    const activeTool = activeTurn?.activeTool ?? null;

    let worldActivity: OfficeWorldActivity;
    let targetZoneType: string;
    let targetRoomHint: string | null;
    let waitingForProfileId: string | null = null;
    let waitingReason: string | null = null;
    let focusTask: Task | null = null;
    let busy = false;
    let handoffStatus: string | null = deliveredHandoff?.status ?? null;
    let operationalStatus: AgentStatus = sessionOperationalStatus;

    // 2. Waiting Master approval
    if (
      pendingApproval !== undefined ||
      waitingApprovalTask !== null ||
      activeTurn?.operationalStatus === 'waiting_approval'
    ) {
      worldActivity = 'waiting_master_approval';
      targetZoneType = 'reception';
      targetRoomHint = this.resolveRoomForZone(
        'reception',
        assignedFloor,
        assignedBuildingId,
        rooms
      );
      focusTask = waitingApprovalTask;
      busy = true;
      operationalStatus = 'waiting_approval';
      waitingReason =
        pendingApproval?.preview ??
        (waitingApprovalTask?.reviewStatus === 'escalated'
          ? 'Decisão escalada para o Master'
          : 'Aguardando aprovação do Master');
    }
    // 3. Blocked / Error
    else if (
      (failedTask !== null && !runningTask && !reviewTask && !revisionTask) ||
      activeSession?.operationalStatus === 'error' ||
      (!activeSession &&
        !activeTurn &&
        adapterState.operationalStatus === 'error' &&
        assignedTasks.length > 0)
    ) {
      worldActivity = 'blocked_error';
      targetZoneType = ownZoneType;
      targetRoomHint = ownRoomHint;
      focusTask = failedTask;
      busy = false;
      operationalStatus = 'error';
      waitingReason =
        failedTask?.result?.error ?? activeSession?.lastError ?? adapterState.lastError ?? null;
    }
    // 4. Reviewing deliverable (supervisor / QA reviewer)
    else if (reviewTask && (!runningTask || runningTask.id === reviewTask.id)) {
      worldActivity = 'reviewing_deliverable';
      targetZoneType = isCeo ? ownZoneType : 'qa_review';
      targetRoomHint = isCeo
        ? ownRoomHint
        : this.resolveRoomForZone('qa_review', assignedFloor, assignedBuildingId, rooms);
      focusTask = reviewTask;
      busy = true;
      if (
        operationalStatus === 'idle' ||
        operationalStatus === 'offline' ||
        operationalStatus === 'disconnected'
      ) {
        operationalStatus = 'working';
      }
    }
    // 5. Revising work after QA/supervisor requested changes
    else if (revisionTask && (!runningTask || runningTask.id === revisionTask.id)) {
      worldActivity = 'revising_work';
      targetZoneType = ownZoneType;
      targetRoomHint = ownRoomHint;
      focusTask = revisionTask;
      busy = revisionTask.status === 'running';
      if (busy && (operationalStatus === 'idle' || operationalStatus === 'offline')) {
        operationalStatus = 'working';
      }
    }
    // 6. Executing at desk / Deep focus work
    else if (runningTask) {
      const isDeepFocus = this.isDeepFocusActivity(
        profile,
        role,
        workstation,
        operationalStatus,
        activeTool
      );
      worldActivity = isDeepFocus ? 'deep_focus_work' : 'executing_at_desk';
      targetZoneType = ownZoneType;
      targetRoomHint = ownRoomHint;
      focusTask = runningTask;
      busy = true;
      if (
        operationalStatus === 'idle' ||
        operationalStatus === 'offline' ||
        operationalStatus === 'disconnected'
      ) {
        operationalStatus = isDeepFocus ? 'researching' : 'working';
      }
    }
    // 7. Direct conversation turn with the Master (when not running an orchestration task)
    else if (activeTurn !== null || activeSession?.running === true) {
      worldActivity = 'talking_to_master';
      targetZoneType = isCeo ? ownZoneType : 'reception';
      targetRoomHint = isCeo
        ? ownRoomHint
        : this.resolveRoomForZone('reception', assignedFloor, assignedBuildingId, rooms);
      busy = true;
      if (operationalStatus === 'idle') {
        operationalStatus = 'thinking';
      }
    }
    // 8. Handoff sync (delivered handoff waiting to be picked up / synced)
    else if (deliveredHandoff) {
      worldActivity = 'handoff_sync';
      targetZoneType = 'meeting_room';
      targetRoomHint = this.resolveRoomForZone(
        'meeting_room',
        assignedFloor,
        assignedBuildingId,
        rooms
      );
      focusTask = tasksById.get(deliveredHandoff.toTaskId) ?? pendingTask;
      handoffStatus = deliveredHandoff.status;
      waitingForProfileId = deliveredHandoff.fromAgentProfileId ?? null;
      const fromName = waitingForProfileId
        ? (profilesById.get(waitingForProfileId)?.name ?? waitingForProfileId)
        : deliveredHandoff.fromAdapterId;
      waitingReason = `Sincronizando entrega de ${fromName}${deliveredHandoff.fromStepKey ? ` (${deliveredHandoff.fromStepKey})` : ''}`;
      busy = false;
    }
    // 9. Waiting briefing in War Room (pending/assigned task waiting upstream step, pending handoff, or CEO delegation)
    else if (pendingTask) {
      worldActivity = 'waiting_briefing';
      targetZoneType = 'meeting_room';
      targetRoomHint = this.resolveRoomForZone(
        'meeting_room',
        assignedFloor,
        assignedBuildingId,
        rooms
      );
      focusTask = pendingTask;
      busy = false;

      const incomingPendingHandoff = handoffs.find(
        h => h.toTaskId === pendingTask.id && h.status === 'pending'
      );
      if (incomingPendingHandoff) {
        handoffStatus = incomingPendingHandoff.status;
      }

      const blockingDep = pendingTask.dependencies
        .map(depId => tasksById.get(depId))
        .find(dep => dep && dep.status !== 'completed');

      if (blockingDep) {
        waitingForProfileId =
          blockingDep.assigneeProfileId ?? blockingDep.supervisorProfileId ?? null;
        const depOwnerName = waitingForProfileId
          ? (profilesById.get(waitingForProfileId)?.name ?? waitingForProfileId)
          : (blockingDep.assignee ?? 'etapa anterior');
        waitingReason = `Aguardando "${blockingDep.title}" (${depOwnerName})`;
      } else if (incomingPendingHandoff) {
        waitingForProfileId = incomingPendingHandoff.fromAgentProfileId ?? null;
        const fromName = waitingForProfileId
          ? (profilesById.get(waitingForProfileId)?.name ?? waitingForProfileId)
          : incomingPendingHandoff.fromAdapterId;
        waitingReason = `Aguardando handoff de ${fromName}`;
      } else if (pendingTask.waitingAvailabilityReason) {
        waitingForProfileId = pendingTask.supervisorProfileId ?? null;
        waitingReason = pendingTask.waitingAvailabilityReason;
      } else if (
        pendingTask.supervisorProfileId &&
        pendingTask.supervisorProfileId !== profile.id
      ) {
        waitingForProfileId = pendingTask.supervisorProfileId;
        const supName = profilesById.get(pendingTask.supervisorProfileId)?.name ?? 'Supervisor';
        waitingReason = `Aguardando briefing de ${supName}`;
      } else {
        waitingForProfileId = null;
        waitingReason = `Aguardando início de "${pendingTask.title}"`;
      }
    }
    // 10. Project standby (active project member, no open task assigned right now)
    else if (primaryProject) {
      worldActivity = 'project_standby';
      targetZoneType = 'coffee_lounge';
      targetRoomHint = this.resolveRoomForZone(
        'coffee_lounge',
        assignedFloor,
        assignedBuildingId,
        rooms
      );
      busy = false;
    }
    // 11. Leisure free (connected idle agent with no active project)
    else if (connected) {
      worldActivity = 'leisure_free';
      targetZoneType = 'pool_resort';
      targetRoomHint = 'pool_resort';
      busy = false;
      operationalStatus = 'idle';
    }
    // 12. Disconnected idle with no work -> off_duty
    else {
      worldActivity = 'off_duty';
      targetZoneType = 'off_duty';
      targetRoomHint = null;
      busy = false;
    }

    const activeProject =
      (focusTask?.projectId ? projectsById.get(focusTask.projectId) : undefined) ?? primaryProject;

    return {
      profileId: profile.id,
      characterId,
      characterName,
      displayName,
      providerAdapterId: profile.providerAdapterId,
      providerKind,
      roleId: profile.roleId ?? null,
      roleName: role?.name ?? null,
      roleCategory: role?.roleCategory ?? null,
      isCeo,
      channelId: profile.channelId ?? null,
      channelName: channel?.name ?? null,
      workstationId: profile.workstationId ?? null,
      assignedFloor,
      assignedBuildingId,
      activeProjectId: activeProject?.id ?? null,
      activeProjectName: activeProject?.name ?? null,
      activeTaskId: focusTask?.id ?? null,
      activeTaskTitle: focusTask?.title ?? null,
      workflowStepKey: focusTask?.workflowStepKey ?? null,
      taskStatus: focusTask?.status ?? null,
      reviewStatus: focusTask?.reviewStatus ?? null,
      handoffStatus,
      operationalStatus,
      worldActivity,
      targetZoneType,
      targetRoomHint,
      waitingForProfileId,
      waitingReason,
      sessionId: activeTurn?.sessionId ?? activeSession?.sessionId ?? null,
      connected,
      busy,
      availability: baseAvailability,
      lastError: activeSession?.lastError ?? adapterState.lastError,
      updatedAt: now,
    };
  }

  private findPendingReviewTaskForProfile(
    profile: OrganizationalAgentProfile,
    role: OrganizationalRole | null,
    tasks: Task[],
    tasksById: ReadonlyMap<string, Task>,
    projectsById: ReadonlyMap<string, Project>
  ): Task | null {
    const isReviewerOrSupervisor =
      role?.roleCategory === 'reviewer' ||
      role?.roleCategory === 'supervisor' ||
      Boolean(role?.isSupervisorRole) ||
      Boolean(role?.canReviewDeliverables);

    // 1. Assigned review/supervisor_approval step that is running or ready for review
    const assignedReview = tasks.find(t => {
      if (t.assigneeProfileId !== profile.id) return false;
      if (
        t.status === 'completed' ||
        t.status === 'cancelled' ||
        t.status === 'failed' ||
        t.status === 'rejected'
      ) {
        return false;
      }
      const stepType = t.metadata.stepType;
      const isReviewStep =
        stepType === 'review' ||
        stepType === 'supervisor_approval' ||
        role?.roleCategory === 'reviewer';
      if (!isReviewStep) return false;
      if (t.status === 'running') return true;
      if (t.reviewStatus !== 'pending_review') return false;
      return t.dependencies.every(depId => tasksById.get(depId)?.status === 'completed');
    });
    if (assignedReview) return assignedReview;

    // 2. Supervised task awaiting review from this supervisor/reviewer
    if (isReviewerOrSupervisor) {
      const supervisedReview = tasks.find(t => {
        if (t.supervisorProfileId !== profile.id) return false;
        if (t.reviewStatus !== 'pending_review') return false;
        const proj = t.projectId ? projectsById.get(t.projectId) : undefined;
        if (proj && proj.status !== 'active') return false;
        return t.metadata.inReview === true || t.status === 'completed';
      });
      if (supervisedReview) return supervisedReview;
    }

    return null;
  }

  private isTaskAssignedToProfile(
    task: Task,
    profile: OrganizationalAgentProfile,
    character: Character | null
  ): boolean {
    if (task.assigneeProfileId) {
      return task.assigneeProfileId === profile.id;
    }
    if (task.assignee && task.assignee === profile.providerAdapterId) {
      return character?.organizationalAgentId === profile.id;
    }
    return false;
  }

  private isApprovalForProfile(
    approval: ApprovalRequest,
    profile: OrganizationalAgentProfile,
    assignedTasks: Task[]
  ): boolean {
    const details = approval.details;
    if (details && typeof details.agentProfileId === 'string') {
      return details.agentProfileId === profile.id;
    }
    if (details && typeof details.taskId === 'string') {
      return assignedTasks.some(t => t.id === details.taskId);
    }
    if (approval.agentId === profile.id) {
      return true;
    }
    return (
      approval.agentId === profile.providerAdapterId &&
      assignedTasks.some(t => t.status === 'running' || t.status === 'waiting_approval')
    );
  }

  private isDeepFocusActivity(
    profile: OrganizationalAgentProfile,
    role: OrganizationalRole | null,
    workstation: NormalizedWorkstation | null,
    operationalStatus: AgentStatus,
    activeTool: string | null
  ): boolean {
    if (operationalStatus === 'researching') return true;
    if (activeTool && RESEARCH_TOOLS.has(activeTool)) return true;
    if (workstation?.tier === 'focus') return true;
    const roleText = `${profile.roleId ?? ''} ${role?.id ?? ''} ${role?.name ?? ''}`.toLowerCase();
    return roleText.includes('research') || roleText.includes('pesquis');
  }

  private isCeoProfile(
    profile: OrganizationalAgentProfile,
    role?: OrganizationalRole | null
  ): boolean {
    if (role?.roleCategory === 'supervisor' || role?.isSupervisorRole) {
      return true;
    }
    const text = `${profile.roleId ?? ''} ${role?.id ?? ''} ${role?.name ?? ''}`.toLowerCase();
    return (
      text.includes('channel_orchestrator') ||
      text.includes('orquestrador') ||
      text.includes('ceo') ||
      text.includes('chefe')
    );
  }

  private resolveAdapterState(
    adapterId: string,
    providerConfig?: StoredProviderConfigRow
  ): LiveAdapterStateView {
    if (this.liveState) {
      return this.liveState.getAdapterState(adapterId);
    }
    if (this.registry) {
      const info = this.registry.listPublicInfo().find(a => a.id === adapterId);
      const cached = this.registry.getCachedHealth(adapterId);
      return {
        connected: Boolean(info?.healthy ?? cached?.healthy),
        healthy: Boolean(info?.healthy ?? cached?.healthy),
        operationalStatus: info?.status ?? (cached?.healthy ? 'idle' : 'offline'),
        activeSessionId: null,
        lastError: cached?.healthy === false ? (cached.details ?? null) : null,
      };
    }
    return {
      connected: providerConfig ? providerConfig.enabled : false,
      healthy: providerConfig ? providerConfig.enabled : false,
      operationalStatus: providerConfig?.enabled ? 'idle' : 'offline',
      activeSessionId: null,
      lastError: providerConfig?.lastError ?? null,
    };
  }

  // ==========================================================================
  // Project Progress Aggregation
  // ==========================================================================

  private buildActiveProjectsView(
    projects: Project[],
    tasks: Task[],
    channelsById: ReadonlyMap<string, Channel>,
    profilesById: ReadonlyMap<string, OrganizationalAgentProfile>
  ): OfficeProjectProgressView[] {
    return projects
      .filter(p => p.status === 'active')
      .map(project => {
        const channelName = project.channelId
          ? (channelsById.get(project.channelId)?.name ?? null)
          : null;
        const workflow = project.workflowId
          ? this.database.org.getWorkflow(project.workflowId)
          : null;
        const stepOrder = new Map<string, number>();
        if (workflow) {
          for (const step of workflow.steps) {
            stepOrder.set(step.key, step.orderIndex);
          }
        }

        const runTasks = project.activeWorkflowRunId
          ? tasks.filter(
              t => t.projectId === project.id && t.workflowRunId === project.activeWorkflowRunId
            )
          : tasks.filter(t => t.projectId === project.id);
        const projectTasks =
          runTasks.length > 0 ? runTasks : tasks.filter(t => t.projectId === project.id);

        const sortedTasks = [...projectTasks].sort((a, b) => {
          const orderA = a.workflowStepKey ? (stepOrder.get(a.workflowStepKey) ?? 999) : 999;
          const orderB = b.workflowStepKey ? (stepOrder.get(b.workflowStepKey) ?? 999) : 999;
          if (orderA !== orderB) return orderA - orderB;
          return a.createdAt - b.createdAt;
        });

        let steps: OfficeProjectStepView[];
        if (sortedTasks.length > 0) {
          steps = sortedTasks.map(task => {
            const stepName =
              typeof task.metadata.stepName === 'string' && task.metadata.stepName.trim()
                ? task.metadata.stepName
                : task.title;
            const assigneeProfileId = task.assigneeProfileId ?? null;
            const assigneeName = assigneeProfileId
              ? (profilesById.get(assigneeProfileId)?.name ?? task.assignee ?? null)
              : (task.assignee ?? null);
            return {
              key: task.workflowStepKey ?? task.id,
              name: stepName,
              status: this.mapTaskToProjectStepStatus(task),
              assigneeProfileId,
              assigneeName,
              taskId: task.id,
              reviewStatus: task.reviewStatus ?? null,
            };
          });
        } else if (workflow) {
          steps = [...workflow.steps]
            .sort((a, b) => a.orderIndex - b.orderIndex)
            .map(step => ({
              key: step.key,
              name: step.name,
              status: 'todo' as const,
              assigneeProfileId: step.assigneeProfileId ?? null,
              assigneeName: step.assigneeProfileId
                ? (profilesById.get(step.assigneeProfileId)?.name ?? null)
                : null,
              taskId: null,
              reviewStatus: null,
            }));
        } else {
          steps = [];
        }

        const counts = { todo: 0, running: 0, review: 0, done: 0, blocked: 0 };
        for (const s of steps) {
          counts[s.status] += 1;
        }
        const progressPercent =
          steps.length > 0 ? Math.round((counts.done / steps.length) * 100) : 0;

        const runningStep = steps.find(s => s.status === 'running');
        const reviewStep = steps.find(s => s.status === 'review');
        const blockedStep = steps.find(s => s.status === 'blocked');

        let activeSummary: string;
        if (runningStep) {
          activeSummary = `${runningStep.name}${runningStep.assigneeName ? ` (${runningStep.assigneeName})` : ''}`;
        } else if (reviewStep) {
          activeSummary = `Em revisão: ${reviewStep.name}`;
        } else if (blockedStep) {
          activeSummary = `Bloqueado em: ${blockedStep.name}`;
        } else if (steps.length > 0 && counts.done === steps.length) {
          activeSummary = 'Todas as etapas concluídas';
        } else {
          activeSummary = `${counts.done}/${steps.length} etapas concluídas`;
        }

        return {
          projectId: project.id,
          projectName: project.name,
          channelId: project.channelId ?? null,
          channelName,
          status: project.status,
          progressPercent,
          counts,
          steps,
          activeSummary,
        };
      });
  }

  private mapTaskToProjectStepStatus(task: Task): OfficeProjectStepView['status'] {
    if (task.status === 'completed' && task.metadata.inReview !== true) {
      return 'done';
    }
    if (
      task.status === 'failed' ||
      task.status === 'rejected' ||
      task.status === 'waiting_approval' ||
      task.reviewStatus === 'escalated'
    ) {
      return 'blocked';
    }
    const stepType = task.metadata.stepType;
    if (
      (task.status === 'running' &&
        (stepType === 'review' || stepType === 'supervisor_approval')) ||
      (task.metadata.inReview === true && task.reviewStatus === 'pending_review') ||
      task.reviewStatus === 'revision_requested'
    ) {
      return 'review';
    }
    if (task.status === 'running') {
      return 'running';
    }
    if (Boolean(task.waitingAvailabilityReason) || Boolean(task.metadata.blockedByDependency)) {
      return 'blocked';
    }
    return 'todo';
  }

  // ==========================================================================
  // Capacity Calculation & Spatial Helpers
  // ==========================================================================

  private computeCapacities(
    workstations: NormalizedWorkstation[],
    activeProfiles: OrganizationalAgentProfile[],
    officeSpace: OfficeSpaceConfig
  ): BuildingFloorCapacityView[] {
    type FloorBucket = {
      buildingId: string;
      floor: number;
      workstationIds: string[];
      workstationSet: Set<string>;
      channelIds: Set<string>;
      labelOverride?: string;
    };

    const buckets = new Map<string, FloorBucket>();
    const getOrCreateBucket = (buildingId: string, floor: number): FloorBucket => {
      const key = `${buildingId}::${floor}`;
      let b = buckets.get(key);
      if (!b) {
        b = {
          buildingId,
          floor,
          workstationIds: [],
          workstationSet: new Set<string>(),
          channelIds: new Set<string>(),
        };
        buckets.set(key, b);
      }
      return b;
    };

    for (const ws of workstations) {
      // Only include Office HQ and custom corporate buildings (include mansion only if explicitly configured)
      if (
        ws.buildingId === 'mansion' &&
        !officeSpace.floorAssignments.some(f => f.buildingId === 'mansion')
      ) {
        continue;
      }
      const bucket = getOrCreateBucket(ws.buildingId, ws.floor);
      bucket.workstationIds.push(ws.id);
      bucket.workstationSet.add(ws.id);
    }

    for (const fa of officeSpace.floorAssignments) {
      const bucket = getOrCreateBucket(fa.buildingId, fa.floor);
      if (fa.label) {
        bucket.labelOverride = fa.label;
      }
      for (const chId of fa.channelIds) {
        bucket.channelIds.add(chId);
      }
    }

    if (buckets.size === 0) {
      getOrCreateBucket('office_hq', 0);
    }

    // Map assigned profiles to their workstation's floor bucket, and overflow unassigned profiles
    // to their channel's target floor bucket.
    const assignedCountByBucket = new Map<string, Set<string>>();
    const overflowDemandByBucket = new Map<string, number>();

    const primaryBucketKey = buckets.has('office_hq::0')
      ? 'office_hq::0'
      : Array.from(buckets.keys())[0]!;

    for (const profile of activeProfiles) {
      if (profile.workstationId) {
        let matchedKey: string | null = null;
        for (const [key, bucket] of buckets.entries()) {
          if (bucket.workstationSet.has(profile.workstationId)) {
            matchedKey = key;
            break;
          }
        }
        if (matchedKey) {
          let set = assignedCountByBucket.get(matchedKey);
          if (!set) {
            set = new Set<string>();
            assignedCountByBucket.set(matchedKey, set);
          }
          set.add(profile.workstationId);
          if (profile.channelId) {
            buckets.get(matchedKey)?.channelIds.add(profile.channelId);
          }
          continue;
        }
      }

      // Unassigned active profile (or overflow when floor had no free desks)
      const chId = profile.channelId ?? null;
      let targetKey = primaryBucketKey;
      if (chId) {
        const dedicated = officeSpace.floorAssignments.find(fa => fa.channelIds.includes(chId));
        if (dedicated) {
          targetKey = `${dedicated.buildingId}::${dedicated.floor}`;
        }
      }
      overflowDemandByBucket.set(targetKey, (overflowDemandByBucket.get(targetKey) ?? 0) + 1);
    }

    const views: BuildingFloorCapacityView[] = [];
    for (const [key, bucket] of buckets.entries()) {
      const totalWorkstations = bucket.workstationIds.length;
      const occupiedWorkstations = assignedCountByBucket.get(key)?.size ?? 0;
      const overflowDemand = overflowDemandByBucket.get(key) ?? 0;
      const totalDemand = occupiedWorkstations + overflowDemand;
      const freeWorkstations = Math.max(0, totalWorkstations - occupiedWorkstations);
      const excessCount = Math.max(0, totalDemand - totalWorkstations);
      const overCapacity = excessCount > 0;
      const isFullOrOver = freeWorkstations === 0 || overCapacity;

      views.push({
        buildingId: bucket.buildingId,
        buildingName: this.formatBuildingName(bucket.buildingId),
        floor: bucket.floor,
        floorLabel: bucket.labelOverride ?? this.formatFloorLabel(bucket.buildingId, bucket.floor),
        channelIds: Array.from(bucket.channelIds),
        totalWorkstations,
        occupiedWorkstations,
        freeWorkstations,
        overCapacity,
        excessCount,
        recommendation: isFullOrOver ? OFFICE_CAPACITY_RECOMMENDATION : null,
        workstationIds: bucket.workstationIds,
      });
    }

    return views.sort((a, b) => {
      if (a.buildingId !== b.buildingId) {
        if (a.buildingId === 'office_hq') return -1;
        if (b.buildingId === 'office_hq') return 1;
        return a.buildingId.localeCompare(b.buildingId);
      }
      return a.floor - b.floor;
    });
  }

  private buildSpatialCatalog(officeSpace: OfficeSpaceConfig): {
    workstations: NormalizedWorkstation[];
    workstationsById: Map<string, NormalizedWorkstation>;
    rooms: NormalizedRoom[];
  } {
    const env = this.liveState?.getEnvironmentContext() ?? null;
    const overridesByRoom = new Map(officeSpace.roomOverrides.map(o => [o.roomId, o] as const));

    let rooms: NormalizedRoom[];
    if (env && env.rooms.length > 0) {
      rooms = env.rooms.map(r => this.normalizeRoom(r, overridesByRoom.get(r.id)));
    } else {
      rooms = OFFICE_HQ_FLOOR_0_ROOMS.map(r => {
        const ov = overridesByRoom.get(r.id);
        return {
          ...r,
          buildingId: ov?.buildingId ?? r.buildingId,
          floor: ov?.floor ?? r.floor,
          zoneType: ov?.zoneType ?? r.zoneType,
          ownerChannelId: ov ? ov.ownerChannelId : r.ownerChannelId,
        };
      });
    }
    const roomsById = new Map(rooms.map(r => [r.id, r] as const));

    let workstations: NormalizedWorkstation[];
    if (env && env.workstations.length > 0) {
      workstations = env.workstations.map(ws =>
        this.normalizeWorkstation(ws, roomsById.get(ws.room_id), overridesByRoom.get(ws.room_id))
      );
    } else {
      workstations = OFFICE_HQ_FLOOR_0_WORKSTATIONS.map(def => {
        const ov = overridesByRoom.get(def.roomId);
        return {
          id: def.id,
          roomId: def.roomId,
          floor: ov?.floor ?? 0,
          buildingId: ov?.buildingId ?? 'office_hq',
          tier: def.tier,
          zoneType: ov?.zoneType ?? def.zoneType,
          ownerChannelId: ov ? ov.ownerChannelId : null,
          islandIndex: def.islandIndex,
          deskOrder: def.deskOrder,
          assignedCharacterId: null,
        };
      });
    }

    const workstationsById = new Map(workstations.map(w => [w.id, w] as const));
    return { workstations, workstationsById, rooms };
  }

  private normalizeOptionalChannelId(value?: string | null): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  private normalizeRoom(
    room: EnvironmentRoomInfo,
    override?: OfficeSpaceConfig['roomOverrides'][number]
  ): NormalizedRoom {
    const rawBuildingId = this.normalizeOptionalChannelId(room.building_id);
    const rawZoneType = this.normalizeOptionalChannelId(room.zone_type);
    const buildingId =
      override?.buildingId ??
      rawBuildingId ??
      (room.id.startsWith('office_') ||
      (room.bounds.center.x >= 44 &&
        room.bounds.center.x <= 76 &&
        room.bounds.center.z >= -10 &&
        room.bounds.center.z <= 20)
        ? 'office_hq'
        : 'mansion');

    return {
      id: room.id,
      name: override?.customLabel ?? room.name,
      floor: override?.floor ?? room.floor,
      buildingId,
      zoneType: override?.zoneType ?? rawZoneType ?? this.inferZoneType(room.id, room.category),
      ownerChannelId:
        override !== undefined
          ? override.ownerChannelId
          : this.normalizeOptionalChannelId(room.owner_channel_id),
    };
  }

  private normalizeWorkstation(
    ws: EnvironmentWorkstationInfo,
    room?: NormalizedRoom,
    roomOverride?: OfficeSpaceConfig['roomOverrides'][number]
  ): NormalizedWorkstation {
    const rawBuildingId = this.normalizeOptionalChannelId(ws.building_id);
    const rawZoneType = this.normalizeOptionalChannelId(ws.zone_type);
    const buildingId =
      roomOverride?.buildingId ??
      rawBuildingId ??
      room?.buildingId ??
      (ws.id.startsWith('office_') ||
      ws.room_id.startsWith('office_') ||
      (ws.position.x >= 44 && ws.position.x <= 76 && ws.position.z >= -10 && ws.position.z <= 20)
        ? 'office_hq'
        : 'mansion');

    const tier = this.normalizeTier(ws.tier, ws.id, ws.room_id);
    const zoneType =
      roomOverride?.zoneType ??
      rawZoneType ??
      room?.zoneType ??
      this.inferZoneTypeFromTier(tier, ws.room_id);
    const ownerChannelId =
      roomOverride !== undefined
        ? roomOverride.ownerChannelId
        : (this.normalizeOptionalChannelId(ws.owner_channel_id) ?? room?.ownerChannelId ?? null);

    const numMatch = /(\d+)$/.exec(ws.id);
    const deskOrder = numMatch?.[1] ? Number.parseInt(numMatch[1], 10) : 99;
    const islandIndex =
      tier === 'open_space' && numMatch?.[1]
        ? Math.floor((Number.parseInt(numMatch[1], 10) - 1) / 4)
        : null;

    return {
      id: ws.id,
      roomId: ws.room_id,
      floor: roomOverride?.floor ?? ws.floor,
      buildingId,
      tier,
      zoneType,
      ownerChannelId,
      islandIndex,
      deskOrder,
      assignedCharacterId: ws.assigned_character_id ?? null,
    };
  }

  private normalizeTier(
    rawTier: string | undefined,
    wsId: string,
    roomId: string
  ): WorkstationTier {
    if (
      rawTier === 'chief' ||
      rawTier === 'manager' ||
      rawTier === 'reviewer' ||
      rawTier === 'focus' ||
      rawTier === 'open_space' ||
      rawTier === 'reception' ||
      rawTier === 'mansion'
    ) {
      return rawTier;
    }
    const lowerId = wsId.toLowerCase();
    const lowerRoom = roomId.toLowerCase();
    if (wsId === 'Anchor_TechDesk') return 'mansion';
    if (lowerId.includes('ceo') || lowerRoom.includes('ceo')) return 'chief';
    if (lowerId.includes('mgr') || lowerRoom.includes('mgr')) return 'manager';
    if (lowerId.includes('qa') || lowerRoom.includes('qa')) return 'reviewer';
    if (lowerId.includes('focus') || lowerRoom.includes('focus')) return 'focus';
    if (lowerId.includes('reception') || lowerRoom.includes('lobby')) return 'reception';
    return 'open_space';
  }

  private inferZoneType(roomId: string, category: string): string {
    const id = roomId.toLowerCase();
    if (id.includes('ceo')) return 'ceo_suite';
    if (id.includes('mgr')) return 'manager_office';
    if (id.includes('focus')) return 'focus_booth';
    if (id.includes('qa')) return 'qa_review';
    if (id.includes('open_space')) return 'open_office';
    if (id.includes('war_room') || category === 'meeting') return 'meeting_room';
    if (id.includes('lobby') || id.includes('reception')) return 'reception';
    if (id.includes('coffee') || category === 'lounge') return 'coffee_lounge';
    if (id.includes('pool') || id.includes('garden')) return 'pool_resort';
    return 'open_office';
  }

  private inferZoneTypeFromTier(tier: WorkstationTier, roomId: string): string {
    switch (tier) {
      case 'chief':
        return 'ceo_suite';
      case 'manager':
        return 'manager_office';
      case 'reviewer':
        return 'qa_review';
      case 'focus':
        return 'focus_booth';
      case 'reception':
        return 'reception';
      case 'mansion':
        return roomId;
      default:
        return 'open_office';
    }
  }

  private isWorkstationAllowedForChannel(
    ws: NormalizedWorkstation,
    channelId: string | null,
    officeSpace: OfficeSpaceConfig
  ): boolean {
    const roomOverride = officeSpace.roomOverrides.find(o => o.roomId === ws.roomId);
    const effectiveOwner =
      roomOverride !== undefined ? roomOverride.ownerChannelId : ws.ownerChannelId;
    if (effectiveOwner !== null) {
      return effectiveOwner === channelId;
    }

    const claimed = officeSpace.floorAssignments.filter(fa => fa.channelIds.length > 0);
    const floorAssignment = claimed.find(
      fa => fa.buildingId === ws.buildingId && fa.floor === ws.floor
    );
    if (floorAssignment) {
      if (!channelId) return false;
      return floorAssignment.channelIds.includes(channelId);
    }

    if (channelId && claimed.some(fa => fa.channelIds.includes(channelId))) {
      return false;
    }

    return true;
  }

  private inferAssignedFloorForChannel(
    channelId: string | null,
    officeSpace: OfficeSpaceConfig
  ): number | null {
    if (!channelId) return 0;
    const match = officeSpace.floorAssignments.find(fa => fa.channelIds.includes(channelId));
    return match ? match.floor : 0;
  }

  private inferAssignedBuildingForChannel(
    channelId: string | null,
    officeSpace: OfficeSpaceConfig
  ): string | null {
    if (!channelId) return 'office_hq';
    const match = officeSpace.floorAssignments.find(fa => fa.channelIds.includes(channelId));
    return match ? match.buildingId : 'office_hq';
  }

  private resolveRoomForZone(
    zoneType: string,
    preferredFloor: number | null,
    preferredBuildingId: string | null,
    rooms: NormalizedRoom[]
  ): string | null {
    const matches = rooms.filter(r => r.zoneType === zoneType);
    if (matches.length === 0) {
      if (zoneType === 'qa_review') return 'office_qa_room';
      if (zoneType === 'meeting_room') return 'office_war_room';
      if (zoneType === 'reception') return 'office_lobby';
      if (zoneType === 'coffee_lounge') return 'office_coffee_lounge';
      if (zoneType === 'pool_resort') return 'pool_resort';
      return null;
    }
    const exact = matches.find(
      r =>
        (preferredBuildingId === null || r.buildingId === preferredBuildingId) &&
        (preferredFloor === null || r.floor === preferredFloor)
    );
    return (exact ?? matches[0])?.id ?? null;
  }

  private getAssignmentPriorityRank(
    profile: OrganizationalAgentProfile,
    role?: OrganizationalRole
  ): number {
    if (this.isCeoProfile(profile, role)) return 0;
    const text = `${profile.roleId ?? ''} ${role?.id ?? ''} ${role?.name ?? ''}`.toLowerCase();
    if (
      text.includes('gerente') ||
      text.includes('manager') ||
      text.includes('diretor') ||
      text.includes('director') ||
      text.includes('lead') ||
      text.includes('coordenador')
    ) {
      return 1;
    }
    if (
      role?.roleCategory === 'reviewer' ||
      text.includes('revisor') ||
      text.includes('reviewer') ||
      text.includes('qa')
    ) {
      return 2;
    }
    if (
      text.includes('pesquis') ||
      text.includes('research') ||
      text.includes('analista') ||
      text.includes('analyst')
    ) {
      return 3;
    }
    if (text.includes('recep') || text.includes('support') || text.includes('atend')) {
      return 4;
    }
    return 5;
  }

  private getPreferredTiersForProfile(
    profile: OrganizationalAgentProfile,
    role: OrganizationalRole | undefined,
    isCeo: boolean
  ): WorkstationTier[] {
    if (isCeo) {
      return ['chief', 'manager', 'open_space', 'focus', 'reviewer', 'reception'];
    }
    const text = `${profile.roleId ?? ''} ${role?.id ?? ''} ${role?.name ?? ''}`.toLowerCase();
    if (
      role?.roleCategory === 'reviewer' ||
      text.includes('revisor') ||
      text.includes('reviewer') ||
      text.includes('qa')
    ) {
      return ['reviewer', 'focus', 'open_space', 'manager', 'reception', 'chief'];
    }
    if (
      text.includes('pesquis') ||
      text.includes('research') ||
      text.includes('analista') ||
      text.includes('analyst')
    ) {
      return ['focus', 'open_space', 'reviewer', 'manager', 'reception', 'chief'];
    }
    if (
      text.includes('gerente') ||
      text.includes('manager') ||
      text.includes('diretor') ||
      text.includes('director') ||
      text.includes('lead') ||
      text.includes('coordenador')
    ) {
      return ['manager', 'open_space', 'focus', 'reviewer', 'chief', 'reception'];
    }
    if (text.includes('recep') || text.includes('support') || text.includes('atend')) {
      return ['reception', 'open_space', 'focus', 'reviewer', 'manager', 'chief'];
    }
    return ['open_space', 'focus', 'reviewer', 'manager', 'reception', 'chief'];
  }

  private applyRosterVisibility(
    roster: OfficeAgentPresenceView[],
    worldSimulation: WorldSimulationPreferences
  ): OfficeAgentPresenceView[] {
    const filtered = worldSimulation.showIdleRoster
      ? roster
      : roster.filter(
          item => item.worldActivity !== 'leisure_free' && item.worldActivity !== 'off_duty'
        );

    if (worldSimulation.npcLimitMode === 'unlimited') {
      return filtered;
    }

    const sorted = [...filtered].sort((a, b) => {
      const scoreDiff = this.getVisibilityPriorityScore(b) - this.getVisibilityPriorityScore(a);
      if (scoreDiff !== 0) return scoreDiff;
      return a.displayName.localeCompare(b.displayName);
    });
    return sorted.slice(0, Math.max(1, worldSimulation.maxVisibleNpcs));
  }

  private getVisibilityPriorityScore(item: OfficeAgentPresenceView): number {
    switch (item.worldActivity) {
      case 'waiting_master_approval':
      case 'blocked_error':
        return 100;
      case 'executing_at_desk':
      case 'deep_focus_work':
      case 'reviewing_deliverable':
      case 'revising_work':
      case 'talking_to_master':
        return 80;
      case 'handoff_sync':
      case 'waiting_briefing':
        return 60;
      case 'project_standby':
        return 40;
      case 'leisure_free':
        return 20;
      case 'off_duty':
      default:
        return 0;
    }
  }

  private formatBuildingName(buildingId: string): string {
    if (buildingId === 'office_hq') return 'Sede Corporativa (Office HQ)';
    if (buildingId === 'mansion') return 'Mansão Principal';
    return buildingId;
  }

  private formatFloorLabel(buildingId: string, floor: number): string {
    if (buildingId === 'office_hq') {
      if (floor === 0) return '1º Andar (Térreo HQ)';
      if (floor > 0) return `${floor + 1}º Andar (HQ)`;
      return `Subsolo ${Math.abs(floor)} (HQ)`;
    }
    if (floor === 0) return 'Térreo';
    if (floor > 0) return `${floor + 1}º Andar`;
    return `Subsolo ${Math.abs(floor)}`;
  }

  private listProviderConfigsSafe(): StoredProviderConfigRow[] {
    try {
      return this.database.central.listProviderConfigs();
    } catch {
      return [];
    }
  }
}
