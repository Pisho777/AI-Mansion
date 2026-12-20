import React, { useEffect, useState } from 'react';
import type { WorkstationSettingsView } from '@shared/types';
import { Badge, Button, Modal, PanelCard, SwitchField } from '../ui';

/**
 * Monitores (WS-WALL-03): wallpapers of the workstation screens and capture settings.
 * Wallpaper Engine sync is on by default (Pisho, 2026-12-20). Turning it back on after the user
 * switched it off asks again in a dialog that says exactly what is read. Turning it off forgets
 * the imported previews.
 */

interface MonitorsCardProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

const fmtDate = (ts: number | null) => (ts ? new Date(ts).toLocaleString('pt-BR') : 'nunca');

const rowStyle: React.CSSProperties = {
  display: 'flex',
  gap: 10,
  alignItems: 'center',
  flexWrap: 'wrap',
  fontSize: 12,
};

export const MonitorsCard: React.FC<MonitorsCardProps> = ({ onNotification }) => {
  const api = window.aiMansion.workstations;
  const [view, setView] = useState<WorkstationSettingsView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);

  useEffect(() => {
    api
      .settings()
      .then(setView)
      .catch(() => undefined);
  }, [api]);

  const run = async (key: string, fn: () => Promise<WorkstationSettingsView>, done?: string) => {
    setBusy(key);
    try {
      setView(await fn());
      if (done) onNotification(done, 'success');
    } catch (err) {
      onNotification(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (!view) {
    return (
      <PanelCard title="Monitores" subtitle="Carregando…">
        <span />
      </PanelCard>
    );
  }

  const we = view.wallpaperEngine;
  const prefs = view.preferences;

  return (
    <PanelCard
      title="Monitores"
      subtitle="Papéis de parede das estações de trabalho e a captura da tela dos agentes."
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={rowStyle}>
          <SwitchField
            label="Sincronizar com Wallpaper Engine"
            checked={prefs.wallpaperEngineSync}
            disabled={busy !== null}
            onChange={checked => {
              if (checked) setConsentOpen(true);
              else
                void run(
                  'sync-off',
                  () => api.updatePreferences({ wallpaperEngineSync: false }),
                  'Sincronização desligada. As prévias importadas foram apagadas.'
                );
            }}
          />
          {prefs.wallpaperEngineSync ? (
            <Badge tone={we.installed ? 'success' : 'warning'}>
              {we.installed ? 'Wallpaper Engine encontrado' : 'Wallpaper Engine não encontrado'}
            </Badge>
          ) : (
            <Badge>Desligado</Badge>
          )}
        </div>

        {prefs.wallpaperEngineSync && (
          <div style={{ ...rowStyle, color: 'var(--text-secondary)' }}>
            <span>
              {we.usable} imagem(ns) em uso de {we.found} projeto(s) encontrados
              {we.skipped > 0 ? ` · ${we.skipped} ignorado(s)` : ''} · última sincronização{' '}
              {fmtDate(we.lastSyncAt)}
            </span>
            {we.lastError && <Badge tone="warning">{we.lastError}</Badge>}
            <Button
              size="sm"
              loading={busy === 'sync'}
              disabled={busy !== null}
              onClick={() =>
                void run('sync', () => api.syncWallpaperEngine(), 'Biblioteca atualizada.')
              }
            >
              Atualizar biblioteca
            </Button>
          </div>
        )}

        <div style={rowStyle}>
          <SwitchField
            label="Usar papéis de parede personalizados (pasta local e Wallpaper Engine)"
            checked={prefs.customWallpapers}
            disabled={busy !== null}
            onChange={checked =>
              void run('custom', () => api.updatePreferences({ customWallpapers: checked }))
            }
          />
        </div>

        <div style={{ ...rowStyle, color: 'var(--text-secondary)' }}>
          <span>
            {view.wallpapers.total} papel(is) de parede disponíveis: {view.wallpapers.builtin}{' '}
            padrão, {view.wallpapers.local} da pasta local, {view.wallpapers.wallpaperEngine} do
            Wallpaper Engine · {Object.keys(view.assignments).length} estação(ões)
          </span>
        </div>

        <div style={rowStyle}>
          <Button
            size="sm"
            loading={busy === 'redraw'}
            disabled={busy !== null}
            onClick={() =>
              void run('redraw', () => api.redistribute(), 'Papéis de parede sorteados de novo.')
            }
          >
            Sortear novamente
          </Button>
          <Button
            size="sm"
            variant="ghost"
            loading={busy === 'defaults'}
            disabled={busy !== null}
            onClick={() =>
              void run('defaults', () => api.restoreDefaults(), 'Papéis de parede padrão de volta.')
            }
          >
            Restaurar padrões
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void api.openLocalFolder()}>
            Abrir pasta local
          </Button>
          <Button
            size="sm"
            variant="ghost"
            loading={busy === 'local'}
            disabled={busy !== null}
            onClick={() => void run('local', () => api.refreshLocal(), 'Pasta local relida.')}
          >
            Reler pasta local
          </Button>
        </div>

        <div style={{ ...rowStyle, color: 'var(--text-secondary)' }}>
          <span>
            Captura ao vivo: até {prefs.liveCaptureFps} quadros por segundo, largura máxima{' '}
            {prefs.liveCaptureMaxWidth}px, só a janela do próprio agente e só enquanto você observa
            uma estação. As imagens ficam na memória por {prefs.frameTtlMinutes} min e nunca saem do
            computador.
          </span>
          <Button
            size="sm"
            variant="danger"
            loading={busy === 'stop'}
            disabled={busy !== null}
            onClick={() =>
              void run(
                'stop',
                () => api.stopCapture(),
                'Captura parada e imagens apagadas da memória.'
              )
            }
          >
            Parar captura agora
          </Button>
        </div>
      </div>

      <Modal
        open={consentOpen}
        title="Sincronizar com Wallpaper Engine?"
        onClose={() => setConsentOpen(false)}
        width={560}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
          <p style={{ margin: 0 }}>
            A AI MANSION vai ler a sua biblioteca do Wallpaper Engine neste computador para usar as
            imagens de prévia nos monitores das estações.
          </p>
          <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-secondary)' }}>
            <li>Lê só o arquivo project.json e a imagem de prévia de cada projeto.</li>
            <li>Nunca executa wallpapers, scripts ou páginas, e não altera o Wallpaper Engine.</li>
            <li>Projetos com classificação adulta são ignorados.</li>
            <li>As prévias ficam numa cópia local e nada é enviado para fora do computador.</li>
            <li>Desligar apaga as cópias e a biblioteca não é mais lida.</li>
          </ul>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setConsentOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setConsentOpen(false);
                void run(
                  'sync',
                  () => api.updatePreferences({ wallpaperEngineSync: true }),
                  'Sincronização ligada.'
                );
              }}
            >
              Ligar sincronização
            </Button>
          </div>
        </div>
      </Modal>
    </PanelCard>
  );
};
