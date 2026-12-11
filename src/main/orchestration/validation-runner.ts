/**
 * Delivery Validation Runner — AI MANSION (F09-QA-004)
 * Executes strictly allowlisted post-delivery checks without shell:true,
 * honoring PathValidator, PermissionManager, ApprovalManager, env sanitization,
 * timeouts, cancellation, and SQLite persistence.
 *
 * Security boundary note: on Windows without OS AppContainer/Job-Object sandboxing
 * per validation subprocess, safety relies on strict executable/command allowlisting,
 * shell:false, validated cwd/targets, sanitized child environment, and human approval
 * gates via PermissionManager/ApprovalManager.
 */

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';
import type {
  AdapterId,
  DeliverableType,
  DeliverableVerificationSummary,
  Task,
  ValidationCommandId,
  ValidationRunResult,
  ValidationRunStatus,
} from '@shared/types';
import { generateUUID, sanitizeForLogging } from '@shared/utils';
import type { StructuredLogger } from '../observability/structured-logger';
import type { MansionDatabase } from '../persistence/database';
import type { ApprovalManager } from '../security/approval-manager';
import { PathValidator } from '../security/path-validator';
import type { PermissionManager } from '../security/permission-manager';

const MAX_OUTPUT_CHARS = 32 * 1024;
const DEFAULT_VALIDATION_TIMEOUT_MS = 30_000;
const SENSITIVE_ENV_PATTERN = /(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH|APIKEY)/i;

const ALLOWED_COMMAND_SET = new Set<string>([
  'doc_check',
  'config_check',
  'node_check',
  'tsc_typecheck',
  'eslint_check',
  'prettier_check',
  'vitest_run',
  'python_py_compile',
  'pytest_run',
  'maven_test',
]);

export interface RunValidationsParams {
  task: Task;
  executionId?: string;
  agentId: AdapterId;
  deliverableSummary?: DeliverableVerificationSummary;
  allowedRoots: string[];
  additionalProtectedPaths?: string[];
  projectRoot?: string;
  pathValidator?: PathValidator;
  permissionManager?: PermissionManager;
  approvalManager?: ApprovalManager;
  database?: MansionDatabase;
  logger?: StructuredLogger;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ValidationSuiteSummary {
  status: 'passed' | 'failed' | 'inconclusive';
  requiredCount: number;
  passedCount: number;
  failedCount: number;
  inconclusiveCount: number;
  runs: ValidationRunResult[];
  notes: string;
}

export function createSanitizedValidationEnv(
  sourceEnv: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const safeKeys = [
    'PATH',
    'Path',
    'SYSTEMROOT',
    'SystemRoot',
    'COMSPEC',
    'ComSpec',
    'TEMP',
    'TMP',
    'PATHEXT',
    'NODE_ENV',
    'HOME',
    'USERPROFILE',
  ];
  const env: NodeJS.ProcessEnv = {};
  for (const key of safeKeys) {
    const val = sourceEnv[key];
    if (typeof val === 'string' && !SENSITIVE_ENV_PATTERN.test(key)) {
      env[key] = val;
    }
  }
  return env;
}

function truncateAndSanitize(raw: string): string {
  const cleaned = sanitizeForLogging(raw);
  const text = typeof cleaned === 'string' ? cleaned : String(cleaned);
  return text.length > MAX_OUTPUT_CHARS
    ? `${text.slice(0, MAX_OUTPUT_CHARS)}\n...[truncated]`
    : text;
}

function findNodeToolScript(startDir: string, relativeScript: string): string | null {
  let current = resolve(startDir);
  for (let i = 0; i < 6; i++) {
    const candidate = join(current, 'node_modules', relativeScript);
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function collectValidFilePaths(summary?: DeliverableVerificationSummary): string[] {
  if (!summary) return [];
  return summary.items
    .filter(i => i.status === 'valid' && i.kind === 'file' && Boolean(i.resolvedPath))
    .map(i => i.resolvedPath!);
}

export function selectPertinentValidations(
  task: Task,
  summary?: DeliverableVerificationSummary,
  cwd?: string
): {
  commands: string[];
  explicitlyRequested: boolean;
} {
  if (
    Array.isArray(task.metadata.validationCommands) &&
    task.metadata.validationCommands.length > 0
  ) {
    return {
      commands: task.metadata.validationCommands.filter((c): c is string => typeof c === 'string'),
      explicitlyRequested: true,
    };
  }

  const validFiles = collectValidFilePaths(summary);
  const exts = new Set(validFiles.map(f => extname(f).toLowerCase()));
  const deliverableType = task.metadata.deliverableType as DeliverableType | undefined;
  const selected: ValidationCommandId[] = [];

  if (deliverableType === 'typescript' || exts.has('.ts') || exts.has('.tsx')) {
    if (cwd && existsSync(join(cwd, 'tsconfig.json'))) {
      selected.push('tsc_typecheck');
    }
    if (validFiles.some(f => f.endsWith('.ts') || f.endsWith('.tsx'))) {
      selected.push('eslint_check');
    }
    if (validFiles.some(f => f.includes('.test.') || f.includes('.spec.'))) {
      selected.push('vitest_run');
    }
  }

  if (deliverableType === 'javascript' || exts.has('.js') || exts.has('.mjs') || exts.has('.cjs')) {
    selected.push('node_check');
    if (validFiles.some(f => f.includes('.test.') || f.includes('.spec.'))) {
      selected.push('vitest_run');
    }
  }

  if (deliverableType === 'python' || exts.has('.py')) {
    selected.push('python_py_compile');
    if (validFiles.some(f => f.toLowerCase().includes('test'))) {
      selected.push('pytest_run');
    }
  }

  if (
    deliverableType === 'java' ||
    exts.has('.java') ||
    (cwd && existsSync(join(cwd, 'pom.xml')))
  ) {
    selected.push('maven_test');
  }

  if (deliverableType === 'documentation' || exts.has('.md') || exts.has('.txt')) {
    selected.push('doc_check');
  }

  if (deliverableType === 'config' || exts.has('.json') || exts.has('.yaml') || exts.has('.yml')) {
    selected.push('config_check');
  }

  return {
    commands: Array.from(new Set(selected)),
    explicitlyRequested: task.metadata.requireValidation === true,
  };
}

function runDocCheckNative(
  files: string[],
  cwd: string,
  allowedRoots: string[],
  pathValidator: PathValidator
): { status: ValidationRunStatus; stdout: string; stderr: string; notes: string } {
  const docFiles = files.filter(f => /\.(md|txt|rst)$/i.test(f));
  if (docFiles.length === 0) {
    return {
      status: 'inconclusive',
      stdout: '',
      stderr: '',
      notes: 'Nenhum arquivo de documentação válido disponível para doc_check.',
    };
  }

  const issues: string[] = [];
  const verified: string[] = [];
  const linkPattern = /\[[^\]]+\]\(([^)]+)\)/g;

  for (const filePath of docFiles) {
    const content = readFileSync(filePath, 'utf-8');
    if (content.trim().length === 0) {
      issues.push(`${filePath}: documento vazio`);
      continue;
    }
    if (filePath.toLowerCase().endsWith('.md') && !/^#\s+.+/m.test(content)) {
      issues.push(`${filePath}: markdown sem cabeçalho principal (# )`);
    }

    let match: RegExpExecArray | null;
    linkPattern.lastIndex = 0;
    while ((match = linkPattern.exec(content)) !== null) {
      const target = match[1]?.split('#')[0]?.trim();
      if (!target || /^(https?:|mailto:|file:|#)/i.test(target)) continue;
      const candidateLink = isAbsolute(target)
        ? resolve(target)
        : resolve(dirname(filePath), target);
      const check = pathValidator.validatePath(candidateLink, {
        allowedRoots,
        allowNonExistent: false,
      });
      if (!check.safe) {
        issues.push(`${filePath}: link relativo quebrado ou fora da área autorizada (${target})`);
      }
    }
    verified.push(filePath);
  }

  if (issues.length > 0) {
    return {
      status: 'failed',
      stdout: verified.join('\n'),
      stderr: issues.join('\n'),
      notes: `${issues.length} problema(s) encontrado(s) na verificação documental em ${cwd}.`,
    };
  }

  return {
    status: 'passed',
    stdout: `Documentação verificada (${verified.length} arquivo(s)): ${verified.join(', ')}`,
    stderr: '',
    notes: 'Documentação íntegra (estrutura e links locais válidos).',
  };
}

function runConfigCheckNative(files: string[]): {
  status: ValidationRunStatus;
  stdout: string;
  stderr: string;
  notes: string;
} {
  const cfgFiles = files.filter(f => /\.(json|yaml|yml)$/i.test(f));
  if (cfgFiles.length === 0) {
    return {
      status: 'inconclusive',
      stdout: '',
      stderr: '',
      notes: 'Nenhum arquivo de configuração válido para validar.',
    };
  }

  const errors: string[] = [];
  const checked: string[] = [];

  for (const filePath of cfgFiles) {
    const raw = readFileSync(filePath, 'utf-8');
    if (filePath.toLowerCase().endsWith('.json')) {
      try {
        JSON.parse(raw);
        checked.push(filePath);
      } catch (err) {
        errors.push(
          `${filePath}: JSON inválido (${err instanceof Error ? err.message : 'parse error'})`
        );
      }
    } else {
      if (raw.trim().length === 0 || /\t/.test(raw)) {
        errors.push(`${filePath}: YAML vazio ou contém tabulação inválida`);
      } else {
        checked.push(filePath);
      }
    }
  }

  if (errors.length > 0) {
    return {
      status: 'failed',
      stdout: checked.join('\n'),
      stderr: errors.join('\n'),
      notes: `${errors.length} arquivo(s) de configuração inválido(s).`,
    };
  }

  return {
    status: 'passed',
    stdout: `Configurações válidas: ${checked.join(', ')}`,
    stderr: '',
    notes: `${checked.length} arquivo(s) de configuração validado(s).`,
  };
}

function spawnSafeProcess(
  executable: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<{
  status: ValidationRunStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  notes?: string;
}> {
  return new Promise(resolvePromise => {
    if (signal?.aborted) {
      resolvePromise({
        status: 'cancelled',
        exitCode: null,
        stdout: '',
        stderr: 'Validação cancelada antes do início.',
        notes: 'AbortSignal acionado.',
      });
      return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let cancelled = false;

    const child = spawn(executable, args, {
      cwd,
      env: createSanitizedValidationEnv(),
      shell: false,
      windowsHide: true,
    });

    const onAbort = () => {
      cancelled = true;
      child.kill();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    const finalize = (result: {
      status: ValidationRunStatus;
      exitCode: number | null;
      notes?: string;
    }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolvePromise({
        ...result,
        stdout: truncateAndSanitize(stdout),
        stderr: truncateAndSanitize(stderr),
      });
    };

    child.stdout.on('data', chunk => {
      if (stdout.length < MAX_OUTPUT_CHARS * 2) {
        stdout += Buffer.from(chunk).toString('utf-8');
      }
    });

    child.stderr.on('data', chunk => {
      if (stderr.length < MAX_OUTPUT_CHARS * 2) {
        stderr += Buffer.from(chunk).toString('utf-8');
      }
    });

    child.on('error', err => {
      const errno = (err as NodeJS.ErrnoException).code;
      stderr += err.message;
      const isUnavailable = errno === 'ENOENT' || errno === 'EINVAL';
      finalize({
        status: isUnavailable ? 'inconclusive' : 'failed',
        exitCode: null,
        notes: isUnavailable
          ? `Executável indisponível ou bloqueado sem shell no ambiente (${executable}).`
          : `Erro ao iniciar processo de validação: ${err.message}`,
      });
    });

    child.on('close', code => {
      if (cancelled) {
        finalize({ status: 'cancelled', exitCode: code, notes: 'Validação cancelada.' });
      } else if (timedOut) {
        finalize({
          status: 'timed_out',
          exitCode: code,
          notes: `Timeout de ${timeoutMs}ms excedido.`,
        });
      } else if (code === 0) {
        finalize({ status: 'passed', exitCode: 0, notes: 'Validação aprovada (exit 0).' });
      } else {
        finalize({
          status: 'failed',
          exitCode: code,
          notes: `Validação falhou (exit code ${String(code)}).`,
        });
      }
    });
  });
}

async function authorizeCommand(
  params: RunValidationsParams,
  commandId: string,
  args: string[]
): Promise<{ allowed: true } | { allowed: false; reason: string }> {
  if (!params.permissionManager) {
    return { allowed: true };
  }

  const check = await params.permissionManager.enforce(params.agentId, {
    type: 'command_exec',
    resource: commandId,
    args,
  });

  if (check.allowed) {
    return { allowed: true };
  }

  if (check.requiresApproval && params.approvalManager) {
    const decision = await params.approvalManager.request({
      agentId: params.agentId,
      type: 'command_exec',
      resource: commandId,
      preview: `Executar validação autorizada "${commandId}" (${args.join(' ')})`,
      details: { taskId: params.task.id, commandId, args },
    });
    if (decision === 'approve' || decision === 'approve_always') {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `Execução de "${commandId}" recusada na aprovação (${decision}).`,
    };
  }

  return {
    allowed: false,
    reason: check.reason ?? `Execução de "${commandId}" negada pelo PermissionManager.`,
  };
}

/** Run pertinent allowlisted post-delivery validations and persist structured results */
export async function runPostDeliveryValidations(
  params: RunValidationsParams
): Promise<ValidationSuiteSummary> {
  const pathValidator = params.pathValidator ?? new PathValidator(params.logger);
  const validFiles = collectValidFilePaths(params.deliverableSummary);
  const timeoutMs =
    typeof params.task.metadata.validationTimeoutMs === 'number'
      ? params.task.metadata.validationTimeoutMs
      : (params.timeoutMs ?? DEFAULT_VALIDATION_TIMEOUT_MS);

  if (params.allowedRoots.length === 0) {
    const selection = selectPertinentValidations(params.task, params.deliverableSummary);
    if (selection.commands.length === 0 && !selection.explicitlyRequested) {
      return {
        status: 'passed',
        requiredCount: 0,
        passedCount: 0,
        failedCount: 0,
        inconclusiveCount: 0,
        runs: [],
        notes: 'Nenhuma validação automática aplicável.',
      };
    }
    return {
      status: 'failed',
      requiredCount: Math.max(1, selection.commands.length),
      passedCount: 0,
      failedCount: Math.max(1, selection.commands.length),
      inconclusiveCount: 0,
      runs: [],
      notes: 'Validação negada: nenhum diretório autorizado (allowedRoots) configurado.',
    };
  }

  const rawCwd =
    typeof params.task.metadata.workingDirectory === 'string' &&
    params.task.metadata.workingDirectory.trim().length > 0
      ? resolve(params.task.metadata.workingDirectory)
      : resolve(params.allowedRoots[0]!);

  const cwdCheck = pathValidator.validatePath(rawCwd, {
    allowedRoots: params.allowedRoots,
    additionalProtectedPaths: params.additionalProtectedPaths,
    allowNonExistent: false,
  });

  if (!cwdCheck.safe || !cwdCheck.resolvedPath || !statSync(cwdCheck.resolvedPath).isDirectory()) {
    return {
      status: 'failed',
      requiredCount: 1,
      passedCount: 0,
      failedCount: 1,
      inconclusiveCount: 0,
      runs: [],
      notes: `Diretório de trabalho inválido para validação: ${cwdCheck.reason ?? rawCwd}`,
    };
  }

  const cwd = cwdCheck.resolvedPath;
  const { commands, explicitlyRequested } = selectPertinentValidations(
    params.task,
    params.deliverableSummary,
    cwd
  );

  if (commands.length === 0) {
    if (explicitlyRequested) {
      return {
        status: 'inconclusive',
        requiredCount: 1,
        passedCount: 0,
        failedCount: 0,
        inconclusiveCount: 1,
        runs: [],
        notes:
          'Validação obrigatória exigida, porém nenhum comando pertinente pôde ser determinado.',
      };
    }
    return {
      status: 'passed',
      requiredCount: 0,
      passedCount: 0,
      failedCount: 0,
      inconclusiveCount: 0,
      runs: [],
      notes: 'Nenhuma validação técnica adicional requerida para este tipo de entrega.',
    };
  }

  const runs: ValidationRunResult[] = [];
  const toolSearchRoot = params.projectRoot ?? cwd;

  for (const rawCommandId of commands) {
    const startedAt = Date.now();
    const runId = generateUUID();

    if (!ALLOWED_COMMAND_SET.has(rawCommandId)) {
      const deniedRun: ValidationRunResult = {
        id: runId,
        taskId: params.task.id,
        executionId: params.executionId,
        commandId: rawCommandId,
        executable: 'blocked',
        args: [],
        cwd,
        status: 'denied',
        exitCode: null,
        stdout: '',
        stderr: `Comando "${rawCommandId}" bloqueado pela allowlist de validação.`,
        durationMs: Date.now() - startedAt,
        startedAt,
        completedAt: Date.now(),
        notes: 'Bloqueio preventivo: comando arbitrário não permitido.',
      };
      runs.push(deniedRun);
      params.database?.saveValidationRun(deniedRun);
      params.database?.appendAuditLog({
        component: 'validation-runner',
        action: 'validation_command_blocked',
        agentId: params.agentId,
        payload: { taskId: params.task.id, commandId: rawCommandId },
      });
      continue;
    }

    const commandId = rawCommandId as ValidationCommandId;

    if (commandId === 'doc_check') {
      const auth = await authorizeCommand(params, commandId, validFiles);
      const outcome = auth.allowed
        ? runDocCheckNative(validFiles, cwd, params.allowedRoots, pathValidator)
        : { status: 'denied' as const, stdout: '', stderr: auth.reason, notes: auth.reason };
      const completedAt = Date.now();
      const record: ValidationRunResult = {
        id: runId,
        taskId: params.task.id,
        executionId: params.executionId,
        commandId,
        executable: 'builtin:doc_check',
        args: validFiles,
        cwd,
        status: outcome.status,
        exitCode: outcome.status === 'passed' ? 0 : 1,
        stdout: truncateAndSanitize(outcome.stdout),
        stderr: truncateAndSanitize(outcome.stderr),
        durationMs: completedAt - startedAt,
        startedAt,
        completedAt,
        notes: outcome.notes,
      };
      runs.push(record);
      params.database?.saveValidationRun(record);
      continue;
    }

    if (commandId === 'config_check') {
      const auth = await authorizeCommand(params, commandId, validFiles);
      const outcome = auth.allowed
        ? runConfigCheckNative(validFiles)
        : { status: 'denied' as const, stdout: '', stderr: auth.reason, notes: auth.reason };
      const completedAt = Date.now();
      const record: ValidationRunResult = {
        id: runId,
        taskId: params.task.id,
        executionId: params.executionId,
        commandId,
        executable: 'builtin:config_check',
        args: validFiles,
        cwd,
        status: outcome.status,
        exitCode: outcome.status === 'passed' ? 0 : 1,
        stdout: truncateAndSanitize(outcome.stdout),
        stderr: truncateAndSanitize(outcome.stderr),
        durationMs: completedAt - startedAt,
        startedAt,
        completedAt,
        notes: outcome.notes,
      };
      runs.push(record);
      params.database?.saveValidationRun(record);
      continue;
    }

    let executable = process.execPath;
    let args: string[] = [];
    let unavailableReason: string | null = null;

    switch (commandId) {
      case 'node_check': {
        const jsTargets = validFiles.filter(f => /\.(js|mjs|cjs)$/i.test(f));
        if (jsTargets.length === 0) {
          unavailableReason = 'Nenhum arquivo JavaScript disponível para node --check.';
        } else {
          executable = process.execPath;
          args = ['--check', jsTargets[0]!];
        }
        break;
      }
      case 'tsc_typecheck': {
        const tscScript = findNodeToolScript(toolSearchRoot, join('typescript', 'bin', 'tsc'));
        if (!tscScript) {
          unavailableReason = 'Binário TypeScript local não encontrado em node_modules.';
        } else {
          executable = process.execPath;
          args = [tscScript, '--noEmit'];
        }
        break;
      }
      case 'eslint_check': {
        const eslintScript = findNodeToolScript(toolSearchRoot, join('eslint', 'bin', 'eslint.js'));
        const lintTargets = validFiles.filter(f => /\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(f));
        if (!eslintScript || lintTargets.length === 0) {
          unavailableReason = !eslintScript
            ? 'ESLint local não encontrado em node_modules.'
            : 'Nenhum arquivo JS/TS elegível para ESLint.';
        } else {
          executable = process.execPath;
          args = [eslintScript, '--max-warnings', '0', ...lintTargets];
        }
        break;
      }
      case 'prettier_check': {
        const prettierScript = findNodeToolScript(
          toolSearchRoot,
          join('prettier', 'bin', 'prettier.cjs')
        );
        if (!prettierScript || validFiles.length === 0) {
          unavailableReason = 'Prettier local não encontrado ou sem arquivos válidos.';
        } else {
          executable = process.execPath;
          args = [prettierScript, '--check', ...validFiles];
        }
        break;
      }
      case 'vitest_run': {
        const vitestScript = findNodeToolScript(toolSearchRoot, join('vitest', 'vitest.mjs'));
        const testTargets = validFiles.filter(f => /\.(test|spec)\.(ts|tsx|js|mjs)$/i.test(f));
        if (!vitestScript) {
          unavailableReason = 'Vitest local não encontrado em node_modules.';
        } else {
          executable = process.execPath;
          args =
            testTargets.length > 0 ? [vitestScript, 'run', ...testTargets] : [vitestScript, 'run'];
        }
        break;
      }
      case 'python_py_compile': {
        const pyTargets = validFiles.filter(f => f.toLowerCase().endsWith('.py'));
        if (pyTargets.length === 0) {
          unavailableReason = 'Nenhum arquivo .py validado para py_compile.';
        } else {
          executable = 'python';
          args = ['-m', 'py_compile', ...pyTargets];
        }
        break;
      }
      case 'pytest_run': {
        executable = 'python';
        const pyTestTargets = validFiles.filter(f => f.toLowerCase().endsWith('.py'));
        args =
          pyTestTargets.length > 0
            ? ['-m', 'pytest', '-q', ...pyTestTargets]
            : ['-m', 'pytest', '-q'];
        break;
      }
      case 'maven_test': {
        if (!existsSync(join(cwd, 'pom.xml'))) {
          unavailableReason = 'pom.xml ausente no diretório de trabalho.';
        } else {
          executable = process.platform === 'win32' ? 'mvn.cmd' : 'mvn';
          args = ['-B', 'test'];
        }
        break;
      }
    }

    if (unavailableReason) {
      const completedAt = Date.now();
      const inconclusiveRun: ValidationRunResult = {
        id: runId,
        taskId: params.task.id,
        executionId: params.executionId,
        commandId,
        executable,
        args,
        cwd,
        status: 'inconclusive',
        exitCode: null,
        stdout: '',
        stderr: unavailableReason,
        durationMs: completedAt - startedAt,
        startedAt,
        completedAt,
        notes: unavailableReason,
      };
      runs.push(inconclusiveRun);
      params.database?.saveValidationRun(inconclusiveRun);
      continue;
    }

    const auth = await authorizeCommand(params, commandId, args);
    if (!auth.allowed) {
      const completedAt = Date.now();
      const deniedRun: ValidationRunResult = {
        id: runId,
        taskId: params.task.id,
        executionId: params.executionId,
        commandId,
        executable,
        args,
        cwd,
        status: 'denied',
        exitCode: null,
        stdout: '',
        stderr: auth.reason,
        durationMs: completedAt - startedAt,
        startedAt,
        completedAt,
        notes: auth.reason,
      };
      runs.push(deniedRun);
      params.database?.saveValidationRun(deniedRun);
      params.database?.appendAuditLog({
        component: 'validation-runner',
        action: 'validation_denied',
        agentId: params.agentId,
        payload: { taskId: params.task.id, commandId, reason: auth.reason },
      });
      continue;
    }

    // Never execute .cmd via shell:true; on Windows, resolve .cmd only for explicit mvn fallback if safe
    const execResult = await spawnSafeProcess(executable, args, cwd, timeoutMs, params.signal);
    const completedAt = Date.now();
    const record: ValidationRunResult = {
      id: runId,
      taskId: params.task.id,
      executionId: params.executionId,
      commandId,
      executable,
      args,
      cwd,
      status: execResult.status,
      exitCode: execResult.exitCode,
      stdout: execResult.stdout,
      stderr: execResult.stderr,
      durationMs: completedAt - startedAt,
      startedAt,
      completedAt,
      notes: execResult.notes,
    };

    runs.push(record);
    params.database?.saveValidationRun(record);
    params.logger?.info({
      action: 'validation_executed',
      agentId: params.agentId,
      payload: {
        taskId: params.task.id,
        commandId,
        status: record.status,
        exitCode: record.exitCode,
        durationMs: record.durationMs,
      },
    });
    params.database?.appendAuditLog({
      component: 'validation-runner',
      action: 'validation_executed',
      agentId: params.agentId,
      payload: {
        taskId: params.task.id,
        commandId,
        status: record.status,
        exitCode: record.exitCode,
        durationMs: record.durationMs,
      },
    });
  }

  const passedCount = runs.filter(r => r.status === 'passed').length;
  const failedCount = runs.filter(
    r =>
      r.status === 'failed' ||
      r.status === 'timed_out' ||
      r.status === 'cancelled' ||
      r.status === 'denied'
  ).length;
  const inconclusiveCount = runs.filter(
    r => r.status === 'inconclusive' || r.status === 'skipped'
  ).length;

  let suiteStatus: ValidationSuiteSummary['status'] = 'passed';
  if (failedCount > 0) {
    suiteStatus = 'failed';
  } else if (inconclusiveCount > 0 || passedCount === 0) {
    suiteStatus = 'inconclusive';
  }

  return {
    status: suiteStatus,
    requiredCount: runs.length,
    passedCount,
    failedCount,
    inconclusiveCount,
    runs,
    notes:
      suiteStatus === 'passed'
        ? `${passedCount}/${runs.length} validação(ões) técnica(s) aprovada(s).`
        : suiteStatus === 'failed'
          ? `${failedCount} validação(ões) falharam ou foram bloqueadas (${passedCount} aprovada(s)).`
          : `Resultado inconclusivo (${passedCount} aprovada(s), ${inconclusiveCount} inconclusiva(s)).`,
  };
}
