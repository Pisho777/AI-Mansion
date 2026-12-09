import type React from 'react';

export const orgPanelStyles = {
  card: {
    background: 'rgba(15, 23, 42, 0.72)',
    border: '1px solid rgba(148, 163, 184, 0.18)',
    borderRadius: 10,
    padding: 12,
  } satisfies React.CSSProperties,

  input: {
    width: '100%',
    background: 'rgba(15, 23, 42, 0.9)',
    border: '1px solid rgba(148, 163, 184, 0.25)',
    borderRadius: 6,
    color: '#e2e8f0',
    padding: '6px 9px',
    fontSize: 12,
    outline: 'none',
    boxSizing: 'border-box',
  } satisfies React.CSSProperties,

  textarea: {
    width: '100%',
    background: 'rgba(15, 23, 42, 0.9)',
    border: '1px solid rgba(148, 163, 184, 0.25)',
    borderRadius: 6,
    color: '#e2e8f0',
    padding: '7px 9px',
    fontSize: 12,
    outline: 'none',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    resize: 'vertical',
    boxSizing: 'border-box',
  } satisfies React.CSSProperties,

  label: {
    display: 'block',
    fontSize: 11,
    color: '#94a3b8',
    marginBottom: 4,
    fontWeight: 500,
  } satisfies React.CSSProperties,

  primaryButton: {
    background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
    color: '#f8fafc',
    border: '1px solid rgba(96, 165, 250, 0.45)',
    borderRadius: 6,
    padding: '6px 12px',
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  } satisfies React.CSSProperties,

  secondaryButton: {
    background: 'rgba(30, 41, 59, 0.9)',
    color: '#cbd5e1',
    border: '1px solid rgba(148, 163, 184, 0.28)',
    borderRadius: 6,
    padding: '5px 10px',
    fontSize: 11,
    fontWeight: 500,
    cursor: 'pointer',
  } satisfies React.CSSProperties,

  dangerButton: {
    background: 'rgba(127, 29, 29, 0.55)',
    color: '#fecaca',
    border: '1px solid rgba(248, 113, 113, 0.4)',
    borderRadius: 6,
    padding: '5px 10px',
    fontSize: 11,
    fontWeight: 500,
    cursor: 'pointer',
  } satisfies React.CSSProperties,

  successButton: {
    background: 'rgba(20, 83, 45, 0.65)',
    color: '#bbf7d0',
    border: '1px solid rgba(74, 222, 128, 0.4)',
    borderRadius: 6,
    padding: '5px 10px',
    fontSize: 11,
    fontWeight: 600,
    cursor: 'pointer',
  } satisfies React.CSSProperties,

  warningButton: {
    background: 'rgba(120, 53, 15, 0.65)',
    color: '#fde68a',
    border: '1px solid rgba(251, 191, 36, 0.4)',
    borderRadius: 6,
    padding: '5px 10px',
    fontSize: 11,
    fontWeight: 600,
    cursor: 'pointer',
  } satisfies React.CSSProperties,
};

export function splitCommaList(value: string): string[] {
  return value
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

export function splitLineList(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map(item => item.trim())
    .filter(Boolean);
}

export function formatTimestamp(ts?: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return String(ts);
  }
}

export function badgeStyle(
  tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info'
): React.CSSProperties {
  const map: Record<typeof tone, { bg: string; color: string; border: string }> = {
    neutral: {
      bg: 'rgba(51, 65, 85, 0.65)',
      color: '#cbd5e1',
      border: 'rgba(148, 163, 184, 0.3)',
    },
    success: {
      bg: 'rgba(20, 83, 45, 0.55)',
      color: '#86efac',
      border: 'rgba(74, 222, 128, 0.35)',
    },
    warning: {
      bg: 'rgba(120, 53, 15, 0.55)',
      color: '#fde68a',
      border: 'rgba(251, 191, 36, 0.35)',
    },
    danger: {
      bg: 'rgba(127, 29, 29, 0.55)',
      color: '#fca5a5',
      border: 'rgba(248, 113, 113, 0.35)',
    },
    info: {
      bg: 'rgba(30, 58, 138, 0.55)',
      color: '#93c5fd',
      border: 'rgba(96, 165, 250, 0.35)',
    },
  };
  const palette = map[tone];
  return {
    display: 'inline-block',
    padding: '2px 7px',
    borderRadius: 999,
    fontSize: 10,
    fontWeight: 600,
    background: palette.bg,
    color: palette.color,
    border: `1px solid ${palette.border}`,
  };
}
