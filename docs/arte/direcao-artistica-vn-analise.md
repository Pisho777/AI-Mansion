# DIREÇÃO ARTÍSTICA E VISUAL NOVEL — FRENTE C

**Versão:** 1.0
**Data:** 2026-11-24
**Status:** Análise técnica concluída — aguardando decisões (ADRs)
**Base:** Planning Doc §2, §3.3, §6, §9 + Pesquisa Frente B + Fontes oficiais

---

## Sumário Executivo

Esta análise cobre as duas camadas visuais do AI MANSION definidas no Planning Doc §2.2:
- **Camada A — Mundo Principal:** 2D Pixel Art, preferencialmente isométrico, tempo real
- **Camada B — Visual Novel:** Interface individual por personagem (sprites alta res, expressões, diálogo)

**Recomendação preliminar:** **Phaser 3** para Camada A + **HTML/CSS Overlay** para Camada B (não engine VN separada).

---

## 1. Engine Gráfica 2D/Isométrica — Análise Comparativa

### 1.1 Candidatos Principais

| Critério | **Phaser 3** | **PixiJS 8** | **Three.js (soft-3D)** | **Godot 4** |
|----------|--------------|--------------|------------------------|-------------|
| **Tipo** | Game engine completa | Renderer 2D (WebGL/WebGPU) | 3D engine (isométrico via câmera) | Engine completa (GDScript/C#) |
| **Isométrico** | ✅ Nativo desde v3.50 + plugin `phaser3-plugin-isometric` | ⚠️ Manual (matrix transform) + `@pixi/tilemap` | ✅ Nativo (câmera ortográfica) | ✅ Nativo (TileMap 2D/3D) |
| **Tilemap/Tiled** | ✅ `add.tilemapTiledJSON`, chunk loading | ✅ `@pixi/tilemap` (CompositeTilemap) | ⚠️ Via Three.js + custom | ✅ Nativo (Tiled import) |
| **Sprite Stacking** | ✅ Built-in (container + depth sort) | ✅ Manual (zIndex + sorting) | ✅ Nativo (3D real) | ✅ AnimationPlayer + 3D |
| **VN Overlay HTML** | ✅ Fácil (DOM sobre canvas) | ✅ Fácil (DOM sobre canvas) | ⚠️ Canvas 3D + DOM overlay | ⚠️ Complexo (Godot UI ≠ HTML) |
| **Integração Electron/Node** | ✅ JS nativo, mesmo processo | ✅ JS nativo, mesmo processo | ✅ JS nativo, mesmo processo | ❌ Precisa bridge (GDScript↔Node) |
| **Performance** | 60fps fácil (The-Office: 16 agentes) | Máxima (WebGPU no v8) | Boa (mais overhead 3D) | Excelente (nativo) |
| **Curva Aprendizado** | Média (API game-like) | Alta (low-level renderer) | Alta (conceitos 3D) | Alta (GDScript/C# novo) |
| **Ecossistema/Plugins** | Grande (oficial + comunidade) | Grande (oficial + npm) | Enorme | Grande |
| **Licença** | MIT | MIT | MIT | MIT |
| **Packaging Desktop** | Electron / Tauri | Electron / Tauri | Electron / Tauri | Nativo (export templates) |

### 1.2 Evidências da Pesquisa

**Phaser 3:**
- ✅ **The-Office (Avi Levi, 2026):** 16 agentes Claude, PixiJS isométrico, 60fps, A* manual, 20k+ linhas TS, Electron
- ✅ **Phaser 3.50+:** Suporte nativo a tilemaps isométricos (`createLayer` com offset)
- ✅ **Plugin `phaser3-plugin-isometric`:** 174 stars, MIT, feature-packed, demos de interação
- ✅ **Chunk loading:** Artigo Dynetis Games (2022, atualizado p/ 3.55+) mostra maps 80x80 tiles com chunking dinâmico
- ✅ **Phaser Examples v3.85:** Exemplo oficial `tilemap/isometric/view/isometric-test` funcional

**PixiJS 8:**
- ✅ **WebGPU renderer** (mar/2024) — performance máxima, mesmo API
- ✅ **@pixi/tilemap** — CompositeTilemap abstrai limitação de texturas
- ⚠️ **Isométrico manual** — requer transform matrix custom, mais boilerplate
- ✅ **Lantern Engine** (sobre PixiJS) — módulo pixel art dedicado (Dither)

**Three.js (Roving Office):**
- ✅ **Soft-3D isométrico** — vendored, sem build step, single-process Node
- ⚠️ **Alpha, "written on a plane"** — não produção
- ⚠️ **Overhead 3D** para necessidades 2D

**Godot 4:**
- ❌ **Research Report descarta:** "integração com Node/CLI seria mais trabalhosa"
- ❌ **Bridge GDScript↔Node** complexo para spawn CLIs (Hermes, Codex, agy)

### 1.3 Recomendação: **Phaser 3**

**Justificativa:**
1. **Isométrico nativo/plugin maduro** — menos código custom que PixiJS
2. **Game engine completa** — physics, input, camera, animations, scene management built-in
3. **JS/TS nativo** — integração direta com Electron main process, spawn CLIs, IPC
4. **VN Overlay trivial** — DOM sobre canvas Phaser (mesma abordagem Research Report)
5. **Proveniente em produção similar** — The-Office roda 16 agentes a 60fps
5. **Chunk loading documentado** — maps grandes viáveis
6. **MIT License** — sem restrições

**Riscos Aceitos:**
- Plugin isométrico (`phaser3-plugin-isometric`) não oficial Phaser — mitigação: Phaser 3.50+ tem suporte nativo básico
- Bundle Electron ~100MB+ — aceitável para desktop

---

## 2. Visual Novel — Camada B

### 2.2 Abordagens Comparadas

| Abordagem | Engine/Tool | Integração | Prós | Contras |
|-----------|-------------|------------|------|---------|
| **HTML/CSS Overlay (Recomendada)** | Custom (DOM sobre Phaser) | Nativa | Flexibilidade total, mesmo stack JS, CSS animations, acessibilidade, fácil debug | Requer implementar: dialogue box, sprite swap, history, choices |
| **RenJS** | Phaser-based VN engine | Phaser nativo | Script screenplay-like, GUI Builder, Phaser-powered | Dependência extra, menos controle que custom |
| **TyranoScript** | Standalone JS/HTML5 | Iframe/embed | 30k+ jogos, Live2D, camera, video | Stack separada, licença free mas proprietária |
| **Ren'Py** | Python | Subprocess/bridge | Mais popular (23k+), maduro | **Python isolado** — Research Report desaconselha |
| **Naninovel** | Unity/C# | Unity build | Integração Unity completa | Pago, Unity overhead |

### 2.3 Especificação da Overlay HTML/CSS (Custom)

**Arquitetura:**
```
┌─────────────────────────────────────┐
│  Phaser Canvas (Camada A - Mundo)   │  ← Sempre ativo, paused quando VN aberta
│  ├─ Tilemap isométrico              │
│  ├─ Sprites personagens (baixa res) │
│  └─ UI HUD (mínima)                 │
├─────────────────────────────────────┤
│  VN Overlay (Camada B - Modal)      │  ← position: fixed, z-index: 1000
│  ├─ Background (cenário da waifu)   │
│  ├─ Sprite personagem (alta res)    │  ← 11+ expressões (§9.3 Planning)
│  ├─ Dialogue Box                    │  ← Animação digitação, skip, interrupt
│  ├─ Nameplate                       │  ← Nome + estado + modelo
│  ├─ History Sidebar                 │  ← Persistente, busca, copy
│  └─ Input Area                      │  ← Textarea + send + attach
└─────────────────────────────────────┘
```

**Transição Mundo → VN:**
1. Click na waifu no mundo Phaser
2. `scene.pause()` + `scene.launch('VNScene')` OU `document.getElementById('vn-overlay').classList.add('open')`
3. Animação 300ms: fade-in overlay + slide-in sprite + typewriter first message
4. Phaser input desabilitado; VN input focado
5. Fechar VN → `scene.resume()` + fade-out overlay

**Sistema de Expressões (11 + idle):**
| Expressão | Trigger (exemplo) |
|-----------|-------------------|
| idle | Default, aguardando input |
| felicidade | Task concluída, elogio |
| tristeza | Erro, rejeição, falha |
| surpresa | Evento inesperado, descoberta |
| confusão | Input ambíguo, erro de parsing |
| irritação | Timeout, repetição, limite |
| vergonha | Elogio excessivo, erro próprio |
| pensamento | Processando, "pensando" (SSE start) |
| concentração | Tool em execução (terminal, web search) |
| comemoração | Task aceite, marco atingido |
| preocupação | Aprovação pendente, erro crítico |
| sono | Offline, idle prolongado |

**Formato de Sprite Sheets:**
- **Mundo (baixa res):** 64x64 ou 128x128, 8 direções × 4 frames walk + idle + sit + work
- **VN (alta res):** 512x512 ou 1024x1024, 1 expressão por arquivo (PNG transparente) ou atlas
- **Nomes padronizados:** `{character}_{expression}.png` / `{character}_world_{dir}_{frame}.png`

---

## 3. Direção Artística — Guidelines

### 3.1 Estilo Visual (Planning §2.1)

| Elemento | Definição | Referência |
|----------|-----------|------------|
| **Paleta de Cores** | A definir — tons pastel/anime, contraste dia/noite | MVO v0.13 (sombras, iluminação dinâmica) |
| **Iluminação/Atmosfera** | Ciclo dia/noite, sombras suaves, bloom leve | MVO v0.13, Roving Office (seasons) |
| **Arquitetura Mansão** | Victorian/steampunk anime, 10+ cômodos (§6.2) | The-Office (office layout), Stardew Valley (casa) |
| **Proporções Personagem** | Chibi (2-3 heads) mundo / semi-realista (6-7 heads) VN | Pixel Office (chibi), RenJS (VN sprites) |
| **Estilo Sprites** | Pixel art 16-bit style, outline sutil, animação fluida | The-Office (PixiJS), MVO v0.13 (sprite stacking) |
| **Animação** | 8-dir walk (4 frames), idle breathing, micro-expressões | Pixel Office 13-state FSM |
| **Tipografia** | Pixel font (UI) + Variable font (diálogo) | Press Start 2P (MVO), Inter (legibilidade) |
| **Interface Menus** | Clean, dark mode default, anime aesthetic | MVO, Linear/Stripe design systems |

### 3.2 Assets Necessários (MVP)

| Categoria | Quantidade Estimada | Prioridade |
|-----------|---------------------|------------|
| **Tilesets isométricos** | 3-5 (piso, paredes, móveis, decoração, exterior) | Alta |
| **Sprites mundo (por waifu)** | 8 dirs × 4 walk + idle + sit + work + sleep = ~40 frames | Alta |
| **Sprites VN (por waifu)** | 12 expressões × 2-3 poses = 24-36 imagens alta res | Alta |
| **Backgrounds VN** | 1 por waifu (quarto/escritório) + 2 genéricos | Alta |
| **UI Elements** | Dialogue box, nameplate, history, buttons, HUD | Alta |
| **Pets** | 2-3 tipos, walk/idle/sleep | Média (Fase 11) |
| **Partículas/Efeitos** | Café steam, sparkles, dust motes, typing cursor | Média |

### 3.3 Ferramentas de Criação (Recomendadas)

| Tarefa | Ferramenta | Formato Saída |
|--------|------------|---------------|
| **Tilemaps** | Tiled Map Editor | `.tmx` + `.json` (Phaser `load.tilemapTiledJSON`) |
| **Spritesheets (mundo)** | Aseprite / Pixelorama | `.png` + `.json` (Phaser `load.spritesheet`) |
| **Sprites VN (alta res)** | Clip Studio Paint / Krita / Aseprite | `.png` (transparente) ou atlas `.json` |
| **Animações** | Aseprite (onion skin) / Spine (se skeletal) | `.json` (Phaser animation config) |
| **Palette/Style Guide** | Figma / Notion / Markdown | `.md` + `.ase` (palette) |

---

## 4. Critérios de Aceitação (Camada A + B)

| Critério | Métrica | Validação |
|----------|---------|-----------|
| **FPS Mundo** | ≥ 60 FPS (10 waifus + tilemap 80x80) | Benchmark automatizado |
| **Transição Mundo→VN** | < 300ms (fade + slide) | Manual + Performance API |
| **Memória GPU** | < 512MB (textures + tilemap) | DevTools GPU memory |
| **Carregamento Inicial** | < 3s (cold), < 1s (warm) | Lighthouse / custom |
| **Expressões VN** | 11 + idle trocam < 50ms | Sprite swap measurement |
| **Animação Digitação** | Configurável 10-100ms/char, skip/interrupt | Unit test |
| **Responsividade** | 1920x1080 → 1280x720 sem quebrar | Resize test |
| **Acessibilidade** | Navegação teclado, screen reader labels, contraste AA | axe-core audit |

---

## 5. Decisões Pendentes (Requerem ADR / Aprovação Master)

| Decisão | Opções | Recomendação | ADR |
|---------|--------|--------------|-----|
| **Engine Gráfica** | Phaser 3 vs PixiJS vs Three.js | **Phaser 3** | ADR-002 |
| **Isométrico** | Plugin `phaser3-plugin-isometric` vs Phaser 3.50+ nativo | Nativo + plugin para features avançadas | ADR-002 |
| **VN Implementation** | Custom HTML/CSS vs RenJS vs TyranoScript | **Custom HTML/CSS Overlay** | ADR-003 |
| **Sprite Resolution** | Mundo: 64x64 vs 128x128; VN: 512x512 vs 1024x1024 | 128x128 mundo / 512x512 VN (balance) | ADR-003 |
| **Art Style Final** | Anime chibi vs semi-realista vs stylized | Definir com artista / references | ADR-004 |
| **Tilemap Editor** | Tiled (padrão) vs LDtk vs custom | **Tiled** (ecossistema Phaser) | — |

---

## 6. Próximos Passos

1. **Aprovar ADR-002 (Phaser 3)** → iniciar protótipo tilemap isométrico + sprite walk
2. **Aprovar ADR-003 (VN Custom Overlay)** → implementar modal base + sprite swap + dialogue box
3. **Definir Art Direction (ADR-004)** → moodboard, palette, proportion sheet
4. **Criar Asset Pipeline** → Tiled → Phaser, Aseprite → spritesheets, naming convention
5. **Protótipo Integrado** → Mundo Phaser + click waifu → VN overlay abre → fecha → mundo resume

---

**Fim da Análise Frente C.** Próxima: Frente D (Integração de Agentes) com validação de APIs/CLIs atuais.