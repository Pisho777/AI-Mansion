# INVENTÁRIO E ESTRUTURA DOCUMENTAL DEFINITIVA — AI MANSION

**Versão:** 1.0
**Data:** 2026-11-24
**Status:** Proposta para aprovação
**Etapa:** 0.1 — Organização e Auditoria Documental

---

## 1. INVENTÁRIO DA DOCUMENTAÇÃO EXISTENTE

| Caminho | Tipo | Tamanho | Descrição | Status | Ação Recomendada |
|---------|------|---------|-----------|--------|------------------|
| `docs/Planejamento/Phase 01-Planning.md` | **Escopo/Roadmap Mestre** | 37 KB | Documento principal: visão, 17 fases, RF/RNF, fluxos, regras. **Referência principal do projeto.** | ✅ Atual, completo | **Manter intocado** como fonte de verdade |
| `docs/IA-Report/deep-research-report.md` | **Pesquisa Técnica** | 28 KB | Análise de integrações (Hermes, Codex, Antigravity, Ollama), arquitetura recomendada, MVP, stack, licenças. | ✅ Atual (2026) | **Manter** como referência de pesquisa; não é decisório |
| `docs/Planejamento/Estrutura.md` | **Proposta de Estrutura Antiga** | 603 B | Estrutura de docs proposta anteriormente (01-VISION.md a 09-ROADMAP.md + research/ + decisions/ADR/) | ⚠️ Parcialmente defasada | **Arquivar** como referência histórica; substituir por nova estrutura |
| `docs/Planejamento/Phase 00-Detailed-Plan.md` | **Plano Detalhado Fase 0** | 16 KB | Este documento — plano granular das 5 etapas da Fase 0 | ✅ Recém-criado | **Manter** como registro do planejamento da Fase 0 |
| `docs/Planejamento/Assets/image.png` | Asset visual | — | Imagem "Maid" referenciada no Planning Doc | ✅ Usado | Manter em `assets/` futuro |
| `docs/Planejamento/Assets/image-1.png` | Asset visual | — | Imagem "MANSION" referenciada no Planning Doc | ✅ Usado | Manter em `assets/` futuro |

**Total: 6 arquivos (4 .md + 2 assets)**

---

## 2. ANÁLISE DE LACUNAS E REDUNDÂNCIAS

### Documentos FALTANTES (conforme Planning §3.1 + Pré-Fase 0)

| Documento (Planning §3.1) | Documento (Pré-Fase 0) | Status | Onde será criado |
|---------------------------|------------------------|--------|------------------|
| README.md | — | ❌ Ausente | Raiz do repo (não em `docs/`) |
| MASTER-SCOPE.md | — | ✅ Existe como `Phase 01-Planning.md` | — (referenciar) |
| CHANGELOG.md | — | ❌ Ausente | Raiz do repo |
| Documento de arquitetura | ARCHITECTURE.md | ❌ Ausente | `docs/arquitetura/ARCHITECTURE.md` |
| Documento de direção artística | ART_DIRECTION.md | ❌ Ausente | `docs/arte/ART_DIRECTION.md` |
| Documento de personagens | CHARACTERS.md | ❌ Ausente | `docs/personagens/CHARACTERS.md` |
| Documento de integração de agentes | AGENT_INTEGRATION.md | ❌ Ausente | `docs/integracoes/AGENT_INTEGRATION.md` |
| Documento de mecânicas | MECHANICS.md | ❌ Ausente | `docs/mecanicas/MECHANICS.md` |
| Documento de requisitos | REQUIREMENTS.md | ❌ Ausente | `docs/requisitos/REQUIREMENTS.md` |
| Roadmap | ROADMAP.md | ✅ Existe no Planning | — (extrair/sincronizar) |
| Registro de decisões (ADR) | ADR/ | ❌ Ausente | `docs/adr/` |
| — | REQUIREMENTS.md (RF/RNF extraídos) | ❌ Ausente | `docs/requisitos/REQUIREMENTS.md` |
| — | SECURITY_DESIGN.md | ❌ Ausente | `docs/seguranca/SECURITY_DESIGN.md` |
| — | Inventário/Mapa da documentação | ❌ Ausente | `docs/README.md` |

### Redundâncias EVITADAS
- **Não criar** `MASTER-SCOPE.md` separado — `Phase 01-Planning.md` já cumpre esse papel
- **Não duplicar** RF/RNF em arquivo separado sem necessidade — extrair apenas se facilitar consulta
- **Não criar** `ROADMAP.md` separado — roadmap está no Planning; manter sincronizado
- **Não mover** `deep-research-report.md` — permanece em `IA-Report/` como pesquisa imutável

---

## 3. ESTRUTURA DOCUMENTAL DEFINITIVA PROPOSTA

```
D:/Github/AI MANSION/
├── README.md                    # Visão geral, quickstart, links para docs/
├── CHANGELOG.md                 # Histórico de versões (Keep a Changelog format)
├── MASTER-SCOPE.md              # Symlink ou cópia de Phase 01-Planning.md (decisão pendente)
│
├── docs/
│   ├── README.md                # 📍 ÍNDICE/MAPA DA DOCUMENTAÇÃO (novo)
│   │
│   ├── planejamento/            # Planejamento de fases e roadmap
│   │   ├── Phase 00-Detailed-Plan.md     # Este arquivo (Fase 0)
│   │   ├── Phase 01-Planning.md          # Escopo mestre (referência principal)
│   │   ├── Phase 01-Final-Report.md      # Relatório final Fase 0 (futuro)
│   │   └── Phase XX-*.md                 # Relatórios futuras fases
│   │
│   ├── arquitetura/             # Decisões e especificação técnica
│   │   ├── ARCHITECTURE.md              # Visão arquitetural consolidada (pós-Fase 0)
│   │   ├── ADR/                         # Architecture Decision Records
│   │   │   ├── TEMPLATE.md              # Template de ADR
│   │   │   ├── 001-electron-vs-tauri.md # Exemplo
│   │   │   ├── 002-phaser-vs-pixijs.md  # Exemplo
│   │   │   └── ...                      # Uma por decisão
│   │   ├── ipc-protocol.md              # Protocolo frontend↔backend (futuro)
│   │   ├── adapter-architecture.md      # Arquitetura de adaptadores (futuro)
│   │   └── data-model.md                # Modelo de dados/entidades (futuro)
│   │
│   ├── arte/                    # Direção artística e assets
│   │   ├── ART_DIRECTION.md             # Guia de estilo, paleta, proporções
│   │   ├── character-design-guide.md    # Especificação sprites/expressões
│   │   ├── environment-design.md        # Cenários, tilesets, iluminação
│   │   └── assets/                      # Referências visuais (não assets finais)
│   │
│   ├── personagens/             # Sistema de personagens/waifus
│   │   ├── CHARACTERS.md                # Catálogo, template, campos
│   │   ├── templates/                   # Templates de ficha de personagem
│   │   └── registry/                    # Registros individuais (YAML/JSON)
│   │
│   ├── integracoes/             # Integrações com agentes externos
│   │   ├── AGENT_INTEGRATION.md         # Visão geral + matriz
│   │   ├── hermes/                      # Específica Hermes
│   │   │   ├── integration-plan.md      # Plano de validação (Etapa 0.3)
│   │   │   ├── api-reference.md         # Endpoints, eventos, schemas
│   │   │   └── adapter-spec.md          # Spec do adaptador
│   │   ├── codex/
│   │   │   ├── integration-plan.md
│   │   │   ├── jsonrpc-schema.md
│   │   │   └── adapter-spec.md
│   │   ├── antigravity/
│   │   │   ├── integration-plan.md
│   │   │   ├── cli-reference.md
│   │   │   └── adapter-spec.md
│   │   ├── local-llm/
│   │   │   ├── integration-plan.md
│   │   │   ├── ollama-reference.md
│   │   │   └── adapter-spec.md
│   │   └── adapter-contract.md          # Contrato comum (interface) dos adaptadores
│   │
│   ├── mecanicas/               # Mecânicas de jogo/mundo
│   │   ├── MECHANICS.md                 # Estados, movimento, interações, rotinas
│   │   ├── state-machine.md             # Máquina de estados operacional/comportamental
│   │   ├── navigation.md                # Pathfinding, waypoints, colisão
│   │   └── social-simulation.md         # Interações ambientais, pets, ciclos
│   │
│   ├── requisitos/              # Requisitos formais
│   │   ├── REQUIREMENTS.md              # RF/RNF extraídos + critérios de aceite
│   │   ├── traceability.md              # Rastreabilidade req → código → teste
│   │   └── acceptance-criteria.md       # Critérios por requisito
│   │
│   ├── seguranca/               # Segurança, qualidade, operacionalidade
│   │   ├── SECURITY_DESIGN.md           # Modelo permissões, sandbox, secrets, aprovação
│   │   ├── permissions-model.md         # Esquema detalhado permissões por agente
│   │   ├── sandbox-strategy.md          # Análise e escolha de tecnologia
│   │   ├── observability.md             # Logs, métricas, tracing, alertas
│   │   ├── testing-strategy.md          # Pirâmide testes, CI, contratos
│   │   ├── performance-budget.md        # Metas FPS, RAM, CPU, VRAM
│   │   └── backup-recovery.md           # Estratégia backup/restore
│   │
│   ├── pesquisa/                # Pesquisas imutáveis (referência histórica)
│   │   ├── IA-Report/
│   │   │   └── deep-research-report.md  # Já existe
│   │   ├── visual-references/           # (futuro) referências visuais coletadas
│   │   ├── agent-integrations/          # (futuro) docs oficiais salvos
│   │   └── technology-evaluation/       # (futuro) evals de libs/ferramentas
│   │
│   └── guias/                   # Guias práticos para desenvolvedores/usuários
│       ├── development-setup.md         # Setup ambiente dev
│       ├── contributor-guide.md         # Como contribuir
│       ├── agent-onboarding.md          # Como adicionar novo agente
│       ├── character-creation.md        # Como criar nova waifu
│       └── deployment.md                # Build, instalador, release
│
├── assets/                      # Assets finais do jogo (gitignored ou LFS)
│   ├── sprites/
│   ├── tilesets/
│   ├── audio/
│   ├── fonts/
│   └── ui/
│
└── src/                         # Código-fonte (Fase 1+)
    ├── main/
    └── renderer/
```

---

## 4. CONVENÇÕES DOCUMENTAIS

| Aspecto | Convenção |
|---------|-----------|
| **Formato** | Markdown (.md) com frontmatter YAML opcional |
| **Encoding** | UTF-8 |
| **Line endings** | LF (configurado via `.gitattributes`) |
| **Idioma** | Português (BR) — exceto specs técnicas (ADRs, schemas) em inglês se padrão da indústria |
| **Nomenclatura arquivos** | `UPPER_CASE.md` para docs principais; `kebab-case.md` para specs/ADRs/guias |
| **Versionamento** | Docs em `docs/` versionados no Git junto com código; `CHANGELOG.md` na raiz registra mudanças relevantes |
| **Frontmatter sugerido** | `title`, `version`, `status` (draft/review/approved/deprecated), `last-updated`, `owner` |
| **Links internos** | Relativos (`../arquitetura/ADR/001-...md`) — funcionam no GitHub e local |
| **Diagramas** | Mermaid.js (renderiza no GitHub) — preferir sobre imagens |
| **Assets visuais** | Em `docs/arte/assets/` (referências) ou `assets/` (finais); não commitar binários grandes sem LFS |

---

## 5. MAPA DE RASTREABILIDADE (DOCUMENTO → FASE → CRITÉRIO)

| Documento | Fase de Criação | Critério de Conclusão | Dependências |
|-----------|-----------------|----------------------|--------------|
| `docs/README.md` | 0.1 | Índice navegável de toda `docs/` | Estrutura definida |
| `docs/arquitetura/ADR/TEMPLATE.md` | 0.1 | Template com campos obrigatórios | — |
| `docs/requisitos/REQUIREMENTS.md` | 0.1 | RF/RNF do Planning extraídos com IDs rastreáveis | Planning Doc |
| `docs/integracoes/AGENT_INTEGRATION.md` | 0.3 | Matriz + links para planos por agente | Etapas 0.2, 0.3 |
| `docs/arquitetura/ARCHITECTURE.md` | 0.5 | Consolida ADRs aprovadas + diagramas | Etapa 0.2 concluída |
| `docs/seguranca/SECURITY_DESIGN.md` | 0.4 | Especificação implementável baseline | Etapa 0.2 (stack decidida) |
| `docs/arte/ART_DIRECTION.md` | Pós-Fase 0 | Guia completo com paleta, proporções, exemplos | — |
| `docs/personagens/CHARACTERS.md` | Fase 4 | Template + catálogo inicial | Fase 3 (engine pronta) |
| `docs/mecanicas/MECHANICS.md` | Fase 3/5 | Estados, transições, pathfinding documentados | Fase 3 (engine) |
| `docs/guias/development-setup.md` | Fase 1 | Setup reproduzível em máquina limpa | Fase 1 (repo estruturado) |

---

## 6. AÇÕES IMEDIATAS (ETAPA 0.1 — CONCLUSÃO)

| Ação | Arquivo | Status |
|------|---------|--------|
| Criar `docs/README.md` (índice da documentação) | `docs/README.md` | ⏳ Pendente |
| Criar `docs/arquitetura/ADR/TEMPLATE.md` | `docs/arquitetura/ADR/TEMPLATE.md` | ⏳ Pendente |
| Criar `docs/requisitos/REQUIREMENTS.md` (extrair RF/RNF do Planning) | `docs/requisitos/REQUIREMENTS.md` | ⏳ Pendente |
| Mover assets visuais para `docs/arte/assets/` (ou manter em Planning/Assets) | `docs/arte/assets/` | ⏳ Pendente |
| Arquivar `docs/Planejamento/Estrutura.md` como `docs/pesquisa/estrutura-antiga.md` | `docs/pesquisa/estrutura-antiga.md` | ⏳ Pendente |
| Atualizar este inventário como registro de auditoria | `docs/Planejamento/Phase 00-Detailed-Plan.md` (seção 7) | ✅ Feito |

---

## 7. REGISTRO DE AUDITORIA (ESTE DOCUMENTO)

**Criado em:** 2026-11-24
**Parte da:** Etapa 0.1 — Organização e Auditoria Documental
**Próxima etapa:** 0.2 — Análises Comparativas de Decisões Arquiteturais (após aprovação desta estrutura)

**Decisões que dependem da sua aprovação:**
1. ✅ Estrutura de pastas `docs/` proposta acima
2. ✅ Convenções documentais
3. ✅ Lista de documentos a criar (e não criar) na Fase 0
4. ❓ `MASTER-SCOPE.md` na raiz: symlink para `Phase 01-Planning.md` ou cópia? (recomendo symlink/cópia apenas para descoberta; conteúdo único no Planning)
5. ❓ `docs/pesquisa/`: manter `IA-Report/` como subpasta ou achatar? (recomendo manter `IA-Report/` para isolar pesquisa imutável)

**Pendências:**
- Aguardar validação da estrutura antes de criar arquivos
- Após aprovação, executar criações em lote (Atividade 0.1.4)

---

**Fim do Inventário e Estrutura Documental Definitiva.**