# AI MANSION — Sistema de Pisos e Superfícies Modulares (Builder Fase 1)

**Versão:** 1.0  
**Engine:** Godot `4.7.stable.official` (Forward+ Vulkan)

---

## 1. Arquitetura Implementada

O sistema de pisos modulares opera como uma camada visual dedicada (`SurfaceLayer`) sobre o terreno/base estrutural contínua do `MansionEstate`, garantindo que a remoção de acabamentos nunca crie buracos de colisão ou navegação.

### Arquivos Criados e Modificados

- **Novos módulos (`godot/scripts/builder/surfaces/`):**
  - `surface_family_config.gd` (`SurfaceFamilyConfig extends Resource`) — configuração nativa da família de piso, completamente desacoplada dos scripts.
  - `surface_catalog.gd` (`SurfaceCatalog`) — varredura automática de `*.tres` em `res://assets/environment/surfaces/`.
  - `surface_autotiler.gd` (`SurfaceAutotiler`) — grade lógica `0,50×0,50 m`, controle de ocupação multi-célula, máscara de vizinhança em 8 direções e atualização localizada apenas nos vizinhos afetados.
  - `surface_layer.gd` (`SurfaceLayer`) — camada visual (`Y = floor_elevation + 0,015 m`), prevenção de Z-fighting, API semântica `get_surface_at()` e serialização lógica.
- **Famílias iniciais (`godot/assets/environment/surfaces/`):**
  - `grass/` (`grass_surface.tres`, `grass_material.tres`) — `1×1 m`
  - `stone/` (`stone_surface.tres`, `stone_material.tres`) — `1×1 m`
  - `wood/` (`wood_surface.tres`, `wood_material.tres`) — `1×1 m`
  - `marble/` (`marble_surface.tres`, `marble_material.tres`) — `2×2 m`
  - `dirt/` (`dirt_surface.tres`, `dirt_material.tres`) — `1×1 m`
- **Integração ao Builder:** `builder_constants.gd` (`ToolMode.SURFACE`), `builder_commands.gd` (`PlaceSurfaceTileCommand`, `RemoveSurfaceTileCommand`), `builder_world.gd`, `builder_ui.gd`, `builder_controller.gd` (colocação contínua por clique e arraste sem lacunas), `main.gd` (`--screenshot-surface=`).
- **Testes:** `godot/tests/test_surface_system.gd`.

---

## 2. Funcionamento da Grade e Ocupação

- **Grade lógica base:** `0,50 × 0,50 m` (`SurfaceAutotiler.GRID_STEP`).
- **Peças de tamanhos independentes:** `1 × 1 m` ocupa `2 × 2` células lógicas; `2 × 2 m` (`marble`) ocupa `4 × 4` células lógicas.
- **Prevenção de sobreposição:** `_occupancy` mapeia `"floor:gx,gz" -> tile_id`, impedindo sobreposição parcial ou total antes de confirmar qualquer colocação.

---

## 3. Funcionamento das Conexões e Autotiling

`SurfaceAutotiler.resolve_tile_variant()` avalia uma máscara de 8 bits (`N, E, S, W, NE, SE, SW, NW`) verificando vizinhos da mesma família e de `compatible_families`:

1. `center` — cercado nos 4 cardeais e 4 diagonais.
2. `edge_straight` — borda reta (2 ou 3 cardeais conectados).
3. `corner_outer` — canto externo (2 cardeais adjacentes).
4. `corner_inner` — canto interno (4 cardeais conectados com 1 diagonal ausente).
5. `edge_diagonal` — reservado para variante diagonal customizada no catálogo.
6. `end_cap` — peça isolada (`0` vizinhos) ou extremidade (`1` vizinho).
7. `transition` — transição quando há vizinho cardinal de família compatível diferente.

Ao adicionar ou remover uma peça, apenas a própria peça e seus vizinhos imediatos (`collect_affected_tile_ids()`) são recalculados.

---

## 4. Formato dos Assets, Adição de Famílias e Edição no Blender

### Como adicionar uma nova família (sem editar scripts)

1. Crie `godot/assets/environment/surfaces/<nova_familia>/`.
2. Crie `<nova_familia>_material.tres` (`StandardMaterial3D`) apontando para sua textura.
3. Crie `<nova_familia>_surface.tres` (`SurfaceFamilyConfig`) definindo `id`, `display_name`, `category`, `tile_size_meters`, `compatible_families`, `material_resource` e `variant_scenes`.
4. O `SurfaceCatalog` detecta automaticamente a nova família na próxima inicialização.

### Como substituir texturas e modelos no Blender

- Nenhum caminho de textura é codificado nos scripts GDScript.
- Para trocar texturas, edite o arquivo `*_material.tres` da família (ou o material dentro do `.glb`) no Godot/Blender preservando o mapeamento UV `[0..1]`.
- Para fornecer geometrias customizadas para cada variante (`center`, `edge_straight`, `corner_outer`, `corner_inner`, `edge_diagonal`, `end_cap`, `transition`), exporte os `.glb` do Blender e associe-os em `variant_scenes` no `.tres` da família.

---

## 5. Testes, Validação Visual e Limitações Conhecidas

- **Testes automatizados (`test_surface_system.gd`):** **30/30 asserções aprovadas** (`ALL SURFACE SYSTEM TESTS PASSED!`), cobrindo grade `0,50 m`, peças `1×1 m` e `2×2 m`, rotação `90°`, prevenção de sobreposição, todos os estados de autotiling (`end_cap`, `edge_straight`, `corner_outer`, `corner_inner`, `center`, `transition`), remoção com atualização de vizinhos, caminhabilidade contínua após remoção, colocação por arraste, Undo/Redo e persistência JSON.
- **Regressão Builder (`test_builder_system.gd`):** **38/38 asserções aprovadas**.
- **Validação visual Vulkan:** `surface-01-autotile-plaza.png` (catálogo com 5 famílias, praça em pedra com bordas automáticas, grama, mármore `2×2 m` e prévia válida verde) e `surface-02-occupied-preview.png` (prévia vermelha de célula ocupada).
- **Limitações conhecidas:** as 5 famílias iniciais ainda não possuem arquivos `.glb` específicos por variante exportados do Blender (`get_missing_variants()` reporta explicitamente as 7 variantes pendentes), utilizando malha plana UV-mapeada com `material_resource` externo + friso de borda temporário até a substituição pelos modelos definitivos do artista.
- **Próximas etapas recomendadas:** exportar as 7 variantes `.glb` no Blender e associá-las em `variant_scenes` dos `.tres`; expandir camadas sobrepostas (`layer_index` para tapetes/bordas decorativas).
