/**
 * Character controls — individual pause (F12-CTL-005) and one message to several
 * characters (F12-CTL-002). Both go through the main process runtime, which enforces
 * permissions and records audit entries; this panel only reflects the result.
 */
import React, { useCallback, useEffect, useState } from 'react';
import type { Character } from '@shared/types';

interface Props {
  characters: Character[];
  onNotification: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

const buttonStyle: React.CSSProperties = {
  padding: '4px 10px',
  borderRadius: '6px',
  border: '1px solid var(--color-border-strong)',
  backgroundColor: 'var(--color-surface-secondary)',
  color: 'var(--color-text-primary)',
  fontSize: '0.75rem',
  cursor: 'pointer',
};

function errorOf(res: unknown): string | null {
  if (res && typeof res === 'object' && 'error' in res) {
    const err = (res as { error?: unknown }).error;
    return typeof err === 'string' ? err : 'Falha';
  }
  return null;
}

export const CharacterControlsPanel: React.FC<Props> = ({ characters, onNotification }) => {
  const api = window.aiMansion.characters;
  const [paused, setPaused] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const res = await api.listPaused();
    if (Array.isArray(res)) setPaused(new Set(res));
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const togglePause = async (c: Character) => {
    setBusy(true);
    try {
      const res = paused.has(c.id) ? await api.resume(c.id) : await api.pause(c.id);
      const err = errorOf(res);
      if (err !== null) onNotification(err, 'error');
      else if ('paused' in res && res.paused) {
        const cut = res.cancelledSessions.length;
        onNotification(
          `${c.name} pausada${cut > 0 ? ` (${cut} execução interrompida)` : ''}`,
          'warning'
        );
      } else onNotification(`${c.name} retomada`, 'success');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const toggleSelected = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const broadcast = async () => {
    if (selected.size === 0 || content.trim() === '') return;
    setBusy(true);
    try {
      const res = await api.broadcast([...selected], content);
      const err = errorOf(res);
      if (err !== null || !('results' in res)) {
        onNotification(err ?? 'Falha ao enviar', 'error');
        return;
      }
      const failed = res.results.filter(r => !r.ok);
      const delivered = res.results.length - failed.length;
      if (failed.length === 0) {
        onNotification(`Mensagem enviada para ${delivered} personagem(ns)`, 'success');
        setContent('');
      } else {
        const names = failed
          .map(f => {
            const name = characters.find(c => c.id === f.characterId)?.name ?? f.characterId;
            return `${name}: ${f.error ?? 'falha'}`;
          })
          .join('; ');
        onNotification(`Entregue para ${delivered}; falhou para ${names}`, 'warning');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        padding: '8px',
        borderRadius: '8px',
        border: '1px solid var(--color-border-strong)',
      }}
    >
      <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
        Controle por personagem — marque para mensagem em grupo
      </div>
      {characters.map(c => (
        <div
          key={c.id}
          style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8rem' }}
        >
          <input
            type="checkbox"
            aria-label={`Selecionar ${c.name}`}
            checked={selected.has(c.id)}
            onChange={() => toggleSelected(c.id)}
          />
          <span style={{ flex: 1, color: 'var(--color-text-primary)' }}>
            {c.name}
            {paused.has(c.id) ? (
              <span style={{ marginLeft: 6, color: 'var(--color-status-warning)' }}>· pausada</span>
            ) : null}
          </span>
          <button
            type="button"
            disabled={busy}
            style={buttonStyle}
            onClick={() => void togglePause(c)}
          >
            {paused.has(c.id) ? 'Retomar' : 'Pausar'}
          </button>
        </div>
      ))}
      <textarea
        value={content}
        onChange={e => setContent(e.target.value)}
        placeholder="Mensagem para as personagens selecionadas"
        rows={3}
        style={{
          resize: 'vertical',
          backgroundColor: 'var(--color-surface-primary)',
          color: 'var(--color-text-primary)',
          border: '1px solid var(--color-border-strong)',
          borderRadius: '6px',
          padding: '6px',
          fontSize: '0.8rem',
        }}
      />
      <button
        type="button"
        disabled={busy || selected.size === 0 || content.trim() === ''}
        style={{ ...buttonStyle, backgroundColor: 'var(--color-accent-primary)', border: 'none', color: 'var(--color-text-primary)' }}
        onClick={() => void broadcast()}
      >
        Enviar para {selected.size} selecionada(s)
      </button>
    </div>
  );
};
