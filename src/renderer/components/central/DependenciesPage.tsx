import React, { useCallback, useEffect, useState } from 'react';
import type { DependencyCategory, DependencyStatus, WorkspaceLocationInfo } from '@shared/types';
import { Badge, Button, PanelCard } from '../ui';

interface DependenciesPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

const GROUPS: Array<{ id: DependencyCategory; title: string; subtitle: string }> = [
  { id: 'base', title: 'Base', subtitle: 'Instale primeiro: as outras ferramentas usam estas.' },
  { id: 'imagem', title: 'Imagem', subtitle: 'Geração de imagens neste computador.' },
  { id: 'video', title: 'Vídeo e animação', subtitle: 'Movimento, mapas, 3D e profundidade.' },
  { id: 'audio', title: 'Áudio', subtitle: 'Narração.' },
];

export const IconDependencies: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.65}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3v11M8 10l4 4 4-4M4 17v3h16v-3" />
  </svg>
);

export const DependenciesPage: React.FC<DependenciesPageProps> = ({ onNotification }) => {
  const api = window.aiMansion;
  const [tools, setTools] = useState<DependencyStatus[] | null>(null);
  const [info, setInfo] = useState<WorkspaceLocationInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [list, folders] = await Promise.all([api.dependencies.list(), api.workspace.info()]);
    setTools(list);
    setInfo(folders);
  }, [api]);

  const run = useCallback(
    async (key: string, action: () => Promise<void>) => {
      setBusy(key);
      try {
        await action();
        await refresh();
      } catch (err) {
        onNotification(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setBusy(null);
      }
    },
    [onNotification, refresh]
  );

  useEffect(() => {
    void run('refresh', () => Promise.resolve());
  }, [run]);

  const nameOf = (id: string) => tools?.find(t => t.id === id)?.name ?? id;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <PanelCard
        title="Ferramentas de produção"
        subtitle="Programas gratuitos que o AI MANSION não traz dentro dele. Cada um é baixado do fornecedor oficial, com a licença dele, só quando você clica em Instalar."
        right={
          <Button
            size="sm"
            variant="ghost"
            loading={busy === 'refresh'}
            onClick={() => void run('refresh', () => Promise.resolve())}
          >
            Procurar de novo
          </Button>
        }
      >
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12 }}>
          <strong>Instalar em</strong>
          <span style={{ color: 'var(--text-secondary)', flex: 1, overflowWrap: 'anywhere' }}>
            {info?.programsDir ? info.programsDir : 'Local padrão de cada instalador'}
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void run('programs', async () => {
                await api.workspace.chooseProgramsDir();
              })
            }
          >
            Escolher pasta
          </Button>
        </div>
      </PanelCard>

      {tools &&
        GROUPS.map(group => (
          <PanelCard key={group.id} title={group.title} subtitle={group.subtitle}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {tools
                .filter(t => t.category === group.id)
                .map(tool => (
                  <div
                    key={tool.id}
                    style={{ display: 'flex', gap: 12, alignItems: 'flex-start', fontSize: 12 }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <strong style={{ fontSize: 13 }}>{tool.name}</strong>
                        <Badge tone={tool.installed ? 'success' : 'neutral'}>
                          {tool.installed ? 'Instalado' : 'Não instalado'}
                        </Badge>
                      </div>
                      <div style={{ marginTop: 3 }}>{tool.purpose}</div>
                      <div style={{ color: 'var(--text-secondary)', marginTop: 3 }}>
                        {tool.needs}. Licença: {tool.license}.
                        {!tool.installed && tool.requires.length > 0
                          ? ` Precisa antes: ${tool.requires.map(nameOf).join(', ')}.`
                          : ''}
                      </div>
                      {tool.path && (
                        <div style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>
                          {tool.path}
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {!tool.installed && tool.install !== 'page' && (
                        <Button
                          size="sm"
                          variant="primary"
                          loading={busy === tool.id}
                          disabled={busy !== null}
                          onClick={() =>
                            void run(tool.id, async () => {
                              const done = await api.dependencies.install(tool.id);
                              if (done.installed) {
                                onNotification(`${tool.name} pronto para usar.`, 'success');
                              }
                            })
                          }
                        >
                          Instalar
                        </Button>
                      )}
                      {!tool.installed && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy !== null}
                          onClick={() =>
                            void run(`locate:${tool.id}`, async () => {
                              await api.dependencies.locate(tool.id);
                            })
                          }
                        >
                          Já tenho, localizar
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void api.dependencies.openPage(tool.id)}
                      >
                        Página oficial
                      </Button>
                    </div>
                  </div>
                ))}
            </div>
          </PanelCard>
        ))}
    </div>
  );
};
