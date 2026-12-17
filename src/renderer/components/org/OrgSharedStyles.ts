import type React from 'react';

export const orgPanelStyles = {
  card: {
    background: 'var(--surface-card-background)',
    border: '1px solid var(--color-border-subtle)',
    borderRadius: 'var(--radius-card)',
    padding: 12,
  } satisfies React.CSSProperties,

  input: {
    width: '100%',
    background: 'var(--surface-input-background)',
    border: '1px solid var(--color-border-subtle)',
    borderRadius: 'var(--radius-control)',
    color: 'var(--color-text-primary)',
    padding: '6px 9px',
    fontSize: 12,
    outline: 'none',
    boxSizing: 'border-box',
  } satisfies React.CSSProperties,

  textarea: {
    width: '100%',
    background: 'var(--surface-input-background)',
    border: '1px solid var(--color-border-subtle)',
    borderRadius: 'var(--radius-control)',
    color: 'var(--color-text-primary)',
    padding: '7px 9px',
    fontSize: 12,
    outline: 'none',
    fontFamily: 'var(--font-mono)',
    resize: 'vertical',
    boxSizing: 'border-box',
  } satisfies React.CSSProperties,

  label: {
    display: 'block',
    fontSize: 11,
    color: 'var(--color-text-secondary)',
    marginBottom: 4,
    fontWeight: 500,
  } satisfies React.CSSProperties,

  primaryButton: {
    background: 'var(--color-accent-primary)',
    color: 'var(--color-text-on-accent)',
    border: '1px solid var(--color-accent-primary)',
    borderRadius: 'var(--radius-control)',
    padding: '6px 12px',
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  } satisfies React.CSSProperties,

  secondaryButton: {
    background: 'var(--color-surface-secondary)',
    color: 'var(--color-text-primary)',
    border: '1px solid var(--color-border-subtle)',
    borderRadius: 'var(--radius-control)',
    padding: '5px 10px',
    fontSize: 11,
    fontWeight: 500,
    cursor: 'pointer',
  } satisfies React.CSSProperties,

  dangerButton: {
    background: 'var(--color-status-error-bg)',
    color: 'var(--color-status-error)',
    border: '1px solid rgba(215, 109, 112, 0.35)',
    borderRadius: 'var(--radius-control)',
    padding: '5px 10px',
    fontSize: 11,
    fontWeight: 500,
    cursor: 'pointer',
  } satisfies React.CSSProperties,

  successButton: {
    background: 'var(--color-status-success-bg)',
    color: 'var(--color-status-success)',
    border: '1px solid rgba(85, 185, 154, 0.35)',
    borderRadius: 'var(--radius-control)',
    padding: '5px 10px',
    fontSize: 11,
    fontWeight: 600,
    cursor: 'pointer',
  } satisfies React.CSSProperties,

  warningButton: {
    background: 'var(--color-status-warning-bg)',
    color: 'var(--color-status-warning)',
    border: '1px solid rgba(217, 164, 65, 0.35)',
    borderRadius: 'var(--radius-control)',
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
      bg: 'var(--color-status-neutral-bg)',
      color: 'var(--color-text-secondary)',
      border: 'var(--color-border-subtle)',
    },
    success: {
      bg: 'var(--color-status-success-bg)',
      color: 'var(--color-status-success)',
      border: 'rgba(85, 185, 154, 0.32)',
    },
    warning: {
      bg: 'var(--color-status-warning-bg)',
      color: 'var(--color-status-warning)',
      border: 'rgba(217, 164, 65, 0.32)',
    },
    danger: {
      bg: 'var(--color-status-error-bg)',
      color: 'var(--color-status-error)',
      border: 'rgba(215, 109, 112, 0.32)',
    },
    info: {
      bg: 'var(--color-status-info-bg)',
      color: 'var(--color-status-info)',
      border: 'rgba(131, 169, 212, 0.32)',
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
