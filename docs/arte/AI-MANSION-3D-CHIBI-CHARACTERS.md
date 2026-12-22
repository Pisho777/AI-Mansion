# AI MANSION — Personagens chibi 3D (relatório técnico)

| Campo | Valor |
| --- | --- |
| Data | 2026-12-11 |
| Agente | Claude Code |
| Branch | `claude/project-thread-vb5ths` |
| Escopo | Master, Hermes, Claude, Antigravity e Codex como modelos 3D estilizados no mundo Godot |
| Estado | Os cinco personagens produzidos, integrados e validados no cliente Godot |

Evidências: `docs/Progress/evidence/chibi-3d/`. Registro no progresso: `docs/Progress/progresso.md` §60 (`CHIBI-3D-*`).

> **Aposentado em 2026-12-22.** Os cinco modelos deste processo foram retirados do jogo por decisão do Pisho: a licença do Hunyuan3D 2.1 não permite uso na União Europeia, no Reino Unido e na Coreia do Sul. Os personagens agora são montados por peças ([AI-MANSION-MODULAR-CHARACTERS.md](AI-MANSION-MODULAR-CHARACTERS.md)). O texto abaixo fica como histórico; `chibi_anim_library.py` e o `catalog.json` continuam em uso.

---

## 1. Pipeline adotado

```
conceito (prompts.json) → imagem de referência (Gemini/Nano Banana via Antigravity CLI)
  → forma 3D (Hunyuan3D 2.1 no Modly, octree 384, 30 passos)
  → redução para 30 mil triângulos (Blender, colapso)          ← antes de texturizar
  → textura (Trellis 2 SLaT no Modly, atlas 2048, 16 passos)
  → rig automático (Blender: esqueleto chibi de 20 ossos, bone heat + correções chibi)
  → biblioteca de 26 animações procedurais (mesma para todos)
  → textura de olhos fechados para piscar (projeção frontal + bake Cycles)
  → GLB → godot/assets/characters3d/<id>/ → catálogo → Character2DIn3D
```

Um comando refaz um personagem inteiro:

```bash
bash scripts/art/chibi3d/build_character.sh <id> reference/<id>_ref_v1.jpg <altura_m> <seed>
SKIP_MODLY=1 bash scripts/art/chibi3d/build_character.sh ...   # só rig, animações e piscar
```

| Arquivo | Papel |
| --- | --- |
| `scripts/art/chibi3d/prompts.json` | Estilo comum e descrição de cada personagem |
| `scripts/art/chibi3d/gen_reference.sh` | Gera a imagem de referência pelo Antigravity CLI (`agy -p ... --mode accept-edits`) |
| `scripts/art/chibi3d/modly_client.py` | Cliente REST do Modly (`shape`, `texture`, `models`) |
| `scripts/art/chibi3d/blender_decimate.py` | Junta, limpa vértices duplicados e reduz a malha |
| `scripts/art/chibi3d/chibi_rig.py` | Normaliza (Z para cima, frente −Y, altura, pés no chão), acha pescoço/ombros/mãos/pés, cria o esqueleto, pesa a malha, ajusta o material, gera as animações e exporta o GLB |
| `scripts/art/chibi3d/chibi_anim_library.py` | As 26 animações procedurais, em quatérnios por osso |
| `scripts/art/chibi3d/blender_pose_sheet.py` | Folha de poses para validação visual |
| `scripts/art/chibi3d/blender_inspect.py` | Estatísticas e vistas de qualquer GLB |
| `scripts/art/chibi3d/blender_blink.py` | Textura de olhos fechados |
| `scripts/art/chibi3d/eye_overrides.json` | Posição dos olhos medida à mão quando a detecção automática falha |
| `scripts/art/chibi3d/build_character.sh` | Encadeia tudo e copia para o Godot |

Pastas de produção (locais, binários fora do Git): `art-production/characters-3d/<id>/{reference,source,rig,validation}`. Os relatórios `validation/rig_report.json` vão para o Git.

## 2. Ferramentas e justificativa

| Etapa | Ferramenta | Por quê |
| --- | --- | --- |
| Referência 2D | Gemini (Nano Banana) pelo Antigravity CLI | Única geração de imagem disponível sem login manual; o Gemini web pedia senha e não foi usado. Gera frente em A‑pose com fundo branco, que é o que os modelos de imagem‑para‑3D precisam |
| Forma 3D | Hunyuan3D 2.1 (Modly, local, RTX 4070 SUPER) | Melhor silhueta e proporção chibi entre os modelos instalados; Trellis 2 sozinho deu cabelo e mãos mais fracos; PartCrafter separa peças, mas sem qualidade de personagem |
| Textura | Trellis 2 SLaT refine (Modly) | Texturiza uma malha existente a partir da mesma referência, então a textura é feita sobre a malha já reduzida, sem borrar o atlas |
| Redução, rig, animação | Blender 5.3.1 (linha de comando) | Gratuito, scriptável, exporta GLB com várias ações; bone heat dá pesos melhores que envelopes para corpos chibi |
| Motor | Godot 4.7.2 | Cliente principal do app instalado (ADR‑010); importa GLB com esqueleto e animações sem plugin |

Nenhum serviço pago, nenhuma credencial nova. Tudo roda na máquina local.

## 3. Geração dos modelos

- Estilo comum: chibi de ~2,5 cabeças, proporção de figura colecionável, olhos grandes pintados, cores pastel, roupa com silhueta legível de cima. A referência de Hermes (`style_anchor.jpg`) é usada como âncora de estilo para os outros quatro.
- Designs originais: nenhum copia personagem existente. O design de Claude não usa o logotipo da empresa (bordado de estrela de 8 pontas, cardigã terracota, pena no cabelo). AFK Journey foi só referência de acabamento.
- Forma: Hunyuan3D 2.1, octree 384, 30 passos, seeds 42 (Hermes), 7 (Master), 11 (Claude), 13 (Antigravity), 17 (Codex). Saída de 0,6 a 1,1 milhão de triângulos.
- Redução para 30 mil triângulos **antes** de texturizar. Reduzir depois espalhava o atlas e deixava a textura pontilhada (testado e descartado na Etapa B).

## 4. Texturização e materiais

- Trellis 2 SLaT sobre a malha de 30 mil triângulos: resolução 1024, atlas 2048 × 2048, 16 passos.
- Um material por personagem. No Blender: metálico 0, rugosidade 0,78, especular 0,25, mapas de metal/rugosidade desligados (o modelo de textura inventava brilho metálico em pele e tecido).
- No Godot (`ChibiModelVisual`): rugosidade 0,82, especular 0,3, borda de luz (rim) 0,28 para separar o personagem do chão, filtro anisotrópico.
- Texturas importadas com compressão de VRAM e mipmaps (inclusive a de olhos fechados, para a troca não mudar a nitidez).

## 5. Rig e animações

Esqueleto único `ai-mansion-chibi-v1`, 20 ossos: `root, hips, spine, chest, neck, head, shoulder/upper_arm/forearm/hand .L/.R, thigh/shin/foot .L/.R`. Rolos alinhados à frente do personagem: X local é a dobradiça (+X dobra para a frente), Z o plano frontal, Y a torção. Assim uma animação serve para todos.

Pontos de referência automáticos: pescoço no ponto mais recuado do perfil frontal entre 48 % e 71 % da altura; ombros 4,5 % abaixo; largura dos ombros limitada pela distância das mãos; mãos nos extremos laterais; pés por agrupamento.

Pesos: bone heat do Blender com correções para chibi: cabeça rígida acima do pescoço (com faixa de transição), raio de braço medido por personagem e pesos de braço muito longe do braço devolvidos ao peito, suavização, máximo 4 ossos por vértice. Uma proteção de roupa (`--no-cloth-guard` desliga) tira do braço tudo o que fica abaixo da ponta da mão e, do lado de dentro do braço, tudo fora do miolo da manga; isso reduz a saia, o casaco e o cabelo longo que seguiam o braço ao acenar.

| Personagem | Altura | Triângulos | Pescoço (fração da altura) | Vértices de braço corrigidos |
| --- | --- | --- | --- | --- |
| Master | 1,33 m | 29 998 | 0,58 | 2 695 |
| Hermes | 1,25 m | 29 980 | 0,61 | 6 940 |
| Claude | 1,25 m | 29 980 | 0,62 | 3 332 |
| Antigravity | 1,22 m | 29 998 | 0,57 | 1 388 |
| Codex | 1,25 m | 29 995 | 0,60 | 4 100 |

Biblioteca de 26 clipes (30 fps), iguais para todos: `idle`, `idle_alt`, `walk`, `run`, `think`, `talk`, `wave`, `greet`, `apologize`, `attention`, `work`, `use_tools`, `read`, `inspect`, `request_approval`, `failure`, `celebrate`, `surprised`, `sleep`, `sit`, `stand_up`, `drink`, `carry`, `stretch`, `dance`, `interact`.

Piscar: os olhos são pintados na textura, então piscar é troca de textura. `blender_blink.py` renderiza a cabeça de frente sem luz, encontra os olhos (ou usa a caixa medida em `eye_overrides.json`), pinta pálpebras fechadas e projeta de volta no atlas com bake. No jogo os olhos fecham por 0,12 s a cada 2,2 a 5,5 s (15 % piscadas duplas) e ficam fechados durante `sleep`.

## 6. Integração no jogo

| Peça | O que faz |
| --- | --- |
| `godot/assets/characters3d/catalog.json` | Personagens (modelo, altura, apelidos, tipos de agente), clipes com laço, mapa de animações lógicas → clipes, velocidades de caminhar/correr, personagem de reserva |
| `characters/character_visual_catalog.gd` | Resolve `id → apelido → tipo de agente → reserva`; só aceita modelo que existe |
| `characters/chibi_model_visual.gd` | Instancia o GLB, toca clipes com mistura de 0,2 s, escolhe andar/correr pela velocidade real, gira para a direção do movimento ou da tela, visibilidade por andar, raio‑X, piscar |
| `character_2d_in_3d.gd` | Tenta o modelo 3D primeiro. O sprite continua carregado, oculto, como caminho de compatibilidade (`--sprites` ou modelo ausente); os testes de sprite continuam válidos |
| `session_bot_npc.gd` | Cada conversa usa o modelo do seu provedor (`characterId`, `providerKind`); tipo desconhecido usa Hermes tingida |
| `master_player.gd`, `ai_agent_npc.gd` | Ao chegar perto, o personagem vira para o Master e faz `attention`; ao interagir, `greeting` (só se estiver parado, nunca interrompe trabalho) |

As animações seguem só estados reais: os nomes lógicos já usados pelo jogo (`thinking`, `working`, `using_tools`, `reading`, `requesting_approval`, `failure`, `celebrating`, `sleeping`, `seated`, `standing_up`...) vêm do estado operacional do backend (Hermes, bots de sessão) e do controle do Master. Nada é tocado ao acaso, exceto `idle_taunt` depois de tempo parado, como já era com sprites.

Separação mantida: identidade (catálogo/ids) · estado (backend e NPCs, sem mudança) · visual (`ChibiModelVisual`) · modelo (GLB) · animação (clipes + mapa) · renderização (material e câmera do mundo).

## 7. Comparação antes / depois

| | Sprites (antes) | Chibi 3D (agora) |
| --- | --- | --- |
| Personagens com arte própria | Master e Hermes; as conversas de Claude, Antigravity e Codex apareciam como Hermes tingida | Os cinco com modelo próprio; só provedores desconhecidos usam Hermes tingida |
| Direções | 8 direções desenhadas | Rotação contínua |
| Animações | 41 por folha, 2 personagens | 26 clipes compartilhados, 5 personagens |
| Iluminação | Sprite plano com sombra em disco | Luz e sombra reais do mundo, borda de luz |
| Novo personagem | Desenhar 41 animações × 8 direções | Uma referência e um comando |

Imagens: `chibi-05-antes-sprites.jpg` (mesma cena no modo `--sprites`; ali os três agentes sem folha aparecem com a folha padrão do `Character2DIn3D`, a do Master) e `chibi-01-jogo-cinco-personagens.jpg`.

## 8. Testes e evidências

| Teste | Resultado |
| --- | --- |
| `godot/tests/test_chibi_characters.gd` (novo) | 159/159: catálogo, esqueleto, ossos, pele, material texturizado, faixa de triângulos, todos os clipes, altura, pés, origem, mapeamento de ids, resolução, comportamento no `Character2DIn3D` (estados, laço, retorno de um tiro, sentar/levantar, visibilidade, raio‑X, virar, andar/correr), `--sprites`, reserva tingida, bots por provedor |
| Regressão Godot | `test_godot_mvp`, `test_graphics_rendering`, `test_session_bots` 52/52, `test_ui_experience_flows` 41/41, `test_world_levels`, `test_visual_polish`, `test_pets`, `test_builder_system`, `test_estate_lots`, `test_surface_system`, `test_terrain_mvp`, `test_vegetation`, `test_world_time`: todos passam |
| Captura no jogo | `godot/tests/capture_chibi_lineup.gd` (janela real, 1600 × 900): cinco personagens juntos, estados, interior |

Desempenho (mesma cena, RTX 4070 SUPER, média de 2 s):

| Vista | Modo | FPS | Draw calls | Primitivas | VRAM |
| --- | --- | --- | --- | --- | --- |
| Jardim, cinco personagens | sprites | 193 | 132 | 192 mil | 905 MB |
| Jardim, cinco personagens | chibi 3D | 195 | 132 | 342 mil | 955 MB |
| Interior, zoom padrão | sprites | 181 | 281 | 158 mil | 905 MB |
| Interior, zoom padrão | chibi 3D | 173 | 281 | 218 mil | 955 MB |

Mesmo número de draw calls; o custo é de triângulos (30 mil por personagem) e 50 MB de VRAM, sem perda perceptível de FPS.

## 9. Limitações conhecidas

- Partes longas (saia de Hermes, casaco de Master e principalmente as mangas largas do cardigã de Claude) ainda acompanham um pouco o braço em `wave` e `celebrate`, menos depois da proteção de roupa. Não há ossos de roupa ou cabelo.
- Os olhos são pintados: não há expressões faciais nem boca animada; `talk` é só corpo. O piscar tem pequenos remendos visíveis de muito perto.
- A detecção automática dos olhos falha quando cabelo escuro toca os olhos ou há óculos (Master, Claude, Antigravity, Codex usam caixas medidas à mão em `eye_overrides.json`).
- O Master tem animações dirigidas pelo controle; os estados `waving`/`seated` forçados de fora são substituídos pelo próximo quadro de movimento, como antes.
- Rótulos: o nome dos bots de sessão e os rótulos flutuantes do Master e de Hermes (`main.gd`, duas linhas) agora usam a altura do modelo (`visual_top_height()`), em vez dos 1,62–1,65 m dos sprites. Na captura com `--resolution 1600x900` e escala de tela do Windows, a projeção de rótulos do HUD (`_project_to_hud`) sai deslocada; é anterior a este trabalho e não aparece nos testes de UI.
- O renderer Electron/Phaser (modo de desenvolvimento) continua com sprites; só o cliente Godot recebeu os modelos.
- O retrato da conversa (VN) continua o retrato anime de Hermes; os outros não têm retrato.
- Os GLB e texturas ficam fora do Git, como os sprites; precisam ir no instalador.
- O plano (Phase 01 §2.2) ainda descreve personagens em pixel art 2D. Essa direção nova precisa ser confirmada lá.

## 10. Como adicionar um personagem

1. Escreva a descrição em `scripts/art/chibi3d/prompts.json` (cabelo, olhos, roupa, acessório de identidade; nada copiado de personagem existente).
2. Gere a referência: `bash scripts/art/chibi3d/gen_reference.sh <id> v1`. Confira frente, A‑pose, fundo branco, corpo inteiro.
3. Abra o Modly (`C:\Users\<user>\AppData\Local\Programs\Modly\Modly.exe`, API em `127.0.0.1:8765`).
4. Rode `bash scripts/art/chibi3d/build_character.sh <id> reference/<id>_ref_v1.jpg <altura> <seed>`.
5. Confira `validation/poses_front.png`, `poses_34.png` e `validation/blink/`. Se o piscar não sair, meça os olhos em `validation/blink/_blink_front.png` e adicione em `eye_overrides.json`; rode de novo com `SKIP_MODLY=1`.
6. Adicione o personagem em `godot/assets/characters3d/catalog.json` (`model`, `height_m`, `aliases`, `agent_kinds`).
7. Rode `Godot --headless --path godot --import` e `tests/test_chibi_characters.gd`.

Não rode a geração (Modly) e renderizações pesadas do Blender ao mesmo tempo: na produção o servidor do Modly caiu uma vez com as duas cargas juntas.
