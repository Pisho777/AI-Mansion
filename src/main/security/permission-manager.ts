/**
 * Permission Manager — AI MANSION
 * Default-deny permission enforcement separating read, write, delete, command execution,
 * network requests, and tool invocations, integrated with PathValidator and ApprovalManager.
 */

import { basename } from 'node:path';
import type {
  AdapterId,
  ApprovalDecision,
  ApprovalType,
  PermissionAction,
  PermissionCheckResult,
  PermissionOperationType,
  PermissionProfile,
  PermissionSet,
} from '@shared/types';
import type { StructuredLogger } from '../observability/structured-logger';
import type { ApprovalManager } from './approval-manager';
import { PathValidator } from './path-validator';

const DANGEROUS_COMMAND_PATTERNS = [
  /\brm\s+-rf\b/i,
  /\bsudo\b/i,
  /\bformat\b/i,
  /\bdel\s+\/[sq]/i,
  /\brmdir\s+\/s/i,
  /\bshutdown\b/i,
  /\breg\s+delete\b/i,
];

export interface PermissionManagerOptions {
  pathValidator?: PathValidator;
  approvalManager?: ApprovalManager;
  logger?: StructuredLogger;
  defaultProfiles?: PermissionProfile[];
}

export class PermissionManager {
  private readonly profiles = new Map<AdapterId, PermissionProfile>();
  private readonly approvedAlways = new Map<AdapterId, Set<string>>();
  private readonly pathValidator: PathValidator;
  private readonly approvalManager?: ApprovalManager;
  private readonly logger?: StructuredLogger;

  constructor(options: PermissionManagerOptions = {}) {
    this.pathValidator = options.pathValidator ?? new PathValidator(options.logger);
    this.approvalManager = options.approvalManager;
    this.logger = options.logger;

    for (const profile of options.defaultProfiles ?? []) {
      this.profiles.set(profile.id, this.cloneProfile(profile));
    }
  }

  registerProfile(profile: PermissionProfile): void {
    this.profiles.set(profile.id, this.cloneProfile(profile));
  }

  loadProfile(agentId: AdapterId): PermissionProfile {
    const existing = this.profiles.get(agentId);
    if (existing) {
      return existing;
    }

    // Default-deny minimal profile
    const fallback: PermissionProfile = {
      id: agentId,
      name: `${agentId} (default-deny)`,
      permissions: {
        allowRead: [],
        allowWrite: [],
        denyPaths: [],
        allowCommands: [],
        denyCommands: [],
        allowDomains: [],
        allowPorts: [],
        denyAllNetwork: true,
        allowTools: [],
        denyTools: [],
      },
      approvalRequired: [
        'file_write',
        'command_exec',
        'network_request',
        'delete',
        'spend_credits',
      ],
    };
    this.profiles.set(agentId, fallback);
    return fallback;
  }

  check(agentId: AdapterId, action: PermissionAction): PermissionCheckResult {
    const profile = this.loadProfile(agentId);
    const result = this.evaluate(profile, action);

    if (!result.allowed) {
      this.logger?.warn({
        action: 'permission_denied',
        agentId,
        payload: {
          operation: action.type,
          resource: action.resource,
          reason: result.reason,
          requiresApproval: result.requiresApproval ?? false,
        },
      });
    }

    return result;
  }

  async enforce(
    agentId: AdapterId,
    action: PermissionAction,
    agentName?: string
  ): Promise<PermissionCheckResult> {
    const initial = this.check(agentId, action);
    if (initial.allowed) {
      return initial;
    }

    if (!initial.requiresApproval || !initial.approvalType || !this.approvalManager) {
      return initial;
    }

    const decision: ApprovalDecision = await this.approvalManager.request({
      agentId,
      agentName: agentName ?? agentId,
      type: initial.approvalType,
      resource: action.resource,
      preview: `${action.type}: ${action.resource}`,
      details: {
        operation: action.type,
        args: action.args,
        port: action.port,
      },
    });

    if (decision === 'approve_always') {
      this.addToAllowlist(agentId, action.type, action.resource);
      return { allowed: true, matchedRule: 'approved_always' };
    }

    if (decision === 'approve') {
      return { allowed: true, matchedRule: 'approved_once' };
    }

    return {
      allowed: false,
      reason: 'User rejected approval request',
      approvalType: initial.approvalType,
    };
  }

  addToAllowlist(
    agentId: AdapterId,
    operationType: PermissionOperationType,
    resource: string
  ): void {
    const profile = this.loadProfile(agentId);
    const perms = profile.permissions;

    if (
      operationType === 'file_read' ||
      operationType === 'file_write' ||
      operationType === 'file_delete'
    ) {
      const protectedCheck = this.pathValidator.validatePath(resource, {
        allowedRoots: [resource],
        allowNonExistent: true,
      });
      if (!protectedCheck.safe) {
        this.logger?.warn({
          action: 'allowlist_update_rejected',
          agentId,
          payload: { operationType, resource, reason: protectedCheck.reason },
        });
        return;
      }
    }

    const normalizedResource =
      operationType === 'command_exec' ? this.extractCommandName(resource) : resource;
    const alwaysSet = this.approvedAlways.get(agentId) ?? new Set<string>();
    alwaysSet.add(`${operationType}:${normalizedResource}`);
    this.approvedAlways.set(agentId, alwaysSet);

    switch (operationType) {
      case 'file_read':
        perms.allowRead = this.appendUnique(perms.allowRead, resource);
        break;
      case 'file_write':
      case 'file_delete':
        perms.allowWrite = this.appendUnique(perms.allowWrite, resource);
        break;
      case 'command_exec':
        perms.allowCommands = this.appendUnique(perms.allowCommands, normalizedResource);
        break;
      case 'network_request':
        perms.denyAllNetwork = false;
        perms.allowDomains = this.appendUnique(perms.allowDomains, resource);
        break;
      case 'tool_use':
        perms.allowTools = this.appendUnique(perms.allowTools, resource);
        break;
      default:
        break;
    }

    this.logger?.info({
      action: 'permission_allowlist_updated',
      agentId,
      payload: { operationType, resource: normalizedResource },
    });
  }

  private isApprovedAlways(
    agentId: AdapterId,
    operationType: PermissionOperationType,
    resource: string
  ): boolean {
    const alwaysSet = this.approvedAlways.get(agentId);
    if (!alwaysSet) return false;
    const normalized =
      operationType === 'command_exec' ? this.extractCommandName(resource) : resource;
    return alwaysSet.has(`${operationType}:${normalized}`);
  }

  private evaluate(profile: PermissionProfile, action: PermissionAction): PermissionCheckResult {
    const perms = profile.permissions;

    switch (action.type) {
      case 'file_read':
        return this.checkFileOperation(profile, action.resource, perms.allowRead ?? [], false);

      case 'file_write':
        return this.checkFileOperation(
          profile,
          action.resource,
          perms.allowWrite ?? [],
          true,
          'file_write'
        );

      case 'file_delete':
        return this.checkFileOperation(
          profile,
          action.resource,
          perms.allowWrite ?? [],
          false,
          'delete'
        );

      case 'command_exec':
        return this.checkCommand(profile, action.resource, action.args);

      case 'network_request':
        return this.checkNetwork(profile, action.resource, action.port);

      case 'tool_use':
        return this.checkTool(profile, action.resource);

      case 'spend_credits':
      case 'model_switch':
        if (profile.approvalRequired.includes(action.type)) {
          return {
            allowed: false,
            requiresApproval: true,
            approvalType: action.type,
            reason: `Operation ${action.type} requires approval`,
          };
        }
        return { allowed: true };
    }
  }

  private checkFileOperation(
    profile: PermissionProfile,
    requestedPath: string,
    allowedRoots: string[],
    allowNonExistent: boolean,
    approvalType?: ApprovalType
  ): PermissionCheckResult {
    const denyPaths = profile.permissions.denyPaths ?? [];
    if (denyPaths.length > 0) {
      const deniedCheck = this.pathValidator.validatePath(requestedPath, {
        allowedRoots: denyPaths,
        allowNonExistent: true,
      });
      if (deniedCheck.safe) {
        return { allowed: false, reason: 'Path is explicitly denied' };
      }
    }

    const validation = this.pathValidator.validatePath(requestedPath, {
      allowedRoots,
      additionalProtectedPaths: denyPaths,
      allowNonExistent,
    });

    if (!validation.safe) {
      if (
        approvalType &&
        validation.violation === 'outside_allowed_roots' &&
        profile.approvalRequired.includes(approvalType)
      ) {
        return {
          allowed: false,
          requiresApproval: true,
          approvalType,
          reason: validation.reason,
        };
      }
      return { allowed: false, reason: validation.reason ?? 'Path validation failed' };
    }

    if (approvalType && profile.approvalRequired.includes(approvalType)) {
      const opType: PermissionOperationType =
        approvalType === 'delete' ? 'file_delete' : 'file_write';
      if (this.isApprovedAlways(profile.id, opType, requestedPath)) {
        return { allowed: true, matchedRule: 'approved_always' };
      }
      return {
        allowed: false,
        requiresApproval: true,
        approvalType,
        reason: `Operation ${approvalType} requires approval`,
      };
    }

    return { allowed: true };
  }

  private checkCommand(
    profile: PermissionProfile,
    command: string,
    args: string[] = []
  ): PermissionCheckResult {
    const fullCommand = [command, ...args].join(' ').trim();
    const baseCmd = this.extractCommandName(command);
    const denyCommands = profile.permissions.denyCommands ?? [];
    const allowCommands = profile.permissions.allowCommands ?? [];

    if (denyCommands.some(d => d.toLowerCase() === baseCmd.toLowerCase())) {
      return { allowed: false, reason: `Command "${baseCmd}" is explicitly denied` };
    }

    const isDangerous = DANGEROUS_COMMAND_PATTERNS.some(pattern => pattern.test(fullCommand));
    if (isDangerous) {
      return {
        allowed: false,
        requiresApproval: profile.approvalRequired.includes('command_exec'),
        approvalType: 'command_exec',
        reason: 'Dangerous command pattern detected',
      };
    }

    const isAllowed = allowCommands.some(a => a.toLowerCase() === baseCmd.toLowerCase());
    if (!isAllowed) {
      if (profile.approvalRequired.includes('command_exec')) {
        return {
          allowed: false,
          requiresApproval: true,
          approvalType: 'command_exec',
          reason: `Command "${baseCmd}" is not in allowlist`,
        };
      }
      return { allowed: false, reason: `Command "${baseCmd}" is not in allowlist` };
    }

    if (profile.approvalRequired.includes('command_exec')) {
      if (this.isApprovedAlways(profile.id, 'command_exec', baseCmd)) {
        return { allowed: true, matchedRule: 'approved_always' };
      }
      return {
        allowed: false,
        requiresApproval: true,
        approvalType: 'command_exec',
        reason: 'Command execution requires approval',
      };
    }

    return { allowed: true };
  }

  private checkNetwork(
    profile: PermissionProfile,
    domain: string,
    port?: number
  ): PermissionCheckResult {
    const perms = profile.permissions;
    if (perms.denyAllNetwork) {
      return { allowed: false, reason: 'All network access is denied for this agent' };
    }

    if (port !== undefined && perms.allowPorts && perms.allowPorts.length > 0) {
      if (!perms.allowPorts.includes(port)) {
        return { allowed: false, reason: `Port ${port} is not in allowlist` };
      }
    }

    const allowDomains = perms.allowDomains ?? [];
    const domainMatched = allowDomains.some(pattern => {
      if (pattern.startsWith('*.')) {
        const suffix = pattern.slice(1).toLowerCase();
        return domain.toLowerCase().endsWith(suffix);
      }
      return domain.toLowerCase() === pattern.toLowerCase();
    });

    if (!domainMatched) {
      if (profile.approvalRequired.includes('network_request')) {
        return {
          allowed: false,
          requiresApproval: true,
          approvalType: 'network_request',
          reason: `Domain "${domain}" is not in allowlist`,
        };
      }
      return { allowed: false, reason: `Domain "${domain}" is not in allowlist` };
    }

    if (profile.approvalRequired.includes('network_request')) {
      return {
        allowed: false,
        requiresApproval: true,
        approvalType: 'network_request',
        reason: 'Network request requires approval',
      };
    }

    return { allowed: true };
  }

  private checkTool(profile: PermissionProfile, toolName: string): PermissionCheckResult {
    const denyTools = profile.permissions.denyTools ?? [];
    const allowTools = profile.permissions.allowTools ?? [];

    if (denyTools.includes(toolName)) {
      return { allowed: false, reason: `Tool "${toolName}" is explicitly denied` };
    }

    if (!allowTools.includes(toolName)) {
      return { allowed: false, reason: `Tool "${toolName}" is not in allowlist` };
    }

    return { allowed: true };
  }

  private extractCommandName(command: string): string {
    const firstToken = command.trim().split(/\s+/)[0] ?? '';
    return basename(firstToken).replace(/\.(exe|cmd|bat)$/i, '');
  }

  private appendUnique(list: string[] | undefined, value: string): string[] {
    const current = list ?? [];
    return current.includes(value) ? current : [...current, value];
  }

  private cloneProfile(profile: PermissionProfile): PermissionProfile {
    const perms: PermissionSet = {
      allowRead: [...(profile.permissions.allowRead ?? [])],
      allowWrite: [...(profile.permissions.allowWrite ?? [])],
      denyPaths: [...(profile.permissions.denyPaths ?? [])],
      allowCommands: [...(profile.permissions.allowCommands ?? [])],
      denyCommands: [...(profile.permissions.denyCommands ?? [])],
      allowDomains: [...(profile.permissions.allowDomains ?? [])],
      allowPorts: [...(profile.permissions.allowPorts ?? [])],
      denyAllNetwork: profile.permissions.denyAllNetwork,
      allowTools: [...(profile.permissions.allowTools ?? [])],
      denyTools: [...(profile.permissions.denyTools ?? [])],
    };

    return {
      id: profile.id,
      name: profile.name,
      permissions: perms,
      approvalRequired: [...profile.approvalRequired],
    };
  }
}
