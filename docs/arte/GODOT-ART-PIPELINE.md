# AI MANSION — Pipeline Artístico Godot 4.7 (3D Isométrico Pixel Art)

**Versão:** 1.1  
**Engine:** Godot `4.7.stable.official` (Forward+ Vulkan)  
**Modelagem 3D:** Blender `4.2.16 LTS`  
**Especificação de Dimensões:** `docs/arte/GODOT-ASSET-SPECIFICATION.md`

---

## 1. Visão Geral do Pipeline

A implementação paralela em `godot/` combina:
- **Cenários e móveis 3D reais** modelados no Blender e exportados em `.glb` (`godot/assets/models/`).
- **Texturas pixel art** (`32×32` e `64×64` px) aplicadas com `TEXTURE_FILTER_NEAREST` (`godot/assets/textures/`).
- **Personagens 2D em spritesheets pixel art** (`80×96 px` por frame, `960×3936 px`, 41 animações em 8 direções) posicionados em espaço 3D com `AnimatedSprite3D` + `ALPHA_CUT_DISCARD` (`godot/assets/characters/`).
- **Renderização pixelada nativa** via `SubViewportContainer` (`stretch = true`, `stretch_shrink = 3`, `texture_filter = NEAREST`) sobre `SubViewport` (`426 × 240` em janela `1280 × 720`, `msaa_3d = 0`, `screen_space_aa = 0`), com rótulos (`WorldLabels`) e HUD em `CanvasLayer` nativo fora do `SubViewport` para leitura nítida.
- **Áudio ambiental e efeitos** em `godot/assets/audio/` (`ambient/` e `sfx/`), com alternância automática entre jardim e interior e toggle no HUD.

---

## 2. Estrutura de Pastas (`godot/`)

```text
godot/
├── project.godot
├── assets/
│   ├── models/          # 22 modelos 3D (.glb) exportados do Blender 4.2
│   ├── textures/        # 10 texturas pixel art (.png) para pisos, paredes, tapetes e jardim
│   ├── audio/           # Áudio ambiental (ambient/) e efeitos sonoros (sfx/) em .wav
│   └── characters/      # Spritesheets 2D definitivas (960x3936 PNG + JSON) para Master e agentes
├── scenes/
│   └── main.tscn        # Cena principal (SubViewport + World3D + WorldLabels + HUD)
├── scripts/
│   ├── main.gd
│   ├── isometric_camera.gd
│   ├── character_2d_in_3d.gd
│   ├── master_player.gd
│   ├── ai_agent_npc.gd
│   ├── ambient_npc.gd
│   ├── world_interactable.gd
│   └── mansion_environment_builder.gd
└── tests/
    └── test_godot_mvp.gd
```

---

## 3. Como Produzir ou Editar Modelos 3D no Blender

1. Abra ou execute o gerador headless `scripts/art/blender_build_mansion_assets.py` no **Blender 4.2.16 LTS**:
   ```powershell
   & "C:\Program Files\Blender Foundation\Blender 4.2\blender.exe" -b -P scripts/art/blender_build_mansion_assets.py
   ```
2. **Regras de exportação (`.glb`):**
   - **Escala:** `1 unidade Blender = 1 metro` no Godot.
   - **Origem:** centro inferior na base (`Z = 0` no Blender → `Y = 0` no Godot).
   - **Orientação:** frente do móvel voltada para `-Y` no Blender (`+Z` / `-Z` consistente com glTF Y-up).
   - **Formato:** glTF Binary (`.glb`) com `export_apply=True` e `export_yup=True`.
3. Ao salvar um `.glb` em `godot/assets/models/`, o Godot importa automaticamente na próxima abertura ou via `--import`.

---

## 4. Como Editar Texturas 3D e Spritesheets 2D

- **Texturas 3D (`godot/assets/textures/`):**
  - Gerador base: `python scripts/art/generate_godot_textures.py`
  - Para substituir manualmente: edite qualquer PNG (`32×32` ou `64×64`) mantendo `TEXTURE_FILTER_NEAREST` nos materiais (`MansionEnvironmentBuilder.make_pixel_material`).
- **Spritesheets 2D (`godot/assets/characters/<id>/`):**
  - Gerador definitivo: `python scripts/art/generate_definitive_sprites.py`
  - Para substituir manualmente: substitua `<id>.png` (`960 × 3.936 px`, 12 colunas × 41 linhas de `80 × 96 px`), atualize `<id>.json` (contagem efetiva de frames, FPS e tipo `loop`/`one_shot`/`transition`) e inspecione em `preview.png`.
  - O controlador `character_2d_in_3d.gd` valida as dimensões exatas e o JSON antes de construir o `SpriteFrames`.
