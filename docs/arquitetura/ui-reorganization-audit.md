# AI MANSION — Auditoria da Interface Atual e Plano de Reorganização (Etapa 1)

**Data:** 07/12/2026  
**Escopo:** Revisão unificada do fluxo de usuário, arquitetura de navegação, integração Electron/React/Phaser + Godot 4.7 e backend Node (`src/main/`).  
**Regra preservada:** Sem duplicação de regras de negócio entre GDScript e TypeScript; `Referencia\my-virtual-office` permanece intocado; `src/` e `godot/` mantêm separação clara de responsabilidades conforme ADRs aprovadas (`ADR-001` a `ADR-007`, `ADR-009`) e revisões `ADR-004 §6` / `ADR-010`.

---

## 1. Mapeamento do Estado Atual (Antes da Reformulação)

### 1.1. Telas e Componentes Existentes

| Camada | Componentes / Cenas | O que já funciona hoje | Problemas e Lacunas Identificados |
|---|---|---|---|
| **Backend Node (`src/main/`)** | `MansionDatabase` (23 tabelas SQLite), `OrganizationRepository`, `OrganizationService`, `PromptManager`, `HandoffManager`, `ScheduleManager`, `OrchestratorEngine`, `SupervisorPlanner`, `AdapterRegistry` + `AdapterHost` (`Hermes`, `Codex`, `Ollama`, `LMStudio`, `Mock`), `SecretsManager` (DPAPI), `PermissionManager`, `ApprovalManager`, `MansionRuntime`, `LocalBridgeServer` (22 rotas HTTP + WS `/v1/ws`), `UsageTracker` | Núcleo sólido de agentes, persistência relacional (`v1`/`v2`), isolamento via `UtilityProcess`, orquestração DAG, handoffs idempotentes, revisões formais e bridge loopback autenticado. | • `UsageTracker` é apenas em memória, **conta tokens em dobro** (`message_complete` + `turn_complete`), grava `model: 'unknown'`, não persiste em SQLite, não distingue fontes/custos nem aplica limites.<br>• Sem tabelas/serviços para **Loja/Inventário**, **Preferências Unificadas** (i18n, atalhos, áudio) ou registro completo de **Provedores/Modelos** com teste e associação direta.<br>• `ModelManager` (`local-llm-manager.ts`) não está ligado a IPC.<br>• `SecretsManager` só lê/grava `hermes_api_key`.<br>• `characters` (legado) ainda duplica `personality`, `function`, `department` frente a `organizational_agents`/`organizational_roles`. |
| **IPC & Preload (`src/main/preload.ts`, `index.ts`)** | `AGENT_IPC_CHANNELS`, 70+ handlers `ipcMain.handle`, `window.aiMansion` | Tipagem Zod e `contextIsolation: true`. | • `usage:list` e `usage:aggregate` registrados no `main`, mas **não expostos** no `preload.ts`.<br>• `declare global` ao final do `preload.ts` desatualizado frente a `vite-env.d.ts`.<br>• Handlers `.on` `vn:message`, `world:characterMoved` e `world:characterStateChanged` são stubs vazios. |
| **Renderer Electron / React (`src/renderer/`)** | `App.tsx`, `HUD.tsx`, `MansionScene.ts` (Phaser 3), `VNOverlay.tsx`, `ControlDrawer.tsx` (4 painéis), `OrganizationDrawer.tsx` (8 abas), `ApprovalPanel.tsx`, `NotificationToast.tsx` | Organização completa (`OrganizationDrawer`), orquestração real, chat VN em streaming com preview de anexos, Phaser funcional com áudio `.wav`. | • **Poluição permanente do gameplay:** `HUD.tsx` mantém barra superior e botões administrativos o tempo todo sobre o mundo.<br>• **Sem Menu de Pausa (`ESC`)**: sem remapeamento de controles, sem i18n (`pt-BR` fixo), sem confirmação de saída verificando agentes ativos.<br>• **Sem Central do Master (`TAB`) coesa:** ações administrativas divididas entre `ControlDrawer`, `OrganizationDrawer` e `VNOverlay` sem visão geral unificada, sem página individual de agente com 8 subguias, sem monitoramento de consumo/limites, sem gerenciamento genérico de provedores/API keys, sem **Loja**. |
| **Cliente Godot 4.7 (`godot/`)** | `main.tscn`, `main.gd`, `MasterPlayer`, `AIAgentNPC`, `AmbientSimNPC`, `IsometricCameraRig`, `SmartWallSystem`, `MansionArchitecture`/`MansionRooms`, `ConversationPanel`, `GraphicsSettings` + `GraphicsSettingsPanel`, `BuilderController`/`BuilderUI`/`BuildCatalog`/`BuilderWorld`/`SurfaceLayer` (36 assets JSON + 5 superfícies) | Mundo 3D isométrico contínuo em 2 pavimentos, renderização nativa 1:1 + modo pixelado opcional (`[G]`), construção modular com grid/snap/colisão/autotiling, sincronia espacial com agentes via `LocalBridgeServer`. | • **HUD poluído durante o gameplay:** 9 botões fixos na `BottomBar`, título/estado fixo no `TopBar` e `Modo Construção [B]` visível permanentemente.<br>• **Sem Menu de Pausa (`ESC`)** real: `InputMap` incompleto, sem remapeamento de teclas/conflitos, sem i18n por chaves, sem controle real de áudio por buses/sliders, sem VSync/escala nos gráficos, sem diálogo de saída consultando backend.<br>• **Sem integração `TAB` com a Central do Master.**<br>• **Bugs de foco/input:** `IsometricCameraRig` e `AIAgentNPC.ClickArea` ignoram modais abertos; `ConversationPanel.input_focus_changed` reativa movimento do Master se o campo perder foco com o painel ainda aberto; retrato da `ConversationPanel` é fixo no do Hermes e não exibe entregas/anexos.<br>• **Builder & Loja:** `ToolMode.SELECT` ("Mover") incompleto, sem loja/posse integrada ao catálogo, prompts `MansionRooms` formatam `"[E] Usar Tocar Piano..."`. |

---

## 2. Decisão Arquitetural da Reorganização (Dual-Frontend Sem Duplicação)

Seguindo as diretrizes de engenharia do projeto (não recriar regras de negócio no Godot e não descartar sistemas funcionais do Renderer/Backend):

1. **Fonte Única de Verdade no Backend (`src/main/`):**
   - Toda lógica de **Provedores/Modelos/Credenciais DPAPI**, **Separação Personalidade vs. Cargo**, **Composição Contextual de Prompts**, **Consumo/Custos/Limites SQLite**, **Loja & Inventário derivados do catálogo real (`godot/assets/build_catalog/`)**, **Preferências Persisitidas** e **Status de Desligamento Seguro** reside exclusivamente no backend Node (`MansionDatabase` migração `v3` + serviços dedicados), exposta via **IPC Zod (`preload.ts`)** e **Bridge Loopback (`LocalBridgeServer`)**.
2. **Três Ambientes Claros nas Experiências Visuais:**
   - **Ambiente A — Mundo Virtual Limpo:**
     - **Godot 4.7** (mundo 3D isométrico principal) e **Phaser 3 / Electron** (quando executado no modo janela Electron tradicional) abrem diretamente na mansão com HUD minimalista: apenas indicação contextual `[E] ...` ao se aproximar de personagens ou objetos e avisos discretos de interação (`TAB`, `ESC`, `B`).
   - **Ambiente B — Menu de Pausa (`ESC`):**
     - Implementado nativamente em cada host visual sem spam de janelas (`Continuar`, `Configurações` com subguias reais `Controles`, `Idioma`, `Gráficos`, `Áudio`, `Controles`, e `Sair` consultando o backend quanto a execuções ativas).
     - Pausa movimentação local, simulações ambientais e relógio do mundo sem interromper execuções de IA ou workflows no backend.
   - **Ambiente C — Central do Master (`TAB`):**
     - O **Renderer React** (`src/renderer/`) é consolidado como o **host oficial da Central do Master** (`Visão Geral`, `Agentes` com 8 subguias, `Organização`, `Tarefas`, `Loja`, `Configurações de IA`), consumindo IPC seguro sem nunca expor segredos no processo de renderização.
     - Quando o usuário joga no **Godot 4.7**, pressionar **`TAB`** aciona `POST /v1/ui/central/toggle` no `LocalBridgeServer` para abrir/focar instantaneamente a janela dedicada da **Central do Master em React (`?mode=central`)** sobre a mansão (mantida quente pelo processo Electron com zero duplicação de formulários administrativos em GDScript). Em cenários isolados/headless sem host gráfico Electron disponível, o Godot exibe um resumo leve de leitura conectado aos mesmos endpoints HTTP/WS.
3. **Integração Loja ↔ Construção:**
   - O backend indexa os 36 assets e superfícies reais de `godot/assets/build_catalog/` sem duplicar dados nem exibir itens com `model_path` inválido.
   - A **Loja** (Central do Master) gerencia aquisição e inventário persistido em SQLite (`comprar` ≠ `possuir` ≠ `instalar`); o **Modo Construção (`[B]`)** no Godot consome o mesmo catálogo e estado de inventário via `/v1/store/catalog` e `/v1/store/inventory` (mantendo fallback gracioso em testes unitários offline).

---

## 3. Fases de Implementação

1. **Backend, Migração `v3`, Segurança & Bridge:** `UsageTracker` persistente/sem dupla contagem + limites, `PersonalityService` separado de `OrganizationalRoles`, `ProviderManager` + `SecretsManager`, `StoreService` + catálogo real, `PreferencesService`, IPC e rotas `/v1/*` + modo `?mode=central` no `src/main/index.ts`.
2. **i18n + Ambiente A (Mundo Limpo) + `[E]` + Ambiente B (`ESC`):** Aplicados tanto no Godot 4.7 (com `InputMap` remap, conflitos, gráficos completos com VSync/escala/sombras, áudio por buses, correção de foco de câmera/input e `ConversationPanel` multi-agente + entregas) quanto no Electron/Phaser.
3. **Ambiente C — Central do Master (`TAB`):** Design system unificado AI MANSION, shell responsivo com breadcrumbs/voltar/hierarquia `ESC`/`TAB`, 6 guias principais, 8 subguias por agente e todos os estados (carregando, vazio, erro, offline, sem permissão).
4. **Integração Loja ↔ Builder Godot + Ferramenta `Mover`:** Compartilhamento real de catálogo/posse e HUD enxuto durante construção.
5. **Verificação Integral e Documentação:** Testes Vitest, testes headless Godot 4.7, inspeção visual Vulkan + navegador/Electron, atualização contínua de `docs/Progress/progresso.md`.
