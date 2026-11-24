
![MANSION](Assets/image-1.png)
# AI MANSION
## MASTER PROJECT SCOPE & ROADMAP

**Projeto:** Pisho's AI Mansion  
**Documento:** Master Project Scope & Roadmap  
**Versão:** 1.0  
**Status:** Planejamento  
**Plataforma inicial:** Windows Desktop  
**Diretório:** `D:\Github\AI MANSION`  
**Versionamento:** Git + GitHub  
**Idioma principal:** Português  
**Referência visual:** Anime, Pixel Art, Visual Novel e simuladores de vida.

---

![Maid](Assets/image.png)
# 1. VISÃO GERAL DO PROJETO

## 1.1. Conceito

AI MANSION é uma aplicação desktop que representa visualmente um ecossistema de agentes de inteligência artificial por meio de uma mansão virtual habitada por personagens femininas (waifus).

Cada personagem representa um agente real, possuindo identidade própria, personalidade, aparência, modelo de IA, ferramentas, memória, responsabilidades e estado operacional.

O usuário será o Master da mansão, responsável por administrar, supervisionar e interagir com todas as personagens.

A aplicação deverá oferecer uma central unificada para:

- Conversar individualmente com os agentes.
- Distribuir tarefas.
- Iniciar e acompanhar execuções.
- Observar o trabalho dos agentes em tempo real.
- Gerenciar diferentes modelos e provedores.
- Integrar aplicações externas.
- Supervisionar resultados.
- Administrar personagens, departamentos e ambientes.

A experiência visual deverá combinar um simulador de vida em 2D Pixel Art com interfaces de diálogo inspiradas em Visual Novels e jogos japoneses.

## 1.2. Filosofia do projeto

A mansão não será uma simples representação visual de um chatbot.

As personagens deverão representar agentes reais, e suas animações deverão acompanhar atividades efetivamente executadas.

A aplicação deverá separar claramente:

1. O agente de inteligência artificial.
2. O modelo de linguagem utilizado.
3. O motor ou runtime de execução.
4. A interface visual da personagem.
5. O sistema de orquestração.
6. O ambiente de execução e suas permissões.

## 1.3. Objetivos principais

- Criar uma mansão virtual interativa.
- Representar agentes reais por personagens animadas.
- Integrar diferentes sistemas e ferramentas de IA.
- Centralizar conversas e tarefas.
- Permitir execução local e remota.
- Reduzir custos recorrentes de APIs.
- Criar uma arquitetura modular e extensível.
- Oferecer uma experiência visual agradável mesmo sem tarefas em execução.

---

# 2. IDENTIDADE VISUAL E DIREÇÃO ARTÍSTICA

## 2.1. Estilo geral

- [ ] Estabelecer identidade visual própria da AI MANSION.
- [ ] Definir paleta de cores.
- [ ] Definir iluminação e atmosfera.
- [ ] Definir arquitetura da mansão.
- [ ] Definir proporções dos personagens.
- [ ] Definir estilo de sprites.
- [ ] Definir estilo de animação.
- [ ] Definir tipografia.
- [ ] Definir interface de menus.
- [ ] Criar guia de consistência artística.

## 2.2. Duas camadas visuais

### Camada A — Mundo principal

Representação 2D Pixel Art, preferencialmente isométrica.

- [ ] Cenário renderizado em tempo real.
- [ ] Personagens com sprites animados.
- [ ] Movimentação pelo cenário.
- [ ] Móveis e objetos interativos.
- [ ] Iluminação e efeitos ambientais.
- [ ] Câmera e navegação.
- [ ] Sistema de colisão.
- [ ] Sistema de navegação dos personagens.

### Camada B — Visual Novel

Ao clicar em uma personagem, abrir uma interface individual de interação.

- [ ] Sprites de personagens em alta resolução.
- [ ] Expressões faciais.
- [ ] Diferentes poses.
- [ ] Animações de entrada e saída.
- [ ] Transições entre expressões.
- [ ] Cenários de fundo.
- [ ] Caixa de diálogo.
- [ ] Nome da personagem.
- [ ] Histórico de conversas.
- [ ] Animação de texto.
- [ ] Efeitos sonoros.
- [ ] Música ambiente opcional.
- [ ] Histórico e continuidade da conversa.

A personagem deverá manter a mesma identidade visual nas duas camadas.

---

# 3. FASE 0 — PLANEJAMENTO E ORGANIZAÇÃO

**Objetivo:** estabelecer a documentação, referências e decisões necessárias antes de programar.

### 3.1. Documentação

- [ ] Criar README.md.
- [ ] Criar MASTER-SCOPE.md.
- [ ] Criar CHANGELOG.md.
- [ ] Criar documento de arquitetura.
- [ ] Criar documento de direção artística.
- [ ] Criar documento de personagens.
- [ ] Criar documento de integração de agentes.
- [ ] Criar documento de mecânicas.
- [ ] Criar documento de requisitos.
- [ ] Criar roadmap.
- [ ] Criar registro de decisões arquiteturais (ADR).

### 3.2. Pesquisa de referências

- [ ] Analisar My Virtual Office.
- [ ] Analisar Tiny Office.
- [ ] Analisar Roving Office.
- [ ] Analisar projetos de simuladores 2D.
- [ ] Analisar frameworks de Visual Novel.
- [ ] Analisar motores gráficos.
- [ ] Analisar integração Hermes.
- [ ] Analisar integração Codex.
- [ ] Analisar integração Antigravity.
- [ ] Analisar runtimes de LLM local.
- [ ] Avaliar licenças dos projetos de referência.

### 3.3. Planejamento técnico

- [ ] Escolher engine gráfica.
- [ ] Escolher linguagem principal.
- [ ] Escolher framework desktop.
- [ ] Definir arquitetura frontend/backend.
- [ ] Definir sistema de eventos.
- [ ] Definir sistema de armazenamento.
- [ ] Definir protocolo de comunicação.
- [ ] Definir estratégia de plugins.
- [ ] Definir estratégia de segurança.

**Critério de conclusão:** documentação e decisões técnicas suficientes para iniciar o desenvolvimento sem depender de escolhas improvisadas.

---

# 4. FASE 1 — FUNDAÇÃO DO PROJETO

**Objetivo:** criar a estrutura do projeto e preparar o ambiente de desenvolvimento.

### 4.1. Repositório

- [ ] Criar repositório em `D:\Github\AI MANSION`.
- [ ] Inicializar Git.
- [ ] Criar repositório remoto no GitHub.
- [ ] Configurar .gitignore.
- [ ] Criar README inicial.
- [ ] Configurar branches.
- [ ] Definir padrão de commits.
- [ ] Definir política de versionamento.
- [ ] Criar estrutura de diretórios.
- [ ] Criar documentação inicial.

### 4.2. Ambiente

- [ ] Preparar VS Code.
- [ ] Instalar dependências necessárias.
- [ ] Configurar ferramentas de desenvolvimento.
- [ ] Configurar ambiente de execução.
- [ ] Configurar formatação e lint.
- [ ] Configurar testes.
- [ ] Criar scripts de inicialização.
- [ ] Criar scripts de desenvolvimento.
- [ ] Criar processo de build.

### 4.3. Estrutura inicial

- [ ] Separar frontend.
- [ ] Separar backend.
- [ ] Criar módulo de configurações.
- [ ] Criar módulo de eventos.
- [ ] Criar módulo de persistência.
- [ ] Criar módulo de agentes.
- [ ] Criar módulo de personagens.
- [ ] Criar módulo de cenários.

**Critério de conclusão:** projeto executável, versionado e organizado.

---

# 5. FASE 2 — ESTRUTURA DA APLICAÇÃO DESKTOP

**Objetivo:** construir a aplicação que hospedará a mansão.

### 5.1. Interface principal

- [ ] Criar janela principal.
- [ ] Criar layout responsivo.
- [ ] Criar sistema de menus.
- [ ] Criar painel de notificações.
- [ ] Criar painel de agentes.
- [ ] Criar painel de tarefas.
- [ ] Criar painel de configurações.
- [ ] Criar painel de atividades.
- [ ] Criar sistema de navegação.
- [ ] Criar gerenciamento de janelas internas.

### 5.2. Gerenciamento de execução

- [ ] Inicializar frontend e backend.
- [ ] Permitir comunicação entre processos.
- [ ] Implementar WebSocket.
- [ ] Implementar reconexão automática.
- [ ] Implementar tratamento de erros.
- [ ] Implementar logs.
- [ ] Implementar encerramento seguro.
- [ ] Garantir que tarefas não sejam interrompidas apenas porque a interface visual foi fechada, quando o backend puder continuar executando.

**Critério de conclusão:** aplicação desktop estável, preparada para receber o mundo virtual.

---

# 6. FASE 3 — ENGINE E MUNDO VIRTUAL

**Objetivo:** construir a mansão navegável.

### 6.1. Sistema de renderização

- [ ] Implementar renderização 2D.
- [ ] Implementar câmera.
- [ ] Implementar zoom.
- [ ] Implementar movimentação da câmera.
- [ ] Implementar camadas de cenário.
- [ ] Implementar tilesets.
- [ ] Implementar spritesheets.
- [ ] Implementar animações.
- [ ] Implementar colisões.
- [ ] Implementar navegação.
- [ ] Implementar profundidade visual e ordenação dos sprites.

### 6.2. Estrutura da mansão

- [ ] Criar salão principal.
- [ ] Criar escritório das maids.
- [ ] Criar quartos individuais.
- [ ] Criar biblioteca.
- [ ] Criar laboratório de IA.
- [ ] Criar cafeteria.
- [ ] Criar sala de descanso.
- [ ] Criar sala de reuniões.
- [ ] Criar jardim.
- [ ] Criar corredores e áreas de circulação.

### 6.3. Interação com o cenário

- [ ] Permitir clicar nos objetos.
- [ ] Permitir interagir com computadores.
- [ ] Permitir utilizar cadeiras.
- [ ] Permitir utilizar camas.
- [ ] Permitir utilizar sofás.
- [ ] Permitir utilizar mesas.
- [ ] Permitir interagir com máquinas de café.
- [ ] Permitir abrir portas.
- [ ] Permitir transitar entre ambientes.
- [ ] Implementar objetos com diferentes funções.
- [ ] Implementar pontos de interesse.

**Critério de conclusão:** mansão navegável, com cenários e objetos interativos.

---

# 7. FASE 4 — SISTEMA DE PERSONAGENS

**Objetivo:** criar o sistema que representa cada agente como uma waifu.

### 7.1. Cadastro

Cada personagem deverá possuir:

- [ ] ID único.
- [ ] Nome.
- [ ] Descrição.
- [ ] Personalidade.
- [ ] Aparência.
- [ ] Função.
- [ ] Departamento.
- [ ] Agente associado.
- [ ] Modelo associado.
- [ ] Ferramentas disponíveis.
- [ ] Memória.
- [ ] Preferências visuais.
- [ ] Estação de trabalho.
- [ ] Local de descanso.
- [ ] Configuração de animações.

### 7.2. Sistema de identidade

- [ ] Criar sistema de sprites.
- [ ] Criar sistema de expressões.
- [ ] Criar sistema de roupas.
- [ ] Criar sistema de poses.
- [ ] Criar sistema de animações.
- [ ] Criar sistema de personalização.
- [ ] Preservar identidade entre mundo e Visual Novel.

### 7.3. Sistema de estados

Cada personagem deverá possuir um estado operacional e um estado comportamental independentes.

**Estados operacionais:**

- [ ] Offline.
- [ ] Inicializando.
- [ ] Disponível.
- [ ] Pensando.
- [ ] Trabalhando.
- [ ] Pesquisando.
- [ ] Aguardando resposta.
- [ ] Aguardando aprovação.
- [ ] Finalizando tarefa.
- [ ] Erro.
- [ ] Desconectado.

**Estados comportamentais:**

- [ ] Idle.
- [ ] Caminhando.
- [ ] Sentada.
- [ ] Trabalhando no computador.
- [ ] Conversando.
- [ ] Lendo.
- [ ] Descansando.
- [ ] Dormindo.
- [ ] Tomando café.
- [ ] Interagindo com objetos.

O estado comportamental não poderá contradizer o estado operacional real.

**Critério de conclusão:** sistema de personagens funcional e independente da implementação específica dos agentes.

---

# 8. FASE 5 — SISTEMA DE MOVIMENTAÇÃO E VIDA

**Objetivo:** dar vida à mansão, sem transformar os personagens em animações estáticas.

### 8.1. Movimentação

- [ ] Caminhar entre ambientes.
- [ ] Caminhar até estações de trabalho.
- [ ] Encontrar assentos disponíveis.
- [ ] Utilizar caminhos alternativos.
- [ ] Evitar colisões.
- [ ] Respeitar obstáculos.
- [ ] Implementar navegação por caminhos.
- [ ] Implementar movimentação autônoma.
- [ ] Implementar prioridades de deslocamento.

### 8.2. Rotinas

- [ ] Agente disponível pode permanecer em idle.
- [ ] Agente disponível pode passear.
- [ ] Agente pode visitar cafeteria.
- [ ] Agente pode descansar.
- [ ] Agente pode visitar outras personagens.
- [ ] Agente pode utilizar objetos.
- [ ] Agente pode retornar à sua estação.
- [ ] Agente offline pode ser representada dormindo.

### 8.3. Interações sociais

- [ ] Personagens podem iniciar conversas.
- [ ] Personagens podem visitar colegas.
- [ ] Personagens podem participar de reuniões.
- [ ] Personagens podem conversar na cafeteria.
- [ ] Personagens podem reagir a eventos.
- [ ] Personagens podem participar de atividades coletivas.

As interações sociais devem ser diferenciadas das conversas reais entre agentes de IA. Quando forem apenas comportamentos ambientais, deverão ser identificadas como simulação visual.

**Critério de conclusão:** personagens capazes de circular e interagir com o cenário de maneira consistente.

---

# 9. FASE 6 — VISUAL NOVEL E INTERFACE DE CONVERSA

**Objetivo:** criar a experiência individual de interação com cada waifu.

### 9.1. Abertura da interface

- [ ] Clicar na personagem para abrir sua interface.
- [ ] Criar transição entre mundo e diálogo.
- [ ] Exibir personagem em tamanho ampliado.
- [ ] Exibir nome e informações.
- [ ] Exibir estado atual.
- [ ] Exibir modelo e runtime associados.
- [ ] Exibir histórico de conversas.

### 9.2. Sistema de diálogos

- [ ] Criar caixa de diálogo.
- [ ] Criar animação de digitação.
- [ ] Permitir pular animação.
- [ ] Permitir interromper respostas.
- [ ] Permitir enviar mensagens.
- [ ] Exibir respostas progressivamente.
- [ ] Criar histórico persistente.
- [ ] Permitir copiar mensagens.
- [ ] Permitir anexar arquivos.
- [ ] Permitir visualizar resultados.
- [ ] Permitir executar ações a partir da conversa.

### 9.3. Expressões e animações

- [ ] Idle.
- [ ] Felicidade.
- [ ] Tristeza.
- [ ] Surpresa.
- [ ] Confusão.
- [ ] Irritação.
- [ ] Vergonha.
- [ ] Pensamento.
- [ ] Concentração.
- [ ] Comemoração.
- [ ] Preocupação.
- [ ] Sono.

As expressões deverão ser controladas por eventos ou sinais confiáveis da aplicação, sem presumir que o estado emocional visual corresponda necessariamente ao estado interno real do modelo.

### 9.4. Recursos adicionais

- [ ] Histórico de diálogos.
- [ ] Memórias individuais.
- [ ] Favoritos.
- [ ] Busca de conversas.
- [ ] Configuração de personalidade.
- [ ] Configuração de modelo.
- [ ] Configuração de ferramentas.
- [ ] Atalhos para tarefas.
- [ ] Visualização de arquivos produzidos.

**Critério de conclusão:** experiência de diálogo completa, integrada ao agente real.

---

# 10. FASE 7 — INFRAESTRUTURA DE AGENTES E MODELOS

**Objetivo:** criar uma arquitetura independente de fornecedores.

### 10.1. Separação de componentes

- [ ] Criar cadastro de agentes.
- [ ] Criar cadastro de modelos.
- [ ] Criar cadastro de runtimes.
- [ ] Criar cadastro de ferramentas.
- [ ] Criar cadastro de provedores.
- [ ] Permitir associação entre personagem e agente.
- [ ] Permitir associação entre agente e modelo.
- [ ] Permitir alteração de modelo.
- [ ] Permitir múltiplos agentes utilizando o mesmo modelo.
- [ ] Permitir um agente utilizando diferentes modelos conforme a tarefa.

### 10.2. Integração local

Investigar e implementar progressivamente:

- [ ] Ollama.
- [ ] LM Studio.
- [ ] NVIDIA NIM local, quando disponível.
- [ ] Nemotron.
- [ ] Outros modelos compatíveis com endpoints locais.
- [ ] Runtimes adicionais.

### 10.3. Integração remota

- [ ] Permitir provedores remotos opcionais.
- [ ] Permitir configuração de credenciais.
- [ ] Permitir controle de custos.
- [ ] Permitir desativar provedores pagos.
- [ ] Não exigir API paga para funcionalidades básicas que possam funcionar localmente.

### 10.4. Gerenciador de agentes

- [ ] Registrar novos agentes.
- [ ] Remover agentes.
- [ ] Ativar e desativar agentes.
- [ ] Configurar identidade.
- [ ] Configurar permissões.
- [ ] Configurar ferramentas.
- [ ] Associar runtime.
- [ ] Monitorar conexão.
- [ ] Reiniciar sessões.
- [ ] Consultar logs.

**Critério de conclusão:** infraestrutura capaz de suportar diferentes agentes e modelos sem depender de uma integração única.

---

# 11. FASE 8 — INTEGRAÇÕES EXTERNAS

**Objetivo:** conectar os sistemas reais de IA à mansão.

### 11.1. Hermes Agent

Hermes será a maid-chefe e orquestradora principal, mantendo também suas atividades como agente independente.

- [ ] Investigar interface de comunicação suportada.
- [ ] Integrar sessões.
- [ ] Integrar conversas.
- [ ] Receber eventos.
- [ ] Receber informações de execução.
- [ ] Receber estados.
- [ ] Enviar tarefas.
- [ ] Consultar resultados.
- [ ] Integrar ferramentas.
- [ ] Integrar memória.
- [ ] Permitir execução individual.
- [ ] Implementar supervisão.
- [ ] Implementar aceitação ou rejeição de entregas.

### 11.2. OpenAI Codex

- [ ] Investigar Codex CLI.
- [ ] Investigar Codex App Server.
- [ ] Investigar SDK oficial.
- [ ] Implementar comunicação suportada.
- [ ] Criar sessão.
- [ ] Enviar solicitações.
- [ ] Receber respostas.
- [ ] Acompanhar execução.
- [ ] Consultar histórico.
- [ ] Receber solicitações de aprovação.
- [ ] Exibir resultados.
- [ ] Permitir abrir aplicativo original.

### 11.3. Google Antigravity

- [ ] Investigar mecanismos oficiais de integração.
- [ ] Investigar gerenciamento de sessões.
- [ ] Investigar possibilidades de comunicação externa.
- [ ] Verificar existência de APIs públicas.
- [ ] Avaliar automação de interface.
- [ ] Avaliar limitações de segurança.
- [ ] Integrar apenas mecanismos estáveis e permitidos.
- [ ] Permitir abrir aplicativo original.

### 11.4. Adaptadores

- [ ] Criar arquitetura de adaptadores.
- [ ] Padronizar envio de mensagens.
- [ ] Padronizar criação de tarefas.
- [ ] Padronizar eventos.
- [ ] Padronizar estados.
- [ ] Padronizar resultados.
- [ ] Padronizar erros.
- [ ] Padronizar solicitações de aprovação.
- [ ] Criar mecanismo de descoberta de capacidades.
- [ ] Criar documentação para novos adaptadores.

**Critério de conclusão:** diferentes agentes podem ser utilizados por meio da mesma central, respeitando as capacidades reais de cada integração.

---

# 12. FASE 9 — SISTEMA DE ORQUESTRAÇÃO

**Objetivo:** permitir que Hermes coordene o trabalho das demais personagens.

### 12.1. Hermes como supervisora

- [ ] Receber solicitações do Master.
- [ ] Interpretar objetivos.
- [ ] Dividir tarefas.
- [ ] Identificar agentes adequados.
- [ ] Delegar tarefas.
- [ ] Acompanhar execução.
- [ ] Receber entregas.
- [ ] Avaliar resultados.
- [ ] Solicitar correções.
- [ ] Aceitar entregas.
- [ ] Rejeitar entregas.
- [ ] Apresentar relatório ao Master.

### 12.2. Sistema de tarefas

- [ ] Criar tarefas.
- [ ] Criar subtarefas.
- [ ] Definir prioridade.
- [ ] Definir responsável.
- [ ] Definir prazo opcional.
- [ ] Definir critérios de conclusão.
- [ ] Definir dependências.
- [ ] Definir estado.
- [ ] Registrar histórico.
- [ ] Permitir cancelamento.
- [ ] Permitir reatribuição.

### 12.3. Comunicação entre agentes

- [ ] Implementar mensagens entre agentes.
- [ ] Implementar compartilhamento de resultados.
- [ ] Implementar comunicação supervisionada.
- [ ] Registrar interações.
- [ ] Evitar ciclos infinitos de delegação.
- [ ] Controlar limites de execução.
- [ ] Permitir intervenção do Master.

### 12.4. Controle de qualidade

Toda tarefa deverá possuir critérios verificáveis de conclusão.

- [ ] Definir critérios antes da execução.
- [ ] Comparar entrega com objetivo.
- [ ] Verificar arquivos produzidos.
- [ ] Verificar testes quando aplicável.
- [ ] Registrar justificativa de aprovação.
- [ ] Registrar justificativa de rejeição.
- [ ] Solicitar correções quando necessário.

**Critério de conclusão:** Hermes consegue supervisionar uma tarefa que envolve múltiplos agentes e entregar um resultado verificável.

---

# 13. FASE 10 — SISTEMA DE EVENTOS E STATUS EM TEMPO REAL

**Objetivo:** sincronizar o comportamento visual com o trabalho real dos agentes.

### 13.1. Eventos

- [ ] Agente conectado.
- [ ] Agente desconectado.
- [ ] Sessão iniciada.
- [ ] Sessão encerrada.
- [ ] Mensagem recebida.
- [ ] Mensagem enviada.
- [ ] Modelo carregando.
- [ ] Execução iniciada.
- [ ] Execução finalizada.
- [ ] Ferramenta iniciada.
- [ ] Ferramenta finalizada.
- [ ] Pesquisa iniciada.
- [ ] Aguardando aprovação.
- [ ] Erro.
- [ ] Tarefa concluída.

### 13.2. Estados visuais

- [ ] Offline: dormindo.
- [ ] Inicializando: acordando.
- [ ] Pensando: olhando ou refletindo.
- [ ] Trabalhando: digitando.
- [ ] Pesquisando: utilizando recursos de pesquisa.
- [ ] Aguardando resposta: aguardando no computador.
- [ ] Aguardando aprovação: aguardando decisão do Master.
- [ ] Disponível: idle.
- [ ] Erro: expressão de preocupação.
- [ ] Concluído: comemoração.
- [ ] Descansando: utilizando áreas de lazer.

### 13.3. Confiabilidade

- [ ] Criar sistema de heartbeat.
- [ ] Diferenciar desconexão de inatividade.
- [ ] Diferenciar execução de espera.
- [ ] Diferenciar estado confirmado de estado inferido.
- [ ] Registrar origem de cada evento.
- [ ] Tratar eventos duplicados.
- [ ] Tratar eventos fora de ordem.
- [ ] Recuperar estado após reconexão.
- [ ] Manter histórico de estados.
- [ ] Evitar animações que afirmem atividades não confirmadas.

**Critério de conclusão:** a mansão representa os estados operacionais com fidelidade e transparência.

---

# 14. FASE 11 — INTERAÇÕES AMBIENTAIS E MECÂNICAS

**Objetivo:** transformar a mansão em um ambiente vivo e interativo.

### 14.1. Objetos

- [ ] Computadores individuais.
- [ ] Mesas.
- [ ] Cadeiras.
- [ ] Camas.
- [ ] Sofás.
- [ ] Estantes.
- [ ] Livros.
- [ ] Máquinas de café.
- [ ] Quadros.
- [ ] Portas.
- [ ] Janelas.
- [ ] Plantas.
- [ ] Objetos decorativos.

### 14.2. Interações

- [ ] Clicar em uma personagem.
- [ ] Abrir conversa.
- [ ] Clicar em um computador.
- [ ] Consultar agente associado.
- [ ] Abrir sessão de trabalho.
- [ ] Consultar tarefas.
- [ ] Clicar em uma cama.
- [ ] Consultar estado da personagem.
- [ ] Clicar em uma máquina de café.
- [ ] Permitir atividades de descanso.
- [ ] Clicar em objetos informativos.
- [ ] Permitir personalização de ambientes.

### 14.3. Mecânicas ambientais

- [ ] Ciclo de dia e noite.
- [ ] Iluminação dinâmica.
- [ ] Ambientes com diferentes atmosferas.
- [ ] Música ambiente.
- [ ] Sons de passos.
- [ ] Sons de computadores.
- [ ] Sons de interação.
- [ ] Animações ambientais.
- [ ] Eventos ocasionais.
- [ ] Rotinas personalizáveis.

### 14.4. Sistema de pets

- [ ] Criar sistema de animais de estimação.
- [ ] Permitir animais circularem.
- [ ] Criar animações.
- [ ] Permitir interação com personagens.
- [ ] Criar pontos de descanso.
- [ ] Criar comportamentos autônomos.

**Critério de conclusão:** o ambiente possui atividades e interações independentes das tarefas de IA.

---

# 15. FASE 12 — CENTRAL DE COMANDO DO MASTER

**Objetivo:** permitir controlar toda a mansão sem precisar navegar individualmente por cada ferramenta.

### 15.1. Dashboard

- [ ] Exibir agentes conectados.
- [ ] Exibir agentes offline.
- [ ] Exibir tarefas ativas.
- [ ] Exibir tarefas pendentes.
- [ ] Exibir tarefas concluídas.
- [ ] Exibir erros.
- [ ] Exibir solicitações de aprovação.
- [ ] Exibir utilização de modelos.
- [ ] Exibir consumo local.
- [ ] Exibir custos remotos, quando aplicável.

### 15.2. Controle geral

- [ ] Enviar mensagem para uma personagem.
- [ ] Enviar mensagem para múltiplas personagens.
- [ ] Criar tarefa.
- [ ] Delegar tarefa.
- [ ] Pausar execução.
- [ ] Cancelar execução.
- [ ] Aprovar entrega.
- [ ] Rejeitar entrega.
- [ ] Reiniciar agente.
- [ ] Alterar configurações.
- [ ] Abrir interface original.
- [ ] Consultar histórico global.

### 15.3. Gerenciamento de aplicações

- [ ] Abrir Hermes.
- [ ] Abrir Codex.
- [ ] Abrir Antigravity.
- [ ] Abrir ferramentas externas.
- [ ] Exibir conexão das aplicações.
- [ ] Identificar aplicações indisponíveis.
- [ ] Permitir acesso às interfaces originais.

**Critério de conclusão:** o Master consegue administrar os agentes por uma central unificada, sem perder acesso às aplicações originais.

---

# 16. FASE 13 — MEMÓRIA, HISTÓRICO E PERSONALIZAÇÃO

**Objetivo:** preservar a identidade e o contexto de cada personagem.

### 16.1. Memória

- [ ] Memória individual por agente.
- [ ] Histórico de conversas.
- [ ] Histórico de tarefas.
- [ ] Registro de interações.
- [ ] Persistência de configurações.
- [ ] Recuperação de sessões.
- [ ] Separação entre memória da personagem e memória do runtime.
- [ ] Possibilidade de exportação.

### 16.2. Personalização

- [ ] Alterar nome.
- [ ] Alterar aparência.
- [ ] Alterar roupas.
- [ ] Alterar personalidade.
- [ ] Alterar modelo.
- [ ] Alterar ferramentas.
- [ ] Alterar estação de trabalho.
- [ ] Alterar rotinas.
- [ ] Alterar preferências de animação.

**Critério de conclusão:** personagens mantêm identidade e configurações entre reinicializações.

---

# 17. FASE 14 — SEGURANÇA E CONFIABILIDADE

**Objetivo:** impedir que a central comprometa os computadores, arquivos ou projetos do usuário.

### 17.1. Permissões

- [ ] Criar sistema de permissões por agente.
- [ ] Restringir acesso a diretórios.
- [ ] Restringir execução de comandos.
- [ ] Controlar acesso à internet.
- [ ] Controlar acesso a ferramentas.
- [ ] Exigir aprovação para ações críticas.
- [ ] Registrar ações executadas.

### 17.2. Isolamento

- [ ] Avaliar isolamento por processo.
- [ ] Avaliar containers quando necessários.
- [ ] Separar ambientes de trabalho.
- [ ] Impedir conflitos entre agentes.
- [ ] Controlar concorrência.
- [ ] Proteger credenciais.
- [ ] Proteger arquivos de configuração.

### 17.3. Recuperação

- [ ] Recuperar conexão.
- [ ] Recuperar sessões.
- [ ] Recuperar estado visual.
- [ ] Tratar falhas de runtime.
- [ ] Tratar falhas de modelo.
- [ ] Implementar logs de diagnóstico.
- [ ] Implementar backup de configurações.

**Critério de conclusão:** falhas de agentes não comprometem a integridade da mansão nem os arquivos do usuário.

---

# 18. FASE 15 — DESEMPENHO E OTIMIZAÇÃO

**Objetivo:** manter a mansão fluida mesmo com vários agentes.

- [ ] Otimizar renderização de sprites.
- [ ] Implementar carregamento sob demanda.
- [ ] Implementar gerenciamento de memória.
- [ ] Evitar animações desnecessárias.
- [ ] Otimizar movimentação.
- [ ] Controlar frequência de eventos.
- [ ] Evitar atualizações excessivas de interface.
- [ ] Testar múltiplas personagens simultâneas.
- [ ] Testar múltiplas sessões.
- [ ] Monitorar consumo de CPU.
- [ ] Monitorar consumo de RAM.
- [ ] Monitorar uso de GPU.
- [ ] Avaliar comportamento com modelos locais.

**Critério de conclusão:** aplicação estável com a quantidade de personagens e agentes definida para o hardware de referência.

---

# 19. FASE 16 — TESTES, VALIDAÇÃO E EXPERIÊNCIA FINAL

**Objetivo:** validar todas as funcionalidades antes de considerar a primeira versão completa.

### 19.1. Testes funcionais

- [ ] Abrir a mansão.
- [ ] Navegar entre ambientes.
- [ ] Interagir com objetos.
- [ ] Clicar em personagens.
- [ ] Conversar com agentes.
- [ ] Executar tarefas.
- [ ] Acompanhar estados.
- [ ] Desconectar agentes.
- [ ] Reconectar agentes.
- [ ] Abrir aplicações originais.
- [ ] Testar múltiplos modelos.
- [ ] Testar orquestração Hermes.
- [ ] Testar aprovações.
- [ ] Testar rejeições.
- [ ] Testar recuperação de falhas.

### 19.2. Testes visuais

- [ ] Validar animações.
- [ ] Validar transições.
- [ ] Validar sprites.
- [ ] Validar expressões.
- [ ] Validar movimentação.
- [ ] Validar colisões.
- [ ] Validar interface Visual Novel.
- [ ] Validar responsividade.

### 19.3. Testes de integração

- [ ] Validar Hermes.
- [ ] Validar Codex.
- [ ] Validar Antigravity.
- [ ] Validar modelos locais.
- [ ] Validar comunicação entre agentes.
- [ ] Validar persistência.
- [ ] Validar eventos em tempo real.

**Critério de conclusão:** todas as funcionalidades principais possuem testes reproduzíveis e resultados verificáveis.

---

# 20. FASE 17 — LANÇAMENTO E EVOLUÇÃO

**Objetivo:** disponibilizar uma versão utilizável e preparar futuras expansões.

### 20.1. Primeira versão estável

- [ ] Criar build Windows.
- [ ] Criar instalador.
- [ ] Configurar inicialização.
- [ ] Criar documentação de instalação.
- [ ] Criar documentação de configuração.
- [ ] Criar guia de integração de agentes.
- [ ] Criar guia de personalização.
- [ ] Criar política de atualização.
- [ ] Criar release no GitHub.

### 20.2. Futuras expansões

- [ ] Novos departamentos.
- [ ] Novas personagens.
- [ ] Novos modelos.
- [ ] Novos agentes.
- [ ] Novas ferramentas.
- [ ] Novos ambientes.
- [ ] Novos pets.
- [ ] Novas animações.
- [ ] Sistema avançado de rotinas.
- [ ] Sistema avançado de relações entre personagens.
- [ ] Editor de cenários.
- [ ] Editor de personagens.
- [ ] Sistema de plugins comunitários.
- [ ] Suporte a novos sistemas operacionais, se desejado.

---

# 21. REQUISITOS FUNCIONAIS GLOBAIS

O sistema deverá permitir:

**RF-01:** cadastrar e administrar personagens.

**RF-02:** associar personagens a agentes reais.

**RF-03:** associar agentes a diferentes modelos e runtimes.

**RF-04:** conversar com qualquer agente integrado.

**RF-05:** executar tarefas pela interface central.

**RF-06:** acompanhar atividades em tempo real.

**RF-07:** representar visualmente os estados operacionais.

**RF-08:** permitir movimentação autônoma dos personagens.

**RF-09:** permitir interações com o cenário.

**RF-10:** abrir interfaces individuais inspiradas em Visual Novels.

**RF-11:** permitir integração com Hermes.

**RF-12:** permitir integração com Codex.

**RF-13:** permitir integração com Antigravity quando houver mecanismo tecnicamente suportado.

**RF-14:** permitir execução de modelos locais.

**RF-15:** permitir orquestração de múltiplos agentes.

**RF-16:** permitir supervisão e avaliação de entregas.

**RF-17:** permitir aprovação e rejeição de resultados.

**RF-18:** permitir acesso às aplicações originais.

**RF-19:** preservar histórico e configurações.

**RF-20:** permitir expansão por adaptadores.

---

# 22. REQUISITOS NÃO FUNCIONAIS

**RNF-01 — Modularidade:** os componentes deverão ser independentes.

**RNF-02 — Extensibilidade:** novos agentes deverão poder ser adicionados sem reconstruir a aplicação.

**RNF-03 — Portabilidade:** configurações e dados deverão ser organizados para facilitar futuras migrações.

**RNF-04 — Desempenho:** a renderização deverá permanecer fluida com vários personagens.

**RNF-05 — Segurança:** agentes não deverão receber permissões irrestritas por padrão.

**RNF-06 — Confiabilidade:** estados deverão ser baseados em eventos e sinais verificáveis.

**RNF-07 — Persistência:** conversas, tarefas e configurações deverão sobreviver a reinicializações.

**RNF-08 — Privacidade:** dados locais deverão permanecer locais, salvo quando uma integração externa exigir transmissão.

**RNF-09 — Economia:** priorizar modelos e ferramentas locais ou já disponíveis ao usuário.

**RNF-10 — Manutenção:** código organizado, documentado e testável.

**RNF-11 — Observabilidade:** todas as operações relevantes deverão possuir logs.

**RNF-12 — Usabilidade:** as funções principais deverão estar acessíveis pela central.

---

# 23. FLUXO OPERACIONAL PRINCIPAL

## Fluxo A — O Master solicita uma tarefa

1. Master abre a mansão.
2. Seleciona Hermes.
3. Envia uma solicitação.
4. Hermes interpreta o objetivo.
5. Hermes identifica as personagens adequadas.
6. Distribui as tarefas.
7. As personagens se deslocam para suas estações.
8. Os agentes iniciam a execução.
9. A mansão recebe eventos.
10. As animações refletem os estados reais.
11. Os resultados retornam para Hermes.
12. Hermes avalia as entregas.
13. Hermes aceita ou rejeita.
14. Master recebe o resultado final.

## Fluxo B — Interação individual

1. Master clica em uma waifu.
2. A interface Visual Novel é aberta.
3. A personagem apresenta sua interface.
4. Master envia uma mensagem.
5. A mensagem é encaminhada ao agente associado.
6. A resposta é transmitida progressivamente.
7. O histórico é salvo.
8. A personagem atualiza sua representação visual.

## Fluxo C — Agente offline

1. A aplicação verifica que o agente não está disponível.
2. O estado offline é confirmado.
3. A personagem aparece dormindo.
4. O Master pode consultar o motivo da desconexão.
5. O Master pode tentar reiniciar ou reconectar.
6. Após a reconexão, a personagem acorda.
7. O sistema recupera o estado e a sessão, quando possível.

## Fluxo D — Entrega rejeitada

1. Agente conclui uma tarefa.
2. Resultado é encaminhado a Hermes.
3. Hermes verifica os critérios definidos.
4. Identifica problemas.
5. Rejeita a entrega com justificativa.
6. Solicita correções.
7. Agente recebe a solicitação.
8. Nova execução acontece.
9. Hermes avalia novamente.

---

# 24. DEFINIÇÃO DE CONCLUSÃO DO PROJETO

A AI MANSION será considerada funcional quando:

- [ ] Existir uma mansão visual navegável.
- [ ] Existirem personagens personalizáveis.
- [ ] Cada personagem representar um agente real.
- [ ] For possível conversar com cada agente.
- [ ] Existir uma interface Visual Novel funcional.
- [ ] Os estados visuais refletirem atividades reais.
- [ ] For possível executar tarefas pela central.
- [ ] Hermes conseguir orquestrar outros agentes.
- [ ] Codex puder ser integrado por mecanismo suportado.
- [ ] Antigravity puder ser integrado na medida permitida por suas interfaces disponíveis.
- [ ] Modelos locais puderem ser utilizados.
- [ ] For possível acompanhar execuções.
- [ ] For possível supervisionar entregas.
- [ ] For possível abrir aplicações originais.
- [ ] O sistema possuir persistência.
- [ ] O sistema possuir controle de permissões.
- [ ] O projeto possuir documentação de instalação e utilização.
- [ ] O código estiver versionado no GitHub.

---

# 25. REGRAS DE DESENVOLVIMENTO

1. Não iniciar uma fase sem compreender seus objetivos e dependências.
2. Não implementar funcionalidades importantes sem documentação.
3. Não misturar lógica de IA com lógica de renderização.
4. Não vincular uma personagem diretamente a um modelo específico.
5. Não assumir que todos os agentes possuem as mesmas capacidades.
6. Não inventar estados operacionais que o sistema não consegue verificar.
7. Não substituir integrações reais por simulações sem identificá-las.
8. Não ignorar licenças dos projetos utilizados.
9. Não adicionar dependências sem avaliar manutenção e segurança.
10. Não comprometer segurança para obter automação.
11. Não considerar uma funcionalidade concluída sem validação.
12. Registrar decisões arquiteturais importantes.
13. Atualizar o checklist conforme as funcionalidades forem concluídas.
14. Criar commits frequentes e releases identificáveis.
15. Priorizar uma aplicação funcional antes de adicionar mecânicas cosméticas complexas.

---

# 26. DEFINIÇÃO FINAL

AI MANSION é uma central visual de agentes de inteligência artificial apresentada como uma mansão habitada por personagens anime.

Seu objetivo não é apenas facilitar o uso de diferentes IAs, mas proporcionar uma experiência integrada em que cada agente possua identidade, presença visual, atividades e responsabilidades.

O Master deverá conseguir administrar toda a estrutura em um único lugar.

Hermes será a maid-chefe, supervisora e orquestradora, mas continuará sendo uma integrante ativa da mansão.

As demais personagens poderão utilizar diferentes agentes, modelos, runtimes e ferramentas.

A mansão deverá permanecer viva, com atividades ambientais e interações, independentemente da execução de tarefas.

**Princípio fundamental: cada personagem é uma representação visual de um agente real, e cada atividade operacional deve possuir correspondência técnica verificável.**

**Fim do documento mestre — AI MANSION v1.0.**