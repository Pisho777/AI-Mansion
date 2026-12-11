# Origem e licença — `godot/assets/models/nature/`

Status: **provável, aguardando confirmação do Master** (registrado em 2026-12-10).

## O que está no repositório

- 68 modelos `.glb` (5 categorias: bushes 2, foliage 13, trees 20, flowers 9, rocks 24) e 108 texturas `.png`.
- Os `.glb` ficam fora do git (regra `godot/assets/**/*.glb` do `.gitignore`); só os `.import` e o `import_manifest.json` são versionados.
- `import_manifest.json` lista o `.gltf` de origem de cada modelo (ex.: `CommonTree_1.gltf`, `TwistedTree_3.gltf`, `Pine_2.gltf`, `RockPath_Square_Wide.gltf`, `Bush_Common_Flowers.gltf`, `Mushroom_Laetiporus.gltf`).
- Nenhum arquivo de licença ou readme do pacote original foi copiado junto com os modelos.

## Origem provável

Os nomes de arquivo e de textura (`Leaves_TwistedTree_C.png`, `Leaves_NormalTree_C.png`, `Flowers.png`) correspondem ao pacote
**Stylized Nature MegaKit**, de **Quaternius**:

- https://quaternius.com/packs/stylizednaturemegakit.html
- https://quaternius.itch.io/stylized-nature-megakit
- https://opengameart.org/content/stylized-nature-megakit

As três páginas declaram a licença **CC0 1.0 Universal** (uso pessoal, educacional e comercial, sem atribuição obrigatória).
O pacote tem edições Standard (gratuita), Pro e Source; a página oficial indica CC0 para o pacote.

## Pendência

- [ ] Master confirmar de onde baixou o pacote e qual edição (Standard, Pro ou Source).
- [ ] Copiar o `License.txt` do pacote original para esta pasta, se existir no download.

Até a confirmação, a atribuição a Quaternius é voluntária e recomendada (créditos do app).
