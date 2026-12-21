/// <reference types="vite/client" />
/// <reference types="vite-plugin-electron/renderer" />

import type React from 'react';
import type {
  AgentActivityEvent,
  AgentActivityPage,
  AgentActivityQuery,
  AgentActivitySummary,
  ApprovalType,
  BlueprintApplyRequest,
  BlueprintApplyResult,
  BlueprintChangeRecord,
  BlueprintGraph,
  BlueprintLayoutUpdate,
  BlueprintScopeSummary,
  BuildingFloorCapacityView,
  GovernancePolicy,
  OrganizationVersionDiffEntry,
  OrganizationVersionSummary,
  CharacterMemoryEntryDto,
  CharacterMemoryViewDto,
  MemoryCallResult,
  BroadcastMessageResult,
  CharacterPauseResult,
  OfficeAgentPresenceView,
  OfficeProjectProgressView,
  OfficeSpaceConfig,
  PermissionProfile,
  PermissionSet,
  BackupSummary,
  BackupValidationResult,
  DiagnosticsReport,
  DependencyStatus,
  ExternalAppAvailability,
  WorkspaceLocationInfo,
  WorkspaceMoveResult,
  HistoryExportResult,
  PendingRestoreOutcome,
  RestoreRequestResult,
  UpdateInstallBlockers,
  UpdateInstallResult,
  UpdatePreferences,
  UpdateStatus,
  AgentAvailability,
  AgentPersonalityInput,
  AgentPersonalityProfile,
  AgentProviderBindingInput,
  AppPreferences,
  CentralWindowState,
  Channel,
  ChannelInput,
  ChannelKnowledgeEntry,
  ChannelKnowledgeInput,
  ChannelStatus,
  ChannelToolGrant,
  DeliverableVersion,
  Department,
  DepartmentInput,
  FarmOverviewSnapshot,
  MasterReviewSubmission,
  OrganizationalAgentInput,
  OrganizationalAgentProfile,
  OrganizationalAgentRuntimeState,
  OrganizationalRole,
  OrganizationalRoleInput,
  OrganizationMonitoringSnapshot,
  PersonalityTemplate,
  PersonalityTemplateInput,
  Project,
  ProjectInput,
  ProjectRunStartRequest,
  ProjectRunStartResult,
  PromptComparisonResult,
  PromptCompositionSnapshot,
  PromptRestoreInput,
  PromptSaveInput,
  PromptScope,
  PromptVersion,
  NativeAgentKind,
  NativeAgentStatus,
  NativeLoginState,
  NativeQuotaWindow,
  QuotaOverview,
  WorkstationPreferences,
  WorkstationSettingsView,
  QuotaRefreshResult,
  NativeSessionDetail,
  NativeSessionSummary,
  ProviderAuthActionResult,
  ProviderCatalogEntry,
  ProviderConfigInput,
  ProviderConfigRecord,
  ProviderDependentsInfo,
  ProviderModelDescriptor,
  ProviderPricingRule,
  ProviderQuotaSnapshot,
  ProviderTestResult,
  ReviewDecision,
  ReviewDecisionStatus,
  ScheduleExecutionRecord,
  ShutdownStatus,
  StoreCatalogItem,
  StoreSnapshot,
  StoreTransaction,
  StoreWallet,
  Task,
  TaskHandoff,
  UsageFilterParams,
  UsageLimitConfig,
  UsageMonitoringSummary,
  WorkSchedule,
  WorkScheduleInput,
  AgendaItem,
  AgendaItemInput,
  WorkflowAgenda,
  WorkflowDefinition,
  WorkflowInput,
  WorkflowVersion,
  WorldSimulationPreferences,
  OperationalAgentSummary,
  ActiveSessionView,
  ConversationSession,
  SendConversationMessageResult,
  OperationsIncident,
  OperationsStatusSnapshot,
  TaskContract,
} from '@shared/types';

export interface OfficePresenceSnapshot {
  serverTime: number;
  officeRoster: OfficeAgentPresenceView[];
  activeProjects: OfficeProjectProgressView[];
  officeCapacities: BuildingFloorCapacityView[];
  worldSimulation: WorldSimulationPreferences;
  officeSpace: OfficeSpaceConfig;
}

declare module '*.css' {
  const content: string;
  export default content;
}

declare module '*.png' {
  const src: string;
  export default src;
}

declare module '*.jpg' {
  const src: string;
  export default src;
}

declare module '*.svg' {
  export const ReactComponent: React.FC<React.SVGProps<SVGSVGElement>>;
  const src: string;
  export default src;
}

declare global {
  interface Window {
    aiMansion: {
      version: string;
      platform: string;
      characters: {
        list: () => Promise<unknown[]>;
        get: (id: string) => Promise<unknown>;
        create: (data: unknown) => Promise<unknown>;
        update: (id: string, data: unknown) => Promise<unknown>;
        delete: (id: string) => Promise<boolean>;
        pause: (
          id: string,
          reason?: string
        ) => Promise<CharacterPauseResult | { ok: false; error: string }>;
        resume: (id: string) => Promise<CharacterPauseResult | { ok: false; error: string }>;
        listPaused: () => Promise<string[] | { ok: false; error: string }>;
        broadcast: (
          characterIds: string[],
          content: string
        ) => Promise<BroadcastMessageResult | { ok: false; error: string }>;
      };
      memory: {
        view: (characterId: string) => Promise<MemoryCallResult<CharacterMemoryViewDto>>;
        add: (
          characterId: string,
          input: { content: string; tags?: string[]; visibility?: 'private' | 'shared' }
        ) => Promise<MemoryCallResult<CharacterMemoryEntryDto>>;
        update: (
          characterId: string,
          id: string,
          patch: { content?: string; tags?: string[]; visibility?: 'private' | 'shared' }
        ) => Promise<MemoryCallResult<CharacterMemoryEntryDto>>;
        delete: (characterId: string, id: string) => Promise<MemoryCallResult<boolean>>;
      };
      agents: {
        list: () => Promise<unknown[]>;
        get: (id: string) => Promise<unknown>;
        health: (id: string) => Promise<unknown>;
        sendMessage: (
          sessionId: string,
          message: string,
          options?: unknown,
          adapterId?: string
        ) => Promise<{
          success: boolean;
          traceId: string;
          runId?: string;
          streamingSupported?: boolean;
          eventsCount?: number;
          error?: string;
        }>;
        resolveApproval: (
          approvalId: string,
          decision: 'approve' | 'reject' | 'approve_always',
          reason?: string
        ) => Promise<unknown>;
        cancelTurn: (sessionId: string) => Promise<{
          success: boolean;
          status: 'cancelled' | 'unsupported' | 'failed' | 'already_completed';
          message: string;
          error?: string;
        }>;
        reconnect: (id: string) => Promise<{ success: boolean; healthy?: boolean; error?: string }>;
        configureHermes: (payload: {
          baseURL: string;
          apiKey?: string;
          enabled: boolean;
        }) => Promise<{ success: boolean; error?: string }>;
        configureCodex: (payload: {
          binaryPath?: string;
          codexHome?: string;
          defaultModel?: string;
          approvalPolicy?: 'untrusted' | 'on-request' | 'never';
          sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access';
          enabled: boolean;
        }) => Promise<{ success: boolean; error?: string }>;
        configureLocalLLM: (payload: {
          provider: 'ollama' | 'lmstudio';
          baseURL: string;
          defaultModel: string;
          enabled: boolean;
          keepAlive?: string | number;
        }) => Promise<{ success: boolean; error?: string }>;
        listLocalModels: (payload: {
          provider: 'ollama' | 'lmstudio';
          baseURL?: string;
        }) => Promise<{ success: boolean; models: unknown[]; resources?: unknown; error?: string }>;
        onEvent: (listener: (event: unknown) => void) => () => void;
      };
      approvals: {
        onRequest: (listener: (request: unknown) => void) => () => void;
        onResolved: (listener: (resolution: unknown) => void) => () => void;
      };
      sessions: {
        create: (config: unknown) => Promise<string>;
        close: (sessionId: string) => Promise<boolean>;
      };
      tasks: {
        list: () => Promise<unknown[]>;
        create: (data: unknown) => Promise<unknown>;
        update: (id: string, data: unknown) => Promise<unknown>;
        cancel: (id: string) => Promise<boolean>;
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
        }) => Promise<{
          rootGroupId: string;
          plannerSource: 'hermes' | 'capability_fallback';
          summary: string;
          tasks: unknown[];
        }>;
        run: (taskId: string) => Promise<unknown>;
        reassign: (taskId: string, agentId: string) => Promise<unknown>;
        review: (
          taskId: string,
          decision: 'approve' | 'reject' | 'request_revision',
          notes?: string
        ) => Promise<unknown>;
        status: () => Promise<unknown>;
        listExecutions: (taskId?: string) => Promise<unknown[]>;
        listMessages: (taskId?: string) => Promise<unknown[]>;
        listValidations: (taskId?: string) => Promise<unknown[]>;
        onOrchestrationEvent: (listener: (event: unknown) => void) => () => void;
        operationsStatus: () => Promise<OperationsStatusSnapshot | null>;
        listOperationsIncidents: () => Promise<OperationsIncident[]>;
        getTaskContract: (taskId: string) => Promise<TaskContract | null>;
        approveOperationsIncident: (incidentId: string) => Promise<OperationsIncident | null>;
        onOperationsIncident: (listener: (incident: unknown) => void) => () => void;
      };
      blueprint: {
        listScopes: () => Promise<BlueprintScopeSummary[]>;
        getGraph: (scopeId: string, departmentId?: string) => Promise<BlueprintGraph>;
        getWorkflowGraph: (scopeId: string, workflowId: string) => Promise<BlueprintGraph>;
        apply: (request: BlueprintApplyRequest) => Promise<BlueprintApplyResult>;
        saveLayout: (update: BlueprintLayoutUpdate) => Promise<void>;
        listVersions: (scopeId: string, limit?: number) => Promise<OrganizationVersionSummary[]>;
        diffVersions: (
          scopeId: string,
          fromVersionId: string,
          toVersionId?: string
        ) => Promise<OrganizationVersionDiffEntry[]>;
        restoreVersion: (scopeId: string, versionId: string) => Promise<BlueprintApplyResult>;
        listChanges: (
          scopeId: string,
          filter?: { batchId?: string; actorType?: 'master' | 'ai'; limit?: number }
        ) => Promise<BlueprintChangeRecord[]>;
        revert: (scopeId: string, batchId: string) => Promise<BlueprintApplyResult>;
        getPolicy: (scopeId: string) => Promise<GovernancePolicy>;
        savePolicy: (
          input: Partial<GovernancePolicy> & { scopeId: string }
        ) => Promise<GovernancePolicy>;
      };
      org: {
        getMonitoring: () => Promise<OrganizationMonitoringSnapshot>;
        getOfficePresence: () => Promise<OfficePresenceSnapshot>;
        getOfficeCapacities: () => Promise<BuildingFloorCapacityView[]>;
        updateOfficeSpace: (config: OfficeSpaceConfig) => Promise<OfficeSpaceConfig>;
        assignWorkstation: (
          profileId: string,
          workstationId: string | null
        ) => Promise<OrganizationalAgentProfile>;
        autoAssignWorkstations: (channelId?: string) => Promise<OrganizationalAgentProfile[]>;
        listDepartments: (includeInactive?: boolean) => Promise<Department[]>;
        saveDepartment: (input: DepartmentInput) => Promise<Department>;
        setDepartmentActive: (id: string, active: boolean) => Promise<Department>;
        deleteDepartment: (id: string) => Promise<boolean>;

        listRoles: (includeInactive?: boolean) => Promise<OrganizationalRole[]>;
        saveRole: (input: OrganizationalRoleInput) => Promise<OrganizationalRole>;
        setRoleActive: (id: string, active: boolean) => Promise<OrganizationalRole>;
        cloneRole: (id: string, newName?: string) => Promise<OrganizationalRole>;
        deleteRole: (id: string) => Promise<boolean>;

        listAgents: (includeInactive?: boolean) => Promise<OrganizationalAgentProfile[]>;
        listAgentStates: () => Promise<OrganizationalAgentRuntimeState[]>;
        saveAgent: (input: OrganizationalAgentInput) => Promise<OrganizationalAgentProfile>;
        setAgentAvailability: (
          id: string,
          availability: AgentAvailability
        ) => Promise<OrganizationalAgentProfile>;
        setAgentActive: (id: string, active: boolean) => Promise<OrganizationalAgentProfile>;
        deleteAgent: (id: string) => Promise<boolean>;

        listPromptVersions: (scope?: PromptScope, targetId?: string) => Promise<PromptVersion[]>;
        savePromptVersion: (input: PromptSaveInput) => Promise<PromptVersion>;
        restorePromptVersion: (input: PromptRestoreInput) => Promise<PromptVersion>;
        comparePromptVersions: (
          fromVersionId: string,
          toVersionId: string
        ) => Promise<PromptComparisonResult>;
        previewPromptComposition: (payload: {
          profileId?: string;
          departmentId?: string;
          roleId?: string;
          taskInstructions?: string;
        }) => Promise<PromptCompositionSnapshot>;
        getTaskPromptSnapshot: (taskId: string) => Promise<PromptCompositionSnapshot | null>;

        listWorkflows: (includeInactive?: boolean) => Promise<WorkflowDefinition[]>;
        saveWorkflow: (input: WorkflowInput) => Promise<WorkflowDefinition>;
        cloneWorkflowTemplate: (
          templateId: string,
          overrides?: { name?: string; departmentId?: string; isTemplate?: boolean }
        ) => Promise<WorkflowDefinition>;
        listWorkflowVersions: (workflowId: string) => Promise<WorkflowVersion[]>;
        setWorkflowActive: (id: string, active: boolean) => Promise<WorkflowDefinition>;

        listProjects: () => Promise<Project[]>;
        saveProject: (input: ProjectInput) => Promise<Project>;
        startProjectWorkflow: (req: ProjectRunStartRequest) => Promise<ProjectRunStartResult>;

        listHandoffs: (filter?: {
          projectId?: string;
          workflowRunId?: string;
          taskId?: string;
        }) => Promise<TaskHandoff[]>;
        listDeliverables: (filter?: {
          projectId?: string;
          workflowRunId?: string;
          taskId?: string;
        }) => Promise<DeliverableVersion[]>;
        listReviews: (filter?: {
          projectId?: string;
          workflowRunId?: string;
          taskId?: string;
          decision?: ReviewDecisionStatus;
        }) => Promise<ReviewDecision[]>;
        submitMasterReview: (submission: MasterReviewSubmission) => Promise<Task | null>;

        reassignTaskProfile: (taskId: string, profileId: string) => Promise<Task | null>;
        pauseTask: (taskId: string) => Promise<Task | null>;
        resumeTask: (taskId: string) => Promise<Task | null>;
        resumeWorkflow: (workflowRunId: string) => Promise<Task[]>;

        listSchedules: (onlyActive?: boolean) => Promise<WorkSchedule[]>;
        listScheduleExecutions: (
          scheduleId?: string,
          limit?: number
        ) => Promise<ScheduleExecutionRecord[]>;
        saveSchedule: (input: WorkScheduleInput) => Promise<WorkSchedule>;
        setScheduleActive: (id: string, active: boolean) => Promise<WorkSchedule>;
        deleteSchedule: (id: string) => Promise<boolean>;
        triggerSchedule: (id: string) => Promise<ScheduleExecutionRecord>;

        listAgendas: () => Promise<WorkflowAgenda[]>;
        addAgendaItems: (workflowId: string, items: AgendaItemInput[]) => Promise<AgendaItem[]>;
        updateAgendaItem: (id: string, input: AgendaItemInput) => Promise<AgendaItem>;
        removeAgendaItem: (id: string) => Promise<boolean>;
        moveAgendaItem: (id: string, direction: 'up' | 'down') => Promise<void>;
        setAgendaEnabled: (workflowId: string, enabled: boolean) => Promise<void>;
        startNextAgendaItem: (workflowId: string) => Promise<AgendaItem>;
      };
      farm: {
        listChannels: (includeArchived?: boolean) => Promise<Channel[]>;
        getChannel: (channelId: string) => Promise<Channel>;
        saveChannel: (input: ChannelInput) => Promise<Channel>;
        setChannelStatus: (channelId: string, status: ChannelStatus) => Promise<Channel>;
        getOverview: () => Promise<FarmOverviewSnapshot>;
        openChannelContent: (
          channelId: string,
          reason: string
        ) => Promise<{
          channel: Channel;
          projects: Project[];
          tasks: Task[];
          deliverables: DeliverableVersion[];
          knowledge: ChannelKnowledgeEntry[];
        }>;
        listTeam: (channelId: string) => Promise<OrganizationalAgentProfile[]>;
        createAgent: (
          channelId: string,
          input: Omit<OrganizationalAgentInput, 'channelId'>
        ) => Promise<OrganizationalAgentProfile>;
        duplicateAgent: (
          channelId: string,
          profileId: string,
          name: string,
          targetChannelId?: string
        ) => Promise<OrganizationalAgentProfile>;
        grantAccount: (channelId: string, providerConfigId: string) => Promise<void>;
        revokeAccount: (channelId: string, providerConfigId: string) => Promise<boolean>;
        listTools: (
          channelId: string
        ) => Promise<Array<{ toolId: string; name: string; capability: string; enabled: boolean }>>;
        setToolGrant: (
          channelId: string,
          toolId: string,
          enabled: boolean,
          config?: Record<string, string | number | boolean>
        ) => Promise<ChannelToolGrant>;
        probeTools: () => Promise<
          Array<{
            toolId: string;
            state:
              | 'available'
              | 'missing'
              | 'not_configured'
              | 'needs_credential'
              | 'unsupported_platform'
              | 'error';
            version?: string;
            path?: string;
            detail: string;
            checkedAt: number;
          }>
        >;
        getToolPaths: () => Promise<{ ffmpegDir: string; artcraftDir: string }>;
        /** Opens the dedicated Chrome profile for the Master to sign in to Google; resolves on close */
        openImageLogin: () => Promise<{ closed: boolean }>;
        imageStatus: () => Promise<{ state: 'ready' | 'signed_out' | 'challenge' | 'unknown' }>;
        setToolPaths: (input: {
          ffmpegDir?: string;
          artcraftDir?: string;
        }) => Promise<{ ffmpegDir: string; artcraftDir: string }>;
        missingPipelineRoles: (channelId: string) => Promise<string[]>;
        createPipeline: (channelId: string, name?: string) => Promise<WorkflowDefinition>;
        startProduction: (
          channelId: string,
          name: string,
          objective: string,
          workflowId: string
        ) => Promise<ProjectRunStartResult>;
        listKnowledge: (channelId: string) => Promise<ChannelKnowledgeEntry[]>;
        saveKnowledge: (
          channelId: string,
          input: ChannelKnowledgeInput
        ) => Promise<ChannelKnowledgeEntry>;
      };
      conversations: {
        list: (characterId: string, limit?: number, sessionId?: string) => Promise<unknown[]>;
        append: (entry: unknown) => Promise<unknown>;
        update: (characterId: string, messageId: string, patch: unknown) => Promise<unknown>;
        clear: (characterId: string) => Promise<number>;
      };
      logs: {
        list: (limit?: number) => Promise<unknown[]>;
      };
      config: {
        get: () => Promise<unknown>;
        set: (key: string, value: unknown) => Promise<boolean>;
      };
      vn: {
        open: (data: { characterId: string; sessionId: string }) => void;
        close: () => void;
        sendMessage: (data: unknown) => void;
        readAttachmentPreview: (payload: {
          path: string;
          expectedStatus?: string;
        }) => Promise<unknown>;
        onOpened: (listener: (data: unknown) => void) => () => void;
        onClosed: (listener: () => void) => () => void;
        onMessage: (listener: (data: unknown) => void) => () => void;
      };
      world: {
        onCharacterMoved: (listener: (data: unknown) => void) => () => void;
        onCharacterStateChanged: (listener: (data: unknown) => void) => () => void;
        sendCharacterMoved: (data: unknown) => void;
        sendCharacterStateChanged: (data: unknown) => void;
      };
      usage: {
        list: () => Promise<unknown>;
        aggregate: (groupBy?: 'model' | 'agent' | 'session') => Promise<unknown>;
        summary: (filters?: UsageFilterParams) => Promise<UsageMonitoringSummary>;
        saveLimit: (
          input: Partial<UsageLimitConfig> & {
            scopeType: UsageLimitConfig['scopeType'];
            targetId: string;
          }
        ) => Promise<UsageLimitConfig>;
        deleteLimit: (id: string) => Promise<boolean>;
        grantOverride: (limitId: string, durationMs?: number) => Promise<UsageLimitConfig | null>;
        savePricing: (input: {
          id?: string;
          providerId: string;
          modelPattern: string;
          inputPer1mUsd: number;
          outputPer1mUsd: number;
        }) => Promise<ProviderPricingRule>;
      };
      personalities: {
        list: () => Promise<AgentPersonalityProfile[]>;
        get: (lookup: {
          id?: string;
          agentProfileId?: string;
          characterId?: string;
        }) => Promise<AgentPersonalityProfile>;
        save: (input: AgentPersonalityInput) => Promise<AgentPersonalityProfile>;
        listTemplates: () => Promise<PersonalityTemplate[]>;
        saveTemplate: (input: PersonalityTemplateInput) => Promise<PersonalityTemplate>;
        deleteTemplate: (id: string) => Promise<boolean>;
      };
      providers: {
        catalog: () => Promise<ProviderCatalogEntry[]>;
        list: () => Promise<ProviderConfigRecord[]>;
        save: (input: ProviderConfigInput) => Promise<ProviderConfigRecord>;
        dependents: (id: string) => Promise<ProviderDependentsInfo>;
        delete: (id: string, force?: boolean) => Promise<boolean>;
        test: (id: string) => Promise<ProviderTestResult>;
        clearKey: (id: string) => Promise<ProviderConfigRecord>;
        refreshModels: (id: string) => Promise<ProviderModelDescriptor[]>;
        listModels: () => Promise<ProviderModelDescriptor[]>;
        refreshQuota: (id: string) => Promise<ProviderQuotaSnapshot>;
        refreshAll: () => Promise<ProviderConfigRecord[]>;
        authFlow: (id: string) => Promise<ProviderAuthActionResult>;
        bindAgent: (input: AgentProviderBindingInput) => Promise<{ ok: boolean }>;
      };
      nativeAgents: {
        list: () => Promise<NativeAgentStatus[]>;
        authorize: (kind: NativeAgentKind) => Promise<NativeAgentStatus>;
        revoke: (kind: NativeAgentKind) => Promise<NativeAgentStatus>;
        login: (kind: NativeAgentKind) => Promise<NativeLoginState>;
        submitLoginCode: (kind: NativeAgentKind, code: string) => Promise<void>;
        openLoginPage: (kind: NativeAgentKind) => Promise<void>;
        install: (kind: NativeAgentKind) => Promise<NativeAgentStatus>;
        quota: (kind: NativeAgentKind) => Promise<NativeQuotaWindow[]>;
        sessions: (kind: NativeAgentKind) => Promise<NativeSessionSummary[]>;
        inspectSession: (kind: NativeAgentKind, id: string) => Promise<NativeSessionDetail>;
        continueSession: (
          kind: NativeAgentKind,
          id: string,
          copy?: boolean
        ) => Promise<ConversationSession>;
        cancelLogin: (kind: NativeAgentKind) => Promise<void>;
        onLoginState: (listener: (state: NativeLoginState) => void) => () => void;
      };
      quotas: {
        overview: () => Promise<QuotaOverview>;
        refresh: (accountKey: string) => Promise<QuotaRefreshResult>;
        refreshAll: () => Promise<QuotaRefreshResult[]>;
        onUpdated: (listener: (overview: QuotaOverview) => void) => () => void;
      };
      workstations: {
        settings: () => Promise<WorkstationSettingsView>;
        updatePreferences: (
          patch: Partial<WorkstationPreferences>
        ) => Promise<WorkstationSettingsView>;
        syncWallpaperEngine: () => Promise<WorkstationSettingsView>;
        refreshLocal: () => Promise<WorkstationSettingsView>;
        redistribute: () => Promise<WorkstationSettingsView>;
        restoreDefaults: () => Promise<WorkstationSettingsView>;
        stopCapture: () => Promise<WorkstationSettingsView>;
        openLocalFolder: () => Promise<boolean>;
      };
      activity: {
        list: (query?: AgentActivityQuery) => Promise<AgentActivityPage>;
        summary: (target: {
          profileId?: string;
          characterId?: string;
        }) => Promise<AgentActivitySummary | null>;
        onAppended: (listener: (event: AgentActivityEvent) => void) => () => void;
      };
      agentChat: {
        agents: () => Promise<OperationalAgentSummary[]>;
        sessions: (characterId?: string) => Promise<ConversationSession[]>;
        createSession: (input: {
          characterId: string;
          title?: string;
          agentProfileId?: string;
        }) => Promise<ConversationSession>;
        setAgent: (
          sessionId: string,
          agentProfileId: string | null
        ) => Promise<ConversationSession>;
        send: (sessionId: string, content: string) => Promise<SendConversationMessageResult>;
        cancel: (sessionId: string) => Promise<{ status: string; message?: string }>;
        messages: (sessionId: string) => Promise<
          Array<{
            id: string;
            role: string;
            content: string;
            status?: string;
            timestamp: number;
            metadata?: Record<string, unknown>;
          }>
        >;
        activeSessions: () => Promise<ActiveSessionView[]>;
        onSessionState: (listener: (event: { session: ActiveSessionView }) => void) => () => void;
        locateInWorld: (input: {
          sessionId?: string;
          characterId?: string;
          agentId?: string;
          mode?: 'focus' | 'teleport';
        }) => Promise<{ ok: boolean; deliveredClients: number; message: string }>;
      };
      store: {
        snapshot: () => Promise<StoreSnapshot>;
        purchase: (
          itemId: string,
          quantity?: number
        ) => Promise<{
          wallet: StoreWallet;
          item: StoreCatalogItem;
          transaction: StoreTransaction;
        }>;
        syncInstalled: (installedCounts: Record<string, number>) => Promise<StoreSnapshot>;
      };
      prefs: {
        get: () => Promise<AppPreferences>;
        update: (patch: unknown) => Promise<AppPreferences>;
        resetControls: () => Promise<AppPreferences>;
      };
      ui: {
        getCentralState: () => Promise<CentralWindowState>;
        closeCentral: () => Promise<CentralWindowState>;
        onCentralStateChanged: (listener: (state: CentralWindowState) => void) => () => void;
      };
      system: {
        shutdown: () => Promise<void>;
        restart: () => Promise<void>;
        shutdownStatus: () => Promise<ShutdownStatus>;
        openExternalApp: (
          appId: 'hermes' | 'codex' | 'antigravity' | 'lmstudio' | 'ollama' | 'claude'
        ) => Promise<{ success: boolean; error?: string }>;
      };
      desktop: {
        diagnostics: () => Promise<DiagnosticsReport>;
        openLogsFolder: () => Promise<string>;
        openDataFolder: () => Promise<string>;
        openWorkspaceFolder: () => Promise<string>;
        restartGodot: () => Promise<boolean>;
        externalApps: () => Promise<ExternalAppAvailability[]>;
        openExternalApp: (appId: string) => Promise<{ success: boolean; error?: string }>;
        onGodotStatus: (listener: (status: unknown) => void) => () => void;
      };
      workspace: {
        info: () => Promise<WorkspaceLocationInfo>;
        move: () => Promise<WorkspaceMoveResult>;
        openLibrary: () => Promise<string>;
        chooseProgramsDir: () => Promise<WorkspaceLocationInfo>;
      };
      dependencies: {
        list: () => Promise<DependencyStatus[]>;
        install: (id: string) => Promise<DependencyStatus>;
        openPage: (id: string) => Promise<void>;
        locate: (id: string) => Promise<DependencyStatus | null>;
      };
      permissions: {
        list: () => Promise<{
          profiles: PermissionProfile[];
          agents: Array<{ id: string; name: string; providerKind: string }>;
          workspaceRoot: string;
        }>;
        update: (
          agentId: string,
          update: Partial<PermissionSet> & { approvalRequired?: ApprovalType[] }
        ) => Promise<{ ok: boolean; profile?: PermissionProfile; errors: string[] }>;
        history: (opts?: { agentId?: string; limit?: number }) => Promise<
          Array<{
            id: string;
            component: string;
            action: string;
            agentId?: string;
            payload?: unknown;
            timestamp: number;
          }>
        >;
        pickFolder: () => Promise<string | null>;
        pendingApprovals: () => Promise<unknown[]>;
      };
      updates: {
        status: () => Promise<UpdateStatus>;
        check: () => Promise<UpdateStatus>;
        download: () => Promise<UpdateStatus>;
        blockers: () => Promise<UpdateInstallBlockers>;
        install: (force?: boolean) => Promise<UpdateInstallResult>;
        postpone: (hours: number) => Promise<UpdatePreferences>;
        skip: (version: string) => Promise<UpdatePreferences>;
        setPreferences: (patch: Partial<UpdatePreferences>) => Promise<UpdatePreferences>;
        onStatus: (listener: (status: UpdateStatus) => void) => () => void;
      };
      backups: {
        list: () => Promise<BackupSummary[]>;
        create: (opts: { label?: string; includeCredentials?: boolean }) => Promise<BackupSummary>;
        validate: (id: string) => Promise<BackupValidationResult>;
        remove: (id: string) => Promise<boolean>;
        restore: (opts: {
          id: string;
          confirm: string;
          restoreCredentials?: boolean;
        }) => Promise<RestoreRequestResult>;
        exportCopy: (
          id: string
        ) => Promise<{ ok: boolean; path?: string; error?: string; cancelled?: boolean }>;
        importFolder: () => Promise<BackupValidationResult & { cancelled?: boolean }>;
        revealFolder: () => Promise<string>;
        pendingRestore: () => Promise<boolean>;
        cancelPendingRestore: () => Promise<boolean>;
        lastRestoreOutcome: () => Promise<PendingRestoreOutcome | null>;
        exportHistory: (opts: {
          format: 'json' | 'markdown';
          characterId?: string;
        }) => Promise<HistoryExportResult & { cancelled?: boolean }>;
      };
      utils: {
        sanitizeForLogging: (obj: unknown) => unknown;
        generateUUID: () => string;
        now: () => number;
      };
    };
    showNotification: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;
    __GAME__: Phaser.Game;
  }
}

export {};
