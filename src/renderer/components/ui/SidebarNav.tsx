import React, { useRef } from 'react';
import { IconSidebarToggle } from './icons';

export interface SidebarNavItem<T extends string> {
  id: T;
  label: string;
  icon: React.ReactNode;
  badge?: number | string;
}

export interface SidebarNavProps<T extends string> {
  items: ReadonlyArray<SidebarNavItem<T>>;
  activeId: T;
  collapsed: boolean;
  onSelect: (id: T) => void;
  onToggleCollapse: () => void;
  footer?: React.ReactNode;
  brandLabel?: string;
}

export function SidebarNav<T extends string>({
  items,
  activeId,
  collapsed,
  onSelect,
  onToggleCollapse,
  footer,
  brandLabel = 'AI MANSION',
}: SidebarNavProps<T>): React.ReactElement {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (index: number, ev: React.KeyboardEvent<HTMLButtonElement>) => {
    let next = -1;
    if (ev.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (ev.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = items.length - 1;
    if (next >= 0) {
      ev.preventDefault();
      itemRefs.current[next]?.focus();
    }
  };

  return (
    <aside
      className={`mansion-sidebar${collapsed ? ' mansion-sidebar--collapsed' : ''}`}
      aria-label="Navegação principal"
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'space-between',
          gap: 8,
          minHeight: 36,
          padding: collapsed ? '0' : '0 4px 6px',
          borderBottom: '1px solid var(--color-border-subtle)',
        }}
      >
        {!collapsed && (
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: '0.1em',
              color: 'var(--color-accent-primary)',
            }}
          >
            {brandLabel}
          </span>
        )}
        <button
          type="button"
          className="mansion-btn mansion-btn--ghost mansion-btn--icon mansion-btn--sm"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
        >
          <IconSidebarToggle collapsed={collapsed} />
        </button>
      </div>

      <nav className="mansion-sidebar__nav" aria-label="Seções">
        {items.map((item, index) => {
          const isActive = item.id === activeId;
          return (
            <button
              key={item.id}
              ref={el => {
                itemRefs.current[index] = el;
              }}
              type="button"
              className={`mansion-sidebar__item${isActive ? ' mansion-sidebar__item--active' : ''}`}
              onClick={() => onSelect(item.id)}
              onKeyDown={ev => handleKeyDown(index, ev)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={item.label}
              title={collapsed ? item.label : undefined}
            >
              <span style={{ display: 'inline-flex', flexShrink: 0 }}>{item.icon}</span>
              {!collapsed && (
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.label}
                </span>
              )}
              {!collapsed && item.badge !== undefined && Number(item.badge) > 0 && (
                <span className="mansion-sidebar__badge">{item.badge}</span>
              )}
            </button>
          );
        })}
      </nav>

      {footer && (
        <div
          style={{
            paddingTop: 8,
            borderTop: '1px solid var(--color-border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {footer}
        </div>
      )}
    </aside>
  );
}
