---
title: "Implementação Paralela Godot 4.7 (3D Isométrico Pixel Art) e Coexistência com Electron/Phaser"
adr-number: 010
status: accepted
decided-date: "2026-12-10"
date: 2026-11-28
authors:
  - "Antigravity"
tags:
  - "arquitetura"
  - "frontend"
  - "godot"
  - "3d-isometric"
  - "pixel-art"
related-adrs:
  - "001-electron-vs-tauri"
  - "002-phaser-vs-pixijs"
  - "004-art-direction"
  - "009-adapter-architecture"
---

# ADR-010: Implementação Paralela Godot 4.7 (3D Isométrico Pixel Art)

**Status:** Aceita pelo Master em 10/12/2026.

## 1. Contexto e Problema

A AI MANSION possui uma implementação funcional baseada em **Electron + React + Phaser 3** (`src/`), aprovada nas ADRs 001, 002 e 004. O Master autorizou uma segunda implementação paralela em `godot/` usando **Godot 4.7** para avaliar a transição visual futura para um **cenário 3D isométrico real com personagens 2D em spritesheets pixel art**, sem remover ou quebrar a aplicação atual.

## 2. Alternativas Avaliadas

### Alternativa A: Manter apenas Phaser 3 (2D)
- **Prós:** zero custo de migração; integração direta no mesmo processo/IPC do Electron; Visual MVP e Blocos E–H já validados.
- **Contras:** perspectiva isométrica, iluminação dinâmica, oclusão por paredes/móveis e sombras são limitadas ao 2D ou exigem simulação manual complexa.

### Alternativa B: Godot 4.7 Paralelo (`godot/`) conectado futuramente ao Backend Node/SQLite existente
- **Prós:** mundo 3D real com câmera ortográfica isométrica, `DirectionalLight3D`/`OmniLight3D` com sombras reais, oclusão automática via `ALPHA_CUT_DISCARD`, renderização pixel art nativa em `SubViewport` com `stretch_shrink`, pipeline Blender `.glb` + spritesheets 2D existentes (`48×64`).
- **Contras:** exige ponte de comunicação entre o processo Godot e o núcleo Node (`AdapterRegistry`, `MansionDatabase`, `PermissionManager`, `OrchestratorEngine`) — ex.: servidor WebSocket/HTTP local autenticado por token efêmero em `127.0.0.1` — além de recriar os painéis de UI/VN em Godot Control nodes (ou embutir/comunicar).

## 3. Proposta (Aguardando Decisão do Master)

Manter **ambas as implementações convivendo de forma independente** no repositório:
- `src/` + `public/`: implementação Electron/React/Phaser intacta e executável.
- `godot/`: protótipo paralelo Godot 4.7 (Forward+ Vulkan) consumindo os mesmos spritesheets pixel art `48×64` e modelos Blender `.glb`.

### Estratégia de Integração Futura com o Núcleo Existente (Sem Duplicar Backend)

1. **Núcleo único:** `MansionDatabase` (SQLite), `SecretsManager` (DPAPI), `PermissionManager`, `ApprovalManager`, `AdapterRegistry` e `OrchestratorEngine` permanecem exclusivamente no backend Node (`src/main/`).
2. **Transporte recomendado:** expor uma ponte local opcional **WebSocket + JSON-RPC sobre `127.0.0.1`** (porta dinâmica + token efêmero em memória) no processo Node headless/daemon, reutilizando exatamente `TypedAgentEvent`, `Character`, `Task` e `ApprovalRequest`.
3. **Fronteira de segurança:** o cliente Godot **nunca** acessa o SQLite diretamente, **nunca** armazena chaves de API (`API_SERVER_KEY`, tokens) e **não** executa comandos locais por conta própria; toda ação crítica continua passando por `PermissionManager` e `ApprovalManager`.

## 4. Riscos e Custos de Migração

- **Duplicação temporária de UI:** HUD, Central de Comando e Visual Novel precisariam ser portados para `Control` nodes no Godot caso o Master decida migrar definitivamente.
- **Requisito gráfico:** o renderer `Forward Plus` (Vulkan) entrega melhor qualidade de sombras e luzes, exigindo GPU compatível com Vulkan (validado nesta estação com `RTX 4070 SUPER`).
- **Decisão pendente:** o Master avaliará as capturas e a execução real do protótipo Godot para decidir se adota o Godot como sucessor futuro do Phaser ou mantém o Phaser.

---

## 5. Adendo — Sistema de Resolução e Renderização (06/12/2026)

- Conforme a **Revisão Arquitetural do ADR-004 (§6)**, o protótipo Godot 4.7 abandonou a redução interna obrigatória (`stretch_shrink = 3` / `426×240`) e passou a adotar **renderização nativa 1:1 como padrão** (`SubViewport` na resolução física real da janela/monitor via `NativeViewportDisplay` + `GraphicsSettings`), com seleção independente de resolução, modo de janela (`Janela` / `Sem Bordas` / `Tela Cheia`), qualidade gráfica (`Baixa`..`Ultra`) e persistência em `user://graphics_settings.json`.
- O **modo pixelado (`2x` / `3x` / `4x`)** continua disponível como estilo opcional em tempo real no menu **Gráficos (`[G]`)**, mantendo compatibilidade com os testes e com os sprites `Character2DIn3D` em `NEAREST`.
- A base original Electron/Phaser (`src/`) permanece intacta.
