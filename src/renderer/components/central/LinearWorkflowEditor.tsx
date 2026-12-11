import React, { useEffect, useState } from 'react';
import type {
  OrganizationMonitoringSnapshot,
  Project,
  ProjectRunStartResult,
  ReviewDecision,
  WorkflowDefinition,
} from '@shared/types';
import { Badge, Button, FormField, PanelCard } from '../ui';
import {
  buildLinearWorkflowInput,
  emptyLinearDraft,
  linearDraftFromWorkflow,
  splitLines,
  validateLinearWorkflow,
  type LinearStepDraft,
  type LinearWorkflowDraft,
} from './team-workflow-model';

type Notify = (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;

interface Props {
  snapshot: OrganizationMonitoringSnapshot;
  onRefresh: () => Promise<void>;
  onNotification: Notify;
}

const DECISION_LABEL: Record<string, { label: string; tone: 'success' | 'danger' | 'warning' }> = {
  approved: { label: 'Aceito', tone: 'success' },
  rejected: { label: 'Recusado', tone: 'danger' },
  revision_requested: { label: 'Revisão pedida', tone: 'warning' },
  escalated: { label: 'Escalado ao Master', tone: 'warning' },
};

/**
 * Linear workflow builder (contract §3): AI X finishes -> passes to AI Y -> ... -> final AI accepts
 * or refuses. Saved through `org.saveWorkflow`; run through `org.startProjectWorkflow`.
 */
export const LinearWorkflowEditor: React.FC<Props> = ({ snapshot, onRefresh, onNotification }) => {
  const [draft, setDraft] = useState<LinearWorkflowDraft>(emptyLinearDraft);
  const [criteriaText, setCriteriaText] = useState('');
  const [saving, setSaving] = useState(false);

  const [runWorkflowId, setRunWorkflowId] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [objective, setObjective] = useState('');
  const [running, setRunning] = useState(false);
  const [lastRun, setLastRun] = useState<ProjectRunStartResult | null>(null);
  const [reviews, setReviews] = useState<ReviewDecision[]>([]);

  const profiles = snapshot.agentProfiles.filter(a => a.profile.active);
  const profileName = (id?: string) =>
    snapshot.agentProfiles.find(a => a.profile.id === id)?.profile.name ?? '—';

  useEffect(() => {
    void window.aiMansion.org
      .listProjects()
      .then(setProjects)
      .catch(() => undefined);
  }, [snapshot.projects.length]);

  const updateStep = (idx: number, patch: Partial<LinearStepDraft>) =>
    setDraft(prev => ({
      ...prev,
      steps: prev.steps.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    }));

  const moveStep = (idx: number, delta: -1 | 1) =>
    setDraft(prev => {
      const target = idx + delta;
      if (target < 0 || target >= prev.steps.length) return prev;
      const steps = [...prev.steps];
      [steps[idx], steps[target]] = [steps[target]!, steps[idx]!];
      return { ...prev, steps };
    });

  const reset = () => {
    setDraft(emptyLinearDraft());
    setCriteriaText('');
  };

  const loadForEdit = (wf: WorkflowDefinition) => {
    const loaded = linearDraftFromWorkflow(wf);
    if (!loaded) {
      onNotification(
        'Este workflow tem ramificações ou cargos; edite-o em Organização → Workflows (DAG).',
        'info'
      );
      return;
    }
    setDraft(loaded);
    setCriteriaText(loaded.reviewer.acceptanceCriteria.join('\n'));
  };

  const save = async () => {
    const withCriteria: LinearWorkflowDraft = {
      ...draft,
      reviewer: { ...draft.reviewer, acceptanceCriteria: splitLines(criteriaText) },
    };
    const errors = validateLinearWorkflow(withCriteria);
    if (errors.length > 0) {
      onNotification(errors.join(' '), 'warning');
      return;
    }
    setSaving(true);
    try {
      const saved = await window.aiMansion.org.saveWorkflow(buildLinearWorkflowInput(withCriteria));
      await onRefresh();
      setRunWorkflowId(saved.id);
      onNotification(`Workflow "${saved.name}" salvo (v${saved.currentVersion}).`, 'success');
      reset();
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao salvar workflow', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (wf: WorkflowDefinition) => {
    try {
      await window.aiMansion.org.setWorkflowActive(wf.id, !wf.active);
      await onRefresh();
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao alterar', 'error');
    }
  };

  const run = async () => {
    const wf = snapshot.workflows.find(w => w.id === runWorkflowId);
    if (!wf) {
      onNotification('Escolha o workflow a executar.', 'warning');
      return;
    }
    if (!projectId && !objective.trim()) {
      onNotification('Escolha um projeto ou descreva o objetivo.', 'warning');
      return;
    }
    setRunning(true);
    try {
      let targetProjectId = projectId;
      if (!targetProjectId) {
        const project = await window.aiMansion.org.saveProject({
          name: `${wf.name} — ${new Date().toLocaleString('pt-BR')}`.slice(0, 160),
          objective: objective.trim(),
          workflowId: wf.id,
        });
        targetProjectId = project.id;
      }
      const result = await window.aiMansion.org.startProjectWorkflow({
        projectId: targetProjectId,
        workflowId: wf.id,
        objectiveOverride: objective.trim() || undefined,
      });
      setLastRun(result);
      setReviews([]);
      await onRefresh();
      onNotification(
        `Workflow iniciado: ${result.tasks.length} etapa(s) na fila de ${wf.name}.`,
        'success'
      );
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao executar', 'error');
    } finally {
      setRunning(false);
    }
  };

  const refreshReviews = async () => {
    if (!lastRun) return;
    try {
      setReviews(await window.aiMansion.org.listReviews({ workflowRunId: lastRun.workflowRunId }));
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao ler revisões', 'error');
    }
  };

  const agentSelect = (value: string, onChange: (v: string) => void, label: string) => (
    <select
      className="mansion-select"
      value={value}
      onChange={e => onChange(e.target.value)}
      aria-label={label}
    >
      <option value="">(Escolha a IA)</option>
      {profiles.map(a => (
        <option key={a.profile.id} value={a.profile.id}>
          {a.profile.name}
          {a.roleName ? ` — ${a.roleName}` : ''}
          {a.providerHealthy ? '' : ' (provedor desconectado)'}
        </option>
      ))}
    </select>
  );

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 14 }}>
      <PanelCard
        title={draft.id ? 'Editar workflow' : 'Novo workflow'}
        subtitle="Cada IA termina e passa para a próxima. A última aceita ou recusa a entrega."
        right={
          draft.id ? (
            <Button size="sm" onClick={reset}>
              Cancelar edição
            </Button>
          ) : undefined
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 110px', gap: 8 }}>
            <FormField label="Nome">
              <input
                className="mansion-input"
                value={draft.name}
                placeholder="Ex.: Feature com revisão"
                onChange={e => setDraft(prev => ({ ...prev, name: e.target.value }))}
              />
            </FormField>
            <FormField label="Descrição">
              <input
                className="mansion-input"
                value={draft.description}
                onChange={e => setDraft(prev => ({ ...prev, description: e.target.value }))}
              />
            </FormField>
            <FormField label="Máx. revisões">
              <input
                className="mansion-input"
                type="number"
                min={0}
                max={10}
                value={draft.maxRevisions}
                onChange={e =>
                  setDraft(prev => ({ ...prev, maxRevisions: Number(e.target.value) || 0 }))
                }
              />
            </FormField>
          </div>

          <div className="mansion-chain">
            {draft.steps.map((step, idx) => (
              <React.Fragment key={idx}>
                <div className="mansion-chain__step">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <Badge tone="info">Etapa {idx + 1}</Badge>
                    <span style={{ display: 'flex', gap: 4 }}>
                      <Button size="sm" variant="ghost" onClick={() => moveStep(idx, -1)}>
                        ↑
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => moveStep(idx, 1)}>
                        ↓
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={draft.steps.length <= 1}
                        onClick={() =>
                          setDraft(prev => ({
                            ...prev,
                            steps: prev.steps.filter((_s, i) => i !== idx),
                          }))
                        }
                      >
                        Remover
                      </Button>
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <input
                      className="mansion-input"
                      value={step.name}
                      placeholder="O que esta etapa faz"
                      aria-label={`Nome da etapa ${idx + 1}`}
                      onChange={e => updateStep(idx, { name: e.target.value })}
                    />
                    {agentSelect(
                      step.agentProfileId,
                      v => updateStep(idx, { agentProfileId: v }),
                      `IA da etapa ${idx + 1}`
                    )}
                  </div>
                  <textarea
                    className="mansion-textarea"
                    rows={2}
                    value={step.instructions}
                    placeholder="Instruções para esta IA (opcional)"
                    onChange={e => updateStep(idx, { instructions: e.target.value })}
                  />
                </div>
                <div className="mansion-chain__arrow">▼ entrega para</div>
              </React.Fragment>
            ))}
            <Button
              size="sm"
              onClick={() =>
                setDraft(prev => ({
                  ...prev,
                  steps: [...prev.steps, { name: '', agentProfileId: '', instructions: '' }],
                }))
              }
              style={{ alignSelf: 'center', marginBottom: 8 }}
            >
              + Adicionar etapa
            </Button>
            <div className="mansion-chain__step mansion-chain__step--final">
              <Badge tone="gold">IA final — aceita ou recusa</Badge>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <input
                  className="mansion-input"
                  value={draft.reviewer.name}
                  aria-label="Nome da etapa final"
                  onChange={e =>
                    setDraft(prev => ({
                      ...prev,
                      reviewer: { ...prev.reviewer, name: e.target.value },
                    }))
                  }
                />
                {agentSelect(
                  draft.reviewer.agentProfileId,
                  v =>
                    setDraft(prev => ({
                      ...prev,
                      reviewer: { ...prev.reviewer, agentProfileId: v },
                    })),
                  'IA final'
                )}
              </div>
              <textarea
                className="mansion-textarea"
                rows={2}
                value={draft.reviewer.instructions}
                onChange={e =>
                  setDraft(prev => ({
                    ...prev,
                    reviewer: { ...prev.reviewer, instructions: e.target.value },
                  }))
                }
              />
              <FormField label="Critérios de aceite (um por linha)">
                <textarea
                  className="mansion-textarea"
                  rows={2}
                  value={criteriaText}
                  placeholder="Ex.: testes passam"
                  onChange={e => setCriteriaText(e.target.value)}
                />
              </FormField>
            </div>
          </div>

          <Button variant="primary" disabled={saving} onClick={() => void save()}>
            {saving ? 'Salvando…' : draft.id ? 'Salvar nova versão' : 'Salvar workflow'}
          </Button>
        </div>
      </PanelCard>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
        <PanelCard title="Workflows" subtitle={`${snapshot.workflows.length} cadastrado(s)`}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {snapshot.workflows.length === 0 && (
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Nenhum workflow ainda. Monte o primeiro ao lado.
              </span>
            )}
            {snapshot.workflows.map(wf => {
              const ordered = [...wf.steps].sort((a, b) => a.orderIndex - b.orderIndex);
              return (
                <div key={wf.id} className="mansion-agent-row" style={{ borderStyle: 'solid' }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 6,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <strong style={{ fontSize: 13 }}>{wf.name}</strong>
                      <Badge tone="info">v{wf.currentVersion}</Badge>
                      <Badge tone={wf.active ? 'success' : 'neutral'}>
                        {wf.active ? 'ativo' : 'inativo'}
                      </Badge>
                    </span>
                    <span style={{ display: 'flex', gap: 4 }}>
                      <Button size="sm" onClick={() => loadForEdit(wf)}>
                        Editar
                      </Button>
                      <Button size="sm" onClick={() => void toggleActive(wf)}>
                        {wf.active ? 'Desativar' : 'Ativar'}
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={!wf.active}
                        onClick={() => setRunWorkflowId(wf.id)}
                      >
                        Executar
                      </Button>
                    </span>
                  </div>
                  <div className="mansion-bot-row__meta" style={{ whiteSpace: 'normal' }}>
                    {ordered
                      .map(
                        s =>
                          `${s.assigneeType === 'agent_profile' ? profileName(s.assigneeProfileId) : 'cargo'}${
                            s.stepType === 'execution' ? '' : ' (decide)'
                          }`
                      )
                      .join('  →  ')}
                  </div>
                </div>
              );
            })}
          </div>
        </PanelCard>

        <PanelCard
          title="Executar workflow"
          subtitle="Cria as tarefas em fila; cada IA recebe a entrega da anterior."
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <FormField label="Workflow">
              <select
                className="mansion-select"
                value={runWorkflowId}
                onChange={e => setRunWorkflowId(e.target.value)}
              >
                <option value="">(Escolha)</option>
                {snapshot.workflows
                  .filter(w => w.active)
                  .map(w => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
              </select>
            </FormField>
            <FormField label="Projeto">
              <select
                className="mansion-select"
                value={projectId}
                onChange={e => setProjectId(e.target.value)}
              >
                <option value="">(Novo projeto com o objetivo abaixo)</option>
                {projects.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Objetivo">
              <textarea
                className="mansion-textarea"
                rows={2}
                value={objective}
                placeholder="O que as IAs devem entregar"
                onChange={e => setObjective(e.target.value)}
              />
            </FormField>
            <Button
              variant="primary"
              disabled={running || !runWorkflowId}
              onClick={() => void run()}
            >
              {running ? 'Iniciando…' : 'Iniciar'}
            </Button>

            {lastRun && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
                <div className="mansion-provider-group__section">Última execução</div>
                {lastRun.tasks.map(task => (
                  <div key={task.id} className="mansion-bot-row__meta">
                    {task.title} · {task.status}
                  </div>
                ))}
                <Button size="sm" onClick={() => void refreshReviews()}>
                  Ver decisão da IA final
                </Button>
                {reviews.map(r => {
                  const d = DECISION_LABEL[r.decision] ?? {
                    label: r.decision,
                    tone: 'warning' as const,
                  };
                  return (
                    <div key={r.id} style={{ fontSize: 12 }}>
                      <Badge tone={d.tone}>{d.label}</Badge> {r.summary}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </PanelCard>
      </div>
    </div>
  );
};
