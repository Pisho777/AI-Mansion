---
title: 'Codex Integration: Transport (stdio vs WebSocket vs Unix Socket)'
adr-number: 006
status: approved
date: 2026-11-24
decided-date: 2026-11-27
authors: ['Coordenadora Fase 0']
tags: ['arquitetura', 'integracao', 'codex', 'json-rpc', 'transport']
related-adrs: ['001', '005', '009']
approval:
  master: 'Pisho'
  date: '2026-11-27'
  conditions:
    'Aprovado pelo Master. Utilizar stdio JSONL via child_process para comunicação com Codex App
    Server. Incorporar todos os refinamentos de protocolo JSON-RPC bidirecional, gerenciamento de
    processos, threads, turns, concorrência, recuperação, segurança, versionamento de schemas e
    testes antes da implementação.'
---

# ADR-006 — Codex Integration: Transport

## 1. Contexto e Problema

O Codex App Server disponibiliza diferentes mecanismos de transporte para comunicação com clientes
externos.

O AI MANSION precisa escolher um transporte que permita:

- Comunicação bidirecional entre o AI MANSION e o Codex.
- Recebimento de notificações e eventos operacionais.
- Envio de requisições JSON-RPC.
- Recebimento e tratamento de solicitações iniciadas pelo próprio servidor.
- Gerenciamento de threads e turns.
- Integração com Electron, Node.js e TypeScript.
- Execução prioritária no Windows.
- Comunicação local segura, sem exposição desnecessária de portas de rede.
- Gerenciamento de processos e recuperação após falhas.

O transporte precisa ser compatível com a arquitetura universal de adaptadores definida pela
ADR-009.

## 2. Critérios de Decisão

| Critério                            | Peso | Descrição                                            |
| ----------------------------------- | ---: | ---------------------------------------------------- |
| Confiabilidade e estabilidade       |    5 | Adequação para uso contínuo e produção               |
| Facilidade de implementação Node/TS |    5 | Integração com child_process e streams               |
| Cross-platform                      |    4 | Compatibilidade Windows, Linux e macOS               |
| JSON-RPC bidirecional               |    5 | Requests, responses, notifications e server requests |
| Health checks e monitoramento       |    3 | Capacidade de acompanhar o processo                  |
| Autenticação e segurança            |    4 | Proteção do ambiente e das credenciais               |
| Debugging e inspeção                |    3 | Logs, tracing e diagnóstico                          |

## 3. Alternativas Consideradas

### Alternativa A — stdio (JSONL)

**Comando:**

`codex app-server --listen stdio://`

**Funcionamento:**

- O AI MANSION inicia o Codex App Server como processo filho.
- `stdin` transmite requisições JSON-RPC em formato JSONL.
- `stdout` recebe respostas, notificações e requisições iniciadas pelo servidor.
- `stderr` recebe logs e mensagens de diagnóstico.
- A comunicação ocorre por streams locais do processo, sem necessidade de abrir uma porta de rede.

**Implementação conceitual:**

```typescript
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const codex = spawn('codex', ['app-server', '--listen', 'stdio://'], {
  stdio: ['pipe', 'pipe', 'pipe'],
  shell: false,
  env: sanitizedEnvironment,
});

const reader = createInterface({
  input: codex.stdout,
  crlfDelay: Infinity,
});

// O leitor deve operar independentemente do envio de requisições.
reader.on('line', line => {
  rpcClient.handleLine(line);
});

// O cliente inicia o handshake depois de preparar
// o tratamento de respostas e mensagens recebidas.
await rpcClient.initialize({
  clientInfo: {
    name: 'ai-mansion',
    version: '0.1.0',
  },
});

rpcClient.sendNotification('initialized', {});
```

O exemplo é conceitual. O cliente JSON-RPC real deverá implementar o gerenciamento de requisições,
respostas, notificações e solicitações iniciadas pelo servidor.

**Vantagens:**

- Transporte local por streams do processo.
- Integração nativa com Node.js.
- Comunicação bidirecional.
- Ausência de necessidade de abrir uma porta de rede.
- Ausência de configuração adicional de portas e firewall.
- Compatibilidade com a arquitetura de processos do Electron.
- Separação entre protocolo (`stdout`) e diagnóstico (`stderr`).
- Adequação ao Windows como plataforma primária.

**Desvantagens:**

- Gerenciamento explícito do ciclo de vida do processo.
- Necessidade de implementar parser e cliente JSON-RPC.
- Recuperação e rehandshake após encerramento inesperado.
- Controle de concorrência e requisições pendentes.
- Gerenciamento de backpressure.

### Alternativa B — WebSocket

**Comando conceitual:**

`codex app-server --listen ws://127.0.0.1:4500`

A documentação consultada na elaboração original da ADR descrevia o transporte WebSocket como
experimental e não recomendado para workloads de produção.

Também foram identificadas considerações relacionadas a:

- Autenticação.
- Validação de Origin.
- Segurança de listeners não restritos a loopback.
- Portas e firewall.
- Health checks específicos.

**Decisão:** não utilizar como transporte principal do AI MANSION.

Poderá ser reconsiderado futuramente caso o Codex ofereça suporte estável e exista uma necessidade
arquitetural concreta.

### Alternativa C — Unix Socket

Transporte baseado em WebSocket sobre Unix Socket.

A proposta original considerava incompatibilidade com o Windows. Essa justificativa não deve ser
tratada como uma limitação universal sem validação da versão instalada.

A escolha de stdio não depende de afirmar que Unix Socket seja impossível no Windows.

**Decisão:** não utilizar como transporte principal.

### Alternativa D — Off + Sidecar

Execução sem listener e comunicação indireta por arquivos ou banco de dados.

**Decisão:** descartada por acrescentar complexidade sem benefício suficiente para o projeto.

## 4. Decisão

<approved>Alternativa escolhida: stdio (JSONL via child_process).</approved>

O AI MANSION utilizará o Codex App Server como processo filho, com comunicação bidirecional por
`stdin` e `stdout`.

O `stderr` será reservado para diagnóstico e observabilidade.

**Justificativas:**

1. Integração direta com Node.js e Electron.
2. Comunicação local sem necessidade de abrir portas.
3. Protocolo bidirecional compatível com o modelo JSON-RPC.
4. Adequação ao Windows.
5. Separação clara entre comunicação e logs.
6. Gerenciamento explícito do processo.
7. Integração com AdapterHost e AdapterRegistry.
8. Possibilidade de manter múltiplas threads em um processo, conforme os limites e o comportamento
   da versão instalada.

A escolha do transporte está aprovada. Os detalhes do protocolo e do gerenciamento de processos
devem seguir os requisitos desta ADR.

## 5. Protocolo JSON-RPC

### 5.1. Formato de comunicação

A comunicação utiliza JSONL: cada mensagem JSON é transmitida em uma linha, terminada por newline.

O cliente deve interpretar corretamente os três tipos de mensagem.

| Tipo           | Característica                    | Tratamento                               |
| -------------- | --------------------------------- | ---------------------------------------- |
| Response       | Possui `id` e não possui `method` | Resolver requisição pendente             |
| Notification   | Possui `method` e não possui `id` | Processar evento recebido                |
| Server Request | Possui `method` e `id`            | Executar handler e responder ao servidor |

Não basta distinguir mensagens apenas pela presença de `id`.

O Codex pode solicitar ações ao cliente. Essas solicitações precisam receber uma resposta JSON-RPC
apropriada.

O formato efetivo transmitido deve respeitar o protocolo da versão instalada, inclusive as
particularidades do App Server em relação ao envelope JSON-RPC.

### 5.2. Handshake

A inicialização deverá respeitar a sequência:

1. Preparar o leitor de stdout.
2. Preparar o gerenciamento de respostas pendentes.
3. Iniciar o processo Codex.
4. Enviar `initialize`.
5. Aguardar e validar a resposta.
6. Enviar a notificação `initialized`.
7. Considerar o Adapter disponível após a inicialização bem-sucedida.

O envio de `initialize` não pode depender do encerramento do loop de leitura do stdout.

O leitor deve operar continuamente enquanto o processo estiver ativo.

### 5.3. Requests e responses

O cliente deverá implementar:

- Identificadores únicos para requisições.
- Mapeamento entre IDs e Promises pendentes.
- Timeout por requisição.
- Tratamento de respostas com erro.
- Validação de respostas malformadas.
- Rejeição de requisições pendentes após falha do processo.
- Proteção contra reutilização indevida de identificadores.

### 5.4. Notifications

Notificações são mensagens sem `id`, iniciadas pelo servidor.

Elas podem representar:

- Início e atualização de turnos.
- Início e conclusão de itens.
- Atualizações de mensagens.
- Eventos de ferramentas.
- Progresso de execução.
- Alterações de estado de threads.
- Eventos de encerramento.

O Adapter deverá correlacionar notificações com os identificadores correspondentes e convertê-las
para o contrato universal `TypedAgentEvent`.

### 5.5. Server Requests

Solicitações iniciadas pelo Codex são mensagens com `method` e `id`.

O Adapter deverá possuir um mecanismo de handlers para processá-las.

Exemplos incluem solicitações de autorização relacionadas a comandos e alterações de arquivos.

A política de resposta deverá:

- Validar o método recebido.
- Validar os parâmetros.
- Identificar thread e turn associados.
- Consultar o mecanismo de aprovação do AI MANSION quando necessário.
- Responder utilizando o identificador original da requisição.
- Aplicar a decisão autorizada pelo Master.
- Tratar cancelamentos e solicitações desconhecidas conforme o protocolo.

Não presumir que todas as solicitações iniciadas pelo servidor sejam notificações.

## 6. Modelo de Sessões, Threads, Turns e Items

O Adapter deverá preservar a distinção entre os conceitos do Codex.

| Conceito | Significado                                                        |
| -------- | ------------------------------------------------------------------ |
| Session  | Contexto de sessão utilizado pelo App Server, conforme o protocolo |
| Thread   | Conversa persistente                                               |
| Turn     | Execução de uma solicitação dentro de uma thread                   |
| Item     | Unidade de atividade dentro de um turno                            |

O identificador visual da sessão do personagem no AI MANSION não deve ser confundido automaticamente
com `threadId` ou `sessionId` do Codex.

### 6.1. Threads

O Adapter deverá:

- Criar threads quando necessário.
- Manter o mapeamento entre sessão visual e thread.
- Recuperar threads existentes quando suportado.
- Utilizar `thread/resume` quando aplicável.
- Tratar threads encerradas ou indisponíveis.
- Preservar os identificadores retornados pelo App Server.

Quando o resultado de `thread/start` fornecer `sessionId`, o Adapter deverá armazenar esse valor
separadamente do identificador da thread.

Não presumir que `sessionId` seja sempre igual a `threadId`.

### 6.2. Turns

Cada mensagem enviada deverá iniciar um turno conforme o protocolo da versão instalada.

O Adapter deverá:

- Registrar o `turnId`.
- Correlacionar notificações com a thread e o turno corretos.
- Detectar conclusão, falha e interrupção.
- Impedir que eventos de um turno sejam associados a outro.
- Preservar resultados parciais quando fornecidos pelo servidor.

### 6.3. Input

O formato de `input` deverá respeitar o schema real do App Server.

Quando o protocolo exigir uma lista de itens, o Adapter deverá transmitir a estrutura
correspondente, por exemplo:

```typescript
const input = [
  {
    type: 'text',
    text: 'Summarize this repository.',
  },
];
```

O exemplo é ilustrativo. A implementação deve utilizar os tipos gerados para a versão instalada.

## 7. Gerenciamento de Concorrência

O Adapter deverá suportar múltiplas threads e turnos conforme as capacidades do Codex App Server.

Cada turno deverá manter um contexto independente contendo, conforme aplicável:

- `threadId`;
- `turnId`;
- `sessionId`;
- estado do turno;
- itens associados;
- requisições pendentes;
- aprovações pendentes;
- timestamps;
- informações de cancelamento.

O processo Codex poderá atender mais de uma thread, caso o protocolo e a versão instalada suportem
esse comportamento.

A política de concorrência deverá ser documentada e testada.

Não assumir que cada conversa precisa de um processo independente.

O gerenciamento de instâncias pertence à integração entre AdapterRegistry e AdapterHost.

## 8. Aprovações e Interação Humana

O Codex pode iniciar solicitações que exigem decisão do usuário.

O AI MANSION deverá integrar essas solicitações ao mecanismo central de aprovações.

Requisitos:

- Identificar a solicitação original.
- Associar a solicitação à thread e ao turno corretos.
- Apresentar contexto suficiente ao Master.
- Não aprovar automaticamente operações desconhecidas.
- Não converter aprovação pontual em permissão permanente.
- Responder dentro do protocolo esperado.
- Tratar cancelamentos e respostas inválidas.

As decisões concretas devem respeitar o mecanismo de permissões e aprovações definido na arquitetura
de segurança.

A política de aprovação do Codex não substitui o SecurityManager do AI MANSION.

## 9. Ciclo de Vida do Processo

### 9.1. Inicialização

O Adapter deverá:

1. Validar a configuração.
2. Resolver o executável Codex configurado.
3. Preparar o ambiente controlado.
4. Iniciar o processo com `shell: false`.
5. Preparar os streams.
6. Iniciar o parser JSONL.
7. Executar o handshake.
8. Validar as capacidades e a versão disponíveis.
9. Informar disponibilidade ao AdapterRegistry.

### 9.2. Monitoramento

O processo deverá ser monitorado por eventos como:

- `spawn`;
- `error`;
- `exit`;
- encerramento dos streams;
- falha de comunicação;
- timeout de handshake.

Os logs do processo deverão ser capturados por stderr.

Não misturar mensagens de diagnóstico com stdout, pois stdout é o canal exclusivo do protocolo.

### 9.3. Encerramento

O encerramento deverá:

- Interromper novas requisições.
- Tratar turnos ativos conforme a política definida.
- Encerrar o processo de forma controlada.
- Aguardar o encerramento dentro de um timeout.
- Aplicar encerramento forçado apenas quando necessário.
- Liberar listeners, streams e recursos.
- Rejeitar requisições pendentes.
- Evitar processos órfãos.

### 9.4. Recuperação

Quando o processo encerrar inesperadamente:

- Marcar o Adapter como indisponível.
- Rejeitar ou encerrar requisições pendentes.
- Registrar a falha.
- Aplicar política de reinicialização controlada.
- Executar novo handshake.
- Recuperar threads quando suportado.
- Reconciliar o estado dos turnos interrompidos.

Não presumir que um turno interrompido será retomado automaticamente.

O comportamento deve ser validado na versão instalada.

## 10. Backpressure e Controle de Requisições

O Adapter deverá implementar controle de fluxo.

Requisitos:

- Monitorar capacidade de escrita nos streams.
- Respeitar backpressure de stdin.
- Controlar volume de requisições simultâneas.
- Implementar limites de filas.
- Aplicar timeouts.
- Tratar erros de capacidade ou sobrecarga.
- Evitar crescimento ilimitado de memória.

A ocorrência de códigos específicos, como `-32001`, e a estratégia de retry devem ser confirmadas na
documentação e na versão instalada.

Não repetir automaticamente operações que possam produzir efeitos duplicados.

Quando retry for necessário, avaliar a idempotência da operação.

## 11. Segurança

### 11.1. Processo e ambiente

O processo deverá ser iniciado com:

- Executável validado.
- Argumentos controlados.
- `shell: false`.
- Diretórios de trabalho permitidos.
- Variáveis de ambiente explicitamente selecionadas.

Evitar herdar indiscriminadamente todas as variáveis do processo principal.

Preservar somente as variáveis necessárias ao funcionamento e à autenticação do Codex.

### 11.2. Credenciais

As credenciais devem permanecer protegidas.

- Não transmitir credenciais ao Renderer.
- Não armazenar tokens em texto puro.
- Não registrar tokens ou informações sensíveis.
- Utilizar os mecanismos de proteção de segredos definidos pelo AI MANSION.
- Respeitar o fluxo de autenticação oficial do Codex.

Não inventar mecanismos de autenticação adicionais quando o App Server não os exigir.

### 11.3. Comunicação e IPC

A comunicação entre Adapter, AdapterHost e Main Process deverá respeitar os contratos e permissões
definidos pela arquitetura.

Eventos e parâmetros recebidos devem ser validados antes de serem encaminhados ao Renderer.

O UtilityProcess não deve ser considerado, isoladamente, um sandbox suficiente.

### 11.4. Segurança operacional

O Codex poderá solicitar operações que tenham efeitos reais no ambiente.

A interface visual não representa uma autorização de execução.

Toda operação deve respeitar as permissões técnicas e as decisões explícitas de aprovação do AI
MANSION.

## 12. Geração e Versionamento de Schemas

O Codex App Server oferece geração de schemas TypeScript e JSON Schema por meio do comando:

```bash
codex app-server generate-ts --out ./schemas
```

O procedimento deverá ser integrado ao processo de atualização do Adapter.

Requisitos:

- Gerar schemas utilizando o executável Codex efetivamente configurado.
- Registrar a versão do Codex utilizada.
- Versionar os schemas correspondentes.
- Validar compatibilidade durante atualizações.
- Executar testes de contrato.
- Não atualizar silenciosamente os tipos em decorrência de uma atualização externa.
- Registrar alterações incompatíveis.

Os tipos compartilhados do AI MANSION não devem depender diretamente de tipos internos do Codex.

O Adapter deverá realizar a conversão entre os tipos específicos do protocolo e o contrato
universal.

## 13. Observabilidade

O Adapter deverá produzir logs estruturados para:

- Inicialização do processo.
- Versão identificada.
- Handshake.
- Criação e recuperação de threads.
- Início e conclusão de turns.
- Recebimento de notificações.
- Solicitações de aprovação.
- Falhas de protocolo.
- Encerramento e reinicialização.

Os logs deverão incluir informações de correlação, como identificadores de sessão, thread e turn,
quando apropriado.

Não registrar credenciais, tokens ou conteúdo sensível.

O stderr poderá ser utilizado como fonte de diagnóstico, mas deve passar pelo tratamento de logs do
AI MANSION.

## 14. Especificação do CodexAdapter

O CodexAdapter implementará o contrato universal `AgentAdapter`.

Responsabilidades:

- Gerenciar processo Codex.
- Gerenciar cliente JSON-RPC.
- Implementar handshake.
- Gerenciar threads.
- Gerenciar turns.
- Processar notificações.
- Responder a server requests.
- Correlacionar eventos.
- Converter eventos para `TypedAgentEvent`.
- Integrar aprovações.
- Tratar falhas e recuperação.
- Expor capacidades verificadas do Codex.

### 14.1. Componentes internos recomendados

| Componente           | Responsabilidade                    |
| -------------------- | ----------------------------------- |
| CodexProcessManager  | Spawn, monitoramento e encerramento |
| JsonRpcClient        | Requests, responses e notifications |
| ServerRequestHandler | Solicitações iniciadas pelo Codex   |
| CodexSessionManager  | Mapeamento de sessões e threads     |
| CodexTurnManager     | Gerenciamento dos turns             |
| CodexEventMapper     | Conversão para TypedAgentEvent      |
| CodexSchemaValidator | Validação das mensagens             |
| CodexDiagnostics     | Logs e diagnóstico                  |

Esses componentes representam uma separação lógica de responsabilidades. Não obrigam a criação de um
arquivo separado para cada componente.

### 14.2. Fluxo conceitual

```typescript
class CodexAdapter implements AgentAdapter {
  async initialize(config: AdapterConfig): Promise<void> {
    // 1. Validar configuração.
    // 2. Iniciar processo.
    // 3. Preparar leitura JSONL.
    // 4. Preparar handlers.
    // 5. Executar handshake.
    // 6. Validar capacidades.
  }

  async sendMessage(sessionId: string, message: string): Promise<AsyncIterable<TypedAgentEvent>> {
    // 1. Resolver ou criar thread.
    // 2. Criar contexto do turno.
    // 3. Enviar turn/start.
    // 4. Correlacionar notificações.
    // 5. Emitir eventos universais.
  }

  async stopTurn(turnId: string): Promise<void> {
    // Encaminhar cancelamento conforme o protocolo.
  }

  async dispose(): Promise<void> {
    // Encerramento seguro e liberação de recursos.
  }
}
```

O exemplo é conceitual e deverá ser adaptado ao contrato real de `AgentAdapter` já aprovado.

## 15. Testes e Validação

A implementação deverá contemplar testes automatizados utilizando mocks e processos controlados.

| Teste                | Objetivo                                    |
| -------------------- | ------------------------------------------- |
| Spawn                | Inicializar processo Codex                  |
| Handshake            | Validar initialize/initialized              |
| JSONL parsing        | Interpretar mensagens fragmentadas          |
| Response             | Resolver requisições pendentes              |
| Notification         | Processar eventos do servidor               |
| Server Request       | Responder solicitações iniciadas pelo Codex |
| Thread creation      | Criar thread                                |
| Thread resume        | Recuperar thread                            |
| Turn start           | Iniciar turno                               |
| Turn correlation     | Associar eventos ao turno correto           |
| Concurrency          | Operar múltiplas threads e turns            |
| Approval             | Processar solicitações de aprovação         |
| Backpressure         | Controlar volume de comunicação             |
| Timeout              | Tratar requisições sem resposta             |
| Process crash        | Detectar encerramento inesperado            |
| Restart              | Reinicializar e executar handshake          |
| Cleanup              | Evitar processos órfãos                     |
| Security             | Validar ambiente e proteção de credenciais  |
| Schema compatibility | Validar versão dos schemas                  |

Os relatórios deverão distinguir:

- Planejado.
- Implementado.
- Executado.
- Aprovado.
- Não validado.

Um teste unitário bem-sucedido não comprova, isoladamente, compatibilidade com o Codex real.

## 16. Consequências

### Positivas

- Integração nativa com Node.js.
- Transporte local sem listener de rede.
- Comunicação bidirecional.
- Suporte a threads e turns.
- Integração com aprovações.
- Separação entre protocolo e diagnóstico.
- Compatibilidade com a arquitetura de adaptadores.
- Controle explícito do ciclo de vida do processo.

### Negativas e trade-offs

- Gerenciamento de processo adicional.
- Implementação de cliente JSON-RPC.
- Necessidade de controlar concorrência.
- Recuperação após falhas.
- Versionamento dos schemas.
- Dependência da compatibilidade do App Server instalado.

### Riscos residuais

| Risco                              | Mitigação                                        |
| ---------------------------------- | ------------------------------------------------ |
| Encerramento inesperado            | Monitoramento e reinicialização controlada       |
| Handshake incompleto               | Timeout e validação                              |
| Respostas sem correlação           | Identificadores únicos e request manager         |
| Server requests ignoradas          | Handler dedicado                                 |
| Eventos associados ao turno errado | Contextos independentes                          |
| Backpressure                       | Filas limitadas e controle de escrita            |
| Incompatibilidade de schemas       | Versionamento e testes de contrato               |
| Processos órfãos                   | Encerramento controlado                          |
| Credenciais expostas               | Ambiente controlado e proteção de segredos       |
| Operações não autorizadas          | Integração com SecurityManager e ApprovalManager |

## 17. Referências

- Codex App Server Documentation: https://learn.chatgpt.com/docs/app-server
- Codex App Server README:
  https://github.com/openai/codex/blob/27c05a52/codex-rs/app-server/README.md
- Codex App Server Protocol:
  https://github.com/openai/codex/blob/27c05a52/codex-rs/app-server/README.md#protocol
- OpenAI — Unlocking the Codex Harness: https://openai.com/index/unlocking-the-codex-harness/

A documentação e os schemas devem ser reavaliados contra a versão efetivamente instalada no ambiente
de desenvolvimento antes da implementação.

## 18. Aprovação

| Papel  | Nome  | Data       | Decisão         |
| ------ | ----- | ---------- | --------------- |
| Master | Pisho | 2026-11-27 | ✅ **Aprovada** |

**Registro formal da decisão:**

- **Transporte aprovado:** stdio JSONL.
- **Mecanismo de execução:** `child_process` com streams.
- **Protocolo:** comunicação JSON-RPC bidirecional.
- **Escopo:** CodexAdapter integrado à arquitetura universal de adaptadores.
- **Condições:** incorporar os requisitos de gerenciamento de processo, server requests, threads,
  turns, concorrência, recuperação, segurança, versionamento de schemas e testes.
- **Limite:** a aprovação da ADR não significa que o CodexAdapter já esteja implementado ou
  validado.

A decisão arquitetural está aprovada pelo Master. A implementação deverá respeitar os contratos
compartilhados, a arquitetura de segurança e os gates da Fase 1 do AI MANSION.
