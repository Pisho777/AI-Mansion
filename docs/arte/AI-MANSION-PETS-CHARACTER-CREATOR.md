# AI MANSION — Pets com aparência própria (primeiro teste do criador de personagens)

| Campo | Valor |
| --- | --- |
| Data | 2026-12-11 |
| Agente | Claude Code |
| Branch | `claude/project-thread-ornwzy` (a partir de `claude/project-thread-y4ngpj`, que é `main` 1.3.0 + correção da escada) |
| Pedido | Pets com estilo e modelos próprios, cão e gato, skins personalizáveis (cores e roupas), como primeiro teste de um sistema de criação de personagens com modelo base por espécie, roupas/skins e acessórios |
| Estado | Modelos, sistema de aparência, integração no mundo, editor e testes prontos |

Evidências: `docs/Progress/evidence/pets-3d/`. Registro: `docs/Progress/progresso.md` §68 (`PET-LOOK-*`).

---

## 1. A ideia

Os pets eram cápsulas coloridas. Agora cada pet é **um personagem com aparência própria**, montado em camadas que valem para qualquer personagem futuro:

```
modelo base (por espécie)  →  pelagem (cores + padrão)  →  roupa  →  pescoço  →  cabeça  →  rosto
        dog.glb / cat.glb        shader pet_coat            slots do catálogo, uma peça por slot
```

- **Modelo base**: um GLB por espécie com esqueleto, animações e todas as peças de guarda-roupa já ajustadas a ele (escondidas). Uma nova espécie é um novo GLB e uma entrada no catálogo.
- **Pelagem**: quatro canais de cor (pelagem, detalhes, cor do padrão, olhos) e cinco padrões (liso, bicolor, tigrado, manchas, siamês). As máscaras de cada região estão pintadas no modelo; o shader mistura as cores. Nada de textura por pet: trocar cor é trocar um parâmetro.
- **Guarda-roupa**: slots (roupa, pescoço, cabeça, rosto), uma peça por slot, cada peça com sua cor. A peça declara para quais bases serve (`fits`).
- **Dados, não código**: tudo vem de `godot/assets/appearance/catalog.json`. A aparência salva é um dicionário pequeno dentro do registro do pet; ids desconhecidos são descartados ao carregar, então remover algo do catálogo nunca quebra um save.

## 2. Modelos 3D (criados do zero, sem assets de terceiros)

`scripts/art/pets3d/build_pet.py` (Blender 5.3, linha de comando) constrói cada espécie por script:

| Etapa | Como |
| --- | --- |
| Corpo | Metaballs (cabeça grande, focinho, peito, corpo, quadril, patas, cauda) convertidas em malha, reduzidas e suavizadas: forma macia de chibi |
| Rosto | Olhos grandes com íris colorível, pupila e dois brilhos; olhos fechados ("u") para piscar e dormir; nariz, boca "w", bigodes no gato; posicionados por raycast na superfície da cabeça |
| Orelhas | Cão: caídas; gato: pontudas com parte interna rosa |
| Máscaras | `COLOR_0`: R = detalhes (focinho, peito, barriga, patas, ponta da cauda), G = pontas (orelhas, rosto, patas, cauda), B = interior da orelha |
| Padrão estável | Posição de repouso de cada vértice em `TEXCOORD_0/1`, para listras e manchas não "escorregarem" quando o esqueleto se move |
| Esqueleto | 23 ossos de quadrúpede: `root, hips, spine, chest, neck, head, ear.L/R, tail.1-3`, e por pata `upper/lower/paw` (dianteiras `f_`, traseiras `h_`) |
| Pesos | Distância a cada osso escalada pela espessura daquele membro; cabeça rígida com faixa de transição; orelhas pelo índice da malha |
| Animações (30 fps, em laço) | `idle`, `walk` (passo diagonal), `run` (galope), `sit`, `sleep`, `happy` (pulinhos e cauda abanando) |
| Guarda-roupa | Suéter e capa cortados da própria pele por planos (bordas retas, mesmos pesos), gorro, chapéu de festa, laço, coroa, óculos, coleira com plaquinha, bandana, gravata-borboleta |
| Materiais | `PetCoat`, `PetEye*`, `PetNose`...; peças com `Tint_*` (recebem a cor escolhida) e `Fixed_*` (ouro, lente, pompom, gemas) |

Um comando refaz tudo e copia para o Godot:

```bash
bash scripts/art/pets3d/build_pets.sh          # dog e cat
bash scripts/art/pets3d/build_pets.sh cat      # só o gato
```

Saídas locais (fora do Git, como os outros GLBs): `art-production/pets-3d/<espécie>/` (GLB, prévias, `validation/build_report.json`) e `godot/assets/pets3d/<espécie>/<espécie>.glb`. Os `.import` dos GLBs vão para o Git com compressão de malha desligada (as UVs guardam posições, não coordenadas de textura).

| Espécie | Triângulos (tudo, com as 10 peças) | Pele | Altura | GLB |
| --- | --- | --- | --- | --- |
| Cão | 23 326 | 6 812 | 0,57 m | 0,9 MB |
| Gato | 23 054 | 6 356 | 0,54 m | 0,9 MB |

As peças escondidas não são desenhadas; um pet com duas peças desenha cerca de 10 mil triângulos.

## 3. Sistema de aparência no Godot

| Arquivo | Papel |
| --- | --- |
| `assets/appearance/catalog.json` | Bases (modelo, colisão, velocidades, altura do nome, padrões), clipes, canais de cor, padrões, paletas (pelagem, olhos, tecido), visuais prontos por espécie, slots e peças |
| `scripts/appearance/appearance_catalog.gd` | Leitura do catálogo (`items_for(base, slot)`, `presets(base)`, `model_available`...) |
| `scripts/appearance/character_appearance.gd` | A aparência como dado: `base_id`, `colors`, `pattern`, `pattern_scale`, `items`; `to_dict`/`from_dict` com saneamento, `equip`/`unequip`, `set_base` (remove o que não serve), `apply_preset`, `randomize_look` |
| `scripts/appearance/appearance_applier.gd` | Aplica uma aparência a qualquer modelo que siga o contrato de nomes (`Coat`, `EyesOpen`, `Item_<id>`, materiais `Tint*`/`Fixed*`) |
| `shaders/pet_coat.gdshader` | Pelagem: cores, padrão (bicolor, tigrado, manchas, siamês), interior da orelha, borda de luz |
| `scripts/pets/pet_model_visual.gd` | Instancia o GLB da espécie, toca clipes com mistura, pisca, fecha os olhos ao dormir |
| `scripts/pets/mansion_pet.gd` | Comportamento (navegação, seguir o Master, passear, sentar, dormir, cumprimentar) agora escolhe clipes; colisão e velocidades vêm da espécie; aparência salva no registro |
| `scripts/pets/pet_manager.gd` | Adotar (até 6) e remover pets, nomes livres, saves antigos migrados |
| `scripts/ui/pet_customizer_panel.gd` | Editor de aparência |

Comportamento → animação: andando usa `walk` ou `run` pela velocidade real (correr quando segue o Master de longe); parado usa `idle`; ao fim de um passeio às vezes **senta** (novo) ou **dorme**; perto do Master, `happy`.

Persistência: `user://pets.json` (dentro de `%APPDATA%\ai-mansion\godot`, incluso nos backups) passa para `version: 2` com `appearance` em cada pet. Saves antigos carregam: a cor antiga vira a pelagem, e Biscoito e Pipoca ganham o visual desenhado para eles (gato laranja tigrado com coleira, vira-lata caramelo com bandana). Sem o GLB no build, o pet volta às formas simples, tingido pela pelagem.

## 4. Editor de aparência ([P])

Tecla **P** abre no pet mais próximo do Master (também listado no rodapé de atalhos). ESC, P ou "Pronto" fecham e salvam.

- Esquerda: os pets da casa, **Adotar cão**, **Adotar gato** (até 6) e **Remover pet** (pede confirmação; a casa mantém pelo menos um).
- Centro: prévia 3D que gira sozinha (arraste para girar) e botões para ver cada animação: Parado, Andar, Correr, Sentar, Dormir, Feliz.
- Direita: nome, espécie, visuais prontos (cão: vira-lata caramelo, dálmata, malhado, pretinho, dourado; gato: laranja tigrado, siamês, frajola, cinza tigrado, pretinho), padrão, as quatro cores (paleta + "outra cor" livre) e uma peça por slot com a sua cor.
- Cada mudança aparece ao mesmo tempo na prévia e no pet do mundo. **Desfazer** volta ao visual que o pet tinha ao ser selecionado; **Sortear visual** cria um visual coerente ao acaso.

## 5. Como crescer (próximos modelos base)

1. Nova espécie: adicionar um bloco em `SPECS` do `build_pet.py` (ou outro gerador que respeite os nomes de malha e materiais), rodar `build_pets.sh`, e uma entrada em `bases` + `presets` no catálogo; incluir a espécie em `fits` das peças que servem.
2. Nova peça: modelar no gerador (`Item_<id>`, materiais `Tint_<id>`/`Fixed_*`) e uma entrada em `items`. O editor mostra sem mudança de código.
3. Personagens humanoides: o `AppearanceApplier` e o `CharacterAppearance` não sabem nada de pets; um chibi com malhas `Item_*` usaria o mesmo caminho. O shader de pelagem é específico de pets; humanoides teriam o seu.

## 6. Testes e evidências

| Teste | Resultado |
| --- | --- |
| `godot/tests/test_pet_appearance.gd` (novo) | 221/221: catálogo, saneamento e ida e volta da aparência, sorteio sempre válido, os dois GLBs (23 ossos, 6 clipes, malhas com pele, máscaras e UV2, pés no chão, altura, orçamento de triângulos, uma malha por peça), aplicação (peças visíveis/ocultas, cor das peças, padrão e cor no shader, materiais fixos preservados), olhos ao dormir, humor → clipe, troca de espécie refaz o modelo e a colisão, migração de saves antigos, adotar/limite/remover, persistência da aparência, editor (abrir, editar ao vivo, espécie, desfazer, renomear, adotar, remover com confirmação, sortear, fechar salva) |
| `godot/tests/test_pets.gd` | Continua passando (comportamento, save, arquivo corrompido, pausa) |
| Regressão Godot | 19 testes Godot passam (lista no §68 do progresso) |
| Capturas no jogo | `godot/tests/capture_pets.gd` (janela real 1600 × 900): família de seis pets no jardim, poses, andando, editor, interior |

Desempenho (RTX 4070 SUPER, janela 1600 × 900): jardim com seis pets vestidos ~195 FPS; interior com seis pets ~205 FPS.

| Imagem | Conteúdo |
| --- | --- |
| `pets-01-familia-jardim.jpg` | Seis pets com visuais diferentes ao redor do Master |
| `pets-02-poses.jpg` | Dormindo, sentado, feliz, parado |
| `pets-03-andando.jpg` | Pets passeando no jardim |
| `pets-04-editor.jpg`, `pets-05-editor-edicao.jpg` | O editor e uma edição ao vivo |
| `pets-06-interior.jpg` | Pets no Hall de Entrada |
| `pets-07/08-*-modelo-e-roupas.jpg` | Prévias do Blender: formas, máscaras e as peças |
| `pets-09/10-*-animacoes.jpg` | Quadros das animações |

## 7. Limites conhecidos

- O suéter e a capa são cascas da pele: em poses extremas (dormir enrolado) podem atravessar um pouco o corpo.
- Sentar e dormir não têm transição dedicada; usam a mistura de 0,22 s entre clipes.
- Os nomes dos pets usam o rótulo 3D simples de antes, não as plaquinhas dos personagens.
