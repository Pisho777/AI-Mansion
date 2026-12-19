# Relatório — Ruído "tic-tac" perto da mansão (`AUDIO-AMBIENT-01`)

Data: 2026-12-19 · Agente: Claude, a pedido do Bruno · Branch local: `claude/exciting-hawking-3e1f33` (base `98ce7da`, 1.5.5) · Sem push

## Problema original
Um tique repetitivo era ouvido dentro e em volta da mansão, com ritmo irregular.

## Causa
| Origem | Detalhe |
| --- | --- |
| `godot/assets/audio/ambient/interior.wav` | O gerador (`scripts/art/generate_assets.py`, `ambient_interior`) gravava um clique de relógio de 2,4 kHz a cada segundo dentro do som de fundo. Nenhum relógio do cenário o emitia |
| Laço de 7,5 s num arquivo de 8 s | A emenda caía entre dois tiques, e o ritmo falhava a cada volta |
| Escolha do ambiente por `z > 4,2` | Tudo ao norte dessa linha era "interior": piscina, laterais e fundos também tocavam o relógio. O escritório era tratado como jardim |
| Som sem posição | O tique parecia vir de todos os lugares e não diminuía com a distância |

`garden.wav` e os sons de passos, portas e cliques foram conferidos e não têm o tique.

## Solução
- Novo `interior_quiet.wav`: o mesmo ruído de sala, sem o relógio e com emenda contínua. O arquivo antigo foi retirado, e o volume ficou igual (-18 dB).
- `AmbientBed` (`godot/scripts/audio/ambient_bed.gd`): um tocador para cada ambiente, transição de 1,2 s nas portas e escolha pela planta real dos prédios (`WorldLevels.is_inside_building`).
- Regra registrada no código: som de um objeto deve ser uma fonte 3D no objeto, nunca no som de fundo.

## Arquivos alterados
`godot/scripts/audio/ambient_bed.gd` (novo), `godot/scripts/main.gd`, `scripts/art/generate_assets.py`, `public/assets/manifest.json`, `src/renderer/visual/asset-loader.ts`, `docs/arte/*`. Os `.wav` não são versionados: são refeitos por `python scripts/art/generate_assets.py --only audio`.

## Testes e evidências
`godot/tests/test_ambient_audio_water_clock.gd`: nenhum pico isolado nos dois arquivos, inclusive na emenda (razão 1,14; limite 2,5); ambiente certo em 5 lugares; transição na porta; nunca mais de um tocador por ambiente; desligar o som para os dois.

## Problemas remanescentes
A análise foi feita sobre as amostras do arquivo e o comportamento dos tocadores. **Ninguém ouviu o resultado em caixas de som ainda.**

## Desempenho
Sem custo medido: a função só age quando o ambiente muda.
