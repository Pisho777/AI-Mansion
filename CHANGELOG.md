# Changelog — AI MANSION

Todas as mudanças notáveis neste projeto serão documentadas neste arquivo.

O formato é baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.0.0/),
e este projeto adere a [Versionamento Semântico](https://semver.org/lang/pt-BR/).

---

## [Não lançado]

---

## [1.5.10] - 2026-12-22 — Tudo nosso, nada deles: mapa do rio, móveis próprios e guarda-roupa

### Adicionado
- **Mapa do rio:** o jogo agora tem um mundo em volta da mansão, com rio, cachoeira, ponte, mirante no alto do morro, quiosque, píer no lago e mata fechada. O escritório fica na outra margem.
- **Caminhos no chão:** estradas, trilhas e praças fazem parte do terreno, com pedras que somem na grama e junções sem emenda.
- **Árvores que abrem:** a copa entre a câmera e o Master fica vazada, e o telhado do quiosque some quando ele entra.
- **Móveis próprios:** 41 modelos feitos para o projeto no lugar dos antigos em blocos, na mansão, na sede e no catálogo do Builder: salas, cozinha, quartos, biblioteca, pianos, lareiras, lustres, quadros, bancos, postes e canteiros. Guarda-roupas, despensa e banquetas deixam de ser estantes de livros e cadeiras reaproveitadas.
- **Lareiras viradas para a sala:** as duas estavam de frente para a parede.
- **Peças masculinas:** cílios curtos, sobrancelhas grossas, 6 cabelos, 12 roupas e calçados, boné, fedora e monóculo, mais 8 visuais prontos e a categoria Mordomo. Nenhuma peça tem gênero: qualquer personagem veste qualquer uma.
- **Guarda-roupa:** tecla L ou menu ⋮. Veste o Master e cada maid ou agente separadamente, com a mudança na hora e salva.
- **Óculos de aviador e bolsa a tiracolo** na biblioteca de peças.

### Alterado
- **Construção:** é possível construir nos terrenos da mansão e do escritório. O mapa novo não tem lotes à venda.
- **Desempenho com muita gente:** personagens pequenos ou fora da tela gastam menos.
- **Maids no corpo novo:** Hermes, Claude, Codex, Antigravity, Clara e todos os agentes usam o sistema modular, na mansão e no retrato do diálogo.
- **Master modular:** o Master agora usa o mesmo corpo e o mesmo sistema de peças das maids, na mansão e no retrato do diálogo.

### Removido
- **Modelos antigos dos personagens:** os cinco modelos feitos com o Hunyuan3D saíram do jogo e do instalador, por causa da licença.

---

## [1.5.9] - 2026-12-22 — Pose sentada, profundidade de campo, personagens modulares e CEO nos canais

### Adicionado
- **Profundidade de campo dentro das construções:** com a câmera e o personagem dentro da mansão, da sede ou de um cômodo construído, a área externa fica desfocada. O foco segue a câmera: se ela sair para o jardim, tudo fica nítido, mesmo com o personagem dentro. Ligado a partir da qualidade Média.
- **Personagens modulares:** um corpo e um esqueleto únicos vestem cabelos, roupas, íris e acessórios intercambiáveis (66 peças, 15 visuais prontos com maid, escritório, casual, piscina, frio e dormir). Expressões e gestos funcionam por cima de qualquer animação, e os visuais montados podem ser salvos. Por enquanto em uma cena de montagem separada do jogo.
- **CEO opera os canais:** o CEO conduz os canais de vídeo pelo próprio terminal, com permissões da política do app.
- **Escolha de modelo e queda de provedor:** o CEO escolhe o modelo de cada etapa pela tarefa e pelas cotas, e decide o que fazer quando um provedor cai. O prazo de uma etapa se estende enquanto o agente trabalha.
- **Telas de agentes e Blueprint:** uma tela por agente, um orquestrador por departamento, alinhamento em grade no Blueprint, e fluxos, projetos, revisões e rotinas dentro de Tarefas.
- **Biblioteca compartilhada v2:** elencos fixos, nomes padrão de imagem e busca por estilo e tags.

### Alterado
- **Abertura sem a logo do Godot.**

### Corrigido
- **Pose sentada de verdade:** todos os personagens, inclusive o Master, sentam sobre o assento, com as pernas dobradas e as mãos no colo, em vez de atravessar a cadeira. O jogo mede o modelo de cada cadeira, sofá, banco ou banqueta, então móveis novos funcionam sem ajuste manual.
- Quem trabalha, pensa, lê ou conversa em uma cadeira continua sentado (antes a animação voltava a ficar em pé).
- **Portas livres:** os móveis que invadiam a passagem das portas mudaram de lugar.
- Sete quadros que estavam virados para a parede agora aparecem, e os quadros somem junto com a parede quando ela abaixa.
- Conversas salvas reabrem no agente certo, Reconectar funciona no Hermes e "+ Nova Sessão" abre mesmo uma conversa nova.
- A Central voltou a abrir com muitas tarefas (o jogo recebe um resumo menor).

---

## [1.5.8] - 2026-12-20 — Teclas novas, menu ⋮, atividade dos agentes e telas ligadas

### Adicionado
- **Menu ⋮ no canto superior direito:** um pop-up com Modo Construção, Central do Master, Pets, Gráficos, Todos os atalhos e Menu de pausa, cada um com a tecla atual. Substitui o botão "Construir [B]" fixo e a faixa de atalhos.
- **Teclas novas:** **F** interage, **Q** e **E** giram a câmera. O aviso de interação mostra a tecla em uso e **F1** abre o cartão com todos os atalhos. Teclas salvas antigas migram sozinhas de E para F.
- **Atividade dos agentes:** linha do tempo salva (migração SQLite `v15_agent_activity_events`) ligando tarefa, execução, sessão e personagem, com a nova subaba Atividade na Central.
- **Conversa estilo Visual Novel** no jogo, com uma gaveta da atividade técnica do agente.
- **Builder reorganizado:** barra agrupada, catálogo em grade e inspetor do objeto.
- **Telas ligadas:** os monitores mostram por padrão papéis de parede reais da biblioteca do Wallpaper Engine do usuário (só a imagem de prévia, o app nunca roda nem altera o Wallpaper Engine). Prévias em GIF usam um quadro do meio, sem quadros pretos.

### Alterado
- **Monitor de 27" 16:9** em todas as mesas e no Builder, no lugar da tela 2:1. A imagem cabe sem distorção.

### Corrigido
- NPC aparecia "trabalhando" com o chat vazio: a execução agora fica ligada à tarefa e ao personagem certos.
- O nome real das ferramentas do Claude Code se perdia na atividade.

---

## [1.5.7] - 2026-12-20 — Estações de Trabalho e Monitores

### Adicionado
- **Estações de trabalho (`WS-SYS-01`):** todos os computadores e monitores da mansão, da sede e do Builder agora usam o monitor Crell, com tela dinâmica.
  - De longe cada tela mostra um papel de parede Mansion Noir. Perto, mostra o último screenshot real do agente, marcado como tal, com o horário. Ao observar, mostra a janela do navegador do agente ao vivo.
  - **[E] Usar estação** abre o painel da estação: agente, tarefa, sessão, pasta, situação da captura e os botões Observar, Assumir controle, Devolver controle e Encerrar. Assumir o controle traz a janela real do agente para frente e segura as ações de navegador dele até você devolver.
  - Só a janela de navegador do próprio agente é capturada, uma por vez, sem gravar em disco e sem mandar imagens para fora. Uma imagem antiga nunca aparece como ao vivo.
  - **Sistema > Monitores:** papéis de parede padrão, pasta local de imagens e sincronização opcional com o Wallpaper Engine (desligada por padrão; o app só lê a lista, nunca roda nem altera o Wallpaper Engine).

### Corrigido
- A captura ao vivo era recusada pelo Electron; agora usa o pedido de captura de tela respondido só com a janela do agente.
- As páginas dos agentes apareciam espelhadas na tela 3D.

---

## [1.5.6] - 2026-12-19 — Cotas e Planos, CEO nas aprovações, Movimento e Caminho das IAs

### Adicionado
- **Cotas e Planos dos provedores (`PROVIDER-QUOTAS-01`):** nova aba em Configurações de IA com uma ficha por conta conectada (Claude Code, Codex e Antigravity): plano, janelas de uso com quanto foi usado e quanto resta, horário de renovação e aviso a partir de 80%. As leituras vêm das fontes oficiais de cada programa, sem enviar mensagens, e a última leitura válida fica salva (migração SQLite `v14_account_quota_snapshots`).
- **CEO aprova as rotinas (`CEO-APPROVAL-GATE`):** pedidos de ferramenta do dia a dia (rodar comando, editar arquivo, buscar na web) são decididos pelo CEO na hora. Só ações irreversíveis (publicar, push, pagamento, exclusão definitiva, instalação e mudanças no sistema) chegam ao Master. Segue o nível de autonomia do Gerente de Operações.
- **Pasta de trabalho, Biblioteca e Ferramentas (`LIB-DEPS-WORKSPACE`):** a pasta de trabalho pode ser escolhida e mudada de lugar em Sistema > Pastas; a Biblioteca compartilhada entra nas tarefas e conversas de todas as IAs; a nova página Ferramentas detecta e instala os programas de produção.
- **Movimentação (`PLAYER-LOCO-01`):** aceleração e frenagem graduais, corrida (segurar Shift), passo lento com animação própria (segurar Alt esquerdo) e pulo de altura variável (Espaço). Espaço não interage mais; use E.
- **Piscina (`POOL-SWIM-01`):** o jogador e as IAs entram pela escada, nadam, boiam e saem. As IAs nadam de vez em quando no tempo livre, de dia.
- **Tarefas em fluxo, histórico e agenda do CEO (`TASKS-FLOW-AGENDA`):**
  - **Tarefas → Em andamento:** cada produção aparece como um fluxo no estilo do Blueprint, com a etapa atual destacada, o estado de cada etapa e a situação da IA responsável. Clicar em uma etapa abre ações, tentativas, entregas e revisões.
  - **Tarefas → Histórico:** a produção que termina (concluída, falhou ou cancelada) sai da tela de trabalho e libera o Blueprint. O fluxo e as entregas continuam consultáveis e o tema pode voltar à agenda.
  - **Tarefas → Agenda:** fila de temas por workflow. Com a agenda iniciada, o próximo tema começa em nome do CEO assim que o Blueprint fica livre. A agenda vem pausada e se pausa sozinha quando uma produção falha ou é cancelada.
  - O Blueprint do workflow mostra se está livre ou em produção. Migração SQLite `v13_workflow_agenda` (só adiciona tabelas).

### Corrigido
- Aprovações não abrem mais a janela de conversa; um aviso discreto aponta para a Central. Funcionários sem conversa abrem com o próprio nome, provedor e status.
- O supervisor e o CEO assumem uma etapa antes de escalar ao Master, e a Central consegue aprovar etapas escaladas; a barra de decisão do Master fica acima do fluxo da produção.
- Revisões: a decisão do revisor é lida com tolerância (JSON com campos nulos, texto `DECISAO:`), e avisos de cota do provedor contam como falha do provedor, não como revisão sem decisão.
- Removido o arquivo duplicado `Icons.tsx`, que colidia com `icons.tsx` no Windows.
- **Degraus (`TERRAIN-STEP-01`):** jogador e IAs não travam mais em degraus, soleiras e pisos irregulares de até 32 cm.
- **Som "tic-tac" (`AUDIO-AMBIENT-01`):** um relógio estava gravado dentro do som ambiente interno, que também tocava fora da casa.
- **Reflexos da piscina (`WATER-CAUSTICS-01`):** não chicoteiam mais com o tempo de jogo.
- O gramado atravessava a piscina logo abaixo da água, escondendo o fundo e bloqueando a entrada.
- **Caminho das IAs (`NPC-NAV-01`):** as IAs não ficam mais presas nas escadas, usam o elevador e desviam umas das outras, de animais, do Master e de objetos. O teleporte é só o último recurso, no mesmo andar.
- Colisores de 27 móveis que estavam girados em relação ao modelo e criavam paredes invisíveis na mansão e no escritório.
- Uma tarefa cancelada no instante em que começava voltava para `running`, e a IA seguia trabalhando nela.

---

## [1.5.5] - 2026-12-18 — Escritório Vivo, Operações Autônomas, Vento/Água e Piscinas

### Adicionado
- **Escritório Vivo, Zoneamento Semântico e Telas 3D (`OFFICE-PRESENCE-ZONING-01`):**
  - Presença em tempo real no Escritório HQ por projeto e canal (`OfficePresenceService`), com atribuição automática cargo → estação de trabalho dentro dos andares atribuídos ao canal (incluindo detecção do CEO `channel_orchestrator` na sala do chefe), reserva fixa de cadeira/PC e movimentação por status reais (War Room quando aguardando briefing ou aprovação do Master, estação fixa durante execução, estação de revisão em QA).
  - Telas 3D reativas (`OfficeDisplays`): quadro Kanban vivo no setor de projetos (`office_kanban_boards`), telão da War Room (`office_war_screens`) e monitores emissivos por estação (`office_pc_screens`).
  - Nova aba **Escritórios & Andares** em Organização (`OfficeSpaceTab`) para alocar um ou mais canais por andar, acompanhar lotação e alertas de capacidade atingida, configurar overrides semânticos e rodar atribuição automática por cargo, além de seletor de estação e badge de CEO em **Perfis de Agentes**.
  - Controle de limite de NPCs 3D em **Central → Sistema → Simulação do Mundo 3D (NPCs)** com padrão **Ilimitado** (`worldSimulation.npcLimitMode = 'unlimited'`), ajustável livremente pelo Master.
  - Catálogo automático de 19 zonas semânticas (`SemanticZoneRegistry`) para Nova Mansão, Resort, Escritório HQ e salas criadas no Builder, além de pareamento social autônomo (`State.SOCIALIZING`) durante o ócio das Maids/NPCs (sem simular trabalho falso).
- **Gerente de Operações Autônomo (`OPS-AUTO`):**
  - Contratos de tarefa versionados (`task_contracts`), validador independente de arquivos entregues e extrator de campos (`ContractValidator`, `FieldExtractor`), guardrails contra autoaprovação e revisão cega, classificador de 10 classes de falha (`FailureClassifier`) e planejador de recuperação anti-repetição (`RecoveryPlanner`).
  - Supervisor contínuo (`OperationsSupervisor`) com incidentes deduplicados, retomada após reinício a partir de checkpoints, níveis de autonomia `1–4` (`GovernancePolicy.operations`), migração SQLite `v12_autonomous_operations`, ganchos no `OrchestratorEngine` e IPC `operations:*`.
- **Sistema Ambiental: WorldWind 3, Água Física e Piscinas Construtíveis (`ENV-WIND-WATER`, `ENV-POOL` / `ADR-016`):**
  - **WorldWind 3:** frentes de rajada e vento forte por evento com direção/origem fixas e campo de vento unificado na GPU (`wind_field.gdshaderinc`), eliminando o tremor progressivo de vegetação sem alterar o estilo visual.
  - **Água compartimentada (`WaterBody`):** shader PBR com profundidade real, Beer-Lambert, refração limpa, cáusticas e ondulação dirigida pelo mesmo `WorldWind` (`water_body.gdshader`), além de shader leve (`water_body_lite.gdshader`) vinculado às configurações gráficas.
  - **Piscinas construtíveis no Builder:** ferramentas **Piscina** e **Escada Piscina** com desenho em grade de `0,5 m`, recorte automático do terreno e da grama (`EstateLotWorld._ground_cutouts`, `GroundCoverMask`), borda infinita, escadas, deck e desfazer/refazer (`SetPoolCommand`).

### Corrigido
- Ajustado `NavigationMesh` (`cell_height = 0.15`, `agent_max_climb = 0.30`), colisor cilíndrico em `_cyl_prop()`, espaçamento de `FirePitArmchair_W`/`FirePitArmchair_S` e desvio tangencial em `AIAgentNPC` para impedir trajetos bloqueados sobre móveis baixos mantendo rampa de escadas até `45°`.

---

## [1.5.4] - 2026-12-18 — Nova Mansão, Sede Corporativa, Limitador de FPS e Blueprint

### Adicionado
- **Nova Mansão de 3 andares e terreno resort:** subsolo, 1º e 2º andar com 34 cômodos mobiliados, átrio com claraboia, escada imperial, piscina de borda infinita, fonte, conservatório, pérgola, gazebo e cerca perimetral.
- **Elevador e portões automáticos:** elevador panorâmico entre os três andares (painel `[E]` e HUD na cabine) e três portões deslizantes que abrem sozinhos para o Master, as Maids, os NPCs e os pets.
- **Cidade e Sede Corporativa (Escritório HQ):** mapa em escala urbana com 1º andar completo do escritório (sala do chefe, gerentes, open space, War Room, servidores, café) e 26 estações de trabalho; os agentes sentam na mesa conforme o cargo e levantam ao ficar ociosos.
- **Limitador de FPS:** 30/60/120/144/240/Ilimitado no menu de pausa e no painel `G`, aplicado na hora e salvo, independente do VSync. Monitor de desempenho opcional com `F3`.
- **Blueprint (Organização Visual), etapas A e B:** nova aba da Central com editor de nós para organização, agentes, cargos, departamentos e workflows, com histórico de versões, desfazer e um único caminho de gravação.

### Melhorado
- **Desempenho:** planejamento das Maids de ~10 ms para ~1 ms por tick, paredes inteligentes de ~2 ms para ~0,4 ms, luz, gravação, áudio ambiente e placas de nome sem trabalho repetido. Quedas de quadro na mansão bem menores (0,1% low 49 → 117 FPS no PC de teste).

### Corrigido
- O blur da Central fica só atrás da janela da Central, sem desfocar o resto do mundo 3D.
- NPCs não ficam mais presos nas cadeiras ao levantar.
- Saída da escada do 2º andar e rampas das entradas do Escritório HQ sem degraus que travavam o personagem.

---

## [1.5.2] - 2026-12-17 — Experiência 3D, Vegetação Contínua, WorldWind 2.0 e Central com Blur

### Adicionado e Corrigido
- **Blur e Legibilidade da Central do Master (`AI MANSION`):** adicionado shader de desfoque em tela cheia no Godot (`central_backdrop_blur.gdshader`) atrás da janela transparente do Electron e blur/contraste refinado no shell React (`tokens.css` / `tokens.ts`, `14px` blur e `0.78–0.84` opacidade).
- **Fluxo limpo do `[TAB]` vs Chat Light Novel:** suprimida a caixa de diálogo redundante `"Central do Master Aberta"` e o botão `"Abrir Chat"` no `CommandCenterOverlay` quando o painel React está ativo; `[TAB]` alterna apenas o painel **AI MANSION**, mantendo o chat Light Novel exclusivamente na interação direta com as Maids.
- **Refinamento da Experiência 3D da Mansão:** rotação isométrica em passos de `90°` com recorte dinâmico no `SmartWallSystem`, seletor vertical de andares (`Sub`, `Solo`, `1º`, `2º` e modo `Auto`), abertura física da escada da sala de leitura para a adega, alinhamento automático de 35 assentos para as mesas, expansão dos lotes em N/S/L/O, vida autônoma das Maids (`MaidAutonomousLife`), áudio 3D de passos por superfície, sincronização de horário em tempo real/`game` e localizar/teletransporte até o agente pelo chat.
- **Vegetação 3D Contínua e WorldWind 2.0:** lâminas 3D enraizadas em `y = 0`, distribuição global contínua sem divisas entre lotes (`GroundCoverMask` + `GrassField` em coordenadas mundiais + LOD estocástico `40–50m`), ruído gradiente quíntico $C^2$ (`pl_grad2`) sem vincos quadrados e **WorldWind 2.0** em três períodos independentes com frentes irregulares em espuma do mar (`pl_foam_front`).

---

## [1.5.1] - 2026-12-16 — Reforma Visual Mansion Noir e Reconciliação

### Adicionado e Corrigido
- **Design System Mansion Noir (`ADR-014`):** fonte única de tokens em `tokens.css` / `tokens.ts` e paridade nativa no Godot 4.7 (`MansionNoirTheme`), com fundo principal preto 70% sem blur, sidebar 75% com blur restrito e destaque único em champagne (`#C5AA72`).
- **Navegação em Sidebar Recolhível:** `SidebarNav` (`232px` ↔ `64px`) com ícones SVG unificados, atalhos de teclado e `PageHeader` minimalista sem cabeçalhos redundantes.
- **Migração visual integral:** todas as páginas da Central do Master (incluindo `NativeAgentsPanel`, `NativeSessionsList` e `AISettingsPage`), as 8 abas de Organização, os 11 overlays/modais/drawers (`VNOverlay`, `HUD`, `PauseMenuModal`, `ApprovalPanel`, `ControlDrawer`, `NotificationToast`) e os 9 módulos nativos do Godot (`PetCustomizerPanel`, `WorldNameplates`, `ConversationPanel`, `BuilderUI`, `PauseMenuPanel`, `GraphicsSettingsPanel`, `CommandCenterOverlay`).
- **Atualização segura sobre a 1.5.0:** versão corretiva `1.5.1` para compatibilidade SemVer com `electron-updater`, preservando integralmente `%APPDATA%\ai-mansion`.

---

## [1.5.0] - 2026-12-16 — Claude Code, Codex e Antigravity dentro da mansão

### Adicionado
- **Seus agentes (Configurações de IA):** o app encontra o Claude Code, o Codex e o Antigravity instalados, pede a sua autorização e faz o login pela página oficial de cada um. Senhas e tokens não são lidos.
- **Suas conversas:** veja, busque e continue na mansão conversas do Codex e do Antigravity criadas fora do app, também em cópia. A lista do Claude Code aparece depois do login.
- **Cota e contexto:** limites da assinatura (Codex e Antigravity), tamanho da conversa antes de continuar (Claude Code e Antigravity) e aviso quando o contexto está enchendo.
- **Instalar um agente que falta** pelo winget, sempre com confirmação.

### Corrigido
- As conversas com agentes nativos continuam depois de reiniciar o app e de trocar o modelo. Se o agente precisar recomeçar, a tela avisa.
- O app abre mesmo em um computador sem a pasta Documentos.

### Conhecido
- Claude Code: login completo e continuação de conversas ainda não foram validados com uma conta real.
- Instalação pelo winget: testada só em simulação.
- Instalador continua sem assinatura de código (SmartScreen).

---

## [1.4.0] - 2026-12-13 — Pets, escada do Salão, polimento visual e Video Production Farm

### Adicionado
- **Pets com aparência própria:** cão e gato em modelos chibi 3D, pelagens personalizáveis (bicolor, tigrado, manchas, siamês), acessórios e editor [P] com prévia 3D; até 6 pets salvos com aparência.
- **Video Production Farm (base):** canais com workspaces e memória isolados, 10 papéis de produção de vídeo com contratos de entrega, modelo de pipeline e camada de mídia (narração, edição, legendas, miniatura) com FFmpeg e ArtCraft; geração de imagens pelo Nano Banana num perfil do Chrome dedicado (login feito pelo Master). Publicação sempre exige aprovação humana.
- **Central:** chips de status em português (os mesmos do mundo), ícones na navegação, estados vazios úteis e campos escuros.

### Melhorado
- Placas de nome presas à cabeça, um estilo único de placa para todos os agentes e prompts contextuais com tecla desenhada.
- Grade de cor por hora, tilt-shift na visão ampla, sebes com shader pintado e sombra de contato sob os personagens.

### Corrigido
- **Escada do Salão presa na parede:** o 2º andar volta a ser acessível andando a partir do Hall de Entrada ou do Salão.
- Rótulos "Master" e "Hermes" deslocados do personagem.

### Conhecido
- Geração real de imagens no Nano Banana só funciona depois do login do Master no perfil dedicado.
- Instalador continua sem assinatura de código (SmartScreen).

---

## [1.3.0] - 2026-12-11 — Mansão da planta, grama pintada e personagens 3D

### Adicionado
- **Mansão refeita pela planta (Etapa C):** térreo, 2º andar, adega e jardim com as medidas dos cômodos; portão, canteiros e praça da fonte.
- **Vida no jardim (Etapa E):** vento nas árvores e flores, água das fontes animada, folhas, pólen e vaga-lumes à noite.
- **Relógio do mundo (Etapa D):** modo Jogo (com velocidades) e modo Tempo real; sol em arco, lua, luzes do jardim e janelas que acendem ao entardecer.
- **Grama pintada:** gramado denso em tufos 3D com cores de pintura (verdes, amarelos de sol, sombras azuladas), sombras de nuvens, ondas de vento e grama que se abre quando os personagens passam.
- **Personagens chibi 3D:** Master, Hermes, Claude, Codex e Antigravity em modelos 3D com estados animados, piscar de olhos e placas na altura do modelo.

### Melhorado
- Menos draw calls nos móveis (sub-malhas unidas por material).
- Materiais pintados procedurais para pisos, paredes e telhados.

### Conhecido
- Os rótulos "Master" e "Hermes" podem aparecer deslocados do personagem em algumas distâncias de câmera.
- Instalador continua sem assinatura de código (SmartScreen).

---

## [1.2.0] - 2026-12-10 — Cada conversa é um bot, painel de IAs e workflows

### Adicionado
- **Cada conversa vira um bot:** o backend publica as conversas ativas (`activeSessions` no snapshot, evento `session.state_changed`, `GET /v1/sessions/active`) com estado isolado por sessão. Contrato em `docs/arquitetura/contrato-sessoes-workflows.md`.
- **Bots na mansão (`BotNPCManager`):** um bot por conversa ativa, numa estação livre, com placa de título, modelo e estado; `[E]` abre a conversa exata.
- **Painel lateral de conversas na Central:** IAs agrupadas por provedor (LM Studio, Ollama, Claude, Codex, Hermes, Antigravity, Cloud), com o nome de cada conversa, estado ao vivo e "+ Nova conversa"; mostra o motivo quando falta login.
- **Aba "IAs & Workflows":** Cargo, Função, Personalidade, ferramentas e diretórios liberados por agente; editor de workflow em cadeia (IA X entrega para IA Y até a IA final que aceita ou recusa).
- "Provedor vinculado" em Agentes > Adicionar lista todas as contas do gerenciador de provedores.
- Conta padrão do Codex criada também em bancos já existentes.

### Corrigido
- **Central abria em branco** no app instalado 1.1.0 (preload e página procurados na pasta errada após a divisão do build).
- `TAB` com a Central já aberta traz a janela para a frente em vez de fechá-la.
- Anel `[E]` fica no chão sob móveis com pivô elevado.

### Conhecido
- Origem dos modelos "nature": provavelmente Stylized Nature MegaKit (Quaternius, CC0); falta confirmação do Master (`godot/assets/models/nature/ORIGEM-LICENCA.md`).
- Conversas reais com Claude Code, Codex, Antigravity, Hermes e APIs Cloud dependem de login/chave do Master.
- Instalador continua sem assinatura de código (SmartScreen).

---

## [1.1.0] - 2026-12-10 — Mansão em andares, lotes, visual renovado e agentes unificados

### Adicionado
- **Provedores, contas e agentes unificados (ADR-012):** cada agente operacional aponta para uma conta de provedor; editor de agentes na Central.
- **Lotes desbloqueáveis (`GODOT-LOTS-A`):** mapa principal em lotes de 12×12 m com expansão progressiva e estado salvo em `user://estate_lots.json`.
- **Mansão em andares independentes (`GODOT-LEVELS-B`):** solo, fundação, andares e porão com regras de visibilidade por nível.
- **Visual renovado (`VIS-AFK`):** iluminação pintada por hora do dia, telhados visíveis, transição suave entre andares, HUD de fantasia e Central com moldura dourada.
- **Vegetação (`VIS-NAT-01`):** árvores e plantas do conjunto de modelos "nature" substituem as árvores em blocos.

### Corrigido
- Central vem para frente do Godot e não fecha quando oculta.
- Câmera livre não prende mais a vista no porão; paredes são rebaixadas em trechos inteiros.
- Laço de recarga de contas no editor de agentes.

### Conhecido
- Origem e licença dos modelos "nature" ainda não documentadas no repositório.
- Instalador continua sem assinatura de código (SmartScreen).

---

## [1.0.1] - 2026-12-09 — Visual Novel, Central de Provedores e Acesso Direto pelo Chat

### Adicionado
- **Interface Visual Novel no Godot 4.7 (`VN-CONV-REFORM`):** Palco Visual Novel responsivo sobre o mundo 3D (`1270×655` até `1920×1080` e `900×540`), retrato da personagem com indicador de estado, plaqueta narrativa, rolagem independente e compositor auto-expansível.
- **Central Unificada de Provedores (`AI-CENTRAL-PROVIDERS`):** Nova Central de Inteligência Artificial em 6 áreas (`Visão Geral`, `Provedores`, `Contas & Credenciais`, `Modelos`, `Consumo & Limites`, `Agentes Vinculados`), múltiplas contas por provedor, chaves protegidas via Windows DPAPI (`SecretsManager`), descoberta real de modelos (incluindo OpenAI, Anthropic, Google Gemini e NVIDIA NIM API), migração SQLite v8 (`provider_models`, `provider_quota_snapshots`) e diferenciação honesta entre telemetria local/API e limites de assinatura não expostos.
- **Integração Chat ↔ Central & Seletor Rápido de Modelo:** Botão `Gerenciar IAs` no cabeçalho do chat Visual Novel abrindo a Central do Master diretamente na aba `ai_settings`, e seletor rápido de modelos para a conta conectada preservando sessão e histórico (`POST /v1/providers/bind-agent`).

### Preservado
- Correção de diagnóstico e sondagem do Hermes Agent (`403d911`) e compatibilidade integral com dados, conversas e backups da versão `1.0.0`.

---

## [1.0.0] - 2026-12-09 — Primeira release desktop

### Adicionado
- Instalador Windows (NSIS, por usuário) com atalhos; app Electron supervisiona o cliente 3D Godot 4.7.
- Dados do usuário em `%APPDATA%\ai-mansion` (configurações, banco, credenciais DPAPI, estado 3D, backups, logs); a desinstalação não apaga dados.
- Atualização automática via GitHub Releases (`electron-updater`): verificação periódica, download sob demanda com SHA-512, instalação bloqueada com trabalho em andamento, backup pré-atualização e journal.
- Backup, validação e restauração em duas fases com rollback; backups automáticos diários, antes de migrações e de atualizações; exportação de histórico em JSON/Markdown.
- Central do Master: aba **Permissões** (perfis por agente via `PermissionManager`) e aba **Sistema** (diagnóstico, aplicativos externos, atualizações, backups).
- Retomada de sessão após reinício com estado honesto (`provider_resumed`, `history_only`, `interrupted`); Claude Code e Codex retomam a sessão do provedor.
- Pausa individual de personagens e mensagem para várias personagens (HTTP, IPC e UI); indicador "pausada" no Godot.
- Memória da personagem separada da memória do runtime (`character_memories`), com painel no VN.
- Pets no mundo 3D com navegação, colisão e persistência.
- Scripts de validação de release: `smoke-desktop.mjs`, `update-test.mjs`, `load-test.mjs`.
- ADR-011 e guias de instalação, atualização, backup, agentes, diagnóstico e release; relatório `docs/Release/FINAL-STABILITY-REPORT.md`.

### Corrigido
- Agente aparecia "conectado" quando o provedor estava fora do ar (heartbeat do worker sobrescrevia o health check).
- App podia não encerrar após muitas conexões HTTP keep-alive; encerramento agora tem tempo máximo por etapa.
- Latência crescente com o histórico: novo índice `conversations(session_id, timestamp)` (migração v7).
- Diagnóstico não encontrava Claude Code e LM Studio instalados fora do PATH.
- `settings.json` ilegível não é mais sobrescrito: é preservado como `.corrupt-<data>`.

### Conhecido
- Instalador sem assinatura de código (SmartScreen); integridade das atualizações garantida por SHA-512.
- Validação ao vivo nesta release limitada ao Antigravity; demais provedores dependem de instalação/login do usuário.

---

## [Não lançado] - Fase 1 — Fundação do Projeto (Etapas A e B)

### Adicionado
- Estrutura inicial de código em `src/main/`, `src/renderer/` e `src/shared/`
- Configurações de TypeScript (`tsconfig*.json`), Vite (`vite.config.ts`), Vitest (`vitest.config.ts`), ESLint (`.eslintrc.cjs`), Prettier (`.prettierrc`), Husky (`.husky/pre-commit`) e CI (`.github/workflows/ci.yml`)
- Testes unitários iniciais em `src/shared/__tests__/utils.test.ts` (19 testes)
- Relatório de auditoria da Etapa B em `docs/Planejamento/Phase 01-Stage B-Audit-Report.md`
- Relatório de resolução pré-commit (Etapa B.1) em `docs/Planejamento/Phase 01-Stage B1-Resolution-Report.md`
- Script diagnóstico SQLite movido para `scripts/diagnostics/test-electron-sqlite.js`
- Plano de desenvolvimento paralelo organizado em `docs/Planejamento/Parallel-Development-Plan.md`

### Modificado
- Atualizado `electron` para `45.5.0` (Node `24.22.3`, N-API `10`) para compatibilidade nativa com `better-sqlite3@13.2.0`
- Atualizado CI para `NODE_VERSION: '24.x'` e gatilhos nas branches `master` e `develop`
- Estabilizados scripts de `typecheck`, `lint`, `format:check`, `test` e `build` (saída corrigida para `dist/main` e `dist/renderer`)
- Atualizado `.gitignore` para ignorar arquivos de backup (`*.backup`, `*.bak`), `.turbo/` e relatórios do Playwright

---

## [Não lançado] - Fase 0 — Planejamento e Organização

### Adicionado
- Documento mestre do projeto: `docs/Planejamento/Phase 01-Planning.md` (v1.0)
- Relatório de pesquisa técnica: `docs/IA-Report/deep-research-report.md`
- Plano detalhado da Fase 0: `docs/Planejamento/Phase 00-Detailed-Plan.md`
- Inventário e estrutura documental: `docs/Planejamento/Documentacao-Inventario-Estrutura.md`
- Regras operacionais para agentes: `docs/seguranca/AI-MANSION-AGENT-RULES.md` (v1.0)
- Índice da documentação: `docs/README.md`
- Template de ADR: `docs/arquitetura/ADR/TEMPLATE.md`
- Requisitos formais (RF/RNF): `docs/requisitos/REQUIREMENTS.md`
- Autorização Fase 0: `docs/Planejamento/Goal 1.md`

### Arquivado
- Estrutura documental antiga movida para `docs/pesquisa/estrutura-antiga.md`

### Infraestrutura
- Repositório Git inicializado em `D:\Github\AI MANSION`
- Referência My Virtual Office clonada em `D:\Github\AI MANSION\Referencia\my-virtual-office`

---

## [0.0.0] - 2026-11-24 — Inicialização do Projeto

### Adicionado
- Criação do diretório do projeto `D:\Github\AI MANSION`
- Documentos iniciais de visão e planejamento
- Configuração inicial do Git

---

## Guia de Formato

### Tipos de Mudança
- `Adicionado` — Novas funcionalidades
- `Modificado` — Mudanças em funcionalidades existentes
- `Removido` — Funcionalidades removidas
- `Corrigido` — Correções de bugs
- `Segurança` — Correções de vulnerabilidades
- `Arquivado` — Documentos/code movidos para referência histórica
- `Infraestrutura` — Mudanças em build, CI, tooling, docs

### Versionamento
- **MAJOR** — Mudanças incompatíveis de API/arquitetura
- **MINOR** — Funcionalidades compatíveis
- **PATCH** — Correções compatíveis

### Convenções de Entrada
- Iniciar com verbo no imperativo: "Adicionado", "Corrigido", "Modificado"
- Referenciar issue/PR quando aplicável: `(#123)`
- Agrupar por tipo de mudança
- Data no formato ISO 8601: YYYY-MM-DD