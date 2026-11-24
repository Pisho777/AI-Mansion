# TEMPLATE DE ADR — AI MANSION

**Versão:** 1.0
**Status:** Aprovado para uso
**Localização:** `docs/arquitetura/ADR/TEMPLATE.md`

---

## Como Usar Este Template

1. **Copie** este arquivo para `docs/arquitetura/ADR/NNN-titulo-kebab-case.md` (NNN = número sequencial)
2. **Preencha** todas as seções obrigatórias
3. **Submeta** para revisão e aprovação do Master
4. **Após aprovação**, atualize `status` para `accepted` e `decided-date`

---

## Frontmatter Obrigatório

```yaml
---
title: "Título Curto da Decisão"
adr-number: NNN
status: proposed | accepted | rejected | deprecated | superseded
date: YYYY-MM-DD
decided-date: YYYY-MM-DD  # apenas quando accepted/rejected
authors:
  - "Nome do Autor"
tags:
  - "arquitetura"
  - "frontend"
  - "backend"
  - "segurança"
  - "integração"
  - "outro"
related-adrs:
  - "NNN-outra-decisao"
supersedes: "NNN-decisao-anterior"  # se aplicável
superseded-by: "NNN-nova-decisao"    # se aplicável
---
```

---

## Estrutura do ADR

### 1. Contexto e Problema

**O que está nos forçando a tomar esta decisão?**
- Descreva o problema técnico, organizacional ou de negócio
- Qual dor ou limitação atual motiva a escolha?
- Qual requisito do Planning Doc ou regra operacional se aplica?

> Exemplo: "Precisamos escolher o framework desktop para AI MANSION. O Planning Doc §3.3 exige 'Escolher framework desktop'. O Research Report recomenda Electron, mas Tauri é uma alternativa viável com bundle menor."

### 2. Critérios de Decisão

**Quais critérios serão usados para comparar as alternativas?**
Liste critérios mensuráveis ou avaliáveis, em ordem de prioridade.

| Critério | Peso (1-5) | Descrição |
|----------|------------|-----------|
| Compatibilidade Windows | 5 | Deve rodar nativamente no Windows 10/11 |
| Integração com CLIs (Hermes, Codex, agy) | 5 | Spawn de processos, stdio, IPC fácil |
| Tamanho do bundle / distribuição | 4 | Instalador < 100MB preferível |
| Curva de aprendizado da equipe | 3 | TypeScript/JS conhecido; Rust seria novo |
| Performance (RAM, CPU, startup) | 4 | Múltiplos agentes simultâneos |
| Ecossistema e manutenção | 4 | Atividade do repo, issues, releases |
| Segurança / sandbox nativo | 5 | Isolamento de processos dos agentes |
| Licença | 3 | Compatível com AGPL/uso comercial |

### 3. Alternativas Consideradas

**Liste todas as alternativas viáveis analisadas.**

#### Alternativa A: [Nome]
- **Descrição:** Breve descrição técnica
- **Versão avaliada:** X.Y.Z (data da verificação)
- **Fontes oficiais:** [Links para docs/repo/releases]

**Avaliação contra critérios:**
| Critério | Nota (1-5) | Evidência / Observação |
|----------|------------|------------------------|
| Critério 1 | X | ... |
| Critério 2 | X | ... |

**Prós:**
- ...
- ...

**Contras:**
- ...
- ...

**Riscos conhecidos:**
- ...
- ...

#### Alternativa B: [Nome]
(mesma estrutura)

#### Alternativa C: [Nome] (se houver)
(mesma estrutura)

### 4. Decisão

**Alternativa escolhida:** [Nome da alternativa]

**Justificativa:**
Explique por que esta alternativa vence nos critérios prioritários, considerando trade-offs.

> Exemplo: "Electron escolhido porque: (1) integração nativa com Node.js/TypeScript para spawn de CLIs dos agentes; (2) equipe já conhece JS/TS; (3) ecossistema maduro para desktop; (4) Tauri exigiria aprender Rust e tem menos exemplos de integração com CLIs externos. O bundle maior é aceitável para desktop."

### 5. Consequências

#### Positivas
- ...
- ...

#### Negativas / Trade-offs Aceitos
- ...
- ...

#### Riscos Residuais
- ...
- **Mitigação planejada:** ...

### 6. Plano de Implementação (se aplicável)

- [ ] Passo 1: ...
- [ ] Passo 2: ...
- [ ] Validação: ...

### 7. Referências e Evidências

- [Link 1](URL) — Descrição (acessado em YYYY-MM-DD)
- [Link 2](URL) — Descrição (acessado em YYYY-MM-DD)
- Documento interno: `caminho/para/doc.md` (seção X)

### 8. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master |  |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |
| Arquiteto |  |  | ☐ Concorre / ☐ Discorda |
| Revisor Técnico |  |  | ☐ Concorre / ☐ Discorda |

---

## Exemplo de Nomeação de Arquivo

```
docs/arquitetura/ADR/
├── TEMPLATE.md
├── 001-electron-vs-tauri.md
├── 002-phaser-vs-pixijs.md
├── 003-nodejs-vs-python-backend.md
├── 004-ipc-vs-websocket-vs-http.md
├── 005-sqlite-vs-alternatives.md
├── 006-sandbox-strategy.md
├── 007-secrets-management.md
└── 008-adapter-architecture.md
```

---

## Checklist de Qualidade do ADR

Antes de submeter para aprovação, verifique:

- [ ] Frontmatter completo e correto
- [ ] Contexto explica **por que** a decisão é necessária agora
- [ ] Critérios são **mensuráveis** e **priorizados**
- [ ] **Todas** alternativas viáveis foram avaliadas (mínimo 2)
- [ ] Avaliação cita **fontes oficiais atuais** (não apenas Research Report)
- [ ] Decisão é **clara** e **justificada** nos critérios prioritários
- [ ] Consequências negativas são **honestas** e têm mitigação
- [ ] Referências têm **data de acesso**
- [ ] Não há **informação sensível** (tokens, credenciais, paths privados)
- [ ] Linguagem **objetiva**, sem jargão desnecessário

---

## Fluxo de Vida do ADR

```mermaid
stateDiagram-v2
    [*] --> proposed: Criação do ADR
    proposed --> accepted: Aprovação do Master
    proposed --> rejected: Rejeição do Master
    proposed --> superseded: Nova decisão substitui
    accepted --> deprecated: Obsoleta por mudança de contexto
    accepted --> superseded: Nova decisão substitui
    rejected --> [*]: Fim (registrada para histórico)
    deprecated --> [*]: Fim
    superseded --> [*]: Fim (referenciada pela nova)
```

---

**Fim do Template.** Copie, preencha, submeta para aprovação.