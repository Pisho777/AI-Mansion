/**
 * Pure model for the unified "Agentes" screen (UI-SIMPLE-01): one list of the real workers
 * (organizational agent profiles) grouped by department, plus the 3D characters that are not a
 * worker yet. No React, testable.
 */

import type { Character, OrganizationalAgentRuntimeState } from '@shared/types';
import type { ConversationSession } from '@shared/types/bridge';

export interface AgentGroup {
  id: string;
  name: string;
  agents: OrganizationalAgentRuntimeState[];
}

const NO_DEPARTMENT = '__sem_departamento__';

function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Test/simulation characters stay out of the user's lists. */
export function isTestCharacter(c: Pick<Character, 'agentId'>): boolean {
  return c.agentId === 'mock';
}

export function groupAgentsByDepartment(
  agents: readonly OrganizationalAgentRuntimeState[],
  departments: ReadonlyArray<{ id: string; name: string }>,
  query = ''
): AgentGroup[] {
  const q = fold(query.trim());
  const deptName = new Map(departments.map(d => [d.id, d.name]));
  const groups = new Map<string, AgentGroup>();
  for (const entry of agents) {
    const p = entry.profile;
    if (!p.active) continue;
    const known = p.departmentId !== undefined && deptName.has(p.departmentId);
    const gid = known ? p.departmentId! : NO_DEPARTMENT;
    const gname = known ? deptName.get(gid)! : 'Sem departamento';
    if (q) {
      const hay = fold(`${p.name} ${entry.roleName ?? ''} ${gname} ${p.modelId ?? ''}`);
      if (!hay.includes(q)) continue;
    }
    let g = groups.get(gid);
    if (!g) {
      g = { id: gid, name: gname, agents: [] };
      groups.set(gid, g);
    }
    g.agents.push(entry);
  }
  for (const g of groups.values())
    g.agents.sort((a, b) => a.profile.name.localeCompare(b.profile.name));
  return [...groups.values()].sort((a, b) => {
    if (a.id === NO_DEPARTMENT) return 1;
    if (b.id === NO_DEPARTMENT) return -1;
    return a.name.localeCompare(b.name);
  });
}

/** Characters that no worker uses, minus test ones: they still get their own entry. */
export function unlinkedCharacters(
  characters: readonly Character[],
  agents: readonly OrganizationalAgentRuntimeState[],
  query = ''
): Character[] {
  const linked = new Set(agents.map(a => a.profile.characterId).filter(Boolean));
  const q = fold(query.trim());
  return characters
    .filter(c => !isTestCharacter(c) && !linked.has(c.id))
    .filter(c => !q || fold(`${c.name} ${c.function}`).includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Conversations are stored under a character. A worker without a character of its own keeps its
 * conversation under a host character (Hermes when present), bound to the worker's profile.
 */
export function hostCharacterId(
  profile: { characterId?: string },
  characters: readonly Character[]
): string | null {
  if (profile.characterId && characters.some(c => c.id === profile.characterId)) {
    return profile.characterId;
  }
  const real = characters.filter(c => !isTestCharacter(c));
  return (real.find(c => c.id === 'hermes') ?? real[0] ?? characters[0])?.id ?? null;
}

/** The worker's one conversation: the most recent active session bound to its profile. */
export function pickProfileSession(
  sessions: readonly ConversationSession[],
  profileId: string
): ConversationSession | null {
  return (
    sessions
      .filter(s => s.agentProfileId === profileId && s.status === 'active')
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt || b.updatedAt - a.updatedAt)[0] ?? null
  );
}
