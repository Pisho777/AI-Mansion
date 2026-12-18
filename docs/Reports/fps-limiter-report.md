# Relatório do Limitador de FPS e Monitor de Desempenho (`PERF-001` / `FPS-LIMIT`)

| Campo | Valor |
| --- | --- |
| Data | 2026-12-18 |
| Agente | Claude — papel D (limitador de FPS e configurações) |
| Branch | `claude/upbeat-faraday-786ebc` |
| Feito depois de | primeira rodada de correções (`performance-optimization-report.md`) |

## 1. O que foi entregue

- Opção **"Limite de FPS"** com 6 valores: **30, 60, 120, 144, 240 e Ilimitado**.
- Disponível nas duas telas de gráficos do Godot, no estilo Mansion Noir:
  - menu de pausa → aba Gráficos (`godot/scripts/settings/pause_menu_panel.gd`);
  - painel de gráficos `G` (`godot/scripts/settings/graphics_settings_panel.gd`).
- Aplicação **imediata** ao escolher (sem botão "Aplicar", sem reiniciar, sem recriar a janela). As duas telas ficam sincronizadas.
- **Persistência** no `graphics_settings.json` do usuário (`max_fps`), restaurada na abertura. Valor desconhecido no arquivo volta para Ilimitado.
- Espelhado nas preferências do backend (`graphics.maxFps`: `0 | 30 | 60 | 120 | 144 | 240`) em `src/shared/schemas/central.ts`, `src/shared/types/central.ts`, `src/main/config/preferences-service.ts` (padrão `0`) e `src/renderer/components/PauseMenuModal.tsx`.
- Texto na interface mostra a opção atual e o que de fato limita, por exemplo "Limite: 240 FPS · VSync ligado: teto pelo monitor (240 Hz)", e explica: "O FPS real também depende do hardware e da frequência do monitor; com VSync ligado, o monitor é o teto."
- **Monitor de desempenho** opcional (`godot/scripts/ui/performance_overlay.gd`): desligado por padrão, ligado pela caixa "Monitor de desempenho (diagnóstico, F3)" ou pela tecla F3. Discreto, canto superior direito.

## 2. Como funciona

Implementação em `godot/scripts/settings/graphics_settings.gd`:

- `FPS_LIMIT_OPTIONS := [30, 60, 120, 144, 240, 0]` (0 = ilimitado).
- `apply_frame_limit()` define `Engine.max_fps`. É chamado ao mudar a opção e em todo `apply_quality_settings()`.
- `resolve_engine_max_fps()` mantém o limitador e o VSync separados e sem competir:
  - **VSync desligado:** o limitador aplica o valor escolhido (`Engine.max_fps = valor`; Ilimitado = 0).
  - **VSync ligado e limite menor que a frequência do monitor** (ex.: 60 FPS num monitor de 144 Hz): o limitador aplica o valor.
  - **VSync ligado e limite maior ou igual à frequência** (ex.: 240 FPS num monitor de 144 Hz): `Engine.max_fps = 0` e só o VSync controla. Assim não existem dois mecanismos esperando ao mesmo tempo (o que causaria ritmo irregular), e o jogo não finge que 240 cabe num monitor de 144 Hz.
  - Frequência desconhecida (o sistema não informa): o valor escolhido é aplicado.
- A frequência vem de `DisplayServer.screen_get_refresh_rate()` da tela onde a janela está. `main.gd` verifica a cada 1,5 s se a janela mudou de tela ou de frequência e recalcula o limite (`_check_frame_limit_monitor`).
- **Física, animação e simulação não dependem do FPS:** a física continua em 60 ticks/s fixos, as animações usam `delta` e `Engine.time_scale` não é tocado.

## 3. Monitor de desempenho

Mostra, a cada 0,5 s:

- FPS, frame time médio e pior (ms);
- tempo de scripts (process + física, ms), medido por sondas de prioridade extrema;
- render CPU e GPU do mundo (ms), por `RenderingServer.viewport_get_measured_render_time_cpu/gpu` no `SubViewport` (a medição só é ligada enquanto o monitor está visível);
- draw calls, primitivas, objetos, nós, RAM e VRAM;
- o estado do limitador (`describe_frame_limit()` e o `Engine.max_fps` efetivo);
- **"Uso de CPU/GPU (%): não fornecido pelo Godot"** — o motor não expõe porcentagem de uso, e o monitor não inventa esse número.

## 4. Verificação

### 4.1 Teste automático (`godot/tests/test_fps_limiter.gd`, headless) — 36/36

Padrões (Ilimitado, monitor desligado); as 6 opções; cada opção com VSync desligado; VSync ligado a 144 Hz (60 aplica, 144 e 240 ficam com o VSync), 239,76 Hz (240 tratado como a frequência), 240 Hz (120 aplica); frequência desconhecida; salvar/restaurar do disco; valor 75 no arquivo → Ilimitado; reset; rótulos; e no `main.tscn` real: monitor existe e começa escondido, cada opção pelo menu de pausa altera `Engine.max_fps` na hora, ticks de física e `time_scale` inalterados, painel `G` aplica na hora, "Aplicar" completo mantém o limite, monitor liga/desliga, limite mantido com o menu de pausa aberto e depois de fechar.

### 4.2 Medição real com janela (`godot/tests/bench_fps_limiter.gd`), monitor 240 Hz, 3 s por opção

| VSync | Opção | `Engine.max_fps` | FPS medido | Física (ticks/s) | Relógio (h/s) |
| --- | --- | --- | --- | --- | --- |
| off | 30 FPS | 30 | 30,0 | 60,0 | 0,0165 |
| off | 60 FPS | 60 | 60,0 | 60,0 | 0,0166 |
| off | 120 FPS | 120 | 120,0 | 59,9 | 0,0166 |
| off | 144 FPS | 144 | 144,0 | 60,2 | 0,0166 |
| off | 240 FPS | 240 | 224,9 (limitado pelo hardware) | 60,3 | 0,0167 |
| off | Ilimitado | 0 | 223,9 | 60,0 | 0,0166 |
| on | 30 FPS | 30 | 30,0 | 60,0 | 0,0165 |
| on | 60 FPS | 60 | 60,0 | 60,0 | 0,0166 |
| on | 120 FPS | 120 | 120,0 | 60,2 | 0,0166 |
| on | 144 FPS | 144 | 144,1 | 59,9 | 0,0166 |
| on | 240 FPS | 0 (VSync controla) | 219,0 | 60,0 | 0,0166 |
| on | Ilimitado | 0 (VSync controla) | 216,7 | 59,9 | 0,0166 |

As opções de 30 a 144 ficam exatas. Física e relógio do mundo seguem o mesmo ritmo em todas as opções, provando que o limitador não acelera nem desacelera a simulação. Nas opções 240/Ilimitado, a cena padrão desta máquina entrega ~217–225 FPS: o teto passa a ser o hardware (CPU), não o limitador.

## 5. Limitações

- Testado num único monitor (240 Hz). A lógica para 60/144/165 Hz e frações (239,76 Hz) é coberta por testes com frequências simuladas; a troca de tela é tratada pelo recálculo periódico, mas não foi testada com dois monitores físicos.
- `Engine.max_fps` limita a renderização inteira (o Godot não tem limite separado para o `SubViewport`), o que é o comportamento desejado aqui.
- A tela React antiga de pausa (`PauseMenuModal.tsx`) só recebeu o campo `maxFps` no tipo/valor padrão; o controle visível fica no Godot, que é a interface ativa do mundo 3D.
