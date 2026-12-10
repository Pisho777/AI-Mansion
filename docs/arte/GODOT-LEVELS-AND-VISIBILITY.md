# Níveis da mansão e visibilidade (Godot 4.7)

Contrato de coordenadas e alturas: [Contrato-Espacial-Niveis](../Planejamento/Contrato-Espacial-Niveis.md).
Código: `godot/scripts/world/world_levels.gd`, `godot/scripts/world/building_level.gd`,
`godot/scripts/mansion/mansion_architecture.gd`, `godot/scripts/smart_wall_system.gd`.
Testes: `godot/tests/test_world_levels.gd`.

## Níveis oficiais

| Id | Nome | Tipo | Elevação (Y do piso) | Conteúdo |
|---|---|---|---|---|
| `basement_1` | Subterrâneo | BASEMENT | −3,5 | Adega sob a ala oeste, escada para o 1º andar |
| `ground` | Solo | GROUND | 0,0 | Gramado, jardim, caminhos, terra sob a casa |
| `foundation` | Fundação | FOUNDATION | 0,0 → 0,5 | Deck, embasamento, varandas e rampas |
| `floor_1` | Primeiro andar | STOREY 0 | 0,5 | Salão, estar, jantar, cozinha, jardim de inverno, escadaria imperial |
| `floor_2` | Segundo andar | STOREY 1 | 4,5 | Suíte, biblioteca, escritório, galerias |
| `floor_3` | 3º andar | STOREY 2 | 8,5 | Mirante sobre a biblioteca |
| `roof` | Telhado | ROOF | — | Telhados de quatro águas por bloco |

Andares adicionais seguem `storey_elevation(s) = 0,5 + 4,0·s` e o id `floor_<s+1>`.
Cada nível é um `BuildingLevel` (nó `Level_<id>`) com `Structure` e `Objects`,
footprints, conexões (escadas) e estado de visibilidade.

## Em que nível o personagem está

`WorldLevels.storey_for_position(pos, anterior)`:
- fora do footprint da casa → Solo;
- dentro → andar pela altura dos pés (folga 0,35 m) com histerese de 0,25 m, para não
  piscar no topo das escadas.

## Regras de visibilidade

| Nível ativo | Visíveis | Ocultos |
|---|---|---|
| Solo (jardim) | todos, incluindo telhado | nenhum; nenhuma parede é cortada |
| Andar `s ≥ 0` | andares ≤ s, fundação, solo, subterrâneo | andares > s, telhado |
| Subterrâneo | subterrâneos ≤ s, solo | andares, fundação, telhado; a terra sob a casa baixa para o plano de corte |
| Construtor (visão geral) | todos menos o telhado | telhado |

Corte de paredes (modo Inteligente): só no nível ativo. Pontos do piso ao redor do
personagem que ele enxerga diretamente são ligados à câmera; a parede que cruza esse
raio desce até 0,55 m (estilo "walls down"). Histerese de raio evita piscar.
Modos Cômodo, Recorte e Completo continuam disponíveis.

Silhueta: se uma parede não cortada ou o telhado ficar entre a câmera e o peito do
personagem, ele é desenhado em silhueta (sem teste de profundidade). Do jardim atrás
da casa a casa permanece fechada e o Master aparece em silhueta.

Personagens em níveis ocultos (Hermes, Clara, pets) são escondidos com o nível.

## Limitações conhecidas

- A troca de nível é imediata (sem fade).
- Há uma única região de navegação para todos os níveis.
- O construtor ainda oferece só os andares −1 a 2 (`BuilderConstants.MIN/MAX_STOREY`).
- Etiquetas de nome de agentes dentro da casa continuam aparecendo sobre o telhado
  quando vistas do jardim.
