# AI MANSION — Bloco G: Plano Técnico de Implementação
## Eventos, Sincronização e Estados em Tempo Real

**Data:** 2026-11-28  
**Versão:** 1.0  
**Autor:** Hermes (arquitetura)  
**Destino:** `D:\Github\AI MANSION\docs\Planejamento\Block-G-Implementation-Plan.md`  
**Status:** Plano pronto (Etapa B concluída)  
**Gate:** **BLOQUEADO** — aguardando DEC-001 e DEC-007 para iniciar Etapa C (implementação)

---

## 1. Estado Inicial Encontrado (Etapa A — Auditoria)

### 1.1. Infraestrutura existente

| Item | Arquivo | Estado | Observação |
|------|---------|--------|------------|
| Diretório de eventos | `src/main/events/` | Vazio | Nenhum barramento central existe |
| IPC Channels | `src/main/ipc/channels.ts` | Implementado | `AGENT_EVENT`, `APPROVAL_REQUEST`, `APPROVAL_RESOLVED` |
| IPC Handlers | `src/main/ipc/handlers.ts` | Implementado | `AgentIPCHandlers` propaga eventos de `sendMessage` via `webContents.send(AGENT_EVENT, ...)` |
| Preload bridge | `src/main/preload.ts` | Implementado | `agents.onEvent()` via `ipc.on('agent:event', ...)` |
| Main index | `src/main/index.ts` | Implementado | `getEventSender` retorna `mainWindow.webContents`; `startHealthMonitor` emite `status_change`; `approvalManager.onRequest/onResolved` enviam eventos |
| AdapterRegistry | `src/main/adapters/index.ts` | Implementado | `startHealthMonitor()` com callback de saúde |
| TypedAgentEvent | `src/shared/types/index.ts` | Implementado | Tem `sessionId?`, `runId?`, `sequence?`, `correlationId?` como opcionais |
| Health monitor | `src/main/index.ts` | Implementado | `adapterRegistry.startHealthMonitor(15000, callback)` |

### 1.2. Componentes que já emitem eventos

| Componente | Evento | Destino |
|------------|--------|---------|
| `AdapterRegistry.startHealthMonitor` | `status_change` (idle/disconnected) | `mainWindow.webContents.send(AGENT_EVENT, ...)` |
| `AgentIPCHandlers.sendMessage` | `message_delta`, `tool_start`, `tool_complete`, `approval_request`, `turn_complete`, `error` | `webContents.send(AGENT_EVENT, ...)` |
| `OrchestratorEngine.onAgentEvent` | eventos de agentes | `webContents.send(AGENT_EVENT, ...)` |
| `MockAdapter.listeners` | eventos locais do adapter | listeners registrados via `adapter.onEvent()` |
| `ApprovalManager.onRequest/onResolved` | `APPROVAL_REQUEST`, `APPROVAL_RESOLVED` | `mainWindow.webContents.send(...)` |

### 1.3. Lacunas identificadas

| Lacuna | Descrição | Severidade |
|--------|-----------|------------|
| Sem EventBus central | Cada adapter tem seus próprios listeners; não há barramento único para distribuição | Alta |
| Sem heartbeat/monitoramento de disponibilidade | `startHealthMonitor` existe mas não há rastreamento de heartbeat individual por sessão | Média |
| Sem recuperação de estado após reconexão | Não há persistência do último estado conhecido por sessão/execução | Média |
| Sem deduplicação de eventos | Não há detecção de eventos duplicados ou fora de ordem | Média |
| Sem listener cleanup centralizado | Vazamento potencial de listeners se não removidos explicitamente | Baixa |
| Sem `agent:connected` / `agent:disconnected` eventos | Apenas `status_change` existe, sem distinção explícita de conexão | Baixa |
| Sem persistência de eventos | Não há armazenamento de histórico de eventos para recuperação | Baixa |

---

## 2. Plano Técnico de Implementação (Etapa B)

### 2.1. Arquivos a serem criados

| Arquivo | Responsabilidade |
|---------|------------------|
| `src/main/events/event-bus.ts` | Barramento central de eventos: subscribe/unsubscribe, distribuição, validação, tratamento de erros dos consumidores, prevenção de vazamento de listeners, controle de concorrência |
| `src/main/events/event-types.ts` | Tipos compartilhados do barramento: `EventBusEvent`, `EventListener`, `EventSubscription` |
| `src/main/events/heartbeat-monitor.ts` | Monitoramento de disponibilidade: heartbeat, health checks, última comunicação, timeout, falhas consecutivas, reconexão |
| `src/main/events/state-recovery.ts` | Recuperação de estado após reconexão: agentes conectados/desconectados, sessões ativas, execuções em andamento, último evento conhecido |
| `src/main/events/dedup-manager.ts` | Deduplicação e ordenação: identificação de eventos, sequência, detecção de duplicados, eventos atrasados, reprocessamento idempotente |
| `src/main/events/__tests__/event-bus.test.ts` | Testes unitários do EventBus (inscrição, distribuição, erros, cleanup, concorrência) |
| `src/main/events/__tests__/heartbeat-monitor.test.ts` | Testes unitários do HeartbeatMonitor |
| `src/main/events/__tests__/dedup-manager.test.ts` | Testes unitários do DedupManager |

### 2.2. Arquivos a serem modificados

| Arquivo | Modificação |
|---------|-------------|
| `src/main/index.ts` | Inicializar `EventBus`, `HeartbeatMonitor`, `StateRecovery`; conectar `adapterRegistry.startHealthMonitor` callback ao EventBus; conectar `OrchestratorEngine.onAgentEvent` ao EventBus; conectar `AgentIPCHandlers` ao EventBus |
| `src/main/ipc/handlers.ts` | Usar `EventBus` para distribuir eventos em vez de `webContents.send` direto em `sendMessage` |
| `src/main/preload.ts` | Expor `agents.onEvent()` via EventBus (já existe, apenas confirmar compatibilidade) |
| `src/shared/types/index.ts` | Revisar se `TypedAgentEvent` campos opcionais (`sessionId`, `runId`, `sequence`, `correlationId`) são suficientes — adicionar `reliability` (confirmado/inferido/desconhecido) se necessário |

### 2.3. Interfaces e contratos envolvidos

| Contrato | Arquivo | Uso no Bloco G |
|----------|---------|----------------|
| `TypedAgentEvent` | `src/shared/types/index.ts` | Envelope de evento padrão (ADR-009 §3.3) |
| `AgentStatus` | `src/shared/types/index.ts` | Estados operacionais (offline, initializing, idle, thinking, working, researching, waiting_response, waiting_approval, finalizing, error, disconnected) |
| `BehavioralState` | `src/shared/types/index.ts` | Estados visuais (separados de AgentStatus — ADR-009 §3.5) |
| `AgentCapabilities` | `src/shared/types/index.ts` | Capacidades declaradas (streaming, progressEvents, toolEvents, approvals, subagents, sessionPersistence, cancellation, fileOperations, webSearch) |
| `SessionConfig` | `src/shared/types/index.ts` | Configuração de sessão |
| `AGENT_IPC_CHANNELS` | `src/main/ipc/channels.ts` | Canais IPC para distribuição ao Renderer |
| `AgentAdapter` | `src/shared/types/agent-adapter.ts` | Interface que adapters implementam (emitir eventos via `onEvent`) |

### 2.4. Sequência de implementação (Etapa C — após liberação do gate)

| Dia | Atividade | Critério de pronto |
|-----|-----------|-------------------|
| 1 | Criar `src/main/events/event-types.ts` — tipos do barramento | Typecheck passa; tipos exportados |
| 2 | Criar `src/main/events/event-bus.ts` — EventBus com subscribe/unsubscribe, distribuição, tratamento de erros, cleanup de listeners, controle de concorrência | 42/42 testes existentes ainda passam; novos testes de EventBus passam |
| 3 | Criar `src/main/events/dedup-manager.ts` — deduplicação e ordenação | Testes de dedup passam (sequência, duplicados, fora de ordem) |
| 4 | Criar `src/main/events/heartbeat-monitor.ts` — heartbeat e monitoramento | Testes de heartbeat passam (timeout, falhas consecutivas, reconexão) |
| 5 | Criar `src/main/events/state-recovery.ts` — recuperação de estado após reconexão | Testes de recovery passam (estado conhecido vs desconhecido) |
| 6 | Integrar EventBus em `src/main/index.ts` e `src/main/ipc/handlers.ts` | Eventos de adapters fluem pelo EventBus para o renderer |
| 7 | Executar testes completos (typecheck, lint, format, vitest) | 55+ testes passam |
| 8 | Executar build geral | Build verde |

### 2.5. Dependências

| Dependência | Estado | Observação |
|-------------|--------|------------|
| DEC-001 (Fase 1 closure) | "Aguardando" | **BLOQUEIA** implementação |
| DEC-007 (Sprint 1 release) | "Não autorizada" | **BLOQUEIA** implementação |
| ADR-009 (Adapter Architecture) | `accepted` | Contratos já aprovados |
| ADR-005 (Hermes Runs API) | `approved` | HermesAdapter já implementado |
| ADR-006 (Codex stdio Transport) | `approved` | CodexAdapter já implementado |
| ADR-007 (Ollama/LM Studio) | `approved` | OllamaAdapter/LMStudioAdapter já implementados |
| Tipos `TypedAgentEvent` com `sessionId`/`runId` | Implementados | Campos opcionais já existem |

### 2.6. Testes necessários

| Teste | Tipo | Critério de aceite |
|-------|------|-------------------|
| EventBus subscribe/unsubscribe | Unitário | Listener recebe eventos; unsubscribe para recebimento |
| EventBus erro do consumidor | Unitário | Erro em um listener não impede outros |
| EventBus cleanup de listeners | Unitário | Nenhum listener órfão após remoção |
| EventBus concorrência | Unitário | Múltiplos listeners simultâneos não perdem eventos |
| DedupManager sequência | Unitário | Eventos fora de ordem detectados |
| DedupManager duplicados | Unitário | Eventos duplicados por sequência descartados |
| HeartbeatMonitor timeout | Unitário | Agente marcado como desconectado após timeout |
| HeartbeatMonitor falhas consecutivas | Unitário | Falhas N consecutivas = indisponível |
| StateRecovery estado conhecido | Unitário | Último evento conhecido retornado após reconexão |
| StateRecovery estado desconhecido | Unitário | Execução não declarada ativa sem último evento |
| Integração EventBus + IPC | Integração | Eventos de adapter chegam ao renderer via `agent:event` |

### 2.7. Critérios verificáveis de conclusão

1. EventBus distribui eventos para múltiplos listeners sem perda
2. Erro em um listener não impede outros de receberem
3. Listeners removidos não recebem mais eventos (sem vazamento)
4. Eventos duplicados (mesma sequência) são detectados e descartados
5. Eventos fora de ordem são identificados
6. Heartbeat detecta timeout e marca agente como desconectado
7. Recuperação de estado retorna último evento conhecido, não declara execução ativa sem evidência
8. Eventos chegam ao renderer via `ipc.on('agent:event', ...)`
9. 55+ testes existentes continuam passando
10. Build verde (typecheck, lint, format, vitest)

---

## 3. Gate de Execução (verificado em 28/11/2026)

| Gate | ID | Estado | Condição para resolver |
|------|-----|--------|-----------------------|
| Encerramento Fase 1 | DEC-001 | **Aguardando** | Relatório final do Antigravity, validação dos critérios e aprovação do Master |
| Liberação Sprint 1 | DEC-007 | **Não autorizada** | Encerramento da Fase 1 e autorização explícita do Master |

**Conclusão:** A implementação (Etapa C) está **bloqueada** até que ambas as condições sejam resolvidas pelo Master.

---

## 4. Incompatibilidades e Pendências

| Item | Descrição | Impacto |
|------|-----------|---------|
| Nenhuma incompatibilidade com ADRs aprovadas | EventBus usa `TypedAgentEvent` existente (ADR-009) | Nenhum |
| Campos opcionais em `TypedAgentEvent` | `sessionId`, `runId`, `sequence`, `correlationId` já existem como opcionais | Pode ser suficiente; adicionar `reliability` se necessário |
| Listeners locais dos adapters | `MockAdapter`, `HermesAdapter` usam próprios `Set` de listeners | EventBus será camada acima; adapters continuam emitindo via `onEvent` |
| Orquestração (Bloco H) já implementada | `OrchestratorEngine` já envia eventos via `AGENT_EVENT` | EventBus será camada intermediária; sem conflito |

---

## 5. Próximos Passos (após liberação do gate)

1. **Master autoriza** DEC-001 e DEC-007
2. **Hermes inicia Etapa C** (implementação) seguindo a sequência da Seção 2.4
3. **Validação** (Etapa D): executar testes, build, validações reais
4. **Documentação** (Etapa E): criar `docs/Planejamento/Block-G-Implementation-Report.md` com resultados
5. **Integração com Antigravity**: eventos disponíveis via `ipc.on('agent:event', ...)` para consumo pela camada visual

---

**Fim do Plano**  
**Aguardando liberação do Master (DEC-001 e DEC-007) para iniciar a implementação.**