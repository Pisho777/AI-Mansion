import React from 'react';
import { agentStatusBadgeTone, agentStatusLabel, agentStatusTone } from './agent-status';
import { NavIcon, type NavIconName } from './icons';

export interface PanelCardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
  interactive?: boolean;
  onClick?: () => void;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

export const PanelCard: React.FC<PanelCardProps> = ({
  title,
  subtitle,
  right,
  interactive,
  onClick,
  style,
  children,
}) => (
  <div
    className={`mansion-card${interactive ? ' mansion-card--interactive' : ''}`}
    onClick={onClick}
    role={interactive ? 'button' : undefined}
    tabIndex={interactive ? 0 : undefined}
    onKeyDown={
      interactive && onClick
        ? ev => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              onClick();
            }
          }
        : undefined
    }
    style={style}
  >
    {(title ?? subtitle ?? right) && (
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 10,
        }}
      >
        <div>
          {title && (
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
              {title}
            </div>
          )}
          {subtitle && (
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              {subtitle}
            </div>
          )}
        </div>
        {right && <div style={{ flexShrink: 0 }}>{right}</div>}
      </div>
    )}
    {children}
  </div>
);

export type ButtonVariant = 'default' | 'primary' | 'indigo' | 'danger' | 'ghost';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'default',
  size = 'md',
  className = '',
  children,
  ...rest
}) => {
  const variantClass = variant !== 'default' ? ` mansion-btn--${variant}` : '';
  const sizeClass = size === 'sm' ? ' mansion-btn--sm' : '';
  return (
    <button
      type="button"
      className={`mansion-btn${variantClass}${sizeClass}${className ? ` ${className}` : ''}`}
      {...rest}
    >
      {children}
    </button>
  );
};

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'gold';

export const Badge: React.FC<{
  tone?: BadgeTone;
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ tone = 'neutral', children, style }) => (
  <span
    className={`mansion-badge${tone !== 'neutral' ? ` mansion-badge--${tone}` : ''}`}
    style={style}
  >
    {children}
  </span>
);

/**
 * Agent / session status as one chip: colored dot + Portuguese word. Used everywhere the
 * Central shows a live state, so the same status never reads "error" in one place and
 * "erro" in another.
 */
export const StatusChip: React.FC<{
  status: string;
  connected?: boolean;
  detail?: string;
  style?: React.CSSProperties;
}> = ({ status, connected = true, detail, style }) => {
  const tone = agentStatusTone(status, connected);
  const label = agentStatusLabel(status);
  return (
    <span
      className={`mansion-badge mansion-status-chip mansion-badge--${agentStatusBadgeTone(tone)}`}
      style={style}
      title={detail ? `${label} · ${detail}` : label}
      data-status={status}
    >
      <span className={`mansion-status-dot mansion-status-dot--${tone}`} aria-hidden="true" />
      <span>{label}</span>
      {detail && <span style={{ opacity: 0.75 }}>· {detail}</span>}
    </span>
  );
};

export interface TabOption<T extends string> {
  id: T;
  label: string;
  badge?: string | number;
  disabled?: boolean;
  icon?: NavIconName;
}

export function TabsBar<T extends string>({
  tabs,
  active,
  onChange,
  compact,
}: {
  tabs: ReadonlyArray<TabOption<T>>;
  active: T;
  onChange: (id: T) => void;
  compact?: boolean;
}): React.ReactElement {
  return (
    <div role="tablist" style={{ display: 'flex', flexWrap: 'wrap', gap: compact ? 6 : 8 }}>
      {tabs.map(tab => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={tab.disabled}
            onClick={() => onChange(tab.id)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: compact ? '5px 10px' : '7px 14px',
              borderRadius: 'var(--radius-sm)',
              border: `1px solid ${isActive ? 'var(--border-gold)' : 'var(--border-subtle)'}`,
              background: isActive ? 'var(--accent-gold-soft)' : 'rgba(24, 28, 43, 0.72)',
              color: isActive ? 'var(--accent-gold-bright)' : 'var(--text-secondary)',
              fontSize: compact ? 12 : 12.5,
              fontWeight: isActive ? 700 : 500,
              cursor: tab.disabled ? 'not-allowed' : 'pointer',
              opacity: tab.disabled ? 0.45 : 1,
            }}
          >
            {tab.icon && <NavIcon name={tab.icon} size={compact ? 13 : 15} />}
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span
                style={{
                  fontSize: 10.5,
                  padding: '1px 6px',
                  borderRadius: 999,
                  background: isActive ? 'rgba(212, 175, 106, 0.25)' : 'rgba(255, 255, 255, 0.08)',
                  color: isActive ? 'var(--accent-gold-bright)' : 'var(--text-secondary)',
                }}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export const FormField: React.FC<{
  label: string;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, hint, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
    <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
      {label}
    </label>
    {children}
    {hint && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{hint}</div>}
  </div>
);

export const StatCard: React.FC<{
  label: string;
  value: string | number;
  sublabel?: string;
  tone?: BadgeTone;
  onClick?: () => void;
}> = ({ label, value, sublabel, tone = 'gold', onClick }) => (
  <PanelCard interactive={Boolean(onClick)} onClick={onClick} style={{ padding: '12px 14px' }}>
    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 600 }}>{label}</div>
    <div
      style={{
        fontSize: 22,
        fontWeight: 700,
        marginTop: 4,
        color:
          tone === 'danger'
            ? 'var(--status-danger)'
            : tone === 'warning'
              ? 'var(--status-warning)'
              : tone === 'success'
                ? 'var(--status-success)'
                : tone === 'info'
                  ? 'var(--status-info)'
                  : 'var(--accent-gold-bright)',
      }}
    >
      {value}
    </div>
    {sublabel && (
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{sublabel}</div>
    )}
  </PanelCard>
);

export const BarMetric: React.FC<{
  label: string;
  valueLabel: string;
  percent: number;
  tone?: 'gold' | 'indigo' | 'success' | 'warning' | 'danger';
}> = ({ label, valueLabel, percent, tone = 'gold' }) => {
  const clamped = Math.max(0, Math.min(100, percent));
  const fill =
    tone === 'danger'
      ? 'var(--status-danger)'
      : tone === 'warning'
        ? 'var(--status-warning)'
        : tone === 'success'
          ? 'var(--status-success)'
          : tone === 'indigo'
            ? 'var(--accent-indigo)'
            : 'var(--accent-gold)';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
        <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{label}</span>
        <span style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
          {valueLabel}
        </span>
      </div>
      <div
        style={{
          height: 7,
          borderRadius: 999,
          background: 'rgba(255,255,255,0.08)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{ width: `${clamped}%`, height: '100%', background: fill, borderRadius: 999 }}
        />
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  icon?: NavIconName;
}> = ({ title, subtitle, action, icon }) => (
  <div className="mansion-empty-state">
    {icon && (
      <div className="mansion-empty-state__icon" aria-hidden="true">
        <NavIcon name={icon} size={20} />
      </div>
    )}
    <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>{title}</div>
    {subtitle && (
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, lineHeight: 1.45 }}>
        {subtitle}
      </div>
    )}
    {action && <div style={{ marginTop: 12 }}>{action}</div>}
  </div>
);

export const Breadcrumbs: React.FC<{
  items: ReadonlyArray<{ label: string; onClick?: () => void }>;
}> = ({ items }) => (
  <nav
    aria-label="Breadcrumb"
    style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}
  >
    {items.map((item, idx) => (
      <React.Fragment key={`${item.label}-${idx}`}>
        {idx > 0 && <span style={{ color: 'var(--text-muted)' }}>/</span>}
        {item.onClick && idx < items.length - 1 ? (
          <button
            type="button"
            onClick={item.onClick}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--accent-gold)',
              cursor: 'pointer',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {item.label}
          </button>
        ) : (
          <span
            style={{
              color: idx === items.length - 1 ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontWeight: idx === items.length - 1 ? 600 : 400,
            }}
          >
            {item.label}
          </span>
        )}
      </React.Fragment>
    ))}
  </nav>
);

export const Modal: React.FC<{
  open: boolean;
  title: string;
  onClose?: () => void;
  width?: number;
  children: React.ReactNode;
}> = ({ open, title, onClose, width = 680, children }) => {
  if (!open) return null;
  return (
    <div
      className="mansion-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={ev => {
        if (ev.target === ev.currentTarget && onClose) onClose();
      }}
    >
      <div className="mansion-modal-card" style={{ width: `min(${width}px, 100%)` }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 14,
            paddingBottom: 10,
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--accent-gold-bright)' }}>
            {title}
          </h3>
          {onClose && (
            <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close">
              ✕
            </Button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
};
