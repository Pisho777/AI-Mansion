# AI MANSION — Antigravity POC Report
## Prova de Conceito: Integração do Google Antigravity

**Data:** 2026-11-27  
**Versão:** 1.0  
**Autor:** Hermes (investigação arquitetural)  
**Status:** POC não executável — CLI `agy` não instalado  
**Destino:** `D:\Github\AI MANSION\docs\Planejamento\Antigravity-POC-Report.md`

---

## 1. Ambiente Utilizado

| Componente | Caminho | Versão | Estado |
|------------|---------|--------|--------|
| Antigravity Desktop | `C:\Users\higor\AppData\Local\Programs\antigravity\Antigravity.exe` | 44.9.1 | Instalado (GUI Electron) |
| CLI Wrapper | `...\AppData\Roaming\Antigravity\bin\agy-node.cmd` | — | Wrapper Node → Electron |
| CLI `agy` binário | — | — | **Não instalado** |
| language_server.exe | `...\resources\bin\language_server.exe` | — | Presente (servidor interno) |
| Node.js | `C:\Users\higor\node-v22.14.0\` | 22.14.0 | Instalado |
| Python | — | — | Não verificado |

---

## 2. Métodos de Integração Investigados

### 2.1. ACP — Agent Client Protocol

**Status:** Documentação oficial consultada; não testado (CLI não instalado)

**Mecanismo:** `agy acp` inicia servidor ACP; comunicação JSON-RPC sobre stdin/stdout

**Evidence from documentation:**
- Comando: `agy acp [flags]`
- Autenticação: reusa credenciais de sessão interativa ou `agy acp --login`
- Eventos: `init`, `step_update`, `result` (NDJSON)
- Step types: `user_input`, `agent_response`, `tool`, `checkpoint`
- Tool info: `tool_name`, `parameters`, `output`, `tool_call_id`
- Subagent info: `subagent_info` object
- Permission mode: `request-review` (default), `always-proceed` (skip-permissions)

**Limitações identificadas na documentação:**
- Requer instalação do CLI `agy` separado
- Autenticação prévia necessária
- `--dangerously-skip-permissions` desabilita aprovações (não usar em produção)

### 2.2. Headless Stream JSON

**Status:** Documentação oficial consultada; não testado (CLI não instalado)

**Mecanismo:** `agy -p "prompt" --output-format stream-json` emite NDJSON para stdout

**Eventos emitidos:**
| Evento | Emissão |
|--------|---------|
| `init` | Uma vez, no início |
| `step_update` | Para cada etapa |
| `result` | Uma vez, ao final |

**Step types:** `user_input`, `agent_response`, `tool`, `checkpoint`  
**States:** `ACTIVE`, `DONE`  
**Tool info:** `name`, `parameters`, `output`, `tool_call_id`

**Flag de referência:**
| Flag | Padrão |
|------|--------|
| `-p`, `--print`, `--prompt` | — |
| `--output-format` | `text` |
| `--dangerously-skip-permissions` | `false` |
| `--print-timeout` | `0s` |

**Limitações identificadas:**
- Single-shot (um prompt por execução)
- Não há streaming de estados operacionais granulares (ex: `thinking` não é step_type)
- Sem reconexão automática

### 2.3. SDK Python

**Status:** Avaliado teoricamente; não testado

**Recomendação:** Considerar apenas se ACP e Headless não atenderem requisitos. Não introduzir Python como dependência principal sem vantagem técnica comprovada.

---

## 3. Google One e Recursos

### 3.1. Encontrado no Sistema

O usuário possui uma pasta `antigravity` em `C:\Users\higor\AppData\Local\` e `AppData\Roaming\Antigravity\`, indicando que o Antigravity desktop está instalado e possivelmente autenticado.

### 3.2. Informações Necessárias para Confirmação

O Master deve confirmar:
1. Qual modalidade exata do Google One possui
2. Se inclui Google AI Pro ou Ultra
3. Se há benefícios específicos de Antigravity ativos
4. Quais modelos estão disponíveis na conta

**Não presumir equivalência:** Google One (armazenamento) ≠ Google AI Pro/Ultra (IA).

---

## 4. Testes Executados

| Teste | Objetivo | Resultado | Motivo |
|-------|----------|-----------|--------|
| Invocar `Antigravity.exe --help` | Verificar CLI | Sem saída | App Electron GUI não expõe CLI |
| Invocar `Antigravity.exe acp` | Testar ACP | Sem saída | App Electron GUI não expõe CLI |
| Invocar `Antigravity.exe -p` | Testar headless | Sem saída | App Electron GUI não expõe CLI |
| Localizar binário `agy` | Encontrar CLI | Não encontrado | Não instalado no sistema |

---

## 5. Problemas Encontrados

| Problema | Impacto | Mitigação |
|----------|---------|-----------|
| CLI `agy` não instalado | POC não executável | Instalar CLI separado (`npm install -g @google/antigravity` ou equivalente) |
| Antigravity.exe é GUI Electron | Não aceita argumentos CLI | Usar binário CLI separado quando disponível |
| Nenhum teste de integração real | Não há evidências de funcionamento | Executar POC após instalação do CLI |

---

## 6. Limitações Conhecidas

1. **Não foi possível executar a POC** — CLI `agy` não está instalado no sistema
2. **Antigravity.exe é um aplicativo GUI Electron** — não aceita comandos CLI diretamente
3. **Autenticação** — requer sessão interativa prévia ou `agy acp --login`
4. **Sem sandbox por padrão** — `--dangerously-skip-permissions` não deve ser usado em produção
5. **Modelos dependem do plano** — acesso a modelos avançados requer Google AI Pro/Ultra

---

## 7. Recomendação Final

### Opção C — Integração Inviável no Momento (sem instalação do CLI)

**Justificativa:**
- O CLI `agy` não está instalado no sistema local
- O executável `Antigravity.exe` é apenas GUI Electron, não expõe CLI
- Não há evidências de funcionamento de ACP ou Headless no ambiente atual
- Não é possível comprovar compatibilidade com ADR-009 sem testes reais

### Condições para Reavaliação

| Condição | Status | Ação Necessária |
|----------|--------|-----------------|
| CLI `agy` instalado | ❌ | Instalar via npm ou download oficial |
| Autenticação prévia | ⚠️ | Fazer login interativo uma vez |
| Testes ACP executados | ❌ | Executar POC com `agy acp` |
| Testes Headless executados | ❌ | Executar POC com `agy -p --output-format stream-json` |
| Compatibilidade ADR-009 verificada | ❌ | Mapear eventos ACP para `TypedAgentEvent` |

### Próximos Passos Recomendados

1. **Instalar CLI `agy`** — verificar documentação oficial para método de instalação
2. **Autenticar** — executar `agy` interativo uma vez para cachear credenciais
3. **Executar POC ACP** — testar `agy acp` com JSON-RPC sobre stdin/stdout
4. **Executar POC Headless** — testar `agy -p --output-format stream-json`
5. **Documentar resultados** — atualizar este relatório com evidências
6. **Recomendar A/B/C ao Master** — baseado nos resultados da POC

---

## 8. Compatibilidade com ADR-009

O protocolo ACP (JSON-RPC bidirecional sobre stdin/stdout) é compatível com o contrato `AgentAdapter` definido na ADR-009:

| Contrato ADR-009 | Mapeamento ACP | Status |
|------------------|---------------|--------|
| `initialize(config)` | `agy acp` + handshake | Plausível |
| `healthCheck()` | verificar processo + heartbeat | Plausível |
| `shutdown()` | encerrar processo | Plausível |
| `createSession(config)` | nova conversa via `conversation_id` | Plausível |
| `sendMessage(sessionId, message, options)` | enviar prompt + receber eventos | Plausível |
| `resolveApproval(approvalId, decision)` | responder permission request | Plausível |
| `cancelTurn(sessionId)` | cancelar execução | Plausível |
| `onEvent(handler)` | receber eventos via stdout | Plausível |

**Avaliação:** Compatível teoricamente, pendente validação prática.

---

## 9. Evidências

- Documentação oficial ACP: https://antigravity.google/docs/cli/acp/
- Documentação oficial Headless: https://antigravity.google/docs/cli/headless
- Documentação oficial Plans: https://antigravity.google/docs/plans/
- Documentação oficial Models: https://antigravity.google/docs/models/
- Executável instalado: `C:\Users\higor\AppData\Local\Programs\antigravity\Antigravity.exe` (v44.9.1)
- CLI wrapper: `...\AppData\Roaming\Antigravity\bin\agy-node.cmd`

---

## 10. Conclusão

A POC não pôde ser executada porque o CLI `agy` não está instalado no sistema. O Antigravity desktop está instalado como aplicativo GUI Electron (v44.9.1), mas não expõe comandos CLI diretamente.

**Recomendação: Opção C — Integração inviável no momento.**  
Documentar obstáculos concretos e propor reavaliação após instalação do CLI e execução da POC.

O Master aprovou a manutenção do Antigravity no escopo (27/11/2026), mas a viabilidade técnica depende da disponibilidade do CLI e de testes reais de integração.