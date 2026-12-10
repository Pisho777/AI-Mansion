# Contrato — Sessões ativas (cada conversa é um bot) e Workflows de agentes

Status: **publicado** (2026-12-10). Protocolo da ponte: continua `BRIDGE_PROTOCOL_VERSION = '1.0'`
(só campos e um tipo de evento **aditivos**; nenhum protocolo paralelo).

Consumidores: Central (React, `src/renderer`), cliente Godot (`godot/scripts/backend_client.gd`).
Produtor: `MansionRuntime` (`src/main/runtime/mansion-runtime.ts`) via `LocalBridgeServer` (HTTP + WebSocket) e IPC.

---

## 1. Sessão ativa (`ActiveSessionView`)

Tipo em `src/shared/types/bridge.ts`. Uma conversa = um bot.

| Campo | Tipo | Significado |
|---|---|---|
| `sessionId` | string | id da conversa (`ConversationSession.id`). Chave única do bot. |
| `characterId` | string | personagem da mansão dono da conversa |
| `characterName` | string | nome de exibição do personagem (placa) |
| `agentId` | string | instância de runtime/adaptador que executa (`hermes`, `codex`, `claude`, `prov_xxx`…) |
| `agentProfileId` | string \| null | agente operacional escolhido para a conversa (ADR-012); `null` = padrão do personagem |
| `providerId` | string \| null | conta (`provider_configs.id`) usada; `null` se não resolvida |
| `providerKind` | string \| null | tipo do provedor (`hermes`, `codex`, `claude`, `antigravity`, `ollama`, `lmstudio`, `openai`, `anthropic`, `google`, `nvidia`, `mock`) — usado para agrupar o painel lateral |
| `modelId` | string | modelo vinculado à conversa (`''` = padrão do provedor) |
| `title` | string | título da conversa (nome do bot) |
| `operationalStatus` | `AgentStatus` | ver §1.2 |
| `activeTool` | string \| null | ferramenta em execução nesta conversa |
| `connected` | boolean | instância de runtime conectada e saudável |
| `running` | boolean | há um turno em execução nesta conversa agora |
| `lastError` | string \| null | último erro deste turno (sanitizado, sem segredos) |
| `lastMessageAt` | number | epoch ms da última mensagem |
| `updatedAt` | number | epoch ms da última mudança de estado |

Nunca contém API keys, tokens ou caminhos de segredo.

### 1.1 Quais sessões entram

- Só sessões com `status = 'active'` (arquivadas nunca entram).
- Todas as que têm turno em execução (`running = true`), mais as mais recentes por `lastMessageAt`,
  até `ACTIVE_SESSIONS_LIMIT = 24` no total. Ordem: em execução primeiro, depois mais recente.
- Estado operacional é **isolado por `sessionId`**: dois chats do mesmo provedor não compartilham
  `operationalStatus` nem `activeTool`.

### 1.2 `operationalStatus` por sessão

Mesmo enum `AgentStatus`. Os que a sessão realmente usa:

| Valor | Quando |
|---|---|
| `idle` | sem turno em execução |
| `thinking` | turno iniciado, sem ferramenta ativa |
| `working` / `researching` | ferramenta em uso (`researching` para busca/navegação web) |
| `waiting_approval` | turno parado esperando aprovação do Master |
| `waiting_response` / `finalizing` | quando o adaptador informa |
| `error` | o último turno falhou (fica até o próximo turno) |
| `disconnected` | runtime da conversa desconectado e sem turno |

Clientes visuais que só desenham `idle/thinking/working/waiting_approval/error` devem mapear:
`researching|waiting_response|finalizing → working`, `disconnected|offline|initializing → idle` com `connected=false`.

### 1.3 Onde ler

| Canal | Forma |
|---|---|
| Snapshot HTTP `GET /v1/snapshot` e WS `welcome`/`snapshot` | novo campo `activeSessions: ActiveSessionView[]` em `BridgeSnapshot` |
| HTTP `GET /v1/sessions/active` | `{ sessions: ActiveSessionView[] }` |
| IPC (Central) | `window.aiMansion.agentChat.activeSessions()` → `ActiveSessionView[]` |
| IPC push (Central) | `window.aiMansion.agentChat.onSessionState(cb)` (retorna função para cancelar) recebe `{ session: ActiveSessionView }` |

### 1.4 Evento WebSocket `session.state_changed`

Envelope padrão `BridgeEventEnvelope` com `event_type: 'session.state_changed'`,
`session_id`, `character_id`, `agent_id` preenchidos e:

```json
{ "payload": { "session": { /* ActiveSessionView completo */ } } }
```

Emitido quando muda qualquer campo relevante (status, ferramenta, conexão, título, modelo, provedor),
na criação da conversa e no fim de cada turno. Sem duplicatas consecutivas idênticas.
O cliente substitui o bot inteiro pelo `payload.session` (não é delta).
`session.created` continua existindo (payload `session: ConversationSession`).

---

## 2. Perfil de trabalho do agente (Cargo, Função, Personalidade, Ferramentas, Diretórios)

Sem tabelas novas: o modelo organizacional já existente cobre o pedido. Mapeamento oficial:

| Campo do painel | Fonte (tipo, `src/shared/types`) | IPC para ler / salvar |
|---|---|---|
| **Cargo** | `OrganizationalRole` (`name`, `roleCategory`) ligado por `OrganizationalAgentProfile.roleId` | `org.listRoles` / `org.saveRole`; `org.saveAgent({ roleId })` |
| **Função** | `OrganizationalAgentProfile.description` (+ `systemPrompt` como instruções da função) | `org.saveAgent({ description, systemPrompt })` |
| **Personalidade** | `AgentPersonalityProfile` com `agentProfileId` = id do agente | `personalities.get({ agentProfileId })` / `personalities.save` |
| **Ferramentas habilitadas** | `OrganizationalAgentProfile.tools` (lista permitida) e `permissions.allowTools` / `denyTools` | `org.saveAgent({ tools, permissions })` |
| **Diretórios liberados** | `OrganizationalAgentProfile.workingDirectory` (principal) + `permissions.allowRead` / `allowWrite` / `denyPaths` | `org.saveAgent({ workingDirectory, permissions })` — validado pelo `PermissionManager` |
| Provedor/conta e modelo | `providerConfigId`, `modelId` (ADR-012) | `org.saveAgent` |

Diretórios fora das áreas permitidas pela política (`docs/seguranca/AI-MANSION-AGENT-RULES.md` §3)
continuam bloqueados pelo `PermissionManager`; o painel só edita a lista.

## 3. Workflow (IA X termina → passa para IA Y → … → IA final aceita ou recusa)

Também usa o modelo existente (`WorkflowDefinition`, `organizational-workflows-architecture.md`):

- Um workflow é uma lista ordenada de `WorkflowStep` (`orderIndex`). O encadeamento é
  `dependsOnStepKeys` (passo Y depende de X ⇒ X termina e entrega para Y via `TaskHandoff`).
- Cada passo aponta para um agente: `assigneeType: 'agent_profile'` + `assigneeProfileId`
  (ou para um cargo: `assigneeType: 'role'` + `roleId`).
- Passos de execução: `stepType: 'execution'`.
- **IA final que aceita ou recusa**: último passo com `stepType: 'review'` (revisor) ou
  `'supervisor_approval'`. A decisão é um `ReviewDecision.decision`:
  `approved` (aceita, workflow concluído), `rejected` (recusa, workflow falha),
  `revision_requested` (volta para o passo anterior até `maxRevisions`), `escalated` (sobe ao Master).
- Critérios por passo: `acceptanceCriteria`, `entryCriteria`, `retryPolicy`.

Editor sugerido para a Central (forma linear, a mais simples para o Master):

```ts
// Encadeamento linear: cada passo depende do anterior; o último é o revisor final
const input: WorkflowInput = {
  name: 'Feature com revisão',
  steps: [
    { key: 'dev', name: 'Implementar', orderIndex: 0, assigneeType: 'agent_profile', assigneeProfileId: 'ag_codex', stepType: 'execution' },
    { key: 'qa', name: 'Testar', orderIndex: 1, assigneeType: 'agent_profile', assigneeProfileId: 'ag_claude', stepType: 'execution', dependsOnStepKeys: ['dev'] },
    { key: 'final', name: 'Aceitar ou recusar', orderIndex: 2, assigneeType: 'agent_profile', assigneeProfileId: 'ag_hermes', stepType: 'review', dependsOnStepKeys: ['qa'], acceptanceCriteria: ['testes passam'] },
  ],
};
```

| Ação | IPC (`window.aiMansion.org.*`) |
|---|---|
| listar / salvar / ativar | `listWorkflows`, `saveWorkflow(WorkflowInput)`, `setWorkflowActive` |
| versões | `listWorkflowVersions` |
| executar | `startProjectWorkflow(ProjectRunStartRequest)` |
| acompanhar | `listHandoffs`, `listDeliverables`, `listReviews`, `org:monitoring` |
| decisão do Master | `submitMasterReview` |

Validação no backend (`OrganizationService.saveWorkflow`): chaves únicas, dependências existentes,
sem ciclos, responsável obrigatório por passo.

---

## 4. Provedores semeados por padrão

`ProviderManager.seedFromRuntimeConfig()` garante uma conta padrão de cada CLI, inclusive em bancos já
existentes: `hermes`, `codex`, `antigravity`, `claude` (+ `ollama`, `lmstudio`, `mock` quando
configurados). Contas Cloud API (`openai`, `anthropic`, `google`, `nvidia`) são criadas pelo Master na
Central com a chave guardada no `SecretsManager`/DPAPI.

## 5. Depende do Master (login/chave real)

- Executar turnos reais em Claude Code, Codex, Antigravity e Cloud APIs exige login/chave do Master;
  sem isso `connected=false` e a sessão fica `idle`/`disconnected` — nada é simulado como sucesso.
