/**
 * Main React App — AI MANSION
 * Orchestrates Phaser World (Camada A), HUD, ControlDrawer, ApprovalPanel, and VNOverlay (Camada B).
 */

import React, { useEffect, useCallback, useState } from 'react';
import type { ApprovalRequest, OrchestrationEvent, TypedAgentEvent } from '@shared/types';
import { ApprovalPanel } from './components/ApprovalPanel';
import { ControlDrawer } from './components/ControlDrawer';
import { HUD } from './components/HUD';
import { NotificationToast } from './components/NotificationToast';
import { VNOverlay } from './components/VNOverlay';
import { useMansionStore } from './store/useMansionStore';

interface AppProps {
  game: Phaser.Game;
}

export const App: React.FC<AppProps> = ({ game }) => {
  const vnOpen = useMansionStore(s => s.vnOpen);
  const vnCharacterId = useMansionStore(s => s.vnCharacterId);
  const vnSessionId = useMansionStore(s => s.vnSessionId);
  const openVN = useMansionStore(s => s.openVN);
  const closeVN = useMansionStore(s => s.closeVN);
  const refreshAll = useMansionStore(s => s.refreshAll);
  const handleAgentEvent = useMansionStore(s => s.handleAgentEvent);
  const addApprovalRequest = useMansionStore(s => s.addApprovalRequest);
  const removeApprovalRequest = useMansionStore(s => s.removeApprovalRequest);
  const handleOrchestrationEvent = useMansionStore(s => s.handleOrchestrationEvent);

  const [notifications, setNotifications] = useState<
    Array<{ id: string; message: string; type: 'info' | 'success' | 'warning' | 'error' }>
  >([]);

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

  useEffect(() => {
    window.showNotification = showNotification;
  }, [showNotification]);

  useEffect(() => {
    void refreshAll();

    const unsubAgent = window.aiMansion.agents.onEvent(ev => {
      handleAgentEvent(ev as TypedAgentEvent);
    });
    const unsubAppReq = window.aiMansion.approvals.onRequest(req => {
      addApprovalRequest(req as ApprovalRequest);
    });
    const unsubAppRes = window.aiMansion.approvals.onResolved(res => {
      const resolved = res as { approvalId: string };
      removeApprovalRequest(resolved.approvalId);
    });
    const unsubOrch = window.aiMansion.tasks.onOrchestrationEvent(ev => {
      handleOrchestrationEvent(ev as OrchestrationEvent);
    });

    const handleVNOpen = (event: CustomEvent<{ characterId: string; sessionId?: string }>) => {
      void openVN(event.detail.characterId, event.detail.sessionId);
    };
    const handleVNClose = () => closeVN();

    window.addEventListener('vn:open', handleVNOpen as EventListener);
    window.addEventListener('vn:close', handleVNClose as EventListener);

    return () => {
      unsubAgent();
      unsubAppReq();
      unsubAppRes();
      unsubOrch();
      window.removeEventListener('vn:open', handleVNOpen as EventListener);
      window.removeEventListener('vn:close', handleVNClose as EventListener);
    };
  }, [
    addApprovalRequest,
    closeVN,
    handleAgentEvent,
    handleOrchestrationEvent,
    openVN,
    refreshAll,
    removeApprovalRequest,
    showNotification,
  ]);

  return (
    <div id="app-root" style={{ width: '100%', height: '100%', position: 'relative' }}>
      <div id="game-container" style={{ width: '100%', height: '100%' }} />

      <div
        id="vn-overlay"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        }}
      >
        <HUD game={game} onNotification={showNotification} style={{ pointerEvents: 'auto' }} />
        <ControlDrawer onNotification={showNotification} />
        <ApprovalPanel />

        {vnOpen && vnCharacterId && vnSessionId && (
          <VNOverlay
            characterId={vnCharacterId}
            sessionId={vnSessionId}
            onClose={closeVN}
            style={{ pointerEvents: 'auto' }}
          />
        )}

        <div style={{ position: 'fixed', top: 72, right: 20, zIndex: 1200, pointerEvents: 'auto' }}>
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

declare global {
  interface Window {
    showNotification: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;
  }
}
