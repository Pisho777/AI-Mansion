# AI MANSION

> Uma aplicação desktop Windows que representa visualmente um ecossistema de agentes de inteligência artificial por meio de uma mansão virtual habitada por personagens femininas (waifus).

[![Fase](https://img.shields.io/badge/Fase-1%20Funda%C3%A7%C3%A3o-yellow)](docs/Planejamento/Phase%2001-Planning.md)
[![Licença](https://img.shields.io/badge/Licença-Propriedade%20Privada-red)]()
[![Plataforma](https://img.shields.io/badge/Plataforma-Windows%2010%2F11-lightgrey)]()
[![Documentação](https://img.shields.io/badge/Docs-docs%2FREADME.md-green)](docs/README.md)

---

## 🎯 Visão Geral

O **AI MANSION** é uma central visual de agentes de IA apresentada como uma mansão 2D/isométrica em pixel art. Cada personagem (waifu) representa um **agente real** — Hermes, Codex, Antigravity, LLMs locais — com identidade, personalidade, modelo, ferramentas, memória e estado operacional próprios.

**Princípio fundamental:** *"Cada personagem é uma representação visual de um agente real, e cada atividade operacional deve possuir correspondência técnica verificável."*

### O que NÃO é
- ❌ Um chatbot com avatar
- ❌ Um fork/porte do My Virtual Office
- ❌ Uma simulação puramente visual sem backend real

### O que É
- ✅ Mansão navegável com personagens animadas (Camada A: Mundo 2D)
- ✅ Interface Visual Novel por personagem (Camada B: Diálogo individual)
- ✅ Integração real com Hermes, Codex, Antigravity, Ollama/LM Studio
- ✅ Orquestração: Hermes (maid-chefe) supervisiona outros agentes
- ✅ Segurança: permissões por agente, sandbox, aprovação humana
- ✅ Execução local prioritária, sem APIs pagas obrigatórias

---

## 🏗️ Arquitetura (Planejada — Fase 0)

```
┌─────────────────────────────────────────────────────────────┐
│                    AI MANSION (Electron/Tauri)              │
├─────────────────────────────────────────────────────────────┤
│  Frontend (Renderer)          │  Backend (Main Process)     │
│  ├─ Phaser/PixiJS (Mundo 2D)  │  ├─ Orquestrador (Node/TS)  │
│  ├─ HTML/CSS Overlay (VN)     │  ├─ Adaptadores de Agentes  │
│  └─ UI Panels (Dashboard)     │  │   ├─ Hermes (HTTP+SSE)    │
│                               │  │   ├─ Codex (JSON-RPC)     │
│                               │  │   ├─ Antigravity (CLI)    │
│                               │  │   └─ Local LLM (OpenAI)   │
│                               │  ├─ Persistência (SQLite)    │
│                               │  ├─ Segurança (Permissões)   │
│                               │  └─ Eventos (IPC/WebSocket)  │
└─────────────────────────────────────────────────────────────┘
```

**Stack Base (Fase 1 — ADRs 001, 002, 003 e 009 aprovadas; ADRs 004–008 em `proposed`):**
- **Desktop:** Electron `45.5.0` (Node `24.22.3`, N-API `10`)
- **Engine 2D:** Phaser `3.90.0`
- **Overlay UI / VN:** React `18.3.1` + HTML/CSS + Vite `5.4.21`
- **Linguagem:** TypeScript `5.7.3` (`main`, `renderer`, `shared`)
- **Banco local:** `better-sqlite3` `13.2.0`
- **Testes e Qualidade:** Vitest `1.6.1`, ESLint `8.57.1`, Prettier

---

## 📋 Fases do Projeto

| Fase | Objetivo | Status |
|------|----------|--------|
| **0** | Planejamento e Organização | ✅ Concluída (ADRs 004–008 pendentes) |
| **1** | Fundação do Projeto (repo, CI, estrutura) | 🔄 **Em andamento** |
| 2 | Estrutura da Aplicação Desktop | ⏳ Pendente |
| 3 | Engine e Mundo Virtual (mansão navegável) | ⏳ Pendente |
| 4 | Sistema de Personagens | ⏳ Pendente |
| 5 | Movimentação e Vida Autônoma | ⏳ Pendente |
| 6 | Visual Novel e Interface de Conversa | ⏳ Pendente |
| 7 | Infraestrutura de Agentes e Modelos | ⏳ Pendente |
| 8 | Integrações Externas (Hermes, Codex, Antigravity) | ⏳ Pendente |
| 9 | Sistema de Orquestração (Hermes supervisora) | ⏳ Pendente |
| 10 | Eventos e Status em Tempo Real | ⏳ Pendente |
| 11 | Interações Ambientais e Mecânicas | ⏳ Pendente |
| 12 | Central de Comando do Master | ⏳ Pendente |
| 13 | Memória, Histórico e Personalização | ⏳ Pendente |
| 14 | Segurança e Confiabilidade | ⏳ Pendente |
| 15 | Desempenho e Otimização | ⏳ Pendente |
| 16 | Testes, Validação e Experiência Final | ⏳ Pendente |
| 17 | Lançamento e Evolução | ⏳ Pendente |

> Detalhes completos: [`docs/Planejamento/Phase 01-Planning.md`](docs/Planejamento/Phase%2001-Planning.md)

---

## 📚 Documentação

| Documento | Descrição |
|-----------|-----------|
| [`docs/README.md`](docs/README.md) | **Índice navegável** de toda a documentação |
| [`docs/Planejamento/Phase 01-Planning.md`](docs/Planejamento/Phase%2001-Planning.md) | **Documento Mestre** — visão, 17 fases, RF/RNF, regras |
| [`docs/Planejamento/Phase 00-Detailed-Plan.md`](docs/Planejamento/Phase%2000-Detailed-Plan.md) | Plano detalhado de execução da Fase 0 |
| [`docs/requisitos/REQUIREMENTS.md`](docs/requisitos/REQUIREMENTS.md) | 20 RF + 12 RNF extraídos e rastreáveis |
| [`docs/arquitetura/ADR/TEMPLATE.md`](docs/arquitetura/ADR/TEMPLATE.md) | Template para Architecture Decision Records |
| [`docs/seguranca/AI-MANSION-AGENT-RULES.md`](docs/seguranca/AI-MANSION-AGENT-RULES.md) | Regras operacionais vinculantes para agentes |
| [`docs/IA-Report/deep-research-report.md`](docs/IA-Report/deep-research-report.md) | Relatório de pesquisa técnica (referência histórica) |
| [`CHANGELOG.md`](CHANGELOG.md) | Histórico de mudanças (Keep a Changelog) |

---

## 🔬 Referência de Estudo

**My Virtual Office** — `D:\Github\AI MANSION\Referencia\my-virtual-office`

> ⚠️ **Exclusivamente referência de estudo.** Não copiamos, não fazemos fork funcional, não portamos código. Analisamos conceitos, arquitetura, limitações para desenvolver solução própria.

---

## 🚀 Estrutura e Comandos (Fase 1)

O código-fonte está organizado em:
- `src/main/` — Processo principal Electron (`index.ts`, `preload.ts`)
- `src/renderer/` — Frontend Phaser 3 + React (`main.tsx`, `App.tsx`, `components/`, `styles/`)
- `src/shared/` — Tipos, schemas Zod, constantes, utilitários e testes unitários

Comandos principais:
```bash
npm run typecheck     # Verifica TypeScript (shared, main, renderer)
npm run lint          # Executa ESLint (--max-warnings 0)
npm run format:check  # Verifica formatação Prettier
npm test              # Executa testes unitários (Vitest)
npm run build         # Compila dist/main e dist/renderer
npm run dev           # Inicia ambiente de desenvolvimento
```

Ao contribuir:
1. Siga as [`docs/seguranca/AI-MANSION-AGENT-RULES.md`](docs/seguranca/AI-MANSION-AGENT-RULES.md)
2. Consulte as ADRs em [`docs/arquitetura/ADR/`](docs/arquitetura/ADR/) para decisões aprovadas e pendentes

---

## 📄 Licença

**Proprietário / Uso Pessoal.** Este projeto não é open source neste momento.

O repositório de referência **My Virtual Office** é licenciado sob **AGPL-3.0-or-later**. Nosso uso é exclusivamente para estudo — não copiamos código.

---

## 👤 Autor

**Pisho** — Systems Development Technician, Software Engineering Student

- Projeto: `D:\Github\AI MANSION`
- Hermes: `F:\Hermes` (profile Home1)
- Gest-Baby (outro projeto): `D:\Gestbaby\Gest\Gest-Baby`

---

**Última atualização:** 2026-11-27 | **Fase atual:** 1 — Fundação do Projeto (Etapas A e B)