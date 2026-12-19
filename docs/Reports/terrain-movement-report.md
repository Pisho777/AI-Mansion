# Relatório — Degraus e pisos irregulares (`TERRAIN-STEP-01`)

Data: 2026-12-19 · Agente: Claude, a pedido do Bruno · Branch local: `claude/exciting-hawking-3e1f33` (base `98ce7da`, 1.5.5) · Sem push

## Problema original
O jogador e as IAs travavam em degraus, soleiras, calçadas e pisos de alturas diferentes.

## Causa
O corpo é uma cápsula. O `move_and_slide` do Godot só sobe o que a curva de baixo consegue escalar, poucos centímetros. Acima disso, todo desnível vira parede. Uma varredura da propriedade encontrou 216 passagens com desnível de 3 a 32 cm, e o personagem ficava preso em **107** delas.

## Solução
`CharacterMotor` (`godot/scripts/locomotion/character_motor.gd`), o mesmo para jogador e IAs:
1. Ao bater em algo, mede a altura do obstáculo no ponto real de contato.
2. Só sobe se a altura for de até 0,32 m, o piso de cima for caminhável e houver espaço livre para o corpo acima e à frente.
3. A subida do desenho é suavizada, e na descida o corpo acompanha o piso em vez de cair.

Não há exceção por degrau, aumento de pulo nem colisão desligada.

## Arquivos alterados
`godot/scripts/locomotion/*` (novos), `master_player.gd`, `character_2d_in_3d.gd`, `world/npc_mover.gd`, `world/npc_path_planner.gd`, `mansion_environment_builder.gd`.

## Testes e evidências
`godot/tests/test_terrain_steps.gd`:
- Propriedade inteira: 216 passagens, **0 presas**.
- Degraus de 4 a 30 cm nas três velocidades, escadas subindo e descendo, piso irregular a 30, 60 e 144 Hz, rampa de 30°.
- Continuam bloqueando: parede, obstáculo de 50 cm, teto baixo, rampa de 60°.

`test_grand_stair_access.gd` sobe e desce as duas escadas do Salão. Esse teste falhava antes porque andava em `x = ±2,6`, onde a escada não está mais; agora lê a posição da planta.

## Problemas remanescentes
- Uma IA cercada por obstáculos e com destino em outro andar não é mais teleportada. Ela desiste e escolhe outra atividade. O teleporte de último recurso só vale no mesmo andar, nunca em escada ou piscina.
- Animais (`mansion_pet.gd`) mantêm o movimento próprio.

## Desempenho
Tempo de quadro equivalente à versão anterior (ver `integrated-validation-report.md`).
