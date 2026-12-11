# PROMPT — AI MANSION | GERAÇÃO DE SPRITESHEET DE PERSONAGEM

Crie uma spritesheet profissional de animação 2D Pixel Art para um personagem do projeto AI MANSION.

**IMPORTANTE:** A descrição visual e a identidade do personagem serão fornecidas ao final deste
prompt. Siga rigorosamente essa descrição. Não invente, substitua ou altere características visuais
definidas nela.

## 1. FORMATO E DIMENSÕES

A imagem deverá ser uma única spritesheet organizada em uma grade perfeitamente regular.

- Dimensão total: **960 × 3.936 pixels**.
- Cada frame: **80 × 96 pixels**.
- Total de colunas: **12**.
- Total de linhas: **41**.
- Máximo de frames por animação: **12**.
- Formato: PNG.
- Espaço de cor: RGBA, com transparência real.
- Fundo: completamente transparente.
- Sem margens externas.
- Sem espaçamento entre frames.
- Sem bordas, divisórias ou separadores.
- Sem textos, títulos, números, legendas ou marcas d'água dentro da imagem.

A grade deve ser matematicamente exata. Cada célula deve ocupar precisamente 80 × 96 pixels.

**Não produza uma ilustração de referência, uma folha de poses ou um personagem em uma cena. Produza
uma spritesheet técnica, pronta para ser recortada automaticamente por uma engine de jogos.**

## 2. ESTILO ARTÍSTICO

Utilize Chibi Pixel Art, com proporções aproximadas de 2,5 cabeças de altura.

O estilo deve apresentar:

- Pixel art genuína, com pixels e clusters bem definidos.
- Contornos consistentes.
- Paleta de cores coerente.
- Sombras e iluminação desenhadas em pixel art.
- Boa legibilidade em tamanho reduzido.
- Silhueta facilmente reconhecível.
- Anatomia consistente entre os frames.
- Expressões e gestos visualmente claros.
- Acabamento de qualidade profissional para jogos 2D.

Não utilizar aparência vetorial, pintura digital suavizada, renderização 3D, antialiasing ou efeitos
de desfoque.

Não utilizar gradientes suaves que descaracterizem o pixel art.

Preserve a mesma identidade visual em absolutamente todos os frames.

## 3. ORGANIZAÇÃO DA GRADE

Cada linha representa uma animação independente.

Os frames devem ser organizados da esquerda para a direita, começando pela coluna 0.

As linhas devem seguir exatamente esta ordem:

| Linha | Animação            | Direção / Ação                            |
| ----: | ------------------- | ----------------------------------------- |
|     0 | idle_south          | Idle de frente                            |
|     1 | idle_north          | Idle de costas                            |
|     2 | idle_northeast      | Idle nordeste                             |
|     3 | idle_east           | Idle perfil direito                       |
|     4 | idle_southeast      | Idle sudeste                              |
|     5 | idle_southwest      | Idle sudoeste                             |
|     6 | idle_west           | Idle perfil esquerdo                      |
|     7 | idle_northwest      | Idle noroeste                             |
|     8 | idle_taunt          | Animação especial exclusiva do personagem |
|     9 | walk_north          | Caminhada norte                           |
|    10 | walk_northeast      | Caminhada nordeste                        |
|    11 | walk_east           | Caminhada leste                           |
|    12 | walk_southeast      | Caminhada sudeste                         |
|    13 | walk_south          | Caminhada sul                             |
|    14 | walk_southwest      | Caminhada sudoeste                        |
|    15 | walk_west           | Caminhada oeste                           |
|    16 | walk_northwest      | Caminhada noroeste                        |
|    17 | thinking            | Pensando                                  |
|    18 | sitting_north       | Sentado de costas                         |
|    19 | sitting_east        | Sentado de perfil direito                 |
|    20 | sitting_south       | Sentado de frente                         |
|    21 | sitting_west        | Sentado de perfil esquerdo                |
|    22 | sleeping            | Dormindo deitado                          |
|    23 | reading             | Lendo                                     |
|    24 | eating              | Comendo                                   |
|    25 | drinking            | Bebendo                                   |
|    26 | talking             | Conversando                               |
|    27 | waving              | Acenando                                  |
|    28 | requesting_approval | Levantando a mão para solicitar aprovação |
|    29 | apologizing         | Curvando-se para pedir desculpas          |
|    30 | failure             | Frustração, falha ou choro                |
|    31 | celebrating         | Comemorando                               |
|    32 | working             | Trabalhando em computador                 |
|    33 | writing             | Escrevendo                                |
|    34 | inspecting          | Inspecionando                             |
|    35 | using_tools         | Utilizando ferramentas                    |
|    36 | carrying            | Carregando objeto                         |
|    37 | standing_up         | Levantando-se                             |
|    38 | stretching          | Alongando-se                              |
|    39 | surprised           | Surpreso                                  |
|    40 | dancing             | Dançando                                  |

Não alterar a ordem das linhas.

Não trocar animações de lugar.

Não adicionar linhas extras.

Não dividir a spritesheet em imagens diferentes.

## 4. REGRAS DE ANIMAÇÃO

Cada animação poderá utilizar de 1 a 12 frames.

Não é necessário preencher todas as 12 colunas.

Utilize somente os frames necessários para representar o movimento com qualidade.

As colunas não utilizadas devem permanecer completamente transparentes.

Não preencher espaços vazios com poses duplicadas ou imagens artificiais.

### Idle

As animações Idle devem apresentar movimentos sutis e naturais:

- Respiração.
- Pequenos movimentos corporais.
- Piscadas quando apropriado.
- Leves mudanças de postura.

A posição geral do personagem deve permanecer estável.

### Idle especial

A linha 8 deverá conter um comportamento característico e exclusivo do personagem.

A animação deve representar uma atitude espontânea, expressiva e compatível com sua personalidade.

### Caminhada

As oito direções deverão possuir animações próprias.

Cada direção precisa apresentar um ciclo de caminhada visualmente coerente.

Os movimentos devem incluir:

- Alternância das pernas.
- Movimento dos braços.
- Pequena oscilação corporal.
- Movimento natural da cabeça e dos acessórios.

Não utilizar simplesmente o espelhamento de uma direção para criar outra.

### Ações

As animações de ações deverão representar claramente a atividade correspondente.

Cada movimento deve possuir começo, desenvolvimento e conclusão visual quando necessário.

Animações curtas podem utilizar poucos frames.

Animações complexas podem utilizar até 12 frames.

## 5. CONSISTÊNCIA ENTRE FRAMES

Esta é uma exigência crítica.

O personagem deve permanecer visualmente consistente durante toda a spritesheet.

Preserve rigorosamente:

- Formato do rosto.
- Cabelo.
- Roupas.
- Acessórios.
- Cores.
- Proporções corporais.
- Tamanho da cabeça.
- Anatomia.
- Silhueta.
- Estilo de pixel art.

Não redesenhar o personagem com características diferentes em cada frame.

Não permitir alterações involuntárias de tamanho, proporção ou posição.

Todos os frames devem representar exatamente o mesmo personagem.

## 6. POSICIONAMENTO E ÂNCORA

Para animações em pé, mantenha uma âncora visual consistente.

- O personagem deve estar centralizado horizontalmente quando possível.
- Os pés devem permanecer alinhados à mesma linha de referência.
- A posição dos pés deve permanecer estável durante a animação.
- O personagem não deve flutuar ou deslizar involuntariamente.
- Nenhuma parte importante do corpo deve ser cortada pelos limites do frame.
- Respeite a área de 80 × 96 pixels.

Utilize como referência inicial a âncora local de aproximadamente X=40 e Y=88, ajustando a
composição dentro do frame para preservar o personagem inteiro e o contato visual com o chão.

Para animações deitadas, sentadas ou com objetos, a composição poderá variar conforme a ação, mas
deverá manter uma referência de posicionamento consistente entre os respectivos frames.

## 7. INTERAÇÃO COM O AMBIENTE 3D

Os sprites serão utilizados como personagens 2D dentro de um ambiente 3D isométrico.

Portanto:

- Não desenhar sombras projetadas permanentes no chão.
- Não desenhar camas, cadeiras, mesas ou computadores como parte permanente do personagem.
- Não incluir cenários ou fundos.
- Não incorporar objetos do ambiente que deveriam existir como modelos 3D independentes.
- Não desenhar efeitos externos que impeçam a transparência.
- Não adicionar elementos decorativos fora dos limites do personagem.

### Dormindo

A linha 22 deve representar o personagem deitado horizontalmente.

A cama será fornecida separadamente pelo ambiente 3D.

Não desenhar uma cama dentro da spritesheet.

### Sentado

As linhas 18–21 devem representar o personagem sentado, sem desenhar a cadeira ou o sofá.

O mobiliário será fornecido pelo ambiente 3D.

### Trabalhando

A linha 32 deve representar o personagem em uma postura compatível com o trabalho em uma estação de
computador.

Não desenhar mesa, cadeira, monitor ou computador dentro do sprite.

Esses elementos serão objetos 3D independentes.

## 8. DIREÇÕES E LIMITAÇÕES

As oito direções são obrigatórias para:

- Idle.
- Caminhada.

As demais animações podem utilizar somente a orientação mais adequada à ação.

Não inventar versões direcionais que não sejam necessárias.

Nas animações sentadas, utilizar as quatro direções cardinais previstas na grade.

Não utilizar espelhamento como substituto principal de direções diferentes, especialmente quando
houver elementos visuais assimétricos.

## 9. TRANSPARÊNCIA E EXPORTAÇÃO

A imagem final deve apresentar:

- Canal alpha real.
- Fundo 100% transparente.
- Ausência de fundo branco, preto ou quadriculado desenhado.
- Ausência de bordas artificiais.
- Ausência de margens.
- Ausência de divisórias.

Não confundir o padrão visual de transparência de um editor com transparência real.

Exportar como PNG RGBA.

Não redimensionar a imagem após a geração para tentar corrigir dimensões incorretas.

A dimensão final deve ser produzida corretamente desde o início.

## 10. PRIORIDADES ABSOLUTAS

Em caso de conflito entre estética e requisitos técnicos, respeite esta ordem:

1. Dimensões exatas da spritesheet.
2. Grade de 41 linhas por 12 colunas.
3. Consistência da identidade visual.
4. Transparência real.
5. Âncora e posicionamento coerentes.
6. Animações visualmente compreensíveis.
7. Qualidade artística.

Não sacrifique a estrutura técnica para produzir uma ilustração mais bonita.

Não transforme a spritesheet em uma montagem artística.

Não adicione elementos que não foram solicitados.

## 11. DESCRIÇÃO DO PERSONAGEM

A descrição abaixo define integralmente a identidade visual do personagem. Utilize-a como referência
para todos os frames, sem alterar suas características entre as animações.

[INSERIR AQUI A DESCRIÇÃO COMPLETA DO PERSONAGEM]

## 12. RESULTADO FINAL

Entregue uma única spritesheet PNG com:

- 960 × 3.936 pixels.
- 41 linhas.
- 12 colunas.
- Frames de 80 × 96 pixels.
- Transparência RGBA.
- Até 12 frames efetivos por animação.
- Todas as animações organizadas na ordem especificada.

O resultado deverá estar pronto para recorte automático e utilização em uma engine de jogos.

**A imagem deve ser uma spritesheet funcional, não uma ilustração conceitual.**
