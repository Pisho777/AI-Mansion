# Fase "Unificação e gerenciamento real de provedores e agentes" — Plano técnico

**Data:** 2026-12-10 · **Responsável:** Claude Code · **Branch:** `claude/project-thread-a946jw` (a partir de `release/v1.0.0` @ `0c1f8d1`)
**Documento-fonte:** `docs/IA-Report/Resumo executivo .md` (pesquisa). A pesquisa orienta, mas não prova nada sobre o código: todo diagnóstico abaixo foi conferido no código.

> Observação sobre a pesquisa: alguns comandos citados nela não correspondem às ferramentas reais
> (ex.: "`pip install codex`", "`claude gen --stream`", "`claude chat --stream`"). Este plano segue os
> mecanismos que já estão implementados e validados no repositório (ADR-005/006/007/008 e os adaptadores
> `codex-adapter.ts`, `claude-code-adapter.ts`, `antigravity-adapter.ts`), não esses comandos.

## 1. Estado real auditado (2026-12-10)

| # | Diagnóstico | Evidência no código | Situação |
|---|---|---|---|
| D1 | Provedores cloud (OpenAI, Anthropic, Google, NVIDIA) têm catálogo, conta, chave DPAPI e descoberta de modelos, mas **nenhum adaptador executável**. `buildAdapterConfig` cai no ramo `mock`; `saveProvider` nem registra o adaptador. Vincular uma personagem a uma conta OpenAI grava `agentId: 'openai'`, que não existe no `AdapterRegistry` → `AGENT_UNAVAILABLE`. | `provider-manager.ts` (`saveProvider`, `buildAdapterConfig`), `adapters/index.ts` (factories), `adapter-worker.ts` | Confirmado |
| D2 | Múltiplas contas do mesmo provedor colidem em tempo de execução: o `adapterId` padrão é o `providerKind`, então a 2ª conta Ollama/Hermes/OpenAI substitui a instância da 1ª no registry. | `provider-manager.ts` `saveProvider` (`adapterId = existing?.adapterId ?? input.providerKind`) | Confirmado |
| D3 | O agente operacional (`OrganizationalAgentProfile`) aponta para um **adaptador** (`providerAdapterId`), não para uma **conta**; a tela de perfis lista `KNOWN_ADAPTERS` + adaptadores do registry, nunca as contas cadastradas. | `organization.ts`, `AgentProfilesTab.tsx:53` | Confirmado |
| D4 | O chat é centrado na personagem: o prompt de sistema, ferramentas e permissões do agente operacional **não** entram no turno; só a personalidade social. A sessão não registra agente, conta nem modelo efetivo. | `mansion-runtime.ts` (`sendConversationMessage`, `ensureSession` só com `socialSystemPrompt`) | Confirmado |
| D5 | `bindAgentToProvider` grava só o `adapterId` na personagem/perfil, perdendo a conta escolhida. | `provider-manager.ts` `bindAgentToProvider` | Confirmado |
| D6 | Foco/visibilidade da Central com o Godot aberto | `src/main/index.ts` (janela da Central) | A reproduzir no Bloco E |

O que **já funciona e deve ser preservado**: Hermes (ADR-005, validado ao vivo), Antigravity via `agy acp` (validado ao vivo), Claude Code headless `stream-json` (implementado, sem login neste PC), Codex JSON-RPC stdio (implementado, CLI não instalada neste PC), Ollama/LM Studio (ADR-007), `SecretsManager` DPAPI, catálogo de provedores, `provider_models`, orquestrador com handoff/revisão/aprovação.

## 2. Modelo de domínio alvo (ADR-012)

`Provider` (catálogo estático por `providerKind`) → `Account` (`provider_configs`, uma instância de runtime própria por conta) → `Model` (`provider_models`) · `Runtime/Adapter` (factory por `providerKind`, instância por conta) · `Agent` (`OrganizationalAgentProfile` + `providerConfigId`) · `Character` (opcional, ligada ao agente) · `Conversation` (sessão com `agentProfileId`/`providerConfigId`/modelo efetivo, mensagens com metadados da execução) · `Task` (orquestrador existente).

## 3. Tarefas

| ID | Bloco | Tarefa | Depende de | Critério de aceite |
|---|---|---|---|---|
| UNI-A1 | A | ADR-012 (modelo de domínio e adaptadores cloud) | — | ADR proposta ao Master |
| UNI-A2 | A | Contratos: `providerConfigId` no agente, `cloud` no `AdapterConfig`, novos `providerKind`, sessão com agente/conta | A1 | typecheck verde, migração v9 aplicada sem perda |
| UNI-A3 | A | Resolvedor de vínculo efetivo (sessão → agente → conta → adaptador/modelo/prompt) | A2 | teste com banco real em disco |
| UNI-B1 | B | `adapterId` único por conta adicional; registrar adaptador para contas cloud | A2 | 2 contas do mesmo provedor vivas ao mesmo tempo |
| UNI-B2 | B | Persistência e reinício: contas, modelos e vínculos sobrevivem ao restart | B1 | teste de reabertura do banco |
| UNI-C1 | C | Adaptador OpenAI Chat Completions (OpenAI e NVIDIA NIM) | A2 | turno real em servidor compatível; nuvem bloqueada sem chave |
| UNI-C2 | C | Adaptador Anthropic Messages | A2 | idem |
| UNI-C3 | C | Adaptador Google Gemini `streamGenerateContent` | A2 | idem |
| UNI-C4 | C | Revalidar Hermes, Antigravity, LM Studio ao vivo; Claude Code e Codex com bloqueio registrado | — | evidência real |
| UNI-D1 | D | Agentes ligados a contas (UI de perfis lista contas e modelos), criar agente sem personagem, duplicar | A3, B1 | 2 agentes, mesma conta, modelos/prompts diferentes, ambos executam |
| UNI-E1 | E | Seleção de agente na conversa (IPC + bridge), prompt operacional aplicado, metadados por execução, cancelamento real | A3 | enviar, stream, cancelar, histórico após restart |
| UNI-E2 | E | Foco da Central com Godot aberto | — | reproduzido e corrigido, ou registrado como não reproduzido |
| UNI-F1 | F | Fluxo real com 2 agentes diferentes (handoff e revisão registrados) | D1 | execução real persistida |

## 4. Riscos

- **Trabalho paralelo** em UI visual/Godot: este bloco evita editar `godot/` e o visual do VN; mudanças no Godot ficam restritas ao cliente de dados (`backend_client.gd`) se necessárias.
- **Sem chaves cloud neste PC**: os adaptadores cloud são validados contra o protocolo real servido localmente pelo LM Studio (compatível com OpenAI e Anthropic). Isso prova o protocolo, não a conta. A validação com conta real fica bloqueada até haver chave.
- **Claude Code sem login** e **Codex não instalado**: bloqueios externos, dependem do usuário.
- **Migração de banco**: só colunas novas e campos opcionais em `data_json`; nada removido.
