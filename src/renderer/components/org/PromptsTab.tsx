import React, { useCallback, useEffect, useState } from 'react';
import type {
  OrganizationMonitoringSnapshot,
  PromptComparisonResult,
  PromptCompositionSnapshot,
  PromptScope,
  PromptVersion,
  Task,
} from '@shared/types';
import { badgeStyle, formatTimestamp, orgPanelStyles } from './OrgSharedStyles';

interface PromptsTabProps {
  snapshot: OrganizationMonitoringSnapshot;
  tasks: Task[];
  onRefresh: () => Promise<void>;
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const PromptsTab: React.FC<PromptsTabProps> = ({
  snapshot,
  tasks,
  onRefresh,
  onNotification,
}) => {
  const [scope, setScope] = useState<PromptScope>('global');
  const [targetId, setTargetId] = useState('global');
  const [versions, setVersions] = useState<PromptVersion[]>([]);
  const [content, setContent] = useState('');
  const [changeSummary, setChangeSummary] = useState('Atualização manual pelo Master');
  const [compareFromId, setCompareFromId] = useState('');
  const [compareToId, setCompareToId] = useState('');
  const [comparison, setComparison] = useState<PromptComparisonResult | null>(null);

  const [previewProfileId, setPreviewProfileId] = useState('');
  const [previewTaskNote, setPreviewTaskNote] = useState('Executar etapa conforme critérios.');
  const [composition, setComposition] = useState<PromptCompositionSnapshot | null>(null);

  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [taskSnapshot, setTaskSnapshot] = useState<PromptCompositionSnapshot | null>(null);

  const resolveDefaultTarget = useCallback(
    (nextScope: PromptScope): string => {
      if (nextScope === 'global') return 'global';
      if (nextScope === 'department') return snapshot.departments[0]?.id ?? '';
      if (nextScope === 'role') return snapshot.roles[0]?.id ?? '';
      return snapshot.agentProfiles[0]?.profile.id ?? '';
    },
    [snapshot]
  );

  const loadVersions = useCallback(async (sc: PromptScope, tgt: string) => {
    if (!tgt) {
      setVersions([]);
      return;
    }
    try {
      const list = await window.aiMansion.org.listPromptVersions(sc, tgt);
      setVersions(list);
      if (list[0]) {
        setContent(list[0].content);
        setCompareToId(list[0].id);
        setCompareFromId(list[1]?.id ?? list[0].id);
      } else {
        setContent('');
        setCompareFromId('');
        setCompareToId('');
      }
      setComparison(null);
    } catch {
      setVersions([]);
    }
  }, []);

  useEffect(() => {
    const resolvedTarget = scope === 'global' ? 'global' : targetId || resolveDefaultTarget(scope);
    if (resolvedTarget !== targetId) {
      setTargetId(resolvedTarget);
      return;
    }
    void loadVersions(scope, resolvedTarget);
  }, [scope, targetId, resolveDefaultTarget, loadVersions]);

  const handleSave = async () => {
    if (!targetId || !content.trim()) {
      onNotification('Selecione um alvo e preencha o conteúdo do prompt.', 'warning');
      return;
    }
    try {
      await window.aiMansion.org.savePromptVersion({
        scope,
        targetId,
        content,
        changeSummary: changeSummary.trim() || 'Atualização de prompt',
        author: 'master',
      });
      await loadVersions(scope, targetId);
      await onRefresh();
      onNotification('Nova versão do prompt persistida no histórico.', 'success');
    } catch (error) {
      onNotification(
        error instanceof Error ? error.message : 'Prompt bloqueado por validação de segurança.',
        'error'
      );
    }
  };

  const handleRestore = async (versionId: string) => {
    try {
      await window.aiMansion.org.restorePromptVersion({ versionId, author: 'master' });
      await loadVersions(scope, targetId);
      await onRefresh();
      onNotification('Versão restaurada criando novo registro no histórico.', 'success');
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Falha ao restaurar versão', 'error');
    }
  };

  const handleCompare = async () => {
    if (!compareFromId || !compareToId) return;
    try {
      const diff = await window.aiMansion.org.comparePromptVersions(compareFromId, compareToId);
      setComparison(diff);
    } catch (error) {
      onNotification(error instanceof Error ? error.message : 'Erro ao comparar versões', 'error');
    }
  };

  const handlePreviewComposition = async () => {
    try {
      const profile = snapshot.agentProfiles.find(a => a.profile.id === previewProfileId)?.profile;
      const snap = await window.aiMansion.org.previewPromptComposition({
        profileId: profile?.id,
        departmentId: profile?.departmentId,
        roleId: profile?.roleId,
        taskInstructions: previewTaskNote,
      });
      setComposition(snap);
    } catch (error) {
      onNotification(
        error instanceof Error ? error.message : 'Erro ao compor prompt hierárquico',
        'error'
      );
    }
  };

  const handleInspectTaskSnapshot = async (taskId: string) => {
    setSelectedTaskId(taskId);
    if (!taskId) {
      setTaskSnapshot(null);
      return;
    }
    try {
      const snap = await window.aiMansion.org.getTaskPromptSnapshot(taskId);
      setTaskSnapshot(snap);
    } catch {
      setTaskSnapshot(null);
    }
  };

  const tasksWithSnapshots = tasks.filter(t => Boolean(t.metadata.promptSnapshot));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: 12 }}>
        <div style={orgPanelStyles.card}>
          <strong style={{ fontSize: 13, color: 'var(--color-text-primary)', display: 'block', marginBottom: 8 }}>
            Editor Versionado de Prompts
          </strong>

          <div
            style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 8, marginBottom: 8 }}
          >
            <div>
              <label style={orgPanelStyles.label}>Escopo</label>
              <select
                style={orgPanelStyles.input}
                value={scope}
                onChange={e => {
                  const nextScope = e.target.value as PromptScope;
                  setScope(nextScope);
                  setTargetId(resolveDefaultTarget(nextScope));
                }}
              >
                <option value="global">Global</option>
                <option value="department">Departamento</option>
                <option value="role">Cargo</option>
                <option value="agent">Agente Organizacional</option>
              </select>
            </div>
            <div>
              <label style={orgPanelStyles.label}>Alvo</label>
              {scope === 'global' ? (
                <input style={orgPanelStyles.input} value="global" disabled />
              ) : scope === 'department' ? (
                <select
                  style={orgPanelStyles.input}
                  value={targetId}
                  onChange={e => setTargetId(e.target.value)}
                >
                  {snapshot.departments.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              ) : scope === 'role' ? (
                <select
                  style={orgPanelStyles.input}
                  value={targetId}
                  onChange={e => setTargetId(e.target.value)}
                >
                  {snapshot.roles.map(r => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  style={orgPanelStyles.input}
                  value={targetId}
                  onChange={e => setTargetId(e.target.value)}
                >
                  {snapshot.agentProfiles.map(a => (
                    <option key={a.profile.id} value={a.profile.id}>
                      {a.profile.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div style={{ marginBottom: 8 }}>
            <label style={orgPanelStyles.label}>
              Conteúdo do Prompt (segredos e bypass são bloqueados)
            </label>
            <textarea
              style={orgPanelStyles.textarea}
              rows={7}
              value={content}
              onChange={e => setContent(e.target.value)}
              placeholder="Instruções persistentes deste escopo..."
            />
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <input
              style={orgPanelStyles.input}
              value={changeSummary}
              onChange={e => setChangeSummary(e.target.value)}
              placeholder="Resumo da alteração"
            />
            <button
              type="button"
              onClick={() => void handleSave()}
              style={orgPanelStyles.primaryButton}
            >
              Salvar Versão
            </button>
          </div>
        </div>

        <div style={{ ...orgPanelStyles.card, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 13, color: 'var(--color-text-primary)' }}>
            Histórico & Comparação ({versions.length} versão(ões))
          </strong>

          {versions.length >= 2 && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                style={{ ...orgPanelStyles.input, flex: 1 }}
                value={compareFromId}
                onChange={e => setCompareFromId(e.target.value)}
              >
                {versions.map(v => (
                  <option key={v.id} value={v.id}>
                    Base v{v.version}
                  </option>
                ))}
              </select>
              <span style={{ color: 'var(--color-text-secondary)', fontSize: 12 }}>vs</span>
              <select
                style={{ ...orgPanelStyles.input, flex: 1 }}
                value={compareToId}
                onChange={e => setCompareToId(e.target.value)}
              >
                {versions.map(v => (
                  <option key={v.id} value={v.id}>
                    Alvo v{v.version}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleCompare()}
                style={orgPanelStyles.secondaryButton}
              >
                Comparar Diff
              </button>
            </div>
          )}

          <div
            style={{
              maxHeight: 210,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            {versions.map(v => (
              <div
                key={v.id}
                style={{
                  background: 'var(--color-surface-secondary)',
                  borderRadius: 6,
                  padding: '6px 8px',
                  fontSize: 11,
                }}
              >
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                >
                  <div>
                    <strong style={{ color: 'var(--color-text-primary)' }}>v{v.version}</strong> · {v.changeSummary}
                    {v.restoredFromVersionId && (
                      <span style={{ ...badgeStyle('info'), marginLeft: 6 }}>Restaurada</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRestore(v.id)}
                    style={orgPanelStyles.secondaryButton}
                  >
                    Restaurar
                  </button>
                </div>
                <div style={{ color: 'var(--color-text-secondary)', marginTop: 2 }}>
                  Autor: {v.author} · {formatTimestamp(v.createdAt)} · Hash:{' '}
                  <code>{v.contentHash.slice(0, 10)}</code>
                </div>
              </div>
            ))}
          </div>

          {comparison && (
            <div
              style={{
                background: 'var(--color-canvas)',
                border: '1px solid var(--color-border-subtle)',
                borderRadius: 6,
                padding: 8,
                maxHeight: 150,
                overflowY: 'auto',
                fontFamily: 'monospace',
                fontSize: 11,
              }}
            >
              <div style={{ marginBottom: 4, color: 'var(--color-text-secondary)' }}>
                v{comparison.fromVersion.version} -&gt; v{comparison.toVersion.version}: +
                {comparison.addedCount} / -{comparison.removedCount}
              </div>
              {comparison.lines.map((line, idx) => (
                <div
                  key={idx}
                  style={{
                    color:
                      line.kind === 'added'
                        ? 'var(--color-status-success)'
                        : line.kind === 'removed'
                          ? 'var(--color-status-error)'
                          : 'var(--color-text-secondary)',
                  }}
                >
                  {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '} {line.text}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div style={orgPanelStyles.card}>
          <strong style={{ fontSize: 13, color: 'var(--color-text-primary)', display: 'block', marginBottom: 8 }}>
            Composição Hierárquica Efetiva (Preview)
          </strong>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <select
              style={{ ...orgPanelStyles.input, flex: 1 }}
              value={previewProfileId}
              onChange={e => setPreviewProfileId(e.target.value)}
            >
              <option value="">Selecione um perfil organizacional...</option>
              {snapshot.agentProfiles.map(a => (
                <option key={a.profile.id} value={a.profile.id}>
                  {a.profile.name} ({a.roleName ?? 'Sem cargo'})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void handlePreviewComposition()}
              style={orgPanelStyles.primaryButton}
            >
              Compor
            </button>
          </div>
          <input
            style={{ ...orgPanelStyles.input, marginBottom: 8 }}
            value={previewTaskNote}
            onChange={e => setPreviewTaskNote(e.target.value)}
            placeholder="Instrução simulada da tarefa"
          />
          {composition && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {composition.layers.map((layer, idx) => (
                  <span
                    key={idx}
                    style={badgeStyle(layer.level === 'security_guard' ? 'danger' : 'info')}
                  >
                    {layer.label}
                    {layer.version ? ` v${layer.version}` : ''}
                  </span>
                ))}
              </div>
              <pre
                style={{
                  margin: 0,
                  background: 'var(--color-canvas)',
                  padding: 8,
                  borderRadius: 6,
                  color: 'var(--color-text-secondary)',
                  fontSize: 11,
                  maxHeight: 160,
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {composition.composedSystemPrompt}
              </pre>
            </div>
          )}
        </div>

        <div style={orgPanelStyles.card}>
          <strong style={{ fontSize: 13, color: 'var(--color-text-primary)', display: 'block', marginBottom: 8 }}>
            Snapshot Imutável Capturado por Tarefa ({tasksWithSnapshots.length})
          </strong>
          <select
            style={{ ...orgPanelStyles.input, marginBottom: 8 }}
            value={selectedTaskId}
            onChange={e => void handleInspectTaskSnapshot(e.target.value)}
          >
            <option value="">Inspecionar tarefa executada...</option>
            {tasksWithSnapshots.map(t => (
              <option key={t.id} value={t.id}>
                {t.title} [{t.status}]
              </option>
            ))}
          </select>
          {taskSnapshot ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>
                Capturado em {formatTimestamp(taskSnapshot.capturedAt)} · Hash segurança:{' '}
                <code>{taskSnapshot.securityPreambleHash.slice(0, 12)}</code>
              </div>
              <pre
                style={{
                  margin: 0,
                  background: 'var(--color-canvas)',
                  padding: 8,
                  borderRadius: 6,
                  color: 'var(--color-text-secondary)',
                  fontSize: 11,
                  maxHeight: 160,
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {taskSnapshot.composedSystemPrompt}
              </pre>
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
              Edições posteriores de prompts nunca modificam o snapshot congelado nas tarefas já
              iniciadas.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
