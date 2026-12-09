# Sistema de Cargos, Separação Personalidade×Cargo e Linha de Produção — AI MANSION

## 1. Separação Conceitual Estrita

| Conceito | Camada Responsável | Uso em Runtime |
| --- | --- | --- |
| **Agente (Adaptador)** | `AdapterRegistry` / `ProviderManager` | Conexão real, autenticação, capacidades técnicas, execução isolada |
| **Personalidade** | `PersonalityService` | Conversas sociais (`VNOverlay` / chat com o Master). Nunca concede ferramentas nem autoridade |
| **Cargo (Role)** | `OrganizationService` / `RolesTab` | Responsabilidades profissionais, `roleCategory`, `requiredCapabilities`, skills e permissões |
| **Personagem Visual** | `characters` + Godot 4.7 | Representação espacial vinculada por ID explícito (`characterId` / `organizationalAgentId`) |

## 2. Gerenciador de Cargos e Elegibilidade

Cada `OrganizationalRole` define:
- `roleCategory`: `'executor' | 'reviewer' | 'supervisor' | 'hybrid'`
- `requiredCapabilities`: lista de `keyof AgentCapabilities` exigidas do adaptador
- `requiredSkills` / `recommendedSkills`
- `allowedTools` + `permissionBaseline` (sempre restrita por interseção em `computeEffectivePermissions`)
- `expectedInputFormat` / `expectedOutputFormat`
- `substituteRoleIds`, `canReceiveTasks`, `canReviewDeliverables`

Na atribuição de etapas (`OrganizationService.selectEligibleAgentForStep`):
1. Verifica saúde do adaptador, carga de concorrência, permissões e habilitação do perfil.
2. Bloqueia explicitamente qualquer agente cujo adaptador não atenda `requiredCapabilities` ou ferramentas necessárias, ou cujo perfil não possua todas as `requiredSkills`, gravando o motivo real em `task.waitingAvailabilityReason`.
3. Tenta perfis substitutos da etapa (`substituteProfileIds`) ou cargos substitutos (`substituteRoleIds`) antes de manter a etapa em fila bloqueada visível.
4. `cloneRole()` duplica cargos com histórico inicial de prompt; `deleteRole()` valida referências atuais em `organizational_agents`, versões correntes de `workflow_definitions`, `tasks` e `task_handoffs` sem bloquear exclusão por versões antigas já substituídas de workflows.

## 3. Linha de Produção, Handoffs Objetivos e Sobrevivência a Falhas

1. **Pipeline DAG:** Workflows suportam etapas paralelas (fan-out), convergência (fan-in), etapas de revisão (`review`) e aprovação do supervisor (`supervisor_approval`), além da política departamental `requireSupervisorApproval`.
2. **Entregáveis Versionados Imutáveis:** Cada entrega válida gera `DeliverableVersion` (`submitted` -> `approved` / `rejected` / `revision_requested`), marcando rascunhos anteriores como `superseded` sem alterar o conteúdo histórico.
3. **Handoffs Objetivos:** `HandoffManager` gera `TaskHandoff` idempotente (`delivered` -> `accepted` ao iniciar execução), filtrando apenas a versão mais recente por dependência upstream (em fan-in) e separando pacotes de revisão para evitar dump de histórico de chat ou versões obsoletas.
4. **Loopback de Revisão Multi-hop:** Quando uma revisão ou decisão do Master (`submitMasterReview`) solicita correção em etapas anteriores, o `OrchestratorEngine` percorre o grafo DAG por alcances bidirecionais (BFS) resetando todas as etapas intermediárias e enviando `revisionHandoff`.
5. **Recuperação Pós-Queda:** `recoverInterruptedOrchestrations()` mantém intactas tarefas em `waiting_approval`/`escalated`, marca apenas tarefas `running` como recuperáveis (`recoveredFromCrash`), repara turnos VN presos em `streaming` para `interrupted` e preserva etapas downstream `pending` para retomada via `resumeInterruptedWorkflow()`.
