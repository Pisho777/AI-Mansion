/**
 * Main React App — AI MANSION
 * VN Overlay (Camada B) + HUD integration
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
// import { VNOverlay } from './components/VNOverlay';
import { HUD } from './components/HUD';
import { NotificationToast } from './components/NotificationToast';

interface AppProps {
  game: Phaser.Game;
}

export const App: React.FC<AppProps> = ({ game }) => {
  const [, setVnOpen] = useState(false);
  const [, setVnCharacter] = useState<{ characterId: string; sessionId: string } | null>(null);
  const [notifications, setNotifications] = useState<
    Array<{ id: string; message: string; type: 'info' | 'success' | 'warning' | 'error' }>
  >([]);
  const vnOverlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Listen for VN events from Phaser
    const handleVNOpen = (event: CustomEvent<{ characterId: string; sessionId: string }>) => {
      setVnCharacter(event.detail);
      setVnOpen(true);
    };

    const handleVNClose = () => {
      setVnOpen(false);
      setVnCharacter(null);
    };

    window.addEventListener('vn:open', handleVNOpen as EventListener);
    window.addEventListener('vn:close', handleVNClose as EventListener);

    return () => {
      window.removeEventListener('vn:open', handleVNOpen as EventListener);
      window.removeEventListener('vn:close', handleVNClose as EventListener);
    };
  }, []);

  const showNotification = useCallback(
    (message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info') => {
      const id = window.aiMansion.utils.generateUUID();
      setNotifications(prev => [...prev, { id, message, type }]);
      setTimeout(() => {
        setNotifications(prev => prev.filter(n => n.id !== id));
      }, 5000);
    },
    []
  );

  // Expose notification API globally
  useEffect(() => {
    window.showNotification = showNotification;
  }, [showNotification]);

  return (
    <div id="app-root" style={{ width: '100%', height: '100%', position: 'relative' }}>
      {/* Phaser Game Container */}
      <div id="game-container" style={{ width: '100%', height: '100%' }} />

      {/* React Overlay Layer */}
      <div
        id="vn-overlay"
        ref={vnOverlayRef}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        }}
      >
        {/* {vnOpen && vnCharacter && (
          <VNOverlay
            characterId={vnCharacter.characterId}
            sessionId={vnCharacter.sessionId}
            onClose={() => setVnOpen(false)}
            style={{ pointerEvents: 'auto' }}
          />
        )} */}

        {/* HUD */}
        <HUD game={game} onNotification={showNotification} style={{ pointerEvents: 'auto' }} />

        {/* Notifications */}
        <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 1200, pointerEvents: 'auto' }}>
          {notifications.map(n => (
            <NotificationToast
              key={n.id}
              message={n.message}
              type={n.type}
              onClose={() => setNotifications(prev => prev.filter(x => x.id !== n.id))}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

// Type augmentation for Phaser
declare global {
  interface Window {
    showNotification: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;
  }
}
