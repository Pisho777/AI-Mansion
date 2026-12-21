/**
 * Blueprint Visual Organization — shared contracts (Main, Preload, Renderer, tests).
 *
 * The Blueprint graph is a projection of the persisted organization entities (departments,
 * roles, agents, workflows). Nodes and edges are never a second source of truth: editing the
 * graph produces `BlueprintOperation`s that the backend applies to those entities.
 * See docs/Reports/blueprint/blueprint-architecture-report.md.
 */

import type {
  DepartmentInput,
  OrganizationalAgentInput,
  OrganizationalRoleInput,
  WorkflowInput,
} from './organization';
import type { OperationsPolicyInput } from './operations';

/** 'global' = Organização principal (resources with channel_id NULL); otherwise a channel id. */
export type BlueprintScopeId = string;
export const MAIN_ORGANIZATION_SCOPE = 'global';

export type BlueprintScopeKind = 'main' | 'video_channel' | 'organization';

export interface BlueprintScopeSummary {
  scopeId: BlueprintScopeId;
  name: string;
  kind: BlueprintScopeKind;
  status: 'active' | 'paused' | 'archived';
  agentCount: number;
  departmentCount: number;
  workflowCount: number;
  version: number;
}

// ============================================================================
// Graph projection
// ============================================================================

export type BlueprintNodeKind =
  'organization' | 'orchestrator' | 'department' | 'role' | 'agent' | 'workflow' | 'step';

/** Entity kinds the backend can create/update/delete through operations. */
export type BlueprintEntityKind = 'department' | 'role' | 'agent' | 'workflow';

/**
 * Connection semantics (spec §4). `hierarchy` = who supervises whom, `membership` = belongs to a
 * department, `occupies` = holds a role, `execution` = task handoff order, `data` = information
 * flow between typed contracts.
 */
export type BlueprintEdgeKind = 'hierarchy' | 'membership' | 'occupies' | 'execution' | 'data';

export type BlueprintPortDirection = 'in' | 'out';

export interface BlueprintPort {
  /** Stable id within the node, e.g. `supervisor`, `subordinates`, `next` */
  id: string;
  direction: BlueprintPortDirection;
  kind: BlueprintEdgeKind;
  label: string;
  /** Data contracts the port produces/accepts (e.g. `research_briefing.v1`) */
  contracts?: string[];
}

export type BlueprintTone = 'ok' | 'info' | 'warning' | 'error' | 'muted';

export interface BlueprintNodeStatus {
  tone: BlueprintTone;
  text: string;
}

export interface BlueprintNodeLayout {
  x: number;
  y: number;
  width?: number;
  height?: number;
  collapsed?: boolean;
  groupKey?: string;
}

export interface BlueprintNode {
  /** `${kind}:${entityId}`; `organization:<scopeId>` for the root */
  key: string;
  kind: BlueprintNodeKind;
  entityId: string;
  label: string;
  /** One short line under the label (role, model, step type…) */
  subtitle?: string;
  status?: BlueprintNodeStatus;
  ports: BlueprintPort[];
  layout: BlueprintNodeLayout;
  /** True when the position came from the stored layout (false = auto-placed) */
  placed: boolean;
  /** Small, display-only facts; full entity data is loaded by the properties panel */
  badges?: string[];
  /** Card heading when it differs from the kind's label, e.g. CEO */
  heading?: string;
  /** Labelled lines shown on the card, e.g. Cargo / Modelo (UI-SIMPLE-01) */
  fields?: Array<{ label: string; value: string }>;
  /** Department the block sits in; being inside it is what makes the agent belong to it */
  departmentId?: string;
}

/** One tab of the organization view: the overview or one department (UI-SIMPLE-01). */
export interface BlueprintDepartmentTab {
  /** Department id, or `BLUEPRINT_NO_DEPARTMENT` for agents not placed in a department */
  id: string;
  name: string;
  members: number;
  orchestratorName?: string;
}

export const BLUEPRINT_NO_DEPARTMENT = '__sem_departamento__';

export interface BlueprintEdge {
  key: string;
  kind: BlueprintEdgeKind;
  source: string;
  sourcePort: string;
  target: string;
  targetPort: string;
  label?: string;
  /** False when the connection is persisted but semantically broken (spec §4.4) */
  valid: boolean;
  issue?: string;
}

export type BlueprintIssueSeverity = 'error' | 'warning' | 'info';

export interface BlueprintValidationIssue {
  severity: BlueprintIssueSeverity;
  code: string;
  message: string;
  nodeKey?: string;
  edgeKey?: string;
}

export interface BlueprintGraph {
  /** 'organization' = org chart graph; 'workflow' = steps of one workflow */
  view: 'organization' | 'workflow';
  scopeId: BlueprintScopeId;
  scopeName: string;
  scopeKind: BlueprintScopeKind;
  /** Workflow id when view = 'workflow' */
  workflowId?: string;
  /** Organization view: the department shown, absent for the overview (UI-SIMPLE-01) */
  departmentId?: string;
  /** Organization view: the department tabs of this organization */
  departmentTabs?: BlueprintDepartmentTab[];
  /** Current organization structure version */
  version: number;
  nodes: BlueprintNode[];
  edges: BlueprintEdge[];
  issues: BlueprintValidationIssue[];
  generatedAt: number;
}

// ============================================================================
// Operations (single write path)
// ============================================================================

export interface BlueprintNodeRef {
  nodeKey: string;
  port: string;
}

export type BlueprintOperation =
  | {
      op: 'create';
      entity: 'department';
      data: DepartmentInput;
      position?: { x: number; y: number };
    }
  | {
      op: 'create';
      entity: 'role';
      data: OrganizationalRoleInput;
      position?: { x: number; y: number };
    }
  | {
      op: 'create';
      entity: 'agent';
      data: OrganizationalAgentInput;
      position?: { x: number; y: number };
    }
  | { op: 'create'; entity: 'workflow'; data: WorkflowInput; position?: { x: number; y: number } }
  /** Shallow patch of the entity input (only the given fields change) */
  | { op: 'update'; entity: BlueprintEntityKind; id: string; patch: Record<string, unknown> }
  | { op: 'delete'; entity: BlueprintEntityKind; id: string }
  /** Upsert a full entity snapshot (used by undo/redo, revert and version restore) */
  | { op: 'restore'; entity: BlueprintEntityKind; id: string; snapshot: Record<string, unknown> }
  | { op: 'connect'; from: BlueprintNodeRef; to: BlueprintNodeRef; workflowId?: string }
  | { op: 'disconnect'; from: BlueprintNodeRef; to: BlueprintNodeRef; workflowId?: string }
  | { op: 'setOrchestrator'; agentId: string | null };

/** Who is applying a batch. The backend checks permissions; the UI never decides it. */
export type BlueprintActor =
  | { type: 'master' }
  | {
      type: 'ai';
      /** Agent profile id of the AI executing the change */
      agentProfileId: string;
      /** Who asked for it ('master' or another agent profile id) */
      requestedBy?: string;
    };

export interface BlueprintApplyRequest {
  scopeId: BlueprintScopeId;
  operations: BlueprintOperation[];
  /** Short description shown in versions and the change log */
  summary?: string;
  justification?: string;
  /** Undo/redo/revert batches must not create a new redo branch in the client */
  intent?: 'edit' | 'undo' | 'redo' | 'revert' | 'restore_version';
  /** Approval that authorized an AI batch (set by the approval flow, never by the client UI) */
  approvalId?: string;
}

export interface BlueprintChangeRecord {
  id: string;
  scopeId: BlueprintScopeId;
  versionId?: string;
  batchId: string;
  actorType: 'master' | 'ai';
  actorId: string;
  requestedBy?: string;
  entityType: BlueprintEntityKind | 'organization';
  entityId: string;
  operation: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  justification?: string;
  approvalId?: string;
  result: 'applied' | 'rejected' | 'pending_approval';
  revertedByBatchId?: string;
  createdAt: number;
}

export interface BlueprintApplyResult {
  batchId: string;
  /** New structure version (unchanged when the batch only moved nodes) */
  version: number;
  versionId?: string;
  /** Operations that undo this batch, in the order they must be applied */
  inverse: BlueprintOperation[];
  /** Entities created, by temporary index in the request */
  createdIds: Array<{ index: number; entity: BlueprintEntityKind; id: string }>;
  changes: BlueprintChangeRecord[];
  graph: BlueprintGraph;
}

export interface BlueprintLayoutUpdate {
  scopeId: BlueprintScopeId;
  /** Layout scope: the organization view or `workflow:<id>` */
  view?: string;
  positions: Array<{ nodeKey: string } & BlueprintNodeLayout>;
}

// ============================================================================
// Versions
// ============================================================================

export interface OrganizationStructureSnapshot {
  departments: Array<Record<string, unknown>>;
  roles: Array<Record<string, unknown>>;
  agents: Array<Record<string, unknown>>;
  workflows: Array<Record<string, unknown>>;
  orchestratorProfileId?: string | null;
}

export interface OrganizationVersionSummary {
  id: string;
  scopeId: BlueprintScopeId;
  version: number;
  authorType: 'master' | 'ai' | 'system';
  authorId: string;
  summary: string;
  restoredFromVersionId?: string;
  createdAt: number;
  counts: { departments: number; roles: number; agents: number; workflows: number };
}

export interface OrganizationVersionDiffEntry {
  entity: BlueprintEntityKind;
  id: string;
  name: string;
  change: 'added' | 'removed' | 'changed';
  fields?: string[];
}

// ============================================================================
// Governance (spec §7 and §8)
// ============================================================================

/** 1 disabled · 2 with approval · 3 limited · 4 advanced */
export type AutonomyMode = 'disabled' | 'with_approval' | 'limited' | 'advanced';

export type AdministrativePermission =
  | 'create_agents'
  | 'edit_agents'
  | 'delete_agents'
  | 'create_roles'
  | 'create_departments'
  | 'change_hierarchy'
  | 'create_workflows'
  | 'edit_workflows'
  | 'change_models'
  | 'request_tools'
  | 'change_permissions'
  | 'change_budget'
  | 'delete_structures'
  | 'external_actions';

export interface GovernanceBudget {
  maxTokensPerTask?: number | null;
  maxCostPerTaskUsd?: number | null;
  maxCostPerOrganizationUsd?: number | null;
  dailyCostUsd?: number | null;
  monthlyCostUsd?: number | null;
  maxAgentsCreatedPerDay?: number | null;
  maxModelCallsPerDay?: number | null;
  maxRetries?: number | null;
  maxRevisions?: number | null;
  maxDelegationDepth?: number | null;
  allowedModels?: string[];
  blockedModels?: string[];
  preferEconomicalModels?: boolean;
  fallbackPolicy?: 'none' | 'cheaper_model' | 'ask_master';
}

export interface GovernancePolicy {
  scopeId: BlueprintScopeId;
  autonomyMode: AutonomyMode;
  /** Independent permissions granted to AIs (checked in the backend, spec §7.3) */
  permissions: Partial<Record<AdministrativePermission, boolean>>;
  /** Agent profile acting as the organization's orchestrator (Blueprint node B) */
  orchestratorProfileId?: string;
  /** Per-agent override of the autonomy mode (spec §7.2, last paragraph) */
  agentOverrides?: Record<string, AutonomyMode>;
  budget: GovernanceBudget;
  /** Autonomous Operations Manager settings (OPS-AUTO); channel scopes override the global one */
  operations?: OperationsPolicyInput;
  updatedAt: number;
}

export interface GovernanceDecision {
  outcome: 'allowed' | 'needs_approval' | 'denied';
  reasons: string[];
  /** Permissions the batch needs */
  required: AdministrativePermission[];
}
