---
title: "Visual Novel Implementation: Custom HTML/CSS Overlay vs Engine VN"
adr-number: 003
status: accepted
date: 2026-11-24
decided-date: 2026-11-24
authors: ["Coordenadora Fase 0"]
tags: ["arquitetura", "frontend", "visual-novel", "ui"]
related-adrs: ["001", "002", "004"]
approval:
  master: "Pisho"
  date: "2026-11-24"
  conditions: "Aprovado. Implementação custom HTML/CSS/TypeScript sobre Phaser canvas. Zero dependências VN externas. Acessibilidade nativa (WCAG 2.1 AA). Componentes: VNOverlay, SpriteDisplay, DialogueBox, HistoryPanel, InputArea. Expressões via CSS transition opacity 150ms."
---

## 1. Contexto e Problema

O Planning Doc §2.2 define **Camada B — Visual Novel**: ao clicar numa personagem, abre interface individual com sprites alta resolução, 11+ expressões, poses, animação de digitação, histórico, transições. §3.3 lista "Analisar frameworks de Visual Novel". Research Report §103 desaconselha Ren'Py (Python isolado) e recomenda HTML/CSS overlay sobre Phaser.

---

## 2. Critérios de Decisão

| Critério | Peso | Descrição |
|----------|------|-----------|
| Integração com Phaser/Electron | 5 | Mesmo processo, DOM sobre canvas, pointer events |
| Flexibilidade UI/UX | 5 | Anime aesthetic, custom animations, accessibility |
| Controle de sprites/expressões | 5 | 11+ expressões, poses, transições suaves |
| Histórico de conversa | 5 | Persistente, busca, copy, scroll virtualizado |
| Animação de digitação | 4 | Configurável, skip, interrupt |
| Curva de aprendizado | 3 | Team JS/TS/HTML/CSS |
| Manutenibilidade | 4 | Código próprio vs dependência externa |
| Licença | 3 | MIT/Apache/Proprietária |
| Acessibilidade (a11y) | 4 | Screen reader, teclado, contraste |

---

## 3. Alternativas Consideradas

### Alternativa A: Custom HTML/CSS Overlay (Recomendada)

**Descrição:** Modal `div` full-screen sobre `game.canvas` do Phaser, implementado em TypeScript/React/Preact/Vue ou vanilla TS. Sprites como `<img>`, dialogue box como componente, estado gerenciado por store (Zustand/Redux/Context).

**Fontes de inspiração:**
- Research Report §105: "Sobrepor um elemento HTML/CSS sobre a tela Phaser... combinar HTML/CSS, imagens e lógicas de conversa"
- RenJS arquitetura (Phaser-based, script screenplay-like) — conceitos, não código
- RenJS GUI Builder — conceitos de componentes

**Avaliação:**

| Critério | Nota | Evidência |
|----------|------|-----------|
| Integração Phaser/Electron | 5 | `div#vn-overlay` position:fixed, z-index:1000; `game.pause()`/`resume()` |
| Flexibilidade UI/UX | 5 | CSS animations, CSS variables (tema), qualquer layout |
| Sprites/expressões | 5 | `<img src={spriteMap[expression]}>` + CSS transition `opacity 150ms` |
| Histórico | 5 | Virtualized list (react-window), localStorage/IndexedDB/SQLite sync |
| Digitação | 5 | `setInterval` + `requestAnimationFrame`; config: speed, skip, interrupt |
| Curva aprendizado | 5 | Stack nativo (TS/HTML/CSS) |
| Manutenibilidade | 5 | Código próprio, zero deps VN-specific |
| Licença | 5 | Próprio (MIT) |
| Acessibilidade | 5 | Semantic HTML, ARIA labels, focus management, `prefers-reduced-motion` |

**Prós:**
- Controle total: cada pixel, cada animação, cada interaction
- Stack unificado: mesmas tools, types, lint, test do resto do app
- Acessibilidade nativa (HTML semântico)
- Hot reload (Vite) para UI development
- Zero vendor lock-in
- Fácil testar (Testing Library, Vitest)

**Contras:**
- Precisa implementar: dialogue box, sprite swapper, history, choices, typing animation
- Mas: componentes reutilizáveis, ~500 linhas TS total

---

### Alternativa B: RenJS

**Descrição:** Visual Novel engine baseada em Phaser, script tipo screenplay (YAML), GUI Builder desktop app.

**Fontes:** https://renjs.net/, https://github.com/lunafromthemoon/renjs

**Avaliação:**

| Critério | Nota | Evidência |
|----------|------|-----------|
| Integração Phaser | 4 | Baseada em Phaser, mas engine separada; integração custom |
| Flexibilidade UI | 2 | GUI Builder gera config JSON; customização limitada ao framework |
| Sprites/expressões | 4 | Suporta expressions, poses, transitions via script |
| Histórico | 3 | Built-in save/load; customização limitada |
| Digitação | 4 | Built-in typewriter |
| Curva aprendizado | 2 | Nova DSL (script YAML), arquitetura própria |
| Manutenibilidade | 2 | Dependência externa; fork se precisar customizar core |
| Licença | 4 | Free (MIT-like) |
| Acessibilidade | 1 | Canvas-based; ARIA não nativo |

**Contras:** Dependência externa, DSL própria, customização limitada, a11y fraca.

---

### Alternativa C: TyranoScript / TyranoBuilder

**Descrição:** Engine VN standalone JS/HTML5, exporta para múltiplas plataformas.

**Fontes:** https://tyranoscript.com/, https://tyranobuilder.com/

**Avaliação:** Similar ao RenJS — stack separada, DSL própria, licença free mas proprietária. **Descartada.**

---

### Alternativa D: Ren'Py (Python) — Descartada

Research Report §39: "Ren'Py não é recomendável pois é isolado em Python; melhor manter tudo em JS/HTML para flexibilidade." **Concordamos plenamente.**

---

## 4. Decisão

**Alternativa escolhida: Custom HTML/CSS Overlay (TypeScript + CSS)**

**Justificativa:**
- **Stack unificado** — mesmo TypeScript, mesmo Vite, mesmo Electron, mesmo testing
- **Controle total** — anime aesthetic exige customizações que engines VN genéricas não suportam (ex: sprite breathing animation, dynamic lighting sync com mundo, particle effects no diálogo)
- **Acessibilidade** — HTML semântico + ARIA nativo vs canvas-based engines
- **Zero vendor lock-in** — se RenJS/Tyrano abandonarem, não afetam nós
- **Escopo gerenciável** — ~5 componentes: `VNOverlay`, `SpriteDisplay`, `DialogueBox`, `HistoryPanel`, `InputArea`

---

## 5. Especificação Técnica (High-Level)

### Componentes Principais

```typescript
// shared/types/vn.ts
interface VNState {
  characterId: string;
  isOpen: boolean;
  currentExpression: Expression;
  currentPose: Pose;
  background: Background;
  history: Message[];
  isTyping: boolean;
  typingSpeed: number; // ms/char
  pendingChoices: Choice[];
}

// components/VNOverlay.tsx
// - Mount point: document.body (portal) ou #vn-root no index.html
// - Z-index: 1000 (acima de game.canvas z-index: 10)
// - Pointer events: auto (overlay) vs none (game quando fechado)

// components/SpriteDisplay.tsx
// - <img src={sprites[expression]} alt={characterName} />
// - CSS transition: opacity 150ms ease, transform 200ms
// - Preload all expressions on character select

// components/DialogueBox.tsx
// - Typewriter: useRef<charIndex>, useEffect interval
// - Skip: click → complete instantly
// - Interrupt: new message → cancel current, start new
// - ARIA: role="log", aria-live="polite"

// components/HistoryPanel.tsx
// - Virtualized list (react-window) para 10k+ messages
// - Search: filter local + SQLite query
// - Copy: Clipboard API
// - Group by date/session

// components/InputArea.tsx
// - Textarea + Enter=send, Shift+Enter=newline
// - Attach file button (future)
// - Character counter, token estimate
```

### Integração com Phaser (Mundo → VN)

```typescript
// Phaser Scene (MansionScene)
onCharacterClick(character: Character) {
  this.scene.pause(); // Para game loop, input
  this.game.canvas.style.pointerEvents = 'none';
  
  // Emit event para React/Vue store
  vnStore.open(character.id, {
    expression: 'idle',
    pose: 'neutral',
    background: character.vnBackground,
    history: await db.getHistory(character.id),
  });
}

// VN Store (Zustand/Context)
close() {
  vnStore.close();
  game.scene.resume('MansionScene');
  game.canvas.style.pointerEvents = 'auto';
}
```

### Expressões (11 + idle) — Mapeamento de Arquivos

```
/assets/sprites/vn/
  /hermes/
    idle.png
    happiness.png
    sadness.png
    surprise.png
    confusion.png
    irritation.png
    embarrassment.png
    thinking.png
    concentration.png
    celebration.png
    concern.png
    sleep.png
  /codex/
    ...
```

---

## 6. Consequências

### Positivas
- Stack 100% TypeScript/HTML/CSS — mesma toolchain
- Acessibilidade nativa (WCAG 2.1 AA viável)
- Hot reload Vite para UI iteration
- Testável com Vitest + Testing Library
- Fácil theming via CSS variables (dark/light, anime palettes)
- Zero deps externas VN

### Negativas / Trade-offs
- Implementar ~5 componentes base (~500 linhas)
- Gerenciar pointer events entre Phaser canvas e overlay

---

## 7. Referências

- Research Report §103-113 (VN Implementation)
- RenJS: https://renjs.net/ (arquitetura Phaser-based)
- RenJS GUI Builder: https://renjs.net/ (conceitos componentes)
- TyranoScript: https://tyranoscript.com/ (comparação)
- VNDB Stats: https://vndev.wiki/ (Ren'Py 23k+, Tyrano 4.7k+)

---

## 8. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master |  |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |