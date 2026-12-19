# Guia de Arquitetura de Provedores — AI MANSION

Este guia documenta a arquitetura da **Central Unificada de Provedores de IA, Contas, Modelos e Limites** e como adicionar novos provedores sem criar sistemas paralelos.

## 1. Separação em 5 Entidades

1. **Provedor (`ProviderKind`):** Plataforma ou runtime (`hermes`, `claude`, `antigravity`, `codex`, `ollama`, `lmstudio`, `openai`, `anthropic`, `google`, `nvidia`, `mock`).
2. **Conta (`ProviderConfigRecord`):** Configuração/identidade dentro de um provedor (`accountLabel`, `authMethod`, `baseURL`/`binaryPath`, `secretKeyRef`). Suporta múltiplas contas por provedor.
3. **Modelo (`ProviderModelDescriptor`):** Descoberto dinamicamente via API oficial, CLI oficial ou servidor local e persistido em `provider_models` (SQLite v8). Modelos que deixam de ser retornados são marcados como `available = false`.
4. **Agente (`OrganizationalAgentProfile` / `AdapterId`):** Entidade operacional que executa tarefas usando uma conta e um modelo.
5. **Personagem (`Character`):** Identidade visual/narrativa na mansão. Trocar o modelo ou conta não recria a personagem nem apaga sessões/históricos.

## 2. Segurança de Credenciais

- API Keys entram exclusivamente pelo campo `apiKey` (write-only) de `ProviderConfigInput`.
- O `ProviderManager` grava o segredo no `SecretsManager` (Windows DPAPI via Electron `safeStorage`) e armazena em SQLite (`provider_configs`) apenas `secret_key_ref`.
- Ao listar provedores, o backend retorna apenas `hasSecret` e `secretMask` (`••••xxxx`).

## 3. Fontes Honestas de Consumo e Limites (`DataOriginKind`)

Cada métrica de consumo ou janela de cota declara sua origem real:

- `official_api` / `official_cli` / `authorized_integration`: dados retornados diretamente pelo provedor.
- `local_telemetry`: execuções locais (`ollama`, `lmstudio`, custo `$0`).
- `mansion_estimated`: contagem de tokens/requisições/custos via `UsageTracker` + limites configurados no AI MANSION (`usage_limits`).
- `unavailable`: quando o provedor não expõe limites de assinatura (ex.: janelas de 5h ou semanais), exibindo explicitamente `"Limites de assinatura não disponibilizados pelo provedor."`.

### 3.1 Cotas e Planos das assinaturas (Claude Code, Codex, Antigravity)

Os limites oficiais das assinaturas ficam fora do `ProviderQuotaSnapshot` acima (que continua sendo a visão de consumo de API e orçamentos do AI MANSION) e têm contrato próprio, `AccountQuotaSnapshot` ([src/shared/types/provider-quota.ts](../../src/shared/types/provider-quota.ts)), validado por Zod.

- **Conta de cota = login**, não cadastro do app: o login padrão de cada agente e cada `CODEX_HOME` separado. Cadastros que usam o mesmo login compartilham uma única cota (`registrations`).
- **Leitura oficial, sem mensagens:** `src/main/quotas/quota-readers.ts` (Claude Code `get_usage` via stream-json, Codex `account/rateLimits/read`, `agy usage --json`), normalizada em `quota-normalizers.ts`.
- **Serviço:** `ProviderQuotaService` (`src/main/quotas/quota-service.ts`) com cache, deduplicação por conta, atualização automática a cada 5 min e manual, última leitura válida preservada como `stale`, persistência em `account_quota_snapshots` (SQLite v14).
- **IPC:** `quotas:overview`, `quotas:refresh`, `quotas:refreshAll`, evento `quotas:updated`. O renderer recebe só rótulos mascarados.
- **Consumo por agente** é medição interna (`UsageTracker`) e aparece separado, nunca somado à cota oficial.

Detalhes e limitações: [docs/Reports/provider-quota-overview-report.md](../Reports/provider-quota-overview-report.md).

## 4. Como Adicionar um Novo Provedor

1. Adicione o identificador em `ProviderKind` ([src/shared/types/central.ts](file:///D:/Github/AI%20MANSION/src/shared/types/central.ts)) e em `providerKindSchema` ([src/shared/schemas/central.ts](file:///D:/Github/AI%20MANSION/src/shared/schemas/central.ts)).
2. Registre as capacidades reais em `buildExtendedCapabilities()` e os metadados de autenticação/descoberta em `PROVIDER_CATALOG` ([src/main/adapters/provider-manager.ts](file:///D:/Github/AI%20MANSION/src/main/adapters/provider-manager.ts)).
3. Se for um runtime de execução com streaming/sessões, implemente um `AgentAdapter` em `src/main/adapters/*-adapter.ts` e registre no `AdapterRegistry`; se for uma API REST cloud compatível, adicione seu endpoint de teste/descoberta em `testCloudApiProvider()`.
4. Adicione o ícone e opção no seletor de `AISettingsPage.tsx` ([src/renderer/components/central/AISettingsPage.tsx](file:///D:/Github/AI%20MANSION/src/renderer/components/central/AISettingsPage.tsx)).
5. Adicione testes unitários/integração em `central-services.test.ts` validando zero vazamento de segredos e honestidade de capacidades/limites.
