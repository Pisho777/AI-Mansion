---
title: 'Integração nativa com Claude Code, Codex e Antigravity'
adr-number: 015
status: accepted
date: 2026-12-16
authors: ['Claude Code']
tags: ['arquitetura', 'adapters', 'integração', 'segurança']
related-adrs: ['006', '008', '009', '011', '012']
---

# ADR-015 — Integração nativa com os agentes instalados

## 1. Contexto

O usuário já tem assinaturas e conversas no Claude Code, no Codex e no Antigravity. Antes desta decisão, o app pedia configuração manual, dependia de login no terminal, perdia o contexto em algumas situações e não mostrava conversas criadas fora dele.

O app precisa funcionar no computador de qualquer usuário, sem preparo técnico: instalar, abrir, autorizar e usar.

## 2. Decisão

### 2.1 Agente nativo primeiro

O login e a assinatura do próprio agente vêm antes de API keys, que continuam como alternativa. O app nunca troca sozinho de um para o outro. Vários cadastros que usam o mesmo login são mostrados como uma só conta e uma só cota.

### 2.2 Descoberta, autorização e login

- A busca parte das variáveis do perfil do Windows e cobre PATH, instaladores oficiais, winget, npm, apps de desktop e extensões do VS Code. Não há caminho fixo de um computador.
- Nenhum agente é executado antes de o usuário autorizar. A tela lista o que será acessado.
- O login é feito pela página oficial do agente, aberta no navegador. O app só abre endereços de uma lista de domínios oficiais. Senhas e tokens não são lidos nem copiados.

### 2.3 Instalação

- Só aparece para agente não encontrado e sempre pede confirmação, com o pacote, as dependências e os termos que serão aceitos.
- Usa `winget install --id <pacote> --exact --source winget`. O app procura o agente de novo no fim, e é essa busca que decide se deu certo, não o texto do winget.
- Programas auxiliares que vêm no mesmo pacote nunca são confundidos com o agente.

### 2.4 Conversas existentes

| Ação | Codex | Antigravity | Claude Code |
|---|---|---|---|
| Listar e ler | `thread/list`, `thread/read` | `session/list`, `session/load` | Arquivos de conversa, só leitura |
| Checar se pode continuar | Cópia temporária (`thread/fork` com `ephemeral`) | `session/load` | `--resume --fork-session --no-session-persistence`, sem mensagem |
| Continuar | `thread/resume` | `session/resume` | `--resume` |
| Continuar em cópia | `thread/fork` | `session/fork` | Não oferecido |

- Histórico encontrado não é o mesmo que conversa retomável. Cada conversa é checada quando o usuário a abre, sem enviar mensagem ao modelo.
- A conversa continua com o agente. O app guarda o ID nativo e copia só as últimas 30 mensagens, para leitura.
- Cada turno envia só a mensagem nova. Se o agente não conseguir retomar, a tela avisa que a conversa recomeçou.

### 2.5 Cota e contexto

O app mostra a cota do Codex e do Antigravity, o uso do contexto após cada turno e o tamanho da conversa antes de continuar (Claude Code e Antigravity). O aviso aparece a partir de 80% da cota ou do contexto, e de 100 mil tokens no tamanho da conversa.

## 3. Limitações conhecidas

- O Claude Code não tem comando que devolva a cota ao app, e o formato dos seus arquivos de conversa é interno e pode mudar. A leitura tolera linhas desconhecidas.
- O Codex não informa o tamanho da conversa antes do primeiro turno.
- O aplicativo Antigravity e o CLI guardam conversas em lugares separados. O app vê as do CLI e não presume que sejam intercambiáveis.
- O login do Antigravity pertence ao usuário do Windows. Duas contas pedem dois usuários do Windows.
- O app não sabe se uma conversa está aberta em outro programa. Por isso avisa e oferece a cópia.
- Não há botão para compactar. A compactação automática fica com cada agente.

## 4. Validação

- Codex e Antigravity: login existente, lista, leitura, continuação, reinício do app e cota foram conferidos no app completo com os agentes reais. A cópia foi conferida no Antigravity dentro do app e no Codex só pelo protocolo.
- **Claude Code: pendente.** Login completo, continuação e contexto só contam como validados após o login de um usuário real.
- **Instalação: testada com um winget simulado.** Falta uma instalação real.
- **Pendente:** conferir no cliente 3D as telas de conversas, cota e instalação, e repetir o fluxo inteiro em um perfil limpo do Windows.

## 5. Consequências

- Código em `src/main/native-agents/`, com um caminho por agente e um contrato pequeno em `src/shared/types/native-agents.ts`.
- Os testes com agentes reais gastam cota e só rodam com `AI_MANSION_LIVE_NATIVE`.
- Não há infraestrutura de SaaS. Uso comercial ou hospedado exige rever os termos de cada fornecedor.
