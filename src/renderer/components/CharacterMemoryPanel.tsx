/**
 * Character memory vs runtime memory (J-HER-004). The Master edits the character's own
 * memory; entries reported by the agent runtime are shown apart, read-only, with their source.
 */
import React, { useCallback, useEffect, useState } from 'react';
import type { CharacterMemoryViewDto } from '@shared/types';

interface Props {
  characterId: string;
  legacyFacts: string[];
}

const small: React.CSSProperties = { fontSize: 11, color: 'var(--color-text-secondary)' };
const muted: React.CSSProperties = { fontSize: 11, color: 'var(--color-text-muted)' };

export const CharacterMemoryPanel: React.FC<Props> = ({ characterId, legacyFacts }) => {
  const api = window.aiMansion.memory;
  const [view, setView] = useState<CharacterMemoryViewDto | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api.view(characterId);
    if (res.ok) {
      setView(res.result);
      setError(null);
    } else setError(res.error);
  }, [api, characterId]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    if (!draft.trim()) return;
    const res = await api.add(characterId, { content: draft });
    if (res.ok) {
      setDraft('');
      await load();
    } else setError(res.error);
  };

  const remove = async (id: string) => {
    const res = await api.delete(characterId, id);
    if (!res.ok) setError(res.error);
    await load();
  };

  const facts = view?.legacyFacts ?? legacyFacts;
  const own = view?.character ?? [];
  const runtime = view?.runtime ?? [];

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-text-primary)' }}>
        Memória da personagem ({own.length + facts.length})
      </div>
      {own.length + facts.length === 0 ? (
        <div style={muted}>Nada registrado pelo Master para esta personagem.</div>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 4, ...small }}>
          {facts.slice(-8).map((fact, idx) => (
            <li key={`f-${idx}-${fact.slice(0, 12)}`}>{fact}</li>
          ))}
          {own.map(entry => (
            <li key={entry.id}>
              {entry.content}
              {entry.visibility === 'shared' ? (
                <span style={{ color: 'var(--color-accent-primary)' }}> · compartilhada</span>
              ) : null}{' '}
              <button
                type="button"
                onClick={() => void remove(entry.id)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--color-status-error)',
                  cursor: 'pointer',
                  fontSize: 10,
                }}
              >
                remover
              </button>
            </li>
          ))}
        </ul>
      )}
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          value={draft}
          onChange={e => setDraft(e.target.value)}
          placeholder="Adicionar memória da personagem"
          style={{
            flex: 1,
            fontSize: 11,
            padding: '4px 6px',
            borderRadius: 6,
            border: '1px solid rgba(255,255,255,0.12)',
            background: 'rgba(0,0,0,0.25)',
            color: 'var(--color-text-primary)',
          }}
        />
        <button
          type="button"
          onClick={() => void add()}
          style={{
            fontSize: 11,
            padding: '4px 8px',
            borderRadius: 6,
            border: 'none',
            background: 'var(--color-accent-primary)',
            color: 'var(--color-text-primary)',
            cursor: 'pointer',
          }}
        >
          Salvar
        </button>
      </div>

      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-text-primary)' }}>
        Memória do agente/runtime ({runtime.length})
      </div>
      {runtime.length === 0 ? (
        <div style={muted}>
          O agente não relatou memória própria. Ela continua no provedor e não é copiada para a
          memória da personagem.
        </div>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 4, ...small }}>
          {runtime.map(entry => (
            <li key={entry.id}>
              {entry.content} <span style={{ color: 'var(--color-text-muted)' }}>· fonte: {entry.source}</span>
            </li>
          ))}
        </ul>
      )}
      {error ? <div style={{ fontSize: 11, color: 'var(--color-status-error)' }}>{error}</div> : null}
    </div>
  );
};
