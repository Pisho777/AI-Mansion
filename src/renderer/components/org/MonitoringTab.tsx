import React, { useState } from 'react';
import type {
  OrganizationMonitoringSnapshot,
  ScheduleOverlapPolicy,
  ScheduleType,
  WorkSchedule,
  WorkScheduleInput,
} from '@shared/types';
import { badgeStyle, formatTimestamp, orgPanelStyles, splitLineList } from './OrgSharedStyles';

interface MonitoringTabProps {
  snapshot: OrganizationMonitoringSnapshot;
  onRefresh: () => Promise<void>;
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const MonitoringTab: React.FC<MonitoringTabProps> = ({
  snapshot,
  onRefresh,
  onNotification,
}) => {
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [scheduleType, setScheduleType] = useState<ScheduleType>('interval');
  const [intervalSeconds, setIntervalSeconds] = useState('300');
  const [dailyTimeHHMM, setDailyTimeHHMM] = useState('09:00');
  const [projectId, setProjectId] = useState('');
  const [workflowId, setWorkflowId] = useState('');
  const [supervisorProfileId, setSupervisorProfileId] = useState('');
  const [targetProfileId, setTargetProfileId] = useState('');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalDescription, setGoalDescription] = useState('');
  const [acceptanceText, setAcceptanceText] = useState('');
  const [overlapPolicy, setOverlapPolicy] = useState<ScheduleOverlapPolicy>('skip_if_running');
  const [saving, setSaving] = useState(false);

  const m = snapshot.metrics;

  const resetForm = () => {
    setEditingId(undefined);
    setName('');
    setScheduleType('interval');
    setIntervalSeconds('300');
    setDailyTimeHHMM('09:00');
    setProjectId('');
    setWorkflowId('');
    setSupervisorProfileId('');
    setTargetProfileId('');
    setGoalTitle('');
    setGoalDescription('');
    setAcceptanceText('');
    setOverlapPolicy('skip_if_running');
  };

  const loadForEdit = (s: WorkSchedule) => {
    setEditingId(s.id);
    setName(s.name);
    setScheduleType(s.scheduleType);
    setIntervalSeconds(String(Math.round((s.intervalMs ?? 300_000) / 1000)));
    setDailyTimeHHMM(s.dailyTimeHHMM ?? '09:00');
    setProjectId(s.projectId ?? '');
    setWorkflowId(s.workflowId ?? '');
    setSupervisorProfileId(s.supervisorProfileId ?? '');
    setTargetProfileId(s.targetProfileId ?? '');
    setGoalTitle(s.goalTitle);
    setGoalDescription(s.goalDescription);
    setAcceptanceText(s.acceptanceCriteria.join('\n'));
    setOverlapPolicy(s.overlapPolicy);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !goalTitle.trim()) {
      onNotification('Informe nome do agendamento e título do objetivo.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const sec = Math.max(5, Number.parseInt(intervalSeconds, 10) || 60);
      const payload: WorkScheduleInput = {
        id: editingId,
        name: name.trim(),
        scheduleType,
        intervalMs: scheduleType === 'interval' ? sec * 1000 : undefined,
        dailyTimeHHMM: scheduleType === 'daily' ? dailyTimeHHMM : undefined,
        projectId: projectId || undefined,
        workflowId: workflowId || undefined,
        supervisorProfileId: supervisorProfileId || undefined,
        targetProfileId: targetProfileId || undefined,
        goalTitle: goalTitle.trim(),
        goalDescription: goalDescription.trim(),
        acceptanceCriteria: splitLineList(acceptanceText),
        overlapPolicy,
        active: true,
      };
      await window.aiMansion.org.saveSchedule(payload);
      await onRefresh();
      onNotification(editingId ? 'Agendamento atualizado.' : 'Agendamento criado.', 'success');
      resetForm();
    } catch (error) {
      onNotification(
        error instanceof Error ? error.message : 'Erro ao salvar agendamento',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTriggerNow = async (s: WorkSchedule) => {
    try {
      const rec = await window.aiMansion.org.triggerSchedule(s.id);
      await onRefresh();
      onNotification(
        `Disparo (${rec.status}): ${rec.message ?? 'Executado'}`,
        rec.status === 'triggered' ? 'success' : 'warning'
      );
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao executar ciclo', 'error');
    }
  };

  const handleToggle = async (s: WorkSchedule) => {
    await window.aiMansion.org.setScheduleActive(s.id, !s.active);
    await onRefresh();
  };

  const handleDelete = async (s: WorkSchedule) => {
    await window.aiMansion.org.deleteSchedule(s.id);
    await onRefresh();
    if (editingId === s.id) resetForm();
  };

  const metricCards: Array<{
    label: string;
    value: number;
    tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral';
  }> = [
    { label: 'Perfis Disponíveis', value: m.availableProfiles, tone: 'success' },
    { label: 'Ocupados', value: m.busyProfiles, tone: 'info' },
    { label: 'Indisponíveis', value: m.unavailableProfiles, tone: 'neutral' },
    { label: 'Em Execução', value: m.runningTasks, tone: 'info' },
    { label: 'Bloqueadas / Deps', value: m.blockedTasks, tone: 'warning' },
    { label: 'Aguardando Revisão', value: m.pendingReviews, tone: 'warning' },
    { label: 'Interrompidas', value: m.interruptedWorkflows, tone: 'danger' },
    { label: 'Falhas / Escaladas', value: m.escalatedOrFailed, tone: 'danger' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: 8,
        }}
      >
        {metricCards.map(card => (
          <div key={card.label} style={orgPanelStyles.card}>
            <div style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>{card.label}</div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginTop: 4,
              }}
            >
              <strong style={{ fontSize: 20, color: 'var(--color-text-primary)' }}>{card.value}</strong>
              <span style={badgeStyle(card.tone)}>{card.tone}</span>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr', gap: 12 }}>
        <form onSubmit={e => void handleSave(e)} style={orgPanelStyles.card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
              {editingId ? 'Editar Agendamento Contínuo' : 'Novo Agendamento Autônomo'}
            </strong>
            {editingId && (
              <button type="button" onClick={resetForm} style={orgPanelStyles.secondaryButton}>
                Cancelar
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={orgPanelStyles.label}>Nome *</label>
                <input
                  style={orgPanelStyles.input}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="Ex.: Pauta Diária de Conteúdo"
                />
              </div>
              <div>
                <label style={orgPanelStyles.label}>Tipo</label>
                <select
                  style={orgPanelStyles.input}
                  value={scheduleType}
                  onChange={e => setScheduleType(e.target.value as ScheduleType)}
                >
                  <option value="interval">Intervalo contínuo</option>
                  <option value="daily">Diário (HH:MM)</option>
                  <option value="once">Execução única</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {scheduleType === 'interval' ? (
                <div>
                  <label style={orgPanelStyles.label}>Intervalo (segundos)</label>
                  <input
                    type="number"
                    min={5}
                    style={orgPanelStyles.input}
                    value={intervalSeconds}
                    onChange={e => setIntervalSeconds(e.target.value)}
                  />
                </div>
              ) : scheduleType === 'daily' ? (
                <div>
                  <label style={orgPanelStyles.label}>Horário Diário (HH:MM)</label>
                  <input
                    style={orgPanelStyles.input}
                    value={dailyTimeHHMM}
                    onChange={e => setDailyTimeHHMM(e.target.value)}
                    placeholder="09:00"
                  />
                </div>
              ) : (
                <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', paddingTop: 18 }}>
                  Dispara imediatamente no próximo ciclo
                </div>
              )}

              <div>
                <label style={orgPanelStyles.label}>Política de Sobreposição</label>
                <select
                  style={orgPanelStyles.input}
                  value={overlapPolicy}
                  onChange={e => setOverlapPolicy(e.target.value as ScheduleOverlapPolicy)}
                >
                  <option value="skip_if_running">Pular se execução ativa</option>
                  <option value="queue">Enfileirar nova execução</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={orgPanelStyles.label}>Projeto Alvo (opcional)</label>
                <select
                  style={orgPanelStyles.input}
                  value={projectId}
                  onChange={e => setProjectId(e.target.value)}
                >
                  <option value="">(Usar workflow ou objetivo direto)</option>
                  {snapshot.projects.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={orgPanelStyles.label}>Workflow (opcional)</label>
                <select
                  style={orgPanelStyles.input}
                  value={workflowId}
                  onChange={e => setWorkflowId(e.target.value)}
                >
                  <option value="">(Nenhum / Planejar objetivo)</option>
                  {snapshot.workflows.map(w => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={orgPanelStyles.label}>Supervisor</label>
                <select
                  style={orgPanelStyles.input}
                  value={supervisorProfileId}
                  onChange={e => setSupervisorProfileId(e.target.value)}
                >
                  <option value="">(Padrão / Hermes)</option>
                  {snapshot.agentProfiles.map(a => (
                    <option key={a.profile.id} value={a.profile.id}>
                      {a.profile.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={orgPanelStyles.label}>Agente Alvo</label>
                <select
                  style={orgPanelStyles.input}
                  value={targetProfileId}
                  onChange={e => setTargetProfileId(e.target.value)}
                >
                  <option value="">(Seleção automática)</option>
                  {snapshot.agentProfiles.map(a => (
                    <option key={a.profile.id} value={a.profile.id}>
                      {a.profile.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label style={orgPanelStyles.label}>Título do Objetivo Recorrente *</label>
              <input
                style={orgPanelStyles.input}
                value={goalTitle}
                onChange={e => setGoalTitle(e.target.value)}
                placeholder="Ex.: Gerar pauta e resumo diário"
              />
            </div>

            <div>
              <label style={orgPanelStyles.label}>Instruções / Escopo da Rodada</label>
              <textarea
                style={orgPanelStyles.textarea}
                rows={2}
                value={goalDescription}
                onChange={e => setGoalDescription(e.target.value)}
              />
            </div>

            <button type="submit" disabled={saving} style={orgPanelStyles.primaryButton}>
              {saving ? 'Salvando...' : editingId ? 'Salvar Agendamento' : 'Criar Agendamento'}
            </button>
          </div>
        </form>

        <div style={{ ...orgPanelStyles.card, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
            Agendamentos & Histórico Contínuo ({snapshot.schedules.length})
          </strong>

          <div
            style={{
              maxHeight: 210,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            {snapshot.schedules.map(s => (
              <div
                key={s.id}
                style={{
                  background: 'var(--color-surface-secondary)',
                  borderRadius: 8,
                  padding: 9,
                  fontSize: 11,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 6,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <strong style={{ color: 'var(--color-text-primary)', fontSize: 12 }}>{s.name}</strong>
                    <span
                      style={{ ...badgeStyle(s.active ? 'success' : 'neutral'), marginLeft: 6 }}
                    >
                      {s.active ? s.scheduleType : 'pausado'}
                    </span>
                    <span style={{ ...badgeStyle('info'), marginLeft: 4 }}>{s.runCount}x</span>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      onClick={() => void handleTriggerNow(s)}
                      style={orgPanelStyles.successButton}
                    >
                      Executar Agora
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggle(s)}
                      style={orgPanelStyles.secondaryButton}
                    >
                      {s.active ? 'Pausar' : 'Ativar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => loadForEdit(s)}
                      style={orgPanelStyles.secondaryButton}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(s)}
                      style={orgPanelStyles.dangerButton}
                    >
                      ×
                    </button>
                  </div>
                </div>
                <div style={{ color: 'var(--color-text-secondary)', marginTop: 4 }}>
                  Próxima: {formatTimestamp(s.nextRunAt)} · Última: {formatTimestamp(s.lastRunAt)} ·
                  Política: {s.overlapPolicy}
                </div>
              </div>
            ))}
          </div>

          <strong style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
            Últimos Disparos ({snapshot.scheduleExecutions.length})
          </strong>
          <div
            style={{
              maxHeight: 170,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {snapshot.scheduleExecutions.slice(0, 20).map(ex => (
              <div
                key={ex.id}
                style={{
                  background: 'var(--surface-input-background)',
                  borderRadius: 6,
                  padding: '5px 8px',
                  fontSize: 11,
                  color: 'var(--color-text-secondary)',
                }}
              >
                <span
                  style={badgeStyle(
                    ex.status === 'triggered'
                      ? 'success'
                      : ex.status === 'skipped_overlap'
                        ? 'warning'
                        : 'danger'
                  )}
                >
                  {ex.status}
                </span>{' '}
                {formatTimestamp(ex.triggeredAt)} — {ex.message}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
