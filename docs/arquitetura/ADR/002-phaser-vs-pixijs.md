---
title: "Engine Gráfica 2D/Isométrica: Phaser 3 vs PixiJS"
adr-number: 002
status: accepted
date: 2026-11-24
decided-date: 2026-11-24
authors: ["Coordenadora Fase 0"]
tags: ["arquitetura", "frontend", "phaser", "pixijs", "isometric"]
related-adrs: ["001", "003", "004"]
approval:
  master: "Pisho"
  date: "2026-11-24"
  conditions: "Aprovado. Usar Phaser 3.85+ com suporte nativo a tilemaps isométricos. Plugin phaser3-plugin-isometric apenas para features avançadas. Chunk loading via cache events. Overlay VN via HTML/CSS sobre canvas."
---

## 1. Contexto e Problema

Precisamos escolher a engine gráfica para a **Camada A — Mundo Principal** (Planning Doc §2.2, §3.3, §6). Requisitos: renderização 2D isométrica pixel art, tilemaps grandes (chunk loading), sprites animados (personagens, pets), 60 FPS com 10+ entidades, integração Electron + Node/TS, overlay HTML para Visual Novel (Camada B).

---

## 2. Critérios de Decisão

| Critério | Peso | Descrição |
|----------|------|-----------|
| Suporte isométrico nativo/maduro | 5 | Tilemap isométrico, depth sorting, camera controls |
| Integração Electron + Node/TS | 5 | Mesmo processo renderer, types compartilhados, hot reload |
| Overlay HTML/CSS (VN) | 5 | DOM sobre canvas, z-index, pointer events |
| Tilemap/Tiled support | 5 | `load.tilemapTiledJSON`, chunk loading dinâmico |
| Sprite stacking / animações | 4 | Container + depth sort, spritesheets, Atlas |
| Performance (10+ agentes, 60 FPS) | 4 | Benchmark realista |
| Curva de aprendizado | 3 | Team JS/TS; Phaser = game engine API; Pixi = renderer API |
| Ecossistema plugins/comunidade | 3 | Exemplos, issues, manutenção |
| Licença | 3 | MIT ambas |

---

## 3. Alternativas Consideradas

### Alternativa A: Phaser 3 (Recomendada)

**Versão:** 3.85+ (latest 2026)

**Fontes oficiais:**
- https://phaser.io/phaser3
- https://phaser.io/examples/v3.85.0/tilemap/isometric/view/isometric-test
- https://github.com/phaserjs/phaser

**Evidências de Produção:**
- **The-Office (Avi Levi, 2026):** 16 agentes Claude, PixiJS isométrico, 60fps, A* manual, 20k+ linhas TS, Electron — *mas usa PixiJS, não Phaser*
- **Phaser 3.50+:** Suporte nativo a tilemaps isométricos (`createLayer` com offset x/y)
- **Plugin `phaser3-plugin-isometric`:** 174 stars, MIT, feature-packed, demos interação
- **Chunk loading documentado:** Dynetis Games (2022, atualizado p/ 3.55+) — maps 80x80 tiles
- **Exemplo oficial v3.85:** `tilemap/isometric/view/isometric-test` funcional

**Avaliação:**

| Critério | Nota | Evidência |
|----------|------|-----------|
| Isométrico nativo | 5 | `this.add.tilemap('map')` + `map.createLayer()` com offset isométrico nativo desde 3.50 |
| Integração Electron/Node | 5 | JS/TS nativo, mesmo bundle, `import Phaser from 'phaser'` |
| Overlay HTML | 5 | `game.canvas` + `div` overlay padrão; `pointerEvents` gerenciáveis |
| Tilemap/Tiled | 5 | `load.tilemapTiledJSON`, `createLayer`, chunk loading via cache events |
| Sprite stacking | 4 | `Phaser.GameObjects.Container` + `setDepth()` + `Phaser.GameObjects.Sprite` |
| Performance | 5 | 60fps fácil (Phaser otimizado para jogos); WebGL batch rendering |
| Curva aprendizado | 4 | API "game-like" (Scene, GameObjects, Physics, Input) — familiar para devs |
| Ecossistema | 5 | 10k+ examples, plugins oficiais, community ativa, Phaser 4 em beta (AE) |
| Licença | 5 | MIT |

**Prós:**
- **Game engine completa** — Scene management, Input, Physics (Arcade/Matter), Cameras, Tweens, Particles built-in
- **Isométrico nativo** desde 3.50 — menos código custom que PixiJS
- **Chunk loading via cache events** — padrão documentado e testado
- **Overlay HTML trivial** — mesmo padrão do Research Report
- **TypeScript first** — types oficiais incluídos (`@types/phaser` deprecated, types no pacote)
- **Phaser 4 (AE) em desenvolvimento** — futuro com AI-assisted dev, mas v3 estável

**Contras:**
- Bundle maior que PixiJS standalone (~1MB vs ~500KB gzipped) — irrelevante no Electron
- Algumas APIs legacy (v2→v3 migration) — não afeta projeto novo

---

### Alternativa B: PixiJS 8 (v8.3+ 2026)

**Versão:** 8.x (WebGPU renderer lançado mar/2024)

**Fontes oficiais:**
- https://pixijs.com/8.x/guides
- https://pixijs.com/blog/pixi-v8-launches
- https://userland.pixi.io/tilemap/docs/
- https://github.com/pixijs/pixijs

**Evidências de Produção:**
- **The-Office (Avi Levi, 2026):** Usa PixiJS isométrico + A* manual, 16 agentes, 60fps, Electron
- **Lantern Engine** (sobre PixiJS) — módulo pixel art dedicado (Dither)
- **@pixi/tilemap** — CompositeTilemap abstrai limitação de texturas

**Avaliação:**

| Critério | Nota | Evidência |
|----------|------|-----------|
| Isométrico nativo | 2 | **Manual**: matrix transform + custom camera; `@pixi/tilemap` suporta mas isométrico não nativo |
| Integração Electron/Node | 5 | JS/TS nativo, mesmo bundle |
| Overlay HTML | 5 | `app.canvas` + `div` overlay; mesmo padrão |
| Tilemap/Tiled | 3 | `@pixi/tilemap` carrega Tiled JSON mas isométrico requer custom logic |
| Sprite stacking | 4 | `Container` + `zIndex` + `sortableChildren`; manual depth sort |
| Performance | 5 | **Máxima** — WebGPU + WebGL fallback, batch rendering otimizado |
| Curva aprendizado | 2 | **Renderer low-level** — tudo manual: input, camera, physics, scene graph |
| Ecossistema | 4 | Plugins oficiais (@pixi/tilemap, @pixi/spine, etc.), community ativa |
| Licença | 5 | MIT |

**Prós:**
- Performance máxima (WebGPU, batch rendering)
- Controle total sobre render pipeline
- Menor bundle (~500KB gzipped)
- The-Office prova viabilidade isométrica + agentes

**Contras:**
- **Isométrico manual** — camera, depth sort, tile picking, pathfinding integration = código custom significativo
- **Não é game engine** — precisa implementar: Scene manager, Input system, Camera controls, Physics, Tweening, Particle system
- **Boilerplate alto** — ~3-5x mais código para features equivalentes ao Phaser
- Team teria que construir "mini-engine" sobre PixiJS

---

### Alternativa C: Three.js (Soft-3D Isométrico) — Descartada

Usado pelo Roving Office. Overhead 3D desnecessário para necessidades 2D. Camera ortográfica + sprites 3D = complexidade extra. **Descartada.**

---

## 4. Decisão

**Alternativa escolhida: Phaser 3**

**Justificativa:**
O **critério decisivo** é **isométrico nativo + game engine completa**. Phaser 3.50+ oferece tilemap isométrico out-of-the-box, chunk loading via cache events, camera controls, input, physics — tudo que precisamos "de graça". PixiJS exigiria reimplementar ~50% de uma game engine (scene, camera, input, physics, tweens) antes de começar o jogo propriamente dito.

The-Office usa PixiJS mas com **A* manual e camera custom** — eles *construíram* a engine sobre PixiJS. Phaser já *é* a engine.

Overlay HTML para VN (Camada B) funciona identicamente em ambos (DOM sobre canvas).

---

## 5. Consequências

### Positivas
- Desenvolvimento acelerado: foco em lógica de jogo, não engine
- Isométrico chunk loading nativo → maps grandes (mansão + jardim)
- Camera controls built-in (zoom, pan, smoothed key control)
- Physics (Arcade) para colisão personagens/paredes
- Tween system para animações suaves (movimento, transições)
- TypeScript types incluídos no pacote

### Negativas / Trade-offs Aceitos
- Bundle ~1MB gzipped (vs 500KB PixiJS) — irrelevante no Electron
- Phaser 4 (AE) em beta — v3 é LTS estável; migração futura planejada

### Riscos Residuais
| Risco | Mitigação |
|-------|-----------|
| Plugin isométrico `phaser3-plugin-isometric` não oficial | Phaser 3.50+ nativo cobre 90%; plugin só para features avançadas (sprite stacking helpers) |
| Performance com 20+ sprites animados | Object pooling, texture atlases, `setVisible(false)` off-screen |
| Migration Phaser 3→4 futura | Isolar Phaser-specific code em `PhaserScene` wrappers; types compartilhados |

---

## 6. Plano de Implementação

- [ ] `npm i phaser@latest`
- [ ] Criar `MansionScene` extends `Phaser.Scene`
- [ ] Configurar tilemap isométrico Tiled → `load.tilemapTiledJSON`
- [ ] Implementar chunk loading via `cache.tilemap.events.on('add', ...)`
- [ ] Camera: `Phaser.Cameras.Controls.SmoothedKeyControl`
- [ ] Personagens: `Container` + `Sprite` + `Animation` + `setDepth()`
- [ ] Pathfinding: A* manual (grid isométrico) ou `phaser3-plugin-isometric` pathfinder
- [ ] VN Overlay: `div#vn-overlay` sobre `game.canvas` + `pointer-events` management

---

## 7. Referências

- [Phaser 3.85 Isometric Example](https://phaser.io/examples/v3.85.0/tilemap/isometric/view/isometric-test)
- [Phaser 3.50 Isometric Tilemaps News](https://phaser.io/news/2020/07/creating-an-isometric-view-in-phaser-3)
- [Dynetis Games - Big Isometric Maps](https://www.dynetisgames.com/2022/06/09/update-how-to-manage-big-isometric-maps-with-phaser-3-5/)
- [phaser3-plugin-isometric](https://github.com/sebashwa/phaser3-plugin-isometric)
- [The-Office Case Study](https://www.avilevi.co.il/en/projects/the-office/)
- [PixiJS v8 Launch](https://pixijs.com/blog/pixi-v8-launches)
- [PixiJS Tilemap Docs](https://userland.pixi.io/tilemap/docs/)

---

## 8. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master |  |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |