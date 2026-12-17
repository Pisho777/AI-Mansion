# Video Production Farm — Auditoria e Plano de Implementação (Etapa A)

**Data:** 2026-12-13 **Autor:** Claude Code (thread "Video Production Farm") **Branch:**
`claude/project-thread-j8ki7y` (a partir de `main` @ `5b5fb2f`, release 1.3.0) **ADR proposta:**
[ADR-013 — Canal como fronteira de isolamento](../arquitetura/ADR/013-channel-workspace-isolation.md)
**Progresso:** `docs/Progress/progresso.md` §67 (IDs `FARM-*`)

---

## 1. O que foi lido

| Documento / código                                                               | Conclusão relevante para a farm                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `docs/Progress/progresso.md` (§40–§66)                                           | Orquestração organizacional (ORG-_), multiagente (MA-_), unificação de provedores (UNI-*, ADR-012) e sessões como bots (§56) já entregues e testados.                                                                                                        |
| `docs/Progress/Divisão.md`, `docs/Planejamento/Phase 01-Planning.md`             | Escopo original não contempla canais; esta fase é extensão pedida pelo Master em 2026-12-13.                                                                                                                                                                 |
| `docs/seguranca/AI-MANSION-AGENT-RULES.md`                                       | §6.2 (sem simular sucesso), §6.6 (custos), §6.7 (My Virtual Office só como estudo), §7.5 (git sem ações destrutivas), §7.6 (migrações aditivas).                                                                                                             |
| `docs/IA-Report/deep-research-report.md`, `Resumo executivo .md`                 | Separação Provedor / Conta / Agente / Personagem, já adotada pela ADR-012.                                                                                                                                                                                   |
| ADR-005, 006, 007, 008, 009, 011, **012**                                        | ADR-012 (aceita): Provider → Account (`provider_configs`) → Model → Runtime (adapterId por conta) → Agent (`organizational_agents` + `providerConfigId`) → Character (opcional).                                                                             |
| `src/main/orchestration/orchestrator-engine.ts` (2632 linhas)                    | DAG persistente por projeto (`startProjectWorkflow`), tarefas com dependências, revisão com `maxRevisions` (anti-loop), retries, timeouts, cancelamento real (`cancelTurn` + `AbortController`), recuperação pós-queda (`recoverInterruptedOrchestrations`). |
| `src/main/orchestration/organization-service.ts`                                 | Cargos, perfis, seleção de agente elegível por cargo/capacidade/skill/carga (`selectEligibleAgentForStep`), permissões por interseção.                                                                                                                       |
| `src/main/orchestration/handoff-manager.ts`                                      | Handoffs idempotentes com pacote do upstream.                                                                                                                                                                                                                |
| `src/main/orchestration/prompt-manager.ts`                                       | Composição em camadas: segurança imutável → global → departamento → cargo → agente → tarefa; snapshot imutável por execução.                                                                                                                                 |
| `src/main/adapters/provider-manager.ts`, `adapters/index.ts` (`AdapterRegistry`) | Contas por provedor, uma instância de runtime por conta. Não existe `AgentProfileManager`: o equivalente é `OrganizationRepository` + `OrganizationService`.                                                                                                 |
| `src/main/persistence/{migrations,database,organization-repository}.ts`          | SQLite com migrações aditivas v1–v9; `tasks`, `sessions`, `conversations`, `deliverable_versions`, `task_handoffs`, `review_decisions`, `character_memories`.                                                                                                |
| `src/main/memory/character-memory-service.ts`                                    | Memória por personagem (`character` / `runtime`), sem noção de canal.                                                                                                                                                                                        |
| Central (`src/renderer/components/central/*`, `org/*`)                           | Telas de agentes, cargos, workflows, projetos, revisões, monitoramento, conversas, IAs & Workflows.                                                                                                                                                          |

## 2. O que já funciona e será reaproveitado (sem segunda arquitetura)

1. **Orquestração persistente** — `OrchestratorEngine` + `OrganizationService` + `HandoffManager` já
   são o motor de DAG pedido na seção 5 da especificação. A farm vai _usar_ esse motor: um vídeo é
   um `Project` de canal executado por um `WorkflowDefinition` (template de pipeline).
2. **Cargos** — `organizational_roles` já tem responsabilidades, instruções, capacidades exigidas,
   ferramentas, permissões, formatos de entrada/saída, critérios de qualidade e limites. Os 10
   cargos da farm entram como registros desse modelo.
3. **Agentes por conta** — ADR-012 já permite dois agentes no mesmo provedor/conta com modelos e
   prompts diferentes (requisito 10.4).
4. **Revisão estruturada** — `review_decisions` com
   `approved / rejected / revision_requested / escalated`; mapeia 1:1 para
   `APPROVED / REJECTED / REVISION_REQUESTED / ESCALATE_TO_MASTER`.
5. **Entregáveis versionados** — `deliverable_versions` com status e supersessão.
6. **Segurança** — `PermissionManager` (interseção restritiva), `PathValidator`, `ApprovalManager`,
   `SecretsManager` (DPAPI), `audit_logs`.

## 3. Lacunas encontradas (código atual)

| #   | Lacuna                                                                                            | Onde                         | Risco para a farm                                                      |
| --- | ------------------------------------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------- |
| L1  | Não existe entidade de canal; nada carrega escopo além de departamento                            | todo o domínio               | Sem fronteira de isolamento.                                           |
| L2  | `selectEligibleAgentForStep` aceita qualquer agente ativo do cargo                                | `organization-service.ts`    | Agente do canal B executaria etapa do canal A.                         |
| L3  | `resolveEffectiveAllowedRoots` volta para as raízes globais quando a raiz do projeto não é válida | `orchestrator-engine.ts`     | Falha aberta: uma tarefa de canal poderia escrever fora do workspace.  |
| L4  | `getConversationHistory(characterId)` sem `sessionId` retorna todas as sessões da personagem      | `database.ts`                | Personagem compartilhada por dois canais misturaria contexto.          |
| L5  | Handoffs não checam origem/destino                                                                | `organization-repository.ts` | Referência cruzada acidental entre execuções.                          |
| L6  | Composição de prompt não tem camada de canal                                                      | `prompt-manager.ts`          | Identidade/regras editoriais não chegam ao agente de forma rastreável. |
| L7  | Nenhuma camada de ferramentas de mídia nem catálogo por capacidade                                | —                            | Etapa E.                                                               |
| L8  | Contas (`provider_configs`) são globais; nenhum vínculo conta↔canal                               | `central-repository.ts`      | Agente do canal A poderia usar conta reservada ao canal B.             |
| L9  | Snapshot de monitoramento agrega conteúdo de todas as tarefas                                     | `organization-service.ts`    | Orquestrador global veria conteúdo privado.                            |

## 4. Auditoria de ferramentas do ambiente (2026-12-13, PC do Master)

Verificação feita com `command -v`, busca de executáveis e `System.Speech`. Nada foi instalado nem
contratado.

| Ferramenta                                                             | Tipo         | Capacidade                                                                     | Autenticação        | Windows      | Estado                                                         | Teste feito                   | Limitações / custo                                                                                                                    |
| ---------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------ | ------------------- | ------------ | -------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| FFmpeg 9.0.1 (build GPL, `F:\Hermes\tools\ffmpeg-9.0.1-win32-x64\bin`) | local CLI    | edição, render, legendas (`libass`, `subtitles`, `drawtext`), x264/x265, áudio | nenhuma             | sim          | **Presente**, fora do PATH                                     | `ffmpeg -version`, `-filters` | Pertence ao pacote de ferramentas do Hermes; o AI MANSION deve apontar para ele por configuração, não redistribuí-lo (GPL). Gratuito. |
| FFmpeg (Krita, Live2D Cubism)                                          | local CLI    | idem                                                                           | nenhuma             | sim          | presente                                                       | localizado                    | Cópias embutidas em outros apps; não usar como padrão.                                                                                |
| Windows SAPI (`System.Speech`)                                         | local TTS    | narração WAV                                                                   | nenhuma             | sim (nativo) | **Presente**: vozes _Microsoft Maria (pt-BR)_ e _Zira (en-US)_ | listagem de vozes             | Qualidade de voz limitada; sem clonagem. Gratuito.                                                                                    |
| Python 3.14.8 + Pillow 13.0.0                                          | local        | manipulação de imagem, thumbnail                                               | nenhuma             | sim          | **Presente**                                                   | `pip list`                    | Sem geração por IA; composição e texto sim.                                                                                           |
| Blender 5.3.1 (Steam)                                                  | local        | render/edição (VSE)                                                            | nenhuma             | sim          | presente                                                       | localizado                    | Pesado; alternativa ao FFmpeg.                                                                                                        |
| LM Studio (`lms`)                                                      | modelo local | texto (roteiro, revisão, SEO)                                                  | nenhuma             | sim          | instalado                                                      | §51                           | Servidor às vezes para sozinho.                                                                                                       |
| Hermes Agent (`F:\Hermes`)                                             | agente       | texto, web                                                                     | API key própria     | sim          | instalado                                                      | §51 (`/health` 0.23.4)        | Precisa estar rodando.                                                                                                                |
| Antigravity (`agy`)                                                    | agente CLI   | texto, ferramentas                                                             | conta Google        | sim          | instalado, autenticado (§46)                                   | §46                           | Consome cota pessoal.                                                                                                                 |
| Claude Code, Codex                                                     | agente CLI   | texto/código                                                                   | login               | sim          | Claude Code sem login; Codex não instalado                     | §51                           | Bloqueio externo.                                                                                                                     |
| Geração de imagem por IA                                               | —            | imagem                                                                         | —                   | —            | **Não encontrada**                                             | busca                         | Nenhum gerador local (ComfyUI/SD) nem API configurada. Bloqueio externo.                                                              |
| Geração de vídeo por IA                                                | —            | vídeo                                                                          | —                   | —            | **Não encontrada**                                             | busca                         | Bloqueio externo.                                                                                                                     |
| Transcrição (Whisper)                                                  | —            | STT, legendas automáticas                                                      | —                   | —            | **Não encontrada** (FFmpeg compilado com `--disable-whisper`)  | `-version`                    | Legendas podem sair do próprio roteiro (texto já conhecido) até haver STT.                                                            |
| Pesquisa web                                                           | agente       | busca/extração                                                                 | depende do agente   | —            | só via agentes (Hermes/Antigravity)                            | —                             | O AI MANSION não tem ferramenta de busca própria.                                                                                     |
| YouTube Data API v3                                                    | API oficial  | publicação, métricas                                                           | OAuth 2.0 do Master | sim          | **Não configurada**                                            | —                             | Exige projeto no Google Cloud e consentimento do Master; upload consome cota diária. Publicação só com aprovação humana.              |

**Conclusão:** é possível produzir um vídeo real **localmente e sem custo** com: texto (LM
Studio/Hermes/Antigravity) → narração (SAPI) → imagens compostas (Pillow) → render com legendas
(FFmpeg) → thumbnail (Pillow) → metadados (LLM). Geração de imagem/vídeo por IA, STT e publicação
ficam como bloqueios externos documentados até o Master escolher e autorizar um serviço.

### 4.1 Atualização de 2026-12-13: ArtCraft e Nano Banana

O Master indicou a suíte ArtCraft (`D:\Progamas\Artcraft\Instalados`, MIT ou Apache-2.0; a marca
ArtCraft não é livre) e autorizou a IA a gerar imagens no Nano Banana pelo navegador e baixá-las.

| Ferramenta                                                                  | Versão | Uso na farm                                                  | Teste feito                                                                                                        |
| --------------------------------------------------------------------------- | ------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| FilmCraft (`filmcraft-cli`)                                                 | 0.20.1 | edição, legendas, normalização de loudness, export H.264/AAC | **testado com ferramenta real**: narração SAPI + imagem Pillow → MP4 1280x720 h264/aac (`tool-probe.live.test.ts`) |
| SoundCraft (`soundcraft-cli`)                                               | 0.20.1 | tratamento da narração (resample, normalização)              | `--version`                                                                                                        |
| PhotoCraft (`photocraft-cli`)                                               | 0.23.1 | edição de imagem, PSD                                        | `--version`                                                                                                        |
| FigCraft (`figcraft-cli`)                                                   | 0.18.1 | layout de thumbnail e artes                                  | `--version`                                                                                                        |
| AniCraft (`anicraft-cli`)                                                   | 0.2.1  | animação 2D (PNG/GIF)                                        | `--version`                                                                                                        |
| DeckCraft, WordCraft, PdfCraft, MaterialCraft, TextureCraft, Craft Anything | —      | não entram no pipeline de vídeo agora                        | listados                                                                                                           |

Cada CLI também expõe um servidor MCP (`mcp`), com raízes de leitura e escrita configuráveis em
vários deles. Isso permite, mais tarde, dar a ferramenta a um agente confinada ao workspace do
canal.

**Nano Banana pelo navegador** (`farm.image.nanobanana.web`): o adaptador vai abrir o Gemini web num
perfil de navegador dedicado do AI MANSION (partição persistente do Electron, separada do navegador
do Master), enviar o prompt do plano audiovisual, esperar a imagem e baixá-la para `assets/` do
canal, registrando prompt, data e origem. Regras:

- o login na conta Google é feito pelo Master, uma vez, nesse perfil; a IA nunca digita senha;
- se aparecer login, verificação ou CAPTCHA, o adaptador para e avisa o Master, sem tentar
  contornar;
- respeita o limite diário do plano e um limite por canal (`maxImagesPerDay`);
- a interface web pode mudar, então o adaptador valida cada passo e falha de forma explícita.

Alternativa estável e paga: a Gemini API (`farm.image.ai`), com chave criada pelo Master. Os preços
públicos variam por modelo e devem ser conferidos na página oficial antes de ativar.

## 5. Modelo de dados multi-canal (decisão em ADR-013)

```
Farm (instalação do AI MANSION)
 └── Channel (channels)                         id permanente "ch_<uuid>", slug, status active|paused|archived
      ├── ChannelSettings / Brand / Publishing  channels.data_json (publicação: aprovação humana obrigatória)
      ├── ChannelKnowledge                      channel_knowledge (memória e base de conhecimento do canal)
      ├── ChannelWorkspace                      <userData>/workspaces/<channelId>/{research,scripts,voice,assets,editing,thumbnails,exports,published}
      ├── ChannelTools                          channel_tool_grants (ferramentas habilitadas por canal)
      ├── ChannelAccounts                       channel_accounts (contas de provedor autorizadas)
      ├── ChannelAgentAssignments               organizational_agents.channel_id
      ├── ChannelProductionQueue                projects.channel_id (um vídeo = um projeto) + tasks.channel_id
      ├── ChannelAssets / Deliverables          deliverable_versions.channel_id + arquivos no workspace
      └── ChannelMetrics                        derivado (FarmOverview) sem conteúdo
```

Colunas `channel_id` (nulas = recurso global, comportamento atual preservado) em:
`organizational_agents`, `workflow_definitions`, `projects`, `tasks`, `sessions`,
`deliverable_versions`, `task_handoffs`, `review_decisions`, `audit_logs`.

**Regras de isolamento impostas no backend:**

1. Repositório: salvar agente/workflow/projeto de canal rejeita referência a recurso de outro canal
   (supervisor, membros, etapas, substitutos, workflow). Handoff só entre tarefas do mesmo canal.
   Conta de agente de canal precisa estar em `channel_accounts`.
2. Orquestrador: tarefa de canal herda `channelId`; seleção de agente restrita ao canal; raiz
   permitida = workspace do canal, **falha fechada** quando inválida.
3. Workspace: resolução de caminho com `realpath`, bloqueio de `..`, caminhos absolutos,
   links/junções que saiam do diretório do canal.
4. Conversas e memória: histórico e conhecimento consultados sempre com `channelId`; sem fallback
   para "todas as sessões da personagem".
5. Orquestrador global: `FarmOverview` só vê contagens, estados e metadados; conteúdo exige
   concessão explícita registrada em auditoria.

## 6. Plano técnico por etapas

| Etapa                          | Entregas                                                                                                                                                                                  | IDs           | Pré-requisito |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ------------- |
| **A** Auditoria e arquitetura  | este documento, ADR-013 proposta, auditoria de ferramentas                                                                                                                                | `FARM-A1..A4` | —             |
| **B** Isolamento multi-canal   | migração v10, tipos/schemas, `ChannelRepository`, `ChannelWorkspaceManager`, escopo no repositório e no orquestrador, camada de prompt do canal, `FarmOverview`, testes de acesso cruzado | `FARM-B1..B9` | A             |
| **C** Cargos e equipes         | 10 cargos com prompts, contratos e critérios (semeados idempotentemente); criar equipe de canal a partir dos cargos; duplicar agente sem memória                                          | `FARM-C1..C5` | B             |
| **D** Orquestração de produção | template de pipeline (DAG de 12 etapas com revisões e limites), validação de entregáveis pelos contratos, reexecução, recuperação                                                         | `FARM-D1..D5` | C             |
| **E** Ferramentas de mídia     | camada de ferramentas por capacidade; adaptadores FFmpeg/FFprobe, SAPI TTS, Pillow; processos com cancelamento real e caminhos validados                                                  | `FARM-E1..E6` | B             |
| **F** Interface                | Painel da Farm, Gerenciador de Canais, Equipes, Produção (na Central, preservando a mansão)                                                                                               | `FARM-F1..F5` | B–D           |
| **G** Canal piloto             | um vídeo real completo com pacote (pesquisa, roteiro aprovado, narração, assets, vídeo, thumbnail, metadados, QA, registro)                                                               | `FARM-G1`     | C–E           |
| **H** Produção paralela        | dois canais simultâneos com verificação de isolamento                                                                                                                                     | `FARM-H1`     | G             |

## 7. Riscos e dependências

| Risco                                                      | Mitigação                                                                                                 |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Personagens compartilhadas por canais misturarem conversas | sessão com `channel_id`; histórico sempre por sessão/canal                                                |
| Modelos locais não devolverem JSON válido nos contratos    | validação Zod + `revision_requested`/escalonamento já existentes; limite de tentativas                    |
| FFmpeg fora do PATH e com licença GPL                      | caminho configurável por canal/farm; não empacotar                                                        |
| Pesquisa factual sem ferramenta de busca própria           | Pesquisador marca fontes como não verificadas; Revisor rejeita sem evidência                              |
| Publicação em plataforma                                   | só com OAuth do Master e aprovação humana por vídeo; auto-publicação desativada até autorização explícita |
| Geração de imagem/vídeo por IA indisponível                | assets compostos localmente; adaptador preparado e marcado como bloqueado                                 |
| Concorrência com outras threads no mesmo checkout          | trabalho em worktree próprio `.worktrees/farm`                                                            |

## 8. Dependências externas (o que só o Master pode fazer)

- ~~Escolher gerador de imagem~~: Nano Banana pelo navegador autorizado em 2026-12-13; falta só o
  login do Master no perfil dedicado quando o adaptador estiver pronto. Vídeo por IA segue sem
  escolha.
- Criar credenciais OAuth da YouTube Data API e autorizar o canal real — necessário só para
  publicar.
- Login do Claude Code / instalação do Codex, se quiser esses runtimes nas equipes.
- ~~Aprovar a ADR-013~~: aprovada em 2026-12-13.
