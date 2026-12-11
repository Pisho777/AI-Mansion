import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveSessionView,
  OperationalAgentSummary,
  ProviderConfigRecord,
} from '@shared/types';
import { useMansionStore } from '../../store/useMansionStore';
import { Badge, Button } from '../ui';
import {
  agentBlockReason,
  defaultConversationTitle,
  groupByProvider,
  sessionStatusLabel,
  sessionStatusTone,
  sortSessions,
  upsertSession,
  type ProviderAccountState,
  type ProviderGroup,
} from './conversation-panel-model';

type Notify = (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;

export interface LiveConversations {
  sessions: ActiveSessionView[];
  agents: OperationalAgentSummary[];
  accounts: ProviderConfigRecord[];
  loading: boolean;
  refresh: () => Promise<void>;
}

/**
 * Active sessions (each one a bot) plus the operational agents and provider accounts, kept live
 * through `agentChat.onSessionState` (contract §1.3). Agents/accounts refresh on demand.
 */
export function useLiveConversations(onNotification: Notify): LiveConversations {
  const [sessions, setSessions] = useState<ActiveSessionView[]>([]);
  const [agents, setAgents] = useState<OperationalAgentSummary[]>([]);
  const [accounts, setAccounts] = useState<ProviderConfigRecord[]>([]);
  const [loading, setLoading] = useState(true);
  // The parent may pass a new callback each render; keep refresh/subscription stable.
  const notifyRef = useRef(onNotification);
  notifyRef.current = onNotification;

  const refresh = useCallback(async () => {
    const api = window.aiMansion;
    try {
      const [active, ops, accts] = await Promise.all([
        api.agentChat.activeSessions(),
        api.agentChat.agents(),
        api.providers.list().catch(() => [] as ProviderConfigRecord[]),
      ]);
      setSessions(sortSessions(active));
      setAgents(ops);
      setAccounts(accts);
    } catch (error) {
      notifyRef.current(
        error instanceof Error ? error.message : 'Falha ao carregar as conversas',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const unsubscribe = window.aiMansion.agentChat.onSessionState(event => {
      setSessions(prev => upsertSession(prev, event.session));
    });
    return () => unsubscribe();
  }, [refresh]);

  return { sessions, agents, accounts, loading, refresh };
}

interface ConversationsSidePanelProps {
  live: LiveConversations;
  selectedSessionId: string;
  onOpen: (sessionId: string, characterId: string) => void;
  onNotification: Notify;
}

/** Side panel: AIs grouped by provider, each conversation listed by name (one bot each). */
export const ConversationsSidePanel: React.FC<ConversationsSidePanelProps> = ({
  live,
  selectedSessionId,
  onOpen,
  onNotification,
}) => {
  const characters = useMansionStore(s => s.characters);
  const openCentral = useMansionStore(s => s.openCentral);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [composerAgentId, setComposerAgentId] = useState('');
  const [composerTitle, setComposerTitle] = useState('');
  const [composerCharacterId, setComposerCharacterId] = useState('');
  const [busy, setBusy] = useState(false);

  const groups = useMemo(
    () => groupByProvider(live.sessions, live.agents, live.accounts),
    [live.sessions, live.agents, live.accounts]
  );
  const titles = useMemo(() => live.sessions.map(s => s.title), [live.sessions]);

  const startComposer = (agent: OperationalAgentSummary) => {
    setComposerAgentId(agent.id);
    setComposerTitle(defaultConversationTitle(agent, titles));
    setComposerCharacterId(agent.characterId ?? characters[0]?.id ?? '');
  };

  const createConversation = async (agent: OperationalAgentSummary) => {
    if (!composerCharacterId) {
      onNotification('Escolha o personagem que apresenta a conversa.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const created = await window.aiMansion.agentChat.createSession({
        characterId: composerCharacterId,
        title: composerTitle.trim() || undefined,
        agentProfileId: agent.id,
      });
      setComposerAgentId('');
      await live.refresh();
      onOpen(created.id, created.characterId);
      onNotification(`Conversa "${created.title}" criada com ${agent.name}.`, 'success');
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao criar conversa', 'error');
    } finally {
      setBusy(false);
    }
  };

  const createAgentForAccount = async (account: ProviderAccountState, group: ProviderGroup) => {
    setBusy(true);
    try {
      const saved = await window.aiMansion.org.saveAgent({
        name: `${group.label} — ${account.name}`.slice(0, 120),
        description: `Agente de conversa na conta ${account.name}.`,
        providerAdapterId: account.adapterId,
        providerConfigId: account.id,
      });
      await live.refresh();
      onNotification(
        `Agente "${saved.name}" criado. Agora use "+ Nova conversa" abaixo dele.`,
        'success'
      );
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao criar agente', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openLoginSettings = () => openCentral('ai_settings', undefined, undefined, 'providers');

  return (
    <aside className="mansion-sidepanel" aria-label="Conversas por provedor">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="mansion-sidepanel__title">IAs e conversas</span>
        <Button size="sm" variant="ghost" onClick={() => void live.refresh()}>
          Atualizar
        </Button>
      </div>
      <div className="mansion-sidepanel__hint">
        Cada conversa é um bot. Para começar, abra o provedor e clique em{' '}
        <strong>+ Nova conversa</strong> no agente desejado.
      </div>

      {live.loading && groups.length === 0 && (
        <div className="mansion-sidepanel__hint">Carregando…</div>
      )}
      {!live.loading && groups.length === 0 && (
        <div className="mansion-sidepanel__hint">
          Nenhum provedor configurado.{' '}
          <Button size="sm" onClick={openLoginSettings}>
            Configurar provedores
          </Button>
        </div>
      )}

      {groups.map(group => {
        const isCollapsed = collapsed[group.kind] ?? false;
        const healthyAccount = group.accounts.some(a => a.healthy);
        const accountProblem = group.accounts.find(a => a.problem)?.problem;
        const groupTone = group.runningCount > 0 ? 'busy' : healthyAccount ? 'idle' : 'offline';
        return (
          <section key={group.kind} className="mansion-provider-group">
            <button
              type="button"
              className="mansion-provider-group__header"
              aria-expanded={!isCollapsed}
              onClick={() => setCollapsed(prev => ({ ...prev, [group.kind]: !isCollapsed }))}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  className={`mansion-status-dot mansion-status-dot--${groupTone}`}
                  style={{ marginTop: 0 }}
                />
                {group.label}
              </span>
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {group.runningCount > 0 && (
                  <Badge tone="info">{group.runningCount} em execução</Badge>
                )}
                <Badge tone="gold">{group.sessions.length}</Badge>
                <span style={{ color: 'var(--text-muted)' }}>{isCollapsed ? '+' : '−'}</span>
              </span>
            </button>

            {!isCollapsed && (
              <div className="mansion-provider-group__body">
                {group.accounts.length > 0 && !healthyAccount && (
                  <div className="mansion-agent-row__blocked">
                    Conta {group.accounts.map(a => a.name).join(', ')}:{' '}
                    {accountProblem ?? 'desconectada'}.{' '}
                    <Button size="sm" variant="ghost" onClick={openLoginSettings}>
                      Fazer login / configurar
                    </Button>
                  </div>
                )}

                {group.sessions.length > 0 && (
                  <div className="mansion-provider-group__section">Conversas</div>
                )}
                {group.sessions.map(s => {
                  const tone = sessionStatusTone(s.operationalStatus, s.connected);
                  return (
                    <button
                      key={s.sessionId}
                      type="button"
                      className={`mansion-bot-row${
                        s.sessionId === selectedSessionId ? ' mansion-bot-row--active' : ''
                      }`}
                      onClick={() => onOpen(s.sessionId, s.characterId)}
                      title={s.lastError ?? sessionStatusLabel(s.operationalStatus)}
                    >
                      <span className={`mansion-status-dot mansion-status-dot--${tone}`} />
                      <span style={{ minWidth: 0, flex: 1 }}>
                        <div className="mansion-bot-row__title">{s.title}</div>
                        <div className="mansion-bot-row__meta">
                          {s.characterName}
                          {s.modelId ? ` · ${s.modelId}` : ''}
                        </div>
                        <div className="mansion-bot-row__meta">
                          {sessionStatusLabel(s.operationalStatus)}
                          {s.running && s.activeTool ? ` · ${s.activeTool}` : ''}
                          {s.connected ? '' : ' · desconectado'}
                        </div>
                      </span>
                    </button>
                  );
                })}

                <div className="mansion-provider-group__section">Agentes</div>
                {group.agents.length === 0 && (
                  <div className="mansion-sidepanel__hint">
                    Nenhum agente usa este provedor ainda.
                    {group.accounts.map(account => (
                      <div key={account.id} style={{ marginTop: 6 }}>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busy}
                          onClick={() => void createAgentForAccount(account, group)}
                        >
                          Criar agente para {account.name}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                {group.agents.map(agent => {
                  const blocked = agentBlockReason(agent);
                  const composing = composerAgentId === agent.id;
                  return (
                    <div key={agent.id} className="mansion-agent-row">
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <span style={{ minWidth: 0 }}>
                          <div className="mansion-bot-row__title">{agent.name}</div>
                          <div className="mansion-bot-row__meta">
                            {agent.providerName ?? agent.adapterId}
                            {agent.modelId ? ` · ${agent.modelId}` : ''}
                          </div>
                        </span>
                        <Button
                          size="sm"
                          variant={blocked ? 'default' : 'primary'}
                          disabled={busy || Boolean(blocked)}
                          title={blocked ?? 'Abrir uma nova conversa com este agente'}
                          onClick={() =>
                            composing ? setComposerAgentId('') : startComposer(agent)
                          }
                        >
                          {composing ? 'Fechar' : '+ Nova conversa'}
                        </Button>
                      </div>
                      {blocked && (
                        <div className="mansion-agent-row__blocked">
                          Indisponível: {blocked}.{' '}
                          <Button size="sm" variant="ghost" onClick={openLoginSettings}>
                            Resolver
                          </Button>
                        </div>
                      )}
                      {composing && !blocked && (
                        <form
                          style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                          onSubmit={ev => {
                            ev.preventDefault();
                            void createConversation(agent);
                          }}
                        >
                          <input
                            className="mansion-input"
                            value={composerTitle}
                            onChange={e => setComposerTitle(e.target.value)}
                            placeholder="Nome da conversa (nome do bot)"
                            aria-label="Nome da conversa"
                            autoFocus
                          />
                          <select
                            className="mansion-select"
                            value={composerCharacterId}
                            onChange={e => setComposerCharacterId(e.target.value)}
                            aria-label="Personagem que apresenta a conversa"
                          >
                            {characters.length === 0 && <option value="">(sem personagens)</option>}
                            {characters.map(c => (
                              <option key={c.id} value={c.id}>
                                Apresentado por {c.name}
                              </option>
                            ))}
                          </select>
                          <Button type="submit" size="sm" variant="primary" disabled={busy}>
                            {busy ? 'Criando…' : 'Começar conversa'}
                          </Button>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </aside>
  );
};
