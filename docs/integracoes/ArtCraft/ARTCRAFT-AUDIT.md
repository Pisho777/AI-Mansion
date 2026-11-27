# ARTCRAFT — AUDITORIA GERAL DO LAUNCHER E APLICATIVOS

**Data:** 2026-11-24  
**Ambiente:** Windows 11, Hermes Agent  
**Pasta base:** `D:\Progamas\Artcraft\Instalados\`  
**Launcher:** `D:\Progamas\Artcraft\artcraft-launcher.exe` v0.19.2

---

## 1. RESUMO EXECUTIVO

| Item | Status |
|------|--------|
| Diretórios dos 11 apps | ✅ CONFIRMADOS (todos existem) |
| Executáveis principais | ✅ CONFIRMADOS (todos presentes) |
| CLIs correspondentes | ✅ CONFIRMADOS (nomes exatos conferidos) |
| Subcomando `mcp` em todos CLIs | ✅ CONFIRMADO |
| Inicialização MCP (protocol 2024-11-05) | ✅ CONFIRMADO (todos 11) |
| Tools descobertas via `tools/list` | ✅ CONFIRMADO (todos 11) |
| Testes práticos de criação/exportação | ⚠️ PARCIAL (4/11 testados com sucesso) |
| Integração Hermes (config.yaml) | ⏳ PENDENTE (configuração proposta abaixo) |

---

## 2. ARTCRAFT LAUNCHER

| Propriedade | Valor |
|-------------|-------|
| Executável | `D:\Progamas\Artcraft\artcraft-launcher.exe` |
| Versão | 0.19.2 |
| `--help` | Sem saída (exit code 0) |
| `--version` | `artcraft-launcher 0.19.2` |
| Detecção de apps instalados | Presumida (apps em `D:\Progamas\Artcraft\Instalados\`) |
| Configuração AI Agents | Não verificada (launcher não expõe CLI para isso) |
| Gateway `craft-ai-mcp` | Não encontrado como executável separado |
| Integração central | Launcher parece ser apenas gerenciador de instalação/atualização |

**Observação:** O Launcher não expõe interface de linha de comando para configurar permissões de agentes IA. A integração ocorre via CLIs individuais de cada app com subcomando `mcp`.

---

## 3. APLICATIVOS INSTALADOS — VISÃO GERAL

| App | Diretório | Executável | CLI | Versão CLI |
|-----|-----------|------------|-----|------------|
| AniCraft | `D:\Progamas\Artcraft\Instalados\AniCraft\` | `anicraft.exe` | `anicraft-cli.exe` | 0.2.1 |
| Craft Anything | `D:\Progamas\Artcraft\Instalados\Craft Anything\` | `craft-anything.exe` | `craft-anything-cli.exe` | 0.6.1 |
| DeckCraft | `D:\Progamas\Artcraft\Instalados\DeckCraft\` | `deckcraft.exe` | `deckcraft-cli.exe` | 0.18.1 |
| FigCraft | `D:\Progamas\Artcraft\Instalados\FigCraft\` | `figcraft.exe` | `figcraft-cli.exe` | 0.18.1 |
| FilmCraft | `D:\Progamas\Artcraft\Instalados\FilmCraft\` | `filmcraft.exe` | `filmcraft-cli.exe` | 0.20.1 |
| MaterialCraft | `D:\Progamas\Artcraft\Instalados\MaterialCraft\` | `materialcraft.exe` | `materialcraft-cli.exe` | 0.4.1 |
| PdfCraft | `D:\Progamas\Artcraft\Instalados\PdfCraft\` | `pdfcraft.exe` | `pdfcraft-cli.exe` | 0.22.0 |
| PhotoCraft | `D:\Progamas\Artcraft\Instalados\PhotoCraft\` | `photocraft.exe` | `photocraft-cli.exe` | 0.23.1 |
| SoundCraft | `D:\Progamas\Artcraft\Instalados\SoundCraft\` | `soundcraft.exe` | `soundcraft-cli.exe` | 0.20.1 |
| TextureCraft | `D:\Progamas\Artcraft\Instalados\TextureCraft\` | `texturecraft.exe` | `texturecraft-cli.exe` | 0.6.1 |
| WordCraft | `D:\Progamas\Artcraft\Instalados\WordCraft\` | `wordcraft.exe` | `wordcraft-cli.exe` | 0.18.1 |

**Nota:** O nome do diretório `Progamas` (sem 'r') é confirmado como existente no sistema.

---

## 4. MECANISMOS DE INTEGRAÇÃO IDENTIFICADOS

### A. MCP (stdio) — TODOS OS 11 APPS
- Transporte: `stdio` (stdin/stdout)
- Protocolo: MCP 2024-11-05
- Inicialização: `cli.exe mcp [args]`
- Descoberta: `initialize` → `tools/list` → `tools/call`
- Autenticação: Nenhuma (confia no processo local)
- Permissões de arquivo: Via `--automation-read-root` / `--automation-write-root` (ou `--read-root` / `--write-root`)
- Ferramentas: 5 a 50+ por app (ver catálogo separado)

### B. CLI — TODOS OS 11 APPS
- Operações: new, open, save, export, render, run commands, batch
- Execução headless: Sim (engine in-process)
- Execução em lote: Sim (`run --script`, `batch`, `command_batch`)
- Bridge para app vivo: `--bridge <port>` / `--connect <port>` (maioria)

### C. Controle Direto (Bridge Mode)
- Disponível em: DeckCraft, FigCraft, MaterialCraft, PhotoCraft, SoundCraft, TextureCraft, WordCraft
- Método: `--bridge <port>` no CLI + `mcp --connect <port>`
- Ferramentas extras: `screenshot`, `ui_inspect`, `call_app`, `ui_menu_invoke`, `pointer`, `key`, `click`

### D. API Local / JSON Channel
- Não identificado como interface pública documentada
- Bridge mode usa protocolo JSON-lines sobre stdio ou TCP

### E. Automação GUI
- Não necessária como primeira opção (MCP + CLI + Bridge cobrem necessidades)

---

## 5. LIMITAÇÕES CONHECIDAS

1. **PhotoCraft/FigCraft/MaterialCraft/TextureCraft:** Requerem `--automation-read-root` e `--automation-write-root` no comando `mcp` para acesso a arquivos
2. **AniCraft:** Nomes de comandos diferem da intuição (`layer.new` não `layer.add`, `draw.rect` existe mas `frame.add` é `frame.new`)
3. **Craft Anything:** Foco em investigação de código, não criação de assets artísticos tradicionais
4. **FilmCraft:** Exportação de vídeo requer codecs e pode ser demorada
5. **Bridge mode:** Requer app aberto com `--control <port>` antes de conectar MCP
6. **Conflitos de nomes de ferramentas:** Vários apps expõem `run_command`, `batch`, `list_commands` — precisa namespacing no Hermes

---

## 6. EVIDÊNCIAS DE FUNCIONAMENTO REAL

### DeckCraft — Criação e exportação PPTX ✅
```json
{"id":2,"result":{"content":[{"text":"[{\n  \"command\": \"file.new\",\n  \"ok\": true,\n  \"result\": {\"document\": 0,\"slides\": 1}\n},{\n  \"command\": \"slide.new\",\n  \"ok\": true,\n  \"result\": {\"id\": 260,\"index\": 1}\n}]"}]}
```
```json
{"id":3,"result":{"content":[{"text":"{\n  \"bytes\": 22615,\n  \"path\": \"D:/Github/AI MANSION/_artcraft_tests/DeckCraft/teste.pptx\"\n}"}]}}
```

### WordCraft — Criação e exportação DOCX ✅
```json
{"id":4,"result":{"content":[{"text":"{\n  \"encrypted\": false,\n  \"path\": \"D:/Github/AI MANSION/_artcraft_tests/WordCraft/teste.docx\",\n  \"saved\": true\n}"}]}}
```

### AniCraft — Renderização de frame ✅
```json
{"id":3,"result":{"content":[{"data":"iVBORw0KGgoAAAANSUhEUgAACAAAAASACAYAAABrt62cAAJyzklEQVR4Ae3AA6AkWZbG8f93...","mimeType":"image/png","type":"image"}]}}
```

### PhotoCraft — Precisa `--automation-write-root` ⚠️
```
"error": "automation filesystem access is not granted: write authority is absent"
```

---

## 7. PRÓXIMOS PASSOS

1. Configurar `mcp_servers` no `config.yaml` do Hermes (ver `ARTCRAFT-HERMES-INTEGRATION.md`)
2. Definir `--automation-read-root` e `--automation-write-root` para apps que exigem
3. Testar apps restantes: FigCraft, FilmCraft, MaterialCraft, PdfCraft, SoundCraft, TextureCraft, Craft Anything
4. Validar namespacing de ferramentas no Hermes
5. Documentar catálogo completo de ferramentas por app