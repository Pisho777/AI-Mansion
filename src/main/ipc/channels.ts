/**
 * Typed IPC Channels — AI MANSION
 * Centralizes Main <-> Renderer IPC channel names for agent and approval flows.
 */

import { IPC_CHANNELS } from '@shared/constants';

export const AGENT_IPC_CHANNELS = {
  ...IPC_CHANNELS,
  AGENT_EVENT: 'agent:event',
  APPROVAL_REQUEST: 'approval:request',
  APPROVAL_RESOLVED: 'approval:resolved',
  USAGE_LIST: 'usage:list',
  USAGE_AGGREGATE: 'usage:aggregate',
  ORG_GET_OFFICE_PRESENCE: 'org:office:presence',
  ORG_GET_OFFICE_CAPACITIES: 'org:office:capacities',
  ORG_UPDATE_OFFICE_SPACE: 'org:office:updateSpace',
  ORG_ASSIGN_WORKSTATION: 'org:office:assignWorkstation',
  ORG_AUTO_ASSIGN_WORKSTATIONS: 'org:office:autoAssignWorkstations',
} as const;

export type AgentIPCChannel = (typeof AGENT_IPC_CHANNELS)[keyof typeof AGENT_IPC_CHANNELS];
