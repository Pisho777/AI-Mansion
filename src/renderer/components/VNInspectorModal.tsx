/**
 * VN Attachment & Deliverable Inspector Modal — AI MANSION (Bloco F)
 * Displays files safely via Main Process IPC (PathValidator + PermissionManager),
 * showing explicit status badges and never executing inspected files.
 */

import React from 'react';
import type { ConversationAttachmentStatus, VNAttachmentPreview } from '@shared/types';

export const ATTACHMENT_STATUS_META: Record<
  ConversationAttachmentStatus,
  { label: string; color: string; bg: string }
> = {
  received: { label: 'Arquivo recebido', color: 'var(--color-status-info)', bg: 'rgba(96, 165, 250, 0.16)' },
  produced: { label: 'Arquivo produzido', color: 'var(--color-accent-hover)', bg: 'rgba(167, 139, 255, 0.16)' },
  verified: { label: 'Arquivo verificado', color: 'var(--color-status-success)', bg: 'rgba(74, 222, 128, 0.16)' },
  waiting_approval: {
    label: 'Aguardando aprovação',
    color: 'var(--color-status-warning)',
    bg: 'rgba(251, 191, 36, 0.16)',
  },
  invalid: { label: 'Arquivo inválido', color: 'var(--color-status-error)', bg: 'rgba(248, 113, 113, 0.16)' },
  unavailable: { label: 'Arquivo indisponível', color: 'var(--color-text-secondary)', bg: 'rgba(156, 163, 175, 0.16)' },
};

interface VNInspectorModalProps {
  preview: VNAttachmentPreview | null;
  loading: boolean;
  onClose: () => void;
}

export const VNInspectorModal: React.FC<VNInspectorModalProps> = ({
  preview,
  loading,
  onClose,
}) => {
  if (!loading && !preview) return null;

  const meta = preview ? ATTACHMENT_STATUS_META[preview.status] : ATTACHMENT_STATUS_META.received;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        background: 'rgba(8, 8, 18, 0.78)',
        
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 720,
          maxHeight: '82vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--color-surface-secondary)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          borderRadius: 16,
          overflow: 'hidden',
          boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
          color: 'var(--color-text-primary)',
          fontFamily: "'Inter', sans-serif",
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid rgba(255,255,255,0.1)',
            background: 'rgba(255,255,255,0.03)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: '3px 8px',
                borderRadius: 6,
                color: meta.color,
                background: meta.bg,
                whiteSpace: 'nowrap',
              }}
            >
              {loading ? 'Validando...' : meta.label}
            </span>
            <strong
              style={{
                fontSize: 13,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {preview?.name ?? 'Inspecionando arquivo'}
            </strong>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'rgba(255,255,255,0.08)',
              border: 'none',
              borderRadius: 6,
              color: 'var(--color-text-primary)',
              padding: '4px 10px',
              cursor: 'pointer',
              fontSize: 12,
            }}
          >
            Fechar
          </button>
        </div>

        <div
          style={{
            padding: 16,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {loading && (
            <div style={{ color: 'var(--color-text-secondary)', fontSize: 13 }}>
              Verificando caminho via PathValidator e PermissionManager...
            </div>
          )}

          {!loading && preview && (
            <>
              <div
                style={{
                  fontSize: 11,
                  color: 'var(--color-text-secondary)',
                  background: 'rgba(0,0,0,0.28)',
                  padding: '8px 10px',
                  borderRadius: 8,
                  wordBreak: 'break-all',
                  display: 'grid',
                  gap: 4,
                }}
              >
                <div>
                  <strong>Caminho:</strong> {preview.resolvedPath ?? preview.path}
                </div>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                  <span>
                    <strong>MIME:</strong> {preview.mimeType}
                  </span>
                  {preview.sizeBytes !== undefined && (
                    <span>
                      <strong>Tamanho:</strong> {preview.sizeBytes} bytes
                    </span>
                  )}
                  {preview.sha256 && (
                    <span>
                      <strong>SHA-256:</strong> {preview.sha256.slice(0, 16)}…
                    </span>
                  )}
                </div>
              </div>

              {preview.error && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: 'rgba(248, 113, 113, 0.14)',
                    border: '1px solid rgba(248, 113, 113, 0.35)',
                    color: 'var(--color-status-error)',
                    fontSize: 12.5,
                  }}
                >
                  {preview.error}
                </div>
              )}

              {preview.safe && preview.dataUrl && (
                <div
                  style={{
                    textAlign: 'center',
                    background: 'var(--color-surface-primary)',
                    padding: 12,
                    borderRadius: 10,
                  }}
                >
                  <img
                    src={preview.dataUrl}
                    alt={preview.name}
                    style={{ maxWidth: '100%', maxHeight: 400, borderRadius: 6 }}
                  />
                </div>
              )}

              {preview.safe && preview.previewText !== undefined && (
                <pre
                  style={{
                    margin: 0,
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--color-surface-primary)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    color: 'var(--color-text-primary)',
                    fontSize: 12,
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    fontFamily: "'JetBrains Mono', monospace",
                  }}
                >
                  {preview.previewText}
                </pre>
              )}

              <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                Inspeção somente leitura — nenhum arquivo anexo é executado automaticamente.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
