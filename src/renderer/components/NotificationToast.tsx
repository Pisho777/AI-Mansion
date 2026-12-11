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
  info: { bg: 'rgba(96, 165, 250, 0.15)', border: '#60A5FA', icon: 'ℹ️' },
  success: { bg: 'rgba(74, 222, 128, 0.15)', border: '#4ADE80', icon: '✅' },
  warning: { bg: 'rgba(251, 191, 36, 0.15)', border: '#FBBF24', icon: '⚠️' },
  error: { bg: 'rgba(248, 113, 113, 0.15)', border: '#F87171', icon: '❌' },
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
      <div style={{ flex: 1, color: '#F0F0F5', lineHeight: 1.5 }}>{message}</div>
      <button
        onClick={() => {
          setVisible(false);
          setTimeout(onClose, 100);
        }}
        style={{
          background: 'none',
          border: 'none',
          color: '#6E6E8C',
          fontSize: '1.25rem',
          cursor: 'pointer',
          padding: '4px',
          borderRadius: '4px',
          transition: 'color 0.2s',
          flexShrink: 0,
        }}
        onMouseOver={e => (e.currentTarget.style.color = '#F0F0F5')}
        onMouseOut={e => (e.currentTarget.style.color = '#6E6E8C')}
      >
        ✕
      </button>
    </div>
  );
};
