# AI MANSION — Auditoria Visual Completa (Etapa A)

**Data:** 2026-12-16  
**Referência:** `docs/arquitetura/Design-System-AI-MANSION.md` (ADR-014 — Mansion Noir)  
**Branch auditada:** `claude/project-thread-5sy2sk` (`package.json`: `1.2.0`; tag `v1.5.0` em `dbe8bda` na `origin/main`)

---

## 1. Matriz Completa de Cobertura (Inventário Real)

### 1.1. Fundação, Navegação e Central do Master (React/Electron)

| Tela / Módulo | Arquivo | Tecnologia | Estado visual atual | Problemas identificados | Dependências | Prioridade | Estado da migração |
|---|---|---|---|---|---|---|---|
| Tokens & CSS Global | `src/renderer/styles/tokens.css`, `tokens.ts`, `main.css` | CSS / TS | Mansion Noir | Parcialmente consolidado; validar paridade com Godot | — | Crítica | Em andamento |
| Componentes UI Compartilhados | `src/renderer/components/ui/index.tsx`, `SidebarNav.tsx`, `Icons.tsx` | React | Mansion Noir | OK, revisar uso consistente em todas as telas | `tokens.css` | Crítica | Em andamento |
| App Shell | `src/renderer/App.tsx` | React | Parcial | Integra mundo Phaser/Godot e modais | `useMansionStore` | Alta | Pendente |
| Central do Master (Shell + Sidebar) | `src/renderer/components/central/MasterCommandCenter.tsx` | React | Mansion Noir | Migrado para `SidebarNav` + `PageHeader` | `ui/*` | Crítica | Em andamento |
| Visão Geral | `src/renderer/components/central/OverviewPage.tsx` | React | Parcial | 4 referências antigas (`#`/cores locais) | `ui/*` | Alta | Pendente |
| Agentes (Lista) | `src/renderer/components/central/AgentsPage.tsx` | React | Parcial | 2 referências visuais locais | `ui/*` | Alta | Pendente |
| Agente (Detalhes) | `src/renderer/components/central/AgentDetailPage.tsx` | React | Parcial | 3 referências visuais locais | `ui/*`, `AgentWorkProfileEditor` | Alta | Pendente |
| Perfil de Trabalho do Agente | `src/renderer/components/central/AgentWorkProfileEditor.tsx` | React | Parcial | Herda tokens; revisar campos/botões | `ui/*` | Média | Pendente |
| Conversas (Chat) | `src/renderer/components/central/AgentChatPage.tsx` | React | Parcial | 1 referência local; revisar bolhas/composer | `ui/*`, `ConversationsSidePanel` | Alta | Pendente |
| Painel Lateral de Conversas | `src/renderer/components/central/ConversationsSidePanel.tsx` | React | Parcial | Herda classes `.mansion-sidepanel`; validar estados | `ui/*` | Média | Pendente |
| IAs & Workflows | `src/renderer/components/central/TeamWorkflowsPage.tsx` | React | Parcial | Revisar badges/chain steps e responsividade | `ui/*`, `LinearWorkflowEditor` | Alta | Pendente |
| Editor de Workflow Linear | `src/renderer/components/central/LinearWorkflowEditor.tsx` | React | Parcial | Revisar controles e espaçamento | `ui/*` | Média | Pendente |
| Organização | `src/renderer/components/central/OrganizationPage.tsx` | React | Parcial | 1 referência local; sub-abas usam `OrgSharedStyles` | `org/*` | Alta | Pendente |
| Tarefas | `src/renderer/components/central/TasksPage.tsx` | React | Inconsistente | 9 cores/estilos locais fora de tokens | `ui/*` | Alta | Pendente |
| Loja | `src/renderer/components/central/StorePage.tsx` | React | Parcial | 2 cores locais restantes | `ui/*` | Média | Pendente |
| Configurações de IA (Piloto) | `src/renderer/components/central/AISettingsPage.tsx` | React | Parcial | 9 referências locais em sub-abas secundárias | `ui/*` | Crítica | Em andamento |
| Permissões | `src/renderer/components/central/PermissionsPage.tsx` | React | Parcial | 1 referência local; revisar alertas/tabelas | `ui/*` | Alta | Pendente |
| Sistema | `src/renderer/components/central/SystemPage.tsx` | React | Parcial | 1 referência local; revisar cards de update/diagnóstico | `ui/*` | Alta | Pendente |

### 1.2. Organização e Departamentos (`src/renderer/components/org/`)

| Tela / Módulo | Arquivo | Tecnologia | Estado visual atual | Problemas identificados | Dependências | Prioridade | Estado da migração |
|---|---|---|---|---|---|---|---|
| Estilos Compartilhados Org | `src/renderer/components/org/OrgSharedStyles.ts` | TS/CSS | Mansion Noir | Migrado para variáveis CSS; tabs ainda têm cores locais | `tokens.css` | Alta | Em andamento |
| Perfis de Agentes | `src/renderer/components/org/AgentProfilesTab.tsx` | React | Antigo | 12 cores hex/rgba hardcoded | `OrgSharedStyles` | Média | Pendente |
| Departamentos | `src/renderer/components/org/DepartmentsTab.tsx` | React | Antigo | 10 cores hex/rgba hardcoded | `OrgSharedStyles` | Média | Pendente |
| Monitoramento | `src/renderer/components/org/MonitoringTab.tsx` | React | Antigo | 11 cores hex/rgba hardcoded | `OrgSharedStyles` | Média | Pendente |
| Projetos | `src/renderer/components/org/ProjectsTab.tsx` | React | Antigo | 12 cores hex/rgba hardcoded | `OrgSharedStyles` | Média | Pendente |
| Prompts | `src/renderer/components/org/PromptsTab.tsx` | React | Antigo | 20 cores hex/rgba hardcoded | `OrgSharedStyles` | Média | Pendente |
| Revisões | `src/renderer/components/org/ReviewsTab.tsx` | React | Antigo | 17 cores hex/rgba hardcoded | `OrgSharedStyles` | Média | Pendente |
| Papéis (Roles) | `src/renderer/components/org/RolesTab.tsx` | React | Antigo | 13 cores hex/rgba hardcoded | `OrgSharedStyles` | Média | Pendente |
| Workflows | `src/renderer/components/org/WorkflowsTab.tsx` | React | Antigo | 16 cores hex/rgba hardcoded | `OrgSharedStyles` | Média | Pendente |

### 1.3. HUD, Modais, Drawers e Overlays de Mundo (React/Electron)

| Tela / Módulo | Arquivo | Tecnologia | Estado visual atual | Problemas identificados | Dependências | Prioridade | Estado da migração |
|---|---|---|---|---|---|---|---|
| HUD do Mundo | `src/renderer/components/HUD.tsx` | React | Antigo | 7 estilos locais, `backdropFilter: blur(8px)`, `--accent-gold-bright` | `tokens.css` | Alta | Pendente |
| Menu de Pausa | `src/renderer/components/PauseMenuModal.tsx` | React | Antigo | 4 cores/gradientes antigos | `tokens.css` | Alta | Pendente |
| Overlay Visual Novel | `src/renderer/components/VNOverlay.tsx` + `styles/vn-overlay.css` | React/CSS | Antigo | 77 + 2 cores/gradientes antigos (roxo/dourado antigo); integrar ao Mansion Noir preservando experiência VN | `tokens.css` | Alta | Pendente |
| Inspetor VN | `src/renderer/components/VNInspectorModal.tsx` | React | Antigo | 21 cores locais | `tokens.css` | Média | Pendente |
| Painel de Aprovação | `src/renderer/components/ApprovalPanel.tsx` | React | Antigo | 13 cores locais | `tokens.css` | Alta | Pendente |
| Notificações Toast | `src/renderer/components/NotificationToast.tsx` + `notification-toast.css` | React/CSS | Antigo | 8 cores locais | `tokens.css` | Alta | Pendente |
| Painel de Controles de Personagem | `src/renderer/components/CharacterControlsPanel.tsx` | React | Antigo | 11 cores locais | `tokens.css` | Média | Pendente |
| Painel de Memória | `src/renderer/components/CharacterMemoryPanel.tsx` | React | Antigo | 11 cores locais | `tokens.css` | Média | Pendente |
| Drawer de Controle | `src/renderer/components/ControlDrawer.tsx` | React | Antigo | 179 estilos inline antigos | `tokens.css` | Média | Pendente |
| Drawer de Organização | `src/renderer/components/OrganizationDrawer.tsx` | React | Antigo | 12 estilos locais | `tokens.css` | Média | Pendente |
| Retrato / Sprites / Cena Phaser | `CharacterPortrait.tsx`, `MansionScene.ts`, `character-visuals.ts` | React/Phaser | Arte do mundo | Paleta artística de sprites/cenário (não é chrome de UI) | — | N/A | Não aplicável (arte) |

### 1.4. Interfaces Nativas do Godot 4.7 (`godot/`)

| Tela / Módulo | Arquivo | Tecnologia | Estado visual atual | Problemas identificados | Dependências | Prioridade | Estado da migração |
|---|---|---|---|---|---|---|---|
| Tema Nativo Mansion Noir | `godot/scripts/ui/mansion_noir_theme.gd` | Godot GDScript | Mansion Noir | Criado; precisa helper de botão/input/badge completo e paridade verificada | — | Crítica | Em andamento |
| Estilo HUD do Mundo | `godot/scripts/ui/mansion_ui_style.gd` | Godot GDScript | Antigo | Usa `PARCHMENT`, `NIGHT_INK` roxo e `GOLD` saturado | — | Alta | Pendente |
| HUD Principal (`main.gd`) | `godot/scripts/main.gd` | Godot GDScript | Antigo | Cores inline no HUD/inspector/botões | `mansion_ui_style.gd` | Alta | Pendente |
| Overlay Central no Godot | `godot/scripts/command_center_overlay.gd` | Godot GDScript | Antigo | Cores e painéis fora do Mansion Noir | — | Alta | Pendente |
| Painel de Conversa | `godot/scripts/conversation_panel.gd` | Godot GDScript | Antigo | 97 referências de estilo/cor inline | — | Alta | Pendente |
| Menu de Pausa Godot | `godot/scripts/settings/pause_menu_panel.gd` | Godot GDScript | Antigo | 55 referências de estilo/cor inline | — | Alta | Pendente |
| Configurações Gráficas | `godot/scripts/settings/graphics_settings_panel.gd` | Godot GDScript | Antigo | 33 referências de estilo/cor inline | — | Alta | Pendente |
| Interface do Builder | `godot/scripts/builder/builder_ui.gd` | Godot GDScript | Antigo | 19 referências de estilo/cor inline | — | Média | Pendente |
| Demos de Terreno / Lotes | `terrain_mvp_demo.gd`, `mapa_lotes_demo.gd` | Godot GDScript | Parcial | Painéis escuros; alinhar ao `MansionNoirTheme` | `MansionNoirTheme` | Baixa | Pendente |

---

## 2. Módulos Ausentes Confirmados
- **Video Production Farm:** não há páginas ou componentes de interface dedicados a Video Production Farm em `src/renderer/` nesta branch.

## 3. Plano de Execução
1. **Etapa B:** Consolidar `tokens.css`, `tokens.ts`, `ui/index.tsx` e `mansion_noir_theme.gd` + `mansion_ui_style.gd` com teste automatizado de paridade React ↔ Godot.
2. **Etapa C:** Migrar em lotes: (1) Páginas da Central (`AISettingsPage`, `OverviewPage`, `AgentsPage`, `AgentDetailPage`, `AgentChatPage`, `TasksPage`, `StorePage`, `PermissionsPage`, `SystemPage`, `OrganizationPage`); (2) Tabs de `org/`; (3) Overlays/Modais (`HUD`, `PauseMenuModal`, `VNOverlay`, `VNInspectorModal`, `ApprovalPanel`, `NotificationToast`, `CharacterControlsPanel`, `CharacterMemoryPanel`, `ControlDrawer`, `OrganizationDrawer`).
3. **Etapa D:** Migrar `mansion_ui_style.gd`, `main.gd`, `command_center_overlay.gd`, `conversation_panel.gd`, `pause_menu_panel.gd`, `graphics_settings_panel.gd`, `builder_ui.gd`, `terrain_mvp_demo.gd`, `mapa_lotes_demo.gd`.
4. **Etapas E–I:** Inspeção UX/responsiva nas 6 resoluções (`1920×1080` até `760×720`), capturas Playwright + Godot em `docs/Progress/visual-validation/`, suíte de regressão completa, relatório final de cobertura e análise/preparação da Release `1.5.0` / `1.5.1`.
