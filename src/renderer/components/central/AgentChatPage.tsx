import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConversationSession, OperationalAgentSummary } from '@shared/types';
import { useMansionStore } from '../../store/useMansionStore';
import { Badge, Button, EmptyState, FormField, PanelCard } from '../ui';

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

const POLL_ACTIVE_MS = 350;

/**
 * Conversation with an operational agent (ADR-012). The agent (account + model + role prompt)
 * is chosen per conversation; the character only presents it. Everything runs through the
 * main-process runtime, the same path Godot uses, so history, cancel and permissions match.
 */
export const AgentChatPage: React.FC<AgentChatPageProps> = ({ onNotification }) => {
  const characters = useMansionStore(s => s.characters);
  const [agents, setAgents] = useState<OperationalAgentSummary[]>([]);
  const [characterId, setCharacterId] = useState('');
  const [sessions, setSessions] = useState<ConversationSession[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [newAgentId, setNewAgentId] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  const api = window.aiMansion.agentChat;
  const session = sessions.find(s => s.id === sessionId);
  const sessionAgent = agents.find(a => a.id === session?.agentProfileId);
  const streaming = messages.some(m => m.status === 'streaming' || m.status === 'pending');

  const refreshAgents = useCallback(async () => {
    try {
      setAgents(await api.agents());
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao listar agentes', 'error');
    }
  }, [api, onNotification]);

  const refreshSessions = useCallback(
    async (charId: string) => {
      if (!charId) return;
      const list = await api.sessions(charId);
      setSessions(list);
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
    void refreshAgents();
  }, [refreshAgents]);

  useEffect(() => {
    if (!characterId && characters.length > 0) setCharacterId(characters[0]!.id);
  }, [characters, characterId]);

  useEffect(() => {
    setSessionId('');
    setMessages([]);
    void refreshSessions(characterId);
  }, [characterId, refreshSessions]);

  useEffect(() => {
    void refreshMessages(sessionId);
  }, [sessionId, refreshMessages]);

  // Streaming: the runtime persists partial text every ~250 ms; poll only while a turn runs.
  useEffect(() => {
    if (!sessionId || !streaming) return;
    const timer = setInterval(() => void refreshMessages(sessionId), POLL_ACTIVE_MS);
    return () => clearInterval(timer);
  }, [sessionId, streaming, refreshMessages]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages]);

  const executableAgents = useMemo(() => agents.filter(a => a.active), [agents]);

  const handleNewConversation = async () => {
    if (!characterId) return;
    setBusy(true);
    try {
      const created = await api.createSession({
        characterId,
        agentProfileId: newAgentId || undefined,
      });
      await refreshSessions(characterId);
      setSessionId(created.id);
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao criar conversa', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchAgent = async (agentProfileId: string) => {
    if (!sessionId) return;
    try {
      await api.setAgent(sessionId, agentProfileId || null);
      await refreshSessions(characterId);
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
      await api.send(sessionId, content);
      setDraft('');
      await refreshMessages(sessionId);
      await refreshAgents();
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

  const agentOption = (a: OperationalAgentSummary) =>
    `${a.name} — ${a.providerName ?? a.adapterId}${a.modelId ? ` · ${a.modelId}` : ''}${
      a.executable ? '' : ` (indisponível: ${a.unavailableReason ?? 'desconectado'})`
    }`;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 12, minHeight: 0 }}>
      <PanelCard title="Conversas" subtitle="Escolha quem apresenta e qual agente responde">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <FormField label="Personagem (apresentação)">
            <select
              className="mansion-input"
              value={characterId}
              onChange={e => setCharacterId(e.target.value)}
            >
              {characters.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Agente da nova conversa">
            <select
              className="mansion-input"
              value={newAgentId}
              onChange={e => setNewAgentId(e.target.value)}
            >
              <option value="">(Agente padrão do personagem)</option>
              {executableAgents.map(a => (
                <option key={a.id} value={a.id} disabled={!a.executable}>
                  {agentOption(a)}
                </option>
              ))}
            </select>
          </FormField>
          <Button
            variant="primary"
            disabled={busy || !characterId}
            onClick={() => void handleNewConversation()}
          >
            Nova conversa
          </Button>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
            {sessions.length === 0 && (
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Nenhuma conversa com este personagem.
              </span>
            )}
            {sessions.map(s => (
              <Button
                key={s.id}
                size="sm"
                variant={s.id === sessionId ? 'indigo' : 'ghost'}
                onClick={() => setSessionId(s.id)}
                style={{ justifyContent: 'flex-start', textAlign: 'left' }}
              >
                {s.title}
              </Button>
            ))}
          </div>
        </div>
      </PanelCard>

      <PanelCard
        title={session ? session.title : 'Conversa'}
        subtitle={
          session
            ? sessionAgent
              ? `${sessionAgent.name} · ${sessionAgent.providerName ?? sessionAgent.adapterId}${
                  sessionAgent.modelId ? ` · ${sessionAgent.modelId}` : ''
                }`
              : `Agente padrão do personagem (${session.agentId})`
            : 'Selecione ou crie uma conversa'
        }
        right={
          session && (
            <select
              className="mansion-input"
              value={session.agentProfileId ?? ''}
              disabled={streaming}
              onChange={e => void handleSwitchAgent(e.target.value)}
              title="Trocar o agente desta conversa (o histórico é mantido)"
            >
              <option value="">(Agente padrão do personagem)</option>
              {executableAgents.map(a => (
                <option key={a.id} value={a.id} disabled={!a.executable}>
                  {agentOption(a)}
                </option>
              ))}
            </select>
          )
        }
      >
        {!session ? (
          <EmptyState title="Nenhuma conversa aberta" subtitle="Crie uma conversa ao lado." />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div
              ref={listRef}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                maxHeight: 420,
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
                        m.role === 'user' ? 'rgba(99, 102, 241, 0.22)' : 'rgba(30, 41, 59, 0.6)',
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
                    {m.content || (m.status === 'streaming' ? '…' : '')}
                  </div>
                );
              })}
            </div>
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
                disabled={busy || streaming || !draft.trim()}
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
