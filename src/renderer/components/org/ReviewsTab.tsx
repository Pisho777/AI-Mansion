import React, { useState } from 'react';
import type {
  OrganizationMonitoringSnapshot,
  ReviewIssue,
  ReviewIssueSeverity,
  Task,
} from '@shared/types';
import { badgeStyle, formatTimestamp, orgPanelStyles } from './OrgSharedStyles';

interface ReviewsTabProps {
  snapshot: OrganizationMonitoringSnapshot;
  tasks: Task[];
  onRefresh: () => Promise<void>;
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const ReviewsTab: React.FC<ReviewsTabProps> = ({
  snapshot,
  tasks,
  onRefresh,
  onNotification,
}) => {
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [decision, setDecision] = useState<'approve' | 'request_revision' | 'reject' | 'escalate'>(
    'approve'
  );
  const [summary, setSummary] = useState('');
  const [justification, setJustification] = useState('');
  const [nextAssignee, setNextAssignee] = useState('');
  const [issueSeverity, setIssueSeverity] = useState<ReviewIssueSeverity>('high');
  const [issueDescription, setIssueDescription] = useState('');
  const [issueRequiredChange, setIssueRequiredChange] = useState('');
  const [draftIssues, setDraftIssues] = useState<ReviewIssue[]>([]);
  const [reassignTargetByTask, setReassignTargetByTask] = useState<Record<string, string>>({});

  const orgOrReviewTasks = tasks.filter(
    t =>
      Boolean(t.workflowRunId ?? t.projectId ?? t.assigneeProfileId) ||
      t.status === 'waiting_approval' ||
      t.reviewStatus === 'escalated' ||
      t.status === 'rejected'
  );

  const attentionTasks = orgOrReviewTasks.filter(
    t =>
      t.status === 'waiting_approval' ||
      t.status === 'failed' ||
      t.status === 'rejected' ||
      t.status === 'paused' ||
      t.reviewStatus === 'escalated' ||
      t.reviewStatus === 'revision_requested'
  );

  const interruptedRuns = Array.from(
    new Set(
      tasks
        .filter(t => t.workflowRunId && (t.status === 'paused' || t.status === 'failed'))
        .map(t => t.workflowRunId!)
    )
  );

  const handleSubmitMasterReview = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = selectedTaskId || attentionTasks[0]?.id;
    if (!targetId) {
      onNotification('Selecione uma tarefa para avaliar.', 'warning');
      return;
    }
    if (!summary.trim()) {
      onNotification('Informe um resumo para a decisão do Master.', 'warning');
      return;
    }
    if (decision === 'reject' && justification.trim().length < 3) {
      onNotification('Justificativa explícita é obrigatória ao rejeitar uma entrega.', 'warning');
      return;
    }
    try {
      await window.aiMansion.org.submitMasterReview({
        taskId: targetId,
        decision,
        summary: summary.trim(),
        justification: justification.trim() || undefined,
        issues: draftIssues.length > 0 ? draftIssues : undefined,
        nextAssignee: nextAssignee.trim() || undefined,
      });
      await onRefresh();
      setSummary('');
      setJustification('');
      setNextAssignee('');
      setDraftIssues([]);
      onNotification('Decisão formal do Master registrada.', 'success');
    } catch (error) {
      onNotification(
        error instanceof Error ? error.message : 'Erro ao registrar decisão do Master',
        'error'
      );
    }
  };

  const handlePause = async (taskId: string) => {
    await window.aiMansion.org.pauseTask(taskId);
    await onRefresh();
  };

  const handleResumeTask = async (taskId: string) => {
    await window.aiMansion.org.resumeTask(taskId);
    await onRefresh();
  };

  const handleReassignProfile = async (taskId: string) => {
    const profileId = reassignTargetByTask[taskId];
    if (!profileId) {
      onNotification('Escolha o perfil organizacional destino.', 'warning');
      return;
    }
    try {
      await window.aiMansion.org.reassignTaskProfile(taskId, profileId);
      await onRefresh();
      onNotification('Etapa reatribuída preservando handoffs e histórico.', 'success');
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha na reatribuição', 'error');
    }
  };

  const handleResumeWorkflow = async (runId: string) => {
    try {
      const resumed = await window.aiMansion.org.resumeWorkflow(runId);
      await onRefresh();
      onNotification(`Workflow retomado (${resumed.length} etapa(s) reativada(s)).`, 'success');
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao retomar workflow', 'error');
    }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: 12 }}>
      <form onSubmit={e => void handleSubmitMasterReview(e)} style={orgPanelStyles.card}>
        <strong style={{ fontSize: 13, color: 'var(--color-text-primary)', display: 'block', marginBottom: 8 }}>
          Avaliação / Intervenção do Master
        </strong>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div>
            <label style={orgPanelStyles.label}>Tarefa / Entrega Alvo</label>
            <select
              style={orgPanelStyles.input}
              value={selectedTaskId || (attentionTasks[0]?.id ?? '')}
              onChange={e => setSelectedTaskId(e.target.value)}
            >
              <option value="">Selecione uma tarefa...</option>
              {orgOrReviewTasks.map(t => (
                <option key={t.id} value={t.id}>
                  [{t.status}/{t.reviewStatus ?? 'sem_rev'}] {t.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={orgPanelStyles.label}>Decisão Formal</label>
            <select
              style={orgPanelStyles.input}
              value={decision}
              onChange={e =>
                setDecision(
                  e.target.value as 'approve' | 'request_revision' | 'reject' | 'escalate'
                )
              }
            >
              <option value="approve">Aprovar e avançar downstream</option>
              <option value="request_revision">Solicitar revisão / correção</option>
              <option value="reject">Rejeitar definitivamente (exige justificativa)</option>
              <option value="escalate">Manter escalada / bloqueada</option>
            </select>
          </div>

          <div>
            <label style={orgPanelStyles.label}>Parecer / Instruções *</label>
            <textarea
              style={orgPanelStyles.textarea}
              rows={3}
              value={summary}
              onChange={e => setSummary(e.target.value)}
              placeholder="Resumo objetivo da aprovação ou do ajuste necessário..."
            />
          </div>

          <div>
            <label style={orgPanelStyles.label}>
              Justificativa explícita{' '}
              {decision === 'reject' ? '(Obrigatória para rejeição)' : '(Opcional)'}
            </label>
            <textarea
              style={orgPanelStyles.textarea}
              rows={2}
              value={justification}
              onChange={e => setJustification(e.target.value)}
              placeholder="Motivo detalhado registrado no histórico permanente..."
            />
          </div>

          {decision === 'request_revision' && (
            <div
              style={{
                padding: 8,
                borderRadius: 6,
                background: 'var(--surface-input-background)',
                border: '1px solid var(--color-border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div>
                <label style={orgPanelStyles.label}>
                  Etapa/Agente destino da revisão (opcional)
                </label>
                <input
                  style={orgPanelStyles.input}
                  value={nextAssignee}
                  onChange={e => setNextAssignee(e.target.value)}
                  placeholder="stepKey, perfil ou adaptador (ex.: etapa_1)"
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr', gap: 6 }}>
                <select
                  style={orgPanelStyles.input}
                  value={issueSeverity}
                  onChange={e => setIssueSeverity(e.target.value as ReviewIssueSeverity)}
                >
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="high">high</option>
                  <option value="critical">critical</option>
                </select>
                <input
                  style={orgPanelStyles.input}
                  value={issueDescription}
                  onChange={e => setIssueDescription(e.target.value)}
                  placeholder="Problema identificado..."
                />
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  style={{ ...orgPanelStyles.input, flex: 1 }}
                  value={issueRequiredChange}
                  onChange={e => setIssueRequiredChange(e.target.value)}
                  placeholder="Correção obrigatória..."
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!issueDescription.trim() || !issueRequiredChange.trim()) return;
                    setDraftIssues(prev => [
                      ...prev,
                      {
                        severity: issueSeverity,
                        description: issueDescription.trim(),
                        requiredChange: issueRequiredChange.trim(),
                      },
                    ]);
                    setIssueDescription('');
                    setIssueRequiredChange('');
                  }}
                  style={orgPanelStyles.secondaryButton}
                >
                  + Problema
                </button>
              </div>
              {draftIssues.length > 0 && (
                <div style={{ fontSize: 11, color: 'var(--color-status-warning)' }}>
                  {draftIssues.map((iss, idx) => (
                    <div key={idx}>
                      • [{iss.severity}] {iss.description} -&gt; {iss.requiredChange}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <button type="submit" style={orgPanelStyles.primaryButton}>
            Registrar Decisão do Master
          </button>
        </div>

        {interruptedRuns.length > 0 && (
          <div
            style={{ marginTop: 14, borderTop: '1px solid var(--color-border-subtle)', paddingTop: 10 }}
          >
            <strong style={{ fontSize: 12, color: 'var(--color-status-warning)', display: 'block', marginBottom: 6 }}>
              Workflows Interrompidos / Pausados ({interruptedRuns.length})
            </strong>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {interruptedRuns.map(runId => (
                <div
                  key={runId}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 11,
                  }}
                >
                  <code>{runId.slice(0, 14)}...</code>
                  <button
                    type="button"
                    onClick={() => void handleResumeWorkflow(runId)}
                    style={orgPanelStyles.warningButton}
                  >
                    Retomar Workflow
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </form>

      <div style={{ ...orgPanelStyles.card, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
          Fila de Revisão, Entregáveis & Controle Operacional ({attentionTasks.length} pendente(s))
        </strong>

        <div
          style={{
            maxHeight: 280,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {orgOrReviewTasks.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
              Nenhuma tarefa organizacional ainda.
            </div>
          ) : (
            orgOrReviewTasks.map(t => {
              const latestVer = snapshot.deliverables.find(d => d.taskId === t.id);
              const tone =
                t.status === 'completed'
                  ? 'success'
                  : t.status === 'waiting_approval' || t.reviewStatus === 'escalated'
                    ? 'warning'
                    : t.status === 'failed' || t.status === 'rejected'
                      ? 'danger'
                      : 'info';

              return (
                <div
                  key={t.id}
                  style={{
                    background: 'var(--color-surface-secondary)',
                    border: '1px solid var(--color-border-subtle)',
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
                    }}
                  >
                    <div>
                      <strong style={{ color: 'var(--color-text-primary)', fontSize: 12 }}>{t.title}</strong>
                      <span style={{ ...badgeStyle(tone), marginLeft: 6 }}>{t.status}</span>
                      {t.reviewStatus && (
                        <span style={{ ...badgeStyle('neutral'), marginLeft: 4 }}>
                          {t.reviewStatus}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {t.status !== 'paused' && t.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => void handlePause(t.id)}
                          style={orgPanelStyles.secondaryButton}
                        >
                          Pausar
                        </button>
                      )}
                      {t.status === 'paused' && (
                        <button
                          type="button"
                          onClick={() => void handleResumeTask(t.id)}
                          style={orgPanelStyles.successButton}
                        >
                          Retomar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedTaskId(t.id)}
                        style={orgPanelStyles.secondaryButton}
                      >
                        Avaliar
                      </button>
                    </div>
                  </div>

                  {latestVer && (
                    <div style={{ color: 'var(--color-text-secondary)', marginTop: 4 }}>
                      Última entrega v{latestVer.version}:{' '}
                      {latestVer.summary ?? latestVer.output.slice(0, 140)}
                    </div>
                  )}

                  {t.status !== 'completed' && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 6, alignItems: 'center' }}>
                      <select
                        style={{ ...orgPanelStyles.input, flex: 1, padding: '3px 6px' }}
                        value={reassignTargetByTask[t.id] ?? ''}
                        onChange={e =>
                          setReassignTargetByTask(prev => ({
                            ...prev,
                            [t.id]: e.target.value,
                          }))
                        }
                      >
                        <option value="">Reatribuir para perfil...</option>
                        {snapshot.agentProfiles.map(a => (
                          <option key={a.profile.id} value={a.profile.id}>
                            {a.profile.name} ({a.effectiveAvailability})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleReassignProfile(t.id)}
                        style={orgPanelStyles.secondaryButton}
                      >
                        Reatribuir
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <strong style={{ fontSize: 12, color: 'var(--color-text-primary)', marginTop: 4 }}>
          Histórico de Decisões & Problemas Estruturados ({snapshot.reviews.length})
        </strong>
        <div
          style={{
            maxHeight: 190,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {snapshot.reviews.slice(0, 20).map(rev => (
            <div
              key={rev.id}
              style={{
                background: 'var(--surface-input-background)',
                borderRadius: 6,
                padding: '6px 8px',
                fontSize: 11,
                color: 'var(--color-text-secondary)',
              }}
            >
              <div>
                <span
                  style={badgeStyle(
                    rev.decision === 'approved'
                      ? 'success'
                      : rev.decision === 'rejected'
                        ? 'danger'
                        : 'warning'
                  )}
                >
                  {rev.decision}
                </span>{' '}
                <strong>{rev.reviewerType}</strong> (
                {rev.reviewerProfileId ?? rev.reviewerAdapterId}) · {formatTimestamp(rev.createdAt)}
              </div>
              <div style={{ marginTop: 3 }}>{rev.summary}</div>
              {rev.justification && (
                <div style={{ color: 'var(--color-status-error)', marginTop: 2 }}>
                  Justificativa: {rev.justification}
                </div>
              )}
              {rev.issues.length > 0 && (
                <div style={{ color: 'var(--color-status-warning)', marginTop: 3 }}>
                  {rev.issues.map((iss, idx) => (
                    <div key={idx}>
                      • [{iss.severity}] {iss.description} -&gt; {iss.requiredChange}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
