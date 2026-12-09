# AI MANSION — Reconstrução Arquitetônica Contínua (Godot 4.7)

**Versão:** 2.0  
**Engine:** Godot `4.7.stable.official` (Forward+ Vulkan)  
**Referência Visual Principal:** `Referencia/Imagem/Mansão Isométrica à Luz da Lua.png`

---

## 1. Arquitetura Espacial e Mundo Contínuo

A propriedade deixou de usar cenas isoladas entre interior e jardim e passou a operar como um **único mundo contínuo (`MansionEstate`)** montado modularmente por:

- `godot/scripts/mansion_environment_builder.gd` — Orquestrador do mundo contínuo e `NavigationRegion3D`.
- `godot/scripts/mansion/mansion_materials.gd` — Paleta compartilhada e em cache (`StandardMaterial3D` com `TEXTURE_FILTER_NEAREST`).
- `godot/scripts/mansion/mansion_architecture.gd` — Estrutura de 2 pavimentos, paredes registradas no `SmartWallSystem`, janelas arqueadas, galerias superiores, escadaria imperial e terreno contínuo do jardim.
- `godot/scripts/mansion/mansion_rooms.gd` — Instanciação modular de mobiliário, decoração, iluminação e âncoras `WorldInteractable`.

### Coordenadas e Pavimentos

| Pavimento / Área | Cota (`Y`) | Limites (`X × Z`) | Cômodos / Setores |
|---|---|---|---|
| **Térreo** | `Y = 0.0` | `X ∈ [-14, +14]`, `Z ∈ [-14, +4]` | Salão Principal (pé-direito duplo `7,2 m`), Sala de Jantar, Sala de Estar, Cozinha & Copa, Conservatório |
| **2º Pavimento / Mezanino** | `Y = 3.6` | `X ∈ [-14, +14]`, `Z ∈ [-14, +4]` | Galeria Superior (mezanino), Biblioteca Aristocrática, Suíte Master, Escritório Tecnológico Aristocrático |
| **Jardim & Pátio Externo** | `Y = 0.0` | `X ∈ [-16, +16]`, `Z ∈ [+4, +22]` + laterais | Terraço frontal, caminhos em paralelepípedo, Praça da Fonte, Gazebo Floral, canteiros, topiarias, bancos e postes |

---

## 2. Escadaria Imperial Funcional

Implementada em `MansionArchitecture._build_imperial_staircase()`:
- **Lance Central Inferior:** `X ∈ [-1.3, +1.3]`, `Z = -6.4 → -10.8` (`Y = 0.0 → 1.8`, inclinação `~22.2°`).
- **Patamar Intermediário:** `X ∈ [-2.0, +2.0]`, `Z ∈ [-13.6, -10.8]`, `Y = 1.8`.
- **Lances Superiores Simétricos (Oeste e Leste):** `X = ±2.0 → ±5.0`, `Z ∈ [-13.4, -11.2]` (`Y = 1.8 → 3.6`, inclinação `~30.9°`), conectando diretamente à Biblioteca (`-X`) e ao Escritório Tecnológico (`+X`).
- Possui degraus visuais com passadeira bordô, balaustradas com colisão e rampas invisíveis contínuas alinhadas com `look_at_from_position()`, permitindo subida/descida fluida de `MasterPlayer` (`floor_max_angle = 46°`, `floor_snap_length = 0.25`).

---

## 3. Sistema de Câmera (Experiência The Sims)

Implementado em `godot/scripts/isometric_camera.gd` (`IsometricCameraRig`):
- **Projeção:** `PROJECTION_ORTHOGONAL` (`pitch = -35.264°`, `yaw = 45.0°`).
- **Escala de Zoom (`ortho_size ∈ [4.0, 24.0]`):**
  - `estate` (`>= 16.0`): visão completa da propriedade (mansão de 2 pavimentos + jardim integrado).
  - `architectural` (`9.0 .. 15.9`): exploração de alas, galerias e escadaria.
  - `room` (`< 9.0`): inspeção detalhada do cômodo selecionado.
- **Controles:** Scroll do mouse / `+` e `-` (zoom suave), `Y` (alternância Vinculada/Livre), `IJKL` ou botão direito/meio (pan livre), acompanhamento automático de pavimento (`target_node.global_position.y`).

---

## 4. Sistema de Paredes Inteligentes (`SmartWallSystem`)

Implementado em `godot/scripts/smart_wall_system.gd`:
- **Modos (`[V]` ou botão HUD):**
  1. `smart` (*Paredes Inteligentes* — padrão): oculta lajes/tapetes do 2º pavimento quando o foco está no térreo em zoom próximo/intermediário e rebaixa paredes frontais (`south`/`east`/divisórias oclusoras) para rodapé limpo (`scale.y = 0.14`) sem ocultar paredes de fundo (`north`/`west`).
  2. `room` (*Cômodo Focado*): isola o cômodo observado mantendo paredes de fundo visíveis.
  3. `cutaway` (*Corte Interno*): rebaixa todas as paredes frontais e divisórias do pavimento ativo.
  4. `full` (*Visão Completa*): exibe ambos os pavimentos e fachada completa para visão geral arquitetônica.
- **Desempenho:** recomputação orientada a mudança de estado `(mode, focus_room_id, focus_floor, zoom_tier)`, sem reconstrução por frame, usando `Tween` suave e `MansionMaterials` em cache.

---

## 5. Produção Modular de Assets 3D e Texturas

- **Mobiliário de Luxo (`scripts/art/blender_build_luxury_furniture.py`):** 10 modelos `furniture_*.glb` (cama dossel, sofá esmeralda, poltrona veludo, mesa/cadeira de jantar, mesa tecnológica aristocrática, estante alta, escada de biblioteca, ilha de cozinha, penteadeira).
- **Decoração & Jardim (`scripts/art/blender_build_decor_and_garden.py`):** 12 modelos `decor_*.glb` e `garden_*.glb` (lustre de cristal, lareira de mármore, coluna clássica, estátua em pedestal, piano de cauda, quadro barroco, cortinas, globo, fonte monumental, gazebo floral, balaustrada, topiaria).
- **Texturas Pixel Art (`scripts/art/generate_godot_textures.py`):** 17 texturas em `godot/assets/textures/`, incluindo `marble_cream.png`, `marble_medallion.png`, `walnut_parquet.png`, `rug_burgundy.png`, `rug_emerald.png`, `wall_library_wood.png`, `water_glow.png` e `wall_interior.png` (painéis marfim/ouro envelhecido).
