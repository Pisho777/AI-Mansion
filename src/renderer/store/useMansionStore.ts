/**
 * Mansion Store — AI MANSION
 * Centralized Zustand state synchronized with Electron IPC, SQLite,
 * Central Command Center, Pause/Preferences, Store Inventory, and real-time agent events.
 */

import { create } from 'zustand';
import type {
  AdapterPublicInfo,
  AgentPersonalityInput,
  AgentPersonalityProfile,
  AgentProviderBindingInput,
  AgentStatus,
  AppPreferences,
  ApprovalDecision,
  ApprovalRequest,
  Character,
  OrchestrationEvent,
  OrchestrationExecution,
  OrchestrationMessage,
  OrchestrationStatusSnapshot,
  OrganizationMonitoringSnapshot,
  PersonalityTemplate,
  PersonalityTemplateInput,
  ProviderAuthActionResult,
  ProviderCatalogEntry,
  ProviderConfigInput,
  ProviderConfigRecord,
  ProviderDependentsInfo,
  ProviderModelDescriptor,
  ProviderQuotaSnapshot,
  ProviderTestResult,
  ShutdownStatus,
  StoreSnapshot,
  Task,
  TypedAgentEvent,
  UsageFilterParams,
  UsageLimitConfig,
  UsageMonitoringSummary,
  ValidationRunResult,
} from '@shared/types';

export type ActiveDrawerPanel = 'none' | 'agents' | 'organization' | 'tasks' | 'logs' | 'settings';

export type CentralTabId =
  | 'overview'
  | 'agents'
  | 'conversations'
  | 'team'
  | 'organization'
  | 'blueprint'
  | 'tasks'
  | 'store'
  | 'dependencies'
  | 'ai_settings'
  | 'permissions'
  | 'system';

export type AgentDetailSubtabId =
  | 'conversation'
  | 'activity'
  | 'profile'
  | 'personality'
  | 'role'
  | 'model'
  | 'usage'
  | 'tasks'
  | 'history';

export type AISettingsSubtabId =
  'overview' | 'providers' | 'quotas' | 'credentials' | 'models' | 'usage' | 'bindings' | 'prompts';

export type PauseSectionId = 'menu' | 'settings' | 'controls_help';
export type PauseSettingsTabId = 'controls' | 'language' | 'graphics' | 'audio';

export interface CentralBackStep {
  tab: CentralTabId;
  agentId?: string | null;
  agentSubtab?: AgentDetailSubtabId;
  aiSubtab?: AISettingsSubtabId;
}

export interface AuditLogItem {
  id: string;
  traceId?: string;
  component: string;
  action: string;
  agentId?: string;
  payload?: unknown;
  timestamp: number;
}

export interface AgentEventMeta {
  reliability: 'confirmed' | 'inferred' | 'unknown';
  lastEventType: string;
  lastEventAt: number;
  connected: boolean;
}

function normalizeCentralTab(raw?: string | null): CentralTabId {
  switch (raw) {
    case 'agents':
    case 'conversations':
    case 'team':
    case 'organization':
    case 'blueprint':
    case 'tasks':
    case 'store':
    case 'dependencies':
    case 'ai_settings':
    case 'permissions':
    case 'system':
      return raw;
    case 'settings':
      return 'ai_settings';
    default:
      return 'overview';
  }
}

interface MansionStoreState {
  agents: AdapterPublicInfo[];
  agentStatuses: Record<string, AgentStatus>;
  agentEventMeta: Record<string, AgentEventMeta>;
  characters: Character[];
  tasks: Task[];
  orchestrationStatus: OrchestrationStatusSnapshot | null;
  orchestrationExecutions: OrchestrationExecution[];
  orchestrationMessages: OrchestrationMessage[];
  orchestrationValidations: ValidationRunResult[];
  organization: OrganizationMonitoringSnapshot | null;
  activeCharacterSessions: Record<string, { sessionId: string; agentId: string; modelId?: string }>;
  pendingApprovals: ApprovalRequest[];
  logs: AuditLogItem[];
  activePanel: ActiveDrawerPanel;
  vnOpen: boolean;
  vnCharacterId: string | null;
  vnSessionId: string | null;
  recentEvents: TypedAgentEvent[];

  // Ambiente B (Pause) & Ambiente C (Central do Master)
  companionMode: boolean;
  centralOpen: boolean;
  centralTab: CentralTabId;
  /** Conversation the chat page should show when it opens */
  requestedConversation: { sessionId: string; characterId: string } | null;
  centralAgentId: string | null;
  agentDetailSubtab: AgentDetailSubtabId;
  aiSettingsSubtab: AISettingsSubtabId;
  centralBackStack: CentralBackStep[];
  pauseOpen: boolean;
  pauseSection: PauseSectionId;
  pauseSettingsTab: PauseSettingsTabId;

  // Extended persisted state slices
  personalities: AgentPersonalityProfile[];
  personalityTemplates: PersonalityTemplate[];
  providerCatalog: ProviderCatalogEntry[];
  providers: ProviderConfigRecord[];
  providerModels: ProviderModelDescriptor[];
  usageSummary: UsageMonitoringSummary | null;
  storeSnapshot: StoreSnapshot | null;
  preferences: AppPreferences | null;
  shutdownStatus: ShutdownStatus | null;

  setCompanionMode: (enabled: boolean) => void;
  setActivePanel: (panel: ActiveDrawerPanel) => void;
  openCentral: (
    tab?: CentralTabId,
    agentId?: string | null,
    subtab?: AgentDetailSubtabId,
    aiSubtab?: AISettingsSubtabId
  ) => void;
  closeCentral: () => Promise<void>;
  toggleCentral: () => void;
  navigateCentralBack: () => void;
  setCentralTab: (tab: CentralTabId, pushHistory?: boolean) => void;
  openConversation: (sessionId: string, characterId: string) => void;
  clearRequestedConversation: () => void;
  selectCentralAgent: (agentId: string | null, subtab?: AgentDetailSubtabId) => void;
  setAgentDetailSubtab: (subtab: AgentDetailSubtabId) => void;
  setAiSettingsSubtab: (subtab: AISettingsSubtabId) => void;
  setPauseOpen: (open: boolean, section?: PauseSectionId, settingsTab?: PauseSettingsTabId) => void;
  applyCentralWindowState: (raw: {
    open: boolean;
    initialTab?: string;
    initialAgentId?: string;
  }) => void;

  openVN: (
    characterId: string,
    existingSessionId?: string,
    forceNewSession?: boolean
  ) => Promise<void>;
  closeVN: () => void;

  refreshAll: () => Promise<void>;
  refreshAgents: () => Promise<void>;
  refreshCharacters: () => Promise<void>;
  refreshTasks: () => Promise<void>;
  refreshLogs: () => Promise<void>;

  createTask: (input: {
    title: string;
    description: string;
    priority: 'low' | 'normal' | 'high' | 'critical';
    assignee?: string;
    dependencies?: string[];
    acceptanceCriteria?: string[];
  }) => Promise<void>;
  submitOrchestrationGoal: (input: {
    title: string;
    description: string;
    priority: 'low' | 'normal' | 'high' | 'critical';
  }) => Promise<{ summary: string; plannerSource: string; tasksCount: number }>;
  runTask: (taskId: string) => Promise<void>;
  reassignTask: (taskId: string, agentId: string) => Promise<void>;
  reviewTask: (
    taskId: string,
    decision: 'approve' | 'reject' | 'request_revision',
    notes?: string
  ) => Promise<void>;
  cancelTask: (id: string) => Promise<void>;
  completeTask: (id: string) => Promise<void>;
  refreshOrchestration: (taskId?: string) => Promise<void>;
  refreshOrganization: () => Promise<void>;
  handleOrchestrationEvent: (event: OrchestrationEvent) => void;

  createCharacter: (input: Partial<Character>) => Promise<void>;
  updateCharacter: (id: string, patch: Partial<Character>) => Promise<void>;
  deleteCharacter: (id: string) => Promise<boolean>;
  reconnectAgent: (id: string) => Promise<{ success: boolean; healthy?: boolean; error?: string }>;

  resolveApproval: (approvalId: string, decision: ApprovalDecision) => Promise<void>;
  handleAgentEvent: (event: TypedAgentEvent) => void;
  addApprovalRequest: (request: ApprovalRequest) => void;
  removeApprovalRequest: (approvalId: string) => void;

  // Extended Central actions
  refreshPersonalities: () => Promise<void>;
  savePersonality: (input: AgentPersonalityInput) => Promise<AgentPersonalityProfile>;
  savePersonalityTemplate: (input: PersonalityTemplateInput) => Promise<PersonalityTemplate>;
  deletePersonalityTemplate: (id: string) => Promise<boolean>;

  refreshProviders: () => Promise<void>;
  refreshProviderCatalog: () => Promise<void>;
  refreshAllProviders: () => Promise<void>;
  saveProvider: (input: ProviderConfigInput) => Promise<ProviderConfigRecord>;
  getProviderDependents: (id: string) => Promise<ProviderDependentsInfo>;
  deleteProvider: (id: string, force?: boolean) => Promise<boolean>;
  testProvider: (id: string) => Promise<ProviderTestResult>;
  clearProviderKey: (id: string) => Promise<ProviderConfigRecord>;
  refreshProviderModels: (id: string) => Promise<ProviderModelDescriptor[]>;
  refreshProviderQuota: (id: string) => Promise<ProviderQuotaSnapshot>;
  launchProviderAuth: (id: string) => Promise<ProviderAuthActionResult>;
  bindAgentProvider: (input: AgentProviderBindingInput) => Promise<void>;

  refreshUsage: (filters?: UsageFilterParams) => Promise<void>;
  saveUsageLimit: (
    input: Partial<UsageLimitConfig> & {
      scopeType: UsageLimitConfig['scopeType'];
      targetId: string;
    }
  ) => Promise<UsageLimitConfig>;
  deleteUsageLimit: (id: string) => Promise<boolean>;
  grantUsageOverride: (limitId: string, durationMs?: number) => Promise<void>;
  savePricingRule: (input: {
    id?: string;
    providerId: string;
    modelPattern: string;
    inputPer1mUsd: number;
    outputPer1mUsd: number;
  }) => Promise<void>;

  refreshStore: () => Promise<void>;
  purchaseStoreItem: (itemId: string, quantity?: number) => Promise<void>;
  syncStoreInstalled: (installedCounts: Record<string, number>) => Promise<void>;

  refreshPreferences: () => Promise<void>;
  updatePreferences: (patch: unknown) => Promise<AppPreferences>;
  resetControlBindings: () => Promise<AppPreferences>;
  refreshShutdownStatus: () => Promise<ShutdownStatus>;
}

export const useMansionStore = create<MansionStoreState>((set, get) => ({
  agents: [],
  agentStatuses: {},
  agentEventMeta: {},
  characters: [],
  tasks: [],
  orchestrationStatus: null,
  orchestrationExecutions: [],
  orchestrationMessages: [],
  orchestrationValidations: [],
  organization: null,
  activeCharacterSessions: {},
  pendingApprovals: [],
  logs: [],
  activePanel: 'none',
  vnOpen: false,
  vnCharacterId: null,
  vnSessionId: null,
  recentEvents: [],

  companionMode: false,
  centralOpen: false,
  centralTab: 'overview',
  requestedConversation: null,
  centralAgentId: null,
  agentDetailSubtab: 'conversation',
  aiSettingsSubtab: 'overview',
  centralBackStack: [],
  pauseOpen: false,
  pauseSection: 'menu',
  pauseSettingsTab: 'controls',

  personalities: [],
  personalityTemplates: [],
  providerCatalog: [],
  providers: [],
  providerModels: [],
  usageSummary: null,
  storeSnapshot: null,
  preferences: null,
  shutdownStatus: null,

  setCompanionMode: enabled =>
    set(state => ({
      companionMode: enabled,
      centralOpen: enabled ? true : state.centralOpen,
    })),

  setActivePanel: panel =>
    set(state => ({ activePanel: state.activePanel === panel ? 'none' : panel })),

  openCentral: (tab, agentId, subtab, aiSubtab) =>
    set(state => {
      const nextTab = tab ?? state.centralTab;
      const pushCurrent =
        state.centralOpen &&
        (nextTab !== state.centralTab ||
          (agentId !== undefined && agentId !== state.centralAgentId) ||
          (subtab !== undefined && subtab !== state.agentDetailSubtab));
      const nextStack = pushCurrent
        ? [
            ...state.centralBackStack.slice(-11),
            {
              tab: state.centralTab,
              agentId: state.centralAgentId,
              agentSubtab: state.agentDetailSubtab,
              aiSubtab: state.aiSettingsSubtab,
            },
          ]
        : state.centralBackStack;
      return {
        pauseOpen: false,
        activePanel: 'none',
        centralOpen: true,
        centralTab: nextTab,
        centralAgentId: agentId !== undefined ? agentId : state.centralAgentId,
        agentDetailSubtab: subtab ?? state.agentDetailSubtab,
        aiSettingsSubtab: aiSubtab ?? state.aiSettingsSubtab,
        centralBackStack: nextStack,
      };
    }),

  closeCentral: async () => {
    set(state => ({
      centralOpen: state.companionMode ? state.centralOpen : false,
      activePanel: 'none',
    }));
    try {
      await window.aiMansion.ui.closeCentral();
    } catch {
      // Ignore outside Electron IPC context
    }
  },

  toggleCentral: () => {
    if (get().centralOpen) {
      void get().closeCentral();
    } else {
      get().openCentral();
    }
  },

  navigateCentralBack: () =>
    set(state => {
      const stack = [...state.centralBackStack];
      const prev = stack.pop();
      if (!prev) {
        return { centralBackStack: [] };
      }
      return {
        centralTab: prev.tab,
        centralAgentId: prev.agentId ?? null,
        agentDetailSubtab: prev.agentSubtab ?? 'conversation',
        aiSettingsSubtab: prev.aiSubtab ?? 'providers',
        centralBackStack: stack,
      };
    }),

  openConversation: (sessionId, characterId) => {
    set({ requestedConversation: { sessionId, characterId } });
    get().openCentral('conversations');
  },
  clearRequestedConversation: () => set({ requestedConversation: null }),

  setCentralTab: (tab, pushHistory = true) =>
    set(state => {
      if (state.centralTab === tab) return state;
      const nextStack =
        pushHistory && state.centralOpen
          ? [
              ...state.centralBackStack.slice(-11),
              {
                tab: state.centralTab,
                agentId: state.centralAgentId,
                agentSubtab: state.agentDetailSubtab,
                aiSubtab: state.aiSettingsSubtab,
              },
            ]
          : state.centralBackStack;
      return {
        centralTab: tab,
        centralBackStack: nextStack,
      };
    }),

  selectCentralAgent: (agentId, subtab) =>
    set(state => {
      const changed = agentId !== state.centralAgentId || state.centralTab !== 'agents';
      const nextStack =
        changed && state.centralOpen
          ? [
              ...state.centralBackStack.slice(-11),
              {
                tab: state.centralTab,
                agentId: state.centralAgentId,
                agentSubtab: state.agentDetailSubtab,
                aiSubtab: state.aiSettingsSubtab,
              },
            ]
          : state.centralBackStack;
      return {
        centralTab: 'agents',
        centralAgentId: agentId,
        agentDetailSubtab: subtab ?? state.agentDetailSubtab,
        centralBackStack: nextStack,
      };
    }),

  setAgentDetailSubtab: subtab => set({ agentDetailSubtab: subtab }),
  setAiSettingsSubtab: subtab => set({ aiSettingsSubtab: subtab }),

  setPauseOpen: (open, section, settingsTab) =>
    set(state => ({
      pauseOpen: open,
      pauseSection: section ?? (open ? 'menu' : state.pauseSection),
      pauseSettingsTab: settingsTab ?? state.pauseSettingsTab,
    })),

  applyCentralWindowState: raw =>
    set(state => ({
      centralOpen: state.companionMode ? true : raw.open,
      centralTab: raw.initialTab ? normalizeCentralTab(raw.initialTab) : state.centralTab,
      centralAgentId: raw.initialAgentId ?? state.centralAgentId,
    })),

  openVN: async (characterId, existingSessionId, forceNewSession = false) => {
    const char = get().characters.find(c => c.id === characterId);
    const agentId = char?.agentId ?? characterId;
    const modelId = char?.modelId;
    const cached = get().activeCharacterSessions[characterId];

    let sessionId: string | null = existingSessionId ?? null;
    if (
      !sessionId &&
      !forceNewSession &&
      cached &&
      cached.agentId === agentId &&
      cached.modelId === modelId
    ) {
      sessionId = cached.sessionId;
    }

    if (!sessionId) {
      try {
        sessionId = await window.aiMansion.sessions.create({
          characterId,
          adapterId: agentId,
          model: modelId,
        });
      } catch {
        sessionId = window.aiMansion.utils.generateUUID();
      }
    }

    const finalSessionId = sessionId;
    set(state => ({
      vnOpen: true,
      vnCharacterId: characterId,
      vnSessionId: finalSessionId,
      activeCharacterSessions: {
        ...state.activeCharacterSessions,
        [characterId]: { sessionId: finalSessionId, agentId, modelId },
      },
    }));
  },

  closeVN: () => set({ vnOpen: false, vnCharacterId: null, vnSessionId: null }),

  refreshAll: async () => {
    await Promise.allSettled([
      get().refreshAgents(),
      get().refreshCharacters(),
      get().refreshTasks(),
      get().refreshOrchestration(),
      get().refreshOrganization(),
      get().refreshLogs(),
      get().refreshPersonalities(),
      get().refreshProviders(),
      get().refreshUsage(),
      get().refreshStore(),
      get().refreshPreferences(),
    ]);
  },

  refreshAgents: async () => {
    try {
      const agents = (await window.aiMansion.agents.list()) as AdapterPublicInfo[];
      const statuses: Record<string, AgentStatus> = { ...get().agentStatuses };
      const meta: Record<string, AgentEventMeta> = { ...get().agentEventMeta };
      for (const a of agents) {
        const nextStatus = a.healthy === false && a.status === 'idle' ? 'disconnected' : a.status;
        statuses[a.id] = nextStatus;
        meta[a.id] = {
          reliability: meta[a.id]?.reliability ?? 'confirmed',
          lastEventType: meta[a.id]?.lastEventType ?? 'health_sync',
          lastEventAt: Date.now(),
          connected: a.healthy,
        };
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('agent:statusUpdate', {
              detail: {
                agentId: a.id,
                status: nextStatus,
                reliability: meta[a.id]?.reliability ?? 'confirmed',
                eventType: 'health_sync',
              },
            })
          );
        }
      }
      set({ agents, agentStatuses: statuses, agentEventMeta: meta });
    } catch {
      // Ignore if IPC not ready
    }
  },

  refreshCharacters: async () => {
    try {
      const characters = (await window.aiMansion.characters.list()) as Character[];
      set({ characters });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('world:syncCharacters', { detail: characters }));
      }
    } catch {
      // Ignore
    }
  },

  refreshTasks: async () => {
    try {
      const tasks = (await window.aiMansion.tasks.list()) as Task[];
      set({ tasks });
    } catch {
      // Ignore
    }
  },

  refreshLogs: async () => {
    try {
      const logs = (await window.aiMansion.logs.list(80)) as AuditLogItem[];
      set({ logs });
    } catch {
      // Ignore
    }
  },

  createTask: async input => {
    await window.aiMansion.tasks.create(input);
    await get().refreshTasks();
    await get().refreshOrchestration();
  },

  submitOrchestrationGoal: async input => {
    const res = await window.aiMansion.tasks.submitGoal({
      ...input,
      autoExecute: true,
    });
    await get().refreshTasks();
    await get().refreshOrchestration();
    return {
      summary: res.summary,
      plannerSource: res.plannerSource,
      tasksCount: res.tasks.length,
    };
  },

  runTask: async taskId => {
    await window.aiMansion.tasks.run(taskId);
    await get().refreshTasks();
    await get().refreshOrchestration();
  },

  reassignTask: async (taskId, agentId) => {
    await window.aiMansion.tasks.reassign(taskId, agentId);
    await get().refreshTasks();
    await get().refreshOrchestration();
  },

  reviewTask: async (taskId, decision, notes) => {
    await window.aiMansion.tasks.review(taskId, decision, notes);
    await get().refreshTasks();
    await get().refreshOrchestration();
  },

  cancelTask: async id => {
    await window.aiMansion.tasks.cancel(id);
    await get().refreshTasks();
    await get().refreshOrchestration();
  },

  completeTask: async id => {
    await window.aiMansion.tasks.update(id, { status: 'completed', completedAt: Date.now() });
    await get().refreshTasks();
    await get().refreshOrchestration();
  },

  refreshOrchestration: async taskId => {
    try {
      const [status, executions, messages, validations] = await Promise.all([
        window.aiMansion.tasks.status() as Promise<OrchestrationStatusSnapshot>,
        window.aiMansion.tasks.listExecutions(taskId) as Promise<OrchestrationExecution[]>,
        window.aiMansion.tasks.listMessages(taskId) as Promise<OrchestrationMessage[]>,
        window.aiMansion.tasks.listValidations(taskId) as Promise<ValidationRunResult[]>,
      ]);
      set({
        orchestrationStatus: status,
        orchestrationExecutions: executions,
        orchestrationMessages: messages,
        orchestrationValidations: validations,
      });
    } catch {
      // Ignore if IPC unavailable
    }
  },

  refreshOrganization: async () => {
    try {
      const snapshot = await window.aiMansion.org.getMonitoring();
      set({ organization: snapshot });
    } catch {
      // Ignore if IPC unavailable
    }
  },

  handleOrchestrationEvent: _event => {
    void get().refreshTasks();
    void get().refreshOrchestration();
    void get().refreshOrganization();
    void get().refreshUsage();
  },

  createCharacter: async input => {
    await window.aiMansion.characters.create(input);
    await get().refreshCharacters();
  },

  updateCharacter: async (id, patch) => {
    await window.aiMansion.characters.update(id, patch);
    if ('agentId' in patch || 'modelId' in patch) {
      set(state => {
        const nextSessions = { ...state.activeCharacterSessions };
        delete nextSessions[id];
        return { activeCharacterSessions: nextSessions };
      });
    }
    await get().refreshCharacters();
  },

  deleteCharacter: async id => {
    const ok = await window.aiMansion.characters.delete(id);
    if (ok) {
      set(state => {
        const nextSessions = { ...state.activeCharacterSessions };
        delete nextSessions[id];
        return { activeCharacterSessions: nextSessions };
      });
      await get().refreshCharacters();
    }
    return ok;
  },

  reconnectAgent: async id => {
    const res = await window.aiMansion.agents.reconnect(id);
    await get().refreshAgents();
    if (res.success && res.healthy) {
      set(state => ({
        agentStatuses: { ...state.agentStatuses, [id]: 'idle' },
      }));
    }
    return res;
  },

  resolveApproval: async (approvalId, decision) => {
    await window.aiMansion.agents.resolveApproval(approvalId, decision);
    get().removeApprovalRequest(approvalId);
  },

  handleAgentEvent: event => {
    set(state => {
      const nextStatuses = { ...state.agentStatuses };
      const nextMeta = { ...state.agentEventMeta };
      const prevStatus = nextStatuses[event.source] ?? 'offline';
      const reliability = event.reliability ?? 'confirmed';

      let nextStatus: AgentStatus = prevStatus;
      let connected = nextMeta[event.source]?.connected ?? prevStatus !== 'disconnected';

      switch (event.type) {
        case 'status_change':
          nextStatus = event.payload.status;
          connected = nextStatus !== 'disconnected' && nextStatus !== 'offline';
          break;
        case 'agent:connected':
          connected = true;
          nextStatus =
            prevStatus === 'disconnected' || prevStatus === 'offline' ? 'idle' : prevStatus;
          break;
        case 'agent:disconnected':
          connected = false;
          nextStatus = 'disconnected';
          break;
        case 'session:started':
          connected = true;
          nextStatus =
            prevStatus === 'offline' || prevStatus === 'disconnected' ? 'initializing' : prevStatus;
          break;
        case 'session:completed':
          if (prevStatus !== 'disconnected' && prevStatus !== 'error') {
            nextStatus = 'idle';
          }
          break;
        case 'execution:started':
        case 'tool_start':
          nextStatus = 'working';
          break;
        case 'tool_complete':
          nextStatus = 'thinking';
          break;
        case 'search:started':
          nextStatus = 'researching';
          break;
        case 'search:completed':
          nextStatus = 'thinking';
          break;
        case 'approval_request':
          nextStatus = 'waiting_approval';
          break;
        case 'approval_resolved':
          nextStatus = event.payload.decision === 'reject' ? 'idle' : 'working';
          break;
        case 'execution:completed':
        case 'turn_complete':
          nextStatus = 'idle';
          break;
        case 'execution:failed':
        case 'tool_error':
        case 'error':
          nextStatus = 'error';
          break;
        case 'message_delta':
        case 'message_complete':
          if (prevStatus === 'disconnected' || prevStatus === 'offline') {
            nextStatus = 'working';
            connected = true;
          }
          break;
      }

      nextStatuses[event.source] = nextStatus;
      nextMeta[event.source] = {
        reliability,
        lastEventType: event.type,
        lastEventAt: event.timestamp || Date.now(),
        connected,
      };

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('agent:statusUpdate', {
            detail: {
              agentId: event.source,
              status: nextStatus,
              reliability,
              eventType: event.type,
            },
          })
        );
      }

      return {
        agentStatuses: nextStatuses,
        agentEventMeta: nextMeta,
        recentEvents: [event, ...state.recentEvents].slice(0, 60),
      };
    });

    if (event.type === 'turn_complete' || event.type === 'message_complete') {
      void get().refreshUsage();
    }
  },

  addApprovalRequest: request => {
    set(state => ({
      pendingApprovals: [...state.pendingApprovals.filter(r => r.id !== request.id), request],
    }));
  },

  removeApprovalRequest: approvalId => {
    set(state => ({
      pendingApprovals: state.pendingApprovals.filter(r => r.id !== approvalId),
    }));
  },

  // ============================================================================
  // Extended Central Actions
  // ============================================================================

  refreshPersonalities: async () => {
    try {
      const [personalities, personalityTemplates] = await Promise.all([
        window.aiMansion.personalities.list(),
        window.aiMansion.personalities.listTemplates(),
      ]);
      set({ personalities, personalityTemplates });
    } catch {
      // Ignore if IPC unavailable
    }
  },

  savePersonality: async input => {
    const saved = await window.aiMansion.personalities.save(input);
    await get().refreshPersonalities();
    return saved;
  },

  savePersonalityTemplate: async input => {
    const saved = await window.aiMansion.personalities.saveTemplate(input);
    await get().refreshPersonalities();
    return saved;
  },

  deletePersonalityTemplate: async id => {
    const ok = await window.aiMansion.personalities.deleteTemplate(id);
    if (ok) await get().refreshPersonalities();
    return ok;
  },

  refreshProviders: async () => {
    try {
      const [providers, providerModels] = await Promise.all([
        window.aiMansion.providers.list(),
        Promise.resolve()
          .then(() => window.aiMansion.providers.listModels())
          .catch(() => []),
      ]);
      set({ providers, providerModels });
    } catch {
      // Ignore
    }
  },

  refreshProviderCatalog: async () => {
    try {
      const providerCatalog = await window.aiMansion.providers.catalog();
      set({ providerCatalog });
    } catch {
      // Ignore
    }
  },

  refreshAllProviders: async () => {
    const providers = await window.aiMansion.providers.refreshAll();
    const providerModels = await Promise.resolve()
      .then(() => window.aiMansion.providers.listModels())
      .catch(() => []);
    set({ providers, providerModels });
    await Promise.all([get().refreshAgents(), get().refreshUsage()]);
  },

  saveProvider: async input => {
    const saved = await window.aiMansion.providers.save(input);
    await Promise.all([get().refreshProviders(), get().refreshAgents()]);
    return saved;
  },

  getProviderDependents: async id => {
    return window.aiMansion.providers.dependents(id);
  },

  deleteProvider: async (id, force) => {
    const ok = await window.aiMansion.providers.delete(id, force);
    await Promise.all([get().refreshProviders(), get().refreshAgents()]);
    return ok;
  },

  testProvider: async id => {
    const res = await window.aiMansion.providers.test(id);
    await Promise.all([get().refreshProviders(), get().refreshAgents()]);
    return res;
  },

  clearProviderKey: async id => {
    const saved = await window.aiMansion.providers.clearKey(id);
    await get().refreshProviders();
    return saved;
  },

  refreshProviderModels: async id => {
    const models = await window.aiMansion.providers.refreshModels(id);
    await get().refreshProviders();
    return models;
  },

  refreshProviderQuota: async id => {
    const quota = await window.aiMansion.providers.refreshQuota(id);
    await get().refreshProviders();
    return quota;
  },

  launchProviderAuth: async id => {
    const res = await window.aiMansion.providers.authFlow(id);
    await get().refreshProviders();
    return res;
  },

  bindAgentProvider: async input => {
    await window.aiMansion.providers.bindAgent(input);
    await Promise.all([get().refreshCharacters(), get().refreshOrganization()]);
  },

  refreshUsage: async filters => {
    try {
      const usageSummary = await window.aiMansion.usage.summary(filters);
      set({ usageSummary });
    } catch {
      // Ignore
    }
  },

  saveUsageLimit: async input => {
    const saved = await window.aiMansion.usage.saveLimit(input);
    await get().refreshUsage();
    return saved;
  },

  deleteUsageLimit: async id => {
    const ok = await window.aiMansion.usage.deleteLimit(id);
    await get().refreshUsage();
    return ok;
  },

  grantUsageOverride: async (limitId, durationMs) => {
    await window.aiMansion.usage.grantOverride(limitId, durationMs);
    await get().refreshUsage();
  },

  savePricingRule: async input => {
    await window.aiMansion.usage.savePricing(input);
    await get().refreshUsage();
  },

  refreshStore: async () => {
    try {
      const storeSnapshot = await window.aiMansion.store.snapshot();
      set({ storeSnapshot });
    } catch {
      // Ignore
    }
  },

  purchaseStoreItem: async (itemId, quantity = 1) => {
    await window.aiMansion.store.purchase(itemId, quantity);
    await get().refreshStore();
  },

  syncStoreInstalled: async installedCounts => {
    const storeSnapshot = await window.aiMansion.store.syncInstalled(installedCounts);
    set({ storeSnapshot });
  },

  refreshPreferences: async () => {
    try {
      const preferences = await window.aiMansion.prefs.get();
      set({ preferences });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('world:applyPreferences', { detail: preferences }));
      }
    } catch {
      // Ignore
    }
  },

  updatePreferences: async patch => {
    const preferences = await window.aiMansion.prefs.update(patch);
    set({ preferences });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('world:applyPreferences', { detail: preferences }));
    }
    return preferences;
  },

  resetControlBindings: async () => {
    const preferences = await window.aiMansion.prefs.resetControls();
    set({ preferences });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('world:applyPreferences', { detail: preferences }));
    }
    return preferences;
  },

  refreshShutdownStatus: async () => {
    const shutdownStatus = await window.aiMansion.system.shutdownStatus();
    set({ shutdownStatus });
    return shutdownStatus;
  },
}));
