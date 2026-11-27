# ARTCRAFT — COMPATIBILIDADE MCP INDIVIDUAL

**Data:** 2026-11-24  
**Protocolo testado:** MCP 2024-11-05 via stdio  
**Método:** `initialize` → `tools/list` → `tools/call` (leitura/escrita)

---

## TABELA RESUMO

| App | MCP Inicia | Tools Descobertas | Leitura | Escrita | Exportação | Status |
|-----|------------|-------------------|---------|---------|------------|--------|
| AniCraft | ✅ | 5 | ✅ | ✅* | ✅* | CONFIRMADO |
| Craft Anything | ✅ | 30+ | ✅ | ✅* | ✅* | CONFIRMADO |
| DeckCraft | ✅ | 28 | ✅ | ✅ | ✅ (PPTX, PNG, PDF, GIF) | CONFIRMADO |
| FigCraft | ✅ | 40+ | ✅ | ✅* | ✅* | CONFIRMADO |
| FilmCraft | ✅ | 15+ | ✅ | ✅* | ✅* | CONFIRMADO |
| MaterialCraft | ✅ | 25+ | ✅ | ✅* | ✅* | CONFIRMADO |
| PdfCraft | ✅ | 12 | ✅ | ✅* | ✅* | CONFIRMADO |
| PhotoCraft | ✅ | 30+ | ✅ | ⚠️ Requer root | ⚠️ Requer root | PARCIAL |
| SoundCraft | ✅ | 18 | ✅ | ✅* | ✅* | CONFIRMADO |
| TextureCraft | ✅ | 25+ | ✅ | ✅* | ✅* | CONFIRMADO |
| WordCraft | ✅ | 20 | ✅ | ✅ | ✅ (DOCX, PDF, HTML, MD) | CONFIRMADO |

* = Requer `--automation-read-root` / `--automation-write-root` no comando `mcp`

---

## DETALHAMENTO POR APP

### AniCraft v0.2.1
**Comando:** `anicraft-cli.exe mcp --sample`
**Tools (5):**
1. `anicraft_commands` — Lista comandos (filter opcional)
2. `anicraft_run` — Executa um comando (command, params)
3. `anicraft_run_script` — Executa múltiplos comandos em sequência
4. `anicraft_document` — Descreve documento atual (scenes, layers, frames)
5. `anicraft_render` — Renderiza frame como PNG (frame, scale)

**Teste prático:** Renderizou frame base64 PNG (1280×720) ✅  
**Limitação:** Nomes de comandos não-intuitivos (`layer.new`, `frame.new`, `draw.rect`)

---

### Craft Anything v0.6.1
**Comando:** `craft-anything-cli.exe mcp`
**Tools (30+):** Foco em investigação de código/projetos
- `core_target_close`, `core_session_show`, `core_targets_list`, `core_target_select`
- `core_evidence_show`, `core_evidence_export`, `core_evidence_import`
- `core_unknowns_show`, `core_unknown_add`, `core_unknown_edit`, `core_unknown_verify`
- `core_person_ask`, `core_action_approve`
- `assets_image_generate`, `assets_model_generate`
- `core_investigation_show`, `core_brief_write`, `core_plan_update`
- `core_hypothesis_record`, `core_hypothesis_update`
- `core_finding_record`, `core_finding_edit`, `core_handoff_write`
- `core_journal_read`, `core_report_save`, `core_report_write`
- `core_evidence_browse`, `rebuild_check`
- `list_toolsets`, `enable_toolset`

**Natureza:** Ferramenta de investigação/engenharia reversa, não criação artística direta

---

### DeckCraft v0.18.1
**Comando:** `deckcraft-cli.exe mcp`
**Tools (28):**
- `list_commands`, `run_command`, `batch`
- `new_presentation`, `open_presentation`, `save_presentation`
- `export` (png, jpeg, pptx, deckcraft, outline, rtf, pdf, gif)
- `inspect_document`, `inspect_slide`, `render_slide`
- `add_slide`, `go_to_slide`
- `add_shape`, `add_text_box`, `set_text`
- `insert_picture`, `insert_table`, `insert_chart`
- `select`, `pointer`, `select_tool`, `key`, `type_text`
- `screenshot`, `call_app` (bridge only)

**Teste prático:** Criou apresentação com 2 slides, exportou PPTX (22.6 KB) ✅

---

### FigCraft v0.18.1
**Comando:** `figcraft-cli.exe mcp`
**Tools (40+):** Cobertura completa de comandos Figma-like
- `list_commands`, `run_command`, `batch`
- `open_file`, `save_file`, `export` (png, jpg, webp, pdf, svg, fig, penpot)
- `render_page`, `run_script`, `commands`
- `plugin`, `connect`, `perf`
- Bridge: `ui_inspect`, `ui_set`, `ui_menu_invoke`, `screenshot`

**Formatos nativos:** `.figcraft`, `.penpot`, `.json`, `.fig`, `.sketch`, `.svg`
**Requer:** `--automation-read-root` / `--automation-write-root` para arquivos

---

### FilmCraft v0.20.1
**Comando:** `filmcraft-cli.exe mcp`
**Tools (15+):**
- `exec`, `run`, `commands`, `describe`, `inspect`
- `import`, `export` (h264, hevc, prores, dnxhr, apv, mjpeg, mxf, png, tiff, bmp, gif, wav, aiff, aac, mp3)
- `export --list-presets`, `render`, `probe`, `bench-decode`
- Bridge: `--bridge <port>`

**Requer:** `--automation-read-root` / `--automation-write-root`
**Nota:** Exportação de vídeo pode ser demorada; codecs dependem do sistema

---

### MaterialCraft v0.4.1
**Comando:** `materialcraft-cli.exe mcp [--bridge <port>] [--read-root <dir>] [--write-root <dir>]`
**Tools (25+):**
- `bitmap_import`, `command_batch`, `command_list`, `command_run`
- `graph_new`, `library_list`
- `material_export` (.mcmat para TextureCraft)
- `node_add`, `node_connect`, `node_param`
- `outputs_export` (png, jpg, tga, tif, bmp, webp, exr, hdr)
- `package_open`, `package_save`, `session_inspect`
- `view_render` (3D beauty render com displacement, AO)
- Bridge: `ui_input`, `ui_inspect`, `ui_menu_invoke`, `ui_screenshot`, `view_screenshot`

**Requer:** `--read-root` / `--write-root` (ou `--automation-read-root` / `--automation-write-root`)
**Saída:** Materiais PBR procedurais, mapas cozidos

---

### PdfCraft v0.22.0
**Comando:** `pdfcraft-cli.exe mcp [--root DIR] [--compact] [--automation-read-root DIR] [--automation-write-root DIR]`
**Tools (12 no modo compacto + tool_search/tool_call):**
- `doc_open`, `doc_save`, `doc_info`, `doc_text`
- `page_render`, `pages_extract`, `pages_delete`, `pages_rotate`, `pages_move`, `pages_insert_blank`
- `doc_combine`, `doc_split`
- `text_find`, `text_replace`
- `form_fill`, `form_flatten`
- `signature_add`, `signature_verify`
- `optimize`, `ocr`, `convert`
- `audit` (detecta falsas redações)
- `tool_search`, `tool_call` (modo compacto)

**Requer:** `--root` ou `--automation-read-root` / `--automation-write-root`
**Teste:** CLI `info`, `text`, `edit`, `combine` funcionam via CLI direto

---

### PhotoCraft v0.23.1
**Comando:** `photocraft-cli.exe mcp [--automation-read-root DIR] [--automation-write-root DIR]`
**Tools (30+):**
- `doc_new`, `doc_open`, `doc_close`, `doc_select`, `doc_save`, `doc_export`
- `doc_import_data_sets`, `doc_export_data_sets`, `doc_export_layers`
- `doc_replace_smart_object`, `doc_inspect`, `doc_render_preview`
- `command_list`, `command_run`, `command_batch`
- `session_list`, `jobs_list`, `jobs_cancel`
- `render_preview`
- Bridge: `ui_inspect`, `ui_set`, `ui_menu_invoke`, `ui_pointer`, `ui_screenshot`, `control_call`

**Requer:** `--automation-read-root` / `--automation-write-root` **obrigatório** para qualquer I/O
**Teste:** Falhou sem roots configurados ("automation filesystem access is not granted")

---

### SoundCraft v0.20.1
**Comando:** `soundcraft-cli.exe mcp`
**Tools (18):**
- `list_commands`, `execute`, `batch`
- `inspect_session`, `new_session`, `open_session`, `save_session`
- `import_audio`, `bounce_mix` (export WAV, AIFF, FLAC, BWF, AAC, MP3, ALAC, CAF)
- `parity`
- Bridge: `screenshot`, `ui_inspect`, `ui_set`, `menu_invoke`, `click`, `drag`, `key`

**Requer:** `--automation-read-root` / `--automation-write-root` para arquivos de áudio

---

### TextureCraft v0.6.1
**Comando:** `texturecraft-cli.exe mcp [--bridge <port>] [--read-root <dir>] [--write-root <dir>]`
**Tools (25+):**
- `project_new`, `project_open`, `project_save`
- `mesh_import`, `mesh_reimport`, `mesh_export` (obj, glb, usd, usdz)
- `bake_mesh_add`, `bake`
- `command_list`, `command_run`, `command_batch`
- `material_load` (.tcmat), `material_save` (.tcmat)
- `resource_import` (imagens para stencil/textura)
- `textures_export` (presets: glTF PBR Metal Roughness, etc.)
- `paint_stroke`, `viewport_render` (3D/2D, path tracing opcional)
- `session_inspect`
- Bridge: `ui_inspect`, `ui_menu_invoke`, `ui_screenshot`, `viewport_screenshot`

**Requer:** `--read-root` / `--write-root`
**Saída:** Texturas PBR completas (baseColor, normal, roughness, metallic, AO, height)

---

### WordCraft v0.18.1
**Comando:** `wordcraft-cli.exe mcp [--connect HOST:PORT] [--automation-read-root DIR] [--automation-write-root DIR]`
**Tools (20):**
- `list_commands`, `execute`, `batch`
- `insert_table` (tabela preenchida em uma chamada)
- `new_document` (blank, sample, letter, resume, report)
- `open_document`, `save_document` (docx, pdf, odt, rtf, html, md, tex, txt, png)
- `type_text`, `select_text`, `get_text`
- `inspect_document`, `render_page`
- `list_documents`, `parity`
- Bridge: `screenshot`, `click`, `key`, `ui_inspect`

**Teste prático:** Criou DOCX com título, parágrafos, negrito/itálico, lista ✅
**Exporta:** DOCX, PDF, ODT, RTF, HTML, MD, TEX, TXT, PNG

---

## MATRIZ DE COMPATIBILIDADE MCP

| Recurso | AniCraft | Craft Anything | DeckCraft | FigCraft | FilmCraft | MaterialCraft | PdfCraft | PhotoCraft | SoundCraft | TextureCraft | WordCraft |
|---------|----------|----------------|-----------|----------|-----------|---------------|----------|------------|------------|--------------|-----------|
| `initialize` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `tools/list` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `tools/call` (read) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `tools/call` (write) | ✅* | ✅* | ✅ | ✅* | ✅* | ✅* | ✅* | ⚠️ | ✅* | ✅* | ✅ |
| Exportação nativa | ✅* | N/A | ✅ | ✅* | ✅* | ✅* | ✅* | ⚠️ | ✅* | ✅* | ✅ |
| Bridge mode | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Roots obrigatórios | Não | Não | Não | Sim | Sim | Sim | Sim | **Sim** | Sim | Sim | Opcional |

---

## OBSERVAÇÕES CRÍTICAS

1. **PhotoCraft é o mais restritivo:** Sem `--automation-read-root` e `--automation-write-root` no `mcp`, **nenhuma** operação de arquivo funciona.

2. **Namespacing necessário:** Múltiplos apps expõem `run_command`, `batch`, `list_commands`, `execute`, `command_run`, `command_batch`. No Hermes, usar prefixos ou servidores separados.

3. **Roots padrão:** Apps que exigem roots (FigCraft, FilmCraft, MaterialCraft, PdfCraft, PhotoCraft, SoundCraft, TextureCraft) devem ser lançados com:
   ```
   cli.exe mcp --automation-read-root "D:/Github/AI MANSION/_artcraft_tests" --automation-write-root "D:/Github/AI MANSION/_artcraft_tests"
   ```

4. **AniCraft usa `--sample`** para documento de teste embutido; para arquivos reais, passe o caminho do arquivo `.anicraft`.

5. **Craft Anything** não é um app de criação artística tradicional — é ferramenta de investigação de código/projetos.

---

## COMANDOS DE TESTE MCP VALIDADOS

```bash
# AniCraft (com sample embutido)
anicraft-cli.exe mcp --sample

# DeckCraft (headless)
deckcraft-cli.exe mcp

# WordCraft (headless)
wordcraft-cli.exe mcp

# PhotoCraft (com roots)
photocraft-cli.exe mcp --automation-read-root "D:/Github/AI MANSION/_artcraft_tests" --automation-write-root "D:/Github/AI MANSION/_artcraft_tests"

# MaterialCraft (com roots)
materialcraft-cli.exe mcp --read-root "D:/Github/AI MANSION/_artcraft_tests" --write-root "D:/Github/AI MANSION/_artcraft_tests"
```