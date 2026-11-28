# Relatório Final de Validação — Bloco F (Fase 6: Visual Novel e Conversas)

**Projeto:** AI MANSION (`D:\Github\AI MANSION`)  
**Responsável:** Antigravity  
**Data:** 27/11/2026  
**Entrega principal:** `7b9a48a` + correções de corrida IPC e permissões descobertas na validação real  
**Escopo:** Bloco F — `F-ANT-001`..`F-ANT-008` e `F-HER-001`..`F-HER-007`

---

## 1. Resumo Executivo

O **Bloco F — Visual Novel e Conversas** corrigiu o isolamento de eventos por sessão/execução no IPC, implementou cancelamento estruturado consciente de capacidades (`VNCancelResult`), persistência completa de status/favoritos/anexos no SQLite, inspeção segura somente leitura de anexos e entregáveis via `PathValidator` + `PermissionManager`, e reconstruiu o `VNOverlay` alinhado à ADR-004 (retrato Camada B 6.5 cabeças, digitação configurável independente de streaming e UX honesta para erros, interrupções e adaptadores sem streaming).

---

## 2. O Que Foi Implementado

| IDs | Implementação | Evidência principal |
|---|---|---|
| `F-HER-001`, `F-HER-003` | `AgentIPCHandlers.sendMessage` agora carimba `sessionId`, `runId` e `sequence` monotônico em todos os eventos emitidos, retorna `streamingSupported` real de `adapter.capabilities.streaming` e sanitiza segredos em erros de stream (`Bearer`/tokens redigidos) | [`src/main/ipc/handlers.ts`](file:///d:/Github/AI%20MANSION/src/main/ipc/handlers.ts) |
| `F-HER-004`, `F-ANT-007` | `cancelTurn` retorna `VNCancelResult` estruturado (`cancelled \| unsupported \| failed \| already_completed`) consultando `adapter.capabilities.cancellation` e sessões ativas/concluídas; UI exibe banner explícito para solicitação, confirmação ou ausência de suporte | [`src/main/ipc/handlers.ts`](file:///d:/Github/AI%20MANSION/src/main/ipc/handlers.ts), [`src/renderer/components/VNOverlay.tsx`](file:///d:/Github/AI%20MANSION/src/renderer/components/VNOverlay.tsx) |
| `F-HER-005`, `F-ANT-005` | Persistência SQLite de `status` (`streaming \| completed \| interrupted \| error`), `starred`, `attachments`, `errorDetail`, filtro opcional por `sessionId` em `getConversationHistory` e mutação via `updateConversationEntry` + IPC `conversation:update` | [`src/main/persistence/database.ts`](file:///d:/Github/AI%20MANSION/src/main/persistence/database.ts), [`src/main/index.ts`](file:///d:/Github/AI%20MANSION/src/main/index.ts), [`src/main/preload.ts`](file:///d:/Github/AI%20MANSION/src/main/preload.ts) |
| `F-HER-006`, `F-HER-007`, `F-ANT-008` | Endpoint `vn:readAttachmentPreview` (`readVNAttachmentPreview`) valida caminhos via `PathValidator` e perfil `system` somente leitura no `PermissionManager`, calcula SHA-256, identifica entregáveis verificados vs recebidos e bloqueia traversal/symlinks/paths protegidos sem jamais executar arquivos; modal `VNInspectorModal` exibe badges semânticos e prévia segura | [`src/main/ipc/attachment-preview.ts`](file:///d:/Github/AI%20MANSION/src/main/ipc/attachment-preview.ts), [`src/renderer/components/VNInspectorModal.tsx`](file:///d:/Github/AI%20MANSION/src/renderer/components/VNInspectorModal.tsx), [`src/main/index.ts`](file:///d:/Github/AI%20MANSION/src/main/index.ts) |
| `F-ANT-001`..`F-ANT-004`, `F-ANT-006`, `F-HER-002` | `VNOverlay` com retrato SVG 6.5 cabeças (`12` expressões e `6` poses operacionais), filtro estrito por `sessionId` sem vazamento entre personagens, motor typewriter configurável (`0/20/40/75 ms` persistidos por personagem) com botão `Pular`, recuperação de falha/interrupção, busca textual, filtro `★ Favoritas`, troca/criação de sessões, barra lateral `Perfil & Fatos` (edição de modelo/personalidade, memória e tarefas/entregáveis) e botão `Reconectar` | [`src/renderer/components/VNOverlay.tsx`](file:///d:/Github/AI%20MANSION/src/renderer/components/VNOverlay.tsx), [`src/renderer/styles/vn-overlay.css`](file:///d:/Github/AI%20MANSION/src/renderer/styles/vn-overlay.css), [`src/renderer/vite-env.d.ts`](file:///d:/Github/AI%20MANSION/src/renderer/vite-env.d.ts) |

---

## 3. Falhas Reais Descobertas e Corrigidas Durante a Validação

1. **Perfil `system` ausente no `PermissionManager` (`src/main/index.ts`):** Em testes unitários o perfil era injetado, mas no processo Main real do Electron o perfil `system` caía no *default-deny*, bloqueando prévias válidas dentro do workspace. Corrigido adicionando perfil `system` estritamente somente leitura restrito a `process.cwd()` (`allowWrite: []`, `denyAllNetwork: true`).
2. **Corrida entre resolução do `ipc.invoke('agent:sendMessage')` e entrega do evento `turn_complete` (`src/renderer/components/VNOverlay.tsx`):** Quando a Promise de `sendMessage` resolvia um tick antes de o evento `turn_complete` ser processado pelo `ipcRenderer.on`, a referência `activeAssistantMsgIdRef.current` era limpa prematuramente, deixando o balão exibindo `[Gerando...]` na GUI mesmo após a resposta concluída. Corrigido preservando `activeAssistantMsgIdRef` para `turn_complete` com fallback seguro de 250 ms e separando o efeito de carregamento de histórico do estado `liveBehavior`.
3. **Sonda HTTP/arquivo inexistente em `CharacterPortrait.tsx`:** A tentativa automática de carregar `/assets/sprites/vn/{id}/{expr}.png` quando não havia override configurado gerava `ERR_FILE_NOT_FOUND` no console. Corrigido renderizando `<img>` apenas quando `character.appearance?.vnSprites?.[expr]` existe explicitamente.

---

## 4. Matriz Honesta de Validação

### 4.1. Validado com Mocks/Stubs (Vitest)
- `npm.cmd test`: **13 arquivos aprovados, 77 testes aprovados**.
- [`src/main/ipc/__tests__/vn-communication.test.ts`](file:///d:/Github/AI%20MANSION/src/main/ipc/__tests__/vn-communication.test.ts) (**5/5 aprovados**):
  1. Carimbo de `sessionId`, `runId` e `sequence` em duas sessões concorrentes compartilhando o mesmo adaptador.
  2. Modo `streamingSupported: false` honesto + sanitização de `Bearer` / segredo ao falhar no meio do stream.
  3. Retorno estruturado `VNCancelResult` nos 4 estados (`unsupported`, `cancelled`, `already_completed`, `failed`).
  4. Persistência SQLite de `status`, `starred`, `attachments`, atualização e filtro por `sessionId`.
  5. Inspeção segura de anexos válidos (SHA-256) vs bloqueio de traversal (`../`), inexistentes (`unavailable`) e default-deny.

### 4.2. Validado com Adaptadores Reais ao Vivo (`Hermes Agent v0.23.4` + `LM Studio`)
Executado via script de integração ponta a ponta contra o código compilado em `dist/main/`:
- **Hermes Agent v0.23.4 (`APIServerAdapter` em `127.0.0.1:18642`):**
  - `healthCheck`: `healthy: true`, versão `0.23.4`, todas as capabilities reais ativas.
  - Streaming SSE real com resposta `HERMES_VN_LIVE_OK`, `11` eventos sequenciados, e `0` eventos vazados para segunda sessão simultânea (`hSess2`).
  - Cancelamento real em voo (`handlers.cancelTurn`): `{ success: true, status: "cancelled", message: "Cancelamento confirmado pelo adaptador Hermes Agent." }`.
- **LM Studio (`nvidia/nemotron-3-nano-4b` em `127.0.0.1:1234`):**
  - `healthCheck`: `healthy: true`, streaming e cancelamento habilitados.
  - Resposta real `LMSTUDIO_VN_LIVE_OK` (`11` eventos sequenciados), persistida em SQLite e favoritada via `updateConversationEntry`.
  - Cancelamento real em voo (`handlers.cancelTurn`): `{ success: true, status: "cancelled", message: "Cancelamento confirmado pelo adaptador LM Studio (Local)." }`.
  - Inspeção ao vivo de `package.json`: `safe: true`; `../outside.txt`: `safe: false`.
- **Encerramento limpo:** Servidor Hermes encerrado e `lms status` verificado como `Server: OFF` ao final.
- **Adaptadores não executados nesta bateria:** `Ollama` (ausente no host Windows) e `Codex CLI` (sem comando `codex` disponível no `PATH` / bloqueado por cota externa até 13/12/2026 conforme validado no Bloco H).

### 4.3. Validado em Electron Real + GUI Visual (Playwright `_electron`)
- Janela real do Electron iniciada em `dist/main/index.js` + `dist/renderer/index.html`:
  - `0` `pageerror`, `0` `console.error`.
  - `VNOverlay` aberto para `Aria (Simulada)` (`mock`), retrato SVG 6.5 cabeças medido com dimensões válidas (`216x218 px`) e `0` `<img>` quebradas.
  - Envio de mensagem com anexo (`package.json`), confirmação visual sem badge preso em `Gerando...`, persistência SQLite confirmada (`role: 'assistant', status: 'completed'`), favoritação (`★ Favorita`), abertura do `VNInspectorModal` mostrando badge `Arquivo recebido` + conteúdo + SHA-256, e isolamento confirmado em `hermes` (`HERMES_ISOLATED_HISTORY_COUNT: 0`).
