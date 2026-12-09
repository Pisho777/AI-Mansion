# AI MANSION — Revisão de Consistência Arquitetural
## Atualização dos documentos após a Fase 1 — Etapas A, B e B.1

**Data:** 2026-11-27  
**Versão:** 1.0  
**Autor:** Agente de Análise Paralela  
**Destino:** `D:\Github\AI MANSION\docs\Planejamento\Architecture-Consistency-Review.md`

---

## 1. Estado Técnico Atual (Validado em 2026-11-27)

| Componente | Versão Atual | Observação |
|------------|--------------|------------|
| **Electron** | **45.5.0** | Atualizado na Etapa A (era 30.5.1) |
| **Node.js (interno Electron)** | **24.22.3** | ABI 127 |
| **N-API** | **10** | |
| **Vite** | **5.4.21** | |
| **React** | **18.3.1** | |
| **Phaser** | **3.90.0** | |
| **TypeScript** | **5.7.3** | |
| **better-sqlite3** | **13.2.0** | Prebuilds Node 22 (ABI 127) + Electron 45 (Node 24) funcionando |
| **better-sqlite3 (prebuild)** | win32-x64 (ABI 127) | Prebuild para Node 22/24 disponível |
| **npm** | **11.21.3** | |
| **Vitest** | **1.6.1** | Testes passando (19/19) |

### Status do Build e Testes (Etapa B.1 - 2026-11-27)

| Comando | Status | Detalhes |
|---------|--------|----------|
| `npm run typecheck` | ✅ PASSOU (exit 0) | `tsconfig.shared.json`, `tsconfig.main.json`, `tsconfig.renderer.json` |
| `npm run lint` | ✅ PASSOU (exit 0) | ESLint `--max-warnings 0` (0 erros, 0 warnings) |
| `npm run format:check` | ✅ PASSOU (exit 0) | Prettier |
| `npm test` | ✅ PASSOU (exit 0) | 1 passed (19 testes em `utils.test.ts`) |
| `npm run build` | ✅ PASSOU (exit 0) | `dist/main/index.js`, `dist/main/preload.js`, `dist/renderer/*` |
| `test-electron-sqlite.js` | ✅ FUNCIONA | SQLite validado dentro do Electron |

### Versões Históricas (Superadas — Registro Histórico)

| Componente | Versão Antiga (Documentada) | Versão Atual | Data de Atualização |
|------------|----------------------------|--------------|---------------------|
| Electron | 30.5.1 (documentado em vários docs) | **45.5.0** | 2026-11-27 (Etapa A) |
| Node.js (sistema) | 26.13.1 | 24.22.3 (interno Electron) | 2026-11-27 |
| ABI | 147 (Node 26) | **127** (Node 24 / Electron 45) | 2026-11-27 |
| Phaser | 3.85.0 (planejado) | **3.90.0** (instalado) | 2026-11-27 |
| better-sqlite3 | 9.4.0/9.6.0 (package.json) | **13.2.0** (atualizado) | 2026-11-27 |

> **Nota:** Não recomende novamente o upgrade para Electron 32.x com base no diagnóstico antigo. A migração para Electron 45.5.0 já foi concluída e validada.

---

## 2. Estado Real dos Componentes Planejados (Sprint 1)

### Legenda de Status
| Status | Definição |
|--------|-----------|
| **Planejado** | Documentado em planejamento, não iniciado |
| **Especificado** | Contratos/interfaces definidos em código |
| **Implementado** | Código funcional escrito |
| **Testado** | Testes unitários/integração passando |
| **Validado** | Integrado e verificado em contexto real |

### Componentes da Sprint 1 — Estado Real

| Componente | Status Real | Status no Planejamento | Localização | Evidência |
|------------|-------------|------------------------|-------------|-----------|
| **Contratos Base (`shared/types/agent-adapter.ts`)** | ✅ **Implementado + Testado** | "Pronto" | `src/shared/types/index.ts` (linhas 10-182) | Types completos: `AgentAdapter`, `TypedAgentEvent`, `AgentCapabilities`, `AdapterConfig`, `SessionConfig`, `AgentEventType`, `AgentStatus`, `AgentCapabilities` |
| **Zod Schemas (`shared/schemas/index.ts`)** | ✅ **Implementado** | "Planejado" | `src/shared/schemas/index.ts` | `appConfigSchema`, validação Zod |
| **Trace Context (`trace-context.ts`)** | ✅ **Implementado** | "Planejado" | `src/shared/utils/index.ts` (exporta `generateUUID`, `now`, etc.) | `generateUUID`, `generateShortId`, `generateCorrelationId` |
| **Path Validator** | ✅ **Implementado** | "Planejado" | `src/shared/utils/index.ts` | `toPosixPath`, `isPathWithinRoot`, `safeJoin` |
| **AdapterRegistry** | ❌ **Não Implementado** | "Pronto" | `src/main/adapters/index.ts` **NÃO EXISTE** | Diretório `src/main/adapters/` vazio |
| **AdapterHost / adapter-worker (UtilityProcess)** | ❌ **Não Implementado** | "Pronto" | `src/main/adapter-host.ts`, `adapter-worker.ts` **NÃO EXISTEM** | Diretórios `src/main/adapter-host.ts` ausente |
| **SecurityManager (PermissionManager, PathValidator, SecretsManager, ApprovalManager)** | ❌ **Não Implementado** | "Pronto" | `src/main/security/` contém apenas diretórios vazios | Diretórios `security/`, `config/`, `events/`, `ipc/`, `persist/`, `utils/` existem mas vazios |
| **MockAdapter** | ❌ **Não Implementado** | "Pronto" | `src/main/adapters/mock-adapter.ts` **NÃO EXISTE** | |
| **HermesAdapter** | ❌ **Não Implementado (Bloqueado ADR-005)** | "Pronto (Bloqueado ADR-005)" | Não existe | Bloqueado por ADR-005 |
| **CodexAdapter** | ❌ **Não Implementado (Bloqueado ADR-006)** | "Pronto (Bloqueado ADR-006)" | Não existe | Bloqueado por ADR-006 |
| **OllamaAdapter** | ❌ **Não Implementado (Bloqueado ADR-007)** | "Pronto (Bloqueado ADR-007)" | Não existe | Bloqueado por ADR-007 |
| **Observabilidade (trace-context, structured-logger)** | ❌ **Não Implementado** | "Planejado" | `src/main/observability/` **NÃO EXISTE** | |
| **IPC Handlers** | ⚠️ **Parcial (Stubs)** | "Planejado" | `src/main/index.ts` | IPC handlers registrados mas handlers são stubs (retornam "Not implemented") |
| **Preload IPC Bridge** | ✅ **Implementado** | "Planejado" | `src/main/preload.ts` | IPC bridge completo com `contextBridge` |
| **MockAdapter** | ❌ **Não Implementado** | "Pronto" | Não existe | |
| **PermissionManager / PathValidator / SecretsManager / ApprovalManager** | ❌ **Não Implementado** | "Pronto" | Diretório `src/main/security/` vazio | |
| **AdapterHost / adapter-worker** | ❌ **Não Implementado** | "Pronto" | Não existem | |
| **Testes Unitários (utils)** | ✅ **Implementado + Testado** | "Planejado" | `src/shared/__tests__/utils.test.ts` | 19 testes passando |
| **Testes de Integração / Segurança** | ❌ **Não Implementados** | "Planejado" | Não existem | |

### Resumo Quantitativo

| Categoria | Planejado | Implementado | % |
|-----------|-----------|--------------|---|
| Contratos/Types Base | 1 | 1 | 100% |
| Registry/UtilityProcess | 4 | 0 | 0% |
| Security Manager | 4 | 0 | 0% |
| Adapters (Hermes/Codex/Ollama/Mock) | 4 | 0 | 0% |
| Observabilidade | 2 | 0 | 0% |
| IPC Handlers | 1 | 1 (parcial/stubs) | 50% |
| Testes Unitários (utils) | 1 | 1 | 100% |
| Testes Integração/Segurança | 6 | 0 | 0% |
| **TOTAL** | **26** | **3** | **~12%** |

---

## 3. Situação das ADRs

| ADR | Título | Status Oficial | Status no Código | Decisão Necessária |
|-----|--------|----------------|------------------|-------------------|
| **ADR-001** | Electron vs Tauri | ✅ **Accepted** | Electron 45.5.0 em uso | — |
| **ADR-002** | Phaser vs PixiJS | ✅ **Accepted** | Phaser 3.90.0 instalado | — |
| **ADR-003** | VN Custom Overlay | ✅ **Accepted** | `VNOverlay.tsx` implementado | — |
| **ADR-004** | Art Direction | ⚠️ **Proposed** | Não iniciado | Aguarda aprovação |
| **ADR-005** | Hermes Runs API | ⚠️ **Proposed** | **Bloqueia `HermesAdapter`** | Aguarda aprovação |
| **ADR-006** | Codex stdio JSONL | ⚠️ **Proposed** | **Bloqueia `CodexAdapter`** | Aguarda aprovação |
| **ADR-007** | Ollama vs LM Studio | ⚠️ **Proposed** | **Bloqueia `OllamaAdapter`/`LMStudioAdapter`** | Aguarda aprovação |
| **ADR-008** | Antigravity Pós-MVP | ⚠️ **Proposed** | Confirma exclusão | Aguarda aprovação |
| **ADR-009** | Adapter Architecture | ✅ **Accepted** | Contratos definidos em `shared/types/index.ts` | — |

> **Regra mantida:** ADRs 004-008 permanecem **Proposed** até aprovação explícita do responsável pelo projeto. Não altere seu status.

---

## 4. Atividades Desbloqueadas (Podem Iniciar Sem Aprovação de ADRs)

As seguintes atividades **podem iniciar imediatamente** pois não dependem de ADRs pendentes:

| Atividade | Componente | Dependência | Estimativa |
|-----------|------------|-------------|------------|
| 1. Criar `shared/types/agent-adapter.ts` (arquivo dedicado) | Types base | — | 0.5 dia |
| 2. Criar `shared/schemas/index.ts` (arquivo dedicado) | Zod schemas | Types base | 0.5 dia |
| 3. Criar `shared/utils/trace-context.ts` | Observabilidade | Types base | 0.5 dia |
| 4. Criar `shared/utils/path-validator.ts` (arquivo dedicado) | Security | Types base | 0.5 dia |
| 5. Implementar `AdapterRegistry` | Registry | Types base | 1 dia |
| 6. Implementar `AdapterHost` / `adapter-worker` (UtilityProcess) | Host | Registry | 1 dia |
| 7. Implementar `PermissionManager` | Security | Types base | 1 dia |
| 8. Implementar `PathValidator` (arquivo dedicado) | Security | Types base | 0.5 dia |
| 9. Implementar `SecretsManager` (DPAPI) | Security | Types base | 1 dia |
| 10. Implementar `ApprovalManager` | Security | PermissionManager | 1 dia |
| 11. Implementar `MockAdapter` | Testes | Types base | 0.5 dia |
| 12. Testes unitários Security/Registry/MockAdapter | Testes | Componentes acima | 1 dia |
| 13. Integração Registry + Host + Security + IPC básico | Integração | Todos acima | 1 dia |
| 14. IPC Handlers completos (substituir stubs) | IPC | AdapterRegistry | 1 dia |

**Total estimado para fundação desbloqueada:** ~10-11 dias

---

## 5. Atividades Bloqueadas (Dependem de Aprovação de ADRs)

| Componente | ADR Bloqueadora | Status ADR | Impacto se Não Aprovada |
|------------|-----------------|------------|-------------------------|
| `HermesAdapter` | ADR-005 (Hermes Runs API) | **Proposed** | **Bloqueia implementação completa** — define contrato de eventos, orquestração, approval flow |
| `CodexAdapter` | ADR-006 (Codex stdio) | **Proposed** | **Bloqueia implementação completa** — define transporte, handshake, protocolo JSON-RPC |
| `OllamaAdapter` | ADR-007 (Ollama Primário) | **Proposed** | **Bloqueia implementação completa** — define endpoint, capabilities, modelo de troca |
| `LMStudioAdapter` | ADR-007 | **Proposed** | Bloqueia implementação (fallback opcional) |
| Antigravity (qualquer código) | ADR-008 | **Proposed** | Confirma exclusão do MVP; evita esforço desperdiçado |

> **Regra mantida:** Nenhum código dos componentes acima deve ser escrito antes da aprovação explícita das ADRs correspondentes.

---

## 6. Inconsistências Encontradas

### 6.1 Documentação vs Código Real

| Documento | Afirmação | Realidade no Código | Severidade |
|-----------|-----------|---------------------|------------|
| `Sprint-01-Technical-Plan.md` | "`shared/types/agent-adapter.ts` — ✅ Pronto" | Arquivo **não existe** (types estão em `shared/types/index.ts`) | **Alta** |
| `Sprint-01-Technical-Plan.md` | "`AdapterRegistry` + auto-load — ✅ Pronto" | **Não existe** (`src/main/adapters/index.ts` ausente) | **Alta** |
| `Sprint-01-Technical-Plan.md` | "`AdapterHost` / `adapter-worker` — ✅ Pronto" | **Não existem** | **Alta** |
| `Sprint-01-Technical-Plan.md` | "`SecurityManager` completo — ✅ Pronto" | **Não implementado** (dirs vazios) | **Alta** |
| `Sprint-01-Technical-Plan.md` | "`MockAdapter` — ✅ Pronto" | **Não existe** | **Média** |
| `Agent-Integration-Architecture-Analysis.md` | "`AdapterRegistry` + auto-load — status: Planejado" | Correto (não implementado) | — |
| `Sprint-01-Technical-Plan.md` | "Electron 30+" / "Node 22 LTS" | Electron 45.5.0 / Node 24.22.3 | **Média** (desatualizado) |
| `Sprint-01-Technical-Plan.md` | "better-sqlite3 13.2.0 com prebuilds Node 22" | ✅ Correto (validado) | — |

### 6.2 ADRs vs Código

| ADR | Status Oficial | Código Reflete? | Observação |
|-----|----------------|-----------------|------------|
| ADR-001 (Electron) | Accepted | ✅ Electron 45.5.0 | Atualizado na Etapa A |
| ADR-002 (Phaser) | Accepted | ✅ Phaser 3.90.0 | Instalado |
| ADR-003 (VN Overlay) | Accepted | ✅ `VNOverlay.tsx` existe | Implementado |
| ADR-009 (Adapter Architecture) | Accepted | ✅ Contratos em `shared/types/index.ts` | Base sólida |
| ADR-005/006/007 | Proposed | ❌ Código bloqueado | Aguardam aprovação |

### 6.3 Documentação de Planejamento vs Realidade

| Documento | Problema |
|-----------|----------|
| `Sprint-01-Technical-Plan.md` | Classifica 11 componentes como "✅ Pronto" ou "Pronto" quando 8 não existem |
| `Sprint-01-Technical-Plan.md` | Referencia Electron 30+, Node 22 LTS — versões superadas |
| `Sprint-01-Technical-Plan.md` | Lista `AdapterHost`, `adapter-worker`, `SecurityManager` como "Pronto" quando não existem |
| `Agent-Integration-Architecture-Analysis.md` | Status mais preciso (marca como "Planejado" ou "Proposed") |

---

## 7. Recomendações para Iniciar a Sprint 1

### 7.1 Ação Imediata: Correção da Documentação
1. **Atualizar `Sprint-01-Technical-Plan.md`** — Corrigir status de todos os componentes para refletir realidade (Implementado vs Planejado vs Bloqueado)
2. **Atualizar versões** — Electron 45.5.0, Node 24.22.3, Phaser 3.90.0, ABI 127
3. **Remover referências a Electron 30+/Node 22** — Substituir por versões validadas

### 7.2 Sequência de Início Recomendada (Semana 1)

| Dia | Atividade | Responsável | Critério de Pronto |
|-----|-----------|-------------|---------------------|
| 1 | Criar `shared/types/agent-adapter.ts` (extrair de `shared/types/index.ts`) | Dev | Typecheck passa |
| 1 | Criar `shared/schemas/index.ts` (extrair de `shared/schemas/index.ts` — já existe, validar) | Dev | Zod schemas validam |
| 1 | Criar `shared/utils/trace-context.ts` (extrair de `utils/index.ts`) | Dev | TraceId propaga |
| 1 | Criar `shared/utils/path-validator.ts` (arquivo dedicado) | Dev | Path validation funciona |
| 2 | Implementar `AdapterRegistry` (`src/main/adapters/index.ts`) | Dev | Auto-load funciona |
| 2 | Implementar `AdapterHost` + `adapter-worker` | Dev | UtilityProcess spawns |
| 3 | Implementar `PermissionManager` | Dev | Allow/deny funciona |
| 3 | Implementar `PathValidator` (arquivo dedicado) | Dev | Bloqueia traversal |
| 4 | Implementar `SecretsManager` (DPAPI) | Dev | Encrypt/decrypt funciona |
| 4 | Implementar `ApprovalManager` | Dev | Toast + panel + timeout |
| 5 | Implementar `MockAdapter` | Dev | Testes passam |
| 5 | Testes unitários Security/Registry/MockAdapter | Dev | Coverage ≥ 90% core |
| 6 | Integração completa: Registry + Host + Security + IPC | Dev | Fundação funcional |

### 7.3 Critérios de Entrada para Semana 2 (Adapters)
- [ ] ADR-005 **Aprovada** → Iniciar `HermesAdapter`
- [ ] ADR-006 **Aprovada** → Iniciar `CodexAdapter`
- [ ] ADR-007 **Aprovada** → Iniciar `OllamaAdapter` (+ `LMStudioAdapter` se fallback confirmado)
- [ ] ADR-008 **Aprovada** → Confirmar exclusão Antigravity

### 7.4 Riscos de Cronograma

| Risco | Probabilidade | Impacto | Mitigação |
|-------|---------------|---------|-----------|
| ADRs 005/006/007 não aprovadas na Semana 1 | Alta | Bloqueia 3 adapters | Iniciar Semana 1 apenas com fundação; adapters aguardam |
| UtilityProcess debugging complexity | Média | Atraso depuração | VS Code multi-root debug + logs JSONL com traceId |
| Codex app-server crash | Média | Alto | Monitor `exit` + auto-restart + re-handshake |
| Troca de modelo Ollama lenta (2-5s) | Alta | Médio | Pre-carregar modelos; LM Studio fallback |

---

## 8. Checklist de Prontidão para Sprint 1

| Item | Status | Ação Necessária |
|------|--------|-----------------|
| Contratos base (`agent-adapter.ts`, schemas, trace-context, path-validator) | ❌ Parcial (em `shared/types/index.ts` e `utils/index.ts`) | Extrair para arquivos dedicados |
| `AdapterRegistry` + auto-load | ❌ Não existe | Implementar |
| `AdapterHost` / `adapter-worker` (UtilityProcess) | ❌ Não existe | Implementar |
| `SecurityManager` completo | ❌ Não existe | Implementar |
| `MockAdapter` | ❌ Não existe | Implementar |
| Testes unitários Security/Registry/MockAdapter | ❌ Não existem | Implementar |
| Integração Registry + Host + Security + IPC | ❌ Não integrado | Integrar |
| ADR-005 (Hermes Runs API) | ⚠️ Proposed | **Aguardando aprovação** |
| ADR-006 (Codex stdio) | ⚠️ Proposed | **Aguardando aprovação** |
| ADR-007 (Ollama/LM Studio) | ⚠️ Proposed | **Aguardando aprovação** |
| ADR-008 (Antigravity Pós-MVP) | ⚠️ Proposed | **Aguardando aprovação** |
| ADR-004 (Art Direction) | ⚠️ Proposed | **Aguardando aprovação** (não bloqueia código) |

---

## 9. Conclusão

**O projeto está pronto para iniciar a Semana 1 da Sprint 1 (Fundação) imediatamente.** A base de contratos (`shared/types/index.ts`, `shared/schemas/index.ts`, `shared/utils/index.ts`) já existe e é sólida (ADR-009 Accepted, ADR-001/002/003 Accepted).

**Bloqueio real:** Apenas os 3 adapters principais (`HermesAdapter`, `CodexAdapter`, `OllamaAdapter`) dependem de aprovação das ADRs 005, 006, 007. A fundação completa (Registry, UtilityProcess Host, SecurityManager, MockAdapter, Testes) pode ser construída **sem nenhuma aprovação adicional**.

**Próximo passo:** Aguardar decisão explícita do responsável do projeto sobre as 5 ADRs pendentes (004-008). Após aprovação das 005-007, a Semana 2 pode prosseguir com os adapters.

---

**Fim do Relatório**  
**Aguardando autorização explícita para prosseguir.**