# FASE 0 — PLANEJAMENTO E ORGANIZAÇÃO (DETALHADO)

**Projeto:** AI MANSION
**Documento:** Plano Detalhado da Fase 0
**Versão:** 1.0
**Status:** Em andamento
**Base:** Phase 01-Planning.md (referência principal) + Análise da Pré-Fase 0

---

## VISÃO GERAL DA FASE 0

**Objetivo:** Estabelecer a documentação, referências e decisões técnicas necessárias antes de iniciar qualquer desenvolvimento, garantindo fundação sólida, rastreável e aprovada.

**Critério de conclusão da Fase 0 (conforme Planning §3):**
> Documentação e decisões técnicas suficientes para iniciar o desenvolvimento sem depender de escolhas improvisadas.

---

## ETAPAS DA FASE 0

| Etapa | Título | Status | Dependência |
|-------|--------|--------|-------------|
| 0.1 | Organização e Auditoria Documental | 🔄 Em andamento | — |
| 0.2 | Análises Comparativas de Decisões Arquiteturais | ⏳ Pendente | 0.1 |
| 0.3 | Plano de Validação das Integrações Externas | ⏳ Pendente | 0.1 |
| 0.4 | Aprofundamento de Segurança e Qualidade | ⏳ Pendente | 0.1, 0.2 |
| 0.5 | Consolidação e Relatório Final da Fase 0 | ⏳ Pendente | 0.1-0.4 |

---

## ETAPA 0.1 — ORGANIZAÇÃO E AUDITORIA DOCUMENTAL

### Objetivo
Avaliar a estrutura atual de documentação do AI MANSION, identificar lacunas, redundâncias e propor uma organização documental definitiva que suporte todo o ciclo de vida do projeto.

### Justificativa
O Planning Doc (§3.1) lista 10 documentos a criar. A Pré-Fase 0 identificou 10 documentos recomendados. Precisamos unificar, priorizar e evitar duplicação, mantendo o `Phase 01-Planning.md` como referência principal do escopo e roadmap.

### Atividades Necessárias

1. **Inventário da documentação existente**
   - Listar todos os arquivos em `D:\Github\AI MANSION\docs\`
   - Classificar por tipo (escopo, planejamento, pesquisa, técnico, artístico)
   - Identificar documentos obsoletos, duplicados ou incompletos

2. **Mapeamento de necessidades documentais**
   - Cruzar requisitos do Planning Doc (§3.1) com recomendações da Pré-Fase 0
   - Identificar documentos obrigatórios vs. opcionais vs. futuros
   - Definir proprietário, frequência de atualização e localização de cada documento

3. **Proposta de estrutura documental definitiva**
   - Organizar pastas por domínio (arquitetura, arte, planejamento, ADRs, guias)
   - Definir convenções de nomenclatura, versionamento e formato
   - Criar índice/mapa da documentação (README docs)

4. **Criação/atualização de documentos base da Fase 0**
   - Este plano detalhado (Phase 00-Detailed-Plan.md)
   - Índice da documentação (docs/README.md)
   - Template de ADR (docs/adr/TEMPLATE.md)

5. **Validação com o usuário**
   - Apresentar proposta de estrutura
   - Confirmar prioridades
   - Ajustar conforme feedback

### Dependências
- Nenhuma (etapa inicial)

### Resultado Esperado
- Estrutura de pastas `docs/` organizada e documentada
- Inventário completo da documentação atual
- Lista priorizada de documentos a criar/atualizar na Fase 0
- Template de ADR aprovado
- Mapa da documentação acessível

### Critérios de Aceitação
- [ ] Todos os arquivos em `docs/` inventariados e classificados
- [ ] Estrutura de pastas proposta e justificada
- [ ] Nenhuma duplicação desnecessária entre documentos planejados
- [ ] `Phase 01-Planning.md` mantido como referência principal intocada
- [ ] Template de ADR criado e pronto para uso
- [ ] Usuário validou a estrutura proposta

### Riscos
| Risco | Probabilidade | Impacto | Mitigação |
|-------|---------------|---------|-----------|
| Criar documentos redundantes | Média | Baixo | Inventário rigoroso antes de criar |
| Perder informações do Planning Doc | Baixa | Alto | Não modificar Planning Doc; apenas referenciar |
| Estrutura muito complexa | Baixa | Médio | Manter simples; expandir sob demanda |

---

## ETAPA 0.2 — ANÁLISES COMPARATIVAS DE DECISÕES ARQUITETURAIS

### Objetivo
Produzir análises comparativas fundamentadas para cada decisão técnica em aberto, permitindo escolha informada e registrá-las como ADRs após aprovação.

### Justificativa
A Pré-Fase 0 identificou 12 decisões em aberto. O Planning Doc (§3.3) lista 7 itens de planejamento técnico. Não devemos decidir por conveniência ou apenas seguir o Research Report — cada escolha precisa de trade-offs documentados.

### Atividades Necessárias

Para **cada decisão** (mínimo 8 análises):

1. **Eletron vs Tauri** — Framework desktop
2. **Phaser vs PixiJS** — Engine 2D/isométrica
3. **Node.js/TypeScript vs Python** — Backend/orquestração
4. **WebSocket vs IPC vs HTTP Local** — Comunicação frontend↔backend
5. **SQLite vs Alternativas** — Persistência local
6. **Estratégia de Sandbox/Isolamento** — Segurança execução agentes
7. **Gerenciamento de Credenciais/Secrets** — Segurança configuração
8. **Arquitetura de Adaptadores de Agentes** — Integração Hermes/Codex/Anty/Local

**Para cada análise:**
- Pesquisar documentação oficial atual (não presumir validade do Research Report)
- Listar vantagens, desvantagens, riscos, esforço estimado
- Avaliar: compatibilidade Windows, manutenção, performance, integração com CLIs dos agentes, curva de aprendizado, ecossistema
- Apresentar recomendação com justificativa técnica
- Preparar ADR template preenchido para aprovação

### Dependências
- Etapa 0.1 (estrutura de ADRs definida, template criado)

### Resultado Esperado
- 8 documentos de análise comparativa (um por decisão)
- 8 ADRs pré-preenchidos prontos para revisão/aprovação
- Matriz de decisões com status (aprovado/pendente/rejeitado)

### Critérios de Aceitação
- [ ] Cada análise cita fontes oficiais atuais (links, versões, datas)
- [ ] Trade-offs claramente expostos (não apenas "pros/cons" genéricos)
- [ ] Impacto nas integrações (Hermes, Codex, Antigravity, Ollama) avaliado
- [ ] ADRs seguem template padronizado
- [ ] Usuário pode aprovar/rejeitar/modificar cada decisão independentemente

### Riscos
| Risco | Probabilidade | Impacto | Mitigação |
|-------|---------------|---------|-----------|
| Análise baseada em info desatualizada | Média | Alto | Verificar docs oficiais na data da análise |
| Viés por preferência pessoal | Média | Médio | Apresentar dados, não opiniões; separar fatos de julgamento |
| Paralisia por análise | Baixa | Médio | Timebox por decisão; default sensato se empate |

---

## ETAPA 0.3 — PLANO DE VALIDAÇÃO DAS INTEGRAÇÕES EXTERNAS

### Objetivo
Criar plano detalhado para validar tecnicamente cada integração (Hermes, Codex, Antigravity, Ollama) **antes** de qualquer implementação, confirmando versões, protocolos, autenticação, custos e critérios de sucesso.

### Justificativa
O Research Report descreve integrações baseadas em docs de 2026. Versões atuais podem ter mudado APIs, CLIs, protocolos. O usuário exige confirmação nas fontes oficiais atuais antes de qualquer teste.

### Atividades Necessárias

**Para cada integração (4 no total):**

| Integração | Itens a Documentar no Plano |
|------------|------------------------------|
| **Hermes Agent** | Versão CLI/Gateway atual; como habilitar API Server; endpoints suportados; formato SSE/events; autenticação (API_SERVER_KEY); requisitos de modelos; licença |
| **OpenAI Codex** | Versão CLI atual; App Server vs CLI direto; JSON-RPC schema; WebSocket support; autenticação ChatGPT; planos necessários; licença Apache-2.0 |
| **Google Antigravity (agy)** | Versão CLI atual; flags suportadas; `--output-format json` schema; autenticação OAuth/credenciais; ToS uso headless; custos Google AI; licença |
| **Ollama / LLMs Locais** | Versão atual; modelos compatíveis hardware (12GB VRAM); API OpenAI-compatível endpoints; performance quantização; licença modelos |

**Estrutura do plano por integração:**
1. Fontes oficiais (repo, docs, changelog, releases)
2. Versão testada alvo e data de verificação
3. Pré-requisitos (OS, deps, contas, chaves)
4. Comandos de instalação/verificação
5. Protocolos e formatos de dados (com exemplos reais)
6. Autenticação e gestão de secrets
7. Custos, cotas, limites conhecidos
8. Riscos de segurança (execução de código, rede, arquivos)
9. **Critérios objetivos de validação** (ex: "consegue enviar prompt e receber resposta streaming em <5s")
10. Plano de teste proposto (comandos exatos, expected outputs)

### Dependências
- Etapa 0.1 (estrutura docs definida para salvar planos)

### Resultado Esperado
- 4 planos de validação (um por integração) salvos em `docs/integracoes/`
- Checklist único de critérios de aceite por integração
- Riscos e limitações documentados por integração

### Critérios de Aceitação
- [ ] Cada plano cita URLs oficiais acessadas na data
- [ ] Comandos e protocolos confirmados (não copiados do Research Report)
- [ ] Critérios de validação são **objetivos e testáveis** (pass/fail claro)
- [ ] Segurança e custos explicitamente abordados
- [ ] Usuário aprova plano antes de qualquer execução de teste

### Riscos
| Risco | Probabilidade | Impacto | Mitigação |
|-------|---------------|---------|-----------|
| APIs/CLIs mudaram desde Research Report | Alta | Alto | Verificar *hoje* nas fontes oficiais |
| ToS do Antigravity proíbe automação | Média | Alto | Ler ToS atual; documentar risco jurídico |
| Codex requer conta paga não disponível | Média | Médio | Documentar como pré-requisito; ter fallback local |

---

## ETAPA 0.4 — APROFUNDAMENTO DE SEGURANÇA E QUALIDADE

### Objetivo
Expandir o planejamento de segurança, confiabilidade, testabilidade e operacionalidade além do nível macro do Planning Doc, definindo requisitos concretos, arquiteturas de referência e critérios mensuráveis.

### Justificativa
Planning Doc (§14, §15, §17, RNF-05, RNF-06, RNF-11) define requisitos de alto nível. Para implementar corretamente na Fase 1+, precisamos de especificações técnicas: modelo de permissões, sandbox strategy, formato de logs, métricas de performance, estratégia de backup.

### Atividades Necessárias

**1. Modelo de Permissões por Agente**
- Granularidade: filesystem (paths allow/deny), comandos (allowlist/blocklist), rede (domínios, portas), ferramentas (allowlist)
- Formato de configuração (JSON/YAML/TOML)
- Herança/padrões por tipo de agente
- UI para gestão (Fase 12)

**2. Isolamento de Execução (Sandbox)**
- Opções: bubblewrap (Linux/WSL), containers (Docker/Podman), usuário Windows restrito, Job Objects, virtualização leve
- Trade-offs: segurança vs complexidade vs performance vs compatibilidade Windows
- Recomendação por tipo de agente (Hermes/Codex/Anty/Local)

**3. Aprovação Humana (Human-in-the-loop)**
- Tipos de ação que exigem aprovação: write files, exec commands, network, spend credits, delete
- UX: toast, modal, painel pendentes, timeout, default deny
- Integração com eventos dos agentes (Codex approvals, Hermes tool.confirm)

**4. Proteção de Credenciais**
- Onde armazenar: OS keychain (DPAPI/CredMan), .env criptografado (age/sops), Hermes config, arquivo dedicado
- Rotação, escopo por agente, auditoria de acesso

**5. Observabilidade e Logs**
- Formato estruturado (JSON Lines), níveis, correlação (trace IDs)
- Eventos obrigatórios: agent lifecycle, tool exec, approval, error, state change
- Retenção, rotação, query/analysis

**6. Testes Automatizados**
- Pirâmide: unit (adaptadores, utils), integration (IPC, DB, agent protocols), contract (schemas), visual regression (sprites/UI)
- CI: GitHub Actions matrix (Windows), artifacts, reports

**7. Performance e Recursos**
- Métricas alvo: FPS (mundo), latency (IPC), RAM/CPU (idle vs carga), VRAM (modelos locais)
- Profiling strategy, budgets por fase

**8. Backup e Recuperação**
- O que: DB, configs, assets, conversas, chaves
- Frequência, destino, restore testado, migração de schema

### Dependências
- Etapa 0.1 (estrutura docs)
- Etapa 0.2 (decisões de stack impactam sandbox, IPC, logging)

### Resultado Esperado
- Documento `docs/seguranca/SECURITY_DESIGN.md` (ou similar)
- Especificações técnicas para cada sub-tópico acima
- Checklist de requisitos obrigatórios vs melhorias futuras (MVP vs pós-MVP)

### Critérios de Aceitação
- [ ] Cada sub-tópico tem especificação técnica implementável (não apenas princípios)
- [ ] Diferenciação clara: obrigatório para Fase 1 vs Fase 2+ vs opcional
- [ ] Riscos residuais documentados e aceitos
- [ ] Compatível com decisões da Etapa 0.2

### Riscos
| Risco | Probabilidade | Impacto | Mitigação |
|-------|---------------|---------|-----------|
| Over-engineering de segurança no MVP | Média | Médio | Focar no indispensável; evoluir incrementalmente |
| Sandbox não funciona bem no Windows | Alta | Alto | Validar cedo (spike na Etapa 0.3 ou 0.4) |

---

## ETAPA 0.5 — CONSOLIDAÇÃO E RELATÓRIO FINAL DA FASE 0

### Objetivo
Consolidar todos os artefatos da Fase 0, verificar completude contra critérios do Planning Doc (§3), e apresentar relatório final para autorização da Fase 1.

### Justificativa
Garante que nada ficou pendente, decisões estão registradas e rastreáveis, e o projeto pode avançar com confiança.

### Atividades Necessárias
1. Checklist final contra critérios do Planning Doc (§3: "documentação e decisões técnicas suficientes")
2. Índice de todos os artefatos criados na Fase 0
3. Matriz de decisões (aprovadas, pendentes, rejeitadas)
4. Riscos residuais e mitigações
5. Próximos passos claros para Fase 1
6. Apresentação ao usuário para autorização explícita

### Dependências
- Etapas 0.1 a 0.4 concluídas

### Resultado Esperado
- Relatório final `docs/Planejamento/Phase 00-Final-Report.md`
- Checklist de conclusão da Fase 0 assinado
- Autorização para Fase 1 (ou lista de pendências bloqueantes)

### Critérios de Aceitação
- [ ] Todos os 10 documentos listados no Planning §3.1 criados ou explicitamente adiados com justificativa
- [ ] Todas as 7 decisões do Planning §3.3 resolvidas (ADR aprovado) ou documentadas como "fora do MVP"
- [ ] ADRs registradas para decisões arquiteturais
- [ ] Planos de validação de integrações aprovados
- [ ] Especificação de segurança baseline aprovada
- [ ] Usuário autoriza explicitamente Fase 1

---

## CRONOGRAMA ESTIMADO (SEQUENCIAL)

| Etapa | Duração Estimada | Entrega Principal |
|-------|------------------|-------------------|
| 0.1 | 1-2 sessões | Estrutura docs/, inventário, template ADR, este plano |
| 0.2 | 3-5 sessões | 8 análises + 8 ADRs pré-preenchidos |
| 0.3 | 2-3 sessões | 4 planos de validação de integração |
| 0.4 | 2-3 sessões | Especificação de segurança/qualidade |
| 0.5 | 1 sessão | Relatório final + autorização Fase 1 |
| **Total** | **9-14 sessões** | **Fase 0 completa** |

> Nota: Sessões = interações de trabalho focado. Paralelismo interno possível dentro de uma etapa, mas etapas são sequenciais por dependência.

---

## RASTREABILIDADE PARA PLANNING DOC (§3.1)

| Documento Planning §3.1 | Onde será tratado na Fase 0 |
|--------------------------|------------------------------|
| README.md | Etapa 0.1 (pode ser criado no final como índice) |
| MASTER-SCOPE.md | Já existe como `Phase 01-Planning.md` — manter |
| CHANGELOG.md | Etapa 0.1 (criar vazio; popular nas fases seguintes) |
| Documento de arquitetura | Etapa 0.2 (resultado das ADRs aprovadas) |
| Documento de direção artística | Etapa 0.1 (criar placeholder; detalhar fase posterior) |
| Documento de personagens | Etapa 0.1 (criar template; popular fase posterior) |
| Documento de integração de agentes | Etapa 0.3 (planos de validação) + Etapa 0.2 (ADR adaptadores) |
| Documento de mecânicas | Etapa 0.1 (criar placeholder; referenciar Planning) |
| Documento de requisitos | Etapa 0.1 (extrair RF/RNF do Planning para arquivo dedicado) |
| Roadmap | Já existe no Planning — manter sincronizado |
| Registro de decisões arquiteturais (ADR) | Etapa 0.1 (template) + Etapa 0.2 (ADRs) |

---

## CONTROLE DE STATUS DA FASE 0

| Etapa | Início | Fim | Status | Artefatos Produzidos |
|-------|--------|-----|--------|----------------------|
| 0.1 | 2026-11-24 | — | 🔄 Em andamento | Phase 00-Detailed-Plan.md (este) |
| 0.2 | — | — | ⏳ Pendente | — |
| 0.3 | — | — | ⏳ Pendente | — |
| 0.4 | — | — | ⏳ Pendente | — |
| 0.5 | — | — | ⏳ Pendente | — |

---

**Próxima ação imediata:** Executar inventário da documentação existente em `D:\Github\AI MANSION\docs\` e propor estrutura definitiva de pastas (Atividade 0.1.1 e 0.1.3).