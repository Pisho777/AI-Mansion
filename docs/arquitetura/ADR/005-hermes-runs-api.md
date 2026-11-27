---
title: "Hermes Integration: Session Model (Chat Completions vs Runs API)"
adr-number: 005
status: approved
date: 2026-11-24
decided-date: 2026-11-27
authors: ["Coordenadora Fase 0"]
tags: ["arquitetura", "integracao", "hermes", "session", "sse"]
related-adrs: ["001", "006", "009"]
approval:
  master: "Pisho"
  date: "2026-11-27"
  conditions: "Aprovado pelo Master após validação técnica contra Hermes Agent v0.23.4 (F:\\Hermes\\hermes-agent). Autorizada implementação do HermesAdapter usando Runs API (/v1/runs + /v1/runs/{run_id}/events SSE via fetch streaming), SecretsManager/safeStorage para API_SERVER_KEY e integração segura com AdapterHost/AdapterRegistry."
---

## 1. Contexto e Problema

Hermes expõe **duas APIs principais** para conversação (docs oficiais 2026-11-24):

1. **`/v1/chat/completions`** — OpenAI Chat Completions stateless (SSE streaming)
2. **`/v1/responses`** — OpenAI Responses API stateful (server-side history via `previous_response_id`)
3. **`/v1/runs`** — Runs API assíncrona com SSE events rico (`/v1/runs/{id}/events`)

Precisamos escolher o modelo de sessão para AI MANSION, considerando: estado visual em tempo real (tool events), orquestração Hermes (Fase 9), histórico persistente, e integração com adapter comum.

---

## 2. Critérios de Decisão

| Critério | Peso | Descrição |
|----------|------|-----------|
| Eventos tool/streaming granulares | 5 | Estados visuais: thinking, working, researching, waiting_approval |
| Histórico persistente server-side | 4 | Não gerenciar contexto no cliente |
| Orquestração (subagents, steering) | 5 | Hermes como maid-chefe delegando a outros |
| Aprovação humana (human-in-the-loop) | 5 | Tool approvals via API |
| Simplicidade implementação | 3 | Adapter comum |
| Compatibilidade OpenAI SDK | 3 | Reutilizar clientes existentes |

---

## 3. Alternativas Consideradas

### Alternativa A: Runs API (Recomendada)

**Endpoints:** `POST /v1/runs` + `GET /v1/runs/{id}/events` (SSE)

**Fluxo (verificado no Hermes v0.23.4):**
```typescript
// 1. Criar run (HTTP 202)
const runRes = await fetch('http://127.0.0.1:8642/v1/runs', {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${key}`,
    'Content-Type': 'application/json',
    'X-Hermes-Session-Key': sessionId,
  },
  body: JSON.stringify({
    input: "Analise o código e escreva testes",
    instructions: "Você é um code reviewer",
    model: "hermes-agent",
    session_id: sessionId,
  })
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
//   - 'approval.request'    → { request_id?, command?, description?, choices }
//   - 'run.completed' / 'run.failed' / 'run.cancelled' / 'run.interrupted'

// 3. Aprovação (se tool requer)
await fetch(`http://127.0.0.1:8642/v1/runs/${runId}/approval`, {
  method: 'POST',
  headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ request_id: '...', choice: 'once' }) // 'once' | 'session' | 'always' | 'deny'
});
```

**Eventos SSE Principais (confirmados em `gateway/platforms/api_server_runs.py`):**
| Evento | Payload | Uso Visual |
|--------|---------|------------|
| `message.delta` | `{delta}` | Animação "Pensando" (token a token) |
| `message.interim` | `{text, already_streamed}` | Commentary "Analisando...", "Planeando..." |
| `tool.started` | `{tool, preview, tool_call_id?}` | "Trabalhando: {tool}" + icon |
| `tool.completed` | `{tool, duration, error, preview, tool_call_id?}` | Volta "Pensando" / "Erro" (`error: true`) |
| `reasoning.available` | `{text}` | "Pensamento profundo" |
| `approval.request` | `{request_id?, command?, description?, choices}` | Aguardando aprovação humana |
| `subagent.start` / `subagent.complete` | `{preview?, ...}` | Delegação visual para subagentes |
| `run.completed/failed/cancelled/interrupted` | `{completed, partial, interrupted, output?, error?, usage?}` | Volta Idle / Erro UI |

**Vantagens:**
- **Eventos mais ricos** — tool.started/completed, reasoning, commentary, approvals
- **Stateful server-side** — não precisamos gerenciar histórico de mensagens
- **Orquestração nativa** — `steer`, `stop`, `resolve-unknown` para maid-chefe
- **Subagent events** — `subagent.started/completed` visíveis no SSE
- **Cancelamento real** — `POST /v1/runs/{id}/stop` interrompe execução

---

### Alternativa B: Chat Completions + SSE

**Endpoint:** `POST /v1/chat/completions` com `"stream": true`

**Eventos SSE:**
- `chat.completion.chunk` (standard OpenAI)
- `hermes.tool.progress` (custom Hermes) — `{tool, preview}` apenas **start**
- Keepalive `: ` a cada 10s

**Limitações vs Runs API:**
| Feature | Chat Completions | Runs API |
|---------|------------------|----------|
| Tool completed events | ❌ (apenas start via `hermes.tool.progress`) | ✅ `tool.completed` com duration, error, preview |
| Reasoning streaming | ⚠️ `reasoning_content` delta only | ✅ Structured `reasoning` items |
| Commentary/interim | ❌ | ✅ `message.interim` |
| Approval flow | ❌ Não suportado | ✅ `/v1/runs/{id}/approval` |
| Subagent events | ❌ | ✅ `subagent.started/completed` |
| Server-side history | ❌ Stateless | ✅ `previous_response_id` (Responses API) |
| Cancelamento | ❌ Client-side only (close SSE) | ✅ `POST /v1/runs/{id}/stop` |

---

### Alternativa C: Responses API

**Endpoint:** `POST /v1/responses` com `"stream": true` + `previous_response_id`

**Similar ao Runs API** mas formato OpenAI Responses spec. Menos controles de orquestração (sem `steer`, `stop`, `approval` endpoints dedicados).

---

## 4. Decisão

**Alternativa escolhida: Runs API (`/v1/runs` + `/v1/runs/{id}/events`)**

**Justificativa:**
- **Estados visuais granulares** — tool.started/completed, reasoning, commentary = mapeamento 1:1 para nossos 11 estados operacionais (§13.2 Planning)
- **Orquestração Hermes** — `steer` (mid-run guidance), `stop` (cancelamento), `approval` (human-in-the-loop) essenciais para Fase 9 (maid-chefe)
- **Subagent visibility** — eventos `subagent.*` permitem mostrar "Hermes delegou para Codex" visualmente
- **Server-side history** — não precisamos reenviar contexto a cada turno
- **Cancelamento real** — `POST /v1/runs/{id}/stop` vs fechar SSE (não garante interrupção server-side)

---

## 5. Consequências

### Positivas
- Adapter Hermes implementa `sendMessage()` → cria run → conecta SSE → emite `AgentEvent` tipados
- Mapeamento direto: `tool.started` → `AgentEventType.tool_start` → estado visual "Trabalhando"
- `message.delta` → `AgentEventType.message_delta` → animação "Pensando"
- `run.completed` → `AgentEventType.turn_complete` → volta Idle + salva histórico
- Aprovação: `POST /v1/runs/{id}/approval` exposto via `AgentAdapter.resolveApproval()`

### Negativas / Trade-offs
- Mais complexo que Chat Completions (requer run_id management, SSE connection lifecycle)
- Runs API relativamente nova (mar/2026) — version pin Hermes

### Riscos Residuais
| Risco | Mitigação |
|-------|-----------|
| SSE reconnection em run longo | Reconexão via `fetch` + `Last-Event-ID` / `last_seq`; run persiste server-side (backlog 1000 eventos) |
| Hermes version breaking changes | Pin Hermes version; consultar `GET /v1/capabilities` e `GET /health` no startup |
| Tool progress events opt-out | Config `gateway.platforms.api_server.tool_progress_events: true` (default) |

---

## 6. Especificação do Adapter (Trecho)

```typescript
// src/main/adapters/hermes-adapter.ts
class HermesAdapter implements AgentAdapter {
  async sendMessage(sessionId: string, message: string): Promise<AsyncIterable<TypedAgentEvent>> {
    // 1. Criar run (retorna HTTP 202 com { run_id })
    const res = await fetch(`${this.baseURL}/v1/runs`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'X-Hermes-Session-Key': sessionId,
      },
      body: JSON.stringify({ input: message, session_id: sessionId }),
    });
    const { run_id: runId } = (await res.json()) as { run_id: string };

    // 2. Conectar SSE via fetch streaming (/v1/runs/{runId}/events)
    // Parsear campo `event` e mapear para TypedAgentEvent
    return this.streamRunEvents(runId);
  }

  async resolveApproval(approvalId: string, decision: 'approve' | 'reject'): Promise<void> {
    await fetch(`${this.baseURL}/v1/runs/${this.currentRunId}/approval`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        request_id: approvalId,
        choice: decision === 'approve' ? 'once' : 'deny',
      }),
    });
  }
}
```

---

## 7. Referências

- [Hermes API Server Docs](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server) (consultado 2026-11-24)
- [Hermes Programmatic Integration](https://hermes-agent.nousresearch.com/docs/developer-guide/programmatic-integration)
- [Hermes API Server PR #1756](https://github.com/NousResearch/hermes-agent/pull/1756)
- Instalação local validada: `Hermes Agent v0.23.4 (2026.9.24)` em `F:\Hermes\hermes-agent` (`gateway/platforms/api_server.py`, `gateway/platforms/api_server_runs.py`) — validação em 2026-11-27.

---

## 8. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master | Pisho | 2026-11-27 | ☑ Aprova / ☐ Rejeita / ☐ Solicita revisão |

**Registro formal da decisão:**
- **Justificativa técnica:** A Runs API (`/v1/runs` + `/v1/runs/{run_id}/events`) é a única superfície do Hermes que fornece eventos granulares (`message.delta`, `message.interim`, `tool.started`, `tool.completed`, `reasoning.available`, `subagent.start`/`subagent.complete`, `approval.request`) alinhados ao contrato `TypedAgentEvent`, além de cancelamento real server-side (`POST /v1/runs/{run_id}/stop`), `steer`, `approval` e continuidade de sessão (`session_id` / `X-Hermes-Session-Key`).
- **Validação de referência:** Verificada diretamente na instalação local `Hermes Agent v0.23.4 (2026.9.24)` em `F:\Hermes\hermes-agent` (`gateway/platforms/api_server.py`, `gateway/platforms/api_server_runs.py`).
- **Escopo autorizado:** Atualização desta ADR e implementação do `HermesAdapter` (parser SSE autenticado via `fetch`, integração com `AdapterRegistry`/`AdapterHost`/`SecretsManager`, testes automatizados com servidor HTTP/SSE falso e smoke test quando o gateway estiver ativo), preservando as demais ADRs (`004`, `006`, `007`, `008`) como `proposed`.