import React, { useCallback, useEffect, useState } from 'react';
import type {
  BackupSummary,
  DiagnosticsReport,
  ExternalAppAvailability,
  UpdateStatus,
  WorldSimulationPreferences,
  WorldTimeMode,
  WorldTimePreferences,
  WorldTimeSpeed,
} from '@shared/types';
import {
  DEFAULT_WORLD_SIMULATION,
  normalizeWorldSimulation,
  validateMaxVisibleNpcs,
} from '../org/office-space-model';
import { WorkspaceFoldersCard } from './WorkspaceFoldersCard';
import { MonitorsCard } from './MonitorsCard';
import { Badge, Button, EmptyState, FormField, Modal, PanelCard, SwitchField } from '../ui';

interface SystemPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

const fmtBytes = (n: number) =>
  n > 1e9
    ? `${(n / 1e9).toFixed(2)} GB`
    : n > 1e6
      ? `${(n / 1e6).toFixed(1)} MB`
      : `${Math.round(n / 1e3)} KB`;
const fmtDate = (ts: number | null | undefined) =>
  ts ? new Date(ts).toLocaleString('pt-BR') : '—';

const KIND_LABEL: Record<BackupSummary['kind'], string> = {
  manual: 'Manual',
  automatic: 'Automático',
  'pre-migration': 'Antes de migração',
  'pre-update': 'Antes de atualização',
  'pre-restore': 'Antes de restauração',
  imported: 'Importado',
};

const PHASE_LABEL: Record<UpdateStatus['phase'], string> = {
  disabled: 'Desativado',
  idle: 'Aguardando verificação',
  checking: 'Verificando…',
  available: 'Atualização disponível',
  not_available: 'Você está na versão mais recente',
  downloading: 'Baixando…',
  downloaded: 'Pronta para instalar',
  installing: 'Instalando…',
  error: 'Erro',
};

function levelTone(level: string): 'success' | 'warning' | 'danger' | 'info' {
  if (level === 'ok') return 'success';
  if (level === 'warning') return 'warning';
  if (level === 'error') return 'danger';
  return 'info';
}

/** Name of this release, chosen by Pisho: every asset in it is ours. */
const VERSION_NICKNAME = 'tudo nosso nada deles';

export const SystemPage: React.FC<SystemPageProps> = ({ onNotification }) => {
  const api = window.aiMansion;
  const [update, setUpdate] = useState<UpdateStatus | null>(null);
  const [backups, setBackups] = useState<BackupSummary[]>([]);
  const [diag, setDiag] = useState<DiagnosticsReport | null>(null);
  const [apps, setApps] = useState<ExternalAppAvailability[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [withCredentials, setWithCredentials] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupSummary | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [restoreCredentials, setRestoreCredentials] = useState(false);
  const [pendingRestore, setPendingRestore] = useState(false);
  const [worldTime, setWorldTime] = useState<WorldTimePreferences>({
    mode: 'game',
    speed: 'normal',
  });
  const [worldSimulation, setWorldSimulation] =
    useState<WorldSimulationPreferences>(DEFAULT_WORLD_SIMULATION);
  const [maxNpcsDraft, setMaxNpcsDraft] = useState(String(DEFAULT_WORLD_SIMULATION.maxVisibleNpcs));
  const [maxNpcsError, setMaxNpcsError] = useState<string | undefined>(undefined);

  const refresh = useCallback(async () => {
    const [u, b, p, prefs] = await Promise.all([
      api.updates.status(),
      api.backups.list(),
      api.backups.pendingRestore(),
      api.prefs.get(),
    ]);
    setUpdate(u);
    setBackups(b);
    setPendingRestore(p);
    if (prefs.worldTime) {
      setWorldTime(prefs.worldTime);
    }
    const sim = normalizeWorldSimulation(prefs.worldSimulation);
    setWorldSimulation(sim);
    setMaxNpcsDraft(String(sim.maxVisibleNpcs));
    setMaxNpcsError(undefined);
  }, [api]);

  const refreshDiagnostics = useCallback(async () => {
    setBusy('diag');
    try {
      const [d, a] = await Promise.all([api.desktop.diagnostics(), api.desktop.externalApps()]);
      setDiag(d);
      setApps(a);
    } finally {
      setBusy(null);
    }
  }, [api]);

  useEffect(() => {
    void refresh();
    void refreshDiagnostics();
    const off = api.updates.onStatus(s => setUpdate(s));
    return () => off();
  }, [api, refresh, refreshDiagnostics]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      onNotification(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const install = () =>
    run('install', async () => {
      const blockers = await api.updates.blockers();
      let force = false;
      if (!blockers.safeToInstall) {
        force = window.confirm(
          `Há trabalho em andamento: ${blockers.reasons.join(', ')}.\nInstalar mesmo assim? As execuções em andamento serão interrompidas.`
        );
        if (!force) return;
      }
      const res = await api.updates.install(force);
      if (!res.ok) onNotification(res.error ?? 'Instalação não iniciada', 'error');
    });

  const updateWorldTime = (patch: Partial<WorldTimePreferences>) =>
    run('worldTime', async () => {
      const next: WorldTimePreferences = { ...worldTime, ...patch };
      const updated = await api.prefs.update({ worldTime: next });
      setWorldTime(updated.worldTime ?? next);
      onNotification('Horário do mundo 3D atualizado.', 'success');
    });

  const updateWorldSimulation = (patch: Partial<WorldSimulationPreferences>) =>
    run('worldSimulation', async () => {
      const next: WorldSimulationPreferences = normalizeWorldSimulation({
        ...worldSimulation,
        ...patch,
      });
      const updated = await api.prefs.update({ worldSimulation: next });
      const resolved = normalizeWorldSimulation(updated.worldSimulation ?? next);
      setWorldSimulation(resolved);
      setMaxNpcsDraft(String(resolved.maxVisibleNpcs));
      setMaxNpcsError(undefined);
      onNotification('Simulação do mundo 3D atualizada.', 'success');
    });

  const applyCustomNpcLimit = () => {
    const check = validateMaxVisibleNpcs(maxNpcsDraft);
    if (!check.valid) {
      setMaxNpcsError(check.error);
      onNotification(check.error, 'warning');
      return;
    }
    setMaxNpcsError(undefined);
    void updateWorldSimulation({ npcLimitMode: 'custom', maxVisibleNpcs: check.value });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* ---------------------------------------------------------- Updates */}
      <PanelCard
        title="Atualizações"
        subtitle={
          update
            ? `Versão instalada ${update.currentVersion} “${VERSION_NICKNAME}” · fonte ${update.feed ?? '—'}`
            : ''
        }
        right={
          update && (
            <Badge
              tone={
                update.phase === 'error'
                  ? 'danger'
                  : update.phase === 'downloaded' || update.phase === 'available'
                    ? 'gold'
                    : 'neutral'
              }
            >
              {PHASE_LABEL[update.phase]}
            </Badge>
          )
        }
      >
        {update?.disabledReason && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
            {update.disabledReason}
          </div>
        )}
        {update?.error && (
          <div style={{ fontSize: 12, color: 'var(--color-status-error)', marginBottom: 8 }}>
            {update.error}
          </div>
        )}
        {update?.available && (
          <div style={{ fontSize: 12.5, marginBottom: 8 }}>
            <strong>Versão {update.available.version}</strong>
            {update.available.releaseDate
              ? ` · ${new Date(update.available.releaseDate).toLocaleDateString('pt-BR')}`
              : ''}
            {update.available.sizeBytes ? ` · ${fmtBytes(update.available.sizeBytes)}` : ''}
            {update.available.releaseNotes && (
              <pre
                style={{
                  whiteSpace: 'pre-wrap',
                  fontSize: 11.5,
                  maxHeight: 160,
                  overflow: 'auto',
                  marginTop: 6,
                  color: 'var(--text-secondary)',
                }}
              >
                {update.available.releaseNotes.replace(/<[^>]+>/g, '')}
              </pre>
            )}
          </div>
        )}
        {update?.phase === 'downloading' && update.progress && (
          <div style={{ marginBottom: 8 }}>
            <div style={{ height: 8, background: 'var(--border-subtle)', borderRadius: 4 }}>
              <div
                style={{
                  width: `${update.progress.percent}%`,
                  height: 8,
                  borderRadius: 4,
                  background: 'var(--accent-gold-bright)',
                }}
              />
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
              {update.progress.percent}% · {fmtBytes(update.progress.transferred)} de{' '}
              {fmtBytes(update.progress.total)}
            </div>
          </div>
        )}
        {update?.lastUpdate && (
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 8 }}>
            Última atualização: {update.lastUpdate.fromVersion} → {update.lastUpdate.toVersion} (
            {update.lastUpdate.outcome === 'succeeded'
              ? 'concluída'
              : update.lastUpdate.outcome === 'failed'
                ? 'falhou — o backup prévio está na lista abaixo'
                : 'pendente'}
            )
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Button
            size="sm"
            disabled={busy !== null || update?.phase === 'disabled'}
            onClick={() => void run('check', async () => setUpdate(await api.updates.check()))}
          >
            Verificar agora
          </Button>
          {update?.phase === 'available' && (
            <Button
              size="sm"
              variant="primary"
              disabled={busy !== null}
              onClick={() =>
                void run('download', async () => setUpdate(await api.updates.download()))
              }
            >
              Baixar atualização
            </Button>
          )}
          {update?.phase === 'downloaded' && (
            <Button
              size="sm"
              variant="primary"
              disabled={busy !== null}
              onClick={() => void install()}
            >
              Instalar e reiniciar
            </Button>
          )}
          {(update?.phase === 'available' || update?.phase === 'downloaded') &&
            update.available && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void run('postpone', async () => {
                      await api.updates.postpone(24);
                      await refresh();
                      onNotification('Lembrete adiado por 24 horas', 'info');
                    })
                  }
                >
                  Lembrar amanhã
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void run('skip', async () => {
                      await api.updates.skip(update.available?.version ?? '');
                      await refresh();
                    })
                  }
                >
                  Pular esta versão
                </Button>
              </>
            )}
        </div>
        {update && (
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 12, fontSize: 12 }}>
            <label>
              <input
                type="checkbox"
                checked={update.preferences.autoCheck}
                onChange={e =>
                  void api.updates.setPreferences({ autoCheck: e.target.checked }).then(refresh)
                }
              />{' '}
              Verificar automaticamente
            </label>
            <label>
              <input
                type="checkbox"
                checked={update.preferences.autoDownload}
                onChange={e =>
                  void api.updates.setPreferences({ autoDownload: e.target.checked }).then(refresh)
                }
              />{' '}
              Baixar automaticamente (a instalação sempre pede confirmação)
            </label>
            <label>
              Intervalo (horas){' '}
              <input
                type="number"
                min={1}
                max={168}
                value={update.preferences.checkIntervalHours}
                style={{ width: 56 }}
                onChange={e =>
                  void api.updates
                    .setPreferences({ checkIntervalHours: Number(e.target.value) })
                    .then(refresh)
                }
              />
            </label>
          </div>
        )}
      </PanelCard>

      {/* ---------------------------------------------------------- World Time 3D */}
      <PanelCard
        title="Horário do Mundo 3D"
        subtitle="Sincroniza o ciclo de dia e noite da mansão com o relógio próprio do jogo ou com o horário real do computador."
      >
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <FormField label="Modo de Horário">
            <select
              className="mansion-input"
              value={worldTime.mode}
              disabled={busy !== null}
              onChange={e => void updateWorldTime({ mode: e.target.value as WorldTimeMode })}
            >
              <option value="game">Ciclo do Jogo</option>
              <option value="realtime">Sincronizado com Horário Real</option>
            </select>
          </FormField>
          <FormField label="Velocidade do Ciclo">
            <select
              className="mansion-input"
              value={worldTime.speed}
              disabled={busy !== null || worldTime.mode === 'realtime'}
              onChange={e => void updateWorldTime({ speed: e.target.value as WorldTimeSpeed })}
            >
              <option value="paused">Pausado</option>
              <option value="slow">Lento (48 min/dia)</option>
              <option value="normal">Normal (24 min/dia)</option>
              <option value="fast">Rápido (6 min/dia)</option>
            </select>
          </FormField>
        </div>
      </PanelCard>

      {/* ---------------------------------------------------------- World Simulation 3D (NPCs) */}
      <PanelCard
        title="Simulação do Mundo 3D (NPCs)"
        subtitle="Controla quantos agentes aparecem simultaneamente no Escritório e na Mansão 3D, priorizando agentes em execução e alertas."
        right={
          <Badge tone={worldSimulation.npcLimitMode === 'unlimited' ? 'gold' : 'info'}>
            {worldSimulation.npcLimitMode === 'unlimited'
              ? 'Ilimitado'
              : `Máx. ${worldSimulation.maxVisibleNpcs} NPCs`}
          </Badge>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <FormField label="Visibilidade de NPCs">
              <div
                role="radiogroup"
                aria-label="Modo de limite de NPCs"
                style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
              >
                <Button
                  size="sm"
                  variant={worldSimulation.npcLimitMode === 'unlimited' ? 'primary' : 'secondary'}
                  disabled={busy !== null}
                  aria-pressed={worldSimulation.npcLimitMode === 'unlimited'}
                  onClick={() => void updateWorldSimulation({ npcLimitMode: 'unlimited' })}
                >
                  Ilimitado (todos os agentes)
                </Button>
                <Button
                  size="sm"
                  variant={worldSimulation.npcLimitMode === 'custom' ? 'primary' : 'secondary'}
                  disabled={busy !== null}
                  aria-pressed={worldSimulation.npcLimitMode === 'custom'}
                  onClick={() => {
                    const check = validateMaxVisibleNpcs(maxNpcsDraft);
                    const nextLimit = check.valid ? check.value : worldSimulation.maxVisibleNpcs;
                    void updateWorldSimulation({
                      npcLimitMode: 'custom',
                      maxVisibleNpcs: nextLimit,
                    });
                  }}
                >
                  Limite personalizado
                </Button>
              </div>
            </FormField>

            <FormField label="Máximo de NPCs visíveis" error={maxNpcsError}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="number"
                  min={1}
                  max={500}
                  step={1}
                  aria-label="Máximo de NPCs visíveis"
                  className="mansion-input"
                  style={{ width: 110 }}
                  value={maxNpcsDraft}
                  disabled={busy !== null || worldSimulation.npcLimitMode !== 'custom'}
                  onChange={e => {
                    const nextVal = e.target.value;
                    setMaxNpcsDraft(nextVal);
                    if (worldSimulation.npcLimitMode === 'custom') {
                      const check = validateMaxVisibleNpcs(nextVal);
                      setMaxNpcsError(check.valid ? undefined : check.error);
                    }
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && worldSimulation.npcLimitMode === 'custom') {
                      e.preventDefault();
                      applyCustomNpcLimit();
                    }
                  }}
                />
                {worldSimulation.npcLimitMode === 'custom' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={
                      busy !== null ||
                      Boolean(maxNpcsError) ||
                      Number(maxNpcsDraft) === worldSimulation.maxVisibleNpcs
                    }
                    onClick={applyCustomNpcLimit}
                  >
                    Aplicar
                  </Button>
                )}
              </div>
            </FormField>
          </div>

          <SwitchField
            label="Exibir agentes ociosos circulando na Mansão/Escritório"
            checked={worldSimulation.showIdleRoster}
            disabled={busy !== null}
            onChange={checked => void updateWorldSimulation({ showIdleRoster: checked })}
          />

          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {worldSimulation.npcLimitMode === 'unlimited'
              ? 'Modo ativo: todos os agentes da organização permanecem visíveis no mundo 3D.'
              : `Modo ativo: até ${worldSimulation.maxVisibleNpcs} NPCs visíveis por vez (prioridade para aprovações, execução e reuniões).`}{' '}
            · {worldSimulation.showIdleRoster ? 'Ociosos visíveis.' : 'Agentes ociosos ocultos.'}
          </div>
        </div>
      </PanelCard>

      {/* ---------------------------------------------------------- Backups */}
      <PanelCard
        title="Backup e restauração"
        subtitle="Banco SQLite (API de backup), configurações e estado da mansão 3D. Credenciais só entram se você marcar a opção e continuam criptografadas pelo Windows."
        right={
          <Button size="sm" variant="ghost" onClick={() => void api.backups.revealFolder()}>
            Abrir pasta
          </Button>
        }
      >
        {pendingRestore && (
          <div style={{ fontSize: 12, marginBottom: 8, color: 'var(--accent-gold-bright)' }}>
            Há uma restauração agendada para o próximo início.{' '}
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                void run('cancelRestore', async () => {
                  await api.backups.cancelPendingRestore();
                  await refresh();
                })
              }
            >
              Cancelar
            </Button>
          </div>
        )}
        <div
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          <FormField label="Descrição (opcional)">
            <input
              className="mansion-input"
              value={label}
              maxLength={120}
              onChange={e => setLabel(e.target.value)}
              placeholder="ex.: antes de reorganizar a equipe"
            />
          </FormField>
          <label style={{ fontSize: 12 }}>
            <input
              type="checkbox"
              checked={withCredentials}
              onChange={e => setWithCredentials(e.target.checked)}
            />{' '}
            Incluir credenciais criptografadas
          </label>
          <Button
            size="sm"
            variant="primary"
            disabled={busy !== null}
            onClick={() =>
              void run('backup', async () => {
                const b = await api.backups.create({ label, includeCredentials: withCredentials });
                setLabel('');
                await refresh();
                onNotification(`Backup criado (${fmtBytes(b.sizeBytes)})`, 'success');
              })
            }
          >
            {busy === 'backup' ? 'Criando…' : 'Criar backup agora'}
          </Button>
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() =>
              void run('import', async () => {
                const r = await api.backups.importFolder();
                if (r.cancelled) return;
                if (!r.ok) onNotification(`Backup inválido: ${r.problems.join('; ')}`, 'error');
                else onNotification('Backup importado e verificado', 'success');
                await refresh();
              })
            }
          >
            Importar backup…
          </Button>
        </div>
        {backups.length === 0 ? (
          <EmptyState
            title="Nenhum backup ainda"
            subtitle="Um backup automático é criado diariamente e antes de migrações e atualizações."
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {backups.map(b => (
              <div
                key={b.id}
                style={{
                  display: 'flex',
                  gap: 10,
                  alignItems: 'center',
                  padding: '6px 8px',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                  fontSize: 12,
                }}
              >
                <Badge tone={b.kind === 'manual' ? 'gold' : 'neutral'}>{KIND_LABEL[b.kind]}</Badge>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>
                    {fmtDate(b.createdAt)}
                    {b.label ? ` — ${b.label}` : ''}
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                    v{b.appVersion} · schema {b.schemaVersion} · {fmtBytes(b.sizeBytes)} ·{' '}
                    {b.stats.sessions} sessões, {b.stats.messages} mensagens
                    {b.includesCredentials ? ' · com credenciais' : ''}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void run(`v-${b.id}`, async () => {
                      const r = await api.backups.validate(b.id);
                      onNotification(
                        r.ok ? 'Backup íntegro' : `Problemas: ${r.problems.join('; ')}`,
                        r.ok ? 'success' : 'error'
                      );
                    })
                  }
                >
                  Verificar
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void run(`e-${b.id}`, async () => {
                      const r = await api.backups.exportCopy(b.id);
                      if (r.ok) onNotification(`Cópia salva em ${r.path ?? ''}`, 'success');
                      else if (!r.cancelled)
                        onNotification(r.error ?? 'Falha ao exportar', 'error');
                    })
                  }
                >
                  Exportar
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setRestoreTarget(b);
                    setConfirmText('');
                    setRestoreCredentials(false);
                  }}
                >
                  Restaurar…
                </Button>
                {b.kind !== 'pre-restore' && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      if (window.confirm('Excluir este backup? Esta ação não pode ser desfeita.')) {
                        void run(`d-${b.id}`, async () => {
                          await api.backups.remove(b.id);
                          await refresh();
                        });
                      }
                    }}
                  >
                    Excluir
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </PanelCard>

      {/* ---------------------------------------------------------- History export */}
      <PanelCard
        title="Exportar histórico"
        subtitle="Exporta todas as sessões e mensagens para uma pasta escolhida por você."
      >
        <div style={{ display: 'flex', gap: 8 }}>
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() =>
              void run('hmd', async () => {
                const r = await api.backups.exportHistory({ format: 'markdown' });
                if (r.ok)
                  onNotification(
                    `Histórico exportado: ${r.sessions ?? 0} sessões, ${r.messages ?? 0} mensagens`,
                    'success'
                  );
                else if (!r.cancelled) onNotification(r.error ?? 'Falha ao exportar', 'error');
              })
            }
          >
            Markdown
          </Button>
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() =>
              void run('hjson', async () => {
                const r = await api.backups.exportHistory({ format: 'json' });
                if (r.ok)
                  onNotification(
                    `Histórico exportado: ${r.sessions ?? 0} sessões, ${r.messages ?? 0} mensagens`,
                    'success'
                  );
                else if (!r.cancelled) onNotification(r.error ?? 'Falha ao exportar', 'error');
              })
            }
          >
            JSON
          </Button>
        </div>
      </PanelCard>

      <WorkspaceFoldersCard onNotification={onNotification} />

      <MonitorsCard onNotification={onNotification} />

      {/* ---------------------------------------------------------- Diagnostics */}
      <PanelCard
        title="Diagnóstico"
        subtitle={
          diag
            ? `AI MANSION ${diag.appVersion} · Electron ${diag.electron} · modo ${diag.clientMode} · gerado ${fmtDate(diag.generatedAt)}`
            : 'Coletando…'
        }
        right={
          <div style={{ display: 'flex', gap: 6 }}>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void refreshDiagnostics()}
              disabled={busy === 'diag'}
            >
              Atualizar
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void api.desktop.openLogsFolder()}>
              Logs
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void api.desktop.openDataFolder()}>
              Dados
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void api.desktop.openWorkspaceFolder()}
            >
              Workspace
            </Button>
          </div>
        }
      >
        {diag && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {diag.checks.map(c => (
              <div
                key={c.id}
                style={{ display: 'flex', gap: 8, fontSize: 12, alignItems: 'center' }}
              >
                <Badge tone={levelTone(c.level)}>
                  {c.level === 'ok'
                    ? 'OK'
                    : c.level === 'warning'
                      ? 'Atenção'
                      : c.level === 'error'
                        ? 'Erro'
                        : 'Info'}
                </Badge>
                <strong style={{ minWidth: 160 }}>{c.label}</strong>
                <span style={{ color: 'var(--text-secondary)' }}>{c.detail}</span>
                {c.id === 'godot' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void run('godot', async () => {
                        await api.desktop.restartGodot();
                        onNotification('Reiniciando a mansão 3D…', 'info');
                      })
                    }
                  >
                    Reiniciar mansão 3D
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </PanelCard>

      <PanelCard
        title="Aplicativos externos"
        subtitle="Disponibilidade detectada neste computador e atalhos para abri-los."
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {apps.map(a => (
            <div
              key={a.appId}
              style={{ display: 'flex', gap: 8, fontSize: 12, alignItems: 'center' }}
            >
              <Badge tone={a.installed ? 'success' : 'neutral'}>
                {a.installed ? 'Disponível' : 'Ausente'}
              </Badge>
              <strong style={{ minWidth: 140 }}>{a.label}</strong>
              <span style={{ color: 'var(--text-secondary)', flex: 1 }}>{a.detail}</span>
              {a.canOpen && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void run(`open-${a.appId}`, async () => {
                      const r = await api.desktop.openExternalApp(a.appId);
                      if (!r.success) onNotification(r.error ?? 'Não foi possível abrir', 'error');
                    })
                  }
                >
                  Abrir
                </Button>
              )}
            </div>
          ))}
        </div>
      </PanelCard>

      <Modal
        open={restoreTarget !== null}
        title="Restaurar backup"
        onClose={() => setRestoreTarget(null)}
        width={520}
      >
        {restoreTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5 }}>
            <div>
              Restaurar o backup de <strong>{fmtDate(restoreTarget.createdAt)}</strong>
              {restoreTarget.label ? ` (${restoreTarget.label})` : ''}? O estado atual será salvo
              antes em um backup de segurança e a restauração será aplicada ao reiniciar o
              aplicativo.
            </div>
            {restoreTarget.includesCredentials && (
              <label>
                <input
                  type="checkbox"
                  checked={restoreCredentials}
                  onChange={e => setRestoreCredentials(e.target.checked)}
                />{' '}
                Restaurar também as credenciais (somente no mesmo usuário do Windows)
              </label>
            )}
            <FormField label="Digite RESTAURAR para confirmar">
              <input
                className="mansion-input"
                value={confirmText}
                onChange={e => setConfirmText(e.target.value)}
              />
            </FormField>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button size="sm" variant="ghost" onClick={() => setRestoreTarget(null)}>
                Cancelar
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={confirmText !== 'RESTAURAR' || busy !== null}
                onClick={() =>
                  void run('restore', async () => {
                    const r = await api.backups.restore({
                      id: restoreTarget.id,
                      confirm: confirmText,
                      restoreCredentials,
                    });
                    if (!r.ok)
                      onNotification(r.error ?? r.problems?.join('; ') ?? 'Falha', 'error');
                    else onNotification('Restauração agendada para o próximo início', 'success');
                    setRestoreTarget(null);
                    await refresh();
                  })
                }
              >
                Restaurar
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
