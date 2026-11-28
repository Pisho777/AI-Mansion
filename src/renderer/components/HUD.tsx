/**
 * HUD Component — AI MANSION
 * Heads-up display for live agent status, navigation panels, approvals, and FPS.
 */

import React, { useState, useEffect } from 'react';
import type { AgentStatus } from '@shared/types';
import { useMansionStore, type ActiveDrawerPanel } from '../store/useMansionStore';

interface HUDProps {
  game: Phaser.Game;
  onNotification: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;
  style?: React.CSSProperties;
}

export const HUD: React.FC<HUDProps> = ({ game, onNotification: _onNotification, style }) => {
  const [fps, setFps] = useState(60);
  const agents = useMansionStore(s => s.agents);
  const agentStatuses = useMansionStore(s => s.agentStatuses);
  const activePanel = useMansionStore(s => s.activePanel);
  const setActivePanel = useMansionStore(s => s.setActivePanel);
  const pendingApprovals = useMansionStore(s => s.pendingApprovals);
  const openVN = useMansionStore(s => s.openVN);
  const reconnectAgent = useMansionStore(s => s.reconnectAgent);

  useEffect(() => {
    const interval = setInterval(() => {
      setFps(game.loop.actualFps || 60);
    }, 1000);
    return () => clearInterval(interval);
  }, [game]);

  const navItems: Array<{ id: ActiveDrawerPanel; label: string }> = [
    { id: 'agents', label: 'Agentes' },
    { id: 'tasks', label: 'Tarefas' },
    { id: 'logs', label: 'Logs' },
    { id: 'settings', label: 'Configurações' },
  ];

  const displayedBadges =
    agents.length > 0
      ? agents.map(a => ({ id: a.id, name: a.name, status: agentStatuses[a.id] ?? a.status }))
      : [
          {
            id: 'hermes',
            name: 'Hermes',
            status: (agentStatuses.hermes ?? 'offline') as AgentStatus,
          },
          {
            id: 'mock',
            name: 'Aria (Mock)',
            status: (agentStatuses.mock ?? 'idle') as AgentStatus,
          },
        ];

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        padding: '12px 24px',
        zIndex: 100,
        pointerEvents: 'auto',
        ...style,
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          maxWidth: '1400px',
          margin: '0 auto',
          gap: '12px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 16px',
            backgroundColor: 'rgba(26, 26, 46, 0.9)',
            borderRadius: '8px',
            border: '1px solid #2D2D5E',
          }}
        >
          <span style={{ fontSize: '1.125rem', fontWeight: 700, color: '#7C5CFF' }}>
            AI MANSION
          </span>
          <span
            style={{
              fontSize: '0.75rem',
              color: '#6E6E8C',
              backgroundColor: '#0F0F23',
              padding: '2px 8px',
              borderRadius: '4px',
            }}
          >
            v0.1.0
          </span>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
          {displayedBadges.map(badge => (
            <AgentStatusBadge
              key={badge.id}
              id={badge.id}
              name={badge.name}
              status={badge.status}
              onClick={() => void openVN(badge.id)}
              onReconnect={
                badge.status === 'disconnected' || badge.status === 'error'
                  ? () => {
                      void reconnectAgent(badge.id).then(res => {
                        _onNotification(
                          res.success && res.healthy
                            ? `${badge.name} reconectado`
                            : `${badge.name}: ${res.error ?? 'falha ao reconectar'}`,
                          res.success && res.healthy ? 'success' : 'warning'
                        );
                      });
                    }
                  : undefined
              }
            />
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {navItems.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActivePanel(item.id)}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                border: `1px solid ${activePanel === item.id ? '#7C5CFF' : '#2D2D5E'}`,
                backgroundColor:
                  activePanel === item.id ? 'rgba(124, 92, 255, 0.25)' : 'rgba(26, 26, 46, 0.9)',
                color: '#F0F0F5',
                fontSize: '0.8125rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {item.label}
            </button>
          ))}

          {pendingApprovals.length > 0 && (
            <span
              style={{
                padding: '6px 10px',
                borderRadius: '8px',
                backgroundColor: '#FFB300',
                color: '#0F0F23',
                fontWeight: 700,
                fontSize: '0.75rem',
              }}
            >
              {pendingApprovals.length} Aprovação(ões)
            </span>
          )}

          <div
            style={{
              padding: '6px 12px',
              backgroundColor: 'rgba(26, 26, 46, 0.9)',
              borderRadius: '8px',
              border: '1px solid #2D2D5E',
              fontSize: '0.75rem',
              color: fps >= 50 ? '#00C853' : fps >= 30 ? '#FFB300' : '#FF5252',
              fontWeight: 600,
            }}
          >
            {Math.round(fps)} FPS
          </div>
        </div>
      </div>
    </div>
  );
};

const STATUS_COLORS: Record<string, string> = {
  idle: '#00C853',
  thinking: '#7C5CFF',
  working: '#2196F3',
  researching: '#00BCD4',
  waiting_approval: '#FFB300',
  waiting_response: '#FFB300',
  error: '#FF5252',
  offline: '#6E6E8C',
  disconnected: '#FF5252',
  initializing: '#FF9800',
  finalizing: '#00C853',
};

const AgentStatusBadge: React.FC<{
  id: string;
  name: string;
  status: AgentStatus;
  onClick: () => void;
  onReconnect?: () => void;
}> = ({ id: _id, name, status, onClick, onReconnect }) => {
  const color = STATUS_COLORS[status] ?? '#6E6E8C';
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: '6px 12px',
        backgroundColor: 'rgba(26, 26, 46, 0.9)',
        borderRadius: '8px',
        border: `1px solid ${status === 'disconnected' || status === 'error' ? '#FF5252' : '#2D2D5E'}`,
      }}
    >
      <button
        type="button"
        onClick={onClick}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          background: 'transparent',
          border: 'none',
          padding: 0,
          color: '#F0F0F5',
          cursor: 'pointer',
        }}
      >
        <div
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            backgroundColor: color,
            boxShadow: `0 0 8px ${color}`,
          }}
        />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
          <span style={{ fontSize: '0.8125rem', fontWeight: 600 }}>{name}</span>
          <span style={{ fontSize: '0.6875rem', color: '#A0A0B8' }}>
            {status === 'disconnected' ? 'desconectado' : status}
          </span>
        </div>
      </button>
      {onReconnect && (
        <button
          type="button"
          onClick={onReconnect}
          title="Reconectar agente"
          style={{
            padding: '2px 6px',
            borderRadius: '4px',
            border: '1px solid #FF5252',
            backgroundColor: 'rgba(255, 82, 82, 0.15)',
            color: '#FF8A80',
            fontSize: '0.6875rem',
            cursor: 'pointer',
          }}
        >
          ↻
        </button>
      )}
    </div>
  );
};
