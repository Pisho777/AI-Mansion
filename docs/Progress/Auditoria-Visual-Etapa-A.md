# AI MANSION — Auditoria visual e técnica do mundo (Etapa A)

| Campo | Preenchimento |
| --- | --- |
| Data | 2026-12-11 |
| Agente | Claude Code |
| Branch base | `claude/project-thread-rbj7po` (release 1.2.0) |
| Pedido | Master: auditoria do ambiente antes da evolução visual (Etapas B a E) |
| Escopo desta etapa | Somente leitura e medição. Nenhum código, asset, ADR ou contrato foi alterado. |
| Evidências | `docs/Progress/evidence/visual-audit-a/` |

> As Etapas B a E aguardam a aprovação do Master. As decisões pedidas estão na seção 9.

---

## 1. Alvo correto

O jogo em execução é o **cliente Godot 4.7.2** em `godot/` (Forward+, cena `res://scenes/main.tscn`),
empacotado pelo `scripts/build-godot.mjs` e embutido no app desktop 1.2.0. O projeto Electron/Phaser
(`src/`) é a Central e o backend; ele não desenha o mundo. Os protótipos `terrain_mvp_demo.gd` e
`mapa_lotes_demo.gd` são demonstrações isoladas e **não** entram no mundo principal.
`Referencia/my-virtual-office` não foi usado.

Cadeia do mundo principal: `main.gd` → `MansionEnvironmentBuilder.build_continuous_estate()` →
`MansionArchitecture` (níveis, paredes, telhados, gramado e caminhos fixos) + `MansionRooms` (móveis,
luzes) + `NatureProps` (vegetação) + `EstateLotWorld` (chão dos lotes) + `BuilderWorld`/`SurfaceLayer`
(construção do jogador) + `StylizedAtmosphere` (grade de luz por hora).

**Direção artística e ADRs:** a ADR-004 (aceita) mantém personagens em chibi pixel art e atmosfera de
fantasia elegante; a revisão de 06/12 (render nativo 1:1) só exige filtro `NEAREST` nos sprites. O
ambiente pintado e filtrado pedido agora cabe nessa ADR, sem alterá-la. O item 2.2 do
`Phase 01-Planning.md` ainda fala em "2D pixel art isométrico" para o mundo; ele ficou desatualizado em
relação às ADR-004 (rev.) e ADR-010, mas não foi editado.

## 2. Estado visual atual (capturas a 1920×1080, Vulkan, qualidade Alta)

| Captura | O que mostra |
| --- | --- |
| `atm/atm-07h.jpg`, `atm-12h.jpg`, `atm-17h.jpg`, `atm-21h.jpg` | Jardim frontal em quatro horários |
| `zoom-grama-caminho.jpg` | Gramado e caminho de perto |
| `zoom-noite-janelas-postes.jpg` | Fachada e postes à noite |
| `zoom-tapete-filtro-nearest.jpg` | Tapete e mármore do Salão de perto |
| `recon/recon-01..06` | Visão geral, salão, escadaria, pátio, pets |
| `levels/b5-*` | Cada nível (solo, 1º, 2º, mirante, subsolo) |
| `etapa-a-proposta-segundo-andar.jpg` | Leitura da planta e proposta do 2º andar |

Leitura geral: a casa já tem volumes, iluminação filmic com bloom e SSAO, telhados, níveis com fade e
vegetação de modelos estilizados. O que ainda a faz parecer "cena técnica" é o chão, os materiais e a
noite.

## 3. Problemas identificados

### 3.1 Terreno, grama e caminhos (prioridade alta)

1. **Gramado é uma textura plana** (`grass_warm.png`) repetida em lajes-caixa (`Lawn_*` em
   `mansion_architecture.gd:429`, chão dos lotes em `estate_lot_world.gd:220`). Não há grama 3D, nem
   vento, nem variação de altura (`zoom-grama-caminho.jpg`).
2. **Caminhos são lajes retangulares de `cobble.png`** com borda reta de régua sobre o gramado
   (`Path_*`, `FountainPlaza`). Não há transição grama/caminho.
3. **Não existe uma camada lógica única de superfícies do chão.** O chão é a soma de quatro fontes:
   lajes fixas da arquitetura, chão dos lotes, peças do `SurfaceLayer` do Builder (grade de 0,5 m,
   ocupação por `floor:gx,gz`, sinal `surfaces_changed`) e o `TerrainProperty` com splat por vértice,
   que só existe nos demos. A máscara de grama da Etapa B precisa unir essas fontes.
4. Canteiros com flores em **cubos coloridos** e topiarias em cones empilhados destoam dos modelos
   novos de vegetação.

### 3.2 Materiais (prioridade alta)

1. **Quase todas as texturas do ambiente usam `TEXTURE_FILTER_NEAREST`** (`MansionMaterials.get_pixel_mat`
   e os `.tres` das superfícies com `texture_filter = 0`). Resultado: mármore lavado, pedra em blocos
   serrilhados e o medalhão do tapete em degraus de pixel (`zoom-tapete-filtro-nearest.jpg`). Só a
   grama já usa filtro linear com mipmaps.
2. Nenhum material tem normal map, variação por ruído ou camada de desgaste; madeira, pedra e mármore
   se distinguem só pela cor.
3. Família de superfície `dirt` usa `terracotta_tile.png` (o nome "Terra" não corresponde à textura).
   Nenhuma família tem `variant_scenes`: as peças viram `BoxMesh` com aro, sem as variantes de borda e
   canto previstas no `SurfaceFamilyConfig`.
4. Telhado em azul chapado (PBR sem textura) e fachada com o mesmo bloco de pedra em todos os níveis.

### 3.3 Vidro e janelas (prioridade média)

1. Janelas usam `window_warm_glass` emissivo (energia 1,2) **dia e noite**: ao meio-dia parecem
   retângulos creme colados na fachada (`atm-12h.jpg`).
2. Vidro da estufa é alfa simples (0,32), sem fresnel, reflexo ou tom; o telhado de vidro é opaco.

### 3.4 Iluminação e noite (prioridade alta)

1. **O grupo `dynamic_lights` está vazio.** `main.gd:397` ajusta as luzes noturnas por esse grupo, mas
   nenhuma luz entra nele (`grep add_to_group` sem resultado). As 14 luzes internas (`MansionRooms._spawn_light`) ficam com a mesma
   energia de dia e de noite.
2. **Postes do jardim não emitem luz.** O item `poste_jardim_1` existe no catálogo, mas é só modelo; à
   noite o jardim fica escuro e verde-saturado (`zoom-noite-janelas-postes.jpg`).
3. O ambiente noturno é cor fixa (`AMBIENT_SOURCE_COLOR`); não há luz de céu nem reflexos.

### 3.5 Passagem do tempo: causa das transições truncadas (prioridade alta)

O relógio (`main.gd:190`, 0,08 h por segundo, ciclo de 5 min) e a grade (`stylized_atmosphere.gd`)
estão misturados e têm seis causas de salto:

| # | Causa | Efeito na tela |
| --- | --- | --- |
| 1 | O sol não descreve um arco: só o *pitch* muda e o *yaw* é fixo (40°). Entre 18,3 h e 19,5 h o pitch volta de 16° para 52° e a mesma luz vira "lua" | As sombras atravessam a cena e voltam em ~15 s (pico de 3,6°/s às 18,9 h) |
| 2 | Interpolação com `smoothstep` por trecho | A mudança para em cada keyframe e acelera no meio: anda em "solavancos" |
| 3 | Luzes por limiar booleano (`is_night`, `is_dusk`) | Postes/luzes pulam de energia às 17 h, 19 h e 6 h |
| 4 | `interior_bias` 0 ↔ 0,4 ao trocar de área | O sol muda de intensidade num quadro |
| 5 | Botão de hora pula 14 h ↔ 21,5 h | Salto instantâneo dia/noite |
| 6 | A hora não é salva (`_save_state` não grava `time_of_day_hours`) e não há modo tempo real | Ao reabrir volta sempre para 21,5 h |

### 3.6 Arquitetura x planta (prioridade alta, depende de decisão)

A casa atual tem 28 × 18 m (X −14..14, Z −14..4), cinco cômodos no 1º andar, três pavimentos acima do
solo mais subsolo, estufa colada no canto sudeste e gazebo no jardim da frente. A planta pede outra
casa: cerca de 21 cômodos no térreo, estufa e gazebo destacados nos cantos do fundo, terraço
posterior, dois chafarizes, portão e parterres. É uma reconstrução, não um ajuste (seção 6).

## 4. Desempenho medido

Máquina: RTX 4070 SUPER, Ryzen 5 5500, 1920×1080, qualidade Alta, VSync ligado.

| Cena | FPS | Draw calls | Objetos | Primitivas |
| --- | --- | --- | --- | --- |
| Jardim + lotes + vegetação em vista (tour atmosfera) | 119 (limite do VSync) | 6.259 | 10.298 | 697.510 |

- O FPS está preso no VSync; o indicador útil são os **6.259 draw calls**, alto para uma cena desse
  tamanho. Origem: 502 modelos de vegetação instanciados um a um (`nature_props.gd`, sem MultiMesh),
  peças de superfície com 1 a 3 `MeshInstance3D` cada (`surface_layer.gd`), cada trecho de parede como
  caixa separada e texturas embutidas de ~9 MB por árvore.
- Grama 3D com um nó por tufo dobraria isso. A Etapa B precisa usar MultiMesh por bloco.

Testes de linha de base (headless, código atual): `test_visual_polish`, `test_surface_system`,
`test_terrain_mvp`, `test_world_levels` passaram.

## 5. Sistemas reutilizáveis

| Sistema | Reuso proposto |
| --- | --- |
| `SurfaceLayer` (ocupação por célula, `surfaces_changed`, persistência) | Fonte da máscara de grama; o sinal já permite atualizar só o bloco alterado |
| `SurfaceFamilyConfig` + `SurfaceCatalog` (descoberta de `.tres`) | Novos materiais de piso entram como `.tres`, sem mudar código de colocação/remoção |
| `terrain_stylized.gdshader` (ruído fbm, mistura grama/terra/rocha) | Base do shader de chão pintado com bordas orgânicas |
| `StylizedAtmosphere` (keyframes, filmic, bloom, SSAO) | Continua como camada visual única; ganha curvas contínuas e órbita do sol |
| `GraphicsSettings` (`user://graphics_settings.json`) + painel `[G]` | Padrão para salvar o modo de tempo e a densidade da grama |
| `WorldLevels`, `BuildingLevel`, `SmartWallSystem` | Mantidos; a nova arquitetura registra as peças do mesmo jeito |
| `EstateLotMap`/`EstateLotWorld` | Mantidos; a grama dos lotes usa a mesma máscara |
| `NatureProps`, catálogo `cerca_viva` (6 peças) e `GODOT-MODULAR-HEDGES.md` | Base das cercas vivas e da vegetação complementar |

## 6. Leitura da planta do térreo

Fonte: `Referencia/Planta da mansão.png` (lida e interpretada, não copiada para o projeto).

**Identificado:** lote de 60 × 50 m, norte para cima e entrada ao sul pelo portão; Salão Principal
12 × 10 m com escadas curvas gêmeas no centro; Hall de Entrada 8 × 7 m com escadaria externa de 8 m;
ala oeste (Biblioteca, Leitura, Escritório Tecnológico, Reuniões, lavabos, banho) com Corredor Oeste
de 2,5 m; ala leste (Música, Estar Principal, Jantar, Copa, Cozinha, Adega, Despensa, Preparo) com
Corredor Leste de 2,5 m; ala de serviço ao sudeste (Depósito, Lavanderia, Quarto e Banho de
funcionários, Máquinas) com Corredor de Serviço de 2 m; terraço posterior 12 × 4 m; estufa 8 × 6 m
(noroeste) e gazebo octogonal 6 × 5 m (nordeste) separados da casa; chafarizes ao norte e ao sul;
parterres de cerca viva na frente; cerca perimetral e cerca de 30 postes; anel de caminhos em volta da
casa. A legenda indica "Projeção do 2º andar (vazio / pé-direito duplo)", que leio como o Salão
Principal com pé-direito duplo.

**Limitações da imagem (precisam de decisão):**

1. A imagem não está em escala. A legenda dá envoltória de **34 × 28 m**, mas só a fileira norte soma
   8 + 5 + 12 + 6 + 9 = **40 m** sem corredores. A soma das áreas da tabela (≈ 652 m² de cômodos +
   corredores) bate com os 749 m² declarados, então as **medidas dos cômodos** são o dado confiável, e
   a casa fica com cerca de **45 a 48 m × 22 a 27 m**.
2. Na ala leste, Jantar + Copa + Cozinha somam 21 m, enquanto Música + Estar somam 15 m na mesma ala;
   o desenho mostra as duas fileiras com a mesma largura. Proposta: manter as **áreas** da tabela e
   ajustar as proporções para as fileiras alinharem.
3. A tabela lista **Suíte de Hóspedes (6 × 5)** e **Banheiro da Suíte (3 × 3)**, que não aparecem no
   desenho do térreo. Proposta: levá-los para o 2º andar.
4. "Lavabo 3,00 × 3,00 (99,0 m²)" é erro de digitação (9 m²).
5. A planta mostra 2 pavimentos. O jogo tem hoje 1º, 2º, mirante (3º) e subsolo com adega; a planta
   põe a Adega no térreo.
6. O lote de 60 × 50 m não é múltiplo dos lotes de 12 m. O núcleo atual desbloqueado é 36 × 48 m
   (3 × 4 lotes). Proposta: núcleo de **5 × 4 lotes = 60 × 48 m**.

## 7. Proposta do 2º andar (para aprovação, nada construído)

Diagrama: `evidence/visual-audit-a/etapa-a-proposta-segundo-andar.jpg`.

Princípios: mesma malha estrutural do térreo (paredes externas e paredes dos corredores sobem
alinhadas); áreas molhadas empilhadas sobre as do térreo; um único acesso principal pelas escadas
curvas gêmeas, sem inventar escadas novas; ala de serviço com um só pavimento para manter a hierarquia
da fachada.

| Sobre (térreo) | 2º andar | Justificativa |
| --- | --- | --- |
| Salão Principal | **Vazio de pé-direito duplo** com galeria em volta | Indicado na legenda; dá a altura monumental e recebe as escadas |
| Faixa Salão/Hall | **Galeria / patamar das escadas** | Onde as escadas curvas chegam; liga os dois corredores |
| Hall de Entrada | **Salão do 2º andar** + sacada principal sobre a entrada | Centro da fachada sul; a sacada marca a entrada |
| Biblioteca | **Suíte Master** com sacada norte | Vista para a estufa e o jardim do fundo |
| Sala de Leitura | **Closet + banho da Suíte Master** | Contíguo à suíte, junto ao corredor |
| Corredores Oeste e Leste | **Corredores superiores** | Paredes estruturais contínuas |
| Escritório Tecnológico | **Suíte de Hóspedes** (6 × 5, da tabela) | Recoloca o cômodo listado e não desenhado |
| Sala de Reuniões + Lavabo | **Quarto 3** | Mesma ala, acesso pelo Corredor Oeste |
| Lavabo + Banho (sudoeste) | **Banho da suíte + banho social** | Empilhado sobre os banheiros do térreo |
| Sala de Música | **Estúdio / Ateliê** | Cômodo de uso criativo para as IAs |
| Sala de Estar Principal | **Suíte Leste** com sacada leste | Espelha a Suíte Master |
| Sala de Jantar | **Estar íntimo / cinema** | Área social privada sobre a social do térreo |
| Copa | **Banhos + rouparia** | Empilhado sobre a área molhada |
| Cozinha | **Quarto 5** | Acesso pelo Corredor Leste |
| Adega, Despensa, Preparo e ala de serviço | **Sem 2º andar** (telhado baixo) | Volume mais baixo, sem precisar de escada de serviço |

Fachadas e telhado: janelas do 2º andar alinhadas às do térreo; três sacadas (sul central, norte da
Suíte Master, leste da Suíte Leste); telhados de quatro águas por ala, com o telhado do Salão mais alto
e uma lanterna/clerestório que ilumina o pé-direito duplo; ala de serviço com telhado baixo.

## 8. Melhorias recomendadas, riscos e complexidade

| Etapa | Entregas principais | Técnica | Complexidade | Riscos |
| --- | --- | --- | --- | --- |
| **B — Terreno e vegetação** | Grama 3D em tufos com variação; vento no shader; máscara de superfícies que tira grama de caminhos, pisos, fundações e áreas construídas e se atualiza com `surfaces_changed`; bordas orgânicas; caminhos pintados; flores, arbustos e pedras dispersos | MultiMesh por bloco de 12 × 12 m (um por lote, poucos draw calls), 3 a 4 malhas de tufo com variação por instância, vento por ruído em espaço de mundo no vertex shader, máscara R8 de 0,25 m/px montada a partir das quatro fontes de chão, densidade ligada à qualidade gráfica | Alta | Custo de vértices em GPUs fracas (precisa de LOD e densidade por preset); unir as quatro fontes de chão sem duplicar o `SurfaceLayer` |
| **C — Arquitetura** | Reconstrução do térreo pela planta, 2º andar aprovado, paredes com rodapé e frisos, pisos com identidade própria, vidro estilizado, cercas vivas, postes | Novo `MansionArchitecture` sobre `WorldLevels`; filtro linear + mipmaps + anisotropia e normal maps nas texturas do ambiente; vidro com fresnel e tom | Muito alta | **Ids de cômodo mudam** (`grand_hall`, `tech_study` etc. vão ao backend no sincronismo de ambiente e posicionam estações dos agentes); navmesh, lotes, `SmartWallSystem` e os testes de níveis precisam acompanhar; save do Builder posicionado na casa antiga |
| **D — Tempo e iluminação** | Relógio lógico separado (Modo Jogo com velocidade / Modo Tempo Real pela hora local), persistido; sol em arco com lua separada; curvas contínuas; luzes noturnas, janelas e postes por fator contínuo | `WorldClock` (lógico) → `StylizedAtmosphere` (visual, único); interpolação cúbica com derivada contínua; registro real em `dynamic_lights`; opção no painel de configurações | Média | Poucas luzes com sombra (orçamento de ~8 a 12 luzes ativas); compatibilidade com os tours e testes que fixam a hora |
| **E — Polimento** | Copas e arbustos com vento, folhas e pólen discretos, água animada, flores com movimento, ajustes finos | Vento compartilhado com a grama (mesmos uniforms globais); partículas GPU de baixa contagem | Média | Excesso de efeitos; árvores de 9 MB (vale reduzir as texturas embutidas) |

A Etapa D é a mais isolada e corrige o defeito mais visível (as transições). Mantive a ordem pedida
(B → C → D → E), mas ela pode vir antes de B sem conflito, se o Master preferir.

Não há dependências novas previstas: tudo é Godot 4.7 nativo (MultiMesh, shaders, `Time`).

## 9. Decisões pedidas ao Master antes da Etapa B

1. **Escala da casa:** seguir as medidas dos cômodos (casa de ~45–48 × 22–27 m, recomendado) ou a
   envoltória de 34 × 28 m da legenda.
2. **Lote:** ampliar o núcleo desbloqueado para 5 × 4 lotes (60 × 48 m, recomendado) em vez de 60 × 50.
3. **Pavimentos extras:** manter o subsolo/adega e o mirante atuais ou seguir a planta com 2 pavimentos
   (recomendo manter o subsolo e remover o mirante).
4. **2º andar:** aprovar a distribuição da seção 7 ou indicar mudanças.
5. **Ids de cômodo:** aprovar trocar os ids antigos pelos novos com tabela de correspondência para o
   sincronismo de ambiente (sem mudar o contrato, só os dados).
