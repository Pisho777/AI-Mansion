# REQUISITOS FORMAIS — AI MANSION

**Versão:** 1.0
**Status:** Draft (extraído do Phase 01-Planning.md)
**Fonte:** `docs/Planejamento/Phase 01-Planning.md` — Seções 21 e 22
**Data extração:** 2026-11-24
**Rastreabilidade:** Cada requisito mapeia para seção do Planning Doc

---

## Sumário

| Categoria | Quantidade | Prefixo |
|-----------|------------|---------|
| Requisitos Funcionais | 20 | RF-XX |
| Requisitos Não-Funcionais | 12 | RNF-XX |
| **Total** | **32** | — |

---

## Requisitos Funcionais (RF)

### RF-01: Cadastro e Administração de Personagens
- **Descrição:** O sistema deve permitir cadastrar, editar, listar e remover personagens (waifus) com todos os atributos definidos na Fase 4 (§7.1).
- **Origem:** Planning §7.1, §21 (RF-01)
- **Critérios de Aceite:**
  - [ ] CRUD completo de personagens via UI
  - [ ] Todos os 18 campos do §7.1 suportados (ID, nome, descrição, personalidade, aparência, função, departamento, agente associado, modelo, ferramentas, memória, preferências visuais, estação de trabalho, local de descanso, configuração de animações)
  - [ ] Validação de campos obrigatórios
  - [ ] Persistência entre reinicializações
- **Prioridade:** Alta (MVP)
- **Fase:** 4

### RF-02: Associação Personagem ↔ Agente Real
- **Descrição:** Cada personagem deve ser associada a exatamente um agente real (Hermes, Codex, Antigravity, LLM local, etc.), mantendo a separação conceitual (Regra 6.1).
- **Origem:** Planning §6.1, §21 (RF-02)
- **Critérios de Aceite:**
  - [ ] Interface para selecionar/vincular agente a personagem
  - [ ] Validação: agente deve estar configurado e acessível
  - [ ] Múltiplas personagens podem usar o mesmo agente (instâncias separadas)
  - [ ] Troca de agente preserva identidade visual da personagem
- **Prioridade:** Alta (MVP)
- **Fase:** 4, 7

### RF-03: Associação Agente ↔ Modelo/Runtime
- **Descrição:** O sistema deve permitir configurar qual modelo e runtime cada agente utiliza, suportando múltiplos modelos por agente e troca dinâmica.
- **Origem:** Planning §10.1, §21 (RF-03)
- **Critérios de Aceite:**
  - [ ] Cadastro de modelos (nome, provedor, endpoint, parâmetros)
  - [ ] Cadastro de runtimes (Ollama, LM Studio, Hermes Gateway, Codex App Server, etc.)
  - [ ] Associação agente → modelo → runtime
  - [ ] Troca de modelo em runtime (hot-swap quando suportado)
  - [ ] Validação de compatibilidade agente/modelo
- **Prioridade:** Alta (MVP)
- **Fase:** 7, 10

### RF-04: Conversa Individual com Agentes
- **Descrição:** O Master deve poder conversar com qualquer agente integrado via interface Visual Novel (Camada B), com histórico persistente.
- **Origem:** Planning §9, §21 (RF-04)
- **Critérios de Aceite:**
  - [ ] Clique na personagem abre interface VN
  - [ ] Envio de mensagens ao agente associado
  - [ ] Recebimento progressivo de resposta (streaming quando disponível)
  - [ ] Histórico persistente por personagem
  - [ ] Expressões/animacões sincronizadas com estado do agente
- **Prioridade:** Alta (MVP)
- **Fase:** 6, 9

### RF-05: Execução de Tarefas pela Central
- **Descrição:** O Master deve poder criar e enviar tarefas para agentes via interface unificada (Central de Comando), sem abrir interfaces originais.
- **Origem:** Planning §12, §15, §21 (RF-05)
- **Critérios de Aceite:**
  - [ ] Criação de tarefa com descrição, prioridade, responsável, prazo opcional
  - [ ] Delegação para agente específico ou via Hermes (orquestração)
  - [ ] Acompanhamento de execução em tempo real
  - [ ] Visualização de resultados/entregas
- **Prioridade:** Alta (MVP)
- **Fase:** 9, 12

### RF-06: Acompanhamento de Atividades em Tempo Real
- **Descrição:** A mansão deve refletir visualmente o estado operacional real dos agentes (pensando, trabalhando, pesquisando, aguardando, erro, offline) baseada em eventos verificáveis.
- **Origem:** Planning §10, §13, §21 (RF-06)
- **Critérios de Aceite:**
  - [ ] Eventos recebidos dos adaptadores (Hermes SSE, Codex JSON-RPC, Antigravity CLI output)
  - [ ] Mapeamento evento → estado visual (sprite/animação)
  - [ ] Heartbeat/health check para detectar offline
  - [ ] Diferenciação: estado confirmado vs inferido vs desconhecido
  - [ ] Latência evento→visual < 500ms
- **Prioridade:** Alta (MVP)
- **Fase:** 10, 13

### RF-07: Representação Visual dos Estados Operacionais
- **Descrição:** Cada estado operacional deve ter representação visual distinta no mundo 2D (Camada A) e na interface VN (Camada B).
- **Origem:** Planning §10.3, §13.2, §21 (RF-07)
- **Critérios de Aceite:**
  - [ ] 11 estados operacionais mapeados (§13.2): Offline, Inicializando, Disponível, Pensando, Trabalhando, Pesquisando, Aguardando Resposta, Aguardando Aprovação, Finalizando, Erro, Desconectado
  - [ ] 12 estados comportamentais mapeados (§7.3): Idle, Caminhando, Sentada, Trabalhando no PC, Conversando, Lendo, Descansando, Dormindo, Tomando Café, Interagindo com Objetos
  - [ ] Consistência: estado comportamental não contradiz operacional
  - [ ] Transições suaves entre estados
- **Prioridade:** Alta (MVP)
- **Fase:** 7, 10, 13

### RF-08: Movimentação Autônoma dos Personagens
- **Descrição:** Personagens devem navegar pela mansão autonomamente (pathfinding), respeitando colisões, obstáculos e prioridades.
- **Origem:** Planning §8.1, §21 (RF-08)
- **Critérios de Aceite:**
  - [ ] Pathfinding A* ou equivalente em tilemap isométrico
  - [ ] Evitamento de colisão entre personagens
  - [ ] Navegação para estações de trabalho, camas, cafeteria, salas
  - [ ] Prioridades: tarefa > rotina > idle
  - [ ] Caminhos alternativos quando bloqueado
- **Prioridade:** Alta (MVP)
- **Fase:** 3, 5, 8

### RF-09: Interações com o Cenário
- **Descrição:** Personagens e Master devem poder interagir com objetos do cenário (computadores, camas, máquinas de café, portas, etc.).
- **Origem:** Planning §6.3, §14.1, §14.2, §21 (RF-09)
- **Critérios de Aceite:**
  - [ ] 15+ tipos de objetos interativos (§14.1)
  - [ ] Clique no objeto → ação contextual (abrir sessão trabalho, consultar estado, atividade descanso)
  - [ ] Personagens usam objetos durante rotinas (café, cama, sofá)
  - [ ] Portas abrem/fecham, transição entre ambientes
- **Prioridade:** Média (MVP básico, expandir depois)
- **Fase:** 3, 6, 11

### RF-10: Interface Visual Novel Individual
- **Descrição:** Ao clicar numa personagem, abre interface VN com sprite em alta resolução, expressões, poses, caixa de diálogo, histórico, animação de texto.
- **Origem:** Planning §2.2, §9, §21 (RF-10)
- **Critérios de Aceite:**
  - [ ] Transição mundo→VN suave (< 300ms)
  - [ ] Sprite personagem ampla com 11+ expressões (§9.3)
  - [ ] Caixa de diálogo com animação digitação (configurável)
  - [ ] Pular/interromper animação
  - [ ] Histórico persistente com busca
  - [ ] Nome, estado, modelo, runtime exibidos
  - [ ] Efeitos sonoros e música ambiente opcionais
- **Prioridade:** Alta (MVP)
- **Fase:** 6, 9

### RF-11: Integração Hermes Agent
- **Descrição:** Integração oficial via Hermes Gateway (HTTP API OpenAI-compatível + SSE) para chat, tasks, tools, sessions, memory.
- **Origem:** Planning §11.1, §21 (RF-11)
- **Critérios de Aceite:**
  - [ ] Conexão via `http://localhost:8642/v1` (configurável)
  - [ ] Chat completions com streaming SSE
  - [ ] Runs/tasks com eventos de progresso (tool.start, tool.complete, subagent events)
  - [ ] Gerenciamento de sessões e memória
  - [ ] Autenticação via `API_SERVER_KEY`
  - [ ] Health check / heartbeat
- **Prioridade:** Alta (MVP — maid-chefe)
- **Fase:** 8, 11

### RF-12: Integração OpenAI Codex
- **Descrição:** Integração via Codex CLI App Server (JSON-RPC) ou CLI direto para tarefas de código.
- **Origem:** Planning §11.2, §21 (RF-12)
- **Critérios de Aceite:**
  - [ ] Conexão via `codex app-server` (JSON-RPC/WS) ou `codex chat` (CLI)
  - [ ] Envio de prompts/tarefas de código
  - [ ] Recebimento de respostas, diffs, arquivos
  - [ ] Tratamento de approval requests (human-in-the-loop)
  - [ ] Health check / sessão ativa
  - [ ] Documentação de pré-requisito: ChatGPT Plus/Pro
- **Prioridade:** Alta (MVP)
- **Fase:** 8, 11

### RF-13: Integração Google Antigravity
- **Descrição:** Integração via CLI `agy` headless (JSON output) na medida permitida por interfaces oficiais estáveis.
- **Origem:** Planning §11.3, §21 (RF-13)
- **Critérios de Aceite:**
  - [ ] Execução `agy -p "prompt" --output-format json`
  - [ ] Parse de resposta JSON estruturada
  - [ ] Health check (CLI disponível, autenticado)
  - [ ] Documentação de custos (cota Google AI) e ToS
  - [ ] Fallback gracioso se indisponível
- **Prioridade:** Média (MVP opcional)
- **Fase:** 8, 11

### RF-14: Execução de Modelos Locais
- **Descrição:** Suporte a LLMs locais via Ollama/LM Studio (API OpenAI-compatível) para waifus sem custo de nuvem.
- **Origem:** Planning §10.2, §21 (RF-14)
- **Critérios de Aceite:**
  - [ ] Detecção automática de Ollama/LM Studio rodando localmente
  - [ ] Listagem de modelos disponíveis
  - [ ] Chat via endpoint OpenAI-compatível (`/v1/chat/completions`)
  - [ ] Configuração de parâmetros (temp, top_p, context window)
  - [ ] Health check e métricas de performance (tok/s, VRAM)
- **Prioridade:** Alta (MVP — economia)
- **Fase:** 7, 10

### RF-15: Orquestração de Múltiplos Agentes
- **Descrição:** Hermes (maid-chefe) deve poder receber objetivo do Master, dividir em subtarefas, delegar a agentes adequados, acompanhar, avaliar e consolidar resultados.
- **Origem:** Planning §9, §12, §21 (RF-15)
- **Critérios de Aceite:**
  - [ ] Master envia objetivo para Hermes
  - [ ] Hermes identifica agentes necessários (via registry de capacidades)
  - [ ] Criação de subtarefas com critérios de aceite
  - [ ] Delegação via adaptadores dos agentes
  - [ ] Acompanhamento de execução (eventos de progresso)
  - [ ] Avaliação de entregas contra critérios
  - [ ] Aceite/rejeição com justificativa
  - [ ] Relatório consolidado ao Master
- **Prioridade:** Alta (MVP — diferencial)
- **Fase:** 9, 12

### RF-16: Supervisão e Avaliação de Entregas
- **Descrição:** Sistema de qualidade onde Hermes (ou Master) avalia entregas contra critérios definidos antes da execução.
- **Origem:** Planning §12.4, §21 (RF-16)
- **Critérios de Aceite:**
  - [ ] Definição de critérios de aceite ao criar tarefa
  - [ ] Comparação automática onde possível (arquivos, testes)
  - [ ] Avaliação manual com justificativa registrada
  - [ ] Aceite → tarefa concluída
  - [ ] Rejeição → solicitação de correção com feedback
  - [ ] Histórico de avaliações
- **Prioridade:** Alta (MVP)
- **Fase:** 9, 12

### RF-17: Aprovação e Rejeição de Resultados
- **Descrição:** Human-in-the-loop para ações críticas (aprovação de tool use, aceite de entrega, gasto de créditos).
- **Origem:** Planning §12.3, §15.2, §21 (RF-17)
- **Critérios de Aceite:**
  - [ ] Painel de aprovações pendentes na Central de Comando
  - [ ] Notificação toast/modal para aprovações urgentes
  - [ ] Timeout configurável (default deny)
  - [ ] Registro de decisão (aprovado/rejeitado, por quem, quando, justificativa)
  - [ ] Integração com approval flow do Codex
- **Prioridade:** Alta (MVP — segurança)
- **Fase:** 10, 12, 14

### RF-18: Acesso às Aplicações Originais
- **Descrição:** O Master deve poder abrir as interfaces originais dos agentes (Hermes Desktop, Codex App, Antigravity IDE) a partir da mansão.
- **Origem:** Planning §11.1-11.3, §15.3, §21 (RF-18)
- **Critérios de Aceite:**
  - [ ] Menu "Abrir Hermes UI" → spawn `hermes` ou abre janela Electron
  - [ ] Menu "Abrir Codex" → spawn `codex` ou abre App
  - [ ] Menu "Abrir Antigravity" → abre IDE se instalado
  - [ ] Detecção de instalação disponível
  - [ ] Não interfere na execução backend da mansão
- **Prioridade:** Média (MVP)
- **Fase:** 8, 12

### RF-19: Persistência de Histórico e Configurações
- **Descrição:** Conversas, tarefas, configurações, estados de personagens devem sobreviver a reinicializações.
- **Origem:** Planning §13, §16, RNF-07, §21 (RF-19)
- **Critérios de Aceite:**
  - [ ] Banco local (SQLite) com schema versionado
  - [ ] Migrações automáticas
  - [ ] Backup/restore de configurações
  - [ ] Recuperação de sessões ativas (onde possível)
  - [ ] Export/import de dados de personagem
- **Prioridade:** Alta (MVP)
- **Fase:** 3, 13

### RF-20: Expansão por Adaptadores
- **Descrição:** Arquitetura de plugins/adaptadores para adicionar novos agentes, modelos, ferramentas sem reconstruir a aplicação.
- **Origem:** Planning §8.4, §10.4, RNF-02, §21 (RF-20)
- **Critérios de Aceite:**
  - [ ] Interface/contrato comum para adaptadores (TypeScript interface)
  - [ ] Descoberta dinâmica de adaptadores em pasta `/adapters`
  - [ ] Registro de capacidades (chat, tools, streaming, approvals, files)
  - [ ] Isolamento: falha em um adaptador não derruba outros
  - [ ] Documentação para criar novo adaptador
- **Prioridade:** Alta (MVP — arquitetura)
- **Fase:** 7, 8

---

## Requisitos Não-Funcionais (RNF)

### RNF-01: Modularidade
- **Descrição:** Componentes devem ser independentes, com baixo acoplamento e alta coesão.
- **Origem:** Planning §22 (RNF-01)
- **Métrica:** Cada módulo (frontend, backend, adaptadores, persistence, security) em pasta separada, interface explícita, sem imports circulares.
- **Validação:** Análise estática de dependências (madge, depcruise).

### RNF-02: Extensibilidade
- **Descrição:** Novos agentes devem poder ser adicionados sem reconstruir a aplicação.
- **Origem:** Planning §22 (RNF-02), §21 (RF-20)
- **Métrica:** Novo adaptador = 1 pasta + 1 arquivo de registro + implementa `AgentAdapter` interface. Zero mudanças no core.
- **Validação:** Proof-of-concept: adicionar adaptador mock em < 30 min.

### RNF-03: Portabilidade
- **Descrição:** Configurações e dados organizados para facilitar migrações futuras.
- **Origem:** Planning §22 (RNF-03)
- **Métrica:** Dados em `~/.ai-mansion/` ou `%APPDATA%\AI MANSION\`, configs em YAML/TOML, DB SQLite portável.
- **Validação:** Copiar pasta de dados para outra máquina → app funciona.

### RNF-04: Desempenho (Renderização)
- **Descrição:** Renderização fluida com múltiplos personagens simultâneos.
- **Origem:** Planning §22 (RNF-04), §15
- **Métrica:**
  - 60 FPS estável com 10 personagens na tela (mundo 2D)
  - < 16ms frame time (P95)
  - Startup < 3s (cold), < 1s (warm)
- **Validação:** Benchmark automatizado em CI.

### RNF-05: Segurança (Permissões)
- **Descrição:** Agentes não recebem permissões irrestritas por padrão.
- **Origem:** Planning §22 (RNF-05), §14, §17, Agent Rules §3, §4
- **Métrica:**
  - Modelo de permissões por agente (fs, net, cmd, tools)
  - Default deny; allowlist explícita
  - Sandbox/isolamento para execução de tools
  - Auditoria de ações críticas
- **Validação:** Teste de penetração interno; tentativa de acesso fora do allowlist → bloqueado + log.

### RNF-06: Confiabilidade (Estados Verificáveis)
- **Descrição:** Estados visuais baseados em eventos e sinais verificáveis, não inferidos.
- **Origem:** Planning §22 (RNF-06), §10.3, §13.3, Agent Rules §6.2
- **Métrica:**
  - 100% dos estados operacionais mapeados a eventos reais
  - Estados inferidos marcados explicitamente na UI
  - Heartbeat interval ≤ 30s; timeout ≤ 90s
  - Recuperação de estado após reconexão < 5s
- **Validação:** Simulação de falhas de rede/agente → UI reflete corretamente.

### RNF-07: Persistência
- **Descrição:** Conversas, tarefas, configurações sobrevivem a reinicializações.
- **Origem:** Planning §22 (RNF-07), §13, §16
- **Métrica:**
  - SQLite com WAL mode
  - Backup automático diário + antes de migrações
  - Restore testado em CI
  - RPO ≤ 24h, RTO ≤ 5 min
- **Validação:** Kill process → restart → dados íntegros.

### RNF-08: Privacidade
- **Descrição:** Dados locais permanecem locais, salvo quando integração externa exigir transmissão.
- **Origem:** Planning §22 (RNF-08), Agent Rules §10
- **Métrica:**
  - Zero telemetria não autorizada
  - Credenciais apenas em keychain/gerenciador seguro
  - Logs não contêm PII, tokens, conteúdo de conversas
  - Opt-in explícito para qualquer envio externo
- **Validação:** Auditoria de tráfego de rede (Wireshark) → apenas endpoints configurados.

### RNF-09: Economia (Custos)
- **Descrição:** Priorizar modelos/ferramentas locais ou já disponíveis ao usuário.
- **Origem:** Planning §22 (RNF-09), §10.3, §6.6, Agent Rules §6.6
- **Métrica:**
  - Zero APIs pagas obrigatórias para funcionalidades core
  - Codex/Anty: usa conta do usuário (já paga)
  - LLMs locais: custo zero marginal
  - Alertas de consumo de cota (Codex/Anty) na UI
- **Validação:** Executar cenários típicos 30 dias → custo externo = $0 (exceto contas já existentes).

### RNF-10: Manutenibilidade
- **Descrição:** Código organizado, documentado, testável.
- **Origem:** Planning §22 (RNF-10), Agent Rules §7
- **Métrica:**
  - Cobertura de testes ≥ 70% (core), ≥ 50% (adaptadores)
  - Lint/format automatizado (ESLint + Prettier)
  - Documentação de arquitetura sincronizada com código (ADRs)
  - Complexidade ciclomática ≤ 10 por função
- **Validação:** CI gate: lint + test + coverage thresholds.

### RNF-11: Observabilidade
- **Descrição:** Todas as operações relevantes possuem logs estruturados.
- **Origem:** Planning §22 (RNF-11), §17.3, Agent Rules §10.1
- **Métrica:**
  - Logs JSON Lines com: timestamp, level, traceId, component, action, result
  - Níveis: DEBUG, INFO, WARN, ERROR
  - Correlação: traceId propaga frontend→backend→adaptadores
  - Retenção: 30 dias rolling, rotação por tamanho
- **Validação:** Query de logs por traceId mostra fluxo completo.

### RNF-12: Usabilidade
- **Descrição:** Funções principais acessíveis pela Central de Comando.
- **Origem:** Planning §22 (RNF-12), §15
- **Métrica:**
  - Master completa tarefas comuns (chat, task, approve) em ≤ 3 cliques
  - Estados visuais autoexplicativos (tooltip + legenda)
  - Onboarding guiado na primeira execução
  - Acessibilidade: navegação teclado, contraste, escala UI
- **Validação:** Teste de usabilidade com 3 usuários → taxa sucesso ≥ 90%.

---

## Matriz de Rastreabilidade (Requisito → Fase → Documento → Teste)

| ID | Título | Fase | Documento Principal | Critério de Teste |
|----|--------|------|---------------------|-------------------|
| RF-01 | Cadastro personagens | 4 | `docs/personagens/CHARACTERS.md` | CRUD UI + persistência |
| RF-02 | Personagem↔Agente | 4,7 | `docs/integracoes/AGENT_INTEGRATION.md` | Vinculação + validação |
| RF-03 | Agente↔Modelo/Runtime | 7,10 | `docs/integracoes/AGENT_INTEGRATION.md` | Config + hot-swap |
| RF-04 | Chat individual | 6,9 | `docs/mecanicas/MECHANICS.md` | VN aberta + histórico |
| RF-05 | Tarefas pela central | 9,12 | `docs/mecanicas/MECHANICS.md` | Criação + delegação + resultado |
| RF-06 | Tempo real | 10,13 | `docs/arquitetura/ipc-protocol.md` | Evento→visual < 500ms |
| RF-07 | Estados visuais | 7,10,13 | `docs/mecanicas/state-machine.md` | 23 estados mapeados |
| RF-08 | Movimentação autônoma | 3,5,8 | `docs/mecanicas/navigation.md` | Pathfinding + colisão |
| RF-09 | Interações cenário | 3,6,11 | `docs/mecanicas/MECHANICS.md` | 15+ objetos |
| RF-10 | Interface VN | 6,9 | `docs/arte/character-design-guide.md` | Transição + 11 expressões |
| RF-11 | Hermes | 8,11 | `docs/integracoes/hermes/integration-plan.md` | Gateway + SSE + tools |
| RF-12 | Codex | 8,11 | `docs/integracoes/codex/integration-plan.md` | App Server + approvals |
| RF-13 | Antigravity | 8,11 | `docs/integracoes/antigravity/integration-plan.md` | CLI agy + JSON |
| RF-14 | LLMs locais | 7,10 | `docs/integracoes/local-llm/integration-plan.md` | Ollama + OpenAI-compat |
| RF-15 | Orquestração | 9,12 | `docs/arquitetura/orchestration.md` | Hermes divide + delega + avalia |
| RF-16 | Avaliação entregas | 9,12 | `docs/mecanicas/MECHANICS.md` | Critérios + aceite/rejeita |
| RF-17 | Aprovação humana | 10,12,14 | `docs/seguranca/permissions-model.md` | Painel + timeout + log |
| RF-18 | Apps originais | 8,12 | `docs/guias/agent-onboarding.md` | Detecção + spawn |
| RF-19 | Persistência | 3,13 | `docs/arquitetura/data-model.md` | SQLite + migrações + backup |
| RF-20 | Adaptadores | 7,8 | `docs/arquitetura/adapter-architecture.md` | Interface + descoberta + isolamento |
| RNF-01 | Modularidade | 1+ | `docs/arquitetura/ARCHITECTURE.md` | Análise estática deps |
| RNF-02 | Extensibilidade | 1+ | `docs/arquitetura/adapter-architecture.md` | PoC adaptador mock |
| RNF-03 | Portabilidade | 1+ | `docs/guias/development-setup.md` | Migração dados |
| RNF-04 | Desempenho | 3,15 | `docs/seguranca/performance-budget.md` | Benchmark 60 FPS / 10 chars |
| RNF-05 | Segurança | 14 | `docs/seguranca/SECURITY_DESIGN.md` | Pen test + allowlist |
| RNF-06 | Confiabilidade | 10,13 | `docs/mecanicas/state-machine.md` | Falhas simuladas → UI correta |
| RNF-07 | Persistência | 3,13 | `docs/arquitetura/data-model.md` | Kill/restart → íntegro |
| RNF-08 | Privacidade | 1+ | `docs/seguranca/SECURITY_DESIGN.md` | Auditoria tráfego rede |
| RNF-09 | Economia | 1+ | `docs/seguranca/SECURITY_DESIGN.md` | 30 dias → $0 novo |
| RNF-10 | Manutenibilidade | 1+ | `docs/seguranca/testing-strategy.md` | CI gates passam |
| RNF-11 | Observabilidade | 1+ | `docs/seguranca/observability.md` | TraceId fluxo completo |
| RNF-12 | Usabilidade | 12,16 | `docs/guias/development-setup.md` | 3 cliques / 90% sucesso |

---

## Controle de Mudanças

| Data | Versão | Autor | Mudança |
|------|--------|-------|---------|
| 2026-11-24 | 1.0 | Coordenadora Fase 0 | Extração inicial do Planning Doc §21-22 |

---

**Próximos passos:**
1. Validar completude contra Planning Doc com Master
2. Adicionar IDs de rastreabilidade únicos (ex: `AI-MANSION-RF-001`)
3. Vincular a casos de teste na Fase 16
4. Manter sincronizado com ADRs aprovadas