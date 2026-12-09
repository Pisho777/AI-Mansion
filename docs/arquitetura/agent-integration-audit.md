# Auditoria Técnica — Plataforma Multiagente, Adaptadores e Linha de Produção (AI MANSION)

**Data:** 2026-12-08  
**Etapa:** Etapa A — Auditoria completa de infraestrutura, CLIs reais e lacunas  

---

## 1. Estado Real do Ambiente e Ferramentas Externas

| Ferramenta | Comando / Executável Verificado | Versão Detectada | Autenticação Local | Evidência Verificada |
|---|---|---|---|---|
| **Google Antigravity CLI** | `C:\Users\higor\AppData\Local\agy\bin\agy.exe` | `1.5.27` | **Autenticado** (`Google AI Pro` / `g1-pro-tier`) | `agy --version`, `agy models`, `agy -p ... --output-format json` (`AGY_READY`, `total_tokens: 11110`), `agy acp` handshake JSON-RPC (`initialize`, `session/new`, `session/prompt`, `session/cancel` -> `stopReason: "cancelled"`) |
| **Claude Code CLI** | `C:\Users\higor\.local\bin\claude.exe` | `2.1.340 (Claude Code)` | **Não autenticado** (`loggedIn: false`, `authMethod: "none"`) | `claude --version`, `claude auth status`, handshake `stream-json` com `control_request: initialize` e detecção honesta de `no_credential` (`Not logged in · Please run /login`) |
| **OpenAI Codex CLI** | `codex-cli` (`CodexAdapter`) | `0.162.0-alpha.17.2` | Depende da conta/quota local | Já implementado via `codex app-server --listen stdio://` (`src/main/adapters/codex-adapter.ts`) |
| **Hermes Agent** | Gateway HTTP Runs API | `v0.23.4` | Token Bearer em `SecretsManager` | Implementado via `/v1/runs` + SSE em `src/main/adapters/hermes-adapter.ts` |
| **Ollama / LM Studio** | Endpoints HTTP locais | Variável | Local sem token por padrão | `src/main/adapters/ollama-adapter.ts`, `lmstudio-adapter.ts`, `local-llm-common.ts` |

> **Observação crítica de PATH:** Ambos os instaladores oficiais (`agy.exe` e `claude.exe`) colocam os binários em pastas de usuário (`%LOCALAPPDATA%\agy\bin` e `%USERPROFILE%\.local\bin`) que podem não constar no `PATH` de processos Electron já abertos. Os resolvedores de executável da AI MANSION devem verificar tanto `PATH` quanto os caminhos oficiais padrão.

---

## 2. Matriz de Capacidades Reais por Adaptador (Pré-Implementação vs. Realidade)

| Capacidade / Dimensão | Hermes (`HermesAdapter`) | Codex (`CodexAdapter`) | Ollama (`OllamaAdapter`) | LM Studio (`LMStudioAdapter`) | Mock (`MockAdapter`) | Antigravity (`agy acp` Planejado) | Claude Code (`claude` stdio JSON Planejado) |
|---|---|---|---|---|---|---|---|
| **Transporte** | HTTP + SSE (`/v1/runs`) | Subprocesso `stdio://` JSON-RPC | HTTP OpenAI-compat | HTTP OpenAI-compat | Memória | Subprocesso `agy acp` JSON-RPC 2.0 `stdio` | Subprocesso `claude -p --input-format stream-json --output-format stream-json --verbose --permission-prompt-tool stdio` |
| **Sessões** | Gateway + Map local | `thread/start` / `thread/resume` | RAM apenas | RAM apenas | RAM (falsa `sessionPersistence`) | `session/new` + `session/load` / `session/resume` | `--session-id` + `--resume` + `session_id` no stream |
| **Streaming de deltas** | Sim (SSE) | Sim (JSON-RPC delta) | Sim (SSE) | Sim (SSE) | Simulado | Sim (`agent_message_chunk`, `agent_thought_chunk`) | Sim (`--include-partial-messages` / chunks `assistant`) |
| **Eventos de ferramentas** | Sim | Sim (`item/started`/`completed`) | **Não** (bug: declarava `true`) | **Não** (bug: declarava `true`) | Simulado | Sim (`tool_call`, `tool_call_update`) | Sim (`tool_use`, `tool_result`) |
| **Aprovações HITL** | Sim (`once` / `deny`) | Sim (`ServerRequest` JSON-RPC) | Não | Não | Simulado | Sim (`session/request_permission` JSON-RPC) | Sim (`control_request: can_use_tool` / `control_response`) |
| **Cancelamento** | Sim (`/v1/runs/:id/stop`) | Sim (`turn/interrupt`) | Sim (`AbortController`) | Sim (`AbortController`) | Sim | Sim (`session/cancel` JSON-RPC) | Sim (`control_request: interrupt` + `SIGINT`/kill) |
| **Uso de tokens** | Real (gateway `usage`) | Real (`thread/tokenUsage/updated`) | Condicional (`stream_options`) | Condicional (`stream_options`) | Sintético (bytes) | Real (`usage_update` + resultado `inputTokens`/`outputTokens`/`thoughtTokens`) | Real (`usage` + `total_cost_usd` no evento `result`) |
| **Descoberta de modelos** | `/v1/models` | `model/list` | `/api/tags` + `/api/ps` | `/api/v0/models` / `/v1/models` | Estático | `session/new.models.availableModels` & `agy models` | `--model` / `init.model` (alias `opus`/`sonnet`/`haiku`) |
| **Diagnóstico de auth** | Parcial (faltava validar 401 no test) | Faltava probe de auth e path | Local sem auth | Local sem auth | N/A | Real via `initialize`/`session/new` (`-32000 Auth required`) | Real via `claude auth status` (`loggedIn`) + `no_credential` |

---

## 3. Lacunas Críticas Identificadas para Correção nas Etapas B–G

### 3.1 Fundação de Adaptadores, `AdapterHost` & Diagnóstico (Etapa B)
1. **Falsas declarações de capacidade:** `BaseLocalLLMAdapter` marcava `tools: true` e `reasoning: true` apesar de não enviar `tools` nem emitir `thinking`; `ProviderManager.buildExtendedCapabilities` deixava runtime sobrescrever restrições do tipo de provedor; `LMStudioAdapter` recebia `/v1` duplicado (`http://127.0.0.1:1234/v1/v1/models`).
2. **Métodos RPC ausentes no `AdapterHost` / `adapter-worker.ts`:** `listModels()` e `diagnose()` não atravessavam o `UtilityProcess`, tornando `typeof adapter.listModels === 'function'` falso em runtime.
3. **Travamento em erro pós-streaming no Worker:** Se um adaptador lançasse exceção durante o stream após o ACK `{ streaming: true }`, o `AdapterHost` aguardava `stream_end` indefinidamente.
4. **Identidade única / múltiplas instâncias e shutdown:** `AdapterRegistry` e `adapter-worker.ts` atrelavam fábrica a `config.id` (impedindo múltiplos provedores do mesmo `providerKind`), `createSanitizedWorkerEnv` restringia env vars apenas a `adapterId === 'codex'`, e desativar/reconfigurar um provedor não chamava `shutdown()` no worker anterior nem sincronizava o `HeartbeatMonitor`.
5. **Perda da causa raiz diagnóstica:** `testProvider` perdia erros `BINARY_NOT_FOUND` e `AUTH_ERROR` entre `initialize()` e `healthCheck()`, e `provider_configs` não persistia `version`, `resolvedBinaryPath` nem `authStatus`.

### 3.2 Cargos, Capacidades Mínimas & Separação Personalidade/Cargo (Etapa E)
1. **Seleção ignorava capacidades:** `SupervisorPlanner.selectCapableAgent` usava regex de nome/texto e `OrganizationService.selectEligibleAgentForStep` usava `tools`/`fileOperations` apenas como bônus, permitindo atribuir um adaptador sem ferramentas para etapas com arquivos/execução.
2. **Cargo sem contrato operacional completo:** Faltavam `roleCategory` (`executor | reviewer | supervisor | hybrid`), `requiredCapabilities`, `expectedInputFormat`, `expectedOutputFormat`, clonagem de cargo (`cloneRole`) e `deleteRole` preciso (verificando `tasks`/`task_handoffs` e apenas versões correntes/ativas de workflow, sem travar por revisões históricas antigas).
3. **Fallback visível e substitutos:** Etapas por agente específico falhavam sem consultar substitutos (`substituteProfileIds`) ou cargo compatível; `TasksPage` e KPIs não destacavam `waitingAvailabilityReason`.

### 3.3 Linha de Produção, Handoff Formal, Revisões e Restart (Etapa F)
1. **Pacote de handoff vs. dump de texto:** `HandoffManager.formatHandoffContext` despejava o output bruto sem priorizar critérios, histórico relevante ou fan-in estruturado por dependência. Na volta por revisão em cadeias de 3+ etapas, etapas intermediárias não eram reabertas recursivamente e `submitMasterReview` omitia `createRevisionHandoff`.
2. **Recuperação pós-restart agressiva:** `MansionDatabase.recoverInterruptedOrchestrations` rebaixava tarefas `waiting_approval` para `failed` no boot e `processQueue()` imediatamente falhava em cascata as dependentes antes do usuário poder retomar o workflow. Além disso, mensagens `streaming` no chat VN ficavam travadas após crash.
3. **Versões e revisão:** `DeliverableVersion` precisava de metadado de ciclo/status e UI de comparação/visualização completa sem truncar entregas anteriores em `TasksPage`/`ReviewsTab`.

### 3.4 Interface Administrativa & Documentação (Etapas G–H)
- Sincronizar diagnósticos ricos (executável, versão, auth, capacidades reais, diagnóstico de erro) na `AISettingsPage` e nos cartões de agente; expor gestão completa de Cargos (`RolesTab`) e acompanhamento da Linha de Produção (`TasksPage` + `OrganizationPage`/`ReviewsTab`); atualizar `progresso.md` e documentação por módulo.
