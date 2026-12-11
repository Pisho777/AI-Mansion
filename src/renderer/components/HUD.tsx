/**
 * HUD Component — AI MANSION (Ambiente A: Clean Virtual World)
 * Minimalist diegetic HUD showing only current room/floor, contextual [E] prompt,
 * active approvals alert if present, and compact ESC / TAB quick keys.
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from '../i18n/useTranslation';
import { useMansionStore } from '../store/useMansionStore';

interface HUDProps {
  game: Phaser.Game | null;
  onNotification: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;
  style?: React.CSSProperties;
}

export const HUD: React.FC<HUDProps> = ({ style }) => {
  const { t } = useTranslation();
  const [worldState, setWorldState] = useState<{
    mapId: 'garden' | 'ground_floor';
    mapName: string;
    cameraMode: 'follow' | 'free';
    timeOfDayHours: number;
    dayNightCycleEnabled: boolean;
    audioEnabled: boolean;
  }>({
    mapId: 'garden',
    mapName: 'Jardim da Mansão',
    cameraMode: 'follow',
    timeOfDayHours: 14.5,
    dayNightCycleEnabled: true,
    audioEnabled: true,
  });
  const [nearbyPrompt, setNearbyPrompt] = useState<string | null>(null);

  const centralOpen = useMansionStore(s => s.centralOpen);
  const pauseOpen = useMansionStore(s => s.pauseOpen);
  const vnOpen = useMansionStore(s => s.vnOpen);
  const pendingApprovals = useMansionStore(s => s.pendingApprovals);
  const openCentral = useMansionStore(s => s.openCentral);
  const setPauseOpen = useMansionStore(s => s.setPauseOpen);

  useEffect(() => {
    const onState = (ev: Event) => {
      const detail = (ev as CustomEvent<typeof worldState | undefined>).detail;
      if (detail) setWorldState(detail);
    };
    const onPrompt = (ev: Event) => {
      const detail = (ev as CustomEvent<{ label: string | null } | undefined>).detail;
      setNearbyPrompt(detail?.label ?? null);
    };
    window.addEventListener('world:stateUpdate', onState);
    window.addEventListener('world:proximityUpdate', onPrompt);
    return () => {
      window.removeEventListener('world:stateUpdate', onState);
      window.removeEventListener('world:proximityUpdate', onPrompt);
    };
  }, []);

  if (centralOpen || pauseOpen) {
    return null;
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 100,
        ...style,
      }}
    >
      {/* Top-left minimal location pill */}
      <div
        style={{
          position: 'fixed',
          top: 16,
          left: 18,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '7px 14px',
          borderRadius: 999,
          background: 'var(--bg-glass)',
          border: '1px solid var(--border-subtle)',
          backdropFilter: 'blur(8px)',
          pointerEvents: 'auto',
          color: 'var(--text-primary)',
          fontSize: 12.5,
        }}
      >
        <span style={{ color: 'var(--accent-gold-bright)', fontWeight: 700 }}>
          {worldState.mapName}
        </span>
        <span style={{ color: 'var(--text-muted)' }}>•</span>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('world:toggleCameraMode'))}
          style={{
            background: 'none',
            border: 'none',
            color:
              worldState.cameraMode === 'follow'
                ? 'var(--text-secondary)'
                : 'var(--status-warning)',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          {worldState.cameraMode === 'follow' ? t.hud.cameraFollow : t.hud.cameraFree}
        </button>
      </div>

      {/* Top-right clean access pills + real alert badge only when approvals exist */}
      <div
        style={{
          position: 'fixed',
          top: 16,
          right: 18,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          pointerEvents: 'auto',
        }}
      >
        {pendingApprovals.length > 0 && (
          <button
            type="button"
            onClick={() => openCentral('overview')}
            className="mansion-btn mansion-btn--sm"
            style={{
              background: 'rgba(251, 191, 36, 0.2)',
              borderColor: 'rgba(251, 191, 36, 0.55)',
              color: '#fde68a',
            }}
          >
            {pendingApprovals.length} {t.hud.approvalsPending}
          </button>
        )}

        <button
          type="button"
          className="mansion-btn mansion-btn--sm"
          style={{ background: 'var(--bg-glass)', backdropFilter: 'blur(8px)' }}
          onClick={() => openCentral('overview')}
        >
          {t.hud.tabCentral}
        </button>

        <button
          type="button"
          className="mansion-btn mansion-btn--sm"
          style={{ background: 'var(--bg-glass)', backdropFilter: 'blur(8px)' }}
          onClick={() => setPauseOpen(true, 'menu')}
        >
          {t.hud.escPause}
        </button>
      </div>

      {/* Contextual interaction pill ONLY when near an interactable (and VN is closed) */}
      {nearbyPrompt && !vnOpen && (
        <div
          style={{
            position: 'fixed',
            bottom: 34,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '8px 18px',
            borderRadius: 999,
            background: 'rgba(14, 17, 27, 0.92)',
            border: '1px solid var(--border-gold)',
            boxShadow: 'var(--shadow-card)',
            color: 'var(--accent-gold-bright)',
            fontWeight: 700,
            fontSize: 13,
            letterSpacing: '0.01em',
          }}
        >
          {nearbyPrompt}
        </div>
      )}
    </div>
  );
};
