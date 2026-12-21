/**
 * Work context for a conversation turn (UI-SIMPLE-01).
 *
 * A chat with an agent used to know only its prompt and personality, so an orchestrator asked
 * "what are you doing?" had no idea. This builds a short, read-only summary of what the agent is
 * working on right now (its own tasks, and for a supervisor the team's), sent with each turn.
 * Pure: takes the rows, returns text. Nothing here changes a task.
 */

import type { Task, TaskStatus } from '@shared/types';

const ACTIVE: ReadonlySet<TaskStatus> = new Set<TaskStatus>([
  'pending',
  'assigned',
  'running',
  'waiting_approval',
  'paused',
]);

const STATUS_LABEL: Partial<Record<TaskStatus, string>> = {
  pending: 'na fila',
  assigned: 'atribuída',
  running: 'em execução',
  waiting_approval: 'aguardando aprovação',
  paused: 'pausada',
  completed: 'concluída',
  failed: 'falhou',
  cancelled: 'cancelada',
};

const MAX_OWN_ACTIVE = 8;
const MAX_OWN_RECENT = 3;
const MAX_TEAM = 12;
const RESULT_CHARS = 240;

export interface WorkContextInput {
  /** Organizational profile answering the chat; without one there is no work to report. */
  agentProfileId?: string;
  tasks: readonly Task[];
  /** Profile id → display name, used to say who holds a team task. */
  profileName: (id: string) => string | undefined;
  /** Departments this profile manages (orchestrator / manager). */
  managedDepartmentIds?: readonly string[];
  now: number;
}

function ago(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dias`;
}

function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function line(task: Task, now: number, who?: string): string {
  const status = STATUS_LABEL[task.status] ?? task.status;
  const step = task.workflowStepKey ? ` [etapa ${task.workflowStepKey}]` : '';
  const holder = who ? ` — ${who}` : '';
  return `- ${task.title}${step}: ${status}, ${ago(now - task.updatedAt)}${holder} (id ${task.id})`;
}

/** Summary text, or null when the agent has nothing to report. */
export function buildWorkContext(input: WorkContextInput): string | null {
  const { agentProfileId, tasks, now } = input;
  if (!agentProfileId) return null;

  const byRecent = [...tasks].sort((a, b) => b.updatedAt - a.updatedAt);
  const own = byRecent.filter(t => t.assigneeProfileId === agentProfileId);
  const ownActive = own.filter(t => ACTIVE.has(t.status)).slice(0, MAX_OWN_ACTIVE);
  const ownRecent = own.filter(t => !ACTIVE.has(t.status)).slice(0, MAX_OWN_RECENT);

  const managed = new Set(input.managedDepartmentIds ?? []);
  const team = byRecent
    .filter(
      t =>
        t.assigneeProfileId !== agentProfileId &&
        ACTIVE.has(t.status) &&
        (t.supervisorProfileId === agentProfileId ||
          (t.departmentId !== undefined && managed.has(t.departmentId)))
    )
    .slice(0, MAX_TEAM);

  if (ownActive.length === 0 && ownRecent.length === 0 && team.length === 0) return null;

  const parts: string[] = [
    '## Seu trabalho agora (dados do AI MANSION, atualizados nesta mensagem)',
  ];
  parts.push(
    ownActive.length > 0
      ? ['Suas tarefas abertas:', ...ownActive.map(t => line(t, now))].join('\n')
      : 'Você não tem tarefas abertas.'
  );
  if (ownRecent.length > 0) {
    parts.push(
      [
        'Suas últimas entregas:',
        ...ownRecent.map(t => {
          const out = t.result?.output
            ? `\n  Resultado: ${oneLine(t.result.output, RESULT_CHARS)}`
            : '';
          return `${line(t, now)}${out}`;
        }),
      ].join('\n')
    );
  }
  if (team.length > 0) {
    parts.push(
      [
        'Tarefas abertas da sua equipe:',
        ...team.map(t =>
          line(t, now, t.assigneeProfileId ? input.profileName(t.assigneeProfileId) : undefined)
        ),
      ].join('\n')
    );
  }
  parts.push(
    'Use isto para responder sobre o que você e a equipe estão fazendo. Se o usuário pedir uma correção numa entrega, diga qual tarefa (pelo id) será refeita.'
  );
  return parts.join('\n\n');
}

/** Message actually sent to the agent: the work context first, then what the user wrote. */
export function withWorkContext(content: string, context: string | null): string {
  if (!context) return content;
  return `${context}\n\n## Mensagem do usuário\n${content}`;
}
