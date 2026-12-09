# Integração Oficial — Claude Code CLI (`claude`)

## 1. Visão Geral

O `ClaudeCodeAdapter` (`src/main/adapters/claude-code-adapter.ts`) integra o runtime oficial do **Claude Code CLI** em modo headless bidirecional via JSON-stream sobre `stdio`:

```text
claude -p --output-format stream-json --verbose --input-format stream-json --permission-prompt-tool stdio --include-partial-messages
```

- **Protocolo e Ambiente:** `src/main/adapters/claude-code-protocol.ts`
- **Adaptador:** `src/main/adapters/claude-code-adapter.ts`
- **Testes:** `src/main/adapters/__tests__/claude-code-adapter.test.ts`

## 2. Segurança e Credenciais

1. Nenhuma execução usa `shell: true`; caminhos personalizados são validados contra metacaracteres.
2. Credenciais de outros provedores nunca entram no ambiente filho (`createClaudeProcessEnv`).
3. A autenticação suporta dois modos explícitos e honestos:
   - **Sessão OAuth do CLI** (`claude auth login`, verificada via `claude auth status` JSON).
   - **API Key opcional protegida por DPAPI** (`SecretsManager`, ref `claude_api_key`), passada apenas em memória para `env.ANTHROPIC_API_KEY` do subprocesso no momento de execução — nunca gravada em SQLite ou `settings.json`.
4. Quando `loggedIn: false` e não há API Key no `SecretsManager`, `diagnose()` e `testProvider()` reportam claramente `authenticated: false`, `authStatus: "unauthenticated"`, código `AUTH_ERROR` e instrução ao usuário sem mascarar ou contornar o login.

## 3. Protocolo de Mensagens, Aprovações e Cancelamento

| Recurso | Implementação no `ClaudeCodeAdapter` |
| --- | --- |
| Handshake | Envia `control_request { subtype: "initialize" }` e aguarda `control_response` antes do turno |
| Streaming | Lê `stream_event` (`content_block_delta` / `content_block_start`) em tempo real e deduplica bloco `assistant` |
| Ferramentas | Converte blocos `tool_use` e `tool_result` em `tool_start`, `tool_complete` e `tool_error` |
| Aprovações HITL | Recebe `control_request { subtype: "can_use_tool" }`, emite `approval_request` e responde com `control_response { behavior: "allow" | "deny" }` via `resolveApproval()` |
| Sessões | Inicia com `--session-id <uuid>`, captura `session_id` do evento `system:init`/`result` e usa `--resume <id>` em turnos seguintes |
| Cancelamento | Envia `control_request { subtype: "interrupt" }` no `stdin` (com fallback controlado `SIGTERM`) |
| Uso / Tokens | Normaliza `input_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens` e `output_tokens` de `result.usage` |
