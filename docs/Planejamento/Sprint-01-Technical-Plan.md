# AI MANSION — PLANO TÉCNICO DA SPRINT 1
## Fase 1 — Fundação da Arquitetura de Agentes

**Versão:** 1.0  
**Data:** 2026-11-27  
**Status:** Planejamento (aguardando aprovação)  
**Autor:** Agente de Análise Paralela  
**Destino:** `D:\Github\AI MANSION\docs\Planejamento\Sprint-01-Technical-Plan.md`  

---

## 1. Objetivo e Escopo

### 1.1 Objetivo
Preparar a fundação técnica da arquitetura de agentes da AI MANSION, implementando os componentes centrais que permitem:
- Registro, descoberta e ciclo de vida de adapters de agentes heterogêneos
- Isolamento de falhas via Electron UtilityProcess
- Modelo de permissões granular por agente
- Gerenciamento seguro de credenciais (DPAPI no Windows)
- Integração inicial com Hermes, Codex e Ollama (MockAdapter para testes)

### 1.2 Escopo da Sprint 1

| Componente | Status | Prioridade |
|------------|--------|------------|
| `shared/types/agent-adapter.ts` | ✅ Planejado | Crítica |
| `AdapterRegistry` + auto-load | ✅ Planejado | Crítica |
| `AdapterHost` / `adapter-worker` (UtilityProcess) | ✅ Planejado | Crítica |
| `SecurityManager` | ✅ Planejado | Crítica |
| `PermissionManager` | ✅ Planejado | Crítica |
| `PathValidator` | ✅ Planejado | Crítica |
| `SecretsManager` (DPAPI) | ✅ Planejado | Crítica |
| `HermesAdapter` | ✅ Planejado | Alta |
| `CodexAdapter` | ✅ Planejado | Alta |
| `OllamaAdapter` | ✅ Planejado | Alta |
| `MockAdapter` | ✅ Planejado | Média (testes) |

### 1.3 Fora do Escopo desta Sprint
- Integração com Antigravity (ADR-008: Pós-MVP)
- Interface Visual Novel (Camada B)
- Phaser Scene / Mundo 2D (Camada A)
- Persistência SQLite + migrações
- Orquestração Hermes (Fase 9)
- Pathfinding A* isométrico

---

## 2. Pré-requisitos e Decisões Pendentes

### 2.1 Decisões Arquiteturais Requerendo Aprovação Explícita

| ADR | Título | Status | Impacto na Sprint 1 |
|-----|--------|--------|---------------------|
| **ADR-004** | Direção Artística | **Proposed** | Bloqueia criação de assets; não bloqueia código da Sprint 1 |
| **ADR-005** | Hermes Runs API | **Proposed** | **Bloqueia `HermesAdapter`** — define contrato de eventos |
| **ADR-006** | Codex stdio JSONL | **Proposed** | **Bloqueia `CodexAdapter`** — define transporte e protocolo |
| **ADR-007** | Ollama Primário + LM Studio Fallback | **Proposed** | **Bloqueia `OllamaAdapter`** — define endpoint e capabilities |
| **ADR-008** | Antigravity Pós-MVP | **Proposed** | Confirma exclusão do MVP; não impacta código |

> **Regra:** Nenhum dos componentes `HermesAdapter`, `CodexAdapter`, `OllamaAdapter` deve ser implementado antes da aprovação das ADRs 005, 006, 007 respectivamente.

### 2.2 Pré-requisitos Técnicos (devem existir antes da Sprint 1)
- [ ] Node.js 22 LTS configurado e funcional
- [ ] Electron 30+ instalado
- [ ] TypeScript 5.7+ configurado (`tsconfig.json`, `tsconfig.main.json`, `tsconfig.shared.json`)
- [ ] Estrutura de diretórios `src/` criada
- [ ] `shared/types/agent-adapter.ts` como base (contrato compartilhado)
- [ ] CI/CD configurado (lint, typecheck, test, coverage gates)

---

## 3. Arquitetura Proposta

### 3.1 Visão Geral dos Componentes

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        ELECTRON MAIN PROCESS                                │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │                     ADAPTER REGISTRY                                │   │
│  │  • Auto-load via import.meta.glob('./*-adapter.ts')                │   │
│  │  • initialize(configs[]) → healthCheck() → registry.set()          │   │
│  │  • getAdapter(id), getAllAdapters(), getByCapability(cap)          │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
│                                    │                                        │
│         ┌──────────────────────────┼──────────────────────────┐          │
│         ▼                          ▼                          ▼          │
│  ┌─────────────┐            ┌─────────────┐            ┌─────────────┐  │
│  │AdapterHost  │            │AdapterHost  │            │AdapterHost  │  │
│  │(Hermes)     │            │(Codex)      │            │(Ollama)     │  │
│  │UtilityProcess│           │UtilityProcess│           │UtilityProcess│  │
│  │sandbox: true │           │sandbox: true │           │sandbox: true │  │
│  └──────┬──────┘            └──────┬──────┘            └──────┬──────┘  │
│         │                          │                          │          │
│  ┌──────▼──────┐            ┌──────▼──────┐            ┌──────▼──────┐  │
│  │HermesAdapter│            │CodexAdapter │            │OllamaAdapter│  │
│  │HTTP + SSE   │            │stdio JSON-RPC│           │OpenAI SDK   │  │
│  │Runs API     │            │codex app-srv │           │Ollama serve │  │
│  └─────────────┘            └─────────────┘            └─────────────┘  │
│                                    │                                        │
│  ┌────────────────────────────────▼────────────────────────────────┐      │
│  │                      SECURITY MANAGER                           │      │
│  │  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌────────┐ │      │
│  │  │PermissionMgr │ │ PathValidator│ │ SecretsMgr   │ │Approval│ │      │
│  │  │(allow/deny)  │ │(realpath+sym)│ │(DPAPI)       │ │Manager │ │      │
│  │  └──────────────┘ └──────────────┘ └──────────────┘ └────────┘ │      │
│  └────────────────────────────────────────────────────────────────┘      │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Princípios de Design

| Princípio | Aplicação |
|-----------|-----------|
| **Contrato único** | `AgentAdapter` interface define todo comportamento; adapters são intercambiáveis |
| **Isolamento real** | Cada adapter roda em `UtilityProcess` separado com `sandbox: true` |
| **Capacidades dinâmicas** | `healthCheck()` retorna `AgentCapabilities` baseado na versão real do agente |
| **Eventos tipados** | `AsyncIterable<TypedAgentEvent>` com discriminated unions — zero `any` |
| **Segurança em camadas** | UtilityProcess + PermissionManager + PathValidator + DPAPI + ApprovalManager |
| **Observabilidade nativa** | `traceId` propaga por todo fluxo; logs JSONL estruturados |

---

## 4. Estrutura de Diretórios Proposta

```
AI MANSION/
├── src/
│   ├── main/                           # Electron Main Process
│   │   ├── adapters/                   # AgentAdapter implementations
│   │   │   ├── index.ts                # AdapterRegistry + auto-load
│   │   │   ├── hermes-adapter.ts       # HTTP + SSE (Runs API)
│   │   │   ├── codex-adapter.ts        # stdio JSON-RPC (codex app-server)
│   │   │   ├── ollama-adapter.ts       # OpenAI SDK (Ollama)
│   │   │   ├── lmstudio-adapter.ts     # OpenAI SDK (LM Studio) — stub
│   │   │   └── mock-adapter.ts         # Testes (implementa AgentAdapter)
│   │   │
│   │   ├── adapter-host.ts             # UtilityProcess wrapper (spawn, IPC)
│   │   │   adapter-worker.ts           # Entry point processo isolado
│   │   │
│   │   ├── security/
│   │   │   ├── permission-manager.ts   # Allowlist/deny + approval integration
│   │   │   ├── path-validator.ts       # realpath + symlink + protected paths
│   │   │   ├── secrets-manager.ts      # DPAPI encrypt/decrypt + cache TTL
│   │   │   └── approval-manager.ts     # Toast + panel + timeout (default deny)
│   │   │
│   │   ├── ipc/
│   │   │   ├── handlers.ts             # ipcMain handlers (agent:sendMessage, etc.)
│   │   │   └── channels.ts             # Nomes de canais tipados
│   │   │
│   │   ├── observability/
│   │   │   ├── trace-context.ts        # traceId/spanId generation + propagation
│   │   │   └── structured-logger.ts    # JSONL logger com traceId
│   │   │
│   │   ├── index.ts                    # Entry point main
│   │   └── preload.ts                  # contextBridge (Renderer ↔ Main)
│   │
│   ├── shared/                         # Código compartilhado (Main + Renderer + Adapters)
│   │   ├── types/
│   │   │   ├── agent-adapter.ts        # Interface AgentAdapter + events + capabilities
│   │   │   ├── ipc.ts                  # Tipos IPC channels
│   │   │   ├── security.ts             # PermissionSet, AdapterConfig, AgentCapabilities
│   │   │   └── vn.ts                   # VNState (futuro)
│   │   ├── schemas/
│   │   │   └── index.ts                # Zod schemas (validação runtime)
│   │   └── utils/
│   │       ├── trace-context.ts        # Correlation IDs
│   │       └── path-validator.ts       # Utilitário compartilhado
│   │
│   └── renderer/                       # Phaser + React/VN (fora do escopo Sprint 1)
│
├── tests/
│   ├── unit/                           # Vitest
│   │   ├── permission-manager.test.ts
│   │   ├── path-validator.test.ts
│   │   ├── secrets-manager.test.ts
│   │   ├── adapter-registry.test.ts
│   │   └── mock-adapter.test.ts
│   │
│   ├── integration/                    # Adapter mocks + MSW
│   │   ├── hermes-adapter.integration.test.ts
│   │   ├── codex-adapter.integration.test.ts
│   │   └── ollama-adapter.integration.test.ts
│   │
│   └── security/                       # Testes de segurança
│       ├── path-traversal.test.ts
│       ├── symlink-escape.test.ts
│       ├── permission-deny.test.ts
│       ├── approval-flow.test.ts
│       └── secret-leak.test.ts
│
├── docs/                               # Documentação (já existente)
└── package.json / tsconfig*.json / etc.
```

---

## 5. Contratos e Interfaces

### 5.1 Interface Base — `shared/types/agent-adapter.ts`

```typescript
// Tipos de evento normalizados para UI (Discriminated Unions)
export type AgentEventType =
  | 'status_change'      // { status: AgentStatus; previous: AgentStatus }
  | 'message_delta'      // { text: string; alreadyStreamed: boolean }
  | 'message_complete'   // { text: string; usage?: TokenUsage }
  | 'tool_start'         // { tool: string; preview: string; toolCallId: string }
  | 'tool_complete'      // { tool: string; duration: number; preview: string; error?: boolean; toolCallId: string }
  | 'tool_error'         // { tool: string; error: string; toolCallId: string }
  | 'approval_request'   // { approvalId: string; tool: string; preview: string; toolCallId: string }
  | 'turn_complete'      // { status: 'completed' | 'failed' | 'cancelled'; usage?: TokenUsage }
  | 'error';             // { message: string; code?: string; recoverable: boolean }

export type AgentStatus =
  | 'offline' | 'initializing' | 'idle'
  | 'thinking' | 'working' | 'researching'
  | 'waiting_response' | 'waiting_approval'
  | 'finalizing' | 'error' | 'disconnected';

export interface TypedAgentEvent {
  type: AgentEventType;
  timestamp: number;
  source: string;           // adapter id
  payload: unknown;         // Typed via discriminant union
  correlationId?: string;   // Para tracing distribuído
}

// Capabilities declaradas (estáticas ou dinâmicas via healthCheck)
export interface AgentCapabilities {
  streaming: boolean;
  tools: boolean;
  approvals: boolean;
  fileOperations: boolean;
  webSearch: boolean;
  subagents: boolean;
  reasoning: boolean;
  sessionPersistence: boolean;
  cancelation: boolean;
}

// Configuração por adapter
export interface AdapterConfig {
  id: string;                    // 'hermes', 'codex', 'ollama', 'lmstudio'
  name: string;                  // Display name
  enabled: boolean;
  hermes?: { baseURL: string; apiKey: string };
  codex?: { codexHome?: string };
  ollama?: { baseURL: string; defaultModel: string };
  lmstudio?: { baseURL: string; defaultModel: string };
}

export interface SessionConfig {
  sessionId: string;
  characterId: string;
  model?: string;
  instructions?: string;
  tools?: string[];
  permissions?: PermissionSet;
  metadata?: Record<string, unknown>;
}

export interface MessageOptions {
  attachments?: Attachment[];
  priority?: 'normal' | 'high';
  stream?: boolean;              // Default: true
}

export interface AgentAdapter {
  readonly id: string;
  readonly name: string;
  readonly capabilities: AgentCapabilities;

  initialize(config: AdapterConfig): Promise<void>;
  healthCheck(): Promise<{ healthy: boolean; details?: string; version?: string }>;
  shutdown(): Promise<void>;

  createSession(config: SessionConfig): Promise<string>;
  sendMessage(sessionId: string, message: string, options?: MessageOptions): Promise<AsyncIterable<TypedAgentEvent>>;
  resolveApproval(approvalId: string, decision: 'approve' | 'reject', reason?: string): Promise<void>;
  cancelTurn(sessionId: string): Promise<void>;
  onEvent(handler: (event: TypedAgentEvent) => void): () => void; // retorna unsubscribe
}
```

### 5.2 Permission Manager — Contrato

```typescript
// shared/types/security.ts
export interface PermissionSet {
  allowRead?: string[];
  allowWrite?: string[];
  denyPaths?: string[];
  allowCommands?: string[];
  denyCommands?: string[];
  allowDomains?: string[];
  allowPorts?: number[];
  denyAllNetwork?: boolean;
  allowTools?: string[];
  denyTools?: string[];
}

export interface PermissionProfile {
  id: string;
  name: string;
  permissions: PermissionSet;
  approvalRequired: ApprovalType[];
}

export type ApprovalType = 
  | 'file_write'      // Escrita fora de allowlist
  | 'command_exec'    // Comando não em allowlist ou perigoso
  | 'network_request' // Domínio não em allowlist
  | 'spend_credits'   // Ação que consome cota
  | 'delete'          // Operação destrutiva
  | 'model_switch';   // Troca de modelo

// PermissionManager API
class PermissionManager {
  async check(agentId: string, action: PermissionAction): Promise<{ allowed: boolean; reason?: string; approvalType?: ApprovalType }>;
  async requestApproval(request: ApprovalRequest): Promise<'approve' | 'reject' | 'approve_always'>;
  addToAllowlist(agentId: string, resource: string): Promise<void>;
  loadProfile(agentId: string): Promise<PermissionProfile>;
}
```

### 5.3 Secrets Manager — Contrato (DPAPI Windows)

```typescript
// main/security/secrets-manager.ts
class SecretsManager {
  private cache = new Map<string, { value: string; expires: number }>();
  private readonly CACHE_TTL = 5 * 60 * 1000; // 5 min

  async store(key: string, value: string): Promise<void>;
  async retrieve(key: string): Promise<string | null>;
  async delete(key: string): Promise<void>;
  
  // Sanitização automática para logs
  sanitizeForLogging(obj: any): any;
}
```

### 5.4 Adapter Host (UtilityProcess Wrapper)

```typescript
// main/adapter-host.ts
export class AdapterHost {
  private process: UtilityProcess;
  
  constructor(adapterId: string, config: AdapterConfig) {
    this.process = utilityProcess.fork(
      path.join(__dirname, 'adapter-worker.js'),
      [],
      {
        serviceName: `ai-mansion-adapter-${adapterId}`,
        stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
        env: { ADAPTER_ID: adapterId, ADAPTER_CONFIG: JSON.stringify(config) },
        sandbox: true,  // Chromium sandbox
      }
    );
  }

  async initialize(config: AdapterConfig): Promise<void> { /* IPC invoke */ }
  async sendMessage(sessionId: string, message: string): Promise<AsyncIterable<TypedAgentEvent>> { /* IPC stream */ }
  async resolveApproval(approvalId: string, decision: 'approve' | 'reject'): Promise<void> { /* IPC */ }
  async shutdown(): Promise<void> { this.process.kill(); }
}
```

### 5.5 Adapter Worker (Processo Isolado)

```typescript
// main/adapter-worker.ts
const { parentPort } = require('worker_threads');
// ou Electron UtilityProcess IPC

// Carrega adapter dinamicamente baseado em ADAPTER_ID env
// Expõe métodos via IPC: initialize, sendMessage, resolveApproval, shutdown
// Propaga traceId/spanId em todas as mensagens
```

---

## 6. Plano de Implementação por Etapas

### Etapa 1 — Fundação Compartilhada (Dia 1-2)

| Atividade | Entregável | Critério de Aceite |
|-----------|------------|---------------------|
| 1.1 Criar `shared/types/agent-adapter.ts` | Interface completa + types | Typecheck passa; discriminated unions funcionam |
| 1.2 Criar `shared/schemas/index.ts` | Zod schemas para validação runtime | `AppConfigSchema.safeParse()` valida config |
| 1.3 Criar `shared/utils/trace-context.ts` | `generateTraceId()`, `injectHeaders()`, `extractHeaders()` | `traceId` propaga Main→Adapter→Renderer |
| 1.4 Criar `shared/utils/path-validator.ts` | `validatePath()` com realpath + symlink check | Bloqueia traversal + symlinks para paths protegidos |

### Etapa 2 — Registry + UtilityProcess Host (Dia 2-3)

| Atividade | Entregável | Critério de Aceite |
|-----------|------------|---------------------|
| 2.1 `src/main/adapters/index.ts` | `AdapterRegistry` com `import.meta.glob` | Auto-load `*-adapter.ts`; `initialize()` carrega apenas `enabled: true` |
| 2.2 `src/main/adapter-host.ts` | `AdapterHost` class (UtilityProcess wrapper) | Spawn processo isolado; `sandbox: true`; IPC bidirecional |
| 2.3 `src/main/adapter-worker.ts` | Entry point processo isolado | Carrega adapter por `ADAPTER_ID`; expõe métodos via IPC |
| 2.4 Integração Registry + Host | `AdapterRegistry.initialize()` cria `AdapterHost` por adapter | Cada adapter roda em processo separado; crash isolado |

### Etapa 3 — Security Manager (Dia 3-4)

| Atividade | Entregável | Critério de Aceite |
|-----------|------------|---------------------|
| 3.1 `PermissionManager` | Allowlist/deny + `check()` + `requestApproval()` | `check()` retorna `{ allowed, reason, approvalType }`; integra com `ApprovalManager` |
| 3.2 `PathValidator` | `validatePath(requested, allowedRoots)` | `fs.realpathSync.native` resolve symlinks; bloqueia paths protegidos Windows |
| 3.3 `SecretsManager` (DPAPI) | `store()`, `retrieve()`, `delete()` + cache TTL 5min | `safeStorage.encryptString/decryptString`; arquivos `.enc` em `userData/secrets/` |
| 3.4 `ApprovalManager` | Toast + panel lateral + timeout 60s (default deny) | `request()` retorna `'approve' | 'reject' | 'approve_always'`; integra IPC |

### Etapa 4 — Adapters Concretos (Dia 4-6)

#### 4.1 `HermesAdapter` (Requer ADR-005 Aprovada)

| Atividade | Detalhe |
|-----------|---------|
| Transporte | HTTP + SSE (`/v1/runs` + `/v1/runs/{id}/events`) |
| Autenticação | `Authorization: Bearer <API_SERVER_KEY>` |
| Modelo de Sessão | Runs API (stateful server-side) |
| Eventos Mapeados | `message.delta`→`message_delta`, `tool.started`→`tool_start`, `tool.completed`→`tool_complete`, `run.completed`→`turn_complete`, `approval_request`→`approval_request` |
| Orquestração | `POST /v1/runs/{id}/stop`, `steer`, `approval` |

#### 4.2 `CodexAdapter` (Requer ADR-006 Aprovada)

| Atividade | Detalhe |
|-----------|---------|
| Transporte | stdio JSONL (`codex app-server --listen stdio://`) |
| Protocolo | JSON-RPC 2.0 over newline-delimited JSON |
| Handshake | `initialize` → response → `initialized` notification |
| Eventos Mapeados | `item/agentMessage/delta`→`message_delta`, `item/shellCommand/delta`→`tool_start`, `item/shellCommand/completed`→`tool_complete`, `item/approvalRequest`→`approval_request` |
| Process Mgmt | `child_process.spawn`; monitor `exit`; auto-restart + re-handshake |

#### 4.3 `OllamaAdapter` (Requer ADR-007 Aprovada)

| Atividade | Detalhe |
|-----------|---------|
| Transporte | HTTP OpenAI-compatível (`http://localhost:11434/v1`) |
| Cliente | `OpenAI` SDK (`baseURL`, `apiKey: 'ollama'`) |
| Capabilities | Streaming ✅, Tools ✅, Vision ✅, Reasoning ✅ |
| Limitação | Um modelo por vez na VRAM; troca via `ollama stop/run` |

#### 4.4 `MockAdapter` (Testes)

| Atividade | Detalhe |
|-----------|---------|
| Comportamento | Simula latência, streaming, tool events, approvals, erros |
| Configuração | `MockAdapterConfig`: delay, errorRate, capabilities override |
| Uso | Testes unitários + integração sem dependências externas |

### Etapa 5 — Integração IPC + Observabilidade (Dia 6-7)

| Atividade | Entregável |
|-----------|------------|
| 5.1 `main/ipc/handlers.ts` | `ipcMain.handle('agent:sendMessage', ...)`, `ipcMain.on('agent:event', ...)` |
| 5.2 `main/observability/trace-context.ts` | `generateTraceId()`, `injectHeaders()`, `extractHeaders()` |
| 5.3 `main/observability/structured-logger.ts` | JSONL logger com `traceId`, `spanId`, `component`, `action` |
| 5.4 Propagação `traceId` | Main → IPC → Adapter → Agent CLI/HTTP |

---

## 7. Dependências

### 7.1 Internas (Ordem de Build)

```
1. shared/types/agent-adapter.ts          ← Base
2. shared/schemas/index.ts                ← Validação
3. shared/utils/trace-context.ts          ← Observabilidade
4. shared/utils/path-validator.ts         ← Segurança
5. src/main/security/permission-manager.ts
6. src/main/security/path-validator.ts
7. src/main/security/secrets-manager.ts
8. src/main/security/approval-manager.ts
9. src/main/adapter-host.ts               ← UtilityProcess wrapper
10. src/main/adapter-worker.ts            ← Worker entry point
11. src/main/adapters/index.ts            ← Registry (depende de 1, 9, 10)
12. src/main/adapters/mock-adapter.ts     ← Testes (depende de 1, 11)
13. src/main/adapters/hermes-adapter.ts   ← Requer ADR-005
14. src/main/adapters/codex-adapter.ts    ← Requer ADR-006
15. src/main/adapters/ollama-adapter.ts   ← Requer ADR-007
16. src/main/ipc/handlers.ts              ← IPC bridge (depende de 11, 13-15)
17. src/main/observability/*              ← Observabilidade
```

### 7.2 Externas (package.json — já existentes)

| Dependência | Uso |
|-------------|-----|
| `electron` 30+ | Main process, UtilityProcess, safeStorage, ipcMain |
| `better-sqlite3` 13.2.0 | Persistência (futuro) |
| `zod` | Validação runtime schemas |
| `openai` | Cliente Ollama/LM Studio |
| `uuid` | IDs de sessão, traceId |
| `zustand` | Store Renderer (futuro) |
| `phaser` 3.85+ | Renderer (futuro) |
| `vitest` | Testes |
| `@types/node` | Tipos Node.js |
| `typescript` 5.7+ | Compilação |

---

## 8. Estratégia de Testes

### 8.1 Pirâmide de Testes

```
        ┌─────────────┐
        │   E2E (5%)  │  Playwright: fluxos críticos (login, chat, approval)
        ├─────────────┤
        │ Integration │  Vitest: adapters reais + mock servers (MSW/nock)
        │  (20%)      │
        ├─────────────┤
        │   Unit      │  Vitest: permission manager, path validator, secrets,
        │  (75%)      │       stores, adapter registry, mock adapter
        └─────────────┘
```

### 8.2 Cobertura Mínima (MVP)

| Camada | Cobertura | Ferramenta |
|--------|-----------|------------|
| Core (permissions, paths, secrets, registry) | ≥ 90% | Vitest |
| Adapters (mock server) | ≥ 70% | Vitest + MSW/nock |
| IPC/UtilityProcess | ≥ 50% | Vitest + Electron test utils |
| Security Tests | 100% casos obrigatórios | Vitest |

### 8.3 Testes de Segurança Obrigatórios

| Teste | Descrição | Critério |
|-------|-----------|----------|
| Path Traversal | Tentar `../../../Windows/System32` | Bloqueado + log |
| Symlink Escape | Symlink para `C:\Windows` dentro de allowroot | Bloqueado |
| Permission Deny | Agente sem `file_write` tenta escrever | Deny + log |
| Approval Flow | Tool requer aprovação → UI mostra → deny default | Adapter recebe reject |
| Secret Leak | Logar objeto com `apiKey` | Saída sanitizada `[REDACTED]` |
| Sandbox Escape | Adapter tenta `child_process.spawn('cmd')` sem permissão | Bloqueado |

### 8.4 Testes de Integração por Adapter

| Adapter | Cenários |
|---------|----------|
| `HermesAdapter` | Send message → SSE events → approval request → resolve → turn complete |
| `CodexAdapter` | Spawn app-server → handshake → send message → tool events → approval |
| `OllamaAdapter` | Chat completion streaming → tool calls (se suportado) → model switch |
| `MockAdapter` | Todos os cenários acima sem dependências externas |

---

## 9. Critérios de Aceite da Sprint 1

| Componente | Critério |
|------------|----------|
| **Typecheck Global** | `npm run typecheck` passa sem erros |
| **Lint** | `npm run lint` passa sem warnings |
| **Testes Unitários** | `npm run test:unit` passa; coverage ≥ 90% core |
| **Testes Integração** | `npm run test:integration` passa; adapters mockados funcionam |
| **Security Tests** | 100% casos obrigatórios passam |
| **AdapterRegistry** | Auto-load `*-adapter.ts`; `initialize(configs[])` carrega apenas `enabled: true`; `healthCheck()` retorna capabilities |
| **UtilityProcess** | Cada adapter roda em processo separado; `sandbox: true`; crash de um não derruba Main |
| **HermesAdapter** (se ADR-005) | `sendMessage()` → SSE Runs API → eventos tipados mapeados 1:1 |
| **CodexAdapter** (se ADR-006) | Spawn `codex app-server` stdio → handshake → JSON-RPC → eventos mapeados |
| **OllamaAdapter** (se ADR-007) | OpenAI SDK → streaming → eventos tipados |
| **MockAdapter** | Implementa `AgentAdapter` completo; configurável para testes |
| **PermissionManager** | `check()` retorna allow/deny/approval; integra `ApprovalManager` |
| **PathValidator** | Bloqueia traversal, symlinks para paths protegidos, paths Windows protegidos |
| **SecretsManager** | DPAPI encrypt/decrypt; cache TTL; sanitização logs |
| **ApprovalManager** | Toast + panel; timeout 60s default deny; `approve_always` adiciona à allowlist |
| **Trace Context** | `traceId` propaga Main → IPC → Adapter → Agent |
| **Structured Logger** | JSONL com timestamp, level, traceId, component, action, result |

---

## 10. Riscos e Medidas de Mitigação

| ID | Risco | Prob. | Impacto | Mitigação |
|----|-------|-------|---------|-----------|
| R1 | **ADRs 005/006/007 não aprovadas a tempo** | Alta | Bloqueia 3 adapters | Planejar Sprint 1 apenas com fundação (Registry, Security, MockAdapter); adapters aguardam aprovação |
| R2 | **UtilityProcess IPC overhead** | Baixa | Médio | Benchmarks iniciais (Sprint 1); fallback `ipcMain` direto se necessário |
| R3 | **Codex app-server crash silencioso** | Média | Alto | Monitor `child_process.on('exit')` + auto-restart + re-handshake obrigatório |
| R4 | **Troca de modelo Ollama lenta (2-5s)** | Alta | Médio | Pre-carregar modelos frequentes; cache último usado; LM Studio fallback documentado |
| R5 | **SSE reconnection em run longo (Hermes)** | Baixa | Médio | `EventSource` nativo reconecta; Run persiste server-side |
| R6 | **Path traversal via symlinks** | Baixa | Crítico | `fs.realpathSync.native` + validação `allowedRoots` + testes obrigatórios |
| R7 | **DPAPI não disponível (edge case)** | Baixa | Alto | Fallback: erro explícito; não fallback para plaintext |
| R8 | **ADR-004 não aprovada → assets** | Média | Baixo (Sprint 1) | Sprint 1 não depende de assets; apenas código |
| R9 | **Debugging multi-processo complexo** | Média | Médio | VS Code multi-root debug config; logs estruturados JSONL com traceId |
| R10 | **Codex WebSocket experimental** | — | — | **Não usar** — stdio é única opção suportada (ADR-006) |

---

## 11. Itens Bloqueados por Aprovação

| Item | ADR Dependente | Status | Ação Necessária |
|------|----------------|--------|-----------------|
| `HermesAdapter` implementação completa | ADR-005 (Hermes Runs API) | ⏳ Bloqueado | Aprovar ADR-005 |
| `CodexAdapter` implementação completa | ADR-006 (Codex stdio) | ⏳ Bloqueado | Aprovar ADR-006 |
| `OllamaAdapter` implementação completa | ADR-007 (Ollama primário) | ⏳ Bloqueado | Aprovar ADR-007 |
| `LMStudioAdapter` (se MVP) | ADR-007 | ⏳ Bloqueado | Aprovar ADR-007 + confirmar fallback |
| Antigravity (qualquer código) | ADR-008 | ⏳ Bloqueado | Confirmar Pós-MVP (ADR-008) |

> **Regra:** Nenhum código dos itens acima deve ser escrito antes da aprovação explícita das ADRs correspondentes.

---

## 12. Sequência Recomendada de Execução

### Semana 1 — Fundação (Não Bloqueada por ADRs)

| Dia | Atividade | Entregável |
|-----|-----------|------------|
| 1 | `shared/types/agent-adapter.ts` + schemas + trace-context + path-validator | Contratos base |
| 2 | `AdapterRegistry` + `AdapterHost` + `adapter-worker` | Registry + UtilityProcess host |
| 3 | `PermissionManager` + `PathValidator` + `SecretsManager` + `ApprovalManager` | Security Manager completo |
| 4 | `MockAdapter` + testes unitários security/registry | Testes passando |
| 5 | Integração Registry + Host + Security + IPC básico | Fundação funcional |

### Semana 2 — Adapters (Condicionado a ADRs)

| Dia | Atividade | Condição |
|-----|-----------|----------|
| 1-2 | `HermesAdapter` + testes integração | **Requer ADR-005 aprovada** |
| 2-3 | `CodexAdapter` + testes integração | **Requer ADR-006 aprovada** |
| 3-4 | `OllamaAdapter` + testes integração | **Requer ADR-007 aprovada** |
| 4-5 | `LMStudioAdapter` (stub) + integração completa | **Requer ADR-007 + decisão fallback** |
| 5 | Integração IPC + Observabilidade + Testes E2E mockados | Sprint 1 completa |

### Entregável Final da Sprint 1

- [ ] Todos os componentes listados na Seção 1.2 implementados
- [ ] Typecheck + Lint + Testes passando (coverage ≥ thresholds)
- [ ] Documentação técnica atualizada (`docs/arquitetura/adapter-architecture.md`, `docs/arquitetura/ipc-protocol.md`)
- [ ] ADRs 005, 006, 007, 008 com decisão registrada (aprovado/rejeitado)
- [ ] Relatório de validação da Sprint 1

---

## APROVAÇÃO NECESSÁRIA

As seguintes **5 decisões arquiteturais** precisam de **aprovação explícita do responsável pelo projeto** antes que a implementação correspondente possa iniciar:

| # | ADR | Título | Decisão Requerida | Impacto se Não Aprovada |
|---|-----|--------|-------------------|-------------------------|
| 1 | **ADR-004** | Direção Artística | Aprovar paleta, proporções, resoluções, pipeline assets, convenções naming | Bloqueia criação de assets (sprites, tilesets, backgrounds VN); **não bloqueia código da Sprint 1** |
| 2 | **ADR-005** | Hermes Runs API | Confirmar Runs API (`/v1/runs` + SSE) como modelo de sessão oficial vs Chat Completions | **Bloqueia `HermesAdapter`** — define contrato de eventos, orquestração, approval flow |
| 3 | **ADR-006** | Codex stdio JSONL | Confirmar stdio JSONL (`codex app-server --listen stdio://`) como transporte oficial vs WebSocket experimental | **Bloqueia `CodexAdapter`** — define transporte, handshake, protocolo JSON-RPC |
| 4 | **ADR-007** | Ollama Primário + LM Studio Fallback | Confirmar Ollama como primário (MIT, CLI-first) e LM Studio apenas fallback opcional | **Bloqueia `OllamaAdapter` e `LMStudioAdapter`** — define endpoint, capabilities, modelo de troca |
| 5 | **ADR-008** | Antigravity Pós-MVP | Confirmar exclusão do MVP; gatilhos de reavaliação documentados | **Confirma exclusão** — evita esforço em integração inadequada; RF-18 cobre acesso nativo |

### Como Aprovar

Para cada ADR acima, o responsável deve:
1. Ler o documento completo em `docs/arquitetura/ADR/XXX-*.md`
2. Decidir: **Aprova** / **Rejeita** / **Solicita Revisão**
3. Registrar decisão na seção "Aprovação" do próprio ADR (nome, data, decisão)
3. Comunicar decisão para que a implementação correspondente possa prosseguir

> **Nota:** ADRs 001 (Electron), 002 (Phaser), 003 (VN Overlay), 009 (Adapter Architecture) já estão **accepted** e não requerem nova aprovação.

---

## Resumo do Documento

Este plano técnico detalha a **Sprint 1 da Fase 1** da AI MANSION, focada na **fundação da arquitetura de agentes**. 

### O que está pronto para iniciar (não bloqueado):
- Contratos base (`shared/types/agent-adapter.ts`, schemas, trace-context, path-validator)
- `AdapterRegistry` com auto-load dinâmico
- `AdapterHost` / `adapter-worker` (Electron UtilityProcess com sandbox)
- `SecurityManager` completo: `PermissionManager`, `PathValidator`, `SecretsManager` (DPAPI), `ApprovalManager`
- `MockAdapter` para testes sem dependências externas
- Testes unitários de segurança, registry, mock adapter

### O que aguarda aprovação (5 ADRs):
1. **ADR-005** → `HermesAdapter` (Runs API vs Chat Completions)
2. **ADR-006** → `CodexAdapter` (stdio vs WebSocket experimental)
3. **ADR-007** → `OllamaAdapter` + `LMStudioAdapter` (primário vs fallback)
4. **ADR-008** → Confirma exclusão Antigravity do MVP
5. **ADR-004** → Direção Artística (assets visuais; não bloqueia código)

### Riscos Principais Identificados:
- **Atraso nas aprovações das ADRs 005-007** → Mitigação: avançar com fundação completa; adapters aguardam
- **UtilityProcess debugging complexity** → Mitigação: VS Code multi-root debug + logs JSONL com traceId
- **Codex app-server crash** → Mitigação: monitor `exit` + auto-restart + re-handshake obrigatório
- **Troca de modelo Ollama lenta** → Mitigação: pre-carregar modelos; LM Studio fallback documentado

### Próximo Passo Imediato:
**Aguardar decisão explícita nas 5 ADRs pendentes.** Após aprovação, iniciar execução sequencial conforme Seção 12.