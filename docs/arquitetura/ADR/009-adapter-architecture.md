---
title: 'Arquitetura de Adapters: Interface Comum e Descoberta'
adr-number: 009
status: accepted
date: 2026-11-24
decided-date: 2026-11-27
authors: ['Coordenadora Fase 0']
tags: ['arquitetura', 'adapters', 'plugin-architecture', 'typescript', 'seguranca']
related-adrs: ['001', '005', '006', '007', '008']
approval:
  master: 'Pisho'
  date: '2026-11-27'
  conditions:
    'Aprovado pelo Master em 27/11/2026. Interface TypeScript AgentAdapter com discriminated unions
    para eventos. UtilityProcess (Electron) para isolamento de processos per-adapter (não sandbox
    por si só). Discovery dinâmico via import.meta.glob para adaptadores internos; mecanismo
    separado para plugins externos. Capabilities reformuladas (sem reasoning como acesso garantido).
    IPC fortalecido com validação de mensagens, schemas explícitos e correlação. Separação entre
    sessão, execução e turno. Configurações modulares por adaptador. A tabela de aprovação final
    está preenchida.'
---

# ADR-009 — Arquitetura de Adapters: Interface Comum e Descoberta

---

## 1. Contexto e Problema

AI MANSION integra **múltiplos agentes heterogêneos** (Hermes HTTP+SSE, Codex JSON-RPC stdio, Ollama
OpenAI-compat, LM Studio, Antigravity CLI). Planning Doc §8.4, §10.4, §21 RF-20, RNF-02 exigem:

- **Adapters isolados** — falha em um não derruba outros
- **Interface comum** — backend trata todos uniformemente, sem apagar particularidades de cada
  provedor
- **Descoberta dinâmica** — adicionar agente = adicionar arquivo de adapter + config entry
- **Extensibilidade** — novos agentes sem rebuild do core
- **Segurança por camadas** — isolamento de processo ≠ sandbox de segurança; UtilityProcess não é
  garantia de isolamento do SO
- **Contratos consistentes** — envelopes de evento normalizados, identificadores de
  sessão/execução/turno separados

---

## 2. Critérios de Decisão

| Critério                 | Peso | Descrição                                                                                                             |
| ------------------------ | ---- | --------------------------------------------------------------------------------------------------------------------- |
| Type Safety (TypeScript) | 5    | Interface rigorosa, autocomplete, refactoring seguro, zero `any`                                                      |
| Isolamento de Falhas     | 5    | Um adapter crash ≠ app crash; UtilityProcess fornece isolamento de processo                                           |
| Descoberta Dinâmica      | 4    | Auto-load de `adapters/*.ts` (internos); mecanismo separado para plugins externos                                     |
| Capabilities Declaration | 5    | Cada adapter declara o que suporta; descoberta dinâmica via healthCheck; distinção entre declarado/descoberto/testado |
| Lifecycle Management     | 5    | initialize, healthCheck, shutdown com identificadores de sessão/execução/turno separados                              |
| Testabilidade            | 4    | Mock adapter para testes unitários                                                                                    |
| Segurança por Camadas    | 5    | UtilityProcess + SecurityManager + validação de IPC; UtilityProcess não é sandbox                                     |
| Separação de Conceitos   | 5    | Session ≠ Execution/Run ≠ Turn; identificadores próprios por conceito                                                 |

---

## 3. Arquitetura Proposta

### 3.1. Isolamento de Processos vs. Sandbox de Segurança

**Regra fundamental:** Electron UtilityProcess **não é um sandbox de segurança por si só**.

| Camada                        | Responsabilidade                                                                                                                 | Limites                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **UtilityProcess** (Electron) | Isolamento de processos, gerenciamento de ciclo de vida, contenção de falhas (crash do adapter não derruba o Main)               | Não impede acesso ao sistema operacional, rede, arquivos ou rede por si só       |
| **SecurityManager**           | Controle de permissões, políticas de aprovação, validação de caminhos, gerenciamento de segredos                                 | Obrigatório para segurança real; UtilityProcess não substitui                    |
| **Isolamento do SO**          | Restrições de arquivos, rede, processos, recursos via mecanismos do sistema operacional (DPAPI, AppContainer, Job Objects, etc.) | Implementado fora do escopo do AdapterRegistry; configurado pelo SecurityManager |

**Implicações:**

- UtilityProcess fornece isolamento de **processo**, não isolamento de **segurança**
- Todo adapter executado em UtilityProcess ainda deve ser validado pelo SecurityManager antes de
  qualquer operação sensível
- `--sandbox` ou flags similares do Electron não são garantia universal de isolamento para qualquer
  processo filho
- A camada de segurança (PermissionManager, PathValidator, ApprovalManager, SecretsManager) é
  obrigatória mesmo com adapters em UtilityProcess

---

### 3.2. Estratégia de Descoberta Dinâmica

#### Adaptadores Internos (build-time / inicialização)

A descoberta de adaptadores internos segue a convenção `*-adapter.ts` no diretório
`src/main/adapters/`:

- **Descoberta:** Via `import.meta.glob('./*-adapter.ts')` durante o build Vite ou inicialização
- **Registro centralizado:** `AdapterRegistry` mantém mapa de `AdapterId` → `AdapterFactory`
- **Compatibilidade com produção Electron:** Os módulos são bundle-ados pelo Vite; o carregamento
  dinâmico respeita o ambiente de produção (sem `import.meta.glob` em runtime no bundle empacotado,
  use mapa estático gerado no build)
- **Não é hot reload:** Adicionar um arquivo ao diretório não garante carregamento automático em
  aplicação já compilada; requer rebuild ou reinicialização do Registry

#### Plugins Externos Futuros (runtime)

Plugins externos **não** usam o mesmo mecanismo de descoberta dos adaptadores internos:

- Mecanismo separado de descoberta em runtime (ex: diretório de plugins com manifest)
- Requerem validação de identidade, versão, integridade, dependências e permissões antes do
  carregamento
- Não são considerados disponíveis apenas porque um arquivo foi colocado em determinada pasta
- Deve haver processo de aprovação explícito antes de um plugin externo ser registrado no
  AdapterRegistry
- Hot reload ou instalação de plugins externos sem implementação comprovada **não é prometida**

---

### 3.3. Envelope Padronizado de Eventos

Todos os eventos normalizados devem carregar informações suficientes para rastreamento e correlação.
O envelope separa **metadados do evento** do **conteúdo do payload**.

**Interface do envelope (`TypedAgentEvent`):**

| Campo                   | Tipo                | Obrigatório | Descrição                                                                |
| ----------------------- | ------------------- | ----------- | ------------------------------------------------------------------------ |
| `type`                  | `AgentEventType`    | Sim         | Discriminador do evento (status_change, message_delta, tool_start, etc.) |
| `source`                | `AdapterId`         | Sim         | Identificação do adaptador de origem                                     |
| `sessionId`             | `string`            | Sim         | Sessão associada ao evento                                               |
| `runId` / `executionId` | `string`            | Sim         | Execução específica dentro da sessão                                     |
| `timestamp`             | `number`            | Sim         | Horário do evento (epoch ms)                                             |
| `correlationId`         | `string`            | Não         | Rastreamento entre componentes (propagado end-to-end)                    |
| `sequence`              | `number`            | Não         | Sequência do evento, quando disponível (para dedup)                      |
| `payload`               | `TypedEventPayload` | Sim         | Conteúdo tipado por discriminated union                                  |

**Regras:**

- Eventos de diferentes adaptadores são normalizados para o mesmo envelope sem apagar informações
  importantes da origem
- Campos do envelope não devem duplicar informações que já estão no payload
- O discriminated union de TypeScript é preservado para type safety via `switch(event.type)`
- `correlationId` permite rastrear uma operação através de Main → AdapterHost → UtilityProcess →
  Adapter → Renderer

---

### 3.4. Separação de Sessão, Execução e Turno

A ADR define três conceitos distintos para evitar cruzamento de mensagens entre sessões:

| Conceito            | Definição                                                                            | Identificador                                    |
| ------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------ |
| **Session**         | Contexto persistente de conversa com determinado agente                              | `sessionId` (próprio do AI MANSION)              |
| **Execution / Run** | Execução específica de uma solicitação dentro de uma sessão                          | `runId` ou `executionId` (próprio do AI MANSION) |
| **Turn**            | Unidade de interação do agente, quando o protocolo utilizado oferecer essa distinção | `turnId` (do provedor nativo, quando disponível) |

**Regras:**

- Não utilizar um identificador global mutável para representar a execução atual
- Cada execução possui contexto independente contendo: `runId`, `sessionId`, estado da execução,
  aprovações pendentes, controlador de cancelamento
- Eventos devem ser associados à execução correta (`runId`)
- Cancelamento deve ser direcionado à execução correta
- Aprovações devem ser associadas à execução e solicitação corretas
- Suporte a execuções concorrentes (múltiplos `runId` na mesma `sessionId`, quando o provedor
  suportar)
- Ausência de cruzamento de mensagens entre sessões
- Recuperação de sessões quando suportada pelo provedor (`thread/resume` ou equivalente)
- Nem todos provedores utilizam mesma terminologia; a arquitetura interna mapeia identificadores
  nativos para o modelo próprio

---

### 3.5. Contrato de Capabilities

O contrato `AgentCapabilities` foi reformulado para não sugerir acesso garantido a raciocínio
interno do modelo.

| Capacidade           | Tipo    | Descrição                                                 |
| -------------------- | ------- | --------------------------------------------------------- |
| `streaming`          | boolean | Conteúdo incremental (token a token)                      |
| `progressEvents`     | boolean | Eventos de progresso intermediários                       |
| `toolEvents`         | boolean | Eventos de execução de ferramentas (start/complete/error) |
| `approvals`          | boolean | Solicitações de autorização humana                        |
| `subagents`          | boolean | Suporte a subagentes                                      |
| `sessionPersistence` | boolean | Persistência de sessões no servidor                       |
| `cancellation`       | boolean | Cancelamento de execuções mid-turn                        |
| `fileOperations`     | boolean | Operações de arquivos (leitura/escrita)                   |
| `webSearch`          | boolean | Pesquisa na web                                           |

**Capacidade `reasoning` REMOVIDA.** Exposição de raciocínio interno não é requisito funcional de
integração; não tratá-la como capacidade garantida.

**Estados de capacidade:**

- **Declarada:** definida estaticamente no contrato do adapter
- **Descoberta dinamicamente:** atualizada via `healthCheck()` em runtime
- **Efetivamente testada:** comprovada por testes de integração
- **Indisponível / desconhecida:** não testada ou não suportada

A interface se adapta às capacidades reais de cada agente; não presume que um agente possui
capacidade apenas porque outro oferece funcionalidade semelhante.

---

### 3.6. Configurações Modulares dos Adapters

O contrato central `AdapterConfig` não contém propriedades específicas de Hermes, Codex, Ollama ou
LM Studio. Cada adapter possui sua própria configuração validada por schema.

**Contrato central (`AdapterConfig`):**

| Campo              | Tipo                      | Obrigatório | Descrição                                       |
| ------------------ | ------------------------- | ----------- | ----------------------------------------------- |
| `id`               | `AdapterId`               | Sim         | Identificador único do adapter                  |
| `name`             | `string`                  | Sim         | Nome amigável para UI                           |
| `enabled`          | `boolean`                 | Sim         | Estado de habilitação                           |
| `metadata`         | `Record<string, unknown>` | Não         | Metadados comuns                                |
| `adapterConfigRef` | `string`                  | Não         | Referência à configuração específica do adapter |

**Configurações específicas por adapter** são definidas no módulo do próprio adapter e validadas por
schema próprio:

- `HermesAdapterConfig`: `baseURL`, `apiKey` (referência ao segredo, nunca o valor), `sessionKey`
- `CodexAdapterConfig`: `codexHome`, `binaryPath`, `defaultModel`, `cwd`, `approvalPolicy`,
  `sandbox`, `requestTimeoutMs`
- `OllamaAdapterConfig`: `baseURL`, `defaultModel`, `keepAlive`, `requestTimeoutMs`,
  `allowRemoteHost`
- `LMStudioAdapterConfig`: `baseURL`, `defaultModel`, `requestTimeoutMs`, `allowRemoteHost`

**Regras:**

- O contrato compartilhado não conhece antecipadamente todas as propriedades de novos agentes
- Cada adapter valida sua configuração particular via Zod ou schema equivalente
- Validação de tipos é preservada; `any` é evitado
- Credenciais são armazenadas por mecanismo seguro (`SecretsManager` + `safeStorage`/DPAPI), nunca
  diretamente em configurações públicas ou logs

---

### 3.7. Fortalecimento do IPC e Comunicação entre Processos

A comunicação entre **Main → AdapterHost → UtilityProcess → Adapter** e **Adapter → Main → Preload →
Renderer** deve respeitar os seguintes requisitos de segurança:

| Requisito                                | Descrição                                                                                                         |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Validação de mensagens**               | Todas as mensagens recebidas são validadas com schemas explícitos (Zod) antes de processamento                    |
| **Schemas explícitos**                   | Contratos IPC tipados; nenhum dado cru passa sem validação                                                        |
| **Identificação e correlação**           | Requisições possuem `requestId`; respostas referenciam o `requestId` original; `correlationId` propagado          |
| **Tratamento de mensagens inválidas**    | Mensagens inválidas são rejeitadas e logadas (sem expor detalhes sensíveis ao Renderer)                           |
| **Controle de timeout**                  | Requisições IPC possuem timeout; requisições expiradas são rejeitadas                                             |
| **Backpressure**                         | Filas limitadas; controle de volume de requisições simultâneas                                                    |
| **Cancelamento**                         | Operações podem ser canceladas; `cancelTurn(sessionId)` ou `cancelRun(runId)` direcionado                         |
| **Processos encerrados inesperadamente** | Detecção de `exit` do UtilityProcess; rejeição de requisições pendentes; política de reinicialização controlada   |
| **Limpeza de recursos**                  | Listeners, streams e recursos são liberados no encerramento                                                       |
| **Prevenção de métodos não autorizados** | O Renderer não acessa adapters ou processos externos diretamente; toda operação passa pelo Main e SecurityManager |

**Fluxo seguro:**

```
Renderer → Preload (contextBridge, sanitizado) → IPC → Main (Zod validation, SecurityManager) → AdapterHost → UtilityProcess → Adapter
```

---

## 4. Revisão da Interface AgentAdapter

A interface `AgentAdapter` mantém os princípios de contrato comum, tipagem forte, ciclo de vida
definido, streaming normalizado, sessões independentes, execuções concorrentes, aprovações
centralizadas, cancelamento, descoberta de capabilities e testabilidade com `MockAdapter`.

**Principais métodos:**

| Método                                           | Responsabilidade                                | Observação                                                            |
| ------------------------------------------------ | ----------------------------------------------- | --------------------------------------------------------------------- |
| `initialize(config: AdapterConfig)`              | Conexões, handshakes, validação de configuração | Config validada por schema do adapter específico                      |
| `healthCheck()`                                  | Ping, versão, capabilities descobertas          | Retorna `HealthCheckResult` com `capabilities` atualizadas            |
| `shutdown()`                                     | Fechar conexões, terminar processos filiais     | Limpeza de recursos obrigatória                                       |
| `createSession(config: SessionConfig)`           | Criar/retornar sessão                           | Retorna `sessionId` próprio do AI MANSION                             |
| `sendMessage(sessionId, message, options?)`      | Enviar mensagem, receber stream de eventos      | Retorna `AsyncIterable<TypedAgentEvent>`; associado a `runId` interno |
| `resolveApproval(approvalId, decision, reason?)` | Resolver aprovação humana                       | Vinculado à execução correta via `pendingApprovals`                   |
| `cancelTurn(sessionId)`                          | Cancelar turno em andamento                     | Direcionado à execução correta                                        |
| `onEvent(handler)`                               | Subscrever eventos do adapter                   | Retorna função de unsubscribe                                         |

**Contratos associados:**

- `TypedAgentEvent` — envelope padronizado com `source`, `sessionId`, `runId`, `timestamp`,
  `correlationId`, `sequence`, `type`, `payload`
- `AgentStatus` — estados operacionais (offline, initializing, idle, thinking, working, researching,
  waiting_response, waiting_approval, finalizing, error, disconnected)
- `BehavioralState` — estados visuais (idle, walking, seated, working_at_computer, conversing,
  reading, resting, sleeping, drinking_coffee, interacting_with_object) — **separado de
  AgentStatus**
- `AgentCapabilities` — capacidades reformuladas (sem `reasoning`)
- `SessionConfig` — configuração de sessão com `sessionId`, `characterId`, `model`, `instructions`,
  `tools`, `permissions`, `metadata`
- `MessageOptions` — opções de envio com `attachments`, `priority`, `stream`
- `PermissionSet` — políticas de sandbox (leitura, escrita, exclusão, execução, rede, tools)
- `AdapterConfig` — configuração central modular (sem propriedades específicas de provedor)

**Não alterar contratos implementados no código nesta tarefa.** Caso algum requisito exija mudança
futura no código, documentá-la como pendência.

---

## 5. Compatibilidade com ADRs Existentes

| ADR     | Título               | Compatibilidade | Observações                                                                                                                                                                                    |
| ------- | -------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADR-001 | Electron e segurança | ✅ Compatível   | UtilityProcess para isolamento de processo; SecurityManager para segurança real                                                                                                                |
| ADR-005 | Hermes Runs API      | ✅ Compatível   | `sendMessage` via `/v1/runs` + SSE; `AgentAdapter.sendMessage` mapeia para `AsyncIterable<TypedAgentEvent>`; `resolveApproval` via `/v1/runs/{id}/approval`                                    |
| ADR-006 | Codex stdio JSON-RPC | ✅ Compatível   | `initialize` inicia processo stdio; `sendMessage` envia requisições JSON-RPC; eventos normalizados para `TypedAgentEvent`; server requests via handlers                                        |
| ADR-007 | Ollama e LM Studio   | ✅ Compatível   | Adapters OpenAI-compat; `healthCheck` descobre capacidades; `sendMessage` via streaming HTTP                                                                                                   |
| ADR-008 | Antigravity          | ⚠️ Pendente     | ACP (stdio JSON-RPC) é teoricamente compatível com `AgentAdapter`; Headless Stream JSON é single-shot; POC não executável sem CLI `agy` instalado; recomendação: Opção C (inviável no momento) |

**Incompatibilidades ou pendências:**

- Nenhuma incompatibilidade técnica com ADRs aprovadas (001, 005, 006, 007)
- ADR-008 pendente validação prática (CLI `agy` não instalado)
- A arquitetura comum não apaga características específicas de cada provedor (ex: SSE do Hermes,
  stdio do Codex, OpenAI-compat de Ollama/LM Studio)

---

## 6. Diferenças entre Especificação e Implementação Atual

| Item                                   | Especificação (ADR-009)                        | Implementação Atual                                                                                                                                              | Status                                                                               |
| -------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `AgentCapabilities.reasoning`          | **Removida**                                   | Ainda presente em `src/shared/types/index.ts:49`                                                                                                                 | Pendente de remoção no código                                                        |
| Envelope com `runId`/`executionId`     | Obrigatório                                    | Não presente explicitamente; `sessionId` usado                                                                                                                   | Pendente                                                                             |
| `sessionId` + `runId` separados        | Obrigatório                                    | `sessionId` usado; `runId` implícito no HermesAdapter                                                                                                            | Pendente                                                                             |
| Configurações modulares                | Obrigatório                                    | `AdapterConfig` tem propriedades hermes/codex/ollama/lmstudio                                                                                                    | Pendente de refatoração                                                              |
| UtiltyProcess ≠ sandbox                | Documentado                                    | Implementação trata UtilityProcess como isolamento de processo (correto)                                                                                         | Alinhado                                                                             |
| Descoberta dinâmica `import.meta.glob` | Internos: build-time; externos: separado       | `AdapterRegistry` (`Mock`, `Hermes`, `Ollama`, `LMStudio`, `Codex`) + `discoverAdapters()` (`*-adapter.ts/js`) e `adapter-worker.ts` (`resolveAdapterByIdAsync`) | Alinhado para internos (R-01 resolvido em `4e50655`); pendente para plugins externos |
| IPC validação de mensagens             | Obrigatório (Zod schemas)                      | `AgentIPCHandlers` valida com Zod e coordena aprovações via `ApprovalManager` (R-02)                                                                             | Alinhado                                                                             |
| Recuperação e ciclo de vida            | Detecção de saída + reinicialização controlada | `AdapterHost` com `autoRestart` controlado (R-04) + recuperação `thread/resume` no `CodexAdapter`                                                                | Alinhado                                                                             |
| Adaptadores implementados              | Contrato universal multiagente                 | `MockAdapter`, `HermesAdapter` (`282a100`), `OllamaAdapter` + `LMStudioAdapter` (`51a434a`), `CodexAdapter` (`4e50655`)                                          | Alinhado                                                                             |
| `BehavioralState` separado             | Obrigatório                                    | Definido em `src/shared/types/index.ts:29-39`                                                                                                                    | Alinhado                                                                             |

---

## 7. Pendências Técnicas Identificadas

| Pendência                                              | Descrição                                               | Impacto                     | Prioridade                         |
| ------------------------------------------------------ | ------------------------------------------------------- | --------------------------- | ---------------------------------- |
| Remover `reasoning` de `AgentCapabilities`             | Código ainda possui o campo                             | Baixo (campo não utilizado) | Média                              |
| Adicionar `runId`/`executionId` ao envelope de eventos | Necessário para correlação de execuções                 | Médio                       | Alta                               |
| Modularizar `AdapterConfig`                            | Mover propriedades específicas para schemas por adapter | Médio                       | Alta                               |
| Mecanismo de descoberta para plugins externos          | Não implementado                                        | Baixo                       | Baixa                              |
| Validar compatibilidade ADR-008 na prática             | CLI `agy` não instalado                                 | Médio                       | Alta (bloqueador para Antigravity) |

---

## 8. Aprovação

| Papel  | Nome  | Data       | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------ | ----- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Master | Pisho | 2026-11-27 | ✅ **Aprovada** — Interface TypeScript AgentAdapter com discriminated unions para eventos. UtilityProcess (Electron) para isolamento de processos per-adapter (não sandbox por si só). Discovery dinâmico via import.meta.glob para adaptadores internos; mecanismo separado para plugins externos. Capabilities reformuladas (sem reasoning como acesso garantido). IPC fortalecido com validação de mensagens, schemas explícitos e correlação. Separação entre sessão, execução e turno. Configurações modulares por adaptador. |

---

## 9. Referências

- [Electron UtilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)
- [TypeScript Discriminated Unions](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#discriminated-unions)
- [Vite `import.meta.glob`](https://vitejs.dev/guide/features.html#glob-import)
- [ADR-001 — Electron vs Tauri](docs/arquitetura/ADR/001-electron-vs-tauri.md)
- [ADR-005 — Hermes Runs API](docs/arquitetura/ADR/005-hermes-runs-api.md)
- [ADR-006 — Codex stdio Transport](docs/arquitetura/ADR/006-codex-stdio-transport.md)
- [ADR-007 — Ollama vs LM Studio](docs/arquitetura/ADR/007-ollama-vs-lmstudio.md)
- [ADR-008 — Google Antigravity Integration](docs/Planejamento/ADR-008-Antigravity-Integration.md)
- [AI-MANSION-AGENT-RULES.md — Seção 14: Progress Tracking](docs/seguranca/AI-MANSION-AGENT-RULES.md)

---

## 10. Registro de Consolidação (27/11/2026)

| Melhoria                                      | Seção       | Status                              |
| --------------------------------------------- | ----------- | ----------------------------------- |
| Diferenciar isolamento de processos e sandbox | 3.1         | ✅ Incorporado                      |
| Corrigir estratégia de descoberta dinâmica    | 3.2         | ✅ Incorporado                      |
| Padronizar envelope dos eventos               | 3.3         | ✅ Incorporado                      |
| Separar sessão, execução e turno              | 3.4         | ✅ Incorporado                      |
| Revisar contrato de capabilities              | 3.5         | ✅ Incorporado (reasoning removido) |
| Modularizar configurações dos adaptadores     | 3.6         | ✅ Incorporado                      |
| Fortalecer IPC e comunicação entre processos  | 3.7         | ✅ Incorporado                      |
| Frontmatter: status → accepted                | Frontmatter | ✅ Atualizado                       |
| Frontmatter: decided-date → 2026-11-27        | Frontmatter | ✅ Atualizado                       |
| Frontmatter: approval.master → Pisho          | Frontmatter | ✅ Atualizado                       |
| Frontmatter: approval.date → 2026-11-27       | Frontmatter | ✅ Atualizado                       |
| Tabela de aprovação preenchida                | Seção 8     | ✅ Preenchida                       |
