/goal

# OBJETIVO: CONCLUIR INTEGRALMENTE A FASE 0 — PLANEJAMENTO E ORGANIZAÇÃO DO AI MANSION

Você será responsável por coordenar e concluir integralmente a **FASE 0 — PLANEJAMENTO E ORGANIZAÇÃO** do projeto AI MANSION.

Este é um objetivo de longo prazo. Utilize os ciclos disponíveis do `/goal`, com limite de até 20 turnos de execução, análise, revisão e correção. Não tenha pressa. A prioridade é a qualidade, a consistência e a completude do resultado, não a velocidade.

Você possui autorização para dividir o trabalho entre seus agentes, delegar pesquisas, analisar documentos, pesquisar na web, produzir e revisar documentação e organizar os materiais necessários para concluir a Fase 0.

Não tente executar todas as atividades sozinho se a divisão entre agentes puder melhorar a qualidade ou a eficiência.

---

# 1. DOCUMENTOS OBRIGATÓRIOS

Antes de iniciar qualquer atividade, leia e compreenda integralmente os três documentos abaixo:

**Documento mestre do projeto:**
`D:\Github\AI MANSION\docs\Planejamento\Phase 01-Planning.md`

**Plano detalhado da Fase 0:**
`D:\Github\AI MANSION\docs\Planejamento\Phase 00-Detailed-Plan.md`

**Regras operacionais e de segurança dos agentes:**
`D:\Github\AI MANSION\docs\seguranca\AI-MANSION-AGENT-RULES.md`

Esses documentos são a base de autoridade para o trabalho.

Também examine os demais arquivos já existentes em `D:\Github\AI MANSION\docs\`, os materiais anexados ao contexto da tarefa e as pesquisas anteriores do projeto.

Não presuma que os documentos existentes estão completos ou corretos apenas porque já foram produzidos.

Faça uma auditoria do conteúdo, identifique lacunas, duplicações, contradições e informações desatualizadas.

**Hierarquia de autoridade:**

1. `Phase 01-Planning.md`: define o escopo e os resultados esperados do projeto.
2. `Phase 00-Detailed-Plan.md`: orienta a execução detalhada da Fase 0.
3. `AI-MANSION-AGENT-RULES.md`: define como você e os demais agentes devem trabalhar.
4. Demais documentos: complementam e detalham o projeto, sem contrariar os documentos principais.
5. Pesquisas externas: fornecem evidências e recomendações, mas não substituem decisões do Master.

Se encontrar contradições entre documentos, registre-as e proponha uma solução. Não altere silenciosamente as definições fundamentais do projeto.

---

# 2. RESULTADO FINAL ESPERADO

Ao terminar, a Fase 0 deverá estar suficientemente completa para que o Master possa autorizar o início da Fase 1 sem depender de escolhas técnicas improvisadas ou de documentação fundamental ainda inexistente.

Isso significa concluir integralmente as três áreas previstas na seção 3 do documento mestre:

- 3.1. Documentação.
- 3.2. Pesquisa de referências.
- 3.3. Planejamento técnico.

O resultado não deve ser apenas um conjunto de relatórios de pesquisa. Precisamos de uma documentação organizada, coerente, rastreável e utilizável durante todo o desenvolvimento do AI MANSION.

Você deverá produzir os documentos necessários, atualizar os documentos existentes quando apropriado, registrar as decisões e recomendações técnicas e apresentar evidências de que os critérios de conclusão foram atendidos.

Não confunda produzir um documento com concluir seu conteúdo. Cada entrega deverá passar por uma revisão de qualidade.

---

# 3. DIVISÃO DO TRABALHO ENTRE OS AGENTES

Primeiro, avalie os agentes disponíveis, suas capacidades, ferramentas, especialidades e limitações.

Depois, crie uma divisão de trabalho adequada.

Você deverá atuar como **coordenadora geral e responsável pela integração das entregas**.

Considere, conforme os agentes disponíveis, as seguintes frentes:

### Frente A — Auditoria e organização documental

Responsabilidades:

- Inventariar a documentação existente.
- Comparar os documentos atuais com a lista de entregáveis da seção 3.1.
- Identificar documentos ausentes, incompletos, redundantes ou inconsistentes.
- Propor e organizar a estrutura documental.
- Criar ou completar os documentos necessários.
- Verificar referências cruzadas e rastreabilidade.
- Garantir que a documentação não contradiga o documento mestre.

### Frente B — Referências visuais e simuladores

Responsabilidades:

- Pesquisar My Virtual Office.
- Pesquisar Tiny Office.
- Pesquisar Roving Office.
- Investigar outros simuladores 2D relevantes.
- Investigar projetos de ambientes virtuais com personagens e agentes.
- Identificar soluções interessantes de movimentação, navegação, interação ambiental, animação e representação de atividades.
- Avaliar licenças e limitações de reutilização.

**Atenção especial ao My Virtual Office:**

`D:\Github\AI MANSION\Referencia\my-virtual-office`

Este projeto é exclusivamente uma referência de estudo.

Não copie, não faça fork funcional, não porte, não adapte diretamente seu código e não utilize seus arquivos como base de implementação do AI MANSION.

Estude conceitos, decisões arquiteturais, funcionalidades, limitações e experiências que possam servir de aprendizado para desenvolvermos uma solução independente.

Não modifique o repositório de referência.

### Frente C — Direção artística e Visual Novel

Responsabilidades:

- Pesquisar frameworks e ferramentas para Visual Novel.
- Pesquisar motores gráficos adequados a jogos e ambientes 2D.
- Avaliar Pixel Art, perspectiva isométrica, animação de sprites, spritesheets, expressões, poses e transições.
- Estudar possibilidades de integrar o mundo 2D com interfaces individuais de Visual Novel.
- Avaliar desempenho, facilidade de desenvolvimento e manutenção.
- Elaborar uma direção artística própria para o AI MANSION.

Não escolha uma ferramenta apenas por popularidade. Avalie se ela atende às duas camadas visuais previstas no projeto.

### Frente D — Integração de agentes e modelos

Responsabilidades:

Pesquisar e validar as possibilidades de integração de:

- Hermes Agent.
- OpenAI Codex.
- Google Antigravity.
- Ollama.
- LM Studio.
- Outros runtimes locais relevantes.

Investigue interfaces oficiais, APIs, SDKs, CLIs, protocolos, comunicação, eventos, sessões, autenticação, limitações, custos e possibilidades de supervisão.

Diferencie claramente:

- Integração oficial e suportada.
- Integração por API ou protocolo documentado.
- Integração por CLI.
- Integração indireta.
- Automação de interface gráfica.
- Engenharia reversa.
- Funcionalidade indisponível ou não suportada.

Não apresente automação de interface como se fosse uma API oficial.

Não prometa capacidades que não tenham sido verificadas.

### Frente E — Arquitetura e planejamento técnico

Responsabilidades:

- Comparar as tecnologias candidatas.
- Avaliar arquiteturas possíveis.
- Investigar comunicação entre processos.
- Investigar armazenamento.
- Investigar sistemas de eventos.
- Investigar arquitetura de plugins e adaptadores.
- Avaliar escalabilidade e manutenção.
- Avaliar compatibilidade com Windows.
- Considerar o hardware de referência do usuário.
- Avaliar custos de execução local e remota.
- Elaborar recomendações arquiteturais fundamentadas.

### Frente F — Segurança e confiabilidade

Responsabilidades:

- Auditar as regras operacionais existentes.
- Avaliar permissões por agente.
- Avaliar execução de comandos.
- Avaliar acesso a arquivos e diretórios.
- Avaliar acesso à internet.
- Avaliar proteção de credenciais.
- Avaliar isolamento e concorrência.
- Avaliar aprovações humanas.
- Investigar mecanismos de proteção disponíveis no Windows.
- Elaborar recomendações práticas para uma arquitetura segura.

A divisão acima é uma orientação. Você poderá adaptar as frentes, combinar responsabilidades ou criar outras conforme os agentes realmente disponíveis.

Não invente agentes ou capacidades. Se não houver agentes suficientes, assuma as atividades restantes e registre essa limitação.

---

# 4. PESQUISA E ANÁLISE TÉCNICA

Utilize pesquisa na web sempre que necessário.

Priorize:

1. Documentação oficial.
2. Repositórios oficiais.
3. Documentação técnica dos desenvolvedores.
4. Issues e discussões relevantes no GitHub.
5. Experiências de desenvolvedores e comunidades técnicas.
6. Comparações e análises independentes.

Verifique se as informações estão atualizadas e se correspondem às versões atuais das ferramentas.

Para cada tecnologia ou integração importante, procure registrar:

- O que é.
- Como funciona.
- Quais interfaces oferece.
- Quais recursos são oficialmente suportados.
- Requisitos de instalação e execução.
- Compatibilidade com Windows.
- Consumo de recursos.
- Custos e limitações.
- Licença.
- Segurança.
- Maturidade.
- Manutenção.
- Vantagens.
- Desvantagens.
- Riscos.
- Alternativas.
- Adequação ao AI MANSION.

Quando houver informações divergentes, investigue e explique a divergência.

Não baseie uma decisão arquitetural importante em um único artigo ou comentário de comunidade.

Inclua links e referências das fontes utilizadas, preferencialmente com data de consulta.

Não utilize APIs pagas desnecessariamente para realizar pesquisas. Priorize fontes públicas e recursos já disponíveis.

---

# 5. CONCLUSÃO DA SEÇÃO 3.1 — DOCUMENTAÇÃO

Verifique todos os entregáveis previstos no documento mestre:

- README.md.
- MASTER-SCOPE.md.
- CHANGELOG.md.
- Documento de arquitetura.
- Documento de direção artística.
- Documento de personagens.
- Documento de integração de agentes.
- Documento de mecânicas.
- Documento de requisitos.
- Roadmap.
- Registro de decisões arquiteturais (ADR).

Não crie documentos redundantes apenas para reproduzir o nome exato da lista.

Se um documento existente já cumprir adequadamente uma função, registre essa correspondência e justifique.

Se um documento precisar ser criado, crie-o.

Se precisar ser atualizado, preserve o histórico e a integridade das informações relevantes.

Mantenha `Phase 01-Planning.md` como documento mestre do escopo e roadmap, sem criar uma segunda fonte de verdade com conteúdo duplicado.

O documento `deep-research-report.md` deve ser tratado como referência histórica de pesquisa, não como uma definição arquitetural definitiva.

A estrutura documental deverá permitir que novos agentes compreendam o projeto sem depender exclusivamente do histórico de conversas.

Os documentos devem ser escritos em português, utilizando Markdown, UTF-8 e uma estrutura consistente.

Utilize diagramas Mermaid quando realmente ajudarem a explicar arquitetura, fluxos ou relações.

---

# 6. CONCLUSÃO DA SEÇÃO 3.2 — PESQUISA DE REFERÊNCIAS

Todos os itens abaixo deverão ser investigados:

- My Virtual Office.
- Tiny Office.
- Roving Office.
- Projetos de simuladores 2D.
- Frameworks de Visual Novel.
- Motores gráficos.
- Integração Hermes.
- Integração Codex.
- Integração Antigravity.
- Runtimes de LLM local.
- Licenças dos projetos de referência.

Não basta listar os projetos.

Para cada referência relevante, explique:

- O que oferece.
- Quais problemas resolve.
- Quais conceitos podem ser aproveitados.
- Quais limitações apresenta.
- Quais aspectos não se adequam ao AI MANSION.
- Quais riscos existem.
- Qual aprendizado podemos aplicar em uma implementação independente.

Para as licenças, registre o tipo, as condições relevantes e os cuidados necessários. Não presuma que um repositório público permite reutilização irrestrita.

---

# 7. CONCLUSÃO DA SEÇÃO 3.3 — PLANEJAMENTO TÉCNICO

A Fase 0 deverá apresentar uma solução arquitetural coerente para os seguintes pontos:

1. Escolha da engine gráfica.
2. Escolha da linguagem principal.
3. Escolha do framework desktop.
4. Definição da arquitetura frontend/backend.
5. Definição do sistema de eventos.
6. Definição do armazenamento.
7. Definição do protocolo de comunicação.
8. Definição da estratégia de plugins.
9. Definição da estratégia de segurança.

Não escolha tecnologias isoladamente. Avalie a compatibilidade entre elas como um conjunto.

Considere, entre outras possibilidades:

- Electron versus Tauri.
- Phaser versus PixiJS e outras engines pertinentes.
- Node.js/TypeScript versus Python ou arquiteturas híbridas.
- IPC versus WebSocket versus HTTP local.
- SQLite versus alternativas adequadas.
- Adaptadores independentes para agentes.
- Execução de processos e supervisão de sessões.
- Segurança de arquivos, comandos, credenciais e rede.

Essas são alternativas para investigação, não escolhas previamente aprovadas.

Para cada decisão, apresente:

- Problema que precisa ser resolvido.
- Alternativas avaliadas.
- Critérios de comparação.
- Evidências encontradas.
- Prós e contras.
- Riscos.
- Custos e limitações.
- Recomendação.
- Justificativa.
- Grau de confiança.
- Pendências que dependem do Master.

Produza ADRs para as decisões arquiteturais importantes, seguindo o modelo documental existente.

**Importante:** diferencie recomendação técnica de decisão aprovada. Não registre uma proposta como decisão definitiva do Master sem autorização explícita.

O objetivo é deixar todas as decisões suficientemente fundamentadas para aprovação, evitando escolhas improvisadas durante a Fase 1.

---

# 8. REGRAS OPERACIONAIS OBRIGATÓRIAS

Siga integralmente `AI-MANSION-AGENT-RULES.md`.

O fluxo normal de trabalho será:

**Ler → Avaliar → Planejar → Fazer → Analisar o resultado → Reportar.**

Para tarefas simples, poderá utilizar:

**Ler → Fazer → Reportar.**

Regras adicionais:

- Os diretórios de trabalho devem ser configuráveis.
- Não presuma que todos os agentes possuem as mesmas permissões.
- Permissão para ler não significa permissão para editar ou excluir.
- Não contorne permissões.
- Não exponha credenciais, tokens ou informações sensíveis nos relatórios.
- Proteja arquivos e diretórios críticos do Windows.
- Não execute alterações perigosas no sistema operacional.
- Não faça modificações destrutivas sem autorização.
- Não instale dependências ou ferramentas desnecessárias.
- Não execute ações que possam comprometer outros projetos do usuário.
- Não modifique o repositório My Virtual Office.
- Mantenha o trabalho documental dentro do projeto AI MANSION.

Se uma atividade exigir uma permissão que não possui, registre o bloqueio e solicite autorização. Nunca tente contornar a restrição.

---

# 9. LIMITES DESTA AUTORIZAÇÃO

Você está autorizado a concluir a Fase 0, incluindo:

- Pesquisa.
- Auditoria.
- Planejamento.
- Análise técnica.
- Organização documental.
- Criação e edição de documentos.
- Produção de diagramas.
- Criação de propostas arquiteturais.
- Registro de ADRs como propostas.
- Verificações técnicas seguras e não destrutivas, quando não exigirem permissões adicionais.

Entretanto, esta autorização **não inclui iniciar a Fase 1 ou desenvolver o software**.

Não faça:

- Implementação do aplicativo.
- Criação de protótipos funcionais.
- Desenvolvimento de interfaces.
- Criação de código-fonte da aplicação.
- Instalação de dependências para iniciar o desenvolvimento.
- Criação de `package.json`, `tsconfig` ou estrutura executável de aplicação.
- Implementação de adaptadores.
- Modificações no My Virtual Office.
- Alterações no sistema operacional.
- Instalações ou configurações que modifiquem o ambiente sem autorização.

Se uma prova de conceito ou teste de integração exigir instalação, alteração de configuração, uso de credenciais ou execução potencialmente invasiva, primeiro apresente o plano e aguarde autorização.

Não confunda planejamento técnico com implementação.

---

# 10. SISTEMA DE QUALIDADE E REPETIÇÃO DO /GOAL

Este objetivo exige auditoria contínua.

Não considere uma tarefa concluída apenas porque um agente informou que terminou.

Para cada entrega:

1. Defina critérios verificáveis antes da execução.
2. Delegue a atividade.
3. Receba o resultado.
4. Verifique os arquivos realmente produzidos.
5. Compare o conteúdo com o objetivo original.
6. Verifique fontes, referências e evidências.
7. Procure contradições e informações desatualizadas.
8. Verifique se o resultado está integrado à documentação.
9. Identifique lacunas.
10. Solicite correções quando necessário.
11. Revise novamente a entrega corrigida.
12. Registre o resultado da avaliação.

Não aceite relatórios superficiais, documentos vazios ou recomendações sem justificativa.

Se uma entrega estiver incompleta, rejeite-a e solicite correção.

Se uma pesquisa estiver desatualizada, refaça-a.

Se dois agentes apresentarem conclusões conflitantes, investigue a divergência e produza uma análise consolidada.

Se um documento estiver tecnicamente correto, mas não estiver alinhado ao planejamento, corrija-o.

Se houver duplicação de informações, proponha uma fonte única e mantenha referências cruzadas.

Se o limite de 20 turnos estiver próximo e ainda houver pendências, priorize as lacunas mais importantes, registre honestamente o que não foi concluído e não declare sucesso indevidamente.

Não desperdice ciclos repetindo tarefas que já foram verificadas e aprovadas. Utilize os resultados válidos como base para as próximas etapas.

---

# 11. CRITÉRIOS FINAIS DE ACEITAÇÃO

A Fase 0 só poderá ser considerada concluída quando todos os critérios abaixo tiverem sido verificados:

**A. Documentação**

- Todos os documentos necessários da seção 3.1 existem ou possuem correspondência documentada com materiais existentes.
- Os documentos estão organizados e possuem referências cruzadas.
- Não existem duplicações desnecessárias de fontes de verdade.
- A documentação de segurança está integrada ao planejamento.
- Os requisitos estão identificados e rastreáveis.
- A direção artística e o sistema de personagens estão documentados.
- As mecânicas e integrações estão documentadas.
- O roadmap está coerente com o documento mestre.
- As propostas arquiteturais estão registradas.

**B. Pesquisa**

- Todos os itens da seção 3.2 foram investigados.
- As referências relevantes possuem análises úteis.
- As integrações possuem avaliações técnicas fundamentadas.
- As licenças foram verificadas.
- As informações importantes possuem fontes rastreáveis.
- Limitações e riscos foram registrados.
- O My Virtual Office foi tratado exclusivamente como referência de estudo.

**C. Planejamento técnico**

- Todos os itens da seção 3.3 possuem análise e recomendação.
- As alternativas foram comparadas.
- A arquitetura recomendada é coerente como um conjunto.
- As estratégias de segurança e permissões estão documentadas.
- As decisões pendentes estão claramente identificadas.
- Os ADRs estão preparados para avaliação do Master.
- Não existem escolhas críticas sendo tratadas como resolvidas sem evidências.

**D. Auditoria final**

- Todos os arquivos foram verificados.
- As entregas dos agentes foram revisadas.
- As pendências estão identificadas.
- Os documentos principais não apresentam contradições importantes.
- O resultado está suficientemente organizado para iniciar a Fase 1 após aprovação.

---

# 12. RELATÓRIO FINAL AO MASTER

Ao concluir, produza um relatório consolidado contendo:

1. Resumo executivo da Fase 0.
2. Agentes que participaram e suas responsabilidades.
3. Atividades executadas.
4. Documentos criados.
5. Documentos modificados.
6. Documentos preservados.
7. Pesquisas realizadas e fontes.
8. Análises técnicas e recomendações.
9. ADRs produzidos.
10. Decisões que precisam da aprovação do Master.
11. Critérios de aceitação verificados.
12. Testes e verificações realizados.
13. Problemas encontrados e como foram resolvidos.
14. Pendências restantes.
15. Riscos conhecidos.
16. Avaliação final de prontidão para a Fase 1.

Apresente uma tabela de rastreabilidade relacionando cada item da seção 3 do documento mestre ao documento que comprova sua conclusão.

Utilize estados claros:

- Concluído e verificado.
- Concluído parcialmente.
- Pendente.
- Bloqueado.
- Aguardando aprovação do Master.

Não marque como concluído algo que dependa de uma decisão ainda não aprovada.

---

# 13. PRIMEIRA AÇÃO

Comece lendo os três documentos obrigatórios e examinando os arquivos já existentes.

Depois:

1. Faça o inventário do estado atual da Fase 0.
2. Identifique o que já está pronto e o que falta.
3. Avalie os agentes disponíveis.
4. Divida as tarefas entre eles.
5. Estabeleça dependências e critérios de aceitação.
6. Inicie a execução coordenada.

Não interrompa o objetivo para solicitar aprovação de cada atividade documental que já está autorizada por este prompt.

Solicite minha intervenção somente quando encontrar uma decisão que realmente dependa do Master, uma permissão não concedida ou uma ação fora dos limites desta autorização.

**RESULTADO ESPERADO: FASE 0 DO AI MANSION INTEGRALMENTE EXECUTADA, DOCUMENTADA, PESQUISADA, AUDITADA E PRONTA PARA APROVAÇÃO DO MASTER.**

Não inicie a Fase 1. Ao concluir a Fase 0, apresente o relatório final e aguarde minha autorização explícita.