import type { BadgeTone } from './index';

/** The five visual tones a status dot can take (same names as `.mansion-status-dot--*`). */
export type AgentStatusTone = 'idle' | 'busy' | 'approval' | 'error' | 'offline';

/**
 * Portuguese labels for every agent / session status. They match the world nameplates in
 * Godot (`godot/scripts/ui/agent_status_text.gd`), so a state reads the same in both places.
 */
const AGENT_STATUS_LABELS: Record<string, string> = {
  idle: 'ocioso',
  thinking: 'pensando',
  working: 'trabalhando',
  researching: 'pesquisando',
  waiting_response: 'aguardando resposta',
  waiting_approval: 'aguardando aprovação',
  finalizing: 'finalizando',
  error: 'erro',
  paused: 'pausada',
  disconnected: 'desconectado',
  offline: 'offline',
  initializing: 'iniciando',
  simulated: 'simulação',
};

export function agentStatusLabel(status: string): string {
  return AGENT_STATUS_LABELS[status] ?? status;
}

/** Maps a status to its dot tone. Unknown statuses fall back on the connection flag. */
export function agentStatusTone(status: string, connected = true): AgentStatusTone {
  switch (status) {
    case 'thinking':
    case 'working':
    case 'researching':
    case 'waiting_response':
    case 'finalizing':
      return 'busy';
    case 'waiting_approval':
    case 'paused':
      return 'approval';
    case 'error':
      return 'error';
    case 'disconnected':
    case 'offline':
    case 'initializing':
      return 'offline';
    case 'idle':
      return connected ? 'idle' : 'offline';
    default:
      return connected ? 'idle' : 'offline';
  }
}

const TONE_TO_BADGE: Record<AgentStatusTone, BadgeTone> = {
  idle: 'success',
  busy: 'info',
  approval: 'warning',
  error: 'danger',
  offline: 'neutral',
};

export function agentStatusBadgeTone(tone: AgentStatusTone): BadgeTone {
  return TONE_TO_BADGE[tone];
}
