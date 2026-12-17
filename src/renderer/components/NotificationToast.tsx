/**
 * Notification Toast Component — AI MANSION
 * Non-blocking toast notifications
 */

import React, { useEffect, useState } from 'react';
import '../styles/notification-toast.css';

interface NotificationToastProps {
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  onClose: () => void;
}

const typeStyles: Record<string, { bg: string; border: string; icon: string }> = {
  info: { bg: 'var(--color-status-info-bg)', border: 'var(--color-status-info)', icon: 'ℹ️' },
  success: { bg: 'var(--color-status-success-bg)', border: 'var(--color-status-success)', icon: '✅' },
  warning: { bg: 'var(--color-status-warning-bg)', border: 'var(--color-status-warning)', icon: '⚠️' },
  error: { bg: 'var(--color-status-error-bg)', border: 'var(--color-status-error)', icon: '❌' },
};

export const NotificationToast: React.FC<NotificationToastProps> = ({ message, type, onClose }) => {
  const [visible, setVisible] = useState(true);
  const styles = typeStyles[type] ?? typeStyles.info!;

  useEffect(() => {
    const timer = setTimeout(() => {
      setVisible(false);
      setTimeout(onClose, 300);
    }, 5000);

    return () => clearTimeout(timer);
  }, [onClose]);

  if (!visible) return null;

  return (
    <div
      style={{
        position: 'relative',
        marginBottom: '8px',
        padding: '12px 16px',
        backgroundColor: styles.bg,
        border: `1px solid ${styles.border}`,
        borderRadius: '8px',
        boxShadow: '0 4px 20px rgba(0, 0, 0, 0.3)',
        animation: 'slideIn 0.3s ease-out',
        display: 'flex',
        alignItems: 'flex-start',
        gap: '12px',
      }}
    >
      <span style={{ fontSize: '1.25rem', flexShrink: 0 }}>{styles.icon}</span>
      <div style={{ flex: 1, color: 'var(--color-text-primary)', lineHeight: 1.5 }}>{message}</div>
      <button
        onClick={() => {
          setVisible(false);
          setTimeout(onClose, 100);
        }}
        style={{
          background: 'none',
          border: 'none',
          color: 'var(--color-text-muted)',
          fontSize: '1.25rem',
          cursor: 'pointer',
          padding: '4px',
          borderRadius: '4px',
          transition: 'color 0.2s',
          flexShrink: 0,
        }}
        onMouseOver={e => (e.currentTarget.style.color = 'var(--color-text-primary)')}
        onMouseOut={e => (e.currentTarget.style.color = 'var(--color-text-muted)')}
      >
        ✕
      </button>
    </div>
  );
};
