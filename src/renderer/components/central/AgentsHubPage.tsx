import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { OrganizationalAgentRuntimeState } from '@shared/types';
import { useMansionStore } from '../../store/useMansionStore';
import { VNOverlay } from '../VNOverlay';
import { Badge, Button, EmptyState, PanelCard, StatusChip, TabsBar } from '../ui';
import { AgentActivityPanel } from './AgentActivityPanel';
import { AgentDetailPage } from './AgentDetailPage';
import {
  groupAgentsByDepartment,
  hostCharacterId,
  pickProfileSession,
  unlinkedCharacters,
} from './agents-hub-model';

interface AgentsHubPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

type Selection = { kind: 'agent'; id: string } | { kind: 'character'; id: string } | null;
type AgentTab = 'conversation' | 'activity';

const listItemStyle = (selected: boolean): React.CSSProperties => ({
  display: 'block',
  width: '100%',
  textAlign: 'left',
  padding: '8px 10px',
  borderRadius: 8,
  border: `1px solid ${selected ? 'var(--color-accent)' : 'var(--color-border)'}`,
  background: selected ? 'var(--color-accent-soft, rgba(212,175,55,0.08))' : 'transparent',
  color: 'inherit',
  cursor: 'pointer',
});

/**
 * "Agentes": one screen per worker with its conversation and activity (UI-SIMPLE-01).
 * Replaces the separate Agentes (characters) and Conversas screens. Role, model and department
 * are set in the Blueprint; usage lives in Configurações de IA and tasks in Tarefas.
 */
export const AgentsHubPage: React.FC<AgentsHubPageProps> = ({ onNotification }) => {
  const organization = useMansionStore(s => s.organization);
  const refreshOrganization = useMansionStore(s => s.refreshOrganization);
  const characters = useMansionStore(s => s.characters);
  const setCentralTab = useMansionStore(s => s.setCentralTab);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<Selection>(null);

  useEffect(() => {
    void refreshOrganization();
  }, [refreshOrganization]);

  const agents = useMemo(() => organization?.agentProfiles ?? [], [organization]);
  const groups = useMemo(
    () => groupAgentsByDepartment(agents, organization?.departments ?? [], query),
    [agents, organization, query]
  );
  const looseCharacters = useMemo(
    () => unlinkedCharacters(characters, agents, query),
    [characters, agents, query]
  );

  useEffect(() => {
    if (selection) return;
    const first = groups[0]?.agents[0];
    if (first) setSelection({ kind: 'agent', id: first.profile.id });
    else if (looseCharacters[0]) setSelection({ kind: 'character', id: looseCharacters[0].id });
  }, [selection, groups, looseCharacters]);

  const selectedAgent =
    selection?.kind === 'agent' ? agents.find(a => a.profile.id === selection.id) : undefined;
  const selectedCharacter =
    selection?.kind === 'character' ? characters.find(c => c.id === selection.id) : undefined;

  return (
    <div className="mansion-chat-layout" style={{ height: '100%', minHeight: 0 }}>
      <PanelCard
        title="Agentes"
        subtitle="Escolha uma IA para conversar ou ver o que ela está fazendo."
        style={{ overflowY: 'auto', minHeight: 0 }}
      >
        <input
          className="mansion-input"
          placeholder="Buscar por nome, cargo ou departamento..."
          value={query}
          onChange={e => setQuery(e.target.value)}
          style={{ width: '100%', marginBottom: 10 }}
        />
        {groups.map(g => (
          <div key={g.id} style={{ marginBottom: 12 }}>
            <div
              style={{
                fontSize: 11,
                letterSpacing: 0.6,
                textTransform: 'uppercase',
                color: 'var(--color-text-muted)',
                margin: '4px 2px 6px',
              }}
            >
              {g.name} · {g.agents.length}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {g.agents.map(a => (
                <button
                  key={a.profile.id}
                  type="button"
                  style={listItemStyle(
                    selection?.kind === 'agent' && selection.id === a.profile.id
                  )}
                  onClick={() => setSelection({ kind: 'agent', id: a.profile.id })}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                    <strong style={{ fontSize: 13 }}>{a.profile.name}</strong>
                    {a.activeTaskCount > 0 && <Badge tone="gold">{a.activeTaskCount}</Badge>}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
                    {a.roleName ?? 'Sem cargo'} · {a.profile.modelId ?? a.profile.providerAdapterId}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ))}
        {looseCharacters.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div
              style={{
                fontSize: 11,
                letterSpacing: 0.6,
                textTransform: 'uppercase',
                color: 'var(--color-text-muted)',
                margin: '4px 2px 6px',
              }}
            >
              Personagens da mansão · {looseCharacters.length}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {looseCharacters.map(c => (
                <button
                  key={c.id}
                  type="button"
                  style={listItemStyle(selection?.kind === 'character' && selection.id === c.id)}
                  onClick={() => setSelection({ kind: 'character', id: c.id })}
                >
                  <strong style={{ fontSize: 13 }}>{c.name}</strong>
                  <div style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
                    {c.function || 'Personagem'}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
        {groups.length === 0 && looseCharacters.length === 0 && (
          <EmptyState title="Nenhum agente encontrado" subtitle="Crie agentes no Blueprint." />
        )}
      </PanelCard>

      {selectedAgent ? (
        <AgentWorkspace
          key={selectedAgent.profile.id}
          entry={selectedAgent}
          onNotification={onNotification}
          onOpenBlueprint={() => setCentralTab('blueprint')}
        />
      ) : selectedCharacter ? (
        <AgentDetailPage character={selectedCharacter} onNotification={onNotification} />
      ) : (
        <EmptyState title="Escolha um agente ao lado" />
      )}
    </div>
  );
};

const AgentWorkspace: React.FC<{
  entry: OrganizationalAgentRuntimeState;
  onNotification: AgentsHubPageProps['onNotification'];
  onOpenBlueprint: () => void;
}> = ({ entry, onNotification, onOpenBlueprint }) => {
  const characters = useMansionStore(s => s.characters);
  const profile = entry.profile;
  const [tab, setTab] = useState<AgentTab>('conversation');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const hostId = hostCharacterId(profile, characters);
  const ownCharacter = profile.characterId
    ? characters.find(c => c.id === profile.characterId)
    : undefined;

  // The worker's one conversation: reuse it, or open it the first time.
  useEffect(() => {
    if (!hostId) return;
    const guard = { cancelled: false };
    const api = window.aiMansion.agentChat;
    void (async () => {
      try {
        const existing = pickProfileSession(await api.sessions(hostId), profile.id);
        const session =
          existing ??
          (await api.createSession({
            characterId: hostId,
            title: profile.name,
            agentProfileId: profile.id,
          }));
        if (!guard.cancelled) setSessionId(session.id);
      } catch (err) {
        if (!guard.cancelled)
          onNotification(err instanceof Error ? err.message : String(err), 'error');
      }
    })();
    return () => {
      guard.cancelled = true;
    };
  }, [hostId, profile.id, profile.name, onNotification]);

  // "+ Nova Sessão": the old conversation stays in the history, a new one takes over.
  const newSession = useCallback(async () => {
    if (!hostId) return;
    try {
      const session = await window.aiMansion.agentChat.createSession({
        characterId: hostId,
        title: profile.name,
        agentProfileId: profile.id,
      });
      setSessionId(session.id);
    } catch (err) {
      onNotification(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [hostId, profile.id, profile.name, onNotification]);

  const teleport = async () => {
    const res = await window.aiMansion.agentChat.locateInWorld({
      agentId: profile.id,
      mode: 'teleport',
    });
    onNotification(res.message, res.ok ? 'success' : 'warning');
  };

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: 12, height: '100%', minHeight: 0 }}
    >
      <PanelCard style={{ padding: '10px 14px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 16 }}>{profile.name}</strong>
              <StatusChip status={entry.providerStatus} connected={entry.providerHealthy} />
              {entry.roleName && <Badge tone="gold">{entry.roleName}</Badge>}
              <Badge tone="info">{profile.modelId ?? profile.providerAdapterId}</Badge>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
              {entry.departmentName ?? 'Sem departamento'}
              {entry.activeTaskCount > 0 ? ` · ${entry.activeTaskCount} tarefa(s) abertas` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <TabsBar
              compact
              active={tab}
              onChange={setTab}
              tabs={[
                { id: 'conversation', label: 'Conversa' },
                { id: 'activity', label: 'Atividade' },
              ]}
            />
            <Button size="sm" variant="ghost" onClick={() => void teleport()}>
              Teleportar até
            </Button>
            <Button size="sm" variant="ghost" onClick={onOpenBlueprint}>
              Cargo e modelo no Blueprint
            </Button>
          </div>
        </div>
      </PanelCard>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {tab === 'conversation' &&
          (hostId && sessionId ? (
            <div style={{ height: '100%', minHeight: 460 }}>
              <VNOverlay
                embedded
                characterId={hostId}
                sessionId={sessionId}
                onNewSession={newSession}
                displayName={profile.name}
                hidePortrait={!ownCharacter}
              />
            </div>
          ) : (
            <EmptyState title="Abrindo a conversa..." />
          ))}
        {tab === 'activity' && (
          <AgentActivityPanel
            profileId={profile.id}
            characterId={hostId ?? ''}
            agentName={profile.name}
          />
        )}
      </div>
    </div>
  );
};
