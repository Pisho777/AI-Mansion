# Modelos e texturas do BlenderKit (BK-ASSETS)

Os móveis, plantas e pisos de madeira da mansão e da sede usam modelos gratuitos do BlenderKit
(blendkit.com) no lugar dos primeiros modelos em blocos.

## Licença: os arquivos não entram no repositório

Todos os itens abaixo são **Royalty Free**: uso comercial em jogos permitido, sem obrigação de
crédito. A licença proíbe redistribuir o modelo solto ou de forma que possa ser extraído do projeto
(Terms and Conditions, itens 5.4 e 5.8, versão de 12/06/2026). Por isso:

- os `.glb` e `.png` ficam só na máquina (o `.gitignore` já cobre) e **nunca** vão para o
  repositório, que é público;
- o pacote do jogo (`.pck`) hoje sai **sem criptografia**. Antes de publicar uma versão com estes
  modelos, ative a criptografia do PCK (exige template de exportação próprio) ou confirme com o
  BlenderKit que o formato atual basta.

Fontes: <https://www.blendkit.com/docs/licenses/> e
<https://www.blendkit.com/terms-and-conditions/>.

## Como refazer os arquivos

```sh
python scripts/art/blenderkit/fetch.py <downloads>
blender -b --factory-startup --python scripts/art/blenderkit/convert.py -- <downloads> godot/assets/models/blenderkit
blender -b --factory-startup --python scripts/art/blenderkit/surfaces.py -- <downloads> godot/assets/textures/blenderkit
godot --headless --path godot --import
python scripts/art/blenderkit/set_import.py
godot --headless --path godot --import
```

O download não precisa de conta. `convert.py` transforma cada modelo em uma malha e um material (uma
chamada de desenho), com o tamanho do móvel que ele substitui; tamanhos, triângulos e cores ficam em
`slots.json`.

## Como o jogo escolhe o modelo

`godot/scripts/world/model_library.gd` tem a tabela `RULES`: arquivo original, nomes dos lugares e
modelo novo. O código que mobilia as salas continua pedindo o arquivo original. Se o modelo novo não
existir na máquina, o original aparece e nada quebra. Os pisos seguem a mesma regra em
`MansionMaterials.TEXTURED`.

Para trocar um modelo: mude a entrada em `sources.json` e `slots.json` e refaça os passos acima.

## Modelos

| Uso               | Modelo                                                                                                                      | Autor                        | Licença              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | -------------------- |
| `bar_stool`       | [Bar Stool](https://www.blendkit.com/asset-gallery-detail/ca0d1ee7-f4e3-4804-8792-c7d12a549559/)                            | Abdelrahman Mohamed          | Royalty Free         |
| `chair_wood`      | [Zola Dining Chair](https://www.blendkit.com/asset-gallery-detail/4692dca4-857e-4091-9a47-e6b79daa06fc/)                    | Duy Ngo                      | Royalty Free         |
| `chair_leather`   | [Wooden Dining Chair – Vintage Design](https://www.blendkit.com/asset-gallery-detail/6a3e4d24-e0c4-4103-b9fc-82ef7dda3a4e/) | Guinter Ramos                | Royalty Free         |
| `armchair_velvet` | [Modern Sofa - White](https://www.blendkit.com/asset-gallery-detail/7659b663-9c73-4010-83d7-98fd28a28bfe/)                  | Nghi Huu                     | Royalty Free         |
| `cinema_seat`     | [Theatre Chair](https://www.blendkit.com/asset-gallery-detail/37bfe7ae-876c-4ed6-9286-aa4bd01a4435/)                        | Nico                         | Royalty Free         |
| `sofa_green`      | [Green Sofa](https://www.blendkit.com/asset-gallery-detail/6626fab6-da12-430a-8090-f4982e528a4a/)                           | Klo Works                    | Royalty Free         |
| `sofa_leather`    | [Classic Tufted Leather Sofa](https://www.blendkit.com/asset-gallery-detail/b20e2038-1449-42ee-a414-d84bfeff686c/)          | Behruzbek.N                  | 3D Artist Nuriddinov | Royalty Free |
| `plant_monstera`  | [Indoor Monstera Plant on Green Pot](https://www.blendkit.com/asset-gallery-detail/3bcc2523-1ce8-457b-8fde-397d635bd519/)   | Zulian Firmansyah            | Royalty Free         |
| `plant_snake`     | [Indoor Snake Plant](https://www.blendkit.com/asset-gallery-detail/e23b7f82-a88b-4abc-8537-83f6dfee971d/)                   | Misk Pixel                   | Royalty Free         |
| `plant_tall`      | [Indoor Plant Kit.022](https://www.blendkit.com/asset-gallery-detail/0ebc8610-4c43-491f-a003-5c0c211ef901/)                 | Arsha Flora                  | Royalty Free         |
| `plant_tropical`  | [Tropical Indoor Plant with Pot](https://www.blendkit.com/asset-gallery-detail/301c7a9b-b409-49eb-b7f5-534e093df514/)       | Zulian Firmansyah            | Royalty Free         |
| `table_pedestal`  | [Vintage Round Table](https://www.blendkit.com/asset-gallery-detail/e873b56c-1d4d-4c30-82ca-a7d90a821156/)                  | Dal Roron                    | Royalty Free         |
| `table_coffee`    | [Round Coffee Table](https://www.blendkit.com/asset-gallery-detail/5c43fed4-e257-4535-bab0-4c4148d380c3/)                   | Sero tonin                   | Royalty Free         |
| `lamp_floor`      | [Floor Lamp](https://www.blendkit.com/asset-gallery-detail/c674300a-eeac-4065-b296-c020e0ef4d33/)                           | Arfat Ikhte Rohman           | Royalty Free         |
| `desk_wood`       | [Work Table - Safari Writing Desk](https://www.blendkit.com/asset-gallery-detail/7843d782-5e0d-4a92-b2f8-5ccc4f6d9776/)     | Zainab Syed                  | Royalty Free         |
| `table_meeting`   | [Antigua Dining Table](https://www.blendkit.com/asset-gallery-detail/55ca3d52-90ab-40f1-afc6-5f6db4734808/)                 | Duy Ngo                      | Royalty Free         |
| `bed_double`      | [King Bed](https://www.blendkit.com/asset-gallery-detail/15526a4c-aa9d-4cdb-b087-1acd1201eb87/)                             | Rick Van Dyk                 | Royalty Free         |
| `coffee_machine`  | [Coffee maker](https://www.blendkit.com/asset-gallery-detail/dcc8344d-41f4-4a0f-b745-8cb1d6999f2e/)                         | KGPeak Design Group          | Royalty Free         |
| `piano_upright`   | [Upright Piano](https://www.blendkit.com/asset-gallery-detail/d8733ca8-df69-42b6-a863-a33bde495615/)                        | Jan Hecl                     | Royalty Free         |
| `bench_garden`    | [Garden Bench](https://www.blendkit.com/asset-gallery-detail/e437c852-1c60-4947-b43d-d43cd0b45e94/)                         | Cambur theGrey               | Royalty Free         |
| `bench_velvet`    | [Velvet bench](https://www.blendkit.com/asset-gallery-detail/ff510c98-fb2e-46d5-a25d-e55ad23e7f8b/)                         | Joris LM                     | Royalty Free         |
| `painting_a`      | [Painting with frame](https://www.blendkit.com/asset-gallery-detail/0ac07fc8-e513-4e06-a4a3-dfee4d8b9590/)                  | Eduardo Baroni               | Royalty Free         |
| `painting_b`      | [Painting landscape watercolor tracks](https://www.blendkit.com/asset-gallery-detail/6aab3372-e09e-4c71-9ba4-819b622f5c45/) | jhon maycon                  | Royalty Free         |
| `painting_c`      | [Painting with frame](https://www.blendkit.com/asset-gallery-detail/c37686c5-e6a0-4d40-9cdf-f9605c74fe5c/)                  | Eduardo Baroni               | Royalty Free         |
| `painting_d`      | [Artistic painting Tina 01](https://www.blendkit.com/asset-gallery-detail/82735cc0-7a8d-4295-a48d-755a4614f670/)            | Dario Demi                   | Royalty Free         |
| `globe_antique`   | [Faux Antique Standing Globe](https://www.blendkit.com/asset-gallery-detail/4eafa2c0-a0e2-47d0-bc64-863bbeef9fbc/)          | Mad Lobster Workshop Dolzall | Royalty Free         |
| `office_exec`     | [Harland Office Chair](https://www.blendkit.com/asset-gallery-detail/96ef9688-57ca-47e6-88be-3bd5a2cafc99/)                 | Mohammed Fouad               | Royalty Free         |
| `office_task`     | [Office Chair](https://www.blendkit.com/asset-gallery-detail/1e29cd60-661b-4943-ab3f-8f899c4a0787/)                         | Dope Render                  | Royalty Free         |

## Pisos

| Uso              | Material                                                                                                         | Autor                     | Licença      |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------ |
| `walnut_parquet` | [Dark Herringbone Wood](https://www.blendkit.com/asset-gallery-detail/32e10447-7754-4c95-9ec8-9ae3dacc640a/)     | RADHUNANDAN               | Royalty Free |
| `oak_planks`     | [Floor-natural-oak-Parquet](https://www.blendkit.com/asset-gallery-detail/621afb15-7e7b-4e78-a476-744ef823e6ce/) | Tomasz Bartkowiak-Ketzler | Royalty Free |
