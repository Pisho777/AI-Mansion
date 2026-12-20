class_name BuilderUI
extends Control

const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")
const BuilderUIStyle := preload("res://scripts/ui/builder_ui_style.gd")
const BuilderCatalogPanel := preload("res://scripts/ui/builder_catalog_panel.gd")
const BuilderObjectInspector := preload("res://scripts/ui/builder_object_inspector.gd")

## Build Mode UI for AI MANSION (Godot 4.7), BUILD-UI layout:
## - a compact top bar: floor selector | tool groups | catalog, rotate, grid, undo/redo,
##   file menu, cancel;
## - a small strip under it with the active tool name, the tools of the active group and
##   the controls that only make sense for that tool (rotation, pool depth);
## - a catalog drawer (search, category, subcategory chips, thumbnail grid) on the left,
##   shown for the tools that place catalog items;
## - an inspector on the right for the object picked with Mover;
## - a short hint at the bottom that fades out; validation errors bring it back.
## The 3D world keeps the rest of the screen.

signal toggle_builder_requested
signal floor_view_requested(view_mode: int)
signal tool_selected(tool_mode: int)
signal asset_selected(asset_id: String)
signal surface_family_selected(family_id: String)
signal rotate_requested
signal undo_requested
signal redo_requested
signal save_requested
signal load_requested
signal cancel_requested
signal subgrid_toggled(enabled: bool)
## BUILD-UI additions.
signal pool_depth_step_requested(step: float)
signal selected_rotate_requested
signal selected_duplicate_requested
signal selected_remove_requested
signal selected_deselect_requested

const TM := BuilderConstants.ToolMode

## Tool groups shown in the top bar, in order. Each tool: [mode, label, tooltip].
const TOOL_GROUPS := [
	{"id": "estrutura", "label": "Estrutura", "tip": "Paredes, portas, janelas, escadas e vazios de pé-direito duplo", "tools": [
		[TM.WALL, "Parede", "Parede — clique no início e no fim"],
		[TM.DOOR, "Porta", "Porta — clique sobre uma parede"],
		[TM.WINDOW, "Janela", "Janela — clique sobre uma parede"],
		[TM.STAIR, "Escada", "Escada entre o térreo e o 2º andar [R gira]"],
		[TM.VOID_ZONE, "Vazio 2P", "Vazio de pé-direito duplo — clique em dois cantos"],
	]},
	{"id": "superficies", "label": "Superfícies", "tip": "Pisos, piscinas e escadas de piscina", "tools": [
		[TM.SURFACE, "Piso", "Piso — clique e arraste [R gira]"],
		[TM.POOL, "Piscina", "Piscina — clique em dois cantos [Shift apaga, +/− profundidade]"],
		[TM.POOL_STAIR, "Escada de piscina", "Escada de piscina — clique na borda da piscina"],
	]},
	{"id": "objetos", "label": "Objetos", "tip": "Posicionar e mover objetos do catálogo", "tools": [
		[TM.OBJECT, "Objeto", "Objeto — escolha no catálogo e clique no destino [R gira]"],
		[TM.SELECT, "Mover", "Mover — clique num objeto e depois no destino [R gira]"],
	]},
	{"id": "remover", "label": "Remover", "tip": "Remover pisos, objetos, paredes ou piscinas [clique sobre o elemento]", "tools": [
		[TM.REMOVE, "Remover", "Remover — clique sobre o elemento"],
	]},
]

## Short hint shown (then faded) when a tool becomes active. No permanent instructions.
const TOOL_HINTS := {
	TM.WALL: "Parede · clique no início e no fim · Esc cancela",
	TM.DOOR: "Porta · clique sobre uma parede",
	TM.WINDOW: "Janela · clique sobre uma parede",
	TM.STAIR: "Escada · clique para posicionar · R gira",
	TM.VOID_ZONE: "Vazio 2P · clique em dois cantos opostos",
	TM.SURFACE: "Piso · clique e arraste · R gira",
	TM.POOL: "Piscina · clique em dois cantos · Shift apaga · +/− profundidade",
	TM.POOL_STAIR: "Escada de piscina · clique na borda · +/− profundidade",
	TM.OBJECT: "Objeto · escolha no catálogo e clique no destino · R gira",
	TM.SELECT: "Mover · clique num objeto e depois no destino · R gira",
	TM.REMOVE: "Remover · clique sobre o elemento · Ctrl+Z desfaz",
}

## Tools that place catalog items: the catalog opens by itself for them.
const CATALOG_TOOLS := [TM.OBJECT, TM.DOOR, TM.WINDOW, TM.SURFACE]
## Tools where rotation [R] has an effect.
const ROTATING_TOOLS := [TM.OBJECT, TM.STAIR, TM.SURFACE, TM.SELECT]
const POOL_TOOLS := [TM.POOL, TM.POOL_STAIR]

const HINT_HOLD_SEC := 3.5
const HINT_FADE_SEC := 0.8
const MARGIN := 16.0

var is_builder_active: bool = false

var _toggle_btn: Button
var _toolbar: PanelContainer
var _tool_strip: PanelContainer
var _catalog_panel: PanelContainer
var _inspector: PanelContainer
var _hint_panel: PanelContainer
var _status_label: Label
var _undo_btn: Button
var _redo_btn: Button
var _subgrid_btn: Button
var _rotate_btn: Button
var _catalog_btn: Button
var _file_btn: MenuButton
var _cancel_btn: Button
var _floor_btns: Dictionary = {}
var _tool_btns: Dictionary = {} # tool mode -> Button (in the strip)
var _group_btns: Dictionary = {} # group id -> Button (in the top bar)
var _group_rows: Dictionary = {} # group id -> HBoxContainer (in the strip)
var _group_last_tool: Dictionary = {} # group id -> last tool used
var _tool_name_label: Label
var _ctx_rotation: HBoxContainer
var _rotation_label: Label
var _ctx_pool: HBoxContainer

## Kept for compatibility with older callers/tests.
var _search_edit: LineEdit
var _cat_select: OptionButton

var _catalog: RefCounted = null
var _surface_catalog: SurfaceCatalog = null
var _store_inventory: Dictionary = {} # item_id -> {ownedQuantity, installedCount, price}
var _store_synced: bool = false
var _current_tool_mode: int = BuilderConstants.ToolMode.WALL
var _catalog_open: bool = false
var _rotation_deg: float = 0.0
var _selected_info: Dictionary = {}

var _hint_time_left: float = 0.0
var _hint_kind: String = "" # "tool" | "event" | "live"
var _live_text: String = ""


func _ready() -> void:
	name = "BuilderUI"
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	mouse_filter = MOUSE_FILTER_IGNORE
	_build_ui()
	resized.connect(_layout)
	set_builder_active(false)


func bind_catalog(cat: RefCounted) -> void:
	_catalog = cat
	(_catalog_panel as BuilderCatalogPanel).bind_catalog(cat)


func bind_surface_catalog(scat: SurfaceCatalog) -> void:
	_surface_catalog = scat
	(_catalog_panel as BuilderCatalogPanel).bind_surface_catalog(scat)


func set_store_inventory(store_snapshot: Dictionary) -> void:
	_store_inventory.clear()
	_store_synced = false
	var items_raw: Variant = store_snapshot.get("items", [])
	if items_raw is Array:
		for raw in (items_raw as Array):
			if raw is Dictionary:
				var d := raw as Dictionary
				var aid := str(d.get("assetId", d.get("id", "")))
				if aid != "":
					_store_inventory[aid] = d
		_store_synced = not _store_inventory.is_empty()
	(_catalog_panel as BuilderCatalogPanel).set_store_inventory(_store_inventory, _store_synced)


func set_builder_active(active: bool) -> void:
	is_builder_active = active
	_toggle_btn.text = "Sair do Builder [B]" if active else "Construir [B]"
	# Outside the Builder the "⋮" HUD menu holds "Construir"; this corner button only exits.
	_toggle_btn.visible = active
	_toolbar.visible = active
	_tool_strip.visible = active
	_catalog_panel.visible = active and _catalog_open
	_inspector.visible = active and not _selected_info.is_empty()
	if active:
		(_catalog_panel as BuilderCatalogPanel).refresh()
		_show_tool_hint()
	else:
		_hint_time_left = 0.0
		_hint_panel.visible = false
	set_process(active)
	_layout.call_deferred()


func set_undo_redo_state(can_undo: bool, can_redo: bool) -> void:
	if _undo_btn != null:
		_undo_btn.disabled = not can_undo
	if _redo_btn != null:
		_redo_btn.disabled = not can_redo


func set_active_tool(mode: int) -> void:
	var changed := mode != _current_tool_mode
	_current_tool_mode = mode
	var active_group := group_of_tool(mode)
	if active_group != "":
		_group_last_tool[active_group] = mode
	for k in _tool_btns.keys():
		(_tool_btns[k] as Button).set_pressed_no_signal(int(k) == mode)
	for gid in _group_btns.keys():
		(_group_btns[gid] as Button).set_pressed_no_signal(gid == active_group)
	for gid in _group_rows.keys():
		var row := _group_rows[gid] as Control
		row.visible = gid == active_group and (row.get_child_count() > 2) # separator + 2+ tools
	_tool_name_label.text = tool_label(mode)
	_ctx_rotation.visible = mode in ROTATING_TOOLS
	_ctx_pool.visible = mode in POOL_TOOLS
	_rotate_btn.disabled = not (mode in ROTATING_TOOLS)

	var cat_panel := _catalog_panel as BuilderCatalogPanel
	cat_panel.set_surfaces_mode(mode == TM.SURFACE)
	if changed:
		if mode == TM.DOOR:
			cat_panel.set_category("portas")
		elif mode == TM.WINDOW:
			cat_panel.set_category("janelas")
		elif mode == TM.OBJECT and cat_panel.current_category in ["portas", "janelas", "escadas"]:
			cat_panel.set_category("")
		_set_catalog_open(mode in CATALOG_TOOLS)
		_show_tool_hint()
	else:
		cat_panel.refresh()
	_layout.call_deferred()


func set_floor_view_mode(view_mode: int) -> void:
	for k in _floor_btns.keys():
		(_floor_btns[k] as Button).set_pressed_no_signal(int(k) == view_mode)


## Rotation used for the next placement (shown next to the rotating tools).
func set_rotation_deg(deg: float) -> void:
	_rotation_deg = deg
	if _rotation_label != null:
		_rotation_label.text = "%d°" % int(round(deg))


## Event message (placed, saved, loaded, undo, error...): always shown, then fades.
func set_status(text: String, color: Color = MansionNoirTheme.COLOR_TEXT_PRIMARY) -> void:
	_show_hint(text, color, "event")


## Live message sent while the cursor moves. Problems (warm colours) are shown; routine
## readings only replace a live problem that is on screen, so the hint does not turn
## into a permanent instruction line.
func set_live_status(text: String, color: Color = MansionNoirTheme.COLOR_TEXT_PRIMARY) -> void:
	_live_text = text
	if is_alert_color(color):
		_show_hint(text, color, "live")
	elif _hint_kind == "live" and _hint_panel.visible and _status_label.text != text:
		_status_label.text = text
		_status_label.add_theme_color_override("font_color", color)


## Selected object (Mover). `info` from BuilderController.get_selected_object_info().
func set_selected_object(info: Dictionary) -> void:
	_selected_info = info
	var tex: Texture2D = null
	if not info.is_empty():
		var meta: Dictionary = info.get("asset", {})
		tex = (_catalog_panel as BuilderCatalogPanel).thumbnails.resolve_item(meta).get("texture") as Texture2D
	(_inspector as BuilderObjectInspector).show_object(info, tex)
	_inspector.visible = is_builder_active and not info.is_empty()
	_layout.call_deferred()


func get_status_text() -> String:
	return _status_label.text if _status_label != null else ""


func get_live_status_text() -> String:
	return _live_text


func is_hint_visible() -> bool:
	return _hint_panel != null and _hint_panel.visible and _hint_panel.modulate.a > 0.01


func is_catalog_open() -> bool:
	return _catalog_open


func get_catalog_panel() -> PanelContainer:
	return _catalog_panel


func get_inspector() -> PanelContainer:
	return _inspector


static func is_alert_color(c: Color) -> bool:
	return c.r > c.g + 0.12 and c.r > 0.7


static func group_of_tool(mode: int) -> String:
	for g in TOOL_GROUPS:
		for t in (g["tools"] as Array):
			if int(t[0]) == mode:
				return str(g["id"])
	return ""


static func tool_label(mode: int) -> String:
	for g in TOOL_GROUPS:
		for t in (g["tools"] as Array):
			if int(t[0]) == mode:
				return str(t[1])
	return ""


func _process(delta: float) -> void:
	if _hint_time_left > 0.0:
		_hint_time_left = maxf(0.0, _hint_time_left - delta)
		_hint_panel.modulate.a = clampf(_hint_time_left / HINT_FADE_SEC, 0.0, 1.0)
		if _hint_time_left <= 0.0:
			_hint_panel.visible = false
			_hint_kind = ""


func _show_tool_hint() -> void:
	_show_hint(str(TOOL_HINTS.get(_current_tool_mode, "")), MansionNoirTheme.COLOR_TEXT_PRIMARY, "tool")


func _show_hint(text: String, color: Color, kind: String) -> void:
	if _status_label == null:
		return
	_status_label.text = text
	_status_label.add_theme_color_override("font_color", color)
	_hint_kind = kind
	if text.strip_edges() == "" or not is_builder_active:
		_hint_panel.visible = false
		_hint_time_left = 0.0
		return
	_hint_time_left = HINT_HOLD_SEC + HINT_FADE_SEC
	_hint_panel.modulate.a = 1.0
	_hint_panel.visible = true
	_layout.call_deferred()


func _set_catalog_open(open: bool) -> void:
	_catalog_open = open
	_catalog_btn.set_pressed_no_signal(open)
	_catalog_panel.visible = is_builder_active and open
	_layout.call_deferred()


# --- construction -----------------------------------------------------------------

func _bar_button(text: String, tip: String, toggle: bool = false) -> Button:
	var b := Button.new()
	b.text = text
	b.tooltip_text = tip
	b.toggle_mode = toggle
	BuilderUIStyle.apply_tool_button(b)
	return b


func _build_ui() -> void:
	# Always-accessible top-right Builder toggle (entry point outside build mode too).
	_toggle_btn = Button.new()
	_toggle_btn.name = "BuilderToggleBtn"
	_toggle_btn.text = "Construir [B]"
	_toggle_btn.tooltip_text = "Entrar ou sair do modo construção [B]"
	_toggle_btn.anchor_left = 1.0
	_toggle_btn.anchor_right = 1.0
	_toggle_btn.offset_left = -210.0
	_toggle_btn.offset_top = 10.0
	_toggle_btn.offset_right = -16.0
	_toggle_btn.offset_bottom = 42.0
	_toggle_btn.pressed.connect(func() -> void: toggle_builder_requested.emit())
	_toggle_btn.visible = false
	MansionUIStyle.apply_gold_button(_toggle_btn)
	add_child(_toggle_btn)

	# Top bar ----------------------------------------------------------------------
	_toolbar = PanelContainer.new()
	_toolbar.name = "BuilderTopBar"
	_toolbar.mouse_filter = MOUSE_FILTER_STOP
	_toolbar.add_theme_stylebox_override("panel", BuilderUIStyle.panel(10, 8, 5))
	add_child(_toolbar)
	var bar := HBoxContainer.new()
	bar.add_theme_constant_override("separation", 2)
	_toolbar.add_child(bar)

	var floor_defs := [
		[BuilderConstants.FloorViewMode.FLOOR_0_ONLY, "Térreo", "Editar o térreo"],
		[BuilderConstants.FloorViewMode.FLOOR_1_ONLY, "2º andar", "Editar o 2º andar"],
		[BuilderConstants.FloorViewMode.OVERVIEW, "Visão geral", "Ver todos os andares (edita o térreo)"],
	]
	for fd in floor_defs:
		var fb := _bar_button(str(fd[1]), str(fd[2]), true)
		var fmode: int = fd[0]
		fb.pressed.connect(func() -> void:
			set_floor_view_mode(fmode)
			floor_view_requested.emit(fmode)
		)
		bar.add_child(fb)
		_floor_btns[fmode] = fb
	bar.add_child(BuilderUIStyle.separator())

	for g in TOOL_GROUPS:
		var gid := str(g["id"])
		var gb := _bar_button(str(g["label"]), str(g["tip"]), true)
		gb.name = "Group_%s" % gid
		gb.pressed.connect(func() -> void: _on_group_pressed(gid))
		bar.add_child(gb)
		_group_btns[gid] = gb
		_group_last_tool[gid] = int((g["tools"] as Array)[0][0])
	bar.add_child(BuilderUIStyle.separator())

	_catalog_btn = _bar_button("Catálogo", "Mostrar ou ocultar o catálogo", true)
	_catalog_btn.toggled.connect(func(on: bool) -> void: _set_catalog_open(on))
	bar.add_child(_catalog_btn)
	bar.add_child(BuilderUIStyle.separator())

	_rotate_btn = _bar_button("Girar", "Girar 90° [R]")
	_rotate_btn.pressed.connect(func() -> void: rotate_requested.emit())
	bar.add_child(_rotate_btn)

	_subgrid_btn = _bar_button("Grade", "Grade de precisão 0,25 m (padrão 0,50 m)", true)
	_subgrid_btn.toggled.connect(func(on: bool) -> void: subgrid_toggled.emit(on))
	bar.add_child(_subgrid_btn)

	_undo_btn = _bar_button("Desfazer", "Desfazer [Ctrl+Z]")
	_undo_btn.disabled = true
	_undo_btn.pressed.connect(func() -> void: undo_requested.emit())
	bar.add_child(_undo_btn)

	_redo_btn = _bar_button("Refazer", "Refazer [Ctrl+Y]")
	_redo_btn.disabled = true
	_redo_btn.pressed.connect(func() -> void: redo_requested.emit())
	bar.add_child(_redo_btn)
	bar.add_child(BuilderUIStyle.separator())

	_file_btn = MenuButton.new()
	_file_btn.name = "FileMenu"
	_file_btn.text = "Arquivo"
	_file_btn.tooltip_text = "Salvar ou carregar a construção"
	_file_btn.flat = false
	BuilderUIStyle.apply_tool_button(_file_btn)
	var pop := _file_btn.get_popup()
	pop.add_item("Salvar construção", 0)
	pop.add_item("Carregar construção salva", 1)
	_style_popup(pop)
	pop.id_pressed.connect(_on_file_menu)
	bar.add_child(_file_btn)

	_cancel_btn = _bar_button("Cancelar", "Cancelar a ação atual [Esc]")
	_cancel_btn.pressed.connect(func() -> void: cancel_requested.emit())
	bar.add_child(_cancel_btn)

	# Tool strip -------------------------------------------------------------------
	_tool_strip = PanelContainer.new()
	_tool_strip.name = "BuilderToolStrip"
	_tool_strip.mouse_filter = MOUSE_FILTER_STOP
	_tool_strip.add_theme_stylebox_override("panel", BuilderUIStyle.panel(8, 8, 3, MansionNoirTheme.SURFACE_MAIN_BG))
	add_child(_tool_strip)
	var strip := HBoxContainer.new()
	strip.add_theme_constant_override("separation", 2)
	_tool_strip.add_child(strip)

	_tool_name_label = BuilderUIStyle.label("", BuilderUIStyle.FONT_BAR, MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	_tool_name_label.name = "ActiveToolName"
	_tool_name_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_tool_name_label.custom_minimum_size = Vector2(0, 26)
	strip.add_child(_tool_name_label)

	for g in TOOL_GROUPS:
		var gid := str(g["id"])
		var row := HBoxContainer.new()
		row.name = "Tools_%s" % gid
		row.add_theme_constant_override("separation", 2)
		row.add_child(BuilderUIStyle.separator())
		for td in (g["tools"] as Array):
			var tb := _bar_button(str(td[1]), str(td[2]), true)
			BuilderUIStyle.apply_tool_button(tb, BuilderUIStyle.FONT_SMALL, 9, 3)
			var tmode: int = td[0]
			tb.pressed.connect(func() -> void:
				tb.set_pressed_no_signal(true)
				tool_selected.emit(tmode)
			)
			row.add_child(tb)
			_tool_btns[tmode] = tb
		strip.add_child(row)
		_group_rows[gid] = row

	_ctx_rotation = HBoxContainer.new()
	_ctx_rotation.name = "ContextRotation"
	_ctx_rotation.add_theme_constant_override("separation", 4)
	_ctx_rotation.add_child(BuilderUIStyle.separator())
	_ctx_rotation.add_child(BuilderUIStyle.label("Rotação", BuilderUIStyle.FONT_TINY, MansionNoirTheme.COLOR_TEXT_MUTED))
	_rotation_label = BuilderUIStyle.label("0°", BuilderUIStyle.FONT_SMALL, MansionNoirTheme.COLOR_TEXT_PRIMARY)
	_rotation_label.custom_minimum_size = Vector2(30, 0)
	_rotation_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_ctx_rotation.add_child(_rotation_label)
	for c in _ctx_rotation.get_children():
		if c is Label:
			(c as Label).vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	strip.add_child(_ctx_rotation)

	_ctx_pool = HBoxContainer.new()
	_ctx_pool.name = "ContextPoolDepth"
	_ctx_pool.add_theme_constant_override("separation", 3)
	_ctx_pool.add_child(BuilderUIStyle.separator())
	var depth_lbl := BuilderUIStyle.label("Profundidade", BuilderUIStyle.FONT_TINY, MansionNoirTheme.COLOR_TEXT_MUTED)
	depth_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_ctx_pool.add_child(depth_lbl)
	var minus := _bar_button("−", "Raso: sobe o fundo da piscina sob o cursor em %.1f m [−]" % BuilderConstants.POOL_DEPTH_STEP)
	minus.name = "PoolShallower"
	BuilderUIStyle.apply_tool_button(minus, BuilderUIStyle.FONT_SMALL, 8, 2)
	minus.pressed.connect(func() -> void: pool_depth_step_requested.emit(-BuilderConstants.POOL_DEPTH_STEP))
	_ctx_pool.add_child(minus)
	var plus := _bar_button("+", "Fundo: aprofunda a piscina sob o cursor em %.1f m [+]" % BuilderConstants.POOL_DEPTH_STEP)
	plus.name = "PoolDeeper"
	BuilderUIStyle.apply_tool_button(plus, BuilderUIStyle.FONT_SMALL, 8, 2)
	plus.pressed.connect(func() -> void: pool_depth_step_requested.emit(BuilderConstants.POOL_DEPTH_STEP))
	_ctx_pool.add_child(plus)
	strip.add_child(_ctx_pool)

	# Catalog drawer ---------------------------------------------------------------
	var cat_panel := BuilderCatalogPanel.new()
	_catalog_panel = cat_panel
	cat_panel.asset_picked.connect(func(aid: String) -> void: asset_selected.emit(aid))
	cat_panel.surface_picked.connect(func(fid: String) -> void: surface_family_selected.emit(fid))
	cat_panel.close_requested.connect(func() -> void: _set_catalog_open(false))
	cat_panel.content_changed.connect(func() -> void: _layout.call_deferred())
	add_child(cat_panel)
	_search_edit = cat_panel.search_edit
	_cat_select = cat_panel.category_select

	# Inspector --------------------------------------------------------------------
	var insp := BuilderObjectInspector.new()
	_inspector = insp
	insp.rotate_requested.connect(func() -> void: selected_rotate_requested.emit())
	insp.duplicate_requested.connect(func() -> void: selected_duplicate_requested.emit())
	insp.remove_requested.connect(func() -> void: selected_remove_requested.emit())
	insp.deselect_requested.connect(func() -> void: selected_deselect_requested.emit())
	add_child(insp)

	# Contextual hint (fades) ------------------------------------------------------
	_hint_panel = PanelContainer.new()
	_hint_panel.name = "BuilderHint"
	_hint_panel.mouse_filter = MOUSE_FILTER_IGNORE
	_hint_panel.add_theme_stylebox_override("panel", BuilderUIStyle.panel(14, 14, 5, MansionNoirTheme.SURFACE_OVERLAY_BG))
	add_child(_hint_panel)
	_status_label = BuilderUIStyle.label("", BuilderUIStyle.FONT_BAR, MansionNoirTheme.COLOR_TEXT_PRIMARY)
	_status_label.name = "BuilderHintText"
	_hint_panel.add_child(_status_label)
	_hint_panel.visible = false

	set_active_tool(_current_tool_mode)


func _style_popup(pop: PopupMenu) -> void:
	var sb := BuilderUIStyle.panel(8, 6, 6, MansionNoirTheme.SURFACE_OVERLAY_BG)
	pop.add_theme_stylebox_override("panel", sb)
	var hov := MansionNoirTheme.make_button_style(Color(MansionNoirTheme.COLOR_ACCENT_PRIMARY, 0.16), MansionNoirTheme.COLOR_ACCENT_MUTED, 6, 8, 4)
	pop.add_theme_stylebox_override("hover", hov)
	pop.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	pop.add_theme_color_override("font_hover_color", MansionNoirTheme.COLOR_ACCENT_HOVER)
	pop.add_theme_font_size_override("font_size", BuilderUIStyle.FONT_BAR)


func _on_group_pressed(gid: String) -> void:
	var mode := int(_group_last_tool.get(gid, -1))
	# Keep the button showing the real state until the controller confirms the tool.
	(_group_btns[gid] as Button).set_pressed_no_signal(group_of_tool(_current_tool_mode) == gid)
	if mode >= 0:
		tool_selected.emit(mode)


func _on_file_menu(id: int) -> void:
	if id == 0:
		save_requested.emit()
	elif id == 1:
		load_requested.emit()


## Places the bars and panels for the current canvas size (canvas_items stretch: the
## logical width is >= 1280 at every supported resolution).
func _layout() -> void:
	if _toolbar == null:
		return
	var vp := size
	if vp.x <= 0.0 or vp.y <= 0.0:
		return
	var toggle_left := vp.x + _toggle_btn.offset_left # anchored to the right edge
	var bar_sz := _toolbar.get_combined_minimum_size()
	var bar_x := (vp.x - bar_sz.x) * 0.5
	bar_x = minf(bar_x, toggle_left - 10.0 - bar_sz.x)
	bar_x = maxf(MARGIN, bar_x)
	_toolbar.position = Vector2(bar_x, 10.0)
	_toolbar.size = bar_sz

	var strip_sz := _tool_strip.get_combined_minimum_size()
	var strip_x := clampf(bar_x + (bar_sz.x - strip_sz.x) * 0.5, MARGIN, maxf(MARGIN, vp.x - MARGIN - strip_sz.x))
	_tool_strip.position = Vector2(strip_x, 10.0 + bar_sz.y + 4.0)
	_tool_strip.size = strip_sz

	var top := _tool_strip.position.y + strip_sz.y + 8.0
	var cat_w := 316.0
	_catalog_panel.position = Vector2(MARGIN, top)
	var cat_max := maxf(240.0, vp.y - top - 24.0)
	var cat_h := clampf((_catalog_panel as BuilderCatalogPanel).preferred_height() + 4.0, 240.0, cat_max)
	_catalog_panel.size = Vector2(cat_w, cat_h)

	var insp_w := 292.0
	var insp_sz := _inspector.get_combined_minimum_size()
	_inspector.position = Vector2(vp.x - MARGIN - insp_w, top)
	_inspector.size = Vector2(insp_w, insp_sz.y)

	var hint_sz := _hint_panel.get_combined_minimum_size()
	_hint_panel.size = hint_sz
	_hint_panel.position = Vector2((vp.x - hint_sz.x) * 0.5, vp.y - 72.0 - hint_sz.y)
