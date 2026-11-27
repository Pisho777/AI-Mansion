---
title: "Framework Desktop: Electron vs Tauri"
adr-number: 001
status: accepted
date: 2026-11-24
decided-date: 2026-11-24
authors: ["Coordenadora Fase 0"]
tags: ["arquitetura", "desktop", "electron", "tauri"]
related-adrs: ["002", "003", "004"]
approval:
  master: "Pisho"
  date: "2026-11-24"
  conditions: "Aprovado com condição de segurança: UtilityProcess sandbox obrigatório, contextIsolation=true, nodeIntegration=false. DPAPI para secrets. Windows Job Objects para isolamento OS-level."
---

## 1. Contexto e Problema

Precisamos escolher o framework desktop para AI MANSION. O Planning Doc §3.3 exige "Escolher framework desktop". O Research Report recomenda Electron (facilidade JS/Node) ou Tauri (menor bundle, mas Rust).

**Requisitos-chave:**
- Windows 10/11 (primário)
- Spawn de CLIs externos (Hermes, Codex, agy, ollama)
- IPC performático entre frontend (Phaser) e backend (Node/TS)
- Acesso a filesystem local (persistência SQLite, configs, assets)
- Bundle size aceitável para distribuição
- Team: JavaScript/TypeScript conhecido; Rust **não** conhecido

---

## 2. Critérios de Decisão

| Critério | Peso (1-5) | Descrição |
|----------|------------|-----------|
| Integração Node.js/CLI spawn | 5 | Spawn direto de `hermes`, `codex`, `agy`, `ollama` via `child_process` |
| IPC Frontend↔Backend | 5 | Baixa latência, tipagem TypeScript compartilhada |
| Curva de aprendizado | 4 | Team conhece JS/TS; Rust seria novo |
| Tamanho do bundle / instalador | 4 | < 150MB preferível |
| Performance (RAM, CPU, startup) | 4 | Múltiplos agentes simultâneos |
| Ecossistema e manutenção | 3 | Atividade repo, plugins, community |
| Segurança / sandbox nativo | 5 | Isolamento de processos dos agentes |
| Licença | 3 | Compatível com uso proprietário |
| WebGPU / GPU acceleration | 3 | Para Phaser/PixiJS rendering |

---

## 3. Alternativas Consideradas

### Alternativa A: Electron (Recomendada)

**Descrição:** Framework maduro (v30+ em 2026), Chromium + Node.js integrado, usado por VS Code, Discord, Slack, Obsidian.

**Versão avaliada:** Electron 30+ (Chromium 124+, Node 20+)

**Fontes oficiais:**
- https://www.electronjs.org/docs/latest
- https://github.com/electron/electron/releases

**Avaliação contra critérios:**

| Critério | Nota (1-5) | Evidência / Observação |
|----------|------------|------------------------|
| Integração Node.js/CLI spawn | 5 | `child_process.spawn` nativo, mesmo processo Node, stdio pipes diretos |
| IPC Frontend↔Backend | 5 | `contextBridge` + `ipcRenderer`/`ipcMain` tipado com TypeScript; `electron-ipc` helpers |
| Curva de aprendizado | 5 | Team já conhece Node/TS; API estável, docs extensivas |
| Tamanho do bundle | 2 | ~100-150MB instalador (Chromium + Node embarcados) |
| Performance | 3 | RAM base ~80-120MB; CPU idle baixo; multi-processo ajuda isolamento |
| Ecossistema | 5 | `electron-builder`, `electron-updater`, `electron-store`, milhares de apps |
| Segurança/sandbox | 4 | `sandbox: true` no BrowserWindow; `contextIsolation: true`; `UtilityProcess` para isolamento extra |
| Licença | 5 | MIT |
| WebGPU | 4 | Suportado via Chromium (flag `--enable-webgpu`); Phaser 3.80+ suporta |

**Prós:**
- Integração trivial com CLIs via `child_process` (stdio pipes, spawn sync/async)
- TypeScript end-to-end (main + renderer + shared types)
- `UtilityProcess` (Electron 22+) permite isolar adapters em processos separados com sandbox
- `electron-builder` gera instalador Windows (NSIS), auto-updater, code signing
- Debugging via Chrome DevTools (F12 no renderer, `--inspect` no main)
- Ecossistema maduro para distribuição Windows

**Contras:**
- Bundle grande (~100MB+ instalador)
- RAM base higher que Tauri
- Chromium version lock (atualiza com Electron releases)

**Riscos conhecidos:**
- Vulnerabilidades Chromium herdadas → mitigação: atualizar Electron prontamente
- `nodeIntegration: false` + `contextIsolation: true` obrigatórios → enforcement via lint

---

### Alternativa B: Tauri v2

**Descrição:** Framework moderno, Rust backend + WebView nativo do SO (WebView2 no Windows), bundle menor.

**Versão avaliada:** Tauri 2.0 (stable 2024+)

**Fontes oficiais:**
- https://tauri.app/v2/guides/
- https://github.com/tauri-apps/tauri

**Avaliação contra critérios:**

| Critério | Nota (1-5) | Evidência / Observação |
|----------|------------|------------------------|
| Integração Node.js/CLI spawn | 2 | **Não há Node.js no backend**. Spawn CLIs via Rust `std::process::Command` ou sidecar binaries. Sidecars = binários Node empacotados (complexo). |
| IPC Frontend↔Backend | 3 | `invoke`/`listen` com serialização JSON; tipos compartilhados via `tsbindgen` (gera TS do Rust) — extra build step |
| Curva de aprendizado | 2 | **Rust obrigatório** para backend, plugins, system integration; team não conhece |
| Tamanho do bundle | 5 | ~10-30MB instalador (usa WebView2 do Windows) |
| Performance | 5 | RAM base ~30-50MB; startup < 1s; WebView2 otimizado |
| Ecossistema | 3 | Crescendo rápido; plugins limitados vs Electron; `tauri-plugin-*` emergentes |
| Segurança/sandbox | 5 | Capability-based (allowlist granular: fs, net, shell, etc.); Rust memory safety |
| Licença | 5 | MIT / Apache-2.0 |
| WebGPU | 4 | WebView2 suporta WebGPU (Windows 10 1903+) |

**Prós:**
- Bundle mínimo, distribuição leve
- Segurança nativa capability-based (princípio menor privilégio)
- Performance superior (RAM, startup)
- WebView2 atualizado via Windows Update (não preso à versão Electron)

**Contras:**
- **Blocker crítico:** Sem Node.js no backend → spawn de CLIs Node (Hermes, Codex, Ollama client) requer:
  - Opção 1: Sidecar binaries (empacotar Node.js + scripts como binários Rust) — complexo, fragiliza updates
  - Opção 2: Rust `Command::new("hermes")` — funciona se CLIs no PATH, mas perde integração rica (stdio JSON-RPC parsing em Rust)
  - Opção 3: Manter processo Node separado + IPC custom — anula simplicidade Tauri
- Rust learning curve significativo para team
- `tsbindgen` para tipos compartilhados adiciona complexidade de build
- Ecossistema plugins menos maduro (ex: auto-updater, code signing, installer customization)

**Riscos conhecidos:**
- Integração CLIs pode virar "gambiarra" — risco arquitetural alto
- Debugging Rust + WebView mais complexo que Chrome DevTools
- WebView2 versão depende do Windows Update (pode variar entre máquinas)

---

### Alternativa C: Electron + Tauri Híbrido (Descartada)

Usar Tauri para UI + processo Node separado para backend. Complexidade de dois frameworks, dois build systems, dois IPCs. **Descartada.**

---

## 4. Decisão

**Alternativa escolhida: Electron**

**Justificativa:**
O **critério decisivo** é a **integração nativa com Node.js/CLIs**. AI MANSION depende de spawn e comunicação rica (stdio, JSON-RPC, SSE) com 4+ CLIs externos escritos em Node/Rust/Go. Electron fornece isso "de graça" via `child_process` no mesmo runtime Node do backend.

Tauri força uma escolha ruim: (a) reimplementar adapters em Rust, (b) sidecar binaries frágeis, ou (c) processo Node separado — que anula o benefício do Tauri.

O bundle maior (~120MB vs ~20MB) é **aceitável para desktop Windows** em 2026. RAM base ~100MB é irrelevante em máquinas com 16GB+ (target do usuário: RTX 4070 Super, 32GB+ RAM).

---

## 5. Consequências

### Positivas
- Desenvolvimento rápido: TypeScript end-to-end, shared types, hot reload
- Adapters em Node/TS: `child_process.spawn` + stdio pipes + event parsing nativo
- `UtilityProcess` para isolar adapters perigosos (sandbox real)
- `electron-builder` + `electron-updater` prontos para distribuição Windows
- Debugging unificado (Chrome DevTools)

### Negativas / Trade-offs Aceitos
- Bundle ~120MB instalador (NSIS)
- RAM base ~100MB ocioso
- Dependência de versão Chromium (atualizar Electron = atualizar Chromium)

### Riscos Residuais
| Risco | Mitigação |
|-------|-----------|
| Vulnerabilidades Chromium | `npm audit` + `electron-updater` forçado; monitorar CVE |
| Context isolation bypass | ESLint rule `no-node-integration` + `contextIsolation: true` enforce |
| UtilityProcess communication overhead | Benchmarks iniciais; fallback para `ipcMain` se necessário |

---

## 6. Plano de Implementação

- [ ] `npm init` + `electron` + `typescript` + `electron-builder`
- [ ] Configurar `main.ts` (Node backend) + `preload.ts` (contextBridge)
- [ ] Definir `ipcMain`/`ipcRenderer` types compartilhados (`shared/ipc-types.ts`)
- [ ] Implementar `UtilityProcess` para adapters (hermes-adapter, codex-adapter, etc.)
- [ ] `electron-builder` config: NSIS installer, code signing (futuro), auto-updater
- [ ] Testar spawn `hermes gateway`, `codex app-server --listen stdio://`, `agy`, `ollama`

---

## 7. Referências

- [Electron Docs - Process Model](https://www.electronjs.org/docs/latest/tutorial/process-model)
- [Electron UtilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)
- [Electron Security Checklist](https://www.electronjs.org/docs/latest/tutorial/security)
- [Tauri v2 Guide](https://tauri.app/v2/guides/)
- [Tauri Sidecar Binaries](https://tauri.app/v2/guides/distribution/sidecar/)
- [tsbindgen](https://github.com/tauri-apps/tsbindgen)

---

## 8. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master |  |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |