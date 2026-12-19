import React, { useEffect, useState } from 'react';
import type { WorkspaceLocationInfo } from '@shared/types';
import { Button, PanelCard } from '../ui';

interface WorkspaceFoldersCardProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

const rowStyle: React.CSSProperties = {
  display: 'flex',
  gap: 10,
  alignItems: 'center',
  flexWrap: 'wrap',
  fontSize: 12,
};

export const WorkspaceFoldersCard: React.FC<WorkspaceFoldersCardProps> = ({ onNotification }) => {
  const api = window.aiMansion;
  const [info, setInfo] = useState<WorkspaceLocationInfo | null>(null);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    api.workspace
      .info()
      .then(setInfo)
      .catch(() => undefined);
  }, [api]);

  const move = async () => {
    setMoving(true);
    try {
      const result = await api.workspace.move();
      if (result.moved) {
        onNotification(
          `${result.files ?? 0} arquivo(s) copiados e conferidos. Reiniciando. A pasta antiga continua em ${result.from}.`,
          'success'
        );
      }
    } catch (err) {
      onNotification(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setMoving(false);
    }
  };

  const row = (label: string, path: string, action: React.ReactNode) => (
    <div style={rowStyle}>
      <strong style={{ minWidth: 160 }}>{label}</strong>
      <span style={{ color: 'var(--text-secondary)', flex: 1, overflowWrap: 'anywhere' }}>
        {path}
      </span>
      {action}
    </div>
  );

  return (
    <PanelCard
      title="Pastas"
      subtitle="Onde os agentes guardam vídeos, documentos e os itens que todos compartilham."
    >
      {info && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {row(
            'Pasta de trabalho',
            info.workspaceRoot,
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void api.desktop.openWorkspaceFolder()}
              >
                Abrir
              </Button>
              <Button size="sm" loading={moving} onClick={() => void move()}>
                Mudar de lugar
              </Button>
            </>
          )}
          {row(
            `Biblioteca (${info.libraryItems})`,
            info.libraryDir,
            <Button size="sm" variant="ghost" onClick={() => void api.workspace.openLibrary()}>
              Abrir
            </Button>
          )}
          {row('Canais de vídeo', info.channelWorkspacesRoot, null)}
        </div>
      )}
    </PanelCard>
  );
};
