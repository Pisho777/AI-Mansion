# AI MANSION — ESPECIFICAÇÃO DEFINITIVA DE SPRITES
**Versão:** 1.0  
**Status:** Aprovada  
**Escopo:** Personagens 2D Pixel Art integrados ao ambiente 3D isométrico do AI MANSION.

## 1. Configuração técnica geral

| Propriedade | Especificação |
|---|---|
| Largura de cada frame | 80 px |
| Altura de cada frame | 96 px |
| Frames máximos por animação | 12 |
| Quantidade de animações | 41 |
| Quantidade de direções | 8 |
| Colunas | 12 |
| Linhas | 41 |
| Largura total | 960 px |
| Altura total | 3.936 px |
| Formato | PNG |
| Cor | RGBA |
| Fundo | Transparente |
| Filtragem | Nearest Neighbor |
| Margens externas | Nenhuma |
| Espaçamento entre frames | Nenhum |

**Dimensão final padrão: 960 × 3.936 pixels.**  
Proporção Chibi Pixel Art: ~2,5 cabeças de altura. Resolução fixa de 80 × 96 px para todos os personagens.

## 2. Organização da spritesheet (41 linhas × 12 colunas)

- **0–7:** `idle_south`, `idle_north`, `idle_northeast`, `idle_east`, `idle_southeast`, `idle_southwest`, `idle_west`, `idle_northwest`
- **8:** `idle_taunt` (animação exclusiva após inatividade prolongada)
- **9–16:** `walk_north`, `walk_northeast`, `walk_east`, `walk_southeast`, `walk_south`, `walk_southwest`, `walk_west`, `walk_northwest`
- **17:** `thinking`
- **18–21:** `sitting_north`, `sitting_east`, `sitting_south`, `sitting_west`
- **22:** `sleeping` (horizontal, sem cama desenhada na sprite)
- **23–26:** `reading`, `eating`, `drinking`, `talking`
- **27–31:** `waving`, `requesting_approval`, `apologizing`, `failure`, `celebrating`
- **32–36:** `working`, `writing`, `inspecting`, `using_tools`, `carrying`
- **37–40:** `standing_up`, `stretching`, `surprised`, `dancing`

## 3. Regras de animação, 8 direções e ambiente 3D

- **Categorias:** `loop`, `one_shot` (retorna ao estado anterior/alvo ao terminar), `transition` (não interrompível até concluir).
- **Frames vazios:** colunas não utilizadas permanecem transparentes e não são reproduzidas; a duração é controlada exclusivamente pelo JSON de metadados (`frame_count`, `fps`, `frames` opcional).
- **Sem espelhamento horizontal principal:** todas as 8 direções possuem quadros desenhados individualmente.
- **Regras 3D:** sem sombras permanentes desenhadas no chão da sprite; sem móveis/camas/mesas na sprite; âncora consistente nos pés (`anchor: { x: 40, y: 88 }`).

## 4. Organização de arquivos (`godot/assets/characters/`)

```text
godot/assets/characters/
├── master/
│   ├── master.png
│   ├── master.json
│   └── preview.png
└── hermes/
    ├── hermes.png
    ├── hermes.json
    ├── hermes_portrait.png
    └── preview.png
```
