# Personagens modulares

Decisão e motivos: [ADR-017](../arquitetura/ADR/017-modular-character-system.md).

![Os 15 primeiros presets](personagens-modulares/presets.jpg)

![Os 8 presets do Master](personagens-modulares/master.jpg)

## Usar

```powershell
# 1. Gera os modelos (cerca de 1 minuto; precisa do Blender 5.x)
bash scripts/art/modular3d/build_modules.sh
# 2. Importa no Godot
Godot --headless --path godot --import
# 3. Abre a cena de montagem
Godot --path godot res://scenes/character_lab.tscn
```

Na cena é possível trocar cada peça, cor e estampa, testar animações, gestos e expressões, sortear, desfazer, salvar presets e copiar um personagem como texto. Os presets do usuário ficam em `user://character_looks.json`.

## O que existe

| Parte | Conteúdo |
| --- | --- |
| Categorias | Maid, Mordomo, Escritório, Casual, Piscina e banho, Frio, Dormir |
| Encaixes (15) | olhos, cílios, sobrancelhas, cabelo, roupa superior, roupa inferior, casaco, meias, calçados, cabeça, rosto, brincos, pescoço, orelhas, cauda |
| Peças (89) | 8 íris, cílios curtos, sobrancelhas grossas, 15 cabelos, 31 roupas, 4 meias, 7 calçados, 22 acessórios |
| Presets (23) | 4 de maid, 3 de escritório, 3 casuais, 5 de piscina, verão, banho, frio e dormir, e 8 do Master |
| Expressões | as 9 pedidas (neutra, feliz, triste, brava, surpresa, sonolenta, envergonhada, confusa, piscadela) e 3 extras |
| Animações | parada, andando, correndo, sentada, trabalhando, digitando, falando, acenando, pensando, dormindo, comemorando |

## O Master e as peças masculinas

O corpo-base é neutro e serve para todos. O que muda o ar do personagem são os cílios curtos, as sobrancelhas grossas, o cabelo e a roupa. Nenhuma peça tem gênero: qualquer personagem veste qualquer cabelo e roupa, e o teste confere isso com o Master.

![Peças trocadas entre o Master e uma maid](personagens-modulares/mistura.jpg)

Dentro do jogo o Master usa o preset `master`, indicado por `look_preset` em `godot/assets/characters3d/catalog.json`. Um visual salvo para ele em `character_looks.json` tem prioridade, e o modelo antigo aparece se as peças não estiverem instaladas. Hermes, Claude, Codex, Antigravity e Clara usam o mesmo campo, cada uma com o preset do seu nome. Um agente novo recebe o visual do seu provedor; um provedor desconhecido recebe o de Hermes com outro tom.

![O Master na mansão e no retrato do diálogo](personagens-modulares/master-no-jogo.jpg)

![Hermes, Claude, Antigravity, Codex e Clara](personagens-modulares/maids-modulares.jpg)

## Guarda-roupa dentro do jogo

Tecla `L` (pode ser trocada nos controles) ou "Guarda-roupa" no menu ⋮. Abre em quem está diante do Master, ou no próprio Master, e a lista no topo escolhe qualquer morador. A mudança aparece no mundo em seguida, no retrato da conversa também, e fica salva. "Voltar ao padrão" devolve o visual do catálogo.

![Guarda-roupa](personagens-modulares/guarda-roupa.jpg)
![Resultado na mansão](personagens-modulares/guarda-roupa-no-jogo.jpg)

- `WardrobePanel` é a cena de montagem (`CharacterLab`) apontada para um personagem do mundo; não há segundo editor.
- O visual é salvo por `look_key()`: `master`, `hermes`, `clara_sim` ou `agent:<perfil>`. Dois agentes do mesmo provedor podem se vestir de formas diferentes. Uma sessão sem perfil usa o visual do seu personagem.
- `Character2DIn3D.refresh_look()` troca o desenho sem interromper clipe, assento, andar oculto ou raio-x. A altura é a do personagem, não a do preset.

## Desempenho

Com 20 personagens na tela, o quadro leva cerca de 10 ms com os modulares e 5 ms com os modelos antigos (mesma máquina e cena, sem limite de FPS). O rosto só escreve o que mudou, e as peças do rosto não projetam sombra. O próximo ganho seria juntar as malhas de cada personagem ou tirar o contorno de longe.

## Arquivos

| Arquivo | Função |
| --- | --- |
| `art-production/characters-3d/modular/chibi_base3.blend` | corpo-base oficial (fonte) |
| `scripts/art/modular3d/build_modules.py` | gera corpo, clipes e módulos |
| `scripts/art/modular3d/fit.py` | mede o corpo e ajusta tecido, pesos e formas |
| `scripts/art/modular3d/{wardrobe,salon,trinkets}.py` | roupas, cabelos, acessórios |
| `scripts/art/modular3d/{tailor,barber}.py` | roupas e cabelos masculinos |
| `scripts/art/modular3d/make_irises.py` | variações da íris |
| `godot/assets/character_modules/library.json` | biblioteca: encaixes, peças, presets, expressões, clipes |
| `godot/assets/character_modules/rig_contract.json` | contrato do esqueleto (gerado, não editar) |
| `godot/scripts/characters/modular/character_look.gd` | o que o personagem veste (dados) |
| `godot/scripts/characters/modular/character_assembler.gd` | valida e monta |
| `godot/scripts/characters/modular/{face_controller,gesture_layer,head_layer,cloth_layer}.gd` | camadas sobre o clipe |
| `godot/scripts/characters/modular/look_store.gd` | presets e visual de cada personagem, em disco |
| `godot/scripts/ui/wardrobe_panel.gd` | guarda-roupa dentro do jogo |

`finish_base.py` e `hand_edit.py` registram como a base foi preparada a partir do arquivo esculpido à mão, que não está no repositório. Não são necessários para gerar as peças.

## Criar uma peça

1. Escreva a função em `wardrobe.py`, `salon.py` ou `trinkets.py`, medindo o corpo com `Fit` em vez de usar coordenadas fixas.
2. Use os materiais `Tint_primary`, `Tint_secondary` e `Tint_accent` no que o usuário pode colorir e `Fixed_*` no resto. A UV do tecido é em metros, para a estampa ter sempre o mesmo tamanho.
3. Registre em `library.json` com `status: "draft"`. Ela só entra na biblioteca quando o Pisho aprovar e o status virar `approved`.
4. Gere só a peça com `build_modules.sh <id>`, importe e rode o teste.

Campos que evitam peças atravessando:

| Campo ou forma | Uso |
| --- | --- |
| `hides` | regiões do corpo escondidas sob a peça |
| `paint` | regiões da pele pintadas (meias, short sob a saia) |
| `occupies` / `rejects` | outro encaixe que a peça ocupa / tags com que não combina |
| `covers_hair` + forma `hat` | o cabelo abaixa sob o chapéu |
| `covers_shin` + forma `boots` | a calça estreita dentro da bota |
| `replaces` | partes do rosto-base que a peça substitui (cílios, sobrancelhas) |
| `under` | o acabamento da meia some sob a calça ou a bota |
| formas `seat_L` / `seat_R` | a saia assenta no colo conforme o quadril dobra |

## Validar

```powershell
Godot --headless --path godot -s res://tests/test_modular_characters.gd
Godot --path godot --position 5000,5000 -s res://tests/capture_modular_characters.gd -- --out=<pasta> --only=lineup,legs,gestures
```

O teste cobre todas as peças contra o contrato do esqueleto, combinações de cabelo e roupa, clipes compartilhados, recusas, expressões, gestos, saias e persistência. As capturas mostram o que um teste não vê: tecido atravessando, costuras e silhueta.

## Limites conhecidos

- Saias curtas deixam os joelhos à mostra quando a personagem senta. O short por baixo é pintado na pele.
- Casaco duffle e cardigã não vestem por cima de mangas largas. O duffle também não veste sobre saia rodada.
- O guarda-roupa lista quem está na mansão naquele momento. Um agente que não aparece no mundo não pode ser vestido.
