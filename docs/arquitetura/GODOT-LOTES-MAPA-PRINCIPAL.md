# Lotes desbloqueáveis e expansão do mapa principal (`GODOT-LOTS-A`)

**Engine:** Godot 4.7 (Forward+). **Contrato espacial:** `docs/Planejamento/Contrato-Espacial-Lotes.md`
(grade de lotes) e `docs/Planejamento/Contrato-Espacial-Niveis.md` (níveis verticais, Trabalho B).

## 1. O que existia antes (auditoria A1)

| Peça existente | Onde | Situação |
|---|---|---|
| `TerrainProperty`, `TerrainRegion`, `BuildableArea`, `TerrainChunk`, `TerrainPersistence` | `godot/scripts/terrain/` | Modelo de regiões 16 × 16 m com desbloqueio por adjacência, nivelamento e persistência JSON (MVP `GODOT-TERRAIN-MVP-01`). Funciona, mas só nas cenas de demonstração `terrain_mvp_demo.tscn` e `mapa_lotes_demo.tscn`, com mansão de mentira em (−3, −3). Nunca foi ligado ao mundo principal. |
| `mapa_lotes_demo.gd` | `godot/scripts/terrain/` | Demonstração sobre `mapa.glb` (16 lotes 10 × 10 m). Também isolada do jogo. |
| Mundo principal | `mansion_environment_builder.gd`, `mansion/mansion_architecture.gd` | Mansão X ∈ [−14, 14], Z ∈ [−14, 4]; jardim X ∈ [−17, 17], Z ∈ [4, 22] cercado por balaustradas `GardenFence_*`; fora disso, vazio. Sem conceito de lote. |
| Builder | `godot/scripts/builder/` | Grade 0,50 m, sem limite de área: dava para construir no vazio. |
| Economia | `src/main/persistence/central-repository.ts` (`store_wallet`, 2500 créditos) | Carteira da loja de objetos no Electron. Não há compra de lote. |

**Reaproveitado:** `TerrainRegion` (id, coordenadas de grade, limites, desbloqueio, conexões, áreas
preparáveis, estruturas ocupadas) é a classe base de `EstateLot`; as regras de adjacência e o padrão de
persistência JSON seguem o MVP; as constantes de grade (0,50 m) são as mesmas de `BuilderConstants` e
`TerrainConstants`. **Não reaproveitado:** o heightmap por chunks do MVP. O mundo principal é plano e
feito de placas; trocar o chão do jardim por heightmap mexeria na geometria da mansão, que é do Trabalho B.
O modelo permanece em `terrain/` para uma etapa futura de relevo.

## 2. Módulos novos (`godot/scripts/estate/`)

| Arquivo | Papel |
|---|---|
| `estate_lot.gd` (`EstateLot extends TerrainRegion`) | Lote: id `lot_<i>_<j>`, coordenadas, limites 12 × 12 m, estado (bloqueado/disponível/desbloqueado), requisitos extensíveis, `cost_credits`, dados de terreno (`ground_height`, `surface`), `unlocked_at`, estruturas ocupadas. |
| `estate_lot_map.gd` (`EstateLotMap`) | Grade 7 × 8 (84 × 96 m), 12 lotes centrais já desbloqueados cobrindo mansão + jardim, posição → lote, estados, desbloqueio com requisitos, borda da área utilizável, persistência `user://estate_lots.json` (gravação atômica via `.tmp`), e os ganchos estáticos que o Builder consulta. |
| `estate_lot_world.gd` (`EstateLotWorld`) | Desenha o mapa dentro do `MansionEstate`: chão com colisão nos lotes desbloqueados (dentro do `NavigationRegion3D`), terreno selvagem com árvores nos lotes bloqueados/disponíveis, cerca de madeira com colisão nas divisas com lotes disponíveis, sebe nas divisas com lotes bloqueados ou fim do mapa, placa "Lote disponível", efeito de desbloqueio e rebake da navegação (enfileirado se já houver um bake em andamento). Remove as antigas `GardenFence_*`. |
| `estate_lot_sign.gd` (`EstateLotSign extends WorldInteractable`) | Placa na divisa: o jogador chega perto, vê `[E] Desbloquear <lote>` e aperta E. |

## 3. Integração

- `main.gd`: `_setup_lot_map()` carrega o estado salvo antes do mundo; `_attach_lot_world()` monta o
  `EstateLotWorld` a cada `load_environment`; os limites da câmera passam a seguir a área desbloqueada
  (nunca menores que os originais). Tour de evidência: `--screenshot-lots=<pasta>`.
- `snap_and_validator.gd`: objetos, paredes (as duas pontas) e escadas (início e chegada) só são válidos em
  lotes desbloqueados (`EstateLotMap.is_point_buildable`). Sem mapa ativo (testes de outros sistemas) nada muda.
- Navegação: o chão dos lotes novos é colisor estático dentro do `NavigationRegion3D`, que já usa
  `PARSED_GEOMETRY_STATIC_COLLIDERS`; a cerca entra como obstáculo.

## 4. Decisões

1. **Lote = coluna XZ de 12 × 12 m** alinhada à grade de 0,50 m. Vale para todos os níveis de B.
2. **Lotes centrais cobrem toda a propriedade atual**, então nada da mansão, do jardim, dos NPCs ou dos
   saves de construção muda de lugar.
3. **Desbloqueio no mundo**, por placa na divisa, sem tela administrativa.
4. **Economia:** campo `cost_credits` existe, valor 0. Cobrar exige uma operação de compra de lote na
   carteira do Electron (`store_wallet`) e no protocolo Godot ↔ backend; não foi inventada aqui.
   Proposta inicial quando for ligada: 250 créditos no primeiro anel, 500 no segundo.
5. **Árvores dos lotes não desbloqueados** são decoração do terreno selvagem e somem quando o lote é aberto,
   deixando o lote limpo para construir.

## 5. Limitações conhecidas

- O Builder valida o ponto de ancoragem do objeto, não a caixa inteira: um objeto grande colado na divisa pode
  passar alguns centímetros dela (as paredes e escadas validam as duas pontas).
- Pisos modulares (`SurfaceLayer`) ainda não consultam os lotes.
- O terreno dos lotes é plano (mesmo nível do jardim). Relevo fica para quando o heightmap do MVP for portado.
- Não há cobrança: desbloquear é gratuito até existir a compra de lote na carteira.
