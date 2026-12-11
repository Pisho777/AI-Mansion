import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getLocaleMessages } from '../i18n/messages';
import { useMansionStore } from '../store/useMansionStore';

function setupMockAiMansion() {
  const dispatched: Array<{ type: string; detail: unknown }> = [];
  const winStub = {
    dispatchEvent: (ev: { type: string; detail?: unknown }) => {
      dispatched.push({ type: ev.type, detail: ev.detail });
      return true;
    },
    aiMansion: {
      agents: {
        list: vi.fn(async () => [
          {
            id: 'hermes',
            name: 'Hermes',
            status: 'idle',
            healthy: true,
            capabilities: {
              streaming: true,
              tools: true,
              approvals: true,
              fileOperations: true,
              webSearch: true,
              subagents: true,
              reasoning: true,
              sessionPersistence: true,
              cancellation: true,
            },
          },
        ]),
        reconnect: vi.fn(async () => ({ success: true, healthy: true })),
        resolveApproval: vi.fn(async () => true),
      },
      characters: {
        list: vi.fn(async () => []),
        create: vi.fn(async () => ({})),
        update: vi.fn(async () => ({})),
        delete: vi.fn(async () => true),
      },
      tasks: {
        list: vi.fn(async () => []),
        create: vi.fn(async () => ({})),
        update: vi.fn(async () => ({})),
        cancel: vi.fn(async () => true),
        submitGoal: vi.fn(async () => ({
          rootGroupId: 'g1',
          plannerSource: 'hermes',
          summary: 'ok',
          tasks: [],
        })),
        run: vi.fn(async () => ({})),
        reassign: vi.fn(async () => ({})),
        review: vi.fn(async () => ({})),
        status: vi.fn(async () => null),
        listExecutions: vi.fn(async () => []),
        listMessages: vi.fn(async () => []),
        listValidations: vi.fn(async () => []),
      },
      org: {
        getMonitoring: vi.fn(async () => null),
      },
      logs: { list: vi.fn(async () => []) },
      sessions: { create: vi.fn(async () => 'sess-1') },
      personalities: {
        list: vi.fn(async () => []),
        listTemplates: vi.fn(async () => []),
        save: vi.fn(async (input: Record<string, unknown>) => ({
          id: 'pers-1',
          updatedAt: 1,
          behavioralTraits: [],
          communicationPreferences: [],
          formOfAddress: 'Master',
          tone: 'cortês',
          formality: 'noble',
          humor: 'sutil',
          narrativeStyle: 'elegante',
          conversationInstructions: '',
          responseStyle: 'direto',
          ...input,
        })),
        saveTemplate: vi.fn(async (input: Record<string, unknown>) => ({
          id: 'tpl-1',
          createdAt: 1,
          updatedAt: 1,
          description: '',
          formOfAddress: 'Master',
          tone: 'cortês',
          formality: 'noble',
          humor: 'sutil',
          behavioralTraits: [],
          communicationPreferences: [],
          narrativeStyle: '',
          conversationInstructions: '',
          responseStyle: '',
          ...input,
        })),
        deleteTemplate: vi.fn(async () => true),
      },
      providers: {
        list: vi.fn(async () => [
          {
            id: 'prov_antigravity_default',
            adapterId: 'antigravity',
            providerKind: 'antigravity',
            name: 'Google Antigravity CLI',
            enabled: true,
            defaultModel: 'gemini-4-neon-high',
            settings: {},
            hasSecret: false,
            secretMask: null,
            status: 'idle',
            healthy: true,
            version: '1.5.27',
            authStatus: 'authenticated',
            capabilities: {
              streaming: true,
              tools: true,
              approvals: true,
              fileOperations: true,
              webSearch: true,
              subagents: true,
              reasoning: true,
              sessionPersistence: true,
              cancellation: true,
              modelSelection: true,
              usageReporting: 'provider',
              supportsApiKey: false,
              supportsEndpointUrl: false,
            },
            createdAt: 1,
            updatedAt: 1,
          },
          {
            id: 'prov_claude_default',
            adapterId: 'claude',
            providerKind: 'claude',
            name: 'Claude Code CLI',
            enabled: true,
            defaultModel: 'claude-sonnet-4-6',
            settings: {},
            hasSecret: false,
            secretMask: null,
            status: 'error',
            healthy: false,
            version: '2.1.340 (Claude Code)',
            authStatus: 'unauthenticated',
            lastError: 'Claude Code CLI não autenticado',
            capabilities: {
              streaming: true,
              tools: true,
              approvals: true,
              fileOperations: true,
              webSearch: true,
              subagents: true,
              reasoning: true,
              sessionPersistence: true,
              cancellation: true,
              modelSelection: true,
              usageReporting: 'provider',
              supportsApiKey: true,
              supportsEndpointUrl: false,
            },
            createdAt: 1,
            updatedAt: 1,
          },
        ]),
        save: vi.fn(async (input: Record<string, unknown>) => ({
          id: 'prov-1',
          adapterId: 'hermes',
          providerKind: 'hermes',
          enabled: true,
          defaultModel: '',
          settings: {},
          hasSecret: Boolean(input.apiKey),
          secretMask: input.apiKey ? '••••9999' : null,
          status: 'idle',
          healthy: true,
          capabilities: {
            streaming: true,
            tools: true,
            approvals: true,
            fileOperations: true,
            webSearch: true,
            subagents: true,
            reasoning: true,
            sessionPersistence: true,
            cancellation: true,
            modelSelection: true,
            usageReporting: 'provider',
            supportsApiKey: true,
            supportsEndpointUrl: true,
          },
          createdAt: 1,
          updatedAt: 1,
          ...input,
        })),
        delete: vi.fn(async () => true),
        test: vi.fn(async () => ({
          providerId: 'prov-1',
          adapterId: 'hermes',
          ok: true,
          status: 'idle',
          details: 'Connected',
          testedAt: 1,
        })),
        clearKey: vi.fn(async () => ({ hasSecret: false, secretMask: null })),
        bindAgent: vi.fn(async () => ({ ok: true })),
      },
      usage: {
        summary: vi.fn(async () => ({
          records: [],
          byAgent: [],
          byModel: [],
          byProvider: [],
          byProject: [],
          overall: {
            totalPromptTokens: 0,
            totalCompletionTokens: 0,
            totalTokens: 0,
            totalRequests: 0,
            confirmedCostUsd: 0,
            estimatedCostUsd: 0,
            localTokens: 0,
            unavailableCount: 0,
          },
          limits: [],
          pricing: [],
          evaluations: [],
        })),
        saveLimit: vi.fn(async (input: Record<string, unknown>) => ({ id: 'lim-1', ...input })),
        deleteLimit: vi.fn(async () => true),
        grantOverride: vi.fn(async () => null),
        savePricing: vi.fn(async () => ({})),
      },
      store: {
        snapshot: vi.fn(async () => ({
          wallet: { balanceCredits: 400, lifetimeEarned: 500, lifetimeSpent: 100, updatedAt: 1 },
          items: [],
          transactions: [],
        })),
        purchase: vi.fn(async () => ({})),
        syncInstalled: vi.fn(async () => ({
          wallet: { balanceCredits: 400, lifetimeEarned: 500, lifetimeSpent: 100, updatedAt: 1 },
          items: [],
          transactions: [],
        })),
      },
      prefs: {
        get: vi.fn(async () => ({
          language: 'pt-BR',
          audio: {
            enabled: true,
            masterVolume: 0.85,
            musicVolume: 0.65,
            sfxVolume: 0.8,
            ambientVolume: 0.55,
            vnSoundEnabled: true,
          },
          graphics: {
            renderStyle: 'native',
            pixelScale: 0.5,
            displayMode: 'windowed',
            resolutionPreset: 'native',
            qualityPreset: 'high',
            msaaOverride: 'auto',
            vsync: true,
            renderScale: 1,
            shadowQuality: 'high',
          },
          controls: {
            move_up: {
              action: 'move_up',
              category: 'movement',
              labelKey: 'controls.move_up',
              keyLabel: 'W',
              physicalCode: 'KeyW',
            },
          },
          ui: {},
          updatedAt: 1,
        })),
        update: vi.fn(async (patch: Record<string, unknown>) => ({
          language: 'en-US',
          audio: {
            enabled: true,
            masterVolume: 0.85,
            musicVolume: 0.65,
            sfxVolume: 0.8,
            ambientVolume: 0.55,
            vnSoundEnabled: true,
          },
          graphics: {
            renderStyle: 'native',
            pixelScale: 0.5,
            displayMode: 'windowed',
            resolutionPreset: 'native',
            qualityPreset: 'high',
            msaaOverride: 'auto',
            vsync: true,
            renderScale: 1,
            shadowQuality: 'high',
          },
          controls: {},
          ui: {},
          updatedAt: 2,
          ...patch,
        })),
        resetControls: vi.fn(async () => ({
          language: 'pt-BR',
          controls: {
            move_up: {
              action: 'move_up',
              category: 'movement',
              labelKey: 'controls.move_up',
              keyLabel: 'W',
              physicalCode: 'KeyW',
            },
          },
          updatedAt: 3,
        })),
      },
      ui: {
        closeCentral: vi.fn(async () => ({ open: false, companionHostAvailable: true })),
      },
      system: {
        shutdownStatus: vi.fn(async () => ({
          safeToQuit: false,
          activeTurnsCount: 1,
          runningTasksCount: 0,
          activeWorkflowRunsCount: 0,
          pendingApprovalsCount: 0,
          items: [{ kind: 'active_turn', id: 's1', label: 'Hermes streaming' }],
        })),
      },
      utils: {
        generateUUID: () => 'uuid-test',
      },
    },
  };
  (globalThis as Record<string, unknown>).window = winStub;
  if (typeof globalThis.CustomEvent === 'undefined') {
    (globalThis as Record<string, unknown>).CustomEvent = class<T> {
      type: string;
      detail: T | undefined;
      constructor(type: string, init?: { detail?: T }) {
        this.type = type;
        this.detail = init?.detail;
      }
    };
  }
  return { winStub, dispatched };
}

describe('Master Command Center, Pause & Store Zustand Integration', () => {
  beforeEach(() => {
    useMansionStore.setState({
      centralOpen: false,
      companionMode: false,
      centralTab: 'overview',
      centralAgentId: null,
      agentDetailSubtab: 'conversation',
      aiSettingsSubtab: 'providers',
      centralBackStack: [],
      pauseOpen: false,
      pauseSection: 'menu',
      pauseSettingsTab: 'controls',
      preferences: null,
      shutdownStatus: null,
      storeSnapshot: null,
      providers: [],
      personalities: [],
      personalityTemplates: [],
    });
  });

  it('tracks navigation history across Central tabs, Agent 8 subtabs, and Back navigation', () => {
    setupMockAiMansion();
    const store = useMansionStore.getState();
    store.openCentral('overview');
    store.selectCentralAgent('hermes', 'personality');
    store.setCentralTab('store');

    let current = useMansionStore.getState();
    expect(current.centralOpen).toBe(true);
    expect(current.centralTab).toBe('store');
    expect(current.centralBackStack.length).toBeGreaterThanOrEqual(2);

    store.navigateCentralBack();
    current = useMansionStore.getState();
    expect(current.centralTab).toBe('agents');
    expect(current.centralAgentId).toBe('hermes');
    expect(current.agentDetailSubtab).toBe('personality');
  });

  it('supports pt-BR and en-US dictionaries without translating AI content & dispatches world:applyPreferences', async () => {
    const { dispatched } = setupMockAiMansion();
    const pt = getLocaleMessages('pt-BR');
    const en = getLocaleMessages('en-US');

    expect(pt.pause.title).toBe('Menu de Pausa');
    expect(en.pause.title).toBe('Pause Menu');
    expect(pt.central.agents.subtabs.personality).toBe('Personalidade');
    expect(pt.central.agents.subtabs.role).toBe('Cargo');

    await useMansionStore.getState().updatePreferences({ language: 'en-US' });
    expect(useMansionStore.getState().preferences?.language).toBe('en-US');
    expect(dispatched.some(d => d.type === 'world:applyPreferences')).toBe(true);
  });

  it('keeps companion central window open cleanly even when closeCentral IPC is invoked', async () => {
    const { winStub } = setupMockAiMansion();
    useMansionStore.getState().setCompanionMode(true);
    expect(useMansionStore.getState().centralOpen).toBe(true);

    await useMansionStore.getState().closeCentral();
    expect(winStub.aiMansion.ui.closeCentral).toHaveBeenCalledTimes(1);
    expect(useMansionStore.getState().centralOpen).toBe(true);
  });

  it('queries active shutdownStatus and dispatches purchases through Store IPC', async () => {
    const { winStub } = setupMockAiMansion();
    const st = await useMansionStore.getState().refreshShutdownStatus();
    expect(st.safeToQuit).toBe(false);
    expect(st.activeTurnsCount).toBe(1);

    await useMansionStore.getState().purchaseStoreItem('desk_01', 1);
    expect(winStub.aiMansion.store.purchase).toHaveBeenCalledWith('desk_01', 1);
    expect(winStub.aiMansion.store.snapshot).toHaveBeenCalled();
  });

  it('exposes multi-provider diagnostics distinguishing Antigravity connected vs Claude Code unauthenticated', async () => {
    setupMockAiMansion();
    await useMansionStore.getState().refreshProviders();
    const providers = useMansionStore.getState().providers;
    const agy = providers.find(p => p.providerKind === 'antigravity');
    const claude = providers.find(p => p.providerKind === 'claude');

    expect(agy?.healthy).toBe(true);
    expect(agy?.authStatus).toBe('authenticated');
    expect(agy?.version).toBe('1.5.27');

    expect(claude?.healthy).toBe(false);
    expect(claude?.status).toBe('error');
    expect(claude?.authStatus).toBe('unauthenticated');
    expect(claude?.capabilities.supportsApiKey).toBe(true);
  });
});
