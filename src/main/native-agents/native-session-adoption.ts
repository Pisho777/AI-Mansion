/**
 * Native Session Adoption — AI MANSION
 * Continues in the mansion a conversation that an agent already keeps. The agent reopens its own
 * session, so nothing is sent again; the messages copied here are only for the user to read, and
 * for continuity if the agent ever loses that session.
 */

import type {
  ConversationSession,
  CreateSessionRequest,
  NativeAgentKind,
  NativeSessionDetail,
} from '@shared/types';
import { generateUUID, ValidationError } from '@shared/utils';
import type { OrganizationService } from '../orchestration/organization-service';
import type { MansionDatabase } from '../persistence/database';

/** Key each adapter uses for its native session id in the stored resume state */
const STATE_KEY: Record<NativeAgentKind, string> = {
  claude: 'claudeSessionId',
  codex: 'codexThreadId',
  antigravity: 'acpSessionId',
};

export interface NativeSessionAdoptionDeps {
  database: MansionDatabase;
  org: Pick<OrganizationService, 'saveAgentProfile'>;
  createSession: (input: CreateSessionRequest) => Promise<ConversationSession>;
}

export class NativeSessionAdoption {
  private readonly pending = new Map<string, Promise<ConversationSession>>();

  constructor(private readonly deps: NativeSessionAdoptionDeps) {}

  /** Conversation of the app that already uses this native session, if any. */
  find(kind: NativeAgentKind, nativeId: string): ConversationSession | null {
    return this.deps.database.findSessionByProviderState(STATE_KEY[kind], nativeId);
  }

  adopt(detail: NativeSessionDetail): Promise<ConversationSession> {
    const { kind, id } = detail.session;
    const key = `${kind}:${id}`;
    const running = this.pending.get(key);
    if (running) return running;
    const work = this.create(detail).finally(() => this.pending.delete(key));
    this.pending.set(key, work);
    return work;
  }

  private async create(detail: NativeSessionDetail): Promise<ConversationSession> {
    const { database } = this.deps;
    const { kind, id, title, cwd, updatedAt } = detail.session;
    const existing = this.find(kind, id);
    if (existing) return existing;
    if (!detail.resumable) {
      throw new ValidationError(detail.reason ?? 'Esta conversa não pode ser continuada.');
    }

    const agentProfileId = this.plainAgent(kind);
    const profile = database.org.getAgentProfile(agentProfileId);
    const characters = database.listCharacters();
    const character = characters.find(c => c.id === profile?.characterId) ?? characters[0];
    if (!character) throw new ValidationError('Crie um personagem para apresentar a conversa.');

    const session = await this.deps.createSession({
      characterId: character.id,
      title,
      agentProfileId,
    });
    database.setSessionResumeState(session.id, 'provider_resumable', {
      [STATE_KEY[kind]]: id,
      nativeCwd: cwd,
    });
    const start = (updatedAt || session.createdAt) - detail.messages.length;
    detail.messages.forEach((message, index) =>
      database.appendConversationMessage({
        id: generateUUID(),
        characterId: character.id,
        sessionId: session.id,
        role: message.role === 'user' ? 'user' : 'assistant',
        content: message.text,
        status: 'completed',
        timestamp: start + index,
      })
    );
    return database.getSessionRecord(session.id) ?? session;
  }

  /**
   * An agent without a prompt or folder of its own: the conversation keeps the ones it started
   * with, and agents the user configured for a role do not take over outside conversations.
   */
  private plainAgent(kind: NativeAgentKind): string {
    const { database, org } = this.deps;
    const accounts = database.central.listProviderConfigs().filter(c => c.providerKind === kind);
    const account = accounts.find(c => c.enabled);
    if (!account) throw new ValidationError('Conecte este agente antes de continuar a conversa.');
    const plain = database.org
      .listAgentProfiles()
      .find(
        p =>
          p.active &&
          p.providerConfigId === account.id &&
          !p.systemPrompt.trim() &&
          !p.workingDirectory &&
          !p.channelId
      );
    if (plain) return plain.id;
    return org.saveAgentProfile({
      name: account.name,
      description: 'Continua conversas que já existiam neste agente.',
      providerAdapterId: account.adapterId,
      providerConfigId: account.id,
    }).id;
  }
}
