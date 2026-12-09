# Arquitetura do Sistema Organizacional e Workflows Autônomos (AI MANSION)

**Status:** Especificação Técnica & Implementação Modular (`ORG-001`..`ORG-010`)  
**Extensão Formal de:** `Phase 01-Planning.md` (Fase 9 / Bloco H, Fases 13–14 / Bloco J, Bloco I)  
**ADRs relacionadas:** `ADR-005`, `ADR-006`, `ADR-007`, `ADR-009`, `ADR-010`  
**Diretório raiz:** `D:\Github\AI MANSION`

---

## 1. Princípios Arquiteturais e Reuso

Este módulo evolui a base existente da AI MANSION **sem criar um segundo motor de orquestração, segundo banco SQLite ou segundo barramento de eventos**:

- **Electron Main Process (`src/main/`)**: autoridade única sobre persistência SQLite (`MansionDatabase`), segurança (`PermissionManager`, `ApprovalManager`, `PathValidator`, `SecretsManager`), prompts versionados, orquestração (`OrchestratorEngine`, `SupervisorPlanner`, `task-graph.ts`, `deliverable-verifier.ts`, `validation-runner.ts`), coordenação em tempo real (`MansionRuntime`, `EventBus`) e agendamento contínuo.
- **Adaptadores (`AdapterRegistry` / `AdapterHost` / `UtilityProcess`)**: conexões reais com provedores (`HermesAdapter`, `CodexAdapter`, `OllamaAdapter`, `LMStudioAdapter`, `MockAdapter`), isoladas por sessão (`sessionId` + `runId`).
- **Renderer React (`src/renderer/`)**: painel administrativo **Organização** integrado ao `HUD` / `useMansionStore` ao lado do `ControlDrawer`, consumindo IPC tipado via `preload.ts`.
- **Godot 4.7 (`godot/`)**: permanece exclusivamente como apresentação visual, recebendo apenas estados operacionais e snapshots via `MansionRuntime` / `LocalBridgeServer` — **zero lógica organizacional ou de planejamento em GDScript**.

### Separação Estrita de Identidade

1. **Adaptador/Provedor (`AdapterId`)**: conexão técnica (`hermes`, `codex`, `ollama`, `lmstudio`, `mock`) com `AgentCapabilities` reais.
2. **Perfil Organizacional (`OrganizationalAgentProfile`)**: papel profissional, departamento, supervisor, prompts, skills, ferramentas, permissões e limites operacionais. Múltiplos perfis podem reutilizar o mesmo provedor/modelo (ex.: dois agentes no `hermes` como `Roteirista` e `Revisor`) com **sessões, identidade e contexto estritamente isolados** via `sessionId` único por execução.
3. **Personagem Visual (`Character`)**: representação na mansão (sprite/retrato, estação de trabalho, local de descanso), vinculada opcionalmente via `characterId`.

---

## 2. Hierarquia Organizacional

```text
Organização (Prompt Global + Políticas de Segurança Não-Sobregraváveis)
  └── Departamento (departments)
        ├── Gerente / Regras operacionais / Workflows associados
        ├── Cargos (organizational_roles) — função, critérios de qualidade, skills, superior
        └── Perfis de Agentes (organizational_agents) — provedor/adaptador, modelo, cargo,
              supervisor (profileId), limites de execução, disponibilidade, characterId?
```

- Exclusão de departamentos, cargos ou perfis com referências ativas ou históricas preserva integridade referencial bloqueando remoção destrutiva e oferecendo **desativação** (`active = false` / `availability = 'disabled'`) sem perda de histórico.

---

## 3. Composição e Versionamento de Prompts

Ordem fixa de composição (`PromptComposer`), da camada de maior autoridade estrutural para a contextual:

1. **`[SISTEMA / SEGURANÇA IMUTÁVEL]`**: diretrizes obrigatórias do runtime e limites do `AI-MANSION-AGENT-RULES.md`. Nenhuma camada inferior pode desativar permissões, `PathValidator` ou `ApprovalManager`.
2. **`[GLOBAL]`** (`scope = 'global'`, `targetId = 'global'`)
3. **`[DEPARTAMENTO]`** (`scope = 'department'`, `targetId = departmentId`)
4. **`[CARGO]`** (`scope = 'role'`, `targetId = roleId` + responsabilidades e critérios de qualidade/conclusão)
5. **`[AGENTE]`** (`scope = 'agent'`, `targetId = agentProfileId`)
6. **`[TAREFA / HANDOFF]`**: objetivo, instruções da etapa, contexto estruturado recebido via `TaskHandoff`, feedback de revisão e critérios de aceitação.

**Garantias:**
- Todas as alterações em níveis `global | department | role | agent` são persistidas em `prompt_versions` com número de versão monotônico, autor, timestamp, resumo e hash SHA-256.
- Validação prévia rejeita texto vazio e bloqueia padrões de segredos/credenciais (`API_SERVER_KEY`, `NVIDIA_API_KEY`, tokens `sk-`, `nvapi-`, `ghp_`, `Bearer`, chaves privadas PEM).
- Comparação linha a linha entre quaisquer duas versões e restauração não-destrutiva (cria nova versão com `restoredFromVersionId`).
- **Snapshot imutável por execução**: ao iniciar execução ou etapa de workflow, `task.metadata.promptSnapshot` grava as versões exatas e o prompt composto; edições futuras não afetam tarefas em andamento ou passadas.

---

## 4. Workflows, Handoffs Idempotentes e Ciclo de Supervisão

### 4.1 Modelo de Workflows (`workflow_definitions`, `workflow_versions`, `workflow_steps`)
- Etapas conectadas por grafo DAG (`dependsOnStepKeys`), suportando execução **sequencial** e **paralela** com validação prévia contra ciclos (`findDependencyCycle`).
- Atribuição por **agente específico** (`assigneeProfileId`) ou **cargo** (`roleId`) com seleção automática de agente elegível (disponibilidade + saúde real do adaptador + capacidades + `PermissionManager` + limites de concorrência).
- Condições de encaminhamento (`always`, `on_upstream_approved`, `on_previous_output_nonempty`, `on_metadata_match`), critérios de entrada/conclusão, entregáveis esperados, validações pós-entrega, timeout, `maxRetries`, `maxRevisions` e política de falha/escalonamento (`retry | reassign | escalate | fail`).
- Workflows podem ser salvos e clonados como modelos (`isTemplate = true`), além de versionados em `workflow_versions`.

### 4.2 Transferência Automática (`task_handoffs`)
- Operação persistente e **idempotente** protegida por chave única (`UNIQUE(idempotency_key)` no SQLite).
- Carrega objetivo original, instruções da etapa destino, remetente/destinatário (perfil, cargo, departamento, adaptador), versão do workflow, resultado/resumo produzido, arquivos verificados (`DeliverableCheckItem[]` com SHA-256), referências, critérios de aceitação, histórico resumido e observações do remetente.
- Se o destinatário falhar ou estiver indisponível, a `DeliverableVersion` do remetente e o registro em `task_handoffs` permanecem íntegros e a etapa permanece recuperável/reatribuível.

### 4.3 Supervisão Formal (`review_decisions`, `deliverable_versions`)
- Entregas produzem registros imutáveis em `deliverable_versions` (`version = 1, 2, ...`).
- Estados formais de revisão: `pending_review`, `approved`, `rejected`, `revision_requested`, `escalated`.
- Avaliações produzem estrutura validada por Zod (`decision`, `summary`, `issues[]` com severidade e mudança requerida, `nextAssignee`, `justification`, `attempt`, `reviewerType: 'supervisor' | 'master'`).
- **Regra fail-closed:** entrega nunca é aprovada automaticamente sem atender aos critérios objetivos/QA (`DeliverableVerifier` + `ValidationRunner` + avaliação do supervisor designado — que pode ser qualquer perfil supervisor compatível, não apenas Hermes). Avaliações inconclusivas transitam para `escalated` (`waiting_approval`) para intervenção do Master.
- Quando uma etapa de revisão (`Revisor` ou `Supervisor`) retorna `revision_requested`, o motor reabre automaticamente a etapa produtora alvo com os apontamentos estruturados (respeitando `maxRevisions`), cria nova tentativa e nova `DeliverableVersion`, e reencaminha à revisão após correção; excedendo o limite de revisões, escala automaticamente ao superior/Master para impedir loops infinitos.

---

## 5. Migrações SQLite & Segurança

Tabela `schema_migrations` controla migrações aditivas e transacionais sem apagar dados existentes:
- `v1`: schema legado (`characters`, `tasks`, `sessions`, `conversations`, `audit_logs`, `orchestration_*`).
- `v2_organizational_system`: tabelas `departments`, `organizational_roles`, `organizational_agents`, `prompt_versions`, `workflow_definitions`, `workflow_versions`, `workflow_steps`, `projects`, `project_members`, `task_handoffs`, `deliverable_versions`, `review_decisions`, `work_schedules`, `schedule_executions`, além de índices de integridade e idempotência.

**Segurança:**
- Permissões efetivas calculam **interseção restritiva** (nunca elevação): `cargo` apenas delimita/restringe ferramentas e baseline dentro do teto aprovado pelo `PermissionManager`, departamento e capacidades reais do adaptador.
- Escopo `system_security_guard` é injetado em runtime e protegido contra modificação por prompts de agente/tarefa.
- Todas as operações mutáveis são validadas com Zod, passam pelo `PermissionManager`/`PathValidator` aplicável e são gravadas em `audit_logs` com `sanitizeForLogging`.

---

## 6. Como Adicionar Novos Cargos e Agentes

1. **Cargo (`Cargos`)**: criar novo cargo definindo nome, responsabilidades, instruções de sistema, skills recomendadas, subconjunto de ferramentas permitidas, critérios de qualidade/conclusão e eventual cargo superior.
2. **Perfil Organizacional (`Agentes`)**: criar perfil vinculando um adaptador conectado (`hermes`, `codex`, `ollama`, `lmstudio`, `mock`) — opcionalmente especificando `modelId` e uma `Character` visual existente — atribuindo departamento, cargo, supervisor, limites de concorrência/timeout e restrições de diretório/ferramentas.
3. **Prompts (`Prompts`)**: definir versões específicas por departamento, cargo ou agente; inspecionar o **Prompt Composto** antes de executar projetos/workflows.

---

## 7. Agendamentos Contínuos, IPC, Runtime e Interface "Organização"

- **Agendamentos (`ScheduleManager`, `src/main/orchestration/schedule-manager.ts`):** suporta agendamentos `interval`, `daily` (`HH:MM`) e `once`, com política `overlapPolicy: 'skip_if_running' | 'queue'` que evita execuções sobrepostas, registra cada disparo em `schedule_executions` sem sobrescrever históricos anteriores e reativa fluxos novos rastreáveis em `MansionDatabase`.
- **Sincronização com `MansionRuntime` e LocalBridgeServer:** `OrchestratorEngine` publica eventos organizacionais (`workflow_started`, `workflow_completed`, `workflow_failed`, `handoff_created`, `handoff_delivered`, `review_decision`, `schedule_triggered`, `organization_updated`) e atividades de personagens vinculados (`handleCharacterActivity`), enquanto `GET /v1/organization` oferece snapshot somente-leitura sem transferir lógica de planejamento ao cliente Godot.
- **IPC e Store (`src/main/index.ts`, `src/main/preload.ts`, `src/renderer/store/useMansionStore.ts`):** namespace tipado `window.aiMansion.org.*` cobre Departamentos, Cargos, Perfis, Prompts (versões/comparação/restauração/preview/snapshot de tarefa), Workflows DAG, Projetos, Handoffs, Entregáveis, Revisões (Master e supervisão), Reatribuição/Pausa/Retomada e Agendamentos.
- **Interface Administrativa (`src/renderer/components/OrganizationDrawer.tsx` + `src/renderer/components/org/`):** acessível pelo botão **Organização** do `HUD`, composta por 8 abas modulares:
  - `A. Departamentos` · `B. Agentes` · `C. Cargos` · `D. Prompts` (histórico, diff LCS, restauração, preview hierárquico e snapshot congelado) · `E. Workflows` (construtor DAG e templates) · `F. Projetos` (execução, handoffs e entregas versionadas) · `G. Revisões` (intervenção do Master com justificativa obrigatória e retomada pós-queda) · `H. Monitoramento` (métricas e agendamentos).

---

## 8. Matriz de Testes e Validação Executada

- **Suíte automatizada (`npm test`):** `20/20` arquivos, `141/141` testes passando, incluindo `src/main/orchestration/__tests__/organizational-workflows.test.ts` (8 cenários end-to-end cobrindo persistência pós-reabertura SQLite, integridade referencial, bloqueio de segredos/bypass, snapshot imutável, interseção restritiva de permissões, rejeição de ciclo DAG, ramos paralelos, isolamento de sessões por perfil no mesmo adaptador, fluxo completo da Seção 16 `Roteirista -> Editor -> Revisor -> Supervisor` com pedido de correção -> v2 -> aprovação, escalonamento anti-loop, rejeição com justificativa obrigatória, failover por cargo offline, condição de roteamento, retomada pós-queda e agendamentos contínuos com `skip_if_running`).
- **Validação integrada ao vivo (`Hermes v0.23.4`):** workflow real multi-etapas (`Helena Roteirista Live -> Beatriz Revisora Live -> Hermes Supervisor Live`) executado com o `HermesAgent` real sobre NVIDIA Nemotron, concluindo com status `completed`, `2` handoffs idempotentes, `3` entregáveis versionados, `3` decisões de revisão registradas e persistência confirmada após reabertura do banco SQLite. Segundo provedor externo (`LM Studio`/`Ollama`/`Codex`) não estava ativo/instalado no ambiente durante a sondagem final; integração multi-adaptador (`hermes` + `codex`) coberta na suíte contratual em `organizational-workflows.test.ts`.

