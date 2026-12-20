/**
 * Agent activity panel — view model (OBS-ACTIVITY-01). Pure helpers, unit-tested.
 * Labels distinguish what was reported (confirmed), derived (inferred), unavailable
 * and stale. Nothing here fabricates progress.
 */
import type {
  AgentActivityEvent,
  AgentActivityKind,
  AgentActivityReliability,
  AgentDisplayState,
} from '@shared/types/activity';

export type ActivityTone = 'neutral' | 'info' | 'success' | 'warning' | 'error' | 'gold';

export const DISPLAY_STATE_LABEL: Record<AgentDisplayState, { label: string; tone: ActivityTone }> =
  {
    offline: { label: 'Desconectado', tone: 'neutral' },
    idle: { label: 'Ocioso', tone: 'neutral' },
    conversing: { label: 'Conversando', tone: 'info' },
    thinking: { label: 'Pensando', tone: 'info' },
    responding: { label: 'Respondendo', tone: 'info' },
    using_tool: { label: 'Usando ferramenta', tone: 'gold' },
    executing_task: { label: 'Executando tarefa', tone: 'gold' },
    waiting_approval: { label: 'Aguardando aprovação', tone: 'warning' },
    waiting_user: { label: 'Aguardando você', tone: 'warning' },
    blocked: { label: 'Bloqueado', tone: 'error' },
    error: { label: 'Erro', tone: 'error' },
    completed: { label: 'Concluído', tone: 'success' },
  };

export const KIND_LABEL: Record<AgentActivityKind, string> = {
  task_received: 'Tarefa recebida',
  task_completed: 'Tarefa concluída',
  task_failed: 'Tarefa falhou',
  run_started: 'Execução iniciada',
  run_completed: 'Execução concluída',
  run_failed: 'Execução falhou',
  run_cancelled: 'Execução cancelada',
  tool_started: 'Ferramenta iniciada',
  tool_completed: 'Ferramenta concluída',
  tool_failed: 'Ferramenta falhou',
  file_read: 'Arquivo lido',
  file_write: 'Arquivo alterado',
  file_delete: 'Arquivo removido',
  approval_requested: 'Aprovação solicitada',
  approval_resolved: 'Aprovação respondida',
  message_sent: 'Mensagem do Master',
  message_completed: 'Resposta do agente',
  progress: 'Progresso informado',
  subagent: 'Subagente',
  error: 'Erro',
};

export function kindTone(kind: AgentActivityKind): ActivityTone {
  if (kind.endsWith('_failed') || kind === 'error') return 'error';
  if (kind === 'approval_requested') return 'warning';
  if (kind.endsWith('_completed') || kind === 'approval_resolved') return 'success';
  if (kind.startsWith('tool_') || kind === 'task_received') return 'gold';
  return 'info';
}

export function reliabilityLabel(r: AgentActivityReliability): string | null {
  if (r === 'inferred') return 'inferido';
  if (r === 'unknown') return 'origem não informada';
  return null;
}

export function formatClock(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function formatDuration(ms: number | null): string | null {
  if (ms === null || ms <= 0) return null;
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${Math.round(s % 60)} s`;
}

/** Merge a live append into the list: replace by id (enriched entries), keep order, cap size. */
export function mergeActivity(
  list: AgentActivityEvent[],
  incoming: AgentActivityEvent,
  cap = 300
): AgentActivityEvent[] {
  const idx = list.findIndex(e => e.id === incoming.id);
  const next = idx >= 0 ? list.map((e, i) => (i === idx ? incoming : e)) : [...list, incoming];
  next.sort((a, b) => a.sequence - b.sequence);
  return next.length > cap ? next.slice(next.length - cap) : next;
}

/** Does this event belong to the agent shown in the panel? */
export function belongsTo(
  event: AgentActivityEvent,
  target: { profileId: string | null; characterId: string | null }
): boolean {
  if (target.profileId && event.profileId) return event.profileId === target.profileId;
  if (target.characterId) return event.characterId === target.characterId;
  return false;
}
