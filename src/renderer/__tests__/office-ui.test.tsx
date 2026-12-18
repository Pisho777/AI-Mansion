import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OrganizationMonitoringSnapshot,
  OrganizationalAgentProfile,
  OrganizationalRole,
} from '@shared/types';
import { OrganizationPage } from '../components/central/OrganizationPage';
import { SystemPage } from '../components/central/SystemPage';
import { AgentProfilesTab } from '../components/org/AgentProfilesTab';
import { OfficeSpaceTab } from '../components/org/OfficeSpaceTab';
import {
  CANONICAL_ZONE_TYPES,
  DEFAULT_OFFICE_SPACE,
  DEFAULT_WORLD_SIMULATION,
  buildRoomCatalog,
  buildWorkstationOptions,
  isCeoOrSupervisorRole,
  normalizeWorldSimulation,
  removeRoomOverride,
  toggleFloorChannelAssignment,
  upsertRoomOverride,
  validateMaxVisibleNpcs,
} from '../components/org/office-space-model';
import { officeSpaceConfigInputSchema } from '@shared/schemas';

function makeRole(overrides: Partial<OrganizationalRole> = {}): OrganizationalRole {
  return {
    id: 'role_dev',
    name: 'Engenheiro',
    description: 'Dev',
    roleCategory: 'executor',
    responsibilities: [],
    systemInstructions: '',
    requiredSkills: [],
    recommendedSkills: [],
    allowedTools: [],
    permissionBaseline: {},
    completionCriteria: [],
    qualityCriteria: [],
    executionLimits: { maxConcurrentTasks: 1, defaultTimeoutMs: 60_000, maxRevisions: 2 },
    active: true,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function makeProfile(
  overrides: Partial<OrganizationalAgentProfile> = {}
): OrganizationalAgentProfile {
  return {
    id: 'prof_1',
    name: 'Agente 1',
    description: 'Perfil teste',
    providerAdapterId: 'hermes',
    systemPrompt: '',
    sessionConfig: { isolateSession: true, memoryScope: 'isolated' },
    skills: [],
    tools: [],
    permissions: {},
    executionLimits: { maxConcurrentTasks: 1, timeoutMs: 60_000, maxRetries: 1 },
    availability: 'available',
    active: true,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function makeOrgSnapshot(): OrganizationMonitoringSnapshot {
  const ceoRole = makeRole({
    id: 'role_ceo',
    name: 'CEO Orquestrador',
    roleCategory: 'supervisor',
    isSupervisorRole: true,
  });
  const devRole = makeRole();
  const p1 = makeProfile({
    id: 'prof_ceo',
    name: 'Helena CEO',
    roleId: 'role_ceo',
    workstationId: 'office_ceo_desk',
  });
  const p2 = makeProfile({
    id: 'prof_dev',
    name: 'Lucas Dev',
    roleId: 'role_dev',
    workstationId: 'office_ws_01',
  });
  return {
    departments: [],
    roles: [ceoRole, devRole],
    agentProfiles: [
      {
        profile: p1,
        roleName: ceoRole.name,
        providerHealthy: true,
        providerStatus: 'idle',
        effectiveAvailability: 'available',
        activeTaskCount: 0,
      },
      {
        profile: p2,
        roleName: devRole.name,
        providerHealthy: true,
        providerStatus: 'idle',
        effectiveAvailability: 'available',
        activeTaskCount: 0,
      },
    ],
    workflows: [],
    projects: [],
    handoffs: [],
    reviews: [],
    deliverables: [],
    schedules: [],
    scheduleExecutions: [],
    metrics: {
      availableProfiles: 2,
      busyProfiles: 0,
      unavailableProfiles: 0,
      pendingTasks: 0,
      runningTasks: 0,
      blockedTasks: 0,
      pendingReviews: 0,
      interruptedWorkflows: 0,
      escalatedOrFailed: 0,
    },
  };
}

function installMockWindow() {
  const mockAiMansion = {
    updates: {
      status: vi.fn(async () => null),
      onStatus: vi.fn(() => () => undefined),
    },
    backups: {
      list: vi.fn(async () => []),
      pendingRestore: vi.fn(async () => false),
    },
    desktop: {
      diagnostics: vi.fn(async () => null),
      externalApps: vi.fn(async () => []),
    },
    prefs: {
      get: vi.fn(async () => ({
        language: 'pt-BR',
        worldSimulation: { ...DEFAULT_WORLD_SIMULATION },
      })),
      update: vi.fn(async (patch: Record<string, unknown>) => patch),
    },
    providers: {
      list: vi.fn(async () => []),
      listModels: vi.fn(async () => []),
    },
    farm: {
      listChannels: vi.fn(async () => [
        { id: 'ch_a', name: 'Canal Alpha', status: 'active' },
        { id: 'ch_b', name: 'Canal Beta', status: 'active' },
      ]),
    },
    org: {
      getOfficePresence: vi.fn(async () => ({
        serverTime: 1000,
        officeRoster: [],
        activeProjects: [],
        officeCapacities: [
          {
            buildingId: 'office_hq',
            buildingName: 'Sede Corporativa (Office HQ)',
            floor: 0,
            floorLabel: '1º Andar (Térreo HQ)',
            channelIds: ['ch_a'],
            totalWorkstations: 26,
            occupiedWorkstations: 2,
            freeWorkstations: 24,
            overCapacity: false,
            excessCount: 0,
            recommendation: null,
            workstationIds: ['office_ceo_desk', 'office_ws_01'],
          },
        ],
        worldSimulation: { ...DEFAULT_WORLD_SIMULATION },
        officeSpace: { ...DEFAULT_OFFICE_SPACE },
      })),
      getOfficeCapacities: vi.fn(async () => []),
      updateOfficeSpace: vi.fn(async (cfg: unknown) => cfg),
      assignWorkstation: vi.fn(async (id: string, wsId: string | null) =>
        makeProfile({ id, workstationId: wsId ?? undefined })
      ),
      autoAssignWorkstations: vi.fn(async () => []),
    },
  };
  (globalThis as Record<string, unknown>).window = { aiMansion: mockAiMansion };
  return mockAiMansion;
}

describe('Office Space, NPC Simulation & Workstation UI', () => {
  beforeEach(() => {
    installMockWindow();
  });

  it('validates WorldSimulationPreferences defaults and custom NPC limits', () => {
    expect(DEFAULT_WORLD_SIMULATION).toEqual({
      npcLimitMode: 'unlimited',
      maxVisibleNpcs: 24,
      showIdleRoster: true,
    });
    expect(normalizeWorldSimulation(undefined)).toEqual(DEFAULT_WORLD_SIMULATION);
    expect(normalizeWorldSimulation({ npcLimitMode: 'custom', maxVisibleNpcs: 12, showIdleRoster: false })).toEqual({
      npcLimitMode: 'custom',
      maxVisibleNpcs: 12,
      showIdleRoster: false,
    });

    expect(validateMaxVisibleNpcs('0').valid).toBe(false);
    expect(validateMaxVisibleNpcs('-4').valid).toBe(false);
    expect(validateMaxVisibleNpcs('abc').valid).toBe(false);
    expect(validateMaxVisibleNpcs('1')).toEqual({ valid: true, value: 1 });
    expect(validateMaxVisibleNpcs('36')).toEqual({ valid: true, value: 36 });
  });

  it('includes all 19 canonical zone types and builds room/workstation catalogs accurately', () => {
    const zoneIds = CANONICAL_ZONE_TYPES.map(z => z.id);
    expect(zoneIds).toEqual([
      'ceo_office',
      'manager_office',
      'open_office',
      'focus_booth',
      'qa_review',
      'meeting_room',
      'reception',
      'server_room',
      'coffee_lounge',
      'pool_resort',
      'gym',
      'spa',
      'cinema',
      'library',
      'living_lounge',
      'garden_patio',
      'dining_gourmet',
      'bedroom',
      'corridor',
    ]);

    const snapshot = makeOrgSnapshot();
    const options = buildWorkstationOptions({
      capacities: [
        {
          buildingId: 'office_hq',
          buildingName: 'Sede Corporativa (Office HQ)',
          floor: 1,
          floorLabel: '2º Andar (HQ)',
          channelIds: ['ch_b'],
          totalWorkstations: 1,
          occupiedWorkstations: 0,
          freeWorkstations: 1,
          overCapacity: false,
          excessCount: 0,
          recommendation: null,
          workstationIds: ['office_2f_ws_01'],
        },
      ],
      profiles: snapshot.agentProfiles,
      editingProfileId: 'prof_dev',
    });

    const ceoDesk = options.find(o => o.id === 'office_ceo_desk');
    expect(ceoDesk?.isOccupiedByOther).toBe(true);
    expect(ceoDesk?.optionText).toContain('Helena CEO');
    expect(ceoDesk?.optionText).toContain('CEO / Chefe');

    const ownDesk = options.find(o => o.id === 'office_ws_01');
    expect(ownDesk?.isOccupiedByOther).toBe(false);
    expect(ownDesk?.optionText).toContain('sua estação atual');

    const floor2Desk = options.find(o => o.id === 'office_2f_ws_01');
    expect(floor2Desk?.floor).toBe(1);
    expect(floor2Desk?.floorLabel).toBe('2º Andar (HQ)');

    expect(isCeoOrSupervisorRole(snapshot.roles[0])).toBe(true);
    expect(isCeoOrSupervisorRole(snapshot.roles[1])).toBe(false);
  });

  it('supports multi-channel floor sharing and room overrides accepted by shared schema', () => {
    let config = toggleFloorChannelAssignment(DEFAULT_OFFICE_SPACE, 'office_hq', 1, 'ch_a', '2º Andar');
    config = toggleFloorChannelAssignment(config, 'office_hq', 1, 'ch_b', '2º Andar');
    expect(config.floorAssignments).toEqual([
      { buildingId: 'office_hq', floor: 1, channelIds: ['ch_a', 'ch_b'], label: '2º Andar' },
    ]);

    config = upsertRoomOverride(config, {
      roomId: 'office_focus_1',
      buildingId: 'office_hq',
      floor: 0,
      zoneType: 'qa_review',
      ownerChannelId: 'ch_b',
    });
    expect(officeSpaceConfigInputSchema.safeParse(config).success).toBe(true);

    const catalog = buildRoomCatalog({
      serverTime: 1,
      officeRoster: [],
      activeProjects: [],
      officeCapacities: [],
      worldSimulation: DEFAULT_WORLD_SIMULATION,
      officeSpace: config,
    });
    const focus1 = catalog.find(r => r.roomId === 'office_focus_1');
    expect(focus1?.zoneType).toBe('qa_review');
    expect(focus1?.ownerChannelId).toBe('ch_b');
    expect(focus1?.hasOverride).toBe(true);

    const cleared = removeRoomOverride(config, 'office_focus_1');
    expect(cleared.roomOverrides).toHaveLength(0);
  });

  it('renders SystemPage NPC simulation controls and OrganizationPage/AgentProfilesTab bindings', () => {
    const noop = () => undefined;
    const snapshot = makeOrgSnapshot();

    const sysHtml = renderToStaticMarkup(<SystemPage onNotification={noop} />);
    expect(sysHtml).toContain('Simulação do Mundo 3D (NPCs)');
    expect(sysHtml).toContain('Ilimitado (todos os agentes)');
    expect(sysHtml).toContain('Limite personalizado');
    expect(sysHtml).toContain('Exibir agentes ociosos circulando na Mansão/Escritório');

    const orgHtml = renderToStaticMarkup(<OrganizationPage onNotification={noop} />);
    expect(orgHtml).toContain('Escritórios &amp; Andares');

    const officeTabHtml = renderToStaticMarkup(
      <OfficeSpaceTab snapshot={snapshot} onRefresh={async () => undefined} onNotification={noop} />
    );
    expect(officeTabHtml).toContain('Auto-atribuir cadeiras por cargo');
    expect(officeTabHtml).toContain('Capacidade por Edifício &amp; Andar');
    expect(officeTabHtml).toContain('Salas &amp; Zonas do Escritório');
    expect(officeTabHtml).toContain('Equipes de Projetos Ativos');
    expect(officeTabHtml).toContain('Atividade Atual no Escritório');

    const profilesHtml = renderToStaticMarkup(
      <AgentProfilesTab
        snapshot={snapshot}
        adapters={[]}
        characters={[]}
        onRefresh={async () => undefined}
        onNotification={noop}
      />
    );
    expect(profilesHtml).toContain('Cadeira / Estação de Trabalho');
    expect(profilesHtml).toContain('Atribuição automática por cargo');
    expect(profilesHtml).toContain('CEO / Supervisor');
    expect(profilesHtml).toContain('Mesa Executiva (CEO)');
  });

  it('preserves Mansion Noir styling without legacy purple/Tailwind blue hexes', () => {
    const rendererDir = path.resolve(__dirname, '..');
    const files = [
      'components/central/SystemPage.tsx',
      'components/central/OrganizationPage.tsx',
      'components/org/OfficeSpaceTab.tsx',
      'components/org/AgentProfilesTab.tsx',
      'components/org/office-space-model.ts',
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.join(rendererDir, rel), 'utf8');
      expect(content).not.toMatch(/#7c5cff/i);
      expect(content).not.toMatch(/#2563eb/i);
      expect(content).not.toContain('variant="indigo"');
    }
  });
});
