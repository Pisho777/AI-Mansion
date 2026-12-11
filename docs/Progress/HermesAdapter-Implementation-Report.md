# AI MANSION — RELATÓRIO DE IMPLEMENTAÇÃO DO HERMES ADAPTER

**Data:** 2026-11-27  
**Repositório:** `D:\Github\AI MANSION`  
**Base Git:** `master` @ `3018812` (Sprint 1 local; sem novos commits e sem push)  
**ADR Relacionada:** `docs/arquitetura/ADR/005-hermes-runs-api.md` (`status: approved`)

---

## 1. Decisão Aprovada (ADR-005)

- **Status:** `approved` pelo Master (`Pisho`) em `2026-11-27`.
- **Modelo escolhido:** Hermes Runs API (`POST /v1/runs` + `GET /v1/runs/{run_id}/events` SSE), validada contra a instalação local `Hermes Agent v0.23.4 (2026.9.24)` em `F:\Hermes\hermes-agent`.
- **Demais ADRs:** `004`, `006`, `007` e `008` preservadas com `status: proposed`.

---

## 2. Arquitetura Implementada e Arquivos Criados/Modificados

### Criados
- `src/main/adapters/hermes-sse.ts`: parser SSE autenticado sobre `fetch` + `ReadableStream` (`parseSSEStream`, `streamHermesSSE`, `HermesHttpError`), com remontagem de chunks fragmentados, suporte a `Last-Event-ID` + `last_seq`, deduplicação por `seq`, ignorando keepalives `: ` e frames malformados sem derrubar o stream.
- `src/main/adapters/hermes-adapter.ts`: `HermesAdapter` implementando integralmente `AgentAdapter` (`id = 'hermes'`), conectando-se via `GET /health`, `GET /v1/capabilities`, `POST /v1/runs`, `GET /v1/runs/{run_id}/events`, `POST /v1/runs/{run_id}/approval` e `POST /v1/runs/{run_id}/stop`.
- `src/main/adapters/__tests__/hermes-adapter.test.ts`: suíte Vitest com servidor HTTP/SSE local falso cobrindo ciclo completo, aprovações, cancelamento, reconexão e isolamento de segredos.

### Modificados
- `docs/arquitetura/ADR/005-hermes-runs-api.md`: aprovada formalmente (`status: approved`, `decided-date: 2026-11-27`, seção 8 preenchida).
- `src/main/adapter-worker.ts`: registrado `case 'hermes': return new HermesAdapter()` em `resolveAdapterById`.
- `src/main/adapters/index.ts`: registrada fábrica `'hermes'` no `AdapterRegistry`.
- `src/main/index.ts`: recuperação segura de `hermes_api_key` via `SecretsManager` (`safeStorage`/DPAPI) no Main Process antes de inicializar o `AdapterRegistry`.
- `docs/Progress/progresso.md`: atualizado continuamente por etapa (`DEC-003`, `ADR-005`, `C-009a`–`C-009e` e Seção 40).

---

## 3. Fluxo de Comunicação e Proteção de Segredos

1. **Main Process (`src/main/index.ts`):** lê `hermes_api_key` via `SecretsManager` (`safeStorage`/DPAPI).
2. **Main → `AdapterHost` → `adapter-worker` (`UtilityProcess`):** `AdapterHost` cria o worker com `env` sanitizado (`createSanitizedWorkerEnv` — nunca propaga `API_SERVER_KEY` ou variáveis sensíveis) e envia a configuração apenas pelo canal IPC privado de `initialize()`.
3. **Renderer / Logs:** `AdapterPublicInfo` (`listAgents()`, `getAgent()`) e `StructuredLogger` nunca expõem `apiKey`; mensagens de erro HTTP 401/403 não incluem a chave.

---

## 4. Mapeamento de Eventos e Tratamento de Aprovações

| Evento Hermes SSE | Evento Interno (`TypedAgentEvent`) | Observação |
|---|---|---|
| `message.delta` (`{ delta }`) | `message_delta` (`alreadyStreamed: false`) | Streaming token a token |
| `message.interim` (`{ text, already_streamed }`) | `message_delta` | Preserva `alreadyStreamed` |
| `reasoning.available` (`{ text }`) | `status_change` (`thinking`) | Sem poluir texto final |
| `tool.started` | `status_change` + `tool_start` | `researching` para web/search, `working` para demais |
| `tool.completed` (`error: false`) | `tool_complete` | Inclui `duration` e `preview` |
| `tool.completed` (`error: true`) | `tool_error` + `tool_complete` | Hermes v0.23.4 não emite `tool.failed` separado |
| `approval.request` | `status_change` (`waiting_approval`) + `approval_request` | Registra `request_id` ↔ `run_id` |
| `run.completed` | `message_complete` + `turn_complete` (`completed`) | Inclui `usage` mapeado |
| `run.failed` | `error` + `turn_complete` (`failed`) | Erro recuperável |
| `run.cancelled` / `run.interrupted` | `turn_complete` (`cancelled`) | Interrupção limpa |
| Desconhecidos (`run.queued`, etc.) | Ignorados sem erro | Mantém stream estável |

**Aprovações (`resolveApproval`):** decisões internas (`'approve' | 'reject'`) são enviadas ao Hermes estritamente como `choice: 'once' | 'deny'` em `POST /v1/runs/{run_id}/approval` (nunca escalando automaticamente para `'always'` remoto); políticas persistentes locais continuam sob controle do `PermissionManager`.

---

## 5. Testes Realizados e Diferenciação de Escopo

- **Testes unitários e de integração com servidor HTTP/SSE falso (Vitest):**
  - `src/main/adapters/__tests__/hermes-adapter.test.ts`: **6/6 aprovados** (chunks SSE fragmentados, handshake `/health` + `/v1/capabilities`, `POST /v1/runs` HTTP 202, `message.delta`, `message.interim`, `tool.started`/`tool.completed` com sucesso e erro, `approval.request` + `resolveApproval`, `cancelTurn` via `/stop`, reconexão `Last-Event-ID`/`last_seq` com deduplicação, HTTP 401/409/500, integração `AdapterHost` + `AdapterRegistry` sem vazamento de segredo).
  - Suíte completa (`npm.cmd test`): **5 arquivos, 42/42 testes aprovados** (sem regressões em `utils.test.ts`, `security.test.ts`, `observability.test.ts` e `adapters.test.ts`).
- **Validações estáticas e build:** `npm.cmd run typecheck`, `npm.cmd run lint` (`0` warnings), `npm.cmd run format:check` e `npm.cmd run build` — **todos aprovados**.
- **Testes com `UtilityProcess` real:** Os testes de `AdapterHost` em Vitest usaram `FakeHermesUtilityProcess` (validação em processo `UtilityProcess` nativo do Electron permanece para execução GUI do app).
- **Smoke test real com `Hermes Agent v0.23.4` (`C-009e` — CONCLUÍDO):**
  - Executado contra o `APIServerAdapter` real (`F:\Hermes\hermes-agent\gateway\platforms\api_server.py`) via `F:\Hermes\tools\python-3.14.9+20261021-win32-x64\python.exe` em instância isolada (`127.0.0.1:18642`, sem alterar `F:\Hermes\config.yaml` ou `.env`).
  - **Resultados observados:**
    - `GET /health`: `{"status": "ok", "platform": "hermes-agent", "version": "0.23.4"}`
    - Rejeição de credencial inválida em `initialize()` via `/v1/capabilities`: `AUTH_ERROR` (HTTP 401)
    - `healthCheck()` com credencial válida: `healthy: true`, `version: "0.23.4"`, todas as 9 capabilities `true`
    - `POST /v1/runs` + SSE `/v1/runs/{run_id}/events`: recebeu `status_change` (`thinking`), `message_delta` (`"Olá"`), `message_complete` (`"Olá"`, `usage: { promptTokens: 15750, completionTokens: 50, totalTokens: 15800 }`) e `turn_complete` (`completed`).

---

## 6. Critérios de Aceitação

- **Concluídos:** ADR-005 aprovada; parser SSE robusto; `HermesAdapter` implementado e auditado (incluindo rejeição 401 em `/v1/capabilities`); mapeamento de eventos/erros/aprovações/cancelamento; proteção de segredos; integração com `AdapterHost`/`AdapterRegistry`/`SecretsManager`; testes automatizados (42/42) e build aprovados; smoke test real contra `Hermes Agent v0.23.4` aprovado; `progresso.md` atualizado continuamente.
- **Limitações / pendências fora deste escopo:** validação interativa em janela GUI Electron com `UtilityProcess` nativo e `safeStorage` DPAPI em tempo de execução.
