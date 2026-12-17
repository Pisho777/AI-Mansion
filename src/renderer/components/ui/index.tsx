import React, { useEffect, useRef, useState } from 'react';
import { agentStatusBadgeTone, agentStatusLabel, agentStatusTone } from './agent-status';
import { IconClose, NavIcon, type NavIconName } from './Icons';

export * from './Icons';
export * from './SidebarNav';
export { agentStatusBadgeTone, agentStatusLabel, agentStatusTone };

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
          marginBottom: 12,
        }}
      >
        <div style={{ minWidth: 0 }}>
          {title && (
            <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--color-text-primary)' }}>
              {title}
            </div>
          )}
          {subtitle && (
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2 }}>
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

export type ButtonVariant = 'default' | 'primary' | 'secondary' | 'indigo' | 'danger' | 'ghost' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...rest
}) => {
  const normalized = variant === 'default' || variant === 'indigo' ? 'secondary' : variant;
  const variantClass = ` mansion-btn--${normalized}`;
  const sizeClass = size === 'sm' ? ' mansion-btn--sm' : '';
  return (
    <button
      type="button"
      disabled={(disabled ?? false) || loading}
      aria-busy={loading ? true : undefined}
      className={`mansion-btn${variantClass}${sizeClass}${className ? ` ${className}` : ''}`}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
};

export type StatusTone = 'success' | 'warning' | 'error' | 'neutral' | 'info';

const STATUS_COLOR_VAR: Record<StatusTone, string> = {
  success: 'var(--color-status-success)',
  warning: 'var(--color-status-warning)',
  error: 'var(--color-status-error)',
  neutral: 'var(--color-status-neutral)',
  info: 'var(--color-status-info)',
};

export const StatusIndicator: React.FC<{
  tone: StatusTone;
  label: string;
  alwaysShowLabel?: boolean;
}> = ({ tone, label, alwaysShowLabel = false }) => {
  const [tappedExpanded, setTappedExpanded] = useState(false);
  const expanded = alwaysShowLabel || tappedExpanded;
  return (
    <button
      type="button"
      role="status"
      aria-label={label}
      title={label}
      onClick={() => setTappedExpanded(v => !v)}
      className={`mansion-status-pill${expanded ? ' mansion-status-pill--expanded' : ''}`}
    >
      <span
        className="mansion-status-pill__dot"
        style={{ background: STATUS_COLOR_VAR[tone] }}
        aria-hidden="true"
      />
      <span className="mansion-status-pill__label">{label}</span>
    </button>
  );
};

export const Tooltip: React.FC<{
  content: string;
  children: React.ReactElement;
}> = ({ content, children }) => {
  const [open, setOpen] = useState(false);
  return (
    <span
      style={{ position: 'relative', display: 'inline-flex' }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {open && (
        <span
          role="tooltip"
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 6px)',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 'var(--z-tooltip)' as unknown as number,
            padding: '4px 8px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--color-surface-elevated)',
            border: '1px solid var(--color-border-strong)',
            color: 'var(--color-text-primary)',
            fontSize: 11,
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
          }}
        >
          {content}
        </span>
      )}
    </span>
  );
};

export const PopoverMenu: React.FC<{
  trigger: React.ReactNode;
  children: React.ReactNode;
  align?: 'left' | 'right';
}> = ({ trigger, children, align = 'right' }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (ev: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(ev.target as Node)) setOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-block' }}>
      <div onClick={() => setOpen(v => !v)}>{trigger}</div>
      {open && (
        <div
          role="menu"
          onClick={() => setOpen(false)}
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            [align]: 0,
            minWidth: 180,
            zIndex: 'var(--z-popover)' as unknown as number,
            padding: 6,
            borderRadius: 'var(--radius-card)',
            background: 'var(--color-surface-elevated)',
            border: '1px solid var(--color-border-strong)',
            boxShadow: 'var(--shadow-elevated)',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
};

export const AlertBanner: React.FC<{
  tone?: 'info' | 'success' | 'warning' | 'error';
  children: React.ReactNode;
  action?: React.ReactNode;
  onDismiss?: () => void;
}> = ({ tone = 'info', children, action, onDismiss }) => (
  <div className={`mansion-alert mansion-alert--${tone}`} role="alert">
    <div style={{ flex: 1 }}>{children}</div>
    {action && <div style={{ flexShrink: 0 }}>{action}</div>}
    {onDismiss && (
      <Button size="sm" variant="ghost" onClick={onDismiss} aria-label="Dispensar alerta">
        <IconClose size={14} />
      </Button>
    )}
  </div>
);

export const Spinner: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <span
    className="mansion-spinner"
    style={{ width: size, height: size }}
    aria-hidden="true"
  />
);

export const LoadingState: React.FC<{ label?: string }> = ({ label = 'Carregando...' }) => (
  <div
    role="status"
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      padding: '28px 16px',
      color: 'var(--color-text-secondary)',
      fontSize: 13,
    }}
  >
    <Spinner size={16} />
    <span>{label}</span>
  </div>
);

export const SwitchField: React.FC<{
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}> = ({ label, checked, onChange, disabled }) => (
  <label
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 8,
      cursor: disabled ? 'not-allowed' : 'pointer',
      fontSize: 12.5,
      color: 'var(--color-text-primary)',
      opacity: disabled ? 0.5 : 1,
    }}
  >
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={ev => onChange(ev.target.checked)}
      style={{ accentColor: 'var(--color-accent-primary)', width: 15, height: 15 }}
    />
    <span>{label}</span>
  </label>
);

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  left?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ title, subtitle, left, actions }) => (
  <header className="mansion-page-header">
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
      {left}
      <div style={{ minWidth: 0 }}>
        <h1
          style={{
            fontSize: 'var(--text-xl)',
            fontWeight: 600,
            color: 'var(--color-text-primary)',
            lineHeight: 'var(--leading-tight)',
          }}
        >
          {title}
        </h1>
        {subtitle && (
          <p
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--color-text-secondary)',
              marginTop: 2,
            }}
          >
            {subtitle}
          </p>
        )}
      </div>
    </div>
    {actions && (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {actions}
      </div>
    )}
  </header>
);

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
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: compact ? 6 : 8 }} role="tablist">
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
              borderRadius: 'var(--radius-control)',
              border: `1px solid ${isActive ? 'var(--color-accent-muted)' : 'var(--color-border-subtle)'}`,
              background: isActive ? 'var(--color-accent-soft)' : 'var(--surface-card-background)',
              color: isActive ? 'var(--color-accent-hover)' : 'var(--color-text-secondary)',
              fontSize: compact ? 12 : 12.5,
              fontWeight: isActive ? 600 : 500,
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
                  background: isActive ? 'rgba(197, 170, 114, 0.22)' : 'rgba(255, 255, 255, 0.06)',
                  color: isActive ? 'var(--color-accent-hover)' : 'var(--color-text-secondary)',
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
  error?: string;
  children: React.ReactNode;
}> = ({ label, hint, error, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
    <label style={{ fontSize: 12, fontWeight: 500, color: 'var(--color-text-secondary)' }}>
      {label}
    </label>
    {children}
    {error && <div style={{ fontSize: 11, color: 'var(--color-status-error)' }}>{error}</div>}
    {!error && hint && (
      <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>{hint}</div>
    )}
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
    <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)', fontWeight: 500 }}>
      {label}
    </div>
    <div
      style={{
        fontSize: 22,
        fontWeight: 600,
        marginTop: 4,
        color:
          tone === 'danger'
            ? 'var(--color-status-error)'
            : tone === 'warning'
              ? 'var(--color-status-warning)'
              : tone === 'success'
                ? 'var(--color-status-success)'
                : tone === 'info'
                  ? 'var(--color-status-info)'
                  : 'var(--color-accent-primary)',
      }}
    >
      {value}
    </div>
    {sublabel && (
      <div style={{ fontSize: 11, color: 'var(--color-text-muted)', marginTop: 4 }}>{sublabel}</div>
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
      ? 'var(--color-status-error)'
      : tone === 'warning'
        ? 'var(--color-status-warning)'
        : tone === 'success'
          ? 'var(--color-status-success)'
          : 'var(--color-accent-primary)';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
        <span style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>{label}</span>
        <span style={{ color: 'var(--color-text-secondary)', fontFamily: 'var(--font-mono)' }}>
          {valueLabel}
        </span>
      </div>
      <div
        style={{
          height: 6,
          borderRadius: 999,
          background: 'rgba(255, 255, 255, 0.08)',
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
  <div
    style={{
      padding: '28px 18px',
      textAlign: 'center',
      border: '1px dashed var(--color-border-subtle)',
      borderRadius: 'var(--radius-card)',
      color: 'var(--color-text-secondary)',
    }}
  >
    {icon && (
      <div style={{ marginBottom: 8, color: 'var(--color-text-muted)' }} aria-hidden="true">
        <NavIcon name={icon} size={20} />
      </div>
    )}
    <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--color-text-primary)' }}>
      {title}
    </div>
    {subtitle && (
      <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 4 }}>{subtitle}</div>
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
        {idx > 0 && <span style={{ color: 'var(--color-text-muted)' }}>/</span>}
        {item.onClick && idx < items.length - 1 ? (
          <button
            type="button"
            onClick={item.onClick}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-accent-primary)',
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
              color:
                idx === items.length - 1
                  ? 'var(--color-text-primary)'
                  : 'var(--color-text-secondary)',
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
            borderBottom: '1px solid var(--color-border-subtle)',
          }}
        >
          <h3 style={{ fontSize: 16, fontWeight: 600, color: 'var(--color-text-primary)' }}>
            {title}
          </h3>
          {onClose && (
            <Button size="sm" variant="ghost" onClick={onClose} aria-label="Fechar">
              <IconClose />
            </Button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
};
