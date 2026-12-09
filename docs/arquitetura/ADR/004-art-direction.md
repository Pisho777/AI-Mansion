---
title: "Direção Artística: Estilo Visual, Proporções e Pipeline de Assets"
adr-number: 004
status: accepted
date: 2026-11-24
decided-date: 2026-11-27
authors: ["Coordenadora Fase 0"]
tags: ["arte", "direcao-artistica", "pixel-art", "isometric", "vn"]
related-adrs: ["002", "003"]
approval:
  master: "Pisho"
  date: "2026-11-27"
  conditions: "Aprovado. Identidade visual híbrida: Mundo = Chibi Pixel Art isométrico (2.5 heads); VN = Anime semi-realista (6-7 heads); Atmosfera = Fantasia elegante. Refinamentos técnicos pendentes (dimensões sprites, resoluções VN, escalonamento, animações, metadados, guias por personagem). Princípio de consistência operacional: animações respeitam estados reais dos agentes; comportamentos simulados não confundidos com atividades operacionais."
---

## 1. Contexto e Problema

O Planning Doc §2.1 lista 9 itens de identidade visual a definir. §2.2 define duas camadas com requisitos diferentes:
- **Camada A (Mundo):** Pixel art isométrica, sprites baixa resolução, animações walk/idle/work/sleep
- **Camada B (VN):** Sprites alta resolução, 11+ expressões, poses, backgrounds

Precisamos definir: paleta, proporções, estilo sprites, pipeline assets, convenções de naming.

---

## 2. Decisões de Direção Artística

### 2.1 Estilo Geral: "Anime Pixel Art" (Chibi Mundo / Semi-realista VN)

| Camada | Estilo | Referências |
|--------|--------|-------------|
| **Mundo (Camada A)** | **Chibi pixel art** — 2.5-3 heads, corpo simplificado, outline sutil (1px), paleta limitada (16-32 cores/base) | The-Office sprites, Pixel Office NPCs, Stardew Valley characters |
| **VN (Camada B)** | **Semi-realista anime** — 6-7 heads, olhos expressivos, shading cell-shaded, outline variável | RenJS sprites, TyranoScript demos, visual novel standards |

**Rationale:** Diferenciação clara de função. Mundo = gameplay/overview (legibilidade em zoom out). VN = intimidade/emoção (detalhe facial).

---

### 2.2 Paleta de Cores

#### Paleta Base (Sistema de Design)

```css
/* CSS Variables para theming */
:root {
  /* Primary - Anime aesthetic */
  --color-primary: #7C5CFF;       /* Roxo mágico/tech */
  --color-primary-dark: #5A3FD6;
  --color-primary-light: #A78BFF;
  
  /* Secondary - Warm/Comfort */
  --color-secondary: #FFB86B;     /* Laranja pôr-do-sol */
  --color-secondary-dark: #E89542;
  
  /* Accent - Character specific (definido por waifu) */
  --color-accent-hermes: #FF6B9D;  /* Rosa maid */
  --color-accent-codex: #4ECDC4;   /* Teal código */
  --color-accent-antigravity: #FFD93D; /* Amarelo energia */
  --color-accent-local: #6BCB77;   /* Verde local/natureza */
  
  /* Neutros - Dark mode default */
  --color-bg-primary: #1A1A2E;    /* Azul noite profundo */
  --color-bg-secondary: #16213E;  /* Azul médio */
  --color-bg-tertiary: #0F0F23;   /* Quase preto */
  --color-surface: #1F1F3A;       /* Cards/painéis */
  --color-border: #2D2D5E;        /* Bordas sutis */
  
  /* Texto */
  --color-text-primary: #F0F0F5;  /* Branco suave */
  --color-text-secondary: #A0A0B8; /* Cinza azulado */
  --color-text-muted: #6E6E8C;    /* Muted */
  
  /* Estados */
  --color-success: #4ADE80;
  --color-warning: #FBBF24;
  --color-error: #F87171;
  --color-info: #60A5FA;
  
  /* Sombras/Iluminação (dia/noite) */
  --shadow-day: 0 4px 20px rgba(255, 200, 150, 0.15);
  --shadow-night: 0 4px 30px rgba(0, 0, 30, 0.5);
  --glow-magic: 0 0 30px rgba(124, 92, 255, 0.4);
}
```

#### Paleta Pixel Art (Mundo — 16 cores base + ramps)

| Índice | Hex | Uso |
|--------|-----|-----|
| 0 | #0D0D1A | Outline mais escuro / fundo noite |
| 1 | #1A1A2E | Background principal |
| 2 | #2D2D5E | Bordas UI / sombras médias |
| 3 | #4A4A7A | Sombras claras |
| 4 | #6E6E8C | Texto muted / detalhes sutis |
| 5 | #A0A0B8 | Texto secondary |
| 6 | #D0D0E8 | Highlights UI |
| 7 | #F0F0F5 | Texto primary / highlights fortes |
| 8 | #FF6B9D | Accent Hermes (rosa) |
| 9 | #4ECDC4 | Accent Codex (teal) |
| 10 | #FFD93D | Accent Antigravity (amarelo) |
| 11 | #6BCB77 | Accent Local (verde) |
| 12 | #FFB86B | Secondary (laranja) |
| 13 | #7C5CFF | Primary (roxo) |
| 14 | #F87171 | Error/perigo |
| 15 | #4ADE80 | Success/verde |

---

### 2.3 Proporções e Resoluções

#### Mundo (Camada A) — Pixel Art Isométrica

| Asset | Resolução | Formato | Detalhes |
|-------|-----------|---------|----------|
| **Tile base** | 64×32 px (isométrico 2:1) | PNG | Tiled standard; tileset 256×256 ou 512×512 |
| **Personagem (sprite sheet)** | 64×128 px por frame (2× tile height) | PNG + JSON | 8 direções × 4 frames walk + idle (1) + sit (2) + work (3) + sleep (2) = ~40 frames |
| **Pets** | 32×64 px | PNG | Walk (4) + idle (2) + sleep (2) |
| **Móveis/Objetos** | 64×64 a 128×128 | PNG | Isométrico; depth sort por Y |
| **Partículas** | 16×16 a 32×32 | PNG | Café steam, sparkles, dust |

**Proporção Personagem Mundo:** 2.5 heads (chibi)
- Cabeça: ~24px altura
- Corpo: ~40px
- Total: ~64px altura (2 tiles isométricos)
- Largura: ~32px (1 tile)

#### VN (Camada B) — Alta Resolução

| Asset | Resolução | Formato | Detalhes |
|-------|-----------|---------|----------|
| **Sprite personagem (expressão)** | 512×512 px (quadrado) | PNG transparente | Centralizado; safe area 448×448 |
| **Pose completa (body)** | 512×1024 px | PNG | Opcional; para poses dramáticas |
| **Background VN** | 1920×1080 px (16:9) | PNG/JPG | Quarto/escritório da waifu; parallax leve |
| **UI Elements** | Vetor (SVG) ou 2x/3x | SVG/PNG | Dialogue box, nameplate, buttons |

**Proporção Personagem VN:** 6.5 heads (semi-realista anime)
- Safe area facial: olhos na linha 1/3 superior
- Espaço para nameplate acima da cabeça

---

### 2.4 Animações

#### Mundo (Sprite Sheets)

| Animação | Frames | Duração | Loop | Direções |
|----------|--------|---------|------|----------|
| Idle (breathing) | 4 | 2.0s | ✅ | 1 (frente) / 8 dirs |
| Walk | 4 | 0.5s | ✅ | 8 (iso dirs) |
| Sit → Idle | 3 | 0.3s | ❌ | 4 (frente/lados/costas) |
| Sit (working) | 2 | 1.5s | ✅ | 4 |
| Work (typing) | 4 | 0.8s | ✅ | 4 |
| Sleep (bed) | 4 | 3.0s | ✅ | 1 (deitado) |
| Drink coffee | 6 | 2.0s | ❌ | 1 |
| Pet interaction | 4 | 1.5s | ❌ | 1 |

**Technical:** Phaser `anims.create({ key: 'hermes-walk', frames: ..., frameRate: 8, repeat: -1 })`

#### VN (Transições)

| Transição | Duração | Easing |
|-----------|---------|--------|
| Expression swap | 150ms | `ease-out` (opacity cross-fade) |
| Pose change | 300ms | `ease-in-out` (slide + fade) |
| Enter VN | 300ms | `ease-out` (fade overlay + slide sprite) |
| Exit VN | 250ms | `ease-in` (fade overlay) |
| Typing char | 30-80ms/char | Linear (configurável) |
| Message appear | 200ms | `ease-out` (slide up + fade) |

---

### 2.5 Pipeline de Assets e Convenções

#### Estrutura de Pastas

```
/assets/
  /sprites/
    /world/                    # Camada A - baixa res
      /hermes/
        hermes_walk_atlas.png
        hermes_walk_atlas.json
        hermes_idle_atlas.png
        ...
      /codex/
      /antigravity/
      /local-llm/
      /pets/
      /common/                 # NPCs genéricos, pets
    /vn/                       # Camada B - alta res
      /hermes/
        expressions/
          idle.png
          happiness.png
          ...
        poses/
          neutral.png
          thinking.png
          ...
      /codex/
      ...
  /tilesets/
    mansion_interior.png
    mansion_interior.json      # Tiled export
    mansion_exterior.png
    mansion_exterior.json
    garden.png
    garden.json
  /backgrounds/
    vn_hermes_room.png
    vn_codex_lab.png
    vn_default.png
  /ui/
    /icons/                    # SVG otimizados
    /dialogue-box/
      box.png
      box_9slice.json          # 9-slice scaling
    /nameplate/
    /buttons/
  /particles/
    steam.png
    sparkle.png
    dust.png
```

#### Naming Convention

```
# Mundo (snake_case, lower)
{character}_{animation}_{direction}_{frame}.png
# Ex: hermes_walk_se_03.png
# Atlas JSON: hermes_walk_atlas.json

# VN (kebab-case, lower)
{character}-{expression}.png
# Ex: hermes-happiness.png
{character}-pose-{pose-name}.png
# Ex: hermes-pose-thinking.png

# Backgrounds
vn-bg-{character}-{room}.png
# Ex: vn-bg-hermes-office.png

# Tilesets
tileset-{area}.png
# Ex: tileset-mansion-interior.png
```

#### Ferramentas de Criação

| Tarefa | Ferramenta Primária | Alternativa | Output |
|--------|---------------------|-------------|--------|
| Tilemaps | **Tiled Map Editor** | LDtk | `.tmx` + `.json` (Phaser `load.tilemapTiledJSON`) |
| Spritesheets (mundo) | **Aseprite** | Pixelorama / Piskel | `.png` + `.json` (Phaser `load.spritesheet` + `anims`) |
| Sprites VN (alta res) | **Clip Studio Paint** / Krita | Aseprite (para pixel art style) | `.png` transparente |
| Animações | **Aseprite** (onion skin) | Spine (se skeletal) | `.json` (Phaser anim config) |
| Palette/Style Guide | **Figma** / Notion / `.ase` (Aseprite palette) | — | `.md` + `.ase` |
| UI Vetores | **Figma** | Inkscape | `.svg` (otimizado SVGO) |

#### Validação Automática (CI)

```yaml
# .github/workflows/assets-check.yml
- name: Check sprite dimensions
  run: |
    # Verificar se todos sprites mundo são 64x128/frame
    # Verificar se sprites VN são 512x512
    # Verificar naming convention
    # Verificar se atlases JSON válidos
```

---

## 3. Decisões Pendentes (Requerem Aprovação Master / Artista)

| Decisão | Opções | Recomendação |
|---------|--------|--------------|
| **Paleta final** | Acima proposta vs custom | Aprovar paleta base; accents por waifu definidos com artista |
| **Resolução VN** | 512×512 vs 1024×1024 | 512×512 (performance + tamanho); 1024 se 4K display target |
| **Proporção Mundo** | 2.5 heads (chibi) vs 3 heads | 2.5 heads (mais fofo, legível em zoom out) |
| **Outline style** | 1px preto vs colorido vs none | 1px colorido (tom mais escuro da cor base) — estilo anime pixel |
| **Shading VN** | Cell-shaded (hard) vs soft gradient | Cell-shaded (estilo anime) + rim light sutil |
| **Backgrounds VN** | 1 por waifu + 2 genéricos vs 1 por cômodo | 1 por waifu (quarto/escritório) + 2 genéricos (sala, jardim) |

---

## 4. Referências Visuais (Moodboard)

| Referência | O que extrair |
|------------|---------------|
| **The-Office (Avi Levi)** | Chibi proportions, isometric movement, sprite stacking |
| **Pixel Office (VS Code)** | 13-state FSM, radiant AI routines, office pets |
| **Stardew Valley** | Chibi pixel art, 8-dir walk, tool animations |
| **RenJS Demo Sprites** | VN expression variety, pose variety, transparent PNGs |
| **Atelier Ryza / Atelier Sophie** | Anime semi-realista shading, rim light, eye detail |
| **MVO v0.13** | Sprite stacking 3D, day/night lighting, shadows |

---

## 5. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master | Pisho | 2026-11-27 | ✅ **Aprovada** — Identidade visual híbrida: Mundo = Chibi Pixel Art isométrico (2.5 heads); VN = Anime semi-realista (6-7 heads); Atmosfera = Fantasia elegante. Refinamentos técnicos pendentes. Princípio de consistência operacional mantido. |
| Artista (se houver) |  |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |

---

## 6. Revisão Arquitetural (06/12/2026): Renderização Nativa 1:1 como Padrão no Godot 4.7

> **Status:** Implementado no cliente Godot 4.7 (`godot/`); projeto original Electron/Phaser (`src/`) preservado integralmente.

### Contexto da Revisão

Na implementação inicial do protótipo Godot 4.7 (descrita no ADR-010 e consolidada antes desta revisão), o `SubViewportContainer` aplicava `stretch_shrink = 3` com `SubViewport` travado em resolução interna reduzida (`426×240`) e filtro `NEAREST`. Com a evolução do mundo 3D para texturas pintadas de alta resolução (`512×512` em jardim, pedra e vegetação), iluminação Forward+ (glow, SSAO, sombras direcionais e pontuais) e múltiplas estações de trabalho / construtor 3D, a redução interna obrigatória gerava serrilhado e perda de nitidez incompatíveis com o uso diário em monitores Full HD / QHD / 4K.

### Decisão Revisada (Godot 4.7)

1. **Renderização Nativa 1:1 como Padrão (`render_style = "native"`):**
   - O `SubViewport` do mundo 3D passa a operar em escala `1:1` com os pixels físicos reais da janela/monitor (`scaling_3d_scale = 1.0`, ex.: `1920×1080` em Full HD, mantendo proporções `16:9`, `16:10`, `21:9` e `4:3` sem distorção ou recorte).
   - A camada HUD/VN (`Window` com `canvas_items`, `1280×720`, `aspect="expand"`, `default_texture_filter = LINEAR`) escala tipografia e retratos independentemente sem limitar a resolução física do `SubViewport` 3D (via `NativeViewportDisplay`).
2. **Preservação Intacta dos Sprites 2D-in-3D e Assets Originais:**
   - Personagens chibi 2D (`Character2DIn3D`, `80×96` por frame) mantêm explicitamente `TEXTURE_FILTER_NEAREST` e `ALPHA_CUT_DISCARD`, preservando o contorno pixel-art nítido dentro do cenário 3D em alta definição.
   - Nenhum spritesheet ou asset original foi alterado destrutivamente.
3. **Modo Pixelado Opcional (`render_style = "pixelated"`):**
   - A estética pixelada anterior (`stretch = true`, `stretch_shrink = 3`, `TEXTURE_FILTER_NEAREST`) permanece totalmente preservada e configurável em tempo real pelo painel **Gráficos, Resolução & Tela (`[G]`)**, com fatores `2x`, `3x` e `4x`.
4. **Eixos Independentes e Persistentes (`user://graphics_settings.json`):**
   - **Estilo de renderização:** Nativo 1:1 (padrão) ou Pixelado (`2x`/`3x`/`4x`).
   - **Modo de exibição:** Janela, Janela sem Bordas ou Tela Cheia.
   - **Resolução de tela:** Nativa do monitor (padrão) ou presets multi-aspecto (`720p` até `4K`, incluindo `2560×1080` e `1280×960`).
   - **Qualidade gráfica e AA:** `Baixa`, `Média`, `Alta` (padrão) e `Ultra`, além de override opcional de MSAA 3D, sem jamais reduzir `scaling_3d_scale` abaixo de `1.0` no modo nativo.