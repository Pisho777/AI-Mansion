# ARTCRAFT — CATÁLOGO DE FERRAMENTAS DESCOBERTAS POR APLICATIVO

**Data:** 2026-11-24  
**Fonte:** `tools/list` via MCP 2024-11-05 (stdio)  
**Total de ferramentas:** ~250+ entre todos os 11 apps

---

## ANICRAFT v0.2.1 (5 tools)

| Tool | Descrição | Parâmetros |
|------|-----------|------------|
| `anicraft_commands` | Lista comandos disponíveis (filter opcional) | `filter?: string` |
| `anicraft_run` | Executa um comando | `command: string`, `params?: object` |
| `anicraft_run_script` | Executa múltiplos comandos em sequência | `steps: Array<{command, params}>` |
| `anicraft_document` | Descreve documento atual (scenes, layers, frames, selection) | — |
| `anicraft_render` | Renderiza frame como PNG | `frame?: int (0-based)`, `scale?: number (0-4)` |

**Comandos de engine descobertos via `anicraft_commands`:** `layer.new`, `layer.new_folder`, `layer.delete`, `layer.rename`, `layer.toggle_visible`, `layer.toggle_lock`, `layer.select`, `layer.move_up`, `layer.move_down`, `layer.toggle_mask`, `layer.set_type`, `layer.add_motion_guide`, `layer.set_depth`, `layer.toggle_mute`, `layer.set_volume`, `frame.new`, `frame.delete`, `frame.copy`, `frame.paste`, `draw.rect`, `draw.ellipse`, `draw.line`, `draw.pencil`, `fill`, `transform`, `edit.undo`, `edit.redo`, `file.save`, `file.export.gif`, `file.export.png`, `file.export.seq`

---

## CRAFT ANYTHING v0.6.1 (30+ tools)

**Foco:** Investigação de código/projetos, não criação artística

| Categoria | Tools |
|-----------|-------|
| Sessão/Target | `core_target_close`, `core_session_show`, `core_targets_list`, `core_target_select` |
| Evidências | `core_evidence_show`, `core_evidence_export`, `core_evidence_import` |
| Perguntas abertas | `core_unknowns_show`, `core_unknown_add`, `core_unknown_edit`, `core_unknown_verify` |
| Interação humana | `core_person_ask`, `core_action_approve` |
| Assets (IA) | `assets_image_generate`, `assets_model_generate` |
| Investigação | `core_investigation_show`, `core_brief_write`, `core_plan_update`, `core_hypothesis_record`, `core_hypothesis_update`, `core_finding_record`, `core_finding_edit`, `core_handoff_write` |
| Jornal/Relatórios | `core_journal_read`, `core_report_save`, `core_report_write`, `core_evidence_browse` |
| Rebuild | `rebuild_check` |
| Toolsets | `list_toolsets`, `enable_toolset` |

---

## DECKCRAFT v0.18.1 (28 tools)

| Tool | Descrição | Parâmetros principais |
|------|-----------|----------------------|
| `list_commands` | Lista todos os comandos (filter opcional) | `filter?: string` |
| `run_command` | Executa comando por id | `command: string`, `params?: object` |
| `batch` | Executa múltiplos comandos | `commands: Array<{command, params}>`, `keepGoing?: bool` |
| `new_presentation` | Nova apresentação | `theme?: string`, `blank?: bool` |
| `open_presentation` | Abre .deckcraft ou .pptx | `path: string` |
| `save_presentation` | Salva apresentação | `path?: string` |
| `export` | Exporta slides | `path: string`, `format?: enum(png,jpeg,pptx,deckcraft,outline,rtf,pdf,gif)`, `all?: bool`, `slide?: int`, `slides?: int[]`, `dpi?: number`, `scale?: number`, `width?: int|string`, `secondsPerSlide?: number`, `loop?: bool` |
| `inspect_document` | Inspeciona apresentação completa | — |
| `inspect_slide` | Inspeciona slide específico | `index?: int` |
| `render_slide` | Renderiza slide como PNG | `slide?: int`, `scale?: number`, `edit?: bool` |
| `add_slide` | Adiciona slide | `layout?: string`, `title?: string`, `body?: string` |
| `go_to_slide` | Define slide atual | `index: int` |
| `add_shape` | Insere forma pré-definida | `preset: string`, `x: number`, `y: number`, `w: number`, `h: number`, `fill?: string`, `line?: string`, `text?: string` |
| `add_text_box` | Insere caixa de texto | `x: number`, `y: number`, `w: number`, `text: string`, `h?: number`, `size?: number`, `color?: string`, `align?: string` |
| `set_text` | Substitui texto de forma | `id: int`, `text: string` |
| `insert_picture` | Insere imagem | `path?: string`, `data?: string (base64)`, `name?: string`, `x?: number`, `y?: number`, `w?: number`, `h?: number` |
| `insert_table` | Insere tabela | `rows: int`, `cols: int`, `x?: number`, `y?: number`, `w?: number`, `h?: number`, `data?: string[][]` |
| `insert_chart` | Insere gráfico | `type: string`, `categories: string[]`, `series: Array<{name, values: number[]}>`, `title?: string`, `x?: number`, `y?: number`, `w?: number`, `h?: number` |
| `select` | Seleciona formas por id | `ids: int[]` |
| `pointer` | Gestos de ponteiro (bridge-like) | `events: Array<{kind, x, y, mods?}>`, `mods?: object` |
| `select_tool` | Seleciona ferramenta ativa | `tool: string`, `preset?: string` |
| `key` | Pressiona tecla | `key: string`, `mods?: object` |
| `type_text` | Digita texto na seleção | `text: string` |
| `screenshot` | Screenshot da janela (bridge only) | — |
| `call_app` | Chama método do canal de controle (bridge only) | `method: string`, `params?: object` |

---

## FIGCRAFT v0.18.1 (40+ tools)

| Tool | Descrição |
|------|-----------|
| `list_commands` | Lista comandos (filter opcional) |
| `run_command` | Executa comando (command, params, document?) |
| `batch` | Executa múltiplos comandos como um passo (commands[], onError, document?) |
| `open_file` | Abre arquivo (.figcraft, .penpot, .json, .fig, .sketch, .svg, .png, .jpg, .webp, .gif, .bmp) |
| `save_file` | Salva arquivo (formato pela extensão) |
| `export` | Exporta frames/layers (format, scale, etc.) |
| `render_page` | Renderiza página inteira como PNG/JPG/WebP |
| `run_script` | Executa script JSON-lines headless |
| `commands` | Lista todos os comandos com detalhes |
| `plugin` | Publica plugins |
| `connect` | Code Connect (component mappings) |
| `perf` | Benchmark de paths quentes |
| `ui_inspect` | Estado UI do app (bridge) |
| `ui_set` | Altera estado UI (bridge) |
| `ui_menu_invoke` | Invoca menu item (bridge) |
| `screenshot` | Screenshot janela (bridge) |

**Requer roots:** `--automation-read-root` / `--automation-write-root` para I/O de arquivos

---

## FILMCRAFT v0.20.1 (15+ tools)

| Tool | Descrição |
|------|-----------|
| `exec` | Executa um comando (id, params) |
| `run` | Executa script JSON-lines (um por linha) |
| `commands` | Lista comandos (filter opcional, --json) |
| `describe` | Detalha um comando (menu, shortcut, params, enabled) |
| `inspect` | Árvore do projeto ou sequence ativo |
| `import` | Importa mídia para o projeto |
| `export` | Exporta sequence ativo (preset, format, range, scale, quality, --no-audio, --queue, --allow-offline) |
| `export --list-presets` | Lista presets de exportação |
| `render` | Renderiza frame do Program para PNG |
| `probe` | Info de mídia (MXF, Ogg, BWF details) |
| `bench-decode` | Benchmark de decode |
| `mcp` | Servidor MCP (headless ou --bridge) |

**Formatos de export:** h264, hevc, prores, dnxhr, apv, mjpeg, mxf-op1a, mxf-opatom, png, tiff, bmp, gif, wav, aiff, aac, mp3

---

## MATERIALCRAFT v0.4.1 (25+ tools)

| Tool | Descrição |
|------|-----------|
| `bitmap_import` | Importa imagem como recurso bitmap |
| `command_batch` | Executa comandos em sequência |
| `command_list` | Lista comandos do engine |
| `command_run` | Executa comando do engine |
| `graph_new` | Novo graph (template: empty, pbr, atomics) |
| `library_list` | Lista node library (filter, category) |
| `material_export` | Exporta .mcmat (cozido, para TextureCraft) |
| `node_add` | Adiciona node ao graph |
| `node_connect` | Conecta output→input |
| `node_param` | Define parâmetro de node |
| `outputs_export` | Exporta todos outputs (png, jpg, tga, tif, bmp, webp, exr, hdr) |
| `package_open` | Abre .sbs ou .mcraft |
| `package_save` | Salva pacote |
| `session_inspect` | Inspeciona sessão completa |
| `view_render` | Render 3D (rounded_cube, sphere, material_ball, etc.) ou 2D |
| Bridge: `ui_input`, `ui_inspect`, `ui_menu_invoke`, `ui_screenshot`, `view_screenshot` |

**Requer roots:** `--read-root` / `--write-root` (ou `--automation-read-root` / `--automation-write-root`)

---

## PDFCRAFT v0.22.0 (12 tools + tool_search/tool_call no modo compacto)

| Tool | Descrição |
|------|-----------|
| `doc_open` | Abre PDF |
| `doc_save` | Salva PDF |
| `doc_info` | Info do documento |
| `doc_text` | Extrai texto |
| `page_render` | Renderiza página como imagem |
| `pages_extract` | Extrai páginas |
| `pages_delete` | Deleta páginas |
| `pages_rotate` | Rotaciona páginas |
| `pages_move` | Move páginas |
| `pages_insert_blank` | Insere página em branco |
| `doc_combine` | Combina PDFs |
| `doc_split` | Divide PDF |
| `text_find` | Busca texto |
| `text_replace` | Substitui texto |
| `form_fill` | Preenche formulário |
| `form_flatten` | Achata formulário |
| `signature_add` | Adiciona assinatura |
| `signature_verify` | Verifica assinatura |
| `optimize` | Otimiza PDF |
| `ocr` | OCR |
| `convert` | Converte formatos |
| `audit` | Detecta falsas redações |
| `tool_search` | Busca tools (modo compacto) |
| `tool_call` | Chama tool por nome (modo compacto) |

**Modo compacto:** `--compact` expõe conjunto core + `tool_search`/`tool_call`  
**Roots:** `--root` ou `--automation-read-root` / `--automation-write-root`

---

## PHOTOCRAFT v0.23.1 (30+ tools)

| Tool | Descrição |
|------|-----------|
| `doc_new` | Novo documento (width, height, mode, depth, background, name) |
| `doc_open` | Abre arquivo (path, approve_high_memory) |
| `doc_close` | Fecha documento (index?) |
| `doc_select` | Seleciona documento ativo (index) |
| `doc_save` | Salva (.pcraft nativo ou exporta por extensão) |
| `doc_export` | Exporta para outro formato (path, format, quality, etc.) |
| `doc_import_data_sets` | Importa CSV de data sets |
| `doc_export_data_sets` | Exporta data sets |
| `doc_export_layers` | Exporta layers como arquivos |
| `doc_replace_smart_object` | Substitui conteúdo de Smart Object |
| `doc_inspect` | Estado do documento (layer tree, history, selection) |
| `doc_render_preview` | Render preview PNG (max_side, index?) |
| `command_list` | Lista comandos do engine (enabled_only, filter) |
| `command_run` | Executa comando do engine (id, params, wait?) |
| `command_batch` | Executa múltiplos comandos (steps[], stop_on_error?) |
| `session_list` | Lista documentos abertos |
| `jobs_list` | Lista jobs em background |
| `jobs_cancel` | Cancela job |
| `render_preview` | Render preview (alias de doc_render_preview) |
| Bridge: `ui_inspect`, `ui_set`, `ui_menu_invoke`, `ui_pointer`, `ui_screenshot`, `control_call` |

**REQUER roots obrigatórios:** `--automation-read-root` / `--automation-write-root`

---

## SOUNDCRAFT v0.20.1 (18 tools)

| Tool | Descrição |
|------|-----------|
| `list_commands` | Lista comandos (filter) |
| `execute` | Executa comando (command, params) |
| `batch` | Executa até 1000 comandos (calls[], keep_going?) |
| `inspect_session` | Sessão completa (tracks, busses, markers, groups, selection, transport) |
| `new_session` | Nova sessão (name, sample_rate, template: blank|demo) |
| `open_session` | Abre .scraft (path) |
| `save_session` | Salva sessão (path?, replace?) |
| `import_audio` | Importa áudio (path, track?, at?) |
| `bounce_mix` | Exporta mix (path, format: wav|aiff|flac|bwf|aac|mp3|alac|caf, bit_depth, normalize, start, end) |
| `parity` | Relatório de paridade |
| Bridge: `screenshot`, `ui_inspect`, `ui_set`, `menu_invoke`, `click`, `drag`, `key` |

**Roots:** `--automation-read-root` / `--automation-write-root` para arquivos de áudio

---

## TEXTURECRAFT v0.6.1 (25+ tools)

| Tool | Descrição |
|------|-----------|
| `bake` | Bake mesh maps (AO, curvature, thickness, etc.) |
| `bake_mesh_add` | Adiciona high-poly mesh para bake |
| `command_batch` | Executa comandos em sequência |
| `command_list` | Lista comandos do engine |
| `command_run` | Executa comando do engine |
| `material_load` | Carrega .tcmat (smart material) |
| `material_save` | Salva layer/pasta como .tcmat |
| `mesh_export` | Exporta mesh com texturas (obj, glb, usda, usdc, usdz) |
| `mesh_import` | Novo projeto de mesh (path, resolution) |
| `mesh_reimport` | Reimporta mesh do projeto |
| `paint_stroke` | Pinta stroke no layer selecionado |
| `project_new` | Novo projeto (mesh built-in, resolution, template) |
| `project_open` | Abre .tcraft ou mesh |
| `project_save` | Salva .tcraft |
| `resource_import` | Importa imagem como recurso |
| `session_inspect` | Sessão completa (project, mesh, texture sets, layers, tool, camera) |
| `textures_export` | Exporta texturas com preset (dir, preset, format, size, padding, ts) |
| `viewport_render` | Render 3D/2D headless (width, height, view, yaw, pitch, samples, bounces, cpu, hq, displacement, tiling, scene) |
| Bridge: `ui_inspect`, `ui_menu_invoke`, `ui_screenshot`, `viewport_screenshot` |

**Roots:** `--read-root` / `--write-root` (paths relativos com forward slash)

---

## WORDCRAFT v0.18.1 (20 tools)

| Tool | Descrição |
|------|-----------|
| `list_commands` | Lista comandos (query filter) |
| `execute` | Executa comando (command, params?, doc?) |
| `insert_table` | Insere tabela preenchida (values[][], header?, style?, doc?) |
| `batch` | Executa múltiplos comandos (commands[], doc?, keepGoing?) |
| `new_document` | Novo documento (template: blank|sample|letter|resume|report) |
| `open_document` | Abre documento (path, password?) |
| `save_document` | Salva (path?, doc?) — formato pela extensão |
| `type_text` | Digita no caret (text, paragraphs?, doc?) |
| `select_text` | Seleciona ocorrência de texto (text, occurrence?, doc?) |
| `get_text` | Texto do documento (doc?) |
| `inspect_document` | Estrutura completa (doc?) |
| `render_page` | Render página como PNG (page?, scale?, doc?) |
| `list_documents` | Documentos abertos (id, title, path, dirty, active) |
| `parity` | Relatório de paridade |
| Bridge: `screenshot`, `click`, `key`, `ui_inspect` |

**Formatos de save:** docx, pdf, odt, rtf, html, md, tex, txt, png  
**Roots:** Opcionais via `--automation-read-root` / `--automation-write-root`

---

## MAPEAMENTO DE CONFLITOS (NOMES COMUNS)

| Nome da Tool | Apps | Diferenciação no Hermes |
|--------------|------|-------------------------|
| `run_command` / `execute` | DeckCraft, FigCraft, SoundCraft, WordCraft | Prefixo: `artcraft-deckcraft.run_command` |
| `batch` / `command_batch` | DeckCraft, FigCraft, MaterialCraft, PhotoCraft, SoundCraft, TextureCraft, WordCraft | Prefixo do servidor |
| `list_commands` / `command_list` | DeckCraft, FigCraft, MaterialCraft, PhotoCraft, SoundCraft, TextureCraft, WordCraft | Prefixo do servidor |
| `export` / `doc_export` | DeckCraft, FigCraft, FilmCraft, MaterialCraft, PhotoCraft, TextureCraft, WordCraft | Prefixo do servidor |
| `inspect_document` / `session_inspect` | DeckCraft, WordCraft, MaterialCraft, TextureCraft | Prefixo do servidor |
| `new_presentation` / `doc_new` / `new_document` / `project_new` | DeckCraft, PhotoCraft, WordCraft, TextureCraft | Nomes distintos por app |
| `save_presentation` / `doc_save` / `save_document` / `project_save` | DeckCraft, PhotoCraft, WordCraft, TextureCraft | Nomes distintos por app |

---

## RESUMO ESTATÍSTICO

| App | Tools MCP | Tools Engine (via list_commands) | Bridge Tools |
|-----|-----------|----------------------------------|--------------|
| AniCraft | 5 | ~30 | 0 |
| Craft Anything | 30+ | N/A (diferente paradigma) | 0 |
| DeckCraft | 28 | ~50 | 2 (screenshot, call_app) |
| FigCraft | 16+ | 100+ | 4 |
| FilmCraft | 11 | ~40 | 0 (usa --bridge) |
| MaterialCraft | 15+ | ~60 | 5 |
| PdfCraft | 12 (+2 compact) | N/A (tools diretos) | 0 |
| PhotoCraft | 20+ | 100+ | 6 |
| SoundCraft | 11 | ~35 | 6 |
| TextureCraft | 20+ | ~50 | 4 |
| WordCraft | 16 | ~45 | 4 |
| **TOTAL** | **~175+** | **~500+** | **31** |