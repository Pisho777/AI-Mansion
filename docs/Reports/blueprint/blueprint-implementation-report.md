# Blueprint Visual Organization — Relatório de implementação (Etapas A e B)

Data: 2026-12-18 · Branch: `claude/youthful-goldberg-1c401e` (base `main` 1.5.2 `4e54108`)

Arquitetura e decisões: `blueprint-architecture-report.md`. Este relatório registra o que foi
implementado, como verificar e o que ainda falta.

## 1. O que existe agora

### Backend (fonte única de verdade)

| Peça          | Arquivo                                                                  | Papel                                                                                                                                                                                                                                                                                          |
| ------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migração v11  | `src/main/persistence/migrations.ts`                                     | `channel_id` em `departments` e `organizational_roles` (reconstrução com FKs desligadas e `foreign_key_check` na transação); nome único por organização; tabelas `blueprint_layouts`, `organization_versions`, `organization_changes`, `governance_policies`.                                  |
| Repositório   | `src/main/persistence/blueprint-repository.ts`                           | Layout por visão, versões (snapshot completo), log de alterações, políticas de governança (padrão: autonomia desligada).                                                                                                                                                                       |
| Isolamento    | `src/main/persistence/organization-repository.ts`                        | Departamento/cargo não muda de organização; gerente, superior, departamento e cargo de um agente precisam ser da mesma organização (ou da biblioteca global, para cargos).                                                                                                                     |
| Projeção      | `src/main/blueprint/graph-projection.ts`                                 | Constrói o grafo da organização (nós Organização, Orquestrador, Departamento, Cargo, Agente, Workflow) e o grafo de um workflow (etapas, execução e dados) a partir das entidades; valida ciclos, referências quebradas, agentes sem conta, contratos de dados `nome.vN` entre etapas.         |
| Escrita única | `src/main/blueprint/blueprint-service.ts`                                | `applyOperations`: valida com Zod, avalia governança para ator IA, aplica tudo numa transação, grava versão e log (before/after), devolve as operações inversas. Também: versões (listar, comparar, restaurar como nova versão), reverter um lote, política de governança (só o Master salva). |
| Governança    | `src/main/blueprint/governance.ts`                                       | 4 modos (desligada, com aprovação, limitada, avançada), 14 permissões independentes, permissões protegidas que sempre pedem o Master, limite diário de agentes criados por IA, modelos permitidos/bloqueados.                                                                                  |
| IPC           | `src/main/index.ts`, `src/main/preload.ts`, `src/renderer/vite-env.d.ts` | 12 canais `blueprint:*`. O IPC sempre aplica como Master: a IA nunca escreve pela interface.                                                                                                                                                                                                   |

### Editor (aba **Blueprint** da Central)

`src/renderer/components/blueprint/`:

- `BlueprintPage.tsx`: canvas `@xyflow/react`, seletor de organização, navegação Organograma ⇄ fluxo
  de um workflow (duplo clique ou "Abrir fluxo"), menu de contexto (adicionar Agente, Departamento,
  Cargo, Workflow ou Etapa), conectar arrastando de saída para entrada, remover conexão (Del),
  excluir/desativar com confirmação, duplicar, busca (Ctrl+F), Organizar, lista de problemas,
  Versões (comparar, restaurar) e log com Reverter, desfazer/refazer (Ctrl+Z, Ctrl+Y /
  Ctrl+Shift+Z), recarga ao receber `organization_updated`.
- `BlueprintNodeView.tsx`: bloco com tipo, nome, uma linha de contexto, status e portas tipadas
  coloridas por tipo de ligação.
- `BlueprintPropertiesPanel.tsx`: painel por tipo de bloco (governança da organização, agente com
  conta/modelo/prompt/ferramentas, departamento, cargo com "Personalizar nesta organização",
  workflow, etapa).
- `blueprint-model.ts`: histórico, pré-checagem de conexão, busca sem acento, layout automático,
  linguagem visual com tokens Mansion Noir.

Agentes criados sem conta de IA nascem **desativados** e dizem por quê; nada aparenta funcionar sem
modelo/conta.

## 2. Como verificar

```
npm run typecheck
npm run lint
npx vitest run src/main/blueprint src/renderer/components/blueprint
```

Resultado em 2026-12-18: typecheck exit 0; lint 0 warnings; 23/23 testes (13 do serviço, 10 do
modelo do editor). Suíte completa: 391 passaram, 14 ignorados, 4 falharam por motivos ambientais já
existentes antes desta mudança (assets de spritesheet ausentes no worktree; cache de classes Godot
não importado no worktree para `bridge-and-runtime`).

Cobertura dos testes de aceite do pedido:

| Teste do pedido                                           | Situação                                                                                                                                     |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Criar organização manualmente e persistir após reabrir | Coberto (`blueprint-service.test.ts`).                                                                                                       |
| 2. Conexões incompatíveis rejeitadas                      | Coberto (porta incompatível, ciclo, outra organização; lote atômico).                                                                        |
| 3. Desfazer/refazer e versões                             | Coberto (inversas, restauração como nova versão, revert de lote).                                                                            |
| 4. Mesmos nomes em organizações diferentes                | Coberto.                                                                                                                                     |
| 5. Autonomia da IA respeita modo e permissões no backend  | Coberto no serviço (desligada, com aprovação, limitada, avançada, limite diário, agente de fora). Executor da IA ainda não existe (Etapa F). |
| 6. Conversa integrada ao agente                           | Parcial: botão "Conversar" abre a conversa com o agente; conversa sem personagem é Etapa C.                                                  |
| 7. Modelo Estúdio de Vídeo YouTube                        | Pendente (Etapa G).                                                                                                                          |
| 8. Visões múltiplas sobre a mesma fonte                   | Parcial: Organograma e fluxo do workflow; visão de Execução e destaque na mansão são Etapas D/E.                                             |

## 3. Pendências

- **C**: conversas sem exigir personagem; organização `kind: 'organization'` além de canal de vídeo.
- **D/E**: visão de Execução com destaque do agente ativo; "Ver na mansão" com o cliente 3D.
- **F**: executor de autonomia da IA usando `applyOperations` com ator IA, propostas em
  `ApprovalManager`, orçamento/uso por organização.
- **G**: galeria de modelos com "Estúdio de Vídeo YouTube" reaproveitando `video-roles.ts` e
  `video-pipeline.ts`.
- **H**: substituir telas duplicadas (WorkflowsTab, LinearWorkflowEditor, AgentWorkProfileEditor) e
  relatório de validação.
- Verificação visual da aba no app 3D ainda não feita.

## 4. Commit local sem o hook de pre-commit

O commit desta etapa foi feito com `git commit --no-verify`, por decisão do Bruno em 2026-12-18. O
hook roda `prettier --check` em todo o `src` e a suíte completa de testes, e não passa neste
worktree por motivos que não vêm do Blueprint:

- 23 arquivos já falham no `prettier --check` na própria `main` (`4e54108`), por exemplo
  `src/renderer/components/VNOverlay.tsx` e `src/renderer/components/org/*Tab.tsx`. Eles não foram
  formatados, para não misturar mudanças alheias nesta etapa.
- 4 testes falham por ambiente: 2 de spritesheets ausentes no worktree (`central-services.test.ts`,
  `visual-mvp.test.ts`) e 2 de `bridge-and-runtime.test.ts`, porque o cache de classes do Godot não
  foi importado no worktree.

No lugar do hook, foram verificados: `prettier --check` só nos arquivos novos ou alterados por esta
etapa (os que falhavam foram formatados; `docs/Progress/progresso.md` já falhava na `main` e não foi
reformatado), `npm run typecheck`, `npm run lint` e os 23 testes novos.

## 5. Validação no app: Hermes num workflow real (2026-12-18)

App do worktree com o cliente 3D (Godot 4.7.2), sobre uma **cópia isolada** dos dados do Bruno
(banco, configuração e chave do Hermes; originais intactos) e o Hermes local real (`127.0.0.1:8642`,
v1.0.3). Pasta de trabalho de teste: `D:\AI MANSION Testes\blueprint-hermes`. Evidências em
`hermes-workflow/`.

Montado só pelo Blueprint (`blueprint:apply`): departamento "Estúdio YouTube", cargos "Roteirista
YouTube" (saída `roteiro.v1`) e "Revisor de Roteiro" (entrada `roteiro.v1`), agentes "Hermes
Roteirista" e "Hermes Revisor" (mesma conta Hermes, perfis e sessões separados), hierarquia (Revisor
supervisiona o Roteirista e chefia o departamento) e o workflow "Roteiro de vídeo YouTube" com 2
etapas (execução e revisão). Resultado: versão 6, 0 erros.

Execução (projeto "Vídeo: 5 hábitos que mudam sua produtividade"):

1. Hermes Roteirista entregou o roteiro completo (v1, 8,6 mil caracteres): título, 3 thumbnails,
   gancho, blocos com falas e B-roll, CTA do meio e final, descrição com timestamps.
2. Hermes Revisor (outro chat) analisou e pediu revisão com 3 problemas concretos (timestamp 4:00
   duplicado, CTA do meio quebrando o ritmo, falta de notas de áudio/edição).
3. Hermes Roteirista entregou a v2 corrigindo os pontos (notas de EDIÇÃO/ÁUDIO por bloco,
   timestamps).
4. Hermes Revisor pediu nova revisão (erro "muita mais foco", CTA cedo demais), mas escreveu o JSON
   com aspas sem escape; o motor não conseguiu ler a decisão e **escalou para o Master**. A tarefa
   está em "Aguardando aprovação" com os botões Aprovar / Solicitar revisão / Rejeitar.

Achados:

- Corrigido nesta validação: "Organizar" e a posição automática empilhavam agentes (linhas de
  110–140 px para blocos de ~150 px). Agora 180 px (`10-blueprint-organizar-corrigido.png`).
- 1ª rodada descartada: a pasta de trabalho de teste estava em `AppData`, que o validador de
  caminhos bloqueia ("protected system directory"); falha do ambiente de teste, não do app.
- O cabeçalho mostra "Alertas e Aprovações (0)" com uma tarefa aguardando aprovação.
- Respostas de revisão com JSON quase válido (aspas sem escape) são escaladas; um parser tolerante
  ou um pedido de reenvio ao mesmo agente evitaria a escalada.
- O canvas ainda não mostra o estado da execução nas etapas (Etapa D) e os agentes novos não
  aparecem como personagens na mansão 3D (sem `characterId`).
