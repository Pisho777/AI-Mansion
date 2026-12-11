# INTEGRAÇÃO DE AGENTES E MODELOS — FRENTE D

**Versão:** 1.0
**Data:** 2026-11-24
**Status:** Análise técnica concluída — validação de fontes oficiais
**Base:** Planning Doc §10, §11 + Research Report + Fontes oficiais (consultadas 2026-11-24)

---

## Sumário Executivo

Análise das 4 integrações principais para AI MANSION, baseada **exclusivamente em documentação oficial atual** (não no Research Report que pode estar desatualizado). Cada integração é classificada por tipo, maturidade, custos e riscos.

| Agente | Tipo Integração | Oficialidade | Maturidade | Custo | Prioridade MVP |
|--------|-----------------|--------------|------------|-------|----------------|
| **Hermes Agent** | HTTP API (OpenAI-compat) + SSE | ✅ Oficial (Nous Research) | ✅ Produção (v0.13+) | Assinatura Nous Portal (modelos) | **Alta** (Maid-chefe) |
| **OpenAI Codex** | JSON-RPC (App Server) / CLI | ✅ Oficial (OpenAI) | ✅ Produção | ChatGPT Plus/Pro obrigatório | **Alta** |
| **Google Antigravity** | CLI `agy` headless | ✅ Oficial (Google) | ⚠️ Alpha/Experimental | Cota Google AI (Pro/Ultra) | **Média** |
| **LLMs Locais (Ollama/LM Studio)** | HTTP API (OpenAI-compat) | ✅ Oficial (cada projeto) | ✅ Produção | Zero (hardware local) | **Alta** (economia) |

---

## 1. Hermes Agent (Nous Research)

### 1.1 Fonte Oficial
- **Docs:** https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server
- **Repo:** https://github.com/NousResearch/hermes-agent
- **API Server PR:** #1756 (merged 2026-03-17)

### 1.2 Arquitetura de Integração

```
AI MANSION Backend (Node/TS)
        │
        ▼
┌─────────────────────────────────────┐
│  Hermes Gateway Process             │
│  (hermes gateway)                   │
│  Porta: 8642 (configurável)         │
│  API Server: /v1/* endpoints        │
└─────────────────────────────────────┘
        │
        ▼
   Nous Portal / Modelos Locais
```

### 1.3 Endpoints Principais (Confirmados Oficiais)

| Endpoint | Método | Descrição | Streaming |
|----------|--------|-----------|-----------|
| `/v1/chat/completions` | POST | OpenAI Chat Completions | ✅ SSE |
| `/v1/responses` | POST | OpenAI Responses API (stateful) | ✅ SSE |
| `/v1/runs` | POST | Submeter run assíncrono (retorna run_id) | — |
| `/v1/runs/{id}` | GET | Status do run | — |
| `/v1/runs/{id}/events` | GET | SSE stream de eventos (tool, token, lifecycle) | ✅ SSE |
| `/v1/runs/{id}/stop` | POST | Interromper run | — |
| `/v1/runs/{id}/approval` | POST | Resolver aprovação pendente | — |
| `/v1/capabilities` | GET | Feature flags machine-readable | — |
| `/v1/models` | GET | Lista `hermes-agent` | — |
| `/health` | GET | Health check | — |

### 1.4 Eventos SSE Críticos para Estados Visuais

| Evento | Payload | Uso no AI MANSION |
|--------|---------|-------------------|
| `hermes.tool.progress` (Chat Completions) | `{tool, preview}` | Estado "Trabalhando" / "Pesquisando" |
| `function_call` / `function_call_output` (Responses) | Structured tool UI | Estado "Ferramenta: terminal/web/etc" |
| `message.delta` | Token chunks | Animação "Pensando" (streaming) |
| `message.interim` (Runs) | Commentary/preambles | "Analisando..." / "Planeando..." |
| `tool.started` / `tool.completed` (Runs) | `{tool, preview, duration, error}` | Transição Pensando → Trabalhando → Pensando |
| `run.completed` / `run.failed` / `run.cancelled` | Terminal status | Volta para Idle / Erro / Cancelado |
| `reasoning_content` / `reasoning` items | Thinking blocks | Estado "Pensamento profundo" |

### 1.5 Configuração Necessária

```bash
# ~/.hermes/.env
API_SERVER_ENABLED=true
API_SERVER_KEY=change-me-local-dev  # Bearer token
API_SERVER_CORS_ORIGINS=http://localhost:3000  # Se frontend web
```

```bash
# Iniciar
hermes gateway
# [API Server] API server listening on http://127.0.0.1:8642
```

### 1.6 Autenticação e Modelos

- **Auth:** Bearer token (`Authorization: Bearer <API_SERVER_KEY>`)
- **Modelos:** Requer provedor configurado (Nous Portal subscription = 300+ modelos + Tool Gateway)
- **Local models:** Suporta via provider local (ollama, etc.) mas docs focam em Nous Portal

### 1.7 Capacidades (GET /v1/capabilities)

```json
{
  "features": {
    "chat_completions": true,
    "responses_api": true,
    "run_submission": true,
    "run_status": true,
    "run_events_sse": true,
    "run_stop": true,
    "reasoning_streaming": true
  }
}
```

### 1.8 Riscos e Limitações

| Risco | Severidade | Mitigação |
|-------|------------|-----------|
| Requer Nous Portal subscription para modelos cloud | Alta | Documentar como pré-requisito; suportar modelos locais via provider |
| API Server relativamente novo (mar/2026) | Média | Testar extensivamente; version pin |
| Tool Gateway (browser, web search) só via Nous Portal | Média | Fallback: modelos locais sem tools avançadas |
| SSE keepalive `: ` a cada 10s | Baixa | Cliente SSE deve ignorar linhas começando com `:` |

---

## 2. OpenAI Codex

### 2.1 Fontes Oficiais
- **App Server Docs:** https://learn.chatgpt.com/docs/app-server
- **Repo:** https://github.com/openai/codex (codex-rs/app-server)
- **Blog:** https://openai.com/index/unlocking-the-codex-harness/ (fev/2026)
- **Protocol:** JSON-RPC 2.0 lite (sem header `jsonrpc`, JSONL over stdio)

### 2.2 Arquitetura de Integração

```
AI MANSION Backend (Node/TS)
        │
        ├── stdio (JSONL) ◄───► codex app-server --listen stdio://
        │
        ├── WebSocket (experimental) ◄───► codex app-server --listen ws://127.0.0.1:4500
        │
        └── Unix Socket ◄───► codex app-server --listen unix://
```

### 2.3 Protocolo JSON-RPC (Core Primitives)

**Inicialização (obrigatória por conexão):**
```json
// Request
{"method": "initialize", "id": 1, "params": {"clientInfo": {"name": "ai-mansion", "version": "0.1.0"}}}
// Response
{"id": 1, "result": {"userAgent": "CodexAppServer/...", "codexHome": "...", "platformFamily": "windows", "platformOs": "win32"}}
// Notification
{"method": "initialized", "params": {}}
```

**Primitivas de Conversação:**
| Primitive | Descrição | Lifecycle Events |
|-----------|-----------|------------------|
| **Thread** | Conversa durável | `thread/started`, `thread/archived`, `thread/unarchived` |
| **Turn** | Uma unidade de trabalho do agente | `turn/started`, `turn/completed`, `turn/interrupt` |
| **Item** | Unidade atômica I/O (msg, tool, approval, diff) | `item/started`, `item/*/delta`, `item/completed` |

**Fluxo Típico:**
1. `thread/start` → novo thread_id
2. `turn/start` com `threadId` + `input` (user message)
3. Stream notifications: `item/started` (agentMessage), `item/agentMessage/delta` (streaming), `item/started` (shellCommand), `item/completed` (tool result), etc.
4. `turn/completed` com status final + token usage

### 2.4 Tipos de Item (UI-Ready Events)

| Item Type | Descrição | Delta Support |
|-----------|-----------|---------------|
| `userMessage` | Input do usuário | Não |
| `agentMessage` | Resposta do agente | ✅ `item/agentMessage/delta` |
| `agentReasoning` | Reasoning/thinking | ✅ `item/agentReasoning/delta` |
| `shellCommand` | Execução terminal | ✅ `item/shellCommand/delta` (stdout/stderr) |
| `fileEdit` / `fileCreate` / `fileDelete` | Diffs | ✅ `item/fileEdit/delta` |
| `approvalRequest` | Pedido aprovação humana | Não (blocking) |
| `patch` / `diff` | Mudanças de código | Sim |
| `commentary` | Mid-turn progress preambles | ✅ `item/commentary/delta` |

### 2.5 Approval Flow (Human-in-the-loop)

```json
// Server → Client: approval request
{"method": "item/started", "params": {"item": {"type": "approvalRequest", "id": "appr_123", "tool": "shellCommand", "arguments": {"command": "rm -rf ..."}}}}

// Client → Server: resolve approval
{"method": "approval/resolve", "id": 42, "params": {"approvalId": "appr_123", "decision": "approve"}}
// ou
{"method": "approval/resolve", "id": 42, "params": {"approvalId": "appr_123", "decision": "reject", "reason": "..."}}
```

### 2.6 Transportes Suportados

| Transporte | Flag | Status | Uso Recomendado |
|------------|------|--------|-----------------|
| **stdio** | `--listen stdio://` (default) | ✅ Produção | **Primário para AI MANSION** (spawn child_process) |
| **WebSocket** | `--listen ws://IP:PORT` | ⚠️ Experimental | Remoto/SSH tunnel apenas |
| **Unix Socket** | `--listen unix://` | ✅ Local control | Linux/macOS; Windows via WSL |
| **Off** | `--listen off` | ✅ | Sem listener externo |

### 2.7 Autenticação e Custos

- **Auth:** ChatGPT account (Plus/Pro/Enterprise) — **obrigatório**
- **Remote auth:** `CODEX_REMOTE_TOKEN` env var + `--remote-auth-token-env`
- **Modelos:** GPT-6.1 Sol, etc. (via `model/list`)
- **Custos:** Cobertos pela assinatura do usuário — **não usar API paga direta**

### 2.8 Geração de Schemas (Type-Safe Integration)

```bash
# Gerar schemas TypeScript/JSON específicos da versão instalada
codex app-server generate-ts --out ./schemas
codex app-server generate-json-schema --out ./schemas
```

### 2.9 Riscos e Limitações

| Risco | Severidade | Mitigação |
|-------|------------|-----------|
| **Requer ChatGPT Plus/Pro** | Alta | Documentar pré-requisito claro; fallback para LLMs locais |
| **WebSocket experimental/unsupported** | Média | Usar **stdio (JSONL)** como primário; Unix socket no Linux |
| **Backpressure / overload** | Baixa | Cliente deve retry exponential backoff (error -32001) |
| **Versão específica schemas** | Baixa | Regenerar schemas a cada update do Codex CLI |
| **Sandbox policy** | Média | Configurar via `turn/start` params (`sandboxPolicy`, `permissions`) |

---

## 3. Google Antigravity (CLI `agy`)

### 3.1 Fontes Oficiais
- **Headless Mode:** https://antigravity.google/docs/cli/headless
- **CLI Reference:** https://antigravity.google/docs/cli/reference
- **Cheat Sheet:** https://computingforgeeks.com/antigravity-cli-cheat-sheet/ (out/2026)
- **Discussão RFC:** https://discuss.ai.google.dev/t/rfc-feature-agy-cli-lacks-structured-observability-layer/172877 (jun/2026)

### 3.2 Arquitetura de Integração

```
AI MANSION Backend (Node/TS)
        │
        ▼ spawn child_process
┌─────────────────────────────────────┐
│  agy -p "<prompt>" --output-format json
│  (ou agy chat --headless)           │
└─────────────────────────────────────┘
        │
        ▼ stdout (JSON)
Parse → Eventos → Estados Visuais
```

### 3.3 Modo Headless (Oficial)

```bash
# Single prompt, saída JSON
agy -p "Escreva uma função fibonacci em Python" --output-format json

# Saída esperada (exemplo):
{
  "response": "Aqui está a função...",
  "model": "gemini-2.5-pro",
  "usage": {"promptTokens": 45, "completionTokens": 120},
  "finishReason": "stop"
}

# Chat contínuo headless
agy chat --headless --output-format json
```

### 3.4 Flags Principais (CLI Reference)

| Flag | Descrição |
|------|-----------|
| `-p, --prompt <string>` | Prompt único (modo print) |
| `--output-format <json|text|markdown>` | Formato saída (default: text) |
| `--model <string>` | Modelo específico (gemini-2.5-pro, gemini-2.5-flash, etc.) |
| `--project <path>` | Diretório do projeto (contexto) |
| `--approval-mode <auto|ask|never>` | Política aprovação (default: ask) |
| `--json` | Alias para `--output-format json` |

### 3.5 Autenticação e Custos

- **Auth:** OAuth interativo (primeira vez) → credenciais salvas localmente
- **Contas:** Free, AI Pro, AI Ultra (substituiu Gemini CLI jun/2026)
- **Custos:** Consome cota Google AI da conta do usuário
- **Headless:** Permitido para uso pessoal/scripts (ToS)

### 3.6 ⚠️ Limitação Crítica: Observabilidade

**RFC Oficial (jun/2026):** *"The CLI currently cannot be safely or reliably embedded into headless orchestration systems."*

- **Sem events streaming** — apenas saída final JSON
- **Sem tool progress events** — não sabe se está "pensando" vs "executando tool"
- **Sem approval events estruturados** — approval mode `ask` bloqueia stdout até decisão
- **Workaround:** Inferir "pensando" durante execução do processo; "trabalhando" se demorar > threshold

### 3.7 Riscos e Limitações

| Risco | Severidade | Mitigação |
|-------|------------|-----------|
| **Sem events streaming oficiais** | **Crítica** | Estados visuais limitados: "Idle" → "Processando (agy rodando)" → "Respondeu/Erro" |
| **Approval mode `ask` bloqueia stdout** | Alta | Usar `--approval-mode auto` ou `never` para automação; documentar limitação |
| **RFC admite arquitetura inadequada para orquestração** | Alta | Tratar como "best effort"; não prometer estados granulares |
| **Cota Google AI consumida** | Média | Monitorar uso; alertar na UI; fallback local |
| **Versão/flags podem mudar** | Média | Testar versão atual; pin versão no docs |

---

## 4. LLMs Locais — Ollama & LM Studio

### 4.1 Ollama

**Fonte Oficial:** https://docs.ollama.com/api/openai-compatibility (verificado nov/2026, v0.40.13)

#### 4.1.1 Endpoints OpenAI-Compatíveis (Local)

| Endpoint | Método | Features Suportadas |
|----------|--------|---------------------|
| `/v1/chat/completions` | POST | ✅ Streaming, JSON mode, Vision, Tools, Reasoning, Seed |
| `/v1/completions` | POST | ✅ Streaming, JSON mode (prompt string only) |
| `/v1/models` | GET | Lista modelos locais |
| `/v1/models/{model}` | GET | Info do modelo |
| `/v1/embeddings` | POST | Embeddings (L2-normalized) |
| `/v1/responses` | POST | ✅ Stateless only (sem `previous_response_id`) |
| `/v1/audio/speech` | POST | ✅ TTS (v0.40.8+) |
| `/v1/audio/transcriptions` | POST | ✅ STT streaming |

#### 4.1.2 Features NÃO Suportadas (Gap vs OpenAI)

| Feature | Status | Workaround |
|---------|--------|------------|
| `tool_choice` | ❌ | Não controlar tool calling |
| `logit_bias` | ❌ | — |
| `logprobs` | ❌ | — |
| `user`, `n` | ❌ | — |
| Image URLs (chat) | ❌ | Base64 apenas |
| `best_of`, `echo` (completions) | ❌ | — |
| Stateful Responses (`previous_response_id`) | ❌ | Stateless only |
| Token arrays (embeddings) | ❌ | Strings only |

#### 4.1.3 Modelos Relevantes para Hardware do Usuário (RTX 4070 Super 12GB VRAM)

| Modelo | Params | Quantização | VRAM Estimada | Tok/s (estimado) | Uso |
|--------|--------|-------------|---------------|------------------|-----|
| **Nemotron 3 Ultra** | 55B | Q4_K_M | ~30GB | — | ❌ Muito grande |
| **Nemotron 3 Ultra** | 55B | Q3_K_M | ~22GB | — | ❌ Muito grande |
| **Gemma 3 12B** | 12B | Q4_K_M | ~8GB | 40-50 | ✅ **Atual do usuário** |
| **Mistral Small 3.1 24B** | 24B | Q4_K_M | ~15GB | 8-15 (CPU offload) | ⚠️ Limite |
| **Qwen 2.5 Coder 7B/14B** | 7B/14B | Q4_K_M | 5GB/9GB | 50-80 | ✅ Código |
| **Llama 3.2 3B/8B** | 3B/8B | Q4_K_M | 2.5GB/5GB | 60-100 | ✅ Chat rápido |
| **GPT-OSS 20B** | 20B | Q4_K_M | ~12GB | 20-30 | ✅ Limite VRAM |

#### 4.1.4 Configuração Contexto (num_ctx)

```bash
# Modelfile para contexto maior
FROM qwen2.5-coder:7b
PARAMETER num_ctx 32768

# Criar e usar
ollama create meu-coder -f Modelfile
ollama run meu-coder
```

#### 4.1.5 Integração Node/TS

```typescript
import OpenAI from 'openai';

const ollama = new OpenAI({
  baseURL: 'http://localhost:11434/v1/',
  apiKey: 'ollama', // required but ignored
});

// Chat completions com streaming
const stream = await ollama.chat.completions.create({
  model: 'qwen2.5-coder:7b',
  messages: [{ role: 'user', content: 'Escreva fibonacci em Python' }],
  stream: true,
});

for await (const chunk of stream) {
  const delta = chunk.choices[0]?.delta?.content;
  if (delta) process.stdout.write(delta); // "Pensando" visual
}
```

---

### 4.2 LM Studio

**Fonte Oficial:** https://lmstudio.ai/docs/developer/core/server (2026)

#### 4.2.1 Compatibilidade

| API | Status |
|-----|--------|
| OpenAI-compatible (`/v1/*`) | ✅ Completa |
| Anthropic-compatible (`/v1/messages`) | ✅ |
| Native REST API | ✅ |
| Jev (TypeSafe AI) | ✅ |
| Client libs: `lmstudio-js`, `lmstudio-python` | ✅ |

#### 4.2.2 Features

- **Model Discovery:** `/v1/models` lista modelos carregados
- **Streaming:** ✅ SSE em `/v1/chat/completions`
- **Tools/Function Calling:** ✅ (modelos compatíveis)
- **Structured Output/JSON Schema:** ✅
- **LAN Access:** ✅ (configurável na aba Developer)
- **Auth:** API Key opcional (pode desabilitar)

#### 4.2.3 Vantagens vs Ollama

| Aspecto | LM Studio | Ollama |
|---------|-----------|--------|
| **GUI** | ✅ Desktop app nativa | ❌ CLI only |
| **Model Management** | ✅ Visual, search, download | CLI |
| **RAM/VRAM Monitoring** | ✅ Built-in | ❌ Manual |
| **Multi-model loading** | ✅ Simultâneo | ⚠️ Sequencial |
| **API Stability** | ✅ Versionada | ⚠️ "Not strictly versioned" |

---

## 5. Matriz Comparativa Consolidada

| Critério | Hermes | Codex | Antigravity | Ollama | LM Studio |
|----------|--------|-------|-------------|--------|-----------|
| **Tipo Integração** | HTTP + SSE | JSON-RPC (stdio) | CLI (subprocess) | HTTP (OpenAI) | HTTP (OpenAI) |
| **Oficialidade** | ✅ Produção | ✅ Produção | ✅ Oficial (alpha) | ✅ Produção | ✅ Produção |
| **Streaming/Events** | ✅ Rico (SSE) | ✅ Rico (JSON-RPC) | ❌ Apenas final JSON | ✅ SSE | ✅ SSE |
| **Tool Progress Events** | ✅ `hermes.tool.progress` | ✅ `item/shellCommand/delta` | ❌ | ✅ (tools) | ✅ (tools) |
| **Approval Flow** | ✅ `/v1/runs/{id}/approval` | ✅ `approval/resolve` | ⚠️ Bloqueante | ❌ Nativo | ❌ Nativo |
| **Auth** | Bearer token (API_SERVER_KEY) | ChatGPT account | OAuth (salvo local) | API key (ignorado) | Opcional |
| **Custo Direto** | Nous Portal subscription | ChatGPT Plus/Pro | Google AI quota | Zero (hardware) | Zero (hardware) |
| **Modelos Locais** | Via provider local | Não (cloud only) | Não (cloud only) | ✅ Nativo | ✅ Nativo |
| **Hardware Req** | Baixo (client) | Baixo (client) | Baixo (client) | **GPU VRAM** | **GPU VRAM** |
| **Maturidade Estados Visuais** | **Alta** (eventos granulares) | **Alta** (item lifecycle) | **Baixa** (apenas inferido) | **Média** (streaming only) | **Média** (streaming only) |
| **Prioridade MVP** | **Alta** (Maid-chefe) | **Alta** | **Média** (limitações) | **Alta** (economia) | **Alta** (economia) |

---

## 6. Contrato Comum de Adapter (Interface TypeScript)

```typescript
// docs/integracoes/adapter-contract.ts (futuro)

export type AgentStatus = 
  | 'offline' | 'initializing' | 'idle' 
  | 'thinking' | 'working' | 'researching' 
  | 'waiting_response' | 'waiting_approval' 
  | 'finalizing' | 'error' | 'disconnected';

export type AgentEventType = 
  | 'status_change' | 'message_delta' | 'tool_start' 
  | 'tool_complete' | 'tool_error' | 'approval_request' 
  | 'turn_complete' | 'error';

export interface AgentEvent {
  type: AgentEventType;
  timestamp: number;
  payload: unknown;
  source: string; // adapter name
}

export interface AgentCapabilities {
  streaming: boolean;
  tools: boolean;
  approvals: boolean;
  fileOperations: boolean;
  webSearch: boolean;
  subagents: boolean;
  reasoning: boolean;
}

export interface AgentAdapter {
  readonly id: string;           // 'hermes', 'codex', 'antigravity', 'ollama', 'lmstudio'
  readonly name: string;         // Display name
  readonly capabilities: AgentCapabilities;
  
  // Lifecycle
  initialize(config: AdapterConfig): Promise<void>;
  healthCheck(): Promise<{ healthy: boolean; details?: string }>;
  shutdown(): Promise<void>;
  
  // Chat/Task
  sendMessage(sessionId: string, message: string, options?: MessageOptions): Promise<AsyncIterable<AgentEvent>>;
  createSession(config: SessionConfig): Promise<string>; // returns sessionId
  
  // Approvals (se suportado)
  resolveApproval(approvalId: string, decision: 'approve' | 'reject', reason?: string): Promise<void>;
  
  // Events
  onEvent(handler: (event: AgentEvent) => void): () => void; // returns unsubscribe
}
```

---

## 7. Plano de Validação por Integração (Pré-Fase 1)

### 7.1 Hermes Agent
- [ ] Instalar Hermes localmente (`hermes setup --portal` se tiver conta)
- [ ] Configurar `API_SERVER_ENABLED=true` + `API_SERVER_KEY`
- [ ] `hermes gateway` → verificar `http://127.0.0.1:8642/health`
- [ ] Testar `POST /v1/chat/completions` com streaming SSE
- [ ] Testar `POST /v1/runs` + `GET /v1/runs/{id}/events` (tool events)
- [ ] Verificar `GET /v1/capabilities` retorna features esperadas
- [ ] Testar aprovação: tool que requer approval → `POST /v1/runs/{id}/approval`

### 7.2 OpenAI Codex
- [ ] Instalar Codex CLI (`npm i -g @openai/codex` ou binary)
- [ ] Autenticar com conta ChatGPT Plus/Pro
- [ ] `codex app-server --listen stdio://` → testar handshake `initialize`/`initialized`
- [ ] `thread/start` → `turn/start` → stream notifications
- [ ] Verificar `item/agentMessage/delta`, `item/shellCommand/delta`, `item/completed`
- [ ] Testar `approval/resolve` com tool que requer aprovação
- [ ] Gerar schemas TS: `codex app-server generate-ts --out ./schemas`

### 7.3 Google Antigravity
- [ ] Instalar `agy` (verificar versão atual)
- [ ] Autenticar OAuth interativo (primeira vez)
- [ ] Testar `agy -p "teste" --output-format json` → parse JSON válido
- [ ] Testar `agy chat --headless --output-format json` (se suportado)
- [ ] Medir latência cold/warm
- [ ] Documentar limitação: sem events streaming, estados inferidos

### 7.4 Ollama
- [ ] Instalar Ollama (Windows)
- [ ] `ollama pull qwen2.5-coder:7b` (ou modelo adequado VRAM)
- [ ] `ollama serve` → testar `http://localhost:11434/v1/chat/completions`
- [ ] Testar streaming SSE + tool calling (se modelo suporta)
- [ ] Testar `/v1/models` lista modelos
- [ ] Benchmark tok/s no hardware do usuário (RTX 4070 Super 12GB)

### 7.5 LM Studio
- [ ] Instalar LM Studio (Windows)
- [ ] Baixar modelo compatível (ex: qwen2.5-coder:7b)
- [ ] Aba Developer → Start Server → testar `http://localhost:1234/v1/chat/completions`
- [ ] Verificar multi-model loading, RAM/VRAM monitoring
- [ ] Comparar performance vs Ollama mesmo modelo

---

## 8. Decisões Pendentes (Requerem ADR / Aprovação)

| Decisão | Opções | Recomendação | ADR |
|---------|--------|--------------|-----|
| **Prioridade Antigravity** | Incluir no MVP vs Pós-MVP | **Pós-MVP** (limitações observabilidade) | ADR-008 |
| **Ollama vs LM Studio** | Um primário, outro fallback | **Ollama primário** (CLI, headless, API estável) | ADR-007 |
| **Codex Transport** | stdio vs Unix socket vs WS | **stdio (JSONL)** — padrão, robusto, cross-platform | ADR-006 |
| **Hermes Session Model** | Chat Completions vs Runs API | **Runs API** (eventos SSE ricos, stateful) | ADR-005 |
| **Adapter Interface** | TypeScript interface vs Abstract class | **Interface** (flexibilidade, testabilidade) | ADR-009 |

---

## 9. Referências e Datas de Consulta

| Agente | Fonte | URL | Data Consulta |
|--------|-------|-----|---------------|
| Hermes | API Server Docs | https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server | 2026-11-24 |
| Hermes | Programmatic Integration | https://hermes-agent.nousresearch.com/docs/developer-guide/programmatic-integration | 2026-11-24 |
| Codex | App Server Docs | https://learn.chatgpt.com/docs/app-server | 2026-11-24 |
| Codex | GitHub App Server README | https://github.com/openai/codex/blob/27c05a52/codex-rs/app-server/README.md | 2026-11-24 |
| Codex | Blog OpenAI | https://openai.com/index/unlocking-the-codex-harness/ | 2026-02-04 |
| Antigravity | Headless Mode | https://antigravity.google/docs/cli/headless | 2026-11-24 |
| Antigravity | CLI Reference | https://antigravity.google/docs/cli/reference | 2026-11-24 |
| Antigravity | RFC Observabilidade | https://discuss.ai.google.dev/t/rfc-feature-agy-cli-lacks-structured-observability-layer/172877 | 2026-06-28 |
| Ollama | OpenAI Compatibility | https://docs.ollama.com/api/openai-compatibility | 2026-11-24 (v0.40.13) |
| Ollama | API Introduction | https://docs.ollama.com/api/introduction | 2026-11-24 |
| LM Studio | Developer Server | https://lmstudio.ai/docs/developer/core/server | 2026-11-24 |

---

**Fim da Análise Frente D.** Próxima: Frente E (Arquitetura e 8 ADRs) + Frente F (Segurança).