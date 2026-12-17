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
