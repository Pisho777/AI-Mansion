import React from 'react';

export interface IconProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

const baseProps = (size: number): React.SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.65,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
});

export const IconOverview: React.FC<IconProps> = ({ size = 18, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
  </svg>
);

export const IconAgents: React.FC<IconProps> = ({ size = 18, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M3 19c0-3 2.7-5 6-5s6 2 6 5" />
    <circle cx="17" cy="9" r="2.5" />
    <path d="M16.5 14.5c2.4.4 4.5 2 4.5 4.5" />
  </svg>
);

export const IconChat: React.FC<IconProps> = ({ size = 18, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4V6z" />
  </svg>
);

export const IconWorkflows: React.FC<IconProps> = ({ size = 18, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <circle cx="6" cy="6" r="2.5" />
    <circle cx="18" cy="6" r="2.5" />
    <circle cx="12" cy="18" r="2.5" />
    <path d="M8.5 6h7M7.3 8.1l3.4 7.7M16.7 8.1l-3.4 7.7" />
  </svg>
);

export const IconOrganization: React.FC<IconProps> = ({ size = 18, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <rect x="9" y="3" width="6" height="4" rx="1" />
    <rect x="3" y="16" width="6" height="4" rx="1" />
    <rect x="15" y="16" width="6" height="4" rx="1" />
    <path d="M12 7v4M6 16v-3h12v3" />
  </svg>
);

export const IconTasks: React.FC<IconProps> = ({ size = 18, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="M4 6l1.2 1.2L7.5 5M4 12l1.2 1.2L7.5 11M4 18l1.2 1.2L7.5 17" />
  </svg>
);

export const IconStore: React.FC<IconProps> = ({ size = 18, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <path d="M4 7h16l-1.2 12a1.5 1.5 0 0 1-1.5 1.3H6.7A1.5 1.5 0 0 1 5.2 19L4 7z" />
    <path d="M8.5 7V5.5a3.5 3.5 0 0 1 7 0V7" />
  </svg>
);

export const IconAISettings: React.FC<IconProps> = ({ size = 18, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <path d="M4 7h16M4 12h16M4 17h16" />
    <circle cx="9" cy="7" r="2" fill="currentColor" />
    <circle cx="15" cy="12" r="2" fill="currentColor" />
    <circle cx="11" cy="17" r="2" fill="currentColor" />
  </svg>
);

export const IconPermissions: React.FC<IconProps> = ({ size = 18, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" />
    <path d="M9.5 12l1.8 1.8 3.5-3.6" />
  </svg>
);

export const IconSystem: React.FC<IconProps> = ({ size = 18, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
  </svg>
);

export const IconSidebarToggle: React.FC<IconProps & { collapsed?: boolean }> = ({
  size = 16,
  collapsed,
  ...rest
}) => (
  <svg {...baseProps(size)} {...rest}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16" />
    {collapsed ? <path d="M13 10l2.5 2-2.5 2" /> : <path d="M15.5 10L13 12l2.5 2" />}
  </svg>
);

export const IconClose: React.FC<IconProps> = ({ size = 16, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export const IconBell: React.FC<IconProps> = ({ size = 16, ...rest }) => (
  <svg {...baseProps(size)} {...rest}>
    <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4s2-1.5 2-6.5" />
    <path d="M10 19a2 2 0 0 0 4 0" />
  </svg>
);

const NAV_PATHS = {
  overview: 'M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 7h6V4h-6z',
  agents:
    'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c0-3.3 3.6-6 8-6s8 2.7 8 6M18 4.5a3 3 0 0 1 0 5.5',
  conversations: 'M5 5h14v10H9l-4 4zM9 9h6M9 12h4',
  team: 'M7 7h10M7 12h10M7 17h6M4 7h.01M4 12h.01M4 17h.01',
  organization: 'M12 4v5M6 14v-2h12v2M10 4h4v5h-4zM4 14h4v6H4zM10 14h4v6h-4zM16 14h4v6h-4z',
  tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  store: 'M5 8h14l-1.2 11H6.2zM9 8V6a3 3 0 0 1 6 0v2',
  ai: 'M12 3l1.8 4.7L18.5 9l-4.7 1.8L12 15.5l-1.8-4.7L5.5 9l4.7-1.3zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z',
  permissions: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4',
  system:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2.2.3-1.4-1.4L16.7 4.7l-3-1-1 2h-1.4l-1-2-3 1 .3 2.2L6.2 8.3 4 8l-1 3 2 1v1.4l-2 1 1 3 2.2-.3 1.4 1.4-.3 2.2 3 1 1-2h1.4l1 2 3-1-.3-2.2 1.4-1.4 2.2.3 1-3-2-1z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  check: 'M5 12l4 4 10-10',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
} as const;

export type NavIconName = keyof typeof NAV_PATHS;

export const NavIcon: React.FC<{ name: NavIconName; size?: number }> = ({ name, size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.65}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
    style={{ flexShrink: 0 }}
  >
    <path d={NAV_PATHS[name]} />
  </svg>
);
