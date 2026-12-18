/**
 * Pause Menu Modal — AI MANSION (Ambiente B: ESC Pause Menu)
 * Pauses local simulation without interrupting backend agent runs.
 * Contains: Continuar, Configurações (Controles / Idioma / Gráficos / Áudio),
 * Controles shortcut, and Safe Sair confirmation checking backend active runs.
 */

import React, { useEffect, useState } from 'react';
import type {
  AudioPreferences,
  ControlBinding,
  GraphicsPreferencesSnapshot,
  SupportedLocale,
} from '@shared/types';
import { useTranslation } from '../i18n/useTranslation';
import { useMansionStore } from '../store/useMansionStore';
import { Badge, Button, FormField, PanelCard, TabsBar } from './ui';

interface PauseMenuModalProps {
  onNotification: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

const DEFAULT_GRAPHICS: GraphicsPreferencesSnapshot = {
  renderStyle: 'native',
  pixelScale: 0.5,
  displayMode: 'windowed',
  resolutionPreset: 'native',
  qualityPreset: 'high',
  msaaOverride: 'auto',
  vsync: true,
  renderScale: 1,
  shadowQuality: 'high',
  maxFps: 0,
};

const DEFAULT_AUDIO: AudioPreferences = {
  enabled: true,
  masterVolume: 0.85,
  musicVolume: 0.65,
  sfxVolume: 0.8,
  ambientVolume: 0.55,
  vnSoundEnabled: true,
};

const MODIFIER_CODES = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
]);

function formatKeyLabel(ev: KeyboardEvent): string {
  if (ev.code === 'Space') return 'Space';
  if (ev.code === 'Escape') return 'ESC';
  if (ev.code === 'Tab') return 'TAB';
  if (ev.code.startsWith('Arrow')) return ev.code.replace('Arrow', 'Seta ');
  if (ev.code.startsWith('Key')) return ev.code.slice(3).toUpperCase();
  return ev.key.length === 1 ? ev.key.toUpperCase() : ev.code;
}

export const PauseMenuModal: React.FC<PauseMenuModalProps> = ({ onNotification }) => {
  const { t } = useTranslation();
  const pauseOpen = useMansionStore(s => s.pauseOpen);
  const pauseSection = useMansionStore(s => s.pauseSection);
  const pauseSettingsTab = useMansionStore(s => s.pauseSettingsTab);
  const preferences = useMansionStore(s => s.preferences);
  const shutdownStatus = useMansionStore(s => s.shutdownStatus);
  const setPauseOpen = useMansionStore(s => s.setPauseOpen);
  const updatePreferences = useMansionStore(s => s.updatePreferences);
  const resetControlBindings = useMansionStore(s => s.resetControlBindings);
  const refreshShutdownStatus = useMansionStore(s => s.refreshShutdownStatus);

  const [quitConfirmOpen, setQuitConfirmOpen] = useState(false);
  const [controlsDraft, setControlsDraft] = useState<Record<string, ControlBinding>>({});
  const [controlsDirty, setControlsDirty] = useState(false);
  const [capturingAction, setCapturingAction] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (preferences?.controls && !controlsDirty) {
      setControlsDraft(preferences.controls);
    }
  }, [preferences, controlsDirty]);

  useEffect(() => {
    if (!pauseOpen || !capturingAction) return;
    const onCaptureKey = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (MODIFIER_CODES.has(ev.code)) return;

      if (ev.code === 'Escape') {
        setCapturingAction(null);
        setConflictNotice(null);
        return;
      }

      const conflicting = Object.values(controlsDraft).find(
        c => c.action !== capturingAction && c.physicalCode === ev.code
      );
      if (conflicting) {
        const conflictingLabel = t.pause.controls.actions[conflicting.action] ?? conflicting.action;
        setConflictNotice(`${t.pause.controls.conflictDetected} ${conflictingLabel}`);
        return;
      }

      const current = controlsDraft[capturingAction];
      if (!current) {
        setCapturingAction(null);
        return;
      }

      setControlsDraft(prev => ({
        ...prev,
        [capturingAction]: {
          ...current,
          physicalCode: ev.code,
          keyLabel: formatKeyLabel(ev),
        },
      }));
      setControlsDirty(true);
      setCapturingAction(null);
      setConflictNotice(null);
    };

    window.addEventListener('keydown', onCaptureKey, { capture: true });
    return () => window.removeEventListener('keydown', onCaptureKey, { capture: true });
  }, [
    capturingAction,
    controlsDraft,
    pauseOpen,
    t.pause.controls.actions,
    t.pause.controls.conflictDetected,
  ]);

  if (!pauseOpen) return null;

  const graphics = preferences?.graphics ?? DEFAULT_GRAPHICS;
  const audio = preferences?.audio ?? DEFAULT_AUDIO;
  const language = preferences?.language ?? 'pt-BR';

  const handleOpenQuit = async () => {
    try {
      await refreshShutdownStatus();
    } catch {
      // Fallback to modal with local check
    }
    setQuitConfirmOpen(true);
  };

  const handleConfirmQuit = async () => {
    try {
      await window.aiMansion.system.shutdown();
    } catch {
      window.close();
    }
  };

  const handleSaveControls = async () => {
    setSaving(true);
    try {
      await updatePreferences({ controls: controlsDraft });
      setControlsDirty(false);
      onNotification(t.common.saved, 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetControls = async () => {
    setSaving(true);
    try {
      const updated = await resetControlBindings();
      setControlsDraft(updated.controls);
      setControlsDirty(false);
      setConflictNotice(null);
      onNotification(t.common.saved, 'info');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleLanguageChange = async (nextLocale: SupportedLocale) => {
    try {
      await updatePreferences({ language: nextLocale });
    } catch (err) {
      onNotification(String(err), 'error');
    }
  };

  const handleGraphicsPatch = async (patch: Partial<GraphicsPreferencesSnapshot>) => {
    try {
      await updatePreferences({ graphics: { ...graphics, ...patch } });
    } catch (err) {
      onNotification(String(err), 'error');
    }
  };

  const handleAudioPatch = async (patch: Partial<AudioPreferences>) => {
    try {
      await updatePreferences({ audio: { ...audio, ...patch } });
    } catch (err) {
      onNotification(String(err), 'error');
    }
  };

  const groupedControls = (
    ['movement', 'camera', 'interaction', 'interface', 'builder'] as const
  ).map(category => ({
    category,
    items: Object.values(controlsDraft).filter(c => c.category === category),
  }));

  return (
    <div
      className="mansion-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.pause.title}
      style={{ zIndex: 1020 }}
    >
      <div
        className="mansion-modal-card"
        style={{ width: pauseSection === 'menu' ? 'min(480px, 100%)' : 'min(820px, 100%)' }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
            paddingBottom: 14,
            borderBottom: '1px solid var(--border-subtle)',
            marginBottom: 16,
          }}
        >
          <div>
            <h2 style={{ fontSize: 19, color: 'var(--accent-gold-bright)', fontWeight: 700 }}>
              {t.pause.title}
            </h2>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
              {t.pause.subtitle}
            </p>
          </div>
          <Badge tone="success">{t.pause.hintAgentsAlive}</Badge>
        </div>

        {/* Quit Confirmation Sub-modal */}
        {quitConfirmOpen ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <PanelCard title={t.pause.quitConfirm.title}>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 10 }}>
                {shutdownStatus && !shutdownStatus.safeToQuit
                  ? t.pause.quitConfirm.activeWorkBody
                  : t.pause.quitConfirm.safeBody}
              </p>
              {shutdownStatus && !shutdownStatus.safeToQuit && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <Badge tone="warning">
                      {t.pause.quitConfirm.activeTurns}: {shutdownStatus.activeTurnsCount}
                    </Badge>
                    <Badge tone="warning">
                      {t.pause.quitConfirm.runningTasks}: {shutdownStatus.runningTasksCount}
                    </Badge>
                    <Badge tone="info">
                      {t.pause.quitConfirm.activeWorkflows}:{' '}
                      {shutdownStatus.activeWorkflowRunsCount}
                    </Badge>
                    <Badge tone="danger">
                      {t.pause.quitConfirm.pendingApprovals}: {shutdownStatus.pendingApprovalsCount}
                    </Badge>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
                    {shutdownStatus.items.slice(0, 6).map(item => (
                      <div
                        key={`${item.kind}-${item.id}`}
                        style={{
                          fontSize: 12,
                          color: 'var(--text-primary)',
                          padding: '5px 8px',
                          borderRadius: 6,
                          background: 'rgba(255,255,255,0.04)',
                        }}
                      >
                        • {item.label}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </PanelCard>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Button onClick={() => setQuitConfirmOpen(false)}>
                {t.pause.quitConfirm.keepPlaying}
              </Button>
              <Button variant="danger" onClick={() => void handleConfirmQuit()}>
                {shutdownStatus && !shutdownStatus.safeToQuit
                  ? t.pause.quitConfirm.confirmQuitAnyway
                  : t.pause.quitConfirm.confirmQuit}
              </Button>
            </div>
          </div>
        ) : pauseSection === 'menu' ? (
          /* Root Pause Menu */
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Button
              variant="primary"
              style={{ padding: '12px 16px', fontSize: 14 }}
              onClick={() => setPauseOpen(false)}
            >
              {t.pause.resume}
            </Button>
            <Button
              style={{ padding: '11px 16px', fontSize: 13.5 }}
              onClick={() => setPauseOpen(true, 'settings', 'language')}
            >
              {t.pause.settings}
            </Button>
            <Button
              style={{ padding: '11px 16px', fontSize: 13.5 }}
              onClick={() => setPauseOpen(true, 'controls_help', 'controls')}
            >
              {t.pause.controlsGuide}
            </Button>
            <Button
              variant="danger"
              style={{ padding: '11px 16px', fontSize: 13.5, marginTop: 6 }}
              onClick={() => void handleOpenQuit()}
            >
              {t.pause.quit}
            </Button>
          </div>
        ) : (
          /* Settings & Controls View */
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <TabsBar
                compact
                active={pauseSection === 'controls_help' ? 'controls' : pauseSettingsTab}
                onChange={tab => setPauseOpen(true, 'settings', tab)}
                tabs={[
                  { id: 'controls', label: t.pause.tabs.controls },
                  { id: 'language', label: t.pause.tabs.language },
                  { id: 'graphics', label: t.pause.tabs.graphics },
                  { id: 'audio', label: t.pause.tabs.audio },
                ]}
              />
              <Button size="sm" onClick={() => setPauseOpen(true, 'menu')}>
                ← {t.common.back}
              </Button>
            </div>

            {(pauseSection === 'controls_help' || pauseSettingsTab === 'controls') && (
              <PanelCard
                title={t.pause.controls.title}
                subtitle={t.pause.controls.subtitle}
                right={
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button size="sm" onClick={() => void handleResetControls()} disabled={saving}>
                      {t.pause.controls.resetDefaults}
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={!controlsDirty || saving}
                      onClick={() => void handleSaveControls()}
                    >
                      {t.pause.controls.saveBindings}
                    </Button>
                  </div>
                }
              >
                {conflictNotice && (
                  <div
                    style={{
                      marginBottom: 10,
                      padding: '8px 10px',
                      borderRadius: 6,
                      background: 'var(--status-danger-bg)',
                      border: '1px solid var(--color-status-error)',
                      color: 'var(--status-danger)',
                      fontSize: 12,
                    }}
                  >
                    {conflictNotice}
                  </div>
                )}
                {controlsDirty && (
                  <div
                    style={{ marginBottom: 8, fontSize: 11.5, color: 'var(--accent-gold-bright)' }}
                  >
                    {t.pause.controls.unsavedChanges}
                  </div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {groupedControls.map(group =>
                    group.items.length === 0 ? null : (
                      <div key={group.category}>
                        <div
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            color: 'var(--accent-gold)',
                            textTransform: 'uppercase',
                            letterSpacing: '0.05em',
                            marginBottom: 6,
                          }}
                        >
                          {t.pause.controls.categories[group.category]}
                        </div>
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                            gap: 8,
                          }}
                        >
                          {group.items.map(binding => {
                            const isCapturing = capturingAction === binding.action;
                            return (
                              <div
                                key={binding.action}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  padding: '8px 10px',
                                  borderRadius: 8,
                                  background: 'var(--surface-card-background)',
                                  border: `1px solid ${isCapturing ? 'var(--accent-gold)' : 'var(--border-subtle)'}`,
                                }}
                              >
                                <span style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
                                  {t.pause.controls.actions[binding.action] ?? binding.action}
                                </span>
                                <Button
                                  size="sm"
                                  variant={isCapturing ? 'primary' : 'default'}
                                  onClick={() => {
                                    setConflictNotice(null);
                                    setCapturingAction(isCapturing ? null : binding.action);
                                  }}
                                >
                                  {isCapturing ? t.pause.controls.pressKey : binding.keyLabel}
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )
                  )}
                </div>
              </PanelCard>
            )}

            {pauseSection === 'settings' && pauseSettingsTab === 'language' && (
              <PanelCard title={t.pause.language.title} subtitle={t.pause.language.subtitle}>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                  <Button
                    variant={language === 'pt-BR' ? 'primary' : 'default'}
                    onClick={() => void handleLanguageChange('pt-BR')}
                  >
                    {t.pause.language.ptBR}
                  </Button>
                  <Button
                    variant={language === 'en-US' ? 'primary' : 'default'}
                    onClick={() => void handleLanguageChange('en-US')}
                  >
                    {t.pause.language.enUS}
                  </Button>
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                    padding: '8px 10px',
                    borderRadius: 6,
                    background: 'var(--color-status-info-bg)',
                    border: '1px solid var(--color-accent-soft)',
                  }}
                >
                  {t.pause.language.aiUntranslatedNote}
                </div>
              </PanelCard>
            )}

            {pauseSection === 'settings' && pauseSettingsTab === 'graphics' && (
              <PanelCard title={t.pause.graphics.title} subtitle={t.pause.graphics.subtitle}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: 12,
                  }}
                >
                  <FormField label={t.pause.graphics.renderStyle}>
                    <select
                      className="mansion-select"
                      value={graphics.renderStyle}
                      onChange={ev =>
                        void handleGraphicsPatch({
                          renderStyle: ev.target.value as 'native' | 'pixelated',
                        })
                      }
                    >
                      <option value="native">{t.pause.graphics.native}</option>
                      <option value="pixelated">{t.pause.graphics.pixelated}</option>
                    </select>
                  </FormField>

                  <FormField label={t.pause.graphics.displayMode}>
                    <select
                      className="mansion-select"
                      value={graphics.displayMode}
                      onChange={ev =>
                        void handleGraphicsPatch({
                          displayMode: ev.target.value as 'windowed' | 'borderless' | 'fullscreen',
                        })
                      }
                    >
                      <option value="windowed">{t.pause.graphics.windowed}</option>
                      <option value="borderless">{t.pause.graphics.borderless}</option>
                      <option value="fullscreen">{t.pause.graphics.fullscreen}</option>
                    </select>
                  </FormField>

                  <FormField label={t.pause.graphics.resolutionPreset}>
                    <select
                      className="mansion-select"
                      value={graphics.resolutionPreset}
                      onChange={ev =>
                        void handleGraphicsPatch({ resolutionPreset: ev.target.value })
                      }
                    >
                      <option value="native">Monitor Nativo</option>
                      <option value="1280x720">1280 × 720 (HD)</option>
                      <option value="1600x900">1600 × 900</option>
                      <option value="1920x1080">1920 × 1080 (Full HD)</option>
                      <option value="2560x1440">2560 × 1440 (QHD)</option>
                      <option value="3840x2160">3840 × 2160 (4K)</option>
                    </select>
                  </FormField>

                  <FormField label={t.pause.graphics.qualityPreset}>
                    <select
                      className="mansion-select"
                      value={graphics.qualityPreset}
                      onChange={ev =>
                        void handleGraphicsPatch({
                          qualityPreset: ev.target.value as 'low' | 'medium' | 'high' | 'ultra',
                        })
                      }
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="ultra">Ultra</option>
                    </select>
                  </FormField>

                  <FormField label={t.pause.graphics.msaa}>
                    <select
                      className="mansion-select"
                      value={graphics.msaaOverride}
                      onChange={ev =>
                        void handleGraphicsPatch({
                          msaaOverride: ev.target.value as 'auto' | 'off' | '2x' | '4x' | '8x',
                        })
                      }
                    >
                      <option value="auto">Auto</option>
                      <option value="off">Off</option>
                      <option value="2x">2x</option>
                      <option value="4x">4x</option>
                      <option value="8x">8x</option>
                    </select>
                  </FormField>

                  <FormField label={t.pause.graphics.shadowQuality}>
                    <select
                      className="mansion-select"
                      value={graphics.shadowQuality}
                      onChange={ev =>
                        void handleGraphicsPatch({
                          shadowQuality: ev.target.value as 'low' | 'medium' | 'high',
                        })
                      }
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </FormField>

                  <FormField
                    label={`${t.pause.graphics.renderScale}: ${Math.round(graphics.renderScale * 100)}%`}
                  >
                    <input
                      type="range"
                      min={0.5}
                      max={1}
                      step={0.05}
                      value={graphics.renderScale}
                      onChange={ev =>
                        void handleGraphicsPatch({ renderScale: Number(ev.target.value) })
                      }
                    />
                  </FormField>

                  {graphics.renderStyle === 'pixelated' && (
                    <FormField
                      label={`${t.pause.graphics.pixelScale}: ${Math.round(graphics.pixelScale * 100)}%`}
                    >
                      <input
                        type="range"
                        min={0.25}
                        max={0.75}
                        step={0.05}
                        value={graphics.pixelScale}
                        onChange={ev =>
                          void handleGraphicsPatch({ pixelScale: Number(ev.target.value) })
                        }
                      />
                    </FormField>
                  )}
                </div>

                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    marginTop: 12,
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={graphics.vsync}
                    onChange={ev => void handleGraphicsPatch({ vsync: ev.target.checked })}
                  />
                  {t.pause.graphics.vsync}
                </label>

                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 10 }}>
                  {t.pause.graphics.syncNote}
                </div>
              </PanelCard>
            )}

            {pauseSection === 'settings' && pauseSettingsTab === 'audio' && (
              <PanelCard title={t.pause.audio.title} subtitle={t.pause.audio.subtitle}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={audio.enabled}
                      onChange={ev => void handleAudioPatch({ enabled: ev.target.checked })}
                    />
                    <strong>{t.pause.audio.enabled}</strong>
                  </label>

                  {(
                    [
                      ['masterVolume', t.pause.audio.masterVolume],
                      ['musicVolume', t.pause.audio.musicVolume],
                      ['ambientVolume', t.pause.audio.ambientVolume],
                      ['sfxVolume', t.pause.audio.sfxVolume],
                    ] as const
                  ).map(([field, label]) => (
                    <FormField key={field} label={`${label}: ${Math.round(audio[field] * 100)}%`}>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={audio[field]}
                        onChange={ev => void handleAudioPatch({ [field]: Number(ev.target.value) })}
                      />
                    </FormField>
                  ))}

                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={audio.vnSoundEnabled}
                      onChange={ev => void handleAudioPatch({ vnSoundEnabled: ev.target.checked })}
                    />
                    {t.pause.audio.vnSoundEnabled}
                  </label>
                </div>
              </PanelCard>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
