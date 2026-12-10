# Contrato espacial — Lotes do mapa principal (Trabalho A)

**Status:** acordado em 2026-12-10. O Trabalho B publicou o contrato de níveis em
`docs/Planejamento/Contrato-Espacial-Niveis.md` (branch `claude/project-thread-mmqwn5`) e aceitou a grade de
lotes 12 × 12 m como colunas XZ. Nível Solo continua em Y = 0; Fundação 0 → 0,50; 1º andar em Y = 0,50;
andar n em 0,50 + 4,00 × (n − 1); subterrâneo em −3,50. Nada disso muda a grade de lotes.
**Dono do contrato de coordenadas e níveis:** Trabalho B (arquitetura da mansão). Este documento
cobre só o que o sistema de lotes usa e promete preservar. Se o contrato de B divergir em algum
ponto abaixo, o de B prevalece e este arquivo é ajustado.

## 1. O que o sistema de lotes assume (já existente no código)

| Item | Valor | Origem no código |
|---|---|---|
| Unidade | 1 unidade Godot = 1,0 m | `BuilderConstants`, `TerrainConstants` |
| Eixos | +Y para cima; plano do chão em XZ; norte = −Z, jardim/sul = +Z, leste = +X | `mansion_architecture.gd` |
| Origem | (0, 0, 0) = eixo central do Salão Principal, topo do piso térreo | `mansion_architecture.gd` |
| Nível Solo | superfície do gramado em Y ≈ −0,05 (topo das placas de grama) | `_build_garden_terrain_and_paths` |
| Grade estrutural | 0,50 m (sub-grade 0,25 m), alinhada à origem do mundo | `BuilderConstants.STRUCTURAL_GRID` |

## 2. Grade de lotes (definida pelo Trabalho A)

- Tamanho do lote: **12 × 12 m** (múltiplo exato de 0,50 m, então toda borda de lote cai na grade de construção).
- Origem da grade de lotes: canto do lote `(0, 0)` em **X = −18, Z = −18**.
- Lote de uma posição: `i = floor((x + 18) / 12)`, `j = floor((z + 18) / 12)`.
- Identificador: `lot_<i>_<j>` (inteiros, podem ser negativos, ex.: `lot_-1_2`).
- Lotes iniciais desbloqueados: `i ∈ [0, 2]`, `j ∈ [0, 3]` → X ∈ [−18, 18], Z ∈ [−18, 30]. Cobrem toda a
  mansão atual (X ∈ [−14, 14], Z ∈ [−14, 4]) e o jardim (X ∈ [−17, 17], Z ∈ [4, 22]) sem mover nada.
- Mapa total: `i ∈ [−2, 4]`, `j ∈ [−2, 5]` (84 × 96 m).

## 3. Lotes e níveis verticais

- Um lote é uma **coluna em XZ**. Ele vale para todos os níveis verticais (subterrâneo, solo, fundação,
  andares, telhado) definidos por B. O sistema de lotes não define alturas nem índices de nível.
- O sistema de construção pergunta "esta pegada XZ está em lotes desbloqueados?" independentemente do
  nível. O nível atual vem de B (`FloorManager` / contrato de níveis).
- A navegação no nível Solo dos lotes novos é feita por placas com colisão dentro do
  `NavigationRegion3D` da propriedade; o rebake acontece após cada desbloqueio.

## 4. Fronteiras de responsabilidade (para evitar conflito de arquivos)

| Área | Dono |
|---|---|
| Geometria da mansão, pavimentos, fundação, telhado, ocultação, câmera | Trabalho B |
| Chão dos lotes fora do jardim original, limites/cercas externas, marcadores de lote, persistência de lotes | Trabalho A (`godot/scripts/estate/`) |
| Cercas perimetrais antigas do jardim (`GardenFence_*`) | Passam a ser do Trabalho A: o sistema de lotes as remove em tempo de execução, porque viram fronteiras internas quando o terreno cresce. Pedido a B: não recriá-las em `mansion_architecture.gd`; se forem removidas lá, a remoção em tempo de execução vira no-op. |
| `main.gd` | Compartilhado: A só adiciona a criação do mundo de lotes e um tour de capturas. |
| `snap_and_validator.gd` / `builder_world.gd` | Compartilhado: A só adiciona a consulta `is_footprint_unlocked` (mudança pequena e isolada). |
