/**
 * One Blueprint block: label, one line of context, status and its typed ports.
 * Kept deliberately small (spec §3): details live in the properties panel.
 */
import React, { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { BlueprintNode, BlueprintPort } from '@shared/types';
import { EDGE_STYLE, KIND_ACCENT, NODE_WIDTH, kindLabel } from './blueprint-model';

export type BlueprintFlowNode = Node<
  { node: BlueprintNode; issueCount: number; highlighted: boolean },
  'blueprint'
>;

const TONE_COLOR: Record<string, string> = {
  ok: 'var(--color-status-success)',
  info: 'var(--color-status-info)',
  warning: 'var(--color-status-warning)',
  error: 'var(--color-status-error)',
  muted: 'var(--color-status-neutral)',
};

function PortRow({
  port,
  side,
}: {
  port: BlueprintPort;
  side: 'left' | 'right';
}): React.ReactElement {
  const color = EDGE_STYLE[port.kind].stroke;
  const contracts =
    port.contracts && port.contracts.length > 0 ? port.contracts.join(', ') : undefined;
  return (
    <div
      className="bp-port"
      style={{ justifyContent: side === 'left' ? 'flex-start' : 'flex-end' }}
      title={`${port.label} — ${EDGE_STYLE[port.kind].label}${contracts ? ` (${contracts})` : ''}`}
    >
      <Handle
        id={port.id}
        type={port.direction === 'in' ? 'target' : 'source'}
        position={side === 'left' ? Position.Left : Position.Right}
        className="bp-handle"
        style={{ background: color, borderColor: color }}
      />
      <span className="bp-port__label">
        {port.label}
        {contracts && <span className="bp-port__contract"> · {contracts}</span>}
      </span>
    </div>
  );
}

function BlueprintNodeBody({ data, selected }: NodeProps<BlueprintFlowNode>): React.ReactElement {
  const { node, issueCount, highlighted } = data;
  const inputs = node.ports.filter(p => p.direction === 'in');
  const outputs = node.ports.filter(p => p.direction === 'out');
  const accent = KIND_ACCENT[node.kind];
  return (
    <div
      className={`bp-node${selected ? ' bp-node--selected' : ''}${highlighted ? ' bp-node--highlighted' : ''}`}
      style={{ width: NODE_WIDTH, ['--bp-accent' as string]: accent }}
      data-kind={node.kind}
    >
      <div className="bp-node__header">
        <span className="bp-node__kind">{node.heading ?? kindLabel(node.kind)}</span>
        {issueCount > 0 && (
          <span className="bp-node__issues" title={`${issueCount} aviso(s) de validação`}>
            {issueCount}
          </span>
        )}
      </div>
      <div className="bp-node__label" title={node.label}>
        {node.label}
      </div>
      {node.fields && node.fields.length > 0 ? (
        <dl className="bp-node__fields">
          {node.fields.map(f => (
            <React.Fragment key={f.label}>
              <dt>{f.label}</dt>
              <dd title={f.value}>{f.value}</dd>
            </React.Fragment>
          ))}
        </dl>
      ) : (
        node.subtitle && (
          <div className="bp-node__subtitle" title={node.subtitle}>
            {node.subtitle}
          </div>
        )
      )}
      {node.status && (
        <div className="bp-node__status" title={node.status.text}>
          <span
            className="bp-node__dot"
            style={{ background: TONE_COLOR[node.status.tone] }}
            aria-hidden="true"
          />
          <span>{node.status.text}</span>
        </div>
      )}
      {node.ports.length > 0 && (
        <div className="bp-node__ports">
          <div className="bp-node__col">
            {inputs.map(p => (
              <PortRow key={p.id} port={p} side="left" />
            ))}
          </div>
          <div className="bp-node__col">
            {outputs.map(p => (
              <PortRow key={p.id} port={p} side="right" />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export const BlueprintNodeView = memo(BlueprintNodeBody);
