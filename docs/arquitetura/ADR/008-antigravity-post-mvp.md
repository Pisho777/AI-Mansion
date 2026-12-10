---
title: 'Google Antigravity Integration — Reavaliação e POC'
adr-number: 008
status: accepted
date: 2026-11-24
decided-date: '2026-11-27'
authors: ['Coordenadora Fase 0']
tags: ['arquitetura', 'integracao', 'antigravity', 'google-one', 'acp', 'headless', 'poc']
related-adrs: ['001', '005', '006', '009']
---

# ADR-008 — Google Antigravity: Reavaliação e POC de Integração (MVP)

**Status da decisão:** Aceita pelo Master em 10/12/2026 (manter Antigravity no escopo e seguir a POC). A escolha entre as recomendações A/B/C continua dependendo do resultado da POC.
**Data da decisão do Master:** 27/11/2026 — Manter Antigravity no escopo; investigar integração
viável.

---

## 1. Contexto e Problema

O Master decidiu que o Google Antigravity deve permanecer como um agente importante na arquitetura
do AI MANSION. O Master contratou um plano **Google One de quatro anos**, indicando interesse
estratégico em aproveitar o ecossistema Google.

Esta ADR substitui a decisão anterior de "Pós-MVP (Excluir do MVP)" e autoriza uma Prova de Conceito
(POC) para avaliar viabilidade técnica de integração no MVP.

**Diretriz do Master:** Não abandonar a integração por dificuldades técnicas. Investigar, testar e
encontrar solução compatível com interfaces oficialmente disponibilizadas pelo Google.

---

## 2. Disponibilidade do Google Antigravity no Sistema

### 2.1. Instalação Local Encontrada

| Componente                 | Caminho                                                             | Versão | Notas                          |
| -------------------------- | ------------------------------------------------------------------- | ------ | ------------------------------ |
| Executável principal       | `C:\Users\higor\AppData\Local\Programs\antigravity\Antigravity.exe` | 44.9.1 | Electron GUI app               |
| CLI wrapper                | `C:\Users\\higor\AppData\Roaming\Antigravity\bin\agy-node.cmd`      | —      | Wrapper para `node` + Electron |
| Binário do language server | `...\resources\bin\language_server.exe`                             | —      | Servidor interno               |
| Estado do usuário          | `...\AppData\Roaming\Antigravity\app_storage.json`                  | —      | Credenciais e configurações    |

### 2.2. CLI Disponível?

**Não.** Não há binário CLI `agy` separado instalado no sistema. O `Antigravity.exe` é um aplicativo
Electron GUI que não expõe comandos CLI (`agy acp`, `agy -p`, etc.) diretamente via linha de
comando. Tentativas de invocar `--help`, `-p`, `acp` não produzem saída.

**Implicação:** A POC não pode ser executada com a instalação atual. Seria necessário instalar o CLI
separado (`npm install -g @google/antigravity` ou similar) para testar ACP e Headless mode.

---

## 3. Alternativas de Integração Investigadas

### A. ACP — Agent Client Protocol

**Documentação oficial:** https://antigravity.google/docs/cli/acp/

**Comando:** `agy acp [flags]`

**Mecanismo:** O editor lança `agy acp` como subprocesso; comunicação bidirecional via JSON-RPC
sobre `stdin`/`stdout`.

**Recursos suportados (conforme documentação):**

| Recurso                      | Status | Detalhes                                         |
| ---------------------------- | ------ | ------------------------------------------------ |
| Inicialização do servidor    | ✅     | `agy acp` inicia servidor ACP                    |
| Comunicação JSON-RPC         | ✅     | stdin/stdout                                     |
| Gerenciamento de sessões     | ✅     | `conversation_id` retornado                      |
| Envio de mensagens           | ✅     | Prompts via JSON-RPC                             |
| Recebimento de eventos       | ✅     | Notificações via stdout                          |
| Identificação de ferramentas | ✅     | `tool_name`, `tool_info` em events               |
| Solicitações de permissão    | ✅     | Permission requests via JSON-RPC                 |
| Aprovação/rejeição           | ✅     | Resposta via JSON-RPC                            |
| Cancelamento de tarefas      | ✅     | Cancelamento suportado                           |
| Múltiplas sessões            | ✅     | `conversation_id` isola sessões                  |
| Isolamento por processo      | ⚠️     | Não confirmado para `--process-per-session`      |
| Compatibilidade ADR-009      | ✅     | JSON-RPC bidirecional mapeia para `AgentAdapter` |

**Exemplo de evento ACP (conforme documentação):**

```json
{"event":"init","conversation_id":"...","init":{"cwd":"...","tools":["ask_permission","run_command","write_to_file"],"permission_mode":"request-review"}}
{"event":"step_update","step_update":{"step_index":0,"state":"DONE","step_type":"user_input"}}
{"event":"step_update","step_update":{"step_index":3,"state":"DONE","step_type":"agent_response","text_delta":"..."}}
{"event":"result","result":{"status":"SUCCESS","response":"..."}}
```

**Limitações conhecidas:**

- Requer instalação do CLI `agy` separado (não presente no sistema)
- Autenticação prévia necessária (sessão interativa ou `agy acp --login`)
- Permissões bloqueiam execução se não aprovadas

---

### B. Headless Stream JSON

**Documentação oficial:** https://antigravity.google/docs/cli/headless

**Comando:** `agy -p "prompt" --output-format stream-json`

**Mecanismo:** Envio de prompt único não-interativo; emite NDJSON (uma linha JSON por evento) para
`stdout`; diagnóstico vai para `stderr`.

**Eventos emitidos (conforme documentação):**

| Evento        | Payload       | Emissão                                        |
| ------------- | ------------- | ---------------------------------------------- |
| `init`        | `init`        | Uma vez, no início do stream                   |
| `step_update` | `step_update` | Para cada transição de etapa ou delta de texto |
| `result`      | `result`      | Uma vez, ao final                              |

**Campos de `step_update`:**

| Campo              | Tipo   | Descrição                                            |
| ------------------ | ------ | ---------------------------------------------------- |
| `conversation_id`  | string | ID da conversa                                       |
| `step_index`       | number | Índice zero-based da etapa                           |
| `state`            | string | `ACTIVE` ou `DONE`                                   |
| `step_type`        | string | `user_input`, `agent_response`, `tool`, `checkpoint` |
| `tool_name`        | string | Nome canônico da ferramenta                          |
| `text_delta`       | string | Fragmento incremental de resposta                    |
| `duration_seconds` | number | Duração da etapa                                     |
| `usage`            | object | Uso de tokens por etapa                              |
| `tool_info`        | object | Detalhes da invocação da ferramenta                  |
| `subagent_info`    | object | Detalhes da invocação de subagente                   |

**Status terminal:**

| Status        | Significado                 |
| ------------- | --------------------------- |
| `SUCCESS`     | Concluído com resposta      |
| `ERROR`       | Erro na execução            |
| `CANCELED`    | Cancelado                   |
| `INTERRUPTED` | Interrompido (SIGINT)       |
| `INVALID`     | Estado inválido             |
| `WAITING`     | Aguardando entrada          |
| `RUNNING`     | Não atingiu estado terminal |

**Flag de referência:**

| Flag                             | Padrão  | Descrição                         |
| -------------------------------- | ------- | --------------------------------- |
| `-p`, `--print`, `--prompt`      | —       | Prompt único não-interativo       |
| `--output-format`                | `text`  | `text`, `json`, ou `stream-json`  |
| `--input-format`                 | `text`  | `text` ou `stream-json`           |
| `--json-schema`                  | —       | Schema para output estruturado    |
| `--model`                        | —       | Modelo para esta execução         |
| `--agent`                        | —       | Agente para esta execução         |
| `--continue`, `-c`               | `false` | Continuar conversa mais recente   |
| `--conversation`                 | —       | Retomar conversa por ID           |
| `--dangerously-skip-permissions` | `false` | Auto-aprovar todas as ferramentas |
| `--print-timeout`                | `0s`    | Tempo máximo de espera            |
| `--sandbox`                      | `false` | Restrições de sandbox terminal    |

**Exemplo de evento de ferramenta:**

```json
{
  "event": "step_update",
  "step_update": {
    "step_index": 4,
    "state": "DONE",
    "step_type": "tool",
    "tool_name": "run_command",
    "duration_seconds": 0.07,
    "tool_info": {
      "name": "run_command",
      "parameters": { "CommandLine": "echo hello" },
      "output": "hello\r\n"
    }
  }
}
```

**Limitações conhecidas:**

- Single-shot: um prompt por execução, não conversação contínua
- Sem reconexão automática; cada execução é independente
- `--dangerously-skip-permissions` desabilita aprovações (não usar em produção)
- Não há streaming de estados operacionais granulares (ex: `thinking` não é um `step_type`)

---

### C. SDK Python

**Documentação oficial:** https://antigravity.google/docs/sdk/lifecycle

**Considerações:**

| Aspecto                     | Avaliação                                           |
| --------------------------- | --------------------------------------------------- |
| Hooks de ciclo de vida      | Disponíveis no SDK Python                           |
| Eventos de execução         | Disponíveis                                         |
| Hooks de ferramentas        | Disponíveis                                         |
| Controle de permissões      | Via SecurityManager do AI MANSION                   |
| Persistência de sessões     | Disponível via SDK                                  |
| Integração Electron/Node.js | Requer bridge Python→Node (estdio, socket, ou HTTP) |

**Recomendação:** Considerar apenas se ACP e Headless não atenderem requisitos. Não introduzir
Python como dependência principal sem vantagem técnica comprovada.

---

## 4. Google One e Disponibilidade de Recursos

### 4.1. Planos que Incluem Antigravity

| Plano               | Preço       | Acesso Antigravity | Rate Limits | Modelos Disponíveis                    |
| ------------------- | ----------- | ------------------ | ----------- | -------------------------------------- |
| Google AI Plus      | $4,99/mês   | Limitado           | Limitado    | Gemini 4 Hydrogen, Claude 4.6, GPT-OSS |
| Google AI Pro       | $19,99/mês  | Expandido          | Expandido   | + Gemini 4 Neon, Carbon, Argon         |
| Google AI Ultra 5x  | $99,99/mês  | Maior              | Maior       | Todos + prioridade                     |
| Google AI Ultra 20x | $199,99/mês | Maior              | Maior       | Todos + prioridade máxima              |

### 4.2. Google One ≠ Google AI Pro/Ultra

**Não presumir equivalência.** Google One é armazenamento; Google AI é assinatura de IA. O Master
possui Google One de 4 anos, mas isso **não garante** acesso ao Antigravity ou a modelos avançados.

### 4.3. Informações Necessárias para Confirmação

O Master deve confirmar:

1. Qual modalidade exata do Google One possui
2. Se inclui Google AI Pro ou Ultra
3. Se há benefícios específicos de Antigravity ativos
4. Quais modelos estão disponíveis na conta

---

## 5. Requisitos Funcionais da Integração

A POC deve avaliar:

| Requisito                                     | Método Recomendado               | Status na POC |
| --------------------------------------------- | -------------------------------- | ------------- |
| Inicialização e encerramento do agente        | ACP / Headless                   | Pendente      |
| Envio de mensagens e tarefas                  | ACP / Headless                   | Pendente      |
| Recebimento de respostas                      | ACP / Headless                   | Pendente      |
| Streaming de eventos                          | ACP / Headless (`stream-json`)   | Pendente      |
| Identificação de execução de ferramentas      | ACP / Headless (`tool_info`)     | Pendente      |
| Identificação de subagentes                   | ACP / Headless (`subagent_info`) | Pendente      |
| Solicitação de aprovação ao usuário           | ACP (permission requests)        | Pendente      |
| Aprovação e rejeição de operações             | ACP (JSON-RPC response)          | Pendente      |
| Cancelamento de tarefas                       | ACP / Headless                   | Pendente      |
| Recuperação de falhas                         | ACP (reconexão)                  | Pendente      |
| Gerenciamento de sessões independentes        | ACP (`conversation_id`)          | Pendente      |
| Atualização estados visuais por eventos reais | ACP / Headless                   | Pendente      |

---

## 6. Segurança e Arquitetura

### 6.1. Conformidade com ADRs

| ADR       | Requisito                  | Como o Antigravity se Encaixa                                                         |
| --------- | -------------------------- | ------------------------------------------------------------------------------------- |
| ADR-001   | Electron                   | Executável Electron local; integração via processo filho                              |
| ADR-009   | Arquitetura de adaptadores | `AgentAdapter` universal; `codex`/`ollama`/`hermes` já implementados                  |
| Segurança | Permissões granulares      | `ask_permission` tool; aprovação explícita; não usar `--dangerously-skip-permissions` |
| Segurança | Isolamento de sessões      | `conversation_id` isola sessões                                                       |
| Segurança | Proteção de credenciais    | `SecretsManager` + `safeStorage` (DPAPI); não expor ao Renderer                       |

### 6.2. Limites de Segurança

- **Não usar** `--dangerously-skip-permissions` como solução para dificuldades
- **Não considerar** processo separado como sandbox suficiente
- **Validar** todos os eventos recebidos antes de distribuir via IPC
- **Separar** fechar conexão e interromper execução remota

---

## 7. Prova de Conceito (POC)

### 7.1. Escopo da POC

A POC deve testar prioritariamente ACP. Se ACP apresentar limitações, testar Headless Stream JSON
como alternativa.

A POC deve demonstrar (quando tecnicamente possível):

1. Conexão com o Antigravity
2. Inicialização de uma sessão
3. Envio de uma mensagem
4. Recebimento da resposta
5. Recebimento de eventos durante execução
6. Identificação de uma chamada de ferramenta
7. Tratamento de uma solicitação de permissão
8. Cancelamento de uma execução
9. Encerramento correto da sessão

### 7.2. Limites da POC

- Operações inofensivas em ambiente controlado
- Nenhuma alteração destrutiva ou comando perigoso
- Não implementar integração completa no AI MANSION ainda
- Código em diretório isolado, somente se necessário

### 7.3. Bloqueio para Execução da POC

**O CLI `agy` não está instalado no sistema.** A POC não pode ser executada sem instalar o CLI
separado. Documentar como pré-requisito.

---

## 8. Critérios de Aceitação e Recomendação

### 8.1. Critérios de Aceitação

| Critério                             | A   | B   | C   |
| ------------------------------------ | --- | --- | --- |
| Conexão estabelecida                 | ✅  | ⚠️  | ❌  |
| Sessão inicializada                  | ✅  | ⚠️  | ❌  |
| Mensagem enviada e resposta recebida | ✅  | ⚠️  | ❌  |
| Eventos de ferramenta identificados  | ✅  | ⚠️  | ❌  |
| Solicitação de aprovação tratada     | ✅  | ⚠️  | ❌  |
| Cancelamento funciona                | ✅  | ⚠️  | ❌  |
| Estados visuais mapeáveis            | ✅  | ⚠️  | ❌  |
| Compatível com ADR-009               | ✅  | ⚠️  | ❌  |

### 8.2. Recomendações Possíveis ao Master

| Recomendação                 | Significado                               | Próximo Passo                                                  |
| ---------------------------- | ----------------------------------------- | -------------------------------------------------------------- |
| **A — Viável**               | Pode avançar para implementação no MVP    | Implementar `AntigravityAdapter`                               |
| **B — Viável com ressalvas** | Pode avançar após resolver limitações     | Resolver limitações, então implementar                         |
| **C — Inviável no momento**  | Documentar obstáculos; propor alternativa | Manter ADR-008 como Proposed; reavaliar quando Google suportar |

---

## 9. Referências

- [ACP Documentation](https://antigravity.google/docs/cli/acp/)
- [Headless Mode Documentation](https://antigravity.google/docs/cli/headless)
- [Antigravity Plans](https://antigravity.google/docs/plans/)
- [Antigravity Models](https://antigravity.google/docs/models/)
- [Google AI Ultra Benefits](https://support.google.com/googleone/answer/16286513)
- [Antigravity CLI Reference](https://antigravity.google/docs/cli/reference)

---

## 10. Aprovação

| Papel  | Nome  | Data       | Decisão                                             |
| ------ | ----- | ---------- | --------------------------------------------------- |
| Master | Pisho | 27/11/2026 | ☐ Aprova (A/B) / ☐ Rejeita (C) / ☐ Solicita revisão |

**Registro formal:**

- **Decisão do Master (27/11/2026):** Antigravity permanece no escopo; investigar integração viável
- **Status ADR-008:** `accepted` em 10/12/2026 pelo Master; a recomendação A/B/C segue dependendo da POC
- **Bloqueio:** CLI `agy` não instalado localmente; POC não executável sem instalação adicional

---

## 11. Registro de Consolidação (27/11/2026)

| Item                             | Status | Detalhes                                                         |
| -------------------------------- | ------ | ---------------------------------------------------------------- |
| ADR-008 revisada                 | ✅     | Substitui decisão anterior de Pós-MVP                            |
| ACP investigado                  | ✅     | Documentação oficial consultada; protocolo JSON-RPC bidirecional |
| Headless Stream JSON investigado | ✅     | NDJSON com eventos `init`, `step_update`, `result`               |
| SDK Python avaliado              | ✅     | Considerar apenas se ACP/Headless não atenderem                  |
| Google One investigado           | ✅     | Google One ≠ Google AI Pro/Ultro; confirmação necessária         |
| POC preparada                    | ⚠️     | Não executável sem CLI `agy` instalado                           |
| Compatibilidade ADR-009          | ✅     | JSON-RPC mapeia para `AgentAdapter` universal                    |
