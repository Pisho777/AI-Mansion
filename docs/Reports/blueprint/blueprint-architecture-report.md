# Blueprint Visual Organization — Etapa A: avaliação e arquitetura

**Data:** 2026-12-18 · **Agente:** Claude Code · **Branch:** `claude/youthful-goldberg-1c401e` (a
partir de `main` 1.5.2, `4e54108`) **Pedido:** "AI MANSION — Blueprint Visual Organization" (Master,
2026-12-18), Etapa A.

Este documento é a avaliação curta exigida pela seção 13 do pedido. Ele registra o que existe no
código hoje (verificado, não presumido pelos documentos antigos), onde estão as duplicações reais e
a arquitetura escolhida para o Blueprint. Os itens marcados como **decisão** podem ser revistos pelo
Master antes da Etapa C, quando passam a afetar dados existentes.

---

## 1. O que já existe e será reaproveitado

| Conceito do pedido                    | Já existe no código                                                                                                                                                                             | Situação                                                                                                          |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Organization                          | `channels` (ADR-013, aprovada) com `channel_id` em agentes, workflows, projetos, tarefas, sessões, entregas, handoffs, revisões e auditoria; workspace, contas, ferramentas e memória por canal | Fronteira de isolamento completa e testada (16 testes de acesso cruzado). Configurações são específicas de vídeo. |
| Department                            | `departments` (`organization-repository.ts`)                                                                                                                                                    | Sem `channel_id`. **Nome único global** (`UNIQUE`).                                                               |
| Role                                  | `organizational_roles` com categoria, capacidades, formatos de entrada/saída, critérios, limites, cargo superior, substitutos                                                                   | Sem `channel_id`. Nome único global. 10 cargos de vídeo semeados por `seedVideoProductionRoles` sem sobrescrever. |
| Agent                                 | `organizational_agents` = `OrganizationalAgentProfile` (ADR-012: conta, modelo, prompt, ferramentas, permissões, supervisor, departamento, cargo, personagem opcional)                          | Fonte única do agente operacional. Correto.                                                                       |
| ModelAssignment                       | `providerConfigId` + `modelId` no agente; `provider_models` descobertos do provedor                                                                                                             | Reaproveitado sem tabela nova.                                                                                    |
| Connection — hierarquia               | `agent.supervisorProfileId`, `department.managerProfileId`, `agent.departmentId`, `agent.roleId`, `role.superiorRoleId`                                                                         | Já persistido como campos.                                                                                        |
| Connection — execução                 | `WorkflowStep.dependsOnStepKeys` (DAG, detecção de ciclo em `task-graph.ts`)                                                                                                                    | Já persistido.                                                                                                    |
| Connection — dados                    | `role.expectedInputFormat/OutputFormat`, `step.expectedDeliverables`, contratos versionados `*.v1` em `shared/schemas/video-deliverables.ts`                                                    | Existe como dado; não há verificação de compatibilidade entre etapas.                                             |
| Workflow                              | `workflow_definitions` + `workflow_steps` + `workflow_versions`; etapas `execution`, `review`, `supervisor_approval`; roteamento condicional; retry/revisões/escalonamento                      | Um único modelo de workflow, já DAG.                                                                              |
| Task / Handoff / Deliverable / Review | `OrchestratorEngine` (2.8 mil linhas), `HandoffManager`, `deliverable_versions` versionadas, `review_decisions`, recuperação pós-reinício, `waiting_approval`, anti-loop de revisões            | Motor de execução existente. O Blueprint não o substitui.                                                         |
| Conversation                          | `sessions` + `conversations`, com `agent_profile_id` e `channel_id` (v9/v10)                                                                                                                    | Persistente. A Central ainda exige uma personagem para abrir conversa.                                            |
| GovernancePolicy                      | `PermissionManager` (default-deny, interseção cargo ∩ canal), `ApprovalManager`, `usage_limits` (notify/confirm/block por agente/conta/modelo/global)                                           | Não existe política de **autonomia administrativa** nem orçamento por organização.                                |
| OrganizationVersion                   | `prompt_versions`, `workflow_versions`                                                                                                                                                          | Não existe versão da estrutura da organização.                                                                    |
| Auditoria                             | `audit_logs` (ação + payload)                                                                                                                                                                   | Sem antes/depois estruturado, sem reversão.                                                                       |
| Template YouTube                      | `farm/video-roles.ts` (10 cargos, prompts, critérios) e `farm/video-pipeline.ts` (workflow de 10 etapas)                                                                                        | Fonte válida para a Etapa F.                                                                                      |

## 2. Duplicações reais encontradas

1. **Dois editores de workflow com capacidades diferentes** sobre o mesmo modelo:
   `org/WorkflowsTab.tsx` (DAG completo, na aba Organização) e `central/LinearWorkflowEditor.tsx` +
   `team-workflow-model.ts` (linear, na aba "IAs & Workflows"). O dado é o mesmo; a duplicação é de
   interface. O Blueprint substitui os dois (Etapa G).
2. **Três telas editam o mesmo agente:** `org/AgentProfilesTab.tsx`,
   `central/AgentWorkProfileEditor.tsx` (aba "IAs & Workflows") e `central/AgentDetailPage.tsx` (aba
   Agentes, via personagem).
3. **Campos legados na personagem que repetem o agente:** `Character.agentId`, `modelId`,
   `department`, `function`, `tools`. Desde a ADR-012 o vínculo efetivo é resolvido pelo agente
   (`runtime/agent-binding.ts`), mas a tela de Agentes ainda mostra e grava esses campos.
4. **Duas entradas para a organização:** `central/OrganizationPage.tsx` (oito abas) e
   `OrganizationDrawer.tsx` (HUD).
5. **Conversa separada da organização:** `central/AgentChatPage.tsx` pede uma personagem "que
   apresenta" a conversa (ADR-012, alternativa 2 adiada).

Não há cadastro paralelo de agentes no banco: `organizational_agents` já é a fonte única. As
duplicações são de **tela**, não de **dado** — o que torna a migração de interface segura.

## 3. Decisões de arquitetura

### 3.1 Organização = canal generalizado (**decisão**)

A organização reutiliza a tabela `channels` e toda a fronteira de isolamento da ADR-013, em vez de
criar uma segunda tabela `organizations`. Duas fronteiras de isolamento seriam exatamente o "segundo
sistema paralelo" que o pedido proíbe, e a ADR-013 já isola agentes, workflows, projetos, tarefas,
sessões, contas, ferramentas, memória e arquivos.

- `ChannelSettings` ganha `kind: 'video_channel' | 'organization'`. Configurações de vídeo continuam
  valendo só para `video_channel`.
- Recursos com `channel_id NULL` formam a **Organização principal** (o comportamento atual,
  preservado sem migração de dados).
- Na interface o termo passa a ser "Organização"; "canal" continua sendo o tipo de organização de
  vídeo.

### 3.2 O grafo é uma projeção das entidades, não um cadastro novo

O Blueprint não grava "nós" e "arestas" como fonte de verdade. Ele lê as entidades existentes e as
apresenta como grafo; editar o grafo gera **operações** sobre essas entidades.

| Nó           | Entidade                                      | Aresta                           | Campo que a persiste                            |
| ------------ | --------------------------------------------- | -------------------------------- | ----------------------------------------------- |
| Organização  | `channels` / principal                        | hierarquia orquestrador → agente | `agent.supervisorProfileId`                     |
| Orquestrador | agente indicado na política da organização    | hierarquia chefe → departamento  | `department.managerProfileId`                   |
| Departamento | `departments`                                 | pertence a                       | `agent.departmentId`                            |
| Cargo        | `organizational_roles`                        | ocupa                            | `agent.roleId`                                  |
| Agente       | `organizational_agents`                       | execução etapa → etapa           | `step.dependsOnStepKeys`                        |
| Workflow     | `workflow_definitions` (etapas como subgrafo) | dados                            | `step.expectedDeliverables` / formatos do cargo |

Só o que é puramente visual ganha tabela própria: posição, tamanho, recolhimento e grupos
(`blueprint_layouts`). A posição de um nó nunca afeta identidade ou execução.

### 3.3 Uma única porta de escrita: `BlueprintService.applyOperations`

Toda alteração estrutural — do Master pelo editor ou de uma IA pela autonomia administrativa — passa
por uma lista de operações tipadas (Zod) aplicada em **uma transação** no backend:

```
createEntity | updateEntity | deleteEntity | connect | disconnect | moveNodes
```

Para cada lote o serviço:

1. valida o contrato e as regras de grafo (ciclos, portas incompatíveis, referências quebradas,
   isolamento entre organizações);
2. verifica a permissão do autor **no backend** (`master` sempre pode; `ai:<agentId>` passa pela
   política de autonomia, seção 3.5);
3. aplica pelos repositórios existentes (mesma validação das telas atuais);
4. grava uma `OrganizationVersion` e as linhas do registro de alterações com antes/depois;
5. devolve as operações inversas, usadas no **undo/redo** do editor e na reversão de alterações
   feitas por IA.

### 3.4 Persistência nova (migração v11, aditiva)

| Tabela / coluna                                             | Para quê                                                                                                                                                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `departments.channel_id`, `organizational_roles.channel_id` | Departamentos por organização; cargos globais (biblioteca) ou da organização.                                                                                                         |
| Reconstrução de `departments` e `organizational_roles`      | Trocar `UNIQUE(name)` global por unicidade **por organização**; sem isso o template não pode ser instalado duas vezes. Feita com `foreign_keys` desligado e cópia integral dos dados. |
| `blueprint_layouts`                                         | Posição/tamanho/grupo por nó e por escopo (organização ou workflow).                                                                                                                  |
| `organization_versions`                                     | Snapshot da estrutura por versão, autor (`master`/`ai`) e resumo.                                                                                                                     |
| `organization_changes`                                      | Registro auditável: quem pediu, qual IA executou, entidade, antes, depois, justificativa, aprovação, resultado.                                                                       |
| `governance_policies`                                       | Por organização: modo de autonomia (1–4), permissões independentes, orçamento, orquestrador, limites de delegação e de criação de agentes.                                            |

### 3.5 Autonomia e orçamento

- Modo de autonomia e permissões independentes (criar/editar/excluir agente, cargo, departamento,
  hierarquia, workflow, modelo, ferramentas, permissões, orçamento, ações externas) ficam em
  `governance_policies`. Exclusão de estrutura crítica e alteração de permissões sensíveis exigem
  aprovação do Master em qualquer modo.
- No modo "com aprovação", o lote da IA vira uma **proposta** pendente no `ApprovalManager`; só é
  aplicado depois da aprovação, pelo mesmo `applyOperations`.
- Orçamento reaproveita `usage_limits` e o `UsageTracker`, com novo escopo `organization` e contagem
  separada de **criação** (operações administrativas) e **execução** (inferência).
- O motor continua dono de timeout, cancelamento, retentativas e anti-loop. Ao atingir o orçamento a
  tarefa fica em estado explícito; nunca é dada como concluída.

### 3.6 Interface

- Editor com `@xyflow/react` (MIT, mantido, compatível com React 18): pan, zoom, minimapa, seleção
  múltipla, portas e arestas. Busca, menu de contexto, undo/redo, alinhamento automático e validação
  são do AI MANSION. Estilo apenas com os tokens Mansion Noir (`styles/tokens.css`).
- Painel de propriedades contextual por tipo de nó, com seções básicas visíveis e avançadas
  recolhidas.
- Organograma, Conversas, Execução e a mansão 3D leem as mesmas entidades. O Godot continua
  recebendo agentes e sessões pelo bridge atual; nada de orquestração no Godot.

## 4. Riscos de migração

| Risco                                                                        | Mitigação                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reconstruir `departments`/`organizational_roles` com FKs apontando para elas | Migração com `foreign_keys=OFF` fora da transação, cópia 1:1, `foreign_key_check` antes de religar, teste sobre banco v10 com dados. Backup automático já existe (`backup-service.ts`) antes de migrar.                     |
| Telas antigas gravando campos legados da personagem                          | Só remover na Etapa G, depois que Blueprint + painel cobrirem a edição; até lá as duas telas usam o mesmo IPC.                                                                                                              |
| Undo de exclusão                                                             | Exclusão de agente/departamento é lógica (`active=false`) quando há histórico; exclusão física só sem referências. O inverso recria a partir do snapshot.                                                                   |
| IA criando agentes sem modelo autenticado                                    | `applyOperations` recusa agente "ativo" sem conta/modelo disponível; ele nasce como rascunho (`availability: 'disabled'`) com motivo visível.                                                                               |
| Trabalho de outros agentes                                                   | Arquivos novos em `src/main/blueprint/`, `src/shared/types/blueprint.ts`, `src/renderer/components/blueprint/`. Mudanças em arquivos compartilhados (`index.ts`, `preload.ts`, `migrations.ts`, repositórios) são pontuais. |

## 5. Plano executável

| Etapa | Entrega                                                                                             | Critério de pronto                                                                            |
| ----- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| B1    | Tipos e schemas `blueprint`, migração v11, repositório de layout/versões/alterações/política        | Teste de migração sobre banco v10 com dados; testes do repositório                            |
| B2    | `BlueprintService`: projeção do grafo, `applyOperations`, validação, versões, inversos              | Testes: conectar/desconectar hierarquia, ciclo recusado, porta incompatível, isolamento, undo |
| B3    | IPC `blueprint:*` + preload + store                                                                 | Typecheck/lint                                                                                |
| B4    | Editor (canvas, nós, portas, painel, busca, minimapa, undo/redo, validação) na Central              | Uso real no app + teste do modelo do editor                                                   |
| C     | Organização = canal generalizado; departamentos/cargos por organização; conversa a partir do agente | Testes de isolamento; conversa sem personagem                                                 |
| D     | Executar workflow do Blueprint pelo `OrchestratorEngine` e destacar o caminho                       | Execução real com adaptador disponível                                                        |
| E     | Autonomia administrativa (ferramenta do orquestrador gerando operações), aprovação, orçamento       | Testes de permissão, aprovação e limite                                                       |
| F     | Template Estúdio de Vídeo YouTube a partir de `video-roles.ts`/`video-pipeline.ts`; galeria         | Instalação idempotente, duas vezes, sem sobrescrever                                          |
| G     | Migrar telas (Organização, IAs & Workflows, Agentes) para visões do mesmo dado                      | Nenhum editor concorrente restante                                                            |
| H     | Validação dos 8 testes de aceitação                                                                 | `blueprint-validation-report.md`                                                              |

## 6. Arquivos lidos nesta etapa

`docs/Progress/progresso.md` (§33-G, §46, §51, §56, §70–78), `docs/Progress/Divisão.md`,
`docs/seguranca/AI-MANSION-AGENT-RULES.md` (§6, §7), `docs/arquitetura/Design-System-AI-MANSION.md`,
ADR-012, ADR-013; código: `shared/types/{organization,channel,central,index}.ts`,
`persistence/{migrations,organization-repository,database}.ts`,
`orchestration/organization-service.ts`, `farm/{video-roles,video-pipeline}.ts`,
`central/{OrganizationPage,AgentChatPage,team-workflow-model,MasterCommandCenter}.tsx`,
`main/index.ts` (IPC `org:*`), `main/preload.ts`.
