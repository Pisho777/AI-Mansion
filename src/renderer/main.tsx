/**
 * Renderer Entry Point — AI MANSION
 * Initializes either:
 * - Full Desktop Viewport (Phaser 3 MansionScene + Clean HUD + Pause + Central), OR
 * - Companion Command Center mode (?mode=central) without Phaser overhead.
 */

import React from 'react';
import { createRoot } from 'react-dom/client';
import { Game } from 'phaser';
import { App } from './App';
import { MansionScene } from './game/MansionScene';
import { useMansionStore } from './store/useMansionStore';
import './styles/main.css';

const gameConfig: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
  width: window.innerWidth,
  height: window.innerHeight,
  backgroundColor: '#0B0D14',
  pixelArt: true,
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [MansionScene],
};

function initApp(): void {
  const rootEl = document.getElementById('app-root') ?? document.getElementById('root');
  if (!rootEl) {
    console.error('Root element not found');
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const centralOnly = params.get('mode') === 'central';

  let game: Phaser.Game | null = null;
  if (centralOnly) {
    document.body.classList.add('mansion-central-only');
    const gameContainer = document.getElementById('game-container');
    if (gameContainer) {
      gameContainer.style.display = 'none';
    }
    useMansionStore.getState().setCompanionMode(true);
  } else {
    game = new Game(gameConfig);
    window.__GAME__ = game;
  }

  const root = createRoot(rootEl);
  root.render(
    <React.StrictMode>
      <App game={game} centralOnly={centralOnly} />
    </React.StrictMode>
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
