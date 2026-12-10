import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PermissionProfile } from '@shared/types';
import { ApprovalManager } from '../approval-manager';
import { PathValidator } from '../path-validator';
import { PermissionManager } from '../permission-manager';
import { SecretsManager, type SafeStorageLike } from '../secrets-manager';

describe('Security: PathValidator', () => {
  let tempRoot: string;
  let allowedDir: string;
  let outsideDir: string;
  const validator = new PathValidator();

  beforeEach(() => {
    tempRoot = mkdtempSync(join(process.cwd(), '.tmp-vitest-sec-'));
    allowedDir = join(tempRoot, 'allowed');
    outsideDir = join(tempRoot, 'outside');
    mkdirSync(allowedDir, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
    writeFileSync(join(allowedDir, 'readme.txt'), 'ok', 'utf-8');
    writeFileSync(join(outsideDir, 'secret.txt'), 'secret', 'utf-8');
  });

  afterEach(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it('allows valid existing files and non-existent files when allowNonExistent is true', () => {
    const existing = validator.validatePath(join(allowedDir, 'readme.txt'), {
      allowedRoots: [allowedDir],
    });
    expect(existing.safe).toBe(true);

    const newFile = validator.validatePath(join(allowedDir, 'sub', 'new.txt'), {
      allowedRoots: [allowedDir],
      allowNonExistent: true,
    });
    expect(newFile.safe).toBe(true);
  });

  it('blocks path traversal attempts', () => {
    const traversal = validator.validatePath(join(allowedDir, '..', 'outside', 'secret.txt'), {
      allowedRoots: [allowedDir],
    });
    expect(traversal.safe).toBe(false);
    expect(traversal.violation).toBe('outside_allowed_roots');
  });

  it('blocks Windows protected system directories', () => {
    const winDir = process.env.WINDIR ?? 'C:\\Windows';
    const sys32 = join(winDir, 'System32', 'cmd.exe');
    const result = validator.validatePath(sys32, {
      allowedRoots: [winDir],
      allowNonExistent: true,
    });
    expect(result.safe).toBe(false);
    expect(result.violation).toBe('protected_path');
  });

  it('blocks symlink/junction escape outside allowed roots', () => {
    const linkPath = join(allowedDir, 'escape-link');
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    symlinkSync(outsideDir, linkPath, linkType);

    const result = validator.validatePath(join(linkPath, 'secret.txt'), {
      allowedRoots: [allowedDir],
    });
    expect(result.safe).toBe(false);
    expect(result.violation).toBe('symlink_escape');
  });

  it('rejects null bytes and empty paths', () => {
    expect(validator.validatePath('', { allowedRoots: [allowedDir] }).safe).toBe(false);
    expect(
      validator.validatePath(join(allowedDir, 'bad\0.txt'), { allowedRoots: [allowedDir] }).safe
    ).toBe(false);
  });
});

describe('Security: SecretsManager (DPAPI)', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'ai-mansion-secrets-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('encrypts secrets on disk and caches decrypted value within TTL', async () => {
    const mockStorage: SafeStorageLike = {
      isEncryptionAvailable: () => true,
      encryptString: text => Buffer.from(`ENC:${Buffer.from(text, 'utf-8').toString('base64')}`),
      decryptString: buf => {
        const str = buf.toString('utf-8');
        return Buffer.from(str.replace(/^ENC:/, ''), 'base64').toString('utf-8');
      },
    };

    const mgr = new SecretsManager({ userDataPath: tempDir, safeStorage: mockStorage });
    await mgr.store('hermes_api_key', 'sk-my-secret-value');

    const rawOnDisk = readFileSync(join(tempDir, 'secrets', 'hermes_api_key.enc'), 'utf-8');
    expect(rawOnDisk).not.toContain('sk-my-secret-value');

    expect(await mgr.retrieve('hermes_api_key')).toBe('sk-my-secret-value');

    mgr.clearCache();
    expect(await mgr.retrieve('hermes_api_key')).toBe('sk-my-secret-value');

    await mgr.delete('hermes_api_key');
    expect(await mgr.retrieve('hermes_api_key')).toBeNull();
  });

  it('throws explicit error when DPAPI/safeStorage is unavailable (no plaintext fallback)', async () => {
    const unavailableStorage: SafeStorageLike = {
      isEncryptionAvailable: () => false,
      encryptString: () => Buffer.alloc(0),
      decryptString: () => '',
    };

    const mgr = new SecretsManager({ userDataPath: tempDir, safeStorage: unavailableStorage });
    await expect(mgr.store('hermes_api_key', 'secret')).rejects.toThrow(/plaintext fallback/i);
    await expect(mgr.retrieve('hermes_api_key')).rejects.toThrow(/plaintext fallback/i);
  });

  it('rejects invalid secret keys with path traversal', async () => {
    const mockStorage: SafeStorageLike = {
      isEncryptionAvailable: () => true,
      encryptString: t => Buffer.from(t),
      decryptString: b => b.toString(),
    };
    const mgr = new SecretsManager({ userDataPath: tempDir, safeStorage: mockStorage });
    await expect(mgr.store('../escape', 'val')).rejects.toThrow(/Invalid secret key/);
  });

  it('sanitizes sensitive fields for logging', () => {
    const mgr = new SecretsManager({ userDataPath: tempDir });
    const sanitized = mgr.sanitizeForLogging({
      agentId: 'hermes',
      apiKey: 'secret-1',
      authorization: 'Bearer xyz',
    }) as Record<string, unknown>;
    expect(sanitized.apiKey).toBe('[REDACTED]');
    expect(sanitized.authorization).toBe('[REDACTED]');
    expect(sanitized.agentId).toBe('hermes');
  });
});

describe('Security: ApprovalManager & PermissionManager', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(process.cwd(), '.tmp-vitest-perm-'));
    writeFileSync(join(tempDir, 'allowed.txt'), 'ok', 'utf-8');
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('defaults to reject on timeout for high-risk approvals and resolves explicit decisions', async () => {
    const approvals = new ApprovalManager({
      defaultTimeoutsMs: { file_write: 25, model_switch: 25 },
    });

    const timedOut = await approvals.request({
      agentId: 'codex',
      type: 'file_write',
      resource: '/tmp/test.txt',
      preview: 'Write test.txt',
    });
    expect(timedOut).toBe('reject');

    const pendingPromise = approvals.request({
      id: 'app-1',
      agentId: 'codex',
      type: 'command_exec',
      resource: 'git status',
      preview: 'Run git status',
      timeoutMs: 5000,
    });
    expect(approvals.getPending()).toHaveLength(1);
    expect(approvals.resolve('app-1', 'approve')).toBe(true);
    expect(await pendingPromise).toBe('approve');
  });

  it('enforces default-deny, separates read/write/delete/exec, and honors deny priority', async () => {
    const approvals = new ApprovalManager({ defaultTimeoutsMs: { file_write: 25 } });
    const permissions = new PermissionManager({ approvalManager: approvals });

    // Unregistered agent -> default deny
    expect(
      permissions.check('unknown', { type: 'file_read', resource: join(tempDir, 'allowed.txt') })
        .allowed
    ).toBe(false);

    const profile: PermissionProfile = {
      id: 'coder',
      name: 'Coder',
      permissions: {
        allowRead: [tempDir],
        allowWrite: [],
        denyPaths: [join(tempDir, 'secret')],
        allowCommands: ['git'],
        denyCommands: ['rm'],
        allowDomains: ['github.com'],
        denyAllNetwork: false,
        allowTools: ['file_read'],
        denyTools: ['shell_admin'],
      },
      approvalRequired: ['file_write', 'command_exec', 'delete'],
    };
    permissions.registerProfile(profile);

    // Read allowed
    expect(
      permissions.check('coder', { type: 'file_read', resource: join(tempDir, 'allowed.txt') })
        .allowed
    ).toBe(true);

    // Write requires approval (not allowed silently)
    const writeCheck = permissions.check('coder', {
      type: 'file_write',
      resource: join(tempDir, 'new.txt'),
    });
    expect(writeCheck.allowed).toBe(false);
    expect(writeCheck.requiresApproval).toBe(true);

    // Delete separated and requires approval
    const deleteCheck = permissions.check('coder', {
      type: 'file_delete',
      resource: join(tempDir, 'allowed.txt'),
    });
    expect(deleteCheck.allowed).toBe(false);
    expect(deleteCheck.approvalType).toBe('delete');

    // Denied command blocked even if dangerous
    expect(permissions.check('coder', { type: 'command_exec', resource: 'rm' }).allowed).toBe(
      false
    );

    // Denied tool blocked
    expect(permissions.check('coder', { type: 'tool_use', resource: 'shell_admin' }).allowed).toBe(
      false
    );

    // Enforce with approve_always updates allowlist
    const enforcePromise = permissions.enforce('coder', {
      type: 'tool_use',
      resource: 'web_search',
    });
    expect(await enforcePromise).toEqual({
      allowed: false,
      reason: 'Tool "web_search" is not in allowlist',
    });

    const netPromise = permissions.enforce('coder', {
      type: 'network_request',
      resource: 'api.github.com',
    });
    expect(await netPromise).toEqual({
      allowed: false,
      reason: 'Domain "api.github.com" is not in allowlist',
    });

    // Approval flow with approve_always
    const cmdPromise = permissions.enforce('coder', {
      type: 'command_exec',
      resource: 'git',
    });
    const pending = approvals.getPending();
    expect(pending).toHaveLength(1);
    approvals.resolve(pending[0]!.id, 'approve_always');
    expect((await cmdPromise).allowed).toBe(true);

    // Regression: subsequent check for same command succeeds without re-prompting
    expect(permissions.check('coder', { type: 'command_exec', resource: 'git' }).allowed).toBe(
      true
    );

    // Regression: protected OS paths can never be added to allowlist
    const winDir = process.env.WINDIR ?? 'C:\\Windows';
    permissions.addToAllowlist('coder', 'file_write', join(winDir, 'System32', 'test.dll'));
    expect(
      permissions.check('coder', {
        type: 'file_write',
        resource: join(winDir, 'System32', 'test.dll'),
      }).allowed
    ).toBe(false);
  });
});

describe('PermissionManager.updateProfile (visual permissions)', () => {
  let dir: string;

  beforeEach(() => {
    // AppData (os.tmpdir on Windows) is a protected root for the path validator.
    dir = mkdtempSync(join(process.cwd(), '.tmp-perm-ui-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('validates edits through the core rules and persists only valid profiles', () => {
    const changed: PermissionProfile[] = [];
    const permissions = new PermissionManager({
      approvalManager: new ApprovalManager({}),
      onProfileChanged: p => changed.push(p),
    });

    const bad = permissions.updateProfile('codex', {
      allowRead: ['relative/path'],
      allowCommands: ['rm -rf /', 'format'],
      allowDomains: ['not a domain'],
      allowPorts: [70000],
      approvalRequired: ['bogus' as never],
    });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThanOrEqual(4);
    expect(changed).toHaveLength(0);

    const good = permissions.updateProfile('codex', {
      allowRead: [dir],
      allowWrite: [dir],
      allowCommands: ['git status'],
      allowDomains: ['GitHub.com'],
      denyAllNetwork: false,
      approvalRequired: ['file_write', 'command_exec'],
    });
    expect(good.errors).toEqual([]);
    expect(good.ok).toBe(true);
    expect(good.profile?.permissions.allowCommands).toEqual(['git']);
    expect(good.profile?.permissions.allowDomains).toEqual(['github.com']);
    expect(changed).toHaveLength(1);
    writeFileSync(join(dir, 'a.txt'), 'ok');
    expect(
      permissions.check('codex', { type: 'file_read', resource: join(dir, 'a.txt') }).allowed
    ).toBe(true);
    expect(
      permissions.check('codex', { type: 'file_read', resource: join(tmpdir(), 'outside.txt') })
        .allowed
    ).toBe(false);
  });
});

describe('Security: per-account runtime profiles (ADR-012)', () => {
  const template = (id: string): PermissionProfile => ({
    id,
    name: id,
    permissions: {
      allowRead: [],
      allowWrite: [],
      denyPaths: [],
      allowCommands: [],
      denyCommands: [],
      allowDomains: [],
      allowPorts: [],
      denyAllNetwork: false,
      allowTools: ['agent:chat'],
      denyTools: [],
    },
    approvalRequired: ['file_write', 'command_exec'],
  });

  it('gives the chat template only to ids that belong to a registered account', () => {
    const accounts = new Set(['prov_openai_work']);
    const pm = new PermissionManager({
      resolveFallbackProfile: id => (accounts.has(id) ? template(id) : undefined),
    });
    expect(pm.check('prov_openai_work', { type: 'tool_use', resource: 'agent:chat' }).allowed).toBe(
      true
    );
    // Template grants chat only, never writes or commands
    expect(
      pm.check('prov_openai_work', { type: 'command_exec', resource: 'powershell' }).allowed
    ).toBe(false);
    // Unknown ids stay default-deny
    expect(pm.check('intruder', { type: 'tool_use', resource: 'agent:chat' }).allowed).toBe(false);
  });

  it('never replaces a profile that already exists (Master edits win)', () => {
    const pm = new PermissionManager({ resolveFallbackProfile: id => template(id) });
    pm.registerProfile({
      ...template('acct'),
      permissions: { ...template('acct').permissions, allowTools: [] },
    });
    expect(pm.check('acct', { type: 'tool_use', resource: 'agent:chat' }).allowed).toBe(false);
  });
});
