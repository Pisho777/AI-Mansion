# AI MANSION — Especificação Oficial de Recursos Artísticos

**Versão:** 1.0  
**Referência Arquitetural:** `docs/arquitetura/ADR/004-art-direction.md`  
**Implementação Associada:** `src/renderer/visual/character-visuals.ts`, `src/renderer/visual/asset-loader.ts`, `public/assets/manifest.json`

---

## 1. Direção Artística Geral

- **Camada A (Mundo Virtual):** Chibi Pixel Art (~2,5 cabeças de proporção), contorno escuro sutil de 1 px, leitura clara em zoom `0.55x` a `2.2x`.
- **Camada B (Visual Novel):** Anime semi-realista (6–7 cabeças de proporção), traço limpo, sombreamento suave, atmosfera de fantasia elegante.
- **Consistência Obrigatória:** Toda personagem deve manter a mesma paleta (cabelo, olhos, pele, traje, cores primária/secundária/acento) e acessórios entre o mundo 2D e o retrato da Visual Novel.

---

## 2. Chibi — Mundo Principal (Camada A)

### 2.1. Dimensões e Grade do Spritesheet

| Propriedade | Padrão Oficial |
|---|---|
| Dimensão do frame | **48 × 64 px** |
| Colunas por animação | **4 frames** |
| Linhas base obrigatórias | **11 animações** (`192 × 704 px`) |
| Linhas direcionais (Master / exploração) | **+6 animações** (`192 × 1088 px` no total) |
| Formato | **PNG com canal alpha (transparência real)** |
| Pivô | Centro inferior nos pés (`originX = 0.5`, base em `y = 60` dentro do frame; sprite posicionado com offset `-10` no container) |
| FPS recomendado | **8–12 FPS** para caminhada/corrida (`9 FPS` no loader); **3–4 FPS** para `idle` / `rest` / `sleep` |

### 2.2. Ordem das Linhas do Spritesheet

| Linha (0-based) | Nome (`key`) | Uso |
|---|---|---|
| `0` | `idle` | Repouso padrão (piscar de olhos no frame 3) |
| `1` | `walk` | Caminhada padrão (perfil direito; espelhada com `flipX` para esquerda) |
| `2` | `run` | Corrida / deslocamento rápido |
| `3` | `sit` | Sentada em cadeira ou banco |
| `4` | `work` | Trabalhando no computador / digitando |
| `5` | `talk` | Conversando / em diálogo |
| `6` | `read` | Lendo livro / pesquisando |
| `7` | `rest` | Descansando em sofá |
| `8` | `sleep` | Dormindo (horizontal com `Zzz`) |
| `9` | `drink` | Tomando café |
| `10` | `interact` | Interagindo com objeto |
| `11` *(opcional)* | `idle_down` | Idle frontal (baixo) |
| `12` *(opcional)* | `idle_up` | Idle de costas (cima) |
| `13` *(opcional)* | `idle_side` | Idle lateral (direita; espelhado para esquerda) |
| `14` *(opcional)* | `walk_down` | Caminhada frontal (baixo) |
| `15` *(opcional)* | `walk_up` | Caminhada de costas (cima) |
| `16` *(opcional)* | `walk_side` | Caminhada lateral (direita; espelhado para esquerda) |

### 2.3. Escala, Colisão e Convenção de Nomes

- **Escala na cena:** `1:1` (48×64 px em grid de 40×40 px).
- **Caixa de colisão do jogador (pés):** ~20 × 10 px centrada na base do personagem (`pad = 10` em X, `-4/+6` em Y).
- **Convenção de arquivos:** `public/assets/characters/spritesheets/<id>.png` (ex.: `master.png`, `hermes.png`).

---

## 3. Visual Novel — Retratos (Camada B)

### 3.1. Dimensões e Enquadramento

| Propriedade | Padrão Oficial |
|---|---|
| Resolução de referência (runtime) | **1024 × 1536 px** (proporção **2:3**) |
| Fonte artística recomendada | **2048 × 3072 px** (proporção **2:3**) |
| Formato | **PNG com fundo transparente** (sem fundo branco ou chroma residual) |
| Estilo | Anime semi-realista, anatomia de **6–7 cabeças** |
| Enquadramento | Corpo inteiro ou três quartos (joelhos para cima), margem superior ≥ 3% para não cortar cabeça/acessórios, pés/base ancorados na borda inferior |
| Posição na tela | Painel lateral esquerdo do `VNOverlay.tsx` (`max-height: 82vh`, `object-fit: contain`) |

### 3.2. Expressões, Poses e Organização

- **12 expressões suportadas (`VNExpression`):** `idle`, `happiness`, `sadness`, `surprise`, `confusion`, `irritation`, `embarrassment`, `thinking`, `concentration`, `celebration`, `concern`, `sleep`.
- **6 poses suportadas (`VNPose`):** `neutral`, `thinking`, `working`, `celebrating`, `greeting`, `resting`.
- **Fallback automático:** caso falte uma expressão em PNG para determinada personagem, `CharacterPortrait.tsx` renderiza automaticamente o retrato SVG modular 6,5 cabeças mantendo paleta, roupa e acessórios.
- **Convenção de arquivos:**
  - `public/assets/characters/portraits/<id>/idle.png` (retrato principal)
  - `public/assets/characters/expressions/<id>/<expression>.png`
  - `public/assets/characters/poses/<id>/<pose>.png`

---

## 4. Cenários, Tilesets e Objetos

### 4.1. Tilesets e Mapas

- **Tamanho do tile:** **40 × 40 px**, compatível 1:1 com a malha de navegação `MansionNavGrid` (`NAV_CELL_SIZE = 40`, mapas atuais `40 × 25` tiles = `1600 × 1000 px`).
- **Layout do tileset:** grade de **8 colunas** por `N` linhas em PNG RGBA (`320 px` de largura).
- **Tilesets atuais:**
  - `public/assets/environment/tilesets/garden.png` (grama, pedra, praça, água, canteiros de flores, cercas vivas, degraus, fachada e telhado da mansão).
  - `public/assets/environment/tilesets/mansion-interior.png` (madeira clara/escura, mármore xadrez, carpetes, terracota, piso de laboratório, parquet, paredes com papel de parede e rodapé, soleiras).

### 4.2. Camadas de Profundidade (`depth`)

| Profundidade | Camada |
|---|---|
| `0` | Chão / Tilemap (`floorGrid`) |
| `2 .. 1000` | Objetos, móveis, decorações, personagens e Master ordenados dinamicamente por `Math.round(y)` |
| `12` | Zonas de portal/transição |
| `18` | Rótulos de cômodos |
| `850 .. 900` | Badges de ocupação e rótulos de portais |
| `1400` | Overlay de iluminação dia/noite |
| `1410` | Halos aditivos de luz (`light-glow.png`) |
| `1420` | Partículas ambientais (`particles.png`) |

### 4.3. Móveis, Decorações, Animações e Áudio

- **Pivô de móveis e decorações:** `originX = 0.5`, `originY = 0.75..0.94` (ancorado na base para depth-sort correto).
- **Animações ambientais (`public/assets/environment/animations/`):**
  - `light-glow.png` (`128 × 128 px`, gradiente radial branco/âmbar para `BlendModes.ADD`).
  - `particles.png` (`32 × 8 px`, 4 frames `8 × 8 px`: folha, brilho, vaga-lume, vapor).
- **Áudio (`public/assets/audio/`):** WAV PCM 16-bit mono `22.05 kHz` (`sfx/*.wav` e `ambient/*.wav`).
