import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConversationSession, OperationalAgentSummary } from '@shared/types';
import { useMansionStore } from '../../store/useMansionStore';
import { Badge, Button, EmptyState, PanelCard } from '../ui';
import { describeContext } from './native-usage-model';
import { ConversationsSidePanel, useLiveConversations } from './ConversationsSidePanel';
import {
  agentBlockReason,
  sessionStatusLabel,
  sessionStatusTone,
} from './conversation-panel-model';

interface AgentChatPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

interface ChatMessage {
  id: string;
  role: string;
  content: string;
  status?: string;
  timestamp?: number;
  metadata?: Record<string, unknown>;
}

type LocateInWorldResult = { ok: boolean; deliveredClients: number; message: string };
type AgentChatApiWithLocate = typeof window.aiMansion.agentChat & {
  locateInWorld?: (req: {
    sessionId?: string;
    characterId?: string;
    agentId?: string;
    mode: 'focus' | 'teleport';
  }) => Promise<LocateInWorldResult>;
};

const POLL_ACTIVE_MS = 350;

/**
 * Conversation with an operational agent (ADR-012). The agent (account + model + role prompt)
 * is chosen per conversation; the character only presents it. Everything runs through the
 * main-process runtime, the same path Godot uses, so history, cancel and permissions match.
 */
export const AgentChatPage: React.FC<AgentChatPageProps> = ({ onNotification }) => {
  const live = useLiveConversations(onNotification);
  const agents = live.agents;
  const [characterId, setCharacterId] = useState('');
  const [sessions, setSessions] = useState<ConversationSession[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  const api = window.aiMansion.agentChat as AgentChatApiWithLocate;
  const session = sessions.find(s => s.id === sessionId);
  const view = live.sessions.find(s => s.sessionId === sessionId);
  const sessionAgent = agents.find(a => a.id === session?.agentProfileId);
  const streaming =
    Boolean(view?.running) ||
    messages.some(m => m.status === 'streaming' || m.status === 'pending');

  const refreshSessions = useCallback(
    async (charId: string) => {
      if (!charId) return;
      setSessions(await api.sessions(charId));
    },
    [api]
  );

  const refreshMessages = useCallback(
    async (id: string) => {
      if (!id) return;
      setMessages(await api.messages(id));
    },
    [api]
  );

  useEffect(() => {
    void refreshSessions(characterId);
  }, [characterId, refreshSessions]);

  useEffect(() => {
    setMessages([]);
    void refreshMessages(sessionId);
  }, [sessionId, refreshMessages]);

  // Streaming: the runtime persists partial text every ~250 ms; poll only while a turn runs.
  useEffect(() => {
    if (!sessionId || !streaming) return;
    const timer = setInterval(() => void refreshMessages(sessionId), POLL_ACTIVE_MS);
    return () => clearInterval(timer);
  }, [sessionId, streaming, refreshMessages]);

  // A pushed state change of the open bot (turn ended, error…) also refreshes its messages.
  const viewStamp = view?.updatedAt ?? 0;
  useEffect(() => {
    if (sessionId && viewStamp) void refreshMessages(sessionId);
  }, [sessionId, viewStamp, refreshMessages]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages]);

  const executableAgents = useMemo(() => agents.filter(a => a.active), [agents]);

  const openSession = (id: string, charId: string) => {
    setCharacterId(charId);
    setSessionId(id);
  };

  const requested = useMansionStore(s => s.requestedConversation);
  const clearRequested = useMansionStore(s => s.clearRequestedConversation);
  useEffect(() => {
    if (!requested) return;
    setCharacterId(requested.characterId);
    setSessionId(requested.sessionId);
    clearRequested();
  }, [requested, clearRequested]);

  const handleSwitchAgent = async (agentProfileId: string) => {
    if (!sessionId) return;
    try {
      await api.setAgent(sessionId, agentProfileId || null);
      await Promise.all([refreshSessions(characterId), live.refresh()]);
      onNotification('Agente da conversa alterado; o histórico foi mantido.', 'success');
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao trocar agente', 'error');
    }
  };

  const handleSend = async () => {
    const content = draft.trim();
    if (!sessionId || !content) return;
    setBusy(true);
    try {
      const result = await api.send(sessionId, content);
      setDraft('');
      if (!result.ok) onNotification('O provedor recusou a mensagem.', 'warning');
      await refreshMessages(sessionId);
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao enviar', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!sessionId) return;
    try {
      const result = await api.cancel(sessionId);
      onNotification(
        result.message ?? (result.status === 'cancelled' ? 'Execução cancelada.' : result.status),
        result.status === 'cancelled' ? 'info' : 'warning'
      );
      await refreshMessages(sessionId);
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao cancelar', 'error');
    }
  };

  const handleLocateInWorld = async (mode: 'focus' | 'teleport') => {
    if (!session) return;
    if (typeof api.locateInWorld !== 'function') {
      onNotification('Localização 3D indisponível nesta sessão.', 'warning');
      return;
    }
    try {
      const res = await api.locateInWorld({
        sessionId: session.id,
        characterId: session.characterId,
        agentId: session.agentProfileId ?? view?.agentId ?? session.agentId,
        mode,
      });
      onNotification(res.message, res.ok ? 'success' : 'warning');
    } catch (error) {
      onNotification(
        error instanceof Error ? error.message : 'Falha ao localizar agente na mansão 3D.',
        'error'
      );
    }
  };

  const agentOption = (a: OperationalAgentSummary) =>
    `${a.name} — ${a.providerName ?? a.adapterId}${a.modelId ? ` · ${a.modelId}` : ''}${
      a.executable ? '' : ` (indisponível: ${a.unavailableReason ?? 'desconectado'})`
    }`;

  const context = describeContext(messages);
  const sendBlocked = sessionAgent ? agentBlockReason(sessionAgent) : null;

  return (
    <div className="mansion-chat-layout">
      <ConversationsSidePanel
        live={live}
        selectedSessionId={sessionId}
        onOpen={openSession}
        onNotification={onNotification}
      />

      <PanelCard
        style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
        title={
          (view ?? session) ? (
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {view && (
                <span
                  className={`mansion-status-dot mansion-status-dot--${sessionStatusTone(
                    view.operationalStatus,
                    view.connected
                  )}`}
                  style={{ marginTop: 0 }}
                />
              )}
              {view?.title ?? session?.title}
            </span>
          ) : (
            'Conversa'
          )
        }
        subtitle={
          (session ?? view)
            ? [
                sessionAgent
                  ? `${sessionAgent.name} · ${sessionAgent.providerName ?? sessionAgent.adapterId}`
                  : `Agente padrão do personagem (${view?.agentId ?? session?.agentId ?? '—'})`,
                view?.modelId ? view.modelId : sessionAgent?.modelId,
                view ? `apresentado por ${view.characterName}` : undefined,
                view
                  ? `${sessionStatusLabel(view.operationalStatus)}${
                      view.running && view.activeTool ? ` · ${view.activeTool}` : ''
                    }`
                  : undefined,
              ]
                .filter(Boolean)
                .join(' · ')
            : 'Escolha uma conversa no painel ao lado ou clique em "+ Nova conversa" num agente'
        }
        right={
          session && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Button
                size="sm"
                variant="ghost"
                title="Centralizar a câmera nesta personagem na mansão 3D"
                onClick={() => void handleLocateInWorld('focus')}
              >
                Localizar
              </Button>
              <Button
                size="sm"
                variant="secondary"
                title="Teletransportar o Master para perto desta personagem na mansão 3D"
                onClick={() => void handleLocateInWorld('teleport')}
              >
                Ir até
              </Button>
              <select
                className="mansion-input"
                value={session.agentProfileId ?? ''}
                disabled={streaming}
                onChange={e => void handleSwitchAgent(e.target.value)}
                title="Trocar o agente desta conversa (o histórico é mantido)"
                style={{ maxWidth: 280 }}
              >
                <option value="">(Agente padrão do personagem)</option>
                {executableAgents.map(a => (
                  <option key={a.id} value={a.id} disabled={!a.executable}>
                    {agentOption(a)}
                  </option>
                ))}
              </select>
            </div>
          )
        }
      >
        {!session ? (
          <EmptyState
            title="Nenhuma conversa aberta"
            subtitle="No painel ao lado, abra o provedor (Claude, Codex, Antigravity…) e clique em + Nova conversa."
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0, flex: 1 }}>
            {sendBlocked && (
              <div className="mansion-agent-row__blocked">
                Este agente não pode responder agora: {sendBlocked}. Configure o login em
                Configurações de IA ou troque o agente acima.
              </div>
            )}
            {view?.lastError && (
              <div className="mansion-agent-row__blocked" style={{ color: 'var(--status-danger)' }}>
                Último erro: {view.lastError}
              </div>
            )}
            <div
              ref={listRef}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                flex: 1,
                minHeight: 160,
                maxHeight: 520,
                overflowY: 'auto',
              }}
            >
              {messages.map(m => {
                const agentName =
                  typeof m.metadata?.agentName === 'string' ? m.metadata.agentName : undefined;
                return (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                      maxWidth: '85%',
                      background:
                        m.role === 'user'
                          ? 'var(--color-accent-soft)'
                          : 'var(--color-surface-elevated)',
                      border:
                        m.role === 'user'
                          ? '1px solid rgba(197, 170, 114, 0.24)'
                          : '1px solid var(--color-border-subtle)',
                      borderRadius: 8,
                      padding: '6px 10px',
                      fontSize: 13,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {m.role !== 'user' && (agentName !== undefined || m.status !== 'completed') && (
                      <div style={{ display: 'flex', gap: 6, marginBottom: 2 }}>
                        {agentName && <Badge tone="info">{agentName}</Badge>}
                        {m.status && m.status !== 'completed' && (
                          <Badge tone={m.status === 'error' ? 'danger' : 'warning'}>
                            {m.status === 'streaming'
                              ? 'respondendo…'
                              : m.status === 'interrupted'
                                ? 'cancelada'
                                : m.status}
                          </Badge>
                        )}
                      </div>
                    )}
                    {m.metadata?.nativeSessionRestarted === true && (
                      <div
                        style={{ fontSize: 12, color: 'var(--status-warning)', marginBottom: 4 }}
                      >
                        O agente não conseguiu reabrir a sessão anterior e recomeçou com um resumo
                        das últimas mensagens. Detalhes mais antigos podem ter se perdido.
                      </div>
                    )}
                    {m.content || (m.status === 'streaming' ? '…' : '')}
                  </div>
                );
              })}
            </div>
            {context && (
              <div
                style={{
                  fontSize: 12,
                  color: context.warning ? 'var(--status-warning)' : 'var(--text-secondary)',
                }}
              >
                Contexto da conversa: {context.percent}% usado.
                {context.warning &&
                  ' Está quase cheio: detalhes antigos podem ser resumidos ou perdidos. Para um assunto novo, comece outra conversa.'}
              </div>
            )}
            <textarea
              className="mansion-input"
              rows={3}
              value={draft}
              placeholder="Escreva para o agente (Ctrl+Enter envia)"
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              {streaming && (
                <Button variant="danger" onClick={() => void handleCancel()}>
                  Cancelar execução
                </Button>
              )}
              <Button
                variant="primary"
                disabled={busy || streaming || !draft.trim() || Boolean(sendBlocked)}
                onClick={() => void handleSend()}
              >
                Enviar
              </Button>
            </div>
          </div>
        )}
      </PanelCard>
    </div>
  );
};
