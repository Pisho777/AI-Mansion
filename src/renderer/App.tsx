/**
 * Main React App — AI MANSION
 * Orchestrates:
 * - Ambiente A: Clean Virtual World (Phaser + Clean HUD + Contextual VNOverlay)
 * - Ambiente B: Pause Menu Modal (ESC)
 * - Ambiente C: Master Command Center (TAB or ?mode=central companion host)
 */

import React, { useCallback, useEffect, useState } from 'react';
import type { ApprovalRequest, OrchestrationEvent, TypedAgentEvent } from '@shared/types';
import { ApprovalPanel } from './components/ApprovalPanel';
import { MasterCommandCenter } from './components/central/MasterCommandCenter';
import { ControlDrawer } from './components/ControlDrawer';
import { HUD } from './components/HUD';
import { NotificationToast } from './components/NotificationToast';
import { OrganizationDrawer } from './components/OrganizationDrawer';
import { PauseMenuModal } from './components/PauseMenuModal';
import { VNOverlay } from './components/VNOverlay';
import { useMansionStore } from './store/useMansionStore';

interface AppProps {
  game: Phaser.Game | null;
  centralOnly?: boolean;
}

function isEditableFocused(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    (el as HTMLElement).isContentEditable
  );
}

export const App: React.FC<AppProps> = ({ game, centralOnly = false }) => {
  const vnOpen = useMansionStore(s => s.vnOpen);
  const vnCharacterId = useMansionStore(s => s.vnCharacterId);
  const vnSessionId = useMansionStore(s => s.vnSessionId);
  const activePanel = useMansionStore(s => s.activePanel);
  const centralOpen = useMansionStore(s => s.centralOpen);
  const pauseOpen = useMansionStore(s => s.pauseOpen);
  const pauseSection = useMansionStore(s => s.pauseSection);
  const preferences = useMansionStore(s => s.preferences);

  const setActivePanel = useMansionStore(s => s.setActivePanel);
  const openVN = useMansionStore(s => s.openVN);
  const closeVN = useMansionStore(s => s.closeVN);
  const closeCentral = useMansionStore(s => s.closeCentral);
  const toggleCentral = useMansionStore(s => s.toggleCentral);
  const setPauseOpen = useMansionStore(s => s.setPauseOpen);
  const applyCentralWindowState = useMansionStore(s => s.applyCentralWindowState);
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

  // Block world movement whenever Pause, Central, VN, or legacy drawers are open
  useEffect(() => {
    const blockingWorld = vnOpen || centralOpen || pauseOpen || activePanel !== 'none';
    window.dispatchEvent(new CustomEvent('world:vnState', { detail: { open: blockingWorld } }));
  }, [vnOpen, centralOpen, pauseOpen, activePanel]);

  useEffect(() => {
    void refreshAll();
    void window.aiMansion.ui
      .getCentralState()
      .then(st => applyCentralWindowState(st))
      .catch(() => undefined);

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
    const unsubCentral = window.aiMansion.ui.onCentralStateChanged(st => {
      applyCentralWindowState(st);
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
      unsubCentral();
      window.removeEventListener('vn:open', handleVNOpen as EventListener);
      window.removeEventListener('vn:close', handleVNClose as EventListener);
    };
  }, [
    addApprovalRequest,
    applyCentralWindowState,
    closeVN,
    handleAgentEvent,
    handleOrchestrationEvent,
    openVN,
    refreshAll,
    removeApprovalRequest,
  ]);

  // Strict global keyboard hierarchy for Pause (ESC) and Central (TAB)
  useEffect(() => {
    const pauseCode = preferences?.controls.pause_menu?.physicalCode ?? 'Escape';
    const centralCode = preferences?.controls.command_center?.physicalCode ?? 'Tab';

    const onKeyDown = (ev: KeyboardEvent) => {
      if (centralOnly) {
        if (ev.code === 'Escape' || ev.code === centralCode) {
          if (isEditableFocused() && ev.code !== 'Escape') return;
          ev.preventDefault();
          void closeCentral();
        }
        return;
      }

      if (ev.code === centralCode) {
        if (pauseOpen) return;
        if (isEditableFocused()) return;
        ev.preventDefault();
        toggleCentral();
        return;
      }

      if (ev.code === pauseCode) {
        ev.preventDefault();
        if (activePanel !== 'none') {
          setActivePanel('none');
          return;
        }
        if (pauseOpen) {
          if (pauseSection !== 'menu') {
            setPauseOpen(true, 'menu');
          } else {
            setPauseOpen(false);
          }
          return;
        }
        if (centralOpen) {
          void closeCentral();
          return;
        }
        if (vnOpen) {
          closeVN();
          return;
        }
        setPauseOpen(true, 'menu');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activePanel,
    centralOnly,
    centralOpen,
    closeCentral,
    closeVN,
    pauseOpen,
    pauseSection,
    preferences?.controls,
    setActivePanel,
    setPauseOpen,
    toggleCentral,
    vnOpen,
  ]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
      }}
    >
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
        {centralOnly ? (
          <MasterCommandCenter onNotification={showNotification} fullscreen />
        ) : (
          <>
            <HUD game={game} onNotification={showNotification} style={{ pointerEvents: 'auto' }} />
            <ControlDrawer onNotification={showNotification} />
            <OrganizationDrawer onNotification={showNotification} />
            <ApprovalPanel />

            {vnOpen && vnCharacterId && vnSessionId && !centralOpen && !pauseOpen && (
              <VNOverlay
                characterId={vnCharacterId}
                sessionId={vnSessionId}
                onClose={closeVN}
                style={{ pointerEvents: 'auto' }}
              />
            )}

            <MasterCommandCenter onNotification={showNotification} />
            <PauseMenuModal onNotification={showNotification} />
          </>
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
