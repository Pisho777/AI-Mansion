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
            backgroundColor: 'rgba(26, 26, 46, 0.96)',
            border: '1px solid #FFB300',
            borderRadius: '10px',
            padding: '14px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            color: '#F0F0F5',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
            <span style={{ fontWeight: 700, fontSize: '0.875rem', color: '#FFB300' }}>
              Aprovação Necessária ({req.agentName})
            </span>
            <span style={{ fontSize: '0.75rem', color: '#A0A0B8' }}>{req.type}</span>
          </div>
          <div style={{ fontSize: '0.8125rem', marginBottom: '6px' }}>{req.preview}</div>
          <div
            style={{
              fontSize: '0.75rem',
              color: '#A0A0B8',
              backgroundColor: '#0F0F23',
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
                backgroundColor: '#00C853',
                color: '#0F0F23',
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
                border: '1px solid #7C5CFF',
                backgroundColor: 'transparent',
                color: '#7C5CFF',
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
                backgroundColor: '#FF5252',
                color: '#FFFFFF',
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
