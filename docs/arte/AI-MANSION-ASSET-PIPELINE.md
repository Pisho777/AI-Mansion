# AI MANSION — Pipeline de Produção e Substituição de Recursos Artísticos

**Versão:** 1.0  
**Especificação Técnica:** `docs/Arte/AI-MANSION-ART-ASSET-SPECIFICATION.md`  
**Manifesto:** `public/assets/manifest.json`

---

## 1. Ferramentas Investigadas no Ambiente

Durante a preparação do Visual MVP, foram verificadas as ferramentas instaladas no host Windows:

- **Aseprite / LibreSprite / Pixelorama / Krita / ImageMagick:** não instalados no ambiente atual.
- **Disponíveis e utilizados:**
  - **Python 3.14 + Pillow (`PIL 13.0.0`):** geração determinística de spritesheets pixel art 48×64, tilesets 40×40, móveis, decorações, partículas, halos de luz e síntese de áudio WAV.
  - **Gerador de Imagens AI (`image-generator`) + `scripts/art/process_portrait.py`:** geração de retrato anime semi-realista em proporção 2:3 sobre chroma-key `#00FF00` e pós-processamento automático para PNG transparente `1024 × 1536 px`.

---

## 2. Estrutura Definitiva de Diretórios (`public/assets/`)

Todos os recursos visuais e sonoros ficam em `public/assets/`, servidos pelo Vite em `./assets/` tanto em desenvolvimento quanto no build de produção (`dist/renderer/assets/`):

```text
public/assets/
├── manifest.json
├── characters/
│   ├── spritesheets/      # master.png, hermes.png (48x64, 4 cols)
│   ├── portraits/         # <id>/idle.png (1024x1536 RGBA)
│   ├── expressions/       # <id>/<expr>.png (opcional)
│   └── poses/             # <id>/<pose>.png (opcional)
├── environment/
│   ├── tilesets/          # garden.png, mansion-interior.png (40x40, 8 cols)
│   ├── maps/              # mapas externos / Tiled JSON futuros
│   ├── furniture/         # móveis internos (desk-computer.png, bookshelf.png, ...)
│   ├── decoration/        # jardim e plantas (tree-oak.png, fountain.png, ...)
│   └── animations/        # light-glow.png, particles.png
└── audio/
    ├── sfx/               # step.wav, click.wav, door.wav, chime.wav
    └── ambient/           # garden.wav, interior_quiet.wav
```

---

## 3. Como Gerar ou Regenerar o Pacote Base

```powershell
# Gerar todos os spritesheets, tilesets, props e áudios
python scripts/art/generate_assets.py

# Ou gerar apenas uma categoria:
python scripts/art/generate_assets.py --only characters
python scripts/art/generate_assets.py --only tiles
python scripts/art/generate_assets.py --only props
python scripts/art/generate_assets.py --only audio
```

Para converter uma ilustração de Visual Novel (com fundo `#00FF00`) para o padrão oficial:

```powershell
python scripts/art/process_portrait.py <entrada.jpg|png> public/assets/characters/portraits/<id>/idle.png --size 1024x1536
```

---

## 4. Como Substituir Sprites, Retratos e Cenários (Sem Alterar Código)

1. **Spritesheet do Master ou da Hermes:** substitua `public/assets/characters/spritesheets/master.png` ou `hermes.png` respeitando `48 × 64 px` por frame, `4` colunas e pelo menos `11` linhas (`192 × 704 px`, ou `192 × 1088 px` com linhas direcionais).
2. **Retrato Visual Novel:** substitua `public/assets/characters/portraits/hermes/idle.png` (PNG transparente `1024 × 1536 px`, proporção 2:3) ou defina `appearance.vnSprites.<expressao>` no cadastro da personagem.
3. **Tilesets e Props:** substitua qualquer PNG em `public/assets/environment/` mantendo o mesmo nome e dimensões compatíveis (tiles `40 × 40 px` em 8 colunas).
4. **Áudio:** substitua qualquer `.wav` em `public/assets/audio/`.
5. **Validação Automática:**
   - Em runtime (`src/renderer/visual/asset-loader.ts`), `validateSpritesheetDimensions()` valida largura/altura múltiplas de `48 × 64`, mínimo de `4` colunas e `11` linhas antes de registrar animações no Phaser.
   - Nos testes (`npx vitest run`), `visual-mvp.test.ts` verifica que todos os arquivos declarados em `public/assets/manifest.json` existem em disco.
