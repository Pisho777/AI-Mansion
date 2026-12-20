# Relatório — Reformulação da Experiência Visual, Observabilidade e Interação

| Campo | Valor |
| --- | --- |
| Data | 2026-12-19 |
| Agente | Claude (thread de projeto, pedido do Pisho), coordenador único com subagentes |
| Branch | `claude/project-thread-75uqqi` (a partir de `main` `5473b45`, release 1.5.6), worktree `.claude/worktrees/exciting-tesla-466a7a` |
| Commits | `b2d0ad8`, `375e507`, `abda299`, `8c79d6f`, `d097f8b`, `2c8de26`, `747d7f3` (+ este relatório) |
| Estado | Implementado e testado (automatizado + capturas fora da tela). Sem push, sem merge em `main`, sem release, sem mudança de versão. Validação com o app real e provedores reais aguardando autorização para abrir janelas. |

Legenda: **confirmado** = veio de um evento real do provedor; **inferido** = deduzido pelo AI MANSION (ex.: arquivo tirado do argumento de uma ferramenta); **indisponível** = o provedor não informa; **desatualizado** = sem evento há mais de 5 min.

## 1. Auditoria (fase 1)

- Electron + React (Central, janela transparente separada) e cliente Godot 4.7.2 em processo próprio. A única ligação entre eles é o `LocalBridgeServer` (HTTP + WebSocket em loopback, token bearer, arquivo de descoberta). Nada disso foi trocado.
- No modo Godot a conversa no mundo é desenhada pelo Godot (`conversation_panel.gd`); o `VNOverlay` React só existe no modo electron 2D e na página do agente. Por isso a conversa Visual Novel foi feita no Godot, seguindo o ADR-003 (overlay próprio).
- Eventos dos agentes: adaptadores → `TypedAgentEvent` → `MansionRuntime.handleTypedAgentEvent` → `publishEnvelope` (buffer em memória, replay em `/v1/events/recovery`). Não existia histórico persistido de atividade.
- Tokens Mansion Noir: `src/renderer/styles/tokens.css` / `tokens.ts` e `godot/scripts/ui/mansion_noir_theme.gd`. Mesma paleta; alphas de superfície diferentes de propósito (ver §6).

## 2. Causa raiz: NPC "trabalhando" com chat vazio

1. O orquestrador executa a tarefa numa sessão de adaptador criada na hora (`generateUUID()`), que nunca é gravada em `sessions`. A presença do escritório coloca o NPC em `executing_at_desk` com `sessionId = null`. O chat abre a última conversa do agente, que não tem relação com a execução: vazio.
2. `resolveCharacterIdForAgent` escolhe o primeiro personagem do adaptador, então eventos podiam cair no NPC errado.
3. O adaptador do Claude Code mandava `tool: 'claude_tool'` no fim de toda ferramenta: o nome real se perdia.

Correção na origem, sem criar conversa falsa:

- `OrchestratorEngine` ganhou `onExecutionSession`, chamado logo após `adapter.createSession`, com `taskId`, `executionId`, `runId`, `sessionId`, perfil, personagem, canal e `cwd`.
- `ActivityService` guarda esse contexto. O runtime usa o personagem da execução antes do fallback por adaptador, e preenche `character_id` / `task_id` no envelope.
- Adaptador do Claude: guarda nome, início e entrada de cada `tool_use`; `tool_complete` / `tool_error` saem com o nome real e a duração medida.
- Ao abrir um NPC que está executando sem conversa, a interface mostra a tarefa real e o convite "Ainda não há conversa com X. Escreva para começar." Nenhuma sessão é criada.

## 3. Observabilidade (D1)

### Contrato e persistência

- `src/shared/types/activity.ts`: `AgentActivityEvent` (id, sequence, timestamp, kind, status, perfil, personagem, agente, provedor, sessão, sessão de execução, run, tarefa, execução, canal, ferramenta, duração, exit code, arquivos, cwd, resumo, confiabilidade) e `AgentActivitySummary` (estado exibido, tarefa atual, execução atual, ferramenta ativa, cwd e origem, arquivos, aprovações pendentes, passos concluídos, limitações do provedor, `stale`).
- Migração `v15_agent_activity_events` (SQLite). `ActivityRepository`: `INSERT OR IGNORE` por `id` (sem duplicatas), `enrich` mantém a sequência, consulta por perfil/personagem/sessão/tarefa/execução, `sinceSequence` para replay, poda em 50.000 linhas.
- `activity-normalizer.ts` (puro): converte eventos dos adaptadores em atividade. Deltas e mudanças de status não viram linhas. Resumos passam por `sanitizeErrorMessage`, são colapsados e cortados em 280 caracteres. Nada de raciocínio interno é gravado.
- Arquivos: só de eventos `file_change` (confirmado) ou de argumentos de ferramenta (`file_path`, `path`, …; inferido). Nenhum comando é executado para descobrir arquivos.

### Acesso

- `GET /v1/activity` e `GET /v1/activity/summary` no bridge (mesmo token, mesma checagem); evento WS `activity.appended`.
- IPC `activity:list`, `activity:summary`, `activity:appended` no preload. Nenhuma credencial vai para o renderer ou para o Godot.
- Isolamento: consultas sempre filtradas por perfil ou personagem; o teste de repositório confere que um canal não vê eventos de outro.

### Interfaces

- Central → página do agente → subaba **Atividade** (`AgentActivityPanel.tsx`): timeline ao vivo, cartões Execução, Arquivos e limitações do provedor.
- Godot → gaveta técnica da conversa (§4).

### Por provedor

| Provedor | O que chega como confirmado | O que é inferido ou indisponível |
| --- | --- | --- |
| Claude Code | ferramenta (nome real), duração, erro, aprovações, mensagem final, fim do turno | arquivos tirados do argumento da ferramenta (inferido); exit code só quando aparece no resultado |
| Codex | ferramentas/comandos, `file_change`, fim do turno | cwd quando não vem da execução |
| Hermes | mensagens, turno, ferramentas emitidas pelo gateway | arquivos (o gateway não informa) |
| Antigravity | turno, mensagens, `search:started` | ferramentas detalhadas (indisponível) |
| Modelos locais (Ollama, LM Studio) | mensagens e turno | ferramentas, arquivos e cwd (indisponível) |

Cada linha tem um teste do normalizador com o formato de evento do adaptador. A confirmação ao vivo com provedores reais está pendente (§9).

### Recuperação

Teste do bridge: o mesmo turno aparece por HTTP, por WS e depois de fechar e reabrir o banco, na mesma ordem e sem duplicar. O Godot refaz a busca com `sinceSequence` ao reconectar.

## 4. Conversa Visual Novel (D2)

- `conversation_panel.gd` reescrito como overlay VN, com a mesma API pública, os mesmos sinais e os membros usados por testes.
- Retrato grande à esquerda: arte 2D quando existe (Hermes); senão o chibi 3D do personagem num `SubViewport` próprio (só renderiza com o painel aberto); senão a inicial.
- Caixa de diálogo Mansion Noir de até 1180 px. A cena 3D continua visível, com um gradiente inferior de no máximo 0,30.
- Cabeçalho discreto (nome, estado, papel · motor/modelo · sessão). Histórico, Atividade, ⋯ e fechar. O ⋯ abre uma segunda linha com todo o resto, tudo funcionando: seletores, Nova sessão, Orquestrar, Localizar, Ir até, Reconectar, Gerenciar IAs, ⚙ e Mais.
- Streaming: cada delta atualiza um cartão e a linha atual, sem reconstruir a lista. Efeito de digitação de 55 caracteres/s que nunca fica mais de 0,8 s atrás do texto real; um clique ou Espaço pula.
- Estado visual só a partir de eventos reais, nesta ordem: erro > aguardando aprovação > usando ferramenta > respondendo > pensando > estado do resumo > conversando/ocioso/offline. O clipe do retrato segue o estado.
- Gaveta técnica com as abas Atividade, Arquivos, Execução, Tarefa e Conversa, com selos confirmado/inferido/indisponível/desatualizado. Não há porcentagens.
- Cancelar, histórico, troca de sessão, modelo, reconexão, aprovações (filtradas pelo agente na tela) e erros foram preservados.

## 5. Builder (D3) e controles (D4)

### Builder

- Barra agrupada: andares | Estrutura, Superfícies, Objetos, Remover | Catálogo | Girar, Grade, Desfazer, Refazer | Arquivo | Cancelar.
- Faixa de ferramenta contextual e dica que some sozinha.
- Catálogo com busca, categorias, subcategorias (campo novo em 29 JSONs) e grade de miniaturas.
- `catalog_thumbnails.gd`: usa `thumbnail_path`, depois `_thumbnails/<id>.png`, depois um placeholder gerado.
- Inspetor do objeto selecionado: andar, posição, rotação, tamanho, apoio, Girar 90°, Duplicar, Remover.
- Todas as funções antigas mantidas (testes do builder, superfícies, piscina e porão passam).

### Controles

- WASD move; Q gira a câmera no sentido anti-horário e E no horário; F interage; Tab abre a Central; Esc pausa; B constrói; P abre os pets; F1 abre a ajuda.
- Todos remapeáveis.
- Migração única das teclas salvas (v2). A migração nunca deixa duas ações na mesma tecla.
- Todos os textos de prompt leem a tecla atual pelo `interaction_prompt.gd`.
- Indicador "[F] Falar com X":
  - escolhe o alvo mais próximo, com bônus para quem está à frente e histerese;
  - nunca escolhe um alvo impossível;
  - é um indicador único, escondido em menus, diálogos e no modo construção.
- A faixa fixa de controles foi removida. No lugar ficam a nota "F1 Ajuda" no primeiro uso (some após 6 s) e um cartão de ajuda.
- O espelho em Electron (`preferences-service.ts`) tem os mesmos padrões e a mesma migração.

## 6. Mansion Noir (D5)

- Godot com os tokens do `MansionNoirTheme` em todas as telas novas. O teste `design-tokens-godot.test.ts` falha se uma cor mudar de um lado só (17 cores + ouro/tinta antigos).
- Diferença intencional de alpha de superfície: overlays no mundo usam 0,70–0,75 para manter a cena visível; a Central (sobre o desktop, com blur) usa 0,78–0,84.
- Placas de nome no mundo ficam quase transparentes quando passam sob o rótulo do cômodo, o botão Construir ou o seletor de andar (achado nas capturas).

## 7. Testes

| Conjunto | Resultado |
| --- | --- |
| `npm test` (hook de commit) | 68 arquivos, 561 aprovados, 14 `.live` ignorados, 0 falhas |
| `typecheck`, `lint` | sem erros (hook) |
| `test_vn_conversation.gd` (novo) | 97/97 |
| `test_controls_interaction.gd` (novo) | 44/44 |
| `test_builder_ui_layout.gd` (novo) | 64 aprovados |
| `test_ui_experience_flows.gd` | 59/59 |
| `test_world_nameplates`, `test_session_bots`, `test_elevator_system`, `test_estate_lots`, `test_new_mansion_complete`, `test_player_locomotion`, `test_office_hq`, `test_mansion_refinement_e2e`, `test_builder_system`, `test_surface_system`, `test_pool_system`, `test_cellar_furniture_lots`, `test_graphics_rendering` | todos aprovados |
| `test_camera_floors_grass.gd` | 6 falhas de SmartWall, **iguais na `main` 1.5.6** (conferido em outro worktree) |
| `test_audio_clock_teleport.gd` | 1 falha de detecção de superfície da sala de música, **igual na `main` 1.5.6** |

Os testes Godot rodaram headless com `APPDATA` temporário.

## 8. Evidência visual (fora da tela, sem abrir janela para o usuário)

Capturas feitas com janela fora da área visível e `godot/override.cfg` temporário (apagado depois), com cliente de teste rotulado (sem dados simulados em produção):

- `%TEMP%\aim-game-exp-shots\` (`capture_game_experience.gd`), em 1280x720, 1600x900, 1920x1080 e 2560x1440:
  - mundo sem menus;
  - NPC trabalhando com ferramenta;
  - [F] perto de agente e perto de objeto;
  - câmera após Q e após E;
  - ajuda F1;
  - outro andar.
- `%TEMP%\aim-vn-shots\` (`capture_vn_ui.gd`), em 1280x720, 1600x900 e 1920x1080:
  - VN ocioso, ⋯, histórico, resposta em streaming;
  - gaveta Atividade e Arquivos;
  - NPC usando ferramenta sem conversa (chibi 3D);
  - aprovação.
- `%TEMP%\aim-builder-shots\` (`capture_builder_ui.gd`), em 4 resoluções:
  - builder aberto, catálogo em grade, objeto selecionado com inspetor;
  - pisos, piscina, segundo andar, visão geral.

| Tipo pedido | Evidência |
| --- | --- |
| 1 mundo sem menus, 2 NPC trabalhando, 6 NPC com ferramenta, 7 [F] perto do NPC, 8 objeto, 9 Q, 10 E, 14 outro andar, 15 resoluções | `aim-game-exp-shots` |
| 3 VN aberta, 4 painel técnico, 5 resposta em streaming | `aim-vn-shots` |
| 11 builder, 12 catálogo, 13 objeto selecionado | `aim-builder-shots` |

As capturas mostram a interface real com dados de teste. A mesma tela com eventos reais de um provedor ainda não foi capturada (§9).

## 9. Pendências e limitações

- **Validação com o app real** (Electron + Godot, `AI_MANSION_CLIENT=godot`) e com dois provedores reais (Claude Code com ferramentas, Hermes): aguardando autorização do Pisho para abrir janelas.
- Retrato 2D sem expressões por estado (só movimento e tom). Com o histórico aberto a caixa cobre boa parte do retrato.
- O cartão F1 não trava o movimento.
- `MansionScene.ts` (modo 2D antigo) ainda liga a tecla E de verdade; os rótulos dele não foram trocados.
- A migração v15 pode colidir com outra branch ainda não integrada que também crie v15; conferir no merge.
- Um `godot/override.cfg` não rastreado que existia no worktree durante a captura do VN foi sobrescrito e apagado por um subagente; não era do repositório.

## 10. Classificação por demanda

| Demanda | Classificação |
| --- | --- |
| D1 Observabilidade real | IMPLEMENTADA, AGUARDANDO VALIDAÇÃO (testes automatizados com o formato de evento de cada provedor; falta a execução ao vivo) |
| D2 Conversa Visual Novel | IMPLEMENTADA, AGUARDANDO VALIDAÇÃO (testes + capturas com cliente de teste; falta a captura com eventos reais) |
| D3 Builder | CONCLUÍDA E VALIDADA (testes + capturas em 4 resoluções; todas as funções antigas passam) |
| D4 Controles | IMPLEMENTADA, AGUARDANDO VALIDAÇÃO (testes e capturas aprovados; falta o uso com teclado numa janela real) |
| D5 Mansion Noir | IMPLEMENTADA, AGUARDANDO VALIDAÇÃO (paleta unificada e testada; revisão visual do conjunto no app real pendente) |
