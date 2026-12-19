# Relatório — Escada da piscina e natação (`POOL-SWIM-01`)

Data: 2026-12-19 · Agente: Claude, a pedido do Bruno · Branch local: `claude/exciting-hawking-3e1f33` (base `98ce7da`, 1.5.5) · Sem push

## Problema original
Ninguém conseguia entrar na piscina, usar a escada nem nadar.

## Causa
| Causa | Efeito |
| --- | --- |
| O gramado do lote era montado antes de conhecer as piscinas (`main.gd`, `_attach_lot_world`) | O chão passava por dentro da piscina, logo abaixo da água, como uma tampa. Também escondia o fundo: a água parecia verde |
| Degraus, fundo e paredes só existiam como desenho | Não havia onde pisar |
| Barreira invisível em toda a borda | Bloqueava também a escada |
| Não havia estado de natação | Sem flutuação, resistência nem animação |

## Solução
- O gramado recebe o recorte da piscina desde o início. O azulejo do fundo voltou a aparecer.
- A piscina ganhou colisão real de fundo, paredes, borda e degraus, gerada dos mesmos dados do Builder. Vale para piscinas novas.
- O nado faz parte do `CharacterMotor`: detecta a profundidade, entra nadando quando deixa de dar pé, flutua, tem arranque lento e deslize, e volta a andar ao pisar no degrau.
- O jogador pode descer a escada, pular da borda ou sair por ela com Espaço (movimento de 0,95 s). Nadando: 1,15 m/s; com Shift, 1,65 m/s.
- IAs (`PoolVisit`): vão até a escada pela navegação, descem, nadam entre pontos, boiam e saem pela escada. Se forem chamadas para trabalhar, saem pela escada antes. É uma escolha ocasional do tempo livre, das 9h às 18h30, com no máximo 2 por piscina e intervalo de 7 minutos por IA.
- Nenhum teleporte é usado na água.

## Arquivos alterados
`godot/scripts/water/pool_visit.gd` e `splash_fx.gd` (novos), `water/pool_structure.gd`, `locomotion/*`, `bots/maid_autonomous_life.gd`, `bots/session_bot_npc.gd`, `ai_agent_npc.gd`, `world/npc_path_planner.gd`, `main.gd`.

## Testes e evidências
`godot/tests/test_pool_swimming.gd`, na piscina real: entrada pelos degraus, 8 direções, 14 s empurrando cada parede, saída pela escada e pela borda, pulo na água, uma IA do começo ao fim, duas IAs juntas e uma IA chamada no meio do nado. O maior deslocamento em um passo da física foi 0,27 m, a altura de um degrau. Conferido em imagens do jogo.

## Problemas remanescentes
- O nado tem um estilo (crawl) e boiar. Não há mergulho.
- Piscinas sem escada não recebem IAs. O jogador sai delas pela borda.

## Desempenho
GPU na piscina sem diferença relevante (2,6 ms antes; 2,5 a 2,7 ms agora).
