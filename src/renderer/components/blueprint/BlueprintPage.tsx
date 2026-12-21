/**
 * Blueprint Visual Organization — the node editor (spec §3–§6).
 *
 * The canvas is a projection of the real organization entities: every edit becomes
 * `BlueprintOperation`s sent to `blueprint:apply`, the single write path in the main process,
 * which validates, persists in one transaction, versions and answers with the new graph and the
 * inverse batch used for undo/redo. Only node positions are layout-only data.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './blueprint.css';
import type {
  BlueprintChangeRecord,
  BlueprintGraph,
  BlueprintNode,
  BlueprintOperation,
  BlueprintScopeSummary,
  GovernancePolicy,
  OrganizationVersionDiffEntry,
  OrganizationVersionSummary,
  OrganizationalAgentInput,
  OrganizationalAgentProfile,
  WorkflowStep,
} from '@shared/types';
import { BLUEPRINT_NO_DEPARTMENT } from '@shared/types/blueprint';
import { useMansionStore } from '../../store/useMansionStore';
import { OfficeSpaceTab } from '../org/OfficeSpaceTab';
import { EMPTY_ORG_SNAPSHOT } from '../central/empty-org-snapshot';
import { groupWorkflowRuns } from '@shared/utils/workflow-runs';
import { Badge, Button, EmptyState, Modal } from '../ui';
import { BlueprintNodeView, type BlueprintFlowNode } from './BlueprintNodeView';
import { BlueprintPropertiesPanel, type BlueprintEntities } from './BlueprintPropertiesPanel';
import {
  BlueprintHistory,
  EDGE_STYLE,
  autoLayout,
  checkConnection,
  connectOp,
  disconnectOp,
  kindLabel,
  searchNodes,
} from './blueprint-model';

type Notify = (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;

/** Alignment grid: cards snap to it when dropped, still free to move in 2D. */
const BLUEPRINT_GRID = 22;
type ApplyIntent = 'edit' | 'undo' | 'redo' | 'revert' | 'restore_version';

const MAIN_SCOPE = 'global';
const nodeTypes: NodeTypes = { blueprint: BlueprintNodeView };
const EMPTY_ENTITIES: BlueprintEntities = {
  departments: [],
  roles: [],
  agents: [],
  workflows: [],
  accounts: [],
  models: [],
};

export const IconBlueprint: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="3" y="4" width="7" height="5" rx="1" />
    <rect x="14" y="15" width="7" height="5" rx="1" />
    <rect x="14" y="4" width="7" height="5" rx="1" />
    <path d="M10 6.5h4M6.5 9v5.5a3 3 0 0 0 3 3H14" />
  </svg>
);

function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  // Electron prefixes IPC errors with "Error invoking remote method '…': Error: "
  return raw.replace(/^Error invoking remote method '[^']+':\s*(\w*Error:\s*)?/, '');
}

function uniqueName(base: string, taken: string[]): string {
  const set = new Set(taken.map(n => n.toLowerCase()));
  if (!set.has(base.toLowerCase())) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base} ${i}`;
    if (!set.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} ${Date.now()}`;
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function agentInputFrom(agent: OrganizationalAgentProfile, name: string): OrganizationalAgentInput {
  return {
    name,
    channelId: agent.channelId,
    description: agent.description,
    departmentId: agent.departmentId,
    roleId: agent.roleId,
    providerAdapterId: agent.providerAdapterId,
    providerConfigId: agent.providerConfigId,
    workingDirectory: agent.workingDirectory,
    modelId: agent.modelId,
    systemPrompt: agent.systemPrompt,
    skills: agent.skills,
    tools: agent.tools,
    supervisorProfileId: agent.supervisorProfileId,
    availability: agent.availability,
  };
}

function stepInput(step: WorkflowStep): WorkflowStep {
  return { ...step };
}

interface MenuState {
  x: number;
  y: number;
  flow: { x: number; y: number };
  node?: BlueprintNode;
}

interface PendingDelete {
  node: BlueprintNode;
}

// ============================================================================
// Page
// ============================================================================

/** Free, or in production with a link to the live flow. */
const WorkflowRunBadge: React.FC<{ workflowId: string }> = ({ workflowId }) => {
  const tasks = useMansionStore(s => s.tasks);
  const openCentral = useMansionStore(s => s.openCentral);
  const run = useMemo(
    () => groupWorkflowRuns(tasks).find(r => r.workflowId === workflowId && r.phase === 'active'),
    [tasks, workflowId]
  );
  return (
    <>
      <Badge tone={run ? 'info' : 'success'}>
        {run ? `Em produção: ${run.done} de ${run.total} etapas` : 'Livre'}
      </Badge>
      <button type="button" onClick={() => openCentral('tasks')}>
        {run ? 'Acompanhar' : 'Agendar temas'}
      </button>
    </>
  );
};

export const BlueprintPage: React.FC<{ onNotification: Notify }> = props => (
  <ReactFlowProvider>
    <BlueprintEditor {...props} />
  </ReactFlowProvider>
);

const BlueprintEditor: React.FC<{ onNotification: Notify }> = ({ onNotification }) => {
  const api = window.aiMansion;
  const flow = useReactFlow();
  const characters = useMansionStore(s => s.characters);
  const openConversation = useMansionStore(s => s.openConversation);

  const [scopes, setScopes] = useState<BlueprintScopeSummary[]>([]);
  const [scopeId, setScopeId] = useState<string>(MAIN_SCOPE);
  const [workflowId, setWorkflowId] = useState<string | null>(null);
  /** Organization view tab: undefined = overview, else a department (UI-SIMPLE-01) */
  const [deptTab, setDeptTab] = useState<string | undefined>(undefined);
  const [graph, setGraph] = useState<BlueprintGraph | null>(null);
  const [entities, setEntities] = useState<BlueprintEntities>(EMPTY_ENTITIES);
  const [policy, setPolicy] = useState<GovernancePolicy | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedEdgeKey, setSelectedEdgeKey] = useState<string | null>(null);
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [search, setSearch] = useState('');
  const [showIssues, setShowIssues] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [officesOpen, setOfficesOpen] = useState(false);
  const organization = useMansionStore(s => s.organization);
  const refreshOrganization = useMansionStore(s => s.refreshOrganization);
  const [, setHistoryTick] = useState(0);
  const history = useRef(new BlueprintHistory()).current;
  const searchRef = useRef<HTMLInputElement>(null);

  const [nodes, setNodes, onNodesChange] = useNodesState<BlueprintFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const channelId = scopeId === MAIN_SCOPE ? undefined : scopeId;
  const bumpHistory = useCallback(() => setHistoryTick(t => t + 1), []);

  // --------------------------------------------------------------------------
  // Loading
  // --------------------------------------------------------------------------

  const loadEntities = useCallback(async () => {
    const [departments, roles, agents, workflows, accounts, models] = await Promise.all([
      api.org.listDepartments(true),
      api.org.listRoles(true),
      api.org.listAgents(true),
      api.org.listWorkflows(true),
      api.providers.list(),
      api.providers.listModels(),
    ]);
    setEntities({ departments, roles, agents, workflows, accounts, models });
  }, [api]);

  const loadGraph = useCallback(async () => {
    try {
      const next = workflowId
        ? await api.blueprint.getWorkflowGraph(scopeId, workflowId)
        : await api.blueprint.getGraph(scopeId, deptTab);
      setGraph(next);
      setLoadError(null);
    } catch (err) {
      setLoadError(errorText(err));
    }
  }, [api, scopeId, workflowId, deptTab]);

  const loadScopes = useCallback(async () => {
    try {
      setScopes(await api.blueprint.listScopes());
    } catch (err) {
      onNotification(`Não foi possível listar as organizações: ${errorText(err)}`, 'error');
    }
  }, [api, onNotification]);

  useEffect(() => {
    void loadScopes();
    void loadEntities().catch(err => onNotification(errorText(err), 'error'));
  }, [loadScopes, loadEntities, onNotification]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    let cancelled = false;
    api.blueprint
      .getPolicy(scopeId)
      .then(p => {
        if (!cancelled) setPolicy(p);
      })
      .catch(() => {
        if (!cancelled) setPolicy(null);
      });
    return () => {
      cancelled = true;
    };
  }, [api, scopeId]);

  // Changes made elsewhere (other screens, AI proposals approved, farm) refresh the canvas.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = api.tasks.onOrchestrationEvent((event: unknown) => {
      if ((event as { type?: string } | null)?.type !== 'organization_updated') return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void loadGraph();
        void loadEntities().catch(() => undefined);
        void loadScopes();
      }, 350);
    });
    return () => {
      if (timer) clearTimeout(timer);
      off();
    };
  }, [api, loadGraph, loadEntities, loadScopes]);

  // --------------------------------------------------------------------------
  // Graph → React Flow
  // --------------------------------------------------------------------------

  const issuesByNode = useMemo(() => {
    const map = new Map<string, number>();
    for (const issue of graph?.issues ?? []) {
      if (issue.nodeKey) map.set(issue.nodeKey, (map.get(issue.nodeKey) ?? 0) + 1);
    }
    return map;
  }, [graph]);

  useEffect(() => {
    if (!graph) return;
    setNodes(
      graph.nodes.map(n => ({
        id: n.key,
        type: 'blueprint' as const,
        position: { x: n.layout.x, y: n.layout.y },
        data: {
          node: n,
          issueCount: issuesByNode.get(n.key) ?? 0,
          highlighted: n.key === highlightKey,
        },
        selected: n.key === selectedKey,
        deletable: false,
      }))
    );
  }, [graph, issuesByNode, selectedKey, highlightKey, setNodes]);

  useEffect(() => {
    if (!graph) return;
    setEdges(
      graph.edges.map(e => {
        const style = EDGE_STYLE[e.kind];
        const stroke = e.valid ? style.stroke : 'var(--color-status-error)';
        return {
          id: e.key,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourcePort,
          targetHandle: e.targetPort,
          // Right-angle lines, like a user diagram (UI-SIMPLE-01).
          type: 'smoothstep',
          pathOptions: { borderRadius: 8 },
          selected: e.key === selectedEdgeKey,
          deletable: false,
          animated: e.kind === 'execution',
          label: e.valid ? e.label : `⚠ ${e.issue ?? 'conexão inválida'}`,
          style: {
            stroke,
            strokeWidth: e.kind === 'hierarchy' ? 2 : 1.5,
            strokeDasharray: style.dash,
          },
          markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 16, height: 16 },
        };
      })
    );
  }, [graph, selectedEdgeKey, setEdges]);

  const selectedNode = useMemo(
    () => graph?.nodes.find(n => n.key === selectedKey) ?? null,
    [graph, selectedKey]
  );

  // --------------------------------------------------------------------------
  // Writes (single path) + undo/redo
  // --------------------------------------------------------------------------

  const applyRaw = useCallback(
    async (ops: BlueprintOperation[], label: string, intent: ApplyIntent) => {
      const result = await api.blueprint.apply({
        scopeId,
        operations: ops,
        summary: label,
        intent,
      });
      // Keep the current view: the result graph is always the organization overview.
      if (workflowId ?? deptTab) await loadGraph();
      else setGraph(result.graph);
      void loadEntities().catch(() => undefined);
      void loadScopes();
      return result;
    },
    [api, scopeId, workflowId, deptTab, loadGraph, loadEntities, loadScopes]
  );

  const apply = useCallback(
    async (ops: BlueprintOperation[], label: string): Promise<boolean> => {
      if (ops.length === 0) return true;
      setBusy(true);
      try {
        const result = await applyRaw(ops, label, 'edit');
        history.recordEdit({ scopeId, label, ops: result.inverse });
        bumpHistory();
        return true;
      } catch (err) {
        onNotification(errorText(err), 'error');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [applyRaw, history, scopeId, bumpHistory, onNotification]
  );

  const undo = useCallback(async () => {
    const entry = history.takeUndo();
    if (!entry) return;
    setBusy(true);
    try {
      const result = await applyRaw(entry.ops, `Desfazer: ${entry.label}`, 'undo');
      history.pushRedo({ ...entry, ops: result.inverse });
      onNotification(`Desfeito: ${entry.label}`, 'info');
    } catch (err) {
      history.restoreUndo(entry);
      onNotification(`Não foi possível desfazer: ${errorText(err)}`, 'error');
    } finally {
      bumpHistory();
      setBusy(false);
    }
  }, [applyRaw, history, bumpHistory, onNotification]);

  const redo = useCallback(async () => {
    const entry = history.takeRedo();
    if (!entry) return;
    setBusy(true);
    try {
      const result = await applyRaw(entry.ops, `Refazer: ${entry.label}`, 'redo');
      history.pushUndo({ ...entry, ops: result.inverse });
      onNotification(`Refeito: ${entry.label}`, 'info');
    } catch (err) {
      history.restoreRedo(entry);
      onNotification(`Não foi possível refazer: ${errorText(err)}`, 'error');
    } finally {
      bumpHistory();
      setBusy(false);
    }
  }, [applyRaw, history, bumpHistory, onNotification]);

  const savePolicy = useCallback(
    async (patch: Partial<GovernancePolicy>) => {
      setBusy(true);
      try {
        setPolicy(await api.blueprint.savePolicy({ ...patch, scopeId }));
        onNotification('Governança da organização salva.', 'success');
      } catch (err) {
        onNotification(errorText(err), 'error');
      } finally {
        setBusy(false);
      }
    },
    [api, scopeId, onNotification]
  );

  const layoutView = workflowId
    ? `workflow:${workflowId}`
    : deptTab
      ? `dept:${scopeId}:${deptTab}`
      : undefined;

  const persistPositions = useCallback(
    async (positions: Array<{ nodeKey: string; x: number; y: number }>) => {
      if (positions.length === 0) return;
      setGraph(prev =>
        prev
          ? {
              ...prev,
              nodes: prev.nodes.map(n => {
                const p = positions.find(q => q.nodeKey === n.key);
                return p ? { ...n, layout: { ...n.layout, x: p.x, y: p.y }, placed: true } : n;
              }),
            }
          : prev
      );
      try {
        await api.blueprint.saveLayout({ scopeId, view: layoutView, positions });
      } catch (err) {
        onNotification(`Posição não salva: ${errorText(err)}`, 'warning');
      }
    },
    [api, scopeId, layoutView, onNotification]
  );

  // --------------------------------------------------------------------------
  // Scope / view navigation
  // --------------------------------------------------------------------------

  const switchScope = (next: string) => {
    if (next === scopeId) return;
    history.clear();
    bumpHistory();
    setScopeId(next);
    setWorkflowId(null);
    setDeptTab(undefined);
    setSelectedKey(null);
    setSelectedEdgeKey(null);
    setGraph(null);
  };

  const openWorkflow = useCallback((id: string) => {
    setWorkflowId(id);
    setSelectedKey(null);
    setSelectedEdgeKey(null);
    setGraph(null);
  }, []);

  const backToOrganization = () => {
    const wf = workflowId;
    setWorkflowId(null);
    setSelectedEdgeKey(null);
    setGraph(null);
    setSelectedKey(wf ? `workflow:${wf}` : null);
  };

  const focusNode = useCallback(
    (key: string) => {
      const node = flow.getNode(key);
      if (!node) return;
      setSelectedKey(key);
      setSelectedEdgeKey(null);
      setHighlightKey(key);
      void flow.setCenter(node.position.x + 118, node.position.y + 60, {
        zoom: 1.1,
        duration: 350,
      });
      setTimeout(() => setHighlightKey(k => (k === key ? null : k)), 1600);
    },
    [flow]
  );

  // --------------------------------------------------------------------------
  // Entity helpers
  // --------------------------------------------------------------------------

  const scopeAgents = useMemo(
    () => entities.agents.filter(a => (a.channelId ?? null) === (channelId ?? null)),
    [entities.agents, channelId]
  );
  const scopeRoles = useMemo(
    () => entities.roles.filter(r => r.active && (!r.channelId || r.channelId === channelId)),
    [entities.roles, channelId]
  );
  const currentWorkflow = useMemo(
    () => (workflowId ? entities.workflows.find(w => w.id === workflowId) : undefined),
    [entities.workflows, workflowId]
  );

  const addEntity = useCallback(
    async (
      kind: 'department' | 'role' | 'agent' | 'workflow' | 'step',
      position: { x: number; y: number }
    ) => {
      setMenu(null);
      if (kind === 'department') {
        const taken = entities.departments
          .filter(d => (d.channelId ?? null) === (channelId ?? null))
          .map(d => d.name);
        await apply(
          [
            {
              op: 'create',
              entity: 'department',
              data: { name: uniqueName('Novo departamento', taken), channelId },
              position,
            },
          ],
          'Departamento criado'
        );
      } else if (kind === 'role') {
        const taken = entities.roles
          .filter(r => (r.channelId ?? null) === (channelId ?? null))
          .map(r => r.name);
        await apply(
          [
            {
              op: 'create',
              entity: 'role',
              data: { name: uniqueName('Novo cargo', taken), channelId },
              position,
            },
          ],
          'Cargo criado'
        );
      } else if (kind === 'agent') {
        const account = entities.accounts.find(a => a.enabled);
        const name = uniqueName(
          'Novo agente',
          scopeAgents.map(a => a.name)
        );
        // Never pretend: without an account the agent is created disabled and says why.
        const inDept =
          deptTab && deptTab !== BLUEPRINT_NO_DEPARTMENT ? { departmentId: deptTab } : {};
        const data: OrganizationalAgentInput = account
          ? {
              ...inDept,
              name,
              channelId,
              providerAdapterId: account.adapterId,
              providerConfigId: account.id,
              availability: 'available',
            }
          : {
              ...inDept,
              name,
              channelId,
              providerAdapterId: 'mock',
              availability: 'disabled',
              description:
                'Sem conta de IA: escolha uma conta nas propriedades para ativar este agente.',
            };
        const ok = await apply(
          [{ op: 'create', entity: 'agent', data, position }],
          'Agente criado'
        );
        if (ok && !account) {
          onNotification(
            'Agente criado desativado: conecte uma conta de IA em Configurações de IA para ativá-lo.',
            'warning'
          );
        }
      } else if (kind === 'workflow') {
        const role = scopeRoles[0];
        if (!role) {
          onNotification(
            'Crie um cargo antes: toda etapa de workflow precisa de um responsável.',
            'warning'
          );
          return;
        }
        const taken = entities.workflows
          .filter(w => (w.channelId ?? null) === (channelId ?? null))
          .map(w => w.name);
        await apply(
          [
            {
              op: 'create',
              entity: 'workflow',
              data: {
                name: uniqueName('Novo workflow', taken),
                channelId,
                steps: [
                  {
                    key: 'etapa_1',
                    name: 'Primeira etapa',
                    orderIndex: 0,
                    assigneeType: 'role',
                    roleId: role.id,
                  },
                ],
              },
              position,
            },
          ],
          'Workflow criado'
        );
      } else if (currentWorkflow) {
        const role = scopeRoles[0];
        let n = currentWorkflow.steps.length + 1;
        while (currentWorkflow.steps.some(s => s.key === `etapa_${n}`)) n++;
        const key = `etapa_${n}`;
        const newStep = {
          key,
          name: `Etapa ${n}`,
          orderIndex: currentWorkflow.steps.length,
          assigneeType: 'role' as const,
          roleId: role?.id,
          dependsOnStepKeys: [],
        };
        const steps = [...currentWorkflow.steps.map(stepInput), newStep];
        const ok = await apply(
          [{ op: 'update', entity: 'workflow', id: currentWorkflow.id, patch: { steps } }],
          `Etapa adicionada a "${currentWorkflow.name}"`
        );
        if (ok)
          await persistPositions([{ nodeKey: `step:${currentWorkflow.id}:${key}`, ...position }]);
      }
    },
    [
      apply,
      channelId,
      currentWorkflow,
      deptTab,
      entities,
      onNotification,
      persistPositions,
      scopeAgents,
      scopeRoles,
    ]
  );

  const duplicate = useCallback(
    async (node: BlueprintNode) => {
      setMenu(null);
      const pos = { x: node.layout.x + 40, y: node.layout.y + 40 };
      if (node.kind === 'agent' || node.kind === 'orchestrator') {
        const agent = entities.agents.find(a => a.id === node.entityId);
        if (!agent) return;
        const name = uniqueName(
          `${agent.name} (cópia)`,
          scopeAgents.map(a => a.name)
        );
        await apply(
          [{ op: 'create', entity: 'agent', data: agentInputFrom(agent, name), position: pos }],
          `Agente "${agent.name}" duplicado`
        );
      } else if (node.kind === 'role') {
        const role = entities.roles.find(r => r.id === node.entityId);
        if (!role) return;
        const inScope = entities.roles
          .filter(r => (r.channelId ?? null) === (channelId ?? null))
          .map(r => r.name);
        // A library role (no organization) is customized here under the same name when free.
        const base = role.channelId ? `${role.name} (cópia)` : role.name;
        await apply(
          [
            {
              op: 'create',
              entity: 'role',
              data: {
                name: uniqueName(base, inScope),
                channelId,
                description: role.description,
                roleCategory: role.roleCategory,
                responsibilities: role.responsibilities,
                systemInstructions: role.systemInstructions,
                requiredSkills: role.requiredSkills,
                recommendedSkills: role.recommendedSkills,
                allowedTools: role.allowedTools,
                expectedInputFormat: role.expectedInputFormat,
                expectedOutputFormat: role.expectedOutputFormat,
                completionCriteria: role.completionCriteria,
                qualityCriteria: role.qualityCriteria,
                isSupervisorRole: role.isSupervisorRole,
                canReceiveTasks: role.canReceiveTasks,
                canReviewDeliverables: role.canReviewDeliverables,
              },
              position: pos,
            },
          ],
          role.channelId
            ? `Cargo "${role.name}" duplicado`
            : `Cargo "${role.name}" personalizado nesta organização`
        );
      } else if (node.kind === 'department') {
        const dept = entities.departments.find(d => d.id === node.entityId);
        if (!dept) return;
        const taken = entities.departments
          .filter(d => (d.channelId ?? null) === (channelId ?? null))
          .map(d => d.name);
        await apply(
          [
            {
              op: 'create',
              entity: 'department',
              data: {
                name: uniqueName(`${dept.name} (cópia)`, taken),
                channelId,
                description: dept.description,
              },
              position: pos,
            },
          ],
          `Departamento "${dept.name}" duplicado`
        );
      } else if (node.kind === 'workflow') {
        const wf = entities.workflows.find(w => w.id === node.entityId);
        if (!wf) return;
        const taken = entities.workflows
          .filter(w => (w.channelId ?? null) === (channelId ?? null))
          .map(w => w.name);
        await apply(
          [
            {
              op: 'create',
              entity: 'workflow',
              data: {
                name: uniqueName(`${wf.name} (cópia)`, taken),
                channelId,
                description: wf.description,
                departmentId: wf.departmentId,
                maxRevisions: wf.maxRevisions,
                steps: wf.steps.map(stepInput),
              },
              position: pos,
            },
          ],
          `Workflow "${wf.name}" duplicado`
        );
      } else {
        onNotification('Este bloco não pode ser duplicado.', 'info');
      }
    },
    [apply, channelId, entities, onNotification, scopeAgents]
  );

  const requestDelete = useCallback(
    (node: BlueprintNode) => {
      setMenu(null);
      if (node.kind === 'organization') {
        onNotification('A organização não é excluída pelo Blueprint.', 'info');
        return;
      }
      setPendingDelete({ node });
    },
    [onNotification]
  );

  const confirmDelete = async (mode: 'delete' | 'deactivate' | 'unset_orchestrator') => {
    const target = pendingDelete?.node;
    setPendingDelete(null);
    if (!target) return;
    let ok = false;
    if (mode === 'unset_orchestrator') {
      ok = await apply(
        [{ op: 'setOrchestrator', agentId: null }],
        `"${target.label}" deixou de ser o orquestrador`
      );
    } else if (target.kind === 'step' && currentWorkflow) {
      const steps = currentWorkflow.steps
        .filter(s => s.key !== target.entityId)
        .map((s, i) => ({
          ...s,
          orderIndex: i,
          dependsOnStepKeys: s.dependsOnStepKeys.filter(k => k !== target.entityId),
        }));
      if (steps.length === 0) {
        onNotification('Um workflow precisa de pelo menos uma etapa.', 'warning');
        return;
      }
      ok = await apply(
        [{ op: 'update', entity: 'workflow', id: currentWorkflow.id, patch: { steps } }],
        `Etapa "${target.label}" removida`
      );
    } else {
      const entity = target.kind === 'orchestrator' ? 'agent' : target.kind;
      if (
        entity !== 'agent' &&
        entity !== 'department' &&
        entity !== 'role' &&
        entity !== 'workflow'
      )
        return;
      ok =
        mode === 'delete' && entity !== 'workflow'
          ? await apply(
              [{ op: 'delete', entity, id: target.entityId }],
              `${kindLabel(target.kind)} "${target.label}" excluído`
            )
          : await apply(
              [{ op: 'update', entity, id: target.entityId, patch: { active: false } }],
              `${kindLabel(target.kind)} "${target.label}" desativado`
            );
    }
    if (ok && selectedKey === target.key) setSelectedKey(null);
  };

  const deleteSelectedEdge = useCallback(async () => {
    if (!graph || !selectedEdgeKey) return;
    const edge = graph.edges.find(e => e.key === selectedEdgeKey);
    if (!edge) return;
    const op = disconnectOp(graph, edge);
    if (!op) {
      onNotification(
        'Ligações de dados seguem a ordem das etapas e os contratos dos cargos; remova a ligação de execução.',
        'info'
      );
      return;
    }
    if (await apply([op], 'Conexão removida')) setSelectedEdgeKey(null);
  }, [apply, graph, selectedEdgeKey, onNotification]);

  // --------------------------------------------------------------------------
  // Agent actions
  // --------------------------------------------------------------------------

  const converse = useCallback(
    async (agent: OrganizationalAgentProfile) => {
      const presenter = agent.characterId ?? characters[0]?.id;
      if (!presenter) {
        onNotification('Nenhum personagem disponível para abrir a conversa.', 'warning');
        return;
      }
      try {
        const session = await api.agentChat.createSession({
          characterId: presenter,
          title: agent.name,
          agentProfileId: agent.id,
        });
        openConversation(session.id, presenter);
      } catch (err) {
        onNotification(`Não foi possível abrir a conversa: ${errorText(err)}`, 'error');
      }
    },
    [api, characters, openConversation, onNotification]
  );

  const locate = useCallback(
    async (agent: OrganizationalAgentProfile) => {
      try {
        const res = await api.agentChat.locateInWorld({
          characterId: agent.characterId,
          agentId: agent.id,
          mode: 'focus',
        });
        onNotification(res.message, res.ok ? 'success' : 'warning');
      } catch (err) {
        onNotification(errorText(err), 'error');
      }
    },
    [api, onNotification]
  );

  // --------------------------------------------------------------------------
  // Canvas events
  // --------------------------------------------------------------------------

  const isValidConnection = useCallback(
    (c: Connection | Edge) =>
      !!graph &&
      checkConnection(graph, c.source, c.sourceHandle ?? '', c.target, c.targetHandle ?? '').ok,
    [graph]
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (!graph) return;
      const sourcePort = c.sourceHandle ?? '';
      const targetPort = c.targetHandle ?? '';
      const check = checkConnection(graph, c.source, sourcePort, c.target, targetPort);
      if (!check.ok) {
        onNotification(check.reason ?? 'Conexão inválida.', 'warning');
        return;
      }
      void apply([connectOp(graph, c.source, sourcePort, c.target, targetPort)], 'Conexão criada');
    },
    [apply, graph, onNotification]
  );

  const organize = async () => {
    if (!graph) return;
    const positions = autoLayout(graph);
    await persistPositions(positions);
    setTimeout(() => void flow.fitView({ padding: 0.2, duration: 300 }), 50);
  };

  // --------------------------------------------------------------------------
  // Shortcuts (spec §6)
  // --------------------------------------------------------------------------

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (versionsOpen || pendingDelete) return;
      const mod = ev.ctrlKey || ev.metaKey;
      if (mod && ev.key.toLowerCase() === 'f') {
        ev.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (isTypingTarget(ev.target)) return;
      if (ev.key === 'Escape') {
        setMenu(null);
        setSelectedKey(null);
        setSelectedEdgeKey(null);
        return;
      }
      if (busy) return;
      if (mod && ev.key.toLowerCase() === 'z' && !ev.shiftKey) {
        ev.preventDefault();
        void undo();
      } else if (
        mod &&
        (ev.key.toLowerCase() === 'y' || (ev.key.toLowerCase() === 'z' && ev.shiftKey))
      ) {
        ev.preventDefault();
        void redo();
      } else if (mod && ev.key.toLowerCase() === 'd' && selectedNode) {
        ev.preventDefault();
        void duplicate(selectedNode);
      } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
        if (selectedEdgeKey) void deleteSelectedEdge();
        else if (selectedNode) requestDelete(selectedNode);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    busy,
    versionsOpen,
    pendingDelete,
    undo,
    redo,
    duplicate,
    selectedNode,
    selectedEdgeKey,
    deleteSelectedEdge,
    requestDelete,
  ]);

  // --------------------------------------------------------------------------
  // Render
  // --------------------------------------------------------------------------

  const results = graph ? searchNodes(graph, search) : [];
  const errors = graph?.issues.filter(i => i.severity === 'error').length ?? 0;
  const warnings = graph?.issues.filter(i => i.severity === 'warning').length ?? 0;
  const currentScope = scopes.find(s => s.scopeId === scopeId);

  return (
    <div className="bp-root">
      <div className="bp-toolbar">
        <div className="bp-toolbar__group">
          <select
            className="bp-select"
            aria-label="Organização"
            value={scopeId}
            onChange={e => switchScope(e.target.value)}
          >
            {scopes.length === 0 && <option value={MAIN_SCOPE}>Organização principal</option>}
            {scopes.map(s => (
              <option key={s.scopeId} value={s.scopeId}>
                {s.name}
                {s.kind === 'video_channel' ? ' · canal' : ''}
              </option>
            ))}
          </select>
          <div className="bp-breadcrumb">
            {workflowId ? (
              <>
                <button type="button" onClick={backToOrganization}>
                  {currentScope?.name ?? graph?.scopeName ?? 'Organização'}
                </button>
                <span>›</span>
                <span>{currentWorkflow?.name ?? 'Workflow'}</span>
                <WorkflowRunBadge workflowId={workflowId} />
              </>
            ) : (
              <span>Organograma · versão {graph?.version ?? '—'}</span>
            )}
          </div>
        </div>
        <div className="bp-toolbar__spacer" />
        <div className="bp-toolbar__group">
          <div className="bp-search">
            <input
              ref={searchRef}
              type="search"
              placeholder="Buscar bloco (Ctrl+F)"
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && results[0]) {
                  focusNode(results[0].key);
                  setSearch('');
                } else if (e.key === 'Escape') {
                  setSearch('');
                  (e.target as HTMLInputElement).blur();
                }
              }}
            />
            {results.length > 0 && (
              <div className="bp-search__results" role="listbox">
                {results.map((n, i) => (
                  <button
                    key={n.key}
                    type="button"
                    className="bp-search__item"
                    data-active={i === 0}
                    onClick={() => {
                      focusNode(n.key);
                      setSearch('');
                    }}
                  >
                    <span>{n.label}</span>
                    <span>{kindLabel(n.kind)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || !graph}
            onClick={() => {
              const center = flow.screenToFlowPosition({
                x: window.innerWidth / 2,
                y: window.innerHeight / 2,
              });
              void addEntity(workflowId ? 'step' : 'agent', center);
            }}
            title={
              workflowId
                ? 'Adicionar etapa'
                : 'Adicionar agente (clique direito no fundo para outros blocos)'
            }
          >
            {workflowId ? '+ Etapa' : '+ Agente'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || !history.canUndo}
            onClick={() => void undo()}
            title="Desfazer (Ctrl+Z)"
          >
            Desfazer
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || !history.canRedo}
            onClick={() => void redo()}
            title="Refazer (Ctrl+Y)"
          >
            Refazer
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || !graph}
            onClick={() => void organize()}
            title="Organizar automaticamente"
          >
            Organizar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!graph}
            onClick={() => setShowIssues(v => !v)}
            title="Problemas de validação"
          >
            {errors > 0
              ? `${errors} erro(s)`
              : warnings > 0
                ? `${warnings} aviso(s)`
                : 'Sem problemas'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setVersionsOpen(true)}
            title="Versões e histórico de alterações"
          >
            Versões
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setOfficesOpen(true)}
            title="Em que sala e andar da mansão cada departamento trabalha"
          >
            Escritórios
          </Button>
        </div>
      </div>

      {!workflowId && graph?.departmentTabs && (
        <nav className="bp-tabs" aria-label="Departamentos">
          <button
            type="button"
            className="bp-tab"
            data-active={!deptTab}
            onClick={() => {
              setDeptTab(undefined);
              setSelectedKey(null);
            }}
          >
            Visão geral
          </button>
          {graph.departmentTabs.map(t => (
            <button
              key={t.id}
              type="button"
              className="bp-tab"
              data-active={deptTab === t.id}
              title={
                t.orchestratorName ? `Orquestrador: ${t.orchestratorName}` : 'Sem orquestrador'
              }
              onClick={() => {
                setDeptTab(t.id);
                setSelectedKey(null);
              }}
            >
              {t.name}
              <span className="bp-tab__count">{t.members}</span>
            </button>
          ))}
        </nav>
      )}
      <div className="bp-body">
        <div className="bp-canvas" onClick={() => menu && setMenu(null)}>
          {loadError ? (
            <EmptyState title="Não foi possível carregar o Blueprint" subtitle={loadError} />
          ) : (
            <ReactFlow<BlueprintFlowNode, Edge>
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              isValidConnection={isValidConnection}
              onNodeClick={(_, n) => {
                setSelectedKey(n.id);
                setSelectedEdgeKey(null);
                setMenu(null);
              }}
              onNodeDoubleClick={(_, n) => {
                const bp = graph?.nodes.find(x => x.key === n.id);
                if (bp?.kind === 'workflow') openWorkflow(bp.entityId);
                if (bp?.kind === 'department' && !deptTab) setDeptTab(bp.entityId);
              }}
              onEdgeClick={(_, e) => {
                setSelectedEdgeKey(e.id);
                setSelectedKey(null);
              }}
              onPaneClick={() => {
                setSelectedKey(null);
                setSelectedEdgeKey(null);
                setMenu(null);
              }}
              onPaneContextMenu={ev => {
                ev.preventDefault();
                setMenu({
                  x: ev.clientX,
                  y: ev.clientY,
                  flow: flow.screenToFlowPosition({ x: ev.clientX, y: ev.clientY }),
                });
              }}
              onNodeContextMenu={(ev, n) => {
                ev.preventDefault();
                const bp = graph?.nodes.find(x => x.key === n.id);
                setSelectedKey(n.id);
                setMenu({ x: ev.clientX, y: ev.clientY, flow: n.position, node: bp });
              }}
              onNodeDragStop={(_, __, dragged) =>
                void persistPositions(
                  dragged.map(d => ({ nodeKey: d.id, x: d.position.x, y: d.position.y }))
                )
              }
              snapToGrid
              snapGrid={[BLUEPRINT_GRID, BLUEPRINT_GRID]}
              deleteKeyCode={null}
              selectionKeyCode="Shift"
              multiSelectionKeyCode={['Meta', 'Control']}
              fitView
              fitViewOptions={{ padding: 0.2 }}
              minZoom={0.15}
              maxZoom={2}
              proOptions={{ hideAttribution: true }}
            >
              <Background
                variant={BackgroundVariant.Dots}
                gap={BLUEPRINT_GRID}
                size={1}
                color="var(--color-border-subtle)"
              />
              <Controls showInteractive={false} position="bottom-right" />
              <MiniMap
                pannable
                zoomable
                position="top-right"
                nodeClassName={n =>
                  `bp-mini bp-mini--${(n.data as BlueprintFlowNode['data']).node.kind}`
                }
                nodeStrokeWidth={2}
              />
            </ReactFlow>
          )}

          <div className="bp-legend" aria-hidden="true">
            {(workflowId
              ? (['execution', 'data'] as const)
              : (['hierarchy', 'membership', 'occupies'] as const)
            ).map(k => (
              <span key={k}>
                <i
                  style={{
                    borderColor: EDGE_STYLE[k].stroke,
                    borderTopStyle: EDGE_STYLE[k].dash ? 'dashed' : 'solid',
                  }}
                />
                {EDGE_STYLE[k].label}
              </span>
            ))}
          </div>

          {showIssues && graph && graph.issues.length > 0 && (
            <div className="bp-issues">
              {graph.issues.map((issue, i) => (
                <button
                  key={`${issue.code}-${i}`}
                  type="button"
                  className={`bp-issue bp-issue--${issue.severity}`}
                  onClick={() => issue.nodeKey && focusNode(issue.nodeKey)}
                >
                  {issue.message}
                </button>
              ))}
            </div>
          )}

          {menu && (
            <div
              className="bp-menu"
              style={{ left: menu.x, top: menu.y }}
              onClick={e => e.stopPropagation()}
            >
              {menu.node ? (
                <NodeMenu
                  node={menu.node}
                  agent={entities.agents.find(a => a.id === menu.node?.entityId)}
                  onOpenWorkflow={id => {
                    setMenu(null);
                    openWorkflow(id);
                  }}
                  onConverse={a => {
                    setMenu(null);
                    void converse(a);
                  }}
                  onDuplicate={n => void duplicate(n)}
                  onDelete={requestDelete}
                />
              ) : (
                <>
                  <div className="bp-menu__title">Adicionar</div>
                  {workflowId ? (
                    <MenuItem label="Etapa" onClick={() => void addEntity('step', menu.flow)} />
                  ) : (
                    <>
                      <MenuItem label="Agente" onClick={() => void addEntity('agent', menu.flow)} />
                      {!deptTab && (
                        <MenuItem
                          label="Departamento"
                          onClick={() => void addEntity('department', menu.flow)}
                        />
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <aside className="bp-panel" aria-label="Propriedades">
          {graph && (
            <BlueprintPropertiesPanel
              graph={graph}
              node={selectedNode}
              entities={entities}
              policy={policy}
              channelId={channelId}
              busy={busy}
              apply={apply}
              savePolicy={savePolicy}
              openWorkflow={openWorkflow}
              converse={a => void converse(a)}
              locate={a => void locate(a)}
              onDelete={requestDelete}
              onDuplicate={n => void duplicate(n)}
            />
          )}
        </aside>
      </div>

      <DeleteModal
        pending={pendingDelete}
        onCancel={() => setPendingDelete(null)}
        onConfirm={m => void confirmDelete(m)}
      />

      <Modal
        open={officesOpen}
        title="Escritórios e andares"
        onClose={() => setOfficesOpen(false)}
        width={900}
      >
        <OfficeSpaceTab
          snapshot={organization ?? EMPTY_ORG_SNAPSHOT}
          onRefresh={refreshOrganization}
          onNotification={onNotification}
        />
      </Modal>

      <VersionsModal
        open={versionsOpen}
        scopeId={scopeId}
        onClose={() => setVersionsOpen(false)}
        onChanged={async () => {
          history.clear();
          bumpHistory();
          await loadGraph();
          await loadEntities().catch(() => undefined);
          void loadScopes();
        }}
        onNotification={onNotification}
      />
    </div>
  );
};

// ============================================================================
// Small pieces
// ============================================================================

const MenuItem: React.FC<{ label: string; onClick: () => void; hint?: string }> = ({
  label,
  onClick,
  hint,
}) => (
  <button type="button" className="bp-menu__item" onClick={onClick}>
    <span>{label}</span>
    {hint && <span style={{ color: 'var(--color-text-muted)' }}>{hint}</span>}
  </button>
);

const NodeMenu: React.FC<{
  node: BlueprintNode;
  agent?: OrganizationalAgentProfile;
  onOpenWorkflow: (id: string) => void;
  onConverse: (agent: OrganizationalAgentProfile) => void;
  onDuplicate: (node: BlueprintNode) => void;
  onDelete: (node: BlueprintNode) => void;
}> = ({ node, agent, onOpenWorkflow, onConverse, onDuplicate, onDelete }) => (
  <>
    <div className="bp-menu__title">
      {kindLabel(node.kind)} · {node.label}
    </div>
    {node.kind === 'workflow' && (
      <MenuItem label="Abrir fluxo" onClick={() => onOpenWorkflow(node.entityId)} />
    )}
    {agent && (node.kind === 'agent' || node.kind === 'orchestrator') && (
      <MenuItem label="Conversar" onClick={() => onConverse(agent)} />
    )}
    {['agent', 'orchestrator', 'role', 'department', 'workflow'].includes(node.kind) && (
      <MenuItem label="Duplicar" hint="Ctrl+D" onClick={() => onDuplicate(node)} />
    )}
    {node.kind !== 'organization' && (
      <>
        <hr />
        <MenuItem
          label={
            node.kind === 'orchestrator'
              ? 'Remover como orquestrador'
              : node.kind === 'workflow'
                ? 'Desativar'
                : 'Excluir…'
          }
          hint="Del"
          onClick={() => onDelete(node)}
        />
      </>
    )}
  </>
);

const DeleteModal: React.FC<{
  pending: PendingDelete | null;
  onCancel: () => void;
  onConfirm: (mode: 'delete' | 'deactivate' | 'unset_orchestrator') => void;
}> = ({ pending, onCancel, onConfirm }) => {
  const node = pending?.node;
  if (!node) return null;
  const isStep = node.kind === 'step';
  const isWorkflow = node.kind === 'workflow';
  const isOrchestrator = node.kind === 'orchestrator';
  return (
    <Modal open title={`${kindLabel(node.kind)}: ${node.label}`} onClose={onCancel} width={460}>
      <div
        style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 'var(--text-sm)' }}
      >
        <div style={{ color: 'var(--color-text-secondary)' }}>
          {isOrchestrator
            ? 'O agente continua existindo; a organização ficará sem orquestrador até você ligar outro.'
            : isStep
              ? 'A etapa sai do fluxo e as dependências que apontavam para ela são removidas.'
              : isWorkflow
                ? 'Workflows são desativados (o histórico de execuções é preservado). Você pode reativá-los nas propriedades.'
                : 'Excluir remove o bloco e limpa as ligações que dependiam dele. Desativar mantém tudo e apenas tira o bloco de serviço. As duas ações podem ser desfeitas (Ctrl+Z) ou revertidas em Versões.'}
        </div>
        <div className="bp-actions" style={{ justifyContent: 'flex-end' }}>
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
          {isOrchestrator ? (
            <Button size="sm" variant="danger" onClick={() => onConfirm('unset_orchestrator')}>
              Remover como orquestrador
            </Button>
          ) : isStep ? (
            <Button size="sm" variant="danger" onClick={() => onConfirm('delete')}>
              Remover etapa
            </Button>
          ) : isWorkflow ? (
            <Button size="sm" variant="danger" onClick={() => onConfirm('deactivate')}>
              Desativar
            </Button>
          ) : (
            <>
              <Button size="sm" variant="secondary" onClick={() => onConfirm('deactivate')}>
                Desativar
              </Button>
              <Button size="sm" variant="danger" onClick={() => onConfirm('delete')}>
                Excluir
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
};

const VersionsModal: React.FC<{
  open: boolean;
  scopeId: string;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onNotification: Notify;
}> = ({ open, scopeId, onClose, onChanged, onNotification }) => {
  const api = window.aiMansion;
  const [versions, setVersions] = useState<OrganizationVersionSummary[]>([]);
  const [changes, setChanges] = useState<BlueprintChangeRecord[]>([]);
  const [diff, setDiff] = useState<{
    version: number;
    entries: OrganizationVersionDiffEntry[];
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [v, c] = await Promise.all([
        api.blueprint.listVersions(scopeId, 50),
        api.blueprint.listChanges(scopeId, { limit: 300 }),
      ]);
      setVersions(v);
      setChanges(c);
    } catch (err) {
      onNotification(errorText(err), 'error');
    }
  }, [api, scopeId, onNotification]);

  useEffect(() => {
    if (open) {
      setDiff(null);
      void refresh();
    }
  }, [open, refresh]);

  const batches = useMemo(() => {
    const map = new Map<string, BlueprintChangeRecord[]>();
    for (const c of changes) map.set(c.batchId, [...(map.get(c.batchId) ?? []), c]);
    return [...map.entries()].slice(0, 40);
  }, [changes]);

  const run = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await fn();
      onNotification(success, 'success');
      await onChanged();
      await refresh();
    } catch (err) {
      onNotification(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const latest = versions[0];
  return (
    <Modal open={open} title="Versões e alterações" onClose={onClose} width={760}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 16,
          fontSize: 'var(--text-sm)',
        }}
      >
        <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="bp-menu__title">Versões da estrutura</div>
          {versions.length === 0 && (
            <div style={{ color: 'var(--color-text-muted)' }}>
              Nenhuma versão ainda: a primeira alteração cria o estado inicial.
            </div>
          )}
          {versions.map(v => (
            <div
              key={v.id}
              className="bp-issue"
              style={{ display: 'flex', flexDirection: 'column', gap: 4 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong>v{v.version}</strong>
                <span style={{ color: 'var(--color-text-muted)' }}>
                  {new Date(v.createdAt).toLocaleString()}
                </span>
              </div>
              <div>{v.summary}</div>
              <div style={{ color: 'var(--color-text-muted)' }}>
                {v.authorType === 'ai' ? 'IA' : v.authorType === 'master' ? 'Você' : 'Sistema'} ·{' '}
                {v.counts.agents} agentes · {v.counts.departments} deptos · {v.counts.workflows}{' '}
                workflows
              </div>
              {latest && v.id !== latest.id && (
                <div className="bp-actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      api.blueprint
                        .diffVersions(scopeId, v.id)
                        .then(entries => setDiff({ version: v.version, entries }))
                        .catch((err: unknown) => onNotification(errorText(err), 'error'));
                    }}
                  >
                    Comparar com a atual
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => api.blueprint.restoreVersion(scopeId, v.id),
                        `Versão ${v.version} restaurada como nova versão.`
                      )
                    }
                  >
                    Restaurar
                  </Button>
                </div>
              )}
            </div>
          ))}
          {diff && (
            <div className="bp-issue bp-issue--info">
              <strong>v{diff.version} → atual</strong>
              {diff.entries.length === 0 && <div>Sem diferenças.</div>}
              {diff.entries.map(d => (
                <div key={`${d.entity}-${d.id}`}>
                  {d.change === 'added' ? '+' : d.change === 'removed' ? '−' : '~'} {d.entity} “
                  {d.name}”{d.fields && d.fields.length > 0 ? ` (${d.fields.join(', ')})` : ''}
                </div>
              ))}
            </div>
          )}
        </section>
        <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="bp-menu__title">Log de alterações</div>
          {batches.length === 0 && (
            <div style={{ color: 'var(--color-text-muted)' }}>Nenhuma alteração registrada.</div>
          )}
          {batches.map(([batchId, list]) => {
            const first = list[0];
            if (!first) return null;
            const reverted = list.some(c => c.revertedByBatchId);
            const applied = list.every(c => c.result === 'applied');
            return (
              <div
                key={batchId}
                className={`bp-issue${applied ? '' : ' bp-issue--warning'}`}
                style={{ display: 'flex', flexDirection: 'column', gap: 4 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>
                    <Badge tone={first.actorType === 'ai' ? 'info' : 'neutral'}>
                      {first.actorType === 'ai' ? 'IA' : 'Você'}
                    </Badge>{' '}
                    {list.length} alteração(ões)
                  </span>
                  <span style={{ color: 'var(--color-text-muted)' }}>
                    {new Date(first.createdAt).toLocaleString()}
                  </span>
                </div>
                <div style={{ color: 'var(--color-text-secondary)' }}>
                  {list
                    .slice(0, 4)
                    .map(c => `${c.operation} ${c.entityType}`)
                    .join(' · ')}
                  {list.length > 4 ? ' …' : ''}
                </div>
                {first.justification && (
                  <div style={{ color: 'var(--color-text-muted)' }}>{first.justification}</div>
                )}
                {!applied && (
                  <div>
                    {first.result === 'pending_approval'
                      ? 'Aguardando aprovação'
                      : 'Recusada pela governança'}
                  </div>
                )}
                {applied && (
                  <div className="bp-actions">
                    {reverted ? (
                      <Badge tone="neutral">revertida</Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () => api.blueprint.revert(scopeId, batchId),
                            'Alteração revertida.'
                          )
                        }
                      >
                        Reverter
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </div>
    </Modal>
  );
};
