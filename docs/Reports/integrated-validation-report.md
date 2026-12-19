# Relatório — Validação integrada de movimento, piscina e áudio

Data: 2026-12-19 · Agente: Claude, a pedido do Bruno · Branch local: `claude/exciting-hawking-3e1f33` (base `98ce7da`, 1.5.5) · Sem push

## Escopo
Junta as cinco frentes: [áudio](ambient-audio-diagnosis-report.md), [reflexos](pool-caustics-fix-report.md), [piscina e natação](pool-interaction-swimming-report.md), [degraus](terrain-movement-report.md) e [movimentação](player-locomotion-report.md). Os detalhes de causa, solução e arquivos estão em cada relatório.

O trabalho da sessão de animação interrompida e o `NPC-NAV-01` (`f886ecf`) foram trazidos para esta branch e unidos a esta solução. As branches de origem não foram alteradas.

## Testes novos (Godot 4.7.2, sem janela)
| Suíte | Resultado |
| --- | --- |
| `test_terrain_steps` | Passou: 216 desníveis da propriedade, 0 presos (antes, 107) |
| `test_player_locomotion` | Passou: os 14 casos de movimento |
| `test_pool_swimming` | Passou: jogador e IAs na piscina real |
| `test_ambient_audio_water_clock` | Passou: sem tique; reflexos iguais com 30 s, 30 min e 4 h |
| `test_npc_navigation` | Passou: 7 trajetos com 1 e 14 IAs, sem teleporte |

## Transições conferidas
Terra para escada, escada para água, água para escada, deck para água com pulo, água para deck pela borda, correr para parar, pular correndo, sentar e levantar, e IA chamada para trabalhar no meio do nado.

## Suítes existentes
43 suítes rodadas. Dez não terminam verdes, e todas foram comparadas com uma cópia limpa da base `98ce7da`:

| Suíte | Situação |
| --- | --- |
| `audio_clock_teleport`, `camera_floors_grass`, `estate_lots_restart`, `grass_lot_continuity_and_wind2`, `visual_polish`, `world_time` | Mesmas falhas da base |
| `godot_mvp` | Resta 1 falha que já existia na base (posição inicial do Hermes). As das escadas foram resolvidas |
| `perf_equivalence` | Meta de 5 ms não é atingida neste PC, como na base. A escolha de atividades varia entre 25 e 27 de 30, contra 22 a 27 na base |
| `ambient_life` | Mesma falha da base (fontes do jardim) |
| `environment_agent_integration`, `godot_backend_integration` | Exigem o aplicativo ligado. A segunda passa pelo teste do aplicativo |

`grand_stair_access` e `builder_system`, que falhavam na base, agora passam. Os testes empurravam o corpo à mão, por um caminho antigo; agora usam o movimento do jogador.

Aplicativo: verificação de tipos e ESLint sem erros; 470 testes passam e 14 são pulados. Um teste de conexão passou do limite de 25 s com a máquina ocupada e passou ao rodar sozinho.

## Validação visual
Imagens tiradas do jogo em janela real por `godot/tests/capture_movement_pool.gd`, com as teclas do jogador: passo lento, andar, correr, parar, pular, subir a escada, entrar na piscina, nadar, boiar, sair pela escada e pela borda, uma IA na piscina e os reflexos antes e depois. As imagens não são versionadas.

## Desempenho
Janela de 1600x900, 6 IAs, duas medições de cada versão:

| Cena | Quadro p50, antes | Quadro p50, agora | GPU p50, antes | GPU p50, agora |
| --- | --- | --- | --- | --- |
| Piscina | 5,05 e 5,47 ms | 5,14 e 6,14 ms | 2,64 e 2,63 ms | 2,53 e 2,72 ms |
| Jardim | 4,91 e 5,32 ms | 4,67 e 5,34 ms | 2,21 e 2,21 ms | 2,26 e 2,22 ms |

A diferença fica dentro da variação entre medições, exceto a segunda medição da piscina (6,14 ms), que coincidiu com outra carga no computador.

## Não validado
- Ninguém ouviu o áudio em caixas de som.
- Nenhuma sessão real de 30 minutos foi jogada; o tempo foi simulado.
- A sensação dos controles depende do Bruno.
- Build: conferido que empacota. A abertura do executável fica para o Bruno.
