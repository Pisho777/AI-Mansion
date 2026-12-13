import React from 'react';

/** Small line icons for the Central navigation and empty states (24×24, stroke = text color). */
const PATHS = {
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

export type NavIconName = keyof typeof PATHS;

export const NavIcon: React.FC<{ name: NavIconName; size?: number }> = ({ name, size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
    style={{ flexShrink: 0 }}
  >
    <path d={PATHS[name]} />
  </svg>
);
