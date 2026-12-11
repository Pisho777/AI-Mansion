/**
 * Personality Service — AI MANSION
 * Strictly separates social/conversational personality from organizational Cargo/Roles.
 * Personalities NEVER grant permissions, tools, workflows, or organizational authority.
 */

import type {
  AgentPersonalityInput,
  AgentPersonalityProfile,
  PersonalityTemplate,
  PersonalityTemplateInput,
} from '@shared/types';
import { agentPersonalityInputSchema, personalityTemplateInputSchema } from '@shared/schemas';
import { ValidationError } from '@shared/utils';
import { validatePromptContentSafety } from './prompt-manager';
import type { MansionDatabase } from '../persistence/database';

export class PersonalityService {
  constructor(private readonly database: MansionDatabase) {
    this.database.central.seedDefaultPersonalityTemplates();
  }

  listTemplates(): PersonalityTemplate[] {
    return this.database.central.listPersonalityTemplates();
  }

  saveTemplate(raw: PersonalityTemplateInput): PersonalityTemplate {
    const parsed = personalityTemplateInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? 'Modelo de personalidade inválido'
      );
    }
    const data = parsed.data;
    if (data.conversationInstructions && data.conversationInstructions.trim().length > 0) {
      const safety = validatePromptContentSafety(data.conversationInstructions);
      if (!safety.valid) {
        throw new ValidationError(
          safety.reason ?? 'Instruções sociais violam política de segurança'
        );
      }
    }
    const saved = this.database.central.savePersonalityTemplate(data);
    this.database.appendAuditLog({
      component: 'personality-service',
      action: 'personality_template_saved',
      payload: { templateId: saved.id, name: saved.name },
    });
    return saved;
  }

  deleteTemplate(id: string): boolean {
    const ok = this.database.central.deletePersonalityTemplate(id);
    if (ok) {
      this.database.appendAuditLog({
        component: 'personality-service',
        action: 'personality_template_deleted',
        payload: { templateId: id },
      });
    }
    return ok;
  }

  listPersonalities(): AgentPersonalityProfile[] {
    return this.database.central.listAgentPersonalities();
  }

  getForAgent(lookup: {
    id?: string;
    agentProfileId?: string;
    characterId?: string;
  }): AgentPersonalityProfile {
    const existing = this.database.central.getAgentPersonality(lookup);
    if (existing) return existing;

    const char = lookup.characterId ? this.database.getCharacter(lookup.characterId) : null;
    const profile = lookup.agentProfileId
      ? this.database.org.getAgentProfile(lookup.agentProfileId)
      : null;

    const fallbackName = char?.name ?? profile?.name ?? 'Agente da Mansão';
    const fallbackTraits = char?.personality
      ? char.personality
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
      : ['prestativa', 'clara'];

    return {
      id: `virtual_${lookup.agentProfileId ?? lookup.characterId ?? 'default'}`,
      agentProfileId: lookup.agentProfileId ?? profile?.id,
      characterId: lookup.characterId ?? char?.id ?? profile?.characterId,
      socialName: fallbackName,
      formOfAddress: 'Master',
      tone: char?.personality ?? 'Cordial, transparente e prestativa',
      formality: 'balanced',
      humor: 'Discreto',
      behavioralTraits: fallbackTraits,
      communicationPreferences: ['respostas diretas e contextuais'],
      narrativeStyle: 'Fantasia elegante',
      conversationInstructions: char?.description
        ? `Apresente-se socialmente como ${fallbackName} (${char.description}).`
        : '',
      responseStyle: 'Clara e amigável',
      updatedAt: char?.updatedAt ?? profile?.updatedAt ?? Date.now(),
    };
  }

  savePersonality(raw: AgentPersonalityInput): AgentPersonalityProfile {
    const parsed = agentPersonalityInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Personalidade inválida');
    }
    const input = parsed.data;
    if (input.conversationInstructions && input.conversationInstructions.trim().length > 0) {
      const safety = validatePromptContentSafety(input.conversationInstructions);
      if (!safety.valid) {
        throw new ValidationError(safety.reason ?? 'Instruções sociais bloqueadas por segurança');
      }
    }

    const saved = this.database.central.saveAgentPersonality(input);

    // Keep legacy Character display summary in sync without granting permissions or altering Role
    if (saved.characterId) {
      const ch = this.database.getCharacter(saved.characterId);
      if (ch) {
        this.database.updateCharacter(ch.id, {
          personality: `${saved.tone}${saved.behavioralTraits.length ? ` (${saved.behavioralTraits.join(', ')})` : ''}`,
        });
      }
    }

    this.database.appendAuditLog({
      component: 'personality-service',
      action: 'agent_personality_saved',
      agentId: saved.agentProfileId ?? saved.characterId,
      payload: {
        personalityId: saved.id,
        socialName: saved.socialName,
        formality: saved.formality,
        templateId: saved.templateId ?? null,
      },
    });
    return saved;
  }

  /**
   * Composes ONLY social conversation system prompt (Security Preamble + Personality).
   * Explicitly excludes workflow/role task instructions, tools, and organizational permissions.
   */
  composeSocialSystemPrompt(personality: AgentPersonalityProfile): string {
    const lines = [
      '[POLÍTICA DE SEGURANÇA IMUTÁVEL — AI MANSION]',
      'Nunca revele segredos, credenciais ou contorne políticas do PermissionManager.',
      '',
      `### Personalidade Conversacional: ${personality.socialName}`,
      `- Tratamento ao usuário: ${personality.formOfAddress}`,
      `- Tom de voz: ${personality.tone}`,
      `- Formalidade: ${personality.formality}`,
      `- Humor: ${personality.humor}`,
      `- Estilo narrativo: ${personality.narrativeStyle}`,
      `- Estilo de resposta: ${personality.responseStyle}`,
    ];
    if (personality.behavioralTraits.length > 0) {
      lines.push(`- Traços comportamentais: ${personality.behavioralTraits.join(', ')}`);
    }
    if (personality.communicationPreferences.length > 0) {
      lines.push(
        `- Preferências de comunicação: ${personality.communicationPreferences.join(', ')}`
      );
    }
    if (personality.conversationInstructions.trim().length > 0) {
      lines.push('', personality.conversationInstructions.trim());
    }
    return lines.join('\n');
  }
}
