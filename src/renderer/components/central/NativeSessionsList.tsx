import React, { useEffect, useState } from 'react';
import type { NativeAgentKind, NativeSessionDetail, NativeSessionSummary } from '@shared/types';
import { useMansionStore } from '../../store/useMansionStore';
import { Badge, Button } from '../ui';

const PAGE = 20;
const noteStyle: React.CSSProperties = { fontSize: 12, color: 'var(--text-secondary)' };

export function filterNativeSessions(
  sessions: NativeSessionSummary[],
  query: string
): NativeSessionSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return sessions.filter(s => {
    const text = `${s.title} ${s.cwd}`.toLowerCase();
    return words.every(word => text.includes(word));
  });
}

/** Conversations the agent already keeps on this computer; opening one only reads it. */
export const NativeSessionsList: React.FC<{ kind: NativeAgentKind }> = ({ kind }) => {
  const [sessions, setSessions] = useState<NativeSessionSummary[] | null>(null);
  const openConversation = useMansionStore(s => s.openConversation);
  const [continuing, setContinuing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<NativeSessionDetail | null>(null);

  useEffect(() => {
    let current = true;
    window.aiMansion.nativeAgents
      .sessions(kind)
      .then(list => current && setSessions(list))
      .catch(err => current && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      current = false;
    };
  }, [kind]);

  useEffect(() => {
    setDetail(null);
    setError(null);
    if (!openId) return;
    let current = true;
    window.aiMansion.nativeAgents
      .inspectSession(kind, openId)
      .then(result => current && setDetail(result))
      .catch(err => current && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      current = false;
    };
  }, [kind, openId]);

  const continueHere = async (id: string) => {
    setContinuing(true);
    try {
      const session = await window.aiMansion.nativeAgents.continueSession(kind, id);
      openConversation(session.id, session.characterId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setContinuing(false);
    }
  };

  if (error && !sessions)
    return <span style={{ ...noteStyle, color: 'var(--status-warning)' }}>{error}</span>;
  if (!sessions) return <span style={noteStyle}>Buscando suas conversas…</span>;
  if (sessions.length === 0) return <span style={noteStyle}>Nenhuma conversa encontrada.</span>;

  const matches = filterNativeSessions(sessions, query);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <input
        className="mansion-input"
        aria-label="Buscar conversa"
        placeholder={`Buscar em ${sessions.length} conversas por título ou pasta`}
        value={query}
        onChange={e => {
          setQuery(e.target.value);
          setShown(PAGE);
        }}
      />
      {error && <span style={{ ...noteStyle, color: 'var(--status-warning)' }}>{error}</span>}
      {matches.slice(0, shown).map(session => {
        const open = openId === session.id;
        return (
          <div key={session.id} style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpenId(open ? null : session.id)}
              style={{
                width: '100%',
                padding: '8px 4px',
                background: 'none',
                border: 'none',
                color: 'inherit',
                font: 'inherit',
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontSize: 13 }}>{session.title}</div>
              <div style={noteStyle}>
                {session.updatedAt > 0 && `${new Date(session.updatedAt).toLocaleString()} · `}
                {session.cwd}
              </div>
            </button>
            {open && (
              <div
                style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0 4px 10px' }}
              >
                {!detail ? (
                  <span style={noteStyle}>Abrindo e conferindo se dá para continuar…</span>
                ) : (
                  <>
                    <div>
                      <Badge tone={detail.resumable ? 'success' : 'warning'}>
                        {detail.resumable ? 'Pode ser continuada' : 'Só leitura'}
                      </Badge>{' '}
                      {detail.reason && <span style={noteStyle}>{detail.reason}</span>}
                    </div>
                    {detail.resumable && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={continuing}
                          onClick={() => void continueHere(session.id)}
                        >
                          Continuar na mansão
                        </Button>
                        <span style={noteStyle}>
                          O agente vai trabalhar nesta mesma pasta. Se a conversa estiver aberta em
                          outro programa, feche lá antes.
                        </span>
                      </div>
                    )}
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        maxHeight: 280,
                        overflowY: 'auto',
                      }}
                    >
                      {detail.messages.map((message, i) => (
                        <div key={i} style={{ fontSize: 12.5, whiteSpace: 'pre-wrap' }}>
                          <strong>{message.role === 'user' ? 'Você' : 'Agente'}: </strong>
                          {message.text}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
      {matches.length === 0 && <span style={noteStyle}>Nada encontrado para essa busca.</span>}
      {matches.length > shown && (
        <Button size="sm" onClick={() => setShown(shown + PAGE)}>
          Mostrar mais ({matches.length - shown})
        </Button>
      )}
    </div>
  );
};
