# PESQUISA DE REFERÊNCIAS — FRENTE B

**Versão:** 1.0
**Data:** 2026-11-24
**Status:** Concluída
**Responsável:** Coordenadora Fase 0

---

## Sumário Executivo

Esta pesquisa investigou os projetos de referência listados no Planning Doc §3.2 e Goal 1.md §6, além de frameworks e engines relevantes. O objetivo é extrair aprendizados aplicáveis ao AI MANSION **sem copiar código ou arquitetura**, respeitando a regra fundamental de usar o My Virtual Office exclusivamente como referência de estudo.

---

## 1. My Virtual Office (MVO) — Análise Profunda

**Repositório:** `D:\Github\AI MANSION\Referencia\my-virtual-office` (clonado)
**Original:** https://github.com/eliautobot/my-virtual-office
**Licença:** AGPL-3.0-or-later ⚠️ **Copyleft forte**

### 1.1 Arquitetura Geral

| Componente | Tecnologia | Observações |
|------------|------------|-------------|
| Frontend (Cliente) | React + TypeScript | SPA servida via HTTP |
| Backend (Servidor) | Node.js + SQLite | WebSocket para tempo real |
| Provider Layer | Node.js (pacote separado) | Integrações Hermes, Codex, OpenClaw, Antigravity |
| Engine Gráfica | Three.js (v0.13+) / Canvas 2D (legado) | Suporte a 3D (sprite stacking) e 2D clássico |
| Desktop | Electron (opcional) | Ou roda como servidor web + navegador |
| Deploy | Docker Compose / Python standalone | Multi-container |

### 1.2 Funcionalidades-Chave (v0.13.0)

1. **Mundo 3D/2D Isométrico** — Sprite stacking para móveis, paredes, personagens, pets; sombras, ciclo dia/noite, telas vivas
2. **Agentes Andam/Sentam/Dormem** — Pathfinding, estados visuais baseados em atividade real
3. **PC do Agente** — Clique no computador → abre "skill" com visão da área de trabalho (arquivos, terminais)
4. **Chat entre Agentes** — Conversas multi-agente, aprovação de tarefas, presença/status
5. **Integrações Oficiais** — Hermes, OpenClaw, Codex, Claude Code, OpenCode, Antigravity via Provider Layer

### 1.3 Provider Layer (Integrações)

**Localização:** `app/provider-layer/`

| Agente | Tipo de Integração | Arquivos-Chave |
|--------|-------------------|----------------|
| **Hermes** | HTTP API (OpenAI-compat) + SSE | `HERMES_PROVIDER_ADAPTER.md`, `HERMES_PLATFORM_ADAPTER.md` |
| **Codex** | CLI App Server (JSON-RPC) | `OPENCLAW_PROVIDER.md` (via OpenClaw) |
| **OpenClaw** | WebSocket + CLI | Hub central para múltiplos agentes |
| **Antigravity** | CLI `agy` / SDK | `OPENCLAW_PROVIDER.md` |
| **Claude Code** | Hook events (JSONL) | Via OpenClaw |

**Padrão de Adapter:** Cada provider implementa interface comum (`ProviderSDK`) com:
- `connect()` / `disconnect()`
- `sendMessage(sessionId, message)`
- `createSession(config)`
- `onEvent(callback)` — eventos: `tool.start`, `tool.complete`, `message`, `status.change`
- `getCapabilities()` — streaming, approvals, files, subagents

### 1.4 Arquitetura de Estado (Agent PC Architecture)

**Documento:** `docs/AGENT-PC-ARCHITECTURE.md`

- **SQLite** para índice de arquivos por agente (virtual filesystem)
- Cada agente tem "home directory" isolado
- Estados persistidos: `idle`, `working`, `thinking`, `waiting_approval`, `error`, `offline`
- WebSocket broadcast para todos os clientes conectados

### 1.5 Licença e Implicações

**AGPL-3.0-or-later** significa:
- ❌ **Não podemos copiar código** — criaria obrigação de abrir nosso código sob AGPL
- ❌ **Não podemos fazer fork funcional** — mesmo modificando, derivados devem ser AGPL
- ✅ **Podemos estudar conceitos** — arquitetura, padrões, decisões técnicas são conhecimento livre
- ✅ **Podemos implementar independentemente** — clean room design baseado em aprendizados

**Risco Jurídico:** Alto se houver cópia de código/estrutura. Mitigação: documentar aprendizados separadamente, implementar do zero.

---

## 2. The Roving Office (Atlassian Labs)

**Repositório:** https://github.com/atlassian-labs/roving-office
**Demo:** https://therovingoffice.com
**Licença:** Apache-2.0 (permissiva)

### 2.1 Conceito Central

> "An office full of characters, and the characters are your agent sessions. One character per agent session."

### 2.2 Arquitetura

| Aspecto | Detalhe |
|---------|---------|
| **Engine** | Three.js (soft-3D isométrico) — vendored, sem build step |
| **Backend** | Node.js único processo (static files + API + receiver) |
| **Comunicação** | HTTP POST de hooks dos agentes → servidor |
| **Adapters** | CLI plugins: `npm run connect:claude`, `connect:codex`, `connect:rovo`, `connect:cursor`, `connect:openclaw` |
| **Privacidade** | 3 modos: `metadata` (default, sem texto livre), `summary`, `full` (opt-in) |
| **Instalação** | `npm run serve` — um comando, roda em `localhost:8080` |

### 2.3 Mapeamento de Estados Visuais

| Evento do Agente | Comportamento Visual |
|------------------|---------------------|
| Início de sessão | Personagem entra pela porta |
| Tool: Read/Write/Edit | Vai para estante/mesa |
| Tool: Bash/Task | Vai para mesa de reunião |
| Subagent spawn | Novo personagem com badge (HELPER/RESEARCHER/TESTER) |
| Idle/Stop | Volta para mesa, senta |
| SessionEnd / 10min silêncio | Sai pela porta |

### 2.4 Aprendizados para AI MANSION

| Conceito | Aplicabilidade |
|----------|----------------|
| **Um personagem por sessão de agente** | ✅ Alinhado: cada waifu = agente real |
| **Sala = Status board** | ✅ Mansão como dashboard visual |
| **Adapters por harness (CLI hooks)** | ✅ Padrão replicável para Hermes/Codex/Anty |
| **Redação configurável (metadata/summary/full)** | ✅ Essencial para privacidade |
| **Three.js soft-3D isométrico** | ⚠️ Alternativa a Phaser/PixiJS 2D; mais pesado |
| **Single-process Node (sem build)** | ⚠️ Simplicidade vs. escalabilidade |
| **Apache-2.0** | ✅ Licença permissiva — pode referenciar código |

### 2.5 Limitações/Riscos

- **Alpha, "written mostly on a plane"** — não produção
- **Three.js** — curva de aprendizado 3D, performance mobile/baixo spec
- **Hook-dependent** — requer que agentes suportem hooks (Claude Code, Codex sim; Hermes? Antigravity?)
- **Um escritório por repo git** — modelo diferente do AI MANSION (uma mansão, múltiplos agentes)

---

## 3. The-Office (Avi Levi) — "The Office: Pixel Office Simulator with AI Agents"

**Artigo:** https://www.avilevi.co.il/en/projects/the-office/
**Ano:** 2026

### 3.1 Stack Técnica

| Camada | Tecnologia |
|--------|------------|
| Rendering | PixiJS (isométrico) + TypeScript |
| Pathfinding | A* manual (não biblioteca) |
| AI Orchestration | Pacote próprio (16 agentes Claude API) |
| Desktop | Electron |
| Arquitetura | Monorepo: `rendering` + `ai` + `electron-wrapper` |

### 3.2 Funcionalidades

- 16 agentes autônomos com sprites independentes e behavior scripts
- Isométrico suave a 60fps no PixiJS
- A* manual para controle preciso de preferências de caminho (ex: corredores iluminados)
- Electron para filesystem (memória persistente) + microfone (voice input)
- 20k+ linhas TypeScript

### 3.3 Aprendizados

| Insight | Relevância |
|---------|------------|
| **PixiJS + Isométrico + A* manual** | ✅ Viável, performático (60fps) |
| **Monorepo com pacotes separados** | ✅ Boa separação rendering/AI/desktop |
| **A* manual > biblioteca** | ✅ Controle fino para comportamentos (iluminação, preferências) |
| **Electron para FS + áudio** | ✅ Necessário para persistência local + futuro voice |
| **Behavior scripts por agente** | ✅ Alinhado com "personalidade por waifu" |

---

## 4. Agent Force HQ / agent-hive-visualizer (grebmann1)

**Repositório:** https://github.com/grebmann1/agent-hive-visualizer

### 3.1 Stack

- Next.js + Phaser + Zustand + Electron
- Empacotado como app nativo macOS
- Hook events do Claude CLI → servidor local → IPC → Phaser

### 3.2 Mapeamento Tool → Sala

| Tool | Sala Visual |
|------|-------------|
| Read | Biblioteca |
| Edit/Bash | Mesa |
| Task | Sala de reunião |

### 3.3 Aprendizados

- **Phaser + Electron** funcionam bem juntos
- **Zustand** para state management simples
- **Hook events → visual mapping** padrão replicável
- **Subagent tethering** (badge + ligação visual pai-filho) — ótimo para orquestração

---

## 5. Agents in the Office (gukosowa)

**Repositório:** https://github.com/gukosowa/agents-in-the-office

### 5.1 Características

- Pixel-art office simulation
- Agentes suportados: **Claude Code, Gemini CLI** (Codex planejado)
- Subagents spawnam como NPCs separados com badge overlays
- "Vibe coded" — implementação rápida, conceitual

---

## 6. Agent Virtual Office (KbWen)

**Repositório:** https://github.com/KbWen/agent-virtual-office
**Licença:** MIT

### 6.1 Stack

- Node.js + React 19
- Roda no navegador (web)
- Agentes: Claude Code, Codex, Gemini

### 6.2 Aprendizado

- **MIT License** — pode referenciar código livremente
- **Web-first** — alternativa ao Electron para MVP web
- React para UI + Canvas/WebGL para mundo

---

## 7. Pixel Office (VS Code Extension / Antigravity)

**Marketplace:** https://marketplace.visualstudio.com/items?itemName=chuucommie.copilot-pixel

### 7.1 Features Relevantes

- 13-state FSM: SPAWN, WALK, SIT, TYPE, THINK, DRINK, BREAK, DANCE, SLEEP, PRESENT, MATRIX_RAIN, ROUTINE, CELEBRATE
- **Radiant AI** (Elder Scrolls style) — rotinas diárias realistas
- Background agents via VS Code LM API (`vscode.lm`)
- Multi-agent: Copilot CLI + Antigravity
- Layout editor in-editor (arrastar móveis)
- Office pets
- Local-first, loopback only (`127.0.0.1`)

### 7.2 Aprendizados para AI MANSION

| Feature | Aplicabilidade |
|---------|----------------|
| **13-state FSM detalhado** | ✅ Base para nosso estado comportamental (§7.3 Planning) |
| **Radiant AI routines** | ✅ Inspiração para Fase 8 (rotinas autônomas) |
| **Layout editor** | ✅ Fase 11 (personalização de ambientes) |
| **Pets** | ✅ Fase 11.4 (sistema de pets) |
| **VS Code LM API** | ⚠️ Específico do VS Code; não aplicável diretamente |
| **Antigravity integration** | ✅ Referência de integração real |

---

## 8. Simuladores 2D / Life Sims Relevantes

| Projeto | Engine | Estilo | Licença | Nota |
|---------|--------|--------|---------|------|
| **Stardew Valley** | XNA/MonoGame | Pixel art, top-down | Proprietária | Referência de mecânicas vida/social |
| **Animal Crossing** | Custom | 3D low-poly | Proprietária | Rotinas, social, customização |
| **Bitburner** | Web/JS | Terminal/idle | MIT | Programação + simulação |
| **Screeps** | Web/JS | RTS + coding | MIT | Agentes autônomos programáveis |
| **Factorio** | Custom (C++) | Top-down | Proprietária | Logística, automação visual |

---

## 9. Frameworks Visual Novel (Web/JS)

| Engine | Linguagem | Plataforma | Licença | Destaque |
|--------|-----------|------------|---------|----------|
| **RenJS** | JS/HTML5 (Phaser-based) | Web, Desktop (packager) | Free | GUI Builder, Phaser-powered, script tipo screenplay |
| **TyranoScript** | JS/HTML5 | Win, Mac, iOS, Android, Web | Free | 30k+ jogos, Live2D, camera pan/zoom, vídeo backdrop |
| **TyranoBuilder** | GUI (no-code) | Mesmas acima | Pago (once) | Drag-drop, exporta para TyranoScript |
| **Naninovel** | C# (Unity) | Unity platforms | Pago | Integração Unity completa |
| **Ren'Py** | Python | Desktop, Mobile, Web (WASM) | MIT | Mais popular (23k+ jogos), mas Python — isolado do nosso stack JS |

### 9.1 Recomendação para AI MANSION

**Não usar engine VN completa** (Ren'Py, Tyrano, Naninovel) — adiciona dependência pesada, stack diferente.

**Abordagem recomendada (conforme Research Report):**
- **Overlay HTML/CSS sobre Phaser/PixiJS** para interface VN
- Sprites de personagem (alta res) + expressões + poses como imagens
- Caixa de diálogo, animação de digitação, histórico — tudo em HTML/CSS/JS
- Transição cena Phaser ↔ VN via show/hide de containers
- **RenJS** como referência de arquitetura (Phaser-based, script simples) — pode inspirar script de diálogos

---

## 10. Engines Gráficas 2D/Isométricas (Web/JS)

| Engine | Tipo | Isométrico | Pixel Art | Performance | Curva | Licença |
|--------|------|------------|-----------|-------------|-------|---------|
| **Phaser 3** | Full game engine | Plugin/oficial | Excelente | 60fps fácil | Média | MIT |
| **PixiJS 8** | Renderer apenas | Manual/plugin | Excelente | Máxima (WebGL) | Alta (mais boilerplate) | MIT |
| **Three.js** | 3D (soft-3D isométrico) | Nativo | Bom | Boa | Alta | MIT |
| **Lantern Engine** | Game engine (sobre PixiJS) | Plugin | Módulo dedicado | Boa | Média | MIT |
| **Godot 4** | Engine completa | Nativo (2D/3D) | Excelente | Excelente | Alta (GDScript/C#) | MIT |
| **Excalibur** | TypeScript game engine | Suporte | Bom | Boa | Baixa | BSD-2 |
| **MelonJS** | 2D game engine | Plugin | Bom | Boa | Baixa | MIT |

### 10.1 Análise para AI MANSION

| Critério | Phaser 3 | PixiJS | Three.js | Godot |
|----------|----------|--------|----------|-------|
| **Isométrico nativo/fácil** | ⭐⭐⭐ (plugin oficial) | ⭐⭐ (manual) | ⭐⭐⭐ (3D) | ⭐⭐⭐ (nativo) |
| **Integração Electron/Node** | ⭐⭐⭐ (JS nativo) | ⭐⭐⭐ (JS nativo) | ⭐⭐⭐ (JS nativo) | ⭐⭐ (precisa bridge) |
| **Visual Novel Overlay HTML** | ⭐⭐⭐ (fácil) | ⭐⭐⭐ (fácil) | ⭐⭐ (canvas 3D) | ⭐ (complexo) |
| **Sprite stacking / animações** | ⭐⭐⭐ (built-in) | ⭐⭐⭐ (manual) | ⭐⭐⭐ (3D) | ⭐⭐⭐ (AnimationPlayer) |
| **Curva de aprendizado** | Média | Alta | Alta | Alta |
| **Ecossistema/plugins** | Grande | Grande | Enorme | Grande |
| **Desktop packaging** | Electron/Tauri | Electron/Tauri | Electron/Tauri | Nativo (export) |

**Conclusão Preliminar:** **Phaser 3** melhor equilíbrio para nosso caso (isométrico via plugin, JS nativo, VN overlay fácil, game engine completo). **PixiJS** se equipe prefere controle total. **Godot** descartado por complexidade de integração Node/CLI (conforme Research Report).

---

## 11. Síntese de Aprendizados por Categoria

### 11.1 Arquitetura de Integração (Adapters)

| Padrão | Projetos | Recomendação AI MANSION |
|--------|----------|-------------------------|
| **Provider Layer isolado** | MVO, Roving Office | ✅ Adotar: pasta `adapters/` com interface comum |
| **Hook events → visual mapping** | Roving Office, Agent Force HQ | ✅ Adotar: mapear tool events → estados/salas |
| **Um adapter por harness** | Roving Office (npm run connect:*) | ✅ Adotar: `hermes-adapter`, `codex-adapter`, `antigravity-adapter`, `local-llm-adapter` |
| **Redação configurável** | Roving Office (metadata/summary/full) | ✅ Obrigatório para privacidade (Agent Rules §10) |

### 11.2 Estados Visuais e Comportamentais

| Conceito | Fonte | Implementação AI MANSION |
|----------|-------|-------------------------|
| **FSM 13 estados** | Pixel Office | Base para nossos 12 estados comportamentais (§7.3) |
| **Estados operacionais 11** | Planning Doc §13.2 | Mapeamento 1:1 com eventos reais |
| **Radiant AI routines** | Pixel Office | Inspiração para Fase 8 (rotinas autônomas) |
| **Subagent tethering** | Agent Force HQ | Visual para orquestração Hermes (Fase 9) |

### 11.3 Mundo Virtual

| Feature | Fonte | Prioridade AI MANSION |
|---------|-------|----------------------|
| **Isométrico pixel art** | MVO, The-Office, Roving Office | Alta (Fase 3) |
| **Pathfinding A*** | The-Office (manual), Agent Force HQ (BFS) | Alta (Fase 5/8) |
| **Layout editor** | Pixel Office, MVO | Média (Fase 11) |
| **Pets** | Pixel Office, MVO | Média (Fase 11.4) |
| **Ciclo dia/noite** | MVO v0.13, Roving Office | Baixa (Fase 11.3) |

### 11.4 Visual Novel Interface

| Abordagem | Fonte | Decisão AI MANSION |
|-----------|-------|-------------------|
| **Engine VN separada (Ren'Py)** | Planning Doc menção | ❌ Descartada (Python isolado) |
| **HTML/CSS Overlay sobre Game Engine** | Research Report, RenJS arquitetura | ✅ **Escolhida** |
| **Script de diálogo simples** | RenJS (screenplay-like) | ✅ Adotar formato próprio JSON/YAML |

---

## 12. Riscos e Limitações Identificados

| Risco | Origem | Mitigação |
|-------|--------|-----------|
| **AGPL do MVO** | Licença copyleft | Clean room design; apenas conceitos documentados aqui |
| **Hook dependency** | Roving Office, Agent Force HQ | Verificar se Hermes/Codex/Anty suportam hooks equivalentes; fallback polling |
| **Three.js vs 2D** | Roving Office usa Three.js | Preferir Phaser/PixiJS 2D para simplicidade e performance |
| **Single-process Node** | Roving Office | Planejar multi-processo (main + renderer + adapters) desde Fase 1 |
| **Codex hooks não prontos** | Agents in the Office | Usar App Server JSON-RPC como primary; hooks como future |
| **Antigravity CLI hooks?** | Desconhecido | Investigar na Frente D; fallback CLI polling |

---

## 13. Próximos Passos (Para Frentes C, D, E, F)

1. **Frente C (Art/VN):** Decidir Phaser vs PixiJS com base em protótipo isométrico + VN overlay
2. **Frente D (Agentes):** Validar APIs/CLIs atuais de Hermes, Codex, Antigravity, Ollama
3. **Frente E (Arquitetura):** Produzir 8 ADRs com critérios baseados nesta pesquisa
3. **Frente F (Segurança):** Definir modelo de permissões inspirado em Roving Office (redação) + Agent Rules

---

## 14. Referências e Fontes (Data de Consulta: 2026-11-24)

| Projeto | URL | Licença | Status |
|---------|-----|---------|--------|
| My Virtual Office | https://github.com/eliautobot/my-virtual-office | AGPL-3.0 | Clonado local |
| The Roving Office | https://github.com/atlassian-labs/roving-office | Apache-2.0 | Pesquisado |
| The-Office (Avi Levi) | https://www.avilevi.co.il/en/projects/the-office/ | - | Artigo 2026 |
| Agent Force HQ | https://github.com/grebmann1/agent-hive-visualizer | - | Pesquisado |
| Agents in the Office | https://github.com/gukosowa/agents-in-the-office | - | Pesquisado |
| Agent Virtual Office | https://github.com/KbWen/agent-virtual-office | MIT | Pesquisado |
| Pixel Office (VS Code) | https://marketplace.visualstudio.com/items?itemName=chuucommie.copilot-pixel | - | Pesquisado |
| RenJS | https://renjs.net/ | Free | Pesquisado |
| TyranoScript | https://tyranoscript.com/ | Free | Pesquisado |
| Phaser Isométrico | https://phaser.io/news/2020/07/creating-an-isometric-view-in-phaser-3 | MIT | Documentação oficial |

---

**Fim da Pesquisa de Referências — Frente B Concluída.**