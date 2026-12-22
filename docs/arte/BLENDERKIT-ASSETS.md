# Modelos e texturas do BlenderKit (BK-ASSETS)

Os móveis, plantas, aparelhos e boa parte dos pisos e paredes da mansão e da sede usam modelos
gratuitos do BlenderKit (blendkit.com) no lugar dos primeiros modelos em blocos.

## Licença: os arquivos não entram no repositório

Os itens abaixo são **Royalty Free** (alguns poucos são CC0, sem restrição): uso comercial em jogos
permitido, sem obrigação de crédito. A licença proíbe redistribuir o modelo solto ou de forma que
possa ser extraído do projeto (Terms and Conditions, itens 5.4 e 5.8, versão de 12/06/2026). Por
isso:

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

Além da troca, há três formas de um modelo entrar no jogo:

- `ModelLibrary.detail("nome")` dá o caminho de um objeto que não tinha versão antiga (teclado e
  mouse, ar-condicionado, impressora). Sem o arquivo na máquina, ele não aparece. Os do escritório
  ficam na lista `OfficeHQRooms.DETAILS`;
- `MansionRooms._swap_props` esconde os blocos antigos e mostra o modelo no lugar. Os blocos
  continuam na cena com nome e colisão, então as rotas dos personagens não mudam;
- o que fica pendurado (`MansionRooms.WALL_MODELS` e os quadros) entra no grupo `wall_mounts` e some
  junto com a parede quando o `SmartWallSystem` a rebaixa.

Nenhum móvel pode ficar na frente de uma porta: `godot/tests/test_doorways_clear.gd` mede 0,9 m
livres dos dois lados de todas as portas da mansão e da sede. Rode-o depois de mover ou trocar
móveis.

Opções de `slots.json` para modelos que vêm fora do padrão: `stand`, `flip` e `yaw` (girar), `wall`
(costas na origem), `hang` (pendurado no teto), `forward`, `planar` (simplificar faces planas),
`paint` (cor por material), `gain`, `lift`, `metal` e `glow`.

Para trocar um modelo: mude a entrada em `sources.json` e `slots.json` e refaça os passos acima.

## Modelos

| Uso                | Modelo                                                                                                                       | Autor                              | Licença      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------ |
| `bar_stool`        | [Bar Stool](https://www.blendkit.com/asset-gallery-detail/ca0d1ee7-f4e3-4804-8792-c7d12a549559/)                             | Abdelrahman Mohamed                | Royalty Free |
| `chair_wood`       | [Zola Dining Chair](https://www.blendkit.com/asset-gallery-detail/4692dca4-857e-4091-9a47-e6b79daa06fc/)                     | Duy Ngo                            | Royalty Free |
| `chair_leather`    | [Wooden Dining Chair – Vintage Design](https://www.blendkit.com/asset-gallery-detail/6a3e4d24-e0c4-4103-b9fc-82ef7dda3a4e/)  | Guinter Ramos                      | Royalty Free |
| `armchair_velvet`  | [Modern Sofa - White](https://www.blendkit.com/asset-gallery-detail/7659b663-9c73-4010-83d7-98fd28a28bfe/)                   | Nghi Huu                           | Royalty Free |
| `cinema_seat`      | [Theatre Chair](https://www.blendkit.com/asset-gallery-detail/37bfe7ae-876c-4ed6-9286-aa4bd01a4435/)                         | Nico                               | Royalty Free |
| `sofa_green`       | [Green Sofa](https://www.blendkit.com/asset-gallery-detail/6626fab6-da12-430a-8090-f4982e528a4a/)                            | Klo Works                          | Royalty Free |
| `sofa_leather`     | [Classic Tufted Leather Sofa](https://www.blendkit.com/asset-gallery-detail/b20e2038-1449-42ee-a414-d84bfeff686c/)           | Behruzbek.N / 3D Artist Nuriddinov | Royalty Free |
| `plant_monstera`   | [Indoor Monstera Plant on Green Pot](https://www.blendkit.com/asset-gallery-detail/3bcc2523-1ce8-457b-8fde-397d635bd519/)    | Zulian Firmansyah                  | Royalty Free |
| `plant_snake`      | [Indoor Snake Plant](https://www.blendkit.com/asset-gallery-detail/e23b7f82-a88b-4abc-8537-83f6dfee971d/)                    | Misk Pixel                         | Royalty Free |
| `plant_tall`       | [Indoor Plant Kit.022](https://www.blendkit.com/asset-gallery-detail/0ebc8610-4c43-491f-a003-5c0c211ef901/)                  | Arsha Flora                        | Royalty Free |
| `plant_tropical`   | [Tropical Indoor Plant with Pot](https://www.blendkit.com/asset-gallery-detail/301c7a9b-b409-49eb-b7f5-534e093df514/)        | Zulian Firmansyah                  | Royalty Free |
| `table_pedestal`   | [Vintage Round Table](https://www.blendkit.com/asset-gallery-detail/e873b56c-1d4d-4c30-82ca-a7d90a821156/)                   | Dal Roron                          | Royalty Free |
| `table_coffee`     | [Round Coffee Table](https://www.blendkit.com/asset-gallery-detail/5c43fed4-e257-4535-bab0-4c4148d380c3/)                    | Sero tonin                         | Royalty Free |
| `lamp_floor`       | [Floor Lamp](https://www.blendkit.com/asset-gallery-detail/c674300a-eeac-4065-b296-c020e0ef4d33/)                            | Arfat Ikhte Rohman                 | Royalty Free |
| `desk_wood`        | [Work Table - Safari Writing Desk](https://www.blendkit.com/asset-gallery-detail/7843d782-5e0d-4a92-b2f8-5ccc4f6d9776/)      | Zainab Syed                        | Royalty Free |
| `table_meeting`    | [Antigua Dining Table](https://www.blendkit.com/asset-gallery-detail/55ca3d52-90ab-40f1-afc6-5f6db4734808/)                  | Duy Ngo                            | Royalty Free |
| `bed_double`       | [King Bed](https://www.blendkit.com/asset-gallery-detail/15526a4c-aa9d-4cdb-b087-1acd1201eb87/)                              | Rick Van Dyk                       | Royalty Free |
| `coffee_machine`   | [Coffee maker](https://www.blendkit.com/asset-gallery-detail/dcc8344d-41f4-4a0f-b745-8cb1d6999f2e/)                          | KGPeak Design Group                | Royalty Free |
| `piano_upright`    | [Upright Piano](https://www.blendkit.com/asset-gallery-detail/d8733ca8-df69-42b6-a863-a33bde495615/)                         | Jan Hecl                           | Royalty Free |
| `bench_garden`     | [Garden Bench](https://www.blendkit.com/asset-gallery-detail/e437c852-1c60-4947-b43d-d43cd0b45e94/)                          | Cambur theGrey                     | Royalty Free |
| `bench_velvet`     | [Velvet bench](https://www.blendkit.com/asset-gallery-detail/ff510c98-fb2e-46d5-a25d-e55ad23e7f8b/)                          | Joris LM                           | Royalty Free |
| `painting_a`       | [Painting with frame](https://www.blendkit.com/asset-gallery-detail/0ac07fc8-e513-4e06-a4a3-dfee4d8b9590/)                   | Eduardo Baroni                     | Royalty Free |
| `painting_b`       | [Painting landscape watercolor tracks](https://www.blendkit.com/asset-gallery-detail/6aab3372-e09e-4c71-9ba4-819b622f5c45/)  | jhon maycon                        | Royalty Free |
| `painting_c`       | [Painting with frame](https://www.blendkit.com/asset-gallery-detail/c37686c5-e6a0-4d40-9cdf-f9605c74fe5c/)                   | Eduardo Baroni                     | Royalty Free |
| `painting_d`       | [Artistic painting Tina 01](https://www.blendkit.com/asset-gallery-detail/82735cc0-7a8d-4295-a48d-755a4614f670/)             | Dario Demi                         | Royalty Free |
| `globe_antique`    | [Faux Antique Standing Globe](https://www.blendkit.com/asset-gallery-detail/4eafa2c0-a0e2-47d0-bc64-863bbeef9fbc/)           | Mad Lobster Workshop Dolzall       | Royalty Free |
| `office_exec`      | [Harland Office Chair](https://www.blendkit.com/asset-gallery-detail/96ef9688-57ca-47e6-88be-3bd5a2cafc99/)                  | Mohammed Fouad                     | Royalty Free |
| `office_task`      | [Office Chair](https://www.blendkit.com/asset-gallery-detail/1e29cd60-661b-4943-ab3f-8f899c4a0787/)                          | Dope Render                        | Royalty Free |
| `keyboard_mouse`   | [Keyboard and Mouse black](https://www.blendkit.com/asset-gallery-detail/5c4b5e9a-289a-489d-98fa-deffb441e5ee/)              | Demycs                             | Royalty Free |
| `ac_wall`          | [Air Conditioner Split Midea](https://www.blendkit.com/asset-gallery-detail/1e05bc05-e54c-4812-9275-b5537dba1f54/)           | 14DENDIK                           | Royalty Free |
| `ac_outdoor`       | [Outdoor Split Air Conditioner](https://www.blendkit.com/asset-gallery-detail/e9331d55-f079-4d03-aa06-3e063ae1f636/)         | Vavrinec Foltan                    | Royalty Free |
| `kitchen_island`   | [Kitchen Island](https://www.blendkit.com/asset-gallery-detail/10d64416-d470-4ba9-976a-423e1c29dbcf/)                        | Jetxon H                           | Royalty Free |
| `fridge`           | [Thermador refrigerator](https://www.blendkit.com/asset-gallery-detail/74df346d-33b4-4018-892f-302e8a9d4bc6/)                | Sepehr Abbasi                      | Royalty Free |
| `stove`            | [Stove](https://www.blendkit.com/asset-gallery-detail/6f075d51-8bbe-4a3e-ad6d-9d3c95b6be19/)                                 | Zulian Firmansyah                  | Royalty Free |
| `range_hood`       | [Range Hood](https://www.blendkit.com/asset-gallery-detail/55508fa6-ba5e-4c2f-bd1b-cac749b031f2/)                            | Lucas Paludo                       | Royalty Free |
| `vanity`           | [Dressing table](https://www.blendkit.com/asset-gallery-detail/d1206602-7b45-4b7f-9226-f81066c0d218/)                        | Leo Villanueva                     | Royalty Free |
| `nightstand`       | [Nightstand](https://www.blendkit.com/asset-gallery-detail/fbb98c0b-a730-48a7-a878-8e4fa2402430/)                            | Yuriy Madar                        | Royalty Free |
| `lamp_table`       | [Table Lamp Kendra](https://www.blendkit.com/asset-gallery-detail/18d17256-c091-4d83-9afc-3dfc2247fa36/)                     | Patrik                             | Royalty Free |
| `curtain`          | [Gray linen curtain](https://www.blendkit.com/asset-gallery-detail/d76ef886-dc84-40ff-a737-e15aa0f1841d/)                    | antoine f                          | Royalty Free |
| `chandelier`       | [Vintage Gold Chandelier](https://www.blendkit.com/asset-gallery-detail/a63be20b-8972-48c9-a3a3-d443441e2c05/)               | Master Mind                        | Royalty Free |
| `toilet`           | [Bathroom WC Toilet](https://www.blendkit.com/asset-gallery-detail/323120aa-acbd-4c42-92d9-77a0bde2de43/)                    | Ken Xie                            | Royalty Free |
| `bathtub`          | [Freestanding designer bathtub.](https://www.blendkit.com/asset-gallery-detail/afd3a7ea-70aa-4525-b26d-d48db6978d1d/)        | Joachim Bornemann                  | CC0          |
| `washbasin_double` | [Bathroom Vanity](https://www.blendkit.com/asset-gallery-detail/9ead806c-7103-4bc9-a8c6-ebe3391e9f02/)                       | Kaye Alabe                         | Royalty Free |
| `washbasin`        | [Gazsi 48 Single Bathroom Vanity Set](https://www.blendkit.com/asset-gallery-detail/0a9f2ae5-3e09-4494-90d6-ec4f84c53209/)   | Yuriy Madar                        | Royalty Free |
| `washer`           | [LG Washer](https://www.blendkit.com/asset-gallery-detail/4ee40cf3-05b6-4782-b4d3-105c16c5196b/)                             | Josh Cooper                        | Royalty Free |
| `lounger`          | [Sun Lounger Cushion](https://www.blendkit.com/asset-gallery-detail/40e0cb96-c00c-4171-b023-35b100b1b25c/)                   | Youness ait belkacem               | Royalty Free |
| `parasol`          | [Round Beach Umbrella](https://www.blendkit.com/asset-gallery-detail/9c5eedc2-2142-4742-8a67-86ef1f10d84d/)                  | Jesús Snz                          | Royalty Free |
| `console`          | [Vintage Coffee Table/Cabinet.002](https://www.blendkit.com/asset-gallery-detail/e1ce758c-7e4b-4b2d-81b9-43ea9e081e25/)      | Dal Roron                          | Royalty Free |
| `sideboard`        | [SideBoard](https://www.blendkit.com/asset-gallery-detail/82c8c77f-c029-40a7-9778-693f16f90297/)                             | The Doctor By Design               | Royalty Free |
| `wardrobe_a`       | [Focus Director Wardrobe](https://www.blendkit.com/asset-gallery-detail/65e495a8-ce8e-4613-bf9c-1a60b4fc39c1/)               | Vixymiles                          | Royalty Free |
| `wardrobe_b`       | [Wardrobe Swing Mezzanine](https://www.blendkit.com/asset-gallery-detail/b8a27d5a-8d3f-44f7-8140-7db5e7555914/)              | Polara 3D                          | Royalty Free |
| `file_cabinet`     | [File Mobile Wood And Paint Finish](https://www.blendkit.com/asset-gallery-detail/ec48ad45-5624-446c-bab7-a6e600176ca5/)     | The Doctor By Design               | CC0          |
| `bin`              | [Wooden Trash Bin](https://www.blendkit.com/asset-gallery-detail/4aefcd66-0a2b-4671-9a6c-1492f7ec5cad/)                      | Nobody                             | Royalty Free |
| `printer`          | [Office Printer](https://www.blendkit.com/asset-gallery-detail/614af318-6595-4040-95d2-a550275741e7/)                        | TornState                          | Royalty Free |
| `clock`            | [Office Wall Clock](https://www.blendkit.com/asset-gallery-detail/72c01a0b-84e3-475e-9ab9-b4697fb05074/)                     | Demycs                             | Royalty Free |
| `whiteboard`       | [Blackboard 120x90](https://www.blendkit.com/asset-gallery-detail/419a849f-f81d-43e9-b831-5a26fc859925/)                     | Roland Schuller                    | Royalty Free |
| `ottoman`          | [Loca Ottoman](https://www.blendkit.com/asset-gallery-detail/60be8647-baed-4627-99da-53c0ef2b9576/)                          | Duy Ngo                            | Royalty Free |
| `side_table`       | [Rustic Black Metal Side Table](https://www.blendkit.com/asset-gallery-detail/d30b267d-b079-4016-812c-6665b32e016b/)         | Joris LM                           | Royalty Free |
| `desk_exec`        | [Modern Cantilever Executive Desk Dark](https://www.blendkit.com/asset-gallery-detail/002f2264-fe22-4aa6-85b1-ba8e10f6860f/) | Demycs                             | Royalty Free |
| `desk_b`           | [Ikea Desk](https://www.blendkit.com/asset-gallery-detail/8ec762ce-64c6-456f-8089-700868ac0a9f/)                             | Abin Suresh                        | Royalty Free |
| `dining_banquet`   | [Dark oak dining table](https://www.blendkit.com/asset-gallery-detail/09cbfb2b-b092-4fa7-a900-f767c6327ecc/)                 | Joris LM                           | Royalty Free |
| `dining_tasting`   | [Cancun Dining Table](https://www.blendkit.com/asset-gallery-detail/8a877bf3-eba0-4643-9d01-69e89960aadb/)                   | Duy Ngo                            | Royalty Free |
| `table_teak`       | [Antigua Dining Table](https://www.blendkit.com/asset-gallery-detail/55ca3d52-90ab-40f1-afc6-5f6db4734808/)                  | Duy Ngo                            | Royalty Free |
| `table_marble`     | [Round dining table](https://www.blendkit.com/asset-gallery-detail/e1988901-f927-463a-9765-04879b4216e7/)                    | CHEN Mohu                          | Royalty Free |
| `plant_ficus`      | [Ficus tree](https://www.blendkit.com/asset-gallery-detail/df372a0e-bc70-4afa-bca7-4dafe9f8ae75/)                            | Rous Kristall                      | Royalty Free |
| `plant_rubber`     | [Rubber Plant](https://www.blendkit.com/asset-gallery-detail/e8aefa5b-9319-442c-9299-1f5b74ee9c03/)                          | Rick Van Dyk                       | Royalty Free |
| `plant_areca`      | [Areca palm](https://www.blendkit.com/asset-gallery-detail/941e31c1-13b8-4808-a4bf-51458e3c05fc/)                            | Ken Xie                            | Royalty Free |
| `plant_cacti`      | [Potted Cacti](https://www.blendkit.com/asset-gallery-detail/e199d3b5-4c39-492c-a2d5-81b5576e88aa/)                          | Dennis Scheucher                   | Royalty Free |
| `plant_strelitzia` | [Potted Strelitzia](https://www.blendkit.com/asset-gallery-detail/a307dee9-7157-46db-a635-caf46c640e38/)                     | Ken Xie                            | Royalty Free |
| `plant_alocasia`   | [Potted Alocasia Plant](https://www.blendkit.com/asset-gallery-detail/9799b67e-706a-4cd0-8e59-f983b1aec7ec/)                 | Ken Xie                            | Royalty Free |
| `plant_flowerbed`  | [Flower](https://www.blendkit.com/asset-gallery-detail/d5b7bbc5-b802-4f45-8f49-dcfac3cf0f4d/)                                | Soran Mohammadi                    | Royalty Free |
| `flowers_vase`     | [Decorative Flower Vase](https://www.blendkit.com/asset-gallery-detail/0534c6dc-110b-495a-a140-8e5c552329e7/)                | Craft Studios                      | Royalty Free |
| `bbq`              | [Grill](https://www.blendkit.com/asset-gallery-detail/e29e288c-1c4f-4bab-bec1-fc215efacb2d/)                                 | Ján Staňo                          | Royalty Free |
| `pet_bed`          | [Pet Bed](https://www.blendkit.com/asset-gallery-detail/d811ece0-9a60-4b6b-94e6-e401eb86a01d/)                               | Patrik                             | Royalty Free |
| `server_rack`      | [Futuristic Server Room with Displays](https://www.blendkit.com/asset-gallery-detail/f9c26b6c-5091-46db-9a56-4de8e3353ffc/)  | OuterSpaceSimon                    | Royalty Free |
| `dumbbell`         | [Dumbbell](https://www.blendkit.com/asset-gallery-detail/d08dc2d4-bb6e-44f1-a9db-1cd6f7e995ea/)                              | Arfat Ikhte Rohman                 | Royalty Free |
| `bench_press`      | [Bench press](https://www.blendkit.com/asset-gallery-detail/eb1a5394-a02f-4cb0-a5ed-fe8be786f3df/)                           | Dovydas Alytas                     | Royalty Free |
| `speaker`          | [Hi Fi Floor Speaker Brown Wood](https://www.blendkit.com/asset-gallery-detail/aeda8a3f-b37c-4e50-bc87-0bd5c132cd75/)        | Demycs                             | Royalty Free |
| `pedestal`         | [Squared Ionic Classical Pedestal](https://www.blendkit.com/asset-gallery-detail/759f95f7-d214-4881-968e-a3fa9338a27f/)      | Mad Lobster Workshop Dolzall       | Royalty Free |
| `bust_a`           | [Steel Frederik](https://www.blendkit.com/asset-gallery-detail/51f2bdda-23a8-4e86-bf1b-46abbdfc2ecf/)                        | Famous Statues by dadadesign       | Royalty Free |
| `bust_b`           | [Steel Conrad Rantzau](https://www.blendkit.com/asset-gallery-detail/0e056971-7674-4915-826f-f30ada5d5e9f/)                  | Famous Statues by dadadesign       | Royalty Free |
| `books_old`        | [Old books Collection](https://www.blendkit.com/asset-gallery-detail/fa3b8323-08aa-4255-8a89-fd7cfa86d87f/)                  | Mobolaji_3D Dele-Adelodun          | Royalty Free |
| `shelf_books`      | [Decorative Wardrobe and bookcase](https://www.blendkit.com/asset-gallery-detail/d21dc354-8653-4cb3-9285-6d2cb3729f96/)      | AmJViZ                             | Royalty Free |
| `mirror`           | [Wall Mirror](https://www.blendkit.com/asset-gallery-detail/64572e2c-47d9-4f02-9f52-503d3ab23393/)                           | 3D Studio                          | Royalty Free |
| `water_cooler`     | [Water Dispenser](https://www.blendkit.com/asset-gallery-detail/6aa48868-a47a-4b20-a957-796cee0149ed/)                       | Abdelrahman Ahmed                  | Royalty Free |
| `desk_slim`        | [Modern Executive Desk Solid Wood](https://www.blendkit.com/asset-gallery-detail/ab45ad0a-c88e-42c6-a578-1d281cc1e6bb/)      | Demycs                             | Royalty Free |

## Pisos e paredes

| Uso               | Material                                                                                                            | Autor                     | Licença      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------ |
| `walnut_parquet`  | [Dark Herringbone Wood](https://www.blendkit.com/asset-gallery-detail/32e10447-7754-4c95-9ec8-9ae3dacc640a/)        | RADHUNANDAN               | Royalty Free |
| `oak_planks`      | [Floor-natural-oak-Parquet](https://www.blendkit.com/asset-gallery-detail/621afb15-7e7b-4e78-a476-744ef823e6ce/)    | Tomasz Bartkowiak-Ketzler | Royalty Free |
| `calacatta_oro`   | [Calacatta Gold Marble](https://www.blendkit.com/asset-gallery-detail/e00b4281-e0a8-4213-9d01-1911c772c4b0/)        | Lal Mohan                 | Royalty Free |
| `travertine_warm` | [Beige Linear Vein Travertine](https://www.blendkit.com/asset-gallery-detail/30463390-f921-4446-85a3-a5ad4ff5c13d/) | Hemase Adamik             | Royalty Free |
| `marble_cream`    | [Marble textured wallpaper](https://www.blendkit.com/asset-gallery-detail/17694cb1-a2f0-4cec-92a8-a2f589c150f1/)    | Md. Monjur Rahman         | Royalty Free |
| `nero_marquina`   | [Black Marquina Marble](https://www.blendkit.com/asset-gallery-detail/ffc4cd6f-0f46-4e27-b93a-d071dbbd4b6c/)        | Share Textures            | Royalty Free |
| `plaster`         | [Plaster](https://www.blendkit.com/asset-gallery-detail/f91cb348-3e34-40b1-ad75-72f32843c71f/)                      | Share Textures            | Royalty Free |
| `wood_panel`      | [Vertical wood slat](https://www.blendkit.com/asset-gallery-detail/7963341a-97c8-4b16-884b-465e41814015/)           | Md. Monjur Rahman         | Royalty Free |
| `cinema_carpet`   | [Carpet fabric](https://www.blendkit.com/asset-gallery-detail/ed4605be-941b-439c-8fac-c5df7d8205bf/)                | Mat Karmon                | Royalty Free |
| `terracotta`      | [Square terracotta tiles](https://www.blendkit.com/asset-gallery-detail/459f1a13-b7ab-48ce-a26c-38f1f22f6047/)      | Textures Can              | Royalty Free |
| `ashlar`          | [Stone Block Wall 131](https://www.blendkit.com/asset-gallery-detail/8271df59-73d4-4490-872e-fd6c431d5696/)         | James Middleton           | Royalty Free |
| `gym_rubber`      | [Rubber floor](https://www.blendkit.com/asset-gallery-detail/fd1bcf0d-f49a-43a6-9e41-37c07bcf012c/)                 | Felipe de Melo            | Royalty Free |
| `flagstone`       | [Slate Flagstone](https://www.blendkit.com/asset-gallery-detail/5c6afd31-89c7-4de4-b1ea-45fb4325bf3a/)              | KID                       | Royalty Free |
| `basalt_dark`     | [Slate floor](https://www.blendkit.com/asset-gallery-detail/5737da6f-c927-4491-a4a1-9bf20e4f11a2/)                  | antoine f                 | Royalty Free |
