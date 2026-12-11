# AI MANSION — Sistema de Terreno Expansível e Áreas Preparáveis (MVP 01)

**Versão:** 1.0  
**Engine:** Godot `4.7.stable.official` (Forward+ Vulkan)  
**Cena Executável:** `res://scenes/terrain_mvp_demo.tscn`

---

## 1. Arquitetura Implementada

O sistema separa completamente o **modelo lógico da propriedade** da **malha visual e física**, garantindo que regiões de progressão, chunks de renderização, nivelamento e estruturas experimentais operem de forma independente e determinística.

### Módulos (`godot/scripts/terrain/`)

| Módulo | Responsabilidade |
|---|---|
| `terrain_constants.gd` | Constantes métricas (`1 unit = 1 m`), grid estrutural `0,50 m`, chunk `8×8 m` (`16×16` células), região `16×16 m`, margem de suavização `1,50 m` |
| `buildable_area.gd` | `BuildableArea`: limites espaciais `Rect2`, `is_prepared`, `reference_height`, `original_max_delta`, compatibilidade e serialização |
| `terrain_chunk.gd` | `TerrainChunk`: subdivisão técnica `8×8 m` (`17×17` vértices a `0,50 m`), mantendo `base_heights` imutáveis separadas de `current_heights` e `surface_weights` |
| `terrain_region.gd` | `TerrainRegion`: região retangular lógica (`id`, `grid_coords`, `world_bounds`, `unlocked`, `environment_type`, `connections`, `chunk_ids`, `buildable_areas`, `occupied_structure_ids`) |
| `terrain_property.gd` | `TerrainProperty`: orquestrador lógico completo (regiões, adjacência, desbloqueio, nivelamento automático, validação/posicionamento `0,50 m` e serialização) |
| `terrain_mesh_builder.gd` | Geração de `ArrayMesh` com normais contínuas globais entre bordas de chunks/regiões e `ConcavePolygonShape3D` para colisão |
| `terrain_stylized.gdshader` | Shader estilizado pictórico (grama, terra, pedra + ruído FBM em espaço de mundo + variação por inclinação, sem linhas de grade visíveis) |
| `terrain_world_renderer.gd` | Renderização de chunks desbloqueados, mansão inicial, props `.glb` (`assets/models/nature/`), prévia de região bloqueada, estruturas (solo/fundação) e `NavigationRegion3D` |
| `terrain_persistence.gd` | Persistência JSON (`user://terrain_property_state.json`) seguindo o padrão `FileAccess` + validação de esquema do `BuilderPersistence` |
| `terrain_mvp_demo.gd` | Controlador da cena executável `terrain_mvp_demo.tscn` com HUD interativo e modo `--screenshot-terrain=` |

---

## 2. Organização de Regiões vs. Chunks

- **Região (`TerrainRegion` — `16 × 16 m`):** unidade de progressão lógica da propriedade. Cada região contém `2 × 2 = 4` chunks (`8 × 8 m` cada).
  - `region_center` `(0, 0)` — *Propriedade Inicial (Solar)* (`unlocked = true`), com mansão inicial e `area_center_lot` (`5 × 5 m`).
  - `region_east` `(1, 0)` — *Bosque da Campina (Leste)* (`unlocked = false`), adjacente a `region_center`, com `area_east_lot` (`6 × 6 m`).
  - `region_south` `(0, 1)` — *Terraço Rochoso (Sul)* (`unlocked = false`), adjacente a `region_center`, com `area_south_lot` (`6 × 5 m`).
- **Chunk (`TerrainChunk` — `8 × 8 m`):** unidade técnica de reconstrução de malha e colisão. Apenas os chunks marcados com `dirty = true` são reconstruídos após nivelamento ou desbloqueio.

---

## 3. Estratégia de Nivelamento Automático

Ao preparar uma `BuildableArea` em região desbloqueada (`TerrainProperty.prepare_buildable_area()`):

1. Valida se a região está desbloqueada e se a área existe.
2. Amostra as alturas naturais dentro de `area.bounds` para calcular `reference_height` (média arredondada a `0,05 m`) e `original_max_delta`.
3. Mantém `chunk.base_heights` intactas (não destrutivo).
4. Aplica `reference_height` em todos os vértices dentro de `area.bounds` e aplica uma **saia de transição por cosseno** (`LEVEL_BLEND_MARGIN = 1,50 m`) ao redor da área, preservando integralmente o terreno exterior além da margem.
5. Marca os chunks afetados como `dirty = true` e o `TerrainWorldRenderer` reconstrói malha visual, colisão trimesh e `NavigationRegion3D`.

---

## 4. Construção Experimental e Persistência

- **Grade estrutural:** `0,50 m` (`TerrainConstants.STRUCTURAL_GRID`).
- **Construção direta no solo (`use_foundation = false`):** exige estar contida em uma `BuildableArea` preparada; posiciona-se exatamente em `reference_height`.
- **Construção com fundação (`use_foundation = true`):** aceita terreno natural inclinado em região desbloqueada (`delta <= 1,6 m`), gerando plinto de pedra e pilares até abaixo de `min_terrain_y` e piso elevado independente do solo.
- **Remoção segura:** `remove_structure()` remove apenas a estrutura sem alterar `current_heights` ou `is_prepared`.
- **Persistência (`TerrainPersistence`):** salva `version`, `regions` (estado de desbloqueio, conexões, `buildable_areas`), `modified_chunks` (apenas deltas modificados em relação a `base_heights`) e `structures`, reconstruindo malhas e colisões ao carregar.

---

## 5. Testes, Validação Visual e Limitações Conhecidas

- **Testes automatizados (`godot/tests/test_terrain_mvp.gd`):** **28/28 asserções aprovadas** (`ALL TERRAIN MVP TESTS PASSED!`), validando criação/identificação de regiões, conexões bidirecionais, prévia visual sem desbloqueio prematuro, continuidade de altura na borda `X = 8,0 m`, auto-nivelamento não destrutivo, atualização real da colisão física (`PhysicsRayQueryParameters3D`), posicionamento em grid `0,50 m` (solo direto vs. fundação), remoção preservando terreno e reconstrução completa via `TerrainPersistence`.
- **Validação visual Vulkan (`--screenshot-terrain=`):** 5 capturas verificadas (`01_initial_property.png` a `05_reloaded_persistence.png`) em câmera isométrica ortográfica com resolução nativa `1:1`.
- **Limitações conhecidas:**
  - A cena `terrain_mvp_demo.tscn` é dedicada ao MVP 01 de terreno e não integra ainda o catálogo completo do `BuilderController` nem `SurfaceLayer` sobre relevo inclinado (a integração com o Builder completo fica para a etapa seguinte após aprovação do Master).
  - Não há economia/custo de desbloqueio nem terraformação livre por pincel (conforme escopo do MVP 01).
