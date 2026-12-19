/**
 * Pure model behind the Tasks flow: step states, the AI responsible for each step, the current
 * step of a production and a compact left-to-right / right-to-left layout.
 */
import type {
  OrganizationMonitoringSnapshot,
  OrganizationalAgentRuntimeState,
  Task,
  WorkflowDefinition,
} from '@shared/types';
import type { WorkflowRun } from '@shared/utils/workflow-runs';
import type { BadgeTone } from '../../ui';

export type CanonicalTaskBucket =
  | 'pending'
  | 'assigned'
  | 'blocked'
  | 'running'
  | 'waiting_approval'
  | 'in_review'
  | 'completed'
  | 'failed'
  | 'rejected'
  | 'cancelled';

export function resolveTaskBucket(task: Task, allTasks: Map<string, Task>): CanonicalTaskBucket {
  if (task.status === 'running') return 'running';
  if (task.status === 'waiting_approval') return 'waiting_approval';
  if (task.status === 'pending' && task.metadata.inReview === true) return 'in_review';
  if (task.status === 'completed') return 'completed';
  if (task.status === 'rejected') return 'rejected';
  if (task.status === 'cancelled') return 'cancelled';
  if (task.status === 'failed') return 'failed';
  const waitingOnDeps = task.dependencies.some(
    depId => allTasks.get(depId)?.status !== 'completed'
  );
  if (
    waitingOnDeps ||
    (Array.isArray(task.metadata.blockedByDependency) &&
      task.metadata.blockedByDependency.length > 0)
  ) {
    return 'blocked';
  }
  return task.status === 'assigned' ? 'assigned' : 'pending';
}

export function getBucketTone(bucket: CanonicalTaskBucket): BadgeTone {
  switch (bucket) {
    case 'completed':
      return 'success';
    case 'running':
      return 'info';
    case 'waiting_approval':
    case 'in_review':
    case 'blocked':
      return 'warning';
    case 'failed':
    case 'rejected':
      return 'danger';
    default:
      return 'neutral';
  }
}

// ============================================================================
// Steps of one production
// ============================================================================

export interface ResponsibleAi {
  name: string;
  role?: string;
  /** Live status; only shown while the step still depends on this AI */
  status: string;
  tone: BadgeTone;
}

export interface FlowStep {
  task: Task;
  number: number;
  name: string;
  bucket: CanonicalTaskBucket;
  /** Waiting for earlier steps is the normal state of a queue, so it is not drawn as a problem */
  tone: BadgeTone;
  ai: ResponsibleAi;
  current: boolean;
}

/** Workflow order when the definition is known; otherwise dependencies first. */
export function orderRunTasks(run: WorkflowRun, workflow?: WorkflowDefinition): Task[] {
  const order = new Map((workflow?.steps ?? []).map(s => [s.key, s.orderIndex]));
  const depth = taskDepths(run.tasks);
  const rank = (t: Task): number => order.get(t.workflowStepKey ?? '') ?? Number.MAX_SAFE_INTEGER;
  return [...run.tasks].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (depth.get(a.id) ?? 0) - (depth.get(b.id) ?? 0) ||
      a.createdAt - b.createdAt
  );
}

export function describeAi(
  task: Task,
  profile: OrganizationalAgentRuntimeState | undefined
): ResponsibleAi {
  const name = profile?.profile.name ?? task.assignee ?? 'Sem IA definida';
  const role = profile?.roleName;
  if (task.status === 'running') return { name, role, status: 'Trabalhando', tone: 'info' };
  if (!profile) {
    return task.assignee
      ? { name, role, status: 'Status desconhecido', tone: 'neutral' }
      : { name, role, status: 'Escolha uma IA para esta etapa', tone: 'danger' };
  }
  if (!profile.profile.active || profile.effectiveAvailability === 'disabled')
    return { name, role, status: 'Desativada', tone: 'danger' };
  if (!profile.providerHealthy || profile.effectiveAvailability === 'offline')
    return { name, role, status: 'Desconectada', tone: 'danger' };
  if (profile.effectiveAvailability === 'busy')
    return { name, role, status: 'Ocupada em outra etapa', tone: 'warning' };
  return { name, role, status: 'Disponível', tone: 'success' };
}

const CURRENT_PRIORITY: CanonicalTaskBucket[] = [
  'running',
  'waiting_approval',
  'in_review',
  'failed',
  'rejected',
  'assigned',
  'pending',
];

export function buildFlowSteps(
  run: WorkflowRun,
  organization: OrganizationMonitoringSnapshot | null
): FlowStep[] {
  const byId = new Map(run.tasks.map(t => [t.id, t]));
  const workflow = organization?.workflows.find(w => w.id === run.workflowId);
  const profiles = new Map((organization?.agentProfiles ?? []).map(a => [a.profile.id, a]));
  const steps = orderRunTasks(run, workflow).map<FlowStep>((task, i) => {
    // A review sent back to an earlier step keeps its flag, but it is that step's turn now.
    const own = resolveTaskBucket(task, byId);
    const waits = task.dependencies.some(
      id => byId.has(id) && byId.get(id)?.status !== 'completed'
    );
    const bucket = own === 'in_review' && waits ? 'blocked' : own;
    return {
      task,
      number: i + 1,
      name:
        typeof task.metadata.stepName === 'string'
          ? task.metadata.stepName
          : (task.workflowStepKey ?? task.title),
      bucket,
      tone: bucket === 'blocked' ? 'neutral' : getBucketTone(bucket),
      ai: describeAi(task, profiles.get(task.assigneeProfileId ?? '')),
      current: false,
    };
  });
  if (run.phase !== 'active') return steps;
  // Parallel steps can be current at the same time, but only at the most urgent state.
  const state = CURRENT_PRIORITY.find(b => steps.some(s => s.bucket === b));
  return steps.map(s => ({ ...s, current: s.bucket === state }));
}

/**
 * The topic of a production. A manual start names the project "<workflow> — <date>", which says
 * nothing about the video, so the first sentence of the objective is used instead.
 */
export function runTopic(
  run: WorkflowRun,
  organization: OrganizationMonitoringSnapshot | null
): { topic: string; briefing: string } {
  const project = organization?.projects.find(p => p.id === run.projectId);
  const workflow = organization?.workflows.find(w => w.id === run.workflowId);
  const name = project?.name ?? run.tasks[0]?.title ?? 'Produção';
  const goal = run.tasks[0]?.metadata.goalTitle;
  const objective = (typeof goal === 'string' ? goal : (project?.objective ?? '')).trim();
  if (objective && workflow && name.startsWith(`${workflow.name} — `)) {
    const sentence = objective.split(/[.!?]\s|\n/)[0] ?? objective;
    const topic = sentence.length > 110 ? `${sentence.slice(0, 109).trimEnd()}…` : sentence;
    return { topic, briefing: topic === objective ? '' : objective };
  }
  const briefing = objective.startsWith(name)
    ? objective.slice(name.length).replace(/^[\s.,:;]+/, '')
    : objective;
  return { topic: name, briefing };
}

export const runTitle = (
  run: WorkflowRun,
  organization: OrganizationMonitoringSnapshot | null
): string => runTopic(run, organization).topic;

// ============================================================================
// Layout
// ============================================================================

export const STEP_WIDTH = 208;
export const STEP_HEIGHT = 116;
const GAP_X = 52;
const GAP_Y = 26;
const LINE_GAP = 56;

export interface FlowNodeLayout {
  id: string;
  x: number;
  y: number;
}

export interface FlowEdgeLayout {
  id: string;
  source: string;
  target: string;
  sourceSide: 'left' | 'right' | 'top' | 'bottom';
  targetSide: 'left' | 'right' | 'top';
}

function taskDepths(tasks: readonly Task[]): Map<string, number> {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const depth = new Map<string, number>();
  const visit = (task: Task): number => {
    const known = depth.get(task.id);
    if (known !== undefined) return known;
    depth.set(task.id, 0); // cycle guard
    const parents = task.dependencies.flatMap(id => byId.get(id) ?? []);
    const value = parents.length === 0 ? 0 : 1 + Math.max(...parents.map(visit));
    depth.set(task.id, value);
    return value;
  };
  tasks.forEach(visit);
  return depth;
}

/** Drops a→c when a→b→c already says it, so long workflows stay readable. */
function essentialEdges(tasks: readonly Task[]): Array<[string, string]> {
  const deps = new Map(tasks.map(t => [t.id, t.dependencies]));
  const reaches = (from: string, to: string, seen: Set<string>): boolean => {
    if (seen.has(from)) return false;
    seen.add(from);
    return (deps.get(from) ?? []).some(d => d === to || reaches(d, to, seen));
  };
  return tasks.flatMap(t =>
    t.dependencies
      .filter(d => deps.has(d))
      .filter(d => !t.dependencies.some(o => o !== d && reaches(o, d, new Set())))
      .map<[string, string]>(d => [d, t.id])
  );
}

interface Place {
  line: number;
  slot: number;
}

/** Arrows go around the cards, never behind them: a hidden line looks like another step's. */
function edgeSides(
  a: Place,
  b: Place,
  perLine: number
): Pick<FlowEdgeLayout, 'sourceSide' | 'targetSide'> {
  if (a.line !== b.line) {
    const sourceSide = a.slot === perLine - 1 ? 'right' : a.slot === 0 ? 'left' : 'bottom';
    return { sourceSide, targetSide: 'top' };
  }
  if (Math.abs(a.slot - b.slot) > 1) return { sourceSide: 'top', targetSide: 'top' };
  return b.slot > a.slot
    ? { sourceSide: 'right', targetSide: 'left' }
    : { sourceSide: 'left', targetSide: 'right' };
}

/**
 * Columns follow the dependencies. When they do not fit in `width`, the flow continues on the
 * next line in the opposite direction, so consecutive steps are always next to each other.
 */
export function layoutFlow(
  tasks: readonly Task[],
  width: number
): { nodes: FlowNodeLayout[]; edges: FlowEdgeLayout[]; width: number; height: number } {
  const perLine = Math.max(1, Math.floor((width + GAP_X) / (STEP_WIDTH + GAP_X)));
  const depth = taskDepths(tasks);
  const columns: Task[][] = [];
  for (const t of tasks) (columns[depth.get(t.id) ?? 0] ??= []).push(t);

  const place = new Map<string, Place>();
  const nodes: FlowNodeLayout[] = [];
  let y = 0;
  for (let start = 0; start < columns.length; start += perLine) {
    const line = start / perLine;
    const slice = columns.slice(start, start + perLine);
    slice.forEach((column, i) => {
      const slot = line % 2 === 0 ? i : perLine - 1 - i;
      column.forEach((t, row) => {
        place.set(t.id, { line, slot });
        nodes.push({
          id: t.id,
          x: slot * (STEP_WIDTH + GAP_X),
          y: y + row * (STEP_HEIGHT + GAP_Y),
        });
      });
    });
    const rows = Math.max(...slice.map(c => c.length));
    y += rows * (STEP_HEIGHT + GAP_Y) - GAP_Y + LINE_GAP;
  }

  const edges = essentialEdges(tasks).map<FlowEdgeLayout>(([source, target]) => {
    const a = place.get(source)!;
    const b = place.get(target)!;
    const sides = edgeSides(a, b, perLine);
    return { id: `${source}-${target}`, source, target, ...sides };
  });
  return {
    nodes,
    edges,
    width: Math.max(0, Math.min(perLine, columns.length) * (STEP_WIDTH + GAP_X) - GAP_X),
    height: Math.max(0, y - LINE_GAP),
  };
}

export function formatDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}
