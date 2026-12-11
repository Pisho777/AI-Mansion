# Integração Oficial — Google Antigravity CLI (`agy`)

## 1. Visão Geral

O `AntigravityAdapter` (`src/main/adapters/antigravity-adapter.ts`) conecta a AI MANSION ao **Google Antigravity CLI** utilizando o servidor oficial **ACP (Agent Client Protocol)** sobre `stdio` em JSON-RPC 2.0 (`agy acp`), implementado sem wrappers de shell (`shell: false`).

- **Protocolo:** `src/main/adapters/antigravity-protocol.ts`
- **Adaptador:** `src/main/adapters/antigravity-adapter.ts`
- **Testes:** `src/main/adapters/__tests__/antigravity-adapter.test.ts` e `src/main/orchestration/__tests__/multiagent-production-line.test.ts`

## 2. Descoberta do Executável e Isolamento

`resolveAntigravityExecutable(explicitPath)` valida caminhos manuais contra metacaracteres de shell (`/[;&|><`$]/`), confere `existsSync`, e faz fallback seguro para:

1. `PATH` do sistema (`agy.exe` no Windows / `agy` POSIX).
2. `%LOCALAPPDATA%\agy\bin\agy.exe`.
3. `%USERPROFILE%\.local\bin\agy.exe` e `~/.local/bin/agy`.

Em processos isolados (`AdapterHost` / Electron `UtilityProcess`), apenas variáveis mínimas de sistema e sessão de usuário (`PATH`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`) são encaminhadas. Chaves de outros provedores nunca vazam para o worker do Antigravity.

## 3. Ciclo ACP (`agy acp`) Validado na Versão `1.5.27`

| Etapa | Método JSON-RPC | Comportamento |
| --- | --- | --- |
| Handshake | `initialize` | Envia `protocolVersion: 1`; lê `agentInfo.version` e `agentCapabilities.loadSession` |
| Sessão | `session/new` / `session/load` | Cria ou recarrega sessão ACP, descobre lista real de modelos e tier ativo (`_meta.antigravity.tier`) |
| Execução | `session/prompt` | Recebe notificações contínuas `session/update` e resolve com `stopReason` + `usage` real |
| Cancelamento | `session/cancel` | Notificação imediata que aborta o turno retornando `stopReason: "cancelled"` |
| Aprovações | `session/request_permission` | Reverse server request convertido para `approval_request` e respondido via `resolveApproval()` |

### Mapeamento de Eventos

- `agent_message_chunk` → `message_delta` (`alreadyStreamed: true`) + transição para `working`
- `agent_thought_chunk` → transição para `thinking`
- `tool_call` / `tool_call_update` → `tool_start`, `tool_complete`, `tool_error`
- `usage_update` / resultado terminal → `TokenUsage` (`inputTokens`, `outputTokens`, `totalTokens`)

## 4. Diagnóstico e Autenticação

O método `diagnose()` distingue explicitamente:

- `BINARY_NOT_FOUND`: binário `agy` ausente.
- `AUTH_ERROR`: erro JSON-RPC `-32000` (`Authentication required`) — reporta `authenticated: false`, `authStatus: "unauthenticated"` e orientação acionável (`agy auth login`).
- Autenticado (`authStatus: "authenticated"`): reporta tier ativo (ex.: `Google AI Pro`), caminho do binário, versão e modelos reais descobertos.
