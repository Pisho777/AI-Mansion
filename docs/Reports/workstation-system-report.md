# Sistema de Estações de Trabalho, Monitores e Integração com Agentes

**Data:** 2026-12-20
**Agente:** Claude (thread de projeto, pedido do Pisho)
**Branch:** `claude/project-thread-afph74` (a partir de `main` `5473b45`, v1.5.6)
**Tarefas:** `WS-MON-01`, `WS-WALL-01/02/03`, `WS-CAP-01/02/03`, `WS-CTRL-01`, `WS-UI-01`, `WS-SYS-01`
**Estado:** implementado e testado sem abrir janelas; validação ao vivo com um agente real pendente (ver §9).

## 1. Resumo

Todos os computadores antigos do mundo viraram o modelo **Monitor Crell** do Master, com uma tela
que mostra, conforme a distância, o papel de parede da estação, o último screenshot real do agente
ou a janela do agente ao vivo. Chegar perto de um monitor mostra **[F] Interagir com estação**
(ou a tecla ligada à ação "interact"), que abre o painel da estação em Mansion Noir com
Observar, Assumir controle, Devolver controle e Encerrar.

Nada é inventado: os estados vêm da presença do escritório; imagem, cursor, clique e navegação vêm
das chamadas de ferramenta MCP que o próprio agente fez; quando algo não é possível, o painel diz
por quê.

## 2. Auditoria (Etapa 0)

| Item | Encontrado |
| --- | --- |
| Modelo `.blend` | Material `Tela` separado (1 face, 0,60 × 0,30 m, 2:1) com normal invertida, duas faces traseiras faltando, objeto de texto `CRELL`. O original não foi alterado (md5 `250e9088…` igual antes e depois); o script trabalha numa cópia temporária. |
| Computadores antigos | 4 pontos de código (`office_hq_rooms.gd`, três em `mansion_rooms.gd`) e um item do Builder (`computer_workstation.json`). |
| Fonte de imagem | O adaptador do Claude Code recebia os screenshots e ações dos MCP de navegador (`tool_use`/`tool_result` no stream-json) e os descartava. Nenhum MCP entrega vídeo contínuo. |
| Ligação estação ↔ agente | A presença do escritório (`OfficeAgentPresenceView`) já liga estação, agente, personagem, departamento, sessão e tarefa. |
| Pausa do agente | O Claude Code pede permissão (`can_use_tool`) antes de cada ferramenta; segurar essa resposta pausa as ações de navegador com segurança. Codex, Antigravity, Hermes e modelos locais não têm algo equivalente exposto. |

## 3. Arquitetura

```
Claude Code (stream-json)
  └─ BrowserSignalTracker ── frame/action/process/hold ──┐   (fora do histórico de eventos)
AdapterWorker → AdapterHost → AdapterRegistry ───────────┤
                                                         ▼
Presença do escritório ──────────────────────► WorkstationService ◄── WallpaperService
                                                │  ScreenFrameCache (memória, TTL, teto)
                                                │  WindowsLiveCapture (1 janela do agente)
                                                ▼
LocalBridgeServer ── WS: eventos workstation.* (só metadados, transitórios)
                 └─ HTTP: /v1/workstations/... (bytes de imagem sob demanda, com token)
                                                ▼
Godot: WorkstationDirector → WorkstationMonitor (shader da tela) + WorkstationPanel
React: Configurações › Sistema › Monitores (IPC workstations:*)
```

### Arquivos principais

| Área | Arquivos |
| --- | --- |
| Modelo | `scripts/art/monitor/build_monitor.py`, `build_monitor.sh` → `godot/assets/models/monitor_crell.glb` (git-ignorado, gerado pelo script) |
| Monitor Godot | `godot/scripts/workstations/workstation_monitor.gd`, `workstation_interact_body.gd`, `wallpaper_art.gd`, `godot/shaders/workstation_screen.gdshader`, `godot/scenes/props/workstation_monitor.tscn` |
| Diretor e painel | `godot/scripts/workstations/workstation_director.gd`, `workstation_panel.gd`; `backend_client.gd` (`workstation_request`, `workstation_fetch_bytes`, sinal `workstation_event`); `main.gd` (`_setup_workstations`) |
| Contratos | `src/shared/types/workstation.ts`, `src/shared/constants/workstation-wallpapers.ts`, `BridgeEventType` (`workstation.*`) |
| Sinais do agente | `src/main/adapters/browser-signals.ts`, ganchos em `claude-code-adapter.ts`, `adapter-worker.ts`, `adapter-host.ts`, `adapters/index.ts` |
| Serviços | `src/main/workstations/` (`frame-cache.ts`, `wallpaper-engine-scanner.ts`, `wallpaper-service.ts`, `window-capture.ts`, `workstation-service.ts`, `workstation-routes.ts`, `workstation-host.ts`) |
| App | `src/main/index.ts`, `src/main/preload.ts`, `src/renderer/vite-env.d.ts`, `src/renderer/components/central/MonitorsCard.tsx` |

## 4. Monitor e substituição global (Etapa 1)

- Blender 5.3.1 separa a face `Tela` em `Screen`, corrige a normal, gera UV planar 0..1, vira a
  frente para +Z do Godot e põe a origem embaixo, no centro. Medidas: 0,618 × 0,477 × 0,201 m;
  tela 0,600 × 0,298 m.
- O shader `workstation_screen` é aplicado só na superfície da tela: papel de parede em *cover*,
  frame do agente em *contain*, faixa inferior com a cor de status, selo de frescor (âmbar =
  último screenshot, champanhe = ao vivo), cursor, anel de clique e faixa de navegação.
- 26 mesas do Office HQ + 3 computadores da mansão + o item do Builder usam o Monitor Crell, na
  mesma posição, orientação e altura de mesa (0,80 / 0,86 m). Nenhuma instância de
  `computer.glb` sobrou na cena principal.
- A textura de frame é reaproveitada (`ImageTexture.update`) enquanto o tamanho não muda.

## 5. Papéis de parede (Etapa 2)

- 8 papéis de parede padrão Mansion Noir desenhados pelo Godot a partir de uma especificação
  (imagens são git-ignoradas no repositório, então nada depende de arquivo).
- Pasta local da AI MANSION (`<userData>/workstations/wallpapers`) para imagens próprias.
- **Wallpaper Engine desligado por padrão.** Ligar abre um diálogo de consentimento que diz o que
  é lido. Com o consentimento: encontra o Steam pelo registro e pelas bibliotecas do
  `libraryfolders.vdf`, lê `project.json` (≤ 512 KB) e só a imagem de prévia (≤ 25 MB, dentro da
  pasta do projeto, extensão e bytes mágicos conferidos), ignora projetos com classificação
  adulta, guarda uma cópia JPEG reduzida em `<userData>/workstations/wallpaper-cache`. Nunca
  executa wallpaper, script ou HTML, nunca altera o Wallpaper Engine, nunca envia nada para fora.
  Desligar apaga as cópias e nenhum arquivo do Wallpaper Engine é lido de novo.
- Distribuição aleatória persistente (`workstations.json`), com o mínimo de repetição possível,
  "Sortear novamente", "Restaurar padrões", atualização manual e fallback para o padrão.

## 6. Visualização do agente (Etapa 3)

| Modo | Quando | O que aparece |
| --- | --- | --- |
| Longe | Master a mais de 3,6 m | Papel de parede; nenhuma imagem é baixada. |
| Perto | Master a até 3,6 m | Último screenshot real do agente, com selo âmbar "último screenshot". |
| Interativo | Painel aberto + Observar | Janela do agente ao vivo (até 8 FPS por padrão, 1–15 configurável), selo champanhe só enquanto quadros chegam (some após 3 s sem quadro). |

- Fonte principal: screenshots que o agente já tira com MCP de navegador (Playwright, Chrome
  DevTools, Claude in Chrome, Puppeteer). Ferramentas de controle do desktop inteiro
  (`computer-use`, `windows-mcp`) são ignoradas de propósito.
- Fonte ao vivo: só uma janela de navegador que pertence à árvore de processos do turno do próprio
  agente (PowerShell + `EnumWindows`, sem capturar a área de trabalho, notificações, o Chrome
  pessoal do Master ou outros apps). Uma captura pesada por vez: abrir outra estação encerra a
  anterior.
- Cache em memória: só o quadro mais recente de cada fluxo, deduplicado por hash, TTL de 10 min
  (configurável), teto de 64 MB; uma estação só lê os próprios fluxos, mesmo conhecendo o id de
  um quadro de outra.
- Eventos `workstation.frame` levam só metadados; os bytes vêm por
  `GET /v1/workstations/:id/frame` com o token, uma requisição por estação de cada vez, o mais
  novo vence. Os eventos não entram no buffer de recuperação.
- Cursor e clique só de eventos reais com coordenadas; um clique por referência de elemento não
  ganha posição inventada; eventos duplicados ou com mais de 8 s são descartados; coordenadas de
  outro espaço (outra resolução) não são desenhadas. Texto digitado nunca é repassado, só o
  tamanho; URLs perdem query e fragmento.

## 7. Controle (Etapa 4)

- **Observar** liga o modo interativo sem interferir no agente.
- **Assumir controle** só é oferecido quando o runtime permite pausar com segurança (hoje: Claude
  Code) e existe uma janela do agente capturada. As permissões de ferramentas de navegador do
  agente ficam retidas enquanto o Master controla, e a janela real do agente vem para frente
  (o Master usa a janela, não a textura do monitor). Ferramentas que não são de navegador seguem.
- **Devolver controle** solta as permissões retidas, na ordem; o agente continua de onde parou.
  Pedidos retidos por mais de 15 min são negados com uma mensagem ao agente.
- **Encerrar** (ou fechar o painel, ou Esc) para a captura, devolve o controle e apaga o quadro ao
  vivo.
- Para Codex, Antigravity, Hermes e modelos locais o painel mostra a limitação em vez de fingir o
  controle.

## 8. Interface (Etapa 5)

- Painel da estação (Godot, Mansion Noir): agente, estação e departamento, chip de status, chip
  de conexão, faixa "OBSERVANDO — Ilustrador" / "CONTROLE DO MASTER — Ilustrador" / "AGENTE EM
  EXECUÇÃO", visão principal com o selo honesto da imagem, cursor do agente, botões, sessão,
  tarefa, pasta, última atividade, fonte da captura e limitações.
- Configurações › Sistema › **Monitores**: sincronização com o Wallpaper Engine (com
  consentimento), estado da instalação, contagens, última sincronização, atualizar biblioteca,
  sortear novamente, restaurar padrões, papéis personalizados on/off, abrir e reler a pasta local,
  limites da captura e "Parar captura agora".

## 9. Validação (Etapa 6)

| Verificação | Resultado |
| --- | --- |
| `godot/tests/test_workstation_monitors.gd` | 34/34 (modelo, tela, UV, troca de conteúdo, reaproveitamento de textura, substituição global na `main.tscn`) |
| `godot/tests/test_workstation_director.gd` | 27/27 (registro, papéis de parede, longe/perto, sem download longe, selo honesto, cliques reais, duplicados/atrasados, AO VIVO só com quadros chegando, parada limpa a imagem, painel e Esc) |
| `godot/tests/test_office_presence_and_displays.gd` | 33/33 (cor de status agora pelo shader do monitor) |
| Vitest `src/main/workstations/__tests__/` | 29 testes (sinais de navegador, retenção, cache, scanner, consentimento e cache do Wallpaper Engine, distribuição, serviço, rotas, janelas do agente) |
| Suíte completa no pre-commit | 68 arquivos aprovados (7 pulados), 553 testes aprovados, 14 `.live` pulados, 0 falhas (commit `330ae1c`) |
| Backend real sem janelas | `electron dist/main/index.js --headless` com dados isolados: 16/16 checagens HTTP+WS (401 sem token, registro, validação, papéis padrão, 404 sem quadro, recusa de controle sem agente, encerrar, parar tudo, eventos `workstation.*` sem bytes e fora do buffer de recuperação) |
| Enumeração de janelas | Script PowerShell executado de verdade: árvore sem janela → `[]`; árvore do Explorer → 1 janela, hwnd numérico (títulos não lidos) |

**Não verificado ainda (precisa da permissão do Master para abrir janelas):** captura ao vivo de
uma janela real de um agente (getUserMedia na janela oculta), trazer a janela para frente ao
assumir o controle, retenção ao vivo com um turno real do Claude Code, desempenho em FPS e memória
durante a captura, e a aparência no jogo.

## 10. Limitações conhecidas

- Só o Claude Code entrega screenshots e permite pausar; os outros runtimes mostram papel de
  parede e a limitação.
- A captura ao vivo existe só no Windows e só para navegador visível do próprio agente; um
  Playwright em modo headless não tem janela para capturar (o painel continua com os screenshots).
- O Master controla a janela real do agente, não a textura do monitor (não há injeção de entrada
  remota).
- Itens de mesa colocados pelo Builder recebem o id do objeto; se a presença do escritório usar
  outro id para a mesma cadeira, falta um alias.
- A interação usa a ação "interact" do jogo (E hoje na `main`; F na branch `project-thread-75uqqi`).

## Teste ao vivo (2026-12-20)

Pedido do Pisho: testar de verdade, tirar prints, corrigir o que falhar e publicar.

- **Captura de uma janela real.** Um processo de teste abriu um Chromium com janela (como o navegador de um MCP do agente). `listAgentWindows` achou a janela pela árvore de processos (e nenhuma do próprio processo de teste). Resultado com `WindowsLiveCapture`: 7,8 quadros/s na meta de 8, ~22 KB por quadro JPEG 1166x720, a janela veio para frente ao assumir o controle, nenhum quadro depois de parar, a captura parou sozinha quando a janela fechou ("A janela do agente foi fechada ou minimizada; a captura parou."), nenhuma janela oculta sobrando. Memória do processo principal +7 MB durante a captura.
- **Defeito 1, corrigido (`73dd810`):** a primeira tentativa falhou com `getUserMedia` ausente em `about:blank` (sem contexto seguro) e, depois, com a restrição `chromeMediaSource` recusada. A página oculta agora carrega um arquivo local vazio e pede `getDisplayMedia`; o processo principal responde só com a janela do agente (nunca uma tela) e só libera `media`/`display-capture`.
- **Defeito 2, corrigido (`c930738`):** no jogo a página do agente aparecia espelhada na tela do monitor. O mapa UV do modelo usava a esquerda do observador. `test_workstation_monitors.gd` agora confere a orientação (36/36).
- **No jogo:** `godot/tests/capture_workstations.gd` roda a cena real com quadros reais da captura: escritório de longe com papéis de parede, prompt "[E] Usar estação" perto da mesa, painel com o último screenshot, observando ao vivo, controle do Master e close da tela ao vivo.
- **App real:** Electron + cliente Godot desta branch, com dados isolados: as 29 estações foram registradas no backend e os 8 papéis de parede servidos.
- **Não conferido:** um turno real do Claude Code com servidor MCP de navegador (o download do servidor foi bloqueado nesta sessão). A captura usa o mesmo caminho (árvore de processos do agente → janela do navegador), coberto pelo teste acima.

## Monitor 27" 16:9 (2026-12-20)

A pedido do Pisho, depois de ver a prévia lado a lado: a face da tela passou de 0,60 × 0,30 m (2:1, 26,4") para 0,60 × 0,337 m (16:9, 27,1"). `build_monitor.py` estica o painel para cima numa cópia do `.blend` (largura, pé e base iguais; o monitor fica 4 cm mais alto, 0,517 m). `--aspect source` ainda gera o formato original. O shader, o tamanho da tela no Godot e o modelo de reserva seguem 16:9; `test_workstation_monitors.gd` confere 16:9 (36/36).
