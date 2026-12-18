class_name BuilderUI
extends Control

const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")

## Compact, non-intrusive Builder Mode UI for AI MANSION (Godot 4.7).
## Preserves clear central 3D visibility while providing floor selectors,
## architectural tools, catalog browser with category/search, undo/redo,
## rotation, save/load, and live placement validation status.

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

var is_builder_active: bool = false

var _toggle_btn: Button
var _toolbar: PanelContainer
var _catalog_panel: PanelContainer
var _status_label: Label
var _undo_btn: Button
var _redo_btn: Button
var _subgrid_btn: Button
var _floor_btns: Dictionary = {}
var _tool_btns: Dictionary = {}

var _search_edit: LineEdit
var _cat_select: OptionButton
var _item_list: ItemList

var _catalog: RefCounted = null
var _surface_catalog: SurfaceCatalog = null
var _store_inventory: Dictionary = {} # item_id -> {ownedQuantity, installedCount, price}
var _store_synced: bool = false
var _filtered_items: Array[Dictionary] = []
var _filtered_surfaces: Array[SurfaceFamilyConfig] = []
var _current_tool_mode: int = BuilderConstants.ToolMode.WALL

func _ready() -> void:
	name = "BuilderUI"
	anchors_preset = PRESET_FULL_RECT
	mouse_filter = MOUSE_FILTER_IGNORE
	_build_ui()
	set_builder_active(false)

func bind_catalog(cat: RefCounted) -> void:
	_catalog = cat
	_refresh_catalog_list()

func bind_surface_catalog(scat: SurfaceCatalog) -> void:
	_surface_catalog = scat
	_refresh_catalog_list()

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
	_refresh_catalog_list()

func set_builder_active(active: bool) -> void:
	is_builder_active = active
	_toggle_btn.text = "Sair do Builder [B]" if active else "Construir [B]"
	_toolbar.visible = active
	_catalog_panel.visible = active
	_status_label.visible = active
	if active:
		_refresh_catalog_list()

func set_undo_redo_state(can_undo: bool, can_redo: bool) -> void:
	if _undo_btn != null:
		_undo_btn.disabled = not can_undo
	if _redo_btn != null:
		_redo_btn.disabled = not can_redo

func set_active_tool(mode: int) -> void:
	_current_tool_mode = mode
	for k in _tool_btns.keys():
		var b := _tool_btns[k] as Button
		b.button_pressed = (int(k) == mode)
	_refresh_catalog_list()

func set_floor_view_mode(view_mode: int) -> void:
	for k in _floor_btns.keys():
		var b := _floor_btns[k] as Button
		b.button_pressed = (int(k) == view_mode)

func set_status(text: String, color: Color = MansionNoirTheme.COLOR_TEXT_PRIMARY) -> void:
	if _status_label != null:
		_status_label.text = text
		_status_label.add_theme_color_override("font_color", color)

func _make_panel_style() -> StyleBoxFlat:
	var sb := MansionNoirTheme.make_panel_style(MansionNoirTheme.SURFACE_SIDEBAR_BG, 10, MansionNoirTheme.COLOR_BORDER_SUBTLE)
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(6)
	sb.content_margin_left = 8
	sb.content_margin_right = 8
	sb.content_margin_top = 6
	sb.content_margin_bottom = 6
	return sb

func _build_ui() -> void:
	# Always-accessible top-right Builder toggle button (anchored cleanly for all aspect ratios)
	_toggle_btn = Button.new()
	_toggle_btn.name = "BuilderToggleBtn"
	_toggle_btn.text = "Construir [B]"
	_toggle_btn.anchor_left = 1.0
	_toggle_btn.anchor_right = 1.0
	_toggle_btn.offset_left = -210.0
	_toggle_btn.offset_top = 10.0
	_toggle_btn.offset_right = -16.0
	_toggle_btn.offset_bottom = 42.0
	_toggle_btn.pressed.connect(func() -> void: toggle_builder_requested.emit())
	MansionUIStyle.apply_gold_button(_toggle_btn)
	add_child(_toggle_btn)

	# Top architectural & floor toolbar (scrolls cleanly on narrow 4:3 screens)
	_toolbar = PanelContainer.new()
	_toolbar.add_theme_stylebox_override("panel", _make_panel_style())
	_toolbar.anchor_left = 0.0
	_toolbar.anchor_right = 1.0
	_toolbar.offset_left = 16.0
	_toolbar.offset_top = 48.0
	_toolbar.offset_right = -16.0
	_toolbar.offset_bottom = 94.0
	add_child(_toolbar)

	var scroll := ScrollContainer.new()
	scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	scroll.size_flags_horizontal = SIZE_EXPAND_FILL
	scroll.size_flags_vertical = SIZE_EXPAND_FILL
	_toolbar.add_child(scroll)

	var hbox := HBoxContainer.new()
	hbox.add_theme_constant_override("separation", 3)
	scroll.add_child(hbox)

	# Floor buttons
	var floor_defs := [
		[BuilderConstants.FloorViewMode.FLOOR_0_ONLY, "Térreo"],
		[BuilderConstants.FloorViewMode.FLOOR_1_ONLY, "2º Andar"],
		[BuilderConstants.FloorViewMode.OVERVIEW, "Visão Geral"],
	]
	for fd in floor_defs:
		var btn := Button.new()
		btn.text = fd[1]
		btn.toggle_mode = true
		var fmode: int = fd[0]
		btn.pressed.connect(func() -> void: floor_view_requested.emit(fmode))
		hbox.add_child(btn)
		_floor_btns[fmode] = btn

	hbox.add_child(VSeparator.new())

	# Tool buttons
	var tool_defs := [
		[BuilderConstants.ToolMode.SELECT, "Mover"],
		[BuilderConstants.ToolMode.WALL, "Parede"],
		[BuilderConstants.ToolMode.DOOR, "Porta"],
		[BuilderConstants.ToolMode.WINDOW, "Janela"],
		[BuilderConstants.ToolMode.STAIR, "Escada"],
		[BuilderConstants.ToolMode.OBJECT, "Objeto"],
		[BuilderConstants.ToolMode.SURFACE, "Piso"],
		[BuilderConstants.ToolMode.VOID_ZONE, "Vazio 2P"],
		[BuilderConstants.ToolMode.POOL, "Piscina"],
		[BuilderConstants.ToolMode.POOL_STAIR, "Escada Piscina"],
		[BuilderConstants.ToolMode.REMOVE, "Remover"],
	]
	for td in tool_defs:
		var btn := Button.new()
		btn.text = td[1]
		btn.toggle_mode = true
		var tmode: int = td[0]
		btn.pressed.connect(func() -> void: tool_selected.emit(tmode))
		hbox.add_child(btn)
		_tool_btns[tmode] = btn

	hbox.add_child(VSeparator.new())

	var rot_btn := Button.new()
	rot_btn.text = "Girar [R]"
	rot_btn.pressed.connect(func() -> void: rotate_requested.emit())
	hbox.add_child(rot_btn)

	_subgrid_btn = Button.new()
	_subgrid_btn.text = "Grade 0.25m"
	_subgrid_btn.toggle_mode = true
	_subgrid_btn.toggled.connect(func(on: bool) -> void: subgrid_toggled.emit(on))
	hbox.add_child(_subgrid_btn)

	_undo_btn = Button.new()
	_undo_btn.text = "Desfazer"
	_undo_btn.disabled = true
	_undo_btn.pressed.connect(func() -> void: undo_requested.emit())
	hbox.add_child(_undo_btn)

	_redo_btn = Button.new()
	_redo_btn.text = "Refazer"
	_redo_btn.disabled = true
	_redo_btn.pressed.connect(func() -> void: redo_requested.emit())
	hbox.add_child(_redo_btn)

	var save_btn := Button.new()
	save_btn.text = "Salvar"
	save_btn.pressed.connect(func() -> void: save_requested.emit())
	hbox.add_child(save_btn)

	var load_btn := Button.new()
	load_btn.text = "Carregar"
	load_btn.pressed.connect(func() -> void: load_requested.emit())
	hbox.add_child(load_btn)

	var cancel_btn := Button.new()
	cancel_btn.text = "Cancelar"
	cancel_btn.pressed.connect(func() -> void: cancel_requested.emit())
	hbox.add_child(cancel_btn)

	for child in hbox.get_children():
		if child is Button:
			(child as Button).add_theme_font_size_override("font_size", 11)

	# Left Catalog Drawer (anchored vertically so it scales across 16:9 / 16:10 / 4:3 / 21:9)
	_catalog_panel = PanelContainer.new()
	_catalog_panel.add_theme_stylebox_override("panel", _make_panel_style())
	_catalog_panel.offset_left = 16.0
	_catalog_panel.offset_top = 102.0
	_catalog_panel.offset_right = 280.0
	_catalog_panel.anchor_bottom = 0.84
	_catalog_panel.offset_bottom = 0.0
	add_child(_catalog_panel)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 6)
	_catalog_panel.add_child(vbox)

	var cat_title := Label.new()
	cat_title.text = "Catálogo de Construção"
	cat_title.add_theme_color_override("font_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	vbox.add_child(cat_title)

	_search_edit = LineEdit.new()
	_search_edit.placeholder_text = "Buscar asset..."
	_search_edit.text_changed.connect(func(_t: String) -> void: _refresh_catalog_list())
	vbox.add_child(_search_edit)

	_cat_select = OptionButton.new()
	_cat_select.add_item("Todas as categorias", 0)
	for i in range(BuilderConstants.CATALOG_CATEGORIES.size()):
		_cat_select.add_item(BuilderConstants.CATALOG_CATEGORIES[i].capitalize(), i + 1)
	_cat_select.item_selected.connect(func(_idx: int) -> void: _refresh_catalog_list())
	vbox.add_child(_cat_select)

	_item_list = ItemList.new()
	_item_list.size_flags_vertical = SIZE_EXPAND_FILL
	_item_list.item_selected.connect(_on_item_selected)
	vbox.add_child(_item_list)

	# Live validation status label anchored cleanly above BottomBar
	_status_label = Label.new()
	_status_label.anchor_left = 0.5
	_status_label.anchor_top = 1.0
	_status_label.anchor_right = 0.5
	_status_label.anchor_bottom = 1.0
	_status_label.offset_left = -360.0
	_status_label.offset_top = -84.0
	_status_label.offset_right = 360.0
	_status_label.offset_bottom = -54.0
	_status_label.add_theme_color_override("font_outline_color", Color(0.05, 0.05, 0.1, 0.95))
	_status_label.add_theme_constant_override("outline_size", 4)
	_status_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_status_label.text = "Builder ativo — selecione uma ferramenta ou asset"
	add_child(_status_label)

func _refresh_catalog_list() -> void:
	if _item_list == null:
		return
	_item_list.clear()
	_filtered_items.clear()
	_filtered_surfaces.clear()
	var query := _search_edit.text.to_lower() if _search_edit != null else ""
	if _current_tool_mode == BuilderConstants.ToolMode.SURFACE:
		if _surface_catalog == null:
			return
		for cfg in _surface_catalog.get_all_families():
			if query == "" or cfg.display_name.to_lower().contains(query) or cfg.id.to_lower().contains(query):
				_filtered_surfaces.append(cfg)
				var s_suffix := ""
				if _store_synced and _store_inventory.has("surface_%s" % cfg.id):
					var sd := _store_inventory["surface_%s" % cfg.id] as Dictionary
					var avail := maxi(0, int(sd.get("ownedQuantity", 0)) - int(sd.get("installedCount", 0)))
					s_suffix = " (%d livre)" % avail if avail > 0 else " [Loja]"
				_item_list.add_item("%s [%s]%s" % [cfg.display_name, cfg.category, s_suffix])
		return
	if _catalog == null or not _catalog.has_method("search_items"):
		return
	var cat_filter := ""
	if _cat_select != null and _cat_select.selected > 0:
		cat_filter = BuilderConstants.CATALOG_CATEGORIES[_cat_select.selected - 1]
	var items: Array = _catalog.call("search_items", query, cat_filter)
	for item in items:
		var d := item as Dictionary
		_filtered_items.append(d)
		var aid := str(d.get("id", "?"))
		var i_suffix := ""
		if _store_synced and _store_inventory.has(aid):
			var id_info := _store_inventory[aid] as Dictionary
			var avail := maxi(0, int(id_info.get("ownedQuantity", 0)) - int(id_info.get("installedCount", 0)))
			i_suffix = " (%d)" % avail if avail > 0 else " [Loja]"
		_item_list.add_item("%s [%s]%s" % [str(d.get("name", aid)), str(d.get("category", "")), i_suffix])

func _on_item_selected(index: int) -> void:
	if _current_tool_mode == BuilderConstants.ToolMode.SURFACE:
		if index >= 0 and index < _filtered_surfaces.size():
			surface_family_selected.emit(_filtered_surfaces[index].id)
		return
	if index < 0 or index >= _filtered_items.size():
		return
	var aid := str(_filtered_items[index].get("id", ""))
	asset_selected.emit(aid)
