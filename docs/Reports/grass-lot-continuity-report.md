# AI MANSION — Relatório de Continuidade Visual entre Lotes e WorldWind 2.0

**Data:** 2026-12-17  
**Branch:** `claude/project-thread-5sy2sk`  
**Engine:** Godot 4.7.2 (`Vulkan Forward+`, NVIDIA GeForce RTX 4070 SUPER)  
**Organização:** Coordenador Técnico (Antigravity) + 4 Agentes Especializados (1: Superfície/Lotes/Máscara, 2: Campo Mundial/LOD, 3: WorldWind 2.0/Shaders em Espuma, 4: Showcase 4-Lotes/Capturas/Testes)

---

## Resumo de Entrega (Implementado / Testado / Validado Visualmente / Pendente)

| Frente | Implementado | Testado (Automatizado) | Validado Visualmente | Pendente |
| --- | --- | --- | --- | --- |
| **Superfície e Terreno de Lotes (`estate_lot_world.gd`, `lawn_ground.gdshader`)** — cor unificada `Color.WHITE`, altura nivelada sem degrau `-0.08m`, nuvens por pixel em `light()` | Sim | Sim (`test_grass_lot_continuity_and_wind2.gd`, `test_estate_lots.gd`) | Sim (`before/estate-lot-border.png` vs `after/estate-lot-border.png`, `after/estate-outer-wide.png`) | Nenhum |
| **Máscara Suave de Cobertura (`ground_cover_mask.gd`)** — blur separável `O(w*h)` (`~3m`) de `wild_blend_at` e `density_scale_at` + assinatura reativa | Sim | Sim (`test_grass_lot_continuity_and_wind2.gd`, `test_vegetation.gd`) | Sim (`lot-03-different-densities.png`, `lot-04-different-masks.png`, `lot-08-runtime-reconfig.png`) | Nenhum |
| **Distribuição Mundial Contínua (`grass_field.gd`)** — grade global + LCG mundial determinístico sem sobreposição de borda, `INSTANCE_CUSTOM.a` contínuo, LOD estocástico `40–50m` | Sim | Sim (`19.474` tufos, `0` duplicatas, `diff=0.6%`, `352` nós MultiMesh `<400`) | Sim (`lot-01-identical-high.png`, `lot-02-identical-low.png`, `lot-07-lod-near-far.png`) | Nenhum |
| **WorldWind 2.0 & Ruído C² (`world_wind.gd`, `painted_lawn.gdshaderinc`, `grass_tuft`, `meadow_flower`, `foliage_wind`)** — 3 períodos aleatórios, frentes em espuma do mar (domain warp) e ruído gradiente C² | Sim | Sim (seed determinística em `150s`: Período 1, Período 2 `8–25s`, Período 3 `45–120s`, sobreposição, zero bandas `sin`) | Sim (`showcase-wind2/wind2-01..07`, diagnóstico `04`/`05`) | Nenhum |

---

## 1. Diagnóstico Inicial — Todas as Causas das Divisas Poligonais e Vento em Onda

1. **`lawn_ground.gdshader` (`v_cloud` por vértice)**: `pl_cloud(v_world.xz)` era avaliado em `vertex()` sobre caixas `BoxMesh` de apenas 4 vértices superiores (`12×12 m`), criando grandes quadrados de sombra de nuvem interpolados linearmente por lote.
2. **`estate_lot_world.gd` (Tints e degrau vertical por lote)**: `_surface_tint()` + tint de disponibilidade (`(0.90, 0.88, 0.62)` e `(0.46, 0.52, 0.46)`) pintavam retângulos de `12×12 m` diretamente no chão, e `_build_wild_lot` rebaixava a malha em `-0.08 m`, projetando uma linha de degrau retangular na borda.
3. **`grass_field.gd` (Sementes por bloco, grade local e corte reto de LOD)**:
   - `rng.seed = hash(key)` reiniciava padrões a cada bloco `12×12 m`, e a grade local começava em `rect.position` (onde `12.0 / spacing = 49.477` não era inteiro), fazendo a última coluna transbordar sobre o bloco vizinho e dobrar a densidade nas emendas.
   - `block_center.distance_to(FAR_LOD_ORIGIN) > 26.0` trocava blocos inteiros para LOD em uma linha reta visível nos lotes externos.
   - `_grass_mat` (`wildness=0.0`) vs `_wild_mat` (`wildness=1.0`) e `WILD_DENSITY_FACTOR = 0.55` trocavam bruscamente na borda exata do lote.
4. **Diagnóstico Visual Adicional (`05_pl_fbm_only.png`) — Vincos de Rede do `pl_noise` Cúbico e Singularidade `(0,0)`**:
   Ao inspecionar o solo isolado sem tufos e o canal `pl_fbm` em escala de cinza, confirmou-se que o antigo `pl_noise` (value noise com interpolação cúbica `3f² - 2f³`) produzia bandas Mach/vincos retos visíveis alinhados a `0°` e `36.87°` (`mat2(1.6, 1.2, -1.2, 1.6)`), além de um ponto escuro em `(0,0)` onde `pl_hash21(0,0) = 0.0`. Quando amplificados por `smoothstep` em `pl_lawn_color`, esses vincos formavam facetas poligonais visíveis mesmo sobre lotes idênticos.
5. **Vento em Onda (`world_wind.gd` e `painted_lawn.gdshaderinc`)**:
   `pl_gust_wave()` calculava `sin((along + warp) * 0.50 - wind_phase * 2.4)` e `WorldWind.tick()` usava senos fixos, fazendo ondas paralelas periódicas atravessarem o gramado.

---

## 2. Solução Implementada

### 2.1 Continuidade Entre Lotes e Terreno Unificado
- **`godot/shaders/lawn_ground.gdshader`**: removida a avaliação de `pl_cloud` em `vertex()`; agora avaliada por fragmento em `light()` (`LIGHT_IS_DIRECTIONAL ? pl_cloud(v_world.xz) : 0.0`).
- **`godot/scripts/estate/estate_lot_world.gd`**: material do solo unificado em `GrassField.ground_material(Color.WHITE)` para lotes desbloqueados, disponíveis e bloqueados, e removida a diferença vertical `-0.08 m` nos lotes externos (topo nivelado a `lot.ground_height`, mantendo zero colisão em lotes não desbloqueados conforme exige `test_estate_lots.gd`). Marcos visuais de progressão permanecem nas cercas de madeira, sebes de limite, estacas, placas e árvores/arbustos.
- **`godot/scripts/world/ground_cover_mask.gd`**: adicionados campos contínuos `wild_blend` e `density_scale` (via metadado `"grass_density"`), suavizados em 2 passos por filtro caixa separável `O(width * height)` (`SMOOTH_RADIUS_CELLS = 6`, faixa de transição orgânica ~`3 m`) restrito a células com grama, com amostragem bilinear (`wild_blend_at`, `density_scale_at`), invalidando automaticamente blocos afetados via `region_signature()` e oferecendo `include_building_footprints` para cenas de showcase isoladas.
- **`godot/scripts/world/grass_field.gd`**:
  - Grade inteira global `(wx, wz)` com ownership estrito (`[rect.position, rect.end)`) e LCG determinístico derivado exclusivamente das coordenadas mundiais `(wx, wz)` — zero duplicação nas fronteiras, zero reinício de seed por lote.
  - Mistura orgânica contínua de `wild_t` (gravado em `INSTANCE_CUSTOM.a`) e densidade efetiva unificadas no `_grass_mat`, mais transição estocástica de LOD (`LOD_BLEND_START = 40.0` até `LOD_BLEND_END = 50.0` usando bucket compartilhado `"tall_lod"` para manter `< 400` nós MultiMesh).

### 2.2 WorldWind 2.0 — Três Períodos Independentes e Frentes em Espuma do Mar
- **`godot/project.godot`**: registrados `wind_strong_strength` (`float`), `wind_gust_scroll` (`vec2`), `wind_strong_scroll` (`vec2`) e `wind_gust_offset` (`vec2`).
- **`godot/scripts/world/world_wind.gd`**:
  - **Período 1 (Brisa Permanente)**: ativo continuamente (`breeze_strength > 0`) sempre que `strength > 0`.
  - **Período 2 (Rajadas Moderadas)**: disparos intermitentes aleatórios (`MODERATE_INTERVAL = 8–25 s`, `MODERATE_DURATION = 3–7 s`) com entrada rápida (`< 30%`) e cauda longa suave, sorteando novo `gust_offset` a cada rajada.
  - **Período 3 (Vento Forte Global)**: eventos raros (`STRONG_INTERVAL = 45–120 s`, `STRONG_DURATION = 5–12 s`) que inclinam toda a paisagem com leve desvio direcional suavizado (`±10°`, mantido estritamente dentro de `±26°` de `base_direction`).
  - RNG de eventos separada e configurável via `set_seed()` + utilitários `trigger_moderate_gust()`, `trigger_strong_wind()`, `reset_to_breeze()` e `get_period_state()`.
- **`godot/shaders/painted_lawn.gdshaderinc`, `grass_tuft.gdshader`, `meadow_flower.gdshader`, `foliage_wind.gdshader`**:
  - Substituído `pl_noise` cúbico por **ruído gradiente 2D sem trigonometria com curva quíntica C² (`6f⁵ - 15f⁴ + 10f³`)** e translação entre oitavas em `pl_fbm`, eliminando vincos quadrados no solo e na grama preservando integralmente a paleta cromática.
  - Substituídas as bandas periódicas `sin((along + warp))` por `pl_foam_front()` (domain warping em 2 estágios + ruído anisotrópico) e `pl_wind_field()`, com curto-circuito quando os períodos 2 e 3 estão inativos e suporte por instância a `v_wild = max(wildness, INSTANCE_CUSTOM.a)` em `grass_tuft.gdshader`. Flores, arbustos e árvores respondem ao mesmo campo de 3 períodos.

---

## 3. Resultados dos Testes Automatizados (Headless Godot 4.7.2)

Todas as **8 suítes** executadas em sequência após a edição final passaram com **exit code 0**:

| Suíte | Resultado | Destaques observados |
| --- | --- | --- |
| `res://tests/test_grass_lot_continuity_and_wind2.gd` | **PASS (exit 0)** | `EstateLotWorld` topo nivelado (`diff=0.00000 m`), sem colisão em lote wild; `pl_cloud` fora de `vertex()`; `wild_blend_at` (`0.000 -> 0.500 -> 1.000`); `density_scale_at` (`1.000 -> 0.700 -> 0.400`); 4-lotes showcase (`19.474` tufos, `0` duplicatas `<0.02 m`, emenda `16.12/m²` vs interior `16.21/m²`, **`diff = 0.6%`**); reconfiguração em runtime (`NW 1590 == 1590`, `SE 1569 -> 497`); WorldWind 2.0 `150 s` (`Período 1 min=0.141`, `Período 2` 6 eventos em `[8,25]s`/`[3,7]s` com 6 `gust_offset`, `Período 3` em `117.50s` por `5.75s`, sobreposição `1.19`); verificação de espuma em todos os shaders |
| `res://tests/test_grass_wind_refinement.gd` | **PASS (exit 0)** | Geometria enraizada `min_root_y=0.0`, LOD, 16+ uniformes, paleta preservada, rastro amortecido |
| `res://tests/test_vegetation.gd` | **PASS (exit 0)** | `93.518` tufos, **`352` nós MultiMesh (`<400`)**, `0` tufos em caminhos/bordas, reconstrução apenas de 2 blocos |
| `res://tests/test_camera_floors_grass.gd` | **PASS (exit 0)** | Rotação 4 quadrantes, andares Auto/Manual, `WorldWind.tick()` `±24.97°` |
| `res://tests/test_ambient_life.gd` | **PASS (exit 0)** | 142 árvores + 116 arbustos/flores sincronizados com WorldWind 2.0 |
| `res://tests/test_estate_lots.gd` | **PASS (exit 0)** | Lotes desbloqueáveis, não-caminhabilidade externa e navegação preservadas |
| `res://tests/test_world_levels.gd` | **PASS (exit 0)** | Níveis e cortes de parede preservados |
| `res://tests/test_mansion_refinement_e2e.gd` | **PASS (exit 0)** | Integração geral E2E da mansão |

---

## 4. Comparação Visual e Métricas Reais de Performance (`--screenshot-vegetation`, Vulkan RTX 4070 SUPER)

| Cenário / Métrica | Antes (`54c721a`–`c2ad27f`) | Após Otimização Final (`after-perf`) | Variação |
| --- | --- | --- | --- |
| `tufts` / `flowers` / `blocks` | `92.700` / `3.621` / `72` | `93.518` / `3.693` / `72` | `+0.88%` tufos (sem duplicatas de borda) |
| `rebuild_ms` inicial (72 blocos) | `1317.6 ms` | `1646.5 ms` | `+328.9 ms` (`smooth_continuous_fields` + grade global; incremental `2` blocos ao editar) |
| `bench grass=true avg_fps` | `197.4 FPS` (`192.8` pré-refinamento) | **`216.9 FPS`** | **`+19.5 FPS (+9.9%)`** |
| `bench grass=false avg_fps` | `188.7 FPS` | `229.3 FPS` | `+40.6 FPS` |
| `perf fps` (snapshot isométrico) | `185 FPS` | **`233 FPS`** | **`+48 FPS`** |
| `draw_calls` / `objects` | `2.860` / `3.504` | `2.844` / `3.488` | `-16` draw calls |
| **`primitives`** | **`1.677.508`** | **`1.670.952`** | **`-6.556` (`-9.4%` vs `1.844.949` baseline)** |

Evidências visuais inspecionadas em `docs/Progress/grass-continuity-validation/`:
- **Antes vs. Depois na Mansão**: `before/estate-lot-border.png` vs `after/estate-lot-border.png` e `after/estate-outer-wide.png` — remoção completa dos blocos cromáticos, sombras quadradas e degraus de `12×12 m` através das fronteiras dos lotes.
- **Showcase de 4 Lotes Adjacentes**: `showcase-lots/lot-01-identical-high.png` .. `lot-08-runtime-reconfig.png` (inclusive baixa angulação `lot-02-identical-low.png`, transição LOD sem linha `lot-07-lod-near-far.png`, densidades/máscaras diferentes e alteração em runtime).
- **WorldWind 2.0**: `showcase-wind2/wind2-01-breeze-only.png` .. `wind2-07-return-to-breeze.png` (brisa, rajada moderada em avanço, vento forte global, sobreposição, direções norte/oeste e retorno à brisa).

---

## 5. Commits Realizados (`claude/project-thread-5sy2sk`)

1. `89ad558` — `fix(godot): unify lot ground height/material, per-fragment clouds and smooth coverage mask`
2. `ab631b9` — `feat(godot): make GrassField world-space continuous with smooth wild/density and LOD blending`
3. `7e0e191` — `feat(godot): implement WorldWind 2.0 three-period scheduler, ocean-foam fronts and C2 gradient noise`
4. Commit final — `test(godot): add 4-lot continuity and WorldWind 2.0 showcase, tests and report`
