/**
 * Blueprint editor — pure model (no React, no IPC), unit-tested.
 * Undo/redo history, client-side connection pre-check, search and automatic layout.
 * The backend stays the authority: everything here only avoids a useless round trip.
 */
import type {
  BlueprintEdge,
  BlueprintGraph,
  BlueprintNode,
  BlueprintNodeKind,
  BlueprintOperation,
} from '@shared/types';
import { findConnectionRule } from '@shared/constants/blueprint';

// ============================================================================
// History
// ============================================================================

export interface HistoryEntry {
  scopeId: string;
  label: string;
  /** Operations that bring the structure to the other side of this entry */
  ops: BlueprintOperation[];
}

const MAX_HISTORY = 100;

/**
 * Undo/redo over backend batches. Undoing applies `entry.ops` (the inverse of the batch); the
 * backend answers with the inverse of that, which becomes the redo entry, and vice versa.
 */
export class BlueprintHistory {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  peekUndo(): HistoryEntry | undefined {
    return this.undoStack.at(-1);
  }
  peekRedo(): HistoryEntry | undefined {
    return this.redoStack.at(-1);
  }

  /** A new edit: remember its inverse and drop the redo branch. */
  recordEdit(entry: HistoryEntry): void {
    if (entry.ops.length === 0) return;
    this.undoStack.push(entry);
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack = [];
  }

  takeUndo(): HistoryEntry | undefined {
    return this.undoStack.pop();
  }
  takeRedo(): HistoryEntry | undefined {
    return this.redoStack.pop();
  }

  /** After an undo succeeded: its inverse is what redo will apply. */
  pushRedo(entry: HistoryEntry): void {
    if (entry.ops.length > 0) this.redoStack.push(entry);
  }
  /** After a redo succeeded: its inverse goes back to the undo stack (redo branch kept). */
  pushUndo(entry: HistoryEntry): void {
    if (entry.ops.length > 0) this.undoStack.push(entry);
  }
  /** A failed undo/redo puts the entry back so nothing is lost. */
  restoreUndo(entry: HistoryEntry): void {
    this.undoStack.push(entry);
  }
  restoreRedo(entry: HistoryEntry): void {
    this.redoStack.push(entry);
  }

  /** Switching organization: history of one scope never applies to another. */
  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

// ============================================================================
// Connections
// ============================================================================

export interface ConnectionCheck {
  ok: boolean;
  reason?: string;
}

export function checkConnection(
  graph: BlueprintGraph,
  source: string,
  sourcePort: string,
  target: string,
  targetPort: string
): ConnectionCheck {
  if (source === target) return { ok: false, reason: 'Um bloco não pode se ligar a si mesmo.' };
  const s = graph.nodes.find(n => n.key === source);
  const t = graph.nodes.find(n => n.key === target);
  if (!s || !t) return { ok: false, reason: 'Bloco não encontrado.' };
  const rule = findConnectionRule(s.kind, sourcePort, t.kind, targetPort);
  if (!rule) {
    const sp = s.ports.find(p => p.id === sourcePort)?.label ?? sourcePort;
    const tp = t.ports.find(p => p.id === targetPort)?.label ?? targetPort;
    return { ok: false, reason: `"${sp}" não pode ser ligado a "${tp}".` };
  }
  if (
    graph.edges.some(
      e =>
        e.source === source &&
        e.sourcePort === sourcePort &&
        e.target === target &&
        e.targetPort === targetPort
    )
  ) {
    return { ok: false, reason: 'Essa conexão já existe.' };
  }
  return { ok: true };
}

/** Inputs that hold a single reference (connecting again replaces the old link). */
const SINGLE_INPUTS = new Set(['supervisor', 'department', 'role', 'manager']);

export function replacedEdge(
  graph: BlueprintGraph,
  target: string,
  targetPort: string
): BlueprintEdge | undefined {
  if (!SINGLE_INPUTS.has(targetPort)) return undefined;
  return graph.edges.find(e => e.target === target && e.targetPort === targetPort);
}

export function connectOp(
  graph: BlueprintGraph,
  source: string,
  sourcePort: string,
  target: string,
  targetPort: string
): BlueprintOperation {
  return {
    op: 'connect',
    from: { nodeKey: source, port: sourcePort },
    to: { nodeKey: target, port: targetPort },
    ...(graph.view === 'workflow' && graph.workflowId ? { workflowId: graph.workflowId } : {}),
  };
}

export function disconnectOp(
  graph: BlueprintGraph,
  edge: BlueprintEdge
): BlueprintOperation | null {
  if (edge.kind === 'data') return null; // data edges follow the execution edge and role contracts
  return {
    op: 'disconnect',
    from: { nodeKey: edge.source, port: edge.sourcePort },
    to: { nodeKey: edge.target, port: edge.targetPort },
    ...(graph.view === 'workflow' && graph.workflowId ? { workflowId: graph.workflowId } : {}),
  };
}

// ============================================================================
// Search
// ============================================================================

const KIND_LABEL: Record<BlueprintNodeKind, string> = {
  organization: 'Organização',
  orchestrator: 'Orquestrador',
  department: 'Departamento',
  role: 'Cargo',
  agent: 'Agente',
  workflow: 'Workflow',
  step: 'Etapa',
};

export function kindLabel(kind: BlueprintNodeKind): string {
  return KIND_LABEL[kind];
}

function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function searchNodes(graph: BlueprintGraph, query: string): BlueprintNode[] {
  const q = fold(query.trim());
  if (!q) return [];
  return graph.nodes
    .filter(n => fold(`${n.label} ${n.subtitle ?? ''} ${KIND_LABEL[n.kind]}`).includes(q))
    .slice(0, 12);
}

// ============================================================================
// Automatic layout
// ============================================================================

export const NODE_WIDTH = 236;
const H_GAP = 64;
const V_GAP = 120;
/** Agent blocks show five ports: rows closer than this overlap. */
const AGENT_ROW = 180;

/**
 * Layered layout: organization graph by hierarchy depth (organization → orchestrator →
 * departments → members), roles on the left, workflows on the right; workflow graph by
 * execution depth. Deterministic, so "Organizar" twice gives the same picture.
 */
export function autoLayout(
  graph: BlueprintGraph
): Array<{ nodeKey: string; x: number; y: number }> {
  if (graph.view === 'workflow') {
    const depth = new Map<string, number>();
    const incoming = new Map<string, string[]>();
    for (const e of graph.edges.filter(e => e.kind === 'execution')) {
      incoming.set(e.target, [...(incoming.get(e.target) ?? []), e.source]);
    }
    const level = (key: string, trail = new Set<string>()): number => {
      const cached = depth.get(key);
      if (cached !== undefined) return cached;
      if (trail.has(key)) return 0;
      trail.add(key);
      const ins = incoming.get(key) ?? [];
      const d = ins.length === 0 ? 0 : 1 + Math.max(...ins.map(k => level(k, trail)));
      depth.set(key, d);
      return d;
    };
    const rows = new Map<number, number>();
    return graph.nodes.map(n => {
      const d = level(n.key);
      const r = rows.get(d) ?? 0;
      rows.set(d, r + 1);
      return { nodeKey: n.key, x: d * (NODE_WIDTH + H_GAP), y: r * V_GAP };
    });
  }

  const positions = new Map<string, { x: number; y: number }>();
  const org = graph.nodes.find(n => n.kind === 'organization');
  const orchestrator = graph.nodes.find(n => n.kind === 'orchestrator');
  const departments = graph.nodes.filter(n => n.kind === 'department');
  const agents = graph.nodes.filter(n => n.kind === 'agent');
  const roles = graph.nodes.filter(n => n.kind === 'role');
  const workflows = graph.nodes.filter(n => n.kind === 'workflow');
  const col = NODE_WIDTH + H_GAP;
  const width = Math.max(departments.length, 1) * col;
  const center = width / 2 - NODE_WIDTH / 2;

  if (org) positions.set(org.key, { x: center, y: 0 });
  if (orchestrator) positions.set(orchestrator.key, { x: center, y: V_GAP + 30 });

  const memberOf = new Map<string, string>();
  for (const e of graph.edges) {
    if (e.kind === 'membership' && e.sourcePort === 'members') memberOf.set(e.target, e.source);
  }
  departments.forEach((d, i) => positions.set(d.key, { x: i * col, y: 2 * V_GAP + 60 }));
  const rowsByCol = new Map<number, number>();
  for (const a of agents) {
    const dept = memberOf.get(a.key);
    const c = dept ? departments.findIndex(d => d.key === dept) : departments.length;
    const r = rowsByCol.get(c) ?? 0;
    rowsByCol.set(c, r + 1);
    positions.set(a.key, { x: c * col, y: 3 * V_GAP + 90 + r * AGENT_ROW });
  }
  roles.forEach((r, i) =>
    positions.set(r.key, { x: -col - 40, y: 2 * V_GAP + 60 + i * (V_GAP - 20) })
  );
  const right = (departments.length + (rowsByCol.has(departments.length) ? 1 : 0)) * col + 40;
  workflows.forEach((w, i) => positions.set(w.key, { x: right, y: 2 * V_GAP + 60 + i * V_GAP }));

  return graph.nodes.map(n => ({ nodeKey: n.key, ...(positions.get(n.key) ?? n.layout) }));
}

// ============================================================================
// Visual language (Mansion Noir tokens only)
// ============================================================================

export const KIND_ACCENT: Record<BlueprintNodeKind, string> = {
  organization: 'var(--color-accent-primary)',
  orchestrator: 'var(--color-accent-hover)',
  department: 'var(--color-status-info)',
  role: 'var(--color-accent-muted)',
  agent: 'var(--color-text-secondary)',
  workflow: 'var(--color-status-success)',
  step: 'var(--color-status-info)',
};

export const EDGE_STYLE: Record<
  BlueprintEdge['kind'],
  { stroke: string; dash?: string; label: string }
> = {
  hierarchy: { stroke: 'var(--color-accent-primary)', label: 'Hierarquia' },
  membership: { stroke: 'var(--color-status-info)', dash: '6 4', label: 'Pertence a' },
  occupies: { stroke: 'var(--color-accent-muted)', dash: '2 4', label: 'Ocupa cargo' },
  execution: { stroke: 'var(--color-text-secondary)', label: 'Execução' },
  data: { stroke: 'var(--color-status-success)', dash: '4 4', label: 'Dados' },
};
