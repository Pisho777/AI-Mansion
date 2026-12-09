# AI MANSION — Especificação de Assets Artísticos

**Versão:** 1.0  
**Responsável:** Hermes (produção artística paralela)  
**Destino:** Integração com Godot 4.7 (Antigravity — arquitetura/cenas)

---

## 1. Estrutura de Pastas (`art-production/`)

```text
art-production/
├── characters/
│   ├── master/          # Fontes e fontes editáveis do Master
│   └── hermes/          # Fontes e fontes editáveis do Hermes
├── spritesheets/        # Spritesheets 2D prontos (48x64 px/frame)
├── portraits/           # Retratos Visual Novel (1024x1536 px)
│   ├── master/
│   └── hermes/
├── blender/             # Scripts geradores Blender 4.2
│   ├── office/
│   ├── bedroom/
│   └── garden/
├── exports/             # Arquivos exportados prontos para importar
│   ├── models/          # .glb (quando gerados no Blender)
│   ├── textures/        # .png 32x32 / 64x64
│   └── sprites/         # .png spritesheets (cópia de spritesheets/)
├── furniture/           # (reservado para móveis avulsos)
├── environment/         # (reservado para elementos de cenário)
└── documentation/       # Esta documentação e relatórios de validação
```

---

## 2. Personagens 2D (Spritesheets)

### Especificação (conforme `docs/arte/GODOT-ASSET-SPECIFICATION.md`)

| Propriedade | Valor |
|---|---|
| Dimensão do frame | **48 × 64 px** |
| Colunas por animação | **4** (down, up, right, left) |
| Ponto de apoio (pivô) | `offset = Vector2(0, 32)` → base dos pés em `Y = 0.0` |
| Altura no mundo 3D | **1,536 m** (`pixel_size = 0.024 m/px`) |
| Fundo | Transparente (RGBA) |
| Billboard | `BILLBOARD_ENABLED`, `ALPHA_CUT_DISCARD` (threshold 0.5) |

### Spritesheets produzidos

| Arquivo | Animações | Direções | Dimensão |
|---|---|---|---|
| `spritesheets/master.png` | idle, walk, work, interact, sit, sleep | 4 | 192 × 384 px |
| `spritesheets/hermes.png` | idle, walk, work, interact | 4 | 192 × 256 px |

### Edição de frames

Cada linha da spritesheet corresponde a uma animação; cada coluna a uma direção.  
Para editar um frame específico:

1. Abra o PNG em um editor de pixel art (Aseprite, LibreSprite, Krita, GIMP).
2. Localize a linha da animação e a coluna da direção.
3. Edite mantendo **48 × 64 px** por frame e **fundo transparente**.
4. Não altere o pivô (base dos pés em `Y = 0` relativo ao frame).

### Adição de novas animações

1. Acrescente uma nova linha na spritesheet com altura `48 × 64 px` por frame.
2. Mantenha as 4 colunas (down, up, right, left).
3. Atualize o script `character_2d_in_3d.gd` no Godot para mapear o novo `animation_name`.

---

## 3. Retratos Visual Novel

### Especificação

| Propriedade | Valor |
|---|---|
| Resolução | **1024 × 1536 px** (proporção 2:3) |
| Formato | PNG RGBA transparente |
| Camada | `CanvasLayer` fora do `SubViewport` 3D |
| Pronto para | Camada B (anime 6–7 cabeças) |

### Expressões produzidas (por personagem)

| Expressão | Master | Hermes |
|---|---|---|
| neutral | ✅ | ✅ |
| happy | ✅ | ✅ |
| surprised | ✅ | ✅ |
| irritated | ✅ | ✅ |
| sad | ✅ | ✅ |
| thinking | ✅ | ✅ |
| talking | ✅ | ✅ |

Caminhos:
- `art-production/portraits/master/<expressao>.png`
- `art-production/portraits/hermes/<expressao>.png`

---

## 4. Biblioteca 3D (Blender 4.2.16 LTS)

### Script gerador

`scripts/art/blender_build_mansion_assets.py` — cria modelos 3D para as coleções office, bedroom e garden.

Execução (dentro do Blender):

```powershell
blender -b -P scripts/art/blender_build_mansion_assets.py
```

### Regras de exportação (.glb)

| Regra | Valor |
|---|---|
| Escala | 1 unidade Blender = 1 metro Godot |
| Origem | Centro inferior na base (Z=0 no Blender → Y=0 no Godot) |
| Orientação | Frente do móvel voltada para -Y no Blender |
| Formato | glTF Binary (.glb), `export_apply=True`, `export_yup=True` |
| Destino | `art-production/exports/models/<colecao>/<objeto>.glb` |

### Coleções e objetos

#### Escritório (`office/`)
- `desk.glb` — Mesa / Escrivaninha (1.60 × 0.80 × 0.78 m)
- `chair.glb` — Cadeira (0.52 × 0.50 × 0.99 m)
- `computer.glb` — Computador (0.64 × 0.40 × 0.54 m)
- `bookshelf.glb` — Estante (1.60 × 0.42 × 2.10 m)
- `lamp_floor.glb` — Luminária de chão (0.44 × 0.44 × 1.80 m)
- `plant_pot.glb` — Vaso com planta (0.46 × 0.46 × 0.72 m)
- `door_frame.glb` — Porta / Janela (1.40 × 2.28 × 0.25 m)
- `window_frame.glb` — Janela (1.36 × 1.36 × 0.25 m)

#### Quarto (`bedroom/`)
- `bed.glb` — Cama (1.60 × 2.00 × 0.50 m)
- `nightstand.glb` — Criado-mudo (0.50 × 0.40 × 0.55 m)
- `wardrobe.glb` — Guarda-roupa (1.00 × 0.60 × 2.20 m)
- `sofa.glb` — Sofá (1.00 × 0.90 × 0.85 m)
- `rug.glb` — Tapete (2.00 × 1.50 × 0.02 m)
- `lamp_bedside.glb` — Luminária de cabeceira (0.30 × 0.30 × 0.60 m)
- `decoration.glb` — Decoração (0.30 × 0.30 × 0.50 m)

#### Jardim (`garden/`)
- `tree_garden.glb` — Árvore (1.50 × 2.80 × 1.50 m)
- `bush_garden.glb` — Arbusto (1.00 × 1.00 × 0.80 m)
- `bench_garden.glb` — Banco externo (1.50 × 0.90 × 0.80 m)
- `post_garden.glb` — Poste (0.20 × 3.00 × 0.20 m)
- `fountain_garden.glb` — Fonte (1.20 × 1.50 × 1.20 m)
- `pot_garden.glb` — Vaso (0.50 × 0.60 × 0.50 m)
- `garden_element.glb` — Elemento de jardim (0.80 × 0.80 × 0.40 m)

> **Nota:** Os arquivos `.blend` originais e os `.glb` exportados são gerados ao executar o script dentro do Blender 4.2.16 LTS. O ambiente Hermes atual não possui Blender instalado localmente; o script está pronto para execução quando o Antigravity disponibilizar o ambiente Blender.

---

## 5. Texturas Pixel Art (3D)

| Arquivo | Dimensão | Uso |
|---|---|---|
| `floor_wood_32.png` | 32 × 32 | Piso de madeira |
| `floor_wood_64.png` | 64 × 64 | Piso de madeira (alta res) |
| `wall_stone_32.png` | 32 × 32 | Parede de pedra |
| `wall_stone_64.png` | 64 × 64 | Parede de pedra (alta res) |
| `carpet_red_32.png` | 32 × 32 | Tapete vermelho |
| `carpet_red_64.png` | 64 × 64 | Tapete vermelho (alta res) |
| `grass_32.png` | 32 × 32 | Grama externa |
| `grass_64.png` | 64 × 64 | Grama externa (alta res) |
| `water_32.png` | 32 × 32 | Água |
| `water_64.png` | 64 × 64 | Água (alta res) |

Aplicar com `TEXTURE_FILTER_NEAREST` nos materiais do Godot.

---

## 6. Direção Artística

- **Mundo:** 3D isométrico com estética pixel art
- **Personagens:** 2D em spritesheets, não modelos 3D
- **Iluminação:** `DirectionalLight3D` com sombras + `OmniLight3D` em luminárias/monitores + `WorldEnvironment` (luz ambiente 0.55)
- **Câmera:** `PROJECTION_ORTHOGONAL`, `size = 7.5`, pitch `-35.264°`, yaw `-45°`
- **Resolução interna:** `426 × 240 px` (janela `1280 × 720`), `stretch_shrink = 3`
- **Evitar:** Objetos excessivamente realistas que destoem do estilo

---

## 7. Validação dos Assets

### Spritesheets

- [x] Dimensões corretas (master: 192×384, hermes: 192×256)
- [x] Fundo transparente (RGBA)
- [x] Frames 48 × 64 px
- [x] 4 colunas (down, up, right, left)
- [x] Ponto de apoio consistente (base dos pés)

### Retratos

- [x] Dimensões corretas (1024 × 1536 px)
- [x] Proporção 2:3
- [x] 7 expressões por personagem
- [x] Fundo transparente (RGBA)

### Texturas

- [x] Dimensões 32×32 e 64×64 px
- [x] Paleta pixel art limitada
- [x] Sem interpolação bilinear (pronto para NEAREST)

### Scripts

- [x] `generate_pixel_art.py` — execução validada (Python + PIL)
- [x] `generate_godot_textures.py` — execução validada (Python + PIL)
- [x] `blender_build_mansion_assets.py` — pronto para Blender 4.2.16 LTS

---

## 8. Próximos Passos

1. Executar `blender_build_mansion_assets.py` no Blender 4.2.16 LTS para gerar `.glb` e `.blend`.
2. Copiar spritesheets para `godot/assets/sprites/` (master.png, hermes.png).
3. Copiar texturas para `godot/assets/textures/`.
4. O Antigravity importa os assets no Godot e configura `AnimatedSprite3D` + `MansionEnvironmentBuilder`.

---

## 9. Arquivos-fonte Editáveis

| Tipo | Localização | Editável com |
|---|---|---|
| Spritesheets | `art-production/spritesheets/*.png` | Aseprite, LibreSprite, Krita, GIMP |
| Retratos | `art-production/portraits/*/*.png` | Krita, GIMP, Photoshop |
| Texturas | `art-production/exports/textures/*.png` | Qualquer editor de imagem |
| Scripts Blender | `scripts/art/blender_build_mansion_assets.py` | Blender 4.2.16 LTS (Text Editor) |
| Scripts Python | `scripts/art/generate_*.py` | Python 3 + PIL/Pillow |
