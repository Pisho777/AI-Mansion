import { describe, expect, it } from 'vitest';
import type { BlueprintGraph, BlueprintNode, BlueprintNodeKind } from '@shared/types';
import { NODE_PORTS, stepPorts } from '@shared/constants/blueprint';
import {
  BlueprintHistory,
  autoLayout,
  checkConnection,
  connectOp,
  disconnectOp,
  replacedEdge,
  searchNodes,
} from '../blueprint-model';

function node(kind: Exclude<BlueprintNodeKind, 'step'>, id: string, label: string): BlueprintNode {
  const prefix = kind === 'orchestrator' ? 'agent' : kind;
  return {
    key: `${prefix}:${id}`,
    kind,
    entityId: id,
    label,
    ports: NODE_PORTS[kind],
    layout: { x: 0, y: 0 },
    placed: false,
  };
}

function orgGraph(): BlueprintGraph {
  return {
    view: 'organization',
    scopeId: 'global',
    scopeName: 'Organização principal',
    scopeKind: 'main',
    version: 3,
    nodes: [
      node('organization', 'global', 'Organização principal'),
      node('orchestrator', 'boss', 'Diretora'),
      node('department', 'd1', 'Edição'),
      node('agent', 'a1', 'Roteirista'),
      node('agent', 'a2', 'Editor de Vídeo'),
      node('role', 'r1', 'Roteirista'),
      node('workflow', 'w1', 'Produção'),
    ],
    edges: [
      {
        key: 'e1',
        kind: 'hierarchy',
        source: 'agent:boss',
        sourcePort: 'subordinates',
        target: 'agent:a1',
        targetPort: 'supervisor',
        valid: true,
      },
      {
        key: 'e2',
        kind: 'membership',
        source: 'department:d1',
        sourcePort: 'members',
        target: 'agent:a2',
        targetPort: 'department',
        valid: true,
      },
    ],
    issues: [],
    generatedAt: 0,
  };
}

describe('BlueprintHistory', () => {
  it('undo then redo moves entries between stacks and a new edit drops the redo branch', () => {
    const h = new BlueprintHistory();
    const inverse = [{ op: 'delete' as const, entity: 'agent' as const, id: 'a1' }];
    h.recordEdit({ scopeId: 'global', label: 'Agente criado', ops: inverse });
    expect(h.canUndo).toBe(true);
    const undo = h.takeUndo();
    expect(undo?.ops).toEqual(inverse);
    h.pushRedo({
      scopeId: 'global',
      label: 'Agente criado',
      ops: [{ op: 'restore', entity: 'agent', id: 'a1', snapshot: {} }],
    });
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(true);
    h.recordEdit({ scopeId: 'global', label: 'Outra', ops: inverse });
    expect(h.canRedo).toBe(false);
  });

  it('ignores empty inverses, restores failed entries and clears on scope change', () => {
    const h = new BlueprintHistory();
    h.recordEdit({ scopeId: 'global', label: 'nada', ops: [] });
    expect(h.canUndo).toBe(false);
    h.recordEdit({
      scopeId: 'global',
      label: 'x',
      ops: [{ op: 'setOrchestrator', agentId: null }],
    });
    const e = h.takeUndo();
    expect(e).toBeDefined();
    if (e) h.restoreUndo(e);
    expect(h.peekUndo()?.label).toBe('x');
    h.clear();
    expect(h.canUndo || h.canRedo).toBe(false);
  });

  it('keeps at most 100 entries', () => {
    const h = new BlueprintHistory();
    for (let i = 0; i < 130; i++)
      h.recordEdit({
        scopeId: 'g',
        label: String(i),
        ops: [{ op: 'setOrchestrator', agentId: null }],
      });
    let count = 0;
    while (h.takeUndo()) count++;
    expect(count).toBe(100);
  });
});

describe('connections', () => {
  it('accepts a typed hierarchy link and rejects incompatible ports', () => {
    const g = orgGraph();
    expect(checkConnection(g, 'agent:a1', 'subordinates', 'agent:a2', 'supervisor').ok).toBe(true);
    const bad = checkConnection(g, 'role:r1', 'holders', 'agent:a1', 'supervisor');
    expect(bad.ok).toBe(false);
    expect(bad.reason).toContain('não pode ser ligado');
  });

  it('rejects self links and duplicates', () => {
    const g = orgGraph();
    expect(checkConnection(g, 'agent:a1', 'subordinates', 'agent:a1', 'supervisor').ok).toBe(false);
    expect(checkConnection(g, 'agent:boss', 'subordinates', 'agent:a1', 'supervisor').reason).toBe(
      'Essa conexão já existe.'
    );
  });

  it('single-reference inputs report the edge they replace', () => {
    const g = orgGraph();
    expect(replacedEdge(g, 'agent:a1', 'supervisor')?.key).toBe('e1');
    expect(replacedEdge(g, 'department:d1', 'members')).toBeUndefined();
  });

  it('builds connect/disconnect operations; data edges cannot be removed directly', () => {
    const g = orgGraph();
    expect(connectOp(g, 'agent:a1', 'subordinates', 'agent:a2', 'supervisor')).toEqual({
      op: 'connect',
      from: { nodeKey: 'agent:a1', port: 'subordinates' },
      to: { nodeKey: 'agent:a2', port: 'supervisor' },
    });
    const first = g.edges[0];
    expect(first).toBeDefined();
    if (first) expect(disconnectOp(g, first)?.op).toBe('disconnect');
    const wf: BlueprintGraph = { ...g, view: 'workflow', workflowId: 'w1' };
    expect(connectOp(wf, 'step:w1:a', 'next', 'step:w1:b', 'after')).toMatchObject({
      workflowId: 'w1',
    });
    expect(
      disconnectOp(wf, {
        key: 'd',
        kind: 'data',
        source: 'step:w1:a',
        sourcePort: 'output',
        target: 'step:w1:b',
        targetPort: 'input',
        valid: true,
      })
    ).toBeNull();
  });
});

describe('search and layout', () => {
  it('finds nodes ignoring accents and case', () => {
    const g = orgGraph();
    const hits = searchNodes(g, 'edicao');
    expect(hits.map(n => n.key)).toEqual(['department:d1']);
    expect(searchNodes(g, '  ')).toEqual([]);
    expect(searchNodes(g, 'cargo').map(n => n.key)).toEqual(['role:r1']);
  });

  it('auto layout is deterministic and places every node', () => {
    const g = orgGraph();
    const a = autoLayout(g);
    expect(a).toHaveLength(g.nodes.length);
    expect(autoLayout(g)).toEqual(a);
    const pos = new Map(a.map(p => [p.nodeKey, p]));
    expect(pos.get('organization:global')?.y).toBeLessThan(pos.get('agent:boss')?.y ?? 0);
    expect(pos.get('agent:boss')?.y).toBeLessThan(pos.get('department:d1')?.y ?? 0);
  });

  it('workflow layout orders steps by execution depth', () => {
    const step = (k: string): BlueprintNode => ({
      key: `step:w1:${k}`,
      kind: 'step',
      entityId: k,
      label: k,
      ports: stepPorts([], []),
      layout: { x: 0, y: 0 },
      placed: false,
    });
    const g: BlueprintGraph = {
      ...orgGraph(),
      view: 'workflow',
      workflowId: 'w1',
      nodes: [step('c'), step('a'), step('b')],
      edges: [
        {
          key: '1',
          kind: 'execution',
          source: 'step:w1:a',
          sourcePort: 'next',
          target: 'step:w1:b',
          targetPort: 'after',
          valid: true,
        },
        {
          key: '2',
          kind: 'execution',
          source: 'step:w1:b',
          sourcePort: 'next',
          target: 'step:w1:c',
          targetPort: 'after',
          valid: true,
        },
      ],
    };
    const x = new Map(autoLayout(g).map(p => [p.nodeKey, p.x]));
    expect(x.get('step:w1:a')).toBeLessThan(x.get('step:w1:b') ?? 0);
    expect(x.get('step:w1:b')).toBeLessThan(x.get('step:w1:c') ?? 0);
  });
});
