---
title: "Codex Integration: Transport (stdio vs WebSocket vs Unix Socket)"
adr-number: 006
status: proposed
date: 2026-11-24
authors: ["Coordenadora Fase 0"]
tags: ["arquitetura", "integracao", "codex", "json-rpc", "transport"]
related-adrs: ["001", "005", "009"]
---

## 1. Contexto e Problema

Codex App Server suporta **4 transportes** (docs oficiais 2026-11-24):

| Transporte | Flag | Status | Descrição |
|------------|------|--------|-----------|
| **stdio** | `--listen stdio://` (default) | ✅ Produção | JSONL over stdin/stdout (newline-delimited JSON-RPC) |
| **WebSocket** | `--listen ws://IP:PORT` | ⚠️ Experimental | TCP WebSocket; JSON-RPC per frame; health probes `/readyz`, `/healthz` |
| **Unix Socket** | `--listen unix://` | ✅ Local control | WebSocket over Unix socket (HTTP Upgrade) |
| **Off** | `--listen off` | ✅ | Sem listener externo |

Precisamos escolher o transporte para o adapter Codex no AI MANSION (Electron/Node/TS no Windows).

---

## 2. Critérios de Decisão

| Critério | Peso | Descrição |
|----------|------|-----------|
| Confiabilidade/Estabilidade | 5 | Produção vs experimental |
| Facilidade implementação Node/TS | 5 | `child_process.spawn` + stdio pipes vs WebSocket client |
| Cross-platform (Windows/Linux/macOS) | 4 | Windows é primário |
| Suporte a JSON-RPC bidirecional | 5 | Notifications (server→client) + Requests (client→server) |
| Health checks / monitoring | 3 | `/readyz`, `/healthz` |
| Auth/Security | 4 | Token management, Origin validation |
| Debugging/Inspection | 3 | Logs, tracing |

---

## 3. Alternativas Consideradas

### Alternativa A: stdio (JSONL) — Recomendada

**Comando:** `codex app-server --listen stdio://` (default)

**Funcionamento:**
- Spawn `codex app-server` como child_process
- `stdin` → escreve JSON-RPC requests (newline-delimited)
- `stdout` → lê JSON-RPC responses + notifications (newline-delimited)
- `stderr` → logs/tracing (`RUST_LOG`, `LOG_FORMAT=json`)

**Implementação Node/TS:**
```typescript
// adapters/codex-adapter.ts
import { spawn } from 'child_process';
import { createInterface } from 'readline';

const codex = spawn('codex', ['app-server', '--listen', 'stdio://'], {
  stdio: ['pipe', 'pipe', 'pipe'],
  env: { ...process.env, CODEX_HOME: this.config.codexHome }
});

// Request → write to stdin
function sendRequest(method: string, params: object, id: number) {
  codex.stdin.write(JSON.stringify({ method, params, id }) + '\n');
}

// Response/Notification → read from stdout
const rl = createInterface({ input: codex.stdout, crlfDelay: Infinity });
for await (const line of rl) {
  const msg = JSON.parse(line);
  if (msg.id !== undefined) {
    // Response to our request
    resolvePending(msg.id, msg);
  } else {
    // Notification (server→client)
    handleNotification(msg);
  }
}

// Handshake obrigatório
sendRequest('initialize', { clientInfo: { name: 'ai-mansion', version: '0.1.0' } }, 1);
// Wait for response, then send 'initialized' notification
sendNotification('initialized', {});
```

**Vantagens:**
- **Produção, estável, default** — usado pelo próprio Codex CLI/TUI
- **Simples no Node** — `child_process.spawn` nativo, stdio pipes bidirecionais
- **Cross-platform** — funciona idêntico Windows/Linux/macOS
- **Zero config extra** — sem porta, sem auth, sem certificado
- **Debugging trivial** — `codex.stderr.pipe(process.stderr)` mostra logs Rust
- **Backpressure handling** — bounded queues no app-server (error -32001)

**Desvantagens:**
- Um processo por adapter (ou pool) — mas aceitável
- Process management manual (restart se crash)

---

### Alternativa B: WebSocket (`ws://127.0.0.1:4500`)

**Comando:** `codex app-server --listen ws://127.0.0.1:4500`

**Limitações Oficiais (docs):**
> "Websocket transport is currently experimental and unsupported. Do not rely on it for production workloads."
> "Requests with an `Origin` header are rejected with `403 Forbidden`."
> "Non-loopback WebSocket listeners currently allow unauthenticated connections by default during rollout."

**Auth necessário para produção:**
```bash
# Token file
export CODEX_REMOTE_TOKEN="$(cat ~/.codex/app-server-token)"
codex app-server --listen ws://127.0.0.1:4500 \
  --ws-auth capability-token --ws-token-file /absolute/path/to/token
```

**Desvantagens para AI MANSION:**
- ⚠️ **Experimental/unsupported** — não usar em produção
- Complexidade: token management, Origin headers, TLS para não-loopback
- Health probes extras (`/readyz`, `/healthz`) — mais código
- Windows: firewall/port issues potenciais

---

### Alternativa C: Unix Socket

**Comando:** `codex app-server --listen unix://`

**Limitação:** **Windows não suporta Unix sockets nativamente** (exceto WSL2). AI MANSION é Windows-first.

---

### Alternativa D: Off + Sidecar Process (Descartada)

`--listen off` + comunicação via arquivos/DB. Complexidade desnecessária.

---

## 4. Decisão

**Alternativa escolhida: stdio (JSONL over child_process stdio)**

**Justificativa:**
- **Único transporte estável, suportado, cross-platform** para Windows
- **Nativo no Node/TS** — `child_process.spawn` + stdio pipes = zero dependências
- **Usado pelo próprio Codex CLI/TUI** — battle-tested
- **JSONL simples** — newline-delimited JSON-RPC, fácil parsing com `readline`
- **Zero config** — sem porta, token, certificado, firewall
- **Debugging trivial** — stderr logs direto no console

---

## 5. Consequências

### Positivas
- Adapter Codex = spawn `codex app-server` → stdio pipes → JSON-RPC client simples
- Process management via `child_process` (restart, kill, monitor stderr)
- Types gerados automaticamente: `codex app-server generate-ts --out ./schemas`
- Backpressure handling nativo no app-server (error -32001 retry logic)

### Negativas / Trade-offs
- Um processo `codex app-server` por instância (ou pool) — gerenciar lifecycle
- Se app-server crash, reconectar + re-handshake (`initialize`/`initialized`)
- Logs Rust em stderr — capturar para observabilidade

### Riscos Residuais
| Risco | Mitigação |
|-------|-----------|
| App-server crash silencioso | Monitor `codex.on('exit', ...)` + auto-restart + re-handshake |
| Backpressure -32001 | Exponential backoff + jitter no client (recomendado nos docs) |
| Version mismatch schemas | Regenerar `generate-ts` a cada update Codex CLI; version pin |

---

## 6. Especificação do Adapter (Trecho)

```typescript
// adapters/codex-adapter.ts
class CodexAdapter implements AgentAdapter {
  private codex: ChildProcess;
  private rl: Interface;
  private pending = new Map<number, (msg: any) => void>();
  private requestId = 0;
  
  async initialize(config: AdapterConfig) {
    this.codex = spawn('codex', ['app-server', '--listen', 'stdio://'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, CODEX_HOME: config.codexHome }
    });
    
    this.codex.stderr.pipe(process.stderr); // Logs Rust
    
    this.rl = createInterface({ input: this.codex.stdout, crlfDelay: Infinity });
    for await (const line of this.rl) {
      this.handleLine(line);
    }
    
    // Handshake
    await this.rpc('initialize', { clientInfo: { name: 'ai-mansion', version: '0.1.0' } });
    this.sendNotification('initialized', {});
  }
  
  async sendMessage(sessionId: string, message: string): Promise<AsyncIterable<AgentEvent>> {
    const threadId = await this.getOrCreateThread(sessionId);
    const turnId = await this.rpc('turn/start', { threadId, input: message });
    
    // Yield events via async generator
    return this.streamTurnEvents(turnId);
  }
  
  private async *streamTurnEvents(turnId: string): AsyncGenerator<AgentEvent> {
    // Listen for notifications: item/started, item/agentMessage/delta, item/shellCommand/delta, etc.
    // Map to AgentEvent types
  }
}
```

---

## 7. Referências

- [Codex App Server Docs](https://learn.chatgpt.com/docs/app-server) (consultado 2026-11-24)
- [Codex App Server README](https://github.com/openai/codex/blob/27c05a52/codex-rs/app-server/README.md)
- [OpenAI Blog - Unlocking the Codex Harness](https://openai.com/index/unlocking-the-codex-harness/) (fev/2026)
- [Codex App Server Protocol](https://github.com/openai/codex/blob/27c05a52/codex-rs/app-server/README.md#protocol)

---

## 8. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master |  |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |