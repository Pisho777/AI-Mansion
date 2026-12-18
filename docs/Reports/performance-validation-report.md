# Relatório de Validação de Desempenho (`PERF-001`)

| Campo | Valor |
| --- | --- |
| Data | 2026-12-18 |
| Agente | Claude (papéis A–D) |
| Branch | `claude/upbeat-faraday-786ebc` (local, sem push) |
| Godot | 4.7.2 stable (`Godot_v4.7.2-stable_win64_console.exe`), `APPDATA` isolado em pasta de teste |

## 1. Critérios de aceite

| Critério | Resultado | Evidência |
| --- | --- | --- |
| Baseline reproduzível com os 7 cenários e as métricas pedidas | OK | `godot/tests/bench_performance.gd`; tabela em `performance-profiling-report.md` §3 |
| Gargalo identificado sem presumir GPU | OK | GPU 0,5–3,3 ms; causa = picos de CPU na thread principal (Maids ~10 ms, paredes ~2 ms) |
| Correções com antes/depois medido | OK | A/B intercalado, `performance-optimization-report.md` §2 |
| Sem perda de qualidade visual ou de funcionalidade | OK | draw calls/primitivas iguais em A e B; equivalência das paredes (1056 casos, 0 diferenças); suítes de vegetação, vento, NPCs, iluminação passando |
| Limitador com 30/60/120/144/240/Ilimitado, imediato, persistente, separado do VSync | OK | `test_fps_limiter.gd` 36/36; medição real em `fps-limiter-report.md` §4.2 |
| Limitador não afeta física/animação/simulação | OK | física 60 ticks/s e relógio 0,0166 h/s em todas as opções |
| Monitor de desempenho opcional, desligado por padrão, sem métricas inventadas | OK | `test_fps_limiter.gd`; overlay diz que % de CPU/GPU não é fornecido pelo Godot |

## 2. Testes executados

### 2.1 Godot headless — 29/29 suítes passando

| Área pedida | Suítes | Resultado |
| --- | --- | --- |
| Vegetação e vento | `test_vegetation`, `test_grass_wind_refinement`, `test_grass_lot_continuity_and_wind2` | exit 0 |
| NPCs e vida autônoma | `test_maid_autonomous_life` (80/80), `test_ambient_life`, `test_session_bots`, `test_pets`, `test_pet_appearance`, `test_chibi_characters` | exit 0 |
| Câmera e andares | `test_camera_floors_grass`, `test_world_levels`, `test_grand_stair_access` | exit 0 |
| Física e navegação | `test_maid_autonomous_life` (saída segura de cadeiras, NavMesh real), `test_cellar_furniture_lots`, `test_grand_stair_access` | exit 0 |
| Iluminação e sombras | `test_graphics_rendering`, `test_visual_polish` | exit 0 |
| Relógio do mundo | `test_world_time`, `test_audio_clock_teleport` | exit 0 |
| Áudio | `test_audio_clock_teleport` | exit 0 |
| Teleporte e interação | `test_audio_clock_teleport`, `test_ui_experience_flows`, `test_world_nameplates` | exit 0 |
| Inicialização e encerramento | `test_godot_mvp`, `test_mansion_refinement_e2e`, `test_estate_lots`, `test_estate_lots_restart` | exit 0 |
| Outros sistemas do mundo | `test_mansion_plan`, `test_surface_system`, `test_terrain_mvp`, `test_builder_system` | exit 0 |
| Novos (este trabalho) | `test_fps_limiter` (36/36), `test_perf_equivalence` | exit 0 |

Mudança em teste existente: em `test_maid_autonomous_life.gd`, "cadeira cercada fica fora da lista de candidatos" virou "cadeira cercada não tem ponto seguro de pé e nunca é iniciada". Motivo: os assentos agora são resolvidos só quando sorteados (C1). A regra de exclusão é a mesma função de antes (`resolve_safe_seat_stand_point`). Tentei adicionar um controle positivo (a mesma cadeira sem paredes ser aceita), mas no mundo de teste simulado essa posição não tem NavMesh e a cadeira é recusada mesmo sem paredes, então o controle não foi incluído.

Não executados: `test_environment_agent_integration` e `test_godot_backend_integration` (precisam do backend Electron rodando).

### 2.2 TypeScript

- `npm run typecheck`: exit 0.
- `npm run lint`: 0 avisos.
- `npx vitest run`: 372 passaram, 14 ignorados (54 arquivos). Na primeira execução 1 teste falhou porque um asset ignorado pelo git (`public/assets/characters/spritesheets/master.png`) não tinha sido copiado para este worktree; depois da cópia, tudo passou.
- `npm run format:check`: os arquivos TypeScript alterados aqui estão formatados; o comando ainda acusa 22 arquivos que já estavam fora do padrão Prettier no `HEAD` (ex.: `HUD.tsx`, `VNOverlay.tsx`) e não foram tocados.

### 2.3 Benchmarks com janela

- A/B VSync desligado, 3 rodadas × 8 s, e A/B VSync ligado (240 Hz), 2 rodadas × 10 s: ver `performance-optimization-report.md`.
- Limitador, 12 combinações (6 opções × VSync off/on): ver `fps-limiter-report.md`.
- Custo dos efeitos de GPU (medição apenas): ver `performance-profiling-report.md` §5.

## 3. Limitações e pendências

- Todas as medições foram feitas no PC do usuário (Ryzen 5 5500 + RTX 4070 SUPER, 240 Hz). Não houve teste com dois monitores físicos nem com 60/144 Hz reais (coberto por testes com frequência simulada).
- Com câmera em movimento o jogo ainda fica abaixo de 240 FPS (s5 ~203, s7 ~161 com VSync). O que sobra é render CPU (sombras do sol e draw calls) e animações; reduzir isso exigiria mexer em qualidade ou no modelo de threads de render, fora do escopo desta tarefa.
- Nada foi enviado ao remoto, nenhuma release foi publicada.
