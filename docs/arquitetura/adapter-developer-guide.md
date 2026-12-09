# Guia de Desenvolvimento de Novos Adaptadores — AI MANSION

## 1. Arquitetura Multi-Instância (ADR-009 Estendida)

A plataforma suporta múltiplos provedores e múltiplas instâncias independentes do mesmo provedor sem duplicar infraestrutura de sessões, permissões, fila ou UI:

- **Contrato único:** `AgentAdapter` (`src/shared/types/agent-adapter.ts`).
- **Tipos compartilhados:** `@shared/types` (`ProviderKind`, `AdapterConfig`, `AdapterDiagnostics`, `AdapterModelInfo`) + schemas Zod (`src/shared/schemas/`).
- **Isolamento por processo:** `AdapterHost` (`src/main/adapter-host.ts`) + `adapter-worker.ts` encaminham `ADAPTER_ID` e `PROVIDER_KIND` no ambiente sanitizado, suportando múltiplas instâncias (ex.: dois perfis Hermes ou Antigravity com configurações distintas).
- **Registro e Monitoramento:** `AdapterRegistry` (`src/main/adapters/index.ts`) emite callbacks `onAdapterRegistered` / `onAdapterUnregistered` para sincronizar automaticamente o `MansionRuntime` e o `HeartbeatMonitor`.

## 2. Passos para Adicionar um Novo Provedor `<novo>`

1. **Estender contratos compartilhados:**
   - Adicionar `<novo>` em `ProviderKind` (`src/shared/types/central.ts`), `providerKindSchema` (`src/shared/schemas/central.ts`), `adapterIdSchema` e `adapterConfigSchema` (`src/shared/schemas/index.ts`) e no bloco opcional correspondente de `AdapterConfig` (`src/shared/types/index.ts`).
2. **Implementar `src/main/adapters/<novo>-adapter.ts`:**
   - Exportar classe default implementando `AgentAdapter`: `id`, `name`, `capabilities`, `initialize`, `healthCheck`, `diagnose`, `listModels`, `createSession`, `sendMessage`, `resolveApproval`, `cancelTurn`, `shutdown`, `onEvent`.
   - **Regra de honestidade:** só declarar `true` em `capabilities` para recursos realmente suportados pelo runtime (ex.: provedores OpenAI-compatíveis locais mantêm `tools: false` e `reasoning: false`).
   - Em ferramentas CLI, sempre usar `shell: false`, lista explícita de argumentos e sanitização de caminhos/erros.
3. **Registrar nas fábricas:**
   - Registrar em `AdapterRegistry` (`src/main/adapters/index.ts`) e `WORKER_ADAPTER_FACTORIES` (`src/main/adapter-worker.ts`).
4. **Configurar defaults e segurança no `ProviderManager`:**
   - Adicionar defaults reais de capacidades em `buildExtendedCapabilities()` e conversão em `buildAdapterConfig()` (`src/main/adapters/provider-manager.ts`).
   - Se suportar API Key (`supportsApiKey: true`), armazenar apenas no `SecretsManager` (DPAPI) e limpar de `safeCopy` em `src/main/index.ts`.
5. **UI e Testes:**
   - Expor opção de `ProviderKind` e campos compatíveis em `AISettingsPage.tsx`.
   - Adicionar a classe em `src/main/adapters/__tests__/contract-compliance.test.ts` e criar suíte dedicada cobrindo diagnóstico, streaming, falhas e isolamento em `AdapterHost`.
