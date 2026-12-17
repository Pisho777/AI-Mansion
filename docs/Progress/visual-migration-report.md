# AI MANSION — Relatório de Migração Visual (Etapas B–D)

**Data:** 2026-12-16  
**Design System:** Mansion Noir (`docs/arquitetura/Design-System-AI-MANSION.md` / ADR-014)

---

## 1. Consolidação do Design System (Etapa B)
- **Tokens Web/React:** `src/renderer/styles/tokens.css` e `src/renderer/styles/tokens.ts` consolidados como fonte única de verdade (paleta `#08090C`, `#111218`, `#15161B`, `#1B1C23`, champagne `#C5AA72` / `#D5BD8B` / `#746344`, texto `#D8D2C5` / `#A09E9A` / `#85858F`, status `#55B99A` / `#D9A441` / `#D76D70` / `#85858F` / `#83A9D4`, fundo principal preto 70% sem blur, sidebar 75% com blur restrito `12px`, suporte a `prefers-reduced-motion`).
- **Componentes Compartilhados:** `src/renderer/components/ui/index.tsx`, `SidebarNav.tsx` e `Icons.tsx` padronizam `Button` (`primary`, `secondary`, `ghost`, `danger`, `icon`, `loading`), `StatusIndicator` (ponto compacto expansível no hover/foco/toque), `Tooltip`, `PopoverMenu`, `AlertBanner`, `Spinner`, `LoadingState`, `SwitchField`, `PageHeader`, `PanelCard`, `Modal`.
- **Paridade React ↔ Godot:** `godot/scripts/ui/mansion_noir_theme.gd` espelha os mesmos valores hex e transparências em GDScript (`SURFACE_MAIN_BG`, `SURFACE_SIDEBAR_BG`, `SURFACE_CARD_BG`, `SURFACE_OVERLAY_BG`, `apply_button_variant()`, `make_panel_style()`, `make_input_style()`), validados por teste automatizado em `src/renderer/__tests__/design-system.test.ts`.

## 2. Telas React/Electron Migradas (Etapa C)
- **Navegação & Central do Master:** `MasterCommandCenter.tsx` migrado para `SidebarNav` recolhível (`232px` ↔ `64px` persistido) e `PageHeader` minimalista sem breadcrumbs redundantes.
- **Páginas da Central (10/10):** `OverviewPage.tsx`, `AgentsPage.tsx`, `AgentDetailPage.tsx`, `AgentWorkProfileEditor.tsx`, `AgentChatPage.tsx`, `ConversationsSidePanel.tsx`, `TeamWorkflowsPage.tsx`, `LinearWorkflowEditor.tsx`, `OrganizationPage.tsx`, `TasksPage.tsx`, `StorePage.tsx`, `AISettingsPage.tsx`, `PermissionsPage.tsx`, `SystemPage.tsx`.
- **Organização & Departamentos (`org/` — 9/9):** `OrgSharedStyles.ts` + `AgentProfilesTab.tsx`, `DepartmentsTab.tsx`, `MonitoringTab.tsx`, `ProjectsTab.tsx`, `PromptsTab.tsx`, `ReviewsTab.tsx`, `RolesTab.tsx`, `WorkflowsTab.tsx` (111 literais legadas Slate/Blue substituídas por variáveis semânticas Mansion Noir).
- **HUD, Modais, Drawers & Overlays (11/11):** `HUD.tsx`, `PauseMenuModal.tsx`, `VNOverlay.tsx`, `vn-overlay.css`, `VNInspectorModal.tsx`, `ApprovalPanel.tsx`, `NotificationToast.tsx`, `ControlDrawer.tsx`, `OrganizationDrawer.tsx`, `CharacterControlsPanel.tsx`, `CharacterMemoryPanel.tsx` (removidos roxo `#7C5CFF`, azul `#2563EB` e `backdropFilter` indiscriminado).

## 3. Interfaces Nativas do Godot Migradas (Etapa D)
- `godot/scripts/ui/mansion_noir_theme.gd` (tokens + helpers)
- `godot/scripts/ui/mansion_ui_style.gd` (substituído estilo pergaminho/roxo por Mansion Noir)
- `godot/scripts/command_center_overlay.gd`
- `godot/scripts/settings/pause_menu_panel.gd`
- `godot/scripts/settings/graphics_settings_panel.gd`
- `godot/scripts/conversation_panel.gd`
- `godot/scripts/builder/builder_ui.gd`

## 4. Itens Não Aplicáveis (Justificativa)
- `CharacterPortrait.tsx`, `MansionScene.ts` e `character-visuals.ts`: contêm paletas artísticas de sprites/cenário 2D, não sendo chrome de interface.
- `Video Production Farm`: não possui módulos de interface presentes nesta branch.
