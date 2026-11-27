---
title: "Arquitetura de Adapters: Interface Comum e Descoberta"
adr-number: 009
status: accepted
date: 2026-11-24
decided-date: 2026-11-24
authors: ["Coordenadora Fase 0"]
tags: ["arquitetura", "adapters", "plugin-architecture", "typescript"]
related-adrs: ["001", "005", "006", "007", "008"]
approval:
  master: "Pisho"
  date: "2026-11-24"
  conditions: "Aprovado. Interface TypeScript AgentAdapter com discriminated unions para eventos. UtilityProcess (Electron) para isolamento de processos per-adapter. Discovery dinâmico via import.meta.glob('./*-adapter.ts'). MockAdapter para testes. Capabilities discovery dinâmico via healthCheck."
---

## 1. Contexto e Problema

AI MANSION integra **múltiplos agentes heterogêneos** (Hermes HTTP+SSE, Codex JSON-RPC stdio, Antigravity CLI, Ollama OpenAI-compat). Planning Doc §8.4, §10.4, §21 RF-20, RNF-02 exigem:
- **Adapters isolados** — falha em um não derruba outros
- **Interface comum** — backend trata todos uniformemente
- **Descoberta dinâmica** — adicionar agente = adicionar pasta/arquivo
- **Extensibilidade** — novos agentes sem rebuild core

---

## 2. Critérios de Decisão

| Critério | Peso | Descrição |
|----------|------|-----------|
| Type Safety (TypeScript) | 5 | Interface rigorosa, autocomplete, refactoring seguro |
| Isolamento de Falhas | 5 | Um adapter crash ≠ app crash |
| Descoberta Dinâmica | 4 | Auto-load de `adapters/*.ts` ou plugins |
| Capabilities Declaration | 5 | Cada agent declara o que suporta (streaming, tools, approvals) |
| Lifecycle Management | 5 | initialize, healthCheck, shutdown |
| Testabilidade | 4 | Mock adapter para testes unitários |
| Hot Reload (Dev) | 3 | Vite HMR para adapters em desenvolvimento |
| Zero Config (Convenção sobre Config) | 3 | Pasta `adapters/` → auto-registro |

---

## 3. Arquitetura Proposta

### 3.1 Interface Base (TypeScript)

```typescript
// shared/types/agent-adapter.ts

/** Tipos de evento normalizados para UI */
export type AgentEventType = 
  | 'status_change'      // AgentStatus mudou
  | 'message_delta'      // Token streaming
  | 'message_complete'   // Resposta final
  | 'tool_start'         // Tool iniciou
  | 'tool_complete'      // Tool completou
  | 'tool_error'         // Tool falhou
  | 'approval_request'   // Precisa aprovação humana
  | 'turn_complete'      // Turno finalizado
  | 'error';             // Erro de adapter/transport

export type AgentStatus = 
  | 'offline' | 'initializing' | 'idle' 
  | 'thinking' | 'working' | 'researching' 
  | 'waiting_response' | 'waiting_approval' 
  | 'finalizing' | 'error' | 'disconnected';

export interface AgentEvent {
  type: AgentEventType;
  timestamp: number;
  source: string;           // adapter id
  payload: unknown;         // Typed via discriminant union
  correlationId?: string;   // Para tracing distribuído
}

// Discriminated unions para type safety
export type TypedAgentEvent =
  | { type: 'status_change'; payload: { status: AgentStatus; previous: AgentStatus } }
  | { type: 'message_delta'; payload: { text: string; alreadyStreamed: boolean } }
  | { type: 'message_complete'; payload: { text: string; usage?: TokenUsage } }
  | { type: 'tool_start'; payload: { tool: string; preview: string; toolCallId: string } }
  | { type: 'tool_complete'; payload: { tool: string; duration: number; preview: string; error?: boolean; toolCallId: string } }
  | { type: 'tool_error'; payload: { tool: string; error: string; toolCallId: string } }
  | { type: 'approval_request'; payload: { approvalId: string; tool: string; preview: string; toolCallId: string } }
  | { type: 'turn_complete'; payload: { status: 'completed' | 'failed' | 'cancelled'; usage?: TokenUsage } }
  | { type: 'error'; payload: { message: string; code?: string; recoverable: boolean } };

export interface AgentCapabilities {
  streaming: boolean;           // Suporta token streaming
  tools: boolean;               // Suporta tool calling
  approvals: boolean;           // Suporta human-in-the-loop approvals
  fileOperations: boolean;      // Read/write files
  webSearch: boolean;           // Web search capability
  subagents: boolean;           // Pode delegar a subagents
  reasoning: boolean;           // Expõe reasoning/thinking
  sessionPersistence: boolean;  // Server-side history
  cancelation: boolean;         // Suporta cancelamento mid-turn
}

export interface SessionConfig {
  sessionId: string;
  characterId: string;
  model?: string;
  instructions?: string;
  tools?: string[];             // Allowlist de tools
  permissions?: PermissionSet;  // Sandbox policy
  metadata?: Record<string, unknown>;
}

export interface MessageOptions {
  attachments?: Attachment[];
  priority?: 'normal' | 'high';
  stream?: boolean;             // Default: true
}

export interface AdapterConfig {
  id: string;                   // 'hermes', 'codex', 'ollama', 'lmstudio'
  name: string;                 // Display name
  enabled: boolean;
  // Adapter-specific config
  hermes?: { baseURL: string; apiKey: string; };
  codex?: { codexHome?: string; };
  ollama?: { baseURL: string; defaultModel: string; };
  lmstudio?: { baseURL: string; defaultModel: string; };
  // ...
}

export interface AgentAdapter {
  /** Identificador único (usado em logs, events, config) */
  readonly id: string;
  
  /** Nome amigável para UI */
  readonly name: string;
  
  /** Capacidades declaradas (estático ou dinâmico via healthCheck) */
  readonly capabilities: AgentCapabilities;
  
  /** Inicializar adapter (conexões, handshakes, validação) */
  initialize(config: AdapterConfig): Promise<void>;
  
  /** Health check leve (ping, version) */
  healthCheck(): Promise<{ healthy: boolean; details?: string; version?: string }>;
  
  /** Encerramento gracioso (fechar conexões, matar processos) */
  shutdown(): Promise<void>;
  
  /** Criar/retomar sessão de conversa */
  createSession(config: SessionConfig): Promise<string>; // retorna sessionId interno
  
  /** Enviar mensagem e receber stream de eventos normalizados */
  sendMessage(sessionId: string, message: string, options?: MessageOptions): Promise<AsyncIterable<TypedAgentEvent>>;
  
  /** Resolver aprovação pendente (se capabilities.approvals) */
  resolveApproval(approvalId: string, decision: 'approve' | 'reject', reason?: string): Promise<void>;
  
  /** Cancelar turno em andamento (se capabilities.cancelation) */
  cancelTurn(sessionId: string): Promise<void>;
  
  /** Subscrever a eventos do adapter (status changes, logs, etc.) */
  onEvent(handler: (event: TypedAgentEvent) => void): () => void; // retorna unsubscribe
}
```

---

### 3.2 Registro e Descoberta (Convenção sobre Configuração)

```
src/
  main/
    adapters/
      index.ts                    # Registry + auto-load
      hermes-adapter.ts           # export default class HermesAdapter
      codex-adapter.ts            # export default class CodexAdapter
      ollama-adapter.ts           # export default class OllamaAdapter
      lmstudio-adapter.ts         # export default class LMStudioAdapter
      // Novos adapters: só adicionar arquivo aqui
```

```typescript
// adapters/index.ts
import { AgentAdapter, AdapterConfig, TypedAgentEvent } from '../shared/types/agent-adapter';

// Mapa de adapters disponíveis (carregado dinamicamente em dev, estático em prod)
const adapterModules = import.meta.glob<{ default: new () => AgentAdapter }>('./*-adapter.ts', { eager: true });

export class AdapterRegistry {
  private adapters = new Map<string, AgentAdapter>();
  private configs = new Map<string, AdapterConfig>();
  
  async initialize(configs: AdapterConfig[]): Promise<void> {
    for (const config of configs) {
      if (!config.enabled) continue;
      
      const module = adapterModules[`./${config.id}-adapter.ts`];
      if (!module) {
        console.warn(`Adapter ${config.id} não encontrado`);
        continue;
      }
      
      const AdapterClass = (await module()).default;
      const adapter = new AdapterClass();
      
      await adapter.initialize(config);
      const healthy = await adapter.healthCheck();
      if (!healthy.healthy) {
        console.error(`Adapter ${config.id} health check falhou: ${healthy.details}`);
        continue;
      }
      
      this.adapters.set(config.id, adapter);
      this.configs.set(config.id, config);
      console.log(`Adapter ${config.id} (${config.name}) inicializado v${healthy.version}`);
    }
  }
  
  getAdapter(id: string): AgentAdapter | undefined {
    return this.adapters.get(id);
  }
  
  getAllAdapters(): AgentAdapter[] {
    return Array.from(this.adapters.values());
  }
  
  getAdaptersByCapability(cap: keyof AgentCapabilities): AgentAdapter[] {
    return Array.from(this.adapters.values()).filter(a => a.capabilities[cap]);
  }
  
  async shutdownAll(): Promise<void> {
    await Promise.all(Array.from(this.adapters.values()).map(a => a.shutdown()));
  }
}

// Singleton
export const adapterRegistry = new AdapterRegistry();
```

---

### 3.3 Isolamento via UtilityProcess (Electron)

```typescript
// main/adapter-host.ts
import { UtilityProcess, utilityProcess } from 'electron';
import { AgentAdapter, TypedAgentEvent } from '../shared/types/agent-adapter';

/** Wrapper para rodar adapter em processo isolado (sandbox) */
export class AdapterHost {
  private process: UtilityProcess;
  private adapter: AgentAdapter; // Proxy local
  
  constructor(adapterId: string, config: AdapterConfig) {
    // Spawn processo isolado
    this.process = utilityProcess.fork(
      path.join(__dirname, 'adapter-worker.js'),
      [],
      {
        serviceName: `ai-mansion-adapter-${adapterId}`,
        stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
        env: { 
          ADAPTER_ID: adapterId,
          ADAPTER_CONFIG: JSON.stringify(config),
          NODE_ENV: process.env.NODE_ENV
        }
      }
    );
    
    // IPC para comunicação adapter ↔ main
    this.process.on('message', (msg) => this.handleMessage(msg));
    this.process.on('exit', (code) => this.handleExit(code));
  }
  
  // Proxy methods → IPC
  async initialize(config: AdapterConfig) {
    return this.invoke('initialize', config);
  }
  
  async sendMessage(sessionId: string, message: string): Promise<AsyncIterable<TypedAgentEvent>> {
    // Stream via IPC channels
  }
  
  // ...
}

/** adapter-worker.js (roda em processo separado) */
const { parentPort } = require('worker_threads');
// ou Electron UtilityProcess IPC
// Carrega adapter dinamicamente, executa initialize, expõe métodos via IPC
```

**Vantagens do UtilityProcess:**
- **Sandbox real** — processo separado, pode rodar com `--sandbox` flag
- **Falha isolada** — crash do adapter (ex: codex app-server bug) não derruba main
- **Permissões granulares** — cada processo pode ter `--no-sandbox` ou `--sandbox` conforme risco
- **Resource limits** — CPU/memory limits via OS

---

### 3.4 Capabilities Discovery (Health Check)

```typescript
// Exemplo: HermesAdapter.capabilities (dinâmico via /v1/capabilities)
async healthCheck(): Promise<{ healthy: boolean; details?: string; version?: string }> {
  try {
    const res = await this.http.get('/health');
    if (res.status !== 200) return { healthy: false, details: 'Health endpoint failed' };
    
    const caps = await this.http.get('/v1/capabilities');
    this.capabilities = {
      streaming: caps.features.chat_completions || caps.features.run_events_sse,
      tools: caps.features.run_events_sse, // tool events via runs
      approvals: caps.features.run_stop, // approval via runs API
      fileOperations: true,
      webSearch: true, // se provider configurado
      subagents: true, // Hermes suporta
      reasoning: caps.features.reasoning_streaming,
      sessionPersistence: true, // Runs API + Responses API
      cancelation: caps.features.run_stop,
    };
    
    return { healthy: true, version: caps.platform_version };
  } catch (e) {
    return { healthy: false, details: e.message };
  }
}
```

---

## 4. Decisões de Design

| Decisão | Escolha | Rationale |
|---------|---------|-----------|
| **Interface vs Abstract Class** | **Interface** | Flexibilidade: adapters podem ser classes, functions, ou proxies IPC |
| **Eventos Tipados** | **Discriminated Unions** | TypeScript narrows type via `event.type` switch; zero `any` |
| **AsyncIterable para Streaming** | **Sim** | `for await (const event of adapter.sendMessage(...))` — natural, cancelável |
| **Descoberta** | **Convenção `*-adapter.ts` + `import.meta.glob`** | Zero config; Vite HMR funciona; build-time tree-shaking |
| **Isolamento** | **UtilityProcess (Electron)** | Sandbox real; crash isolation; granular permissions |
| **Capabilities** | **Dinâmicas via healthCheck** | Adapters declaram o que *realmente* suportam na versão atual |

---

## 5. Consequências

### Positivas
- **Extensibilidade real:** Novo agente = 1 arquivo em `adapters/` + config entry
- **Type safety end-to-end:** `event.type` switch garante handling completo
- **Isolamento de falhas:** UtilityProcess = crash no Codex ≠ crash no Hermes ≠ crash no Main
- **Testabilidade:** `MockAdapter implements AgentAdapter` para testes unitários
- **Observabilidade:** `correlationId` propaga através de todos adapters (tracing)

### Negativas / Trade-offs
- **Complexidade inicial:** UtilityProcess + IPC + Registry = mais código bootstrap
- **Overhead IPC:** Serialização JSON entre processos (negligível para chat)
- **Debugging multi-processo:** Requer ferramentas (VS Code multi-root debugging)

---

## 6. Plano de Implementação

- [ ] Definir `shared/types/agent-adapter.ts` (interface + events + capabilities)
- [ ] Implementar `AdapterRegistry` com `import.meta.glob`
- [ ] Criar `AdapterHost` / `adapter-worker` para UtilityProcess
- [ ] Implementar adapters concretos:
  - [ ] `HermesAdapter` (HTTP + SSE Runs API)
  - [ ] `CodexAdapter` (stdio JSON-RPC)
  - [ ] `OllamaAdapter` / `LMStudioAdapter` (OpenAI SDK)
  - [ ] `MockAdapter` (testes)
- [ ] Health check dinâmico com capabilities discovery
- [ ] Integração com `SecurityManager` (permissões por adapter)

---

## 7. Referências

- [Electron UtilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)
- [TypeScript Discriminated Unions](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#discriminated-unions)
- [Vite `import.meta.glob`](https://vitejs.dev/guide/features.html#glob-import)
- [Agent Rules §6.5](#) — Arquitetura modular

---

## 8. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master |  |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |