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
  /** Persists a profile whenever it changes (UI edit or "approve always"). */
  onProfileChanged?: (profile: PermissionProfile) => void;
  /**
   * Template for runtime ids created at runtime (one per provider account, ADR-012).
   * Called only when no profile exists; returning undefined keeps the default-deny
   * profile, so unknown ids are never granted anything.
   */
  resolveFallbackProfile?: (agentId: AdapterId) => PermissionProfile | undefined;
}

/** Editable fields of a profile (UI). Every value is validated before it is applied. */
export interface PermissionProfileUpdate {
  allowRead?: string[];
  allowWrite?: string[];
  denyPaths?: string[];
  allowCommands?: string[];
  denyCommands?: string[];
  allowDomains?: string[];
  allowPorts?: number[];
  denyAllNetwork?: boolean;
  allowTools?: string[];
  denyTools?: string[];
  approvalRequired?: ApprovalType[];
}

export interface PermissionProfileUpdateResult {
  ok: boolean;
  profile?: PermissionProfile;
  errors: string[];
}

const ALL_APPROVAL_TYPES: ApprovalType[] = [
  'file_write',
  'command_exec',
  'network_request',
  'spend_credits',
  'delete',
  'model_switch',
];
const COMMAND_NAME_RE = /^[A-Za-z0-9._+-]{1,64}$/;
const DOMAIN_RE = /^(\*\.)?([A-Za-z0-9-]{1,63}\.)*[A-Za-z0-9-]{1,63}$/;
const TOOL_RE = /^[A-Za-z0-9:_.*-]{1,96}$/;

export class PermissionManager {
  private readonly profiles = new Map<AdapterId, PermissionProfile>();
  private readonly approvedAlways = new Map<AdapterId, Set<string>>();
  private readonly pathValidator: PathValidator;
  private readonly approvalManager?: ApprovalManager;
  private readonly logger?: StructuredLogger;

  private readonly onProfileChanged?: (profile: PermissionProfile) => void;
  private readonly resolveFallbackProfile?: (agentId: AdapterId) => PermissionProfile | undefined;

  constructor(options: PermissionManagerOptions = {}) {
    this.pathValidator = options.pathValidator ?? new PathValidator(options.logger);
    this.approvalManager = options.approvalManager;
    this.logger = options.logger;
    this.onProfileChanged = options.onProfileChanged;
    this.resolveFallbackProfile = options.resolveFallbackProfile;

    for (const profile of options.defaultProfiles ?? []) {
      this.profiles.set(profile.id, this.cloneProfile(profile));
    }
  }

  registerProfile(profile: PermissionProfile): void {
    this.profiles.set(profile.id, this.cloneProfile(profile));
  }

  /** Snapshot of every known profile (copies; mutating them has no effect). */
  listProfiles(): PermissionProfile[] {
    return [...this.profiles.values()].map(p => this.cloneProfile(p));
  }

  getProfile(agentId: AdapterId): PermissionProfile {
    return this.cloneProfile(this.loadProfile(agentId));
  }

  /**
   * Applies a UI edit. The interface never writes profiles directly: every
   * entry is validated here (paths through PathValidator, commands, domains,
   * ports, tools), dangerous commands cannot be allowlisted and invalid input
   * leaves the profile untouched.
   */
  updateProfile(
    agentId: AdapterId,
    update: PermissionProfileUpdate
  ): PermissionProfileUpdateResult {
    const errors: string[] = [];
    const current = this.cloneProfile(this.loadProfile(agentId));
    const perms = current.permissions;

    const cleanList = (list: unknown, field: string, max = 64): string[] | null => {
      if (list === undefined) return null;
      if (!Array.isArray(list)) {
        errors.push(`${field}: lista inválida`);
        return null;
      }
      const out = [...new Set(list.map(v => String(v).trim()).filter(Boolean))];
      if (out.length > max) errors.push(`${field}: máximo de ${max} itens`);
      return out.slice(0, max);
    };

    for (const field of ['allowRead', 'allowWrite', 'denyPaths'] as const) {
      const list = cleanList(update[field], field);
      if (!list) continue;
      for (const p of list) {
        if (field === 'denyPaths') continue; // deny entries only restrict access
        const check = this.pathValidator.validatePath(p, {
          allowedRoots: [p],
          allowNonExistent: false,
        });
        if (!check.safe)
          errors.push(`${field}: "${p}" recusado (${check.reason ?? 'caminho inválido'})`);
        else if (!/^[A-Za-z]:[\\/]|^\\\\|^\//.test(p))
          errors.push(`${field}: "${p}" precisa ser absoluto`);
      }
      perms[field] = list;
    }

    for (const field of ['allowCommands', 'denyCommands'] as const) {
      const list = cleanList(update[field], field);
      if (!list) continue;
      const names = list.map(c => this.extractCommandName(c));
      for (const n of names) {
        if (!COMMAND_NAME_RE.test(n))
          errors.push(`${field}: "${n}" não é um nome de comando válido`);
        if (field === 'allowCommands' && DANGEROUS_COMMAND_PATTERNS.some(re => re.test(n))) {
          errors.push(`${field}: "${n}" é perigoso e não pode ser liberado`);
        }
      }
      perms[field] = [...new Set(names)];
    }

    const domains = cleanList(update.allowDomains, 'allowDomains');
    if (domains) {
      for (const d of domains) {
        if (!DOMAIN_RE.test(d)) errors.push(`allowDomains: "${d}" não é um domínio válido`);
      }
      perms.allowDomains = domains.map(d => d.toLowerCase());
    }

    if (update.allowPorts !== undefined) {
      if (!Array.isArray(update.allowPorts)) errors.push('allowPorts: lista inválida');
      else {
        const ports = [...new Set(update.allowPorts.map(Number))];
        for (const port of ports) {
          if (!Number.isInteger(port) || port < 1 || port > 65535)
            errors.push(`allowPorts: ${port} inválida`);
        }
        perms.allowPorts = ports;
      }
    }

    if (update.denyAllNetwork !== undefined) perms.denyAllNetwork = Boolean(update.denyAllNetwork);

    for (const field of ['allowTools', 'denyTools'] as const) {
      const list = cleanList(update[field], field, 128);
      if (!list) continue;
      for (const t of list) if (!TOOL_RE.test(t)) errors.push(`${field}: "${t}" inválida`);
      perms[field] = list;
    }

    if (update.approvalRequired !== undefined) {
      if (!Array.isArray(update.approvalRequired)) errors.push('approvalRequired: lista inválida');
      else {
        const types = [...new Set(update.approvalRequired)];
        for (const t of types)
          if (!ALL_APPROVAL_TYPES.includes(t)) errors.push(`approvalRequired: "${t}" desconhecido`);
        current.approvalRequired = types.filter(t => ALL_APPROVAL_TYPES.includes(t));
      }
    }

    if (errors.length > 0) {
      return { ok: false, errors };
    }

    this.profiles.set(agentId, current);
    // Revoked allowlist entries must not survive through the "approve always" cache.
    this.approvedAlways.delete(agentId);
    this.logger?.info({
      action: 'permission_profile_updated',
      agentId,
      payload: { permissions: current.permissions, approvalRequired: current.approvalRequired },
    });
    this.onProfileChanged?.(this.cloneProfile(current));
    return { ok: true, profile: this.cloneProfile(current), errors: [] };
  }

  loadProfile(agentId: AdapterId): PermissionProfile {
    const existing = this.profiles.get(agentId);
    if (existing) {
      return existing;
    }

    const templated = this.resolveFallbackProfile?.(agentId);
    if (templated) {
      const profile = this.cloneProfile({ ...templated, id: agentId });
      this.profiles.set(agentId, profile);
      return profile;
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
    this.onProfileChanged?.(this.cloneProfile(profile));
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
