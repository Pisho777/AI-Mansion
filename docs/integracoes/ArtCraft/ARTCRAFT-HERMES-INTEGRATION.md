# ARTCRAFT — INTEGRAÇÃO COM HERMES

**Data:** 2026-11-24  
**Configuração atual:** `F:/Hermes/config.yaml`  
**Perfil ativo:** `Home1`  
**Modelo:** LM Studio (Gemma) @ `http://127.0.0.1:1234/v1`

---

## 1. ESTRUTURA ATUAL DE MCP NO HERMES

O `config.yaml` já possui seção `mcp_servers` com 3 servidores configurados:

```yaml
mcp_servers:
  blender:
    command: 'C:\Users\higor\AppData\Local\Microsoft\WinGet\Packages\astral-sh.uv_Microsoft.Winget.Source_8wekyb3d8bbwe\uvx.exe'
    args:
      - mcp-for-blender
    env:
      BLENDER_EXECUTABLE: 'C:\Program Files\Blender Foundation\Blender 4.2\blender.exe'

  godot:
    command: 'C:\Program Files\nodejs\npx.cmd'
    args:
      - -y
      - '@satelliteoflove/godot-mcp'
    env:
      GODOT_PROJECT_ROOT: 'D:\Projetos\Godot Project\rpg-work'
      GODOT_BIN: 'C:\Users\higor\AppData\Local\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\Godot_v4.7.2-stable_win64.exe'

  chrome-devtools-win:
    command: 'C:\Program Files\nodejs\npx.cmd'
    args:
      - -y
      - chrome-devtools-mcp@latest
      - --autoConnect
    connect_timeout: 120
    timeout: 300
```

**Observações:**
- Hermes suporta servidores `stdio` (command + args)
- Variáveis de ambiente via `env:`
- Timeouts configuráveis (`connect_timeout`, `timeout`)
- Servidores iniciados automaticamente pelo Hermes

---

## 2. CONFIGURAÇÃO PROPOSTA PARA ARTCRAFT

### Princípios:
1. **Preservar configurações existentes** — apenas adicionar
2. **Isolar roots de leitura/escrita** — `D:/Github/AI MANSION/_artcraft_tests`
3. **Namespacing implícito** — Cada servidor MCP expõe tools com nomes próprios; conflitos resolvidos pelo Hermes via prefixo do servidor
4. **Reversível** — Remover entradas restaura estado anterior

### Entradas a adicionar em `mcp_servers:`

```yaml
mcp_servers:
  # ... existentes (blender, godot, chrome-devtools-win) ...

  # --- ArtCraft Suite ---
  artcraft-anicraft:
    command: 'D:/Progamas/Artcraft/Instalados/AniCraft/anicraft-cli.exe'
    args:
      - mcp
      - --sample
    # Opcional: para arquivo real, substituir --sample por caminho do .anicraft

  artcraft-deckcraft:
    command: 'D:/Progamas/Artcraft/Instalados/DeckCraft/deckcraft-cli.exe'
    args:
      - mcp

  artcraft-wordcraft:
    command: 'D:/Progamas/Artcraft/Instalados/WordCraft/wordcraft-cli.exe'
    args:
      - mcp

  artcraft-photocraft:
    command: 'D:/Progamas/Artcraft/Instalados/PhotoCraft/photocraft-cli.exe'
    args:
      - mcp
      - --automation-read-root
      - "D:/Github/AI MANSION/_artcraft_tests"
      - --automation-write-root
      - "D:/Github/AI MANSION/_artcraft_tests"

  artcraft-figcraft:
    command: 'D:/Progamas/Artcraft/Instalados/FigCraft/figcraft-cli.exe'
    args:
      - mcp
      - --automation-read-root
      - "D:/Github/AI MANSION/_artcraft_tests"
      - --automation-write-root
      - "D:/Github/AI MANSION/_artcraft_tests"

  artcraft-materialcraft:
    command: 'D:/Progamas/Artcraft/Instalados/MaterialCraft/materialcraft-cli.exe'
    args:
      - mcp
      - --read-root
      - "D:/Github/AI MANSION/_artcraft_tests"
      - --write-root
      - "D:/Github/AI MANSION/_artcraft_tests"

  artcraft-texturecraft:
    command: 'D:/Progamas/Artcraft/Instalados/TextureCraft/texturecraft-cli.exe'
    args:
      - mcp
      - --read-root
      - "D:/Github/AI MANSION/_artcraft_tests"
      - --write-root
      - "D:/Github/AI MANSION/_artcraft_tests"

  artcraft-soundcraft:
    command: 'D:/Progamas/Artcraft/Instalados/SoundCraft/soundcraft-cli.exe'
    args:
      - mcp
      - --automation-read-root
      - "D:/Github/AI MANSION/_artcraft_tests"
      - --automation-write-root
      - "D:/Github/AI MANSION/_artcraft_tests"

  artcraft-filmcraft:
    command: 'D:/Progamas/Artcraft/Instalados/FilmCraft/filmcraft-cli.exe'
    args:
      - mcp
      - --automation-read-root
      - "D:/Github/AI MANSION/_artcraft_tests"
      - --automation-write-root
      - "D:/Github/AI MANSION/_artcraft_tests"

  artcraft-pdfcraft:
    command: 'D:/Progamas/Artcraft/Instalados/PdfCraft/pdfcraft-cli.exe'
    args:
      - mcp
      - --root
      - "D:/Github/AI MANSION/_artcraft_tests"
      - --compact

  artcraft-craft-anything:
    command: 'D:/Progamas/Artcraft/Instalados/Craft Anything/craft-anything-cli.exe'
    args:
      - mcp
```

---

## 3. BACKUP E APLICAÇÃO

### Backup atual:
```bash
cp F:/Hermes/config.yaml F:/Hermes/config.yaml.backup-artcraft-$(date +%Y%m%d-%H%M%S)
```

### Aplicação:
1. Editar `F:/Hermes/config.yaml`
2. Inserir bloco `artcraft-*` dentro de `mcp_servers:`
3. Reiniciar Hermes (ou recarregar config se suportado)

### Validação pós-aplicação:
- Verificar logs: `F:/Hermes/logs/mcp-stderr.log`
- No chat Hermes, ferramentas aparecerão com prefixo do servidor (ex: `artcraft-deckcraft.run_command`)

---

## 4. CONFLITOS DE NOMES DE FERRAMENTAS

| Tool | Apps que expõem | Resolução no Hermes |
|------|-----------------|---------------------|
| `run_command` / `execute` | DeckCraft, FigCraft, SoundCraft, WordCraft | Prefixo do servidor: `artcraft-deckcraft.run_command` |
| `batch` / `command_batch` | DeckCraft, FigCraft, MaterialCraft, PhotoCraft, SoundCraft, TextureCraft, WordCraft | Prefixo do servidor |
| `list_commands` / `command_list` | DeckCraft, FigCraft, MaterialCraft, PhotoCraft, SoundCraft, TextureCraft, WordCraft | Prefixo do servidor |
| `export` / `doc_export` | DeckCraft, FigCraft, FilmCraft, MaterialCraft, PhotoCraft, TextureCraft, WordCraft | Prefixo do servidor |
| `inspect_document` / `session_inspect` | DeckCraft, WordCraft, MaterialCraft, TextureCraft | Prefixo do servidor |

**O Hermes adiciona automaticamente o nome do servidor como prefixo** (ex: `artcraft-deckcraft.run_command`), evitando conflitos.

---

## 5. PERMISSÕES E SEGURANÇA

### Roots configurados:
- **Leitura:** `D:/Github/AI MANSION/_artcraft_tests` (e subpastas por app)
- **Escrita:** `D:/Github/AI MANSION/_artcraft_tests` (e subpastas por app)

### NÃO concedido:
- ❌ Acesso a `D:/` ou `C:/` raiz
- ❌ Diretórios do Windows (`C:/Windows`, `C:/Program Files`, etc.)
- ❌ Diretórios do Hermes (`F:/Hermes`, profiles, configs)
- ❌ Projetos existentes (`D:/Gestbaby`, `D:/Github/Re-zero`, etc.)

### Isolamento por app (recomendado):
Cada app pode ter subpasta dedicada:
```
D:/Github/AI MANSION/_artcraft_tests/
├── AniCraft/
├── DeckCraft/
├── FigCraft/
├── FilmCraft/
├── MaterialCraft/
├── PdfCraft/
├── PhotoCraft/
├── SoundCraft/
├── TextureCraft/
├── WordCraft/
└── Craft Anything/
```

Isso evita que um app sobrescreva arquivos de outro.

---

## 6. TESTE DE VALIDAÇÃO PÓS-CONFIGURAÇÃO

Após reiniciar Hermes, testar no chat:

```
# Testar DeckCraft
Use artcraft-deckcraft.run_command com command="file.new" params={"theme":"DeckCraft"}

# Testar WordCraft
Use artcraft-wordcraft.new_document com template="blank"
Use artcraft-wordcraft.type_text com text="Teste Hermes"
Use artcraft-wordcraft.save_document com path="D:/Github/AI MANSION/_artcraft_tests/WordCraft/hermes-teste.docx"

# Testar AniCraft
Use artcraft-anicraft.anicraft_render com frame=0 scale=1
```

---

## 7. ROLLBACK

Se houver problemas:
```bash
# Restaurar backup
cp F:/Hermes/config.yaml.backup-artcraft-YYYYMMDD-HHMMSS F:/Hermes/config.yaml
# Reiniciar Hermes
```

---

## 8. PRÓXIMOS PASSOS

1. ✅ Aplicar configuração proposta
2. ✅ Reiniciar Hermes
3. ✅ Validar descoberta de ferramentas (devem aparecer 11 novos servidores)
4. ✅ Testar criação/exportação em cada app via chat Hermes
5. ✅ Documentar ferramentas descobertas por servidor (ver `ARTCRAFT-TOOLS-CATALOG.md`)
6. ✅ Ajustar roots se necessário (expandir para pastas de projetos reais quando autorizado)