# Protocolo de Integração Backend <-> Godot 4.7 e Agentes Reais (AI MANSION)

**Status:** Implementado e validado end-to-end (Vitest, Godot 4.7 headless, Electron `--headless`,
Hermes Agent `v0.23.4` + LM Studio Gemma-4)  
**Responsável:** Agente 02 (Integração de Agentes, Hermes, Runtime e Comunicação)  
**ADRs relacionadas:** `ADR-005`, `ADR-009`, `ADR-010`

---

## 1. Arquitetura de Comunicação

A integração entre a interface **Godot 4.7** (`godot/`) e o núcleo real de agentes em **Electron +
TypeScript + SQLite** (`src/main/`) preserva estritamente a separação de responsabilidades:

- **Godot 4.7 (`MansionBackendClient`, `ConversationPanel`, `AIAgentNPC`)**:
  - Interface visual, seleção de personagem, histórico de conversa, streaming de tokens, controles
    de sessão/cancelamento/aprovação e reações de estado no mundo 3D.
  - **Não** acessa APIs externas de agentes (`127.0.0.1:8642` do Hermes, APIs de LLM, etc.), **não**
    abre diretamente SQLite e **não** lê chaves/segredos DPAPI.
- **Ponte Local (`LocalBridgeServer` em `127.0.0.1`)**:
  - Servidor HTTP + WebSocket RFC-6455 nativo sobre `node:http` + `node:crypto` (zero dependências
    externas extras).
  - Expõe comandos síncronos/consulta via HTTP REST e eventos em tempo real via WebSocket `/v1/ws`.
- **Coordenador Backend (`MansionRuntime`)**:
  - Unifica `AdapterRegistry`, `AgentIPCHandlers`, `EventBus`, `HeartbeatMonitor`, `DedupManager`,
    `StateRecoveryManager`, `OrchestratorEngine`, `PermissionManager`, `ApprovalManager` e
    `MansionDatabase` (SQLite).
- **Adaptadores e Agentes (`HermesAdapter`, `MockAdapter`, etc.)**:
  - Executam em `AdapterHost` (`UtilityProcess` isolado) mantendo o `SecretsManager` (Windows DPAPI)
    exclusivamente no processo Main.

```text
Godot 4.7 (ConversationPanel + AIAgentNPC)
   └── MansionBackendClient (HTTP + WebSocketPair 127.0.0.1 + Bearer Token efêmero)
         └── LocalBridgeServer (Zod + timingSafeEqual + erro sanitizado)
               └── MansionRuntime (EventBus + DedupManager + HeartbeatMonitor + StateRecoveryManager)
                     ├── AgentIPCHandlers / AdapterRegistry ──> AdapterHost (UtilityProcess) ──> HermesAdapter ──> Hermes API Server (/v1/runs, SSE, /stop, /approval)
                     ├── OrchestratorEngine (Hermes supervisora + workers + deliverables)
                     ├── PermissionManager + ApprovalManager
                     └── MansionDatabase (SQLite: characters, sessions, conversations, tasks, audit_logs)
```

---

## 2. Segurança, Autenticação e Descoberta

1. **Bind estritamente em loopback (`127.0.0.1`)**: `LocalBridgeServer` recusa hosts não-loopback na
   construção.
2. **Token efêmero por execução**: 32 bytes aleatórios criptográficos
   (`randomBytes(32).toString('hex')`), validado por comparação em tempo constante
   (`timingSafeEqual` sobre digest SHA-256) no header `Authorization: Bearer <token>` (e fallback
   `?token=` apenas no handshake WS quando necessário).
3. **Arquivo de descoberta isolado**: `%APPDATA%\ai-mansion\bridge-connection.json` (ou
   `AI_MANSION_BRIDGE_FILE`), gravado com permissão `0o600` e removido no encerramento limpo. Contém
   apenas:
   ```json
   {
     "protocolVersion": "1.0",
     "host": "127.0.0.1",
     "port": 19470,
     "httpUrl": "http://127.0.0.1:19470",
     "wsUrl": "ws://127.0.0.1:19470/v1/ws",
     "token": "<ephemeral-hex-token>",
     "pid": 12345,
     "startedAt": 1700000000000
   }
   ```
   **Nunca** inclui `hermes_api_key`, tokens de provedores externos nem conteúdo de `.env`.
4. **Validação e Sanitização**: Todo payload HTTP/WS é validado por schemas Zod
   (`src/shared/schemas/bridge.ts`), com limite de 1 MiB no corpo HTTP e redação automática de
   segredos em erros (`sanitizeErrorMessage`).
5. **Isolamento de execução**: `MansionRuntime` verifica `PermissionManager.check` / `enforce` antes
   de iniciar mensagens ou orquestrações e registra trilhas em `audit_logs`.

---

## 3. Contrato HTTP e WebSocket

Todos os endpoints exigem `Authorization: Bearer <bridgeToken>`.

### 3.1 Endpoints HTTP REST (`LocalBridgeServer`)

| Método | Rota                                         | Descrição                                                                                                                                                       |
| ------ | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/v1/health`                                 | Saúde do bridge, sequência de recuperação e listas separadas `connectedAgents` e `busyAgents`.                                                                  |
| `GET`  | `/v1/snapshot`                               | Snapshot completo (`characters`, `agents`, `sessions`, `pendingApprovals`, `tasks`, `orchestration`, `environment`, `pendingWorldActions`).                     |
| `GET`  | `/v1/events/recovery?sinceSequence=N`        | Recupera eventos perdidos desde `N` (ou indica `snapshotRequired: true` com snapshot se buffer expirou).                                                        |
| `GET`  | `/v1/environment`                            | Retorna o último `EnvironmentContextSnapshot` semântico compacto sincronizado pelo cliente Godot (sem geometria 3D bruta).                                      |
| `GET`  | `/v1/environment/summary`                    | Retorna resumo textual compacto de pavimentos, cômodos, estações, conectividade e ocupação atual do mundo.                                                      |
| `POST` | `/v1/environment/events`                     | Recebe atualização semântica e/ou lote de eventos `environment.*` publicados via `EventBus` → `BridgeEventEnvelope`.                                            |
| `GET`  | `/v1/world/actions`                          | Lista ações espaciais rastreadas (`?characterId=ID&pending=true`).                                                                                              |
| `POST` | `/v1/world/actions`                          | Solicita ação espacial validada (`move_to_room`, `use_workstation`, `sit_on_object`, `go_to_floor`, `interact_with_object`, `return_to_workstation`).           |
| `POST` | `/v1/world/actions/:actionId/result`         | Reporta execução espacial (`in_progress`, `completed`, `rejected`, `cancelled`), posição final, ocupação e snapshot atualizado.                                 |
| `GET`  | `/v1/characters`                             | Lista personagens enriquecidos com estado real de conexão e estado operacional separado.                                                                        |
| `POST` | `/v1/characters/:characterId/reconnect`      | Executa checagem de saúde e tentativa de recuperação no adaptador associado.                                                                                    |
| `GET`  | `/v1/sessions?characterId=ID`                | Lista sessões persistidas em SQLite, opcionalmente filtradas por personagem.                                                                                    |
| `POST` | `/v1/sessions`                               | Cria nova sessão isolada `{ characterId, title?, systemPrompt? }`.                                                                                              |
| `GET`  | `/v1/sessions/:sessionId/messages?limit=200` | Retorna histórico persistido filtrado estritamente por `(character_id, session_id)`.                                                                            |
| `POST` | `/v1/sessions/:sessionId/messages`           | Inicia turno real `{ content, characterId?, model?, orchestrate? }`. Retorna `202` com `userMessage`, `assistantMessageId` (`streaming`), `streamingSupported`. |
| `POST` | `/v1/sessions/:sessionId/cancel`             | Cancela execução ativa no runtime/Hermes (`/v1/runs/{id}/stop`).                                                                                                |
| `GET`  | `/v1/approvals`                              | Lista solicitações de aprovação pendentes em `ApprovalManager`.                                                                                                 |
| `POST` | `/v1/approvals/:approvalId`                  | Submete decisão `{ decision: "approve" \| "approve_always" \| "reject", reason?, adapterId? }`.                                                                 |
| `GET`  | `/v1/tasks`                                  | Lista tarefas orquestradas e snapshot do `OrchestratorEngine`.                                                                                                  |
| `POST` | `/v1/orchestration/goals`                    | Submete objetivo para supervisão/delegação via `OrchestratorEngine.submitGoal`.                                                                                 |
| `POST` | `/v1/tasks/:taskId/cancel`                   | Cancela tarefa orquestrada ativa.                                                                                                                               |

### 3.2 Contrato WebSocket (`/v1/ws`) e Envelope de Eventos

Ao conectar em `ws://127.0.0.1:<port>/v1/ws?sinceSequence=<seq>`, o servidor envia `system.welcome`
com `snapshot` e eventuais `missedEvents`. Todos os eventos subsequentes seguem o envelope
`BridgeEventEnvelope`:

```json
{
  "event_id": "uuid-v4",
  "sequence": 42,
  "timestamp": 1700000000000,
  "event_type": "message.delta",
  "source_event_type": "message_delta",
  "agent_id": "hermes",
  "character_id": "hermes",
  "session_id": "session-uuid",
  "run_id": "run-uuid",
  "task_id": null,
  "message_id": "assistant-message-uuid",
  "reliability": "confirmed",
  "payload": {}
}
```

Eventos emitidos:

- Conexão: `agent.connected`, `agent.disconnected`, `agent.status_changed`, `system.welcome`,
  `system.heartbeat`.
- Conversa: `session.created`, `message.sent`, `message.delta`, `message.completed` (emitido
  **somente** após conclusão real).
- Execução/ferramentas: `run.started`, `run.completed`, `run.failed`, `run.cancelled`,
  `tool.started`, `tool.completed`, `tool.failed`.
- Aprovação e orquestração: `approval.requested`, `approval.resolved`, `task.started`,
  `task.completed`, `task.failed`, `orchestration.updated`.
- Ambiente e ações espaciais: `environment.room.created`, `environment.room.removed`,
  `environment.wall.created`, `environment.wall.removed`, `environment.door.created`,
  `environment.door.removed`, `environment.window.created`, `environment.window.removed`,
  `environment.stair.created`, `environment.stair.removed`, `environment.object.placed`,
  `environment.object.moved`, `environment.object.removed`, `environment.navigation.updated`,
  `environment.floor.changed`, `environment.context.updated`, `environment.action.requested`,
  `environment.action.completed`, `environment.action.rejected`.

Comandos aceitos pelo cliente no WebSocket `/v1/ws`:

- `ping`, `subscribe` (`characterId?`, `sessionId?`, `lastSequence?`), `environment_sync`
  (`snapshot?`, `events?`) e `world_action_result` (`actionId`, `result`).

---

## 4. Ciclo de Mensagens, Streaming, Estados e Persistência

1. Ao receber `POST /v1/sessions/:sessionId/messages`:
   - Valida compatibilidade estrita `session.characterId === req.characterId` (impede mistura entre
     personagens).
   - Verifica permissão (`PermissionManager`) e conectividade real (`checkAdapterHealth`; retorna
     `503 AGENT_DISCONNECTED` se offline).
   - Persiste a mensagem do Master (`role: "user"`, `status: "completed"`) em SQLite.
   - Persiste placeholder do assistente com `status: "streaming"` e `content: ""`.
   - Emite `message.sent` e inicia turno via `AgentIPCHandlers.sendMessage`.
2. Durante a execução:
   - `message.delta` atualiza `content` incrementalmente no cliente e em checkpoints no SQLite sem
     nunca alterar `status` para `completed`.
   - Sinais reais de ferramentas classificam `operationalStatus` como `researching` apenas para
     ferramentas confirmadas de busca/leitura (`web_search`, `web_extract`, `search_web`,
     `fetch_url`, `browser_navigate`, `browser_snapshot`), ou `working` nos demais casos; sinais de
     raciocínio/início usam `thinking`.
   - `AdapterRegistry` mantém `statusCache` vivo e impede `checkAdapterHealth` / `HeartbeatMonitor`
     de sobrescrever estados ocupados (`thinking`, `working`, `researching`, `waiting_approval`,
     `finalizing`) com `idle`.
   - Se um adaptador falhar na inicialização (ex.: Hermes ainda offline ou chave inválida),
     `AdapterRegistry.initialize()` isola a falha (`error`/`disconnected`), registra log sanitizado
     e mantém os demais adaptadores, `MansionRuntime` e `LocalBridgeServer` ativos.
3. Conclusão, cancelamento ou falha:
   - Apenas `turn_complete (completed)` / `execution:completed` promove SQLite para `completed` e
     emite `message.completed`.
   - Cancelamento (`POST /v1/sessions/:id/cancel`) chama `/v1/runs/{id}/stop` no Hermes, marca
     SQLite como `interrupted` e emite `run.cancelled` (nunca `message.completed`).
   - Falhas marcam SQLite como `error` e emitem `run.failed` com mensagem sanitizada.

---

## 5. Integração Godot (`AIAgentNPC` + `ConversationPanel`)

- `AIAgentNPC` (`godot/scripts/ai_agent_npc.gd`) **não** faz polling em
  `http://127.0.0.1:8642/health`: recebe snapshots e eventos apenas de `MansionBackendClient`.
- Separa `is_backend_connected`, `is_agent_connected`, `is_busy`, `operational_status` e
  `active_tool`.
- Animações mapeadas em `hermes.json`: `disconnected`/`offline` → `sleeping`; `idle` → `idle_<dir>`;
  `thinking` → `thinking`; `researching` → `reading`; `working` → `using_tools` / `working`;
  `waiting_approval` → `requesting_approval`; `error` → `failure`; `message.sent` → `waving`;
  `run.completed` / `message.completed` → `celebrating`.
- `ConversationPanel` (`godot/scripts/conversation_panel.gd`) oferece seletor de personagem, seletor
  de sessões e `+ Nova Sessão`, indicador explícito Backend vs Agente vs Estado Operacional +
  `Reconectar`, botão `Cancelar`, toggle `Orquestrar`, banners de ferramenta ativa/erro, banner de
  aprovação (`Aprovar 1x` / `Sempre` / `Negar`) e trava automática de movimentação
  (`MasterPlayer.input_enabled = false`) enquanto o campo de mensagem está em foco.
- Atalhos na mansão 3D: `[E]` ou clique esquerdo em Hermes, `[C]` ou botão `Chat Hermes [C]` na HUD
  abrem o painel de conversa; `Esc` fecha.

---

## 6. Inicialização e Verificação

### Modo Backend Headless + Godot 4.7

1. Compilar o projeto: `npm run build`
2. Subir apenas o backend headless Electron (mantendo DPAPI, `UtilityProcess` e SQLite):
   - `npm run start:headless`
   - Variáveis opcionais para inicialização/diagnóstico sem alterar arquivos persistidos:
     - `AI_MANSION_HERMES_ENABLED=1`
     - `AI_MANSION_HERMES_BASE_URL=http://127.0.0.1:8642`
     - `AI_MANSION_HERMES_API_KEY=<token-gateway-hermes>`
     - `AI_MANSION_BRIDGE_PORT=19470`
     - `AI_MANSION_USER_DATA=<pasta-isolada>`
3. Abrir o projeto `godot/` no Godot 4.7: `MansionBackendClient` descobre
   `%APPDATA%\ai-mansion\bridge-connection.json` automaticamente e conecta via WebSocket.
4. Ou iniciar o app Electron completo (`npm run dev` / `npx electron dist/main/index.js`): ambos
   Electron GUI e Godot compartilham a mesma ponte e banco SQLite em tempo real.

### Testes e Limitações Conhecidas

- Suíte backend + bridge + Godot 4.7 integrado: `npm test` (inclui
  `src/main/bridge/__tests__/bridge-and-runtime.test.ts` executando
  `godot/tests/test_godot_backend_integration.gd` e
  `godot/tests/test_environment_agent_integration.gd`).
- Testes visuais/mundo e Builder Godot existentes:
  `Godot_v4.7-stable_win64_console.exe --headless --path godot -s res://tests/test_godot_mvp.gd` e
  `res://tests/test_builder_system.gd`.
- **Observações operacionais reais verificadas:**
  - O endpoint `GET /health` nativo do `hermes-agent v0.23.4` não exige Bearer token
    (`GET /v1/capabilities` e `POST /v1/runs` exigem). Caso o usuário salve uma chave inválida
    mantendo `/health` acessível, o erro `401` é reportado imediatamente ao enviar mensagens (sem
    vazar a chave) ou na falha de `refreshCapabilities` durante a inicialização.
  - Em encerramento abrupto por sinal externo (`TerminateProcess` no Windows),
    `bridge-connection.json` antigo é sobrescrito/substituído na próxima inicialização do
    `LocalBridgeServer` e `MansionBackendClient` aplica reconexão exponencial com releitura
    automática da descoberta.

---

## 7. Builder, Contexto Ambiental Semântico e Ações Espaciais

1. **Camada Semântica Única (`MansionEnvironmentContext`)**:
   - Consolida pavimentos (`0`, `1` e zonas de vazio duplo), cômodos base do `MansionEstate` e salas
     detectadas/registradas no `BuilderWorld`, portas/passagens, escadas/conexões, objetos
     instalados, estações de trabalho, prontidão do `NavigationRegion3D` e ocupação de
     atores/objetos.
   - Transmite apenas contexto semântico compacto (`EnvironmentContextSnapshot` e `summaryText`),
     nunca malhas ou vértices 3D brutos.
2. **Pipeline de Consistência Construtiva**:
   - Mutação no `BuilderWorld` (`structure_mutated` / `FloorManager`) → atualização de geometria e
     colisões → rebake do `NavigationRegion3D` → atualização do snapshot semântico + detecção de
     acessibilidade → publicação de `environment.*` via `MansionBackendClient` → `EventBus`
     (`environment:event`) → `MansionRuntime` (`BridgeEventEnvelope`).

---

## 8. Reformulação de Interface, Central Companion, Loja Unificada e Preferências

Para evitar duplicação de lógica de negócio, credenciais ou formulários administrativos entre Electron/React e Godot 4.7, o `LocalBridgeServer` expõe rotas autenticadas adicionais compartilhadas entre o Mundo 3D Godot e a janela companion Electron (`?mode=central`):

| Rota HTTP | Método | Responsabilidade |
|---|---|---|
| `/v1/usage` | `GET` | Resumo agregado de consumo (`provider_reported`, `adapter_calculated`, `estimated`, `local`, `unavailable`), limites e avaliações |
| `/v1/personalities` | `GET` | Lista de perfis sociais de personalidade e templates reutilizáveis (separados de `OrganizationalRole`) |
| `/v1/providers` | `GET` | Provedores configurados sem segredos em texto claro (apenas `hasSecret` e `secretMask`) |
| `/v1/store/catalog` / `/v1/store/inventory` | `GET` | Catálogo real lido de `godot/assets/build_catalog/`, saldo de créditos e inventário instalado |
| `/v1/store/purchase` | `POST` | Compra atômica validando créditos, `modelValid` e emitindo evento WebSocket `store.updated` |
| `/v1/store/sync-installed` | `POST` | Sincroniza contagem de objetos instalados no `BuilderWorld` Godot |
| `/v1/preferences` | `GET` / `PUT` | Idioma (`pt-BR` / `en-US`), áudio por canal, gráficos e mapeamento de teclas sincronizado |
| `/v1/preferences/reset-controls` | `POST` | Restaura atalhos padrão e emite evento `preferences.updated` |
| `/v1/system/shutdown-status` | `GET` | Consulta turnos ativos, tarefas em execução, workflows e aprovações antes de sair (`Sair`) |
| `/v1/ui/central/open` / `/v1/ui/central/close` | `POST` | Abre, foca ou fecha a **Central do Master (`?mode=central`)** a partir do `TAB` no Godot 4.7, emitindo `ui.central.opened` / `ui.central.closed` |

### Fluxo `[TAB]` e `[ESC]` no Mundo 3D vs Central

- **Ambiente A (Mundo Virtual Limpo):** O mundo abre diretamente com HUD discreta (`EnvLabel`, `[ESC]` / `[TAB]` e prompt contextual `[E]`). Painéis administrativos e de telemetria só aparecem sob demanda.
- **Ambiente B (`ESC` — Menu de Pausa):** Pausa localmente a movimentação do Master (`MasterPlayer.input_enabled = false`) e câmera (`IsometricCameraRig.input_enabled = false`) sem interromper execuções de IA no backend. Inclui `Continuar`, `Configurações` (`Controles`, `Idioma`, `Gráficos`, `Áudio`), `Controles` e `Sair` com verificação de `shutdown-status`.
- **Ambiente C (`TAB` — Central do Master):** No Godot, chama `POST /v1/ui/central/open` para abrir/focar a janela React dedicada `?mode=central` (ou exibe fallback resumido em `--no-ui` quando não há janela gráfica companion). No Electron completo, abre o overlay `MasterCommandCenter` com as 6 guias principais e as 8 subguias de Agente.
- **Inicialização prática unificada:** `.\scripts\launch-mansion.ps1` sobe o backend headless (`electron dist/main/index.js --headless`), aguarda a publicação da ponte em loopback e abre o cliente Godot 4.7 automaticamente (ou `-ElectronOnly` para o cliente React/Phaser).

3. **Ações Espaciais Validadas (`AIAgentNPC`)**:
   - Contratos explícitos fechados (`move_to_room`, `use_workstation`, `sit_on_object`,
     `go_to_floor`, `interact_with_object`, `return_to_workstation`); mensagens livres do LLM não
     executam operações arbitrárias no mundo.
   - Validação em duas camadas: `MansionRuntime` verifica `PermissionManager` (`world:<action>`),
     estado do personagem, existência/compatibilidade do alvo, disponibilidade/ocupação e conexão
     entre pavimentos; no Godot 4.7, `AIAgentNPC` revalida destino e `NavigationServer3D`, desloca o
     personagem fisicamente por portas e escadas via `NavigationAgent3D`/`CharacterBody3D` e rejeita
     caminhos selados ou obstruídos com `environment.action.rejected`.
