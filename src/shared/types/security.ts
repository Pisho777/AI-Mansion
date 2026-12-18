/**
 * Security & Permission Contracts — AI MANSION
 * Types for PermissionManager, PathValidator, SecretsManager, and ApprovalManager.
 */

import type { AdapterId, PermissionSet } from './index';

/** Approval categories requiring explicit or policy-based decision */
export type ApprovalType =
  'file_write' | 'command_exec' | 'network_request' | 'spend_credits' | 'delete' | 'model_switch';

/** User/policy decision on an approval prompt */
export type ApprovalDecision = 'approve' | 'reject' | 'approve_always';

/** Granular operation types (separates read, write, delete, command execution, network, tools) */
export type PermissionOperationType =
  | 'file_read'
  | 'file_write'
  | 'file_delete'
  | 'command_exec'
  | 'network_request'
  | 'tool_use'
  | 'spend_credits'
  | 'model_switch';

/** Action to be checked by PermissionManager */
export interface PermissionAction {
  type: PermissionOperationType;
  /** Target path, command, domain, or tool name */
  resource: string;
  /** Optional port for network requests */
  port?: number;
  /** Optional arguments or command args */
  args?: string[];
  /** Optional metadata for audit logging */
  metadata?: Record<string, unknown>;
}

/** Result of a permission check */
export interface PermissionCheckResult {
  allowed: boolean;
  reason?: string;
  requiresApproval?: boolean;
  approvalType?: ApprovalType;
  matchedRule?: string;
}

/** Named permission profile assigned to an agent */
export interface PermissionProfile {
  id: string;
  name: string;
  permissions: PermissionSet;
  approvalRequired: ApprovalType[];
}

/** Pending approval request sent from Main/Adapter to UI */
export interface ApprovalRequest {
  id: string;
  agentId: AdapterId;
  agentName: string;
  type: ApprovalType;
  resource: string;
  preview: string;
  details?: Record<string, unknown>;
  timestamp: number;
  timeoutMs: number;
  defaultDecision: 'approve' | 'reject';
  correlationId?: string;
}

/** Resolution record for an approval request */
export interface ApprovalResolution {
  approvalId: string;
  decision: ApprovalDecision;
  reason?: string;
  resolvedAt: number;
  timedOut: boolean;
  /** Who decided: 'master' (human), 'ceo' (CEO gate on the Master's behalf) or 'timeout' */
  decidedBy?: string;
}

/** Options for path validation */
export interface PathValidationOptions {
  /** Allowed root directories */
  allowedRoots: string[];
  /** Additional protected paths to block (merged with OS defaults) */
  additionalProtectedPaths?: string[];
  /** Allow paths that do not exist yet on disk (validates nearest existing ancestor via realpath) */
  allowNonExistent?: boolean;
}

/** Result of path validation */
export interface PathValidationResult {
  safe: boolean;
  requestedPath: string;
  resolvedPath?: string;
  reason?: string;
  violation?: 'outside_allowed_roots' | 'symlink_escape' | 'protected_path' | 'invalid_path';
}
