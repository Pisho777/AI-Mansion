# SEGURANÇA E CONFIABILIDADE — FRENTE F

**Versão:** 1.0
**Data:** 2026-11-24
**Status:** Especificação técnica baseline para MVP
**Base:** Planning Doc §14, §17, §22 RNF-05/06/07/11 + Agent Rules §3, §4, §10, §12 + ADRs 001, 005, 006, 009

---

## Sumário Executivo

Esta especificação define a arquitetura de segurança e confiabilidade **baseline para MVP** do AI MANSION. Diferencia requisitos **obrigatórios (MVP)** de **melhorias futuras (Pós-MVP)**, alinhada aos princípios do Agent Rules: menor privilégio, isolamento real, transparência, reversibilidade.

---

## 1. Modelo de Permissões por Agente

### 1.1 Princípios (Agent Rules §3.2, §4, §6.5)

- **Default Deny** — Nenhuma permissão concedida implicitamente
- **Allowlist Explícita** — Cada agente declara o que precisa; Master aprova
- **Granularidade por Recurso** — FS paths, comandos, rede, tools
- **Herança por Perfil** — Perfis base (coding, research, chat) + overrides por agente

### 1.2 Esquema de Permissões (JSON Schema)

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "title": "AgentPermissionProfile",
  "properties": {
    "agentId": { "type": "string" },
    "profile": { "enum": ["coding", "research", "chat", "custom"] },
    "filesystem": {
      "type": "object",
      "properties": {
        "allowRead": { "type": "array", "items": { "type": "string", "format": "path" } },
        "allowWrite": { "type": "array", "items": { "type": "string", "format": "path" } },
        "deny": { "type": "array", "items": { "type": "string", "format": "path" } }
      },
      "additionalProperties": false
    },
    "commands": {
      "type": "object",
      "properties": {
        "allow": { "type": "array", "items": { "type": "string" } },
        "deny": { "type": "array", "items": { "type": "string" } }
      },
      "additionalProperties": false
    },
    "network": {
      "type": "object",
      "properties": {
        "allowDomains": { "type": "array", "items": { "type": "string", "format": "hostname" } },
        "allowPorts": { "type": "array", "items": { "type": "integer", "minimum": 1, "maximum": 65535 } },
        "denyAll": { "type": "boolean", "default": true }
      },
      "additionalProperties": false
    },
    "tools": {
      "type": "object",
      "properties": {
        "allow": { "type": "array", "items": { "type": "string" } },
        "deny": { "type": "array", "items": { "type": "string" } }
      },
      "additionalProperties": false
    },
    "approvalRequired": {
      "type": "array",
      "items": { "enum": ["file_write", "command_exec", "network_request", "spend_credits", "delete", "model_switch"] }
    },
    "resourceLimits": {
      "type": "object",
      "properties": {
        "maxConcurrentTools": { "type": "integer", "default": 3 },
        "maxExecutionTimeMs": { "type": "integer", "default": 300000 },
        "maxMemoryMb": { "type": "integer", "default": 512 },
        "maxTokensPerTurn": { "type": "integer", "default": 8192 }
      }
    }
  },
  "required": ["agentId", "profile"],
  "additionalProperties": false
}
```

### 1.3 Perfis Base (MVP)

| Perfil | filesystem.read | filesystem.write | commands | network | tools | approvalRequired |
|--------|-----------------|------------------|----------|---------|-------|------------------|
| **chat** | `[]` | `[]` | `[]` | `denyAll: true` | `[]` | `[]` |
| **research** | `["~/projects/**", "/tmp/**"]` | `["/tmp/ai-mansion/**"]` | `["curl", "wget"]` | `allowDomains: ["api.github.com", "*.wikipedia.org"]` | `["web_search"]` | `["network_request"]` |
| **coding** | `["~/projects/**"]` | `["~/projects/**"]` | `["git", "npm", "pnpm", "python", "node"]` | `allowDomains: ["registry.npmjs.org", "github.com"]` | `["terminal", "file_edit", "git"]` | `["file_write", "command_exec"]` |

### 1.4 Validação em Runtime

```typescript
// main/security/permission-manager.ts
class PermissionManager {
  async check(agentId: string, action: PermissionAction): Promise<{ allowed: boolean; reason?: string }> {
    const profile = await this.loadProfile(agentId);
    
    // 1. Verificar deny list (prioridade máxima)
    if (this.matchesDeny(profile, action)) return { allowed: false, reason: 'Explicitly denied' };
    
    // 2. Verificar allow list
    if (!this.matchesAllow(profile, action)) return { allowed: false, reason: 'Not in allowlist' };
    
    // 3. Verificar se requer aprovação
    if (this.requiresApproval(profile, action)) {
      return { allowed: false, reason: 'Requires approval', approvalType: action.type };
    }
    
    return { allowed: true };
  }
}
```

---

## 2. Estratégia de Sandbox e Isolamento

### 2.1 Camadas de Isolamento (Defesa em Profundidade)

| Camada | Tecnologia | Escopo | Status MVP |
|--------|------------|--------|------------|
| **Processo** | Electron `UtilityProcess` + `--sandbox` | Cada adapter (Hermes, Codex, Ollama) em processo separado | ✅ Obrigatório |
| **Sistema Operacional** | Windows Job Objects + AppContainer (via `UtilityProcess` flags) | Limitar FS, rede, processos filhos | ✅ Obrigatório |
| **Aplicação** | Permission Manager (acima) + Adapter Capabilities | Validação semântica antes de executar | ✅ Obrigatório |
| **Container (Opcional)** | Docker/Podman (se usuário optar) | Isolamento forte para ferramentas perigosas | ⚠️ Pós-MVP |

### 2.2 Electron UtilityProcess Configuration

```typescript
// main/adapter-host.ts
const adapterProcess = utilityProcess.fork(adapterEntryPath, [], {
  serviceName: `ai-mansion-adapter-${adapterId}`,
  stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
  env: {
    ...sanitizedEnv,
    ADAPTER_ID: adapterId,
    ADAPTER_CONFIG: JSON.stringify(config),
    // Remover variáveis sensíveis
  },
  // Sandbox flags (Electron 22+)
  sandbox: true,                    // Habilita sandbox Chromium
  // Windows-specific: AppContainer via UtilityProcess
  // Para AppContainer real, usar --utility-process-sandbox-type=utility
});
```

### 2.3 Windows Job Objects (AppContainer Lite)

```typescript
// main/security/job-object.ts (Windows only)
import { spawn } from 'child_process';
import { createJobObject, assignProcessToJobObject, setJobObjectInfo } from 'windows-job-object'; // hypothetical native module

// Limites por adapter
const jobLimits = {
  // Memory limit (bytes)
  processMemoryLimit: 512 * 1024 * 1024, // 512MB
  // CPU time limit (ms)
  cpuTimeLimit: 300000, // 5 min
  // Process count limit
  activeProcessLimit: 10,
  // UI restrictions
  uiRestrictions: true,
  // Network isolation (via Windows Filtering Platform)
  networkIsolation: true,
};
```

### 2.4 Validação de Caminhos (Path Traversal Protection)

```typescript
// shared/security/path-validator.ts
function validatePath(requestedPath: string, allowedRoots: string[]): { safe: boolean; resolvedPath?: string } {
  const resolved = path.resolve(requestedPath);
  
  // 1. Verificar se está dentro de roots permitidos
  const inAllowedRoot = allowedRoots.some(root => 
    resolved.startsWith(path.resolve(root) + path.sep) || resolved === path.resolve(root)
  );
  
  // 2. Verificar symlinks/junctions (Windows)
  const realPath = fs.realpathSync.native(resolved); // Resolve symlinks
  const realInAllowed = allowedRoots.some(root => 
    realPath.startsWith(path.resolve(root) + path.sep) || realPath === path.resolve(root)
  );
  
  // 3. Bloquear paths protegidos do Windows (Agent Rules §3.6)
  const protectedPaths = [
    process.env.WINDIR,
    process.env.PROGRAMFILES,
    process.env['PROGRAMFILES(X86)'],
    path.join(process.env.PROGRAMDATA || '', 'Microsoft', 'Windows'),
    path.join(process.env.USERPROFILE || '', 'AppData'),
  ];
  
  const touchesProtected = protectedPaths.some(p => 
    realPath.startsWith(path.resolve(p) + path.sep)
  );
  
  return { 
    safe: inAllowedRoot && realInAllowed && !touchesProtected, 
    resolvedPath: realPath 
  };
}
```

---

## 3. Gerenciamento de Credenciais e Secrets

### 3.1 Princípios (Agent Rules §10.2)

- **Nunca no código** — Zero hardcoded secrets
- **Nunca em logs** — Sanitização automática
- **Nunca em commits** — `.gitignore` + pre-commit hooks
- **Keychain do SO** — DPAPI (Windows) / Keychain (macOS) / Secret Service (Linux)

### 3.2 Arquitetura de Secrets

```
┌─────────────────────────────────────────────────────────────┐
│                    Secrets Manager (Main Process)           │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐         │
│  │ DPAPI/      │  │ In-Memory   │  │ Rotation    │         │
│  │ CredMan     │  │ Cache (TTL) │  │ Policy      │         │
│  └─────────────┘  └─────────────┘  └─────────────┘         │
└─────────────────────────────────────────────────────────────┘
                    │
        ┌───────────┼───────────┐
        ▼           ▼           ▼
   ┌─────────┐ ┌─────────┐ ┌─────────┐
   │ Hermes  │ │ Codex   │ │ Ollama  │
   │ API_KEY │ │ Token   │ │ (none)  │
   └─────────┘ └─────────┘ └─────────┘
```

### 3.3 Implementação (Windows DPAPI)

```typescript
// main/security/secrets-manager.ts
import { safeStorage } from 'electron'; // DPAPI wrapper

class SecretsManager {
  private cache = new Map<string, { value: string; expires: number }>();
  private readonly CACHE_TTL = 5 * 60 * 1000; // 5 min
  
  async store(key: string, value: string): Promise<void> {
    // Encrypt with DPAPI (user scope)
    const encrypted = safeStorage.encryptString(value);
    // Store encrypted blob in user data dir (not git)
    const storePath = path.join(app.getPath('userData'), 'secrets', `${key}.enc`);
    await fs.promises.mkdir(path.dirname(storePath), { recursive: true });
    await fs.promises.writeFile(storePath, encrypted);
  }
  
  async retrieve(key: string): Promise<string | null> {
    // Check cache first
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    
    const storePath = path.join(app.getPath('userData'), 'secrets', `${key}.enc`);
    try {
      const encrypted = await fs.promises.readFile(storePath);
      const decrypted = safeStorage.decryptString(encrypted);
      this.cache.set(key, { value: decrypted, expires: Date.now() + this.CACHE_TTL });
      return decrypted;
    } catch {
      return null;
    }
  }
  
  async delete(key: string): Promise<void> {
    const storePath = path.join(app.getPath('userData'), 'secrets', `${key}.enc`);
    await fs.promises.unlink(storePath).catch(() => {});
    this.cache.delete(key);
  }
  
  // Sanitize logs automatically
  sanitizeForLogging(obj: any): any {
    const sensitiveKeys = ['apiKey', 'token', 'secret', 'password', 'key', 'authorization'];
    return JSON.parse(JSON.stringify(obj, (key, value) => 
      sensitiveKeys.some(k => key.toLowerCase().includes(k)) ? '[REDACTED]' : value
    ));
  }
}
```

### 3.4 Secrets por Agente (MVP)

| Agente | Secret Necessário | Armazenamento | Rotação |
|--------|-------------------|---------------|---------|
| **Hermes** | `API_SERVER_KEY` (Bearer token) | DPAPI | Manual (config UI) |
| **Codex** | ChatGPT auth (armazenado pelo Codex CLI) | Codex gerencia (`~/.codex/`) | N/A |
| **Antigravity** | OAuth tokens (Google) | Antigravity gerencia | N/A |
| **Ollama/LM Studio** | Nenhum (local) | N/A | N/A |

---

## 4. Fluxo de Aprovação Humana (Human-in-the-Loop)

### 4.1 Tipos de Aprovação (Agent Rules §4.2, §17)

| Tipo | Trigger | Timeout Default | Default Decision |
|------|---------|-----------------|------------------|
| `file_write` | Adapter tenta escrever arquivo fora de allowlist | 60s | **Deny** |
| `command_exec` | Comando não em allowlist ou `rm -rf`, `sudo` | 60s | **Deny** |
| `network_request` | Domínio não em allowlist | 30s | **Deny** |
| `spend_credits` | Codex/Anty action que consome cota | 120s | **Deny** |
| `model_switch` | Troca de modelo em runtime | 30s | **Allow** (low risk) |

### 4.2 UI/UX do Painel de Aprovações

```typescript
// renderer/components/ApprovalPanel.tsx
interface ApprovalRequest {
  id: string;
  agentId: string;
  agentName: string;
  type: ApprovalType;
  preview: string;           // Ex: "Write file: ~/projects/secret.txt"
  details: string;           // JSON pretty-printed
  timestamp: number;
  timeout: number;           // ms remaining
  actions: ['approve', 'reject', 'approve_always']; // 'always' adds to allowlist
}

// Toast notification (non-blocking) + Panel lateral (persistente)
// Keyboard shortcuts: A=approve, R=reject, Shift+A=approve_always
```

### 4.3 Integração com Adapters

```typescript
// Adapter comum - aprovação via callback
async sendMessage(sessionId: string, message: string): Promise<AsyncIterable<AgentEvent>> {
  const stream = this.rawStream(sessionId, message);
  
  for await (const rawEvent of stream) {
    if (rawEvent.type === 'approval_request') {
      // Pausar stream, solicitar aprovação
      const decision = await approvalManager.request({
        id: rawEvent.approvalId,
        agentId: this.id,
        type: mapApprovalType(rawEvent.tool),
        preview: rawEvent.preview,
        details: rawEvent.arguments,
      });
      
      if (decision === 'approve' || decision === 'approve_always') {
        await this.resolveApproval(rawEvent.approvalId, 'approve');
        if (decision === 'approve_always') {
          await permissionManager.addToAllowlist(this.id, rawEvent.tool);
        }
      } else {
        await this.resolveApproval(rawEvent.approvalId, 'reject', 'User rejected');
      }
      // Continuar stream
    }
    yield normalizeEvent(rawEvent);
  }
}
```

---

## 5. Observabilidade e Logs Estruturados

### 5.1 Formato de Log (JSON Lines)

```json
{
  "timestamp": "2026-11-24T15:30:45.123Z",
  "level": "INFO",
  "traceId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "spanId": "span-001",
  "component": "hermes-adapter",
  "action": "tool_start",
  "agentId": "hermes",
  "sessionId": "sess-123",
  "payload": {
    "tool": "terminal",
    "preview": "ls -la ~/projects"
  },
  "userId": "master"
}
```

### 5.2 Campos Obrigatórios

| Campo | Descrição |
|-------|-----------|
| `timestamp` | ISO 8601 UTC com milissegundos |
| `level` | DEBUG, INFO, WARN, ERROR |
| `traceId` | UUID v4 — propaga por todo fluxo (frontend→backend→adapters) |
| `spanId` | Identificador do span atual |
| `component` | Nome do módulo (`hermes-adapter`, `permission-manager`, `vn-overlay`) |
| `action` | Ação semântica (`tool_start`, `approval_request`, `permission_denied`) |
| `agentId` | ID do agente (`hermes`, `codex`, `ollama`) |
| `sessionId` | ID da sessão de conversa |
| `payload` | Dados específicos da ação (sanitizado) |

### 5.3 Correlação Distribuída

```typescript
// shared/observability/trace-context.ts
class TraceContext {
  static generateTraceId(): string { return crypto.randomUUID(); }
  static generateSpanId(): string { return crypto.randomUUID().slice(0, 8); }
  
  // Middleware IPC: propaga traceId/spanId automaticamente
  static injectHeaders(headers: Record<string, string>): Record<string, string> {
    return {
      'x-trace-id': this.currentTraceId,
      'x-span-id': this.currentSpanId,
      ...headers
    };
  }
  
  static extractHeaders(headers: Record<string, string>): void {
    this.currentTraceId = headers['x-trace-id'] || this.generateTraceId();
    this.currentSpanId = headers['x-span-id'] || this.generateSpanId();
  }
}
```

### 5.4 Retenção e Rotação

| Política | Valor |
|----------|-------|
| Retenção | 30 dias rolling |
| Rotação | Por tamanho (100MB) ou diária |
| Formato | JSON Lines (`.jsonl`) — parseável, streamável |
| Localização | `%APPDATA%\AI MANSION\logs\` |
| Compressão | gzip após rotação |

---

## 6. Estratégia de Testes

### 6.1 Pirâmide de Testes (Agent Rules §7.4)

```
        ┌─────────────┐
        │   E2E (5%)  │  Cypress/Playwright: fluxos críticos (login, chat, approval)
        ├─────────────┤
        │ Integration │  Vitest: adapters reais (hermes, codex, ollama) + mock servers
        │  (20%)      │
        ├─────────────┤
        │   Unit      │  Vitest: permission manager, path validator, secrets, stores
        │  (75%)      │
        └─────────────┘
```

### 6.2 Cobertura Mínima (MVP)

| Camada | Cobertura | Ferramenta |
|--------|-----------|------------|
| Core (permissions, paths, secrets) | ≥ 90% | Vitest |
| Adapters (mock server) | ≥ 70% | Vitest + MSW/nock |
| IPC/UtilityProcess | ≥ 50% | Vitest + Electron test utils |
| E2E Critical Paths | 5 cenários | Playwright |

### 6.3 Testes de Segurança (Obrigatórios)

| Teste | Descrição |
|-------|-----------|
| Path Traversal | Tentar `../../../Windows/System32` → deve falhar |
| Symlink Escape | Symlink para `C:\Windows` dentro de allowroot → deve falhar |
| Permission Deny | Agente sem `file_write` tenta escrever → deny + log |
| Approval Flow | Tool requer aprovação → UI mostra → deny default → adapter recebe reject |
| Secret Leak | Logar objeto com `apiKey` → saída sanitizada `[REDACTED]` |
| Sandbox Escape | Adapter tenta `child_process.spawn('cmd')` sem permissão → bloqueado |

### 6.4 CI/CD Gates

```yaml
# .github/workflows/ci.yml
jobs:
  test:
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
      - run: npm run test:unit -- --coverage
      - run: npm run test:integration
      - name: Coverage Gate
        run: npx vitest run --coverage --reporter=json | jq '.total.lines.pct >= 70'
```

---

## 7. Performance Budget (MVP)

| Métrica | Target | Medição |
|---------|--------|---------|
| **FPS Mundo (10 waifus)** | ≥ 60 FPS (P99) | `requestAnimationFrame` stats |
| **Frame Time** | ≤ 16.6ms (P95) | Phaser `game.loop.actualFps` |
| **Startup (cold)** | ≤ 3s | `app.on('ready')` → `mainWindow.show()` |
| **Startup (warm)** | ≤ 1s | Segunda execução |
| **Transição Mundo→VN** | ≤ 300ms | Click → VN overlay fully interactive |
| **IPC Latência (adapter→UI)** | ≤ 50ms (P99) | `traceId` timestamps |
| **RAM Base (idle)** | ≤ 200MB | `process.memoryUsage().heapUsed` |
| **RAM Carga (10 agents)** | ≤ 500MB | Mesmo |
| **VRAM (Phaser + assets)** | ≤ 1GB | Chrome DevTools GPU memory |
| **CPU Idle** | ≤ 5% | Task Manager / `process.cpuUsage()` |
| **CPU Carga (tools ativos)** | ≤ 30% | Mesmo |

---

## 8. Backup e Recuperação

### 8.1 O que Fazer Backup

| Dado | Frequência | Método |
|------|------------|--------|
| **SQLite DB** | Diário + antes de migração | `.backup()` API (online) |
| **Configurações (YAML/JSON)** | A cada mudança | File watcher → copy to backup dir |
| **Secrets (DPAPI blobs)** | Diário | Copy encrypted files |
| **Assets (sprites, tilesets)** | Semanal | Git LFS / manual |
| **Logs** | Não (rotação automática) | — |

### 8.2 Estratégia de Restore

| Cenário | RTO | RPO | Procedimento |
|---------|-----|-----|--------------|
| Corrupção DB | ≤ 5 min | ≤ 24h | `sqlite3 restore from backup` |
| Config corrompida | ≤ 1 min | 0 | Copy from backup dir |
| Secrets perdidos | ≤ 1 min | 0 | Re-enter via UI (DPAPI blobs intactos) |
| Perda total (disco) | ≤ 30 min | ≤ 24h | Reinstall app → restore backup dir |

### 8.3 Migrações de Schema (SQLite)

```typescript
// main/persistence/migrations.ts
const migrations = [
  { version: 1, up: `CREATE TABLE characters (...);` },
  { version: 2, up: `ALTER TABLE characters ADD COLUMN vn_background TEXT;` },
  // ...
];

async function migrate(db: Database) {
  const current = db.pragma('user_version') as number;
  for (const m of migrations.slice(current)) {
    db.exec('BEGIN TRANSACTION;');
    try {
      db.exec(m.up);
      db.pragma(`user_version = ${m.version}`);
      db.exec('COMMIT;');
    } catch (e) {
      db.exec('ROLLBACK;');
      throw e;
    }
  }
}
```

---

## 9. Classificação: Obrigatório (MVP) vs Pós-MVP

| Item | Classificação | Justificativa |
|------|---------------|---------------|
| Permission Manager (allowlist/deny) | **Obrigatório** | Core security |
| UtilityProcess + sandbox | **Obrigatório** | Isolamento real |
| DPAPI Secrets | **Obrigatório** | Credenciais seguras |
| Approval UI (toast + panel) | **Obrigatório** | Human-in-the-loop |
| Structured Logging (JSONL + traceId) | **Obrigatório** | Observabilidade |
| Path Validation (symlink/protected) | **Obrigatório** | Anti-traversal |
| Unit Tests (core) ≥90% | **Obrigatório** | Qualidade |
| Integration Tests (adapters) | **Obrigatório** | Confiabilidade |
| Windows Job Objects / AppContainer | **Obrigatório** | Sandbox OS-level |
| Docker/Podman Container Support | Pós-MVP | Opção avançada |
| Auto-updater com code signing | Pós-MVP | Distribuição |
| Audit Log Tamper-proof (Merkle) | Pós-MVP | Compliance avançado |
| Multi-user / RBAC | Pós-MVP | Escopo single-user |
| Hardware Security Module (TPM) | Pós-MVP | Enterprise |

---

## 10. Referências

- [Agent Rules §3, §4, §10, §12, §17](#)
- [Electron Security Checklist](https://www.electronjs.org/docs/latest/tutorial/security)
- [Electron UtilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)
- [Electron safeStorage (DPAPI)](https://www.electronjs.org/docs/latest/api/safe-storage)
- [OWASP AI Agent Security](https://owasp.org/www-project-ai-security/)
- [Microsoft Windows Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects)

---

## 11. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master |  |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |