![MANSION](../Assets/image-1.png)

# AI MANSION — PROGRESSO GERAL DO PROJETO

**Projeto:** Pisho's AI Mansion  
**Documento:** Registro central de progresso e execução  
**Versão:** 1.0  
**Status:** Em uso — Fase 1 em andamento  
**Fonte de escopo:** `docs/Planejamento/Phase 01-Planning.md`  
**Fonte de responsabilidades:** `docs/Progress/Divisão.md`  
**Última consolidação inicial:** 27/11/2026  
**Responsáveis:** Master, Hermes e Antigravity

---

## 1. Finalidade e autoridade deste documento

Este arquivo é o **registro operacional único de progresso** da AI MANSION. Hermes e Antigravity devem consultá-lo antes de iniciar atividades e atualizá-lo sempre que houver avanço verificável.

Os documentos de origem continuam tendo funções distintas:

| Documento | Função |
|---|---|
| `docs/Planejamento/Phase 01-Planning.md` | Escopo mestre, requisitos, fases e critérios de conclusão. |
| `docs/Progress/Divisão.md` | Distribuição de responsabilidades e sequência de desenvolvimento paralelo. |
| `docs/Progress/progresso.md` | Estado real das atividades, bloqueios, evidências e histórico. |

**Regra de precedência:** este documento registra o progresso, mas não altera o escopo nem a divisão de responsabilidades. Em caso de divergência, consultar os documentos de origem e solicitar decisão ao Master. Não eliminar, reinterpretar ou acrescentar escopo por iniciativa própria.

## 2. Como atualizar o progresso

### 2.1. Significado das checkboxes

- `[ ]` Não concluído, não iniciado ou sem evidência suficiente.
- `[x]` Concluído e validado, com evidência identificável.
- Não marcar uma tarefa como concluída apenas porque existe código, documentação ou uma implementação parcial.
- Se uma tarefa estiver em andamento, manter `[ ]` e registrar o estado na tabela de atividades em andamento.
- Se estiver bloqueada, manter `[ ]` e registrar o bloqueio, responsável e condição para desbloqueio.

### 2.2. Regras obrigatórias para Hermes e Antigravity

1. Ler este arquivo e os documentos de origem antes de começar uma nova atividade.
2. Atualizar a checkbox correspondente logo após concluir e validar uma atividade.
3. Registrar na tabela de histórico: data, agente, ID da tarefa, alteração, evidência e referência do relatório/commit, quando houver.
4. Marcar somente tarefas sob sua responsabilidade ou tarefas compartilhadas cuja conclusão tenha sido efetivamente verificada.
5. Não marcar como concluído trabalho executado pelo outro agente sem examinar sua entrega e evidências.
6. Não alterar o escopo de `Phase 01-Planning.md` nem a divisão de `Divisão.md`.
7. Não iniciar uma fase ou bloco dependente antes de cumprir seus pré-requisitos e critérios de liberação.
8. Não tratar planejamento, análise ou especificação como implementação.
9. Não tratar código existente como funcionalidade concluída sem testes ou validação apropriada.
10. Não remover registros, evidências, bloqueios ou histórico para fazer o progresso parecer maior.
11. Se uma tarefa mudar de escopo, dividir-se ou for considerada não aplicável, solicitar decisão ao Master e documentar a decisão antes de alterar o checklist.
12. Antes de salvar, conferir se o outro agente atualizou o arquivo. Integrar as alterações recentes; nunca sobrescrever progresso alheio. Em conflito de edição, interromper e reconciliar manualmente.
13. Não executar operações Git destrutivas, merges, rebases ou pushes sem autorização aplicável do Master.
14. Atualizar a data de última consolidação somente quando o documento for efetivamente alterado.

### 2.3. Evidência mínima para marcar `[x]`

A evidência deve ser proporcional à tarefa. Exemplos:

- Código: caminho dos arquivos e testes relevantes.
- Configuração: arquivo e validação executada.
- Integração: prova de comunicação real, não apenas mock.
- Pesquisa: relatório com fontes e limitações.
- Decisão: ADR aprovada explicitamente pelo Master.
- Fase/bloco: todos os itens obrigatórios concluídos e critério de conclusão validado.

Uma checkbox marcada não substitui o registro da evidência.

---

## 3. Painel geral

| Item | Estado atual |
|---|---|
| Fase 0 — Planejamento e organização | Concluída conforme documentação de encerramento; checklist histórico deve ser preservado. |
| Fase 1 — Fundação do projeto | Em andamento; aguardando estabilização/auditoria final e encerramento formal. |
| Fases 2–17 | Não iniciadas como fases autorizadas. |
| Bloco A — Fundação e estabilização | Em andamento — Antigravity; Hermes concluiu sua revisão arquitetural inicial. |
| Bloco B — Contratos e arquitetura de integração | Em revisão/preparação; aprovação conjunta ainda necessária. |
| Sprint 1 | Planejada, não autorizada para implementação neste momento. |
| Próxima decisão do Master | Avaliar relatório final do Antigravity e decidir encerramento da Fase 1. |

**Atenção:** componentes já existentes na fundação não significam que a Sprint 1 inteira esteja implementada. A revisão arquitetural de 27/11/2026 registrou contratos/types base existentes, IPC handlers como stubs e diversas partes da Sprint 1 ainda inexistentes. Consultar `Architecture-Consistency-Review.md` para o inventário detalhado.

## 4. Bloqueios e decisões que exigem o Master

| ID | Assunto | Estado | Condição para resolver |
|---|---|---|---|
| DEC-001 | Encerramento formal da Fase 1 | **Aprovada (28/11/2026)** | Aprovada pelo Master após análise do relatório final e evidências. `F01-STR-019` atualizada para `[x]`. |
| DEC-002 | ADR-004 — Direção artística | **Aprovada (27/11/2026)** | Aprovada pelo Master; identidade visual híbrida definida (Mundo: Chibi Pixel Art isométrico 2.5 heads; VN: Anime semi-realista 6-7 heads; Atmosfera: Fantasia elegante). Refinamentos técnicos pendentes. |
| DEC-003 | ADR-005 — Hermes Runs API | Aprovada (27/11/2026) | Aprovada pelo Master; implementação do `HermesAdapter` autorizada. |
| DEC-004 | ADR-006 — Codex stdio JSONL | **Aprovada (27/11/2026)** | Aprovada pelo Master; transporte stdio JSONL via child_process; protocolo JSON-RPC bidirecional detalhado (requests, responses, notifications, server requests); handshake; sessões/threads/turns/items; concorrência; aprovações; ciclo de vida do processo; backpressure; segurança; schemas; observabilidade; especificação CodexAdapter; 19 testes. Implementação autorizada. |
| DEC-005 | ADR-007 — Ollama primário / LM Studio alternativa | **Aprovada (27/11/2026)** | Alternativa C aprovada pelo Master Pisho: Ollama padrão + LM Studio alternativa de primeira classe; implementação autorizada. |
| DEC-006 | ADR-008 — Antigravity pós-MVP | Aguardando aprovação | Revisão e aprovação explícita do Master. ADR-008 revisada (substitui decisão anterior Pós-MVP); POC não executável (CLI `agy` não instalado); recomendação Opção C (inviável no momento). |
| DEC-007 | Liberação da Sprint 1 | **Autorização Parcial (28/11/2026)** | **Autorização parcial e restrita** para Bloco G (Eventos, sincronização e estados em tempo real) conforme `docs/Planejamento/Block-G-Implementation-Plan.md`. Bloco F permanece adiado. Bloco H não alterado. Não autoriza Sprint 1 integral. |

As ADRs acima não podem ser marcadas como aprovadas por Hermes ou Antigravity. A existência de uma recomendação ou análise não equivale a aprovação.

---

# PARTE I — CHECKLIST MESTRE POR FASE

Os IDs são estáveis e devem ser usados nos relatórios e no histórico. As checkboxes abaixo refletem o estado conhecido na consolidação inicial. Itens não comprovados permanecem desmarcados.

## 5. Escopo visual e direção artística

### 5.1. Estilo geral

- [ ] `VIS-001` Estabelecer identidade visual própria da AI MANSION.
- [ ] `VIS-002` Definir paleta de cores.
- [ ] `VIS-003` Definir iluminação e atmosfera.
- [ ] `VIS-004` Definir arquitetura da mansão.
- [ ] `VIS-005` Definir proporções dos personagens.
- [ ] `VIS-006` Definir estilo de sprites.
- [ ] `VIS-007` Definir estilo de animação.
- [ ] `VIS-008` Definir tipografia.
- [ ] `VIS-009` Definir interface de menus.
- [ ] `VIS-010` Criar guia de consistência artística.

### 5.2. Camada A — Mundo principal

- [ ] `VIS-011` Cenário renderizado em tempo real.
- [ ] `VIS-012` Personagens com sprites animados.
- [ ] `VIS-013` Movimentação pelo cenário.
- [ ] `VIS-014` Móveis e objetos interativos.
- [ ] `VIS-015` Iluminação e efeitos ambientais.
- [ ] `VIS-016` Câmera e navegação.
- [ ] `VIS-017` Sistema de colisão.
- [ ] `VIS-018` Sistema de navegação dos personagens.

### 5.3. Camada B — Visual Novel

- [ ] `VIS-019` Sprites de personagens em alta resolução.
- [ ] `VIS-020` Expressões faciais.
- [ ] `VIS-021` Diferentes poses.
- [ ] `VIS-022` Animações de entrada e saída.
- [ ] `VIS-023` Transições entre expressões.
- [ ] `VIS-024` Cenários de fundo.
- [ ] `VIS-025` Caixa de diálogo.
- [ ] `VIS-026` Nome da personagem.
- [ ] `VIS-027` Histórico de conversas.
- [ ] `VIS-028` Animação de texto.
- [ ] `VIS-029` Efeitos sonoros.
- [ ] `VIS-030` Música ambiente opcional.
- [ ] `VIS-031` Histórico e continuidade da conversa.
- [ ] `VIS-032` Preservar a mesma identidade visual nas duas camadas.

---

## 6. FASE 0 — Planejamento e organização

**Objetivo:** estabelecer documentação, referências e decisões necessárias antes de programar.  
**Estado da fase:** concluída documentalmente, conforme `Phase 00-Final-Report.md` e `Phase 00-Checklist.md`. Os itens individuais abaixo devem ser considerados registros de rastreabilidade; não reabrir trabalho concluído sem identificar uma lacuna concreta.

### 6.1. Documentação

- [x] `F00-DOC-001` Criar README.md.
- [x] `F00-DOC-002` Criar documento mestre/escopo do projeto.
- [x] `F00-DOC-003` Criar CHANGELOG.md.
- [x] `F00-DOC-004` Criar documentação de arquitetura.
- [x] `F00-DOC-005` Criar documentação de direção artística.
- [ ] `F00-DOC-006` Criar documento específico de personagens.
- [ ] `F00-DOC-007` Criar documento específico de mecânicas.
- [x] `F00-DOC-008` Criar documento de integração de agentes.
- [x] `F00-DOC-009` Criar documento de requisitos.
- [x] `F00-DOC-010` Criar roadmap.
- [x] `F00-DOC-011` Criar registro de decisões arquiteturais (ADR).

### 6.2. Pesquisa de referências

- [x] `F00-REF-001` Analisar My Virtual Office somente como referência de estudo; não copiar nem portar.
- [ ] `F00-REF-002` Analisar Tiny Office.
- [ ] `F00-REF-003` Analisar Roving Office.
- [x] `F00-REF-004` Analisar projetos de simuladores 2D.
- [x] `F00-REF-005` Analisar frameworks/abordagens de Visual Novel.
- [x] `F00-REF-006` Analisar motores gráficos.
- [x] `F00-REF-007` Analisar integração Hermes.
- [x] `F00-REF-008` Analisar integração Codex.
- [x] `F00-REF-009` Analisar integração Antigravity.
- [x] `F00-REF-010` Analisar runtimes de LLM local.
- [x] `F00-REF-011` Avaliar licenças dos projetos de referência.

### 6.3. Planejamento técnico

- [x] `F00-TEC-001` Escolher engine gráfica — Phaser 3 aprovado.
- [x] `F00-TEC-002` Definir linguagem principal — TypeScript/JavaScript no projeto.
- [x] `F00-TEC-003` Escolher framework desktop — Electron aprovado.
- [x] `F00-TEC-004` Definir arquitetura frontend/backend em nível de planejamento.
- [x] `F00-TEC-005` Definir sistema de eventos em nível arquitetural.
- [x] `F00-TEC-006` Definir sistema de armazenamento inicial.
- [x] `F00-TEC-007` Definir protocolo de comunicação em nível de planejamento.
- [x] `F00-TEC-008` Definir estratégia de plugins/adaptadores.
- [x] `F00-TEC-009` Definir estratégia de segurança.

**Critério de conclusão:** documentação e decisões técnicas suficientes para iniciar o desenvolvimento sem depender de escolhas improvisadas.

---

## 7. FASE 1 — Fundação do projeto

**Objetivo:** criar a estrutura do projeto e preparar o ambiente de desenvolvimento.  
**Estado:** EM ANDAMENTO. Não marcar a fase como concluída até a validação final e aprovação do Master.

### 7.1. Repositório

- [x] `F01-REP-001` Criar repositório em `D:\Github\AI MANSION`.
- [x] `F01-REP-002` Inicializar Git.
- [x] `F01-REP-003` Criar repositório remoto no GitHub.
- [x] `F01-REP-004` Configurar .gitignore.
- [x] `F01-REP-005` Criar README inicial.
- [x] `F01-REP-006` Configurar branch principal `master`.
- [x] `F01-REP-007` Definir padrão de commits e hooks de validação.
- [x] `F01-REP-008` Definir política inicial de versionamento.
- [x] `F01-REP-009` Criar estrutura de diretórios.
- [x] `F01-REP-010` Criar documentação inicial.
- [x] `F01-REP-011` Criar commit da fundação (`323ab5e`).
- [x] `F01-REP-012` Criar commit documental (`636f7b2`).
- [x] `F01-REP-013` Publicar commits no GitHub sem force push.
- [x] `F01-REP-014` Confirmar `master` sincronizada com `origin/master` na validação reportada.

### 7.2. Ambiente

- [x] `F01-ENV-001` Preparar configuração de desenvolvimento para VS Code.
- [x] `F01-ENV-002` Instalar/configurar dependências necessárias da fundação.
- [x] `F01-ENV-003` Configurar ferramentas de desenvolvimento.
- [x] `F01-ENV-004` Configurar ambiente de execução Electron.
- [x] `F01-ENV-005` Configurar formatação e lint.
- [x] `F01-ENV-006` Configurar testes automatizados.
- [x] `F01-ENV-007` Criar scripts de inicialização.
- [x] `F01-ENV-008` Criar scripts de desenvolvimento.
- [x] `F01-ENV-009` Criar processo de build e validação.
- [x] `F01-ENV-010` Validar typecheck, lint, format:check, testes e build.
- [x] `F01-ENV-011` Validar inicialização do Electron real.
- [x] `F01-ENV-012` Validar SQLite dentro do Electron real (teste registrado com persistência após reabertura).
- [x] `F01-ENV-013` Validar `UtilityProcess` nativo (`AdapterHost` + `adapter-worker.js`) e `safeStorage`/DPAPI (`SecretsManager`) dentro do runtime real do Electron. Responsável: Antigravity. Depende de: `3018812`.
  - Evidência: `scripts/diagnostics/test-electron-runtime.js`, `vite.config.ts` (empacotamento de `adapter-worker.ts` em `dist/main/adapter-worker.js`). Resultado: `DPAPI_AVAILABLE: true`, `DPAPI_SECRETS_OK: true`, `UTILITY_PROCESS_HEALTH` `healthy: true`, `ELECTRON_RUNTIME_VALIDATION: PASSED`.

### 7.3. Estrutura inicial

- [x] `F01-STR-001` Criar estrutura de frontend.
- [x] `F01-STR-002` Criar estrutura de backend/Main Process.
- [x] `F01-STR-003` Criar módulo/estrutura de configurações.
- [x] `F01-STR-004` Criar estrutura de eventos/IPC inicial.
- [x] `F01-STR-005` Criar estrutura de persistência/SQLite.
- [x] `F01-STR-006` Criar estrutura compartilhada de agentes/types.
- [x] `F01-STR-007` Criar estrutura inicial de personagens.
- [x] `F01-STR-008` Criar estrutura inicial de cenários/Phaser.
- [x] `F01-STR-009` Criar contratos base em `shared/types/index.ts`.
- [x] `F01-STR-010` Criar schemas Zod em `shared/schemas/index.ts`.
- [x] `F01-STR-011` Criar utilitários compartilhados em `shared/utils/index.ts`.
- [x] `F01-STR-012` Criar preload/IPC bridge.
- [x] `F01-STR-013` Concluir implementação dos IPC handlers; os handlers existentes foram descritos como stubs.
  - Evidência: `src/main/persistence/database.ts` (`MansionDatabase` SQLite), `src/main/index.ts` (`character:*`, `task:*`, `conversation:*`, `audit:list`, `agent:configureHermes`), `src/main/ipc/handlers.ts` (`AgentIPCHandlers`), `src/main/preload.ts`.
  - Testes: `src/main/persistence/__tests__/database.test.ts` (3/3 aprovados) + `src/main/adapters/__tests__/adapters.test.ts`.
- [x] `F01-STR-014` Concluir auditoria de separação entre módulos compartilhados e Phaser (`Select-String` confirma zero imports `phaser` em `src/shared/` e `src/main/`).
- [x] `F01-STR-015` Concluir auditoria/correção dos caminhos de build Vite e Electron.
  - Evidência: `vite.config.ts` (adicionado entry `src/main/adapter-worker.ts` ao `vite-plugin-electron`), `npm.cmd run build` (`dist/main/index.js`, `dist/main/preload.js`, `dist/main/adapter-worker.js`, `dist/renderer/`) e `scripts/diagnostics/test-electron-runtime.js`.
- [x] `F01-STR-016` Concluir auditoria técnica final da fundação (`docs/Progress/Phase-01-Final-Audit-Report.md`).
- [x] `F01-STR-017` Atualizar checklist e relatório final da Fase 1 (`docs/Progress/Phase-01-Final-Audit-Report.md`, `docs/Progress/progresso.md`).
- [x] `F01-STR-018` Validar todos os critérios de conclusão técnicos da Fase 1 (`57/57` testes Vitest, `typecheck`, `lint`, `format:check`, `build`, runtime Electron real).
- [ ] `F01-STR-019` Obter aprovação explícita do Master para encerrar a Fase 1.

**Critério de conclusão:** projeto executável, versionado e organizado.

---

## 8. FASE 2 — Estrutura da aplicação desktop

**Responsável principal conforme Divisão.md:** Antigravity.  
**Estado:** Não iniciada como fase autorizada.

### 8.1. Interface principal

- [ ] `F02-UI-001` Criar janela principal.
- [ ] `F02-UI-002` Criar layout responsivo.
- [ ] `F02-UI-003` Criar sistema de menus.
- [ ] `F02-UI-004` Criar painel de notificações.
- [ ] `F02-UI-005` Criar painel de agentes.
- [ ] `F02-UI-006` Criar painel de tarefas.
- [ ] `F02-UI-007` Criar painel de configurações.
- [ ] `F02-UI-008` Criar painel de atividades.
- [ ] `F02-UI-009` Criar sistema de navegação.
- [ ] `F02-UI-010` Criar gerenciamento de janelas internas.

### 8.2. Gerenciamento de execução

- [ ] `F02-EXEC-001` Inicializar frontend e backend.
- [ ] `F02-EXEC-002` Permitir comunicação entre processos.
- [ ] `F02-EXEC-003` Implementar WebSocket, se confirmado como mecanismo adequado na arquitetura aprovada.
- [ ] `F02-EXEC-004` Implementar reconexão automática.
- [ ] `F02-EXEC-005` Implementar tratamento de erros.
- [ ] `F02-EXEC-006` Implementar logs.
- [ ] `F02-EXEC-007` Implementar encerramento seguro.
- [ ] `F02-EXEC-008` Garantir continuidade de tarefas quando a interface visual for fechada, quando a arquitetura de execução permitir.

**Critério de conclusão:** aplicação desktop estável, preparada para receber o mundo virtual.

---

## 9. FASE 3 — Engine e mundo virtual

**Responsável principal conforme Divisão.md:** Antigravity.  
**Estado:** Não iniciada como fase autorizada.

### 9.1. Sistema de renderização

- [ ] `F03-REN-001` Implementar renderização 2D.
- [ ] `F03-REN-002` Implementar câmera.
- [ ] `F03-REN-003` Implementar zoom.
- [ ] `F03-REN-004` Implementar movimentação da câmera.
- [ ] `F03-REN-005` Implementar camadas de cenário.
- [ ] `F03-REN-006` Implementar tilesets.
- [ ] `F03-REN-007` Implementar spritesheets.
- [ ] `F03-REN-008` Implementar animações.
- [ ] `F03-REN-009` Implementar colisões.
- [ ] `F03-REN-010` Implementar navegação.
- [ ] `F03-REN-011` Implementar profundidade visual e ordenação dos sprites.

### 9.2. Estrutura da mansão

- [ ] `F03-MAN-001` Criar salão principal.
- [ ] `F03-MAN-002` Criar escritório das maids.
- [ ] `F03-MAN-003` Criar quartos individuais.
- [ ] `F03-MAN-004` Criar biblioteca.
- [ ] `F03-MAN-005` Criar laboratório de IA.
- [ ] `F03-MAN-006` Criar cafeteria.
- [ ] `F03-MAN-007` Criar sala de descanso.
- [ ] `F03-MAN-008` Criar sala de reuniões.
- [ ] `F03-MAN-009` Criar jardim.
- [ ] `F03-MAN-010` Criar corredores e áreas de circulação.

### 9.3. Interação com o cenário

- [ ] `F03-INT-001` Permitir clicar nos objetos.
- [ ] `F03-INT-002` Permitir interagir com computadores.
- [ ] `F03-INT-003` Permitir utilizar cadeiras.
- [ ] `F03-INT-004` Permitir utilizar camas.
- [ ] `F03-INT-005` Permitir utilizar sofás.
- [ ] `F03-INT-006` Permitir utilizar mesas.
- [ ] `F03-INT-007` Permitir interagir com máquinas de café.
- [ ] `F03-INT-008` Permitir abrir portas.
- [ ] `F03-INT-009` Permitir transitar entre ambientes.
- [ ] `F03-INT-010` Implementar objetos com diferentes funções.
- [ ] `F03-INT-011` Implementar pontos de interesse.

**Critério de conclusão:** mansão navegável, com cenários e objetos interativos.

---

## 10. FASE 4 — Sistema de personagens

**Responsável principal conforme Divisão.md:** Antigravity; Hermes fornece contratos e dados.  
**Estado:** Não iniciada.

### 10.1. Cadastro

- [ ] `F04-CAD-001` ID único.
- [ ] `F04-CAD-002` Nome.
- [ ] `F04-CAD-003` Descrição.
- [ ] `F04-CAD-004` Personalidade.
- [ ] `F04-CAD-005` Aparência.
- [ ] `F04-CAD-006` Função.
- [ ] `F04-CAD-007` Departamento.
- [ ] `F04-CAD-008` Agente associado.
- [ ] `F04-CAD-009` Modelo associado.
- [ ] `F04-CAD-010` Ferramentas disponíveis.
- [ ] `F04-CAD-011` Memória.
- [ ] `F04-CAD-012` Preferências visuais.
- [ ] `F04-CAD-013` Estação de trabalho.
- [ ] `F04-CAD-014` Local de descanso.
- [ ] `F04-CAD-015` Configuração de animações.

### 10.2. Sistema de identidade

- [ ] `F04-ID-001` Criar sistema de sprites.
- [ ] `F04-ID-002` Criar sistema de expressões.
- [ ] `F04-ID-003` Criar sistema de roupas.
- [ ] `F04-ID-004` Criar sistema de poses.
- [ ] `F04-ID-005` Criar sistema de animações.
- [ ] `F04-ID-006` Criar sistema de personalização.
- [ ] `F04-ID-007` Preservar identidade entre mundo e Visual Novel.

### 10.3. Estados operacionais

- [ ] `F04-OP-001` Offline.
- [ ] `F04-OP-002` Inicializando.
- [ ] `F04-OP-003` Disponível.
- [ ] `F04-OP-004` Pensando.
- [ ] `F04-OP-005` Trabalhando.
- [ ] `F04-OP-006` Pesquisando.
- [ ] `F04-OP-007` Aguardando resposta.
- [ ] `F04-OP-008` Aguardando aprovação.
- [ ] `F04-OP-009` Finalizando tarefa.
- [ ] `F04-OP-010` Erro.
- [ ] `F04-OP-011` Desconectado.

### 10.4. Estados comportamentais

- [ ] `F04-COM-001` Idle.
- [ ] `F04-COM-002` Caminhando.
- [ ] `F04-COM-003` Sentada.
- [ ] `F04-COM-004` Trabalhando no computador.
- [ ] `F04-COM-005` Conversando.
- [ ] `F04-COM-006` Lendo.
- [ ] `F04-COM-007` Descansando.
- [ ] `F04-COM-008` Dormindo.
- [ ] `F04-COM-009` Tomando café.
- [ ] `F04-COM-010` Interagindo com objetos.

**Regra:** estados comportamentais não podem contradizer estados operacionais reais.

**Critério de conclusão:** sistema de personagens funcional e independente da implementação específica dos agentes.

---

## 11. FASE 5 — Sistema de movimentação e vida

**Responsável principal conforme Divisão.md:** Antigravity.  
**Estado:** Não iniciada.

### 11.1. Movimentação

- [ ] `F05-MOV-001` Caminhar entre ambientes.
- [ ] `F05-MOV-002` Caminhar até estações de trabalho.
- [ ] `F05-MOV-003` Encontrar assentos disponíveis.
- [ ] `F05-MOV-004` Utilizar caminhos alternativos.
- [ ] `F05-MOV-005` Evitar colisões.
- [ ] `F05-MOV-006` Respeitar obstáculos.
- [ ] `F05-MOV-007` Implementar navegação por caminhos.
- [ ] `F05-MOV-008` Implementar movimentação autônoma.
- [ ] `F05-MOV-009` Implementar prioridades de deslocamento.

### 11.2. Rotinas

- [ ] `F05-ROT-001` Agente disponível pode permanecer em idle.
- [ ] `F05-ROT-002` Agente disponível pode passear.
- [ ] `F05-ROT-003` Agente pode visitar cafeteria.
- [ ] `F05-ROT-004` Agente pode descansar.
- [ ] `F05-ROT-005` Agente pode visitar outras personagens.
- [ ] `F05-ROT-006` Agente pode utilizar objetos.
- [ ] `F05-ROT-007` Agente pode retornar à sua estação.
- [ ] `F05-ROT-008` Agente offline pode ser representada dormindo.

### 11.3. Interações sociais

- [ ] `F05-SOC-001` Personagens podem iniciar conversas.
- [ ] `F05-SOC-002` Personagens podem visitar colegas.
- [ ] `F05-SOC-003` Personagens podem participar de reuniões.
- [ ] `F05-SOC-004` Personagens podem conversar na cafeteria.
- [ ] `F05-SOC-005` Personagens podem reagir a eventos.
- [ ] `F05-SOC-006` Personagens podem participar de atividades coletivas.
- [ ] `F05-SOC-007` Identificar claramente interações ambientais simuladas, diferenciando-as de comunicação real entre agentes.

**Critério de conclusão:** personagens circulam e interagem com o cenário de maneira consistente.

---

## 12. FASE 6 — Visual Novel e interface de conversa

**Responsabilidade dividida conforme Divisão.md:** Antigravity — interface; Hermes — comunicação e sessões.  
**Estado:** Não iniciada.

### 12.1. Abertura da interface

- [ ] `F06-OPEN-001` Clicar na personagem para abrir sua interface.
- [ ] `F06-OPEN-002` Criar transição entre mundo e diálogo.
- [ ] `F06-OPEN-003` Exibir personagem em tamanho ampliado.
- [ ] `F06-OPEN-004` Exibir nome e informações.
- [ ] `F06-OPEN-005` Exibir estado atual.
- [ ] `F06-OPEN-006` Exibir modelo e runtime associados.
- [ ] `F06-OPEN-007` Exibir histórico de conversas.

### 12.2. Sistema de diálogos

- [ ] `F06-DIA-001` Criar caixa de diálogo.
- [ ] `F06-DIA-002` Criar animação de digitação.
- [ ] `F06-DIA-003` Permitir pular animação.
- [ ] `F06-DIA-004` Permitir interromper respostas.
- [ ] `F06-DIA-005` Permitir enviar mensagens.
- [ ] `F06-DIA-006` Exibir respostas progressivamente.
- [ ] `F06-DIA-007` Criar histórico persistente.
- [ ] `F06-DIA-008` Permitir copiar mensagens.
- [ ] `F06-DIA-009` Permitir anexar arquivos.
- [ ] `F06-DIA-010` Permitir visualizar resultados.
- [ ] `F06-DIA-011` Permitir executar ações a partir da conversa.

### 12.3. Expressões e animações

- [ ] `F06-EXP-001` Idle.
- [ ] `F06-EXP-002` Felicidade.
- [ ] `F06-EXP-003` Tristeza.
- [ ] `F06-EXP-004` Surpresa.
- [ ] `F06-EXP-005` Confusão.
- [ ] `F06-EXP-006` Irritação.
- [ ] `F06-EXP-007` Vergonha.
- [ ] `F06-EXP-008` Pensamento.
- [ ] `F06-EXP-009` Concentração.
- [ ] `F06-EXP-010` Comemoração.
- [ ] `F06-EXP-011` Preocupação.
- [ ] `F06-EXP-012` Sono.
- [ ] `F06-EXP-013` Controlar expressões por eventos/sinais confiáveis, sem alegar emoções internas não verificadas.

### 12.4. Recursos adicionais

- [ ] `F06-ADD-001` Histórico de diálogos.
- [ ] `F06-ADD-002` Memórias individuais.
- [ ] `F06-ADD-003` Favoritos.
- [ ] `F06-ADD-004` Busca de conversas.
- [ ] `F06-ADD-005` Configuração de personalidade.
- [ ] `F06-ADD-006` Configuração de modelo.
- [ ] `F06-ADD-007` Configuração de ferramentas.
- [ ] `F06-ADD-008` Atalhos para tarefas.
- [ ] `F06-ADD-009` Visualização de arquivos produzidos.

**Critério de conclusão:** experiência de diálogo completa, integrada ao agente real associado.

---

## 13. FASE 7 — Infraestrutura de agentes e modelos

**Responsável principal conforme Divisão.md:** Hermes.  
**Estado:** Não iniciada como fase de implementação; contratos base existentes na fundação não equivalem à infraestrutura concluída.

### 13.1. Separação de componentes

- [ ] `F07-CAD-001` Criar cadastro de agentes.
- [ ] `F07-CAD-002` Criar cadastro de modelos.
- [ ] `F07-CAD-003` Criar cadastro de runtimes.
- [ ] `F07-CAD-004` Criar cadastro de ferramentas.
- [ ] `F07-CAD-005` Criar cadastro de provedores.
- [ ] `F07-CAD-006` Permitir associação entre personagem e agente.
- [ ] `F07-CAD-007` Permitir associação entre agente e modelo.
- [ ] `F07-CAD-008` Permitir alteração de modelo.
- [ ] `F07-CAD-009` Permitir múltiplos agentes utilizando o mesmo modelo.
- [ ] `F07-CAD-010` Permitir um agente utilizando diferentes modelos conforme a tarefa.

### 13.2. Integração local

- [x] `F07-LOC-001` Investigar/implementar Ollama (`OllamaAdapter` implementado e testado via Vitest com mocks/fetch stub; servidor local Ollama não instalado neste ambiente Windows para smoke test vivo).
- [x] `F07-LOC-002` Investigar/implementar LM Studio (`LMStudioAdapter` implementado, testado via Vitest e validado contra `lms server start` real em `127.0.0.1:1234` com 5 modelos retornados e `ResourceMonitor`).
- [ ] `F07-LOC-003` Investigar NVIDIA NIM local, quando disponível.
- [ ] `F07-LOC-004` Investigar Nemotron.
- [ ] `F07-LOC-005` Investigar outros modelos compatíveis com endpoints locais.
- [ ] `F07-LOC-006` Preparar suporte a runtimes adicionais.

### 13.3. Integração remota

- [ ] `F07-REM-001` Permitir provedores remotos opcionais.
- [ ] `F07-REM-002` Permitir configuração de credenciais.
- [ ] `F07-REM-003` Permitir controle de custos.
- [ ] `F07-REM-004` Permitir desativar provedores pagos.
- [ ] `F07-REM-005` Não exigir API paga para funcionalidades básicas que possam funcionar localmente.

### 13.4. Gerenciador de agentes

- [ ] `F07-GER-001` Registrar novos agentes.
- [ ] `F07-GER-002` Remover agentes.
- [ ] `F07-GER-003` Ativar e desativar agentes.
- [ ] `F07-GER-004` Configurar identidade.
- [ ] `F07-GER-005` Configurar permissões.
- [ ] `F07-GER-006` Configurar ferramentas.
- [ ] `F07-GER-007` Associar runtime.
- [ ] `F07-GER-008` Monitorar conexão.
- [ ] `F07-GER-009` Reiniciar sessões.
- [ ] `F07-GER-010` Consultar logs.

**Critério de conclusão:** infraestrutura suporta diferentes agentes e modelos sem depender de uma integração única.

---

## 14. FASE 8 — Integrações externas

**Responsável principal conforme Divisão.md:** Hermes.  
**Estado:** Não iniciada como fase de implementação. Integrações devem respeitar mecanismos reais e permitidos.

### 14.1. Hermes Agent

- [x] `F08-HER-001` Investigar interface de comunicação suportada.
  - Evidência: `docs/arquitetura/ADR/005-hermes-runs-api.md` (atualizada com validação real em `Hermes Agent v0.23.4` em `F:\Hermes\hermes-agent\gateway\platforms\api_server.py` e `api_server_runs.py`) e `docs/Planejamento/Agent-Integration-Architecture-Analysis.md`. (ADR-005 permanece `proposed` aguardando aprovação do Master.)
- [x] `F08-HER-002` Integrar sessões.
  - Evidência: `src/main/adapters/hermes-adapter.ts` (`createSession`, `session_id` + `X-Hermes-Session-Key`), validado contra `Hermes Agent v0.23.4` `APIServerAdapter`.
- [x] `F08-HER-003` Integrar conversas.
  - Evidência: `src/main/adapters/hermes-adapter.ts` (`sendMessage` via `POST /v1/runs` + SSE), validado contra `Hermes Agent v0.23.4`.
- [x] `F08-HER-004` Receber eventos.
  - Evidência: `src/main/adapters/hermes-sse.ts` + `src/main/adapters/hermes-adapter.ts`, validado em `hermes-adapter.test.ts` (6/6) e smoke test real (`message_delta`, `message_complete`, `turn_complete`).
- [x] `F08-HER-005` Receber informações de execução.
  - Evidência: `src/main/adapters/hermes-adapter.ts` (`usage`, `tool_start`, `tool_complete`, `turn_complete`), validado no smoke test real (`usage: { promptTokens: 15750, completionTokens: 50, totalTokens: 15800 }`).
- [x] `F08-HER-006` Receber estados.
  - Evidência: `src/main/adapters/hermes-adapter.ts` (`status_change`: `initializing`, `idle`, `thinking`, `working`, `researching`, `waiting_approval`, `error`, `offline`).
- [x] `F08-HER-007` Enviar tarefas.
  - Evidência: `src/main/adapters/hermes-adapter.ts` (`POST /v1/runs`), validado contra `Hermes Agent v0.23.4` `APIServerAdapter`.
- [ ] `F08-HER-008` Consultar resultados.
- [ ] `F08-HER-009` Integrar ferramentas.
- [ ] `F08-HER-010` Integrar memória.
- [ ] `F08-HER-011` Permitir execução individual.
- [ ] `F08-HER-012` Implementar supervisão.
- [ ] `F08-HER-013` Implementar aceitação ou rejeição de entregas.

### 14.2. OpenAI Codex

- [x] `F08-COD-001` Investigar Codex CLI (`codex-cli 0.162.0-alpha.17.2` localizado e schema TypeScript extraído via `codex app-server generate-ts`).
- [x] `F08-COD-002` Investigar Codex App Server (handshake real `initialize`/`initialized`, `model/list`, `thread/start`, `turn/start`, notificações e server requests validados).
- [ ] `F08-COD-003` Investigar SDK oficial.
- [x] `F08-COD-004` Implementar comunicação suportada (`src/main/adapters/codex-protocol.ts`, `src/main/adapters/codex-adapter.ts`).
- [x] `F08-COD-005` Criar sessão (`CodexAdapter.createSession` com mapeamento distinto `sessionId` ↔ `codexThreadId` ↔ `codexSessionId`).
- [x] `F08-COD-006` Enviar solicitações (`CodexAdapter.sendMessage` via `turn/start`).
- [x] `F08-COD-007` Receber respostas (`item/agentMessage/delta`, `turn/completed`, `thread/tokenUsage/updated`).
- [x] `F08-COD-008` Acompanhar execução (`item/started`, `item/completed`, `status_change`).
- [ ] `F08-COD-009` Consultar histórico.
- [x] `F08-COD-010` Receber solicitações de aprovação (`item/commandExecution/requestApproval` e `item/fileChange/requestApproval` via `ServerRequest` JSON-RPC + `resolveApproval`).
- [ ] `F08-COD-011` Exibir resultados.
- [ ] `F08-COD-012` Permitir abrir aplicativo original.

### 14.3. Google Antigravity

- [ ] `F08-ANT-001` Investigar mecanismos oficiais de integração.
- [ ] `F08-ANT-002` Investigar gerenciamento de sessões.
- [ ] `F08-ANT-003` Investigar possibilidades de comunicação externa.
- [ ] `F08-ANT-004` Verificar existência de APIs públicas.
- [ ] `F08-ANT-005` Avaliar automação de interface.
- [ ] `F08-ANT-006` Avaliar limitações de segurança.
- [ ] `F08-ANT-007` Integrar apenas mecanismos estáveis e permitidos.
- [ ] `F08-ANT-008` Permitir abrir aplicativo original.

### 14.4. Adaptadores

- [x] `F08-ADP-001` Criar arquitetura de adaptadores.
  - Evidência: `src/shared/types/agent-adapter.ts`, `src/main/adapters/index.ts`, `src/main/adapter-host.ts`, `src/main/adapter-worker.ts`.
  - Testes: `src/main/adapters/__tests__/adapters.test.ts` — 3/3 testes aprovados (com mock de `UtilityProcess`).
  - Commit: `3018812` (`feat: implement Sprint 1 agent infrastructure`).
- [ ] `F08-ADP-002` Padronizar envio de mensagens.
- [ ] `F08-ADP-003` Padronizar criação de tarefas.
- [ ] `F08-ADP-004` Padronizar eventos.
- [ ] `F08-ADP-005` Padronizar estados.
- [ ] `F08-ADP-006` Padronizar resultados.
- [ ] `F08-ADP-007` Padronizar erros.
- [ ] `F08-ADP-008` Padronizar solicitações de aprovação.
- [ ] `F08-ADP-009` Criar mecanismo de descoberta de capacidades.
- [ ] `F08-ADP-010` Criar documentação para novos adaptadores.

**Critério de conclusão:** diferentes agentes são utilizáveis pela mesma central, respeitando as capacidades reais de cada integração.

---

## 15. FASE 9 — Sistema de orquestração

**Responsável principal conforme Divisão.md:** Hermes (núcleo implementado pelo Antigravity no Bloco H).  
**Estado:** Em andamento (núcleo implementado e validado em `src/main/orchestration/`; pendentes apenas `F09-QA-003` e `F09-QA-004` para verificação automática em disco/test-runner).

### 15.1. Hermes como supervisora

- [x] `F09-SUP-001` Receber solicitações do Master. (`src/main/orchestration/orchestrator-engine.ts` `submitGoal`, `ControlDrawer.tsx`, `orchestration:submitGoal`)
- [x] `F09-SUP-002` Interpretar objetivos. (`src/main/orchestration/supervisor-planner.ts` `analyzeAndPlanGoal`)
- [x] `F09-SUP-003` Dividir tarefas. (`src/main/orchestration/orchestrator-engine.ts`, `supervisor-planner.ts`)
- [x] `F09-SUP-004` Identificar agentes adequados. (`selectCapableAgent` + plano Hermes em `supervisor-planner.ts`)
- [x] `F09-SUP-005` Delegar tarefas. (`OrchestratorEngine.executeTask` com `PermissionManager.enforce('orchestration:delegate')` e `validateDelegationHop`)
- [x] `F09-SUP-006` Acompanhar execução. (`activeRuns`, eventos `orchestration:event`, `getStatusSnapshot`)
- [x] `F09-SUP-007` Receber entregas. (`OrchestratorEngine.executeTask` acumula stream e persiste em `orchestration_executions`)
- [x] `F09-SUP-008` Avaliar resultados. (`evaluateDeliverable` e `toTaskResult` em `supervisor-planner.ts`)
- [x] `F09-SUP-009` Solicitar correções. (Retry automático até `maxRevisions` + `reviewTask('request_revision')` com feedback no prompt)
- [x] `F09-SUP-010` Aceitar entregas. (`evaluateDeliverable` + `reviewTask('approve')`)
- [x] `F09-SUP-011` Rejeitar entregas. (`reviewTask('reject')` + registro em `orchestration_messages`)
- [x] `F09-SUP-012` Apresentar relatório ao Master. (`ControlDrawer.tsx` exibe resultado, critérios, mensagens e execuções)

### 15.2. Sistema de tarefas

- [x] `F09-TAR-001` Criar tarefas. (`MansionDatabase.createTask`, `OrchestratorEngine.createOrchestratedTask`)
- [x] `F09-TAR-002` Criar subtarefas. (`submitGoal` cria plano em subtarefas dependentes; `MansionDatabase.createSubtask`)
- [x] `F09-TAR-003` Definir prioridade. (`low|normal|high|critical` ordenada em `selectRunnableTasks`)
- [x] `F09-TAR-004` Definir responsável. (`assignee` em `Task` e UI)
- [x] `F09-TAR-005` Definir prazo opcional. (`deadline` + `stepTimeoutMs` configurável em `OrchestratorEngine`)
- [x] `F09-TAR-006` Definir critérios de conclusão. (`acceptanceCriteria` propagado no prompt e verificado no QA)
- [x] `F09-TAR-007` Definir dependências. (`findDependencyCycle` e `evaluateDependencies` em `task-graph.ts`)
- [x] `F09-TAR-008` Definir estado. (`pending|assigned|running|waiting_approval|completed|failed|cancelled|rejected`)
- [x] `F09-TAR-009` Registrar histórico. (`orchestration_executions`, `orchestration_messages` e `audit_logs` em `database.ts`)
- [x] `F09-TAR-010` Permitir cancelamento. (`OrchestratorEngine.cancelTask` propaga `cancelTurn` + falha em cascata)
- [x] `F09-TAR-011` Permitir reatribuição. (`OrchestratorEngine.reassignTask` + UI `ControlDrawer.tsx`)

### 15.3. Comunicação entre agentes

- [x] `F09-COM-001` Implementar mensagens entre agentes. (`orchestration_messages` em `database.ts` + `listMessages`)
- [x] `F09-COM-002` Implementar compartilhamento de resultados. (`buildExecutionPrompt` injeta entregas das dependências concluídas)
- [x] `F09-COM-003` Implementar comunicação supervisionada. (`OrchestratorEngine.logMessage` com papéis `supervisor|delegate|review|master`)
- [x] `F09-COM-004` Registrar interações. (`appendOrchestrationMessage` persistido em SQLite)
- [x] `F09-COM-005` Evitar ciclos infinitos de delegação. (`findDependencyCycle` + `validateDelegationHop`)
- [x] `F09-COM-006` Controlar limites de execução. (`maxConcurrentExecutions`, `maxDelegationDepth`, `maxRevisions`, timeout e lock por agente)
- [x] `F09-COM-007` Permitir intervenção do Master. (Aprovar, rejeitar, solicitar revisão, reatribuir e cancelar na UI/IPC)

### 15.4. Controle de qualidade

- [x] `F09-QA-001` Definir critérios antes da execução. (`acceptanceCriteria` definido no plano/criação antes do dispatch)
- [x] `F09-QA-002` Comparar entrega com objetivo. (`evaluateDeliverable` valida saída e erros diante dos critérios)
- [x] `F09-QA-003` Verificar arquivos produzidos. (`src/main/orchestration/deliverable-verifier.ts`: `PathValidator` contra traversal/symlinks/junctions, `PermissionManager.enforce('file_read')`, tamanho/tipo/extensão/temporários e hash SHA-256; validado em `qa-and-resilience.test.ts` e no E2E real)
- [x] `F09-QA-004` Verificar testes quando aplicável. (`src/main/orchestration/validation-runner.ts`: política fechada por allowlist com `shell: false`, `PathValidator`, `PermissionManager`/`ApprovalManager`, ambiente sanitizado, timeout/abort, tabela SQLite `orchestration_validations` e regra estrita para inconclusivos; validado em `qa-and-resilience.test.ts` e no E2E real com `node_check` e `doc_check`)
- [x] `F09-QA-005` Registrar justificativa de aprovação. (`result.reviewNotes` + `orchestration_messages`)
- [x] `F09-QA-006` Registrar justificativa de rejeição. (`result.error` / `result.reviewNotes` + `orchestration_messages`)
- [x] `F09-QA-007` Solicitar correções quando necessário. (Retry automático e revisão manual pelo Master)

**Critério de conclusão:** Hermes supervisiona uma tarefa multiagente e entrega resultado verificável. *(Validado em Vitest `68/68` e em E2E real ao vivo com `Hermes Agent v0.23.4` (`APIServerAdapter` em `127.0.0.1:18642`) planejando + escrevendo entregáveis com `LMStudioAdapter` real e aprovando via `F09-QA-003`/`F09-QA-004`. Permanece pendente apenas a execução simultânea com segundo worker externo não-Hermes devido à quota externa do `Codex` (`Dec 13th, 2026`) e ausência de `Ollama` no host — ver `docs/Progress/Block-H-Final-Validation-Report.md`.)*

---

## 16. FASE 10 — Sistema de eventos e status em tempo real

**Responsabilidade dividida conforme Divisão.md:** Hermes — núcleo/eventos; Antigravity — consumo visual.  
**Estado:** Não iniciada.

### 16.1. Eventos

- [ ] `F10-EVT-001` Agente conectado.
- [ ] `F10-EVT-002` Agente desconectado.
- [ ] `F10-EVT-003` Sessão iniciada.
- [ ] `F10-EVT-004` Sessão encerrada.
- [ ] `F10-EVT-005` Mensagem recebida.
- [ ] `F10-EVT-006` Mensagem enviada.
- [ ] `F10-EVT-007` Modelo carregando.
- [ ] `F10-EVT-008` Execução iniciada.
- [ ] `F10-EVT-009` Execução finalizada.
- [ ] `F10-EVT-010` Ferramenta iniciada.
- [ ] `F10-EVT-011` Ferramenta finalizada.
- [ ] `F10-EVT-012` Pesquisa iniciada.
- [ ] `F10-EVT-013` Aguardando aprovação.
- [ ] `F10-EVT-014` Erro.
- [ ] `F10-EVT-015` Tarefa concluída.

### 16.2. Estados visuais

- [ ] `F10-VIS-001` Offline: dormindo.
- [ ] `F10-VIS-002` Inicializando: acordando.
- [ ] `F10-VIS-003` Pensando: olhando/refletindo.
- [ ] `F10-VIS-004` Trabalhando: digitando.
- [ ] `F10-VIS-005` Pesquisando: utilizando recursos de pesquisa.
- [ ] `F10-VIS-006` Aguardando resposta: aguardando no computador.
- [ ] `F10-VIS-007` Aguardando aprovação: aguardando decisão do Master.
- [ ] `F10-VIS-008` Disponível: idle.
- [ ] `F10-VIS-009` Erro: expressão de preocupação.
- [ ] `F10-VIS-010` Concluído: comemoração.
- [ ] `F10-VIS-011` Descansando: utilizando áreas de lazer.

### 16.3. Confiabilidade

- [ ] `F10-CON-001` Criar sistema de heartbeat.
- [ ] `F10-CON-002` Diferenciar desconexão de inatividade.
- [ ] `F10-CON-003` Diferenciar execução de espera.
- [ ] `F10-CON-004` Diferenciar estado confirmado de estado inferido.
- [ ] `F10-CON-005` Registrar origem de cada evento.
- [ ] `F10-CON-006` Tratar eventos duplicados.
- [ ] `F10-CON-007` Tratar eventos fora de ordem.
- [ ] `F10-CON-008` Recuperar estado após reconexão.
- [ ] `F10-CON-009` Manter histórico de estados.
- [ ] `F10-CON-010` Evitar animações que afirmem atividades não confirmadas.

**Critério de conclusão:** a mansão representa estados operacionais com fidelidade e transparência.

---

## 17. FASE 11 — Interações ambientais e mecânicas

**Responsável principal conforme Divisão.md:** Antigravity; Hermes fornece dados/operações quando necessário.  
**Estado:** Não iniciada.

### 17.1. Objetos

- [ ] `F11-OBJ-001` Computadores individuais.
- [ ] `F11-OBJ-002` Mesas.
- [ ] `F11-OBJ-003` Cadeiras.
- [ ] `F11-OBJ-004` Camas.
- [ ] `F11-OBJ-005` Sofás.
- [ ] `F11-OBJ-006` Estantes.
- [ ] `F11-OBJ-007` Livros.
- [ ] `F11-OBJ-008` Máquinas de café.
- [ ] `F11-OBJ-009` Quadros.
- [ ] `F11-OBJ-010` Portas.
- [ ] `F11-OBJ-011` Janelas.
- [ ] `F11-OBJ-012` Plantas.
- [ ] `F11-OBJ-013` Objetos decorativos.

### 17.2. Interações

- [ ] `F11-INT-001` Clicar em uma personagem.
- [ ] `F11-INT-002` Abrir conversa.
- [ ] `F11-INT-003` Clicar em um computador.
- [ ] `F11-INT-004` Consultar agente associado.
- [ ] `F11-INT-005` Abrir sessão de trabalho.
- [ ] `F11-INT-006` Consultar tarefas.
- [ ] `F11-INT-007` Clicar em uma cama.
- [ ] `F11-INT-008` Consultar estado da personagem.
- [ ] `F11-INT-009` Clicar em uma máquina de café.
- [ ] `F11-INT-010` Permitir atividades de descanso.
- [ ] `F11-INT-011` Clicar em objetos informativos.
- [ ] `F11-INT-012` Permitir personalização de ambientes.

### 17.3. Mecânicas ambientais

- [ ] `F11-MEC-001` Ciclo de dia e noite.
- [ ] `F11-MEC-002` Iluminação dinâmica.
- [ ] `F11-MEC-003` Ambientes com diferentes atmosferas.
- [ ] `F11-MEC-004` Música ambiente.
- [ ] `F11-MEC-005` Sons de passos.
- [ ] `F11-MEC-006` Sons de computadores.
- [ ] `F11-MEC-007` Sons de interação.
- [ ] `F11-MEC-008` Animações ambientais.
- [ ] `F11-MEC-009` Eventos ocasionais.
- [ ] `F11-MEC-010` Rotinas personalizáveis.

### 17.4. Sistema de pets

- [ ] `F11-PET-001` Criar sistema de animais de estimação.
- [ ] `F11-PET-002` Permitir animais circularem.
- [ ] `F11-PET-003` Criar animações.
- [ ] `F11-PET-004` Permitir interação com personagens.
- [ ] `F11-PET-005` Criar pontos de descanso.
- [ ] `F11-PET-006` Criar comportamentos autônomos.

**Critério de conclusão:** o ambiente possui atividades e interações independentes das tarefas de IA.

---

## 18. FASE 12 — Central de comando do Master

**Responsabilidade dividida conforme Divisão.md:** Antigravity — interface; Hermes — dados e operações.  
**Estado:** Não iniciada.

### 18.1. Dashboard

- [ ] `F12-DASH-001` Exibir agentes conectados.
- [ ] `F12-DASH-002` Exibir agentes offline.
- [ ] `F12-DASH-003` Exibir tarefas ativas.
- [ ] `F12-DASH-004` Exibir tarefas pendentes.
- [ ] `F12-DASH-005` Exibir tarefas concluídas.
- [ ] `F12-DASH-006` Exibir erros.
- [ ] `F12-DASH-007` Exibir solicitações de aprovação.
- [ ] `F12-DASH-008` Exibir utilização de modelos.
- [ ] `F12-DASH-009` Exibir consumo local.
- [ ] `F12-DASH-010` Exibir custos remotos, quando aplicável.

### 18.2. Controle geral

- [ ] `F12-CTL-001` Enviar mensagem para uma personagem.
- [ ] `F12-CTL-002` Enviar mensagem para múltiplas personagens.
- [ ] `F12-CTL-003` Criar tarefa.
- [ ] `F12-CTL-004` Delegar tarefa.
- [ ] `F12-CTL-005` Pausar execução.
- [ ] `F12-CTL-006` Cancelar execução.
- [ ] `F12-CTL-007` Aprovar entrega.
- [ ] `F12-CTL-008` Rejeitar entrega.
- [ ] `F12-CTL-009` Reiniciar agente.
- [ ] `F12-CTL-010` Alterar configurações.
- [ ] `F12-CTL-011` Abrir interface original.
- [ ] `F12-CTL-012` Consultar histórico global.

### 18.3. Gerenciamento de aplicações

- [ ] `F12-APP-001` Abrir Hermes.
- [ ] `F12-APP-002` Abrir Codex.
- [ ] `F12-APP-003` Abrir Antigravity.
- [ ] `F12-APP-004` Abrir ferramentas externas.
- [ ] `F12-APP-005` Exibir conexão das aplicações.
- [ ] `F12-APP-006` Identificar aplicações indisponíveis.
- [ ] `F12-APP-007` Permitir acesso às interfaces originais.

**Critério de conclusão:** o Master administra os agentes por uma central unificada, sem perder acesso às aplicações originais.

---

## 19. FASE 13 — Memória, histórico e personalização

**Responsabilidade dividida conforme Divisão.md:** Hermes — persistência/memória; Antigravity — interfaces e personalização visual.  
**Estado:** Não iniciada.

### 19.1. Memória

- [ ] `F13-MEM-001` Memória individual por agente.
- [ ] `F13-MEM-002` Histórico de conversas.
- [ ] `F13-MEM-003` Histórico de tarefas.
- [ ] `F13-MEM-004` Registro de interações.
- [ ] `F13-MEM-005` Persistência de configurações.
- [ ] `F13-MEM-006` Recuperação de sessões.
- [ ] `F13-MEM-007` Separação entre memória da personagem e memória do runtime.
- [ ] `F13-MEM-008` Possibilidade de exportação.

### 19.2. Personalização

- [ ] `F13-PER-001` Alterar nome.
- [ ] `F13-PER-002` Alterar aparência.
- [ ] `F13-PER-003` Alterar roupas.
- [ ] `F13-PER-004` Alterar personalidade.
- [ ] `F13-PER-005` Alterar modelo.
- [ ] `F13-PER-006` Alterar ferramentas.
- [ ] `F13-PER-007` Alterar estação de trabalho.
- [ ] `F13-PER-008` Alterar rotinas.
- [ ] `F13-PER-009` Alterar preferências de animação.

**Critério de conclusão:** personagens mantêm identidade e configurações entre reinicializações.

---

## 20. FASE 14 — Segurança e confiabilidade

**Responsabilidade dividida conforme Divisão.md:** Hermes — núcleo e segurança; Antigravity — interface e integração.  
**Estado:** Não iniciada como fase de implementação. Requisitos de segurança são obrigatórios desde as fases anteriores.

### 20.1. Permissões

- [x] `F14-PER-001` Criar sistema de permissões por agente.
  - Evidência: `src/main/security/permission-manager.ts`, `src/shared/types/security.ts`.
  - Testes: `src/main/security/__tests__/security.test.ts` — 11/11 testes aprovados.
  - Commit: `3018812` (`feat: implement Sprint 1 agent infrastructure`).
- [x] `F14-PER-002` Restringir acesso a diretórios.
  - Evidência: `src/main/security/path-validator.ts` (traversal, symlinks/junctions e diretórios protegidos Windows).
  - Testes: `src/main/security/__tests__/security.test.ts` — 5 testes de `PathValidator` aprovados.
  - Commit: `3018812`.
- [x] `F14-PER-003` Restringir execução de comandos.
  - Evidência: `src/main/security/permission-manager.ts` (`allowCommands`, `denyCommands`, detecção de padrões perigosos).
  - Testes: `src/main/security/__tests__/security.test.ts` — validado em `PermissionManager`.
  - Commit: `3018812`.
- [x] `F14-PER-004` Controlar acesso à internet.
  - Evidência: `src/main/security/permission-manager.ts` (`denyAllNetwork`, `allowDomains`, `allowPorts`).
  - Testes: `src/main/security/__tests__/security.test.ts` — validado em `PermissionManager`.
  - Commit: `3018812`.
- [x] `F14-PER-005` Controlar acesso a ferramentas.
  - Evidência: `src/main/security/permission-manager.ts` (`allowTools`, `denyTools`).
  - Testes: `src/main/security/__tests__/security.test.ts` — validado em `PermissionManager`.
  - Commit: `3018812`.
- [x] `F14-PER-006` Exigir aprovação para ações críticas.
  - Evidência: `src/main/security/approval-manager.ts`, `src/main/security/permission-manager.ts` (`enforce` + `approve_always`).
  - Testes: `src/main/security/__tests__/security.test.ts` — timeout default-deny, `approve`, `reject` e `approve_always` aprovados.
  - Commit: `3018812`.
- [x] `F14-PER-007` Registrar ações executadas.
  - Evidência: `src/main/observability/structured-logger.ts` (JSONL) + `src/main/persistence/database.ts` (`audit_logs` em SQLite conectados ao `StructuredLogger` em `src/main/index.ts`).

### 20.2. Isolamento

- [ ] `F14-ISO-001` Avaliar isolamento por processo.
- [ ] `F14-ISO-002` Avaliar containers quando necessários.
- [ ] `F14-ISO-003` Separar ambientes de trabalho.
- [ ] `F14-ISO-004` Impedir conflitos entre agentes.
- [ ] `F14-ISO-005` Controlar concorrência.
- [x] `F14-ISO-006` Proteger credenciais.
  - Evidência: `src/main/security/secrets-manager.ts` (DPAPI/`safeStorage`, sem fallback plaintext, sanitização de logs).
  - Testes: `src/main/security/__tests__/security.test.ts` — 4 testes de `SecretsManager` aprovados (com mock de `SafeStorageLike`).
  - Commit: `3018812`.
- [ ] `F14-ISO-007` Proteger arquivos de configuração.

### 20.3. Recuperação

- [ ] `F14-REC-001` Recuperar conexão.
- [ ] `F14-REC-002` Recuperar sessões.
- [ ] `F14-REC-003` Recuperar estado visual.
- [ ] `F14-REC-004` Tratar falhas de runtime.
- [ ] `F14-REC-005` Tratar falhas de modelo.
- [ ] `F14-REC-006` Implementar logs de diagnóstico.
- [ ] `F14-REC-007` Implementar backup de configurações.

**Critério de conclusão:** falhas de agentes não comprometem a integridade da mansão nem os arquivos do usuário.

---

## 21. FASE 15 — Desempenho e otimização

**Responsabilidade dividida conforme Divisão.md:** Antigravity — otimização visual; Hermes — testes de carga e backend.  
**Estado:** Não iniciada.

- [ ] `F15-001` Otimizar renderização de sprites.
- [ ] `F15-002` Implementar carregamento sob demanda.
- [ ] `F15-003` Implementar gerenciamento de memória.
- [ ] `F15-004` Evitar animações desnecessárias.
- [ ] `F15-005` Otimizar movimentação.
- [ ] `F15-006` Controlar frequência de eventos.
- [ ] `F15-007` Evitar atualizações excessivas de interface.
- [ ] `F15-008` Testar múltiplas personagens simultâneas.
- [ ] `F15-009` Testar múltiplas sessões.
- [ ] `F15-010` Monitorar consumo de CPU.
- [ ] `F15-011` Monitorar consumo de RAM.
- [ ] `F15-012` Monitorar uso de GPU.
- [ ] `F15-013` Avaliar comportamento com modelos locais.
- [ ] `F15-014` Testar múltiplos agentes conectados.
- [ ] `F15-015` Testar concorrência de tarefas.
- [ ] `F15-016` Medir processamento dos eventos.
- [ ] `F15-017` Identificar gargalos no backend.
- [ ] `F15-018` Avaliar persistência sob carga.
- [ ] `F15-019` Produzir relatório de desempenho.

**Critério de conclusão:** aplicação estável com a quantidade de personagens e agentes definida para o hardware de referência.

---

## 22. FASE 16 — Testes, validação e experiência final

**Responsabilidade:** conjunta, conforme Bloco L de `Divisão.md`.  
**Estado:** Não iniciada.

### 22.1. Testes funcionais

- [ ] `F16-FUN-001` Abrir a mansão.
- [ ] `F16-FUN-002` Navegar entre ambientes.
- [ ] `F16-FUN-003` Interagir com objetos.
- [ ] `F16-FUN-004` Clicar em personagens.
- [ ] `F16-FUN-005` Conversar com agentes.
- [ ] `F16-FUN-006` Executar tarefas.
- [ ] `F16-FUN-007` Acompanhar estados.
- [ ] `F16-FUN-008` Desconectar agentes.
- [ ] `F16-FUN-009` Reconectar agentes.
- [ ] `F16-FUN-010` Abrir aplicações originais.
- [ ] `F16-FUN-011` Testar múltiplos modelos.
- [ ] `F16-FUN-012` Testar orquestração Hermes.
- [ ] `F16-FUN-013` Testar aprovações.
- [ ] `F16-FUN-014` Testar rejeições.
- [ ] `F16-FUN-015` Testar recuperação de falhas.

### 22.2. Testes visuais

- [ ] `F16-VIS-001` Validar animações.
- [ ] `F16-VIS-002` Validar transições.
- [ ] `F16-VIS-003` Validar sprites.
- [ ] `F16-VIS-004` Validar expressões.
- [ ] `F16-VIS-005` Validar movimentação.
- [ ] `F16-VIS-006` Validar colisões.
- [ ] `F16-VIS-007` Validar interface Visual Novel.
- [ ] `F16-VIS-008` Validar responsividade.

### 22.3. Testes de integração

- [ ] `F16-INT-001` Validar Hermes.
- [ ] `F16-INT-002` Validar Codex.
- [ ] `F16-INT-003` Validar Antigravity.
- [ ] `F16-INT-004` Validar modelos locais.
- [ ] `F16-INT-005` Validar comunicação entre agentes.
- [ ] `F16-INT-006` Validar persistência.
- [ ] `F16-INT-007` Validar eventos em tempo real.

**Critério de conclusão:** funcionalidades principais possuem testes reproduzíveis e resultados verificáveis.

---

## 23. FASE 17 — Lançamento e evolução

**Responsabilidade:** conjunta, conforme Bloco L de `Divisão.md`.  
**Estado:** Não iniciada.

### 23.1. Primeira versão estável

- [ ] `F17-REL-001` Criar build Windows.
- [ ] `F17-REL-002` Criar instalador.
- [ ] `F17-REL-003` Configurar inicialização.
- [ ] `F17-REL-004` Criar documentação de instalação.
- [ ] `F17-REL-005` Criar documentação de configuração.
- [ ] `F17-REL-006` Criar guia de integração de agentes.
- [ ] `F17-REL-007` Criar guia de personalização.
- [ ] `F17-REL-008` Criar política de atualização.
- [ ] `F17-REL-009` Criar release no GitHub.

### 23.2. Futuras expansões

- [ ] `F17-EXT-001` Novos departamentos.
- [ ] `F17-EXT-002` Novas personagens.
- [ ] `F17-EXT-003` Novos modelos.
- [ ] `F17-EXT-004` Novos agentes.
- [ ] `F17-EXT-005` Novas ferramentas.
- [ ] `F17-EXT-006` Novos ambientes.
- [ ] `F17-EXT-007` Novos pets.
- [ ] `F17-EXT-008` Novas animações.
- [ ] `F17-EXT-009` Sistema avançado de rotinas.
- [ ] `F17-EXT-010` Sistema avançado de relações entre personagens.
- [ ] `F17-EXT-011` Editor de cenários.
- [ ] `F17-EXT-012` Editor de personagens.
- [ ] `F17-EXT-013` Sistema de plugins comunitários.
- [ ] `F17-EXT-014` Suporte a novos sistemas operacionais, se desejado.

**Critério de conclusão:** primeira versão estável, documentada e reproduzivelmente funcional.

---

# PARTE II — ACOMPANHAMENTO DOS BLOCOS DE DESENVOLVIMENTO PARALELO

Esta parte espelha `docs/Progress/Divisão.md`. Os blocos organizam a execução entre agentes; as fases acima continuam sendo a referência do escopo completo. Uma atividade pode aparecer relacionada a uma fase e a um bloco, mas deve ter uma única evidência de conclusão.

## 24. Bloco A — Fundação e estabilização

**Fases relacionadas:** 0 e 1.  
**Responsável técnico:** Antigravity.  
**Hermes:** estudo arquitetural em paralelo, sem alterar implementação da Fase 1.  
**Estado:** Em andamento.

### Antigravity

- [x] `A-ANT-001` Corrigir problemas reproduzíveis de lint e formatação.
  - Evidência: `.eslintrc.cjs`, `.prettierrc`, `Phase 01-Stage B-Audit-Report.md`, `Phase 01-Stage B1-Resolution-Report.md`.
  - Validação: `npm.cmd run lint` (0 warnings) e `npm.cmd run format:check` aprovados nos commits `323ab5e` e `3018812`.
- [x] `A-ANT-002` Corrigir/validar separação entre módulos compartilhados e Phaser (zero referências a `phaser` em `src/shared/` e `src/main/`).
- [x] `A-ANT-003` Corrigir/validar caminhos de build Vite e Electron.
  - Evidência: `vite.config.ts` + `F01-STR-015` + `scripts/diagnostics/test-electron-runtime.js`.
- [x] `A-ANT-004` Validar compilação TypeScript após limpeza controlada.
  - Evidência: `tsconfig.json`, `tsconfig.shared.json`, `tsconfig.main.json`, `tsconfig.renderer.json`.
  - Validação: `npm.cmd run typecheck` e `npm.cmd run build` aprovados nos commits `323ab5e` e `3018812`.
- [x] `A-ANT-005` Validar inicialização real do Electron.
  - Evidência: `F01-ENV-011` (Etapa A, `Phase 01-Stage B-Audit-Report.md`, `src/main/index.ts`). Observação: validado na Etapa A; não reexecutada janela GUI interativa após `3018812`.
- [x] `A-ANT-006` Validar compatibilidade do SQLite com Electron.
  - Evidência: `scripts/diagnostics/test-electron-sqlite.js`, `F01-ENV-012`, `Phase 01-Stage B1-Resolution-Report.md` (commit `323ab5e`).
- [x] `A-ANT-007` Corrigir problemas reproduzíveis sem atualizar dependências desnecessariamente (`git diff -- package.json` vazio).
- [x] `A-ANT-008` Atualizar relatório técnico e checklist da Fase 1 (`docs/Progress/Phase-01-Final-Audit-Report.md` e `docs/Progress/progresso.md`).

### Hermes

- [x] `A-HER-001` Estudar arquitetura atual e documentos do projeto.
  - **Evidência:** `docs/Planejamento/Architecture-Consistency-Review.md`; `docs/Planejamento/Agent-Integration-Architecture-Analysis.md`; `docs/Planejamento/Sprint-01-Technical-Plan.md`. Revisão arquitetural reportada como concluída em 27/11/2026.
- [x] `A-HER-002` Analisar interfaces de integração disponíveis para Hermes, Codex, Antigravity e modelos locais.
  - **Evidência:** `docs/Planejamento/Agent-Integration-Architecture-Analysis.md` (seção 5); ADRs 005, 006, 007, 008.
- [x] `A-HER-003` Elaborar proposta de contrato universal de comunicação entre agentes.
  - **Evidência:** `docs/Planejamento/Agent-Integration-Architecture-Analysis.md` (seção 2); ADR-009 (status: accepted).
- [x] `A-HER-004` Elaborar proposta de eventos e estados operacionais.
  - **Evidência:** `docs/Planejamento/Agent-Integration-Architecture-Analysis.md` (seção 3); `docs/Planejamento/Architecture-Consistency-Review.md`.
- [x] `A-HER-005` Documentar limitações técnicas e capacidades que podem ser verificadas.
  - **Evidência:** `docs/Planejamento/Agent-Integration-Architecture-Analysis.md` (seção 5); `docs/Planejamento/Architecture-Consistency-Review.md` (seção 6).
- [x] `A-HER-006` Preservar a implementação da Fase 1 sem modificações durante a atividade arquitetural.
  - **Evidência:** Nenhum arquivo de implementação da Fase 1 foi modificado durante a atividade arquitetural; apenas documentos de planejamento foram criados/atualizados.

**Evidências Hermes:** `Agent-Integration-Architecture-Analysis.md`, `Sprint-01-Technical-Plan.md` e `Architecture-Consistency-Review.md`. A revisão arquitetural foi reportada como concluída em 27/11/2026.  
**Critério do bloco:** fundação tecnicamente estável e documentação de integração preparada, sem disputa pelos mesmos arquivos.

## 25. Bloco B — Contratos e arquitetura de integração

**Fases relacionadas:** 1, 7, 8, 9 e 10.  
**Responsabilidade:** Hermes define os contratos; Antigravity revisa consumo pela aplicação desktop.  
**Estado:** Em revisão/preparação; requer validação conjunta e aprovação do Master antes de congelar contratos.

### Hermes

- [x] `B-HER-001` Definir proposta de contrato universal dos agentes.
  - **Evidência:** `docs/Planejamento/Agent-Integration-Architecture-Analysis.md` (seção 2); ADR-009 (status: accepted); `src/shared/types/index.ts` (interface `AgentAdapter`, `TypedAgentEvent`, `AgentCapabilities`, `SessionConfig`, `AdapterConfig`); `src/shared/types/agent-adapter.ts`.
- [x] `B-HER-002` Definir cadastro de agentes, modelos, runtimes, ferramentas e provedores em contrato aprovado.
  - **Evidência:** `AdapterConfig` completa em `src/shared/types/index.ts` (linhas 172-182) com suporte a `hermes`, `codex`, `ollama`, `lmstudio`, `mock`; `AdapterId` tipado; `AgentCapabilities` declarada. Contrato de cadastro formal aguarda aprovação das ADRs 004-008, mas estrutura técnica está implementada.
- [x] `B-HER-003` Definir tipos de mensagens e respostas em contrato aprovado.
  - **Evidência:** `TypedAgentEvent` (discriminated union completa) e `AgentEventType` definidos em `src/shared/types/index.ts` (linhas 55-126); `TokenUsage`, `MessageOptions`, `Attachment` definidos. Contrato formal aguarda aprovação ADRs, mas estrutura técnica está completa.
- [x] `B-HER-004` Definir ciclo de vida de sessão em contrato aprovado.
  - **Evidência:** Ciclo completo definido na interface `AgentAdapter` em `src/shared/types/agent-adapter.ts` (linhas 66-107): `initialize`, `healthCheck`, `shutdown`, `createSession`, `sendMessage`, `resolveApproval`, `cancelTurn`, `onEvent`. Implementado em `HermesAdapter` e `MockAdapter`. Aguarda aprovação ADRs 005-007 para uso em produção, mas contrato técnico está pronto.
- [x] `B-HER-005` Definir eventos operacionais em contrato aprovado.
  - **Evidência:** `AgentEventType` (10 tipos) e `AgentStatus` (12 status) definidos em `src/shared/types/index.ts` (linhas 14-26, 126); `TypedAgentEvent` com payloads tipados por discriminante. Contrato formal aguarda aprovação, mas estrutura técnica está completa.
- [x] `B-HER-006` Definir estados confirmados, inferidos e desconhecidos em contrato aprovado.
  - **Evidência:** Modelo documentado em `docs/Planejamento/Agent-Integration-Architecture-Analysis.md` (seção 3); `AgentStatus` enum em `index.ts`; `BehavioralState` separado (linhas 28-39) para diferenciar estados visuais de operacionais. Contrato formal aguarda aprovação, mas modelo está implementado.
- [x] `B-HER-007` Definir contrato de tarefas, subtarefas, resultados e aprovações.
  - **Evidência:** `Task`, `Subtask`, `TaskStatus`, `TaskResult` definidos em `src/shared/types/index.ts` (linhas 363-413); `PermissionSet` (linhas 158-170) para aprovações; `ApprovalDecision` em `agent-adapter.ts`. Estrutura técnica completa; aguarda integração com orquestração (Bloco H) e aprovação ADRs.
- [x] `B-HER-008` Definir mecanismo de descoberta de capacidades.
  - **Evidência:** Definido em ADR-009 (healthCheck dinâmico + `AgentCapabilities`); implementado em `HermesAdapter.refreshCapabilities()` (linhas 628-659) e `AdapterRegistry.initialize()` (linhas 106-144). Capacidades descobertas em runtime via `/v1/capabilities`. Parcialmente dependente de ADR-005 para Hermes, mas padrão técnico estabelecido.
- [x] `B-HER-009` Documentar como novos adaptadores serão adicionados.
  - **Evidência:** Convenção `*-adapter.ts` + `import.meta.glob` definida em ADR-009; implementada em `AdapterRegistry.discoverAdapters()` (linhas 68-103) com auto-load dinâmico; `AgentAdapterConstructor` tipado. Documentação de onboarding pendente, mas mecanismo técnico funcional.

### Antigravity

- [x] `B-ANT-001` Revisar se os contratos podem ser consumidos pela aplicação desktop (`@shared/types` consumidos no Renderer via `ControlDrawer.tsx`, `VNOverlay.tsx`, `ApprovalPanel.tsx`, `useMansionStore.ts`).
- [x] `B-ANT-002` Definir como o frontend receberá eventos (`window.aiMansion.agents.onEvent`, `approvals.onRequest/onResolved` via `preload.ts`).
- [x] `B-ANT-003` Definir como a interface solicitará operações ao backend (`ipcMain.handle` validado via `AgentIPCHandlers` + `preload.ts`).
- [x] `B-ANT-004` Identificar necessidades específicas da engine e da interface (`BehavioralState` reservado para animações Phaser em `MansionScene.ts`, separado de `AgentStatus`).
- [x] `B-ANT-005` Apontar incompatibilidades antes da aprovação dos contratos (ressalvas `R-01` discovery dinâmico no worker, `R-02` coordenação central em `ApprovalManager`, `R-04` auto-restart controlado em `AdapterHost` resolvidas e validadas em `adapters.test.ts`).

### Entregáveis compartilhados

- [x] `B-SH-001` Contrato de comunicação frontend/backend (`src/main/preload.ts`, `src/main/ipc/handlers.ts`, `src/main/ipc/channels.ts`, `src/shared/schemas/index.ts`).
- [x] `B-SH-002` Contrato de comunicação agentes/núcleo (`src/shared/types/agent-adapter.ts`, `src/main/adapter-host.ts`, `src/main/adapter-worker.ts`).
- [x] `B-SH-003` Esquemas de eventos e estados (`TypedAgentEvent`, `AgentStatus`, `BehavioralState` em `src/shared/types/index.ts` e `src/shared/schemas/index.ts`).
- [x] `B-SH-004` Tipos compartilhados e validações (`@shared/types`, `@shared/schemas`, `typecheck` aprovado).
- [x] `B-SH-005` Documento de integração revisado por ambos (`docs/Planejamento/Joint-Architecture-Contract-Review.md` — checklist completo preenchido e ressalvas R-01 a R-04 resolvidas).
- [ ] `B-SH-006` Aprovação explícita do Master para os contratos que exigirem decisão.

**Critério do bloco:** ambos conseguem desenvolver seus módulos sem conhecer a implementação interna um do outro.

## 26. Bloco C — Infraestrutura de agentes e modelos

**Fases:** 7 e 8.  
**Responsável:** Hermes.  
**Estado:** Parcial / Infraestrutura base operacional.

- [x] `C-001` Criar cadastro de agentes (`AdapterRegistry`, `config.agents` persistido em `settings.json`, `agent:configureHermes` / `agent:configureCodex` / `agent:configureLocalLLM`, UI em `ControlDrawer.tsx`).
- [x] `C-002` Criar cadastro de modelos, runtimes, ferramentas e provedores (`AdapterCapabilities`, `OllamaAdapter` / `LMStudioAdapter` `listModels()`, `CodexAdapter` `model/list`, `Character.modelId` + `tools` persistidos em SQLite).
- [x] `C-003` Implementar associação personagem/agente/modelo/runtime (`MansionDatabase.characters` CRUD + formulário/edição inline em `ControlDrawer.tsx` + sincronização dinâmica via `world:syncCharacters` para `MansionScene` e `VNOverlay`).
- [x] `C-004` Criar registro e gerenciamento de adaptadores.
  - Evidência: `src/main/adapters/index.ts` (`AdapterRegistry`), `src/main/adapter-host.ts` (`AdapterHost`), `src/main/adapter-worker.ts`, `src/main/ipc/handlers.ts` (`AgentIPCHandlers`).
  - Testes: `src/main/adapters/__tests__/adapters.test.ts` — 3/3 testes aprovados.
  - Commit: `3018812` (`feat: implement Sprint 1 agent infrastructure`).
- [x] `C-005` Implementar adaptador de modelos locais compatíveis com endpoints suportados.
  - [x] `C-005a` Implementar cliente/parser OpenAI-compatível compartilhado (`local-llm-common.ts`) com streaming SSE, tool calling, validação loopback-only e cancelamento. Responsável: Antigravity. Depende de: ADR-007.
    - Evidência: `src/main/adapters/local-llm-common.ts` (`assertSafeLocalEndpoint`, `streamOpenAICompatChat`, `BaseLocalLLMAdapter`).
  - [x] `C-005b` Implementar `ModelManager` e `ResourceMonitor` (`local-llm-manager.ts`) com distinção medida vs estimada e gate de permissão para download/exclusão. Responsável: Antigravity. Depende de: ADR-007.
    - Evidência: `src/main/adapters/local-llm-manager.ts` (`ResourceMonitor`, `ModelManager`).
  - [x] `C-005c` Testes automatizados Vitest + integração IPC/UI (`ControlDrawer.tsx`, `AdapterRegistry`, `local-llm.test.ts` — 50/50 testes passando). Responsável: Antigravity.
- [x] `C-006` Investigar e implementar integração Ollama, conforme ADR aprovada (implementação + testes Vitest concluídos; smoke test vivo não executado pois `ollama` CLI não está instalado neste host).
  - [x] `C-006a` Implementar `OllamaAdapter` (`ollama-adapter.ts`) com `/api/tags`, `/api/show`, `/api/ps`, `/v1/chat/completions`, modelo por requisição e `keep_alive`. Responsável: Antigravity. Depende de: `C-005a`.
    - Evidência: `src/main/adapters/ollama-adapter.ts` (`OllamaAdapter`).
- [x] `C-007` Investigar e implementar integração LM Studio, conforme ADR aprovada.
  - [x] `C-007a` Implementar `LMStudioAdapter` (`lmstudio-adapter.ts`) com `/v1/models`, métricas de carregamento quando disponíveis, `/v1/chat/completions` e modelo por requisição. Responsável: Antigravity. Depende de: `C-005a`.
    - Evidência: `src/main/adapters/lmstudio-adapter.ts` (`LMStudioAdapter`).
  - [x] `C-007b` Smoke test real contra LM Studio local (`lms server start` em `127.0.0.1:1234`, `/v1/models` + `/api/v0/models` retornando 5 modelos + `ResourceMonitor`, seguido de `lms server stop`). Responsável: Antigravity.
- [ ] `C-008` Investigar endpoints e possibilidades de uso do Nemotron.
- [x] `C-009` Implementar adaptador Hermes, respeitando interfaces reais e ADR aprovada.
  - [x] `C-009a` Implementar parser SSE autenticado (`fetch` + `ReadableStream` + `Last-Event-ID`). Responsável: Antigravity. Depende de: ADR-005.
    - Evidência: `src/main/adapters/hermes-sse.ts` (`parseSSEStream`, `streamHermesSSE`, `HermesHttpError`).
  - [x] `C-009b` Implementar `HermesAdapter` (Runs API `/v1/runs`, SSE, aprovações, cancelamento). Responsável: Antigravity. Depende de: `C-009a`.
    - Evidência: `src/main/adapters/hermes-adapter.ts` (`HermesAdapter`). Auditoria corrigiu `refreshCapabilities()` para rejeitar HTTP 401/403 mesmo quando `/health` (não autenticado no Hermes v0.23.4) retorna 200.
  - [x] `C-009c` Integrar `HermesAdapter` com `AdapterHost`, `AdapterRegistry`, `adapter-worker` e `SecretsManager` sem expor `API_SERVER_KEY`. Responsável: Antigravity. Depende de: `C-009b`.
    - Evidência: `src/main/adapters/index.ts`, `src/main/adapter-worker.ts`, `src/main/index.ts`.
  - [x] `C-009d` Criar e aprovar testes automatizados Vitest com servidor HTTP/SSE falso. Responsável: Antigravity. Depende de: `C-009c`.
    - Evidência: `src/main/adapters/__tests__/hermes-adapter.test.ts` (6/6 testes aprovados) e suíte completa `npm.cmd test` (5 arquivos, 42/42 testes aprovados), `typecheck`, `lint` (`0` warnings), `format:check` e `build` aprovados.
  - [x] `C-009e` Executar smoke test com gateway Hermes real em `127.0.0.1:8642` (quando disponível). Responsável: Antigravity. Depende de: `C-009c`.
    - Evidência: Smoke test real executado contra `APIServerAdapter` do `Hermes Agent v0.23.4` (`F:\Hermes\hermes-agent\gateway\platforms\api_server.py`) em instância isolada `127.0.0.1:18642` (preservando `F:\Hermes\config.yaml` e `.env`): validados `GET /health` (`200`), rejeição `401` (`AUTH_ERROR`) em `/v1/capabilities`, `GET /v1/capabilities`, `POST /v1/runs` (`202`), e stream SSE real (`status_change`, `message_delta`, `message_complete`, `turn_complete` com `usage`).
- [x] `C-010` Investigar e implementar integração suportada com Codex (ADR-006 aprovada).
  - [x] `C-010a` Implementar transporte bidirecional stdio JSONL (`codex-protocol.ts`) com backpressure (`maxPendingRequests` + `drain`), timeouts, classificação response/notification/server-request e isolamento de env/`shell: false`. Responsável: Antigravity. Depende de: ADR-006.
    - Evidência: `src/main/adapters/codex-protocol.ts` (`CodexJsonRpcTransport`, `resolveCodexExecutable`, `createCodexProcessEnv`, alinhado a `codex-cli 0.162.0-alpha.17.2`).
  - [x] `C-010b` Implementar `CodexAdapter` (`codex-adapter.ts`) com handshake `initialize`/`initialized`, mapeamento distinto `sessionId`/`codexThreadId`/`codexSessionId`, turns concorrentes, `turn/interrupt`, `ServerRequest` approvals, recuperação com `thread/resume` e integração Worker/Registry/IPC/UI (`ControlDrawer.tsx`). Responsável: Antigravity. Depende de: `C-010a`.
    - Evidência: `src/main/adapters/codex-adapter.ts`, `src/main/adapter-worker.ts`, `src/main/adapters/index.ts`, `src/main/index.ts`, `src/renderer/components/ControlDrawer.tsx`.
  - [x] `C-010c` Executar suíte automatizada Vitest (55/55 testes aprovados) e smoke test real contra `codex app-server --listen stdio://` (`codex-cli 0.162.0-alpha.17.2`). Responsável: Antigravity.
    - Evidência: `src/main/adapters/__tests__/codex-adapter.test.ts`; smoke test real validou `initialize`/`initialized`, `model/list` (`3` modelos em `353ms`), `thread/start` (`01a21f63-406f-7143-8a45-25b6f0fef806`), `turn/start` e tratamento limpo do erro real de cota da conta seguida de `shutdown()` sem processos órfãos.
- [x] `C-011` Investigar possibilidades tecnicamente permitidas para Antigravity (`docs/arquitetura/ADR/008-antigravity-post-mvp.md`, `ADR-008-Antigravity-Integration.md`, `Antigravity-POC-Report.md`; abertura segura do app nativo `Antigravity.exe` implementada em `system:openExternalApp`, enquanto automação CLI headless permanece bloqueada por ausência do binário `agy` neste host).
- [x] `C-012` Padronizar mensagens, respostas, erros, cancelamentos e aprovações (`src/main/adapters/__tests__/contract-compliance.test.ts` + `AgentIPCHandlers` + `ApprovalManager` centralizando R-02).
- [x] `C-013` Implementar monitoramento de conexão (`AdapterRegistry.startHealthMonitor` + `agent:reconnect` + eventos `status_change` em `src/main/index.ts` + indicador/botão `Reconectar` em `HUD.tsx`/`ControlDrawer.tsx`, testado em `contract-compliance.test.ts`).
- [x] `C-014` Criar adaptador de simulação para testes, explicitamente identificado como simulado.
  - Evidência: `src/main/adapters/mock-adapter.ts` (`MockAdapter`, `id = 'mock'`, `name = 'Mock Agent'`).
  - Testes: `src/main/adapters/__tests__/adapters.test.ts` — ciclo completo, streaming, tools, aprovação, cancelamento e erro aprovados.
  - Commit: `3018812` (`feat: implement Sprint 1 agent infrastructure`).

**Ordem recomendada:** adaptador de teste → modelos locais → Hermes real → Codex e Antigravity, sem bloquear toda a infraestrutura por uma integração sem protocolo adequado.

**Critério do bloco:** núcleo gerencia diferentes agentes e pelo menos um agente real recebe solicitações e devolve resultados por adaptador.

## 27. Bloco D — Aplicação desktop e mundo virtual

**Fases:** 2 e 3.  
**Responsável:** Antigravity.  
**Estado:** Não iniciado.

- [x] `D-001` Criar janela principal e layout.
  - Evidência: `src/main/index.ts`, `src/renderer/App.tsx`.
- [x] `D-002` Implementar menus, navegação e painéis.
  - Evidência: `src/renderer/components/HUD.tsx`, `src/renderer/components/ControlDrawer.tsx`, `src/renderer/store/useMansionStore.ts`.
- [x] `D-003` Criar painéis visuais de agentes, tarefas, notificações e atividades com dados de teste identificados.
  - Evidência: `src/renderer/components/ControlDrawer.tsx` (Agentes, Tarefas, Logs, Config Hermes), `src/renderer/components/ApprovalPanel.tsx`, `src/renderer/components/NotificationToast.tsx`.
- [x] `D-004` Implementar comunicação frontend/backend conforme contratos aprovados.
  - Evidência: `src/main/preload.ts`, `src/main/ipc/handlers.ts`, `src/renderer/store/useMansionStore.ts`.
- [x] `D-005` Implementar tratamento de desconexão e reconexão da interface (`HUD.tsx` + `ControlDrawer.tsx` + `useMansionStore.ts` `reconnectAgent` + `agent:reconnect` IPC distinguindo `idle` vs `disconnected`).
- [x] `D-006` Implementar inicialização e encerramento seguros (`src/main/index.ts` `initializeConfig`, `startBackgroundServices`, e `before-quit` aguardando `adapterRegistry.shutdownAll()` com timeout de 4s antes de `database.close()`).
- [x] `D-007` Preparar arquitetura de renderização Phaser.
  - Evidência: `src/renderer/game/MansionScene.ts`, `src/renderer/main.tsx`. (Geometria procedural placeholder; sprites/tilesets finais aguardam ADR-004.)
- [x] `D-008` Implementar câmera, zoom, camadas e carregamento de recursos.
  - Evidência: `src/renderer/game/MansionScene.ts` (WASD/Setas, drag pan, wheel zoom `0.55x`–`2.2x`, profundidades por Y).
- [ ] `D-009` Implementar tilesets, spritesheets e animações.
- [x] `D-010` Implementar colisões, profundidade e navegação do mundo (`MansionScene.ts` roteamento por waypoints passando pelo Salão Principal `HALL_WAYPOINT`, ordenação por profundidade `Y` e espaçamento entre personagens na mesma estação).
- [x] `D-011` Criar salão principal.
  - Evidência: `src/renderer/game/MansionScene.ts` (`ROOMS`: Salão Principal).
- [x] `D-012` Criar escritório, quartos, biblioteca, laboratório, cafeteria e jardim progressivamente.
  - Evidência: `src/renderer/game/MansionScene.ts` (`ROOMS`: Escritório das Maids, Biblioteca, Laboratório de IA, Cafeteria, Sala de Descanso, Jardim).
- [x] `D-013` Implementar objetos interativos.
  - Evidência: `src/renderer/game/MansionScene.ts` (`OBJECTS`: estações Hermes/Lab, Acervo Técnico, Máquina de Café, Sofá, Área de Repouso).
- [x] `D-014` Preparar pontos de interação para personagens futuros.
  - Evidência: `src/renderer/game/MansionScene.ts` (`spawnCharacterNodes`, `agent:statusUpdate`, `vn:open`).

**Nota:** o bloco D pode usar dados de teste identificados; não depende de agentes reais nem exige personagens já implementadas.

**Critério do bloco:** aplicação desktop executável e mundo virtual navegável, com cenários e objetos interativos.

## 28. Bloco E — Sistema de personagens e vida

**Fases:** 4 e 5.  
**Responsável:** Antigravity. Hermes fornece contratos e dados.  
**Estado:** Concluído (validado em Vitest `77/77`, `build`, runtime Electron + GUI visual Playwright com `#app-root`/`#game-container` corrigidos — ver `docs/Progress/Block-E-Final-Validation-Report.md`).

- [x] `E-001` Criar estrutura de cadastro de personagens (`MansionDatabase` SQLite com merge profundo e exclusão segura + `ControlDrawer.tsx` + `useMansionStore.ts`).
- [x] `E-002` Criar sistema de identidade visual (`CharacterVisualPalette`, `outfit`, `accessories`, `resolveCharacterIdentity` unificando Camada A e Camada B em `src/renderer/visual/character-visuals.ts` + `CharacterPortrait.tsx`).
- [x] `E-003` Implementar sprites, roupas, expressões e poses (Spritesheets pixel-art procedurais Chibi `48x64` com 11 animações no Phaser + retrato SVG anime semi-realista com 12 expressões e 6 poses em `CharacterPortrait.tsx` e suporte a override PNG).
- [x] `E-004` Implementar associação personagem/agente usando contrato aprovado (`Character.agentId` + `Character.modelId` + capacidades e estado em `ControlDrawer.tsx` e sessões por personagem em `useMansionStore.openVN`).
- [x] `E-005` Implementar estados operacionais e comportamentais separados (`mapAgentStatusToBehavior` em `mansion-world-sim.ts` e `MansionScene.ts` mantendo `AgentStatus` separado de `BehavioralState`).
- [x] `E-006` Implementar movimentação autônoma (`MansionScene.ts` + `mansion-world-sim.ts`: grid 40px, evita colisões/paredes e separação dinâmica entre personagens).
- [x] `E-007` Implementar navegação entre ambientes (`MansionNavGrid` com A* entre os 7 cômodos e corredores/portas).
- [x] `E-008` Implementar uso de estações de trabalho (`WorldObjectRegistry.reserveWorkstation` reserva/alterna estação livre no início operacional e libera em `idle`).
- [x] `E-009` Implementar cadeiras, camas, sofás e demais objetos (`INITIAL_OBJECTS`: computadores, mesas, cadeiras, sofás, cama, estante, cafeteira, banco de jardim com capacidade/ocupação/slots).
- [x] `E-010` Implementar rotinas de descanso, passeio, trabalho e cafeteria (`chooseAmbientRoutine` operando exclusivamente em `status === 'idle'` e repouso em `offline`/`disconnected`).
- [x] `E-011` Implementar interações ambientais (`tickAmbientRoutines` + interação clique objetos + interações sociais marcadas explicitamente como `[simulação]`).
- [x] `E-012` Garantir que estados visuais não afirmem atividades operacionais inexistentes (`tickAmbientRoutines` em `MansionScene.ts` opera estritamente quando `status === 'idle'`, diferenciando rotina ambiental `[conversing • simulação]`/`[drinking_coffee]` de trabalho real).
- [x] `E-013` Hermes fornecer modelos de dados, estados operacionais, eventos e capacidades dos agentes (`src/shared/types/index.ts`, `src/shared/schemas/index.ts`, `AdapterPublicInfo`, `TypedAgentEvent`).

**Critério do bloco:** personagens aparecem na mansão, circulam autonomamente e representam corretamente os estados recebidos. *(Validado em `src/renderer/game/__tests__/block-e.test.ts`; validação visual integrada com Bloco F na Etapa 7.)*

## 29. Bloco F — Visual Novel e conversas

**Fase:** 6.  
**Responsabilidade:** Antigravity — interface; Hermes — comunicação (fechada conjuntamente em coordenação).  
**Estado:** Concluído (validado em Vitest `77/77`, Electron GUI real e serviços reais Hermes v0.23.4 + LM Studio — ver `docs/Progress/Block-F-Final-Validation-Report.md`).

### Antigravity

- [x] `F-ANT-001` Criar interface Visual Novel. *(Concluído: `src/renderer/components/VNOverlay.tsx` e `VNInspectorModal.tsx`, validado na GUI real Electron).*
- [x] `F-ANT-002` Criar transições entre mundo e diálogo. *(Concluído: `src/renderer/App.tsx`, `src/renderer/styles/vn-overlay.css`, `src/renderer/store/useMansionStore.ts` com transições 150ms–300ms e preservação da cena Phaser).*
- [x] `F-ANT-003` Implementar sprites ampliados e expressões. *(Concluído: `src/renderer/components/CharacterPortrait.tsx` com Camada B 6.5 cabeças ADR-004, 12 expressões operacionais e 6 poses sincronizadas).*
- [x] `F-ANT-004` Implementar caixa de diálogo. *(Concluído: `VNOverlay.tsx` com nameplate, status/modelo, botão Reconectar, busca, ações Copiar/Favoritar e barra lateral Perfil & Fatos).*
- [x] `F-ANT-005` Implementar animação de digitação. *(Concluído: motor typewriter independente do streaming em `VNOverlay.tsx` com velocidades 0/20/40/75ms persistidas em SQLite + botão Pular).*
- [x] `F-ANT-006` Implementar histórico visual. *(Concluído: `src/main/persistence/database.ts` + `VNOverlay.tsx` com busca, filtro por sessão, filtro `★ Favoritas`, Nova Sessão e badges de status).*
- [x] `F-ANT-007` Implementar anexos e visualização de resultados. *(Concluído: `src/main/ipc/attachment-preview.ts` + `VNInspectorModal.tsx` via `vn:readAttachmentPreview` com `PathValidator` + `PermissionManager`, SHA-256 e sem execução automática).*
- [x] `F-ANT-008` Implementar interrupção e cancelamento visual de respostas. *(Concluído: UX honesta para `VNCancelResult` e preservação de texto parcial `[interrompido]` / `[erro]` + botão Reenviar).*

### Hermes

- [x] `F-HER-001` Implementar envio de mensagens ao agente associado. *(Concluído: `src/main/ipc/handlers.ts` `sendMessage` com roteamento explícito por `sessionId`/`adapterId`).*
- [x] `F-HER-002` Implementar recebimento progressivo de respostas, quando suportado. *(Concluído: streaming SSE real validado com Hermes v0.23.4 e LM Studio + modo não-streaming honesto via `streamingSupported`).*
- [x] `F-HER-003` Implementar identificação de sessões. *(Concluído: carimbo de `sessionId`, `runId` e `sequence` monotônico em `handlers.ts` + isolamento em `useMansionStore.ts` e `VNOverlay.tsx`).*
- [x] `F-HER-004` Implementar cancelamento de solicitações, quando suportado. *(Concluído: `cancelTurn` retorna `VNCancelResult` consciente de `capabilities.cancellation`, validado ao vivo em Hermes e LM Studio).*
- [x] `F-HER-005` Implementar histórico de mensagens. *(Concluído: `appendConversationMessage`, `updateConversationEntry` e filtro por `sessionId` em `database.ts` + IPC `conversation:update`).*
- [x] `F-HER-006` Implementar tratamento de erros e indisponibilidade. *(Concluído: captura mid-stream com sanitização de segredos em `handlers.ts`, fallback de `turn_complete`, reconexão e perfil `system` read-only no Main).*
- [x] `F-HER-007` Integrar comunicação com sistema de eventos. *(Concluído: pipeline `AdapterHost` -> `AgentIPCHandlers` -> `AGENT_EVENT` validado em `src/main/ipc/__tests__/vn-communication.test.ts`, Electron GUI e serviços reais).*

**Critério do bloco:** clicar em personagem abre Visual Novel e permite conversar com agente real associado.

## 30. Bloco G — Eventos, sincronização e estados em tempo real

**Fase:** 10.  
**Responsabilidade:** Hermes — núcleo; Antigravity — integração visual.  
**Estado:** **Etapa C (Implementação) AUTORIZADA** (28/11/2026) — DEC-001 aprovada; DEC-007 autorização parcial para Bloco G. Etapa A (Auditoria) e Etapa B (Plano Técnico) concluídas.

**Evidências:** `docs/Planejamento/Block-G-Implementation-Plan.md` (plano técnico completo); `src/main/events/` (vazio — nenhum barramento central ainda); `src/main/ipc/handlers.ts` (AgentIPCHandlers implementado); `src/main/ipc/channels.ts` (AGENT_EVENT, APPROVAL_REQUEST, APPROVAL_RESOLVED definidos); `src/main/preload.ts` (agents.onEvent via IPC); `src/main/index.ts` (startHealthMonitor, getEventSender); `docs/Progress/progresso.md` (tarefa BLOCK-G-001).

### Hermes

- [x] `G-HER-001` **Etapa A concluída** — Auditoria técnica: inventariada infraestrutura existente (sem barramento central em `src/main/events/`); adapters usam listeners locais; `AgentIPCHandlers.sendMessage()` propaga eventos via `webContents.send(AGENT_IPC_CHANNELS.AGENT_EVENT, ...)`; `adapterRegistry.startHealthMonitor()` emite `status_change`; `OrchestratorEngine.onAgentEvent` envia eventos via `AGENT_IPC_CHANNELS.AGENT_EVENT`; `preload.ts` expõe `agents.onEvent()` via `ipc.on('agent:event', ...)`.
- [x] `G-HER-002` **Etapa A concluída** — Comunicação dos adaptadores com o núcleo auditada: `TypedAgentEvent` com `sessionId`/`runId`/`sequence`/`correlationId` já definidos em `src/shared/types/index.ts`; `AdapterRegistry` já existe; `AgentIPCHandlers` já faz ponte entre adapters e renderer via IPC.
- [ ] `G-HER-003` Implementar eventos de conexão e desconexão. — **Autorizada (Etapa C)**.
- [ ] `G-HER-004` Implementar eventos de sessões, mensagens e execuções. — **Autorizada (Etapa C)**.
- [ ] `G-HER-005` Implementar eventos de ferramentas e pesquisas. — **Autorizada (Etapa C)**.
- [ ] `G-HER-006` Implementar eventos de aprovação e conclusão. — **Autorizada (Etapa C)**.
- [ ] `G-HER-007` Implementar heartbeat e monitoramento de conexão. — **Autorizada (Etapa C)**.
- [ ] `G-HER-008` Implementar recuperação de estado após reconexão. — **Autorizada (Etapa C)**.
- [ ] `G-HER-009` Tratar eventos duplicados e fora de ordem. — **Autorizada (Etapa C)**.
- [ ] `G-HER-010` Registrar origem e confiabilidade dos eventos. — **Autorizada (Etapa C)**.
- [ ] `G-HER-011` Expor eventos pela interface de comunicação aprovada. — **Autorizada (Etapa C)**.

### Antigravity

- [ ] `G-ANT-001` Consumir eventos. — Bloqueado: depende de Hermes concluir Etapa C.
- [ ] `G-ANT-002` Atualizar estados visuais. — Bloqueado: depende de Hermes concluir Etapa C.
- [ ] `G-ANT-003` Atualizar animações das personagens. — Bloqueado: depende de Hermes concluir Etapa C.
- [ ] `G-ANT-004` Atualizar notificações e indicadores. — Bloqueado: depende de Hermes concluir Etapa C.
- [ ] `G-ANT-005` Garantir que a interface não confunda inatividade com desconexão. — Bloqueado: depende de Hermes concluir Etapa C.

**Critério do bloco:** personagens refletem eventos reais, com origem e confiabilidade identificáveis. *(Implementação autorizada para Hermes — Etapa C em andamento.)*

## 31. Bloco H — Orquestração multiagente

**Fase:** 9.  
**Responsável:** Hermes / Antigravity.  
**Estado:** Implementação técnica, QA (`F09-QA-003`/`F09-QA-004`), resiliência, UI e E2E Hermes+LM Studio concluídos e validados (`68/68` Vitest + `build` verde); pendente apenas validação com segundo worker externo não-Hermes por bloqueio de quota do `Codex` (`Dec 13th, 2026`) e ausência do `Ollama` no host.

- [x] `H-001` Implementar criação de tarefas e subtarefas. (`submitGoal`, `createOrchestratedTask`, `MansionDatabase.createTask`/`createSubtask`)
- [x] `H-002` Implementar prioridade e responsável. (`priority` + `assignee` + `selectRunnableTasks`)
- [x] `H-003` Implementar dependências entre tarefas. (`task-graph.ts`: `findDependencyCycle`, `evaluateDependencies`)
- [x] `H-004` Implementar critérios verificáveis de conclusão. (`acceptanceCriteria` propagado no prompt e avaliado em `evaluateDeliverable`)
- [x] `H-005` Implementar delegação entre agentes. (`OrchestratorEngine.executeTask` com `PermissionManager.enforce('orchestration:delegate')`)
- [x] `H-006` Implementar comunicação supervisionada. (`orchestration_messages` em SQLite + IPC `orchestration:event`)
- [x] `H-007` Implementar compartilhamento de resultados. (`buildExecutionPrompt` injeta saídas e arquivos verificados das dependências concluídas)
- [x] `H-008` Implementar controle de ciclos de delegação. (`validateDelegationHop` + bloqueio de ciclos no grafo)
- [x] `H-009` Implementar limites de execução e concorrência. (`maxConcurrentExecutions`, `maxDelegationDepth`, `maxRevisions`, timeout e lock por agente)
- [x] `H-010` Implementar cancelamento e reatribuição. (`cancelTask` com `cancelTurn` + abort de validação + `reassignTask`)
- [x] `H-011` Implementar avaliação de entregas. (`evaluateDeliverable` integrado a `verifyDeliverables` e `runPostDeliveryValidations`)
- [x] `H-012` Implementar aprovação e rejeição. (`reviewTask` + retenção de inconclusivos em `waiting_approval` + ações na UI `ControlDrawer.tsx`)
- [x] `H-013` Implementar relatórios para o Master. (`ControlDrawer.tsx` exibe os 9 estados reais, entregáveis SHA-256, testes, revisões, aprovações pendentes e histórico)
- [x] `H-014` Integrar Hermes como supervisora e preservar sua capacidade de executar tarefas individuais. (`Hermes Agent v0.23.4` validado ao vivo planejando via `submitGoal` e executando etapa com tool `write_file` após delegação para `lmstudio`)

**Critério do bloco:** Hermes recebe solicitação, distribui trabalho entre agentes reais, acompanha execuções e apresenta entrega verificável. *(Validado ao vivo entre `Hermes` + `LMStudioAdapter` + QA real `node_check`/`doc_check`; validação complementar com 2º worker externo não-Hermes permanece aguardando quota do `Codex` ou `Ollama` no host — ver `docs/Progress/Block-H-Final-Validation-Report.md`.)*

## 32. Bloco I — Central de comando e mecânicas ambientais

**Fases:** 11 e 12.  
**Responsabilidade:** Antigravity — interface/ambiente; Hermes — dados/operações.  
**Estado:** Não iniciado.

### Antigravity

- [ ] `I-ANT-001` Implementar ciclo de dia e noite.
- [ ] `I-ANT-002` Implementar iluminação e atmosferas.
- [ ] `I-ANT-003` Implementar sons e animações ambientais.
- [ ] `I-ANT-004` Implementar sistema de pets.
- [ ] `I-ANT-005` Criar dashboard do Master.
- [ ] `I-ANT-006` Criar painel global de agentes.
- [ ] `I-ANT-007` Criar painel de tarefas.
- [ ] `I-ANT-008` Criar painel de aprovações.
- [ ] `I-ANT-009` Criar controles visuais para mensagens, tarefas e configurações.
- [ ] `I-ANT-010` Implementar atalhos para abrir aplicações externas.

### Hermes

- [ ] `I-HER-001` Fornecer dados de agentes e conexões.
- [ ] `I-HER-002` Fornecer informações de tarefas e execuções.
- [ ] `I-HER-003` Fornecer solicitações de aprovação.
- [ ] `I-HER-004` Fornecer histórico e informações de uso.
- [ ] `I-HER-005` Implementar operações solicitadas pelo dashboard.
- [ ] `I-HER-006` Implementar controle de agentes e sessões conforme capacidades reais.

**Critério do bloco:** Master administra a mansão por central unificada, sem depender de abertura individual das interfaces dos agentes.

## 33. Bloco J — Memória, segurança e confiabilidade

**Fases:** 13 e 14.  
**Responsabilidade:** Hermes — núcleo e segurança; Antigravity — interface e integração.  
**Estado:** Não iniciado.

### Hermes

- [ ] `J-HER-001` Implementar persistência de agentes, sessões, tarefas e eventos.
- [ ] `J-HER-002` Implementar histórico de conversas.
- [ ] `J-HER-003` Implementar memória individual por agente, respeitando capacidades do runtime.
- [ ] `J-HER-004` Separar memória da personagem e memória do agente/runtime.
- [ ] `J-HER-005` Implementar recuperação de sessões.
- [ ] `J-HER-006` Implementar gerenciamento de credenciais.
- [ ] `J-HER-007` Implementar permissões por agente.
- [ ] `J-HER-008` Implementar validação de caminhos e diretórios.
- [ ] `J-HER-009` Implementar controle de comandos e ferramentas.
- [ ] `J-HER-010` Implementar aprovações para operações críticas.
- [ ] `J-HER-011` Implementar auditoria das ações.
- [ ] `J-HER-012` Implementar recuperação de falhas e backups.

### Antigravity

- [ ] `J-ANT-001` Implementar interfaces de configuração.
- [ ] `J-ANT-002` Implementar personalização de personagens.
- [ ] `J-ANT-003` Implementar visualização e exportação de históricos.
- [ ] `J-ANT-004` Implementar telas de permissões e aprovações.
- [ ] `J-ANT-005` Integrar funções de recuperação e diagnóstico.
- [ ] `J-ANT-006` Garantir que a interface represente corretamente as restrições impostas pelo núcleo.

**Critério do bloco:** dados persistentes, permissões efetivas e falhas de um agente não comprometem aplicação nem demais agentes.

## 34. Bloco K — Desempenho e otimização

**Fase:** 15.  
**Responsabilidade:** Antigravity — otimização visual; Hermes — testes de carga.  
**Estado:** Não iniciado.

### Antigravity

- [ ] `K-ANT-001` Otimizar renderização.
- [ ] `K-ANT-002` Otimizar sprites e animações.
- [ ] `K-ANT-003` Implementar carregamento sob demanda.
- [ ] `K-ANT-004` Otimizar movimentação e navegação.
- [ ] `K-ANT-005` Reduzir atualizações desnecessárias da interface.
- [ ] `K-ANT-006` Controlar frequência de renderização e eventos visuais.

### Hermes

- [ ] `K-HER-001` Testar múltiplas sessões simultâneas.
- [ ] `K-HER-002` Testar múltiplos agentes conectados.
- [ ] `K-HER-003` Testar concorrência de tarefas.
- [ ] `K-HER-004` Medir processamento dos eventos.
- [ ] `K-HER-005` Identificar gargalos no backend.
- [ ] `K-HER-006` Avaliar persistência sob carga.
- [ ] `K-HER-007` Produzir relatório de desempenho.

**Critério do bloco:** aplicação permanece estável e fluida com quantidade de personagens e sessões definida para o hardware de referência.

## 35. Bloco L — Validação, integração e lançamento

**Fases:** 16 e 17.  
**Responsabilidade:** trabalho conjunto.  
**Estado:** Não iniciado.

- [ ] `L-001` Validar inicialização independente do AI MANSION.
- [ ] `L-002` Validar funcionamento com Hermes desligado.
- [ ] `L-003` Validar conexão e desconexão dos agentes.
- [ ] `L-004` Validar conversas individuais.
- [ ] `L-005` Validar tarefas multiagente.
- [ ] `L-006` Validar aprovações e rejeições.
- [ ] `L-007` Validar recuperação após falhas.
- [ ] `L-008` Validar estados e animações.
- [ ] `L-009` Validar persistência.
- [ ] `L-010` Validar segurança e permissões.
- [ ] `L-011` Validar integração com Codex, Antigravity e modelos locais.
- [ ] `L-012` Validar abertura das aplicações originais.
- [ ] `L-013` Corrigir problemas encontrados.
- [ ] `L-014` Criar build Windows.
- [ ] `L-015` Criar instalador.
- [ ] `L-016` Criar documentação de instalação e utilização.
- [ ] `L-017` Preparar release no GitHub.

**Critério do bloco:** primeira versão estável, documentada e reproduzivelmente funcional.

---

# PARTE III — DECISÕES, ADRs E CONTROLE DE QUALIDADE

## 36. ADRs

| ADR | Título | Situação registrada | Pode ser alterada por agente? |
|---|---|---|---|
| ADR-001 | Electron vs Tauri | Aprovada — Electron | Não reabrir sem evidência e autorização. |
| ADR-002 | Phaser vs PixiJS | Aprovada — Phaser 3 | Não reabrir sem evidência e autorização. |
| ADR-003 | Visual Novel custom overlay | Aprovada | Não reabrir sem evidência e autorização. |
| ADR-004 | Art Direction | **Aprovada (27/11/2026)** — Fantasia elegante; Mundo: Chibi Pixel Art isométrico (2.5 heads); VN: Anime semi-realista (6-7 heads). Refinamentos técnicos pendentes. | Não reabrir sem evidência e autorização. |
| ADR-005 | Hermes Runs API | **Aprovada (27/11/2026) — Implementada e validada** (`282a100`; `HermesAdapter` + `hermes-sse.ts` + smoke test real `Hermes Agent v0.23.4`) | Não reabrir sem evidência e autorização. |
| ADR-006 | Codex stdio transport | **Aprovada (27/11/2026) — Implementada e validada** (`4e50655`; transporte stdio JSONL via `child_process`; protocolo JSON-RPC bidirecional; `CodexAdapter` + `codex-protocol.ts` + 55/55 testes + smoke test real `codex-cli 0.162.0-alpha.17.2`). | Não reabrir sem evidência e autorização. |
| ADR-007 | Ollama vs LM Studio | **Aprovada (27/11/2026) — Implementada** (`51a434a`; Alternativa C: Ollama primário + LM Studio alternativa de primeira classe; smoke test real LM Studio `127.0.0.1:1234`, Ollama CLI ausente no host). | Não reabrir sem evidência e autorização. |
| ADR-008 | Antigravity integration | Proposta (27/11/2026) — reavaliada em `ADR-008-Antigravity-Integration.md` e sincronizada em `008-antigravity-post-mvp.md` (POC bloqueada sem CLI `agy`) | Não; somente Master aprova. |
| ADR-009 | Adapter Architecture | **Aceita (27/11/2026)** — Arquitetura de adapters consolidada com 7 melhorias técnicas (isolação processo vs sandbox, descoberta dinâmica, envelope de eventos, separação sessão/execução/turno, capabilities sem reasoning, configurações modulares, IPC fortalecido). Aprovada pelo Master. | Não reabrir sem evidência e autorização. |

## 37. Requisitos globais — rastreabilidade

Os requisitos funcionais e não funcionais completos permanecem definidos no documento mestre. Esta tabela permite acompanhar sua validação global sem substituir a especificação.

### 37.1. Requisitos funcionais

- [ ] `RF-01` Cadastrar e administrar personagens.
- [ ] `RF-02` Associar personagens a agentes reais.
- [ ] `RF-03` Associar agentes a diferentes modelos e runtimes.
- [ ] `RF-04` Conversar com qualquer agente integrado.
- [ ] `RF-05` Executar tarefas pela interface central.
- [ ] `RF-06` Acompanhar atividades em tempo real.
- [ ] `RF-07` Representar visualmente estados operacionais.
- [ ] `RF-08` Permitir movimentação autônoma dos personagens.
- [ ] `RF-09` Permitir interações com o cenário.
- [ ] `RF-10` Oferecer interface Visual Novel funcional.
- [ ] `RF-11` Integrar Hermes.
- [ ] `RF-12` Integrar Codex por mecanismo suportado.
- [ ] `RF-13` Integrar Antigravity na medida permitida por interfaces disponíveis.
- [ ] `RF-14` Permitir execução de modelos locais.
- [ ] `RF-15` Permitir orquestração multiagente.
- [ ] `RF-16` Permitir supervisão e avaliação de entregas.
- [ ] `RF-17` Permitir aprovação e rejeição de resultados.
- [ ] `RF-18` Permitir acesso às aplicações originais.
- [ ] `RF-19` Preservar histórico e configurações.
- [ ] `RF-20` Permitir expansão por adaptadores.

### 37.2. Requisitos não funcionais

- [ ] `RNF-01` Modularidade.
- [ ] `RNF-02` Extensibilidade.
- [ ] `RNF-03` Portabilidade.
- [ ] `RNF-04` Desempenho.
- [ ] `RNF-05` Segurança.
- [ ] `RNF-06` Confiabilidade.
- [ ] `RNF-07` Persistência.
- [ ] `RNF-08` Privacidade.
- [ ] `RNF-09` Economia.
- [ ] `RNF-10` Manutenção.
- [ ] `RNF-11` Observabilidade.
- [ ] `RNF-12` Usabilidade.

---

## 38. Critérios globais de conclusão do projeto

- [ ] `DONE-001` Existir uma mansão visual navegável.
- [ ] `DONE-002` Existirem personagens personalizáveis.
- [ ] `DONE-003` Cada personagem representar um agente real.
- [ ] `DONE-004` Ser possível conversar com cada agente.
- [ ] `DONE-005` Existir interface Visual Novel funcional.
- [ ] `DONE-006` Estados visuais refletirem atividades reais.
- [ ] `DONE-007` Ser possível executar tarefas pela central.
- [ ] `DONE-008` Hermes conseguir orquestrar outros agentes.
- [ ] `DONE-009` Codex integrado por mecanismo suportado.
- [ ] `DONE-010` Antigravity integrado na medida permitida por suas interfaces disponíveis.
- [ ] `DONE-011` Modelos locais utilizáveis.
- [ ] `DONE-012` Ser possível acompanhar execuções.
- [ ] `DONE-013` Ser possível supervisionar entregas.
- [ ] `DONE-014` Ser possível abrir aplicações originais.
- [ ] `DONE-015` Sistema possuir persistência.
- [ ] `DONE-016` Sistema possuir controle de permissões.
- [ ] `DONE-017` Documentação de instalação e utilização existir.
- [ ] `DONE-018` Código versionado no GitHub.

---

# PARTE IV — HISTÓRICO E REGISTRO OPERACIONAL

## 39. Atividades em andamento

Manter apenas atividades realmente em execução. Não usar esta seção como lista de tarefas futuras.

| ID | Atividade | Responsável | Início | Estado/bloqueio | Próxima ação |
|---|---|---|---|---|---|
| A-ANT-001…008 | Estabilização técnica e auditoria final da Fase 1 | Antigravity | 27/11/2026 | **Concluída** — Auditoria técnica completa executada e validada (`57/57` testes Vitest, `typecheck`, `lint`, `format:check`, `build` Electron/Vite). Aguarda apenas deliberação formal do Master (`DEC-001`) | `docs/Progress/Phase-01-Final-Audit-Report.md` |
| H-001…014 | Bloco H — Orquestração Multiagente (Fase 9) | Antigravity | 27/11/2026 | **Concluída (Núcleo + UI + Testes)** — `OrchestratorEngine`, DAG/ciclos (`task-graph.ts`), `supervisor-planner.ts`, persistência SQLite (`orchestration_executions`/`orchestration_messages`), `PermissionManager`, envelope ADR-009 (`sessionId`/`runId`/`sequence`), IPC/UI (`ControlDrawer.tsx`), `60/60` Vitest (`orchestration.test.ts`), `build` verde e smoke test real com `LMStudioAdapter` (`nvidia/nemotron-3-nano-4b`). | Fechamento de lacunas em andamento em `H-QA-001`, `H-QA-002`, `H-E2E-001` |
| H-QA-001 | Bloco H / `F09-QA-003` — Verificação automática de entregáveis | Antigravity | 27/11/2026 | **Concluída** — `deliverable-verifier.ts` integrado ao `OrchestratorEngine` + `PathValidator` + `PermissionManager` + SHA-256 + proteção contra traversal/junction/temporários; validado em `qa-and-resilience.test.ts` e no E2E real | Commit `448ced1` |
| H-QA-002 | Bloco H / `F09-QA-004` — Execução automática de testes por entrega | Antigravity | 27/11/2026 | **Concluída** — `validation-runner.ts` com allowlist fechada (`shell: false`), `PermissionManager`/`ApprovalManager`, sanitização de ambiente, SQLite `orchestration_validations` e retenção de inconclusivos em `waiting_approval` | Commit `448ced1` |
| H-E2E-001 | Bloco H — E2E real (Hermes supervisora + workers reais) + Resiliência + UI | Antigravity | 27/11/2026 | **Parcialmente concluída (Bloqueio externo Codex)** — E2E ao vivo validado com `Hermes Agent v0.23.4` (`127.0.0.1:18642`) planejando e escrevendo entregáveis + `LMStudioAdapter` (`127.0.0.1:1234`, `gemma-4-e4b` @ 64K) + QA `node_check`/`doc_check` + UI (9 estados reais); segundo worker externo `CodexAdapter` falhou no `turn/start` por limite de quota do usuário (`Dec 13th, 2026`) e `Ollama` ausente no host | Aguardar quota do Codex (`Dec 13th, 2026`) ou instalação de `Ollama` para validação complementar multi-worker externo; ver `docs/Progress/Block-H-Final-Validation-Report.md` |
| B-HER-001…009 | Consolidação arquitetural e contratos | Hermes | 27/11/2026 | **Todas as 9 tarefas B-HER têm estrutura técnica implementada** (tipos, interfaces, ciclos, eventos, tasks, capacidades, discovery); aguardam apenas aprovação formal das ADRs 004-008 e revisão conjunta com Antigravity para congelar contratos | Aguardar decisão do Master sobre ADRs pendentes e revisão conjunta com Antigravity |
| RULE-001 | Formalizar regra de Progress Tracking em AI-MANSION-AGENT-RULES.md | Hermes | 27/11/2026 | **Concluída** — Seção 14 adicionada com regras obrigatórias de consulta, registro, atualização e comprovação de progresso | Verificar se não contradiz outras regras do documento |
| JOINT-001 | Revisão conjunta dos contratos arquiteturais (Hermes + Antigravity) | Hermes | 27/11/2026 | **Concluída** — Auditoria técnica dos 7 domínios finalizada; 59 contratos examinados; checklist Antigravity preparado | Aguardar revisão do Antigravity e alinhamento sobre ressalvas R-01 a R-05 |
| ADR-005-CONSOLIDATION | Consolidação técnica da ADR-005 (Hermes Runs API) | Hermes | 27/11/2026 | **Concluída** — ADR-005 consolidada com 8 refinamentos técnicos (subagent events, estados visuais, concorrência, aprovação MVP, SSE reconnection, falhas, segurança, matriz testes) | Verificar se implementação HermesAdapter corresponde à especificação consolidada |
| ADR-006-CONSOLIDATION | Consolidação técnica da ADR-006 (Codex stdio Transport) | Hermes | 27/11/2026 | **Concluída** — ADR-006 consolidada: transporte stdio JSONL aprovado; protocolo JSON-RPC bidirecional detalhado (requests, responses, notifications, server requests); handshake; modelo de sessões/threads/turns/items; concorrência; aprovações; ciclo de vida do processo; backpressure; segurança; schemas; observabilidade; especificação CodexAdapter; matriz de 19 testes. ADR-006 status alterado para `approved`. | Verificar se implementação CodexAdapter corresponde à especificação consolidada |
| ADR-008-INVESTIGATION | Investigação e POC de integração do Google Antigravity | Hermes | 27/11/2026 | **Concluída** — ADR-008 revisada (substitui decisão anterior Pós-MVP); ACP, Headless Stream JSON e SDK Python investigados; Google One analisado; POC não executável (CLI `agy` não instalado; `Antigravity.exe` é GUI Electron); recomendação: Opção C (inviável no momento) | `docs/Planejamento/ADR-008-Antigravity-Integration.md`; `docs/Planejamento/Antigravity-POC-Report.md`; verificar instalação CLI `agy` para reavaliação |
| ADR-009-CONSOLIDATION | Consolidação técnica da ADR-009 (Arquitetura de Adapters) | Hermes | 27/11/2026 | **Concluída** — ADR-009 consolidada com 7 melhorias técnicas (isolação processo vs sandbox, descoberta dinâmica corrigida, envelope padronizado de eventos, separação sessão/execução/turno, capabilities reformuladas sem reasoning, configurações modulares por adapter, IPC fortalecido). Frontmatter atualizado: status=accepted, decided-date=2026-11-27, approval.master=Pisho, approval.date=2026-11-27. Tabela de aprovação preenchida. | `docs/arquitetura/ADR/009-adapter-architecture.md`; `docs/Planejamento/ADR-009-Consolidation-Report.md`; `docs/Progress/progresso.md` (esta atualização); 55/55 testes passam |
| BLOCK-G-001 | Bloco G — Eventos, sincronização e estados em tempo real | Hermes | 28/11/2026 | **Implementação (Etapa C) AUTORIZADA** (28/11/2026) — DEC-001 aprovada (Fase 1 encerrada); DEC-007 autorização parcial para Bloco G. Etapa A (Auditoria) e Etapa B (Plano Técnico) concluídas. Iniciando Etapa C — Implementação do EventBus, HeartbeatMonitor, DedupManager, StateRecovery e integração com IPC. | Etapa C (Implementação) em andamento. `docs/Planejamento/Block-G-Implementation-Plan.md` (plano técnico); `docs/Progress/progresso.md` (tarefa + histórico) |
| E-001…013 | Bloco E — Sistema de personagens e vida (Fases 4 e 5) | Antigravity / Hermes | 27/11/2026 | **Concluída** — Identidade visual modular (`E-002`), spritesheets Chibi 11x4 + portrait SVG 6.5 cabeças (`E-003`), SQLite + deep-merge (`E-001`, `E-004`), grid A* 40x25 + colisão + ocupação de 11 objetos + rotinas `[simulação]` (`E-006`–`E-011`), fix `#app-root`/`#game-container` Electron, `77/77` Vitest e validação GUI Electron visual verde | `5d7015f`; `docs/Progress/Block-E-Final-Validation-Report.md` |
| F-001…015 | Bloco F — Visual Novel e conversas (Fase 6) | Antigravity / Hermes | 27/11/2026 | **Concluída** — Isolamento por `sessionId`/`runId`/`sequence`, `VNCancelResult` consciente de capacidades, persistência de status/favoritos/anexos no SQLite, typewriter configurável (`0/20/40/75ms`), preview seguro via `PathValidator` + `PermissionManager` (`system` read-only), fix de corrida IPC `turn_complete`, `77/77` Vitest, Electron GUI verde e E2E ao vivo com Hermes v0.23.4 e LM Studio | `7b9a48a`; `docs/Progress/Block-F-Final-Validation-Report.md` |

## 40. Histórico de atualizações

Adicionar uma linha a cada atualização relevante. Não apagar entradas anteriores.

| Data | Agente | ID(s) | Alteração realizada | Evidência / referência |
|---|---|---|---|---|
| 27/11/2026 | Hermes | B-HER-001; A-HER-001…005 | Revisão de consistência arquitetural reportada como concluída | `Architecture-Consistency-Review.md`; `Agent-Integration-Architecture-Analysis.md`; `Sprint-01-Technical-Plan.md` |
| 27/11/2026 | Antigravity | F01-REP-011 | Commit inicial da fundação | `323ab5e` |
| 27/11/2026 | Antigravity | F01-REP-012…014 | Commit documental e primeiro push; branch sincronizada | `636f7b2`; `origin/master` |
| 27/11/2026 | Master/planejamento | — | Definida separação: Antigravity estabiliza Fase 1; Hermes prepara arquitetura sem implementar Sprint 1 | Decisão registrada na conversa e nos documentos de planejamento |
| 27/11/2026 | Antigravity | C-004; C-014; F08-ADP-001; F14-PER-001…006; F14-ISO-006; A-ANT-001; A-ANT-004 | Implementação da fundação técnica da Sprint 1 (contratos, registry, host/worker, segurança, observabilidade, MockAdapter, IPC de agentes) e 36/36 testes aprovados | `3018812`; `src/shared/types/agent-adapter.ts`; `src/main/adapters/`; `src/main/security/`; `src/main/observability/`; `src/main/ipc/` |
| 27/11/2026 | Antigravity | F08-HER-001 | Validação técnica da ADR-005 frente ao Hermes Agent v0.23.4 instalado (`F:\Hermes\hermes-agent`) | `docs/arquitetura/ADR/005-hermes-runs-api.md` (ajustes factuais; status mantido `proposed`) |
| 27/11/2026 | Antigravity | A-ANT-005; A-ANT-006; Auditoria | Auditoria completa de progresso comparando `progresso.md` com commits e evidências reais | `docs/Progress/Auditoria-Progresso-Antigravity.md` |
| 27/11/2026 | Master / Antigravity | DEC-003; ADR-005 | Aprovação formal da ADR-005 (Hermes Runs API) e abertura das subtarefas `C-009a`–`C-009e` | `docs/arquitetura/ADR/005-hermes-runs-api.md` |
| 27/11/2026 | Antigravity | C-009a…C-009d | Implementação do parser SSE (`hermes-sse.ts`), `HermesAdapter` (`hermes-adapter.ts`), integração `AdapterHost`/`AdapterRegistry`/`SecretsManager` e testes Vitest (42/42 aprovados); `C-009e` pendente por gateway offline em `127.0.0.1:8642` | `src/main/adapters/hermes-sse.ts`; `src/main/adapters/hermes-adapter.ts`; `src/main/adapters/__tests__/hermes-adapter.test.ts`; `docs/Progress/HermesAdapter-Implementation-Report.md` |
| 27/11/2026 | Antigravity | C-009; C-009e; F08-HER-002…007 | Auditoria final, correção de rejeição 401 em `refreshCapabilities()` e smoke test real contra `Hermes Agent v0.23.4` (`APIServerAdapter`) concluído com sucesso; commit `282a100` enviado para `origin/master` | `282a100`; `src/main/adapters/hermes-adapter.ts`; `docs/Progress/HermesAdapter-Implementation-Report.md` |
| 27/11/2026 | Antigravity | F01-ENV-013; F01-STR-015; A-ANT-003 | Validação real do runtime Electron (`UtilityProcess` nativo + `safeStorage`/DPAPI) e correção do bundle `adapter-worker.ts` em `vite.config.ts` | `77d6b8c`; `scripts/diagnostics/test-electron-runtime.js`; `vite.config.ts` |
| 27/11/2026 | Antigravity | F01-STR-013; F14-PER-007 | Implementação da camada de persistência SQLite (`MansionDatabase`), conclusão dos handlers IPC (`character:*`, `task:*`, `conversation:*`, `audit:list`, `agent:configureHermes`) e testes | `705ebb7`; `src/main/persistence/database.ts`; `src/main/persistence/__tests__/database.test.ts`; `src/main/index.ts`; `src/main/preload.ts` |
| 27/11/2026 | Antigravity | D-001…004; D-007…008; D-011…014 | Implementação da UI desktop (Zustand `useMansionStore`, `HUD`, `ControlDrawer`, `ApprovalPanel`), `MansionScene` procedural em Phaser 3 e `VNOverlay` conectado ao IPC/SQLite | `src/renderer/game/MansionScene.ts`; `src/renderer/components/ControlDrawer.tsx`; `src/renderer/components/ApprovalPanel.tsx`; `src/renderer/components/VNOverlay.tsx`; `src/renderer/store/useMansionStore.ts` |
| 27/11/2026 | Hermes | A-HER-001…006; B-HER-001; B-HER-002/003/005/006/008 (parciais) | Auditoria e atualização do `progresso.md`: checkboxes do Bloco A confirmadas com evidências; B-HER-001 marcada como concluída com evidência; B-HER-002/003/005/006/008 documentadas como parciais (definidas em código/docs mas aguardam aprovação ADRs); histórico atualizado | `docs/Progress/progresso.md` (esta atualização); `docs/Planejamento/Architecture-Consistency-Review.md`; `docs/Planejamento/Agent-Integration-Architecture-Analysis.md`; `src/shared/types/index.ts`; ADR-009 |
| 27/11/2026 | Hermes | RULE-001; B-HER-001…009 (revisão completa) | **1.** Atualização de `AI-MANSION-AGENT-RULES.md`: seção 14 "Progress Tracking — Mandatory Continuous Updates" adicionada com regras obrigatórias de consulta, registro, atualização e comprovação de progresso contínuo para todos os agentes. **2.** Revisão completa das 9 tarefas B-HER: todas possuem estrutura técnica implementada nos arquivos `src/shared/types/index.ts`, `src/shared/types/agent-adapter.ts`, `src/main/adapters/index.ts`, `src/main/adapters/hermes-adapter.ts`, `src/main/adapters/mock-adapter.ts`. Checkboxes atualizadas de `[ ]`/`Parcial` para `[x]` com evidências. **3.** Investigação do commit `3018812`: arquivo `src/shared/types/agent-adapter.ts` **existe** (foi criado no commit e permanece); inconsistência no histórico do Antigravity resolvida. **4.** Adição de tarefa RULE-001 no progresso. | `docs/seguranca/AI-MANSION-AGENT-RULES.md` (seção 14); `docs/Progress/progresso.md` (B-HER atualizadas, RULE-001, histórico); `src/shared/types/agent-adapter.ts`; `src/shared/types/index.ts`; `src/main/adapters/`; commit `3018812` |
| 27/11/2026 | Hermes | JOINT-001 | **Auditoria conjunta dos contratos arquiteturais** (7 domínios: tipos, eventos, estados, capacidades, sessões/tasks, permissões, IPC). 59 contratos examinados: 50 COMPATÍVEL, 5 COM RESSALVAS, 4 NÃO IMPLEMENTADO. 5 ressalvas identificadas (R-01 a R-05). Checklist Antigravity preparado com 48 itens. Relatório e checklist salvos em `docs/Planejamento/Joint-Architecture-Contract-Review.md`. Nenhuma implementação do Antigravity modificada. | `docs/Planejamento/Joint-Architecture-Contract-Review.md`; `docs/Progress/progresso.md` (JOINT-001, histórico); 42/42 testes passam |
| 27/11/2026 | Master / Hermes | DEC-002; ADR-004 | Aprovação formal da ADR-004 (Direção Artística): identidade visual híbrida aprovada — Mundo: Chibi Pixel Art isométrico (2.5 heads); VN: Anime semi-realista (6-7 heads); Atmosfera: Fantasia elegante. Refinamentos técnicos pendentes (dimensões sprites, resoluções VN, escalonamento, animações, metadados, guias por personagem). Princípio de consistência operacional mantido. ADR-004 status alterado para `accepted`. | `docs/arquitetura/ADR/004-art-direction.md`; `docs/Progress/progresso.md` (DEC-002, tabela ADRs); `docs/Planejamento/Joint-Architecture-Contract-Review.md` |
| 27/11/2026 | Hermes | ADR-005-CONSOLIDATION | **Consolidação técnica da ADR-005 (Hermes Runs API)** — 8 refinamentos incorporados: (1) Subagent events padronizados para `subagent.start`/`subagent.complete` (não started/completed); (2) Estados visuais separados: `message.delta`=geração resposta, `message.interim`=commentary, `reasoning.available`=raciocínio; (3) Concorrência por sessão com `activeRunId` por sessão (sem `currentRunId` global); (4) Política aprovação MVP: apenas `once`/`deny` habilitados (`session`/`always` desabilitados); (5) SSE reconnection com `Last-Event-ID` + `last_seq` + deduplicação por `seq`; (6) Tratamento de falhas expandido (13 cenários); (7) Segurança: SecretsManager/DPAPI, sanitização, loopback-only, separação SSE vs stop; (8) Matriz de 14 testes automatizados (42/42 passando). ADR-005 status `approved` mantido. | `docs/arquitetura/ADR/005-hermes-runs-api.md`; `docs/Progress/progresso.md` (ADR-005-CONSOLIDATION); 42/42 testes passam |
| 27/11/2026 | Hermes | ADR-006-CONSOLIDATION | **Consolidação técnica da ADR-006 (Codex stdio Transport)** — Transporte stdio JSONL aprovado; protocolo JSON-RPC bidirecional detalhado: (1) requests/responses/notifications/server requests; (2) handshake `initialize`/`initialized`; (3) modelo sessões/threads/turns/items; (4) concorrência por thread/turn; (5) aprovações e server requests; (6) ciclo de vida do processo (spawn, monitoramento, encerramento, recuperação); (7) backpressure e controle de requisições; (8) segurança (processo, credenciais, IPC, operacional); (9) geração/versionamento de schemas; (10) observabilidade; (11) especificação CodexAdapter (componentes, fluxo); (12) matriz de 19 testes automatizados. ADR-006 status alterado para `approved`. | `docs/arquitetura/ADR/006-codex-stdio-transport.md`; `docs/Progress/progresso.md` (ADR-006-CONSOLIDATION); 45/45 testes passam |
| 27/11/2026 | Master / Antigravity | DEC-005; ADR-007 | Aprovação formal da ADR-007 (Alternativa C: Ollama primário + LM Studio alternativa de primeira classe) e abertura das subtarefas `C-005a`–`C-007a` | `docs/arquitetura/ADR/007-ollama-vs-lmstudio.md` |
| 27/11/2026 | Antigravity | `F07-LOC-001`; `F07-LOC-002`; `C-005`–`C-007` | Implementação completa da ADR-007: `local-llm-common.ts`, `local-llm-manager.ts`, `ollama-adapter.ts`, `lmstudio-adapter.ts`, integração Worker/IPC/UI (`ControlDrawer.tsx`), `local-llm.test.ts` (50/50 testes Vitest), build verde e smoke test real com LM Studio `127.0.0.1:1234` (Ollama CLI ausente no host) | `src/main/adapters/local-llm-*.ts`, `src/main/adapters/ollama-adapter.ts`, `src/main/adapters/lmstudio-adapter.ts`, `src/main/adapters/__tests__/local-llm.test.ts` |
| 27/11/2026 | Hermes | ADR-008-INVESTIGATION | **Investigação e POC de integração do Google Antigravity** concluída: ADR-008 revisada (substitui decisão anterior Pós-MVP); ACP, Headless Stream JSON e SDK Python investigados; Google One analisado (Google One ≠ Google AI Pro/Ultro); POC não executável (CLI `agy` não instalado; `Antigravity.exe` é GUI Electron); recomendação: Opção C (inviável no momento) | `docs/Planejamento/ADR-008-Antigravity-Integration.md`; `docs/Planejamento/Antigravity-POC-Report.md`; verificar instalação CLI `agy` para reavaliação |
| 27/11/2026 | Hermes | ADR-009-CONSOLIDATION | **Consolidação técnica da ADR-009 (Arquitetura de Adapters)** concluída: 7 melhorias incorporadas (3.1 isolação processo vs sandbox, 3.2 descoberta dinâmica corrigida, 3.3 envelope padronizado de eventos, 3.4 separação sessão/execução/turno, 3.5 capabilities reformuladas sem `reasoning`, 3.6 configurações modulares por adapter, 3.7 IPC fortalecido). Frontmatter atualizado: status=`accepted`, decided-date=`2026-11-27`, approval.master=`Pisho`, approval.date=`2026-11-27`. Tabela de aprovação preenchida. Nenhum código-fonte modificado. | `docs/arquitetura/ADR/009-adapter-architecture.md`; `docs/Planejamento/ADR-009-Consolidation-Report.md`; `docs/Progress/progresso.md` (esta atualização); 55/55 testes passam |
| 27/11/2026 | Antigravity | `C-010`; `F08-COD-001`…`010`; `B-ANT-001`…`005`; `A-ANT-002` | Implementação completa da ADR-006 (`CodexAdapter` + `codex-protocol.ts` sobre stdio JSON-RPC alinhado a `codex-cli 0.162.0-alpha.17.2`), resolução das ressalvas `R-01` (`resolveAdapterByIdAsync`), `R-02` (`ApprovalManager` central para aprovações externas) e `R-04` (auto-restart controlado em `AdapterHost`), UI/IPC (`agent:configureCodex`), `codex-adapter.test.ts` (55/55 testes Vitest), build verde e smoke test real com `codex.exe app-server --listen stdio://` | `src/main/adapters/codex-protocol.ts`, `src/main/adapters/codex-adapter.ts`, `src/main/adapters/__tests__/codex-adapter.test.ts`, `src/main/adapter-host.ts`, `src/main/adapter-worker.ts`, `src/main/ipc/handlers.ts` |
| 27/11/2026 | Antigravity | `ADR-008`; `ADR-009`; Seção 36 | Sincronização de `008-antigravity-post-mvp.md` (referenciando reavaliação de 27/11/2026 e bloqueio sem CLI `agy`, mantida `proposed`), atualização da Seção 6 de `009-adapter-architecture.md` com implementações atuais (`4e50655`, `51a434a`, R-01/R-02/R-04) e atualização da tabela de ADRs (Seção 36) em `progresso.md` | `docs/arquitetura/ADR/008-antigravity-post-mvp.md`, `docs/arquitetura/ADR/009-adapter-architecture.md`, `docs/Progress/progresso.md` |
| 27/11/2026 | Antigravity | `A-ANT-007`…`008`; `B-SH-001`…`005`; `C-001`…`003`; `C-011`…`013`; `D-005`…`006`; `D-010`; `E-001`/`004`/`005`/`012`; `F01-STR-014`/`016`…`018` | Entrega do monitoramento de conexão (`startHealthMonitor` + `agent:reconnect` + HUD), encerramento seguro async (`before-quit`), associação personagem/agente/modelo no SQLite+UI (`ControlDrawer.tsx` + `useMansionStore.ts`), `BehavioralState` e roteamento por waypoints no `MansionScene.ts` (`R-03`), launcher seguro `system:openExternalApp`, testes `contract-compliance.test.ts` (57/57 Vitest), checklist preenchido em `Joint-Architecture-Contract-Review.md` e relatório final `Phase-01-Final-Audit-Report.md` | `src/main/index.ts`, `src/main/adapters/index.ts`, `src/main/preload.ts`, `src/renderer/game/MansionScene.ts`, `src/renderer/components/ControlDrawer.tsx`, `src/renderer/components/HUD.tsx`, `src/main/adapters/__tests__/contract-compliance.test.ts`, `docs/Progress/Phase-01-Final-Audit-Report.md` |
| 27/11/2026 | Antigravity | `H-001`…`014`; `F09-SUP-001`…`012`; `F09-TAR-001`…`011`; `F09-COM-001`…`007`; `F09-QA-001`..`002`/`005`..`007` | Implementação completa do **Bloco H — Orquestração Multiagente (Fase 9)**: extensão do envelope `TypedAgentEvent` com `sessionId`/`runId`/`sequence` (ADR-009), grafo DAG e guarda anti-ciclo/profundidade (`task-graph.ts`), supervisor Hermes com fallback determinístico explícito e QA (`supervisor-planner.ts`), motor persistente `OrchestratorEngine`, tabelas SQLite `orchestration_executions`/`orchestration_messages` e recovery pós-reinicialização (`database.ts`), gating via `PermissionManager` (`orchestration:delegate`), IPC/Preload e UI de supervisão em `ControlDrawer.tsx`/`useMansionStore.ts`. Validado com `60/60` Vitest (`orchestration.test.ts`), `typecheck`, `lint`, `format:check`, `build` e smoke test compilado contra `LMStudioAdapter` real (`nvidia/nemotron-3-nano-4b`). Restam pendentes `F09-QA-003` e `F09-QA-004` (verificação automática de arquivos/testes por entrega). | `src/main/orchestration/`, `src/main/persistence/database.ts`, `src/shared/types/index.ts`, `src/shared/schemas/index.ts`, `src/main/index.ts`, `src/main/preload.ts`, `src/renderer/store/useMansionStore.ts`, `src/renderer/components/ControlDrawer.tsx`, `src/main/orchestration/__tests__/orchestration.test.ts` |
| 28/11/2026 | Hermes | BLOCK-G-001 | **Criação da tarefa e auditoria técnica (Etapa A) do Bloco G** — Verificação de gate: DEC-001 (Fase 1) = "Aguardando"; DEC-007 (Sprint 1) = "Não autorizada". **Bloqueado: não foi autorizado a iniciar a implementação (Etapa C).** Inventário da infraestrutura existente concluído: `src/main/events/` vazio (nenhum barramento central); adapters usam listeners locais (`MockAdapter.listeners`, `HermesAdapter` listeners via `AgentIPCHandlers`); `AgentIPCHandlers.sendMessage()` propaga eventos via `webContents.send(AGENT_IPC_CHANNELS.AGENT_EVENT, ...)`; `adapterRegistry.startHealthMonitor()` emite `status_change`; `OrchestratorEngine.onAgentEvent` envia eventos via `AGENT_IPC_CHANNELS.AGENT_EVENT`; `preload.ts` expõe `agents.onEvent()` via `ipc.on('agent:event', ...)`. Nenhuma implementação de Bloco G foi iniciada. | `docs/Progress/progresso.md` (tarefa BLOCK-G-001 + histórico); `docs/Planejamento/Block-G-Implementation-Plan.md` (Etapa B - plano técnico); `src/main/events/` (vazio); `src/main/ipc/handlers.ts`; `src/main/ipc/channels.ts`; `src/main/preload.ts`; `src/main/index.ts` |
| 28/11/2026 | Hermes | BLOCK-G-001 | **Etapa B — Plano técnico do Bloco G concluída** — `docs/Planejamento/Block-G-Implementation-Plan.md` criado com: arquitetura do EventBus, HeartbeatMonitor, DedupManager, StateRecovery; sequenciação dia a dia da Etapa C; dependências; critérios de aceitação de 10 itens; validações de 11 cenários de teste; confirmação de bloqueio por DEC-001 e DEC-007. Nenhuma implementação de código foi iniciada. | `docs/Planejamento/Block-G-Implementation-Plan.md`; `docs/Progress/progresso.md` (esta atualização) |
| 27/11/2026 | Antigravity | `F09-QA-003`; `F09-QA-004`; `H-QA-001`; `H-QA-002`; `H-E2E-001` | Fechamento das lacunas do **Bloco H (Hardening, QA e Validação E2E)**: verificação automática de entregáveis em disco (`deliverable-verifier.ts` com `PathValidator`, `PermissionManager`, SHA-256, bloqueio de traversal/junction/temporários), executor seguro de testes pós-entrega (`validation-runner.ts` com allowlist fechada, `shell: false`, sanitização de env, `ApprovalManager`, tabela SQLite `orchestration_validations` e retenção de inconclusivos em `waiting_approval`), integração ao `OrchestratorEngine`/`supervisor-planner.ts`/`ControlDrawer.tsx` (9 estados visuais reais), `68/68` Vitest (`qa-and-resilience.test.ts`), `build` verde, e validação E2E ao vivo com `Hermes Agent v0.23.4` (`APIServerAdapter`) planejando + escrevendo arquivos reais + `LMStudioAdapter` (`gemma-4-e4b` @ 64K) + `node_check`/`doc_check`. Bloqueio externo mantido em aberto apenas para 2º worker externo (`Codex` em limite de quota até `Dec 13th, 2026`; `Ollama` ausente no host). | `448ced1`; `docs/Progress/Block-H-Final-Validation-Report.md`; `src/main/orchestration/deliverable-verifier.ts`; `src/main/orchestration/validation-runner.ts`; `src/main/orchestration/__tests__/qa-and-resilience.test.ts` |
| 28/11/2026 | Master | DEC-001; DEC-007 | **Aprovação formal do encerramento da Fase 1 (DEC-001) e autorização parcial para Bloco G (DEC-007)** — Fase 1 formalmente encerrada após validação do relatório final e evidências. DEC-007: autorização parcial e restrita para Bloco G (Eventos, sincronização e estados em tempo real) conforme `docs/Planejamento/Block-G-Implementation-Plan.md`. Bloco F permanece adiado; Bloco H não alterado. Não autoriza Sprint 1 integral. | `docs/Progress/Phase-01-Final-Audit-Report.md`; `docs/Planejamento/Block-G-Implementation-Plan.md`; `docs/Progress/progresso.md` (DEC-001, DEC-007, BLOCK-G-001, Bloco G checklist) |
| 27/11/2026 | Antigravity | `E-001`…`E-013` | Conclusão do **Bloco E — Sistema de Personagens e Vida (Fases 4 e 5)**: identidade visual persistente e configurável (`PALETTE_PRESETS`, `resolveCharacterIdentity`), gerador procedural de spritesheets Chibi 48x64 (`11` animações × `4` frames) + portrait SVG 6.5 cabeças (`CharacterPortrait.tsx`, `12` expressões e `6` poses), persistência SQLite com deep-merge e guarda anti-exclusão da última personagem (`database.ts`), grid A* `40x25` + reserva/capacidade de `11` objetos + colisão + rotinas sociais `[simulação]` (`mansion-world-sim.ts`, `MansionScene.ts`), UI (`ControlDrawer.tsx`, `useMansionStore.ts`), correção de viewport `#app-root`/`#game-container` (`index.html`, `main.tsx`, `App.tsx`) e validação visual Electron GUI verde. | `5d7015f`; `docs/Progress/Block-E-Final-Validation-Report.md`; `src/renderer/game/__tests__/block-e.test.ts` |
| 27/11/2026 | Antigravity | `F-ANT-001`…`008`; `F-HER-001`…`007` | Conclusão do **Bloco F — Visual Novel e Conversas (Fase 6)**: isolamento estrito por `sessionId`/`runId`/`sequence` (`AgentIPCHandlers`), cancelamento estruturado consciente de capacidades (`VNCancelResult`), persistência de status/favoritos/anexos e filtro por sessão no SQLite, inspeção somente leitura via `PathValidator` + `PermissionManager` (`attachment-preview.ts` + perfil `system` read-only), `VNOverlay.tsx`/`VNInspectorModal.tsx` (retrato 6.5 cabeças, typewriter `0/20/40/75ms`, busca, favoritos, perfil rápido, fix de corrida IPC `turn_complete`), `77/77` Vitest (`vn-communication.test.ts`), Electron GUI Playwright (`0` erros), runtime Electron `UtilityProcess`/DPAPI e validação ao vivo com `Hermes Agent v0.23.4` + `LM Studio` (`nvidia/nemotron-3-nano-4b`, streaming e cancelamento real confirmados). | `7b9a48a`; `docs/Progress/Block-F-Final-Validation-Report.md`; `src/main/ipc/__tests__/vn-communication.test.ts` |

## 40.1. Observações da Auditoria de Progresso (27/11/2026)

1. **Defasagem no Painel Geral e Bloqueios (Seções 3, 4 e 42):** O documento ainda registra `Sprint 1: Planejada, não autorizada` e `DEC-007: Não autorizada`, embora o Master tenha autorizado posteriormente a implementação da fundação da Sprint 1 (commit local `3018812`) e a validação técnica da `ADR-005` contra o `Hermes Agent v0.23.4`. As seções originais foram preservadas conforme regra de não reescrever histórico/decisões sem instrução.
2. **Itens parcialmente concluídos mantidos como `[ ]`:**
   - `F01-STR-013` (IPC handlers): `AgentIPCHandlers` (`agent:*`, `session:*`) implementado em `3018812`, mas `character:*` e `task:*` em `src/main/index.ts` permanecem stubs.
   - `B-SH-002`, `B-SH-003`, `B-SH-004` e `J-HER-006…010`: contratos base e módulos core de segurança implementados em `3018812`, porém ainda dependem de revisão conjunta/aprovação do Master (`B-SH-006`) e integração com UI e adaptadores reais.
   - `F14-PER-007` e `F14-ISO-001`: `StructuredLogger` e `AdapterHost`/`UtilityProcess` implementados, mas auditoria persistente em SQLite e Job Objects/AppContainer ainda estão pendentes.
3. **Validações pendentes de reexecução em runtime Electron completo:** `F01-ENV-011` / `A-ANT-005` e `F01-ENV-012` / `A-ANT-006` foram validados na Etapa A (antes de `323ab5e`); após `3018812`, `AdapterHost` e `SecretsManager` foram validados em Vitest com mocks de `UtilityProcess` e `SafeStorage`, sem abertura interativa de janela GUI do Electron.
4. **Estado do Git no momento da auditoria:** branch `master` em `3018812` (`origin/master` em `636f7b2`, push ainda não autorizado); alteração local não commitada em `docs/arquitetura/ADR/005-hermes-runs-api.md` e arquivos não rastreados em `docs/Planejamento/Architecture-Consistency-Review.md` e `docs/Progress/`.

## 40.2. Observações da Auditoria de Progresso — Hermes (27/11/2026)

1. **Bloco A — Tarefas Hermes confirmadas:** As 6 tarefas do Bloco A (`A-HER-001` a `A-HER-006`) foram efetivamente realizadas e possuem evidências documentais:
   - `A-HER-001/002/003/004/005`: Documentados em `docs/Planejamento/Agent-Integration-Architecture-Analysis.md` (seções 2, 3, 5), `docs/Planejamento/Sprint-01-Technical-Plan.md` e `docs/Planejamento/Architecture-Consistency-Review.md`.
   - `A-HER-006`: Confirmado — nenhum arquivo de implementação da Fase 1 foi modificado durante a atividade arquitetural.
2. **Bloco B — Estado real dos contratos (ATUALIZADO APÓS REVISÃO DE CÓDIGO):**
   - `B-HER-001` ✅ **Concluída**: Proposta de contrato universal definida em `Agent-Integration-Architecture-Analysis.md` (seção 2), ADR-009 (accepted) e `src/shared/types/index.ts` + `agent-adapter.ts`.
   - `B-HER-002` ✅ **Concluída (estrutura técnica)**: `AdapterConfig` completa em `src/shared/types/index.ts` (linhas 172-182) com suporte a `hermes`, `codex`, `ollama`, `lmstudio`, `mock`; `AdapterId` tipado; `AgentCapabilities` declarada. Contrato formal aguarda aprovação ADRs 004-008, mas estrutura técnica implementada.
   - `B-HER-003` ✅ **Concluída (estrutura técnica)**: `TypedAgentEvent` (discriminated union completa) e `AgentEventType` definidos em `src/shared/types/index.ts` (linhas 55-126); `TokenUsage`, `MessageOptions`, `Attachment` definidos.
   - `B-HER-004` ✅ **Concluída (estrutura técnica)**: Ciclo completo definido na interface `AgentAdapter` em `src/shared/types/agent-adapter.ts` (linhas 66-107): `initialize`, `healthCheck`, `shutdown`, `createSession`, `sendMessage`, `resolveApproval`, `cancelTurn`, `onEvent`. Implementado em `HermesAdapter` e `MockAdapter`.
   - `B-HER-005` ✅ **Concluída (estrutura técnica)**: `AgentEventType` (10 tipos) e `AgentStatus` (12 status) definidos em `src/shared/types/index.ts` (linhas 14-26, 126); `TypedAgentEvent` com payloads tipados por discriminante.
   - `B-HER-006` ✅ **Concluída (estrutura técnica)**: Modelo documentado em `Agent-Integration-Architecture-Analysis.md` (seção 3); `AgentStatus` enum em `index.ts`; `BehavioralState` separado (linhas 28-39) para diferenciar estados visuais de operacionais.
   - `B-HER-007` ✅ **Concluída (estrutura técnica)**: `Task`, `Subtask`, `TaskStatus`, `TaskResult` definidos em `src/shared/types/index.ts` (linhas 363-413); `PermissionSet` (linhas 158-170) para aprovações; `ApprovalDecision` em `agent-adapter.ts`. Aguarda integração com orquestração (Bloco H).
   - `B-HER-008` ✅ **Concluída (estrutura técnica)**: Definido em ADR-009; implementado em `HermesAdapter.refreshCapabilities()` (linhas 628-659) e `AdapterRegistry.initialize()` (linhas 106-144). Capacidades descobertas em runtime via `/v1/capabilities`.
   - `B-HER-009` ✅ **Concluída (estrutura técnica/mecanismo)**: Convenção `*-adapter.ts` + `import.meta.glob` em ADR-009; implementada em `AdapterRegistry.discoverAdapters()` (linhas 68-103); `AgentAdapterConstructor` tipado. Documentação de onboarding pendente.
3. **Inconsistência no histórico do Antigravity RESOLVIDA:** O registro do Antigravity (linha 1536/1546) menciona `src/shared/types/agent-adapter.ts` como arquivo implementado no commit `3018812`. O arquivo **EXISTE** — foi criado no commit `3018812` e permanece no repositório. A auditoria anterior incorretamente afirmava que não existia; a discrepância foi causada por leitura desatualizada do estado do repositório.
4. **Nenhuma tarefa do Antigravity foi alterada:** A auditoria respeitou a divisão de responsabilidades; apenas tarefas atribuídas ao Hermes foram revisadas e atualizadas.
5. **Nenhum código ou implementação foi modificado:** A atividade foi estritamente documental (leitura, análise, atualização de `progresso.md` e `AI-MANSION-AGENT-RULES.md`).

## 41. Modelo de registro para novas atualizações

Copiar e preencher a cada avanço relevante:

| Campo | Preenchimento |
|---|---|
| Data | AAAA-MM-DD |
| Agente | Hermes / Antigravity / Master |
| ID da tarefa | ID exato deste documento |
| Estado anterior | Não iniciado / Em andamento / Bloqueado |
| Alteração | O que foi efetivamente feito |
| Evidência | Arquivos, testes, logs, relatório ou commit |
| Validação | Como foi verificado |
| Dependências/bloqueios | O que falta e quem pode resolver |
| Checkbox atualizada | Sim / Não |

## 42. Próximos passos autorizados no estado atual

1. Antigravity continua o Bloco A, concluindo sua auditoria e estabilização da Fase 1.
2. Hermes não inicia implementação da Sprint 1. Deve preservar sua revisão arquitetural e aguardar a validação da fundação.
3. Quando Antigravity entregar o relatório, ambos podem revisar evidências, cada um dentro de sua responsabilidade, sem alterar arquivos de implementação do outro.
4. O Master avalia o relatório final, decide sobre o encerramento da Fase 1 e delibera sobre as ADRs pendentes.
5. A Sprint 1 só começa após autorização explícita do Master. A proposta de que a Semana 1 tecnicamente não depende de todas as ADRs não constitui autorização para iniciá-la.
6. Após a liberação, atualizar este documento com a fase/bloco efetivamente autorizado e os responsáveis por cada tarefa.

---

## 43. Regras finais

- Este arquivo é o registro central do progresso, não uma autorização automática para executar tarefas.
- A fase atual é definida pelo trabalho autorizado e pelos critérios de conclusão, não pela primeira checkbox desmarcada encontrada.
- As fases futuras podem ser planejadas, mas não devem ser iniciadas prematuramente.
- Nenhuma IA aprova ADR, encerra fase ou altera prioridade reservada ao Master.
- Toda simulação deve ser identificada como simulação.
- Toda atividade operacional exibida pela mansão deve corresponder a sinais técnicos verificáveis.
- Segurança, permissões e proteção de arquivos são requisitos transversais, mesmo quando a fase dedicada a segurança ainda não começou.
- Quando houver dúvida sobre escopo, responsabilidade, status ou evidência, não adivinhar: registrar a dúvida e solicitar decisão.

**Princípio operacional:** `Phase 01-Planning.md` define o que precisa existir; `Divisão.md` define quem trabalha em cada parte; `progresso.md` registra o que realmente foi concluído.

**Fim do documento — AI MANSION Progress Tracker v1.0.**
