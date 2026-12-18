# Relatório — Sistema ambiental: vento, água e piscinas construtíveis (`ENV-WIND-WATER`, `ENV-POOL`)

Data: 2026-12-18 · Branch: `claude/recursing-maxwell-e45ea6` (base `0d2a6c3`, release 1.5.4) · ADR: `docs/arquitetura/ADR/016-environment-wind-water-pools.md`

## 1. Diagnóstico do tremor da vegetação

| Causa | Efeito | Correção |
| --- | --- | --- |
| Frente de rajada amostrada como `dot(xz - gust_scroll + offset, direção_atual)`; `gust_scroll` cresce 4,4 m/s sem limite e a direção oscila (deriva ±, veer do vento forte) | A frente gira em torno da origem do mundo com braço = distância total percorrida. Com 10 min de jogo o padrão cruza ~5,6 células de ruído/s quando a direção muda; com 30 min, ~17 | Frentes por evento (WorldWind 3): direção, origem e cabeça fixas durante o evento, origem perto da câmera; `gust_scroll` reinicia a cada evento |
| Frequência própria por tufo (0,86–1,14) | Tufos vizinhos se desalinham com o tempo: chiado "sal e pimenta" | Uma frequência por camada; fase espacial coerente (`wf_phase`) + pequena variação por tufo |
| Fases aleatórias por tufo e flutter de folhas com alta frequência espacial | Cintilação mesmo em brisa | Variação limitada (±0,45 rad) e flutter com frequência espacial baixa |
| Sem inércia | Árvores e grama reagem no mesmo instante, sem peso | `lag` por tipo (grama 0,10 s, flor 0,16 s, arbusto 0,30 s, cerca 0,40 s, árvore 0,55 s) e recuo (amostra atrasada 0,9 s) |

## 2. Os três períodos (WorldWind 3)

| Período | Comportamento |
| --- | --- |
| 1 — brisa | Sempre ativa; manchas lentas (`wf_breeze_patch`), balanço suave e coerente |
| 2 — rajada | A cada 8–25 s, 3–7 s; frente local de 28–48 m de largura que nasce a montante da câmera e atravessa o jardim a 8 m/s; borda recortada (pontas, ângulos), corpo quebrado em "espuma", cauda que some |
| 3 — vento forte | A cada 70–150 s, 14–24 s; frente sem limite lateral que cruza o mapa a 14 m/s, entrada em 30% e saída em 40% da duração |

Grama, flores, arbustos, árvores e água leem a mesma frente (`wind_field.gdshaderinc`).

## 3. Água (`WaterBody`)

- Transparência por espessura real (Beer-Lambert por canal: vermelho absorvido primeiro, água turquesa), fundo visível, degraus claros.
- Refração só do que está abaixo da superfície (amostras acima d'água são rejeitadas).
- Cáusticas Voronoi animadas, deformadas pela normal, intensas e nítidas perto da superfície (degraus, prainha) e suaves/esmaecidas no fundo (`exp(-1,05·profundidade)`).
- Vento: brisa = swell pequeno e ripples finos; rajada = mancha de ondulação ("pata de gato") que viaja com a frente; vento forte = ondas maiores em toda a superfície. As ondas têm direções fixas, só a energia segue o vento.
- Qualidade baixa: `water_body_lite.gdshader` (sem cópia de tela, alpha), troca automática via `WaterBody.set_quality()` ligada às configurações gráficas.

## 4. Piscina construtível

- Dados no `BuilderWorld` (`pools`): retângulos em grade de 0,5 m, profundidade 0,6–3,0 m, nível da água, escadas (posição, lado, largura), prainhas, borda infinita opcional, deck, coping, luzes.
- `PoolStructure` gera fundo, paredes, prainhas, escadas, coping (com cantos), borda infinita + calha, água, deck, guarda-corpos, marcadores de grama e luzes; tudo é refeito a cada edição.
- Builder: ferramenta **Piscina** (dois cliques desenham; Shift + dois cliques apagam; `+`/`-` ou PageDown/PageUp mudam a profundidade), **Escada Piscina** (clique numa parede adiciona/remove), **Remover** apaga a piscina sob o cursor; desfazer/refazer por `SetPoolCommand`; salvo e restaurado com o resto do Builder.
- O lote abre um furo no chão (`EstateLotWorld._ground_cutouts`), a grama não nasce na piscina (`GroundCoverMask`).
- A piscina da mansão é `MansionArchitecture.default_pools()`, semeada no Builder; saves antigos sem `pools` recebem a padrão.

## 5. Testes (headless, Godot 4.7.2)

| Suíte | Resultado |
| --- | --- |
| `test_pool_system.gd` (nova) | 85/85 |
| `test_grass_wind_refinement`, `test_vegetation`, `test_estate_lots`, `test_surface_system`, `test_new_mansion_complete`, `test_mansion_plan`, `test_world_levels`, `test_cellar_furniture_lots`, `test_mansion_refinement_e2e`, `test_terrain_mvp` | exit 0 |
| `test_grass_lot_continuity_and_wind2` (janela do período 3 atualizada para 70–150 s) | 1 falha pré-existente (raio no lote selvagem 36,12) |
| `test_ambient_life` (checagem do vento global atualizada para o include) | 1 falha pré-existente ("Both garden fountains present") que trava o processo |
| `test_builder_system`, `test_camera_floors_grass`, `test_estate_lots_restart` | falhas idênticas na versão anterior (porta z=8,20; cortes do SmartWall; 4 lotes) |
| `test_perf_equivalence` | "worst planning pass < 5 ms" instável (5,63 ms), já conhecido |

Todas as falhas restantes foram reproduzidas numa cópia do projeto em `0d2a6c3` com o mesmo resultado.

## 6. Validação visual

Script: `godot/tests/capture_environment_wind_water.gd` (roda no projeto atual e numa cópia antiga). Gera capturas de grama/árvores nos três períodos, piscina (geral, escada, fundo, rajada, vento forte, noite), piscinas construídas no Builder (L, funda, qualidade baixa, removida), métrica de tremor (`JITTER`: diferença entre quadros d1 e segunda diferença d2, fresca e após 25 min simulados) e FPS (`BENCH`, VSync desligado).

**Pendente:** a execução precisa abrir janelas do Godot no PC do Bruno (aguardando autorização). Os shaders novos ainda não foram compilados por GPU, porque o modo headless não compila shaders.

## 7. Limitações conhecidas

- Sem natação (guarda-corpos impedem a entrada).
- Espreguiçadeiras do terraço com posições fixas.
- Fontes do jardim ainda no shader `water_surface` antigo.
- `screen_texture` custa uma cópia de tela por quadro com água visível (qualidade baixa evita).
