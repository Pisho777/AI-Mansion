# Relatório — Visão Geral de Cotas e Planos dos Provedores

| Campo | Valor |
| --- | --- |
| Data | 2026-12-19 |
| Agente | Claude (thread de projeto, pedido do Pisho) |
| Branch | `claude/project-thread-63926b` (a partir de `main` `4a05f82`, release 1.5.5) |
| Estado | Implementado e testado. Sem merge em `main`, sem release. Não aberto na janela real do app (ver §10). |

Legenda usada neste relatório: **oficial** = valor lido do próprio provedor; **estimativa** = calculado pelo AI MANSION; **mock** = dado simulado de teste.

## 1. Como cada provedor disponibiliza as cotas

Os três canais foram confirmados ao vivo nesta máquina em 2026-12-19, somente leitura, sem enviar mensagem e sem gastar cota.

| Provedor | Versão instalada | Canal oficial | Observação |
| --- | --- | --- | --- |
| Claude Code | 2.1.340 | `claude -p --input-format stream-json --output-format stream-json` + `control_request` `{subtype: "get_usage", skip_behaviors: true}` | Mesmos dados do `/usage` e do `rate_limits.five_hour` / `seven_day` da status line, mas em JSON estruturado e sem precisar instalar um comando de status line nas configurações do usuário. Custo da leitura: `total_cost_usd: 0`. |
| Codex | CLI 0.162.0 (app do Codex) | App Server: `account/read` e `account/rateLimits/read` (`excludeResetCreditDetails: true`) | Esquema conferido com `codex app-server generate-ts` (tipos `GetAccountRateLimitsResponse`, `RateLimitSnapshot`, `RateLimitWindow`, `PlanType`). |
| Antigravity | agy 1.6.0 | `agy usage --json` | Responde `command.data.groups[].buckets[]` com `window` (`5h`, `weekly`), `remaining_fraction`, `reset_time`, `disabled`. |

A status line do Claude Code (`rate_limits.five_hour` / `seven_day`) foi avaliada: exige que o app instale um comando nas configurações do Claude Code do usuário e só existe dentro de uma sessão interativa. O `get_usage` entrega os mesmos campos sem alterar a configuração do usuário, por isso foi o escolhido. Nenhum texto de terminal é interpretado.

## 2. Métodos oficiais utilizados

- `src/main/quotas/quota-readers.ts`
  - Claude: envia apenas `initialize` e `get_usage` (nenhuma mensagem de usuário), com `--no-session-persistence` (não grava conversa) e `--strict-mcp-config` (não sobe servidores MCP do usuário), numa pasta própria (`<dados do app>/data/quota-reads`) para que configurações e hooks de projetos não se apliquem. Hooks globais do usuário (ex.: `SessionStart`) ainda rodam, como em qualquer início do Claude Code.
  - Codex: `account/read` (plano, e-mail) e `account/rateLimits/read`, no `CODEX_HOME` da conta.
  - Antigravity: `agy usage --json`; resposta que não seja JSON ou com `status` diferente de `SUCCESS` vira erro claro de versão.
- Todos passam por `NativeAgentsService.launch`, que só executa agentes autorizados pelo usuário e com o ambiente mínimo de cada um.

## 3. Campos obtidos

| Campo do contrato | Claude Code | Codex | Antigravity |
| --- | --- | --- | --- |
| Plano | `subscription_type` (oficial) | `account.planType` / `planType` (oficial) | — |
| Janela de 5 horas | linha `kind: session` (ou `five_hour`) | janela de 300 min | bucket `5h` por grupo |
| Limite semanal | `weekly_all` (ou `seven_day`) | janela de 10 080 min | bucket `weekly` por grupo |
| Outras janelas | — | qualquer duração (ex.: diária de 1 440 min no plano Free) | — |
| Cota por modelo/grupo | `weekly_scoped` (rótulo do escopo) e `seven_day_opus` / `seven_day_sonnet` em versões antigas | cada `rateLimitsByLimitId` diferente de `codex` (nome, modelo) | cada grupo (`Gemini Models`, `Claude and GPT models`), com a lista de modelos |
| % usado / restante | `percent_precise` / `utilization_precise` | `usedPercent` | `1 - remaining_fraction` |
| Renovação | `resets_at` (ISO) | `resetsAt` (epoch s) | `reset_time` (ISO) |
| Severidade do provedor | `severity` (normal/warning/critical) | `rateLimitReachedType` (nota) | `disabled` → "não se aplica agora" |

## 4. Campos indisponíveis

- **Antigravity não informa o plano** pela linha de comando; a conta aparece como "Plano não informado" e o estado fica "dados parciais".
- **Antigravity não informa renovação da janela de 5 horas** quando ela ainda não foi usada.
- **Codex** pode não informar `resetsAt` (plano Free, janela diária sem uso) — aparece "Renovação não informada".
- **Claude Code** só informa limites para assinaturas do claude.ai (Pro/Max/Team…); com chave de API aparece "não disponibiliza limites para esta conta". O plano não traz preço nem quantidade absoluta de mensagens: só percentuais.
- Nenhum dos três informa o limite em unidades absolutas (mensagens/tokens) — `used`/`limit` ficam ausentes, nunca zero.
- Gastos extras/créditos (`extra_usage` do Claude, `credits` do Codex) não são exibidos nesta versão.

## 5. Estrutura unificada implementada

`src/shared/types/provider-quota.ts` + `src/shared/schemas/provider-quota.ts` (Zod, `.strict()`).

- `AccountQuotaSnapshot` (o `ProviderQuotaSnapshot` da proposta; o nome já existia em `central.ts` para a visão de consumo de API e orçamentos, que foi mantida): `providerId`, `accountId`, `plan?`, `limits[]`, `status` (`available` / `partial` / `unavailable` / `stale` / `error`), `source` (método oficial), `lastUpdatedAt`, `lastAttemptAt`, `error`, `notes`.
- `QuotaLimit`: `id`, `label`, `scope` (`account` / `model` / `model_group`), `groupLabel`, `modelIds`, `window` (duração e tipo), `usedPercent`, `remainingPercent`, `used`, `limit`, `unit`, `resetsAt`, `inactive`, `providerSeverity`, `note`, `source` (`official` / `estimated`).
- Regras validadas: percentuais entre 0 e 100 e somando 100; `id` único por conta (cota compartilhada aparece uma vez); campos desconhecidos rejeitados; ausência de dado ≠ zero.
- `QuotaOverview` / `QuotaAccountView` para a interface; `AgentConsumptionView` para o consumo interno, em tipo separado.

## 6. Alterações nos adaptadores

- Nenhum adaptador de execução foi alterado: a consulta é independente das tarefas dos agentes.
- `NativeAgentsService.launch` ganhou `options.codexHome`, para ler a cota de um login do Codex guardado em outra pasta (configuração já existente nas contas do app).
- `src/main/native-agents/native-quota.ts` (leitor anterior só de Codex/Antigravity, sem Claude) foi substituído; o canal `nativeAgents:quota` do painel de agentes agora usa o mesmo cache, então o painel e a nova visão nunca divergem.

## 7. Alterações no backend e IPC

- `ProviderQuotaService` (`src/main/quotas/quota-service.ts`):
  - **Contas = logins:** `claude:default`, `codex:default`, `antigravity:default` e `codex:home:<hash>` para cada `CODEX_HOME` configurado. O caminho da pasta nunca sai do processo principal (vira hash).
  - **Cache e consultas:** nenhuma leitura por renderização; uma leitura em andamento por conta (chamadas simultâneas reaproveitam); atualização automática a cada 5 min com intervalo mínimo de 60 s entre leituras automáticas; atualização manual por conta e de todas.
  - **Falhas:** a última leitura válida é mantida e marcada `stale` com o erro; sem leitura anterior, `error` sem números. Leitura com mais de 3 períodos também vira `stale`.
  - **Isolamento:** agente sem login, sem autorização ou não instalado não é consultado e não mostra dados antigos; se o login do agente mudou de pessoa, a leitura antiga não é exibida como "desatualizada" da nova.
  - **Privacidade:** o renderer recebe só rótulo mascarado (`hi•••@ap•••.com`), nunca e-mail completo, token ou caminho.
- **Persistência:** migração aditiva `v14_account_quota_snapshots` (era `v13` na branch; renumerada na integração da 1.5.6, pois a `v13` ficou com a agenda do CEO) (`account_quota_snapshots` + `account_quota_history`). Histórico grava só leituras cujo valor mudou, limitado a 200 por conta; snapshots são validados na gravação e na leitura. `provider_quota_snapshots` (v8) não foi alterada.
- **IPC tipado:** `quotas:overview`, `quotas:refresh(accountKey)` (chave validada por Zod: só formatos criados pelo app), `quotas:refreshAll`, evento `quotas:updated`; expostos em `preload.ts` e tipados em `vite-env.d.ts`.
- **Consumo por agente:** lido de `usage_records` (últimos 7 dias). Um registro só é atribuído a uma conta quando a conta do app (direta ou pela conversa) ou o adaptador levam a exatamente um login; o resto é somado em "tokens não atribuídos", nunca estimado.
- Auditoria: as leituras não geram eventos de auditoria novos (são consultas somente leitura); autorizar/revogar o agente continua auditado como antes.

## 8. Interface implementada

Configurações de IA → nova aba **Cotas e Planos** (entre Provedores e Contas & Credenciais), sem tela redundante. A antiga tabela da Visão Geral passa a indicar "Ver Cotas e Planos" para os três agentes nativos em vez de "Assinatura não exposta".

- **Topo:** contas conectadas, contas com cotas disponíveis, próximas do limite (≥ 80%), desatualizadas ou indisponíveis, última sincronização. Nenhum percentual é somado entre provedores.
- **Cartão por login:** provedor, conta mascarada, plano, estado do login, estado da consulta (indicador do Design System), barra por janela com % usado e % restante, renovação ("renova em 1 h 9 min (19/12, 17:40)") e "Atualizar".
- **Estados:** Normal, Próximo do limite (80%), Limite crítico (90%), Esgotado (100%), Atualizando, Desatualizado, Indisponível, Erro. Âmbar para atenção e crítico; vermelho só quando a cota acabou. Limites em `QuotaThresholds` (configuráveis no serviço; ainda sem tela).
- **Detalhes progressivos:** "Detalhes (+N cotas)" abre as cotas por grupo de modelos, lista de modelos, método oficial, última tentativa, contas do app no mesmo login, limitações do provedor e o **Consumo por agente** marcado como "medição interna, não é a cota oficial".
- Mansion Noir: só tokens e componentes compartilhados (`PanelCard`, `StatCard`, `BarMetric`, `StatusIndicator`, `Badge`, `Button`, `AlertBanner`); teste garante que os arquivos novos não têm cor literal.

Capturas (geradas por `scripts/quota-preview.tsx`, CSS real do app):

| Arquivo | Conteúdo |
| --- | --- |
| [quota-real.png](provider-quotas/quota-real.png) | **Leitura real** das três contas deste computador (oficial), contas mascaradas |
| [quota-real-detalhes.png](provider-quotas/quota-real-detalhes.png) | Mesma leitura com detalhes abertos |
| [quota-mock.png](provider-quotas/quota-mock.png) | **Mock**: crítico, desatualizado (falha mantendo dados), esgotado, cota sem número |
| [quota-mock-detalhes.png](provider-quotas/quota-mock-detalhes.png) | **Mock** com grupos de modelos e consumo por agente |
| [quota-mock-estreita.png](provider-quotas/quota-mock-estreita.png) | **Mock** em janela de 430 px (uma coluna) |

Leitura real registrada às 16:30 (horário de Brasília): Claude Pro 93% da janela de 5 h e 12,7% da semanal; ChatGPT Free 0% da diária e 4% da semanal; Antigravity "Gemini Models" semanal esgotado (5 h "não se aplica agora") e "Claude and GPT models" 0,6% semanal.

## 9. Testes executados

| Comando | Resultado |
| --- | --- |
| `npx vitest run src/main/quotas src/renderer/__tests__/quota-overview.test.tsx` | 47/47 |
| `npm run test` (suíte completa) | 56 arquivos, 472 aprovados, 14 pulados (testes `.live` que exigem contas reais), 0 falhas |
| `npm run typecheck` | ok |
| `npm run lint` | ok, 0 avisos |
| `npm run build` | ok |
| Hook de pre-commit (lint, Prettier dos arquivos, typecheck, testes) | passou nos 3 commits |

Cobertura dos testes novos (todos com dados **mock**, nenhum depende de conta real):

- `quota-normalizers.test.ts` (16): normalização Claude (linhas, janelas fixas antigas, cota por modelo, conta sem limites, resposta inesperada), Codex (vários buckets, janela diária, plano ausente, limite atingido, chave de API), Antigravity (grupos, bucket inativo, bucket sem número, versão sem grupos), contrato (aceita ausência, rejeita duplicata, soma ≠ 100, campo extra, > 100%), chaves de conta e rótulos de janela.
- `quota-service.test.ts` (14): cache, leitura única com chamadas simultâneas, falha preservando dados (`stale`), primeira falha (`error`), desatualização por idade, restauração após reinício, intervalo automático vs. manual, agentes sem login/autorização/instalação, isolamento entre logins do Codex, troca de pessoa no mesmo login, painel de agentes servido do cache, evento de atualização, consumo por agente com atribuição só quando inequívoca.
- `quota-integration.test.ts` (3): programas falsos que falam os protocolos reais → leitores → normalização → serviço → SQLite (v13) → payload do IPC (clone estruturado, chaves válidas, sem caminho) → renderização do painel; falha do agente mantendo a leitura persistida; histórico com deduplicação e limite.
- `quota-overview.test.tsx` (14): limiares, vermelho só no esgotado, desconhecido ≠ zero, severidade do provedor, estado por conta, resumo sem somar provedores, agrupamento, renovação, cabeçalho, cartões, conta bloqueada, detalhes progressivos, grade responsiva, ausência de cores literais.
- Testes existentes ajustados apenas para a nova migração (`blueprint-service.test.ts`, `organizational-workflows.test.ts`).

## 10. Limitações conhecidas

1. **Não aberto na janela real do Electron/3D.** A interface foi validada por renderização com o CSS real e capturas; a leitura real usou os mesmos leitores e serviço do app, fora do Electron.
2. Claude Code: um único login por usuário do Windows (o app não configura `CLAUDE_CONFIG_DIR` por conta). Hooks globais do usuário rodam no início da leitura. `get_usage` é um canal do protocolo stream-json do próprio CLI; se uma versão futura removê-lo, a conta mostra "Esta versão do Claude Code não informa cotas".
3. Antigravity: um único login; sem plano.
4. Os limiares 80/90% são configuráveis no serviço (`QuotaThresholds`) mas ainda sem tela de ajuste.
5. Histórico é gravado (v13) mas ainda não tem gráfico na interface.
6. Consumo por agente depende de `usage_records`; execuções sem conta identificável aparecem só como total "não atribuído". Hoje o `UsageTracker` não grava `providerConfigId` nos eventos, então a atribuição usa a conversa ou o adaptador.
7. Créditos/gasto extra (Claude `extra_usage`, Codex `credits`) não exibidos.
8. O commit `c68148c` remove o leitor antigo antes de `220a84e` ligar o novo; os dois devem ir juntos (não reescrevi o histórico).

## 11. Commits

| Commit | Descrição |
| --- | --- |
| `c68148c` | feat(quotas): contrato unificado e normalizadores das respostas oficiais |
| `220a84e` | feat(quotas): leituras oficiais, serviço com cache, SQLite v13 e IPC tipado |
| `c088f68` | feat(ui): aba Cotas e Planos nas Configurações de IA |
| `bab3ac5` | fix(quotas): máscara do domínio do e-mail, detalhes abertos nas prévias, script de prévia |
| (seguinte) | docs(quotas): este relatório, progresso, guia de arquitetura e capturas |
