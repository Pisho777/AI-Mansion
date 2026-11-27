/**
 * HUD Component — AI MANSION
 * Heads-up display for agent status, tasks, and system info
 */

import React, { useState, useEffect } from 'react';

interface HUDProps {
  game: Phaser.Game;
  onNotification: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;
  style?: React.CSSProperties;
}

export const HUD: React.FC<HUDProps> = ({ game, onNotification: _onNotification, style }) => {
  const [activeTask] = useState<{ title: string; progress: number } | null>(null);
  const [fps, setFps] = useState(60);

  useEffect(() => {
    // FPS counter
    const interval = setInterval(() => {
      setFps(game.loop.actualFps || 60);
    }, 1000);

    return () => clearInterval(interval);
  }, [game]);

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
        }}
      >
        {/* Left: Title & Version */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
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
              v0.1.0-dev
            </span>
          </div>
        </div>

        {/* Center: Agent Status */}
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
          {Object.entries({
            hermes: { name: 'Hermes', role: 'Maid-Chefe' },
            codex: { name: 'Codex', role: 'Engenheira' },
            ollama: { name: 'Nemotron', role: 'Pesquisadora' },
          }).map(([id, info]) => (
            <AgentStatusBadge key={id} id={id} name={info.name} role={info.role} />
          ))}
        </div>

        {/* Right: FPS & Active Task */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          {activeTask && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '8px 16px',
                backgroundColor: 'rgba(26, 26, 46, 0.9)',
                borderRadius: '8px',
                border: '1px solid #2D2D5E',
              }}
            >
              <span style={{ fontSize: '0.75rem', color: '#A0A0B8' }}>Tarefa:</span>
              <span style={{ fontSize: '0.875rem', fontWeight: 500, color: '#F0F0F5' }}>
                {activeTask.title}
              </span>
              <div
                style={{
                  width: '120px',
                  height: '6px',
                  backgroundColor: '#0F0F23',
                  borderRadius: '3px',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${activeTask.progress}%`,
                    height: '100%',
                    backgroundColor: '#7C5CFF',
                    transition: 'width 0.3s ease',
                  }}
                />
              </div>
            </div>
          )}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 12px',
              backgroundColor: 'rgba(26, 26, 46, 0.9)',
              borderRadius: '8px',
              border: '1px solid #2D2D5E',
              fontSize: '0.875rem',
              fontFamily: 'monospace',
              fontWeight: 600,
              color: fps >= 55 ? '#4ADE80' : fps >= 30 ? '#FBBF24' : '#F87171',
            }}
          >
            {fps} FPS
          </div>
        </div>
      </div>
    </div>
  );
};

interface AgentStatusBadgeProps {
  id: string;
  name: string;
  role: string;
}

const AgentStatusBadge: React.FC<AgentStatusBadgeProps> = ({ id: _id, name, role }) => {
  const statusColors = {
    idle: '#4ADE80',
    thinking: '#60A5FA',
    working: '#FBBF24',
    working_at_computer: '#FBBF24',
    researching: '#60A5FA',
    sleeping: '#A0A0B8',
    offline: '#6E6E8C',
    error: '#F87171',
  };

  // Mock status - in real implementation, this would come from agent events
  const status = 'idle';

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '8px 12px',
        backgroundColor: 'rgba(26, 26, 46, 0.9)',
        borderRadius: '8px',
        border: '1px solid #2D2D5E',
        transition: 'all 0.2s',
      }}
    >
      <span
        style={{
          width: '8px',
          height: '8px',
          borderRadius: '50%',
          backgroundColor: statusColors[status as keyof typeof statusColors] || '#6E6E8C',
          boxShadow: `0 0 8px ${statusColors[status as keyof typeof statusColors] || '#6E6E8C'}`,
        }}
      />
      <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}>
        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#F0F0F5' }}>{name}</span>
        <span style={{ fontSize: '0.625rem', color: '#6E6E8C', textTransform: 'capitalize' }}>
          {role}
        </span>
      </div>
      <span
        style={{
          fontSize: '0.625rem',
          color: statusColors[status as keyof typeof statusColors] || '#6E6E8C',
          fontWeight: 500,
          textTransform: 'capitalize',
        }}
      >
        {status.replace('_', ' ')}
      </span>
    </div>
  );
};
