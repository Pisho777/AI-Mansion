# Relatório de Perfilamento de Desempenho (`PERF-001`)

| Campo | Valor |
| --- | --- |
| Data | 2026-12-18 |
| Agentes | Claude — papel A (perfil de CPU) e papel B (perfil de GPU) |
| Branch | `claude/upbeat-faraday-786ebc` (worktree separado; base `a0d062b`) |
| Motor | Godot 4.7.2 stable, Forward+ (Vulkan), mundo renderizado em `SubViewport` |
| Máquina | Ryzen 5 5500 (12 threads), RTX 4070 SUPER 12 GB (driver 621.24), 31,9 GB RAM, monitor 1920×1080 a 240 Hz |

## 1. Pergunta

O usuário observou cerca de 240 FPS com quedas para cerca de 210 FPS e GPU em torno de 78%. A tarefa era descobrir o gargalo real, sem presumir que fosse a GPU.

**Resposta curta:** a GPU não é o gargalo. Em todos os cenários a GPU gasta de 0,5 a 3,3 ms por quadro. O quadro é limitado pela **thread principal da CPU** (scripts GDScript, física e preparação do render, tudo na mesma thread). As quedas vêm de **picos periódicos de CPU** em scripts, não de carga contínua.

A leitura de "78% de GPU" no Gerenciador de Tarefas/`nvidia-smi` mede o tempo em que a GPU tem algum trabalho na fila, não o custo por quadro. A 240 FPS cada quadro tem 4,17 ms; 2–3 ms de GPU por quadro dão uma ocupação parecida com a observada, mas o que decide o FPS é a CPU, que leva 3–7 ms.

## 2. Benchmark reproduzível

Arquivo: `godot/tests/bench_performance.gd` (SceneTree, com janela, não headless).

```powershell
godot --path godot -s res://tests/bench_performance.gd -- --bench-out=<pasta> --bench-label=<nome> --bench-seconds=10 --bench-vsync=off
```

- Carrega `main.tscn` com persistência desligada (não toca nos dados reais; `APPDATA` isolado durante as medições).
- Qualidade "high", relógio do mundo pausado às 15h, 6 bots de sessão criados por `BotNpcManager.sync_sessions`.
- Sondas com `process_priority`/`process_physics_priority` de ±1e6 medem o tempo real de `_process` e `_physics_process` por quadro. `Performance.TIME_PROCESS` não serve para isso: ele devolve o **máximo** do último segundo.
- Render: `RenderingServer.viewport_set_measure_render_time` no `SubViewport` (CPU e GPU de render por quadro), mais draw calls, primitivas e objetos.
- Saídas: CSV por quadro e um JSON com média, p50/p99/p99,9, 1% low e 0,1% low (média dos quadros mais lentos convertida em FPS), pior quadro, quadros acima de 4,17 ms e 6,94 ms, RAM e VRAM.
- Opções de diagnóstico: `--bench-attrib` (desliga grupos de nós A-B-A), `--bench-callprofile` (chama `_process` de cada script N vezes e mede), `--bench-gpu-attrib` (liga/desliga sombras, SSAO, glow, MSAA, FXAA, grama e DOF só para medir o custo; nada disso foi alterado no jogo).

Cenários (nesta ordem; s1 por último porque esconder a mansão não é 100% reversível):

| Cenário | Conteúdo |
| --- | --- |
| s2_mansion_no_npcs | Mansão, sem NPCs visíveis, câmera parada |
| s3_mansion_npcs | Mansão com Maids, bots de sessão, pets e NPC ambiente |
| s4_lawn_wind | Câmera sobre o gramado com vento |
| s5_camera_pan | Câmera em movimento contínuo pela propriedade |
| s6_rotate_floors | Rotação de câmera e troca de andares |
| s7_full | Tudo junto: ciclo dia/noite ligado, câmera em movimento, rotações |
| s1_empty | Mundo vazio (propriedade escondida), referência do custo fixo |

## 3. Baseline (código original, VSync desligado, 10 s por cenário)

| Cenário | FPS médio | Frame time (ms) | p99 (ms) | 1% low | 0,1% low | Pior quadro (ms) | Scripts `_process` (ms) | Render CPU (ms) | GPU (ms) | Draw calls |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| s1 vazio | 965 | 1,04 | 3,21 | 289 | 231 | 5,3 | 0,50 | 0,19 | 0,57 | 21 |
| s2 mansão | 344 | 2,91 | 5,44 | 163 | 131 | 9,7 | 0,58 | 1,44 | 1,94 | 2265 |
| s3 mansão + NPCs | 286 | 3,49 | 5,22 | 132 | 55 | 20,4 | 0,79 | 1,55 | 1,97 | 2280 |
| s4 gramado + vento | 235 | 4,26 | 6,32 | 112 | 62 | 16,3 | 0,88 | 2,05 | 2,31 | 2945 |
| s5 câmera em movimento | 198 | 5,04 | 9,95 | 73 | 44 | 25,0 | 1,46 | 2,06 | 2,41 | 2735 |
| s6 rotação + andares | 227 | 4,41 | 7,45 | 84 | 55 | 18,8 | 0,91 | 2,02 | 2,32 | 2959 |
| s7 completo | 161 | 6,20 | 10,58 | 68 | 51 | 20,4 | 1,41 | 2,87 | 2,99 | 4143 |

RAM do processo ~1,1 GB; VRAM ~1,9 GB de 12 GB (sem pressão de memória).

Observações:

- GPU entre 0,6 e 3 ms em todos os cenários: muito abaixo dos 4,17 ms de um quadro a 240 Hz.
- Os 0,1% low (55–62 FPS em s3/s4) e os piores quadros de 16–25 ms mostram **picos**, não carga média.
- Com NPCs (s3), o pior quadro sobe de 9,7 ms para 20,4 ms: o pico vem dos NPCs.

## 4. Perfil de CPU (papel A)

### 4.1 Atribuição por grupo (A-B-A, `--bench-attrib`, cenário s7)

| Grupo desligado | Quadro economizado (ms) | `_process` economizado (ms) |
| --- | --- | --- |
| `main.gd` (inclui filhos; ver nota) | 1,93 | 0,92 |
| `world_nameplates.gd` | 0,79 | 0,49 |
| `AnimationPlayer` (10) | 0,47 | 0,17 |
| `chibi_model_visual.gd` (8) | 0,45 | 0,18 |
| `session_bot_npc.gd` (5) | 0,32 | 0,09 |
| demais grupos | < 0,22 cada | — |

Nota: desligar `main.gd` com `process_mode = DISABLED` desliga os filhos também, então esse número não é confiável. Por isso foi feito o perfil por chamada abaixo.

### 4.2 Perfil por chamada (`--bench-callprofile`)

| Função | Custo por chamada | Frequência original |
| --- | --- | --- |
| `MaidAutonomousLife.pick_next_activity()` | **~10,3 ms** | a cada vez que uma Maid escolhe atividade (todas as Maids, em um tick de física) |
| `main._update_smart_walls(true)` (atualização completa das paredes) | **1,44 ms** (≈2,0 ms medindo o sistema inteiro) | sempre que o foco anda > 0,15 m, a câmera gira ou muda o zoom |
| `main._save_state()` (escrita em disco) | 0,41 ms | a cada 1,5 s, mesmo sem mudança |
| `world_nameplates.gd` `_process` | 0,26 ms | todo quadro |
| `main.gd` `_process` (total) | 0,12 ms | todo quadro |
| `main._apply_day_night_lighting()` | 0,08 ms (+ efeitos no render) | todo quadro |
| `main._update_room_indicator` | 0,015 ms | todo quadro |
| `main._switch_ambient_audio` | 0,005 ms (`ResourceLoader.exists` por quadro) | todo quadro |

### 4.3 Causas reais das quedas

1. **Planejamento das Maids (`maid_autonomous_life.gd`) — causa principal dos picos.** Cada escolha de atividade resolvia todos os ~35 assentos da mansão de uma vez: ponto seguro de pé (consulta ao NavMesh, caminhos de fuga, testes de forma física), além de `find_child("MansionEstate")` recursivo e 15 buscas `find_child` de pontos de interesse. Isso dava ~10 ms em um único tick de física. Como a física roda a 60 Hz e várias Maids escolhem atividades, isso aparecia como quadros de 15–20 ms periódicos (os 0,1% low de 55 FPS).
2. **Paredes inteligentes (`smart_wall_system.gd`).** Cada atualização completa recalculava o AABB de 527 peças (0,46 ms), os cortes de parede (1,33 ms) e a linha de visão (0,57 ms por chamada). Isso roda sempre que a câmera se mexe, então em s5/s6/s7 virava custo contínuo.
3. **Gravação de estado a cada 1,5 s** mesmo com o JSON igual (0,41 ms de E/S na thread principal).
4. **Iluminação dia/noite aplicada todo quadro** (0,08 ms + atualização de luz/ambiente no render), mesmo quando a hora mudou menos do que dá para perceber.
5. **Placas de nome** reaplicando o mesmo conteúdo a cada quadro (0,26 ms).
6. **Áudio ambiente** chamando `ResourceLoader.exists` a cada quadro (pequeno, mas desnecessário).

Física e navegação em si não são gargalo (física média 0,1–0,3 ms por quadro). Não há pausas de alocação/GC relevantes (GDScript usa contagem de referências).

## 5. Perfil de GPU (papel B)

`--bench-gpu-attrib` no cenário s7 (custo de cada recurso, medido A-B-A; nada foi desligado no jogo):

| Recurso | Custo GPU (ms) | Custo render CPU (ms) | Draw calls |
| --- | --- | --- | --- |
| Sombras do sol | 0,70 | 0,85 | 2539 |
| Grama (`grass_field`) | 0,38 | 0,23 | 63 |
| SSAO | 0,34 | ~0 | ~0 |
| MSAA 4x | 0,24 | ~0 | ~0 |
| Glow | 0,14 | 0,10 | ~0 |
| FXAA | 0,04 | ~0 | ~0 |
| DOF tilt-shift | 0,04 | ~0 | 0 |

GPU total em s7: ~3 ms. Mesmo somando todos os efeitos, a GPU fica abaixo do orçamento de 4,17 ms. O custo mais caro é o das sombras do sol, e a maior parte dele aparece como draw calls (render CPU), não como tempo de GPU. Nenhuma qualidade visual foi reduzida: o relatório só registra os custos para decisões futuras.

Thread de render separada (`rendering/driver/threads/thread_model`) não foi alterada: a mudança é global e de risco, e o ganho dependeria de mover a preparação de render (1,5–3 ms) para outra thread. Fica como avaliação futura.

## 6. Limitações

- Medições em uma única máquina (a do usuário). Outros PCs podem ter outro gargalo.
- Comparações entre sessões diferentes (horas diferentes) variam bastante (o render CPU oscilou até 70% entre sessões sem mudança de código). Por isso a evidência de ganho usa **A/B intercalado** (original e corrigido alternados na mesma sessão), descrito em `performance-optimization-report.md`.
- `Performance` do Godot não informa porcentagem de uso de CPU/GPU; usamos tempos por quadro.
