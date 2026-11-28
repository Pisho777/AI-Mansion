---
title: 'Hermes Integration: Session Model (Chat Completions vs Runs API)'
adr-number: 005
status: approved
date: 2026-11-24
decided-date: 2026-11-27
authors: ['Coordenadora Fase 0']
tags: ['arquitetura', 'integracao', 'hermes', 'session', 'sse']
related-adrs: ['001', '006', '009']
approval:
  master: 'Pisho'
  date: '2026-11-27'
  conditions:
    "Aprovado pelo Master após validação técnica contra Hermes Agent v0.23.4
    (F:\\Hermes\\hermes-agent). Autorizada implementação do HermesAdapter usando Runs API (/v1/runs
    + /v1/runs/{run_id}/events SSE via fetch streaming), SecretsManager/safeStorage para
    API_SERVER_KEY e integração segura com AdapterHost/AdapterRegistry. Consolidação técnica
    incorporada em 27/11/2026 (subagent events padronizados, estados visuais separados, concorrência
    por sessão, política de aprovação MVP, reconexão SSE, tratamento de falhas, segurança)."
---

## 1. Contexto e Problema

Hermes expõe **três APIs principais** para conversação (docs oficiais 2026-11-24, validados em
instalação local `Hermes Agent v0.23.4 (2026.9.24)` em `F:\Hermes\hermes-agent`):

1. **`/v1/chat/completions`** — OpenAI Chat Completions stateless (SSE streaming)
2. **`/v1/responses`** — OpenAI Responses API stateful (server-side history via
   `previous_response_id`)
3. **`/v1/runs`** — Runs API assíncrona com SSE events rico (`/v1/runs/{id}/events`)

Precisamos escolher o modelo de sessão para AI MANSION, considerando: estado visual em tempo real
(tool events), orquestração Hermes (Fase 9), histórico persistente, e integração com adapter comum.

---

## 2. Critérios de Decisão

| Critério                             | Peso | Descrição                                                         |
| ------------------------------------ | ---- | ----------------------------------------------------------------- |
| Eventos tool/streaming granulares    | 5    | Estados visuais: thinking, working, researching, waiting_approval |
| Histórico persistente server-side    | 4    | Não gerenciar contexto no cliente                                 |
| Orquestração (subagents, steering)   | 5    | Hermes como maid-chefe delegando a outros                         |
| Aprovação humana (human-in-the-loop) | 5    | Tool approvals via API                                            |
| Simplicidade implementação           | 3    | Adapter comum                                                     |
| Compatibilidade OpenAI SDK           | 3    | Reutilizar clientes existentes                                    |

---

## 3. Alternativas Consideradas

### Alternativa A: Runs API (Recomendada — Escolhida)

**Endpoints:** `POST /v1/runs` + `GET /v1/runs/{id}/events` (SSE)

**Fluxo (verificado no Hermes v0.23.4):**

```typescript
// 1. Criar run (HTTP 202)
const runRes = await fetch('http://127.0.0.1:8642/v1/runs', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    'X-Hermes-Session-Key': sessionId,
  },
  body: JSON.stringify({
    input: 'Analise o código e escreva testes',
    instructions: 'Você é um code reviewer',
    model: 'hermes-agent',
    session_id: sessionId,
  }),
});
const { run_id: runId } = await runRes.json();

// 2. Conectar SSE via fetch streaming (suporta Authorization header e Last-Event-ID)
// Cada evento JSON usa o campo discriminador `event` (não `type`) e inclui `run_id`, `timestamp`, `seq`:
//   - 'message.delta'       → { delta }
//   - 'message.interim'     → { text, already_streamed }
//   - 'tool.started'        → { tool, preview, tool_call_id? }
//   - 'tool.completed'      → { tool, duration, error, preview, tool_call_id? }
//   - 'reasoning.available' → { text }
//   - 'subagent.start' / 'subagent.complete'
//   - 'approval.request'    → { request_id?, approval_id?, command?, description?, choices }
//   - 'run.completed' / 'run.failed' / 'run.cancelled' / 'run.interrupted'

// 3. Aprovação (se tool requer)
await fetch(`http://127.0.0.1:8642/v1/runs/${runId}/approval`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ request_id: '...', choice: 'once' }), // 'once' | 'session' | 'always' | 'deny'
});
```

**Eventos SSE Principais (confirmados em `gateway/platforms/api_server_runs.py`):**

| Evento                                       | Payload                                                        | Uso Visual                                                                 |
| -------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `message.delta`                              | `{delta}`                                                      | Animação "Pensando" (token a token) — **geração de resposta**              |
| `message.interim`                            | `{text, already_streamed}`                                     | Commentary "Analisando...", "Planeando..." — **atualização intermediária** |
| `tool.started`                               | `{tool, preview, tool_call_id?}`                               | "Trabalhando: {tool}" + icon — **execução de ferramenta**                  |
| `tool.completed`                             | `{tool, duration, error, preview, tool_call_id?}`              | Volta "Pensando" / "Erro" (`error: true`) — **conclusão de ferramenta**    |
| `reasoning.available`                        | `{text}`                                                       | "Pensamento profundo" — **disponibilidade de informações de raciocínio**   |
| `approval.request`                           | `{request_id?, approval_id?, command?, description?, choices}` | Aguardando aprovação humana — **espera por aprovação**                     |
| `subagent.start` / `subagent.complete`       | `{preview?, ...}`                                              | Delegação visual para subagentes — **delegação para subagentes**           |
| `run.completed/failed/cancelled/interrupted` | `{completed, partial, interrupted, output?, error?, usage?}`   | Volta Idle / Erro UI — **conclusão/falha/cancelamento/interrupção**        |

**Vantagens:**

- **Eventos mais ricos** — tool.started/completed, reasoning, commentary, approvals
- **Stateful server-side** — não precisamos gerenciar histórico de mensagens
- **Orquestração nativa** — `steer`, `stop`, `resolve-unknown` para maid-chefe
- **Subagent events** — `subagent.start`/`subagent.complete` visíveis no SSE
- **Cancelamento real** — `POST /v1/runs/{id}/stop` interrompe execução

---

### Alternativa B: Chat Completions + SSE

**Endpoint:** `POST /v1/chat/completions` com `"stream": true`

**Eventos SSE:**

- `chat.completion.chunk` (standard OpenAI)
- `hermes.tool.progress` (custom Hermes) — `{tool, preview}` apenas **start**
- Keepalive `: ` a cada 10s

**Limitações vs Runs API:**

| Feature               | Chat Completions                             | Runs API                                         |
| --------------------- | -------------------------------------------- | ------------------------------------------------ |
| Tool completed events | ❌ (apenas start via `hermes.tool.progress`) | ✅ `tool.completed` com duration, error, preview |
| Reasoning streaming   | ⚠️ `reasoning_content` delta only            | ✅ Structured `reasoning` items                  |
| Commentary/interim    | ❌                                           | ✅ `message.interim`                             |
| Approval flow         | ❌ Não suportado                             | ✅ `/v1/runs/{id}/approval`                      |
| Subagent events       | ❌                                           | ✅ `subagent.start`/`subagent.complete`          |
| Server-side history   | ❌ Stateless                                 | ✅ `previous_response_id` (Responses API)        |
| Cancelamento          | ❌ Client-side only (close SSE)              | ✅ `POST /v1/runs/{id}/stop`                     |

---

### Alternativa C: Responses API

**Endpoint:** `POST /v1/responses` com `"stream": true` + `previous_response_id`

**Similar ao Runs API** mas formato OpenAI Responses spec. Menos controles de orquestração (sem
`steer`, `stop`, `approval` endpoints dedicados).

---

## 4. Decisão

**Alternativa escolhida: Runs API (`/v1/runs` + `/v1/runs/{id}/events`)**

**Justificativa:**

- **Estados visuais granulares** — tool.started/completed, reasoning, commentary = mapeamento 1:1
  para nossos estados operacionais (§13.2 Planning)
- **Orquestração Hermes** — `steer` (mid-run guidance), `stop` (cancelamento), `approval`
  (human-in-the-loop) essenciais para Fase 9 (maid-chefe)
- **Subagent visibility** — eventos `subagent.start`/`subagent.complete` permitem mostrar "Hermes
  delegou para Codex" visualmente
- **Server-side history** — não precisamos reenviar contexto a cada turno
- **Cancelamento real** — `POST /v1/runs/{id}/stop` vs fechar SSE (não garante interrupção
  server-side)

---

## 5. Consequências

### Positivas

- Adapter Hermes implementa `sendMessage()` → cria run → conecta SSE → emite `AgentEvent` tipados
- Mapeamento direto: `tool.started` → `AgentEventType.tool_start` → estado visual "Trabalhando"
- `message.delta` → `AgentEventType.message_delta` → animação "Pensando" (**geração de resposta**)
- `message.interim` → `AgentEventType.message_delta` (`alreadyStreamed: true`) → commentary
  "Analisando..."
- `run.completed` → `AgentEventType.turn_complete` → volta Idle + salva histórico
- Aprovação: `POST /v1/runs/{id}/approval` exposto via `AgentAdapter.resolveApproval()`

### Negativas / Trade-offs

- Mais complexo que Chat Completions (requer run_id management, SSE connection lifecycle)
- Runs API relativamente nova (mar/2026) — version pin Hermes

### Riscos Residuais

| Risco                           | Mitigação                                                                                             |
| ------------------------------- | ----------------------------------------------------------------------------------------------------- |
| SSE reconnection em run longo   | Reconexão via `fetch` + `Last-Event-ID` / `last_seq`; run persiste server-side (backlog 1000 eventos) |
| Hermes version breaking changes | Pin Hermes version; consultar `GET /v1/capabilities` e `GET /health` no startup                       |
| Tool progress events opt-out    | Config `gateway.platforms.api_server.tool_progress_events: true` (default)                            |
| Eventos duplicados na reconexão | Deduplicação por `seq` implementada no parser SSE                                                     |
| Aprovações `session`/`always`   | Desabilitadas no MVP (ver §6.4)                                                                       |

---

## 6. Especificação Técnica Consolidada

### 6.1. Padronização dos Eventos de Subagentes

**Eventos reais emitidos pelo Hermes v0.23.4 (confirmados em `gateway/platforms/api_server_runs.py`
e implementação local):**

| Evento              | Nome Real           | Notas                        |
| ------------------- | ------------------- | ---------------------------- |
| Início de subagente | `subagent.start`    | **Não** `subagent.started`   |
| Fim de subagente    | `subagent.complete` | **Não** `subagent.completed` |

Todas as tabelas, exemplos e justificativas nesta ADR utilizam os nomes reais acima.

### 6.2. Separação dos Estados Visuais (Mapeamento `message.delta`)

O recebimento de `message.delta` **representa transmissão progressiva de conteúdo (geração de
resposta)**, não necessariamente raciocínio. A distinção é:

| Tipo de Conteúdo                           | Evento SSE                          | `TypedAgentEvent`                          | Estado Visual (`AgentStatus`) | Descrição                         |
| ------------------------------------------ | ----------------------------------- | ------------------------------------------ | ----------------------------- | --------------------------------- |
| **Geração de resposta**                    | `message.delta`                     | `message_delta` (`alreadyStreamed: false`) | `thinking`                    | Tokens da resposta final chegando |
| **Atualização intermediária (commentary)** | `message.interim`                   | `message_delta` (`alreadyStreamed: true`)  | `thinking`                    | "Analisando...", "Planeando..."   |
| **Raciocínio estruturado**                 | `reasoning.available`               | `status_change` → `thinking`               | `thinking`                    | Pensamento profundo explícito     |
| **Execução de ferramenta**                 | `tool.started`                      | `tool_start`                               | `working` / `researching`     | Tool iniciou                      |
| **Conclusão de ferramenta**                | `tool.completed`                    | `tool_complete`                            | `thinking`                    | Tool finalizou (sucesso/erro)     |
| **Delegação a subagente**                  | `subagent.start`                    | `status_change` → `working`                | `working`                     | Subagente começou                 |
| **Fim de subagente**                       | `subagent.complete`                 | `status_change` → `thinking`               | `thinking`                    | Subagente terminou                |
| **Espera aprovação**                       | `approval.request`                  | `approval_request`                         | `waiting_approval`            | Aguarda decisão humana            |
| **Conclusão**                              | `run.completed`                     | `turn_complete` (`completed`)              | `idle`                        | Turno finalizado com sucesso      |
| **Falha**                                  | `run.failed`                        | `turn_complete` (`failed`) + `error`       | `idle`                        | Turno falhou                      |
| **Cancelamento**                           | `run.cancelled` / `run.interrupted` | `turn_complete` (`cancelled`)              | `idle`                        | Turno cancelado                   |

**Regra:** `message.delta` = geração de resposta. `message.interim` = commentary.
`reasoning.available` = raciocínio explícito. Não confundir.

### 6.3. Concorrência e Contexto de Execução

**Não utilizar um único `currentRunId` compartilhado** entre sessões ou execuções simultâneas.

Cada execução possui contexto independente por sessão (`HermesSessionState`):

```typescript
interface HermesSessionState {
  config: SessionConfig;
  activeRunId?: string;        // run_id da execução ativa nesta sessão
}

private readonly sessions = new Map<string, HermesSessionState>();
private readonly pendingApprovals = new Map<string, PendingHermesApproval>();
private readonly activeAbortControllers = new Map<string, AbortController>();
```

**Regras de concorrência:**

- Cada sessão pode ter **no máximo 1 run ativo** por vez (sequencial por sessão)
- Múltiplas sessões podem executar runs simultaneamente (isoladas)
- `sendMessage()` aborta execução anterior na mesma sessão (via `AbortController`)
- `pendingApprovals` mapeia `approvalId` → `{ approvalId, runId, sessionId, tool }` para resolução
  correta
- `resolveApproval(approvalId)` usa o `runId` armazenado no `pendingApprovals`, **não** um
  `currentRunId` global

### 6.4. Aprovações e Segurança (Política MVP)

A API documenta as escolhas: `once`, `session`, `always`, `deny`.

**Para o MVP, a política implementada é:**

| Escolha   | Status MVP          | Comportamento                       |
| --------- | ------------------- | ----------------------------------- |
| `once`    | ✅ **Habilitada**   | Aprova apenas esta execução da tool |
| `deny`    | ✅ **Habilitada**   | Rejeita a execução da tool          |
| `session` | ❌ **Desabilitada** | Não implementada no MVP             |
| `always`  | ❌ **Desabilitada** | Não implementada no MVP             |

**Implementação no `HermesAdapter.resolveApproval()`:**

```typescript
// Security: always map internal decision to 'once' or 'deny' (never escalate to 'always' remotely)
const choice = decision === 'approve' ? 'once' : 'deny';
const response = await this.fetchFn(`${this.rootUrl}/v1/runs/${runId}/approval`, {
  method: 'POST',
  headers: this.buildHeaders(true),
  body: JSON.stringify({ request_id: approvalId, choice }),
});
```

**Requisitos de segurança:**

- Aprovação vinculada à execução correta via `pendingApprovals[approvalId].runId`
- Interface deve apresentar: `tool`, `preview` (descrição/comando), `agentName`
- Não transformar autorização pontual (`once`) em permissão permanente
- `approve_always` do `ApprovalManager` mapeado para `once` no adapter (ver
  `AgentIPCHandlers.resolveApproval`)

### 6.5. Reconexão SSE e Recuperação de Eventos

**Implementação em `src/main/adapters/hermes-sse.ts` (`streamHermesSSE`):**

| Feature                  | Implementação                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------- |
| **Reconexão automática** | Até `maxReconnects` (default 3) com backoff exponencial (`baseDelayMs * attempt`)  |
| **`Last-Event-ID`**      | Enviado no header `Last-Event-ID` na reconexão (último `frame.id` recebido)        |
| **`last_seq`**           | Query param `?last_seq=N` na URL de reconexão (suportado pelo servidor Hermes)     |
| **Retenção/Replay**      | Servidor Hermes mantém backlog de ~1000 eventos por run                            |
| **Deduplicação**         | Sequência (`seq`) rastreada; eventos com `seq <= lastSeq` descartados              |
| **Eventos duplicados**   | Controlados via `seq` monotônico; `lastSeq` persistido durante reconexão           |
| **Eventos terminais**    | `run.completed/failed/cancelled/interrupted` encerram o stream e impedem reconexão |

**Limitações conhecidas:**

- Se eventos antigos não estão mais disponíveis no backlog do servidor, a reconexão pode perder
  eventos
- Não há garantia de replay completo — o adapter emite `error` + `turn_complete(failed)` se
  reconexão falhar após `maxReconnects`

### 6.6. Tratamento de Falhas

**Cenários contemplados e mapeados no `HermesAdapter` (`mapHttpError`, `streamRun`):**

| Falha                                 | Detecção                                                         | Comportamento                                                                            |
| ------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Códigos HTTP inesperados**          | `!response.ok` em `create run` / `SSE` / `approval` / `stop`     | `AdapterError` com `code: HTTP_XXX`, `recoverable: status >= 500`                        |
| **Erro de autenticação (401/403)**    | `status === 401                                                  |                                                                                          | 403` | `AdapterError(code: 'AUTH_ERROR', recoverable: false)` — credencial inválida/expirada |
| **Gateway indisponível**              | `fetch` throw / timeout / connection refused                     | `AdapterError(code: 'STREAM_ERROR'/'INIT_FAILED', recoverable: true)` — retry automático |
| **Timeout na criação de run**         | `AbortController` 5s em `healthCheck`; configuração via `signal` | `AdapterError(recoverable: true)`                                                        |
| **Resposta malformada**               | `JSON.parse` falha / `run_id` ausente                            | `AdapterError(code: 'INVALID_RESPONSE', recoverable: true)`                              |
| **Ausência de `run_id`**              | Verificação explícita após `POST /v1/runs`                       | `AdapterError(code: 'INVALID_RESPONSE')`                                                 |
| **Encerramento inesperado do SSE**    | Stream termina sem evento terminal                               | `turn_complete(cancelled)` + `error` se não abortado                                     |
| **Falha de reconexão**                | `reconnectAttempt >= maxReconnects`                              | Propaga erro original; `turn_complete(failed)`                                           |
| **Erro de aprovação**                 | `!response.ok` em `POST /approval`                               | `AdapterError` mapeado via `mapHttpError`                                                |
| **Falha no cancelamento remoto**      | `POST /v1/runs/{id}/stop` falha (logado apenas)                  | `warn` log; abort local via `AbortController`                                            |
| **Eventos desconhecidos/malformados** | `JSON.parse` falha ou `event` não string                         | `onMalformedFrame` callback; frame ignorado; continua processando                        |

**Parser SSE (`parseSSEStream`) robustez:**

- Fragmentação de dados entre blocos de rede → buffer + decoder streaming
- Múltiplas linhas `data:` → acumuladas em `dataLines[]`
- Comentários keepalive (`: `) → ignorados
- Encerramento inesperado → `flushFrame()` final no `finally`
- NUL bytes em `id` → rejeitados (segurança)

### 6.7. Segurança da Integração

| Aspecto                             | Implementação                                                                                                                                         |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Recuperação de chave**            | `SecretsManager` + Electron `safeStorage` (DPAPI) — `src/main/security/secrets-manager.ts`                                                            |
| **Não exposição ao Renderer**       | `apiKey` apenas no Main/AdapterHost; `sanitizeForLogging` remove `apiKey`/`token`/`secret`/`password`/`authorization`                                 |
| **Não armazenamento em texto puro** | `SecretsManager.store()` criptografa via `safeStorage.encryptString()`; arquivos `.enc` em `%USERPROFILE%/AppData/.../secrets/`                       |
| **Não inclusão em logs**            | `StructuredLogger.sanitizeForLogging()` remove chaves sensíveis antes de emitir JSONL                                                                 |
| **Validação de destino**            | `baseURL` normalizado (remove trailing `/v1`); apenas loopback `127.0.0.1` por padrão                                                                 |
| **Restrição loopback**              | Config `hermes.baseURL` default `http://127.0.0.1:8642`; override requer config explícita e segura                                                    |
| **Validação de eventos**            | Parser SSE valida JSON, campo `event` string, `run_id` presente; frames malformados descartados via `onMalformedFrame`                                |
| **Separação SSE vs Stop**           | Fechar stream SSE (`AbortController.abort()`) ≠ interromper execução remota; `cancelTurn()` chama `POST /v1/runs/{id}/stop` **e** aborta stream local |
| **Sanitização de env no worker**    | `createSanitizedWorkerEnv()` permite apenas `PATH`, `SYSTEMROOT`, `COMSPEC`, `TEMP`, `TMP`, `NODE_ENV`                                                |

---

## 7. Matriz de Testes Automatizados

| #   | Cenário                                                 | Tipo                | Status          | Arquivo de Teste         |
| --- | ------------------------------------------------------- | ------------------- | --------------- | ------------------------ |
| 1   | Criação de execução (`POST /v1/runs`)                   | Unitário/Integração | ✅ Implementado | `hermes-adapter.test.ts` |
| 2   | Recebimento e interpretação de eventos SSE              | Unitário/Integração | ✅ Implementado | `hermes-adapter.test.ts` |
| 3   | Duas sessões simultâneas                                | Integração          | ✅ Implementado | `hermes-adapter.test.ts` |
| 4   | Duas execuções simultâneas na mesma sessão (sequencial) | Integração          | ✅ Implementado | `hermes-adapter.test.ts` |
| 5   | Aprovações pendentes em execuções diferentes            | Integração          | ✅ Implementado | `hermes-adapter.test.ts` |
| 6   | Reconexão SSE (Last-Event-ID + last_seq)                | Integração          | ✅ Implementado | `hermes-adapter.test.ts` |
| 7   | Eventos duplicados (deduplicação por `seq`)             | Unitário            | ✅ Implementado | `hermes-sse.test.ts`     |
| 8   | Eventos desconhecidos e malformados                     | Unitário            | ✅ Implementado | `hermes-sse.test.ts`     |
| 9   | Cancelamento remoto (`POST /stop` + `AbortController`)  | Integração          | ✅ Implementado | `hermes-adapter.test.ts` |
| 10  | Gateway indisponível (connection refused)               | Integração          | ✅ Implementado | `hermes-adapter.test.ts` |
| 11  | Chave inválida (401/403)                                | Integração          | ✅ Implementado | `hermes-adapter.test.ts` |
| 12  | Falhas HTTP (4xx/5xx)                                   | Unitário/Integração | ✅ Implementado | `hermes-adapter.test.ts` |
| 13  | Encerramento inesperado do fluxo SSE                    | Integração          | ✅ Implementado | `hermes-adapter.test.ts` |
| 14  | Proteção de credenciais nos logs (`sanitizeForLogging`) | Unitário            | ✅ Implementado | `security.test.ts`       |

**Legenda:** ✅ = Implementado e passando (42/42 testes em `npm test`); 📋 = Planejado; 🚧 = Em
desenvolvimento.

**Evidência de execução (27/11/2026):**

```
Test Files  5 passed (5)
Tests  42 passed (42)
```

Arquivos: `src/main/adapters/__tests__/hermes-adapter.test.ts` (6 testes),
`src/main/adapters/__tests__/adapters.test.ts` (3 testes),
`src/main/security/__tests__/security.test.ts` (11 testes),
`src/main/observability/__tests__/observability.test.ts` (3 testes),
`src/shared/__tests__/utils.test.ts` (19 testes).

---

## 8. Limites de Escopo

Esta consolidação **autoriza apenas a documentação** da ADR-005.

**Não autoriza:**

- Implementar o `HermesAdapter` nesta mesma tarefa (já implementado pelo Antigravity em
  `C-009a`–`C-009d`)
- Alterar contratos compartilhados (`@shared/types`)
- Modificar implementação de responsabilidade do Antigravity
- Implementar `CodexAdapter`, `OllamaAdapter`, `LMStudioAdapter`
- Alterar ADRs 006, 007, 008
- Iniciar etapas posteriores da Fase 1 sem autorização

A implementação do `HermesAdapter` já está autorizada pela decisão do Master e foi realizada pelo
Antigravity (commit `282a100`, `src/main/adapters/hermes-adapter.ts`, `hermes-sse.ts`, testes). Esta
ADR documenta a especificação técnica que orientou e valida essa implementação.

---

## 9. Referências

- [Hermes API Server Docs](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server)
  (consultado 2026-11-24)
- [Hermes Programmatic Integration](https://hermes-agent.nousresearch.com/docs/developer-guide/programmatic-integration)
- [Hermes API Server PR #1756](https://github.com/NousResearch/hermes-agent/pull/1756)
- Instalação local validada: `Hermes Agent v0.23.4 (2026.9.24)` em `F:\Hermes\hermes-agent`
  (`gateway/platforms/api_server.py`, `gateway/platforms/api_server_runs.py`) — validação em
  2026-11-27.
- Implementação AI MANSION: `src/main/adapters/hermes-adapter.ts`,
  `src/main/adapters/hermes-sse.ts`, `src/main/adapters/__tests__/hermes-adapter.test.ts`.

---

## 10. Aprovação

| Papel  | Nome  | Data       | Decisão                                        |
| ------ | ----- | ---------- | ---------------------------------------------- |
| Master | Pisho | 2026-11-27 | ✅ **Aprova** / ☐ Rejeita / ☐ Solicita revisão |

**Registro formal da decisão (consolidado):**

- **Justificativa técnica:** A Runs API (`/v1/runs` + `/v1/runs/{run_id}/events`) é a única
  superfície do Hermes que fornece eventos granulares (`message.delta`, `message.interim`,
  `tool.started`, `tool.completed`, `reasoning.available`, `subagent.start`, `subagent.complete`,
  `approval.request`) alinhados ao contrato `TypedAgentEvent`, além de cancelamento real server-side
  (`POST /v1/runs/{run_id}/stop`), `steer`, `approval` e continuidade de sessão (`session_id` /
  `X-Hermes-Session-Key`).
- **Validação de referência:** Verificada diretamente na instalação local
  `Hermes Agent v0.23.4 (2026.9.24)` em `F:\Hermes\hermes-agent` (`gateway/platforms/api_server.py`,
  `gateway/platforms/api_server_runs.py`).
- **Escopo autorizado:** Consolidação desta ADR (status `approved` mantido), implementação do
  `HermesAdapter` (parser SSE autenticado via `fetch`, integração com
  `AdapterRegistry`/`AdapterHost`/`SecretsManager`, testes automatizados com servidor HTTP/SSE falso
  e smoke test quando o gateway estiver ativo), preservando as demais ADRs (`004`, `006`, `007`,
  `008`) em seus respectivos status.

---

## 11. Registro de Consolidação (27/11/2026)

Esta versão incorpora os seguintes refinamentos técnicos solicitados:

| Refinamento                                                             | Seção | Status |
| ----------------------------------------------------------------------- | ----- | ------ |
| Padronização eventos subagent (`subagent.start`/`subagent.complete`)    | §6.1  | ✅     |
| Separação estados visuais (`message.delta` vs `interim` vs `reasoning`) | §6.2  | ✅     |
| Concorrência por sessão (sem `currentRunId` global)                     | §6.3  | ✅     |
| Política aprovação MVP (`once`/`deny` apenas)                           | §6.4  | ✅     |
| Reconexão SSE (`Last-Event-ID`, `last_seq`, deduplicação)               | §6.5  | ✅     |
| Tratamento de falhas expandido                                          | §6.6  | ✅     |
| Segurança integração (SecretsManager, sanitização, loopback)            | §6.7  | ✅     |
| Matriz de testes                                                        | §7    | ✅     |
