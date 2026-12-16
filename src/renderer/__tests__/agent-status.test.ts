import { filterNativeSessions } from '../components/central/NativeSessionsList';
import { describe, expect, it } from 'vitest';
import {
  agentStatusBadgeTone,
  agentStatusLabel,
  agentStatusTone,
} from '../components/ui/agent-status';
import { sessionStatusLabel } from '../components/central/conversation-panel-model';

describe('agent status chip model', () => {
  it('uses the same Portuguese words as the world nameplates', () => {
    expect(agentStatusLabel('idle')).toBe('ocioso');
    expect(agentStatusLabel('thinking')).toBe('pensando');
    expect(agentStatusLabel('working')).toBe('trabalhando');
    expect(agentStatusLabel('researching')).toBe('pesquisando');
    expect(agentStatusLabel('waiting_approval')).toBe('aguardando aprovação');
    expect(agentStatusLabel('error')).toBe('erro');
    expect(agentStatusLabel('paused')).toBe('pausada');
    expect(agentStatusLabel('disconnected')).toBe('desconectado');
    expect(agentStatusLabel('offline')).toBe('offline');
  });

  it('keeps unknown statuses readable instead of dropping them', () => {
    expect(agentStatusLabel('custom_state')).toBe('custom_state');
  });

  it('the conversations panel reads the same label', () => {
    expect(sessionStatusLabel('idle')).toBe(agentStatusLabel('idle'));
    expect(sessionStatusLabel('waiting_approval')).toBe('aguardando aprovação');
  });

  it('maps statuses to the five dot tones', () => {
    expect(agentStatusTone('working')).toBe('busy');
    expect(agentStatusTone('waiting_approval')).toBe('approval');
    expect(agentStatusTone('paused')).toBe('approval');
    expect(agentStatusTone('error')).toBe('error');
    expect(agentStatusTone('disconnected')).toBe('offline');
    expect(agentStatusTone('idle', true)).toBe('idle');
    expect(agentStatusTone('idle', false)).toBe('offline');
  });

  it('chip color follows the dot tone', () => {
    expect(agentStatusBadgeTone('idle')).toBe('success');
    expect(agentStatusBadgeTone('busy')).toBe('info');
    expect(agentStatusBadgeTone('approval')).toBe('warning');
    expect(agentStatusBadgeTone('error')).toBe('danger');
    expect(agentStatusBadgeTone('offline')).toBe('neutral');
  });
});

describe('native conversation search', () => {
  it('matches every word against title and folder', () => {
    const session = (title: string, cwd: string) => ({
      kind: 'codex' as const,
      id: title,
      title,
      cwd,
      updatedAt: 0,
    });
    const all = [session('Corrigir login', 'D:\\Mansao'), session('Login', 'D:\\Outro')];
    expect(filterNativeSessions(all, 'mansao LOGIN').map(s => s.title)).toEqual(['Corrigir login']);
    expect(filterNativeSessions(all, '  ')).toHaveLength(2);
  });
});
