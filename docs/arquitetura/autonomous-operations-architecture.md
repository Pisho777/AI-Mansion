# Gerente de Operações Autônomo (OPS-AUTO)

Status: implementado no branch `claude/upbeat-maxwell-bb696b` (commit local, sem push). Validado por
testes automatizados; ainda **não validado no app real/3D**.

Este documento descreve o que já existia no Orquestrador Geral (auditoria), o que foi acrescentado e
como o Master configura e acompanha o comportamento.

---

## 1. Arquitetura encontrada (auditoria)

| Área                      | Já existia                                                                                                              | Lacuna encontrada                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Planejamento e DAG        | `OrchestratorEngine` + `task-graph`: dependências, detecção de ciclos, profundidade de delegação, fila (`processQueue`) | Nada a refazer: reaproveitado                                                                                                 |
| Execução                  | `executeTaskOnce`, `HandoffManager`, isolamento de canal (ADR-013), `PathValidator`                                     | —                                                                                                                             |
| Verificação de entregas   | `verifyDeliverables`: arquivo existe + sha256                                                                           | **Não abria o conteúdo**: arquivo vazio ou sem os campos passava                                                              |
| Revisão formal            | `evaluateWithFormalReview` (`supervisor-planner.ts`) com JSON estruturado                                               | O revisor via só o **texto da resposta** do agente e a lista de arquivos, nunca o conteúdo: caso Canal A (`roteiro/pauta.md`) |
| Retentativas/revisões     | `retryPolicy` (maxRetries, maxRevisions), escalada ao Master                                                            | Repetia a mesma tentativa; tarefa com agente indisponível ficava `pending` para sempre                                        |
| Recuperação após reinício | `recoverAndResumePending(false)` marca `running` → `failed` com `recoveredFromCrash`                                    | Não retomava sozinho; dependia do Master chamar `resumeInterruptedWorkflow`                                                   |
| Governança                | Blueprint `GovernancePolicy` (modos de autonomia, orçamento `maxModelCallsPerDay`)                                      | Gravada mas **não aplicada pelo motor**                                                                                       |
| Memória                   | `character-memory-service` (memória de personagem)                                                                      | Sem memória operacional (falhas, correções, desempenho)                                                                       |
| Supervisor                | —                                                                                                                       | Não existia laço de supervisão                                                                                                |

Bugs encontrados e corrigidos no motor:

1. **Tarefa parada em "pendente" após revisão**: a auto-revisão chamava `processQueue` enquanto a
   tarefa ainda estava em `launchingTasks`, então ela era pulada e ficava parada até outro evento.
   Agora `executeTask` reagenda a fila no `finally` quando a tarefa voltou para `pending/assigned`.
2. Escalada por limite de revisões e `failTask` não emitiam evento: o Master (e o supervisor) não
   eram avisados. Agora emitem `task_reviewed` / `execution_failed`.

## 2. O que foi implementado

```
MASTER (Bruno)
  └─ Orquestrador Geral (OrchestratorEngine)  ←─ ganchos ─┐
       ├─ Orquestradores de Canal (channelId)             │
       │    └─ Funcionários (agentes)                     │
       └─ OperationsSupervisor ───────────────────────────┘
            ├─ Contratos de tarefa versionados (task_contracts)
            ├─ Validador independente (lê os arquivos)
            ├─ Classificador de falhas + planejador de recuperação
            ├─ Incidentes (operations_incidents) e memória operacional
            └─ Políticas por nível de autonomia (global < canal)
```

Arquivos novos (`src/main/operations/`):

| Arquivo                                         | Papel                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field-extractor.ts`                            | Extrai campos de markdown (`chave: valor`, negrito, tabela, seções `##`), frontmatter e JSON; detecta valores de preenchimento ("TODO", "a definir", "...").                                                                                                                                    |
| `contract-validator.ts`                         | Abre cada arquivo do contrato (negando caminho absoluto, fuga do workspace e symlink), confere existência, vazio, tamanho mínimo, campos obrigatórios, termos obrigatórios, premissas do Master, evidências exigidas e consistência com etapas anteriores. Gera evidências com trecho e sha256. |
| `task-contracts.ts`                             | Contrato persistente e versionado por tarefa (objetivo, premissas, agente, entradas, entregas, caminhos, critérios, evidências, dependências, ferramentas, limites, estado, histórico de tentativas). Nova versão quando o responsável muda.                                                    |
| `failure-classifier.ts`                         | Classifica: conteúdo, execução, comunicação, ferramenta, validação, dependência, planejamento, contexto, permissão, orçamento.                                                                                                                                                                  |
| `recovery-planner.ts`                           | Decide a ação: corrigir e reexecutar, reexecutar a revisão com evidências, delegar a outro agente, trocar de ferramenta/provedor, replanejar, restaurar checkpoint, destravar a fila, escalar. Nunca repete uma tentativa já feita (impressão digital da ação + agente + classe + problemas).   |
| `operations-policy.ts`                          | Política efetiva: padrão < `GovernancePolicy.operations` global < do canal.                                                                                                                                                                                                                     |
| `operations-supervisor.ts`                      | Supervisor contínuo: ganchos no motor, laço periódico, incidentes, memória operacional, recuperação após reinício, aprovação de propostas.                                                                                                                                                      |
| `src/main/orchestration/operations-hooks.ts`    | Interface dos ganchos que o motor chama.                                                                                                                                                                                                                                                        |
| `src/main/persistence/operations-repository.ts` | Persistência (migração `v12_autonomous_operations`, só aditiva).                                                                                                                                                                                                                                |
| `src/shared/types/operations.ts`                | Tipos compartilhados.                                                                                                                                                                                                                                                                           |

### 2.1 Ciclo de uma tarefa

RECEBER → PLANEJAR (DAG existente) → CONTRATO (`ensureContract`) → PRÉ-CHECAGEM (orçamento, tempo,
permissão) → EXECUTAR → **VALIDAR INDEPENDENTE** (lê os arquivos) → REVISAR (o revisor recebe as
evidências coletadas pelo orquestrador) → GUARDA DA DECISÃO → CONCLUIR.

- O executor nunca aprova a própria entrega: aprovação do próprio produtor é anulada, salvo se o
  validador independente passou.
- Se o revisor aprovar algo que o validador reprovou, a aprovação é anulada e a tarefa volta com os
  problemas concretos.
- Se o revisor reclamar de "falta de evidência" ou devolver JSON malformado, a revisão é refeita uma
  vez com as evidências lidas dos arquivos, em vez de subir ao Master (caso motivador).

### 2.2 Ciclo de recuperação

DETECTAR (evento ou laço) → DIAGNOSTICAR → CLASSIFICAR → DECIDIR (política + memória) → CORRIGIR →
REEXECUTAR → VALIDAR de novo. O incidente só é resolvido quando a nova entrega passa no validador.

O laço (padrão a cada 30 s) também procura: tarefas pendentes paradas, tarefas `running` órfãs
(reinício), prazos estourados, execuções duplicadas, agentes com 3 falhas seguidas e entregas
aprovadas que foram sobrescritas depois (sha diferente).

### 2.3 Níveis de autonomia

| Nível      | Comportamento                                                                                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1          | Só propõe: toda recuperação vira proposta aguardando o Master.                                                                                                               |
| 2          | Corrige o comum sozinho (corrigir e reexecutar, refazer revisão com evidências, restaurar checkpoint, destravar fila); trocar agente/ferramenta ou replanejar vira proposta. |
| 3 (padrão) | Age dentro dos limites; escala o que não resolve.                                                                                                                            |
| 4          | Como 3, e propõe mudanças estruturais (por exemplo, afastar um agente que falha sempre). Mudanças estruturais **não são aplicadas sozinhas**.                                |

Em qualquer nível: permissão e orçamento nunca são contornados, sempre escalam ao Master.

### 2.4 Limites (anti-loop e custo)

| Campo (`operations`)         | Padrão                                                      |
| ---------------------------- | ----------------------------------------------------------- |
| `autonomyLevel`              | 3                                                           |
| `supervisorIntervalMs`       | 30000                                                       |
| `maxRecoveryAttemptsPerTask` | 3                                                           |
| `maxRecoveryDepthPerRun`     | 12                                                          |
| `maxTaskWallClockMs`         | 6 h                                                         |
| `stalePendingMs`             | 120000                                                      |
| `maxModelCallsPerDay`        | sem limite (ou o `budget.maxModelCallsPerDay` do Blueprint) |

## 3. Como configurar

### 3.1 Política (Blueprint → governança)

`GovernancePolicy.operations` aceita os campos da tabela acima, no escopo global ou de um canal. O
valor do canal vence o global. Nenhuma IA altera esses valores: só o Master, pelo Blueprint.

### 3.2 Contrato de uma etapa (exemplo Canal A, pauta)

No workflow, a etapa recebe `contract`:

```json
{
  "files": [
    {
      "path": "roteiro/pauta.md",
      "requiredFields": [
        { "name": "topic", "aliases": ["tema"] },
        { "name": "angle", "aliases": ["angulo"] },
        { "name": "gancho_0_10s", "aliases": ["gancho"], "minLength": 20 }
      ]
    }
  ],
  "premises": [
    {
      "id": "historia-real",
      "description": "O tema deve ser um caso histórico real",
      "forbiddenTerms": ["ficção", "inventado pelo roteirista"]
    }
  ],
  "requiredEvidence": ["fonte"],
  "consistency": [{ "field": "topic", "withStepKey": "pesquisa" }]
}
```

Os caminhos são relativos ao workspace do projeto/canal; caminho absoluto ou fora dele é negado.

## 4. Estrutura lógica de arquivos

A estrutura pedida (MASTER / ORCHESTRATOR / CHANNELS / SHARED / SYSTEM) é **lógica**. O mapeamento
físico atual, sem mover nada existente:

| Lógico                            | Físico                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------ |
| MASTER (decisões, aprovações)     | tabelas `governance_policies`, `operations_incidents` (status `escalated`/`proposed`)      |
| ORCHESTRATOR (contratos, memória) | tabelas `task_contracts`, `contract_validations`, `operational_memory`, `supervisor_state` |
| CHANNELS/<canal>/projetos         | workspace do canal (ADR-013, `ChannelWorkspaceManager`)                                    |
| …/evidence/<etapa>/               | `validacao-v<n>-<data>.json` gravado com `wx` (nunca sobrescreve)                          |
| SHARED                            | `workspaceRoot` global                                                                     |
| SYSTEM                            | `%APPDATA%/ai-mansion` (banco, logs, auditoria `operations-supervisor`)                    |

## 5. App e IPC

- O supervisor sobe em `src/main/index.ts` logo após `recoverAndResumePending(false)` e para no
  desligamento. `AI_MANSION_OPERATIONS_SUPERVISOR=0` desliga sem mexer no banco.
- Na primeira ativação ele grava uma linha de base (`supervisor.activatedAt`): tarefas anteriores
  são histórico e **não** são reprocessadas.
- IPC (preload `orchestration.*`): `operationsStatus`, `listOperationsIncidents`, `getTaskContract`,
  `approveOperationsIncident`, `onOperationsIncident` (evento `operations:incident`). Ainda **não há
  tela** na Central.

## 6. Limitações conhecidas

- Orçamento conta execuções por dia (e tempo de parede), não tokens/custo real; chamadas de modelo
  feitas pelo próprio revisor/avaliador não entram na conta.
- Nível 4 só **propõe** mudanças estruturais; nada é aplicado sem o Master.
- A estrutura de pastas por canal não é criada fisicamente além de `evidence/`.
- O workflow real do Canal A ainda não tem `contract` configurado (o banco do Bruno não foi
  alterado). Sem contrato, a validação de conteúdo não roda; o resto do supervisor sim.
- Sem tela de incidentes; só IPC.
- Não validado no app real/3D, só em testes com agentes simulados.
