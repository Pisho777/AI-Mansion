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
} as const;

export type AgentIPCChannel = (typeof AGENT_IPC_CHANNELS)[keyof typeof AGENT_IPC_CHANNELS];
