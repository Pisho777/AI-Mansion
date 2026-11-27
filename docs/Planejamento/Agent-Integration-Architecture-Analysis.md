# AI MANSION — Análise Técnica da Arquitetura de Integração de Agentes

**Versão:** 1.0  
**Data:** 2026-11-27  
**Status:** Relatório técnico para aprovação  
**Autor:** Agente de Análise Paralela (contexto da Frente D — Integração de Agentes e Modelos)  
**Destino:** `D:\Github\AI MANSION\docs\Planejamento\Agent-Integration-Architecture-Analysis.md`

---

## Sumário Executivo

Este relatório consolida a análise arquitetural da infraestrutura que permitirá à AI MANSION administrar diferentes agentes de inteligência artificial (Hermes, Codex, Antigravity, Ollama, LM Studio, modelos locais) de forma unificada, segura e extensível.

A análise baseia-se **exclusivamente** na documentação oficial do projeto (Planning Doc, Phase 00 Detailed Plan, Agent Rules, Security Design, ADRs aprovadas, Research Report, Requirements) e nas fontes oficiais atualizadas de cada agente (consultadas em novembro/2026).

**Conclusão principal:** A arquitetura de adapters proposta (ADR-009, status **accepted**) fornece a base técnica correta. As decisões de integração individuais (ADRs 005-008) estão fundamentadas e alinhadas. O relatório identifica **3 decisões que requerem aprovação explícita do Master** antes da implementação na Fase 1.

---

## 1. Diagnóstico da Arquitetura Atual

### 1.1 Estado dos Documentos e Decisões

| Documento/ADR | Status | Observação |
|---------------|--------|------------|
| Phase 01-Planning.md | ✅ Referência principal | Escopo, roadmap, requisitos (RF-01 a RF-20, RNF-01 a RNF-12) |
| Phase 00-Detailed-Plan.md | ✅ Plano detalhado Fase 0 | 5 etapas (0.1 a 0.5), Etapa 0.2 (análises) e 0.3 (validação integrações) em andamento |
| AI-MANSION-AGENT-RULES.md | ✅ Proposta v1.0 | Regras operacionais, segurança, fluxos obrigatórios |
| SECURITY_DESIGN.md | ✅ Baseline MVP | Permission Manager, UtilityProcess sandbox, DPAPI, Approval UI, Structured Logging |
| ADR-001 (Electron vs Tauri) | ✅ **Accepted** | Electron escolhido (integração Node.js nativa com CLIs) |
| ADR-002 (Phaser vs PixiJS) | ✅ **Accepted** | Phaser 3.85+ (isométrico nativo, engine completa) |
| ADR-003 (VN Custom Overlay) | ✅ **Accepted** | HTML/CSS/TS custom sobre canvas Phaser |
| ADR-004 (Art Direction) | ⚠️ **Proposed** | Requer aprovação de paleta, proporções, pipeline assets |
| ADR-005 (Hermes Runs API) | ⚠️ **Proposed** | Runs API escolhida (eventos granulares, orquestração) |
| ADR-006 (Codex stdio) | ⚠️ **Proposed** | stdio JSONL (produção, cross-platform, nativo Node) |
| ADR-007 (Ollama vs LM Studio) | ⚠️ **Proposed** | Ollama primário (MIT, CLI), LM Studio fallback (multi-model) |
| ADR-008 (Antigravity Pós-MVP) | ⚠️ **Proposed** | Excluído do MVP (RFC admite limitação headless) |
| ADR-009 (Adapter Architecture) | ✅ **Accepted** | Interface AgentAdapter, UtilityProcess, Registry, Capabilities Discovery |

### 1.2 Lacunas Identificadas

1. **ADRs pendentes de aprovação:** 004, 005, 006, 007, 008 (5 de 9 ADRs ainda em *proposed*)
2. **Documentos de integração ausentes:** `docs/integracoes/AGENT_INTEGRATION.md`, planos de validação por agente (Etapa 0.3)
3. **Contratos de dados não formalizados:** `AgentEvent`, `SessionConfig`, `AdapterConfig` existem em ADR-009 mas não em arquivo dedicado versionado
4. **Plano de validação de integrações não executado:** Etapa 0.3 requer aprovação do Master antes de testes

---

## 2. Contrato Universal Proposto para Agentes

### 2.1 Interface Base (AgentAdapter) — ADR-009 §3.1

```typescript
// shared/types/agent-adapter.ts
export interface AgentAdapter {
  readonly id: string;                    // 'hermes', 'codex', 'ollama', 'lmstudio'
  readonly name: string;                  // Display name
  readonly capabilities: AgentCapabilities;

  initialize(config: AdapterConfig): Promise<void>;
  healthCheck(): Promise<{ healthy: boolean; details?: string; version?: string }>;
  shutdown(): Promise<void>;
  
  createSession(config: SessionConfig): Promise<string>;
  sendMessage(sessionId: string, message: string, options?: MessageOptions): Promise<AsyncIterable<TypedAgentEvent>>;
  resolveApproval(approvalId: string, decision: 'approve' | 'reject', reason?: string): Promise<void>;
  cancelTurn(sessionId: string): Promise<void>;
  onEvent(handler: (event: TypedAgentEvent) => void): () => void;
}
```

### 2.2 Capabilities Declaration (Descoberta Dinâmica)

```typescript
export interface AgentCapabilities {
  streaming: boolean;           // Token streaming (SSE/WS)
  tools: boolean;               // Tool calling
  approvals: boolean;           // Human-in-the-loop approvals
  fileOperations: boolean;      // Read/write files
  webSearch: boolean;           // Web search
  subagents: boolean;           // Delegação a subagents
  reasoning: boolean;           // Expõe reasoning/thinking
  sessionPersistence: boolean;  // Histórico server-side
  cancelation: boolean;         // Cancelamento mid-turn
}
```

**Mecanismo:** `healthCheck()` retorna capabilities dinâmicas baseadas na versão real do agente (ex: Hermes `/v1/capabilities`, Codex `initialize` response, Ollama `/v1/models`).

### 2.3 Eventos Normalizados (Discriminated Unions)

```typescript
export type AgentEventType = 
  | 'status_change'    // { status, previous }
  | 'message_delta'    // { text, alreadyStreamed }
  | 'message_complete' // { text, usage? }
  | 'tool_start'       // { tool, preview, toolCallId }
  | 'tool_complete'    // { tool, duration, preview, error?, toolCallId }
  | 'tool_error'       // { tool, error, toolCallId }
  | 'approval_request' // { approvalId, tool, preview, toolCallId }
  | 'turn_complete'    // { status: 'completed'|'failed'|'cancelled', usage? }
  | 'error';           // { message, code?, recoverable }
```

**Mapeamento 1:1 para estados visuais (Planning §13.2):**
| AgentEventType | Estado Visual (Camada A) |
|----------------|--------------------------|
| `status_change` + `thinking` | Pensando (olhando/refletindo) |
| `tool_start` | Trabalhando (digitando/terminal) |
| `tool_start` (web) | Pesquisando (ícone busca) |
| `approval_request` | Aguardando Aprovação (aguardando decisão) |
| `message_delta` | Pensando (animação token-a-token) |
| `turn_complete` (success) | Comemoração / Disponível |
| `error` | Expressão de preocupação |
| `status_change` + `offline` | Dormindo |

### 2.4 Identificação e Cadastro de Agentes

```typescript
export interface AdapterConfig {
  id: string;                    // 'hermes', 'codex', 'ollama', 'lmstudio'
  name: string;                  // Display name
  enabled: boolean;
  hermes?: { baseURL: string; apiKey: string };
  codex?: { codexHome?: string };
  ollama?: { baseURL: string; defaultModel: string };
  lmstudio?: { baseURL: string; defaultModel: string };
  // extensível via AdapterRegistry
}
```

**Registro dinâmico (Convenção sobre Configuração):**
```
src/main/adapters/
  index.ts              # Registry + auto-load via import.meta.glob
  hermes-adapter.ts     # export default class HermesAdapter
  codex-adapter.ts      # export default class CodexAdapter
  ollama-adapter.ts     # export default class OllamaAdapter
  lmstudio-adapter.ts   # export default class LMStudioAdapter
  mock-adapter.ts       # Testes
```

---

## 3. Modelo de Estados e Eventos

### 3.1 Classificação de Estados (Agent Rules §6.2)

| Categoria | Estados | Fonte |
|-----------|---------|-------|
| **Confirmados** | Eventos diretos do adapter (SSE, JSON-RPC, exit code) | `tool_start`, `tool_complete`, `message_delta`, `run.completed` |
| **Inferidos** | Dedução baseada em heurística + timeout | `thinking` (se `message_delta` ativo), `working` (se `tool_start` sem `tool_complete` > threshold) |
| **Desconhecidos** | Sem sinal recente | Sem heartbeat > 90s → `disconnected` |
| **Desatualizados** | Estado anterior não confirmado | Revalidar a cada health check (30s) |

### 3.2 Máquina de Estados Operacionais

```
offline → initializing → idle ↔ thinking ↔ working ↔ researching
                           ↓           ↓
                      waiting_approval  waiting_response
                           ↓           ↓
                       finalizing → idle
                           ↓
                         error → (retry) → initializing
                           ↓
                       disconnected
```

### 3.3 Eventos de Sistema (Internos)

| Evento | Origem | Payload |
|--------|--------|---------|
| `agent_initialized` | AdapterRegistry | `{ agentId, version, capabilities }` |
| `agent_health_degraded` | HealthCheck (30s) | `{ agentId, healthy: false, details }` |
| `agent_shutdown` | AdapterRegistry | `{ agentId, reason }` |
| `session_created` | Adapter | `{ sessionId, characterId, agentId }` |
| `approval_pending` | Adapter | `{ approvalId, agentId, tool, preview }` |

### 3.4 Confiabilidade Visual (Planning §13.3)

- **Heartbeat interval:** ≤ 30s
- **Timeout offline:** ≤ 90s (3 heartbeats perdidos)
- **Latência evento→visual:** < 500ms (P99)
- **Estados inferidos:** Marcados explicitamente na UI (ícone `~` ou tooltip "Estado inferido")

---

## 4. Arquitetura de Adapters

### 4.1 Visão Geral (ADR-009)

```
┌─────────────────────────────────────────────────────────────────┐
│                      Electron Main Process                      │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐  │
│  │ AdapterRegistry │  │ SecurityManager │  │  IPC Bridge     │  │
│  │ (auto-load)     │  │ (permissions)   │  │ (Renderer ↔ Main)│  │
│  └────────┬────────┘  └────────┬────────┘  └────────┬────────┘  │
└───────────│─────────────────────│─────────────────────│──────────┘
            │                     │                     │
    ┌───────┴───────┐    ┌────────┴────────┐    ┌──────┴──────┐
    │ UtilityProcess│    │ UtilityProcess  │    │ UtilityProc │
    │ (Hermes)      │    │ (Codex)         │    │ (Ollama)    │
    │ HTTP + SSE    │    │ stdio JSON-RPC  │    │ OpenAI SDK  │
    │ Sandbox: true │    │ Sandbox: true   │    │ Sandbox: true│
    └───────────────┘    └─────────────────┘    └─────────────┘
```

### 4.2 Isolamento via UtilityProcess (Electron)

| Camada | Tecnologia | Escopo | Status MVP |
|--------|------------|--------|------------|
| **Processo** | Electron `UtilityProcess` + `--sandbox` | Cada adapter em processo separado | ✅ Obrigatório |
| **Sistema Operacional** | Windows Job Objects + AppContainer | Limitar FS, rede, processos filhos | ✅ Obrigatório |
| **Aplicação** | Permission Manager + Adapter Capabilities | Validação semântica antes de executar | ✅ Obrigatório |
| **Container (Opcional)** | Docker/Podman | Isolamento forte para ferramentas perigosas | ⚠️ Pós-MVP |

### 4.3 Lifecycle Management

```typescript
// Fluxo padrão
1. AdapterRegistry.initialize(configs[])
   → para cada adapter.enabled:
      → import adapter module
      → new AdapterClass()
      → await adapter.initialize(config)
      → await adapter.healthCheck()
      → registry.adapters.set(id, adapter)

2. Runtime:
   → Renderer chama ipcRenderer.invoke('agent:sendMessage', ...)
   → Main → AdapterRegistry.getAdapter(id)?.sendMessage()
   → Adapter → AsyncIterable<TypedAgentEvent> → IPC stream → Renderer

3. Shutdown:
   → AdapterRegistry.shutdownAll()
   → Promise.all(adapters.map(a => a.shutdown()))
```

### 4.4 Capabilities Discovery (Health Check Dinâmico)

| Adapter | Endpoint de Capabilities | Campos Principais |
|---------|--------------------------|-------------------|
| **Hermes** | `GET /v1/capabilities` | `features.run_events_sse`, `features.reasoning_streaming`, `features.run_stop` |
| **Codex** | `initialize` response | `capabilities.tools`, `capabilities.streaming` (via notifications) |
| **Ollama** | `GET /v1/models` + `POST /v1/chat/completions` | `model_capabilities.tools`, `streaming: true` |
| **LM Studio** | `GET /v1/models` + developer API | `loaded_models`, `gpu_memory_usage` |

---

## 5. Análise Individual das Cinco Integrações

### 5.1 Hermes Agent (Maid-Chefe / Orquestradora)

| Aspecto | Detalhes |
|---------|----------|
| **Status MVP** | ✅ **Incluído** (Prioridade Alta — RF-11) |
| **Transporte** | HTTP + SSE (Runs API) |
| **Endpoint Base** | `http://localhost:8642/v1` (configurável) |
| **Autenticação** | `Authorization: Bearer <API_SERVER_KEY>` |
| **Modelo de Sessão Escolhido** | **Runs API** (`/v1/runs` + `/v1/runs/{id}/events` SSE) — ADR-005 |

**Eventos SSE Principais (Mapeamento 1:1):**
| Evento Hermes | AgentEventType | Estado Visual |
|---------------|----------------|---------------|
| `message.delta` | `message_delta` | Pensando (token streaming) |
| `message.interim` | `message_delta` | Analisando/Planeando (commentary) |
| `tool.started` | `tool_start` | Trabalhando: {tool} |
| `tool.completed` | `tool_complete` | Volta Pensando / Erro |
| `reasoning` items | `message_delta` (reasoning) | Pensamento profundo |
| `run.completed/failed/cancelled` | `turn_complete` | Idle / Erro / Comemoração |
| `subagent.started/completed` | `status_change` + source | "Hermes delegou para {agent}" |

**Recursos Críticos para Orquestração (Fase 9):**
- `POST /v1/runs/{id}/stop` — Cancelamento real server-side
- `POST /v1/runs/{id}/steer` — Guidance mid-run (Hermes redireciona subagent)
- `POST /v1/runs/{id}/approval` — Human-in-the-loop nativo
- Server-side history via `session_key` header

**Gaps Conhecidos:** Requer `API_SERVER_ENABLED=true` no Hermes config; streaming de tools via `hermes.tool.progress` (apenas start) em Chat Completions vs eventos completos em Runs API.

**Validação Necessária (Etapa 0.3):** Testar `hermes gateway` local, confirmar SSE events, validar approval flow.

---

### 5.2 OpenAI Codex (Engenheira de Código)

| Aspecto | Detalhes |
|---------|----------|
| **Status MVP** | ✅ **Incluído** (Prioridade Alta — RF-12) |
| **Transporte** | **stdio JSONL** (`codex app-server --listen stdio://`) — ADR-006 |
| **Comando** | `codex app-server --listen stdio://` (default, produção) |
| **Autenticação** | ChatGPT login (Codex CLI gerencia `~/.codex/`) |
| **Protocolo** | JSON-RPC 2.0 over newline-delimited JSON (JSONL) |

**Handshake Obrigatório:**
```typescript
// 1. initialize
{ method: 'initialize', params: { clientInfo: { name: 'ai-mansion', version: '0.1.0' } }, id: 1 }
// 2. Wait response → send 'initialized' notification
{ method: 'notifications/initialized', params: {} }
```

**Notificações Principais (Server → Client):**
| Notification Codex | AgentEventType | Estado Visual |
|--------------------|----------------|---------------|
| `item/agentMessage/delta` | `message_delta` | Pensando |
| `item/shellCommand/delta` | `tool_start` | Trabalhando: terminal |
| `item/shellCommand/completed` | `tool_complete` | Volta Pensando |
| `item/approvalRequest` | `approval_request` | Aguardando Aprovação |
| `turn/completed` | `turn_complete` | Idle / Erro |

**Limitações Conhecidas:**
- ⚠️ **Experimental/Unsupported:** WebSocket transport (`--listen ws://`)
- ❌ **Windows:** Unix socket não suportado nativamente
- **Pré-requisito:** ChatGPT Plus/Pro/Enterprise (cota do usuário)
- **Process Management:** Um processo `codex app-server` por instância; monitorar `stderr` (logs Rust), auto-restart em crash

**Validação Necessária (Etapa 0.3):** Testar `codex app-server` via `child_process.spawn`, validar JSON-RPC handshake, approval flow, tool events.

---

### 5.3 Google Antigravity

| Aspecto | Detalhes |
|---------|----------|
| **Status MVP** | ❌ **Excluído — Pós-MVP** (ADR-008) |
| **Transporte** | CLI `agy` headless (`agy -p "prompt" --output-format json`) |
| **Autenticação** | OAuth Google (usuário faz login interativo uma vez) |
| **Custo** | Cota Google AI (Pro/Ultra) |

**Limitações Críticas (RFC Oficial Google, jun/2026):**
> *"The CLI currently cannot be safely or reliably embedded into headless orchestration systems."*

| Estado AI MANSION | Suportado por `agy`? | Como inferir |
|-------------------|---------------------|--------------|
| `offline` | ✅ | Processo não roda / auth falhou |
| `initializing` | ⚠️ | Tempo spawn → primeiro output |
| `thinking` | ❌ | **Não disponível** — inferir heurístico |
| `working` / `researching` | ❌ | **Não disponível** — inferir heurístico |
| `waiting_approval` | ⚠️ | Bloqueia stdout; detectável via timeout |
| `error` | ✅ | Non-zero exit code / JSON error |
| `idle` | ✅ | Processo não rodando |

**Cobertura de Estados:** Apenas **3-4 de 11** (27-36%) mapeáveis com confiança. **Viola Agent Rules §6.2** ("Não inventar progresso... Diferenciar estados confirmados, inferidos e desconhecidos").

**Decisão (ADR-008):** **Pós-MVP**. Gatilhos de reavaliação:
- Google lançar `agy --events-stream` ou similar
- SDK Python/TypeScript com callbacks `onToolStart`, `onToolComplete`, `onReasoning`
- RFC #172877 resolvido
- OpenClaw demonstrar integração headless robusta

**Workaround MVP:** RF-18 permite usuário abrir Antigravity IDE nativo via menu "Abrir App Original".

---

### 5.4 Ollama (LLM Local Primário)

| Aspecto | Detalhes |
|---------|----------|
| **Status MVP** | ✅ **Incluído — Primário** (Prioridade Alta — RF-14) |
| **Transporte** | HTTP OpenAI-compatível (`http://localhost:11434/v1`) |
| **Licença** | MIT (Open Source) |
| **Modo** | `ollama serve` (daemon/serviço Windows via NSSM) |

**Endpoints Confirmados (v0.40.13):**
| Endpoint | Streaming | Tools | Vision | Reasoning |
|----------|-----------|-------|--------|-----------|
| `/v1/chat/completions` | ✅ | ✅ | ✅ (base64) | ✅ `reasoning_effort` |
| `/v1/responses` | ✅ | ✅ | — | ✅ (stateless) |
| `/v1/models` | — | — | — | — |

**Gaps vs OpenAI:** ❌ `tool_choice`, `logit_bias`, `logprobs`, `previous_response_id` (stateful), `n`, `best_of`.

**Vantagem:** CLI/Headless nativo (`ollama pull/run/list/cp/rm/create`), Modelfile para contexto customizado (`num_ctx 32768`), zero custo licença.

**Limitação Crítica:** **Um modelo por vez na VRAM** (sequencial). Troca = `ollama stop` + `ollama run` (latência 2-5s).

**Validação Necessária (Etapa 0.3):** Testar `ollama serve`, `ollama pull qwen2.5-coder:7b`, confirmar OpenAI SDK compat, benchmark tok/s em RTX 4070 Super 12GB.

---

### 5.5 LM Studio (Fallback / Alternativa)

| Aspecto | Detalhes |
|---------|----------|
| **Status MVP** | ⚠️ **Fallback Opcional** |
| **Licença** | **Proprietária** (free for personal use; commercial license needed) |
| **Vantagem Única** | **Multi-model loading simultâneo** (se VRAM permitir) |
| **Monitoramento** | GUI nativa + API mostra VRAM/RAM/GPU por modelo |
| **Cliente** | `lmstudio-js` (TS types, reactive state) |

**Papel no MVP:** Fallback para usuário que precisa **multi-model simultâneo** (ex: waifu A = qwen2.5-coder:7b, waifu B = llama3.2:3b rodando juntas). Ollama atende 100% do caso single-model.

---

### 5.6 Matriz Comparativa Resumida

| Critério | Hermes | Codex | Antigravity | Ollama | LM Studio |
|----------|--------|-------|-------------|--------|-----------|
| **MVP** | ✅ | ✅ | ❌ Pós-MVP | ✅ Primário | ⚠️ Fallback |
| **Estados Granulares** | ✅ 100% | ✅ 100% | ❌ ~30% | ✅ Básico | ✅ Básico |
| **Transporte** | HTTP+SSE | stdio JSON-RPC | CLI headless | HTTP OpenAI | HTTP OpenAI |
| **Autenticação** | Bearer token | ChatGPT login | OAuth Google | Nenhuma (local) | Nenhuma (local) |
| **Custo** | Modelos do usuário | ChatGPT Plus/Pro | Cota Google AI | $0 (local) | $0 (local) |
| **Licença** | MIT/Apache | Apache-2.0 | Proprietária Google | MIT | Proprietária |
| **Orquestração** | Nativa (Runs API) | Via tools | Não suportada | Não | Não |
| **Aprovação Humana** | Nativa (Runs API) | Nativa (notifications) | Quebrada (stdout bloqueado) | Não nativa | Não nativa |

---

## 6. Arquitetura de Comunicação Backend ↔ Frontend

### 6.1 IPC Bridge (Electron)

```typescript
// preload.ts (contextBridge)
contextBridge.exposeInMainWorld('aiMansion', {
  agents: {
    sendMessage: (sessionId: string, message: string) => 
      ipcRenderer.invoke('agent:sendMessage', sessionId, message),
    onEvent: (handler) => ipcRenderer.on('agent:event', handler),
  },
  // ...
});

// main.ts (ipcMain)
ipcMain.handle('agent:sendMessage', async (_, sessionId, message) => {
  const adapter = registry.getAdapter(sessionConfig.agentId);
  const events = adapter.sendMessage(sessionId, message);
  // Stream via IPC channel
});
```

### 6.2 Stream de Eventos (AsyncIterable → IPC)

```typescript
// Main process: stream events para renderer
for await (const event of adapter.sendMessage(sessionId, message)) {
  mainWindow.webContents.send('agent:event', event);
  if (event.type === 'approval_request') {
    // Pausa stream, abre ApprovalPanel, aguarda decisão
    const decision = await approvalManager.request({...});
    await adapter.resolveApproval(event.payload.approvalId, decision);
  }
}
```

### 6.3 Correlação Distribuída (Trace Context)

```typescript
// shared/observability/trace-context.ts
class TraceContext {
  static generateTraceId(): string { return crypto.randomUUID(); }
  static injectHeaders(headers) { return { 'x-trace-id': currentTraceId, ...headers }; }
  static extractHeaders(headers) { currentTraceId = headers['x-trace-id'] || generateTraceId(); }
}
```

**Propagação:** Frontend → IPC → Main → Adapter → Agent CLI/HTTP. `traceId` propaga por todo fluxo.

### 6.4 Resiliência e Reconexão

| Cenário | Mitigação |
|---------|-----------|
| Adapter crash | UtilityProcess `exit` event → `AdapterRegistry` reinicializa → notifica Renderer |
| SSE disconnect | `EventSource` nativo reconecta; Run persiste server-side (Hermes) |
| Agent offline | Health check (30s) detecta → emite `agent_health_degraded` → UI mostra "Desconectado" |
| Backpressure | Codex `-32001` error → exponential backoff + jitter no client |

---

## 7. Proposta de Organização de Módulos e Diretórios

```
AI MANSION/
├── docs/
│   ├── arquitetura/
│   │   ├── ADR/                    # 001-009 + TEMPLATE
│   │   ├── ARCHITECTURE.md         # Síntese arquitetural (a criar)
│   │   ├── adapter-architecture.md # ADR-009 expandido
│   │   ├── ipc-protocol.md         # Contratos IPC + eventos
│   │   ├── data-model.md           # Schema SQLite + migrações
│   │   └── state-machine.md        # FSM estados operacionais
│   ├── arte/
│   │   ├── character-design-guide.md
│   │   └── direcao-artistica-vn-analise.md
│   ├── integracoes/
│   │   ├── AGENT_INTEGRATION.md    # Visão geral + matriz
│   │   ├── hermes/integration-plan.md
│   │   ├── codex/integration-plan.md
│   │   ├── antigravity/integration-plan.md
│   │   └── local-llm/integration-plan.md
│   ├── mecanicas/
│   │   ├── MECHANICS.md            # Estados, eventos, FSM
│   │   └── navigation.md           # Pathfinding A* isométrico
│   ├── seguranca/
│   │   ├── SECURITY_DESIGN.md
│   │   ├── permissions-model.md
│   │   ├── observability.md
│   │   └── testing-strategy.md
│   ├── Planejamento/
│   │   ├── Phase 00-*.md
│   │   ├── Phase 01-Planning.md
│   │   └── Goal 1.md
│   ├── requisitos/
│   │   └── REQUIREMENTS.md
│   ├── IA-Report/
│   │   └── deep-research-report.md
│   └── README.md                   # Índice da documentação
│
├── src/
│   ├── main/                       # Electron Main Process
│   │   ├── adapters/               # AgentAdapter implementations
│   │   │   ├── index.ts            # AdapterRegistry + auto-load
│   │   │   ├── hermes-adapter.ts
│   │   │   ├── codex-adapter.ts
│   │   │   ├── ollama-adapter.ts
│   │   │   ├── lmstudio-adapter.ts
│   │   │   └── mock-adapter.ts
│   │   ├── adapter-host.ts         # UtilityProcess wrapper
│   │   ├── adapter-worker.ts       # Processo isolado entry point
│   │   ├── security/
│   │   │   ├── permission-manager.ts
│   │   │   ├── path-validator.ts
│   │   │   ├── secrets-manager.ts  # DPAPI
│   │   │   └── approval-manager.ts
│   │   ├── persistence/
│   │   │   ├── database.ts         # better-sqlite3 + migrations
│   │   │   ├── repositories/       # Characters, Sessions, Tasks
│   │   │   └── migrations/
│   │   ├── ipc/
│   │   │   ├── handlers.ts         # ipcMain handlers
│   │   │   └── channels.ts         # Nomes de canais tipados
│   │   ├── index.ts                # Entry point
│   │   └── preload.ts              # contextBridge
│   │
│   ├── renderer/                   # Phaser + React/VN
│   │   ├── scenes/
│   │   │   └── MansionScene.ts     # Camada A
│   │   ├── components/
│   │   │   ├── VNOverlay.tsx       # Camada B
│   │   │   ├── SpriteDisplay.tsx
│   │   │   ├── DialogueBox.tsx
│   │   │   ├── HistoryPanel.tsx
│   │   │   ├── InputArea.tsx
│   │   │   ├── ApprovalPanel.tsx
│   │   │   ├── HUD.tsx
│   │   │   └── NotificationToast.tsx
│   │   ├── stores/                 # Zustand/Context
│   │   ├── hooks/
│   │   ├── styles/
│   │   ├── main.tsx
│   │   └── index.html
│   │
│   └── shared/                     # Código compartilhado (Main + Renderer + Adapters)
│       ├── types/
│       │   ├── agent-adapter.ts    # Interface AgentAdapter + events + capabilities
│       │   ├── ipc.ts              # Tipos IPC channels
│       │   ├── vn.ts               # VNState, Message, Choice
│       │   └── security.ts         # PermissionSet, AdapterConfig
│       ├── constants/
│       │   └── index.ts            # APP_NAME, IPC_CHANNELS, etc.
│       ├── schemas/
│       │   └── index.ts            # Zod schemas (validacao runtime)
│       └── utils/
│           ├── trace-context.ts    # Correlation IDs
│           └── path-validator.ts
│
├── assets/
│   ├── sprites/world/              # Camada A (64x128 chibi)
│   ├── sprites/vn/                 # Camada B (512x512 expressões)
│   ├── tilesets/                   # Tiled exports
│   ├── backgrounds/
│   ├── ui/
│   └── particles/
│
├── tests/
│   ├── unit/                       # Vitest (permission-manager, path-validator, etc.)
│   ├── integration/                # Adapter mocks + MSW
│   └── e2e/                        # Playwright (fluxos críticos)
│
├── .github/workflows/ci.yml
├── package.json
├── tsconfig.json
├── tsconfig.main.json
├── tsconfig.renderer.json
├── tsconfig.shared.json
├── vite.config.ts
├── vitest.config.ts
└── README.md
```

---

## 8. Dependências Técnicas Entre Componentes

```mermaid
graph TD
    A[Electron Main] --> B[AdapterRegistry]
    B --> C[HermesAdapter]
    B --> D[CodexAdapter]
    B --> E[OllamaAdapter]
    B --> F[LMStudioAdapter]
    
    C --> G[HTTP + SSE<br/>Runs API]
    D --> H[stdio JSON-RPC<br/>codex app-server]
    E --> I[HTTP OpenAI-compat<br/>ollama serve]
    F --> I
    
    A --> J[SecurityManager]
    J --> K[PermissionManager]
    J --> L[SecretsManager<br/>DPAPI]
    J --> M[ApprovalManager]
    
    A --> N[Persistence<br/>better-sqlite3]
    N --> O[Migrations]
    
    A --> P[IPC Bridge]
    P --> Q[Renderer<br/>Phaser + React]
    Q --> R[VNOverlay<br/>HTML/CSS]
    Q --> S[MansionScene<br/>Phaser 3]
    
    T[shared/types] --> C
    T --> D
    T --> E
    T --> F
    T --> Q
    T --> J
    
    U[Utilities] --> T
    U --> V[trace-context]
    V --> all[Todos componentes]
```

### Dependências Críticas (Ordem de Implementação)

| Ordem | Componente | Dependências | Fase |
|-------|------------|--------------|------|
| 1 | `shared/types/agent-adapter.ts` | — | 1 (Fundação) |
| 2 | `AdapterRegistry` + `import.meta.glob` | shared/types | 1 |
| 3 | `AdapterHost` / `adapter-worker` (UtilityProcess) | Electron, shared/types | 1 |
| 4 | `SecurityManager` (PermissionManager, PathValidator, SecretsManager) | shared/types, Electron `safeStorage` | 1 |
| 5 | `HermesAdapter` (HTTP + SSE Runs API) | AdapterRegistry, SecurityManager | 1 |
| 6 | `CodexAdapter` (stdio JSON-RPC) | AdapterRegistry, SecurityManager | 1 |
| 7 | `OllamaAdapter` / `LMStudioAdapter` (OpenAI SDK) | AdapterRegistry | 1 |
| 8 | `MockAdapter` (testes) | shared/types | 1 |
| 9 | `Persistence` (better-sqlite3 + migrations) | — | 1 |
| 10 | `IPC Bridge` + `trace-context` | shared/types, AdapterRegistry | 1 |
| 11 | `Renderer` (Phaser Scene + VN Overlay) | IPC Bridge, shared/types | 2 (Mundo) |
| 12 | `VNOverlay` components (SpriteDisplay, DialogueBox, HistoryPanel, InputArea) | Renderer, shared/types | 2 |
| 13 | `ApprovalPanel` + `HUD` + `NotificationToast` | Renderer, SecurityManager | 2 |
| 14 | `Pathfinding` (A* isométrico) | Phaser, tilesets | 3 (Movimento) |
| 15 | Orquestração Hermes (Fase 9) | HermesAdapter, AdapterRegistry | 4+ |

---

## 9. Riscos e Limitações

| ID | Risco | Probabilidade | Impacto | Mitigação |
|----|-------|---------------|---------|-----------|
| R1 | **Mudança breaking na API Hermes/Codex** | Média | Alto | Version pin no lockfile; test suite contra endpoints críticos; monitorar releases |
| R2 | **UtilityProcess IPC overhead** | Baixa | Médio | Benchmarks iniciais; fallback para `ipcMain` direto se necessário |
| R3 | **Troca de modelo Ollama lenta (2-5s)** | Alta | Médio | Pre-carregar modelos frequentes; cache último usado; LM Studio fallback |
| R4 | **Codex app-server crash silencioso** | Média | Alto | Monitor `child_process.on('exit')` + auto-restart + re-handshake |
| R5 | **Antigravity RFC não resolvido** | Alta | Baixo (excluído do MVP) | Excluído do MVP; gatilhos de reavaliação documentados (ADR-008) |
| R6 | **VRAM OOM (modelo > 12GB)** | Média | Alto | Validar VRAM no startup; sugerir quantização menor (Q3_K_M vs Q4_K_M) |
| R7 | **SSE reconnection em run longo** | Baixa | Médio | `EventSource` nativo reconecta; Run persiste server-side |
| R8 | **Segurança: Path traversal via symlinks** | Baixa | Crítico | `fs.realpathSync.native` + validação `allowedRoots` (SECURITY_DESIGN §2.4) |
| R9 | **UtilityProcess debugging complexity** | Média | Médio | VS Code multi-root debugging; logs estruturados JSONL |
| R10 | **Codex WebSocket experimental** | — | — | **Não usar** — stdio é única opção suportada (ADR-006) |

---

## 10. Ordem Recomendada de Implementação (Fase 1)

| Sprint | Entregáveis | Critério de Aceite |
|--------|-------------|---------------------|
| **1** | `shared/types/agent-adapter.ts`, `AdapterRegistry`, `AdapterHost` (UtilityProcess), `SecurityManager` (PermissionManager, PathValidator, SecretsManager DPAPI), `MockAdapter` | Typecheck passa; adapters carregam dinamicamente; UtilityProcess isola processos; DPAPI encrypt/decrypt funciona |
| **2** | `HermesAdapter` (Runs API + SSE), `CodexAdapter` (stdio JSON-RPC), `OllamaAdapter` (OpenAI SDK), Health checks dinâmicos com capabilities | `sendMessage()` retorna `AsyncIterable<TypedAgentEvent>`; eventos mapeiam 1:1 para AgentEventType; health check retorna capabilities reais |
| **3** | `Persistence` (better-sqlite3 + migrations), `AdapterRegistry.initialize(configs)`, `IPC Bridge` + `trace-context`, `ApprovalManager` (toast + panel) | CRUD personagens/sessões; IPC stream eventos para Renderer; approval flow funcional (timeout 60s, default deny) |
| **4** | `Renderer` (Phaser Scene base), `VNOverlay` components (SpriteDisplay, DialogueBox, HistoryPanel, InputArea), `ApprovalPanel`, `HUD`, `NotificationToast` | Mundo 2D carrega tilemap isométrico; click em personagem abre VN; digitação animada; histórico virtualizado; approval panel funcional |
| **5** | Pathfinding A* isométrico, Movimentação autônoma, Estados visuais mapeados (23 estados), Integração IPC→Renderer eventos | Personagens navegam evitando colisões; sprite reflete `AgentEventType` em <500ms; offline/online detectado |

---

## 11. Decisões que Precisam da Aprovação do Master

| # | Decisão | Documento | Status Atual | Requer Aprovação Para |
|---|---------|-----------|--------------|------------------------|
| 1 | **Direção Artística** (paleta, proporções, pipeline assets, convenções naming) | ADR-004 | **Proposed** | Iniciar criação de assets (sprites, tilesets, backgrounds VN) |
| 2 | **Hermes Runs API** como modelo de sessão oficial (vs Chat Completions) | ADR-005 | **Proposed** | Implementar `HermesAdapter` com Runs API |
| 3 | **Codex stdio JSONL** como transporte oficial (vs WebSocket experimental) | ADR-006 | **Proposed** | Implementar `CodexAdapter` com `child_process.spawn` |
| 4 | **Ollama primário + LM Studio fallback** para LLMs locais | ADR-007 | **Proposed** | Implementar `OllamaAdapter`; definir se `LMStudioAdapter` entra no MVP |
| 5 | **Antigravity Pós-MVP** (excluído do MVP) | ADR-008 | **Proposed** | Confirmar exclusão; definir gatilhos de reavaliação |

> **Nota:** ADRs 001, 002, 003, 009 já estão **accepted**. ADR-004 (Art Direction) também impacta a Frente C (Direção Artística) e deve ser aprovada antes da criação de assets.

---

## 12. Resumo das Descobertas

1. **Arquitetura de Adapters (ADR-009) é sólida** — Interface TypeScript rigorosa, isolamento via Electron UtilityProcess, descoberta dinâmica, capabilities discovery via health check. Pronto para implementação.

2. **Hermes Runs API é a escolha correta** — Única que fornece eventos granulares (`tool.started/completed`, `reasoning`, `subagent events`, `approvals`, `stop/steer`) necessários para estados visuais 1:1 e orquestração Fase 9.

3. **Codex stdio JSONL é a única opção viável no Windows** — WebSocket experimental, Unix socket não suportado. Implementação nativa via `child_process.spawn`.

4. **Antigravity deve ficar para Pós-MVP** — RFC oficial admite inadequação para orquestração headless; apenas 30% dos estados mapeáveis. RF-18 (acesso app nativo) cobre necessidade imediata.

5. **Ollama primário + LM Studio fallback** — Ollama atende 100% do MVP (open source, CLI-first, MIT). LM Studio apenas para multi-model simultâneo futuro.

6. **Segurança baseline definida** — Permission Manager (allowlist/deny), UtilityProcess sandbox, DPAPI secrets, Approval UI (toast+panel), Structured Logging (JSONL + traceId), Path Validation (symlink/protected paths). Testes de segurança obrigatórios definidos.

7. **Organização modular pronta** — Estrutura de diretórios, dependências técnicas ordenadas, contratos compartilhados (`shared/types`), isolamento por UtilityProcess.

---

## 13. Pendências Remanescentes

| Item | Responsável | Bloqueador |
|------|-------------|------------|
| Aprovação de 5 ADRs (004, 005, 006, 007, 008) | Master | Início implementação Fase 1 |
| Criação de `docs/integracoes/AGENT_INTEGRATION.md` e planos por agente | Frente D | Aprovação ADRs 005-008 |
| Plano de validação de integrações (Etapa 0.3) | Frente D | Aprovação Master do plano |
| Definição final de paleta/proporções/assets (ADR-004) | Master + Artista | Início Frente C |
| Setup CI/CD (GitHub Actions Windows, coverage gates) | DevOps | Início Sprint 1 |
| Benchmarks de performance (UtilityProcess overhead, Phaser 10+ chars) | QA | Sprint 1-2 |

---

## 14. Critério de Prontidão para Fase 1

A Fase 1 poderá iniciar **após**:

- [ ] **5 ADRs aprovadas** pelo Master (004, 005, 006, 007, 008)
- [ ] **Plano de validação de integrações** aprovado e documentado
- [ ] **Estrutura de diretórios** `src/` criada com `shared/types/agent-adapter.ts` como base
- [ ] **CI/CD configurado** (lint, typecheck, test, coverage gates)
- [ ] **MockAdapter** funcional para testes sem dependências externas

---

## 15. Referências Principais

**Documentos do Projeto:**
- `Phase 01-Planning.md` — Escopo, roadmap, RFs/RNFs, fluxos
- `Phase 00-Detailed-Plan.md` — Fases 0.1 a 0.5 detalhadas
- `AI-MANSION-AGENT-RULES.md` — Regras operacionais e segurança
- `SECURITY_DESIGN.md` — Baseline MVP de segurança
- `REQUIREMENTS.md` — 32 requisitos formais (RF-01 a RF-20, RNF-01 a RNF-12)
- `deep-research-report.md` — Análise técnica My Virtual Office + integrações

**ADRs (Todas em `docs/arquitetura/ADR/`):**
- 001: Electron vs Tauri (Accepted)
- 002: Phaser vs PixiJS (Accepted)
- 003: VN Custom Overlay (Accepted)
- 004: Art Direction (Proposed)
- 005: Hermes Runs API (Proposed)
- 006: Codex stdio Transport (Proposed)
- 007: Ollama vs LM Studio (Proposed)
- 008: Antigravity Post-MVP (Proposed)
- 009: Adapter Architecture (Accepted)

**Fontes Oficiais dos Agentes (consultadas nov/2026):**
- Hermes: https://hermes-agent.nousresearch.com/docs (API Server, Runs API, SSE events)
- Codex: https://learn.chatgpt.com/docs/app-server (App Server, JSON-RPC, stdio)
- Antigravity: https://antigravity.google/docs/cli/headless + RFC #172877
- Ollama: https://docs.ollama.com/api/openai-compatibility (v0.40.13)
- LM Studio: https://lmstudio.ai/docs/developer/core/server
- Electron: https://www.electronjs.org/docs/latest (UtilityProcess, safeStorage, Security)

---

**Fim do Relatório**  
**Próximo passo:** Aguardar aprovação explícita do Master sobre as 5 ADRs pendentes para iniciar a implementação da Fase 1.