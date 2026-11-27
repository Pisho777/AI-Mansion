---
title: "Hermes Integration: Session Model (Chat Completions vs Runs API)"
adr-number: 005
status: proposed
date: 2026-11-24
authors: ["Coordenadora Fase 0"]
tags: ["arquitetura", "integracao", "hermes", "session", "sse"]
related-adrs: ["001", "006", "009"]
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

**Fluxo:**
```typescript
// 1. Criar run
const run = await fetch('/v1/runs', {
  method: 'POST',
  headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    input: "Analise o código e escreva testes",
    instructions: "Você é um code reviewer",
    model: "hermes-agent",
    stream: true
  })
});
const { id: runId } = await run.json();

// 2. Conectar SSE para eventos
const es = new EventSource(`/v1/runs/${runId}/events`, { headers: { Authorization } });
es.onmessage = (event) => {
  const data = JSON.parse(event.data);
  switch (data.type) {
    case 'message.delta':          // token streaming → "Pensando"
    case 'message.interim':        // commentary → "Analisando..."
    case 'tool.started':           // tool.started → "Trabalhando: terminal"
    case 'tool.completed':         // tool.completed → "Pensando" (volta)
    case 'tool.failed':            // tool.failed → "Erro"
    case 'run.completed':          // final answer
    case 'run.failed':             // erro fatal
    case 'run.cancelled':          // cancelado
  }
};

// 3. Aprovação (se tool requer)
await fetch(`/v1/runs/${runId}/approval`, {
  method: 'POST',
  body: JSON.stringify({ approval_id: '...', decision: 'approve' })
});
```

**Eventos SSE Principais (docs oficiais):**
| Evento | Payload | Uso Visual |
|--------|---------|------------|
| `message.delta` | `{text, already_streamed}` | Animação "Pensando" (token a token) |
| `message.interim` | `{text, already_streamed, message_id}` | Commentary "Analisando...", "Planeando..." |
| `tool.started` | `{tool, preview}` | "Trabalhando: {tool}" + icon |
| `tool.completed` | `{tool, duration, error, preview}` | Volta "Pensando" / "Erro" |
| `reasoning` items | `{summary: [...]}` | "Pensamento profundo" |
| `run.completed/failed/cancelled` | Terminal status | Volta Idle / Erro UI |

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
| SSE reconnection em run longo | `EventSource` nativo reconecta; run persiste server-side |
| Hermes version breaking changes | Pin Hermes version; testar `/v1/capabilities` no startup |
| Tool progress events opt-out | Config `gateway.platforms.api_server.tool_progress_events: true` (default) |

---

## 6. Especificação do Adapter (Trecho)

```typescript
// adapters/hermes-adapter.ts
class HermesAdapter implements AgentAdapter {
  async sendMessage(sessionId: string, message: string): Promise<AsyncIterable<AgentEvent>> {
    // 1. Criar run
    const run = await this.http.post('/v1/runs', {
      input: message,
      stream: true,
      session_key: sessionId, // X-Hermes-Session-Key header
    });
    
    // 2. Conectar SSE
    const es = new EventSource(`/v1/runs/${run.id}/events`, { 
      headers: { Authorization: `Bearer ${this.config.apiKey}` } 
    });
    
    // 3. Yield events tipados
    return this.eventSourceToIterable(es);
  }
  
  async resolveApproval(approvalId: string, decision: 'approve' | 'reject'): Promise<void> {
    await this.http.post(`/v1/runs/${this.currentRunId}/approval`, {
      approval_id: approvalId,
      decision,
    });
  }
}
```

---

## 7. Referências

- [Hermes API Server Docs](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server) (consultado 2026-11-24)
- [Hermes Programmatic Integration](https://hermes-agent.nousresearch.com/docs/developer-guide/programmatic-integration)
- [Hermes API Server PR #1756](https://github.com/NousResearch/hermes-agent/pull/1756)

---

## 8. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master |  |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |