/**
 * Renderer Entry Point — AI MANSION
 * Initializes Phaser 3 MansionScene + React Desktop & VN Overlay.
 */

import React from 'react';
import { createRoot } from 'react-dom/client';
import { Game } from 'phaser';
import { App } from './App';
import { MansionScene } from './game/MansionScene';
import './styles/main.css';

const gameConfig: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
  width: window.innerWidth,
  height: window.innerHeight,
  backgroundColor: '#0F0F23',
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

  const game = new Game(gameConfig);
  window.__GAME__ = game;

  const root = createRoot(rootEl);
  root.render(
    <React.StrictMode>
      <App game={game} />
    </React.StrictMode>
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
