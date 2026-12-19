# AI MANSION — Especificação Técnica de Assets (Godot 4.7)

**Versão:** 1.1  
**Referência:** `docs/arte/GODOT-ART-PIPELINE.md`  
**Escala validada no Godot 4.7:** cena `ground_floor` (`22 m × 16 m`, 5 cômodos conectados) + `garden_courtyard` (`16 m × 12 m`).

---

## 1. Renderização Pixel Art e Resolução

| Parâmetro | Valor Validado | Observação |
|---|---|---|
| Janela de apresentação | `1280 × 720 px` (`canvas_items`, `expand`) | Escala limpa em 16:9 |
| `SubViewportContainer.stretch_shrink` | `3` | Ampliação nearest-neighbor inteira (`3×`) |
| Resolução interna 3D (`SubViewport`) | `426 × 240 px` (em `1280×720`) / `640 × 360 px` (em `1920×1080`) | Mantém estética pixel art sem distorção |
| `msaa_3d` / `screen_space_aa` | `0` (desligados) | Preserva bordas pixeladas rígidas |
| Filtro de textura | `TEXTURE_FILTER_NEAREST` | Sem interpolação bilinear |
| Câmera isométrica | `PROJECTION_ORTHOGONAL`, `size = 7.5`, pitch `-35.264°`, yaw `-45°` | Isometria verdadeira travada |

**Limitação documentada:** em resoluções internas muito baixas (`426×240`), textos `Label3D` muito pequenos ou detalhes sub-pixel (< 3 cm) podem cintilar levemente ao mover a câmera; por isso, móveis usam volumes sólidos bem definidos e o HUD `CanvasLayer` é renderizado fora do `SubViewport` em resolução nativa.

---

## 2. Personagens 2D no Espaço 3D (Padrão Definitivo v1.0)

Especificação completa em `docs/arte/AI-MANSION-DEFINITIVE-SPRITE-SPECIFICATION.md`:

| Propriedade | Padrão Oficial |
|---|---|
| Dimensão do frame | **80 × 96 px** (fixo para todos os personagens) |
| Colunas × Linhas | **12 colunas × 41 linhas** (`960 × 3.936 px`, PNG RGBA transparente, sem margens/espaçamento) |
| Direções | **8 direções** (`south`, `north`, `northeast`, `east`, `southeast`, `southwest`, `west`, `northwest`) com quadros próprios |
| `pixel_size` no Godot | `0.016 m/px` → personagem com **1,536 m** de altura no mundo 3D |
| Ponto de apoio (âncora) | `{ "x": 40, "y": 88 }` nos metadados JSON (`offset = Vector2(0, 40)` → base dos pés em `Y = 0.0`) |
| Billboard e oclusão | `BILLBOARD_ENABLED`, `ALPHA_CUT_DISCARD` (`threshold = 0.5`), `shaded = true` |
| Colisor físico (`CapsuleShape3D`) | `radius = 0.26 m`, `height = 1.15 m`, centro `Y = 0.58 m` |
| Sombra no chão | Disco dinâmico no Godot (`radius = 0.28 m`, `Y = 0.012 m`) — nunca desenhada na sprite |
| Metadados obrigatórios | `<id>.json` ao lado de `<id>.png` definindo todas as 41 linhas, `frame_count`, `fps`, `type` (`loop`/`one_shot`/`transition`) e perfis de âncora (`bed`, `chair`, `desk`) |

---

## 3. Cenários, Objetos 3D e Iluminação

| Categoria | Unidade / Dimensão | Modelos Atuais (`godot/assets/models/`) |
|---|---|---|
| Unidade de mundo | `1.0 = 1 metro` | — |
| Pé-direito das paredes | `2.80 m` (espessura `0.25 m`) | Paredes norte/oeste fechadas; borda sul/leste e divisórias internas rebaixadas (`0.90 m` / `0.25 m`) com colisor completo |
| Mesa / Escrivaninha | `1.60 × 0.80 × 0.78 m` | `desk.glb` |
| Cadeira / Mesa redonda | `0.52 × 0.50 × 0.99 m` / `1.00 × 1.00 × 0.76 m` | `chair.glb`, `table_round.glb` |
| Computador | `0.64 × 0.40 × 0.54 m` | `computer.glb` (tela emissiva) |
| Estante / Piano / Pedestal | `1.60 × 0.42 × 2.10 m` / `1.50 × 0.65 × 1.10 m` | `bookshelf.glb`, `piano.glb`, `emblem_pedestal.glb` |
| Sofá / Cama / Cafeteira | `2.10 × 0.90 × 0.86 m` / `1.40 × 2.10 × 0.72 m` | `sofa.glb`, `bed.glb`, `coffee_machine.glb` |
| Luminária / Lustre / Quadro | `0.44 × 0.44 × 1.80 m` / `1.20 × 1.20 × 0.70 m` | `lamp_floor.glb`, `chandelier.glb`, `painting.glb` |
| Vaso com planta | `0.46 × 0.46 × 0.72 m` | `plant_pot.glb` |
| Porta / Janela | `1.40 × 2.28 m` / `1.36 × 1.36 m` | `door_frame.glb`, `window_frame.glb` |
| Jardim e pátio externo | `1.50–2.60 m` | `tree_garden.glb`, `tree_blossom.glb`, `bench_garden.glb`, `fountain_garden.glb`, `streetlamp.glb`, `flowerbed.glb` |

**Texturas (`godot/assets/textures/`):** `wood_floor.png`, `parquet_floor.png`, `marble_checker.png`, `terracotta_tile.png`, `carpet_sage.png`, `wall_interior.png`, `stone_exterior.png`, `rug_crimson.png`, `grass.png`, `cobble.png` (aplicadas com `TEXTURE_FILTER_NEAREST`).

**Iluminação e Ciclo Dia/Noite:** `DirectionalLight3D` com `shadow_enabled = true` + `OmniLight3D` em luminárias/lustres/postes/fonte + `WorldEnvironment` com variação dinâmica entre Dia (`14h`, sol quente) e Noite (`21h`, luar azulado e pontos de luz quentes), alternável pelo HUD (`Dia (14h)` / `Noite (21h)`).

---

## 4. Visual Novel (Integração Futura no Godot)

| Propriedade | Padrão (Compatível com Camada B) |
|---|---|
| Resolução dos retratos | `1024 × 1536 px` (proporção 2:3, PNG RGBA transparente) |
| Expressões | `idle`, `happiness`, `sadness`, `surprise`, `confusion`, `irritation`, `embarrassment`, `thinking`, `concentration`, `celebration`, `concern`, `sleep` |
| Poses | `neutral`, `thinking`, `working`, `celebrating`, `greeting`, `resting` |
| Camada de apresentação | `CanvasLayer` fora do `SubViewport` 3D (para manter traço anime 6–7 cabeças nítido) |

---

## 5. Mapas e Navegação

- **Estrutura modular:** cada ambiente é construído em um `Node3D` raiz (`MansionGroundFloor` com Salão Principal, Escritório das Maids, Biblioteca, Cafeteria & Cozinha e Sala de Descanso & Quarto; `GardenCourtyard` no exterior) por `MansionEnvironmentBuilder`, mantendo `MasterPlayer`, `IsometricCameraRig`, `WorldLabels` e `HUD` persistentes na cena `main.tscn`.
- **Portais e Âncoras de Móveis:** `WorldInteractable` suporta `interact_kind = "portal"` (`target_environment`, `target_spawn`) e `interact_kind = "anchor"` (`anchor_local_offset`, `anchor_facing`, `anchor_animation` para `chair`, `sofa`, `bed` e `coffee_machine`).
- **Navegação de NPCs:** `MansionGroundFloor` inclui `NavigationRegion3D` (`cell_size = 0.25`, `agent_radius = 0.50`), utilizado por `AmbientSimNPC` (`Clara [Simulação]`) via `NavigationAgent3D` em rotina cíclica entre cômodos; `AIAgentNPC` (`Hermes`) mantém sondagem passiva `/health` sem simular atividade falsa.
- **Áudio:** `godot/assets/audio/ambient/` (`garden.wav`, `interior_quiet.wav`) e `godot/assets/audio/sfx/` (`step.wav`, `click.wav`, `door.wav`, `chime.wav`) reproduzidos em `main.gd` com toggle `Som: ON/OFF` no HUD.
