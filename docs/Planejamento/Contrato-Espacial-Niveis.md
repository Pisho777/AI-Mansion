# Contrato espacial — Coordenadas, escala, grade e níveis verticais (Trabalho B)

**Status:** publicado pelo Trabalho B em 2026-12-10. Fonte de verdade no código:
`godot/scripts/world/world_levels.gd` (`class_name WorldLevels`).
**Complementa:** `Contrato-Espacial-Lotes.md` (Trabalho A). Lotes são colunas XZ; este contrato
define tudo que é vertical. Quando os dois documentos divergirem sobre algo vertical, este prevalece.

## 1. Sistema de coordenadas e escala

| Item | Valor |
|---|---|
| Unidade | 1 unidade Godot = 1,0 m |
| Eixos | +Y para cima; chão em XZ; norte = −Z, sul/jardim = +Z, leste = +X, oeste = −X |
| Origem | (0, 0, 0) = eixo central do Salão Principal, **na cota do nível Solo** |
| Câmera isométrica | yaw 45°, pitch −35,264°, olha de +X+Z para −X−Z (paredes sul e leste ficam de frente para a câmera) |

Mudança em relação ao estado anterior: a origem continua no mesmo ponto XZ; o piso do primeiro andar
sobe 0,50 m porque agora está apoiado na fundação (antes ficava em Y = 0,0, sem fundação).

## 2. Grade

- Grade estrutural XZ: **0,50 m**, sub-grade 0,25 m, alinhada à origem (`BuilderConstants`).
- Grade de lotes: definida pelo Trabalho A (12 × 12 m, canto do lote `(0,0)` em X = −18, Z = −18).
  Toda borda de lote cai na grade de 0,50 m. A mesma grade XZ vale para todos os níveis.
- A grade vertical não é a grade de 0,50 m: as cotas abaixo são as únicas alturas oficiais de piso.

## 3. Hierarquia oficial de níveis

| Ordem | `level_id` | Nome | Andar (`storey`) | Cota do piso (Y) | Faixa vertical |
|---|---|---|---|---|---|
| 1 | `basement_1` | Subterrâneo | −1 | −3,50 | −3,50 … 0,00 |
| 2 | `ground` | Solo (jardim, terreno, mapa aberto) | — | 0,00 | superfície do terreno |
| 3 | `foundation` | Fundação | — | 0,00 → 0,50 | 0,00 … 0,50 |
| 4 | `floor_1` | Primeiro andar | 0 | 0,50 | 0,50 … 4,50 |
| 5 | `floor_2` | Segundo andar | 1 | 4,50 | 4,50 … 8,50 |
| 6 | `floor_n` | Andares adicionais | n − 1 | 0,50 + 4,00 × (n − 1) | +4,00 m por andar |
| 7 | `roof` | Telhado | — | topo do andar mais alto de cada ala | acima do último andar |

Constantes (em `WorldLevels`):

- `FOUNDATION_HEIGHT = 0.50` — a fundação é um nível próprio: laje estrutural + rodapé de pedra
  externo + escadas de acesso, entre o Solo e o primeiro andar.
- `STOREY_HEIGHT = 4.00` — piso a piso. `SLAB_THICKNESS = 0.30`, pé-direito livre `3.70`.
- Subsolos usam a mesma fórmula com `storey` negativo: subsolo 1 = −3,50, subsolo 2 = −7,50.
- Fórmula única: `storey_elevation(s) = 0.50 + 4.00 * s` para qualquer `s` (inteiro, negativo = subsolo).
  Não existe limite de dois pavimentos.

## 4. Como cada sistema identifica o nível

- **Personagem / câmera / visibilidade:** `WorldLevels.level_for_position(pos, building)` —
  se a posição XZ está dentro da pegada de uma construção registrada, o nível é o andar cujo piso é o
  mais alto com `piso <= y + 0,35` (com histerese em escadas); fora de pegadas, é `ground`.
- **Construção (Builder):** o índice de pavimento do Builder (`floor_index`) **é** o `storey`
  (0 = primeiro andar, 1 = segundo, 2 = terceiro…). Para o `storey 0`, a cota de apoio depende da
  posição: dentro de uma fundação é 0,50; fora (jardim/lotes) é o Solo, 0,00. Use
  `WorldLevels.build_elevation(storey, pos)`; não use mais uma cota fixa.
- **Navegação:** uma única `NavigationRegion3D` por propriedade, assada a partir dos colisores
  estáticos de todos os níveis. Escadas são rampas com colisão que ligam os pisos; paredes têm colisão
  em altura total em todos os níveis. O nível de um agente é obtido com a mesma função do personagem.
- **Lotes (Trabalho A):** continuam sendo colunas XZ e não precisam saber nada de alturas. O chão de
  lotes novos fica no Solo (Y = 0,00). Construções novas em lotes usam `storey 0` com cota de Solo
  até terem fundação própria.

## 5. Reservas espaciais da mansão (não alterar pelo Trabalho A)

- Pegada da mansão (fundação): X ∈ [−14, 14], Z ∈ [−14, 4], mais a escadaria da entrada até Z = 5,6.
- Subsolo: sob X ∈ [−14, −5], Z ∈ [−14, −5].
- O jardim original continua em X ∈ [−17, 17], Z ∈ [4, 22]. As cercas `GardenFence_*` deixam de ser
  criadas por `mansion_architecture.gd` (passam ao Trabalho A).

## 6. Arquivos de cada trabalho

| Trabalho B (este) | Trabalho A |
|---|---|
| `godot/scripts/world/` (contrato, níveis, visibilidade) | `godot/scripts/estate/` |
| `godot/scripts/mansion/*`, `smart_wall_system.gd`, `isometric_camera.gd`, `builder/floor_manager.gd`, `builder/builder_constants.gd` | chão dos lotes, marcadores, persistência de lotes |
| `main.gd`: só `_update_smart_walls`, tour `--screenshot-levels`, spawn em `load_environment` | `main.gd`: criação do mundo de lotes, `--screenshot-lots` |
