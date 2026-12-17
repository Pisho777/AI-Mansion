# ADR-014 --- Design System e Identidade Visual do AI MANSION

-   **Status:** Proposta
-   **Data:** 2026-12-16
-   **Responsável:** Projeto AI MANSION
-   **Escopo:** Interface desktop do AI MANSION (Electron/React e
    superfícies integradas)
-   **Decisão relacionada:** Padronização visual global e reorganização
    da navegação da Central do Master

------------------------------------------------------------------------

## 1. Contexto

A interface atual do AI MANSION apresenta inconsistências visuais e de
organização que prejudicam a identidade do produto e a clareza de uso.

Entre os problemas identificados:

-   Navegação principal distribuída em uma barra horizontal superior,
    ocupando espaço e competindo com o conteúdo.
-   Repetição desnecessária de informações como "Central do Master",
    "Janela Central Sincronizada" e breadcrumbs que não acrescentam
    contexto útil à tela.
-   Uso inconsistente de cores de destaque, incluindo roxo e diferentes
    tonalidades e tratamentos de dourado.
-   Botões, cartões, bordas, indicadores e títulos sem um padrão visual
    suficientemente uniforme.
-   Excesso de caixas e elementos visuais que fazem a interface parecer
    um painel administrativo genérico.
-   A interface precisa preservar a visibilidade do cenário 3D da
    mansão, que é parte essencial da experiência do produto.

O AI MANSION deve ter uma identidade visual própria: minimalista,
sofisticada, escura e integrada ao ambiente da mansão. A interface deve
priorizar legibilidade, hierarquia e funcionalidade, sem competir
visualmente com o cenário.

Esta ADR estabelece princípios e decisões globais. Não determina a
implementação de uma tela isolada nem autoriza alterações arquiteturais
não relacionadas ao sistema visual.

## 2. Objetivos

1.  Criar um Design System único e reutilizável para toda a interface.
2.  Estabelecer uma identidade visual luxuosa e minimalista, baseada em
    tons escuros e champagne discreto.
3.  Permitir que o cenário 3D permaneça visível por trás das superfícies
    da interface.
4.  Reorganizar a navegação principal em uma sidebar recolhível.
5.  Padronizar componentes, estados, tipografia, espaçamentos, bordas,
    interações e animações.
6.  Reduzir ruído visual, repetição de informações e elementos
    decorativos desnecessários.
7.  Garantir consistência entre telas atuais e futuras, sem criar
    estilos independentes por módulo.
8.  Manter acessibilidade, responsividade e desempenho.

## 3. Decisão

Será criado um Design System global do AI MANSION, baseado em tokens
semânticos e componentes reutilizáveis.

A identidade visual será denominada, para fins de trabalho, **Mansion
Noir**: uma linguagem visual escura, elegante, discreta e funcional.

O Design System será a fonte única de verdade para cores,
transparências, tipografia, espaçamentos, dimensões, bordas, estados,
elevação, foco e movimento.

Nenhuma tela deverá definir arbitrariamente cores de marca, estilos de
botões, indicadores ou superfícies quando existir um token ou componente
equivalente no Design System.

## 4. Princípios visuais

### 4.1 Minimalismo funcional

-   Cada elemento visual deve ter uma função clara.
-   Evitar cartões aninhados, bordas excessivas, sombras decorativas e
    divisórias desnecessárias.
-   Não repetir títulos, nomes de áreas ou informações de contexto que
    já estejam evidentes.
-   Priorizar hierarquia por espaçamento, tipografia e contraste, em vez
    de caixas e cores concorrentes.
-   Não transformar todas as ações em botões de destaque.

### 4.2 Luxo discreto

-   O preto e os tons próximos ao preto formam a base.
-   Champagne/dourado suave será a cor de identidade e destaque.
-   O dourado deve ser aplicado com moderação, sem gradientes chamativos
    ou múltiplos estilos concorrentes.
-   Não utilizar roxo ou outras cores de marca arbitrárias como destaque
    primário.
-   Cores semânticas de estado são permitidas quando necessárias para
    comunicar condições operacionais.

### 4.3 Integração com o cenário

-   A interface deve parecer integrada à mansão, e não uma janela opaca
    independente sobre ela.
-   As superfícies principais devem permitir a visualização do cenário
    3D.
-   Não aplicar blur indiscriminadamente.
-   O conteúdo deve continuar legível em cenários claros, escuros ou
    visualmente movimentados.

### 4.4 Consistência

-   Um mesmo tipo de ação deve ter a mesma aparência e comportamento em
    todas as telas.
-   Componentes devem ser compartilhados, não recriados localmente.
-   Estados visuais devem ter significado uniforme em todo o produto.
-   Exceções precisam ser justificadas e documentadas.

## 5. Tokens visuais iniciais

Os valores abaixo são a base inicial do tema. Devem ser centralizados em
tokens semânticos, evitando referências diretas a valores hexadecimais
espalhadas pelos componentes.

### 5.1 Cores

  ---------------------------------------------------------------------------
  Token                       Valor inicial           Uso
  --------------------------- ----------------------- -----------------------
  `color.canvas`              `#08090C`               Base escura da
                                                      interface

  `color.surface.primary`     `#111218`               Superfícies principais

  `color.surface.secondary`   `#15161B`               Cartões e áreas
                                                      secundárias

  `color.surface.elevated`    `#1B1C23`               Popovers, menus e
                                                      superfícies elevadas

  `color.border.subtle`       `#24252B`               Bordas discretas

  `color.border.strong`       `#34353D`               Bordas de maior
                                                      contraste

  `color.accent.primary`      `#C5AA72`               Champagne; identidade e
                                                      ação primária

  `color.accent.hover`        `#D5BD8B`               Hover do destaque

  `color.accent.muted`        `#746344`               Destaques discretos

  `color.text.primary`        `#D8D2C5`               Texto principal

  `color.text.secondary`      `#A09E9A`               Texto secundário

  `color.text.muted`          `#85858F`               Metadados e informações
                                                      auxiliares

  `color.text.onAccent`       `#111218`               Texto sobre botão
                                                      champagne
  ---------------------------------------------------------------------------

Os valores são iniciais e devem ser validados com testes reais de
contraste e legibilidade. Ajustes são permitidos durante a
implementação, desde que preservem a direção visual e sejam atualizados
nos tokens.

### 5.2 Estados semânticos

  ------------------------------------------------------------------------
  Token                    Valor inicial           Significado
  ------------------------ ----------------------- -----------------------
  `color.status.success`   `#55B99A`               Conectado, pronto,
                                                   concluído

  `color.status.warning`   `#D9A441`               Aguardando, atenção,
                                                   autorização pendente

  `color.status.error`     `#D76D70`               Falha, erro, bloqueio

  `color.status.neutral`   `#85858F`               Desconectado, inativo,
                                                   desconhecido

  `color.status.info`      `#83A9D4`               Informação ou atividade
                                                   informativa
  ------------------------------------------------------------------------

As cores de estado são exceções semânticas à paleta
monocromática/champagne. Não devem ser usadas como cores decorativas ou
de identidade de módulos.

Não comunicar estados apenas por cor: deve existir texto acessível,
tooltip, ícone ou outro mecanismo equivalente.

### 5.3 Transparência e superfícies

A transparência é parte estrutural da identidade visual e deve ser
definida por tokens.

  ---------------------------------------------------------------------------------
  Token                          Valor inicial              Comportamento
  ------------------------------ -------------------------- -----------------------
  `surface.main.background`      `rgba(8, 9, 12, 0.70)`     Fundo principal com 70%
                                                            de opacidade

  `surface.sidebar.background`   `rgba(8, 9, 12, 0.75)`     Sidebar com 25% de
                                                            transparência

  `surface.card.background`      `rgba(21, 22, 27, 0.72)`   Cartões discretos e
                                                            translúcidos

  `surface.overlay.background`   `rgba(8, 9, 12, 0.88)`     Modais e overlays que
                                                            exigem maior
                                                            legibilidade
  ---------------------------------------------------------------------------------

Regras:

-   A área principal deve utilizar fundo preto com aproximadamente 70%
    de opacidade.
-   A área principal **não deve aplicar blur** ao cenário atrás dela.
-   A sidebar deve utilizar fundo preto com aproximadamente 75% de
    opacidade e `backdrop-filter` equivalente a 25% de transparência
    visual.
-   O blur deve ser restrito à sidebar e a componentes específicos
    quando houver justificativa de legibilidade.
-   Não aplicar blur global ao aplicativo.
-   A transparência não deve comprometer contraste, leitura ou
    interação.
-   Se a tecnologia de renderização não suportar blur de forma
    confiável, a alternativa deve preservar a aparência por meio de uma
    superfície mais opaca, sem bloquear a aplicação.

A expressão "25% transparente" descreve a opacidade do fundo, não a
intensidade do blur. A intensidade e o raio do blur devem ser definidos
e testados separadamente.

## 6. Navegação e estrutura da interface

### 6.1 Sidebar principal

A navegação principal será movida da barra horizontal superior para uma
sidebar vertical recolhível, persistente entre as áreas principais da
Central do Master.

A sidebar deverá:

-   Ter modo expandido e recolhido.
-   Exibir ícones e rótulos no modo expandido.
-   Exibir somente ícones no modo recolhido.
-   Mostrar tooltip com o nome da seção no hover/foco quando recolhida.
-   Indicar a seção ativa com superfície sutil e detalhe champagne
    discreto.
-   Manter dimensões e espaçamentos consistentes.
-   Não encobrir conteúdo essencial.
-   Ser navegável por teclado e utilizável em telas menores.
-   Preservar o estado expandido/recolhido conforme a estratégia de
    persistência já adotada pelo aplicativo.

A lista de seções deverá refletir a organização funcional existente, sem
remover funcionalidades:

-   Visão Geral
-   Agentes
-   Conversas
-   IAs & Workflows
-   Organização
-   Tarefas
-   Loja
-   Configurações de IA
-   Permissões
-   Sistema

A localização e agrupamento de itens podem ser refinados durante a
implementação, desde que não haja perda de funcionalidades nem alteração
de permissões.

### 6.2 Cabeçalho de página

O cabeçalho deve conter apenas o necessário para orientar o usuário:

-   Título da página atual.
-   Descrição curta, quando realmente útil.
-   Ações contextuais relevantes àquela página.

Evitar:

-   Repetir "Central do Master" em vários níveis.
-   Exibir rótulos internos como "Janela Central Sincronizada" quando
    não forem úteis ao usuário.
-   Breadcrumbs redundantes.
-   Títulos genéricos duplicados no cabeçalho e no conteúdo.

A navegação global pertence à sidebar. O cabeçalho pertence à página
atual.

## 7. Componentes padronizados

O Design System deverá fornecer, no mínimo, os seguintes componentes ou
equivalentes compartilhados:

### 7.1 Botões

Definir variantes semânticas:

-   **Primary:** ação principal; champagne sólido, texto escuro.
-   **Secondary:** ação secundária; superfície escura, borda discreta.
-   **Ghost:** ação de baixa ênfase; sem fundo persistente.
-   **Danger:** ações destrutivas; cor de erro usada com moderação.
-   **Icon button:** ação representada por ícone, com tooltip e nome
    acessível.

Todos os botões devem compartilhar:

-   Altura e dimensões padronizadas por tamanho.
-   Raio de borda uniforme.
-   Tipografia e peso consistentes.
-   Estados hover, focus-visible, active, disabled e loading.
-   Feedback visual sem gradientes ou brilhos exagerados.
-   Área de interação adequada.

Não criar botões dourados com estilos diferentes em telas distintas. O
champagne deve ter um único tratamento primário.

### 7.2 Campos e controles

Padronizar:

-   Inputs, textareas e selects.
-   Checkbox, radio e switch.
-   Sliders e controles de valor.
-   Estados de validação, erro, foco e desabilitado.
-   Rótulos, descrições auxiliares e mensagens de erro.

### 7.3 Cartões e superfícies

-   Cartões devem agrupar informações relacionadas, não simplesmente
    emoldurar todo conteúdo.
-   Usar bordas discretas.
-   Evitar sombras fortes.
-   Evitar cartões dentro de cartões sem necessidade.
-   Definir variantes de superfície e densidade.

### 7.4 Status e indicadores

Status operacionais devem usar indicadores compactos, preferencialmente
pontos coloridos.

Comportamento desejado:

-   O ponto permanece visível em repouso.
-   Ao passar o mouse, o indicador se expande e revela o texto do
    estado.
-   A expansão deve ser suave e não deslocar abruptamente o restante do
    layout.
-   O estado também deve ser acessível por foco de teclado.
-   Em dispositivos touch ou sem hover, o estado textual deve permanecer
    acessível por alternativa apropriada.
-   O texto completo deve estar disponível para tecnologias assistivas.

Exemplos de estados:

-   Pronto para usar.
-   Entrando na conta.
-   Aguardando autorização.
-   Executando.
-   Aguardando aprovação.
-   Desconectado.
-   Falha na conexão.
-   Indisponível.

O indicador deve refletir o estado real informado pelo backend. Não
inferir "autenticado" apenas pela existência de uma chave, arquivo ou
executável.

### 7.5 Ícones

-   Utilizar uma biblioteca e convenção únicas.
-   Manter dimensões e alinhamentos consistentes.
-   Não misturar estilos preenchidos, outline e ilustrações de famílias
    diferentes sem justificativa.
-   Ícones sem rótulo devem possuir nome acessível e tooltip.

### 7.6 Feedback e notificações

Padronizar toast, banners, alertas, diálogos de confirmação, estados
vazios, carregamento e mensagens de erro.

Notificações não devem competir permanentemente com o conteúdo
principal.

## 8. Tipografia, espaçamento e geometria

Criar tokens globais para:

-   Família tipográfica.
-   Escala de tamanhos.
-   Pesos e alturas de linha.
-   Espaçamento.
-   Raios.
-   Bordas.
-   Dimensões de controles.
-   Camadas e z-index.
-   Transições e duração de animações.

Diretrizes:

-   Priorizar legibilidade e hierarquia.
-   Usar poucos níveis tipográficos.
-   Evitar títulos excessivamente grandes em telas administrativas.
-   Utilizar espaçamento para separar grupos de informação.
-   Evitar bordas para resolver problemas que deveriam ser resolvidos
    por layout e hierarquia.

Os valores finais devem ser definidos no inventário de tokens durante a
implementação, em vez de espalhados por estilos locais.

## 9. Movimento e interação

Animações devem ser discretas e funcionais:

-   Transição da sidebar entre expandida e recolhida.
-   Expansão dos indicadores de status.
-   Hover e feedback de botões.
-   Abertura e fechamento de menus, popovers e modais.
-   Transições entre páginas quando já suportadas pela arquitetura.

Regras:

-   Evitar animações contínuas decorativas.
-   Evitar efeitos de brilho, pulsação ou gradientes animados sem função
    operacional.
-   Respeitar `prefers-reduced-motion`.
-   Não atrasar ações ou impedir interação durante animações.
-   Preservar desempenho do cenário 3D e da interface.

## 10. Acessibilidade e legibilidade

O Design System deve:

-   Manter contraste adequado entre texto, controles e superfícies.
-   Garantir foco de teclado claramente visível.
-   Oferecer nomes acessíveis para controles somente com ícones.
-   Não depender exclusivamente de cor para comunicar estados.
-   Respeitar preferências de movimento reduzido.
-   Manter alvos de interação adequados.
-   Ser utilizável em diferentes resoluções e escalas de DPI.
-   Testar a legibilidade sobre diferentes cenários da mansão.

A transparência deve ser validada em condições reais do cenário 3D. Caso
uma composição prejudique a leitura, a superfície poderá ganhar
opacidade local sem alterar a identidade global.

## 11. Arquitetura e implementação

### 11.1 Fonte única de verdade

Os tokens e componentes devem ficar em uma camada compartilhada do
frontend, seguindo a organização real do repositório.

Antes de implementar:

1.  Inspecionar a estrutura atual de estilos, temas e componentes.
2.  Identificar componentes duplicados e padrões existentes.
3.  Verificar como a interface Electron/React se comunica com o cliente
    visual Godot.
4.  Determinar quais superfícies são renderizadas no React e quais são
    renderizadas no Godot.
5.  Definir a estratégia de compartilhamento visual sem criar
    dependências inadequadas entre tecnologias.

Não presumir que CSS, componentes React ou tokens web sejam aplicáveis
diretamente ao Godot. Quando houver interfaces nas duas tecnologias,
documentar a correspondência dos tokens e implementar a adaptação nativa
apropriada.

### 11.2 Tokens semânticos

Componentes devem consumir tokens semânticos, por exemplo:

-   `color.text.primary`
-   `color.surface.primary`
-   `color.accent.primary`
-   `color.status.success`
-   `surface.main.background`
-   `surface.sidebar.background`
-   `border.subtle`
-   `radius.control`
-   `spacing.4`
-   `motion.duration.normal`

Evitar nomes vinculados exclusivamente à aparência, como `gold-button`
ou `black-card`, quando o significado funcional puder ser expresso
semanticamente.

### 11.3 Compatibilidade

-   Não alterar fluxos de negócio, contratos IPC, banco de dados ou
    permissões como parte desta ADR.
-   Não remover funcionalidades para simplificar a navegação.
-   Não alterar o comportamento dos agentes, sessões ou workflows.
-   Preservar o cenário 3D e sua integração atual.
-   Não copiar nem portar código da pasta `Referencia/`.
-   Não introduzir dependências pesadas sem justificativa.
-   Manter compatibilidade com os padrões e versões já adotados no
    projeto.

## 12. Estratégia de migração

A migração deverá ocorrer incrementalmente:

1.  **Auditoria visual e técnica:** inventariar telas, componentes,
    cores, fontes, botões, superfícies e estilos existentes.
2.  **Fundação do Design System:** implementar tokens, tipografia,
    espaçamento, raios, transparência, estados e movimento.
3.  **Componentes fundamentais:** botões, campos, cartões, status,
    tooltips, menus, diálogos e notificações.
4.  **Navegação:** implementar a sidebar recolhível e simplificar os
    cabeçalhos.
5.  **Tela piloto:** migrar a Central do Master / Configurações de IA
    para validar a linguagem visual.
6.  **Expansão:** migrar as demais áreas da Central do Master e outras
    superfícies aplicáveis.
7.  **Remoção de estilos legados:** eliminar regras duplicadas e valores
    locais que contradigam o Design System.
8.  **Validação final:** executar testes funcionais, visuais, de
    acessibilidade e desempenho.

A tela de Configurações de IA será a primeira tela piloto porque
evidencia os problemas atuais de hierarquia, botões, status, navegação e
excesso de informação.

## 13. Critérios de aceitação

A ADR será considerada implementada quando:

-   [ ] Existe uma fonte única de tokens visuais globais.
-   [ ] As telas migradas não possuem cores primárias arbitrárias ou
    estilos duplicados.
-   [ ] O fundo principal utiliza preto com aproximadamente 70% de
    opacidade, sem blur.
-   [ ] A sidebar utiliza preto com aproximadamente 75% de opacidade e
    blur restrito a ela.
-   [ ] O cenário 3D continua visível atrás da interface principal.
-   [ ] A navegação principal foi transferida para uma sidebar
    recolhível.
-   [ ] A sidebar oferece modo expandido, recolhido, tooltips e foco por
    teclado.
-   [ ] Informações redundantes foram removidas dos cabeçalhos.
-   [ ] Botões possuem variantes e estados padronizados.
-   [ ] O champagne é o único destaque primário de marca.
-   [ ] Cores semânticas são usadas somente para estados e feedback.
-   [ ] Indicadores de status são compactos e revelam texto por
    hover/foco, com alternativa para touch.
-   [ ] A interface mantém legibilidade em diferentes cenários e
    resoluções.
-   [ ] `prefers-reduced-motion` é respeitado.
-   [ ] O cenário 3D e o desempenho da aplicação não sofrem regressões
    relevantes.
-   [ ] Fluxos existentes continuam funcionando.
-   [ ] Testes automatizados relevantes passam.
-   [ ] Evidências visuais das principais resoluções e estados foram
    registradas.
-   [ ] Documentação e progresso do projeto foram atualizados.

## 14. Testes obrigatórios

-   Testar a tela piloto em resoluções desktop comuns e em uma janela
    reduzida.
-   Testar sidebar expandida, recolhida e navegação por teclado.
-   Testar hover, foco, active, disabled e loading dos botões.
-   Testar todos os estados de status, incluindo textos longos.
-   Testar transparência sobre cenários 3D claros, escuros e
    movimentados.
-   Testar modais, menus e notificações com a sidebar aberta e
    recolhida.
-   Testar escalas de DPI e zoom suportadas.
-   Verificar contraste e legibilidade.
-   Verificar `prefers-reduced-motion`.
-   Comparar desempenho antes e depois da migração.
-   Executar a suíte de testes existente para identificar regressões.

## 15. Consequências

### Benefícios esperados

-   Identidade visual reconhecível e consistente.
-   Melhor aproveitamento da área útil.
-   Menos ruído visual e redundância.
-   Integração mais natural com o cenário 3D.
-   Menor custo de manutenção visual.
-   Maior velocidade para construir novas telas.
-   Componentes e estados reutilizáveis.
-   Base preparada para futuras expansões da interface.

### Custos e riscos

-   A migração de telas existentes exigirá trabalho incremental.
-   Transparência pode prejudicar a legibilidade em alguns cenários.
-   Blur pode afetar desempenho dependendo da tecnologia e do hardware.
-   React e Godot exigem implementações próprias para compartilhar a
    mesma linguagem visual.
-   A padronização pode revelar inconsistências em componentes legados.

Esses riscos devem ser tratados com testes e ajustes localizados, sem
abandonar os princípios centrais da identidade visual.

## 16. Fora do escopo

Esta ADR não decide:

-   Redesign do cenário 3D, personagens, animações ou arquitetura da
    mansão.
-   Alterações nos sistemas de agentes, provedores, autenticação ou
    orquestração.
-   Mudanças de arquitetura de navegação interna que exijam alteração de
    regras de negócio.
-   Reescrita completa do frontend.
-   Substituição de Electron, React, Phaser ou Godot.
-   Criação de uma versão SaaS ou multiusuário hospedada.
-   Implementação de temas claros ou personalização de temas pelo
    usuário.

## 17. Decisões pendentes de validação durante a implementação

Os seguintes pontos devem ser resolvidos por inspeção técnica e
prototipação, sem bloquear a adoção da direção visual:

1.  Raio e intensidade exatos do blur da sidebar.
2.  Valores finais de tipografia, espaçamento, dimensões e breakpoints.
3.  Persistência da preferência de sidebar por usuário.
4.  Estratégia de sincronização dos tokens entre React e Godot, se
    aplicável.
5.  Comportamento da sidebar em janelas estreitas.
6.  Necessidade de superfícies com opacidade superior em diálogos e
    conteúdos críticos.

## 18. Referências

-   Captura da tela atual da Central do Master / Configurações de IA,
    fornecida durante a discussão desta ADR.
-   Diretrizes visuais aprovadas nesta decisão.
-   Documentação de arquitetura e padrões existentes do AI MANSION, a
    serem consultados antes da implementação.

------------------------------------------------------------------------

## Registro de aprovação

  -----------------------------------------------------------------------
  Papel             Decisão           Data              Observações
  ----------------- ----------------- ----------------- -----------------
  Master /          Pendente          ---               Aguardando
  Responsável pelo                                      aprovação formal
  produto                                               desta ADR

  Implementação     Pendente          ---               Depende da
  técnica                                               aprovação e
                                                        auditoria do
                                                        frontend
  -----------------------------------------------------------------------

**Regra de governança:** esta ADR define a direção visual e os critérios
de aceitação. A implementação deve primeiro auditar a arquitetura
existente, apresentar o plano de migração e então executar
incrementalmente, registrando evidências e atualizando
`docs/Progress/progresso.md`.
