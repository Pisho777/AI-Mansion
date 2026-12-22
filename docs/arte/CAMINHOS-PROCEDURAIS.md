# Caminhos procedurais (`PATH-PROC-01`)

Estado: em uso no jogo desde o mapa do rio (`WORLD-MAP-01`, ver `docs/Progress/progresso.md` §114). A maquete e o laboratório continuam funcionando.

## O que existia

| Lugar | Como era | Consequência |
| --- | --- | --- |
| Jogo (`mansion_architecture.gd`, `office_hq_architecture.gd`) | Placas retangulares sobre o gramado, com moldura de terra | Só retas; emendas nas junções |
| Maquete do mapa | Fitas e discos de malha sobre o terreno | Pontas soltas, sobreposição, borda reta |

## Como funciona agora

O caminho não é um objeto em cima do chão. O chão é uma superfície só e muda de material.

1. `PathNetwork` guarda os caminhos como dados: pontos da curva, largura, variação de largura, estilo e semente.
2. Dos dados sai um mapa de distância: para cada ponto (25 cm), quantos metros ele está dentro ou fora do caminho. Junções se fundem com canto arredondado.
3. O shader (`terrain_paths.gdshaderinc`) lê o mapa. Na borda ele decide pedra por pedra: fica, encolhe ou dá lugar à grama. Nada é desfocado.
4. `PathGrade` ajusta o relevo: nivela o chão na largura do caminho e, onde é íngreme demais, cria degraus e muretas. Também calcula as cercas, que abrem onde outro caminho passa.
5. Grama, flores, árvores e postes consultam o mesmo mapa, então não nascem em cima do caminho.

A mesma semente dá sempre o mesmo resultado.

## Arquivos

| Arquivo | Papel |
| --- | --- |
| `godot/scripts/world/paths/path_network.gd` | Dados, mapa, consultas, salvar e carregar |
| `godot/scripts/world/paths/path_style.gd` | Materiais: pedra, estrada, praça, terra, cascalho |
| `godot/scripts/world/paths/path_grade.gd` | Relevo, degraus, muretas e cercas |
| `godot/scripts/world/paths/path_lab.gd`, `godot/scenes/path_lab.tscn` | Laboratório com controles |
| `godot/shaders/terrain_paths.gdshaderinc` | Mistura; incluído por `terrain_blend` e `world_ground` |
| `scripts/art/paths/` | Gera as texturas (nossas, por código) |
| `godot/scripts/world/scatter_field.gd`, `foliage_lod.gd` | Plantas e pedras em blocos, com versões leves |
| `godot/scripts/world/static_batcher.gd` | Junta peças paradas por material |
| `godot/scripts/characters/crowd_lod.gd` | Animação dos personagens conforme o tamanho na tela |

## Uso

```gdscript
var net := PathNetwork.new(Rect2(-40, -40, 80, 80))
net.put("entrada", {"points": [[0, 30], [4, 10], [0, 0]], "width": 3.0, "style": "flagstone", "seed": 7})
net.apply_to(material_do_chao)      # recalcula só o que mudou
net.save("user://world_paths.json")
var antes := net.put("entrada", novo)  # `put("entrada", antes)` desfaz
```

O arquivo salvo é JSON com versão. Um arquivo desconhecido é recusado, não corrigido.

Estilos novos (areia, neve) pedem uma entrada em `PathStyle.PRESETS`; uma forma nova de pedra pede também um par de texturas.

## Medidas (RTX 4070 SUPER, 1920x1080, sem limite de FPS)

| Vista | Antes | Agora | Agora com 40 maids |
| --- | --- | --- | --- |
| 1 geral | 39 | 108 | 61 |
| 2 cachoeira | 41 | 175 | 140 |
| 3 mirante | 43 | 195 | 150 |
| 4 ponte | 39 | 137 | 86 |
| 5 lago | 37 | 108 | 64 |
| 6 mansão | 38 | 121 | 84 |
| 7 escritório | 27 | 167 | 85 |

Editar um caminho leva cerca de 12 ms (10 blocos de 8 m). Parado, o sistema não calcula nada.

Repetir: `mockup_world_v2.gd -- --view --bench [--maids=40]`.

## Limites conhecidos

- Dentro dos terrenos da mansão e do escritório, as calçadas ainda são placas da arquitetura de cada casa.
- Ainda não há edição com o mouse; o laboratório muda valores, não pontos.
- Onde dois estilos de pedra se encontram, algumas pedras são cortadas.
- O mapa não guarda altura: um caminho não passa por cima de outro (a ponte é uma construção).
- As maids da maquete só andam nos caminhos para medir desempenho. No jogo elas usam navegação e colisão de verdade.
- `StaticBatcher` serve para o que nunca se move. No jogo é preciso separar por andar e deixar portas e paredes inteligentes de fora.
- A troca de versão das árvores pode ser notada em um zoom rápido.
