/**
 * Control Drawer — AI MANSION
 * Unified desktop side panel for Agents, Tasks, Audit Logs, and Hermes Settings.
 */

import React, { useState } from 'react';
import type { CharacterAccessoryId, CharacterOutfitId, Task } from '@shared/types';
import { PALETTE_PRESETS } from '../visual/character-visuals';
import { useMansionStore } from '../store/useMansionStore';
import { CharacterControlsPanel } from './CharacterControlsPanel';

interface ControlDrawerProps {
  onNotification: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

function getTaskVisualState(
  task: Task,
  tasksById: ReadonlyMap<string, Task>
): { label: string; color: string } {
  if (task.status === 'running') {
    return { label: 'Em execução', color: 'var(--color-status-info)' };
  }
  if (task.status === 'waiting_approval') {
    return { label: 'Aguardando aprovação', color: 'var(--color-status-warning)' };
  }
  if (task.status === 'pending' && task.metadata.inReview === true) {
    return { label: 'Em revisão', color: '#FFCA28' };
  }
  if (task.status === 'cancelled') {
    return { label: 'Cancelado', color: '#9E9E9E' };
  }
  if (task.status === 'completed') {
    return { label: 'Concluído', color: 'var(--color-status-success)' };
  }
  if (task.status === 'failed' && task.metadata.recoveredFromCrash === true) {
    return { label: 'Recuperado após interrupção', color: '#FF7043' };
  }
  const hasFailedBlockedMeta =
    Array.isArray(task.metadata.blockedByDependency) &&
    task.metadata.blockedByDependency.length > 0;
  const waitingOnDeps =
    (task.status === 'pending' || task.status === 'assigned') &&
    task.dependencies.some(depId => tasksById.get(depId)?.status !== 'completed');
  if (hasFailedBlockedMeta || waitingOnDeps) {
    return { label: 'Bloqueado', color: '#FFA726' };
  }
  if (task.status === 'failed' || task.status === 'rejected') {
    return { label: 'Falhou', color: 'var(--color-status-error)' };
  }
  return { label: 'Aguardando agente', color: 'var(--color-accent-primary)' };
}

export const ControlDrawer: React.FC<ControlDrawerProps> = ({ onNotification }) => {
  const activePanel = useMansionStore(s => s.activePanel);
  const setActivePanel = useMansionStore(s => s.setActivePanel);
  const agents = useMansionStore(s => s.agents);
  const agentStatuses = useMansionStore(s => s.agentStatuses);
  const characters = useMansionStore(s => s.characters);
  const tasks = useMansionStore(s => s.tasks);
  const orchestrationStatus = useMansionStore(s => s.orchestrationStatus);
  const orchestrationMessages = useMansionStore(s => s.orchestrationMessages);
  const orchestrationValidations = useMansionStore(s => s.orchestrationValidations);
  const pendingApprovals = useMansionStore(s => s.pendingApprovals);
  const logs = useMansionStore(s => s.logs);
  const refreshAgents = useMansionStore(s => s.refreshAgents);
  const refreshLogs = useMansionStore(s => s.refreshLogs);
  const createTask = useMansionStore(s => s.createTask);
  const submitOrchestrationGoal = useMansionStore(s => s.submitOrchestrationGoal);
  const runTask = useMansionStore(s => s.runTask);
  const reassignTask = useMansionStore(s => s.reassignTask);
  const reviewTask = useMansionStore(s => s.reviewTask);
  const cancelTask = useMansionStore(s => s.cancelTask);
  const createCharacter = useMansionStore(s => s.createCharacter);
  const updateCharacter = useMansionStore(s => s.updateCharacter);
  const deleteCharacter = useMansionStore(s => s.deleteCharacter);
  const reconnectAgent = useMansionStore(s => s.reconnectAgent);
  const openVN = useMansionStore(s => s.openVN);

  const [charName, setCharName] = useState('');
  const [charFunction, setCharFunction] = useState('');
  const [charAgentId, setCharAgentId] = useState('codex');
  const [charModelId, setCharModelId] = useState('');
  const [charWorkstation, setCharWorkstation] = useState('lab_desk_1');
  const [charOutfit, setCharOutfit] = useState<CharacterOutfitId>('tech_lab');
  const [charAccessory, setCharAccessory] = useState<CharacterAccessoryId>('glasses');
  const [charPaletteKey, setCharPaletteKey] = useState<string>('codex');
  const [confirmDeleteCharId, setConfirmDeleteCharId] = useState<string | null>(null);

  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskAssignee, setTaskAssignee] = useState('mock');
  const [goalMode, setGoalMode] = useState(true);
  const [submittingGoal, setSubmittingGoal] = useState(false);

  const [hermesUrl, setHermesUrl] = useState('http://127.0.0.1:8642');
  const [hermesKey, setHermesKey] = useState('');
  const [hermesEnabled, setHermesEnabled] = useState(true);
  const [savingHermes, setSavingHermes] = useState(false);

  const [localProvider, setLocalProvider] = useState<'ollama' | 'lmstudio'>('ollama');
  const [localUrl, setLocalUrl] = useState('http://127.0.0.1:11434');
  const [localModel, setLocalModel] = useState('llama3.2');
  const [localEnabled, setLocalEnabled] = useState(true);
  const [localModels, setLocalModels] = useState<string[]>([]);
  const [savingLocal, setSavingLocal] = useState(false);

  const [codexBinary, setCodexBinary] = useState('');
  const [codexModel, setCodexModel] = useState('gpt-6-luna');
  const [codexEnabled, setCodexEnabled] = useState(false);
  const [savingCodex, setSavingCodex] = useState(false);

  if (activePanel === 'none') {
    return null;
  }

  const handleHealthCheck = async (agentId: string) => {
    const res = (await window.aiMansion.agents.health(agentId)) as {
      healthy: boolean;
      details?: string;
    };
    onNotification(
      `${agentId}: ${res.healthy ? 'Saudável' : 'Indisponível'} (${res.details ?? ''})`,
      res.healthy ? 'success' : 'warning'
    );
    await refreshAgents();
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    await createTask({
      title: taskTitle.trim(),
      description: taskDesc.trim(),
      priority: 'normal',
      assignee: taskAssignee,
    });
    setTaskTitle('');
    setTaskDesc('');
    onNotification('Tarefa criada no SQLite', 'success');
  };

  const handleSaveHermes = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingHermes(true);
    try {
      const res = await window.aiMansion.agents.configureHermes({
        baseURL: hermesUrl,
        apiKey: hermesKey || undefined,
        enabled: hermesEnabled,
      });
      setHermesKey('');
      if (res.success) {
        onNotification('Configuração do Hermes salva com DPAPI', 'success');
        await refreshAgents();
      } else {
        onNotification(res.error ?? 'Falha ao configurar Hermes', 'error');
      }
    } finally {
      setSavingHermes(false);
    }
  };

  return (
    <aside
      style={{
        position: 'fixed',
        top: 68,
        right: 20,
        bottom: 20,
        width: '380px',
        backgroundColor: 'rgba(18, 18, 36, 0.96)',
        border: '1px solid var(--color-border-strong)',
        borderRadius: '12px',
        padding: '16px',
        zIndex: 900,
        display: 'flex',
        flexDirection: 'column',
        color: 'var(--color-text-primary)',
        pointerEvents: 'auto',
        boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '14px',
          paddingBottom: '10px',
          borderBottom: '1px solid var(--color-border-strong)',
        }}
      >
        <strong style={{ fontSize: '1rem', color: 'var(--color-accent-primary)', textTransform: 'uppercase' }}>
          {activePanel === 'agents' && 'Agentes & Personagens'}
          {activePanel === 'tasks' && 'Gerenciador de Tarefas'}
          {activePanel === 'logs' && 'Logs & Auditoria'}
          {activePanel === 'settings' && 'Configurações de Agentes'}
        </strong>
        <button
          type="button"
          onClick={() => setActivePanel('none')}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--color-text-secondary)',
            fontSize: '1.125rem',
            cursor: 'pointer',
          }}
        >
          ✕
        </button>
      </div>

      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        {activePanel === 'agents' && (
          <>
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
              Adaptadores Conectados ({agents.length})
            </div>
            {agents.map(agent => (
              <div
                key={agent.id}
                style={{
                  padding: '10px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--color-surface-elevated)',
                  border: '1px solid var(--color-border-strong)',
                }}
              >
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                >
                  <strong>{agent.name}</strong>
                  <span
                    style={{ fontSize: '0.75rem', color: agent.healthy ? 'var(--color-status-success)' : 'var(--color-status-error)' }}
                  >
                    {agentStatuses[agent.id] ?? agent.status}
                  </span>
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                  ID: {agent.id} {agent.version ? `• v${agent.version}` : ''}
                </div>
                <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => void handleHealthCheck(agent.id)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--color-border-strong)',
                      backgroundColor: 'var(--color-surface-primary)',
                      color: 'var(--color-text-primary)',
                      fontSize: '0.75rem',
                      cursor: 'pointer',
                    }}
                  >
                    Health Check
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void reconnectAgent(agent.id).then(res => {
                        onNotification(
                          res.success && res.healthy
                            ? `${agent.name} reconectado`
                            : `${agent.name}: ${res.error ?? 'falha ao reconectar'}`,
                          res.success && res.healthy ? 'success' : 'warning'
                        );
                      });
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--color-accent-primary)',
                      backgroundColor: 'transparent',
                      color: 'var(--color-accent-primary)',
                      fontSize: '0.75rem',
                      cursor: 'pointer',
                    }}
                  >
                    Reconectar
                  </button>
                  <button
                    type="button"
                    onClick={() => void openVN(agent.id)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: 'var(--color-accent-primary)',
                      color: 'var(--color-text-primary)',
                      fontSize: '0.75rem',
                      cursor: 'pointer',
                    }}
                  >
                    Conversar (VN)
                  </button>
                </div>
              </div>
            ))}

            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginTop: '6px' }}>
              Abrir Aplicações Originais
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              {(
                [
                  { id: 'hermes', label: 'Abrir Hermes' },
                  { id: 'codex', label: 'Abrir Codex' },
                  { id: 'antigravity', label: 'Abrir Antigravity' },
                  { id: 'lmstudio', label: 'Abrir LM Studio' },
                  { id: 'ollama', label: 'Abrir Ollama' },
                  { id: 'claude', label: 'Abrir Claude Code' },
                ] as const
              ).map(appItem => (
                <button
                  key={appItem.id}
                  type="button"
                  onClick={() => {
                    void window.aiMansion.system.openExternalApp(appItem.id).then(res => {
                      if (!res.success) {
                        onNotification(res.error ?? 'Aplicativo não localizado', 'warning');
                      } else {
                        onNotification(`${appItem.label} iniciado`, 'info');
                      }
                    });
                  }}
                  style={{
                    padding: '6px 8px',
                    borderRadius: '6px',
                    border: '1px solid var(--color-border-strong)',
                    backgroundColor: 'var(--color-surface-secondary)',
                    color: 'var(--color-text-primary)',
                    fontSize: '0.75rem',
                    cursor: 'pointer',
                  }}
                >
                  {appItem.label}
                </button>
              ))}
            </div>

            <CharacterControlsPanel characters={characters} onNotification={onNotification} />

            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginTop: '8px' }}>
              Personagens Cadastradas ({characters.length})
            </div>
            {characters.map(c => {
              const linkedAgent = agents.find(a => a.id === c.agentId);
              const linkedStatus = agentStatuses[c.agentId] ?? linkedAgent?.status ?? 'offline';
              const capsSummary = linkedAgent
                ? [
                    linkedAgent.capabilities.streaming ? 'stream' : null,
                    linkedAgent.capabilities.tools ? 'tools' : null,
                    linkedAgent.capabilities.cancellation ? 'cancel' : null,
                    linkedAgent.capabilities.fileOperations ? 'files' : null,
                  ]
                    .filter(Boolean)
                    .join(', ') || 'básico'
                : 'não conectado';

              return (
                <div
                  key={c.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--color-surface-secondary)',
                    border: '1px solid var(--color-surface-elevated)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                        {c.name}{' '}
                        <span style={{ fontSize: '0.7rem', color: '#80DEEA', fontWeight: 400 }}>
                          ({linkedStatus})
                        </span>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)' }}>
                        {c.function} • Estação: {c.workstation}
                      </div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)' }}>
                        Capacidades: {capsSummary}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button
                        type="button"
                        onClick={() => void openVN(c.id)}
                        style={{
                          padding: '4px 8px',
                          borderRadius: '6px',
                          border: '1px solid var(--color-accent-primary)',
                          backgroundColor: 'transparent',
                          color: 'var(--color-accent-primary)',
                          fontSize: '0.72rem',
                          cursor: 'pointer',
                        }}
                      >
                        Abrir VN
                      </button>
                      {characters.length > 1 &&
                        (confirmDeleteCharId === c.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              void deleteCharacter(c.id).then(ok => {
                                setConfirmDeleteCharId(null);
                                onNotification(
                                  ok
                                    ? `${c.name} removida com segurança`
                                    : 'Não é possível remover a última personagem',
                                  ok ? 'info' : 'warning'
                                );
                              });
                            }}
                            style={{
                              padding: '4px 8px',
                              borderRadius: '6px',
                              border: 'none',
                              backgroundColor: 'var(--color-status-error)',
                              color: 'var(--color-text-primary)',
                              fontSize: '0.72rem',
                              cursor: 'pointer',
                            }}
                          >
                            Confirmar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCharId(c.id)}
                            style={{
                              padding: '4px 6px',
                              borderRadius: '6px',
                              border: '1px solid var(--color-border-strong)',
                              backgroundColor: 'transparent',
                              color: '#FF8A80',
                              fontSize: '0.72rem',
                              cursor: 'pointer',
                            }}
                          >
                            ✕
                          </button>
                        ))}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <select
                      value={c.agentId}
                      onChange={e => {
                        const nextAgent = e.target.value;
                        void updateCharacter(c.id, { agentId: nextAgent }).then(() => {
                          onNotification(`${c.name} associada a ${nextAgent}`, 'info');
                        });
                      }}
                      style={{
                        flex: 1,
                        padding: '4px 6px',
                        borderRadius: '4px',
                        border: '1px solid var(--color-border-strong)',
                        backgroundColor: 'var(--color-surface-primary)',
                        color: 'var(--color-text-primary)',
                        fontSize: '0.75rem',
                      }}
                    >
                      <option value="hermes">hermes</option>
                      <option value="codex">codex</option>
                      <option value="ollama">ollama</option>
                      <option value="lmstudio">lmstudio</option>
                      <option value="mock">mock</option>
                    </select>
                    <input
                      defaultValue={c.modelId ?? ''}
                      placeholder="Modelo (opcional)"
                      onBlur={e => {
                        const nextModel = e.target.value.trim();
                        if (nextModel !== (c.modelId ?? '')) {
                          void updateCharacter(c.id, {
                            modelId: nextModel.length > 0 ? nextModel : undefined,
                          });
                        }
                      }}
                      style={{
                        flex: 1,
                        padding: '4px 6px',
                        borderRadius: '4px',
                        border: '1px solid var(--color-border-strong)',
                        backgroundColor: 'var(--color-surface-primary)',
                        color: 'var(--color-text-primary)',
                        fontSize: '0.75rem',
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <select
                      value={c.appearance.outfit ?? 'maid_classic'}
                      onChange={e => {
                        const outfit = e.target.value as CharacterOutfitId;
                        void updateCharacter(c.id, {
                          appearance: { ...c.appearance, outfit },
                        });
                      }}
                      style={{
                        flex: 1,
                        padding: '4px 6px',
                        borderRadius: '4px',
                        border: '1px solid var(--color-border-strong)',
                        backgroundColor: 'var(--color-surface-primary)',
                        color: 'var(--color-text-primary)',
                        fontSize: '0.72rem',
                      }}
                    >
                      <option value="maid_classic">Roupa: Maid Clássica</option>
                      <option value="tech_lab">Roupa: Jaleco Lab</option>
                      <option value="scholar_robe">Roupa: Manto Erudito</option>
                      <option value="casual_lounge">Roupa: Casual Lounge</option>
                    </select>
                    <select
                      value={c.appearance.accessories?.[0] ?? 'headband'}
                      onChange={e => {
                        const acc = e.target.value as CharacterAccessoryId;
                        void updateCharacter(c.id, {
                          appearance: { ...c.appearance, accessories: [acc] },
                        });
                      }}
                      style={{
                        flex: 1,
                        padding: '4px 6px',
                        borderRadius: '4px',
                        border: '1px solid var(--color-border-strong)',
                        backgroundColor: 'var(--color-surface-primary)',
                        color: 'var(--color-text-primary)',
                        fontSize: '0.72rem',
                      }}
                    >
                      <option value="headband">Tiara Maid</option>
                      <option value="glasses">Óculos</option>
                      <option value="headphones">Headset</option>
                      <option value="ribbon">Laço</option>
                      <option value="none">Sem acessório</option>
                    </select>
                  </div>
                </div>
              );
            })}

            <form
              onSubmit={e => {
                e.preventDefault();
                if (!charName.trim()) return;
                const chosenPalette = PALETTE_PRESETS[charPaletteKey] ?? PALETTE_PRESETS.codex!;
                void createCharacter({
                  name: charName.trim(),
                  function: charFunction.trim() || 'Especialista',
                  agentId: charAgentId,
                  modelId: charModelId.trim() || undefined,
                  workstation: charWorkstation,
                  restLocation: 'lounge',
                  appearance: {
                    visualId: `custom_${charPaletteKey}`,
                    palette: chosenPalette,
                    outfit: charOutfit,
                    accessories: [charAccessory],
                    defaultPose: 'neutral',
                    defaultExpression: 'idle',
                    worldSprite: `procedural:${charPaletteKey}`,
                    worldSpriteConfig: { frameWidth: 48, frameHeight: 64, animations: {} },
                    vnSprites: {},
                    vnBackground: 'lab',
                  },
                }).then(() => {
                  setCharName('');
                  setCharFunction('');
                  setCharModelId('');
                  onNotification('Personagem cadastrada no SQLite', 'success');
                });
              }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                padding: '10px',
                borderRadius: '8px',
                border: '1px dashed var(--color-border-strong)',
                marginTop: '4px',
              }}
            >
              <strong style={{ fontSize: '0.75rem', color: 'var(--color-accent-hover)' }}>
                Nova Personagem ↔ Identidade ↔ Agente
              </strong>
              <input
                value={charName}
                onChange={e => setCharName(e.target.value)}
                placeholder="Nome (ex: Luna Codex)"
                style={{
                  padding: '6px',
                  borderRadius: '4px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                  fontSize: '0.75rem',
                }}
              />
              <input
                value={charFunction}
                onChange={e => setCharFunction(e.target.value)}
                placeholder="Função (ex: Engenharia)"
                style={{
                  padding: '6px',
                  borderRadius: '4px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                  fontSize: '0.75rem',
                }}
              />
              <div style={{ display: 'flex', gap: '6px' }}>
                <select
                  value={charAgentId}
                  onChange={e => setCharAgentId(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '6px',
                    borderRadius: '4px',
                    border: '1px solid var(--color-border-strong)',
                    backgroundColor: 'var(--color-surface-primary)',
                    color: 'var(--color-text-primary)',
                    fontSize: '0.75rem',
                  }}
                >
                  <option value="codex">codex</option>
                  <option value="hermes">hermes</option>
                  <option value="ollama">ollama</option>
                  <option value="lmstudio">lmstudio</option>
                  <option value="mock">mock</option>
                </select>
                <select
                  value={charWorkstation}
                  onChange={e => setCharWorkstation(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '6px',
                    borderRadius: '4px',
                    border: '1px solid var(--color-border-strong)',
                    backgroundColor: 'var(--color-surface-primary)',
                    color: 'var(--color-text-primary)',
                    fontSize: '0.75rem',
                  }}
                >
                  <option value="lab_desk_1">Laboratório 1</option>
                  <option value="lab_desk_2">Laboratório 2</option>
                  <option value="office_desk_1">Escritório</option>
                  <option value="bookshelf_1">Biblioteca</option>
                </select>
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <select
                  value={charPaletteKey}
                  onChange={e => setCharPaletteKey(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '6px',
                    borderRadius: '4px',
                    border: '1px solid var(--color-border-strong)',
                    backgroundColor: 'var(--color-surface-primary)',
                    color: 'var(--color-text-primary)',
                    fontSize: '0.72rem',
                  }}
                >
                  <option value="codex">Paleta: Teal Codex</option>
                  <option value="hermes">Paleta: Rosa Hermes</option>
                  <option value="local">Paleta: Verde Local</option>
                  <option value="aria">Paleta: Violeta Aria</option>
                  <option value="sunset">Paleta: Laranja Sunset</option>
                </select>
                <select
                  value={charOutfit}
                  onChange={e => setCharOutfit(e.target.value as CharacterOutfitId)}
                  style={{
                    flex: 1,
                    padding: '6px',
                    borderRadius: '4px',
                    border: '1px solid var(--color-border-strong)',
                    backgroundColor: 'var(--color-surface-primary)',
                    color: 'var(--color-text-primary)',
                    fontSize: '0.72rem',
                  }}
                >
                  <option value="tech_lab">Jaleco Lab</option>
                  <option value="maid_classic">Maid Clássica</option>
                  <option value="scholar_robe">Manto Erudito</option>
                  <option value="casual_lounge">Casual</option>
                </select>
                <select
                  value={charAccessory}
                  onChange={e => setCharAccessory(e.target.value as CharacterAccessoryId)}
                  style={{
                    flex: 1,
                    padding: '6px',
                    borderRadius: '4px',
                    border: '1px solid var(--color-border-strong)',
                    backgroundColor: 'var(--color-surface-primary)',
                    color: 'var(--color-text-primary)',
                    fontSize: '0.72rem',
                  }}
                >
                  <option value="glasses">Óculos</option>
                  <option value="headband">Tiara</option>
                  <option value="headphones">Headset</option>
                  <option value="ribbon">Laço</option>
                  <option value="none">Nenhum</option>
                </select>
              </div>
              <input
                value={charModelId}
                onChange={e => setCharModelId(e.target.value)}
                placeholder="Modelo padrão (ex: gemma-4-e4b)"
                style={{
                  padding: '6px',
                  borderRadius: '4px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                  fontSize: '0.75rem',
                }}
              />
              <button
                type="submit"
                style={{
                  padding: '6px',
                  borderRadius: '4px',
                  border: 'none',
                  backgroundColor: 'var(--color-accent-primary)',
                  color: 'var(--color-text-primary)',
                  fontWeight: 600,
                  fontSize: '0.75rem',
                  cursor: 'pointer',
                }}
              >
                Cadastrar Personagem
              </button>
            </form>
          </>
        )}

        {activePanel === 'tasks' && (
          <>
            {orchestrationStatus && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '6px',
                  padding: '8px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--color-surface-secondary)',
                  border: '1px solid var(--color-border-strong)',
                  fontSize: '0.7rem',
                }}
              >
                <div>Aguardando: {orchestrationStatus.pendingCount}</div>
                <div style={{ color: 'var(--color-status-info)' }}>
                  Em andamento: {orchestrationStatus.runningCount}
                </div>
                <div style={{ color: 'var(--color-status-warning)' }}>
                  Aprovação: {orchestrationStatus.waitingApprovalCount}
                </div>
                <div style={{ color: 'var(--color-status-success)' }}>
                  Concluídas: {orchestrationStatus.completedCount}
                </div>
                <div style={{ color: 'var(--color-status-error)' }}>Falhas: {orchestrationStatus.failedCount}</div>
                <div style={{ color: 'var(--color-accent-primary)' }}>
                  Livres: {orchestrationStatus.availableAgents.length}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                onClick={() => setGoalMode(true)}
                style={{
                  flex: 1,
                  padding: '6px',
                  borderRadius: '6px',
                  border: `1px solid ${goalMode ? 'var(--color-accent-primary)' : 'var(--color-border-strong)'}`,
                  backgroundColor: goalMode ? 'rgba(124, 92, 255, 0.25)' : 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                  fontSize: '0.75rem',
                  cursor: 'pointer',
                }}
              >
                Objetivo (Hermes)
              </button>
              <button
                type="button"
                onClick={() => setGoalMode(false)}
                style={{
                  flex: 1,
                  padding: '6px',
                  borderRadius: '6px',
                  border: `1px solid ${!goalMode ? 'var(--color-accent-primary)' : 'var(--color-border-strong)'}`,
                  backgroundColor: !goalMode ? 'rgba(124, 92, 255, 0.25)' : 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                  fontSize: '0.75rem',
                  cursor: 'pointer',
                }}
              >
                Tarefa Direta
              </button>
            </div>

            <form
              onSubmit={e => {
                if (goalMode) {
                  e.preventDefault();
                  if (!taskTitle.trim() || submittingGoal) return;
                  setSubmittingGoal(true);
                  void submitOrchestrationGoal({
                    title: taskTitle.trim(),
                    description: taskDesc.trim(),
                    priority: 'normal',
                  })
                    .then(res => {
                      setTaskTitle('');
                      setTaskDesc('');
                      onNotification(
                        `Plano gerado (${res.plannerSource}): ${res.tasksCount} etapa(s)`,
                        'success'
                      );
                    })
                    .finally(() => setSubmittingGoal(false));
                } else {
                  void handleCreateTask(e);
                }
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '6px' }}
            >
              <input
                value={taskTitle}
                onChange={e => setTaskTitle(e.target.value)}
                placeholder={
                  goalMode ? 'Objetivo multiagente para Hermes...' : 'Título da tarefa...'
                }
                style={{
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                }}
              />
              <input
                value={taskDesc}
                onChange={e => setTaskDesc(e.target.value)}
                placeholder="Detalhes e critérios esperados..."
                style={{
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                }}
              />
              <div style={{ display: 'flex', gap: '8px' }}>
                {!goalMode && (
                  <select
                    value={taskAssignee}
                    onChange={e => setTaskAssignee(e.target.value)}
                    style={{
                      flex: 1,
                      padding: '8px',
                      borderRadius: '6px',
                      border: '1px solid var(--color-border-strong)',
                      backgroundColor: 'var(--color-surface-primary)',
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    <option value="mock">Aria (Mock)</option>
                    <option value="hermes">Hermes</option>
                    <option value="codex">Codex</option>
                    <option value="ollama">Ollama</option>
                    <option value="lmstudio">LM Studio</option>
                  </select>
                )}
                <button
                  type="submit"
                  disabled={submittingGoal}
                  style={{
                    flex: goalMode ? 1 : undefined,
                    padding: '8px 14px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'var(--color-accent-primary)',
                    color: 'var(--color-text-primary)',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {goalMode
                    ? submittingGoal
                      ? 'Planejando...'
                      : 'Orquestrar com Hermes'
                    : 'Criar Tarefa'}
                </button>
              </div>
            </form>

            {pendingApprovals.length > 0 && (
              <div
                style={{
                  padding: '8px',
                  borderRadius: '6px',
                  backgroundColor: 'rgba(255, 179, 0, 0.14)',
                  border: '1px solid var(--color-status-warning)',
                  color: '#FFECB3',
                  fontSize: '0.72rem',
                }}
              >
                Aprovações humanas pendentes: {pendingApprovals.length}
              </div>
            )}

            {(() => {
              const tasksById = new Map(tasks.map(item => [item.id, item]));
              return tasks.map(t => {
                const visualState = getTaskVisualState(t, tasksById);
                const taskValidations =
                  t.result?.validationRuns ??
                  orchestrationValidations.filter(v => v.taskId === t.id);
                const deliv = t.result?.deliverableVerification;
                const goalTitle =
                  typeof t.metadata.goalTitle === 'string' ? t.metadata.goalTitle : null;
                const plannerSource =
                  typeof t.metadata.plannerSource === 'string' ? t.metadata.plannerSource : null;
                const revCount =
                  typeof t.metadata.revisionCount === 'number' ? t.metadata.revisionCount : 0;
                const revFeedback =
                  typeof t.metadata.lastReviewFeedback === 'string'
                    ? t.metadata.lastReviewFeedback
                    : null;

                return (
                  <div
                    key={t.id}
                    style={{
                      padding: '10px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--color-surface-elevated)',
                      border: '1px solid var(--color-border-strong)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '6px',
                        alignItems: 'center',
                      }}
                    >
                      <strong style={{ fontSize: '0.85rem' }}>{t.title}</strong>
                      <span
                        style={{
                          fontSize: '0.7rem',
                          color: visualState.color,
                          fontWeight: 600,
                        }}
                      >
                        {visualState.label}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)' }}>
                      Agente: {t.assignee ?? 'não atribuído'} • Criador: {t.creator}
                      {t.dependencies.length > 0 && ` • Deps: ${t.dependencies.length}`}
                      {revCount > 0 && ` • Revisões: ${revCount}`}
                    </div>
                    {goalTitle && (
                      <div style={{ fontSize: '0.68rem', color: '#8E8EB8' }}>
                        Objetivo: {goalTitle}
                        {plannerSource ? ` (plano: ${plannerSource})` : ''}
                      </div>
                    )}
                    {t.description && (
                      <div style={{ fontSize: '0.75rem', color: '#C0C0D8' }}>{t.description}</div>
                    )}
                    {revFeedback && (
                      <div style={{ fontSize: '0.7rem', color: '#FFCA28' }}>
                        Revisão solicitada: {revFeedback}
                      </div>
                    )}
                    {deliv && (
                      <div
                        style={{
                          fontSize: '0.7rem',
                          padding: '5px 6px',
                          borderRadius: '4px',
                          backgroundColor: 'var(--color-surface-primary)',
                          border: `1px solid ${deliv.status === 'valid' ? 'var(--color-status-success-bg)' : '#B71C1C'}`,
                          color: deliv.status === 'valid' ? '#A5D6A7' : '#FFAB91',
                        }}
                      >
                        Entregáveis ({deliv.status}): {deliv.notes}
                        {deliv.items.length > 0 && (
                          <div style={{ marginTop: '3px', color: '#B0B0D0' }}>
                            {deliv.items
                              .map(
                                item =>
                                  `${item.requestedPath}: ${item.status}${item.sizeBytes !== undefined ? ` (${item.sizeBytes}B)` : ''}`
                              )
                              .join(' | ')}
                          </div>
                        )}
                      </div>
                    )}
                    {taskValidations.length > 0 && (
                      <div
                        style={{
                          fontSize: '0.7rem',
                          padding: '5px 6px',
                          borderRadius: '4px',
                          backgroundColor: 'var(--color-surface-primary)',
                          border: '1px solid var(--color-border-strong)',
                          color: '#C5CAE9',
                        }}
                      >
                        Testes/Validações:{' '}
                        {taskValidations
                          .map(v => `${v.commandId}: ${v.status} (${v.durationMs}ms)`)
                          .join(' | ')}
                      </div>
                    )}
                    {t.result?.output && (
                      <div
                        style={{
                          fontSize: '0.72rem',
                          color: 'var(--color-text-primary)',
                          backgroundColor: 'var(--color-surface-primary)',
                          padding: '6px',
                          borderRadius: '4px',
                          maxHeight: '72px',
                          overflowY: 'auto',
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        {t.result.output}
                      </div>
                    )}
                    {t.result?.reviewNotes && (
                      <div style={{ fontSize: '0.68rem', color: '#80DEEA' }}>
                        QA ({t.result.qaDecision ?? t.result.reviewedBy ?? 'qa'}):{' '}
                        {t.result.reviewNotes}
                      </div>
                    )}
                    {t.result?.error && (
                      <div style={{ fontSize: '0.72rem', color: '#FF8A80' }}>
                        Erro/Nota: {t.result.error}
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {(t.status === 'pending' ||
                        t.status === 'assigned' ||
                        t.status === 'failed') && (
                        <button
                          type="button"
                          onClick={() => void runTask(t.id)}
                          style={{
                            padding: '3px 8px',
                            borderRadius: '4px',
                            border: 'none',
                            backgroundColor: 'var(--color-status-info)',
                            color: 'var(--color-text-primary)',
                            fontSize: '0.72rem',
                            cursor: 'pointer',
                          }}
                        >
                          Executar
                        </button>
                      )}
                      {t.status !== 'running' && t.status !== 'cancelled' && (
                        <select
                          value={t.assignee ?? ''}
                          onChange={e => {
                            if (e.target.value) void reassignTask(t.id, e.target.value);
                          }}
                          style={{
                            padding: '3px 6px',
                            borderRadius: '4px',
                            border: '1px solid var(--color-border-strong)',
                            backgroundColor: 'var(--color-surface-primary)',
                            color: 'var(--color-text-primary)',
                            fontSize: '0.7rem',
                          }}
                        >
                          <option value="">Reatribuir...</option>
                          <option value="hermes">hermes</option>
                          <option value="codex">codex</option>
                          <option value="ollama">ollama</option>
                          <option value="lmstudio">lmstudio</option>
                          <option value="mock">mock</option>
                        </select>
                      )}
                      {t.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() =>
                            void reviewTask(t.id, 'request_revision', 'Nova revisão solicitada')
                          }
                          style={{
                            padding: '3px 8px',
                            borderRadius: '4px',
                            border: '1px solid var(--color-status-warning)',
                            backgroundColor: 'transparent',
                            color: 'var(--color-status-warning)',
                            fontSize: '0.72rem',
                            cursor: 'pointer',
                          }}
                        >
                          Pedir Correção
                        </button>
                      )}
                      {t.status !== 'completed' && t.status !== 'cancelled' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void reviewTask(t.id, 'approve', 'Aprovado pelo Master')}
                            style={{
                              padding: '3px 8px',
                              borderRadius: '4px',
                              border: 'none',
                              backgroundColor: 'var(--color-status-success)',
                              color: 'var(--color-surface-primary)',
                              fontSize: '0.72rem',
                              cursor: 'pointer',
                            }}
                          >
                            Aprovar
                          </button>
                          <button
                            type="button"
                            onClick={() => void cancelTask(t.id)}
                            style={{
                              padding: '3px 8px',
                              borderRadius: '4px',
                              border: 'none',
                              backgroundColor: 'var(--color-status-error)',
                              color: 'var(--color-text-primary)',
                              fontSize: '0.72rem',
                              cursor: 'pointer',
                            }}
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              });
            })()}

            {orchestrationMessages.length > 0 && (
              <div style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)', marginTop: '6px' }}>
                Últimas interações ({orchestrationMessages.length}):{' '}
                {orchestrationMessages
                  .slice(-3)
                  .map(m => `${m.fromAgentId}→${m.toAgentId} (${m.status})`)
                  .join(' | ')}
              </div>
            )}
          </>
        )}

        {activePanel === 'logs' && (
          <>
            <button
              type="button"
              onClick={() => void refreshLogs()}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1px solid var(--color-border-strong)',
                backgroundColor: 'var(--color-surface-primary)',
                color: 'var(--color-text-primary)',
                cursor: 'pointer',
                alignSelf: 'flex-start',
              }}
            >
              Atualizar Logs
            </button>
            {logs.map(log => (
              <div
                key={log.id}
                style={{
                  padding: '8px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--color-surface-secondary)',
                  fontSize: '0.75rem',
                  fontFamily: 'monospace',
                }}
              >
                <div style={{ color: 'var(--color-accent-primary)' }}>
                  [{new Date(log.timestamp).toLocaleTimeString()}] {log.component}.{log.action}
                </div>
                {log.agentId && <div style={{ color: 'var(--color-text-secondary)' }}>agent: {log.agentId}</div>}
              </div>
            ))}
          </>
        )}

        {activePanel === 'settings' && (
          <form
            onSubmit={e => void handleSaveHermes(e)}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <label style={{ fontSize: '0.8125rem' }}>
              Hermes Base URL
              <input
                value={hermesUrl}
                onChange={e => setHermesUrl(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '4px',
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                }}
              />
            </label>
            <label style={{ fontSize: '0.8125rem' }}>
              API_SERVER_KEY (protegida via DPAPI; nunca exibida)
              <input
                type="password"
                value={hermesKey}
                onChange={e => setHermesKey(e.target.value)}
                placeholder="Digite para atualizar..."
                style={{
                  width: '100%',
                  marginTop: '4px',
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                }}
              />
            </label>
            <label
              style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem' }}
            >
              <input
                type="checkbox"
                checked={hermesEnabled}
                onChange={e => setHermesEnabled(e.target.checked)}
              />
              Habilitar HermesAdapter
            </label>
            <button
              type="submit"
              disabled={savingHermes}
              style={{
                padding: '8px 14px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: 'var(--color-accent-primary)',
                color: 'var(--color-text-primary)',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {savingHermes ? 'Salvando...' : 'Salvar e Conectar'}
            </button>

            <hr style={{ borderColor: 'var(--color-border-strong)', width: '100%', margin: '10px 0' }} />
            <strong style={{ fontSize: '0.875rem', color: 'var(--color-accent-primary)' }}>
              LLM Local (ADR-007: Ollama / LM Studio)
            </strong>
            <label style={{ fontSize: '0.8125rem' }}>
              Provedor Local
              <select
                value={localProvider}
                onChange={e => {
                  const next = e.target.value as 'ollama' | 'lmstudio';
                  setLocalProvider(next);
                  setLocalUrl(
                    next === 'ollama' ? 'http://127.0.0.1:11434' : 'http://127.0.0.1:1234'
                  );
                }}
                style={{
                  width: '100%',
                  marginTop: '4px',
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                }}
              >
                <option value="ollama">Ollama (Padrão)</option>
                <option value="lmstudio">LM Studio (Alternativa)</option>
              </select>
            </label>
            <label style={{ fontSize: '0.8125rem' }}>
              Endpoint Loopback
              <input
                value={localUrl}
                onChange={e => setLocalUrl(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '4px',
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                }}
              />
            </label>
            <label style={{ fontSize: '0.8125rem' }}>
              Modelo Padrão
              <input
                value={localModel}
                onChange={e => setLocalModel(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '4px',
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                }}
              />
            </label>
            <label
              style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem' }}
            >
              <input
                type="checkbox"
                checked={localEnabled}
                onChange={e => setLocalEnabled(e.target.checked)}
              />
              Habilitar Provedor Local
            </label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    const res = await window.aiMansion.agents.listLocalModels({
                      provider: localProvider,
                      baseURL: localUrl,
                    });
                    if (res.success) {
                      const names = (res.models as Array<{ id: string }>).map(m => m.id);
                      setLocalModels(names);
                      onNotification(`${names.length} modelo(s) detectado(s)`, 'success');
                    } else {
                      onNotification(res.error ?? 'Provedor indisponível', 'warning');
                    }
                  })();
                }}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-accent-primary)',
                  backgroundColor: 'transparent',
                  color: 'var(--color-accent-primary)',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Listar Modelos
              </button>
              <button
                type="button"
                disabled={savingLocal}
                onClick={() => {
                  void (async () => {
                    setSavingLocal(true);
                    try {
                      const res = await window.aiMansion.agents.configureLocalLLM({
                        provider: localProvider,
                        baseURL: localUrl,
                        defaultModel: localModel,
                        enabled: localEnabled,
                      });
                      if (res.success) {
                        onNotification(`${localProvider} configurado`, 'success');
                        await refreshAgents();
                      } else {
                        onNotification(res.error ?? 'Falha na configuração', 'error');
                      }
                    } finally {
                      setSavingLocal(false);
                    }
                  })();
                }}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: 'var(--color-accent-primary)',
                  color: 'var(--color-surface-primary)',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {savingLocal ? 'Salvando...' : 'Conectar Local'}
              </button>
            </div>
            {localModels.length > 0 && (
              <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                Modelos: {localModels.join(', ')}
              </div>
            )}

            <hr style={{ borderColor: 'var(--color-border-strong)', width: '100%', margin: '10px 0' }} />
            <strong style={{ fontSize: '0.875rem', color: '#FF79C6' }}>
              Codex CLI (ADR-006: stdio JSON-RPC)
            </strong>
            <label style={{ fontSize: '0.8125rem' }}>
              Caminho do Executável (opcional)
              <input
                value={codexBinary}
                onChange={e => setCodexBinary(e.target.value)}
                placeholder="Autodetectar codex.exe"
                style={{
                  width: '100%',
                  marginTop: '4px',
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                }}
              />
            </label>
            <label style={{ fontSize: '0.8125rem' }}>
              Modelo Padrão Codex
              <input
                value={codexModel}
                onChange={e => setCodexModel(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '4px',
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border-strong)',
                  backgroundColor: 'var(--color-surface-primary)',
                  color: 'var(--color-text-primary)',
                }}
              />
            </label>
            <label
              style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem' }}
            >
              <input
                type="checkbox"
                checked={codexEnabled}
                onChange={e => setCodexEnabled(e.target.checked)}
              />
              Habilitar Codex CLI
            </label>
            <button
              type="button"
              disabled={savingCodex}
              onClick={() => {
                void (async () => {
                  setSavingCodex(true);
                  try {
                    const res = await window.aiMansion.agents.configureCodex({
                      binaryPath: codexBinary || undefined,
                      defaultModel: codexModel || undefined,
                      enabled: codexEnabled,
                    });
                    if (res.success) {
                      onNotification('Codex CLI configurado', 'success');
                      await refreshAgents();
                    } else {
                      onNotification(res.error ?? 'Falha ao configurar Codex', 'error');
                    }
                  } finally {
                    setSavingCodex(false);
                  }
                })();
              }}
              style={{
                padding: '10px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: '#FF79C6',
                color: 'var(--color-surface-primary)',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {savingCodex ? 'Conectando...' : 'Salvar e Conectar Codex'}
            </button>
          </form>
        )}
      </div>
    </aside>
  );
};
