/**
 * Blueprint ports and connection rules — shared by the backend (which enforces them) and the
 * editor (which uses them to reject an incompatible drag before it reaches the backend).
 */

import type { BlueprintEdgeKind, BlueprintNodeKind, BlueprintPort } from '../types/blueprint';

// ============================================================================
// Ports and connection rules
// ============================================================================

const P = (
  id: string,
  direction: BlueprintPort['direction'],
  kind: BlueprintEdgeKind,
  label: string
): BlueprintPort => ({ id, direction, kind, label });

const AGENT_PORTS: BlueprintPort[] = [
  P('supervisor', 'in', 'hierarchy', 'Supervisor'),
  P('department', 'in', 'membership', 'Departamento'),
  P('role', 'in', 'occupies', 'Cargo'),
  P('subordinates', 'out', 'hierarchy', 'Supervisiona'),
  P('manages', 'out', 'hierarchy', 'Chefia'),
];

export const NODE_PORTS: Record<Exclude<BlueprintNodeKind, 'step'>, BlueprintPort[]> = {
  organization: [P('orchestrator', 'out', 'hierarchy', 'Orquestrador')],
  orchestrator: AGENT_PORTS,
  agent: AGENT_PORTS,
  department: [
    P('manager', 'in', 'hierarchy', 'Responsável'),
    P('members', 'out', 'membership', 'Funcionários'),
    P('workflows', 'out', 'membership', 'Workflows'),
  ],
  role: [P('holders', 'out', 'occupies', 'Ocupado por')],
  workflow: [P('department', 'in', 'membership', 'Departamento')],
};

export function stepPorts(inputs: string[], outputs: string[]): BlueprintPort[] {
  return [
    P('after', 'in', 'execution', 'Depois de'),
    { ...P('input', 'in', 'data', 'Entrada'), contracts: inputs },
    P('next', 'out', 'execution', 'Em seguida'),
    { ...P('output', 'out', 'data', 'Saída'), contracts: outputs },
  ];
}

/**
 * What a connection means, as the entity field it writes. `field` is set on the TARGET entity
 * (or, for `manager`, on the department), with the SOURCE entity id as value.
 */
export interface ConnectionRule {
  sourceKinds: BlueprintNodeKind[];
  sourcePort: string;
  targetKinds: BlueprintNodeKind[];
  targetPort: string;
  edgeKind: BlueprintEdgeKind;
  /** Entity and field written when connecting; cleared when disconnecting */
  write:
    | { entity: 'agent'; field: 'supervisorProfileId' | 'departmentId' | 'roleId'; on: 'target' }
    | { entity: 'department'; field: 'managerProfileId'; on: 'target' }
    | { entity: 'workflow'; field: 'departmentId'; on: 'target' }
    | { entity: 'orchestrator' }
    | { entity: 'step'; field: 'dependsOnStepKeys' };
}

export const CONNECTION_RULES: ConnectionRule[] = [
  {
    sourceKinds: ['agent', 'orchestrator'],
    sourcePort: 'subordinates',
    targetKinds: ['agent', 'orchestrator'],
    targetPort: 'supervisor',
    edgeKind: 'hierarchy',
    write: { entity: 'agent', field: 'supervisorProfileId', on: 'target' },
  },
  {
    sourceKinds: ['organization'],
    sourcePort: 'orchestrator',
    targetKinds: ['agent', 'orchestrator'],
    targetPort: 'supervisor',
    edgeKind: 'hierarchy',
    write: { entity: 'orchestrator' },
  },
  {
    sourceKinds: ['agent', 'orchestrator'],
    sourcePort: 'manages',
    targetKinds: ['department'],
    targetPort: 'manager',
    edgeKind: 'hierarchy',
    write: { entity: 'department', field: 'managerProfileId', on: 'target' },
  },
  {
    sourceKinds: ['department'],
    sourcePort: 'members',
    targetKinds: ['agent', 'orchestrator'],
    targetPort: 'department',
    edgeKind: 'membership',
    write: { entity: 'agent', field: 'departmentId', on: 'target' },
  },
  {
    sourceKinds: ['role'],
    sourcePort: 'holders',
    targetKinds: ['agent', 'orchestrator'],
    targetPort: 'role',
    edgeKind: 'occupies',
    write: { entity: 'agent', field: 'roleId', on: 'target' },
  },
  {
    sourceKinds: ['department'],
    sourcePort: 'workflows',
    targetKinds: ['workflow'],
    targetPort: 'department',
    edgeKind: 'membership',
    write: { entity: 'workflow', field: 'departmentId', on: 'target' },
  },
  {
    sourceKinds: ['step'],
    sourcePort: 'next',
    targetKinds: ['step'],
    targetPort: 'after',
    edgeKind: 'execution',
    write: { entity: 'step', field: 'dependsOnStepKeys' },
  },
];

export function findConnectionRule(
  sourceKind: BlueprintNodeKind,
  sourcePort: string,
  targetKind: BlueprintNodeKind,
  targetPort: string
): ConnectionRule | undefined {
  return CONNECTION_RULES.find(
    r =>
      r.sourceKinds.includes(sourceKind) &&
      r.sourcePort === sourcePort &&
      r.targetKinds.includes(targetKind) &&
      r.targetPort === targetPort
  );
}

export function nodeKey(kind: BlueprintNodeKind, id: string): string {
  return `${kind === 'orchestrator' ? 'agent' : kind}:${id}`;
}

export function parseNodeKey(key: string): { kind: string; id: string } {
  const idx = key.indexOf(':');
  if (idx <= 0) return { kind: '', id: key };
  return { kind: key.slice(0, idx), id: key.slice(idx + 1) };
}

/** Versioned data contracts named in a free-text format, e.g. `research_briefing.v1`. */
export function extractContracts(text: string | undefined): string[] {
  if (!text) return [];
  const found = text.match(/\b[a-z][a-z0-9_]*\.v\d+\b/g) ?? [];
  return [...new Set(found)];
}
