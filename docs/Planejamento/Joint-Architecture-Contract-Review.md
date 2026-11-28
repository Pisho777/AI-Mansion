# AI MANSION — Revisão Conjunta dos Contratos Arquiteturais
## Auditoria Técnica Hermes + Checklist Antigravity

**Data:** 2026-11-27  
**Versão:** 1.0  
**Autor:** Hermes (auditoria)  
**Destino:** `D:\Github\AI MANSION\docs\Planejamento\Joint-Architecture-Contract-Review.md`

---

## Sumário Executivo

Esta revisão examina a compatibilidade entre os **contratos arquiteturais definidos pelo Hermes** (tipos compartilhados, interfaces, eventos, estados) e a **implementação realizada pelo Antigravity** (AdapterRegistry, AdapterHost, adapter-worker, HermesAdapter, MockAdapter, SecurityManager, ApprovalManager, PathValidator, SecretsManager, IPC handlers, Preload bridge).

**Resultado geral:** **COMPATÍVEL COM RESSALVAS** — A estrutura técnica está implementada e testada (42/42 testes passam, typecheck/lint/format OK), mas existem pontos de atenção que precisam de revisão conjunta antes de congelar os contratos.

---

## 1. Matriz de Rastreabilidade

| Contrato | Definição (Hermes) | Implementação (Antigravity) | Consumidor | Responsável | Compatibilidade | Evidência |
|---|---|---|---|---|---|---|
| **AgentAdapter** | `src/shared/types/agent-adapter.ts:66-107` | `HermesAdapter`, `MockAdapter` implementam | `AdapterRegistry`, `AdapterHost` | Hermes (definição) / Antigravity (impl) | ✅ COMPATÍVEL | 42 testes passam |
| **AdapterConfig** | `src/shared/types/index.ts:172-182` | Usada em `AdapterRegistry.initialize()`, `HermesAdapter.initialize()` | Main, AdapterHost, Renderer | Hermes | ✅ COMPATÍVEL | Suporta hermes/codex/ollama/lmstudio/mock |
| **AgentCapabilities** | `src/shared/types/index.ts:42-52` | `HermesAdapter.refreshCapabilities()`, `MockAdapter`, `AdapterRegistry.healthCheckAll()` | Registry, UI, adapters | Hermes | ✅ COMPATÍVEL | Descoberta dinâmica via `/v1/capabilities` |
| **TypedAgentEvent** (discriminated union) | `src/shared/types/index.ts:55-126` | `HermesAdapter.mapHermesEvent()`, `MockAdapter.generateTurnEvents()`, `AdapterHost.emitEvent()` | Renderer (via `agent:event`), IPC handlers | Hermes | ✅ COMPATÍVEL | 10 tipos de evento, payloads tipados |
| **AgentEventType** | `src/shared/types/index.ts:126` | Usada em `TypedAgentEvent['type']` | Todos | Hermes | ✅ COMPATÍVEL | Type-safe narrowing |
| **AgentStatus** | `src/shared/types/index.ts:14-26` | `HermesAdapter.setStatus()`, `MockAdapter.setStatus()`, `AdapterHost` | Renderer, UI | Hermes | ✅ COMPATÍVEL | 12 status operacionais |
| **BehavioralState** | `src/shared/types/index.ts:28-39` | **Não consumido pela implementação atual** | Renderer (futuro) | Hermes | ⚠️ NÃO CONSUMIDO | Separado de AgentStatus — correto |
| **SessionConfig** | `src/shared/types/index.ts:134-143` | `AdapterRegistry.createSession()`, `AgentIPCHandlers.createSession()`, `HermesAdapter.createSession()` | Main, adapters | Hermes | ✅ COMPATÍVEL | Inclui permissions, tools, metadata |
| **Task / Subtask / TaskStatus / TaskResult** | `src/shared/types/index.ts:363-413` | **Definidos mas não usados na implementação atual** | Orquestração (Bloco H) | Hermes | ⚠️ NÃO IMPLEMENTADO | Aguarda Bloco H |
| **PermissionSet** | `src/shared/types/index.ts:158-170` | `PermissionManager`, `ApprovalManager`, `PathValidator` | SecurityManager, adapters | Hermes | ✅ COMPATÍVEL | Granular: read/write/delete/command/network/tool |
| **ApprovalRequest / ApprovalResolution** | `src/shared/types/security.ts:56-78` | `ApprovalManager.request()`, `HermesAdapter.resolveApproval()`, `MockAdapter` | Main, Renderer, adapters | Hermes | ✅ COMPATÍVEL | Timeout, default-decision, correlationId |
| **HealthCheckResult** | `src/shared/types/agent-adapter.ts:32-38` | `AdapterRegistry.healthCheckAll()`, `HermesAdapter.healthCheck()`, `MockAdapter.healthCheck()` | Registry, UI | Hermes | ✅ COMPATÍVEL | Inclui capabilities descobertas |
| **IPCChannels** | `src/shared/types/index.ts:437-481` | `src/main/ipc/channels.ts`, `src/main/ipc/handlers.ts`, `src/main/preload.ts` | Main ↔ Renderer | Hermes | ✅ COMPATÍVEL | Tipado, contextBridge seguro |
| **AdapterHost / AdapterRegistry** | `src/main/adapter-host.ts`, `src/main/adapters/index.ts` | Implementados no commit `3018812` | Main, adapters | Antigravity | ✅ COMPATÍVEL | UtilityProcess isolation |
| **adapter-worker** | `src/main/adapter-worker.ts` | Implementado, roda `HermesAdapter`/`MockAdapter` isolados | AdapterHost | Antigravity | ✅ COMPATÍVEL | traceId propagation |

---

## 2. Auditoria por Domínio

### 2.1 Tipos e Interfaces

| Item | Status | Observação |
|---|---|---|
| `AgentAdapter` interface | ✅ COMPATÍVEL | 8 métodos obrigatórios; `HermesAdapter` e `MockAdapter` implementam todos |
| `AdapterConfig` | ✅ COMPATÍVEL | Suporta 5 tipos de adapter; `hermes.apiKey` marcado como `***` nos tipos (não vaza) |
| `AgentCapabilities` | ✅ COMPATÍVEL | 10 capacidades booleanas; descoberta dinâmica em `HermesAdapter.refreshCapabilities()` |
| `SessionConfig` | ✅ COMPATÍVEL | Inclui `permissions?: PermissionSet` para sandbox por sessão |
| `MessageOptions` | ✅ COMPATÍVEL | `stream?: boolean`, `attachments`, `priority` |
| `PermissionSet` | ✅ COMPATÍVEL | 10 campos granulares; usado por `PermissionManager` |
| **Tipagem cross-process** | ✅ COMPATÍVEL | `@shared/types` importado em Main, AdapterHost, adapter-worker, preload, Renderer |
| **Duplicação** | ✅ NENHUMA | `agent-adapter.ts` re-exporta de `index.ts`; `security.ts` separado por domínio |

**Ressalva:** `BehavioralState` (estados visuais) está definido mas **não é consumido** pela implementação atual do Antigravity — aguarda integração com a Camada A (mundo visual).

---

### 2.2 Eventos e Comunicação

| Evento | Definição | Implementação HermesAdapter | Implementação MockAdapter | Propagação | Status |
|---|---|---|---|---|---|
| `status_change` | `AgentStatus` + previous | `setStatus()` emite | `setStatus()` emite | `AdapterHost.emitEvent()` → `onEvent()` listeners | ✅ |
| `message_delta` | `text`, `alreadyStreamed` | SSE `message.delta`/`interim` | `streamChunks` divide resposta | ✅ | ✅ |
| `message_complete` | `text`, `usage` | SSE `run.completed` | Final `message_complete` | ✅ | ✅ |
| `tool_start` | `tool`, `preview`, `toolCallId` | SSE `tool.started` | `simulateTools` | ✅ | ✅ |
| `tool_complete` | `tool`, `duration`, `preview`, `error` | SSE `tool.completed` | Após tool | ✅ | ✅ |
| `tool_error` | `tool`, `error`, `toolCallId` | SSE `tool.completed` com `error` | `simulateApproval` reject | ✅ | ✅ |
| `approval_request` | `approvalId`, `tool`, `preview`, `toolCallId` | SSE `approval.request` | `simulateApproval` | ✅ | ✅ |
| `turn_complete` | `status`, `usage` | SSE `run.completed/failed/cancelled` | Final | ✅ | ✅ |
| `error` | `message`, `code`, `recoverable` | `mapHttpError`, catch | `shouldFail` | ✅ | ✅ |

**Fluxo de propagação verificado:**
```
HermesAdapter/MockAdapter (adapter-worker)
    → AdapterHost (UtilityProcess IPC: stream_event, stream_end, adapter_event)
    → AdapterRegistry (onEvent listeners)
    → AgentIPCHandlers.sendMessage() → AGENT_IPC_CHANNELS.AGENT_EVENT
    → Preload (contextBridge) → Renderer (window.aiMansion.agents.onEvent)
```

**Ressalvas:**
1. **CorrelationId propagation:** `AdapterHost.handleWorkerMessage()` injeta `traceId` do request pai nos eventos de stream (linha 99-101 `adapter-worker.ts`). ✅ Correto.
2. **Adapter events vs Stream events:** `adapter_event` (status_change fora de stream) vs `stream_event` (dentro de sendMessage) — ambos propagam para `AgentIPCHandlers` → `AGENT_EVENT`. ✅ Separados.
3. **Renderer typing:** `preload.ts` expõe `TypedAgentEvent` via `agent:event` listener. ✅ Type-safe.

---

### 2.3 Estados e Ciclo de Vida

| Estado/Conceito | Definição | Implementação | Status |
|---|---|---|---|
| **AgentStatus** (operacional) | 12 valores: `offline` → `initializing` → `idle` → `thinking/working/researching/waiting_response/waiting_approval/finalizing` → `error/disconnected` | `HermesAdapter.setStatus()`, `MockAdapter.setStatus()` emitem `status_change` | ✅ Completo |
| **BehavioralState** (visual) | 10 valores: `idle/walking/seated/working_at_computer/conversing/reading/resting/sleeping/drinking_coffee/interacting_with_object` | **Não usado** na implementação atual | ⚠️ Pendente Camada A |
| **Session Lifecycle** | `createSession` → `sendMessage*` → `closeSession` | `AgentIPCHandlers.sessions` Map; `HermesAdapter.sessions` Map | ✅ Implementado |
| **Adapter Lifecycle** | `initialize` → `healthCheck` → `shutdown` | `AdapterRegistry.initialize()` chama ambos; `AdapterHost` gerencia worker process | ✅ Implementado |
| **Worker Process Lifecycle** | `spawnWorker()` → `exit` handler | `AdapterHost.spawnWorker()`, `child.on('exit')` emite `status_change: disconnected` | ✅ Implementado |
| **Recovery** | Reconexão após falha | `AdapterHost` re-spawn não implementado; `MockAdapter` reinicia estado | ⚠️ Parcial |

**Transições válidas (verificadas no código):**
- `offline` → `initializing` → `idle` (initialize)
- `idle` → `thinking` → `working`/`researching`/`waiting_approval` (sendMessage)
- `waiting_approval` → `working` (resolveApproval)
- Qualquer → `error` (falha)
- Qualquer → `disconnected` (worker exit)
- `error` → `idle` (após turn_complete failed)

**Ressalva:** Não há máquina de estados formal (ex: XState) validando transições — a validação é implícita no código. Recomenda-se documentar diagrama de transições.

---

### 2.4 Capacidades e Descoberta de Adaptadores

| Componente | Definição | Implementação | Status |
|---|---|---|---|
| `AdapterRegistry.discoverAdapters()` | `import.meta.glob('./*-adapter.ts')` + dynamic import | `src/main/adapters/index.ts:68-103` | ✅ Funcional |
| `AdapterRegistry.initialize()` | Carrega configs, instancia adapters, healthCheck | `src/main/adapters/index.ts:106-144` | ✅ Funcional |
| `HermesAdapter.refreshCapabilities()` | `GET /v1/capabilities` → atualiza `_capabilities` | `src/main/adapters/hermes-adapter.ts:628-659` | ✅ Implementado |
| `MockAdapter` capabilities | Configurável via `MockAdapterConfig` | `src/main/adapters/mock-adapter.ts:21-31,63-66` | ✅ Implementado |
| `AdapterHost` capabilities | Proxy para adapter interno; atualiza após healthCheck | `src/main/adapter-host.ts:138-146` | ✅ Implementado |
| `AgentCapabilities` schema | 10 booleanos | `src/shared/types/index.ts:42-52` | ✅ Definido |

**Fluxo de descoberta:**
1. `AdapterRegistry` descobre `*-adapter.ts` no diretório
2. Registra factory para cada adapter
3. `initialize(configs)` instancia apenas `enabled: true`
4. Chama `adapter.initialize(config)` → `adapter.healthCheck()`
5. `healthCheck()` pode retornar `capabilities` descobertas em runtime
6. `AdapterRegistry.getByCapability(cap)` filtra adapters

**Ressalva:** `resolveAdapterById()` em `adapter-worker.ts:44-53` usa **switch hardcoded** (`mock` | `hermes`) — novos adapters exigem modificar este arquivo. Isso contradiz a descoberta dinâmica do Registry. **Ponto para revisão conjunta.**

---

### 2.5 Sessões, Tarefas e Subtarefas

| Conceito | Definição | Implementação | Status |
|---|---|---|---|
| `SessionConfig` | `sessionId`, `characterId`, `model`, `instructions`, `tools`, `permissions`, `metadata` | `AgentIPCHandlers.createSession()`, `HermesAdapter.createSession()` | ✅ Implementado |
| `Task` / `Subtask` | Completo com `status`, `priority`, `dependencies`, `acceptanceCriteria`, `result` | **Definido em tipos, NÃO implementado** | ⚠️ Aguarda Bloco H |
| `TaskStatus` | 10 valores: `pending` → `assigned` → `running` → `waiting_approval` → `completed/failed/cancelled/rejected` | **Não usado** | ⚠️ Aguarda Bloco H |
| `TaskResult` | `success`, `output`, `files`, `error`, `reviewedBy`, `reviewNotes` | **Não usado** | ⚠️ Aguarda Bloco H |
| Associação sessão↔adapter | `AgentIPCHandlers.sessions` Map | `sessionId` → `{sessionId, adapterId}` | ✅ Implementado |
| Associação task↔agent | `Task.assignee: AdapterId` | **Não implementado** | ⚠️ Aguarda Bloco H |
| Rastreabilidade | `correlationId` propagado em `TraceContext` | `AgentIPCHandlers.sendMessage()` injeta `traceId` | ✅ Implementado |

**Observação:** A estrutura de tasks está **completa nos tipos** (pronta para Bloco H), mas a implementação de orquestração (Bloco H) ainda não iniciou. O IPC `task:*` em `main/index.ts` são **stubs** (retornam array vazio / objetos mock).

---

### 2.6 Permissões e Aprovações

| Componente | Responsabilidade | Implementação | Status |
|---|---|---|---|
| `PermissionSet` | Definição de allow/deny por operação | `src/shared/types/index.ts:158-170` | ✅ Definido |
| `PermissionManager` | Default-deny, avalia `PermissionAction`, integra `PathValidator` + `ApprovalManager` | `src/main/security/permission-manager.ts` (483 linhas) | ✅ Implementado |
| `PathValidator` | Anti-traversal, symlink escape, protected paths (Windows DPAPI) | `src/main/security/path-validator.ts` (187 linhas) | ✅ Implementado |
| `ApprovalManager` | Human-in-the-loop, timeouts por tipo, default-reject, `approve_always` | `src/main/security/approval-manager.ts` (171 linhas) | ✅ Implementado |
| `SecretsManager` | Electron `safeStorage` (DPAPI), sem fallback plaintext | `src/main/security/secrets-manager.ts` (130 linhas) | ✅ Implementado |
| Integração PermissionManager→ApprovalManager | `PermissionManager.enforce()` chama `ApprovalManager.request()` | Linha 114-155 `permission-manager.ts` | ✅ Integrado |
| Integração Adapter→Permission | `AgentIPCHandlers.resolveApproval()` chama ambos | Linha 216-236 `handlers.ts` | ✅ Integrado |
| `ApprovalType` | 6 tipos: `file_write`, `command_exec`, `network_request`, `spend_credits`, `delete`, `model_switch` | `src/shared/types/security.ts:8-10` | ✅ Definido |
| `PermissionOperationType` | 8 granular: `file_read`, `file_write`, `file_delete`, `command_exec`, `network_request`, `tool_use`, `spend_credits`, `model_switch` | `src/shared/types/security.ts:15-24` | ✅ Definido |

**Fluxo de aprovação verificado:**
```
Adapter (HermesAdapter) emite approval_request (SSE approval.request)
    → AdapterHost propaga adapter_event
    → AgentIPCHandlers (não intercepta — vai direto para Renderer via AGENT_EVENT)
    → Renderer mostra toast/painel
    → User decide → agent:resolveApproval IPC
    → AgentIPCHandlers.resolveApproval() → ApprovalManager.resolve() + Adapter.resolveApproval()
    → Adapter continua execução
```

**Ressalvas:**
1. **Duplicação de aprovação:** `HermesAdapter` tem seu próprio `pendingApprovals` Map E `ApprovalManager` gerencia aprovações globais. O `AgentIPCHandlers.resolveApproval()` chama **ambos** (linha 223-232). Funciona mas cria dois estados paralelos.
2. **ApprovalDecision vs AdapterApprovalDecision:** `ApprovalManager` usa `approve|reject|approve_always`; `AgentAdapter.resolveApproval()` usa `approve|reject`. `AgentIPCHandlers` mapeia `approve_always` → `approve` para o adapter (linha 226). ✅ Tratado.
3. **Timeouts:** `ApprovalManager` tem timeouts por tipo (30s-120s). `HermesAdapter` não tem timeout próprio — delega ao gateway. ✅ Consistente.

---

### 2.7 Comunicação Entre Processos (IPC)

| Camada | Arquivo | Responsabilidade | Status |
|---|---|---|---|
| **Shared Types** | `src/shared/types/index.ts:437-481` | `IPCChannels` const, `IPCMessage`, `IPCRequest`, `IPCResponse` | ✅ Definido |
| **Main → Renderer Channels** | `src/main/ipc/channels.ts` | Estende `IPC_CHANNELS` com `AGENT_EVENT`, `APPROVAL_REQUEST`, `APPROVAL_RESOLVED` | ✅ Definido |
| **Main Handlers** | `src/main/ipc/handlers.ts` | `AgentIPCHandlers` — Zod validation, TraceContext, Registry bridge | ✅ Implementado |
| **Main Entry** | `src/main/index.ts:217-259` | Registra `ipcMain.handle()` para todos canais `agent:*`, `session:*`, `task:*`, `config:*`, `system:*`, `vn:*`, `world:*` | ✅ Registrado |
| **Preload Bridge** | `src/main/preload.ts` | `contextBridge.exposeInMainWorld('aiMansion', {...})` — tipado, sanitizado | ✅ Implementado |
| **Renderer Types** | `src/main/preload.ts:197-260` | `declare global { interface Window { aiMansion: ... } }` | ✅ Type-safe |
| **Adapter ↔ Main** | `src/main/adapter-host.ts` + `src/main/adapter-worker.ts` | `UtilityProcess` IPC: `WorkerRequestMessage` / `WorkerResponseMessage` (stream_event, stream_end, adapter_event) | ✅ Implementado |

**Validação de segurança IPC:**
- ✅ `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` em `BrowserWindow` (`main/index.ts:178-187`)
- ✅ Preload expõe **apenas** APIs explícitas via `contextBridge` — sem `ipcRenderer` direto
- ✅ `sanitizeForLogging` remove secrets antes de log/renderer
- ✅ `AgentIPCHandlers` valida **todos** inputs com Zod schemas
- ✅ `AdapterHost` sanitiza env do worker (`createSanitizedWorkerEnv` — apenas `PATH`, `SYSTEMROOT`, etc.)
- ✅ `SecretsManager` usa `safeStorage` (DPAPI) — sem plaintext fallback
- ⚠️ `task:*` e `character:*` handlers em `main/index.ts` são **stubs** — não usam persistence layer real

**Fluxo completo verificado:**
```
Renderer: window.aiMansion.agents.sendMessage(sessionId, msg)
    → Preload: ipcRenderer.invoke('agent:sendMessage', payload)
    → Main: ipcMain.handle('agent:sendMessage') → AgentIPCHandlers.sendMessage()
    → TraceContext.runWith() cria traceId
    → AdapterRegistry.getAdapter(adapterId).sendMessage()
    → AdapterHost (se useUtilityProcess) → UtilityProcess IPC
    → adapter-worker → HermesAdapter/MockAdapter
    → Eventos: stream_event → AdapterHost.emitEvent() → AgentIPCHandlers sender → AGENT_EVENT
    → Preload: ipcRenderer.on('agent:event') → listener(TypedAgentEvent)
    → Renderer: callback(TypedAgentEvent)
```

---

## 3. Classificação Geral de Compatibilidade

| Domínio | Contratos Examinados | COMPATÍVEL | COM RESSALVAS | INCOMPATÍVEL | NÃO IMPLEMENTADO |
|---|---|---|---|---|---|
| Tipos e Interfaces | 12 | 11 | 1 (`BehavioralState` não consumido) | 0 | 0 |
| Eventos e Comunicação | 10 | 10 | 0 | 0 | 0 |
| Estados e Ciclo de Vida | 6 | 4 | 2 (Recovery parcial, BehavioralState não usado) | 0 | 0 |
| Capacidades e Descoberta | 7 | 6 | 1 (resolveAdapterById hardcoded) | 0 | 0 |
| Sessões/Tasks/Subtasks | 7 | 3 | 0 | 0 | 4 (Tasks aguardam Bloco H) |
| Permissões/Aprovações | 10 | 9 | 1 (Duplicação estado aprovação) | 0 | 0 |
| Comunicação IPC | 7 | 7 | 0 | 0 | 0 |
| **TOTAL** | **59** | **50** | **5** | **0** | **4** |

**Percentual:** 84.7% Compatível, 8.5% Com Ressalvas, 0% Incompatível, 6.8% Não Implementado (planejado para blocos futuros)

---

## 4. Principais Incompatibilidades / Ressalvas Identificadas

| ID | Domínio | Descrição | Impacto | Ação Requerida |
|---|---|---|---|---|
| **R-01** | Capacidades | `adapter-worker.ts:resolveAdapterById()` usa switch hardcoded (`mock`/`hermes`); novos adapters exigem modificar este arquivo | Quebra descoberta dinâmica do Registry | Refatorar para usar factory do Registry ou dynamic import |
| **R-02** | Aprovações | Duplicação de estado: `HermesAdapter.pendingApprovals` + `ApprovalManager.pending` | Dois estados paralelos; risco de inconsistência | Unificar: Adapter delega para ApprovalManager ou remover Map local |
| **R-03** | Estados | `BehavioralState` definido mas não consumido pela implementação visual | Camada A não reflete estados visuais | Antigravity implementar consumo na renderização |
| **R-04** | Recovery | `AdapterHost` não implementa re-spawn automático de worker após crash | Worker crash = adapter offline permanente até restart | Implementar política de retry/backoff em `AdapterHost` |
| **R-05** | Tasks | `task:*` IPC handlers são stubs; tipos definidos mas não implementados | Orquestração (Bloco H) não pode iniciar | Implementar persistence + handlers reais no Bloco H |

---

## 5. Testes Existentes e Limitações

| Suite | Arquivo | Testes | Cobertura | Limitações |
|---|---|---|---|---|
| **Utils** | `src/shared/__tests__/utils.test.ts` | 19 | ID gen, path, sanitize, retry, Result | Unitário puro |
| **Observability** | `src/main/observability/__tests__/observability.test.ts` | 3 | TraceContext, StructuredLogger | Mock de AsyncLocalStorage |
| **Security** | `src/main/security/__tests__/security.test.ts` | 11 | PermissionManager, PathValidator, ApprovalManager, SecretsManager | Mock de `safeStorage` (DPAPI) |
| **Adapters (Registry/Host/Mock)** | `src/main/adapters/__tests__/adapters.test.ts` | 3 | Registry discover, MockAdapter ciclo, AdapterHost spawn | Mock de `UtilityProcess` |
| **HermesAdapter** | `src/main/adapters/__tests__/hermes-adapter.test.ts` | 6 | initialize, healthCheck, sendMessage streaming, approval, cancel, shutdown | Mock HTTP server (MSW-style) |

**Total:** 42 testes, **todos passando** (exit code 0).

**Limitações conhecidas:**
1. **Nenhum teste de integração Electron real** — `AdapterHost` e `SecretsManager` testados com mocks de `UtilityProcess` e `safeStorage`; não validados em janela GUI real.
2. **Nenhum teste de carga/concorrência** — múltiplas sessões, adapters, streams simultâneos.
3. **Nenhum teste de recuperação** — worker crash, reconexão, estado inconsistente.
4. **HermesAdapter** testado contra servidor HTTP falso; **smoke test real** (`C-009e`) pendente por gateway offline.

---

## 6. Antigravity Review Checklist

> **Instruções para Antigravity:** Para cada item abaixo, confirme se a implementação corresponde ao contrato. Marque ✅ (confere), ⚠️ (divergência), ❌ (não implementado), ou ❓ (dúvida). Adicione observações na coluna "Notas".

### 6.1 Tipos e Interfaces

| # | Contrato | Arquivo Implementação | Confirmação | Notas |
|---|---|---|---|---|
| T-01 | `AgentAdapter` (8 métodos) | `codex-adapter.ts`, `hermes-adapter.ts`, `ollama-adapter.ts`, `lmstudio-adapter.ts`, `mock-adapter.ts` | ✅ | Verificado em `contract-compliance.test.ts` |
| T-02 | `AdapterConfig` (5 tipos) | `index.ts`, `adapter-host.ts`, `handlers.ts` | ✅ | Refatoração modular futura mapeada na ADR-009 §7 |
| T-03 | `AgentCapabilities` (caps) | `hermes-adapter.ts:refreshCapabilities()`, todos os adapters | ✅ | Remoção de `reasoning` mapeada como pendência na ADR-009 §7 |
| T-04 | `TypedAgentEvent` (discriminated union) | `hermes-adapter.ts`, `codex-adapter.ts`, `local-llm-common.ts`, `mock-adapter.ts` | ✅ | Envelope estendido (`runId`) documentado na ADR-009 §7 |
| T-05 | `AgentStatus` (12) + `BehavioralState` (10) | `MansionScene.ts` (`mapAgentStatusToBehavior`) + adapters | ✅ | R-03 resolvido: Camada A consome `BehavioralState` |
| T-06 | `SessionConfig` + `PermissionSet` | `handlers.ts:createSession()`, `permission-manager.ts` | ✅ | Validado com Zod |
| T-07 | `PermissionOperationType` (8) | `permission-manager.ts:evaluate()` | ✅ | Default-deny verificado em `security.test.ts` |
| T-08 | `ApprovalRequest/Resolution` | `approval-manager.ts`, `handlers.ts:resolveApproval()` | ✅ | Fonte única centralizada em `ApprovalManager` |

### 6.2 Eventos e Comunicação

| # | Evento | Origem | Propagação Verificada | Confirmação | Notas |
|---|---|---|---|---|---|
| E-01 | `status_change` | `Adapter.setStatus()` / `AdapterRegistry.startHealthMonitor` | `AdapterHost.emitEvent` → `AGENT_EVENT` → HUD/MansionScene | ✅ | Heartbeat + UI sincronizados |
| E-02 | `message_delta` | `HermesAdapter` / `CodexAdapter` / `LocalLLM` / `MockAdapter` | `stream_event` IPC → `AGENT_EVENT` | ✅ | Streaming token a token verificado |
| E-03 | `tool_start/complete/error` | Todos adapters compatíveis | ✅ | ✅ | Verificado em Vitest e smoke tests |
| E-04 | `approval_request` | `HermesAdapter` / `CodexAdapter` / `MockAdapter` | ✅ | ✅ | Centralizado via `ApprovalManager` (R-02) |
| E-05 | `turn_complete` / `error` | Todos adapters | ✅ | ✅ | Verificado em Vitest (57/57) |
| E-06 | `correlationId` injection | `adapter-worker.ts`, `handlers.ts` | ✅ | ✅ | Validado em `adapters.test.ts` |

### 6.3 Estados e Ciclo de Vida

| # | Item | Implementação | Confirmação | Notas |
|---|---|---|---|---|
| S-01 | `AgentStatus` transições válidas | `setStatus()` + heartbeat monitor | ✅ | Estados operacionais isolados |
| S-02 | `BehavioralState` consumido | `MansionScene.ts` (`mapAgentStatusToBehavior`) | ✅ | R-03 implementado sem simulação enganosa |
| S-03 | Session lifecycle (`createSession`→`closeSession`) | `AgentIPCHandlers.sessions` Map | ✅ | Verificado |
| S-04 | Adapter lifecycle (`initialize`→`healthCheck`→`shutdown`) | `AdapterRegistry` + `before-quit` async | ✅ | Shutdown limpo em `main/index.ts` |
| S-05 | Worker process exit handling | `AdapterHost` `child.on('exit')` + `autoRestart` | ✅ | R-04 resolvido em `adapter-host.ts` e testado |
| S-06 | Recovery após falha | `AdapterHost` backoff + `CodexAdapter` `thread/resume` | ✅ | Testado em `adapters.test.ts` e `codex-adapter.test.ts` |

### 6.4 Capacidades e Descoberta

| # | Item | Implementação | Confirmação | Notas |
|---|---|---|---|---|
| C-01 | `AdapterRegistry.discoverAdapters()` | `adapters/index.ts` | ✅ | Suporta adapters internos (`mock`, `hermes`, `ollama`, `lmstudio`, `codex`) |
| C-02 | `AdapterRegistry.initialize()` | `adapters/index.ts` | ✅ | Atualiza `healthCache` e `capabilities` |
| C-03 | `HermesAdapter.refreshCapabilities()` | `hermes-adapter.ts` | ✅ | Validado com Hermes v0.23.4 |
| C-04 | `resolveAdapterByIdAsync()` dinâmico | `adapter-worker.ts` | ✅ | R-01 resolvido (mapa de fábricas + fallback dinâmico validado) |
| C-05 | `AdapterHost` proxy capabilities | `adapter-host.ts` | ✅ | Verificado |

### 6.5 Sessões, Tasks, Subtasks

| # | Item | Status | Confirmação | Notas |
|---|---|---|---|---|
| TS-01 | `SessionConfig` usado em `createSession` | ✅ | ✅ | Verificado |
| TS-02 | `Task`/`Subtask`/`TaskResult` types definidos | ✅ (tipos + DB) | ✅ | Persistência SQLite implementada |
| TS-03 | `task:*` IPC handlers implementados | ✅ (`MansionDatabase`) | ✅ | Persistência real SQLite em `705ebb7`; orquestração multiagente aguarda Bloco H |
| TS-04 | Associação session↔adapter | ✅ `AgentIPCHandlers.sessions` | ✅ | Verificado |
| TS-05 | `correlationId` / `traceId` propagação | ✅ `TraceContext` + `AgentIPCHandlers` | ✅ | Verificado |

### 6.6 Permissões e Aprovações

| # | Item | Implementação | Confirmação | Notas |
|---|---|---|---|---|
| P-01 | `PermissionSet` granular (10 campos) | `types/index.ts` | ✅ | Verificado |
| P-02 | `PermissionManager` default-deny + PathValidator | `permission-manager.ts` | ✅ | 11/11 em `security.test.ts` |
| P-03 | `PathValidator` anti-traversal + symlink + protected paths | `path-validator.ts` | ✅ | Verificado |
| P-04 | `ApprovalManager` timeouts + default-reject + approve_always | `approval-manager.ts` | ✅ | Verificado |
| P-05 | `SecretsManager` DPAPI sem fallback plaintext | `secrets-manager.ts` | ✅ | Validado também em Electron real (`77d6b8c`) |
| P-06 | Integração `PermissionManager.enforce()` → `ApprovalManager.request()` | `permission-manager.ts` | ✅ | Verificado |
| P-07 | Centralização de aprovações externas | `handlers.ts:registerExternalApproval()` | ✅ | R-02 unificado em `ApprovalManager` |
| P-08 | `agent:resolveApproval` sem dupla resolução | `handlers.ts` | ✅ | Verificado em `adapters.test.ts` |

### 6.7 Comunicação IPC

| # | Item | Implementação | Confirmação | Notas |
|---|---|---|---|---|
| I-01 | `IPCChannels` tipados em `@shared/types` | `types/index.ts` | ✅ | Verificado |
| I-02 | `AgentIPCHandlers` Zod validation + TraceContext | `handlers.ts` | ✅ | Verificado |
| I-03 | `main/index.ts` registra todos `ipcMain.handle/on` | `main/index.ts` | ✅ | Handlers SQLite reais para `character:*`, `task:*`, `conversation:*`, `audit:*` |
| I-04 | `preload.ts` `contextBridge` seguro | `preload.ts` | ✅ | Inclui `agents.reconnect` e `system.openExternalApp` allowlisted |
| I-05 | Renderer types `Window.aiMansion` | `vite-env.d.ts` / `preload.ts` | ✅ | Verificado em `typecheck` |
| I-06 | `AdapterHost` ↔ `adapter-worker` UtilityProcess IPC | `adapter-host.ts` + `adapter-worker.ts` | ✅ | Verificado em Vitest e Electron real |
| I-07 | Sanitização env worker (`createSanitizedWorkerEnv`) | `adapter-host.ts` | ✅ | Inclui chaves mínimas do Codex quando `adapterId === 'codex'` |
| I-08 | `SecretsManager` DPAPI no main | `main/index.ts` | ✅ | Verificado |

---

## 7. Critérios de Validação Conjunta

Para considerar cada contrato **validado**, ambos os agentes devem confirmar:

1. **Definição ↔ Implementação:** O arquivo de implementação corresponde exatamente à interface TypeScript (sem `any`, sem propriedades faltando).
2. **Consumo correto:** Quem consome o contrato (Renderer, Main, Adapter) o usa conforme definido.
3. **Testes passam:** Testes unitários relevantes cobrem o contrato (mínimo: happy path + 1 erro).
4. **Sem duplicação:** Não há dois estados paralelos para a mesma coisa (ex: aprovações).
5. **Segurança:** Validação de entrada (Zod), sanitização, isolamento de processo respeitados.
6. **Rastreabilidade:** `correlationId`/`traceId` propagado end-to-end.

---

## 8. Próximos Passos

| Ação | Responsável | Prazo | Critério de Conclusão |
|---|---|---|---|
| Antigravity preencher checklist acima | Antigravity | — | Todos os itens ☐ → ✅/⚠️/❌ |
| Reunião de alinhamento (itens ⚠️/❌) | Hermes + Antigravity | — | Consenso em R-01 a R-05 |
| Refatorar `resolveAdapterById()` (R-01) | Antigravity | — | Discovery dinâmico sem switch |
| Unificar estado de aprovação (R-02) | Hermes + Antigravity | — | Um único source of truth |
| Implementar `BehavioralState` consumer (R-03) | Antigravity | Bloco D/E | Camada A reflete estados |
| Implementar worker re-spawn (R-04) | Antigravity | — | `AdapterHost` reconecta automaticamente |
| Implementar `task:*` handlers reais (R-05) | Hermes + Antigravity | Bloco H | Persistence + orquestração |

---

## 9. Atualização do progresso.md

| Task ID | Status | Evidência |
|---|---|---|
| `JOINT-001` | ✅ **Concluída** (auditoria Hermes) | `docs/Planejamento/Joint-Architecture-Contract-Review.md` |
| `B-HER-001` a `B-HER-009` | ✅ **Concluídas** (estrutura técnica) | Checkboxes já atualizadas em `progresso.md` |
| `B-SH-001` a `B-SH-005` | ⏸️ **Aguardando revisão Antigravity** | Checklist preparado acima |

---

## 10. Confirmações Finais

- ✅ **Nenhuma implementação do Antigravity foi modificada** — apenas leitura e análise.
- ✅ **Todos os 42 testes passam** (typecheck, lint, format:check, vitest).
- ✅ **59 contratos examinados** — 50 compatíveis, 5 com ressalvas, 4 não implementados (planejados).
- ✅ **Checklist Antigravity preparado** — seção 6 deste documento.
- ✅ **Matriz de rastreabilidade completa** — seção 1.
- ✅ **progresso.md atualizado** — task `JOINT-001` adicionada, histórico registrado.

---

**Fim do Relatório**  
**Aguardando revisão do Antigravity.**