/**
 * Effective agent binding resolver — AI MANSION (ADR-012 §2.2)
 *
 * Decides, for one conversation turn, which operational agent answers and on which
 * account / runtime instance / model, without mixing those concepts with the character:
 *
 *   session.agentProfileId → character.organizationalAgentId → profile linked to the character
 *   → legacy character binding (character.agentId + character.modelId).
 *
 * From the agent: account (providerConfigId) → the account's runtime instance (adapterId);
 * model = agent model, else the account's default model; operational prompt = agent prompt.
 */

import type { Character, OrganizationalAgentProfile } from '@shared/types';
import type { ConversationSession } from '@shared/types/bridge';
import type { MansionDatabase } from '../persistence/database';
import { nonEmpty } from '../adapters/cloud-api-common';

export type BindingSource = 'session_agent' | 'character_agent' | 'character_legacy';

export interface EffectiveAgentBinding {
  /** Registry id of the runtime instance that executes the turn */
  adapterId: string;
  modelId?: string;
  providerConfigId?: string;
  providerKind?: string;
  accountLabel?: string;
  agentProfileId?: string;
  agentName?: string;
  roleId?: string;
  /** Operational (professional) prompt of the agent; social personality is composed elsewhere */
  operationalPrompt?: string;
  tools: string[];
  skills: string[];
  workingDirectory?: string;
  source: BindingSource;
}

type BindingDb = Pick<MansionDatabase, 'central' | 'org'>;

/** Runtime instance of an agent: the account's adapter when an account is set. */
export function adapterIdForProfile(db: BindingDb, profile: OrganizationalAgentProfile): string {
  if (profile.providerConfigId) {
    const account = db.central.getProviderConfig(profile.providerConfigId);
    if (account) return account.adapterId;
  }
  return profile.providerAdapterId;
}

export function findCharacterAgentProfile(
  db: BindingDb,
  character: Character
): OrganizationalAgentProfile | null {
  if (character.organizationalAgentId) {
    const p = db.org.getAgentProfile(character.organizationalAgentId);
    if (p?.active) return p;
  }
  return db.org.listAgentProfiles().find(p => p.characterId === character.id) ?? null;
}

export function bindingFromProfile(
  db: BindingDb,
  profile: OrganizationalAgentProfile,
  source: BindingSource
): EffectiveAgentBinding {
  const account = profile.providerConfigId
    ? db.central.getProviderConfig(profile.providerConfigId)
    : null;
  // "auto": the CEO picks the model per task step; outside a task the account default runs.
  const modelId =
    (profile.modelId === 'auto' ? undefined : nonEmpty(profile.modelId)) ??
    nonEmpty(account?.defaultModel);
  return {
    adapterId: account?.adapterId ?? profile.providerAdapterId,
    modelId,
    providerConfigId: account?.id,
    providerKind: account?.providerKind,
    accountLabel: account?.accountLabel,
    agentProfileId: profile.id,
    agentName: profile.name,
    roleId: profile.roleId,
    operationalPrompt: nonEmpty(profile.systemPrompt),
    tools: profile.tools,
    skills: profile.skills,
    workingDirectory: profile.workingDirectory,
    source,
  };
}

export function resolveEffectiveBinding(
  db: BindingDb,
  character: Character,
  session?: Pick<ConversationSession, 'agentProfileId'> | null
): EffectiveAgentBinding {
  if (session?.agentProfileId) {
    const p = db.org.getAgentProfile(session.agentProfileId);
    if (p?.active) return bindingFromProfile(db, p, 'session_agent');
  }
  const linked = findCharacterAgentProfile(db, character);
  if (linked) return bindingFromProfile(db, linked, 'character_agent');
  return {
    adapterId: character.agentId,
    modelId: nonEmpty(character.modelId),
    tools: character.tools,
    skills: [],
    source: 'character_legacy',
  };
}

/**
 * Turn instructions: the agent's professional prompt first, the character's social personality
 * second. They stay separate sections so neither silently overrides the other.
 */
export function composeTurnInstructions(
  binding: EffectiveAgentBinding,
  socialPrompt?: string,
  sharedLibrary?: string | null
): string | undefined {
  const parts: string[] = [];
  if (binding.operationalPrompt) {
    parts.push(
      `## Função operacional${binding.agentName ? ` — ${binding.agentName}` : ''}\n${binding.operationalPrompt}`
    );
  }
  if (socialPrompt?.trim())
    parts.push(`## Personalidade e estilo de conversa\n${socialPrompt.trim()}`);
  if (sharedLibrary) parts.push(`## Biblioteca compartilhada\n${sharedLibrary}`);
  return parts.length > 0 ? parts.join('\n\n') : undefined;
}
