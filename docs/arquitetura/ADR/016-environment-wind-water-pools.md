---
title: "Sistema ambiental: WorldWind 3, água compartilhada e piscinas construtíveis"
adr-number: 016
status: proposed
date: 2026-12-18
authors:
  - "Claude (thread de projeto, pedido do Bruno)"
tags:
  - "arquitetura"
  - "godot"
  - "renderização"
related-adrs:
  - "010-godot-3d-isometric-parallel"
  - "004-art-direction"
---

# ADR-016 — Sistema ambiental: WorldWind 3, água compartilhada e piscinas construtíveis

## 1. Contexto e Problema

O mundo 3D (Godot 4.7, ADR-010) tinha três problemas ligados:

1. **Vegetação tremendo.** O WorldWind 2.0 (`docs/Progress/progresso.md` §77) define três períodos de vento: brisa sempre ligada, rajadas moderadas intermitentes em frentes irregulares de "espuma" e vento forte global raro. As frentes eram amostradas como `dot(xz - scroll + offset, direção_atual)`. Como `scroll` cresce sem limite (4,4 m/s) e a direção oscila (deriva + veer), a frente girava em torno da origem do mundo com um braço igual a toda a distância já percorrida: depois de 10 min o padrão cruzava ~5 células de ruído por segundo, depois de 30 min ~17. Somado a frequências diferentes por tufo (0,86–1,14, que se desalinham com o tempo), fases aleatórias por tufo e um "flutter" de folhas de alta frequência espacial, o resultado era um chiado que piorava quanto mais tempo o jogo ficava aberto.
2. **Água.** A piscina da mansão era uma malha fixa com shader opaco de superfície, sem profundidade real, sem refração e sem ligação com o vento.
3. **Piscina não editável.** A piscina era parte do código de `MansionArchitecture`; o Builder não sabia criar, mover ou mudar uma piscina.

A missão pedia corrigir o vento sem trocar a arquitetura do WorldWind, ter uma água leve e reutilizável que consome o mesmo estado de vento e transformar a piscina num elemento construtivo do Builder, no espírito das paredes.

## 2. Critérios de Decisão

| Critério | Peso | Descrição |
| --- | --- | --- |
| Uma fonte de vento | 5 | Grama, flores, árvores e água leem o mesmo estado; nenhuma segunda simulação de rajadas |
| Estabilidade temporal | 5 | O movimento não pode degradar com o tempo de sessão |
| Custo | 5 | Manter o ganho do PERF-001 (§84); água barata, versão "baixa" sem cópia de tela |
| Reuso do Builder | 4 | Piscina usa colocação, comandos/desfazer, persistência e validação de lote existentes |
| Visual Ghibli preservado | 4 | Mesma grama pintada; só o movimento muda |

## 3. Alternativas Consideradas

### Vento
- **A. Corrigir dentro do WorldWind (escolhida).** Cada evento (rajada, vento forte) ganha direção, origem e cabeça próprias, fixas durante o evento. O shader mede a distância até a frente em coordenadas do evento, então nada gira em torno da origem do mundo e nada cresce sem limite.
- **B. Simulação de vento em textura (render target / compute).** Mais flexível, mas é um segundo sistema, custa GPU e banda, e duplicaria o WorldWind.
- **C. Só reduzir amplitudes.** Esconde o sintoma, mas o chiado volta com o tempo de sessão porque a causa (braço crescente) continua.

### Água
- **A. Shader próprio com buffer de profundidade e cópia de tela (escolhida)**, com variante leve (alpha blend, profundidade passada por instância) para a qualidade baixa.
- **B. Planar reflections / SSR + sondas.** Caro demais para o orçamento de §84.
- **C. Manter o shader de superfície antigo.** Não atende transparência por profundidade nem cáusticas.

### Piscina
- **A. Piscina como dado do `BuilderWorld` (conjunto de células de 0,5 m) que gera a estrutura (escolhida).**
- **B. Objeto de catálogo com tamanhos fixos.** Não permite contorno livre nem escadas configuráveis.
- **C. Piscina como "sala" escavada no sistema de paredes.** Acopla demais ao `SmartWallSystem` e aos níveis.

## 4. Decisão

### 4.1 WorldWind 3 (evolução do 2.0, mesma API)
- `shaders/wind_field.gdshaderinc` é a única definição do campo de vento no GPU (todos os `global uniform` de vento, ruído, frentes, fase espacial). `painted_lawn.gdshaderinc`, `grass_tuft`, `meadow_flower`, `foliage_wind` e a água o incluem.
- Frentes por evento: `wind_gust_front = (origem.xy, cabeça, meia-largura)`, `wind_strong_front = (origem.xy, cabeça, lead)`, direções em `wind_front_dirs`, sementes e velocidades em `wind_event_params`. A origem nasce perto do foco da câmera (`WorldWind.focus`), a montante.
- Frente com borda de ataque recortada (ridged noise), cauda exponencial, largura lateral gaussiana e quebra em "espuma": sem ondas circulares ou simétricas.
- Movimento: uma única frequência por camada, fase espacial coerente (`wf_phase`) e pequena variação por tufo; inércia por atraso de amostragem (`lag`) e recuo ("recoil") nas árvores; flutter das folhas com frequência espacial baixa. Parâmetros por tipo em `FoliageWind.KIND_DYNAMICS` (árvore, arbusto, flor, cerca viva).
- Período 3: intervalo 70–150 s, duração 14–24 s, entrada 30% e saída 40% da duração, cruzando o mapa a 14 m/s.

### 4.2 Água (`WaterBody`)
- `shaders/water_common.gdshaderinc`: ondas de swell em 4 direções fixas pesadas pelo alinhamento com o vento base (nada de animação só "mais rápida"), ripples de "pata de gato" vindas das frentes de rajada, cáusticas Voronoi deformadas pela normal e atenuadas pela profundidade (fortes perto da superfície e nos degraus, dissolvidas no fundo).
- `water_body.gdshader`: absorção Beer-Lambert com a espessura real (depth buffer), refração com rejeição de amostras acima d'água, Fresnel e especular no `light()`.
- `water_body_lite.gdshader`: sem cópia de tela, usado quando a qualidade gráfica é "baixa". `WaterBody.set_quality()` troca o shader nos materiais compartilhados e ajusta `water_quality` (segunda camada de cáusticas só acima de 0,5).
- Estilos `pool` e `pond` prontos para lagos e fontes futuras.

### 4.3 Piscina construtível
- `PoolShape` (regras puras): células de 0,5 m (união de retângulos), validação (mínimo 2 m², sem toques só diagonais, bloqueadores, escadas em paredes reais), malha gulosa, contornos, cantos convexos/côncavos, escadas, prainhas, recortes de terreno e de deck.
- `PoolStructure` (Node3D): gera revestimento, fundo, paredes, prainhas, escadas, borda (coping), borda infinita opcional (vertedouro + calha), água por célula, deck, guarda-corpos de colisão, marcadores de `GroundCoverMask` e luzes. Reconstrói inteira a cada mudança.
- `BuilderWorld` guarda `pools` (exportados e importados com o resto do Builder; um save antigo sem a chave recebe a piscina padrão), emite mutações `environment.pool.updated/removed` e fornece `get_ground_cutouts()` para `EstateLotWorld` furar o chão do lote.
- Ferramentas no Builder: **Piscina** (dois cliques = retângulo; Shift apaga células; +/- muda profundidade) e **Escada Piscina** (clique numa parede adiciona/remove escada). Tudo via `SetPoolCommand` (desfazer/refazer). A ferramenta Remover apaga a piscina sob o cursor.
- A piscina da mansão vira `MansionArchitecture.default_pools()` e é semeada no Builder (`pools_from_builder = true`); rampas do deck continuam na arquitetura.

## 5. Consequências

### Positivas
- O movimento da vegetação não depende mais do tempo de sessão; a mesma frente move grama, flores, árvores e água.
- Uma única definição de vento no GPU; água e piscina reaproveitam Builder, comandos, persistência e lotes.
- Lagos e fontes podem usar `WaterBody.material("pond")` sem novo sistema.

### Negativas / Trade-offs
- `water_body.gdshader` usa `hint_screen_texture` (uma cópia de tela por quadro quando há água visível); mitigado pela variante leve.
- Ainda não há natação: os guarda-corpos impedem a entrada dos personagens.
- As espreguiçadeiras do terraço (`mansion_rooms`) têm posições fixas; se a piscina padrão for redesenhada, podem ficar sobre a água.
- As fontes do jardim ainda usam o shader `water_surface` antigo.

### Riscos residuais
- Calibração visual depende do monitor e da qualidade gráfica. **Mitigação:** uniforms expostos por material (`absorption`, `clarity`, `caustic_strength`, `swell_*`) e script de captura `tests/capture_environment_wind_water.gd` com métrica de tremor (segunda diferença entre quadros).

## 6. Plano de Implementação

- [x] `wind_field.gdshaderinc` + migração dos shaders de vegetação
- [x] WorldWind 3 (frentes por evento, foco da câmera, período 3 mais raro e longo)
- [x] `WaterBody` + shaders de água
- [x] `PoolShape`, `PoolStructure`, integração com `BuilderWorld`, ferramentas, comandos e lotes
- [x] Testes headless (`tests/test_pool_system.gd`) e ajuste das suítes de vento
- [ ] Validação visual antes/depois e calibração final (`tests/capture_environment_wind_water.gd`)
- [ ] Migrar as fontes do jardim para `WaterBody`

## 7. Referências e Evidências

- `docs/Progress/progresso.md` §77 (WorldWind 2.0), §84 (PERF-001), §86 (esta mudança)
- `docs/Reports/environment-wind-water-pools-report.md`
- Documentação Godot 4: shaders espaciais, `hint_depth_texture`, `hint_screen_texture`, `global uniform` (docs.godotengine.org, acessado em 2026-12-18)

## 8. Aprovação

| Papel | Nome | Data | Decisão |
| --- | --- | --- | --- |
| Master | Bruno |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |
