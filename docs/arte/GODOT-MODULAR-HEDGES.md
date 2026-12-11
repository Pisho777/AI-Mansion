# AI MANSION — Família Modular de Cercas Vivas (Cerca Viva Modular)

**Versão:** 1.0  
**Engine:** Godot `4.7.stable.official` (Forward+ Vulkan)  
**Gerador Blender:** `scripts/art/blender_build_modular_hedges.py`  
**Projeto Editável:** `godot/assets/models/modular_hedges.blend`

---

## 1. Módulos e Metadados (`godot/assets/build_catalog/cerca_viva/`)

Todos os módulos compartilham altura `1,00 m`, espessura `0,50 m`, pivô na base (`Y = 0,0`), alinhamento à grade lógica `0,50 m`, rotação em incrementos de `90°` e pontos de conexão `hedge_conn` a `±0,50 m` do pivô.

| ID | Nome | Tipo | Dimensões (`X × Y × Z m`) | Arquivo GLB | Conexões (`hedge_conn`) |
|---|---|---|---|---|---|
| `hedge_straight` | Cerca Viva — Segmento Reto (1m) | Reto | `1,00 × 1,00 × 0,50` | `res://assets/models/hedge_straight.glb` | `-X`, `+X` |
| `hedge_corner_square` | Cerca Viva — Canto Quadrado 90° | Canto L 90° | `0,75 × 1,00 × 0,75` | `res://assets/models/hedge_corner_square.glb` | `+X`, `+Z` |
| `hedge_corner_round` | Cerca Viva — Canto Arredondado | Canto Curvo | `0,75 × 1,00 × 0,75` | `res://assets/models/hedge_corner_round.glb` | `+X`, `+Z` |
| `hedge_end_cap` | Cerca Viva — Terminal | Terminal | `0,75 × 1,00 × 0,50` | `res://assets/models/hedge_end_cap.glb` | `-X` |
| `hedge_t_junction` | Cerca Viva — Junção em T | Junção T | `1,00 × 1,00 × 0,75` | `res://assets/models/hedge_t_junction.glb` | `-X`, `+X`, `+Z` |
| `hedge_cross` | Cerca Viva — Junção Cruzada | Junção Cruz | `1,00 × 1,00 × 1,00` | `res://assets/models/hedge_cross.glb` | `-X`, `+X`, `-Z`, `+Z` |

---

## 2. Organização, Materiais e Direção Artística

- Cada módulo possui dois sub-objetos editáveis no Blender: `Hedge_<Nome>_Core` (núcleo orgânico subdividido e chanfrado com extremidades planas nos conectores `±0,50 m`) e `Hedge_<Nome>_Leaves` (folhas 3D volumétricas sobrepostas).
- **Texturas pictóricas (`godot/assets/textures/`):** `hedge_painterly.png` (`512×512`) e `hedge_leaf.png` (`256×256` RGBA, sem contornos pretos e sem *cel shading*).
- **Teste de montagem:** validado no Blender com cercado retangular fechado (`4` cantos quadrados + divisória interna em T + terminal), cercado com cantos arredondados e cruzamento em `+` com `4` terminais (`hedge_assembly_3_4.png`, `hedge_assembly_top.png`) sem lacunas nem desalinhamentos.
