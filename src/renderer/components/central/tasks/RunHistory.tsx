import React, { useState } from 'react';
import type { WorkflowRun, WorkflowRunPhase } from '@shared/utils/workflow-runs';
import { useMansionStore } from '../../../store/useMansionStore';
import { Badge, Button, EmptyState, PanelCard, type BadgeTone } from '../../ui';
import { RunFlow } from './RunFlow';
import { formatDuration, runTitle } from './run-flow-model';
import './tasks-flow.css';

const RESULT: Record<WorkflowRunPhase, { label: string; tone: BadgeTone }> = {
  active: { label: 'Em andamento', tone: 'info' },
  completed: { label: 'Concluída', tone: 'success' },
  failed: { label: 'Falhou', tone: 'danger' },
  cancelled: { label: 'Cancelada', tone: 'neutral' },
};

interface RunHistoryProps {
  runs: WorkflowRun[];
  onQueueAgain: (run: WorkflowRun) => void;
}

/** Productions that ended. Opening one shows the same flow, with every deliverable. */
export const RunHistory: React.FC<RunHistoryProps> = ({ runs, onQueueAgain }) => {
  const organization = useMansionStore(s => s.organization);
  const [openId, setOpenId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const open = runs.find(r => r.id === openId);
  if (open) {
    return (
      <RunFlow
        run={open}
        right={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Badge tone={RESULT[open.phase].tone}>{RESULT[open.phase].label}</Badge>
            <Button size="sm" onClick={() => onQueueAgain(open)}>
              Pôr na agenda de novo
            </Button>
            <Button size="sm" onClick={() => setOpenId(null)}>
              Voltar ao histórico
            </Button>
          </div>
        }
      />
    );
  }

  const q = search.trim().toLowerCase();
  const shown = [...runs]
    .sort((a, b) => b.endedAt - a.endedAt)
    .filter(r => !q || runTitle(r, organization).toLowerCase().includes(q));

  return (
    <PanelCard
      title={`Histórico (${runs.length})`}
      right={
        <input
          className="mansion-input"
          placeholder="Buscar tema"
          aria-label="Buscar no histórico"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      }
    >
      {shown.length === 0 ? (
        <EmptyState
          icon="tasks"
          title={q ? 'Nada encontrado' : 'Nenhuma produção terminou ainda'}
          subtitle="Quando a última etapa termina, a produção vem para cá e o Blueprint fica livre."
        />
      ) : (
        <div className="tf-list">
          {shown.map(run => (
            <button key={run.id} type="button" className="tf-row" onClick={() => setOpenId(run.id)}>
              <div className="tf-row__main">
                <strong>{runTitle(run, organization)}</strong>
                <span>
                  {organization?.workflows.find(w => w.id === run.workflowId)?.name ?? 'Workflow'} ·{' '}
                  {new Date(run.endedAt).toLocaleString('pt-BR')} ·{' '}
                  {formatDuration(run.endedAt - run.createdAt)} · {run.done} de {run.total} etapas
                </span>
              </div>
              <Badge tone={RESULT[run.phase].tone}>{RESULT[run.phase].label}</Badge>
            </button>
          ))}
        </div>
      )}
    </PanelCard>
  );
};
