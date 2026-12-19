# Relatório — Movimentação do jogador (`PLAYER-LOCO-01`)

Data: 2026-12-19 · Agente: Claude, a pedido do Bruno · Branch local: `claude/exciting-hawking-3e1f33` (base `98ce7da`, 1.5.5) · Sem push

## Problema original
O jogador andava em uma só velocidade, partia e parava de imediato, e não havia corrida, passo lento nem pulo de altura variável. Os pés deslizavam.

## Causa
A velocidade era escrita direto no corpo a cada quadro, e a animação não dependia da velocidade real.

## Solução
| Ação | Tecla | Valor |
| --- | --- | --- |
| Andar | WASD | 1,70 m/s |
| Correr | Segurar Shift | 4,00 m/s (perto da velocidade antiga) |
| Passo lento | Segurar Alt esquerdo | 0,75 m/s, com animação própria |
| Pular | Espaço | Toque curto: 0,29 m. Segurando: 0,95 m |

- Shift tem prioridade sobre Alt.
- Aceleração, frenagem, troca de ritmo, curva e controle no ar têm parâmetros separados em `LocomotionProfile`. Tudo usa o tempo do quadro, e a diagonal não é mais rápida.
- O pulo corta a subida quando a tecla é solta, cai mais rápido do que sobe e tolera 0,10 s depois da borda e 0,12 s antes de pousar.
- Uma máquina de estados única: parado, andando, passo lento, correndo, pulando, caindo, pousando, saindo da água, nadando e boiando. As IAs usam a mesma.
- O ritmo do clipe segue a velocidade real. Os clipes de andar e correr foram refeitos, e o de passo lento é novo, nos 5 personagens.

## Mudanças de controle
Espaço agora pula e não interage mais. Para interagir, use **E**. Sentado, Espaço levanta.

## Arquivos alterados
`godot/scripts/locomotion/*`, `master_player.gd`, `characters/chibi_model_visual.gd`, `character_2d_in_3d.gd`, `settings/input_settings.gd`, `project.godot`, locales, `src/main/config/preferences-service.ts`, `src/renderer/i18n/messages.ts`, `scripts/art/chibi3d/chibi_anim_library.py`, `characters3d/catalog.json`. Os `.glb` não são versionados; vão dentro do executável.

## Testes e evidências
`godot/tests/test_player_locomotion.gd` cobre os 14 casos pedidos com teclas simuladas: todas as verificações passam. Conferido também em imagens do jogo (passo lento, andar, correr, parar, pular, escada).

## Problemas remanescentes
- Com os braços erguidos, a manga do Master mostra um trecho esticado cor de pele. É um limite da malha do modelo, que já existia e aparece mais no pulo e no nado.
- A sensação dos controles precisa da avaliação do Bruno. Os valores ficam todos em `locomotion_profile.gd`.

## Desempenho
Ver `integrated-validation-report.md`.
