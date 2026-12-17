import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { ApprovalType, PermissionProfile } from '@shared/types';
import { Badge, Button, EmptyState, PanelCard } from '../ui';

interface PermissionsPageProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

type ListField =
  | 'allowRead'
  | 'allowWrite'
  | 'denyPaths'
  | 'allowCommands'
  | 'denyCommands'
  | 'allowDomains'
  | 'allowTools'
  | 'denyTools';

const APPROVAL_LABELS: Record<ApprovalType, string> = {
  file_write: 'Gravar arquivos',
  command_exec: 'Executar comandos',
  network_request: 'Acessar a rede',
  spend_credits: 'Gastar créditos',
  delete: 'Excluir arquivos',
  model_switch: 'Trocar de modelo',
};

const HISTORY_LABELS: Record<string, string> = {
  approval_requested: 'Aprovação solicitada',
  approval_resolved: 'Aprovação respondida',
  permission_denied: 'Acesso negado',
  permission_allowlist_updated: 'Liberado sempre',
  permission_profile_updated: 'Perfil alterado',
};

const SECTIONS: Array<{
  title: string;
  hint: string;
  fields: Array<{ field: ListField; label: string; folder?: boolean; placeholder: string }>;
}> = [
  {
    title: 'Diretórios',
    hint: 'Pastas absolutas. Pastas do sistema e caminhos protegidos são recusados pelo núcleo.',
    fields: [
      {
        field: 'allowRead',
        label: 'Leitura permitida',
        folder: true,
        placeholder: 'C:\\Users\\voce\\Projetos',
      },
      {
        field: 'allowWrite',
        label: 'Escrita permitida',
        folder: true,
        placeholder: 'C:\\Users\\voce\\Projetos\\saida',
      },
      {
        field: 'denyPaths',
        label: 'Sempre bloqueados',
        folder: true,
        placeholder: 'C:\\Users\\voce\\.ssh',
      },
    ],
  },
  {
    title: 'Comandos',
    hint: 'Somente o nome do programa (ex.: git, npm). Comandos perigosos não podem ser liberados.',
    fields: [
      { field: 'allowCommands', label: 'Comandos permitidos', placeholder: 'git' },
      { field: 'denyCommands', label: 'Comandos bloqueados', placeholder: 'curl' },
    ],
  },
  {
    title: 'Rede',
    hint: 'Domínios liberados quando o acesso à rede não está bloqueado.',
    fields: [
      { field: 'allowDomains', label: 'Domínios permitidos', placeholder: 'api.github.com' },
    ],
  },
  {
    title: 'Ferramentas',
    hint: 'Identificadores de ferramentas dos agentes (ex.: agent:chat, world:move_to_room).',
    fields: [
      { field: 'allowTools', label: 'Ferramentas permitidas', placeholder: 'agent:chat' },
      { field: 'denyTools', label: 'Ferramentas bloqueadas', placeholder: 'terminal' },
    ],
  },
];

export const PermissionsPage: React.FC<PermissionsPageProps> = ({ onNotification }) => {
  const api = window.aiMansion;
  const [profiles, setProfiles] = useState<PermissionProfile[]>([]);
  const [agents, setAgents] = useState<Array<{ id: string; name: string }>>([]);
  const [selected, setSelected] = useState<string>('');
  const [draft, setDraft] = useState<PermissionProfile | null>(null);
  const [inputs, setInputs] = useState<Partial<Record<ListField, string>>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [history, setHistory] = useState<Awaited<ReturnType<typeof api.permissions.history>>>([]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await api.permissions.list();
    setProfiles(res.profiles);
    setAgents(res.agents);
    setSelected(prev => (prev !== '' ? prev : (res.agents[0]?.id ?? res.profiles[0]?.id ?? '')));
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const current = useMemo(
    () => profiles.find(p => p.id === selected) ?? null,
    [profiles, selected]
  );

  useEffect(() => {
    setDraft(current ? (JSON.parse(JSON.stringify(current)) as PermissionProfile) : null);
    setErrors([]);
    if (selected) void api.permissions.history({ agentId: selected, limit: 100 }).then(setHistory);
  }, [current, selected, api]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(current), [draft, current]);

  const setList = (field: ListField, values: string[]) =>
    setDraft(d => (d ? { ...d, permissions: { ...d.permissions, [field]: values } } : d));

  const addValue = (field: ListField, value: string) => {
    const v = value.trim();
    if (!v || !draft) return;
    const list = draft.permissions[field] ?? [];
    if (!list.includes(v)) setList(field, [...list, v]);
    setInputs(i => ({ ...i, [field]: '' }));
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const res = await api.permissions.update(draft.id, {
        ...draft.permissions,
        approvalRequired: draft.approvalRequired,
      });
      if (!res.ok) {
        setErrors(res.errors);
        onNotification('Algumas permissões foram recusadas pelo núcleo', 'error');
        return;
      }
      setErrors([]);
      onNotification('Permissões salvas', 'success');
      await load();
      setHistory(await api.permissions.history({ agentId: draft.id, limit: 100 }));
    } finally {
      setSaving(false);
    }
  };

  const nameOf = (id: string) => agents.find(a => a.id === id)?.name ?? id;
  const ids = [...new Set([...agents.map(a => a.id), ...profiles.map(p => p.id)])];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 16 }}>
      <PanelCard title="Agentes">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {ids.map(id => (
            <Button
              key={id}
              size="sm"
              variant={id === selected ? 'primary' : 'ghost'}
              onClick={() => setSelected(id)}
              style={{ justifyContent: 'flex-start' }}
            >
              {nameOf(id)}
            </Button>
          ))}
        </div>
      </PanelCard>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {!draft ? (
          <EmptyState title="Selecione um agente" />
        ) : (
          <>
            <PanelCard
              title={`Permissões de ${nameOf(draft.id)}`}
              subtitle="Toda alteração é validada pelo PermissionManager no núcleo antes de valer."
              right={
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!dirty || saving}
                    onClick={() =>
                      setDraft(
                        current ? (JSON.parse(JSON.stringify(current)) as PermissionProfile) : null
                      )
                    }
                  >
                    Descartar
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!dirty || saving}
                    onClick={() => void save()}
                  >
                    {saving ? 'Salvando…' : 'Salvar'}
                  </Button>
                </div>
              }
            >
              {errors.length > 0 && (
                <ul
                  style={{ color: 'var(--color-status-error)', fontSize: 12, margin: '0 0 8px 16px' }}
                >
                  {errors.map(e => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
              <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                Exigir aprovação para
              </div>
              <div
                style={{
                  display: 'flex',
                  gap: 14,
                  flexWrap: 'wrap',
                  fontSize: 12,
                  marginBottom: 12,
                }}
              >
                {(Object.keys(APPROVAL_LABELS) as ApprovalType[]).map(t => (
                  <label key={t}>
                    <input
                      type="checkbox"
                      checked={draft.approvalRequired.includes(t)}
                      onChange={e =>
                        setDraft(d =>
                          d
                            ? {
                                ...d,
                                approvalRequired: e.target.checked
                                  ? [...d.approvalRequired, t]
                                  : d.approvalRequired.filter(x => x !== t),
                              }
                            : d
                        )
                      }
                    />{' '}
                    {APPROVAL_LABELS[t]}
                  </label>
                ))}
              </div>
              <label style={{ fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={Boolean(draft.permissions.denyAllNetwork)}
                  onChange={e =>
                    setDraft(d =>
                      d
                        ? {
                            ...d,
                            permissions: { ...d.permissions, denyAllNetwork: e.target.checked },
                          }
                        : d
                    )
                  }
                />{' '}
                Bloquear todo acesso à rede
              </label>
            </PanelCard>

            {SECTIONS.map(section => (
              <PanelCard key={section.title} title={section.title} subtitle={section.hint}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                    gap: 12,
                  }}
                >
                  {section.fields.map(f => (
                    <div key={f.field}>
                      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                        {f.label}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
                        {(draft.permissions[f.field] ?? []).length === 0 && (
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>nenhum</span>
                        )}
                        {(draft.permissions[f.field] ?? []).map(v => (
                          <span
                            key={v}
                            style={{
                              fontSize: 11,
                              padding: '2px 6px',
                              border: '1px solid var(--border-subtle)',
                              borderRadius: 4,
                              display: 'inline-flex',
                              gap: 4,
                              alignItems: 'center',
                              maxWidth: '100%',
                              overflow: 'hidden',
                            }}
                          >
                            <span
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={v}
                            >
                              {v}
                            </span>
                            <button
                              type="button"
                              aria-label={`Remover ${v}`}
                              style={{
                                background: 'none',
                                border: 'none',
                                color: 'inherit',
                                cursor: 'pointer',
                              }}
                              onClick={() =>
                                setList(
                                  f.field,
                                  (draft.permissions[f.field] ?? []).filter(x => x !== v)
                                )
                              }
                            >
                              ✕
                            </button>
                          </span>
                        ))}
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <input
                          className="mansion-input"
                          style={{ flex: 1 }}
                          placeholder={f.placeholder}
                          value={inputs[f.field] ?? ''}
                          onChange={e => setInputs(i => ({ ...i, [f.field]: e.target.value }))}
                          onKeyDown={e => {
                            if (e.key === 'Enter') addValue(f.field, inputs[f.field] ?? '');
                          }}
                        />
                        <Button size="sm" onClick={() => addValue(f.field, inputs[f.field] ?? '')}>
                          Adicionar
                        </Button>
                        {f.folder && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void api.permissions.pickFolder().then(p => p && addValue(f.field, p))
                            }
                          >
                            Pasta…
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </PanelCard>
            ))}

            <PanelCard
              title="Histórico de autorizações"
              subtitle="Solicitações, respostas, bloqueios e alterações registradas na auditoria."
            >
              {history.length === 0 ? (
                <EmptyState title="Nenhum registro ainda" />
              ) : (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    maxHeight: 320,
                    overflow: 'auto',
                  }}
                >
                  {history.map(h => {
                    const payload = (h.payload ?? {}) as Record<string, unknown>;
                    const detail = [
                      payload.type,
                      payload.resource,
                      payload.operation,
                      payload.decision,
                      payload.reason,
                    ]
                      .filter(v => typeof v === 'string' && v)
                      .join(' · ');
                    return (
                      <div
                        key={h.id}
                        style={{ display: 'flex', gap: 8, fontSize: 11.5, alignItems: 'center' }}
                      >
                        <span style={{ color: 'var(--text-muted)', minWidth: 130 }}>
                          {new Date(h.timestamp).toLocaleString('pt-BR')}
                        </span>
                        <Badge
                          tone={
                            h.action === 'permission_denied'
                              ? 'danger'
                              : h.action === 'approval_requested'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {HISTORY_LABELS[h.action] ?? h.action}
                        </Badge>
                        <span
                          style={{
                            color: 'var(--text-secondary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {detail}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </PanelCard>
          </>
        )}
      </div>
    </div>
  );
};
