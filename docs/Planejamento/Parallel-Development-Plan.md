AI MANSION — Plano de desenvolvimento paralelo
Bloco A — Fundação e estabilização
Em andamento
Antigravity

Fases: 0 e 1 — Planejamento, repositório e ambiente.

O Antigravity continua responsável pela tarefa que já recebeu: estabilizar tecnicamente a fundação existente.

1. Corrigir problemas de lint e formatação.
2. Corrigir a separação entre módulos compartilhados e Phaser.
3. Corrigir caminhos de build do Vite e Electron.
4. Validar compilação TypeScript após limpeza controlada.
5. Validar inicialização real do Electron.
6. Validar compatibilidade do SQLite com o Electron.
7. Corrigir problemas reproduzíveis sem atualizar dependências desnecessariamente.
8. Atualizar o relatório técnico e checklist da Fase 1.
   Hermes, em paralelo:
9. Estudar a arquitetura atual e os documentos do projeto.
10. Analisar as interfaces de integração disponíveis para Hermes, Codex, Antigravity e modelos locais.
11. Elaborar uma proposta de contrato universal de comunicação entre agentes.
12. Elaborar uma proposta de eventos e estados operacionais.
13. Documentar limitações técnicas e capacidades que podem ser verificadas.
14. Não modificar arquivos de implementação da Fase 1.
    Critério de conclusão: fundação tecnicamente estável e documentação de integração preparada, sem os dois agentes disputarem os mesmos arquivos.

Bloco B — Contratos e arquitetura de integração
Hermes
Antigravity: revisão

Fases relacionadas: 1, 7, 8, 9 e 10.

Este bloco é a ponte entre os dois agentes. Antes de implementar funcionalidades que dependem uma da outra, precisamos estabelecer como elas vão se comunicar.

Hermes será responsável por:

1. Definir o contrato universal dos agentes.
2. Definir cadastro de agentes, modelos, runtimes, ferramentas e provedores.
3. Definir os tipos de mensagens e respostas.
4. Definir o ciclo de vida de uma sessão.
5. Definir os eventos operacionais.
6. Definir os estados confirmados, inferidos e desconhecidos.
7. Definir o contrato de tarefas, subtarefas, resultados e aprovações.
8. Definir o mecanismo de descoberta de capacidades.
9. Documentar como novos adaptadores serão adicionados.
   Antigravity será responsável por:
10. Revisar se os contratos podem ser consumidos pela aplicação desktop.
11. Definir como o frontend receberá os eventos.
12. Definir como a interface solicitará operações ao backend.
13. Identificar necessidades específicas da engine e da interface.
14. Apontar incompatibilidades antes da aprovação dos contratos.
    Entregáveis compartilhados:

- Contrato de comunicação entre frontend e backend.
- Contrato de comunicação entre agentes e núcleo.
- Esquemas de eventos e estados.
- Tipos compartilhados e validações.
- Documento de integração.
  Critério de conclusão: ambos os agentes conseguem desenvolver seus módulos sem precisar conhecer a implementação interna um do outro.
  Bloco C — Infraestrutura de agentes e modelos
  Hermes — responsável
  Fases: 7 e 8 — Infraestrutura e integrações externas.

Este será o primeiro grande bloco de implementação exclusiva do Hermes.

1. Criar cadastro de agentes.
2. Criar cadastro de modelos, runtimes, ferramentas e provedores.
3. Implementar associação entre personagem, agente, modelo e runtime.
4. Criar registro e gerenciamento de adaptadores.
5. Implementar adaptador de modelos locais compatíveis com endpoints suportados.
6. Investigar e implementar integração com Ollama.
7. Investigar e implementar integração com LM Studio.
8. Investigar endpoints e possibilidades de uso do Nemotron.
9. Implementar o adaptador Hermes, respeitando suas interfaces reais.
10. Investigar a integração suportada com Codex.
11. Investigar possibilidades tecnicamente permitidas para Antigravity.
12. Padronizar mensagens, respostas, erros, cancelamentos e aprovações.
13. Implementar monitoramento de conexão.
14. Criar um adaptador de simulação para testes, identificado explicitamente como simulado.
    Ordem interna recomendada:

- Primeiro, adaptador de teste.
- Depois, modelos locais.
- Em seguida, Hermes real.
- Posteriormente, Codex e Antigravity.
  Não devemos bloquear a infraestrutura inteira esperando uma integração que não possua API ou protocolo público adequado.

Critério de conclusão: o núcleo consegue registrar e gerenciar diferentes agentes, e pelo menos um agente real consegue receber solicitações e devolver resultados pelo adaptador.
Bloco D — Aplicação desktop e mundo virtual
Antigravity — responsável
Fases: 2 e 3 — Estrutura desktop, engine e mundo virtual.

Enquanto Hermes desenvolve a infraestrutura de agentes, Antigravity pode trabalhar na experiência visual sem depender de integrações reais.

1. Criar a janela principal e o layout da aplicação.
2. Implementar menus, navegação e painéis.
3. Criar painel visual de agentes, tarefas, notificações e atividades com dados de teste identificados.
4. Implementar a comunicação frontend/backend conforme os contratos aprovados.
5. Implementar tratamento de desconexão e reconexão da interface.
6. Implementar inicialização e encerramento seguros.
7. Preparar a arquitetura de renderização Phaser.
8. Implementar câmera, zoom, camadas e carregamento de recursos.
9. Implementar tilesets, spritesheets e animações.
10. Implementar colisões, profundidade e navegação do mundo.
11. Criar o salão principal.
12. Criar escritório, quartos, biblioteca, laboratório, cafeteria e jardim progressivamente.
13. Implementar objetos interativos.
14. Preparar pontos de interação para personagens futuros.
    Importante: os personagens ainda não precisam estar implementados. O foco é construir uma mansão funcional e navegável.

Critério de conclusão: aplicação desktop executável, mundo virtual navegável, cenários e objetos interativos, sem depender de agentes reais.
Bloco E — Sistema de personagens e vida
Antigravity — responsável
Hermes — fornece contratos

Fases: 4 e 5 — Personagens, movimentação e rotinas.

1. Criar estrutura de cadastro de personagens.
2. Criar sistema de identidade visual.
3. Implementar sprites, roupas, expressões e poses.
4. Implementar associação entre personagem e agente usando o contrato do Hermes.
5. Implementar estados operacionais e comportamentais separados.
6. Implementar movimentação autônoma.
7. Implementar navegação entre ambientes.
8. Implementar uso de estações de trabalho.
9. Implementar cadeiras, camas, sofás e demais objetos.
10. Implementar rotinas de descanso, passeio, trabalho e cafeteria.
11. Implementar interações ambientais.
12. Garantir que estados visuais não afirmem atividades operacionais inexistentes.
    Hermes fornece: modelos de dados, estados operacionais, eventos e informações sobre capacidades dos agentes.

Antigravity implementa: personagens, movimentação, animações e representação visual.

Critério de conclusão: personagens aparecem na mansão, circulam autonomamente e representam corretamente os estados recebidos.
Bloco F — Visual Novel e conversas
Antigravity — interface
Hermes — comunicação

Fase: 6 — Visual Novel.

Este bloco pode ser desenvolvido em duas partes independentes.

Antigravity:

1. Criar interface Visual Novel.
2. Criar transições entre mundo e diálogo.
3. Implementar sprites ampliados e expressões.
4. Implementar caixa de diálogo.
5. Implementar animação de digitação.
6. Implementar histórico visual.
7. Implementar anexos e visualização de resultados.
8. Implementar interrupção e cancelamento visual de respostas.
   Hermes:
9. Implementar envio de mensagens ao agente associado.
10. Implementar recebimento progressivo de respostas, quando suportado.
11. Implementar identificação de sessões.
12. Implementar cancelamento de solicitações, quando suportado.
13. Implementar histórico de mensagens.
14. Implementar tratamento de erros e indisponibilidade.
15. Integrar a comunicação com o sistema de eventos.
    Critério de conclusão: clicar em uma personagem abre sua Visual Novel e permite conversar com um agente real associado a ela.

Bloco G — Eventos, sincronização e estados em tempo real
Hermes — responsável
Antigravity — integração visual

Fases: 10 — Sistema de eventos e status.

1. Implementar barramento de eventos.
2. Implementar comunicação dos adaptadores com o núcleo.
3. Implementar eventos de conexão e desconexão.
4. Implementar eventos de sessões, mensagens e execuções.
5. Implementar eventos de ferramentas e pesquisas.
6. Implementar eventos de aprovação e conclusão.
7. Implementar heartbeat e monitoramento de conexão.
8. Implementar recuperação de estado após reconexão.
9. Tratar eventos duplicados e fora de ordem.
10. Registrar origem e confiabilidade dos eventos.
11. Expor os eventos por meio da interface de comunicação aprovada.
    Antigravity:
12. Consumir os eventos.
13. Atualizar estados visuais.
14. Atualizar animações das personagens.
15. Atualizar notificações e indicadores.
16. Garantir que a interface não confunda inatividade com desconexão.
    Critério de conclusão: as personagens refletem os eventos reais dos agentes, com origem e confiabilidade identificáveis.
    Bloco H — Orquestração multiagente
    Hermes — responsável
    Fase: 9 — Sistema de orquestração.

Este bloco depende de uma infraestrutura de agentes funcional.

1. Implementar criação de tarefas e subtarefas.
2. Implementar prioridade e responsável.
3. Implementar dependências entre tarefas.
4. Implementar critérios verificáveis de conclusão.
5. Implementar delegação entre agentes.
6. Implementar comunicação supervisionada.
7. Implementar compartilhamento de resultados.
8. Implementar controle de ciclos de delegação.
9. Implementar limites de execução e concorrência.
10. Implementar cancelamento e reatribuição.
11. Implementar avaliação de entregas.
12. Implementar aprovação e rejeição.
13. Implementar relatórios para o Master.
14. Integrar Hermes como supervisora, sem retirar sua capacidade de executar tarefas individuais.
    Critério de conclusão: Hermes recebe uma solicitação, distribui o trabalho entre agentes reais, acompanha as execuções e apresenta uma entrega verificável.
    Bloco I — Central de comando e mecânicas ambientais
    Antigravity — interface e ambiente
    Hermes — dados e operações

Fases: 11 e 12 — Mecânicas ambientais e central do Master.

Antigravity:

1. Implementar ciclo de dia e noite.
2. Implementar iluminação e atmosferas.
3. Implementar sons e animações ambientais.
4. Implementar sistema de pets.
5. Criar dashboard do Master.
6. Criar painel global de agentes.
7. Criar painel de tarefas.
8. Criar painel de aprovações.
9. Criar controles visuais para mensagens, tarefas e configurações.
10. Implementar atalhos para abrir aplicações externas.
    Hermes:
11. Fornecer dados de agentes e conexões.
12. Fornecer informações de tarefas e execuções.
13. Fornecer solicitações de aprovação.
14. Fornecer histórico e informações de uso.
15. Implementar operações solicitadas pelo dashboard.
16. Implementar controle de agentes e sessões conforme suas capacidades reais.
    Critério de conclusão: o Master consegue administrar a mansão por uma central unificada, sem depender da abertura individual das interfaces dos agentes.
    Bloco J — Memória, segurança e confiabilidade
    Hermes — núcleo e segurança
    Antigravity — interface e integração

Fases: 13 e 14.

Hermes:

1. Implementar persistência de agentes, sessões, tarefas e eventos.
2. Implementar histórico de conversas.
3. Implementar memória individual por agente, respeitando as capacidades de cada runtime.
4. Separar memória da personagem e memória do agente/runtime.
5. Implementar recuperação de sessões.
6. Implementar gerenciamento de credenciais.
7. Implementar permissões por agente.
8. Implementar validação de caminhos e diretórios.
9. Implementar controle de comandos e ferramentas.
10. Implementar solicitações de aprovação para operações críticas.
11. Implementar auditoria das ações.
12. Implementar recuperação de falhas e backups.
    Antigravity:
13. Implementar interfaces de configuração.
14. Implementar personalização de personagens.
15. Implementar visualização e exportação de históricos.
16. Implementar telas de permissões e aprovações.
17. Integrar as funções de recuperação e diagnóstico.
18. Garantir que a interface represente corretamente as restrições impostas pelo núcleo.
    Critério de conclusão: dados persistentes, permissões efetivas e falhas de um agente não comprometem a aplicação nem os demais agentes.
    Bloco K — Desempenho e otimização
    Antigravity — responsável
    Hermes — testes de carga

Fase: 15.

Antigravity:

1. Otimizar renderização.
2. Otimizar sprites e animações.
3. Implementar carregamento sob demanda.
4. Otimizar movimentação e navegação.
5. Reduzir atualizações desnecessárias da interface.
6. Controlar frequência de renderização e eventos visuais.
   Hermes:
7. Testar múltiplas sessões simultâneas.
8. Testar múltiplos agentes conectados.
9. Testar concorrência de tarefas.
10. Medir processamento dos eventos.
11. Identificar gargalos no backend.
12. Avaliar persistência sob carga.
13. Produzir relatório de desempenho.
    Critério de conclusão: a aplicação permanece estável e fluida com a quantidade de personagens e sessões definida para o hardware de referência.
    Bloco L — Validação, integração e lançamento
    Trabalho conjunto
    Fases: 16 e 17.
14. Validar inicialização independente do AI MANSION.
15. Validar funcionamento com Hermes desligado.
16. Validar conexão e desconexão dos agentes.
17. Validar conversas individuais.
18. Validar tarefas multiagente.
19. Validar aprovações e rejeições.
20. Validar recuperação após falhas.
21. Validar estados e animações.
22. Validar persistência.
23. Validar segurança e permissões.
24. Validar integração com Codex, Antigravity e modelos locais.
25. Validar abertura das aplicações originais.
26. Corrigir problemas encontrados.
27. Criar build Windows.
28. Criar instalador.
29. Criar documentação de instalação e utilização.
30. Preparar release no GitHub.
    Critério de conclusão: primeira versão estável, documentada e reproduzivelmente funcional.

Ordem de execução e paralelismo
A sequência ideal fica assim:
Linha do tempo

1. A — Fundação

   Antigravity implementa correções; Hermes estuda integrações.

2. B — Contratos de integração

   Definição conjunta das interfaces técnicas.

3. Desenvolvimento paralelo
   Duas frentes

   Hermes

   Backend e agentes

   C → G → H → parte do J e K
   Antigravity

   Desktop e mundo

   D → E → parte do G → I → parte do J e K

4. L — Integração final

   Testes conjuntos, correções, build e lançamento.

Os blocos E, G, I e J possuem responsabilidades divididas, mas não exigem que os dois agentes trabalhem simultaneamente nos mesmos arquivos.
Regras para os dois agentes trabalharem sem conflitos
Essa parte é tão importante quanto a divisão de tarefas.

1. Separação de arquivos e responsabilidades

- Antigravity é o proprietário dos módulos de interface, Phaser, renderização, cenários, personagens e animações.
- Hermes é o proprietário dos adaptadores, gerenciamento de agentes, eventos, tarefas, orquestração e serviços de backend.
- Arquivos compartilhados só podem ser alterados mediante coordenação.
- Nenhum agente deve modificar a implementação do outro para resolver problemas sem comunicar primeiro.

2. Git e branches

Minha recomendação é utilizar branches independentes:
Agente Branch sugerida
Antigravity feature/desktop-world
Hermes feature/agent-infrastructure
Integração develop

Idealmente, cada agente trabalha em seu próprio Git worktree. Assim, eles podem operar simultaneamente no mesmo repositório sem sobrescrever arquivos em andamento.

O merge para develop acontece após validação. Não devem fazer merge, rebase destrutivo, reset ou commits na branch de integração sem autorização e coordenação.

Como a fundação atual ainda possui arquivos não commitados, primeiro precisamos preservar e organizar esse estado antes de criar os ambientes de trabalho paralelos.

3. Contratos compartilhados

Os dois agentes precisam concordar sobre:

- Tipos de dados.
- Interfaces de comunicação.
- Eventos.
- Estados.
- Identificadores.
- Formatos de erros.
- Estrutura das tarefas.
- Estrutura de mensagens.
  Depois de aprovados, esses contratos não devem ser alterados unilateralmente.

4. Testes independentes

Cada agente deve conseguir validar sua própria entrega sem depender do outro.

Exemplo:

- Antigravity consegue abrir a mansão com agentes simulados.
- Hermes consegue executar testes de agentes sem abrir a interface gráfica.
- Os dois só precisam se encontrar nos testes de integração.

5. Relatórios obrigatórios

Ao concluir cada bloco, o agente entrega:

1. Arquivos criados e modificados.
2. Funcionalidades implementadas.
3. Testes executados e resultados.
4. Problemas conhecidos.
5. Dependências de outros blocos.
6. Instruções para integração.
7. Estado do Git e commits realizados.
