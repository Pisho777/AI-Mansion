import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './tasks-flow.css';
import type { WorkflowRun } from '@shared/utils/workflow-runs';
import { useTranslation } from '../../../i18n/useTranslation';
import { useMansionStore } from '../../../store/useMansionStore';
import { Badge, Button, PanelCard } from '../../ui';
import { TaskDetailPanel } from './TaskDetailPanel';
import { teleportToTaskAgent } from './teleport';
import {
  STEP_HEIGHT,
  STEP_WIDTH,
  buildFlowSteps,
  layoutFlow,
  runTitle,
  type FlowStep,
} from './run-flow-model';

const PADDING = 24;

type StepNode = Node<{ step: FlowStep; stateLabel: string; live: boolean }, 'step'>;

const TONE_COLOR: Record<string, string> = {
  success: 'var(--color-status-success)',
  info: 'var(--color-status-info)',
  warning: 'var(--color-status-warning)',
  danger: 'var(--color-status-error)',
  neutral: 'var(--color-status-neutral)',
};

const SIDES = [
  ['left', Position.Left],
  ['right', Position.Right],
  ['top', Position.Top],
  ['bottom', Position.Bottom],
] as const;

function StepNodeBody({ data, selected }: NodeProps<StepNode>): React.ReactElement {
  const { step, stateLabel, live } = data;
  const finished = step.bucket === 'completed' || step.bucket === 'cancelled';
  return (
    <div
      className={`tf-step${step.current ? ' tf-step--current' : ''}${selected ? ' tf-step--selected' : ''}${finished ? ' tf-step--finished' : ''}`}
      style={{
        width: STEP_WIDTH,
        height: STEP_HEIGHT,
        ['--tf-tone' as string]: TONE_COLOR[step.tone],
      }}
    >
      {SIDES.map(([id, position]) => (
        <React.Fragment key={id}>
          <Handle id={id} type="source" position={position} isConnectable={false} />
          <Handle id={id} type="target" position={position} isConnectable={false} />
        </React.Fragment>
      ))}
      <div className="tf-step__head">
        <span>Etapa {step.number}</span>
        <span className="tf-step__state">{stateLabel}</span>
      </div>
      <div className="tf-step__name" title={step.name}>
        {step.name}
      </div>
      <div className="tf-step__ai" title={step.ai.role}>
        {step.ai.name}
      </div>
      {live && !finished && (
        <div className="tf-step__status">
          <i style={{ background: TONE_COLOR[step.ai.tone] }} aria-hidden="true" />
          {step.ai.status}
        </div>
      )}
    </div>
  );
}

const nodeTypes: NodeTypes = { step: memo(StepNodeBody) };

const FlowCanvas: React.FC<{
  steps: FlowStep[];
  live: boolean;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  onTeleport?: (id: string) => void;
}> = ({ steps, live, selectedId, onSelect, onTeleport }) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const layout = useMemo(
    () =>
      layoutFlow(
        steps.map(s => s.task),
        width - PADDING * 2
      ),
    [steps, width]
  );

  const nodes = useMemo<StepNode[]>(() => {
    const byId = new Map(steps.map(s => [s.task.id, s]));
    return layout.nodes.map(n => {
      const step = byId.get(n.id)!;
      const stateLabel =
        step.bucket === 'blocked'
          ? 'Aguardando a vez'
          : (t.central.tasks.statuses[step.bucket] ?? step.bucket);
      return {
        id: n.id,
        type: 'step',
        position: { x: n.x, y: n.y },
        data: { step, live, stateLabel },
        selected: n.id === selectedId,
      };
    });
  }, [layout, steps, selectedId, live, t]);

  const edges = useMemo<Edge[]>(() => {
    const bucketOf = new Map(steps.map(s => [s.task.id, s.bucket]));
    return layout.edges.map(e => {
      const passed = bucketOf.get(e.source) === 'completed';
      const color = passed ? 'var(--color-status-success)' : 'var(--color-border-strong)';
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceSide,
        targetHandle: e.targetSide,
        type: 'smoothstep',
        animated: passed && bucketOf.get(e.target) === 'running',
        style: { stroke: color, strokeWidth: passed ? 2 : 1.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
      };
    });
  }, [layout, steps]);

  return (
    <div ref={ref} className="tf-canvas" style={{ height: layout.height + PADDING * 2 }}>
      {width > 0 && (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          viewport={{ x: Math.max(PADDING, (width - layout.width) / 2), y: PADDING, zoom: 1 }}
          onNodeClick={(_e, node) => onSelect(node.id)}
          onNodeDoubleClick={(_e, node) => onTeleport?.(node.id)}
          nodesDraggable={false}
          nodesConnectable={false}
          panOnDrag={false}
          zoomOnScroll={false}
          zoomOnPinch={false}
          zoomOnDoubleClick={false}
          preventScrolling={false}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1} />
        </ReactFlow>
      )}
    </div>
  );
};

/** One production as a Blueprint-like flow, with the details of the step the person picks. */
export const RunFlow: React.FC<{
  run: WorkflowRun;
  right?: React.ReactNode;
  onNotification?: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}> = ({ run, right, onNotification }) => {
  const { t } = useTranslation();
  const organization = useMansionStore(s => s.organization);
  const refreshOrchestration = useMansionStore(s => s.refreshOrchestration);
  const reviewTask = useMansionStore(s => s.reviewTask);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);

  const steps = useMemo(() => buildFlowSteps(run, organization), [run, organization]);
  const current = steps.filter(s => s.current);
  // Follows the current step until the person picks one.
  const selected = steps.find(s => s.task.id === pickedId) ?? current[0] ?? steps.at(-1);
  const workflowName = organization?.workflows.find(w => w.id === run.workflowId)?.name;
  const live = run.phase === 'active';
  // Steps that wait for the Master's decision; the buttons sit above the flow so they are
  // never hidden below a tall graph.
  const awaitingMaster = steps.filter(
    s =>
      s.task.status === 'waiting_approval' ||
      (s.task.reviewStatus === 'escalated' &&
        s.task.status !== 'completed' &&
        s.task.status !== 'cancelled')
  );
  const decide = (
    taskId: string,
    decision: 'approve' | 'request_revision' | 'reject',
    notes: string
  ): void => {
    setDeciding(taskId);
    void reviewTask(taskId, decision, notes).finally(() => setDeciding(null));
  };

  const pick = (id: string): void => {
    setPickedId(id);
    void refreshOrchestration(id);
  };
  const teleport = (id: string): void => {
    const step = steps.find(s => s.task.id === id);
    if (!step) return;
    void teleportToTaskAgent(step.task).then(r =>
      onNotification?.(r.message, r.ok ? 'success' : 'warning')
    );
  };

  return (
    <>
      <PanelCard title={runTitle(run, organization)} subtitle={workflowName} right={right}>
        <div className="tf-progress" aria-hidden="true">
          <span style={{ width: `${run.total ? (run.done / run.total) * 100 : 0}%` }} />
        </div>
        <div className="tf-now">
          <strong>
            {run.done} de {run.total} etapas concluídas
          </strong>
          {current.map(s => (
            <Button
              key={s.task.id}
              size="sm"
              variant="ghost"
              onClick={() => pick(s.task.id)}
              onDoubleClick={() => teleport(s.task.id)}
              title="Duplo clique: teleportar até a IA"
            >
              Agora: {s.number}. {s.name} · {s.ai.name} ·{' '}
              {s.bucket === 'running'
                ? s.ai.status
                : (t.central.tasks.statuses[s.bucket] ?? s.bucket)}
            </Button>
          ))}
        </div>
        {awaitingMaster.map(s => (
          <div key={s.task.id} className="tf-decision" role="group" aria-label="Sua decisão">
            <span>
              <strong>Sua decisão:</strong> Etapa {s.number}. {s.name}
              {s.task.reviewStatus === 'escalated' ? ` (${s.ai.name} passou para você)` : ''}
            </span>
            <div className="tf-decision__actions">
              <Button size="sm" variant="ghost" onClick={() => pick(s.task.id)}>
                Ver entrega
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={deciding === s.task.id}
                onClick={() => decide(s.task.id, 'approve', 'Aprovado na Central')}
              >
                Aprovar
              </Button>
              <Button
                size="sm"
                disabled={deciding === s.task.id}
                onClick={() => decide(s.task.id, 'request_revision', 'Revisão solicitada')}
              >
                Pedir revisão
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={deciding === s.task.id}
                onClick={() => decide(s.task.id, 'reject', 'Rejeitado na Central')}
              >
                Rejeitar
              </Button>
            </div>
          </div>
        ))}
        <ReactFlowProvider>
          <FlowCanvas
            steps={steps}
            live={live}
            selectedId={selected?.task.id}
            onSelect={pick}
            onTeleport={teleport}
          />
        </ReactFlowProvider>
      </PanelCard>
      {selected && (
        <PanelCard
          title={`Etapa ${selected.number}: ${selected.name}`}
          subtitle={
            selected.ai.role ? `${selected.ai.name} · ${selected.ai.role}` : selected.ai.name
          }
          right={live ? <Badge tone={selected.ai.tone}>{selected.ai.status}</Badge> : undefined}
        >
          <TaskDetailPanel key={selected.task.id} task={selected.task} />
        </PanelCard>
      )}
    </>
  );
};
