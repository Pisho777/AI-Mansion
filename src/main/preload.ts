/**
 * Preload Script — AI MANSION
 * Secure bridge between main and renderer processes.
 * Exposes only explicitly allowed APIs via contextBridge.
 */

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  QuotaOverview,
  AgentAvailability,
  AgentPersonalityInput,
  AgentProviderBindingInput,
  ApprovalDecision,
  ChannelInput,
  ChannelKnowledgeInput,
  ChannelStatus,
  Character,
  DepartmentInput,
  MasterReviewSubmission,
  NativeAgentKind,
  NativeLoginState,
  OfficeSpaceConfig,
  OrganizationalAgentInput,
  OrganizationalRoleInput,
  PersonalityTemplateInput,
  ProjectInput,
  ProjectRunStartRequest,
  PromptRestoreInput,
  PromptSaveInput,
  PromptScope,
  ProviderConfigInput,
  ReviewDecisionStatus,
  SessionConfig,
  Task,
  TypedAgentEvent,
  UsageFilterParams,
  WorkScheduleInput,
  AgendaItemInput,
  WorkflowInput,
} from '@shared/types';

// ============================================================================
// Type-Safe IPC Wrapper
// ============================================================================

const createIpc = () => {
  const invoke = <T>(channel: string, ...args: unknown[]): Promise<T> => {
    return ipcRenderer.invoke(channel, ...args) as Promise<T>;
  };

  const on = (
    channel: string,
    listener: (event: IpcRendererEvent, ...args: unknown[]) => void
  ): (() => void) => {
    const wrapper = (_event: IpcRendererEvent, ...args: unknown[]) => listener(_event, ...args);
    ipcRenderer.on(channel, wrapper);
    return () => ipcRenderer.removeListener(channel, wrapper);
  };

  const once = (
    channel: string,
    listener: (event: IpcRendererEvent, ...args: unknown[]) => void
  ): (() => void) => {
    const wrapper = (_event: IpcRendererEvent, ...args: unknown[]) => listener(_event, ...args);
    ipcRenderer.once(channel, wrapper);
    return () => ipcRenderer.removeListener(channel, wrapper);
  };

  const send = (channel: string, ...args: unknown[]): void => {
    ipcRenderer.send(channel, ...args);
  };

  return { invoke, on, once, send };
};

const ipc = createIpc();

// ============================================================================
// Exposed APIs
// ============================================================================

contextBridge.exposeInMainWorld('aiMansion', {
  // Version info
  version: '0.1.0',
  platform: process.platform,

  // ========================================
  // Character Management
  // ========================================
  characters: {
    list: () => ipc.invoke('character:list'),
    get: (id: string) => ipc.invoke('character:get', id),
    create: (data: Partial<Character>) => ipc.invoke('character:create', data),
    update: (id: string, data: Partial<Character>) => ipc.invoke('character:update', id, data),
    delete: (id: string) => ipc.invoke('character:delete', id),
    pause: (id: string, reason?: string) => ipc.invoke('character:pause', id, reason),
    resume: (id: string) => ipc.invoke('character:resume', id),
    listPaused: () => ipc.invoke('character:paused'),
    broadcast: (characterIds: string[], content: string) =>
      ipc.invoke('message:broadcast', characterIds, content),
  },

  // Character memory vs runtime memory (J-HER-004)
  memory: {
    view: (characterId: string) => ipc.invoke('memory:view', characterId),
    add: (characterId: string, input: { content: string; tags?: string[]; visibility?: string }) =>
      ipc.invoke('memory:add', characterId, input),
    update: (characterId: string, id: string, patch: Record<string, unknown>) =>
      ipc.invoke('memory:update', characterId, id, patch),
    delete: (characterId: string, id: string) => ipc.invoke('memory:delete', characterId, id),
  },

  // ========================================
  // Agent Management
  // ========================================
  agents: {
    list: () => ipc.invoke('agent:list'),
    get: (id: string) => ipc.invoke('agent:get', id),
    health: (id: string) => ipc.invoke('agent:health', id),
    sendMessage: (sessionId: string, message: string, options?: unknown, adapterId?: string) =>
      ipc.invoke('agent:sendMessage', { sessionId, message, options, adapterId }),
    resolveApproval: (approvalId: string, decision: ApprovalDecision, reason?: string) =>
      ipc.invoke('agent:resolveApproval', { approvalId, decision, reason }),
    cancelTurn: (sessionId: string) => ipc.invoke('agent:cancelTurn', sessionId),
    reconnect: (id: string) => ipc.invoke('agent:reconnect', id),
    configureHermes: (payload: { baseURL: string; apiKey?: string; enabled: boolean }) =>
      ipc.invoke('agent:configureHermes', payload),
    configureCodex: (payload: {
      binaryPath?: string;
      codexHome?: string;
      defaultModel?: string;
      approvalPolicy?: 'untrusted' | 'on-request' | 'never';
      sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access';
      enabled: boolean;
    }) => ipc.invoke('agent:configureCodex', payload),
    configureLocalLLM: (payload: {
      provider: 'ollama' | 'lmstudio';
      baseURL: string;
      defaultModel: string;
      enabled: boolean;
      keepAlive?: string | number;
    }) => ipc.invoke('agent:configureLocalLLM', payload),
    listLocalModels: (payload: { provider: 'ollama' | 'lmstudio'; baseURL?: string }) =>
      ipc.invoke('agent:listLocalModels', payload),

    // Events
    onEvent: (listener: (event: TypedAgentEvent) => void) => {
      return ipc.on('agent:event', (_event, payload) => {
        listener(payload as TypedAgentEvent);
      });
    },
  },

  // ========================================
  // Approvals
  // ========================================
  approvals: {
    onRequest: (listener: (request: unknown) => void) =>
      ipc.on('approval:request', (_e, req) => listener(req)),
    onResolved: (listener: (resolution: unknown) => void) =>
      ipc.on('approval:resolved', (_e, res) => listener(res)),
  },

  // ========================================
  // Session Management
  // ========================================
  sessions: {
    create: (config: SessionConfig) => ipc.invoke('session:create', config),
    close: (sessionId: string) => ipc.invoke('session:close', sessionId),
  },

  // ========================================
  // Task Management & Orchestration
  // ========================================
  tasks: {
    list: () => ipc.invoke('task:list'),
    create: (data: Partial<Task>) => ipc.invoke('task:create', data),
    update: (id: string, data: Partial<Task>) => ipc.invoke('task:update', id, data),
    cancel: (id: string) => ipc.invoke('task:cancel', id),
    submitGoal: (payload: {
      title: string;
      description: string;
      priority: 'low' | 'normal' | 'high' | 'critical';
      supervisorId?: string;
      supervisorProfileId?: string;
      departmentId?: string;
      projectId?: string;
      targetProfileId?: string;
      acceptanceCriteria?: string[];
      autoExecute?: boolean;
    }) => ipc.invoke('orchestration:submitGoal', payload),
    run: (taskId: string) => ipc.invoke('orchestration:runTask', taskId),
    reassign: (taskId: string, agentId: string) =>
      ipc.invoke('orchestration:reassignTask', { taskId, agentId }),
    review: (taskId: string, decision: 'approve' | 'reject' | 'request_revision', notes?: string) =>
      ipc.invoke('orchestration:reviewTask', { taskId, decision, notes }),
    status: () => ipc.invoke('orchestration:status'),
    listExecutions: (taskId?: string) => ipc.invoke('orchestration:listExecutions', taskId),
    listMessages: (taskId?: string) => ipc.invoke('orchestration:listMessages', taskId),
    listValidations: (taskId?: string) => ipc.invoke('orchestration:listValidations', taskId),
    onOrchestrationEvent: (listener: (event: unknown) => void) =>
      ipc.on('orchestration:event', (_e, ev) => listener(ev)),
    operationsStatus: () => ipc.invoke('operations:status'),
    listOperationsIncidents: () => ipc.invoke('operations:listIncidents'),
    getTaskContract: (taskId: string) => ipc.invoke('operations:getContract', taskId),
    approveOperationsIncident: (incidentId: string) =>
      ipc.invoke('operations:approveIncident', incidentId),
    onOperationsIncident: (listener: (incident: unknown) => void) =>
      ipc.on('operations:incident', (_e, inc) => listener(inc)),
  },

  // ========================================
  // Blueprint Visual Organization (single write path: blueprint:apply)
  // ========================================
  blueprint: {
    listScopes: () => ipc.invoke('blueprint:scopes'),
    getGraph: (scopeId: string, departmentId?: string) =>
      ipc.invoke('blueprint:graph', scopeId, departmentId),
    getWorkflowGraph: (scopeId: string, workflowId: string) =>
      ipc.invoke('blueprint:workflowGraph', { scopeId, workflowId }),
    apply: (request: unknown) => ipc.invoke('blueprint:apply', request),
    saveLayout: (update: unknown) => ipc.invoke('blueprint:saveLayout', update),
    listVersions: (scopeId: string, limit?: number) =>
      ipc.invoke('blueprint:versions', { scopeId, limit }),
    diffVersions: (scopeId: string, fromVersionId: string, toVersionId?: string) =>
      ipc.invoke('blueprint:diff', { scopeId, fromVersionId, toVersionId }),
    restoreVersion: (scopeId: string, versionId: string) =>
      ipc.invoke('blueprint:restoreVersion', { scopeId, versionId }),
    listChanges: (
      scopeId: string,
      filter?: { batchId?: string; actorType?: 'master' | 'ai'; limit?: number }
    ) => ipc.invoke('blueprint:changes', { scopeId, ...(filter ?? {}) }),
    revert: (scopeId: string, batchId: string) =>
      ipc.invoke('blueprint:revert', { scopeId, batchId }),
    getPolicy: (scopeId: string) => ipc.invoke('blueprint:policy:get', scopeId),
    savePolicy: (input: unknown) => ipc.invoke('blueprint:policy:save', input),
  },

  // ========================================
  // Organizational Structure, Workflows, Prompts, Reviews & Schedules
  // ========================================
  org: {
    getMonitoring: () => ipc.invoke('org:monitoring'),
    getOfficePresence: () => ipc.invoke('org:office:presence'),
    getOfficeCapacities: () => ipc.invoke('org:office:capacities'),
    updateOfficeSpace: (config: OfficeSpaceConfig) => ipc.invoke('org:office:updateSpace', config),
    assignWorkstation: (profileId: string, workstationId: string | null) =>
      ipc.invoke('org:office:assignWorkstation', { profileId, workstationId }),
    autoAssignWorkstations: (channelId?: string) =>
      ipc.invoke('org:office:autoAssignWorkstations', channelId),
    listDepartments: (includeInactive?: boolean) =>
      ipc.invoke('org:departments:list', includeInactive),
    saveDepartment: (input: DepartmentInput) => ipc.invoke('org:departments:save', input),
    setDepartmentActive: (id: string, active: boolean) =>
      ipc.invoke('org:departments:setActive', { id, active }),
    deleteDepartment: (id: string) => ipc.invoke('org:departments:delete', id),

    listRoles: (includeInactive?: boolean) => ipc.invoke('org:roles:list', includeInactive),
    saveRole: (input: OrganizationalRoleInput) => ipc.invoke('org:roles:save', input),
    setRoleActive: (id: string, active: boolean) =>
      ipc.invoke('org:roles:setActive', { id, active }),
    cloneRole: (id: string, newName?: string) => ipc.invoke('org:roles:clone', { id, newName }),
    deleteRole: (id: string) => ipc.invoke('org:roles:delete', id),

    listAgents: (includeInactive?: boolean) => ipc.invoke('org:agents:list', includeInactive),
    listAgentStates: () => ipc.invoke('org:agents:listStates'),
    saveAgent: (input: OrganizationalAgentInput) => ipc.invoke('org:agents:save', input),
    setAgentAvailability: (id: string, availability: AgentAvailability) =>
      ipc.invoke('org:agents:setAvailability', { id, availability }),
    setAgentActive: (id: string, active: boolean) =>
      ipc.invoke('org:agents:setActive', { id, active }),
    deleteAgent: (id: string) => ipc.invoke('org:agents:delete', id),

    listPromptVersions: (scope?: PromptScope, targetId?: string) =>
      ipc.invoke('org:prompts:list', { scope, targetId }),
    savePromptVersion: (input: PromptSaveInput) => ipc.invoke('org:prompts:save', input),
    restorePromptVersion: (input: PromptRestoreInput) => ipc.invoke('org:prompts:restore', input),
    comparePromptVersions: (fromVersionId: string, toVersionId: string) =>
      ipc.invoke('org:prompts:compare', { fromVersionId, toVersionId }),
    previewPromptComposition: (payload: {
      profileId?: string;
      departmentId?: string;
      roleId?: string;
      taskInstructions?: string;
    }) => ipc.invoke('org:prompts:preview', payload),
    getTaskPromptSnapshot: (taskId: string) => ipc.invoke('org:prompts:taskSnapshot', taskId),

    listWorkflows: (includeInactive?: boolean) => ipc.invoke('org:workflows:list', includeInactive),
    saveWorkflow: (input: WorkflowInput) => ipc.invoke('org:workflows:save', input),
    cloneWorkflowTemplate: (
      templateId: string,
      overrides?: { name?: string; departmentId?: string; isTemplate?: boolean }
    ) => ipc.invoke('org:workflows:cloneTemplate', { templateId, overrides }),
    listWorkflowVersions: (workflowId: string) => ipc.invoke('org:workflows:versions', workflowId),
    setWorkflowActive: (id: string, active: boolean) =>
      ipc.invoke('org:workflows:setActive', { id, active }),

    listProjects: () => ipc.invoke('org:projects:list'),
    saveProject: (input: ProjectInput) => ipc.invoke('org:projects:save', input),
    startProjectWorkflow: (req: ProjectRunStartRequest) =>
      ipc.invoke('org:projects:startWorkflow', req),

    listHandoffs: (filter?: { projectId?: string; workflowRunId?: string; taskId?: string }) =>
      ipc.invoke('org:handoffs:list', filter),
    listDeliverables: (filter?: { projectId?: string; workflowRunId?: string; taskId?: string }) =>
      ipc.invoke('org:deliverables:list', filter),
    listReviews: (filter?: {
      projectId?: string;
      workflowRunId?: string;
      taskId?: string;
      decision?: ReviewDecisionStatus;
    }) => ipc.invoke('org:reviews:list', filter),
    submitMasterReview: (submission: MasterReviewSubmission) =>
      ipc.invoke('org:reviews:submitMaster', submission),

    reassignTaskProfile: (taskId: string, profileId: string) =>
      ipc.invoke('org:tasks:reassignProfile', { taskId, profileId }),
    pauseTask: (taskId: string) => ipc.invoke('org:tasks:pause', taskId),
    resumeTask: (taskId: string) => ipc.invoke('org:tasks:resume', taskId),
    resumeWorkflow: (workflowRunId: string) => ipc.invoke('org:workflows:resume', workflowRunId),

    listSchedules: (onlyActive?: boolean) => ipc.invoke('org:schedules:list', onlyActive),
    listScheduleExecutions: (scheduleId?: string, limit?: number) =>
      ipc.invoke('org:schedules:executions', { scheduleId, limit }),
    saveSchedule: (input: WorkScheduleInput) => ipc.invoke('org:schedules:save', input),
    setScheduleActive: (id: string, active: boolean) =>
      ipc.invoke('org:schedules:setActive', { id, active }),
    deleteSchedule: (id: string) => ipc.invoke('org:schedules:delete', id),
    triggerSchedule: (id: string) => ipc.invoke('org:schedules:trigger', id),

    listAgendas: () => ipc.invoke('org:agenda:list'),
    addAgendaItems: (workflowId: string, items: AgendaItemInput[]) =>
      ipc.invoke('org:agenda:add', { workflowId, items }),
    updateAgendaItem: (id: string, input: AgendaItemInput) =>
      ipc.invoke('org:agenda:update', { id, input }),
    removeAgendaItem: (id: string) => ipc.invoke('org:agenda:remove', id),
    moveAgendaItem: (id: string, direction: 'up' | 'down') =>
      ipc.invoke('org:agenda:move', { id, direction }),
    setAgendaEnabled: (workflowId: string, enabled: boolean) =>
      ipc.invoke('org:agenda:setEnabled', { workflowId, enabled }),
    startNextAgendaItem: (workflowId: string) => ipc.invoke('org:agenda:startNext', workflowId),
  },

  // ========================================
  // Video Production Farm — channels (ADR-013)
  // ========================================
  farm: {
    listChannels: (includeArchived?: boolean) => ipc.invoke('farm:channels:list', includeArchived),
    getChannel: (channelId: string) => ipc.invoke('farm:channels:get', channelId),
    saveChannel: (input: ChannelInput) => ipc.invoke('farm:channels:save', input),
    setChannelStatus: (channelId: string, status: ChannelStatus) =>
      ipc.invoke('farm:channels:setStatus', { channelId, status }),
    getOverview: () => ipc.invoke('farm:overview'),
    openChannelContent: (channelId: string, reason: string) =>
      ipc.invoke('farm:channels:openContent', { channelId, reason }),
    listTeam: (channelId: string) => ipc.invoke('farm:team:list', channelId),
    createAgent: (channelId: string, input: Omit<OrganizationalAgentInput, 'channelId'>) =>
      ipc.invoke('farm:team:create', { channelId, input }),
    duplicateAgent: (
      channelId: string,
      profileId: string,
      name: string,
      targetChannelId?: string
    ) => ipc.invoke('farm:team:duplicate', { channelId, profileId, name, targetChannelId }),
    grantAccount: (channelId: string, providerConfigId: string) =>
      ipc.invoke('farm:accounts:grant', { channelId, providerConfigId }),
    revokeAccount: (channelId: string, providerConfigId: string) =>
      ipc.invoke('farm:accounts:revoke', { channelId, providerConfigId }),
    listTools: (channelId: string) => ipc.invoke('farm:tools:list', channelId),
    setToolGrant: (
      channelId: string,
      toolId: string,
      enabled: boolean,
      config?: Record<string, string | number | boolean>
    ) => ipc.invoke('farm:tools:setGrant', { channelId, toolId, enabled, config }),
    probeTools: () => ipc.invoke('farm:tools:probe'),
    getToolPaths: () => ipc.invoke('farm:tools:getPaths'),
    openImageLogin: () => ipc.invoke('farm:image:openLogin'),
    imageStatus: () => ipc.invoke('farm:image:status'),
    setToolPaths: (input: { ffmpegDir?: string; artcraftDir?: string }) =>
      ipc.invoke('farm:tools:setPaths', input),
    missingPipelineRoles: (channelId: string) =>
      ipc.invoke('farm:production:missingRoles', channelId),
    createPipeline: (channelId: string, name?: string) =>
      ipc.invoke('farm:production:createPipeline', { channelId, name }),
    startProduction: (channelId: string, name: string, objective: string, workflowId: string) =>
      ipc.invoke('farm:production:start', { channelId, name, objective, workflowId }),
    listKnowledge: (channelId: string) => ipc.invoke('farm:knowledge:list', channelId),
    saveKnowledge: (channelId: string, input: ChannelKnowledgeInput) =>
      ipc.invoke('farm:knowledge:save', { channelId, input }),
  },

  // ========================================
  // Conversations & Audit Logs
  // ========================================
  conversations: {
    list: (characterId: string, limit?: number, sessionId?: string) =>
      ipc.invoke('conversation:list', { characterId, limit, sessionId }),
    append: (entry: unknown) => ipc.invoke('conversation:append', entry),
    update: (characterId: string, messageId: string, patch: unknown) =>
      ipc.invoke('conversation:update', { characterId, messageId, patch }),
    clear: (characterId: string) => ipc.invoke('conversation:clear', characterId),
  },
  logs: {
    list: (limit?: number) => ipc.invoke('audit:list', limit),
  },

  // ========================================
  // Configuration
  // ========================================
  config: {
    get: () => ipc.invoke('config:get'),
    set: (key: string, value: unknown) => ipc.invoke('config:set', key, value),
  },

  // ========================================
  // VN Overlay
  // ========================================
  vn: {
    open: (data: { characterId: string; sessionId: string }) => ipc.send('vn:open', data),
    close: () => ipc.send('vn:close'),
    sendMessage: (data: unknown) => ipc.send('vn:message', data),
    readAttachmentPreview: (payload: { path: string; expectedStatus?: string }) =>
      ipc.invoke('vn:readAttachmentPreview', payload),
    onOpened: (listener: (data: unknown) => void) =>
      ipc.on('vn:opened', (_e, data) => listener(data)),
    onClosed: (listener: () => void) => ipc.on('vn:closed', () => listener()),
    onMessage: (listener: (data: unknown) => void) =>
      ipc.on('vn:message', (_e, data) => listener(data)),
  },

  // ========================================
  // World / Mansion Events
  // ========================================
  world: {
    onCharacterMoved: (listener: (data: unknown) => void) =>
      ipc.on('world:characterMoved', (_e, data) => listener(data)),
    onCharacterStateChanged: (listener: (data: unknown) => void) =>
      ipc.on('world:characterStateChanged', (_e, data) => listener(data)),
    sendCharacterMoved: (data: unknown) => ipc.send('world:characterMoved', data),
    sendCharacterStateChanged: (data: unknown) => ipc.send('world:characterStateChanged', data),
  },

  // ========================================
  // Usage, Personalities, Providers, Store & Unified Preferences
  // ========================================
  usage: {
    list: () => ipc.invoke('usage:list'),
    aggregate: (groupBy?: 'model' | 'agent' | 'session') => ipc.invoke('usage:aggregate', groupBy),
    summary: (filters?: UsageFilterParams) => ipc.invoke('usage:summary', filters),
    saveLimit: (input: unknown) => ipc.invoke('usage:saveLimit', input),
    deleteLimit: (id: string) => ipc.invoke('usage:deleteLimit', id),
    grantOverride: (limitId: string, durationMs?: number) =>
      ipc.invoke('usage:grantOverride', { limitId, durationMs }),
    savePricing: (input: unknown) => ipc.invoke('usage:savePricing', input),
  },

  personalities: {
    list: () => ipc.invoke('personality:list'),
    get: (lookup: { id?: string; agentProfileId?: string; characterId?: string }) =>
      ipc.invoke('personality:get', lookup),
    save: (input: AgentPersonalityInput) => ipc.invoke('personality:save', input),
    listTemplates: () => ipc.invoke('personality:listTemplates'),
    saveTemplate: (input: PersonalityTemplateInput) =>
      ipc.invoke('personality:saveTemplate', input),
    deleteTemplate: (id: string) => ipc.invoke('personality:deleteTemplate', id),
  },

  providers: {
    catalog: () => ipc.invoke('provider:catalog'),
    list: () => ipc.invoke('provider:list'),
    save: (input: ProviderConfigInput) => ipc.invoke('provider:save', input),
    dependents: (id: string) => ipc.invoke('provider:dependents', id),
    delete: (id: string, force?: boolean) => ipc.invoke('provider:delete', id, force),
    test: (id: string) => ipc.invoke('provider:test', id),
    clearKey: (id: string) => ipc.invoke('provider:clearKey', id),
    refreshModels: (id: string) => ipc.invoke('provider:refreshModels', id),
    listModels: () => ipc.invoke('provider:listModels'),
    refreshQuota: (id: string) => ipc.invoke('provider:refreshQuota', id),
    refreshAll: () => ipc.invoke('provider:refreshAll'),
    authFlow: (id: string) => ipc.invoke('provider:authFlow', id),
    bindAgent: (input: AgentProviderBindingInput) => ipc.invoke('provider:bindAgent', input),
  },

  nativeAgents: {
    list: () => ipc.invoke('nativeAgents:list'),
    authorize: (kind: NativeAgentKind) => ipc.invoke('nativeAgents:authorize', kind),
    revoke: (kind: NativeAgentKind) => ipc.invoke('nativeAgents:revoke', kind),
    login: (kind: NativeAgentKind) => ipc.invoke('nativeAgents:login', kind),
    submitLoginCode: (kind: NativeAgentKind, code: string) =>
      ipc.invoke('nativeAgents:loginCode', kind, code),
    openLoginPage: (kind: NativeAgentKind) => ipc.invoke('nativeAgents:openLoginPage', kind),
    install: (kind: NativeAgentKind) => ipc.invoke('nativeAgents:install', kind),
    quota: (kind: NativeAgentKind) => ipc.invoke('nativeAgents:quota', kind),
    sessions: (kind: NativeAgentKind) => ipc.invoke('nativeAgents:sessions', kind),
    inspectSession: (kind: NativeAgentKind, id: string) =>
      ipc.invoke('nativeAgents:inspectSession', kind, id),
    continueSession: (kind: NativeAgentKind, id: string, copy = false) =>
      ipc.invoke('nativeAgents:continueSession', kind, id, copy),
    cancelLogin: (kind: NativeAgentKind) => ipc.invoke('nativeAgents:cancelLogin', kind),
    onLoginState: (listener: (state: NativeLoginState) => void) =>
      ipc.on('nativeAgents:loginState', (_e, data) => listener(data as NativeLoginState)),
  },

  quotas: {
    overview: () => ipc.invoke('quotas:overview'),
    refresh: (accountKey: string) => ipc.invoke('quotas:refresh', accountKey),
    refreshAll: () => ipc.invoke('quotas:refreshAll'),
    onUpdated: (listener: (overview: QuotaOverview) => void) =>
      ipc.on('quotas:updated', (_e, data) => listener(data as QuotaOverview)),
  },

  workstations: {
    settings: () => ipc.invoke('workstations:settings'),
    updatePreferences: (patch: Record<string, unknown>) =>
      ipc.invoke('workstations:updatePreferences', patch),
    syncWallpaperEngine: () => ipc.invoke('workstations:syncWallpaperEngine'),
    refreshLocal: () => ipc.invoke('workstations:refreshLocal'),
    redistribute: () => ipc.invoke('workstations:redistribute'),
    restoreDefaults: () => ipc.invoke('workstations:restoreDefaults'),
    stopCapture: () => ipc.invoke('workstations:stopCapture'),
    openLocalFolder: () => ipc.invoke('workstations:openLocalFolder'),
  },

  agentChat: {
    agents: () => ipc.invoke('conversation:agents'),
    sessions: (characterId?: string) => ipc.invoke('conversation:sessions', characterId),
    createSession: (input: { characterId: string; title?: string; agentProfileId?: string }) =>
      ipc.invoke('conversation:createSession', input),
    setAgent: (sessionId: string, agentProfileId: string | null) =>
      ipc.invoke('conversation:setAgent', sessionId, { agentProfileId }),
    send: (sessionId: string, content: string) =>
      ipc.invoke('conversation:send', sessionId, { content }),
    cancel: (sessionId: string) => ipc.invoke('conversation:cancel', sessionId),
    messages: (sessionId: string) => ipc.invoke('conversation:messages', sessionId),
    activeSessions: () => ipc.invoke('conversation:activeSessions'),
    locateInWorld: (input: {
      sessionId?: string;
      characterId?: string;
      agentId?: string;
      mode: 'focus' | 'teleport';
    }) => ipc.invoke('agentChat:locateInWorld', input),
    onSessionState: (listener: (event: { session: unknown }) => void) =>
      ipc.on('conversation:sessionState', (_e, data) => listener(data as { session: unknown })),
  },

  /** OBS-ACTIVITY-01 — real agent activity timeline (read-only) */
  activity: {
    list: (query: Record<string, unknown> = {}) => ipc.invoke('activity:list', query),
    summary: (target: { profileId?: string; characterId?: string }) =>
      ipc.invoke('activity:summary', target),
    onAppended: (listener: (event: unknown) => void) =>
      ipc.on('activity:appended', (_e, data) => listener(data)),
  },

  store: {
    snapshot: () => ipc.invoke('store:snapshot'),
    purchase: (itemId: string, quantity = 1) => ipc.invoke('store:purchase', { itemId, quantity }),
    syncInstalled: (installedCounts: Record<string, number>) =>
      ipc.invoke('store:syncInstalled', { installedCounts }),
  },

  prefs: {
    get: () => ipc.invoke('prefs:get'),
    update: (patch: unknown) => ipc.invoke('prefs:update', patch),
    resetControls: () => ipc.invoke('prefs:resetControls'),
  },

  ui: {
    getCentralState: () => ipc.invoke('ui:centralState'),
    closeCentral: () => ipc.invoke('ui:centralClose'),
    onCentralStateChanged: (listener: (state: unknown) => void) =>
      ipc.on('ui:centralState', (_e, state) => listener(state)),
  },

  // ========================================
  // System
  // ========================================
  desktop: {
    diagnostics: () => ipc.invoke('desktop:diagnostics'),
    openLogsFolder: () => ipc.invoke('desktop:openLogsFolder'),
    openDataFolder: () => ipc.invoke('desktop:openDataFolder'),
    openWorkspaceFolder: () => ipc.invoke('desktop:openWorkspaceFolder'),
    restartGodot: () => ipc.invoke('desktop:restartGodot'),
    externalApps: () => ipc.invoke('desktop:externalApps'),
    openExternalApp: (appId: string) => ipc.invoke('desktop:openExternalApp', appId),
    onGodotStatus: (listener: (status: unknown) => void) =>
      ipc.on('system:godotStatus', (_e, status) => listener(status)),
  },

  workspace: {
    info: () => ipc.invoke('workspace:info'),
    move: () => ipc.invoke('workspace:move'),
    openLibrary: () => ipc.invoke('workspace:openLibrary'),
    chooseProgramsDir: () => ipc.invoke('workspace:chooseProgramsDir'),
  },

  dependencies: {
    list: () => ipc.invoke('dependencies:list'),
    install: (id: string) => ipc.invoke('dependencies:install', id),
    openPage: (id: string) => ipc.invoke('dependencies:openPage', id),
    locate: (id: string) => ipc.invoke('dependencies:locate', id),
  },

  permissions: {
    list: () => ipc.invoke('permissions:list'),
    update: (agentId: string, update: unknown) => ipc.invoke('permissions:update', agentId, update),
    history: (opts?: { agentId?: string; limit?: number }) =>
      ipc.invoke('permissions:history', opts ?? {}),
    pickFolder: () => ipc.invoke('permissions:pickFolder'),
    pendingApprovals: () => ipc.invoke('permissions:pendingApprovals'),
  },

  updates: {
    status: () => ipc.invoke('update:status'),
    check: () => ipc.invoke('update:check'),
    download: () => ipc.invoke('update:download'),
    blockers: () => ipc.invoke('update:blockers'),
    install: (force = false) => ipc.invoke('update:install', { force }),
    postpone: (hours: number) => ipc.invoke('update:postpone', hours),
    skip: (version: string) => ipc.invoke('update:skip', version),
    setPreferences: (patch: unknown) => ipc.invoke('update:setPreferences', patch),
    onStatus: (listener: (status: unknown) => void) =>
      ipc.on('update:status', (_e, status) => listener(status)),
  },

  backups: {
    list: () => ipc.invoke('backup:list'),
    create: (opts: { label?: string; includeCredentials?: boolean }) =>
      ipc.invoke('backup:create', opts),
    validate: (id: string) => ipc.invoke('backup:validate', id),
    remove: (id: string) => ipc.invoke('backup:delete', id),
    restore: (opts: { id: string; confirm: string; restoreCredentials?: boolean }) =>
      ipc.invoke('backup:restore', opts),
    exportCopy: (id: string) => ipc.invoke('backup:export', id),
    importFolder: () => ipc.invoke('backup:import'),
    revealFolder: () => ipc.invoke('backup:revealFolder'),
    pendingRestore: () => ipc.invoke('backup:pendingRestore'),
    cancelPendingRestore: () => ipc.invoke('backup:cancelPendingRestore'),
    lastRestoreOutcome: () => ipc.invoke('backup:lastRestoreOutcome'),
    exportHistory: (opts: { format: 'json' | 'markdown'; characterId?: string }) =>
      ipc.invoke('history:export', opts),
  },

  system: {
    shutdown: () => ipc.invoke('system:shutdown'),
    restart: () => ipc.invoke('system:restart'),
    shutdownStatus: () => ipc.invoke('system:shutdownStatus'),
    openExternalApp: (
      appId: 'hermes' | 'codex' | 'antigravity' | 'lmstudio' | 'ollama' | 'claude'
    ) => ipc.invoke('system:openExternalApp', appId),
  },

  // ========================================
  // Utilities
  // ========================================
  utils: {
    // Sanitize object for logging (removes secrets)
    sanitizeForLogging: (obj: unknown) => {
      // This runs in renderer, so we can't use node:safeStorage
      // Just a basic sanitizer
      const sensitiveKeys = ['apiKey', 'token', 'secret', 'password', 'key', 'authorization'];
      const seen = new WeakSet();
      function sanitize(value: unknown): unknown {
        if (value === null || typeof value !== 'object') return value;
        if (seen.has(value)) return '[Circular]';
        seen.add(value);
        if (Array.isArray(value)) return value.map(sanitize);
        const result: Record<string, unknown> = {};
        for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
          const lowerKey = key.toLowerCase();
          if (sensitiveKeys.some(k => lowerKey.includes(k))) {
            result[key] = '[REDACTED]';
          } else {
            result[key] = sanitize(val);
          }
        }
        return result;
      }
      return sanitize(obj);
    },

    generateUUID: () =>
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      }),

    now: () => Date.now(),
  },
});

// Global Window['aiMansion'] typing lives cleanly in src/renderer/vite-env.d.ts
