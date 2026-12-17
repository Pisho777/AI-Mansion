/**
 * Approval Panel — AI MANSION
 * Persistent human-in-the-loop approval overlay for agent operations.
 */

import React from 'react';
import { useMansionStore } from '../store/useMansionStore';

export const ApprovalPanel: React.FC = () => {
  const pendingApprovals = useMansionStore(s => s.pendingApprovals);
  const resolveApproval = useMansionStore(s => s.resolveApproval);

  if (pendingApprovals.length === 0) {
    return null;
  }

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 24,
        left: 24,
        zIndex: 1100,
        width: '380px',
        maxHeight: '60vh',
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        pointerEvents: 'auto',
      }}
    >
      {pendingApprovals.map(req => (
        <div
          key={req.id}
          style={{
            backgroundColor: 'var(--surface-overlay-background)',
            border: '1px solid var(--color-status-warning)',
            borderRadius: '10px',
            padding: '14px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            color: 'var(--color-text-primary)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
            <span style={{ fontWeight: 700, fontSize: '0.875rem', color: 'var(--color-status-warning)' }}>
              Aprovação Necessária ({req.agentName})
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>{req.type}</span>
          </div>
          <div style={{ fontSize: '0.8125rem', marginBottom: '6px' }}>{req.preview}</div>
          <div
            style={{
              fontSize: '0.75rem',
              color: 'var(--color-text-secondary)',
              backgroundColor: 'var(--color-surface-primary)',
              padding: '6px 8px',
              borderRadius: '6px',
              marginBottom: '10px',
              wordBreak: 'break-all',
            }}
          >
            {req.resource}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={() => void resolveApproval(req.id, 'approve')}
              style={{
                flex: 1,
                padding: '6px 10px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: 'var(--color-status-success)',
                color: 'var(--color-surface-primary)',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Aprovar
            </button>
            <button
              type="button"
              onClick={() => void resolveApproval(req.id, 'approve_always')}
              style={{
                flex: 1,
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1px solid var(--color-accent-primary)',
                backgroundColor: 'transparent',
                color: 'var(--color-accent-primary)',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Sempre
            </button>
            <button
              type="button"
              onClick={() => void resolveApproval(req.id, 'reject')}
              style={{
                flex: 1,
                padding: '6px 10px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: 'var(--color-status-error)',
                color: 'var(--color-text-primary)',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Rejeitar
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
