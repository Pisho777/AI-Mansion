/**
 * Task contracts — AI MANSION (OPS-AUTO)
 * Every delegated task gets a structured, persistent, versioned contract (task_contracts).
 * The contract belongs to the task, so it survives reassignment between agents: a new version is
 * written when the responsible agent, the instructions or the state change.
 */

import type {
  ContractAttempt,
  OperationsPolicy,
  PremiseRule,
  StepContractSpec,
  Task,
  TaskContract,
} from '@shared/types';
import { generateUUID } from '@shared/utils';
import type { MansionDatabase } from '../persistence/database';

export function stepContractOf(task: Task): StepContractSpec {
  const raw = task.metadata.stepContract ?? task.metadata.contractSpec;
  return raw && typeof raw === 'object' ? (raw as StepContractSpec) : {};
}

function masterPremisesOf(task: Task): PremiseRule[] {
  const raw = task.metadata.masterPremises;
  return Array.isArray(raw) ? (raw as PremiseRule[]) : [];
}

export function buildContract(
  database: MansionDatabase,
  task: Task,
  policy: OperationsPolicy,
  previous: TaskContract | null,
  changeReason: string
): TaskContract {
  const spec = stepContractOf(task);
  const project = task.projectId ? database.org.getProject(task.projectId) : null;
  const now = Date.now();
  const premises = [...masterPremisesOf(task), ...(spec.premises ?? [])];
  const deliverables = spec.files ?? [];
  const instructions =
    typeof task.metadata.stepInstructions === 'string'
      ? task.metadata.stepInstructions
      : task.description;
  const constraints = [
    task.channelId
      ? `Escopo restrito ao canal ${task.channelId}; arquivos de outros canais são proibidos.`
      : 'Escopo global; workspaces de canais são proibidos.',
    'Não sobrescrever entregas aprovadas anteriormente.',
    ...premises.map(p => p.description),
  ];
  return {
    id: previous?.id ?? generateUUID(),
    taskId: task.id,
    version: (previous?.version ?? 0) + 1,
    objective: `${task.title}\n${instructions}`.slice(0, 8000),
    masterObjective:
      (typeof task.metadata.goalTitle === 'string' ? task.metadata.goalTitle : undefined) ??
      project?.objective ??
      task.title,
    premises,
    constraints,
    context: [
      project ? `Projeto: ${project.name}` : '',
      task.workflowStepKey ? `Etapa: ${task.workflowStepKey}` : '',
      task.dependencies.length > 0 ? `Depende de: ${task.dependencies.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    responsibleProfileId: task.assigneeProfileId,
    responsibleAdapterId: task.assignee,
    inputs: [...task.dependencies],
    deliverables,
    filePaths: deliverables.map(d => d.path),
    acceptanceCriteria: [...task.acceptanceCriteria],
    requiredEvidence: spec.requiredEvidence ?? [],
    consistency: spec.consistency ?? [],
    dependencies: [...task.dependencies],
    allowedTools: spec.allowedTools ?? [],
    limits: {
      maxAttempts: policy.maxRecoveryAttemptsPerTask,
      timeoutMs:
        typeof task.metadata.stepTimeoutMs === 'number' ? task.metadata.stepTimeoutMs : undefined,
      maxWallClockMs: policy.maxTaskWallClockMs,
    },
    state: task.status,
    attempts: previous?.attempts ?? [],
    channelId: task.channelId,
    projectId: task.projectId,
    workflowRunId: task.workflowRunId,
    stepKey: task.workflowStepKey,
    changeReason,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
}

/** Create the first version or a new one when the responsible agent changed. */
export function ensureContract(
  database: MansionDatabase,
  task: Task,
  policy: OperationsPolicy
): TaskContract {
  const latest = database.operations.getLatestContract(task.id);
  if (!latest) {
    return database.operations.saveContractVersion(
      buildContract(database, task, policy, null, 'Contrato criado na delegação')
    );
  }
  if (
    latest.responsibleProfileId !== task.assigneeProfileId ||
    latest.responsibleAdapterId !== task.assignee
  ) {
    return database.operations.saveContractVersion(
      buildContract(
        database,
        task,
        policy,
        latest,
        `Responsável alterado para ${task.assigneeProfileId ?? task.assignee ?? 'desconhecido'}`
      )
    );
  }
  return latest;
}

/** Append an attempt as a new contract version (history is never rewritten). */
export function recordContractAttempt(
  database: MansionDatabase,
  task: Task,
  policy: OperationsPolicy,
  attempt: Omit<ContractAttempt, 'attempt' | 'at'>,
  reason: string
): TaskContract {
  const latest = ensureContract(database, task, policy);
  const next = buildContract(database, task, policy, latest, reason);
  next.attempts = [
    ...latest.attempts,
    { ...attempt, attempt: latest.attempts.length + 1, at: Date.now() },
  ];
  return database.operations.saveContractVersion(next);
}

export function contractHasRules(contract: TaskContract): boolean {
  return (
    contract.deliverables.length > 0 ||
    contract.premises.length > 0 ||
    contract.requiredEvidence.length > 0 ||
    contract.consistency.length > 0
  );
}

/** Text shown to the executor so it knows exactly what will be checked. */
export function formatContractBrief(contract: TaskContract): string | null {
  if (!contractHasRules(contract)) return null;
  const lines = [
    `CONTRATO DA TAREFA v${contract.version} (verificado por validador independente):`,
  ];
  lines.push(`Objetivo original do Master: ${contract.masterObjective}`);
  for (const file of contract.deliverables) {
    const fields = (file.requiredFields ?? []).map(f => f.name);
    lines.push(
      `- Criar/atualizar o arquivo "${file.path}"${
        fields.length > 0
          ? ` com os campos obrigatórios: ${fields.join(', ')} (formato "campo: valor")`
          : ''
      }${file.mustContain?.length ? `; deve conter: ${file.mustContain.join(', ')}` : ''}.`
    );
  }
  for (const p of contract.premises) {
    lines.push(
      `- Premissa do Master: ${p.description}${
        p.requiredTerms?.length ? ` (obrigatório: ${p.requiredTerms.join(', ')})` : ''
      }${p.forbiddenTerms?.length ? ` (proibido: ${p.forbiddenTerms.join(', ')})` : ''}`
    );
  }
  if (contract.requiredEvidence.length > 0) {
    lines.push(`- Evidências obrigatórias: ${contract.requiredEvidence.join(', ')}`);
  }
  for (const c of contract.consistency) {
    lines.push(
      `- O campo "${c.field}" deve repetir exatamente o valor de "${c.withField ?? c.field}" da etapa "${c.withStepKey}".`
    );
  }
  return lines.join('\n');
}
