# AI MANSION — Modo Construção & Sistema Modular (Godot 4.7)

**Versão:** 1.0  
**Engine:** Godot `4.7.stable.official` (Forward+ Vulkan)

---

## 1. Arquitetura do Builder (`godot/scripts/builder/`)

| Módulo | Responsabilidade |
|---|---|
| `builder_constants.gd` | Unidades métricas (`1 unit = 1 m`), grade `0,50 m` / subgrade `0,25 m`, cotas fixas e enums |
| `floor_manager.gd` | Transição entre pavimentos (`Térreo`, `2º Andar`, `Visão Geral`) sem recarregar cena |
| `builder_world.gd` | Geometria e colisões editáveis de paredes, aberturas, escadas, vazios 2P e objetos |
| `build_catalog.gd` | Descoberta automática de metadados JSON em `res://assets/build_catalog/` |
| `snap_and_validator.gd` | Raycast matemático no plano do andar, snap modular/superfície e validação OBB multi-box |
| `builder_commands.gd` | Pilha Undo/Redo baseada em comandos reversíveis (`BuilderCommandStack`) |
| `builder_persistence.gd` | Serialização/reconstrução JSON (`user://mansion_build_layout.json`) resiliente a assets ausentes |
| `builder_ui.gd` | Interface compacta do Builder (barra superior + gaveta lateral de catálogo + status) |
| `builder_controller.gd` | Coordenador central de ferramentas, prévia 3D colorida, atalhos (`B`, `R`, `Esc`, `Ctrl+Z/Y`) e navegação |

---

## 2. Sistema de Coordenadas, Grid e Pavimentos Fixos

- **Escala:** `1 Godot Unit = 1 metro`.
- **Grades:** estrutural `0,50 m` (`STRUCTURAL_GRID`) e subgrade de precisão `0,25 m` (`SUB_GRID`), calculadas via interseção matemática de raio da câmera com o plano horizontal do pavimento (`Plane(Vector3.UP, elevation)`).
- **Pavimentos Fixos:**
  - **Térreo (`floor = 0`):** elevação `Y = 0,00 m`, pé-direito `4,20 m`, laje intermediária `0,30 m`.
  - **2º Pavimento (`floor = 1`):** elevação `Y = 4,50 m`, pé-direito `3,60 m`.
- **Vazios de Pé-Direito Duplo:** zonas `Rect2` registradas em `BuilderWorld.set_void_zone()` impedem colocação de objetos ou chegada de escadas no `2º Pavimento` sobre áreas vazias.

---

## 3. Padrão de Assets e Metadados (`assets/build_catalog/`)

Para adicionar um modelo `.glb` criado no Blender sem alterar nenhum script:

1. Exporte o `.glb` para `godot/assets/models/` (escala `1:1` em metros, origem na base `Z = 0` no Blender).
2. Crie um arquivo `<asset_id>.json` dentro da pasta da categoria em `godot/assets/build_catalog/<categoria>/`:
   - Categorias suportadas: `mobiliario`, `assentos`, `mesas`, `camas`, `armarios`, `iluminacao`, `decoracao`, `quadros`, `plantas`, `equipamentos`, `portas`, `janelas`, `escadas`, `arquitetura`.
3. Campos do JSON: `id`, `name`, `category`, `description`, `model_path`, `dimensions`, `origin_offset`, `default_rotation_deg`, `support_type` (`floor`, `wall`, `ceiling`, `surface`, `opening`, `stair`), `footprint_cells`, `snap_points` (`id`, `local_pos`, `normal`, `provides`, `accepts`), `collision_boxes` (array de caixas `{offset, size}`), `allowed_floors`, `thumbnail_path`.

---

## 4. Snap, Conexões, Paredes e Escadas

- **Snap Modular (`SnapAndValidator`):**
  - *Conexão lateral:* ex. armários (`cabinet_side_r` ↔ `cabinet_side_l`).
  - *Superfície:* objetos pequenos (`surface`) encaixam em `table_top` de mesas.
  - *Parede:* quadros (`wall`) encaixam na face vertical mais próxima via `find_nearest_wall_surface()`.
  - *Teto:* luminárias (`ceiling`) encaixam na altura do teto do pavimento ativo (`4,20 m` ou `8,10 m`).
- **Paredes & Aberturas:** `BuilderWorld` divide automaticamente cada parede ao redor de portas (`sill_y = 0.0`) e janelas (`sill_y > 0`), mantendo pilares, peitoris, vergas e colisões individuais para passagem real de personagens.
- **Escadas (`0 → 1`):** validam elevação `0,00 m → 4,50 m`, espaço de chegada livre no 2º pavimento (fora de vazios e sem colisão) e geram rampa caminhável + patamar superior.

---

## 5. Persistência, Undo/Redo e Integração com Personagens

- **Undo/Redo:** comandos reversíveis (`AddWallCommand`, `RemoveWallCommand` preservando aberturas, `AddOpeningCommand`, `AddStairCommand`, `PlaceObjectCommand`, `MoveRotateObjectCommand`, `RemoveObjectCommand`, `ToggleVoidZoneCommand`).
- **Persistência:** `BuilderPersistence.save_layout()` / `load_layout()` reconstroem paredes, aberturas, escadas, vazios, objetos e conexões; assets removidos do catálogo geram aviso e marcador visual sem perder o restante da construção.
- **Personagens e IA:** ao entrar no Builder (`[B]`), `MasterPlayer` e `Clara [Simulação]` são suspensos enquanto `Hermes` / `BackendClient` permanecem ativos; ao sair, `NavigationRegion3D` é rebakeada automaticamente.
