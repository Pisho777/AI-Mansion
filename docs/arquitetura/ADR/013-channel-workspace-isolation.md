---
title: 'Canal (Channel) como fronteira de isolamento da Video Production Farm'
adr-number: 013
status: accepted
approved-by: Master (2026-12-13)
date: 2026-12-13
authors: ['Claude Code']
tags: ['arquitetura', 'segurança', 'backend', 'orquestração', 'farm']
related-adrs: ['009', '012']
---

# ADR-013 — Canal como fronteira de isolamento

## 1. Contexto

O Master pediu (2026-12-13) que o AI MANSION administre uma farm de produção de vídeos com vários
canais, cada um com equipe, memória, arquivos, contas, ferramentas e fila próprios, e com isolamento
imposto no backend. A auditoria (`docs/Planejamento/Video-Production-Farm-Auditoria-e-Plano.md`, §3)
mostrou que hoje nada carrega escopo além de departamento, que a seleção de agentes aceita qualquer
agente do cargo e que a resolução de raízes de arquivo cai para as raízes globais quando a raiz do
projeto é inválida.

## 2. Decisão

1. **Nova entidade `Channel`** (tabela `channels`), com id permanente `ch_<uuid>` e slug imutável.
   Configurações, identidade, regras editoriais e de publicação ficam em `data_json`. Publicação
   começa sempre com aprovação humana obrigatória; o campo de auto-publicação só pode ser ligado com
   registro de autorização do Master.
2. **Escopo por coluna `channel_id`** (nula = recurso global, comportamento atual) nas tabelas que
   representam trabalho ou contexto: `organizational_agents`, `workflow_definitions`, `projects`,
   `tasks`, `sessions`, `deliverable_versions`, `task_handoffs`, `review_decisions`, `audit_logs`.
   Migração v10, só aditiva.
3. **Tabelas próprias do canal:** `channel_accounts` (contas autorizadas), `channel_tool_grants`
   (ferramentas habilitadas e configuração), `channel_knowledge` (memória/base de conhecimento).
4. **Isolamento no repositório**, não só na interface: gravar recurso de canal que referencie
   recurso de outro canal falha com `ChannelScopeError` (`PermissionError`). Handoff só entre
   tarefas do mesmo canal. Conta de agente de canal precisa estar autorizada no canal.
5. **Isolamento no orquestrador** (reuso do `OrchestratorEngine`, sem segundo motor): tarefas herdam
   `channelId` do projeto; a seleção de agentes considera só agentes do canal; a raiz de arquivos é
   o workspace do canal e falha fechada.
6. **Workspace em disco** em `<userData>/workspaces/<channelId>/` com subpastas fixas; toda
   resolução de caminho passa por `realpath` e rejeita `..`, caminhos absolutos e links/junções que
   saiam do canal.
7. **Cargos reutilizáveis globais; agentes por canal.** Cargos (`organizational_roles`) continuam
   globais (definições). Agentes (instâncias) pertencem a um canal. Duplicar um agente nunca copia
   memória nem sessões.
8. **Orquestrador global = leitura de metadados.** `FarmOverview` agrega contagens, estados e falhas
   por canal, sem conteúdo de tarefas, entregáveis ou conversas. Conteúdo integral de um canal exige
   concessão explícita, registrada em `audit_logs`.

## 3. Alternativas consideradas

1. **Usar `Department` como canal** — rejeitada: departamento é estrutura organizacional dentro de
   uma equipe (pode haver vários por canal) e não tem workspace, contas nem memória.
2. **Um banco SQLite por canal** — rejeitada por ora: duplicaria migrações, backup e o orquestrador;
   o isolamento lógico com validação no repositório atende e mantém um só motor. Pode ser revisto se
   houver exigência de exportar/excluir canal como arquivo.
3. **Isolamento só na Central** — rejeitada pela especificação (§3.1).

## 4. Consequências

- Bancos v9 continuam válidos; recursos antigos ficam globais (`channel_id` nulo) e funcionam como
  antes.
- Recurso global (agente sem canal) não pode ser usado por projeto de canal; o Master precisa criar
  a equipe do canal.
- Testes de acesso cruzado passam a fazer parte da suíte (`src/main/channels/__tests__`).

## 5. Aprovação

| Papel  | Nome  | Data | Decisão  |
| ------ | ----- | ---- | -------- |
| Master | Pisho | —    | Pendente |
