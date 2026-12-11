# AI MANSION — Visual MVP Final Validation Report

**Data:** 28/11/2026  
**Responsável:** Antigravity  
**Escopo:** Missão Visual MVP Jogável e Pipeline Artístico (`VMVP-001` a `VMVP-012`) + Integração Visual do Bloco G (`G-ANT-001` a `G-ANT-005`)

---

## 1. Como Executar (Desenvolvimento e Build Windows)

### Pré-requisitos
- Node.js `>= 20.0.0` e npm `>= 10.0.0`
- Dependências instaladas (`npm install`)
- Python 3 + Pillow (apenas se desejar regenerar ou converter novos assets em `public/assets/`)

### Executar em Desenvolvimento
```powershell
npm run dev
```
Inicia o watcher TypeScript do processo Main (`tsconfig.main.json`), o servidor Vite (`http://localhost:5173`) e a janela Electron em modo desenvolvimento.

### Build de Produção e Execução Desktop
```powershell
npm run build
npx electron dist/main/index.js
```

### Gerar Instalador / Pacote Windows (`electron-builder`)
```powershell
npm run build
npx electron-builder --win
```

### Suíte de Qualidade
```powershell
npm run typecheck
npm run lint
npx vitest run
```

---

## 2. Entregas Realizadas

1. **Integração Visual do Bloco G (`G-ANT-001` a `G-ANT-005`):**
   - `src/renderer/store/useMansionStore.ts`: consumo completo de `TypedAgentEvent` (`agent:connected`, `agent:disconnected`, `session:started`, `session:completed`, `execution:started/completed/failed`, `tool_start/complete/error`, `search:started/completed`, `approval_request/resolved`, `message_delta/complete`, `turn_complete`, `error`), rastreamento de `reliability` (`confirmed`/`inferred`/`unknown`) e diferenciação explícita entre `idle` e `disconnected`.
   - `src/renderer/components/HUD.tsx` e `src/renderer/game/MansionScene.ts`: indicadores de confiabilidade no HUD, reconexão dedicada e sincronização visual das personagens sem simular atividade operacional.

2. **Sistema de Mapas Extensível (`garden` + `ground_floor`):**
   - `src/renderer/game/mansion-maps.ts`: arquitetura declarativa baseada em `MansionMapDef` (`40 × 40 px` por tile, `40 × 25` tiles = `1600 × 1000 px`), permitindo novos andares sem reescrever `MansionScene.ts`.
   - **Jardim da Mansão (`garden`):** caminhos de pedra, gramado variado, lago, canteiros de flores, árvores (carvalho e cerejeira), arbustos, estátuas, bancos, postes de iluminação e fachada da mansão com portal de entrada (`Entrar na Mansão [E]`).
   - **Térreo da Mansão (`ground_floor`):** Salão Principal (com piano, tapete, lustre e emblema central), Escritório das Maids, Biblioteca, Laboratório de IA, Cafeteria e Sala de Descanso conectados por corredores/portas e portal de retorno ao jardim.

3. **Personagem Principal do Master & Câmera (`VMVP-003`, `VMVP-004`):**
   - Entidade independente `Master` com spritesheet Chibi direcional (`public/assets/characters/spritesheets/master.png`, 48×64, animações `idle_down/up/side` e `walk_down/up/side`), movimentação `WASD`/Setas, colisão deslizante via `MansionNavGrid`, interação por proximidade (`E` / `Espaço`) e persistência de `{ mapId, x, y, facing }` em `settings.json` (`mansion.masterPosition`).
   - Dois modos de câmera: **Vinculada** (`startFollow` suave) e **Livre** (`IJKL` / arraste com botão direito/meio), alternados pela tecla **`Y`** sem reiniciar a cena nem perder posição, com preferência persistida (`mansion.cameraMode`) e zoom (`0.55x`–`2.2x`).

4. **Pipeline Artístico e Substituição de Recursos (`VMVP-008` a `VMVP-010`):**
   - Especificação técnica em `docs/Arte/AI-MANSION-ART-ASSET-SPECIFICATION.md`.
   - Pipeline documentado em `docs/Arte/AI-MANSION-ASSET-PIPELINE.md`.
   - Gerador determinístico `scripts/art/generate_assets.py` (Pillow 13.0.0) + conversor de retrato VN `scripts/art/process_portrait.py`.
   - Manifesto `public/assets/manifest.json` e validador `src/renderer/visual/asset-loader.ts` (`validateSpritesheetDimensions`).
   - Retrato oficial da Hermes (`public/assets/characters/portraits/hermes/idle.png`, `1024 × 1536 px` RGBA transparente, `48.5%` alfa) integrado ao `CharacterPortrait.tsx` e `database.ts`.

5. **Mecânicas Ambientais Prioritárias (`VMVP-011`):**
   - Ciclo dia/noite com controle no HUD (`☀️ Dia` / `🌙 Noite`), iluminação aditiva (`light-glow.png`) nos postes do jardim e salas internas, partículas ambientais (`particles.png`), efeitos sonoros (`step.wav`, `click.wav`, `door.wav`, `chime.wav`) e áudio ambiente opcional (`garden.wav`, `interior.wav`) com botão de mudo.

---

## 3. Evidências de Validação

| Verificação | Resultado | Evidência |
|---|---|---|
| TypeScript (`typecheck`) | **Aprovado (0 erros)** | `tsconfig.shared.json`, `tsconfig.main.json`, `tsconfig.renderer.json` |
| ESLint (`lint`) | **Aprovado (0 warnings)** | `eslint "src/**/*.{ts,tsx}" --max-warnings 0` |
| Testes Vitest (`vitest run`) | **18 arquivos / 124 testes aprovados** | Inclui `visual-mvp.test.ts` (3/3), `block-e.test.ts` (4/4), Bloco G (`event-bus`, `heartbeat-monitor`, `dedup-manager`, `state-recovery`) |
| Build de Produção (`npm run build`) | **Aprovado** | `dist/main/index.js`, `dist/main/preload.js`, `dist/main/adapter-worker.js`, `dist/renderer/` |
| Electron GUI Real (Playwright) | **Aprovado (0 erros de console/página)** | `01-garden-day.png`, `02-garden-free-cam.png`, `03-garden-night.png`, `04-interior-ground-floor.png`, `05-vn-hermes.png` |
| Persistência após reinício Electron | **Aprovado** | Reabertura preservou mapa ativo `Térreo da Mansão` via `settings.json` |
| Hermes Gateway ao vivo (`127.0.0.1:8642`) | **Não executada nesta sessão (serviço desligado)** | `http://127.0.0.1:8642/health` indisponível no host; VN exibe estado honesto `(desconectado)`. Integração real já comprovada nos relatórios dos Blocos F e H (`Hermes Agent v0.23.4`). |

---

## 4. Critérios de Aceitação (1–15)

1. Electron inicia sem erros: **Atendido**.
2. Jardim externo explorável: **Atendido** (`01-garden-day.png`).
3. Interior de pelo menos um andar explorável: **Atendido** (`04-interior-ground-floor.png`).
4. Master caminha e colide com obstáculos: **Atendido**.
5. Posição do Master persistida após reinício: **Atendido**.
6. Câmera livre funciona: **Atendido** (`03-garden-night.png` / HUD `Livre [Y]`).
7. Câmera vinculada funciona: **Atendido** (`02-garden-free-cam.png` / HUD `Vinculada [Y]`).
8. Tecla `Y` alterna os dois modos: **Atendido**.
9. Personagem de IA associada a agente real: **Atendido** (`Hermes` associada a `hermes` / `HermesAdapter`; serviço local desligado nesta sessão, estado `desconectado` exibido honestamente).
10. Visual Novel abre e permite conversa real: **Atendido** (`05-vn-hermes.png`; envio real validado nos Blocos F e H quando gateway ativo).
11. Estado visual da IA acompanha eventos reais: **Atendido** (`useMansionStore.ts` + `MansionScene.ts` + `HUD.tsx`).
12. Especificação técnica documentada: **Atendido** (`docs/Arte/AI-MANSION-ART-ASSET-SPECIFICATION.md`).
13. Primeiros recursos gráficos organizados e integrados: **Atendido** (`public/assets/` + `manifest.json`).
14. Build, testes e validação visual Electron aprovados: **Atendido**.
15. Capturas de tela demonstram jardim, interior, movimentação, câmera e conversa: **Atendido** (diretório `scratch/` da sessão).
