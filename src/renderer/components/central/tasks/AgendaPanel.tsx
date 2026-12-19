import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { AgendaItem, WorkflowAgenda } from '@shared/types';
import { useMansionStore } from '../../../store/useMansionStore';
import { Badge, Button, EmptyState, FormField, PanelCard } from '../../ui';
import './tasks-flow.css';

interface AgendaPanelProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
  onOpenFlow: () => void;
}

const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+':\s*(\w*Error:\s*)?/,
    ''
  );

/** Topics waiting for a Blueprint. The CEO starts the next one when the current ends. */
export const AgendaPanel: React.FC<AgendaPanelProps> = ({ onNotification, onOpenFlow }) => {
  const organization = useMansionStore(s => s.organization);
  const tasks = useMansionStore(s => s.tasks);
  const [agendas, setAgendas] = useState<WorkflowAgenda[]>([]);
  const [workflowId, setWorkflowId] = useState('');
  const [topic, setTopic] = useState('');
  const [briefing, setBriefing] = useState('');
  const [bulk, setBulk] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setAgendas(await window.aiMansion.org.listAgendas());
    } catch (err) {
      onNotification(`Não foi possível abrir a agenda: ${errorText(err)}`, 'error');
    }
  }, [onNotification]);

  // The store refreshes on every orchestration event, so the agenda follows productions live.
  useEffect(() => {
    void load();
  }, [load, organization, tasks]);

  const agenda = useMemo(
    () =>
      agendas.find(a => a.workflowId === workflowId) ??
      agendas.find(a => a.items.some(i => i.status === 'queued' || i.status === 'running')) ??
      agendas.find(a => a.activeRunId) ??
      agendas.find(a => a.workflowActive) ??
      agendas[0],
    [agendas, workflowId]
  );

  const act = async (action: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(true);
    try {
      await action();
      await load();
      if (done) onNotification(done, 'success');
      return true;
    } catch (err) {
      onNotification(errorText(err), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!agenda) {
    return (
      <PanelCard title="Agenda">
        <EmptyState
          icon="tasks"
          title="Nenhum workflow para agendar"
          subtitle="Crie um workflow no Blueprint para montar a agenda dele."
        />
      </PanelCard>
    );
  }

  const org = window.aiMansion.org;
  const queued = agenda.items.filter(i => i.status === 'queued');
  const running = agenda.items.find(i => i.status === 'running');
  const ceo = agenda.ceoName ?? 'O orquestrador';

  const clearForm = (): void => {
    setTopic('');
    setBriefing('');
    setEditingId(null);
  };

  const submit = async (ev: React.FormEvent): Promise<void> => {
    ev.preventDefault();
    // Keeps the queue on this Blueprint even when another one becomes the default choice.
    setWorkflowId(agenda.workflowId);
    const input = { topic: topic.trim(), briefing: briefing.trim() || undefined };
    const items = bulk
      ? topic
          .split('\n')
          .map(line => ({ topic: line.trim() }))
          .filter(i => i.topic)
      : [input];
    const ok = editingId
      ? await act(() => org.updateAgendaItem(editingId, input), 'Tema atualizado.')
      : await act(
          () => org.addAgendaItems(agenda.workflowId, items),
          items.length > 1 ? `${items.length} temas na agenda.` : 'Tema na agenda.'
        );
    if (ok) clearForm();
  };

  const edit = (item: AgendaItem): void => {
    setBulk(false);
    setEditingId(item.id);
    setTopic(item.topic);
    setBriefing(item.briefing);
  };

  return (
    <>
      <PanelCard
        title="Agenda de temas"
        subtitle={
          agenda.enabled
            ? `${ceo} inicia o próximo tema assim que o Blueprint fica livre.`
            : 'Agenda pausada: nada começa sozinho.'
        }
        right={
          <div style={{ display: 'flex', gap: 8 }}>
            {!agenda.enabled && queued.length > 0 && !agenda.activeRunId && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void act(() => org.startNextAgendaItem(agenda.workflowId))}
              >
                Rodar só o próximo
              </Button>
            )}
            <Button
              size="sm"
              variant={agenda.enabled ? 'secondary' : 'primary'}
              disabled={busy}
              onClick={() =>
                void act(() => org.setAgendaEnabled(agenda.workflowId, !agenda.enabled))
              }
            >
              {agenda.enabled ? 'Pausar agenda' : 'Iniciar agenda'}
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <select
            className="mansion-select"
            style={{ width: 'auto', minWidth: 260 }}
            aria-label="Blueprint da agenda"
            value={agenda.workflowId}
            onChange={e => {
              setWorkflowId(e.target.value);
              clearForm();
            }}
          >
            {agendas.map(a => (
              <option key={a.workflowId} value={a.workflowId}>
                {a.workflowName}
                {a.workflowActive ? '' : ' (desativado)'}
              </option>
            ))}
          </select>
          {agenda.activeRunId ? (
            <>
              <Badge tone="info">Em produção</Badge>
              <Button size="sm" variant="ghost" onClick={onOpenFlow}>
                {running ? running.topic : 'Ver produção atual'}
              </Button>
            </>
          ) : (
            <Badge tone="success">Blueprint livre</Badge>
          )}
        </div>
        {agenda.pausedReason && (
          <div className="tf-notice" role="status">
            {agenda.pausedReason} Confira no histórico e clique em Iniciar agenda para continuar.
          </div>
        )}
      </PanelCard>

      <PanelCard title={`Na fila (${queued.length})`}>
        {queued.length === 0 ? (
          <EmptyState
            icon="tasks"
            title="Nenhum tema na fila"
            subtitle="Adicione abaixo os temas de vídeo que vocês já escolheram."
          />
        ) : (
          <div className="tf-list">
            {queued.map((item, i) => (
              <div key={item.id} className="tf-row">
                <Badge tone={i === 0 ? 'gold' : 'neutral'}>{i === 0 ? 'Próximo' : i + 1}</Badge>
                <div className="tf-row__main">
                  <strong>{item.topic}</strong>
                  {item.briefing && <span>{item.briefing}</span>}
                </div>
                <div className="tf-row__actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Subir ${item.topic}`}
                    disabled={busy || i === 0}
                    onClick={() => void act(() => org.moveAgendaItem(item.id, 'up'))}
                  >
                    ↑
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Descer ${item.topic}`}
                    disabled={busy || i === queued.length - 1}
                    onClick={() => void act(() => org.moveAgendaItem(item.id, 'down'))}
                  >
                    ↓
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => edit(item)}>
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        await org.removeAgendaItem(item.id);
                        if (editingId === item.id) clearForm();
                      })
                    }
                  >
                    Remover
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </PanelCard>

      <PanelCard
        title={editingId ? 'Editar tema' : 'Adicionar tema'}
        right={
          editingId ? undefined : (
            <Button size="sm" variant="ghost" onClick={() => setBulk(v => !v)}>
              {bulk ? 'Adicionar um com briefing' : 'Adicionar vários de uma vez'}
            </Button>
          )
        }
      >
        <form
          onSubmit={ev => void submit(ev)}
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          {bulk ? (
            <FormField label="Temas, um por linha">
              <textarea
                className="mansion-textarea"
                rows={5}
                value={topic}
                onChange={e => setTopic(e.target.value)}
                required
              />
            </FormField>
          ) : (
            <>
              <FormField label="Tema do vídeo">
                <input
                  className="mansion-input"
                  maxLength={160}
                  value={topic}
                  placeholder="Ex.: O homem que vendeu a Torre Eiffel duas vezes"
                  onChange={e => setTopic(e.target.value)}
                  required
                />
              </FormField>
              <FormField label="Briefing (opcional)">
                <textarea
                  className="mansion-textarea"
                  rows={4}
                  maxLength={7000}
                  value={briefing}
                  placeholder="Gancho, tom, o que não pode faltar, o que evitar"
                  onChange={e => setBriefing(e.target.value)}
                />
              </FormField>
            </>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            {editingId && (
              <Button size="sm" onClick={clearForm}>
                Cancelar
              </Button>
            )}
            <Button type="submit" size="sm" variant="primary" disabled={busy || !topic.trim()}>
              {editingId ? 'Salvar tema' : 'Adicionar à agenda'}
            </Button>
          </div>
        </form>
      </PanelCard>
    </>
  );
};
