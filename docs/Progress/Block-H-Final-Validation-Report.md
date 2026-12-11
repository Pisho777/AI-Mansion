# AI MANSION — RELATÓRIO FINAL DE VALIDAÇÃO DO BLOCO H (ORQUESTRAÇÃO MULTIAGENTE)

**Data:** 27/11/2026  
**Repositório:** `D:\Github\AI MANSION`  
**Branch / Base:** `master` (auditoria iniciada em `207da4f`, sincronizada `0 0` com `origin/master`)  
**Fase / Bloco:** Fase 9 — Bloco H (Orquestração Multiagente — Hardening, QA e Validação E2E)

---

## 1. Resumo Executivo

As lacunas técnicas identificadas após a entrega inicial do Bloco H (`F09-QA-003`, `F09-QA-004`, resiliência e validação E2E ao vivo) foram auditadas, implementadas e testadas com rigor:

- **`F09-QA-003` (Verificação Automática de Entregáveis):** implementado em `src/main/orchestration/deliverable-verifier.ts`, validando existência real no disco, resolução segura via `PathValidator`, controle `PermissionManager` (`file_read`), tipo (`file` vs `directory`), extensão esperada, tamanho mínimo, conteúdo textual não vazio, hash SHA-256 em streaming e rejeição de arquivos temporários/incompletos ou escapes por path traversal / symlinks / junctions.
- **`F09-QA-004` (Testes Automáticos por Entrega):** implementado em `src/main/orchestration/validation-runner.ts` com política fechada (allowlist explícita, `shell: false` obrigatório, validação de `cwd` via `PathValidator`, gating por `PermissionManager` + `ApprovalManager`, sanitização de variáveis de ambiente, timeout, `AbortSignal`, truncamento/sanitização de `stdout`/`stderr` e persistência dedicada em SQLite na tabela `orchestration_validations`).
- **E2E Real com Agentes Vivos:** executado fluxo completo com **`Hermes Agent v0.23.4`** (`APIServerAdapter` em `127.0.0.1:18642`) planejando e executando ferramentas reais (`write_file`), **`LMStudioAdapter`** (`http://127.0.0.1:1234`, `gemma-4-e4b-uncensored-hauhaucs-aggressive` @ 65.536 tokens) executando geração de código JavaScript, verificação `F09-QA-003` com hashes SHA-256 reais e execução real de `node_check` (`exit 0`, `76ms`) + `doc_check` (`exit 0`, `1ms`).
- **Condição de Encerramento:** o segundo worker externo independente presente no host (**`CodexAdapter`** / `codex-cli 0.162.0-alpha.17.2`) permanece **bloqueado externamente por limite de quota da conta ChatGPT do usuário (`Dec 13th, 2026 1:17 PM`)**, e o `Ollama` não está instalado no host. Conforme o critério estrito da Seção 13, o núcleo técnico e o QA do Bloco H ficam concluídos e validados, permanecendo em aberto apenas a validação multi-worker envolvendo um segundo worker externo não-Hermes além do `LMStudioAdapter`.

---

## 2. Estado Inicial Encontrado (Auditoria Etapa 1)

- **Git:** `master` em `207da4f`, idêntico a `origin/master`. Trabalho paralelo da equipe Hermes presente no working tree (`M docs/Progress/progresso.md` com `BLOCK-G-001`, `M docs/seguranca/AI-MANSION-AGENT-RULES.md`, e arquivos não rastreados em `docs/Planejamento/` e `docs/Progress/Divisão.md`) — preservado integralmente.
- **Infraestrutura pré-existente:** `task-graph.ts`, `supervisor-planner.ts`, `orchestrator-engine.ts`, tabelas SQLite `orchestration_executions` / `orchestration_messages`, `PathValidator`, `PermissionManager`, `ApprovalManager` e painel de orquestração em `ControlDrawer.tsx`.
- **Lacunas confirmadas:** ausência de verificação de entregáveis em disco (`F09-QA-003`), ausência de runner pós-entrega com allowlist (`F09-QA-004`), distinção visual incompleta de estados derivados (revisão/bloqueio/crash recovery) na UI e ausência de validação E2E ponta-a-ponta com Hermes Supervisora real.

---

## 3. Alterações Realizadas e 4. Arquivos Modificados

| Arquivo | Tipo | Finalidade |
|---|---|---|
| `src/shared/types/index.ts` | Modificado | Contratos `DeliverableSpec`, `DeliverableCheckStatus`, `DeliverableCheckItem`, `DeliverableVerificationSummary`, `ValidationCommandId`, `ValidationRunStatus`, `ValidationRunResult`, extensão de `TaskResult` e `OrchestrationEvent` |
| `src/shared/schemas/index.ts` | Modificado | Schemas Zod correspondentes (`deliverableVerificationSummarySchema`, `validationRunResultSchema`, `taskResultSchema`) |
| `src/main/persistence/database.ts` | Modificado | Tabela `orchestration_validations`, métodos `saveValidationRun`/`listValidationRuns`, e marcação `recoveredFromCrash`/`recoveredAt` em `recoverInterruptedOrchestrations()` |
| `src/main/orchestration/deliverable-verifier.ts` | Criado | Verificador de entregáveis reais em disco (`F09-QA-003`) |
| `src/main/orchestration/validation-runner.ts` | Criado | Executor de validações pós-entrega com allowlist fechada (`F09-QA-004`) |
| `src/main/orchestration/supervisor-planner.ts` | Modificado | Integração das evidências de disco e testes em `evaluateDeliverable()` e `toTaskResult()`, impedindo aprovação quando falha ou resultado é inconclusivo |
| `src/main/orchestration/orchestrator-engine.ts` | Modificado | Pipeline pós-turno (`verifyDeliverables` → `runPostDeliveryValidations` → `evaluateDeliverable`), suporte a `allowedRoots`/`projectRoot`, cancelamento durante validação (`AbortController`), estado `waiting_approval` para inconclusivos, injeção de arquivos verificados nas dependências e `blockedByDependency` |
| `src/main/index.ts` | Modificado | Configuração de `allowedRoots`/`projectRoot` no `OrchestratorEngine`, `allowRead` + `allowCommands: ['doc_check', 'config_check']` no `PermissionManager` e canal `orchestration:listValidations` |
| `src/main/preload.ts` e `src/renderer/vite-env.d.ts` | Modificado | Exposição tipada de `window.aiMansion.tasks.listValidations` |
| `src/renderer/store/useMansionStore.ts` e `src/renderer/components/ControlDrawer.tsx` | Modificado | Carregamento de `orchestrationValidations`, exibição de entregáveis/validações/aprovações pendentes e mapeamento explícito dos 9 estados visuais reais (`Em execução`, `Aguardando agente`, `Aguardando aprovação`, `Em revisão`, `Concluído`, `Falhou`, `Cancelado`, `Bloqueado`, `Recuperado após interrupção`) |
| `src/main/orchestration/__tests__/qa-and-resilience.test.ts` | Criado | 8 suítes/testes automatizados de QA (`F09-QA-003`, `F09-QA-004`), segurança e resiliência |

---

## 5. Arquitetura dos Mecanismos de QA e 6. Segurança e Permissões

1. **Verificação de Entregáveis (`deliverable-verifier.ts`):**
   - Extrai requisitos de `metadata.expectedDeliverables`, `metadata.deliverables`, `result.files` e linhas declaradas `DELIVERABLE:`/`ENTREGÁVEL:`.
   - Resolve caminhos relativos contra `workingDirectory` validado ou `allowedRoots[0]`.
   - Aplica dupla checagem via `PathValidator`: primeiro com `allowNonExistent: true` para capturar `outside_allowed_roots`, `symlink_escape` e `protected_path` (`access_denied`) ou sintaxe/byte NUL (`invalid_path`), depois com `allowNonExistent: false` para distinguir arquivo ausente (`missing`).
   - Aciona `PermissionManager.enforce(agentId, { type: 'file_read', resource })`.
   - Nunca executa arquivos; transmite via `createReadStream` para computar SHA-256 (até `maxHashBytes`, padrão 50 MB), detecta arquivos temporários (`.tmp`, `.part`, `.crdownload`, `.swp`, `.swo`, `.bak`, `~$`), tamanho mínimo, tipo (`file`/`directory`) e extensão esperada.
2. **Runner de Validações (`validation-runner.ts`):**
   - Política fechada com 10 IDs permitidos (`doc_check`, `config_check`, `node_check`, `tsc_typecheck`, `eslint_check`, `prettier_check`, `vitest_run`, `python_py_compile`, `pytest_run`, `maven_test`). Qualquer comando arbitrário injetado é bloqueado imediatamente (`status: 'denied'`) e auditado em `audit_logs`.
   - **`shell: false` obrigatório** em todos os spawns; ferramentas JS locais (`tsc`, `eslint`, `prettier`, `vitest`) rodam diretamente via `process.execPath`.
   - **`cwd` validado por `PathValidator`**; ambiente filho filtrado por `createSanitizedValidationEnv()` removendo `KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH|APIKEY`; logs/saídas truncados em 32 KB e sanitizados com `sanitizeForLogging()`.
   - **Permissão e aprovação:** chama `PermissionManager.enforce(agentId, { type: 'command_exec', resource: commandId, args })`; quando `approvalRequired` inclui `command_exec`, aciona `ApprovalManager.request()`. No Electron (`src/main/index.ts`), apenas verificadores passivos (`doc_check`, `config_check`) são liberados no perfil padrão; qualquer executor externo requer aprovação humana ou perfil explícito.
   - **Limitação explícita de sandbox:** no Windows atual sem Job Objects/AppContainer para subprocessos filhos de testes, o isolamento baseia-se em allowlist de executáveis, `shell: false`, validação de diretórios e saneamento de ambiente, conforme documentado em `validation-runner.ts` e nas ADRs vigentes (não simulamos sandbox de kernel inexistente).

---

## 7. Testes Automatizados e 8. Tabela Consolidada de Validações

| Validação | Tipo | Resultado | Evidência |
|---|---|---|---|
| Teste unitário | Automatizado | **Aprovado** (`11 arquivos, 68/68 testes`) | `npm.cmd test` (`vitest run`: `utils.test.ts` 19, `security.test.ts` 11, `database.test.ts` 3, `observability.test.ts` 3, `adapters.test.ts` 4, `hermes-adapter.test.ts` 6, `codex-adapter.test.ts` 4, `local-llm.test.ts` 5, `contract-compliance.test.ts` 2, `orchestration.test.ts` 3, `qa-and-resilience.test.ts` 8) |
| Teste de integração | Automatizado | **Aprovado** | `orchestration.test.ts` + `qa-and-resilience.test.ts` integrando `OrchestratorEngine` + `AdapterRegistry` + `PermissionManager` + `ApprovalManager` + `MansionDatabase` |
| Smoke test LM Studio | Real | **Aprovado** | `LMStudioAdapter` em `127.0.0.1:1234` com `nvidia/nemotron-3-nano-4b` (`967ms`) e `gemma-4-e4b-uncensored-hauhaucs-aggressive` (`1906ms`) |
| Hermes Gateway | Real | **Aprovado** | `Hermes Agent v0.23.4` (`APIServerAdapter` em `127.0.0.1:18642`): `GET /health` ok, `/v1/capabilities` ok, `POST /v1/runs` + SSE `/v1/runs/{id}/events` operacionais |
| Worker Hermes | Real | **Aprovado** | `HermesAdapter` executando tool real (`tool_start: 2`, `tool_complete: 2`, `write_file`) criando `calc.js` (348B) e `README.md` (491B) em `18679ms` |
| Worker Codex | Real | **Bloqueado (Quota Externa)** | `codex-cli 0.162.0-alpha.17.2`: `healthCheck` OK (`3 models`), `thread/start` OK, `turn/start` bloqueado pelo servidor remoto (`You’ve hit your usage limit... try again at Dec 13th, 2026 1:17 PM`) |
| Verificação de entregáveis | Automatizado + Real | **Aprovado** | `qa-and-resilience.test.ts` (positivos, traversal, `mklink /J` junction escape, `.tmp`, vazio, NUL, `PermissionManager`) + validação real no E2E de `calc.js` e `README.md` com SHA-256 |
| Testes por entrega | Automatizado + Real | **Aprovado** | `qa-and-resilience.test.ts` (`node_check`, `doc_check`, `config_check`, bloqueio de injeção `cmd.exe /c`, `PermissionManager`/`ApprovalManager`, `inconclusive -> waiting_approval`) + execução real no E2E (`node_check` exit 0 `76ms`, `doc_check` exit 0 `1ms`) |
| E2E multiagente | Real | **Parcialmente Aprovado (Hermes + LM Studio OK; 2º worker externo bloqueado por quota Codex)** | Fluxo completo Hermes Supervisora (`plannerSource: 'hermes'`) -> Worker `LMStudioAdapter` -> Execução individual `HermesAdapter` com injeção de saída -> QA `F09-QA-003` + `F09-QA-004` + SQLite (`50.6s`, `189` eventos, `100%` trace envelope). Faltou segundo worker *não-Hermes* devido a quota do Codex e ausência de Ollama no host. |

*Checks estáticos adicionais:* `npm.cmd run build:main`, `npm.cmd run typecheck`, `npm.cmd run lint` (`--max-warnings 0`), `npm.cmd run format:check` e `npm.cmd run build` (Electron/Vite) todos aprovados após a última edição de código.

---

## 9. Evidências do E2E Real Executado

- **Configuração real usada:** `Hermes Agent v0.23.4` (`F:\Hermes\hermes-agent\gateway\platforms\api_server.py` em `127.0.0.1:18642` com chave efêmera em memória, usando `F:\Hermes\config.yaml`) + `LM Studio` (`127.0.0.1:1234`, modelo `gemma-4-e4b-uncensored-hauhaucs-aggressive`, `--context-length 65536`) + `codex.exe` (`codex-cli 0.162.0-alpha.17.2`) + workspace temporário isolado dentro de `D:\Github\AI MANSION` (removido ao término) + SQLite real.
- **Planejamento real da Hermes (`plannerSource: "hermes"`):**
  - *Objetivo:* `"Criar módulo calc.js e documentação README.md"`.
  - *Etapa 1 (`0c4004d6-a5bc-4dff-b768-a1504f492013`, `assignee: "lmstudio"`):* `"Gerar Código JavaScript de Soma"` — concluída em `1906ms` (`runId: f200681f-ca6b-4490-968f-7f2776e94e59`, `sessionId: dd5085a5-85c6-4a47-96aa-434b7e9b7240`), retornando função JavaScript `soma(a, b)`.
  - *Etapa 2 (`bf7bdf53-3169-4102-9dde-ce2c0dc77295`, `assignee: "hermes"`, `dependencies: ["0c4004d6-..."]`):* `"Criar Arquivos calc.js e README.md"` — concluída em `18679ms` (`runId: 67d4e679-8888-46f1-8660-461d5d75c501`, `sessionId: c446af5c-0414-4554-9ba4-9a386ca82c24`), utilizando tools reais (`tool_start: 2`, `tool_complete: 2`) e criando ambos os arquivos no disco.
- **Verificações e Testes Pós-Entrega no E2E:**
  - `calc.js`: `valid`, `348` bytes, `.js`, SHA-256 `b84cdfe3bcbe7dc4004e095e5a40566d59ae0f2c6bed2d8fc7b2520fcd89abc5`.
  - `README.md`: `valid`, `491` bytes, `.md`, SHA-256 `c2d2ef7144804ef14ee6ab0cea95f902332a1dcb8592965e9cf1b7a78cdfdb07`.
  - `node_check`: `passed` (`exitCode: 0`, `76ms`).
  - `doc_check`: `passed` (`exitCode: 0`, `1ms`).
  - `qaDecision`: `"approved"`.
- **Observabilidade e Persistência no E2E:**
  - `durationMs`: `50613ms`.
  - `executionCount`: `3` (2 concluídas + 1 tentativa real contra `codex` que falhou por quota).
  - `messageCount`: `6` mensagens registradas na tabela `orchestration_messages`.
  - `validationCount`: `2` execuções registradas na tabela `orchestration_validations`.
  - `auditLogCount`: `12` entradas gravadas em `audit_logs`.
  - `streamedEventCount`: `189` eventos emitidos (`100%` contendo `sessionId`, `runId` e `sequence`).

---

## 10. Testes de Resiliência Validados

Cobertura automatizada em `qa-and-resilience.test.ts` + `orchestration.test.ts`:

- **Hermes Gateway indisponível / erro de planejamento:** fallback determinístico explícito (`plannerSource: 'capability_fallback'`) executando workers saudáveis.
- **Desconexão / falha de worker no meio do stream:** falha da execução, histórico preservado e propagação de bloqueio (`blockedByDependency`) para tarefas dependentes sem execução prematura.
- **Timeout e cancelamento em voo:** encerramento via `cancelTurn()` no adaptador e `AbortController` no runner de validação.
- **Aprovação humana recusada (`ApprovalManager`):** bloqueio da validação pós-entrega (`status: 'denied'`) e não-conclusão da tarefa.
- **Arquivo obrigatório ausente, vazio, `.tmp`, extensão incorreta ou erro de sintaxe:** impedem aprovação automática, disparam retry dentro do limite (`maxRevisions`) e encerram em `failed` após esgotamento.
- **Resultado inconclusivo (`maven_test` sem `pom.xml`):** retido em `waiting_approval` (`qaDecision: 'inconclusive'`, `success: false`), jamais promovido a aprovado.
- **Crash recovery após reinicialização:** `recoverInterruptedOrchestrations()` reconcilia tarefas/execuções em andamento para `failed` e marca `recoveredFromCrash = true` para distinção visual na UI.

---

## 11. Limitações Ambientais e 12/13. Problemas Encontrados, Corrigidos e Pendentes

### Problemas encontrados e corrigidos durante este ciclo
1. **Janela de contexto inicial do LM Studio vs compressão auxiliar do Hermes (`8,192 < 64,000`):** na primeira execução E2E real, o modelo `gemma-4-e4b-uncensored-hauhaucs-aggressive` subiu com 8K de contexto padrão e o Hermes falhou com erro explícito de compressão auxiliar. Carregar com `--context-length 65536` resolveu e permitiu execução completa da Hermes.
2. **`os.tmpdir()` no Windows dentro de `%USERPROFILE%\AppData`:** o `PathValidator` bloqueou corretamente tentativas de leitura sob `%USERPROFILE%\AppData` por ser diretório protegido; testes e workspaces temporários do projeto devem usar subdiretórios autorizados sob a raiz do workspace.
3. **Condicional de cancelamento pós-QA (`orchestrator-engine.ts`):** corrigida verificação pós-validação utilizando `valAbort.signal.aborted` + estado persistido no banco, zerando warnings do ESLint.
4. **Aprovação obrigatória de `command_exec` no `PermissionManager`:** confirmado que mesmo comandos na allowlist passam pelo `ApprovalManager` quando `command_exec` está em `approvalRequired`, garantindo controle humano para execução de testes.

### Pendências ainda abertas
- **Segundo worker externo não-Hermes em produção:** aguarda liberação de quota do usuário no `Codex` (ou instalação local do `Ollama`) para comprovar execução simultânea entre Hermes + 2 workers externos distintos sem reutilizar Hermes como segundo executante.

---

## 14. Commits e 15. Estado Final

- **Base inicial desta etapa:** `207da4f`.
- **Commit de código QA / Hardening / UI:** `448ced1` (`feat: add Bloco H deliverable QA verification, allowlisted validation runner, and UI visual states`).
- **Commit de documentação e validação:** commit subsequente registrando `docs/Progress/progresso.md` e este relatório em `origin/master`.
- **Estado final das lacunas:** `F09-QA-003` (`[x]`), `F09-QA-004` (`[x]`), UI/Observabilidade/Resiliência (`[x]`), E2E Hermes+LM Studio (`[x]`), E2E multi-worker externo adicional (`[ ]` — bloqueado por quota do Codex / ausência de Ollama).
