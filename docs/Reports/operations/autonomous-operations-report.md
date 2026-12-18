# Relatório — Gerente de Operações Autônomo (OPS-AUTO)

Data: 2026-12-18 · Branch: `claude/upbeat-maxwell-bb696b` (a partir de `main` `0d2a6c3`, release
1.5.4) · Commit local, sem push.

Arquitetura completa e configuração: `docs/arquitetura/autonomous-operations-architecture.md`.

## 1. Arquitetura encontrada

O Orquestrador Geral já tinha DAG com detecção de ciclos, profundidade de delegação, fila,
retentativas/revisões, verificação de entregas por existência + sha256, revisão formal com JSON,
isolamento de canal (ADR-013) e governança no Blueprint. Faltava:

- abrir o conteúdo das entregas (arquivo vazio ou sem campos passava);
- dar ao revisor o conteúdo dos arquivos (caso motivador do Canal A: o revisor só leu a resposta do
  agente, não `roteiro/pauta.md`, e reclamou de falta de evidência);
- aplicar a governança (orçamento, autonomia) no motor;
- um supervisor contínuo, memória operacional e retomada automática após reinício;
- evitar repetição cega (a retentativa repetia a mesma coisa).

Bugs corrigidos: tarefa ficava "pendente" depois de uma auto-revisão (fila chamada enquanto a tarefa
ainda estava em lançamento); escalada por limite de revisões e `failTask` não emitiam evento.

## 2. O que foi implementado

- Contratos de tarefa persistentes e versionados (`task_contracts`).
- Validador independente que abre os arquivos, extrai campos (ex.: `topic`, `angle`,
  `gancho_0_10s`), confere premissas do Master, evidências e consistência com etapas anteriores, e
  grava a evidência em `evidence/<etapa>/validacao-v<n>-<data>.json` sem sobrescrever.
- O revisor passa a receber as evidências coletadas dos arquivos pelo orquestrador.
- Guarda da decisão de revisão: o produtor nunca aprova a própria entrega; aprovação contra um
  validador reprovado é anulada; reclamação de "falta de evidência" ou JSON malformado refaz a
  revisão uma vez com as evidências, em vez de subir ao Master.
- Classificador de falhas (10 classes) e planejador de recuperação (8 ações) com impressão digital
  anti-repetição e memória das estratégias que falharam.
- Supervisor contínuo (`OperationsSupervisor`): reage a eventos e roda um laço periódico (30 s), com
  incidentes deduplicados, recuperação após reinício a partir do checkpoint, detecção de pendências
  paradas, órfãs, prazos, duplicatas, agentes que falham sempre e entregas aprovadas sobrescritas.
- Níveis de autonomia 1–4 (global e por canal) e limites configuráveis em
  `GovernancePolicy.operations`. Permissão e orçamento sempre escalam ao Master.
- Ligado no app (`src/main/index.ts`) com chave `AI_MANSION_OPERATIONS_SUPERVISOR=0` para desligar,
  e IPC `operations:*` exposto no preload.

## 3. Arquivos

Criados:
`src/main/operations/{field-extractor,contract-validator,task-contracts,failure-classifier,recovery-planner,operations-policy,operations-supervisor}.ts`,
`src/main/operations/__tests__/{ops-harness.ts,autonomous-operations.test.ts,operations-units.test.ts}`,
`src/main/orchestration/operations-hooks.ts`, `src/main/persistence/operations-repository.ts`,
`src/shared/types/operations.ts`, este relatório e o documento de arquitetura.

Modificados: `src/main/orchestration/orchestrator-engine.ts` (ganchos, correções de fila/eventos),
`src/main/persistence/{migrations,database}.ts` (migração `v12_autonomous_operations`, aditiva),
`src/shared/types/{index,blueprint,organization}.ts`,
`src/shared/schemas/{organization,blueprint}.ts`, `src/main/blueprint/blueprint-service.ts`,
`src/main/index.ts`, `src/main/preload.ts`, `src/renderer/vite-env.d.ts`, dois testes que listam
migrações, `docs/Progress/progresso.md`.

## 4. Testes executados

Os 15 cenários obrigatórios mais o caso motivador e o de autoaprovação rodam o motor real, banco
SQLite real e agentes simulados; cada um verifica a recuperação **e** uma nova validação
independente passando.

| #   | Cenário                                               | Resultado                          |
| --- | ----------------------------------------------------- | ---------------------------------- |
| —   | Caso motivador (revisor recebe evidências do arquivo) | passou                             |
| 1   | Diz que concluiu, sem arquivo                         | passou                             |
| 2   | Arquivo vazio                                         | passou                             |
| 3   | Conteúdo incorreto                                    | passou                             |
| 4   | Campo obrigatório ausente                             | passou                             |
| 5   | Evidência não apresentada                             | passou                             |
| 6   | Premissa do Master ignorada                           | passou                             |
| 7   | Agente sem resposta                                   | passou                             |
| 8   | Ferramenta/provedor indisponível                      | passou                             |
| 9   | Entregas conflitantes                                 | passou                             |
| 10  | Falha repetida do mesmo agente                        | passou                             |
| 11  | Ciclo de tentativas (limitado, sem repetição cega)    | passou                             |
| 12  | Interrupção e reinício                                | passou                             |
| 13  | Acesso a arquivos de outro canal                      | passou (negado, escalado)          |
| 14  | Orçamento atingido                                    | passou (bloqueado antes do modelo) |
| 15  | Ação fora das permissões                              | passou (bloqueado, escalado)       |
| 16  | Produtor aprovando a própria entrega                  | passou                             |

- `npx vitest run src/main/operations`: 24/24 (17 aceitação + 7 unitários); os 17 de aceitação
  estáveis em 3 rodadas seguidas.
- Suíte completa: 415 passaram, 4 falharam, 14 pulados. As 4 falhas são ambientais e pré-existentes
  no worktree (2 de `bridge-and-runtime` sem cache Godot, 1 de catálogo da loja sem build Godot, 1
  de spritesheet ausente) e nenhuma passa por código desta mudança.
- `npm run typecheck`, `npm run lint` (0 avisos) e `npm run build`: ok.

## 5. Problemas restantes, limitações e riscos

- Orçamento conta execuções por dia e tempo de parede, não custo real em tokens; chamadas do
  revisor/avaliador não entram na conta.
- Nível 4 só propõe mudanças estruturais.
- Sem tela de incidentes na Central (só IPC).
- O workflow real do Canal A não tem `contract` configurado; sem ele a validação de conteúdo não
  roda para aquela etapa. O banco do Bruno não foi alterado.
- Não validado no app real/3D. Risco: com o supervisor ligado no nível 3, ele pode reabrir ou
  reatribuir tarefas novas sozinho. Tarefas anteriores à primeira ativação não são tocadas.
- A estrutura lógica de pastas por canal não foi criada fisicamente além de `evidence/`.

## 6. Próximos passos sugeridos

1. Configurar o `contract` da etapa de pauta do Canal A (exemplo no documento de arquitetura) e
   rodar o workflow real com o supervisor ligado.
2. Tela de incidentes e propostas na Central, com botão de aprovar.
3. Contabilizar custo real por chamada de modelo para o orçamento.
4. Editor de contrato de etapa no Blueprint.
