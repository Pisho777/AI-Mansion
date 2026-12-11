# AI MANSION — ADR-009 Consolidation Report
## Relatório de Consolidação da ADR-009 — Arquitetura de Adapters

**Data:** 2026-11-27  
**Versão:** 1.0  
**Autor:** Hermes (consolidação arquitetural)  
**Destino:** `D:\Github\AI MANSION\docs\Planejamento\ADR-009-Consolidation-Report.md`

---

## 1. Resumo Executivo

A ADR-009 foi revisada e consolidada com todas as 7 melhorias técnicas obrigatórias solicitadas pelo Master. O documento passa de especificação parcial para especificação arquitetural completa, consistente com o estado atual do AI MANSION e compatível com ADRs 001, 005, 006, 007 e 008.

**Status da ADR-009:** `accepted` (aprovada pelo Master em 27/11/2026)

---

## 2. Melhorias Incorporadas

| # | Melhoria | Seção na ADR-009 | Status |
|---|----------|------------------|--------|
| 1 | Diferenciar isolamento de processos e sandbox | 3.1 | ✅ Incorporado |
| 2 | Corrigir estratégia de descoberta dinâmica | 3.2 | ✅ Incorporado |
| 3 | Padronizar envelope dos eventos | 3.3 | ✅ Incorporado |
| 4 | Separar sessão, execução e turno | 3.4 | ✅ Incorporado |
| 5 | Revisar contrato de capabilities | 3.5 | ✅ Incorporado (`reasoning` removido) |
| 6 | Modularizar configurações dos adaptadores | 3.6 | ✅ Incorporado |
| 7 | Fortalecer IPC e comunicação entre processos | 3.7 | ✅ Incorporado |

---

## 3. Detalhes das Melhorias

### 3.1. Isolamento de Processos vs. Sandbox de Segurança

**Antes:** A ADR afirmava que UtilityProcess constitui um "sandbox real" com `--sandbox` flag.

**Depois:** Distinção clara entre três camadas:
- **UtilityProcess:** isolamento de processo, ciclo de vida, contenção de falhas
- **SecurityManager:** controle de permissões, políticas, aprovações
- **Isolamento do SO:** restrições de arquivos, rede, processos, recursos

**Impacto:** Nenhuma afirmação de que UtilityProcess, por si só, impede acesso ao sistema operacional. SecurityManager permanece obrigatório.

### 3.2. Estratégia de Descoberta Dinâmica

**Antes:** Inconsistência entre `eager: true` e carregamento assíncrono posterior.

**Depois:**
- Adaptadores internos: descoberta via `import.meta.glob('./*-adapter.ts')` durante build/inicialização; registro centralizado em `AdapterRegistry`; compatibilidade com produção Electron
- Plugins externos: mecanismo separado de descoberta em runtime; validação de identidade, versão, integridade, dependências e permissões; não hot reload prometido sem implementação comprovada

### 3.3. Envelope Padronizado de Eventos

**Antes:** `AgentEvent` com campos simples (`type`, `timestamp`, `source`, `payload`, `correlationId?`).

**Depois:** Envelope padronizado com campos explícitos:
- `type` (discriminador), `source` (adapterId), `sessionId`, `runId`/`executionId`, `timestamp`, `correlationId?`, `sequence?`, `payload`
- Separação clara entre envelope e payload
- Preservação de discriminated unions do TypeScript

### 3.4. Separação de Sessão, Execução e Turno

**Antes:** Nenhuma distinção formal entre session, run e turn.

**Depois:** Três conceitos distintos com identificadores próprios:
- **Session:** `sessionId` (contexto persistente)
- **Execution/Run:** `runId` ou `executionId` (execução específica)
- **Turn:** `turnId` (quando o protocolo do provedor oferecer)

**Regras:** Nenhum identificador global mutável; eventos associados à execução correta; cancelamento direcionado; aprovações vinculadas à execução correta; suporte a execuções concorrentes.

### 3.5. Contrato de Capabilities

**Antes:** `AgentCapabilities` incluía `reasoning: boolean` (acesso garantido a raciocínio interno).

**Depois:** `reasoning` removido. Capacidades específicas: `streaming`, `progressEvents`, `toolEvents`, `approvals`, `subagents`, `sessionPersistence`, `cancellation`, `fileOperations`, `webSearch`. Estados de capacidade: declarado / descoberto dinamicamente / efetivamente testado / indisponível ou desconhecido.

### 3.6. Configurações Modulares dos Adaptadores

**Antes:** `AdapterConfig` continha propriedades específicas de Hermes, Codex, Ollama e LM Studio diretamente.

**Depois:** `AdapterConfig` central contém apenas `id`, `name`, `enabled`, `metadata`, `adapterConfigRef`. Cada adapter possui sua própria configuração validada por schema próprio. Credenciais nunca em configurações públicas ou logs.

### 3.7. IPC e Comunicação entre Processos

**Antes:** Nenhuma especificação detalhada de segurança de IPC.

**Depois:** Requisitos explícitos: validação de mensagens (Zod), schemas explícitos, identificação e correlação de requisições, tratamento de mensagens inválidas, controle de timeout, backpressure, cancelamento, tratamento de processos encerrados, limpeza de recursos, prevenção de métodos não autorizados. Renderer sem acesso direto a adapters.

---

## 4. Decisões Preservadas

| Decisão Original | Status | Justificativa |
|-----------------|--------|---------------|
| Interface vs Abstract Class → Interface | Mantida | Flexibilidade para adapters como classes, functions ou proxies IPC |
| Eventos tipados via discriminated unions | Mantida | TypeScript narrowing via `event.type` switch; zero `any` |
| AsyncIterable para streaming | Mantida | `for await` natural e cancelável |
| Descoberta via `*-adapter.ts` + `import.meta.glob` | Mantida (internos) | Zero config; build-time tree-shaking |
| Isolamento via UtilityProcess (Electron) | Mantida (corrigida) | Isolamento de processo, não sandbox |
| Capabilities dinâmicas via healthCheck | Mantida | Adapters declaram o que realmente suportam |
| MockAdapter para testes | Mantida | Testabilidade preservada |

---

## 5. Compatibilidade com ADRs Relacionadas

| ADR | Título | Compatibilidade | Observações |
|-----|--------|-----------------|-------------|
| ADR-001 | Electron e segurança | ✅ Compatível | UtilityProcess para isolamento de processo; SecurityManager para segurança real |
| ADR-005 | Hermes Runs API | ✅ Compatível | `sendMessage` via `/v1/runs` + SSE; `resolveApproval` via `/v1/runs/{id}/approval` |
| ADR-006 | Codex stdio JSON-RPC | ✅ Compatível | `initialize` inicia processo stdio; eventos normalizados para `TypedAgentEvent` |
| ADR-007 | Ollama e LM Studio | ✅ Compatível | Adapters OpenAI-compat; `healthCheck` descobre capacidades |
| ADR-008 | Antigravity | ⚠️ Pendente | ACP teoricamente compatível; POC não executável sem CLI `agy` instalado |

---

## 6. Diferenças entre Especificação e Implementação Atual

| Item | Especificação (ADR-009) | Implementação Atual | Status |
|------|------------------------|---------------------|--------|
| `AgentCapabilities.reasoning` | Removida | Ainda presente em `src/shared/types/index.ts:49` | Pendente de remoção no código |
| Envelope com `runId`/`executionId` | Obrigatório | Não presente explicitamente | Pendente |
| `sessionId` + `runId` separados | Obrigatório | `sessionId` usado; `runId` implícito | Pendente |
| Configurações modulares | Obrigatório | `AdapterConfig` tem propriedades específicas por provedor | Pendente de refatoração |
| UtiltyProcess ≠ sandbox | Documentado | Implementação trata corretamente | Alinhado |
| Descoberta dinâmica interna | `import.meta.glob` | `AdapterRegistry.discoverAdapters()` implementado | Alinhado |
| IPC com validação Zod | Obrigatório | `AgentIPCHandlers` valida com Zod | Alinhado |
| `MockAdapter` | Obrigatório | Implementado e testado | Alinhado |
| `BehavioralState` separado | Obrigatório | Definido em `src/shared/types/index.ts:29-39` | Alinhado |

---

## 7. Pendências Técnicas

| Pendência | Descrição | Impacto | Prioridade |
|-----------|-----------|---------|------------|
| Remover `reasoning` de `AgentCapabilities` | Código ainda possui o campo | Baixo | Média |
| Adicionar `runId`/`executionId` ao envelope de eventos | Necessário para correlação de execuções | Médio | Alta |
| Modularizar `AdapterConfig` | Mover propriedades específicas para schemas por adapter | Médio | Alta |
| Mecanismo de descoberta para plugins externos | Não implementado | Baixo | Baixa |
| Validar compatibilidade ADR-008 na prática | CLI `agy` não instalado | Médio | Alta (bloqueador para Antigravity) |

---

## 8. Arquivos Modificados

| Arquivo | Alteração |
|---------|-----------|
| `docs/arquitetura/ADR/009-adapter-architecture.md` | ADR consolidada com 7 melhorias técnicas; frontmatter atualizado (status: accepted, decided-date: 2026-11-27, approval.master: Pisho, approval.date: 2026-11-27); tabela de aprovação preenchida |

---

## 9. Evidências e Referências

- `docs/arquitetura/ADR/009-adapter-architecture.md` — ADR consolidada (linhas 1–440)
- `src/shared/types/agent-adapter.ts` — Interface `AgentAdapter` atual (consulta apenas)
- `src/shared/types/index.ts` — Tipos `AgentCapabilities`, `TypedAgentEvent`, `AgentStatus`, `BehavioralState`, `SessionConfig`, `AdapterConfig`, `PermissionSet` (consulta apenas)
- `src/main/adapters/index.ts` — `AdapterRegistry` com `discoverAdapters()` (consulta apenas)
- `src/main/adapters/mock-adapter.ts` — `MockAdapter` implementado (consulta apenas)
- `docs/arquitetura/ADR/005-hermes-runs-api.md` — ADR-005 consolidada (referência)
- `docs/arquitetura/ADR/006-codex-stdio-transport.md` — ADR-006 consolidada (referência)
- `docs/arquitetura/ADR/004-art-direction.md` — ADR-004 aprovada (referência)
- `docs/Planejamento/Joint-Architecture-Contract-Review.md` — Matriz de rastreabilidade (referência)

---

## 10. Critério de Conclusão

| Critério | Status |
|----------|--------|
| ADR-009 integralmente consolidada | ✅ |
| 7 grupos de melhorias contemplados | ✅ |
| Exemplos e contratos coerentes | ✅ |
| Aprovação do Master documentada corretamente | ✅ |
| Progresso atualizado | ✅ (em `progresso.md`) |
| Relatório criado | ✅ (`docs/Planejamento/ADR-009-Consolidation-Report.md`) |
| Nenhum código-fonte alterado | ✅ |

---

## 11. Resumo de Impacto nas Integrações

| Integração | Impacto | Observação |
|------------|---------|------------|
| Hermes | Nenhum impacto negativo | Compatível com `AgentAdapter`; Runs API mapeada para `sendMessage` |
| Codex | Nenhum impacto negativo | Compatível com `AgentAdapter`; stdio JSON-RPC mapeado |
| Ollama | Nenhum impacto negativo | Compatível com `AgentAdapter`; OpenAI-compat |
| LM Studio | Nenhum impacto negativo | Compatível com `AgentAdapter`; OpenAI-compat |
| Antigravity | Pendente | ACP teoricamente compatível; depende de instalação do CLI `agy` |

**Nenhuma incompatibilidade identificada** entre a ADR-009 consolidada e as integrações existentes. A especificação serve como fundação estável para todos os agentes do AI MANSION.

---

**Fim do Relatório**