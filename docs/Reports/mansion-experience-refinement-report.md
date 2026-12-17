# AI MANSION — Relatório de Refinamento da Experiência da Mansão (`Mansion Experience Refinement`)

**Data:** 2026-12-17  
**Branch:** `claude/project-thread-5sy2sk`  
**Coordenador Técnico:** Antigravity (com 4 frentes especializadas paralelas: Agentes A, B, C e D)  

---

## 1. O que existia antes

Antes desta etapa, a mansão 3D em Godot 4.7 possuía os sistemas estruturais básicos da 1.5.1, mas com limitações importantes de experiência:
- **A1 (Câmera):** `IsometricCameraRig` travado em um único ângulo (`ISO_YAW_DEG = 45°`), sem rotação de 90°.
- **A2 (Andares):** alternância de andares existia apenas dentro do Builder (`FloorManager`) ou automaticamente pela posição do Master em `SmartWallSystem`, sem seletor discreto no HUD de jogo com modo Manual vs. Automático.
- **A3 (Grama e vento):** `GrassTuftMesh` penteava 80% das lâminas em `+X` e `GrassField` agrupava rotações próximas de `comb_angle`, deixando a inclinação visualmente uniforme; `WorldWind` era estático em direção/intensidade e o shader `grass_tuft.gdshader` assumia rotação apenas em Y na matriz inversa.
- **B1–B3 (NPCs / Maids):** apenas `Clara [Simulação]` (`AmbientSimNPC`) caminhava entre 5 pontos fixos; `AIAgentNPC` (Hermes) e `SessionBotNPC` permaneciam estáticos em suas posições ou dormindo quando ociosos, sem máquina de vida autônoma com reserva de assentos nem prioridade formal.
- **C1 (Escada da adega):** `MansionArchitecture._build_storey` criava o acabamento `Floor_reading_room` cobrindo `MansionPlan.CELLAR_OPENING`, selando visualmente a descida da Sala de Leitura para a Adega Subterrânea, e o início da escada (`z = -5.7`) ficava rente à parede norte (`z = -5.87`).
- **C2 (Cadeiras e poltronas):** diversos assentos (biblioteca, sala de leitura, sala de jantar, copa, adega, estufa, suítes) foram posicionados assumindo orientação inconsistente de `.glb`, ficando de costas ou de lado para mesas e pontos focais.
- **C3 (Expansão dos lotes):** `EstateLotMap` verificava apenas vizinhos desbloqueados, sem registro estruturado por lado cardeal (N/S/L/O) e sem avaliação individual de obstáculos do `BuilderWorld`; o portão sul (`z = 29.2`) bloqueava fisicamente a passagem ao desbloquear o lote sul (`lot_1_4`).
- **D1 (Horário):** `WorldClock` já possuía modos `"game"` e `"realtime"`, mas a alternância estava isolada em `GraphicsSettingsPanel` (`[G]`), ausente no `PauseMenuPanel` (`ESC`) e ausente nas preferências persistidas do Electron (`AppPreferences` / `SystemPage.tsx`).
- **D2 (Passos):** `MasterPlayer` disparava `res://assets/audio/sfx/step.wav` num `AudioStreamPlayer` 2D fixo a cada `0.34 s`, sem diferenciação de piso nem atenuação 3D.
- **D3 (Localizar/Teletransporte no chat):** não havia comando para focar a câmera ou teletransportar o Master com segurança até o personagem vinculado a uma conversa ativa.

---

## 2. O que foi implementado

### Frente A — Câmera, Andares e Vegetação (Agente A)
- **A1:** `IsometricCameraRig` ganhou `yaw_step` (`0..3`), `rotate_cw()` / `rotate_ccw()` / `set_yaw_step()`, atalhos `Q`/`,`/`[` (-90°) e `.`/`]` (+90°), interpolação angular suave (`lerp_angle`) preservando pivô e `FOLLOW` tracking, e `get_target_cam_back()`. `SmartWallSystem` passou a consultar `get_target_cam_back()` para cortar paredes frontais imediatamente em todas as 4 orientações. `ChibiModelVisual` ganhou `face_world_direction()` e `face_screen_direction()` sensível ao yaw ativo da câmera.
- **A2:** `SmartWallSystem` ganhou `floor_auto_mode`, `manual_storey`, `set_floor_auto_mode()`, `set_manual_storey()` e `step_manual_storey()`, sem destruir ou descarregar nós de andares ocultos. Criado `FloorSelectorHUD` em dock lateral direita discreto (`▲`, indicador do andar, `▼`, `Auto` em destaque champagne `#C5AA72`, mais botões `⟲`/`⟳`), sincronizado com `cam_rig.focus_y_override`.
- **A3:** `GrassTuftMesh` passou a distribuir lâminas em 360°; `GrassField` passou a aplicar rotação Y aleatória completa, inclinação individual em X/Z e escala não-uniforme puramente em espaço de mundo; `WorldWind.tick(delta)` varia direção (±28° orgânico) e rajadas continuamente; `grass_tuft.gdshader` usa `inverse(mat3(MODEL_MATRIX)) * offset_world`, fase por tufo e balanço transversal secundário.

### Frente B — Vida Autônoma das Maids (Agente B)
- **B1/B2/B3:** criado `MaidAutonomousLife` (`YIELDED`, `IDLE`, `WALKING`, `SITTING`, `INTERACTING`) com tabela compartilhada de reserva de assentos (`_reserved_spots`) + checagem de proximidade física (`<= 0.75 m`) para evitar colisões entre Master, Maids e Clara.
- Navegação multi-andar via `NavigationServer3D.map_get_path` + waypoints automáticos pelas escadas (`GrandStair_W/E`, `CellarStair`) e entradas da mansão, usando `ChibiModelVisual.face_world_vector` e detecção de travamento (`2.2 s`).
- Prioridade estrita (`can_run_autonomous_life()`): cede instantaneamente (`YIELDED`, saindo da cadeira e liberando reserva) diante de: (1) tarefa explícita / `_is_navigating`, (2) interação com usuário (`ConversationPanel`), (3) execução operacional (`thinking`, `working`, `researching`, `waiting_approval`, `error`, `paused`, `disconnected`/`offline`). Nunca inventa estados operacionais falsos (usa apenas `idle`, `walk`, `sitting`, `reading`, `drinking`).
- Integrado em `AIAgentNPC`, `SessionBotNPC`, `BotNPCManager` e `AmbientSimNPC`.

### Frente C — Construção, Móveis e Lotes (Agente C)
- **C1:** `_build_storey` para o térreo agora subtrai `MansionPlan.CELLAR_OPENING` antes de gerar as lajes de piso; patamar inferior de `CellarStair` ajustado para `z = -5.0` (`run = 4.7`, mantendo entrada no topo em `z = -0.3` e patamar livre de `0.87 m` na adega) com guias arquitetônicas norte/oeste sem bloquear a entrada sul.
- **C2:** medição real dos vértices de encosto (`y > 0.55`) de todos os `.glb` de assento em Godot headless confirmou `local_front = Vector3(0, 0, 1)` (`+Z`) para todos os 6 modelos (`furniture_dining_chair.glb`, `furniture_armchair_velvet.glb`, `chair.glb`, `furniture_sofa_emerald.glb`, `sofa.glb`, `bench_garden.glb`). Criado `_spawn_seat()` em `MansionRooms` com `yaw_to_face()`/`yaw_for_world_dir()` e grupo `"mansion_seats"` (`"seat_info"`), corrigindo todas as 35 cadeiras, poltronas, sofás e bancos e alinhando suas âncoras `WorldInteractable`.
- **C3:** `EstateLotMap` ganhou avaliação individual nos 4 lados cardeais (`north`, `south`, `east`, `west`), registro de obstáculos (`register_obstacle`) e verificação de bordas compartilhadas; `EstateLotWorld` ganhou `set_obstacle_source(builder_world)` para impedir expansão onde paredes/objetos do Builder bloqueiam lote/borda mantendo livres os outros lados, posicionou `LotSign_lot_1_4` livre das barras do portão sul e remove `GateBar_*`/`GateRail_*` ao desbloquear `lot_1_4` (preservando os pilares). Adicionado `await get_tree().physics_frame` em `EstateLotWorld._do_bake()` para sincronizar remoção de colisores antes do rebake da malha de navegação. `TerrainProperty` também recebeu suporte completo aos 4 lados e obstáculos individuais.

### Frente D — Horário, Passos e Teletransporte (Agente D)
- **D1:** `WorldClock.set_mode()` preserva `_saved_game_hours` na troca ao vivo entre `"game"` e `"realtime"`. Controles expostos no `PauseMenuPanel` (`ESC`), `GraphicsSettingsPanel` (`G`) e `SystemPage.tsx` (Electron), persistidos via `GraphicsSettings` (`user://graphics_settings.json`) e `PreferencesService` (`worldTime`) com atualização instantânea nos dois sentidos.
- **D2:** criado `FootstepController` com detecção automática de superfície (`"wood"`, `"stone"`, `"grass"` via acabamento dos cômodos de `MansionPlan` + caminhos externos e `GroundCoverMask`), pool de 4 `AudioStreamPlayer3D` com atenuação inversa por distância, cooldown de `180 ms`, alternância de pitch esquerdo/direito (`±0.025`), variação entre variantes sem repetição imediata e sincronização na fase real da animação (`0.22` e `0.72` do ciclo `walk`/`run`) em `MasterPlayer`.
- **D3:** botões `Localizar` (foco de câmera + troca automática para o andar do alvo) e `Ir até` (teletransporte seguro via `NavigationServer3D` + verificação de colisão em cápsula + raio livre de atores) implementados no `ConversationPanel` (Godot) e `AgentChatPage.tsx` (Electron), conectados pelo evento `world.locate_agent` (WebSocket/HTTP no `LocalBridgeServer` e `MansionBackendClient`), resolvendo sempre por `sessionId` → `agentId` → `characterId` fixo (nunca por nome visual).

---

## 3. Como os sistemas foram integrados

- **`godot/scripts/main.gd`** atua como orquestrador central:
  - Conecta `FloorSelectorHUD` ↔ `SmartWallSystem` ↔ `IsometricCameraRig` (`focus_y_override` + persistência de `cam_yaw_step` em `user://godot_state.json`).
  - Pausa/retoma `MaidAutonomousLife` durante `PauseMenuPanel`/`Builder` e marca `is_user_interacting` enquanto o `ConversationPanel` conversa com o agente/sessão correspondente.
  - Passa `builder_world` como fonte de obstáculos para `EstateLotWorld`.
  - Conecta `master.footstep_triggered` → `footstep_controller.play_step(...)` usando o `GroundCoverMask` vivo do `GrassField`.
  - Sincroniza `worldTime` entre `PreferencesService` (Electron) e `WorldClock` (Godot) em tempo real e unifica `conversation_panel.locate_agent_requested` + `backend_client.agent_locate_requested` em `locate_agent_in_world()`.
- **`src/main/index.ts`** registra o canal IPC `IPC_CHANNELS.AGENT_CHAT_LOCATE` (`agentChat:locateInWorld`) ligado a `mansionRuntime.requestWorldLocateAgent(...)`.

---

## 4. Arquivos relevantes

- **Criados:** `godot/scripts/world/floor_selector_hud.gd`, `godot/scripts/bots/maid_autonomous_life.gd`, `godot/scripts/audio/footstep_controller.gd`, `godot/tests/test_camera_floors_grass.gd`, `godot/tests/test_maid_autonomous_life.gd`, `godot/tests/test_cellar_furniture_lots.gd`, `godot/tests/test_audio_clock_teleport.gd`, `godot/tests/test_mansion_refinement_e2e.gd`, `docs/Reports/mansion-experience-refinement-report.md`.
- **Modificados (Godot):** `isometric_camera.gd`, `smart_wall_system.gd`, `chibi_model_visual.gd`, `grass_field.gd`, `grass_tuft_mesh.gd`, `world_wind.gd`, `shaders/grass_tuft.gdshader`, `ai_agent_npc.gd`, `bots/session_bot_npc.gd`, `bots/bot_npc_manager.gd`, `ambient_npc.gd`, `mansion/mansion_plan.gd`, `mansion/mansion_architecture.gd`, `mansion/mansion_rooms.gd`, `estate/estate_lot_map.gd`, `estate/estate_lot_world.gd`, `terrain/terrain_property.gd`, `master_player.gd`, `world/world_clock.gd`, `settings/pause_menu_panel.gd`, `settings/graphics_settings_panel.gd`, `conversation_panel.gd`, `backend_client.gd`, `main.gd`.
- **Modificados (Electron/React):** `src/shared/constants/index.ts`, `src/shared/types/bridge.ts`, `src/shared/types/central.ts`, `src/shared/schemas/central.ts`, `src/main/config/preferences-service.ts`, `src/main/runtime/mansion-runtime.ts`, `src/main/bridge/local-bridge-server.ts`, `src/main/ipc/handlers.ts`, `src/main/preload.ts`, `src/main/index.ts`, `src/renderer/vite-env.d.ts`, `src/renderer/components/central/AgentChatPage.tsx`, `src/renderer/components/central/SystemPage.tsx`.

---

## 5. Testes e evidências

Executados **após a última edição** (Godot 4.7.2 headless e Node/Vitest):
- `test_camera_floors_grass.gd`: **PASS** (rotação 4×90°, corte de paredes por quadrante, orientação mundial vs. tela, seletor Auto/Manual sem mover Master, grama 360° + shader + deriva de vento).
- `test_maid_autonomous_life.gd`: **PASS (51/51)** (reserva compartilhada de assentos, navegação multi-andar por escadas, sentar/levantar, interrupção por tarefa/usuário, honestidade operacional).
- `test_cellar_furniture_lots.gd`: **PASS** (abertura da adega sem piso bloqueando + cápsula subindo e descendo `CellarStair` + caminho `NavigationServer3D`, dot-product > 0.85 em cadeiras/poltronas, expansão N/S/L/O e bloqueio individual por obstáculo + abertura do portão sul).
- `test_audio_clock_teleport.gd`: **PASS (43/43)** (`WorldClock` ao vivo, detecção madeira/pedra/grama, cooldown e variação de pitch, sinais de localização por `sessionId`/`agentId`).
- `test_mansion_refinement_e2e.gd` (em `scenes/main.tscn`): **PASS** (integração real de `FloorSelectorHUD`, `FootstepController`, `worldTime` live sync, desambiguação de 2 bots com o mesmo modelo 3D, foco multi-andar e teletransporte seguro sem colisão).
- Regressões Godot: `test_estate_lots.gd` (**PASS em 3/3 execuções consecutivas**), `test_world_levels.gd` (**PASS**), `test_vegetation.gd` (**PASS**), `test_ambient_life.gd` (**PASS**), `test_session_bots.gd` (**PASS 52/52**), `test_mansion_plan.gd` (**PASS**), `test_grand_stair_access.gd` (**PASS**), `test_terrain_mvp.gd` (**PASS**), `test_chibi_characters.gd` (**PASS 163/163**), `test_godot_mvp.gd` (**PASS**), `test_world_time.gd` (**PASS**).
- Electron / React / TS: `npm.cmd run typecheck` (exit 0), `npm.cmd run lint` (0 erros/warnings), `npm.cmd run build` (exit 0), `npm.cmd test` (**47 arquivos passaram, 372 testes passaram**, 7 arquivos/14 testes live pulados sob variável de ambiente).

---

## 6. Funcionalidades concluídas

1. **A1** — Rotação da câmera em 90° preservando foco, acompanhamento e recorte de paredes.
2. **A2** — Seletor discreto de andares com modos Automático e Manual sem mover o personagem principal.
3. **A3** — Orientação física 360° da grama independente da câmera + vento com variação contínua de direção e intensidade.
4. **B1–B3** — Vida autônoma das Maids com reserva de assentos, navegação entre cômodos/andares, prioridade estrita e estados operacionais honestos.
5. **C1** — Abertura corrigida do piso e transição livre da escada da Sala de Leitura para a Adega Subterrânea.
6. **C2** — Orientação real de todas as 35 cadeiras, poltronas, sofás e bancos medida a partir dos `.glb`.
7. **C3** — Expansão dos lotes nos 4 lados com cálculo individual de disponibilidade e bloqueio por obstáculos reais.
8. **D1** — Opção de sincronização do horário (Ciclo do Jogo vs. Horário Real) persistente e aplicável sem reiniciar.
9. **D3** — Ações `Localizar` e `Ir até` no chat (Godot e React) ligadas à identidade real do agente/sessão.

---

## 7. Funcionalidades parciais

- **D2 (Áudio dos passos):** toda a arquitetura de detecção de superfície (`wood`/`stone`/`grass`), pool 3D atenuado por distância, anti-sobreposição, variação de pitch/volume e sincronização pela animação está completa e funcional; porém, como o repositório possui apenas `godot/assets/audio/sfx/step.wav` no disco, o `FootstepController` utiliza 3 variantes PCM 16-bit sintetizadas em memória por superfície até que arquivos WAV gravados específicos sejam adicionados opcionalmente em `godot/assets/audio/sfx/step_{wood,stone,grass}[_1.._3].wav` (suportados automaticamente sem alterar código).

---

## 8. Bloqueios reais

- Nenhum bloqueio técnico impeditivo nas 9 melhorias. Nota operacional: validações gráficas desta entrega foram executadas via suítes headless do Godot 4.7.2 + renderização/typecheck/testes completos do Electron; inspeção interativa humana em janela desktop permanece recomendada antes de empacotar próxima release (`1.5.2`).

---

## 9. Próximos passos

1. Revisão visual em janela desktop (opcionalmente gerando novas capturas com `--screenshot-levels=` e `--screenshot-lots=`) e avaliação do áudio de passos sintetizado vs. gravações dedicadas `step_wood/stone/grass.wav`.
2. Quando aprovado pelo Master, rodar `npm.cmd run build:godot` e empacotar nova versão distribuível (sem sobrescrever a release `1.5.1` já publicada).
