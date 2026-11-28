/**
 * Mansion Store — AI MANSION
 * Centralized Zustand state synchronized with Electron IPC, SQLite, and real-time agent events.
 */

import { create } from 'zustand';
import type {
  AdapterPublicInfo,
  AgentStatus,
  ApprovalDecision,
  ApprovalRequest,
  Character,
  OrchestrationEvent,
  OrchestrationExecution,
  OrchestrationMessage,
  OrchestrationStatusSnapshot,
  Task,
  TypedAgentEvent,
  ValidationRunResult,
} from '@shared/types';

export type ActiveDrawerPanel = 'none' | 'agents' | 'tasks' | 'logs' | 'settings';

export interface AuditLogItem {
  id: string;
  traceId?: string;
  component: string;
  action: string;
  agentId?: string;
  payload?: unknown;
  timestamp: number;
}

interface MansionStoreState {
  agents: AdapterPublicInfo[];
  agentStatuses: Record<string, AgentStatus>;
  characters: Character[];
  tasks: Task[];
  orchestrationStatus: OrchestrationStatusSnapshot | null;
  orchestrationExecutions: OrchestrationExecution[];
  orchestrationMessages: OrchestrationMessage[];
  orchestrationValidations: ValidationRunResult[];
  pendingApprovals: ApprovalRequest[];
  logs: AuditLogItem[];
  activePanel: ActiveDrawerPanel;
  vnOpen: boolean;
  vnCharacterId: string | null;
  vnSessionId: string | null;
  recentEvents: TypedAgentEvent[];

  setActivePanel: (panel: ActiveDrawerPanel) => void;
  openVN: (characterId: string, sessionId?: string) => Promise<void>;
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
  handleOrchestrationEvent: (event: OrchestrationEvent) => void;

  createCharacter: (input: Partial<Character>) => Promise<void>;
  updateCharacter: (id: string, patch: Partial<Character>) => Promise<void>;
  reconnectAgent: (id: string) => Promise<{ success: boolean; healthy?: boolean; error?: string }>;

  resolveApproval: (approvalId: string, decision: ApprovalDecision) => Promise<void>;
  handleAgentEvent: (event: TypedAgentEvent) => void;
  addApprovalRequest: (request: ApprovalRequest) => void;
  removeApprovalRequest: (approvalId: string) => void;
}

export const useMansionStore = create<MansionStoreState>((set, get) => ({
  agents: [],
  agentStatuses: {},
  characters: [],
  tasks: [],
  orchestrationStatus: null,
  orchestrationExecutions: [],
  orchestrationMessages: [],
  orchestrationValidations: [],
  pendingApprovals: [],
  logs: [],
  activePanel: 'none',
  vnOpen: false,
  vnCharacterId: null,
  vnSessionId: null,
  recentEvents: [],

  setActivePanel: panel =>
    set(state => ({ activePanel: state.activePanel === panel ? 'none' : panel })),

  openVN: async (characterId, existingSessionId) => {
    const char = get().characters.find(c => c.id === characterId);
    const agentId = char?.agentId ?? characterId;
    let sessionId = existingSessionId ?? null;

    if (!sessionId) {
      try {
        sessionId = await window.aiMansion.sessions.create({
          characterId,
          adapterId: agentId,
          model: char?.modelId,
        });
      } catch {
        sessionId = window.aiMansion.utils.generateUUID();
      }
    }

    set({ vnOpen: true, vnCharacterId: characterId, vnSessionId: sessionId });
  },

  closeVN: () => set({ vnOpen: false, vnCharacterId: null, vnSessionId: null }),

  refreshAll: async () => {
    await Promise.all([
      get().refreshAgents(),
      get().refreshCharacters(),
      get().refreshTasks(),
      get().refreshOrchestration(),
      get().refreshLogs(),
    ]);
  },

  refreshAgents: async () => {
    try {
      const agents = (await window.aiMansion.agents.list()) as AdapterPublicInfo[];
      const statuses: Record<string, AgentStatus> = { ...get().agentStatuses };
      for (const a of agents) {
        statuses[a.id] = statuses[a.id] ?? a.status;
      }
      set({ agents, agentStatuses: statuses });
    } catch {
      // Ignore if IPC not ready
    }
  },

  refreshCharacters: async () => {
    try {
      const characters = (await window.aiMansion.characters.list()) as Character[];
      set({ characters });
      window.dispatchEvent(new CustomEvent('world:syncCharacters', { detail: characters }));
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
      const logs = (await window.aiMansion.logs.list(50)) as AuditLogItem[];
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

  handleOrchestrationEvent: _event => {
    void get().refreshTasks();
    void get().refreshOrchestration();
  },

  createCharacter: async input => {
    await window.aiMansion.characters.create(input);
    await get().refreshCharacters();
  },

  updateCharacter: async (id, patch) => {
    await window.aiMansion.characters.update(id, patch);
    await get().refreshCharacters();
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
      if (event.type === 'status_change') {
        nextStatuses[event.source] = event.payload.status;
      } else if (event.type === 'tool_start') {
        nextStatuses[event.source] = 'working';
      } else if (event.type === 'approval_request') {
        nextStatuses[event.source] = 'waiting_approval';
      } else if (event.type === 'turn_complete') {
        nextStatuses[event.source] = 'idle';
      } else if (event.type === 'error') {
        nextStatuses[event.source] = 'error';
      }

      window.dispatchEvent(
        new CustomEvent('agent:statusUpdate', {
          detail: { agentId: event.source, status: nextStatuses[event.source] },
        })
      );

      return {
        agentStatuses: nextStatuses,
        recentEvents: [event, ...state.recentEvents].slice(0, 50),
      };
    });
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
}));
