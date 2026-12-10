---
title: 'Modelo de domínio Provider / Account / Model / Runtime / Agent / Character e adaptadores de API cloud'
adr-number: 012
status: accepted
date: 2026-12-10
authors: ['Claude Code']
tags: ['arquitetura', 'adapters', 'integração', 'segurança', 'backend']
related-adrs: ['005', '006', '007', '008', '009', '011']
---

# ADR-012 — Modelo de domínio de provedores, contas e agentes; adaptadores de API cloud

## 1. Contexto

A auditoria de 2026-12-10 (`docs/Planejamento/Fase-Unificacao-IA-Plano-Tecnico.md`, §1) confirmou no código:

- contas de OpenAI/Anthropic/Google/NVIDIA existiam sem adaptador executável (D1);
- duas contas do mesmo provedor colidiam no `AdapterRegistry` porque o `adapterId` padrão era o `providerKind` (D2);
- o agente operacional apontava para um adaptador, não para uma conta (D3), e seu prompt não entrava no chat (D4);
- o vínculo agente↔provedor perdia a conta escolhida (D5).

## 2. Decisão

### 2.1 Entidades e onde vivem

| Conceito | Representação | Observação |
|---|---|---|
| Provider | `ProviderCatalogEntry` (`PROVIDER_CATALOG`, por `providerKind`) | Existe mesmo sem conta. Diz o tipo de integração (`cloud_api`, `cli`, `daemon`, `local_server`) e os métodos de autenticação aceitos. |
| Account | `ProviderConfigRecord` (tabela `provider_configs`) | Identidade autenticada. Segredo só no `SecretsManager` (DPAPI). **Cada conta tem sua própria instância de runtime**: `adapterId` = `providerKind` para a primeira conta do tipo (compatibilidade), e o id da conta para as demais. |
| Model | `ProviderModelDescriptor` (`provider_models`) | Descoberto do provedor; nunca inventado. |
| Runtime / Adapter | Factory por `providerKind` no `AdapterRegistry` + instância por conta (`adapterId`) | Um adaptador por protocolo. Nada de adaptador genérico único. |
| Agent | `OrganizationalAgentProfile` + **`providerConfigId`** (novo, em `data_json`) | Papel, prompt, ferramentas, skills, permissões, limites, diretório. Não depende de personagem. `providerAdapterId` continua sendo gravado (derivado da conta) para compatibilidade. |
| Character | `Character` | Identidade visual/narrativa. Ligação opcional ao agente (`organizationalAgentId` / `profile.characterId`). Criar conta nunca cria personagem. |
| Conversation | `sessions` + `conversations` | Sessão ganha `agent_profile_id` e `provider_config_id` (migração v9). Cada mensagem do assistente guarda em `metadata` o agente, a conta, o adaptador e o modelo **daquela execução**. Trocar o agente/modelo não apaga histórico. |
| Task | Orquestrador existente (`orchestration_*`, `task_handoffs`, `review_decisions`) | Sem mudança de contrato nesta ADR. |

### 2.2 Resolução do vínculo efetivo de um turno

`sessão.agentProfileId` → senão `personagem.organizationalAgentId` → senão perfil cuja `characterId` é a personagem → senão o legado (`personagem.agentId` + `personagem.modelId`).
Do agente: conta (`providerConfigId`) → `adapterId` da conta; modelo = modelo do agente ou padrão da conta; instruções = prompt operacional do agente + personalidade social da personagem (separados, nessa ordem).

### 2.3 Adaptadores de API cloud (um por protocolo)

| Adaptador | Protocolo | Provedores | Autenticação |
|---|---|---|---|
| `OpenAIChatAdapter` | Chat Completions (`/chat/completions`, SSE, `/models`) | OpenAI, NVIDIA NIM (`integrate.api.nvidia.com/v1`, compatível por documentação oficial) | `Authorization: Bearer` |
| `AnthropicMessagesAdapter` | Messages API (`/v1/messages`, eventos SSE nomeados, `/v1/models`) | Anthropic | `x-api-key` + `anthropic-version` |
| `GeminiAdapter` | `models/{m}:streamGenerateContent?alt=sse`, `/v1beta/models` | Google Gemini API | `x-goog-api-key` |

Regras: só `https`, exceto loopback (para testes contra servidor compatível local); a chave chega ao worker pelo `AdapterConfig` como no Hermes e nunca volta ao Renderer; cancelamento aborta a requisição HTTP real (`AbortController`); capacidades declaradas de forma honesta (`tools: false` enquanto o AI MANSION não executar a volta da ferramenta; `sessionPersistence: false`, pois o histórico é do AI MANSION).

**Fora do escopo desta ADR:** CLIs com login próprio (Codex, Claude Code, Antigravity) continuam nos seus adaptadores de protocolo (ADR-006, `claude-code-adapter.ts`, ADR-008). Não existe atalho "API key" para eles.

## 3. Alternativas consideradas

1. **Adaptador cloud genérico único** — rejeitada: Anthropic e Gemini não são Chat Completions; mascarar diferenças quebra streaming, uso e erros.
2. **Tornar `character_id` opcional nas sessões** — adiada: exige mudar todo o pipeline do VN e do Godot, que outro agente está editando. Nesta fase, conversa sem personagem é feita pelo agente ligado a uma personagem *ou* pelo fluxo de tarefas do orquestrador.
3. **Nova tabela `agents`** — rejeitada: `organizational_agents` já é o agente operacional; duplicar criaria duas fontes de verdade.

## 4. Consequências

- Migração v9 só adiciona colunas; bancos v8 continuam válidos.
- Contas antigas mantêm o `adapterId` que já tinham (nenhum vínculo de personagem quebra).
- A validação com conta cloud real depende de chave do usuário; o protocolo é validado contra o LM Studio local, que serve os mesmos formatos.
- Permissões: cada runtime de conta recebe o mesmo perfil mínimo de chat dos adaptadores nativos (`agent:chat`, delegação e ações de mundo; escrita, comando, rede e gasto continuam pedindo aprovação). O perfil só é dado a ids que pertencem a uma conta cadastrada (`PermissionManager.resolveFallbackProfile`); qualquer outro id segue default-deny, e perfis editados pelo Master nunca são substituídos.
- Conversa sem personagem continua fora do escopo (alternativa 2): a aba **Conversas** da Central pede a personagem que apresenta a conversa, mas quem responde é o agente escolhido.

## 4.1 Evidência de implementação (2026-12-10)

| Item | Evidência |
|---|---|
| Duas contas do mesmo provedor, instâncias separadas | `agent-unification.live.test.ts` (`openai` e `prov_…` vivos ao mesmo tempo) |
| Dois agentes na mesma conta, modelos e prompts diferentes, ambos executam | idem: Revisora em `nvidia/nemotron-3-nano-4b`, Redatora em `google/gemma-4-e4b` |
| Troca de agente mantendo histórico | idem: a Redatora (outro modelo) responde citando a pergunta feita à Revisora |
| Cancelamento real | idem: cancelado após 5–7 deltas, mensagem `interrupted` com texto parcial |
| Reinício | idem: banco reaberto, contas, sessão, agente escolhido e histórico recuperados; a conversa continua |
| Fluxo com dois agentes diferentes | `multiagent-unification.live.test.ts`: Redatora (conta LM Studio, adaptador nativo) → handoff → Revisora (conta OpenAI, adaptador cloud) → decisão de revisão persistida |
| Protocolos OpenAI e Anthropic (SDK oficial) | `cloud-adapters.test.ts` (live) |

## 5. Aprovação

| Papel | Nome | Data | Decisão |
|---|---|---|---|
| Master | Pisho | 2026-12-10 | Aprovada |
