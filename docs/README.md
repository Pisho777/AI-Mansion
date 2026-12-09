# AI MANSION — Documentação do Projeto

**Versão:** 1.0
**Última atualização:** 2026-11-24
**Status:** Fase 0 — Planejamento e Organização

---

## 📦 Release desktop 1.0.0

| Documento | Conteúdo |
| --- | --- |
| [Release/FINAL-STABILITY-REPORT.md](Release/FINAL-STABILITY-REPORT.md) | Validação da 1.0.0, limitações e bloqueios |
| [Release/GUIA-INSTALACAO.md](Release/GUIA-INSTALACAO.md) | Instalação, dados do usuário, desinstalação |
| [Release/GUIA-ATUALIZACAO.md](Release/GUIA-ATUALIZACAO.md) | Atualização automática e preservação de dados |
| [Release/GUIA-BACKUP-RESTAURACAO.md](Release/GUIA-BACKUP-RESTAURACAO.md) | Backup, restauração e exportação |
| [Release/GUIA-AGENTES.md](Release/GUIA-AGENTES.md) | Configuração dos agentes |
| [Release/GUIA-DIAGNOSTICO.md](Release/GUIA-DIAGNOSTICO.md) | Solução de problemas |
| [Release/GUIA-RELEASE.md](Release/GUIA-RELEASE.md) | Processo de release e assinatura |
| [arquitetura/ADR/011-desktop-release-packaging-updates.md](arquitetura/ADR/011-desktop-release-packaging-updates.md) | ADR-011 |

## 📋 Índice Navegável da Documentação

### 🎯 Planejamento e Escopo
| Documento | Descrição | Localização |
|-----------|-----------|-------------|
| **Phase 01-Planning.md** | **Documento Mestre** — Visão, 17 fases, RF/RNF, fluxos, regras, definição de conclusão | `docs/Planejamento/Phase 01-Planning.md` |
| **Phase 00-Detailed-Plan.md** | Plano detalhado de execução da Fase 0 (5 etapas) | `docs/Planejamento/Phase 00-Detailed-Plan.md` |
| **Documentacao-Inventario-Estrutura.md** | Inventário, estrutura proposta, convenções, rastreabilidade | `docs/Planejamento/Documentacao-Inventario-Estrutura.md` |
| **Goal 1.md** | Autorização e instruções para execução da Fase 0 | `docs/Planejamento/Goal 1.md` |

### 🏗️ Arquitetura e Decisões Técnicas
| Documento | Descrição | Localização |
|-----------|-----------|-------------|
| **ARCHITECTURE.md** | Visão arquitetural consolidada (pós-Fase 0, a criar) | `docs/arquitetura/ARCHITECTURE.md` |
| **ADR/** | Architecture Decision Records (uma por decisão) | `docs/arquitetura/ADR/` |
| **ADR/TEMPLATE.md** | Template padrão para ADRs | `docs/arquitetura/ADR/TEMPLATE.md` |
| **adapter-architecture.md** | Arquitetura de adaptadores de agentes (futuro) | `docs/arquitetura/adapter-architecture.md` |
| **ipc-protocol.md** | Protocolo de comunicação frontend↔backend (futuro) | `docs/arquitetura/ipc-protocol.md` |
| **data-model.md** | Modelo de dados/entidades (futuro) | `docs/arquitetura/data-model.md` |

### 🎨 Direção Artística e Assets
| Documento | Descrição | Localização |
|-----------|-----------|-------------|
| **ART_DIRECTION.md** | Guia de estilo, paleta, proporções, sprites (a criar) | `docs/arte/ART_DIRECTION.md` |
| **character-design-guide.md** | Especificação sprites/expressões/poses (futuro) | `docs/arte/character-design-guide.md` |
| **environment-design.md** | Cenários, tilesets, iluminação (futuro) | `docs/arte/environment-design.md` |
| **assets/** | Referências visuais (não assets finais) | `docs/arte/assets/` |

### 👥 Sistema de Personagens
| Documento | Descrição | Localização |
|-----------|-----------|-------------|
| **CHARACTERS.md** | Catálogo, template, campos obrigatórios (a criar) | `docs/personagens/CHARACTERS.md` |
| **templates/** | Templates de ficha de personagem (futuro) | `docs/personagens/templates/` |
| **registry/** | Registros individuais YAML/JSON (futuro) | `docs/personagens/registry/` |

### 🔌 Integrações de Agentes
| Documento | Descrição | Localização |
|-----------|-----------|-------------|
| **AGENT_INTEGRATION.md** | Visão geral + matriz de integrações (a criar) | `docs/integracoes/AGENT_INTEGRATION.md` |
| **hermes/** | Específica Hermes (plano, API, adapter) | `docs/integracoes/hermes/` |
| **codex/** | Específica Codex (plano, JSON-RPC, adapter) | `docs/integracoes/codex/` |
| **antigravity/** | Específica Antigravity (plano, CLI, adapter) | `docs/integracoes/antigravity/` |
| **local-llm/** | LLMs locais Ollama/LM Studio (plano, adapter) | `docs/integracoes/local-llm/` |
| **adapter-contract.md** | Contrato comum (interface) dos adaptadores | `docs/integracoes/adapter-contract.md` |

### ⚙️ Mecânicas do Mundo Virtual
| Documento | Descrição | Localização |
|-----------|-----------|-------------|
| **MECHANICS.md** | Estados, movimento, interações, rotinas (a criar) | `docs/mecanicas/MECHANICS.md` |
| **state-machine.md** | Máquina de estados operacional/comportamental | `docs/mecanicas/state-machine.md` |
| **navigation.md** | Pathfinding, waypoints, colisão | `docs/mecanicas/navigation.md` |
| **social-simulation.md** | Interações ambientais, pets, ciclos dia/noite | `docs/mecanicas/social-simulation.md` |

### 📋 Requisitos Formais
| Documento | Descrição | Localização |
|-----------|-----------|-------------|
| **REQUIREMENTS.md** | RF/RNF extraídos do Planning com IDs rastreáveis | `docs/requisitos/REQUIREMENTS.md` |
| **traceability.md** | Rastreabilidade req → código → teste (futuro) | `docs/requisitos/traceability.md` |
| **acceptance-criteria.md** | Critérios de aceite por requisito (futuro) | `docs/requisitos/acceptance-criteria.md` |

### 🔒 Segurança, Qualidade e Operacionalidade
| Documento | Descrição | Localização |
|-----------|-----------|-------------|
| **SECURITY_DESIGN.md** | Modelo permissões, sandbox, secrets, aprovação (a criar) | `docs/seguranca/SECURITY_DESIGN.md` |
| **AI-MANSION-AGENT-RULES.md** | Regras operacionais para agentes de IA (v1.0) | `docs/seguranca/AI-MANSION-AGENT-RULES.md` |
| **permissions-model.md** | Esquema detalhado permissões por agente (futuro) | `docs/seguranca/permissions-model.md` |
| **sandbox-strategy.md** | Análise e escolha de tecnologia sandbox (futuro) | `docs/seguranca/sandbox-strategy.md` |
| **observability.md** | Logs, métricas, tracing, alertas (futuro) | `docs/seguranca/observability.md` |
| **testing-strategy.md** | Pirâmide testes, CI, contratos (futuro) | `docs/seguranca/testing-strategy.md` |
| **performance-budget.md** | Metas FPS, RAM, CPU, VRAM (futuro) | `docs/seguranca/performance-budget.md` |
| **backup-recovery.md** | Estratégia backup/restore (futuro) | `docs/seguranca/backup-recovery.md` |

### 🔬 Pesquisa e Referências (Imutáveis)
| Documento | Descrição | Localização |
|-----------|-----------|-------------|
| **deep-research-report.md** | Relatório de pesquisa técnica (integrações, stack) | `docs/pesquisa/IA-Report/deep-research-report.md` |
| **estrutura-antiga.md** | Estrutura documental anterior (arquivada) | `docs/pesquisa/estrutura-antiga.md` |
| **visual-references/** | Referências visuais coletadas (futuro) | `docs/pesquisa/visual-references/` |
| **agent-integrations/** | Docs oficiais salvos de integrações (futuro) | `docs/pesquisa/agent-integrations/` |
| **technology-evaluation/** | Avaliações de libs/ferramentas (futuro) | `docs/pesquisa/technology-evaluation/` |

### 📚 Guias Práticos
| Documento | Descrição | Localização |
|-----------|-----------|-------------|
| **development-setup.md** | Setup ambiente dev reproduzível (futuro) | `docs/guias/development-setup.md` |
| **contributor-guide.md** | Como contribuir (futuro) | `docs/guias/contributor-guide.md` |
| **agent-onboarding.md** | Como adicionar novo agente (futuro) | `docs/guias/agent-onboarding.md` |
| **character-creation.md** | Como criar nova waifu (futuro) | `docs/guias/character-creation.md` |
| **deployment.md** | Build, instalador, release (futuro) | `docs/guias/deployment.md` |

---

## 📁 Estrutura de Pastas Completa

```
docs/
├── README.md                          ← ESTE ARQUIVO
├── planejamento/
│   ├── Phase 00-Detailed-Plan.md
│   ├── Phase 01-Planning.md           ← DOCUMENTO MESTRE
│   ├── Documentacao-Inventario-Estrutura.md
│   ├── Goal 1.md
│   └── Assets/
├── arquitetura/
│   ├── ARCHITECTURE.md                (a criar)
│   ├── ADR/
│   │   ├── TEMPLATE.md
│   │   └── 001-*.md                   (futuras ADRs)
│   ├── adapter-architecture.md        (futuro)
│   ├── ipc-protocol.md                (futuro)
│   └── data-model.md                  (futuro)
├── arte/
│   ├── ART_DIRECTION.md               (a criar)
│   ├── character-design-guide.md      (futuro)
│   ├── environment-design.md          (futuro)
│   └── assets/                        (referências visuais)
├── personagens/
│   ├── CHARACTERS.md                  (a criar)
│   ├── templates/                     (futuro)
│   └── registry/                      (futuro)
├── integracoes/
│   ├── AGENT_INTEGRATION.md           (a criar)
│   ├── adapter-contract.md            (futuro)
│   ├── hermes/
│   │   ├── integration-plan.md        (futuro)
│   │   ├── api-reference.md           (futuro)
│   │   └── adapter-spec.md            (futuro)
│   ├── codex/
│   │   ├── integration-plan.md        (futuro)
│   │   ├── jsonrpc-schema.md          (futuro)
│   │   └── adapter-spec.md            (futuro)
│   ├── antigravity/
│   │   ├── integration-plan.md        (futuro)
│   │   ├── cli-reference.md           (futuro)
│   │   └── adapter-spec.md            (futuro)
│   └── local-llm/
│       ├── integration-plan.md        (futuro)
│       ├── ollama-reference.md        (futuro)
│       └── adapter-spec.md            (futuro)
├── mecanicas/
│   ├── MECHANICS.md                   (a criar)
│   ├── state-machine.md               (futuro)
│   ├── navigation.md                  (futuro)
│   └── social-simulation.md           (futuro)
├── requisitos/
│   ├── REQUIREMENTS.md                (a criar)
│   ├── traceability.md                (futuro)
│   └── acceptance-criteria.md         (futuro)
├── seguranca/
│   ├── SECURITY_DESIGN.md             (a criar)
│   ├── AI-MANSION-AGENT-RULES.md
│   ├── permissions-model.md           (futuro)
│   ├── sandbox-strategy.md            (futuro)
│   ├── observability.md               (futuro)
│   ├── testing-strategy.md            (futuro)
│   ├── performance-budget.md          (futuro)
│   └── backup-recovery.md             (futuro)
├── pesquisa/
│   ├── IA-Report/
│   │   └── deep-research-report.md
│   ├── estrutura-antiga.md            (arquivado)
│   ├── visual-references/             (futuro)
│   ├── agent-integrations/            (futuro)
│   └── technology-evaluation/         (futuro)
└── guias/
    ├── development-setup.md           (futuro)
    ├── contributor-guide.md           (futuro)
    ├── agent-onboarding.md            (futuro)
    ├── character-creation.md          (futuro)
    └── deployment.md                  (futuro)
```

---

## 📝 Convenções Documentais

| Aspecto | Convenção |
|---------|-----------|
| **Formato** | Markdown (.md) |
| **Encoding** | UTF-8 |
| **Line endings** | LF |
| **Idioma** | Português (BR) — specs técnicas em inglês se padrão da indústria |
| **Nomenclatura** | `UPPER_CASE.md` para docs principais; `kebab-case.md` para specs/ADRs/guias |
| **Frontmatter sugerido** | `title`, `version`, `status` (draft/review/approved/deprecated), `last-updated`, `owner` |
| **Links internos** | Relativos (`../arquitetura/ADR/001-...md`) |
| **Diagramas** | Mermaid.js (renderiza no GitHub) |
| **Versionamento** | Git — docs versionados junto com código |

---

## 🔗 Rastreabilidade Rápida (Planning Doc §3.1 → Documento)

| Item Planning §3.1 | Documento Correspondente | Status |
|--------------------|--------------------------|--------|
| README.md | `README.md` (raiz do repo) + `docs/README.md` | 🔄 Em andamento |
| MASTER-SCOPE.md | `docs/Planejamento/Phase 01-Planning.md` | ✅ Existe |
| CHANGELOG.md | `CHANGELOG.md` (raiz do repo) | ❌ A criar |
| Documento de arquitetura | `docs/arquitetura/ARCHITECTURE.md` | ❌ A criar (pós-Fase 0) |
| Documento de direção artística | `docs/arte/ART_DIRECTION.md` | ❌ A criar |
| Documento de personagens | `docs/personagens/CHARACTERS.md` | ❌ A criar |
| Documento de integração de agentes | `docs/integracoes/AGENT_INTEGRATION.md` | ❌ A criar |
| Documento de mecânicas | `docs/mecanicas/MECHANICS.md` | ❌ A criar |
| Documento de requisitos | `docs/requisitos/REQUIREMENTS.md` | 🔄 Em andamento |
| Roadmap | `docs/Planejamento/Phase 01-Planning.md` (§19-20) | ✅ Existe |
| Registro de decisões (ADR) | `docs/arquitetura/ADR/` | 🔄 Template em andamento |

---

## 🚀 Como Navegar

1. **Comece pelo documento mestre:** `docs/Planejamento/Phase 01-Planning.md`
2. **Entenda o plano da Fase 0:** `docs/Planejamento/Phase 00-Detailed-Plan.md`
3. **Consulte este índice** para encontrar qualquer documento
4. **ADRs** documentam decisões arquiteturais aprovadas
5. **Pesquisa** em `docs/pesquisa/` é imutável — apenas referência histórica

---

**Próximas atualizações:** Este índice será atualizado conforme novos documentos forem criados durante a Fase 0 e fases subsequentes.