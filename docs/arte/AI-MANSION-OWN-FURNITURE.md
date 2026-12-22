# Móveis próprios (`OWN-ASSETS-01`)

41 modelos próprios, todos feitos por código no Blender. Antes e agora:

![Estar, cozinha e suíte master](moveis-proprios/casa-1.jpg)
![Suíte de hóspedes, entrada, reuniões e salão](moveis-proprios/casa-2.jpg)

## Piloto que definiu o caminho

Dez peças. Colunas: antes, tudo no Blender (escolhido) e misto com Modly.

![Sala do chefe, estar e jantar](moveis-proprios/comparacao-1.jpg)
![Biblioteca, café e gestão](moveis-proprios/comparacao-2.jpg)

## Como a troca funciona

O código que mobilia o mundo continua pedindo o arquivo original. `godot/scripts/world/model_library.gd` tem a tabela `RULES` que responde com a peça nova de `godot/assets/models/furniture/`. Cada peça mantém tamanho, origem e frente (+Z) da original, com uma malha e um material. Sem o arquivo, fica o modelo original. O Builder usa a mesma tabela por `pick_path`.

Uma regra pode ter palavras do nome do objeto, quando o mesmo arquivo antigo servia para coisas diferentes: `bookshelf.glb` vira guarda-roupa em `Guest1Wardrobe`, prateleira de toalhas em `SpaTowelShelf` e estante nos demais.

Os GLBs dessa pasta são versionados, ao contrário dos demais, para que qualquer worktree gere o jogo com os móveis novos.

## Caminho A: Blender por código

```bash
blender -b -P scripts/art/furniture3d/blender_build.py -- <pasta de saída> [peça ...]
```

Todas levam cerca de 3 minutos, só na CPU; dividir os nomes em três ou quatro processos leva 2.

| Arquivo | Conteúdo |
| --- | --- |
| `kit.py` | materiais pintados, peças arredondadas, textura e exportação |
| `pieces_office.py` | as dez peças do piloto |
| `pieces_house.py` | o resto da casa e do jardim |

Chamas e lâmpadas usam materiais `glow`, que geram uma segunda textura só com a luz.

Ainda são os antigos: fonte, topiarias, cerejeira, árvores do jardim e os objetos montados com blocos no próprio código (mesa de banquete, aparador, criados-mudos, banheiros, academia, servidores).

## Caminho B: Comfy, Modly e AutoRemesher

Um programa de GPU aberto por vez. Exemplo com a pasta de trabalho `W`:

1. `gen_references.py`: imagem de referência (Z-Image Turbo), cerca de 11 s cada.
2. `gen_modly.sh $W shape peça:semente`: forma (Trellis.2), 150 a 231 s cada.
3. `retopo.sh $W peça`: pele fechada (`prep_modly.py`) e malha em quads (AutoRemesher 1.2.0).
4. `gen_modly.sh $W texture peça:semente`: pintura, 96 a 151 s cada.
5. `blender_bake_low.py`: cor e relevo passados para a malha leve.

| Peça | Resultado |
| --- | --- |
| Forma bruta do Modly | 4 a 21 milhões de triângulos, inutilizável direto |
| Poltrona, cadeira de jantar, planta | cerca de 5 mil faces, 99% quads, mais escuras no jogo |
| Cadeira de escritório | um braço saiu rasgado da geração |
| Estante | forma gerada, não finalizada |

O assento da poltrona do Modly ficou 5 cm mais baixo que o original; seria preciso ajustar a altura antes de usar.

## Licenças

| Ferramenta | Licença | Observação |
| --- | --- | --- |
| Z-Image Turbo | Apache-2.0 | livre |
| Trellis.2 (código e pesos) | MIT | livre |
| AutoRemesher 1.2.0 | MIT | livre |
| nvdiffrast 0.4.0 (usado pelo Modly na pintura) | não comercial | usar só em teste; trocar essa etapa antes de publicar peças pintadas no Modly |
| Hunyuan3D 2.1 | restritiva | proíbe usar e exibir o resultado na UE, no Reino Unido e na Coreia do Sul; não usado nos móveis |

As peças do Modly não são versionadas nem distribuídas.
