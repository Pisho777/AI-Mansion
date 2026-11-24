# Visão Geral

O **AI Mansion** será uma aplicação desktop (Windows) com interface 2D/isométrica pixel art, inspirada em *My Virtual Office*. Teremos uma mansão onde cada “waifu” é uma agente real executando tarefas. Ao clicar nelas, abre-se um modo de conversa estilo *visual novel* (com sprites, expressões e animações), aproveitando frameworks de VN. A arquitetura recomendada é híbrida **front-end** em HTML/JS (por exemplo Electron/Tauri com Phaser ou PixiJS) e **back-end** local em Node.js (ou Python) para orquestração, comunicação e persistência (ex: SQLite). Essa escolha facilita a integração de agentes CLI/servers (Hermes, Codex, Antigravity) e UIs modernas.  

**My Virtual Office (MVO)** é um bom ponto de partida: é um escritório 2D pixel/web self-hosted (licença AGPL-3.0) que centraliza agentes como Hermes e Codex, exibindo o que cada um faz em tempo real. Ele usa Node.js (Docker Compose ou Python sem Docker) e mantém um banco de estados (SQLite) dos agentes. Adaptação: podemos seguir padrão semelhante para nosso “casa”, mas trocando o tema corporativo por um harém anime. 

# My Virtual Office como Referência

- **Funcionalidades chave**: interface 2D (com opção 3D), mapa navegável de escritórios, agentes andam, sentam, dormem etc; ao clicar no PC de um agente abre-se um “skill” com visões da sua área de trabalho (arquivo aberto, etc). Também suporta conversas, aprovação de tarefas, chats entre agentes e *presença/status*.
- **Integrações**: Conecta a ferramentas/”agentes” via APIs ou CLI, por exemplo Hermes, OpenClaw, Codex, Claude Code, Antigravity etc. Cada agente real reporta estado e execução de tarefas ao servidor do escritório. 
- **Infraestrutura**: Cliente Web (React) + servidor Node.js+SQLite. Pode rodar em Docker ou puro Python/Node (requer Node para certas integrações). Usa bibliotecas internas e *websockets* para atualizações em tempo real. 
- **Licença**: AGPL-3.0; repensar uso de código se houver customizações profundas. 
- **Limitações**: é um projeto aberto mas complexo; adaptações visuais e lógicas são necessárias para mudar o tema e comportamento. Além disso, MVO espera usos corporativos e pode ser pesado.  

Podemos tirar vários insights de MVO: arquitetura cliente-servidor, fluxo de comunicação, manipulação de agentes e estado (ex: documento “Agent PC Architecture” mostra uso de SQLite para índices de arquivos dos agentes). Porém, **não vamos apenas copiar**; manteremos um design centrado no harém anime e nas waifus-agentes, com Navegação (fase principal da mansão) e interface de chat personalizada.

# Integração dos Agentes

O sistema deverá unificar as aplicações/agentes externos (Hermes, Codex, Antigravity e outros LLMs locais) num front-end comum. Em vez de chamadas de API Web (que custam), usaremos preferencialmente *runtimes locais* e CLIs oficiais:

- **Hermes Agent**: agente autônomo by Nous Research. Pode rodar em CLI (Rust) ou no modo *API Server* (porta HTTP OpenAI-compatível). Recomendado: usar a interface HTTP por ser bem documentada. Basta executar `hermes gateway` (após `hermes setup`) e conectar o front-end ao `http://localhost:8642/v1`. Hermes fornece eventos SSE de progresso e `hermes.tool.progress` em streaming, permitindo indicar no UI se a agente está “pensando” (quando recebendo tokens) ou “usando ferramenta” (eventos de ferramenta). Também expõe endpoints de sessão e runs, para consultar status de tarefas. Assim, podemos mostrar estados reais: executando, aguardando, cancelado, erro, etc.  
  - **Integração**: usamos o *OpenAI-compatible* HTTP Gateway de Hermes. O front-end (via Node) envia requisições POST `/v1/chat/completions` ou `/v1/runs`, obtém respostas e streams SSE. Configurações exigem habilitar `API_SERVER_ENABLED=true` no Hermes config. Reagimos a eventos para atualizar animações (ex: “pensando” ao receber tokens). Hermes também pode delegar a subagentes (eventos `subagent.start/completed`), que podemos refletir visualmente como “tarefas em progresso no computador”.  
  - **Segurança/Permissões**: Hermes roda localmente como CLI. Nosso app controla o processo e lê os logs/SSE; se clientes terceiros quiserem se conectar, usamos `API_SERVER_KEY` para segurar a API. Cada run/session fica atrelada a um perfil Hermes, isolando dados (nunca há intercâmbio de credenciais entre front-end e Hermes). 

- **OpenAI Codex**: agente de codificação da OpenAI. Possui CLI oficial open-source (Rust) e *Codex App Server* para deep integration. A App Server é um processo de longa duração que expõe uma API JSON-RPC (por padrão via stdio, mas podemos usar WebSocket/STDIO). O próprio CLI usa internamente o App Server.  
  - **Integração**: executamos `codex app-server` (parte do codex CLI); em seguida a aplicação front-end se comunica com ele via JSON-RPC. Podemos usar o próprio CLI embutido: por exemplo, chamar `codex chat` ou fazer uma conexão com websockets (`--listen ws://127.0.0.1:4500` por exemplo). O App Server fornece um protocolo rico: stream de eventos de “turno”, “ferramenta em execução”, “approval needed” etc, permitindo sabermos quando o agente está “respondendo” (pensando) ou parando para pedir aprovação. Podemos até implementar um chat UI customizado lendo o stream JSON do app-server. Alternativa simples: usar `codex --non-interactive` ou `codex chat` via Node `child_process` para trocas síncronas de pergunta-resposta, mas sem controle fino de eventos.  
  - **Sessões e custos**: para usar Codex precisa login ChatGPT (gratuito dentro de planos Plus/Pro/Ent). O App Server lidar com autenticação interna; nosso app só precisa chamar o CLI. Custos de tokens são cobertos pelo plano do usuário (não usamos API paga).  
  - **Limitações**: se o usuário não tiver ChatGPT Plus/Pro, Codex pode ser limitado ou indisponível. Alternativas: o cliente *Codex SDK* (não interativo) pode ser usado para tarefas offline simples. Mas para o MVP assumimos uso do CLI oficial.

- **Google Antigravity**: ferramenta/IDE de agentes da Google (Gemini). Há um **CLI oficial `agy` (Go)** e um SDK Python aberto. Por termos restrição de custos e integração local, usaremos o **CLI (`agy`)** em modo *headless*. De fato, a Google permite executar o binário `agy -p "<prompt>"` em scripts pessoais usando a sessão do usuário.  
  - **Integração**: via `child_process`, nosso app inicia o CLI do Antigravity e alimenta prompts (“tarefas”) para ele. O `agy` se encarrega de autenticar localmente (o usuário fará sign-in interativo pelo menos uma vez). Podemos ler a saída JSON (`--output-format json`) para extrair a resposta do agente ou o status de progresso. Por exemplo, cada *run* do `agy` pode ser uma conversa ou comando e retornará resultado estruturado. Como alternativa, poderíamos usar o **SDK Python** da Antigravity, mas CLI é suficiente e está permitido pelo Terms (desde que não capturemos tokens diretamente). 
  - **Estados**: o `agy` não expõe events em tempo real pela API pública, mas podemos inferir “pensando” enquanto aguardamos output, e “trabalhando” se ele demorar executando ferramentas (ou travar no output). Por exemplo, ao iniciar um processo `agy`, marcamos o agente como ocupado. Quando a resposta chega (final de run), voltamos para idle. Para states visuais adicionais (pesquisando web, etc), precisaríamos parsear respostas ou usar integração de *callback hooks* do SDK, mas como MVP recomendamos manter estados simples (funcionário está no computador “pensando” vs está inativo).  
  - **Custo**: Antigravity usa créditos Google AI. O modo CLI headless consome da cota pessoal do usuário; excesso de uso frequente poderá esgotar limites. Mas como intenção do usuário é “apenas pessoal”, assumimos uso moderado. 

- **Outros agentes/LLMs**: Além dos acima, podemos incluir agentes baseados em **LLMs locais** (como Nemotron ou Llama via Ollama/LMStudio) para as waifus. Por exemplo, usar Ollama (instalar localmente, interface OpenAI-compatível) para servir modelos como o Nemotron ou Mistral. O *Antigravity SDK* cita a capacidade de usar servidores OpenAI-compatíveis (Ollama, LM Studio, vLLM) para agentes locais. Assim, cada “waifu” pode ser uma instância de um modelo local (Rodando e conversando) ou, mais simplesmente, chamamos diretamente esses modelos via API. Isso evita custos de nuvem. Alternativa: usar APIs gratuitas (ex: Hugging Face) mas menos controlado. 

# Arquitetura Funcional Recomendada

1. **Motor Gráfico e Front-end**: Use **Electron (ou Tauri)** como contêiner desktop e **Phaser** (ou **PixiJS**) para renderizar o mundo 2D. Exemplo: Phaser facilita entrada do usuário, escalonamento responsivo e é mais “pronto para jogo” que PixiJS. A casa virtual seria uma cena Phaser com tilesets/pixel art de mansão. Os agentes são sprites animados (idle, andando, dormindo). Sobreporíamos janelas HTML/CSS para chats: ao clicar numa waifu, abrimos um modal (ou troca de cena) estilo visual novel. Ren’Py *não* é recomendável pois é isolado em Python; melhor manter tudo em JS/HTML para flexibilidade. (Godot é capaz, mas integração com Node/CLI de agentes seria mais trabalhosa; Electron/Phaser permite chamar processos diretamente). 

2. **Backend de Orquestração**: Um servidor **local Node.js** (pode ser instanciado dentro do Electron main ou como processo separado) gerencia: 
   - **Comunicação com Agentes**: portas HTTP/CLI dos agentes. Por exemplo, um módulo “HermesClient” faz requisições HTTP para o Hermes Gateway; “CodexClient” faz JSON-RPC ou comandos `codex`; “AntigravityClient” invoca `agy` e lê resposta. 
   - **Estado e Persistência**: banco local (SQLite ou simples JSON) para status e histórico. Armazena o “modelo” de mansão (posições iniciais), perfis de agentes (names, roles, configurações de modelo), contexto de conversa/últimas mensagens, etc. Assim, a UI reflete estados persistentes (quem está off-line/dormindo, quem está ocupado no PC, etc).  
   - **Roteiro de Estados**: lógica para atualizar visuais conforme eventos. Ex.: se nenhum chamado de agente ativo, podemos deixar elas “em idle” caminhando aleatoriamente. Se Hermes ou outro agente tiver uma atividade pendente (detectado por ter uma conversa/run ativa), colocamos a sprite da maid (Hermes) ou da agente correspondente sentada no PC “pensando” (sprite apropriado). Se offline (usuário pode “desligar” um agente), usamos sprite “dormindo na cama”. Podemos basear em tempos de inatividade ou disponibilidade de “gateway” de agente. Tudo isso deve ser baseado em sinais reais: por ex., ao iniciar chat com um agente, imediatamente mudamos o status para ocupado. Ao terminar, definimos de volta a idle ou idle aleatório.  

3. **Centralização das Interfaces**: A aplicação unificada (AI Mansion) será uma tela onde o usuário pode: 
   - Conversar com qualquer agente clicando na correspondente waifu (chat via backend).
   - Iniciar tarefas (ex: pedir para codificar algo no Codex, ou pesquisa no Hermes).
   - Ver tarefas em andamento (como relatórios no HUD ou sobre a mesa do agente). 
   - Acompanhar todos agentes em um painel (“Supervisor” Hermes na central, mas cada waifu independente). 
   - Abrir as interfaces originais dos agentes **se necessário**: por exemplo, o usuário ainda pode querer abrir a aplicação oficial do Hermes ou do Codex. Podemos facilitar “abrir janela” nativa (ex: o Hermes Desktop, ou o Codex App) se instalada. Mas a ideia é centralizar, então o foco é usar nossa interface.  
   O servidor (Node/Electron) fará a ponte: o front-end embutido (Phaser + HTML para chats) chama o backend via eventos ou sockets, que interage com Hermes/Codex/agy. 

4. **Obtenção de Status Real**: É crucial refletir estados verdadeiros dos agentes, não “inventados”. Estratégia: 
   - *Offline:* se o serviço do agente não está rodando (por exemplo, o processo do Hermes ou agy não responde), no jogo mostra “agente dormindo”. Podemos checar periodicamente ping (ex.: verificar se Hermes API responde, ou se o processo de `agy` está rodando). 
   - *Pensando:* quando uma requisição está pendente. Por exemplo, ao enviar pergunta a Hermes/Codex/agy, sinalizamos “pensando” e usamos animação (rosto pensativo, ícone de nuvem ou similares). Hermes e Codex podem streamar tokens – podemos usar início do stream como gatilho. 
   - *Trabalhando (tool):* se o agente executa ferramentas. No caso do Hermes, eventos `tool.start`/`tool.complete` SSE nos dizem quando um comando de terminal ou navegador foi disparado. Podemos mostrar então um ícone de tela “fazendo terminal” ou “buscando na web”. Para antigravity, se parsearmos respostas, talvez identificar palavras-chave (“executando comando X”) e sinalizar similar. 
   - *Idle/Passeando:* agente sem tarefa, podemos fazer sprite andar pelo ambiente ou interagir (jogar cartas, etc). Talvez usar tempo aleatório para percorrer. “Disponível” mostrado com animação leve (sorriso). 
   - *Erros:* se um agente falhar (ex.: tempo esgotado), usamos animação de confusão/triste. Esses estados vêm das respostas de Hermes/Codex (finish_reason “error” ou run.cancelled). 

O ponto chave é usar APENAS sinais reais (status HTTP, SSE, códigos de saída). Não devemos *adivinhar* muito (ex: dizer “pesquisando” se na verdade só está executando um comando genérico). Se não há indicação de ferramenta específica, podemos simplesmente mostrar “ocupado” genérico.

# Tecnologias e Ferramentas

- **Engine 2D/Isométrica**: Recomendamos **Phaser 3** (ou PixiJS). Ambos rodam em HTML5/WebGL. Phaser é “full game engine” e facilita gerenciamento de cena, controle de input, física leve, escalonamento responsivo etc. PixiJS é apenas renderizador; dá mais liberdade, mas exige mais código manual para input e layout. Para iniciantes ou equipes pequenas, Phaser tende a ser mais produtivo. (Exemplo: Phaser trata teclas e redimensionamento nativamente, enquanto Pixi precisaria de código extra.) Ambos podem funcionar dentro de Electron/Tauri. 
- **Linguagem Principal**: **JavaScript/TypeScript** no front-end (Electron) e no backend. Electron permite usar Node.js nativamente para spawn de processos. Alternativa leve: **Tauri** (Rust + webview) se buscas menor footprint, mas implica aprender Rust. Como o usuário já tem VSCode e possivelmente JS, Electron+TS facilita o desenvolvimento iterativo. 
- **Servidor**: Node.js (pode ser o próprio processo principal do Electron ou um processo Node separado). Responsável por orquestrar CLI de agentes e servir endpoints ou WebSocket locais ao front. Usar *sqlite3* ou arquivo JSON para estado. 
- **Comunicação Inter-agentes**: Cada agente roda independentemente. Não precisamos criar um “gateway” próprio (como o OpenClaw) pois não temos agentes customizados. Em vez disso, para cada serviço: Hermes (HTTP), Codex (RPC/CLI), Antigravity (CLI). Poderíamos implementar um módulo adaptador para cada um. 

- **Estrutura de Projeto**: No GitHub, projeto versionado como solicitado. Exemplo de organização:
  ```
  /AI_MANSION
    /src
      /main           # Electron main: spawn agentes, banco, API local
      /renderer       # Phaser/HTML frontend
    /agents
      hermes_config.yaml
      codex_home/
      antigravity_config/
    /assets          # sprites, tilesets, UI images
    /docs            # documentação (este estudo, manual de estilo, etc)
    README.md, package.json, etc.
  ```
  Documentação inline e Markdown para código, setup e arquitetura. 

# Status dos Agentes e Adapters

Devemos listar cada componente externo e como será integrado (matriz de integração):

| Componente      | Modo de Integração       | Suporte *Oficial*     | Nível de Esforço    | Riscos/Notas                                        |
|-----------------|--------------------------|-----------------------|---------------------|-----------------------------------------------------|
| **Hermes Agent**    | API Server (HTTP)        | Oficial (OpenAI-endp.) | Baixo (usar API oficial) | Precisa habilitar API_SERVER em config. Consome modelos externos (OpenRouter, etc). Streaming via SSE fornecem eventos de progresso. |
| **OpenAI Codex**    | CLI App Server (JSON-RPC) | Oficial (CLI/JS client) | Médio (usar CLI binary + JSON-RPC) | Requer login ChatGPT (Plano). Transforma CLI em servidor (spawn). Pode usar `--remote` e WebSocket. Saída JSON inclui diffs e estados. Licença Apache-2.0 (open-source). |
| **Google Antigravity** | CLI Headless (agy)   | Oficial (CLI, SDK) | Baixo-Médio | CLI suporta `--output-format json`. Legalmente permitido para uso pessoal em scripts. Custos usando cota Gemini (Google AI Pro/Ultra). Não open-source; fecha integração com CLI permitido. |
| **Agentes Locais (Waifus)** | LLMs rodando local (Ollama/LMStudio) | Não oficial, mas usa APIs OpenAI-like | Médio | Exemplos: usar servidores locais de modelo (fastGPT, LLaMa) com API REST. Podem ser avatares independentes. Necessária configuração do usuário e recursos de HW. |
| **Electron/Tauri**  | Canvas + DOM             | N/A                   | Fácil            | Para UI (Phaser, ou UI HTML overlay para chats). |
| **UI Visual Novel** | HTML/CSS + sprites      | N/A                   | Médio            | Podem usar biblioteca de UI (ex: mélange Chat UI ou construir modais e boxes de texto sobre Phaser). |
| **Godot**           | (Opcional)               | N/A                   | Alto            | Poderia fazer tudo em Godot, mas Node/Electron facilita integração com CLIs. Godot exige GDscript/C# e bridges.**

- **Ferramentas Necessárias**: Node.js (para Electron/TS, CLI spawns), Yarn/npm, Python se optar usar SDK ou PySide (opcional, mas não necessário), Docker (opcional para desenvolver isoladamente), SQLite ou outro DB leve, Git/GitHub. 
- **Sem APIs Pagas**: O foco é executar localmente. Hermes e Antigravity usam seus próprios endpoints (podem requerer internet via Nous Portal/Google Cloud mas paga via subscrição do usuário). Codex CLI usa ChatGPT login (mesmo recurso de nuvem do usuário). Não chamaremos diretamente APIs OpenAI/Anthropic; aproveitamos as aplicações dos agentes. Para LLMs locais, usar planos de código aberto (nemotron, Mistral) via servidores locais (LM Studio, Ollama etc). 

# Implementação de Conversas Estilo Visual Novel

Ao clicar numa waifu, alternamos para uma interface de chat **fodase** estilo visual novel. Em vez de fazer todo o jogo em canvas, podemos sobrepor um elemento HTML/CSS sobre a tela Phaser. Por exemplo, abrir um `div` full-screen com o sprite da personagem (imagem com diferentes expressões), balões de fala, caixas de texto e botões de resposta. Existem bibliotecas de UI que facilitam (ex: **ChoiceScript** ou frameworks RN, mas podemos construir do zero). Cada balão de diálogo aparece quando recebemos resposta do agente correspondente. Por exemplo, ao enviar mensagem ao Hermes, mostramos “Hermes-maid fala…” à medida que os tokens chegam (ela recita a resposta). Esse diálogo será acionado pelo backend: cada mensagem (tanto do usuário quanto da AI) aparece num elemento de bate-papo.

O *workflow* seria:
1. Usuário abre janela de conversa (por exemplo, modal React) com sprite e cenário.
2. Usuário digita (ou escolhe) uma entrada; app manda para o agente (via Hermes/Codex/Antigravity API).
3. Durante espera, exibimos animação de “pensamento” e depois exibimos texto do agente conforme chega.
4. Resposta final do agente fecha o “turno”. O usuário pode continuar ou fechar a janela.

No fundo, é um chat normal com apenas mais elementos gráficos. Não é preciso um motor VN completo; só combinar HTML/CSS, imagens e lógicas de conversa (podemos até usar alguma mini-biblioteca JS de chat UI).

# Conectando Tudo sem APIs Pagas

A chave é **modularizar** cada integração e ter adaptadores. Por exemplo, ter rotinas em Node como `hermes.sendMessage(session, message)`, `codex.sendMessage(thread, message)`, `antigravity.sendPrompt(command)`. Esses retornam promessas (Promises) que resolvem na resposta do agente. A interface conversacional sempre faz chamadas locais (localhost) ou `child_process`, nunca serviços externos.

**Passagem de Status:** Como saber se agente está offline ou ocupado? Podemos:

- Abrir um **websocket local** no backend para enviar eventos ao front: quando chamamos Hermes/Codex/agy, imediatamente emitimos “usuario está: ocupado”. Depois, quando recebemos resposta (ou erro), emitimos “respondeu” e voltamos “idle”.
- Para Hermes/Codex, usamos SSE ou chamadas para detectar se estão processando (Streaming = ocupado). Para agy, como é sincrono, podemos simular “pensando” entre start/end do processo.
- Mantemos no estado global algo como `{hermesStatus: “idle”|“busy”|“error”|…}`, atualizado dinamicamente. A UI usa isso para trocar sprites/ícones. 
- Se algum agente falhar (ex.: Cristal falha ao executar Git), reportamos erro e possivelmente alteramos o estado visual (medo, etc) e limpamos a fila de tarefas. 

**Unificação de Front-ends Originais:** Opcionalmente, podemos permitir abrir as interfaces originais: por ex., um menu “Abrir Hermes UI” ou “Abrir Codex App”. No nível de backend, seria apenas um `shell.openExternal` ou spawn do binário aplicativo. Mas não é obrigatório, contanto que centralizemos a maior parte no nosso app.

**Agentes vs Modelos vs IDE vs Runtimes:** É importante diferenciar:
- *Agente* (Hermes, Codex, Antigravity) – é a lógica “autônoma” (loop, memória, ferramentas). 
- *Modelo* – o LLM subjacente (Gemini, Claude, GPT-4o, Mistral, Nemotron, etc). Muitas vezes trocado/configurado dentro do agente.
- *IDE* – interface de desenvolvimento (Hermes é CLI/desktop, Codex tem IDEs, Antigravity tem o Antigravity IDE). Nós usamos só o agente, não o IDE.
- *Runtime* – os servidores ou ambientes que executam os modelos (ex: OpenAI’s, Google’s, ou execução local no GPU/CPU).
Nos interessam primeiro dois. Runtimes locais (Ollama, LM Studio) entram para rodar modelos sem nuvem.

# Estratégia Econômica

Para economizar custos (evitar APIs pagas contínuas):
- Rodar agentes localmente (CLI e SDK oficiais). O único custo será computacional do próprio PC e licenças do usuário (ex: assinatura OpenAI/Google).
- Aproveitar planos gratuitos ou subscrições já existentes do usuário (ChatGPT/Google AI).
- Usar **modelos livres locais** para conversas (ex: Nemotron, Mistral 7B, Qwen-7B) que podem rodar em CPU ou GPU do próprio PC via Ollama/LM Studio. Dessa forma, as waifus podem conversar sem conexão.
- Evitar chamadas diretas à OpenAI/Anthropic API (essas custam tokens). No caso de Codex e Antigravity, essas são encapsuladas nos CLIs oficiais, mas elas descontam da quota do usuário. Considere que o volume de uso (número de tokens por mês) não seja alto para evitar surpresas no fim do ciclo. 
- Atenção: alguns agentes (Hermes com OpenRouter, Antigravity com Gemini Pro/Ultra) podem requerer pagamento/cloud. O projeto assume que o usuário já tem ou é usuário pagante (já ganhou licenças). Em MVP, podemos iniciar com modelos básicos (ex: OpenRouter free, Gemini Flash gratuito) até evoluir. 

# Segurança e Permissões

- **Execução de código**: Os agentes (Hermes/Codex/Antigravity) podem executar comandos no sistema. Deve-se isolar isso: executar cada ferramenta em diretório controlado (preferencialmente sandbox, como o Bubblewrap que Codex CLI recomenda). O front-end não deve dar permissões além do necessário. Poderíamos criar um usuário ou pasta restrita para “máquina de agente”.
- **Conteúdo sensível**: Como estamos falando de agentes, cuidado com dados privados. Tudo é local, mas o usuário deve saber que conversas podem ser registradas (no banco local). Deixar claro em privacidade de dados.
- **Bots e terceiros**: Não há outros usuários além do próprio. Se houvesse redes (Telegram, Discord), Hermes suporta, mas fora do escopo aqui – nossa interface é isolada.
- **Integridade**: As CLIs oficiais (Codex, agy) devem ser instaladas pelo usuário. Nosso aplicativo irá apenas invocá-las. Não devemos tentar reimplementar nada deles, somente interagir pelos meios oficiais (CLI, JSON-RPC), para manter compatibilidade e respeitar licenças.

# MVP em Fases

1. **Protótipo da Mansão 2D**: Criar mapa estático da mansão com Phaser. Colocar sprites estáticos para as waifus em posições definidas. Implementar clique nas sprites que abre uma janela de chat (pode ser stub, mostrando apenas UI e log local de mensagem). Não conectar agentes reais ainda. Fazer o jogador andar (se aplicável) ou clicar pra interagir.
2. **Integração Hermes Básica**: Instalar Hermes e configurar API local. Adaptar backend para “talk to Hermes”: ao digitar no chat, enviar para Hermes Gateway, exibir resposta. Refletir status “pensando” (ex: mudar sprite da Hermes-maid com ícone).  
3. **Integração Codex**: Instalar Codex CLI. Conectar via `codex app-server` ou comandos diretos. Permitir conversar com Codex (por exemplo, clicar em Codex-waifu “Editor” e pedir para codificar algo simples). Exibir resultado de volta no chat. Marcar status ocupado corretamente.  
4. **Integração Antigravity (Opcional)**: Se houver interesse, configurar CLI `agy`, adicionar um painel para Antigravity-waifu (poderia ser um “engenheiro” do harém). Fazer ela responder a prompts de codificação ou geração. Marcar estados de ocupado.  
5. **Agentes Locais / Waifus Extras**: Adicionar modelos locais (Nemotron via Ollama) como agentes secundários (podem ser “waifu de pesquisa” ou “amigões”). Falar com elas via back-end Chamando API local do Ollama. Isso cobre casos onde não se quer usar API externa.  
6. **Comportamento de Idle/Status**: Programar lógicas simples: agentes andam, conversam entre si (pode ser frases pré-definidas no tavern, por exemplo), vão tomar café (soma de animações que não requer backend). Dormir se inativo muito tempo. Mostrar “offline” dormindo se processo parado manualmente.  
7. **Matriz e Documentação**: Conforme for avançando, documentar cada integração, dependências (Node, CLI dos agentes, ferramentas), explicar como subir localmente (sem confidencialidade). Incluir guia de arquitetura no repositório (README, docs/).  

# Conclusões

É viável hoje criar um **AI Mansion** unificando Hermes, Codex e até Antigravity localmente. Ferramentas oficiais (Hermes API, Codex App Server e CLI, Antigravity CLI) permitem orquestrar agentes sem reinventar o motor de cada um. O front-end pode ser implementado em HTML5 (Electron+Phaser) para o mundo 2D e janelas de chat. Não há necessidade obrigatória de Godot ou engines pesadas: Phaser/Electron é popular e de fácil integração com Node/CLI.  

**Possíveis riscos**: muito trabalho de engenharia para polir cada integração; a consistência de “estados” depende da qualidade dos eventos fornecidos (ex: Antigravity não tem SSE, então “pensando” é apenas durante espera). Uso intensivo de Codex/Antigravity esgota créditos do usuário. Quanto a licenças, usamos softwares livres ou CLIs oficiais, então tudo está dentro das políticas (Hermes e Codex são open source; Antigravity permite CLI headless). 

**Repositório/Documentação**: Estruturar em fases (protótipo, integração, polimento). Incluir “guia de integração” com cada produto (por exemplo, seção no README sobre **Como conectar o Hermes** apontando para docs oficiais) e uma matriz (como acima). Incluir *CHANGELOG* ou notas das versões. Validar localmente cada agente antes de adicionar novos. 

Em resumo, o projeto se baseia em tecnologias consolidadas: usaremos **Electron/Tauri + Phaser** para o visual e **Node+CLI** para inteligência. Integraremos agentes reais (não simulados) conectando suas interfaces locais, e entregaremos uma experiência de um “mundo de anime” funcional em etapas (MVP) conforme descrito. 

**Fontes:** Documentação oficial e repositórios dos agentes e do My Virtual Office. Cada fonte foi consultada (datas de 2026) para assegurar abordagem atualizada e prática.