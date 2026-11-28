---
title: "Google Antigravity Integration — Reavaliação e POC (substitui decisão Pós-MVP)"
adr-number: 008
status: proposed
date: 2026-11-24
decided-date: "2026-11-27"
authors: ["Coordenadora Fase 0"]
tags: ["arquitetura", "integracao", "antigravity", "acp", "headless", "poc"]
related-adrs: ["001", "005", "006", "009"]
---

> **Atualização (27/11/2026):** Em 27/11/2026, o Master decidiu manter o Google Antigravity no escopo e autorizou uma reavaliação técnica + POC (`docs/Planejamento/ADR-008-Antigravity-Integration.md` e `docs/Planejamento/Antigravity-POC-Report.md`). A ADR-008 **permanece `proposed`** porque o binário CLI `agy` não está instalado neste host (apenas `Antigravity.exe` GUI v44.9.1), bloqueando a execução da POC. O conteúdo original de 24/11/2026 abaixo é preservado como registro histórico da análise inicial.

## 1. Contexto e Problema

Google Antigravity (CLI `agy`) é uma das integrações planejadas (Planning §11.3, §21 RF-13). Porém, a análise técnica (Frente D) revelou **limitações críticas** na integração headless que impedem estados visuais granulares — requisito core do AI MANSION (Planning §10.3, §13.3, Agent Rules §6.2).

---

## 2. Limitações Críticas Identificadas (Fontes Oficiais)

### 2.1 RFC Oficial Google (jun/2026)
> **"The CLI currently cannot be safely or reliably embedded into headless orchestration systems."**
> — https://discuss.ai.google.dev/t/rfc-feature-agy-cli-lacks-structured-observability-layer/172877

### 2.2 Modo Headless Oficial (docs.antigravity.google)
- **Single-shot:** `agy -p "prompt" --output-format json` → uma resposta JSON final
- **Chat headless:** `agy chat --headless --output-format json` (se suportado)
- **Sem events streaming** — não emite tool.started, tool.completed, reasoning, commentary
- **Approval mode `ask` bloqueia stdout** até decisão humana — incompatível com automação

### 2.3 Estados Visuais Possíveis (Máximo)

| Estado AI MANSION | Suportado por `agy`? | Como inferir |
|-------------------|---------------------|--------------|
| `offline` | ✅ | Processo não roda / auth falhou |
| `initializing` | ⚠️ | Tempo spawn → primeiro output |
| `thinking` | ❌ | **Não disponível** — inferir: "processo rodando, sem output há >2s" |
| `working` / `researching` | ❌ | **Não disponível** — inferir: "processo rodando há >threshold" |
| `waiting_approval` | ⚠️ | Bloqueia stdout; detectável via timeout |
| `error` | ✅ | Non-zero exit code / JSON error field |
| `idle` | ✅ | Processo não rodando / chat terminado |

**Resultado:** **Apenas 3-4 de 11 estados operacionais** mapeáveis com confiança. Restantes seriam "chutes" — viola Agent Rules §6.2 ("Não inventar progresso... Diferenciar estados confirmados, inferidos e desconhecidos").

---

## 3. Critérios de Decisão

| Critério | Peso | Avaliação Antigravity |
|----------|------|----------------------|
| Estados visuais granulares (core requirement) | 5 | ❌ **Falha** — apenas 30% cobertura |
| Integração oficial suportada | 4 | ⚠️ CLI headless oficial mas limitada |
| Custo operacional | 3 | Cota Google AI (Pro/Ultra) |
| Maturidade | 3 | Alpha/Experimental (RFC admite) |
| Prioridade vs outros agentes | 4 | Hermes/Codex/Local têm 100% estados |
| Valor único para usuário | 3 | Modelo Gemini forte; mas Hermes/Codex/Local cobrem |

---

## 4. Alternativas Consideradas

### Alternativa A: Incluir no MVP (Forçar Integração)

**Abordagem:** Implementar adapter com estados inferidos, documentar limitações.

**Problemas:**
- Viola princípio fundamental: "atividade operacional deve possuir correspondência técnica verificável"
- Usuário vê "Pensando" mas agente pode estar idle ou crashed
- Approval flow quebrado (stdout bloqueado)
- RFC oficial desencoraja embedding

### Alternativa B: Pós-MVP (Recomendada)

**Abordagem:** 
1. **MVP:** Não incluir Antigravity. Focar em Hermes, Codex, Ollama (100% estados).
2. **Pós-MVP (Fase 8+):** Reavaliar quando:
   - Google lançar API oficial / events streaming
   - SDK Python com callbacks estiver estável
   - RFC for resolvido (structured observability layer)
3. **Workaround atual:** Usuário abre Antigravity IDE nativo via RF-18 (acesso apps originais)

### Alternativa C: Proxy via OpenClaw / Outro Hub

**Abordagem:** Usar OpenClaw (que MVO usa) como intermediário.

**Problema:** Adiciona dependência extra; OpenClaw também depende de hooks dos agentes. Não resolve limitação fundamental do `agy`.

---

## 5. Decisão

**Alternativa escolhida: Pós-MVP (Excluir do MVP)**

**Justificativa:**
- **Princípio fundamental violado** se incluído no MVP: estados visuais não verificáveis
- **RFC oficial admite** arquitetura inadequada para orquestração headless
- **Outros 3 agentes (Hermes, Codex, Ollama) cobrem 100% dos requisitos** com estados granulares
- **RF-18 (acesso apps originais)** permite usuário usar Antigravity IDE nativo quando quiser
- **Reavaliação gatilho:** Google lançar events streaming / SDK com callbacks / resolver RFC

---

## 6. Consequências

### Positivas
- MVP focado em integrações sólidas (Hermes, Codex, Ollama)
- Arquitetura adapter não poluída por "gambiarras" de inferência de estado
- Recursos de dev alocados em features core
- Honestidade com usuário: "Antigravity disponível via app nativo; integração completa quando Google suportar"

### Negativas / Trade-offs
- Uma integração a menos no MVP
- Usuário que depende de Antigravity precisa usar app nativo

### Plano Pós-MVP (Gatilhos de Reavaliação)
- [ ] Google lança `agy --events-stream` ou similar
- [ ] SDK Python/TypeScript com callbacks `onToolStart`, `onToolComplete`, `onReasoning`
- [ ] RFC #172877 marcado como resolvido
- [ ] Outro projeto (ex: OpenClaw) demonstrar integração Antigravity headless robusta

---

## 7. Referências

- [Antigravity Headless Mode](https://antigravity.google/docs/cli/headless) (consultado 2026-11-24)
- [Antigravity CLI Reference](https://antigravity.google/docs/cli/reference)
- [RFC: agy CLI lacks structured observability layer](https://discuss.ai.google.dev/t/rfc-feature-agy-cli-lacks-structured-observability-layer/172877) (jun/2026)
- [ComputingForgeeks Cheat Sheet](https://computingforgeeks.com/antigravity-cli-cheat-sheet/) (out/2026)

---

## 8. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master |  |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |