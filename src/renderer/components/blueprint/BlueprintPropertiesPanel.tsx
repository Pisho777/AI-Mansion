/**
 * Contextual properties panel (spec §5): one panel per selected block, basic fields visible,
 * advanced ones collapsed. Saving sends a shallow patch through the Blueprint write path.
 */
import React, { useEffect, useMemo, useState } from 'react';
import type {
  AdministrativePermission,
  AutonomyMode,
  BlueprintGraph,
  BlueprintNode,
  BlueprintOperation,
  Department,
  GovernancePolicy,
  OrganizationalAgentProfile,
  OrganizationalRole,
  ProviderConfigRecord,
  ProviderModelDescriptor,
  WorkflowDefinition,
  WorkflowStep,
} from '@shared/types';
import { Badge, Button, FormField } from '../ui';
import { kindLabel } from './blueprint-model';

export interface BlueprintEntities {
  departments: Department[];
  roles: OrganizationalRole[];
  agents: OrganizationalAgentProfile[];
  workflows: WorkflowDefinition[];
  accounts: ProviderConfigRecord[];
  models: ProviderModelDescriptor[];
}

interface PanelProps {
  graph: BlueprintGraph;
  node: BlueprintNode | null;
  entities: BlueprintEntities;
  policy: GovernancePolicy | null;
  /** channel id of the open organization (undefined = Organização principal) */
  channelId?: string;
  busy: boolean;
  apply: (ops: BlueprintOperation[], label: string) => Promise<boolean>;
  savePolicy: (patch: Partial<GovernancePolicy>) => Promise<void>;
  openWorkflow: (workflowId: string) => void;
  converse: (agent: OrganizationalAgentProfile) => void;
  locate: (agent: OrganizationalAgentProfile) => void;
  onDelete: (node: BlueprintNode) => void;
  onDuplicate: (node: BlueprintNode) => void;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  background: 'var(--surface-input-background)',
  color: 'var(--color-text-primary)',
  border: '1px solid var(--color-border-subtle)',
  borderRadius: 'var(--radius-control)',
  padding: '6px 8px',
  fontSize: 'var(--text-sm)',
  fontFamily: 'inherit',
};

const Section: React.FC<{ title: string; open?: boolean; children: React.ReactNode }> = ({
  title,
  open = true,
  children,
}) => (
  <details className="bp-section" open={open}>
    <summary>{title}</summary>
    <div className="bp-section__body">{children}</div>
  </details>
);

const lines = (v: string): string[] =>
  v
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);

type Draft = Record<string, unknown>;

function usePatchDraft<T extends object>(
  source: T | undefined
): {
  draft: Draft;
  set: (k: string, v: unknown) => void;
  patch: () => Draft;
  dirty: boolean;
  reset: () => void;
} {
  const [draft, setDraft] = useState<Draft>({});
  useEffect(() => setDraft({}), [source]);
  return {
    draft,
    set: (k, v) => setDraft(d => ({ ...d, [k]: v })),
    patch: () => {
      const base = (source ?? {}) as Record<string, unknown>;
      return Object.fromEntries(
        Object.entries(draft).filter(
          ([k, v]) => JSON.stringify(base[k] ?? null) !== JSON.stringify(v ?? null)
        )
      );
    },
    dirty: Object.keys(draft).length > 0,
    reset: () => setDraft({}),
  };
}

function val<T>(draft: Draft, source: object | undefined, key: string, fallback: T): T {
  if (key in draft) return draft[key] as T;
  const v = (source as Record<string, unknown> | undefined)?.[key];
  return (v ?? fallback) as T;
}

const AUTONOMY: Array<{ id: AutonomyMode; label: string; hint: string }> = [
  { id: 'disabled', label: '1 — Desativado', hint: 'A IA só sugere propostas.' },
  {
    id: 'with_approval',
    label: '2 — Com aprovação',
    hint: 'A IA prepara; você aprova antes de aplicar.',
  },
  {
    id: 'limited',
    label: '3 — Autonomia limitada',
    hint: 'Cria e edita dentro das permissões; exclusões pedem aprovação.',
  },
  {
    id: 'advanced',
    label: '4 — Autonomia avançada',
    hint: 'Reorganiza a equipe; permissões e exclusões críticas pedem aprovação.',
  },
];

const PERMISSIONS: Array<{ id: AdministrativePermission; label: string }> = [
  { id: 'create_agents', label: 'Criar agentes' },
  { id: 'edit_agents', label: 'Editar agentes' },
  { id: 'delete_agents', label: 'Excluir agentes' },
  { id: 'create_roles', label: 'Criar cargos' },
  { id: 'create_departments', label: 'Criar departamentos' },
  { id: 'change_hierarchy', label: 'Alterar hierarquia' },
  { id: 'create_workflows', label: 'Criar workflows' },
  { id: 'edit_workflows', label: 'Editar workflows' },
  { id: 'change_models', label: 'Alterar modelos' },
  { id: 'request_tools', label: 'Solicitar ferramentas' },
  { id: 'change_permissions', label: 'Alterar permissões' },
  { id: 'change_budget', label: 'Modificar orçamento' },
  { id: 'delete_structures', label: 'Excluir estruturas' },
  { id: 'external_actions', label: 'Publicar / ações externas' },
];

export const BlueprintPropertiesPanel: React.FC<PanelProps> = props => {
  const { node, graph } = props;
  if (!node) {
    const errors = graph.issues.filter(i => i.severity === 'error').length;
    const warnings = graph.issues.filter(i => i.severity === 'warning').length;
    return (
      <div className="bp-panel__empty">
        <div style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{graph.scopeName}</div>
        <div>
          Selecione um bloco para ver e editar suas propriedades. Clique com o botão direito no
          fundo para adicionar blocos; arraste de uma saída para uma entrada para conectar.
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Badge tone={errors > 0 ? 'danger' : 'success'}>{errors} erro(s)</Badge>
          <Badge tone={warnings > 0 ? 'warning' : 'neutral'}>{warnings} aviso(s)</Badge>
          <Badge tone="gold">versão {graph.version}</Badge>
        </div>
      </div>
    );
  }
  return (
    <div className="bp-panel__content">
      <div className="bp-panel__title">
        <span className="bp-node__kind">{kindLabel(node.kind)}</span>
        <div
          style={{
            fontSize: 'var(--text-lg)',
            fontWeight: 600,
            color: 'var(--color-text-primary)',
          }}
        >
          {node.label}
        </div>
      </div>
      {node.kind === 'organization' && <OrganizationProps {...props} />}
      {(node.kind === 'agent' || node.kind === 'orchestrator') && (
        <AgentProps {...props} node={node} />
      )}
      {node.kind === 'department' && <DepartmentProps {...props} node={node} />}
      {node.kind === 'role' && <RoleProps {...props} node={node} />}
      {node.kind === 'workflow' && <WorkflowProps {...props} node={node} />}
      {node.kind === 'step' && <StepProps {...props} node={node} />}
      <NodeIssues graph={graph} node={node} />
    </div>
  );
};

const NodeIssues: React.FC<{ graph: BlueprintGraph; node: BlueprintNode }> = ({ graph, node }) => {
  const issues = graph.issues.filter(i => i.nodeKey === node.key);
  if (issues.length === 0) return null;
  return (
    <Section title={`Validação (${issues.length})`}>
      {issues.map((i, idx) => (
        <div key={idx} className={`bp-issue bp-issue--${i.severity}`}>
          {i.message}
        </div>
      ))}
    </Section>
  );
};

const SaveBar: React.FC<{
  dirty: boolean;
  busy: boolean;
  onSave: () => void;
  onReset: () => void;
}> = ({ dirty, busy, onSave, onReset }) =>
  dirty ? (
    <div className="bp-savebar">
      <Button size="sm" variant="ghost" onClick={onReset} disabled={busy}>
        Descartar
      </Button>
      <Button size="sm" variant="primary" onClick={onSave} loading={busy}>
        Salvar
      </Button>
    </div>
  ) : null;

// ----------------------------------------------------------------------------
// Organization + governance
// ----------------------------------------------------------------------------

const OrganizationProps: React.FC<PanelProps> = ({ graph, policy, savePolicy, busy }) => {
  const [draft, setDraft] = useState<GovernancePolicy | null>(policy);
  useEffect(() => setDraft(policy), [policy]);
  if (!draft) return null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(policy);
  const budgetField = (key: keyof GovernancePolicy['budget'], label: string, hint?: string) => (
    <FormField label={label} hint={hint}>
      <input
        style={inputStyle}
        type="number"
        min={0}
        value={(draft.budget[key] as number | null | undefined) ?? ''}
        placeholder="Sem limite"
        onChange={e =>
          setDraft({
            ...draft,
            budget: {
              ...draft.budget,
              [key]: e.target.value === '' ? null : Number(e.target.value),
            },
          })
        }
      />
    </FormField>
  );
  return (
    <>
      <Section title="Identidade">
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
          {graph.scopeKind === 'main'
            ? 'Organização principal: recursos sem canal.'
            : graph.scopeKind === 'video_channel'
              ? 'Canal de vídeo isolado (ADR-013): equipe, arquivos, contas e memória próprios.'
              : 'Organização isolada.'}
        </div>
      </Section>
      <Section title="Autonomia administrativa das IAs">
        <FormField label="Modo" hint={AUTONOMY.find(a => a.id === draft.autonomyMode)?.hint}>
          <select
            style={inputStyle}
            value={draft.autonomyMode}
            onChange={e => setDraft({ ...draft, autonomyMode: e.target.value as AutonomyMode })}
          >
            {AUTONOMY.map(a => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </FormField>
        <div className="bp-checkgrid">
          {PERMISSIONS.map(p => (
            <label key={p.id} className="bp-check">
              <input
                type="checkbox"
                checked={draft.permissions[p.id] === true}
                onChange={e =>
                  setDraft({
                    ...draft,
                    permissions: { ...draft.permissions, [p.id]: e.target.checked },
                  })
                }
              />
              {p.label}
            </label>
          ))}
        </div>
      </Section>
      <Section title="Orçamento e limites" open={false}>
        {budgetField('maxAgentsCreatedPerDay', 'Agentes criados por IA em 24 h')}
        {budgetField('maxDelegationDepth', 'Profundidade máxima de delegação')}
        {budgetField('maxTokensPerTask', 'Tokens por tarefa')}
        {budgetField('maxCostPerTaskUsd', 'Custo por tarefa (US$)')}
        {budgetField('dailyCostUsd', 'Custo diário (US$)')}
        {budgetField('monthlyCostUsd', 'Custo mensal (US$)')}
        {budgetField('maxRetries', 'Tentativas por etapa')}
        {budgetField('maxRevisions', 'Revisões por etapa')}
        <label className="bp-check">
          <input
            type="checkbox"
            checked={draft.budget.preferEconomicalModels === true}
            onChange={e =>
              setDraft({
                ...draft,
                budget: { ...draft.budget, preferEconomicalModels: e.target.checked },
              })
            }
          />
          Preferir modelos econômicos
        </label>
      </Section>
      <SaveBar
        dirty={dirty}
        busy={busy}
        onReset={() => setDraft(policy)}
        onSave={() =>
          void savePolicy({
            autonomyMode: draft.autonomyMode,
            permissions: draft.permissions,
            budget: draft.budget,
          })
        }
      />
    </>
  );
};

// ----------------------------------------------------------------------------
// Agent
// ----------------------------------------------------------------------------

const AgentProps: React.FC<PanelProps & { node: BlueprintNode }> = ({
  node,
  entities,
  channelId,
  apply,
  busy,
  converse,
  locate,
  onDelete,
  onDuplicate,
}) => {
  const agent = entities.agents.find(a => a.id === node.entityId);
  const d = usePatchDraft(agent);
  const scopeAgents = entities.agents.filter(
    a => a.active && (a.channelId ?? null) === (channelId ?? null) && a.id !== agent?.id
  );
  const roles = entities.roles.filter(r => r.active && (!r.channelId || r.channelId === channelId));
  const depts = entities.departments.filter(
    x => x.active && (!x.channelId || x.channelId === channelId)
  );
  const accountId = val<string>(d.draft, agent, 'providerConfigId', '');
  const models = useMemo(
    () => entities.models.filter(m => m.providerConfigId === accountId),
    [entities.models, accountId]
  );
  if (!agent) return null;

  const save = async () => {
    const patch = d.patch();
    if (Object.keys(patch).length === 0) return d.reset();
    if ('providerConfigId' in patch) {
      const acct = entities.accounts.find(a => a.id === patch.providerConfigId);
      if (acct) patch.providerAdapterId = acct.adapterId;
    }
    if (
      await apply(
        [{ op: 'update', entity: 'agent', id: agent.id, patch }],
        `Agente "${agent.name}" alterado`
      )
    )
      d.reset();
  };
  const select = (key: string, options: Array<{ id: string; name: string }>, empty: string) => (
    <select
      style={inputStyle}
      value={val<string>(d.draft, agent, key, '')}
      onChange={e => d.set(key, e.target.value || null)}
    >
      <option value="">{empty}</option>
      {options.map(o => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );

  return (
    <>
      <div className="bp-actions">
        <Button size="sm" variant="primary" onClick={() => converse(agent)}>
          Conversar
        </Button>
        {agent.characterId && (
          <Button size="sm" onClick={() => locate(agent)}>
            Ver na mansão
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => onDuplicate(node)}>
          Duplicar
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onDelete(node)}>
          Excluir
        </Button>
      </div>
      <Section title="Identidade">
        <FormField label="Nome">
          <input
            style={inputStyle}
            value={val(d.draft, agent, 'name', '')}
            onChange={e => d.set('name', e.target.value)}
          />
        </FormField>
        <FormField label="Descrição">
          <textarea
            style={{ ...inputStyle, minHeight: 54 }}
            value={val(d.draft, agent, 'description', '')}
            onChange={e => d.set('description', e.target.value)}
          />
        </FormField>
        <FormField label="Estado operacional">
          <select
            style={inputStyle}
            value={val(d.draft, agent, 'availability', 'available')}
            onChange={e => d.set('availability', e.target.value)}
          >
            <option value="available">Disponível</option>
            <option value="busy">Ocupado</option>
            <option value="offline">Offline</option>
            <option value="disabled">Desativado</option>
          </select>
        </FormField>
      </Section>
      <Section title="Cargo e departamento">
        <FormField label="Cargo">{select('roleId', roles, 'Sem cargo')}</FormField>
        <FormField
          label="Departamento"
          hint="Quem está no departamento responde ao orquestrador dele, automaticamente."
        >
          {select('departmentId', depts, 'Sem departamento')}
        </FormField>
        <FormField label="Responde a">
          <span>
            {scopeAgents.find(a => a.id === agent.supervisorProfileId)?.name ??
              'ninguém (é o CEO ou ainda não há orquestrador)'}
          </span>
        </FormField>
      </Section>
      <Section title="Provedor e modelo">
        <FormField
          label="Conta de IA"
          hint={accountId ? undefined : `Sem conta: usa o runtime "${agent.providerAdapterId}".`}
        >
          {select(
            'providerConfigId',
            entities.accounts.map(a => ({
              id: a.id,
              name: `${a.name}${a.enabled ? '' : ' (desativada)'}`,
            })),
            'Nenhuma conta'
          )}
        </FormField>
        <FormField
          label="Modelo"
          hint={
            models.length === 0 && accountId
              ? 'Nenhum modelo descoberto nesta conta ainda.'
              : undefined
          }
        >
          {select(
            'modelId',
            [
              { id: 'auto', name: 'Automático (o CEO escolhe por etapa e cota)' },
              ...models.filter(m => m.available).map(m => ({ id: m.id, name: m.name })),
            ],
            'Padrão da conta'
          )}
        </FormField>
      </Section>
      <Section title="Instruções e personalidade">
        <FormField label="Instruções do agente (system prompt)">
          <textarea
            style={{ ...inputStyle, minHeight: 120, fontFamily: 'var(--font-mono)' }}
            value={val(d.draft, agent, 'systemPrompt', '')}
            onChange={e => d.set('systemPrompt', e.target.value)}
          />
        </FormField>
      </Section>
      <Section title="Capacidades e limites" open={false}>
        <FormField
          label="Ferramentas permitidas"
          hint="Uma por linha. Ferramentas reais dependem da permissão do cargo e da organização."
        >
          <textarea
            style={{ ...inputStyle, minHeight: 54 }}
            value={val<string[]>(d.draft, agent, 'tools', []).join('\n')}
            onChange={e => d.set('tools', lines(e.target.value))}
          />
        </FormField>
        <FormField label="Habilidades">
          <textarea
            style={{ ...inputStyle, minHeight: 54 }}
            value={val<string[]>(d.draft, agent, 'skills', []).join('\n')}
            onChange={e => d.set('skills', lines(e.target.value))}
          />
        </FormField>
        <FormField label="Diretório de trabalho">
          <input
            style={inputStyle}
            value={val(d.draft, agent, 'workingDirectory', '')}
            onChange={e => d.set('workingDirectory', e.target.value || null)}
          />
        </FormField>
      </Section>
      <SaveBar dirty={d.dirty} busy={busy} onSave={() => void save()} onReset={d.reset} />
    </>
  );
};

// ----------------------------------------------------------------------------
// Department
// ----------------------------------------------------------------------------

const DepartmentProps: React.FC<PanelProps & { node: BlueprintNode }> = ({
  node,
  entities,
  channelId,
  apply,
  busy,
  onDelete,
}) => {
  const dept = entities.departments.find(x => x.id === node.entityId);
  const d = usePatchDraft(dept);
  if (!dept) return null;
  const shared = !dept.channelId && Boolean(channelId);
  const scopeAgents = entities.agents.filter(
    a => a.active && (a.channelId ?? null) === (channelId ?? null)
  );
  const settings = val<Department['settings']>(d.draft, dept, 'settings', {});
  const save = async () => {
    const patch = d.patch();
    if (Object.keys(patch).length === 0) return d.reset();
    if (
      await apply(
        [{ op: 'update', entity: 'department', id: dept.id, patch }],
        `Departamento "${dept.name}" alterado`
      )
    )
      d.reset();
  };
  if (shared) {
    return (
      <Section title="Departamento compartilhado">
        Este departamento pertence à Organização principal e só pode ser editado lá.
      </Section>
    );
  }
  return (
    <>
      <div className="bp-actions">
        <Button size="sm" variant="ghost" onClick={() => onDelete(node)}>
          Excluir
        </Button>
      </div>
      <Section title="Identidade">
        <FormField label="Nome">
          <input
            style={inputStyle}
            value={val(d.draft, dept, 'name', '')}
            onChange={e => d.set('name', e.target.value)}
          />
        </FormField>
        <FormField label="Descrição e objetivos">
          <textarea
            style={{ ...inputStyle, minHeight: 64 }}
            value={val(d.draft, dept, 'description', '')}
            onChange={e => d.set('description', e.target.value)}
          />
        </FormField>
        <FormField
          label="Orquestrador"
          hint="Organiza o departamento, configura as IAs e distribui as tarefas. É o responsável automático."
        >
          <select
            style={inputStyle}
            value={val(d.draft, dept, 'managerProfileId', '')}
            onChange={e => d.set('managerProfileId', e.target.value || null)}
          >
            <option value="">Sem orquestrador</option>
            {scopeAgents.map(a => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </FormField>
      </Section>
      <Section title="ADM do orquestrador">
        <FormField
          label="ADM"
          hint="A pessoa que administra este orquestrador. Login Google virá depois."
        >
          <input
            style={inputStyle}
            placeholder="Você"
            value={settings.adminName ?? ''}
            onChange={e => d.set('settings', { ...settings, adminName: e.target.value })}
          />
        </FormField>
      </Section>
      <Section title="Configurações de trabalho" open={false}>
        <label className="bp-check">
          <input
            type="checkbox"
            checked={settings.requireSupervisorApproval === true}
            onChange={e =>
              d.set('settings', { ...settings, requireSupervisorApproval: e.target.checked })
            }
          />
          Exigir aprovação do supervisor nas entregas
        </label>
        <FormField label="Workflows simultâneos">
          <input
            style={inputStyle}
            type="number"
            min={1}
            max={32}
            value={settings.maxConcurrentWorkflows ?? ''}
            onChange={e =>
              d.set('settings', {
                ...settings,
                maxConcurrentWorkflows: e.target.value ? Number(e.target.value) : undefined,
              })
            }
          />
        </FormField>
      </Section>
      <SaveBar dirty={d.dirty} busy={busy} onSave={() => void save()} onReset={d.reset} />
    </>
  );
};

// ----------------------------------------------------------------------------
// Role
// ----------------------------------------------------------------------------

const RoleProps: React.FC<PanelProps & { node: BlueprintNode }> = ({
  node,
  entities,
  channelId,
  apply,
  busy,
  onDelete,
  onDuplicate,
}) => {
  const role = entities.roles.find(r => r.id === node.entityId);
  const d = usePatchDraft(role);
  if (!role) return null;
  const library = !role.channelId && Boolean(channelId);
  const save = async () => {
    const patch = d.patch();
    if (Object.keys(patch).length === 0) return d.reset();
    if (
      await apply(
        [{ op: 'update', entity: 'role', id: role.id, patch }],
        `Cargo "${role.name}" alterado`
      )
    )
      d.reset();
  };
  const ro = library;
  return (
    <>
      <div className="bp-actions">
        <Button size="sm" variant={library ? 'primary' : 'ghost'} onClick={() => onDuplicate(node)}>
          {library ? 'Personalizar nesta organização' : 'Duplicar'}
        </Button>
        {!library && (
          <Button size="sm" variant="ghost" onClick={() => onDelete(node)}>
            Excluir
          </Button>
        )}
      </div>
      {library && (
        <div className="bp-issue bp-issue--info">
          Cargo da biblioteca compartilhada: o que ele faz vale para todas as organizações. Para
          mudar só aqui, personalize-o.
        </div>
      )}
      <Section title="Definição">
        <FormField label="Nome">
          <input
            style={inputStyle}
            disabled={ro}
            value={val(d.draft, role, 'name', '')}
            onChange={e => d.set('name', e.target.value)}
          />
        </FormField>
        <FormField label="Descrição">
          <textarea
            style={{ ...inputStyle, minHeight: 54 }}
            disabled={ro}
            value={val(d.draft, role, 'description', '')}
            onChange={e => d.set('description', e.target.value)}
          />
        </FormField>
        <FormField label="Categoria">
          <select
            style={inputStyle}
            disabled={ro}
            value={val(d.draft, role, 'roleCategory', 'executor')}
            onChange={e => d.set('roleCategory', e.target.value)}
          >
            <option value="executor">Executor</option>
            <option value="reviewer">Revisor</option>
            <option value="supervisor">Supervisor</option>
            <option value="hybrid">Híbrido</option>
          </select>
        </FormField>
        <FormField label="Instruções do cargo">
          <textarea
            style={{ ...inputStyle, minHeight: 100, fontFamily: 'var(--font-mono)' }}
            disabled={ro}
            value={val(d.draft, role, 'systemInstructions', '')}
            onChange={e => d.set('systemInstructions', e.target.value)}
          />
        </FormField>
      </Section>
      <Section title="Contratos de entrada e saída" open={false}>
        <FormField
          label="Entrada esperada"
          hint="Contratos versionados (ex.: research_briefing.v1) viram portas tipadas."
        >
          <textarea
            style={{ ...inputStyle, minHeight: 44 }}
            disabled={ro}
            value={val(d.draft, role, 'expectedInputFormat', '')}
            onChange={e => d.set('expectedInputFormat', e.target.value)}
          />
        </FormField>
        <FormField label="Saída entregue">
          <textarea
            style={{ ...inputStyle, minHeight: 44 }}
            disabled={ro}
            value={val(d.draft, role, 'expectedOutputFormat', '')}
            onChange={e => d.set('expectedOutputFormat', e.target.value)}
          />
        </FormField>
        <FormField label="Critérios de conclusão" hint="Um por linha.">
          <textarea
            style={{ ...inputStyle, minHeight: 54 }}
            disabled={ro}
            value={val<string[]>(d.draft, role, 'completionCriteria', []).join('\n')}
            onChange={e => d.set('completionCriteria', lines(e.target.value))}
          />
        </FormField>
        <FormField label="Critérios de qualidade" hint="Um por linha.">
          <textarea
            style={{ ...inputStyle, minHeight: 54 }}
            disabled={ro}
            value={val<string[]>(d.draft, role, 'qualityCriteria', []).join('\n')}
            onChange={e => d.set('qualityCriteria', lines(e.target.value))}
          />
        </FormField>
      </Section>
      {!ro && <SaveBar dirty={d.dirty} busy={busy} onSave={() => void save()} onReset={d.reset} />}
    </>
  );
};

// ----------------------------------------------------------------------------
// Workflow
// ----------------------------------------------------------------------------

const WorkflowProps: React.FC<PanelProps & { node: BlueprintNode }> = ({
  node,
  entities,
  apply,
  busy,
  openWorkflow,
  onDelete,
}) => {
  const wf = entities.workflows.find(w => w.id === node.entityId);
  const d = usePatchDraft(wf);
  if (!wf) return null;
  const save = async () => {
    const patch = d.patch();
    if (Object.keys(patch).length === 0) return d.reset();
    if (
      await apply(
        [{ op: 'update', entity: 'workflow', id: wf.id, patch }],
        `Workflow "${wf.name}" alterado`
      )
    )
      d.reset();
  };
  return (
    <>
      <div className="bp-actions">
        <Button size="sm" variant="primary" onClick={() => openWorkflow(wf.id)}>
          Abrir fluxo
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onDelete(node)}>
          Desativar
        </Button>
      </div>
      <Section title="Identidade">
        <FormField label="Nome">
          <input
            style={inputStyle}
            value={val(d.draft, wf, 'name', '')}
            onChange={e => d.set('name', e.target.value)}
          />
        </FormField>
        <FormField label="Descrição">
          <textarea
            style={{ ...inputStyle, minHeight: 54 }}
            value={val(d.draft, wf, 'description', '')}
            onChange={e => d.set('description', e.target.value)}
          />
        </FormField>
        <FormField label="Revisões máximas por etapa">
          <input
            style={inputStyle}
            type="number"
            min={0}
            max={10}
            value={val(d.draft, wf, 'maxRevisions', 2)}
            onChange={e => d.set('maxRevisions', Number(e.target.value))}
          />
        </FormField>
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
          {wf.steps.length} etapa(s) · versão {wf.currentVersion}
        </div>
      </Section>
      <SaveBar dirty={d.dirty} busy={busy} onSave={() => void save()} onReset={d.reset} />
    </>
  );
};

// ----------------------------------------------------------------------------
// Workflow step (workflow view)
// ----------------------------------------------------------------------------

const StepProps: React.FC<PanelProps & { node: BlueprintNode }> = ({
  node,
  graph,
  entities,
  channelId,
  apply,
  busy,
  onDelete,
}) => {
  const wf = entities.workflows.find(w => w.id === graph.workflowId);
  const step = wf?.steps.find(s => s.key === node.entityId);
  const d = usePatchDraft(step);
  if (!wf || !step) return null;
  const roles = entities.roles.filter(r => r.active && (!r.channelId || r.channelId === channelId));
  const scopeAgents = entities.agents.filter(
    a => a.active && (a.channelId ?? null) === (channelId ?? null)
  );
  const retry = val<WorkflowStep['retryPolicy']>(d.draft, step, 'retryPolicy', step.retryPolicy);
  const assigneeType = val<string>(d.draft, step, 'assigneeType', 'role');
  const save = async () => {
    const patch = d.patch();
    if (Object.keys(patch).length === 0) return d.reset();
    const cleaned = Object.fromEntries(
      Object.entries(patch).map(([k, v]) => [k, v === null ? undefined : v])
    );
    const steps = wf.steps.map(s => (s.key === step.key ? { ...s, ...cleaned } : s));
    if (
      await apply(
        [{ op: 'update', entity: 'workflow', id: wf.id, patch: { steps } }],
        `Etapa "${step.name}" alterada`
      )
    )
      d.reset();
  };
  return (
    <>
      <div className="bp-actions">
        <Button size="sm" variant="ghost" onClick={() => onDelete(node)}>
          Remover etapa
        </Button>
      </div>
      <Section title="Etapa">
        <FormField label="Nome">
          <input
            style={inputStyle}
            value={val(d.draft, step, 'name', '')}
            onChange={e => d.set('name', e.target.value)}
          />
        </FormField>
        <FormField label="Tipo">
          <select
            style={inputStyle}
            value={val(d.draft, step, 'stepType', 'execution')}
            onChange={e => d.set('stepType', e.target.value)}
          >
            <option value="execution">Execução</option>
            <option value="review">Revisão (aceita, recusa ou pede revisão)</option>
            <option value="supervisor_approval">Aprovação humana / do supervisor</option>
          </select>
        </FormField>
        <FormField label="Responsável">
          <select
            style={inputStyle}
            value={assigneeType}
            onChange={e => d.set('assigneeType', e.target.value)}
          >
            <option value="role">Qualquer agente com o cargo</option>
            <option value="agent_profile">Um agente específico</option>
          </select>
        </FormField>
        {assigneeType === 'role' ? (
          <FormField label="Cargo">
            <select
              style={inputStyle}
              value={val(d.draft, step, 'roleId', '')}
              onChange={e => d.set('roleId', e.target.value || null)}
            >
              <option value="">—</option>
              {roles.map(r => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </FormField>
        ) : (
          <FormField label="Agente">
            <select
              style={inputStyle}
              value={val(d.draft, step, 'assigneeProfileId', '')}
              onChange={e => d.set('assigneeProfileId', e.target.value || null)}
            >
              <option value="">—</option>
              {scopeAgents.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </FormField>
        )}
        <FormField label="Instruções">
          <textarea
            style={{ ...inputStyle, minHeight: 80 }}
            value={val(d.draft, step, 'instructions', '')}
            onChange={e => d.set('instructions', e.target.value)}
          />
        </FormField>
      </Section>
      <Section title="Critérios e tentativas" open={false}>
        <FormField label="Critérios de aceite" hint="Um por linha.">
          <textarea
            style={{ ...inputStyle, minHeight: 54 }}
            value={val<string[]>(d.draft, step, 'acceptanceCriteria', []).join('\n')}
            onChange={e => d.set('acceptanceCriteria', lines(e.target.value))}
          />
        </FormField>
        <FormField label="Revisões máximas">
          <input
            style={inputStyle}
            type="number"
            min={0}
            max={10}
            value={retry.maxRevisions}
            onChange={e => d.set('retryPolicy', { ...retry, maxRevisions: Number(e.target.value) })}
          />
        </FormField>
        <FormField label="Tentativas em falha">
          <input
            style={inputStyle}
            type="number"
            min={0}
            max={10}
            value={retry.maxRetries}
            onChange={e => d.set('retryPolicy', { ...retry, maxRetries: Number(e.target.value) })}
          />
        </FormField>
        <FormField label="Tempo limite (segundos)">
          <input
            style={inputStyle}
            type="number"
            min={1}
            value={Math.round(retry.timeoutMs / 1000)}
            onChange={e =>
              d.set('retryPolicy', {
                ...retry,
                timeoutMs: Math.max(1, Number(e.target.value)) * 1000,
              })
            }
          />
        </FormField>
      </Section>
      <SaveBar dirty={d.dirty} busy={busy} onSave={() => void save()} onReset={d.reset} />
    </>
  );
};
