import { describe, expect, it } from 'vitest';
import type { Character, OrganizationalAgentRuntimeState } from '@shared/types';
import type { ConversationSession } from '@shared/types/bridge';
import {
  groupAgentsByDepartment,
  hostCharacterId,
  pickProfileSession,
  unlinkedCharacters,
} from '../components/central/agents-hub-model';

function agent(id: string, over: Record<string, unknown> = {}): OrganizationalAgentRuntimeState {
  return {
    profile: { id, name: id, active: true, providerAdapterId: 'hermes', ...over },
    providerHealthy: true,
    providerStatus: 'idle',
    activeTaskCount: 0,
    effectiveAvailability: 'available',
  } as unknown as OrganizationalAgentRuntimeState;
}
const char = (id: string, agentId = 'claude') =>
  ({ id, name: id, agentId, function: '' }) as unknown as Character;

describe('agents-hub-model', () => {
  it('agrupa por departamento, deixa "Sem departamento" por último e busca sem acento', () => {
    const groups = groupAgentsByDepartment(
      [
        agent('Roteirista B', { departmentId: 'b' }),
        agent('Animador', { departmentId: 'a' }),
        agent('Solto'),
        agent('Inativo', { departmentId: 'a', active: false }),
      ],
      [
        { id: 'a', name: 'YouTube Canal A' },
        { id: 'b', name: 'YouTube Canal B' },
      ]
    );
    expect(groups.map(g => g.name)).toEqual([
      'YouTube Canal A',
      'YouTube Canal B',
      'Sem departamento',
    ]);
    expect(groups[0]!.agents.map(a => a.profile.id)).toEqual(['Animador']);
    const found = groupAgentsByDepartment(
      [agent('Animação', { departmentId: 'a' })],
      [{ id: 'a', name: 'Canal' }],
      'animacao'
    );
    expect(found[0]!.agents).toHaveLength(1);
  });

  it('personagens de teste e já ligadas ficam fora da lista de personagens', () => {
    const list = unlinkedCharacters(
      [char('hermes', 'hermes'), char('mock', 'mock'), char('claudinho')],
      [agent('p', { characterId: 'claudinho' })]
    );
    expect(list.map(c => c.id)).toEqual(['hermes']);
  });

  it('a conversa fica na personagem do agente, ou no Hermes como anfitrião', () => {
    const chars = [char('mock', 'mock'), char('hermes', 'hermes'), char('lyra')];
    expect(hostCharacterId({ characterId: 'lyra' }, chars)).toBe('lyra');
    expect(hostCharacterId({}, chars)).toBe('hermes');
    expect(hostCharacterId({ characterId: 'sumiu' }, chars)).toBe('hermes');
  });

  it('reabre sempre a mesma conversa do agente: a mais recente e ativa', () => {
    const s = (id: string, over: Partial<ConversationSession>) =>
      ({ id, status: 'active', lastMessageAt: 0, updatedAt: 0, ...over }) as ConversationSession;
    const picked = pickProfileSession(
      [
        s('velha', { agentProfileId: 'p', lastMessageAt: 1 }),
        s('nova', { agentProfileId: 'p', lastMessageAt: 5 }),
        s('arquivada', { agentProfileId: 'p', lastMessageAt: 9, status: 'archived' }),
        s('outra', { agentProfileId: 'q', lastMessageAt: 9 }),
      ],
      'p'
    );
    expect(picked?.id).toBe('nova');
  });
});
