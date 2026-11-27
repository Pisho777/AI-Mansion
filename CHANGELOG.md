# Changelog — AI MANSION

Todas as mudanças notáveis neste projeto serão documentadas neste arquivo.

O formato é baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.0.0/),
e este projeto adere a [Versionamento Semântico](https://semver.org/lang/pt-BR/).

---

## [Não lançado] - Fase 1 — Fundação do Projeto (Etapas A e B)

### Adicionado
- Estrutura inicial de código em `src/main/`, `src/renderer/` e `src/shared/`
- Configurações de TypeScript (`tsconfig*.json`), Vite (`vite.config.ts`), Vitest (`vitest.config.ts`), ESLint (`.eslintrc.cjs`), Prettier (`.prettierrc`), Husky (`.husky/pre-commit`) e CI (`.github/workflows/ci.yml`)
- Testes unitários iniciais em `src/shared/__tests__/utils.test.ts` (19 testes)
- Relatório de auditoria da Etapa B em `docs/Planejamento/Phase 01-Stage B-Audit-Report.md`
- Relatório de resolução pré-commit (Etapa B.1) em `docs/Planejamento/Phase 01-Stage B1-Resolution-Report.md`
- Script diagnóstico SQLite movido para `scripts/diagnostics/test-electron-sqlite.js`
- Plano de desenvolvimento paralelo organizado em `docs/Planejamento/Parallel-Development-Plan.md`

### Modificado
- Atualizado `electron` para `45.5.0` (Node `24.22.3`, N-API `10`) para compatibilidade nativa com `better-sqlite3@13.2.0`
- Atualizado CI para `NODE_VERSION: '24.x'` e gatilhos nas branches `master` e `develop`
- Estabilizados scripts de `typecheck`, `lint`, `format:check`, `test` e `build` (saída corrigida para `dist/main` e `dist/renderer`)
- Atualizado `.gitignore` para ignorar arquivos de backup (`*.backup`, `*.bak`), `.turbo/` e relatórios do Playwright

---

## [Não lançado] - Fase 0 — Planejamento e Organização

### Adicionado
- Documento mestre do projeto: `docs/Planejamento/Phase 01-Planning.md` (v1.0)
- Relatório de pesquisa técnica: `docs/IA-Report/deep-research-report.md`
- Plano detalhado da Fase 0: `docs/Planejamento/Phase 00-Detailed-Plan.md`
- Inventário e estrutura documental: `docs/Planejamento/Documentacao-Inventario-Estrutura.md`
- Regras operacionais para agentes: `docs/seguranca/AI-MANSION-AGENT-RULES.md` (v1.0)
- Índice da documentação: `docs/README.md`
- Template de ADR: `docs/arquitetura/ADR/TEMPLATE.md`
- Requisitos formais (RF/RNF): `docs/requisitos/REQUIREMENTS.md`
- Autorização Fase 0: `docs/Planejamento/Goal 1.md`

### Arquivado
- Estrutura documental antiga movida para `docs/pesquisa/estrutura-antiga.md`

### Infraestrutura
- Repositório Git inicializado em `D:\Github\AI MANSION`
- Referência My Virtual Office clonada em `D:\Github\AI MANSION\Referencia\my-virtual-office`

---

## [0.0.0] - 2026-11-24 — Inicialização do Projeto

### Adicionado
- Criação do diretório do projeto `D:\Github\AI MANSION`
- Documentos iniciais de visão e planejamento
- Configuração inicial do Git

---

## Guia de Formato

### Tipos de Mudança
- `Adicionado` — Novas funcionalidades
- `Modificado` — Mudanças em funcionalidades existentes
- `Removido` — Funcionalidades removidas
- `Corrigido` — Correções de bugs
- `Segurança` — Correções de vulnerabilidades
- `Arquivado` — Documentos/code movidos para referência histórica
- `Infraestrutura` — Mudanças em build, CI, tooling, docs

### Versionamento
- **MAJOR** — Mudanças incompatíveis de API/arquitetura
- **MINOR** — Funcionalidades compatíveis
- **PATCH** — Correções compatíveis

### Convenções de Entrada
- Iniciar com verbo no imperativo: "Adicionado", "Corrigido", "Modificado"
- Referenciar issue/PR quando aplicável: `(#123)`
- Agrupar por tipo de mudança
- Data no formato ISO 8601: YYYY-MM-DD