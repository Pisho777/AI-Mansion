/**
 * AI MANSION — Mansion Noir Design System Tokens (ADR-014)
 * Single source of truth for typed TypeScript consumers & automated tests.
 * Mirrors CSS custom properties in `src/renderer/styles/tokens.css`.
 */

export const mansionNoirTokens = {
  color: {
    canvas: '#08090C',
    surface: {
      primary: '#111218',
      secondary: '#15161B',
      elevated: '#1B1C23',
    },
    border: {
      subtle: '#24252B',
      strong: '#34353D',
    },
    accent: {
      primary: '#C5AA72',
      hover: '#D5BD8B',
      muted: '#746344',
    },
    text: {
      primary: '#D8D2C5',
      secondary: '#A09E9A',
      muted: '#85858F',
      onAccent: '#111218',
    },
    status: {
      success: '#55B99A',
      warning: '#D9A441',
      error: '#D76D70',
      neutral: '#85858F',
      info: '#83A9D4',
    },
  },
  surface: {
    mainBackground: 'rgba(8, 9, 12, 0.78)',
    sidebarBackground: 'rgba(8, 9, 12, 0.84)',
    cardBackground: 'rgba(21, 22, 27, 0.82)',
    overlayBackground: 'rgba(8, 9, 12, 0.88)',
    centralBlur: '14px',
  },
  radius: {
    control: '8px',
    card: '10px',
    modal: '12px',
    pill: '9999px',
  },
  spacing: {
    1: '4px',
    2: '8px',
    3: '12px',
    4: '16px',
    5: '20px',
    6: '24px',
    8: '32px',
  },
  motion: {
    durationFast: '140ms',
    durationNormal: '200ms',
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  },
  sidebar: {
    expandedWidth: '232px',
    collapsedWidth: '64px',
    blurRadius: '6px',
  },
} as const;

export type MansionNoirTokens = typeof mansionNoirTokens;
