extends PanelContainer

## Build-mode catalog (BUILD-UI): search, category, subcategory chips and a visual grid
## of tiles (thumbnail + name + store stock). Objects come from BuildCatalog; when the
## Piso tool is active the same grid lists the surface families (SurfaceCatalog).

const T := preload("res://scripts/ui/mansion_noir_theme.gd")
const S := preload("res://scripts/ui/builder_ui_style.gd")
const CatalogThumbnails := preload("res://scripts/builder/catalog_thumbnails.gd")

signal asset_picked(asset_id: String)
signal surface_picked(family_id: String)
signal close_requested
signal content_changed

const TILE_SIZE := Vector2(86, 112)
const THUMB_SIZE := Vector2(54, 54)
const COLUMNS := 3

const CATEGORY_LABELS := {
	"mobiliario": "Mobiliário",
	"assentos": "Assentos",
	"mesas": "Mesas",
	"camas": "Camas",
	"armarios": "Armários",
	"iluminacao": "Iluminação",
	"decoracao": "Decoração",
	"quadros": "Quadros",
	"plantas": "Plantas",
	"equipamentos": "Equipamentos",
	"portas": "Portas",
	"janelas": "Janelas",
	"escadas": "Escadas",
	"arquitetura": "Arquitetura",
	"cerca_viva": "Cerca viva",
	"exterior": "Exterior",
	"interior": "Interior",
	"path": "Caminhos",
}

var thumbnails := CatalogThumbnails.new()

var title_label: Label
var count_label: Label
var search_edit: LineEdit
var category_select: OptionButton
var sub_flow: HFlowContainer
var grid: GridContainer
var scroll: ScrollContainer
var empty_label: Label
var detail_label: Label

## One entry per visible tile: {id, kind ("item"|"surface"), button, texture_rect,
## placeholder, name}.
var tiles: Array[Dictionary] = []

var surfaces_mode := false
var current_category := ""
var current_subcategory := ""
var selected_asset_id := ""
var selected_surface_id := ""

var _catalog: RefCounted = null
var _surface_catalog: RefCounted = null
var _store_inventory: Dictionary = {}
var _store_synced := false
var _category_ids: Array[String] = []


func _init() -> void:
	name = "BuilderCatalogPanel"
	mouse_filter = Control.MOUSE_FILTER_STOP
	add_theme_stylebox_override("panel", S.panel(10, 10, 8))
	_build()


func _build() -> void:
	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 6)
	add_child(vbox)

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 6)
	vbox.add_child(head)
	title_label = S.label("Catálogo", 14, T.COLOR_ACCENT_PRIMARY)
	head.add_child(title_label)
	count_label = S.label("", S.FONT_TINY, T.COLOR_TEXT_MUTED)
	count_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	count_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	head.add_child(count_label)
	var close_btn := Button.new()
	close_btn.name = "CloseCatalog"
	close_btn.text = "✕"
	close_btn.tooltip_text = "Fechar catálogo"
	S.apply_tool_button(close_btn, S.FONT_SMALL, 6, 1)
	close_btn.pressed.connect(func() -> void: close_requested.emit())
	head.add_child(close_btn)

	search_edit = LineEdit.new()
	search_edit.name = "CatalogSearch"
	search_edit.placeholder_text = "Buscar..."
	search_edit.clear_button_enabled = true
	S.apply_input(search_edit)
	search_edit.text_changed.connect(func(_t: String) -> void: refresh())
	vbox.add_child(search_edit)

	category_select = OptionButton.new()
	category_select.name = "CatalogCategory"
	category_select.fit_to_longest_item = false
	S.apply_option(category_select)
	category_select.item_selected.connect(_on_category_selected)
	vbox.add_child(category_select)

	sub_flow = HFlowContainer.new()
	sub_flow.name = "CatalogSubcategories"
	sub_flow.add_theme_constant_override("h_separation", 4)
	sub_flow.add_theme_constant_override("v_separation", 4)
	vbox.add_child(sub_flow)

	scroll = ScrollContainer.new()
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	vbox.add_child(scroll)

	var grid_holder := VBoxContainer.new()
	grid_holder.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(grid_holder)
	grid = GridContainer.new()
	grid.name = "CatalogGrid"
	grid.columns = COLUMNS
	grid.add_theme_constant_override("h_separation", 6)
	grid.add_theme_constant_override("v_separation", 6)
	grid_holder.add_child(grid)
	empty_label = S.label("Nenhum item encontrado.", S.FONT_SMALL, T.COLOR_TEXT_MUTED)
	empty_label.visible = false
	grid_holder.add_child(empty_label)

	detail_label = S.label("", S.FONT_TINY, T.COLOR_TEXT_SECONDARY)
	detail_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	detail_label.max_lines_visible = 2
	detail_label.custom_minimum_size = Vector2(0, 30)
	vbox.add_child(detail_label)


func bind_catalog(cat: RefCounted) -> void:
	_catalog = cat
	_rebuild_categories()
	refresh()


func bind_surface_catalog(scat: RefCounted) -> void:
	_surface_catalog = scat
	if surfaces_mode:
		_rebuild_categories()
	refresh()


func set_store_inventory(inventory: Dictionary, synced: bool) -> void:
	_store_inventory = inventory
	_store_synced = synced
	refresh()


func set_surfaces_mode(on: bool) -> void:
	if surfaces_mode == on:
		return
	surfaces_mode = on
	current_category = ""
	current_subcategory = ""
	_rebuild_categories()
	refresh()


## Selects a category by id ("" = all) — used when a tool implies one (Porta → portas).
func set_category(cat_id: String) -> void:
	var idx := _category_ids.find(cat_id)
	current_category = cat_id if idx >= 0 else ""
	current_subcategory = ""
	category_select.select(idx + 1 if idx >= 0 else 0)
	refresh()


func set_subcategory(sub: String) -> void:
	current_subcategory = sub
	refresh()


func set_selected_asset(asset_id: String) -> void:
	selected_asset_id = asset_id
	_sync_tile_selection()


func set_selected_surface(family_id: String) -> void:
	selected_surface_id = family_id
	_sync_tile_selection()


static func category_label(cat_id: String) -> String:
	if CATEGORY_LABELS.has(cat_id):
		return str(CATEGORY_LABELS[cat_id])
	return cat_id.replace("_", " ").capitalize()


## Height that shows every tile without scrolling (the layout caps it to the screen).
func preferred_height() -> float:
	var fixed := 0.0
	var vbox := get_child(0) as VBoxContainer
	var sep := float(vbox.get_theme_constant("separation"))
	for c in vbox.get_children():
		var ctl := c as Control
		if ctl == null or not ctl.visible:
			continue
		if ctl == scroll:
			fixed += (scroll.get_child(0) as Control).get_combined_minimum_size().y
		else:
			fixed += ctl.get_combined_minimum_size().y
		fixed += sep
	var sb := get_theme_stylebox("panel")
	return fixed + (sb.get_minimum_size().y if sb != null else 0.0)


func get_tile(id: String) -> Dictionary:
	for t in tiles:
		if str(t["id"]) == id:
			return t
	return {}


func _rebuild_categories() -> void:
	category_select.clear()
	_category_ids.clear()
	if surfaces_mode:
		category_select.add_item("Todos os pisos", 0)
		if _surface_catalog != null and _surface_catalog.has_method("get_all_families"):
			for cfg in _surface_catalog.call("get_all_families"):
				var c := str(cfg.category)
				if not _category_ids.has(c):
					_category_ids.append(c)
	else:
		category_select.add_item("Todas as categorias", 0)
		if _catalog != null and _catalog.has_method("get_categories"):
			for c in _catalog.call("get_categories", BuilderConstants.CATALOG_CATEGORIES):
				_category_ids.append(str(c))
	for i in range(_category_ids.size()):
		category_select.add_item(category_label(_category_ids[i]), i + 1)
	var idx := _category_ids.find(current_category)
	category_select.select(idx + 1 if idx >= 0 else 0)


func _on_category_selected(index: int) -> void:
	current_category = _category_ids[index - 1] if index > 0 and index - 1 < _category_ids.size() else ""
	current_subcategory = ""
	refresh()


func _rebuild_subcategories() -> void:
	for c in sub_flow.get_children():
		sub_flow.remove_child(c)
		c.queue_free()
	var subs: Array = []
	if not surfaces_mode and current_category != "" and _catalog != null and _catalog.has_method("get_subcategories"):
		subs = _catalog.call("get_subcategories", current_category)
	sub_flow.visible = subs.size() > 1
	if not sub_flow.visible:
		if subs.size() <= 1:
			current_subcategory = ""
		return
	var all_ids: Array = [""]
	all_ids.append_array(subs)
	for sid in all_ids:
		var b := Button.new()
		b.text = "Tudo" if str(sid) == "" else str(sid).capitalize()
		b.toggle_mode = true
		b.set_pressed_no_signal(str(sid) == current_subcategory)
		S.apply_chip(b)
		var sub_id := str(sid)
		b.pressed.connect(func() -> void: set_subcategory(sub_id))
		sub_flow.add_child(b)


func refresh() -> void:
	if grid == null:
		return
	_rebuild_subcategories()
	for t in tiles:
		var b := t["button"] as Button
		grid.remove_child(b)
		b.queue_free()
	tiles.clear()
	var query := search_edit.text.strip_edges().to_lower()
	if surfaces_mode:
		title_label.text = "Pisos"
		if _surface_catalog != null and _surface_catalog.has_method("get_all_families"):
			for cfg in _surface_catalog.call("get_all_families"):
				if current_category != "" and str(cfg.category) != current_category:
					continue
				var hay := ("%s %s %s" % [cfg.display_name, cfg.id, cfg.category]).to_lower()
				if query != "" and not hay.contains(query):
					continue
				var res := thumbnails.resolve_surface(cfg)
				_add_tile(str(cfg.id), "surface", str(cfg.display_name), res,
					_stock_info("surface_%s" % cfg.id), "%s\n%s" % [cfg.display_name, category_label(str(cfg.category))])
	else:
		title_label.text = "Catálogo"
		if _catalog != null and _catalog.has_method("search_items"):
			for item in _catalog.call("search_items", query, current_category, current_subcategory):
				var d := item as Dictionary
				var aid := str(d.get("id", ""))
				var res := thumbnails.resolve_item(d)
				var cat_txt := category_label(str(d.get("category", "")))
				var sub := str(d.get("subcategory", ""))
				if sub != "":
					cat_txt += " · " + sub.capitalize()
				var tip := "%s\n%s" % [str(d.get("name", aid)), cat_txt]
				var desc := str(d.get("description", ""))
				if desc != "":
					tip += "\n" + desc
				_add_tile(aid, "item", str(d.get("name", aid)), res, _stock_info(aid), tip)
	count_label.text = "%d %s" % [tiles.size(), "item" if tiles.size() == 1 else "itens"]
	empty_label.visible = tiles.is_empty()
	_sync_tile_selection()
	content_changed.emit()


## {"text", "color"}; empty text when the store is not synced or the item is not sold.
func _stock_info(key: String) -> Dictionary:
	if not _store_synced or not _store_inventory.has(key):
		return {"text": "", "color": T.COLOR_TEXT_MUTED}
	var d := _store_inventory[key] as Dictionary
	var avail := maxi(0, int(d.get("ownedQuantity", 0)) - int(d.get("installedCount", 0)))
	if avail > 0:
		return {"text": "%d %s" % [avail, "livre" if avail == 1 else "livres"], "color": T.STATUS_SUCCESS}
	return {"text": "Loja", "color": T.STATUS_WARNING}


func _add_tile(id: String, kind: String, display_name: String, res: Dictionary, stock: Dictionary, tip: String) -> void:
	var b := Button.new()
	b.name = "Tile_%s" % id
	b.toggle_mode = true
	b.custom_minimum_size = TILE_SIZE
	b.clip_contents = true
	S.apply_tile(b)
	var stock_text := str(stock.get("text", ""))
	if stock_text == "Loja":
		tip += "\nSem unidades livres — adquira na Loja [TAB]"
	elif stock_text != "":
		tip += "\n" + stock_text
	b.tooltip_text = tip

	var v := VBoxContainer.new()
	v.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	v.offset_left = 4
	v.offset_right = -4
	v.offset_top = 5
	v.offset_bottom = -3
	v.add_theme_constant_override("separation", 2)
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	b.add_child(v)

	var tr := TextureRect.new()
	tr.name = "Thumb"
	tr.texture = res.get("texture") as Texture2D
	tr.custom_minimum_size = THUMB_SIZE
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	tr.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	v.add_child(tr)

	var nl := S.label(display_name, S.FONT_TINY, T.COLOR_TEXT_PRIMARY)
	nl.name = "Name"
	nl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	nl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	nl.max_lines_visible = 2
	nl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	nl.custom_minimum_size = Vector2(TILE_SIZE.x - 8, 34)
	nl.add_theme_constant_override("line_spacing", -2)
	v.add_child(nl)

	if stock_text != "":
		var sl := S.label(stock_text, 10, stock.get("color", T.COLOR_TEXT_MUTED))
		sl.name = "Stock"
		sl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		v.add_child(sl)

	var tile_id := id
	if kind == "surface":
		b.pressed.connect(func() -> void:
			selected_surface_id = tile_id
			_sync_tile_selection()
			surface_picked.emit(tile_id)
		)
	else:
		b.pressed.connect(func() -> void:
			selected_asset_id = tile_id
			_sync_tile_selection()
			asset_picked.emit(tile_id)
		)
	b.mouse_entered.connect(func() -> void: detail_label.text = tip.replace("\n", " · "))
	grid.add_child(b)
	tiles.append({
		"id": id, "kind": kind, "button": b, "texture_rect": tr,
		"placeholder": bool(res.get("placeholder", true)), "source": str(res.get("source", "")),
		"name": display_name,
	})


func _sync_tile_selection() -> void:
	var sel := selected_surface_id if surfaces_mode else selected_asset_id
	for t in tiles:
		(t["button"] as Button).set_pressed_no_signal(str(t["id"]) == sel)
