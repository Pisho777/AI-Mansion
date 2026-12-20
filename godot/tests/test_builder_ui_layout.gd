extends SceneTree

## BUILD-UI: grouped top bar, tool strip, catalog grid with thumbnails, object inspector,
## fading hint. Runs without main.tscn (BuilderWorld + FloorManager + controller only).
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_builder_ui_layout.gd

const CatalogThumbnails := preload("res://scripts/builder/catalog_thumbnails.gd")

var _failures: Array[String] = []


func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)


func _init() -> void:
	call_deferred("_run")


func _frames(n: int = 2) -> void:
	for i in n:
		await process_frame


func _run() -> void:
	var host := Control.new()
	host.size = Vector2(1280, 720)
	root.add_child(host)
	var bw := BuilderWorld.new()
	root.add_child(bw)
	var fm := FloorManager.new()
	root.add_child(fm)
	var ui := BuilderUI.new()
	host.add_child(ui)
	var ctl := BuilderController.new()
	root.add_child(ctl)
	await _frames()
	ctl.setup(bw, fm, ui, null, null, null)
	ctl.set_builder_active(true)
	await _frames(3)

	# 1. Grouped top bar fits 1280 / 1600 / 1920 logical widths.
	for w: float in [1280.0, 1600.0, 1920.0]:
		host.size = Vector2(w, 720)
		await _frames(3)
		var bar := ui._toolbar
		var right := bar.position.x + bar.size.x
		_assert(bar.visible and bar.position.x >= 0.0 and right <= w, "Top bar fits %d px (x=%.0f..%.0f)" % [int(w), bar.position.x, right])
		var toggle_left := w + ui._toggle_btn.offset_left
		_assert(right <= toggle_left, "Top bar does not overlap the Builder toggle at %d px" % int(w))
		var strip := ui._tool_strip
		_assert(strip.position.x >= 0.0 and strip.position.x + strip.size.x <= w and strip.position.y >= bar.position.y + bar.size.y, "Tool strip under the bar at %d px" % int(w))
	host.size = Vector2(1280, 720)
	await _frames(2)
	_assert(ui._group_btns.size() == 4, "Four tool groups (Estrutura, Superfícies, Objetos, Remover)")
	_assert(ui._toolbar.size.y <= 48.0, "Top bar is compact (%.0f px tall)" % ui._toolbar.size.y)
	var tips_ok := true
	for b in ui._tool_btns.values() + ui._group_btns.values() + [ui._rotate_btn, ui._subgrid_btn, ui._undo_btn, ui._redo_btn, ui._cancel_btn, ui._file_btn, ui._catalog_btn]:
		if (b as Control).tooltip_text.strip_edges() == "":
			tips_ok = false
	_assert(tips_ok, "Every bar button has a tooltip")
	_assert(ui._rotate_btn.tooltip_text.contains("[R]") and ui._undo_btn.tooltip_text.contains("Ctrl+Z") and ui._cancel_btn.tooltip_text.contains("Esc"), "Shortcuts live in tooltips")

	# 2. Tool selection highlights the tool and its group, and names it in the strip.
	(ui._group_btns["superficies"] as Button).pressed.emit()
	await _frames()
	_assert(ctl.current_tool == BuilderConstants.ToolMode.SURFACE, "Group Superfícies selects its first tool (Piso)")
	_assert((ui._group_btns["superficies"] as Button).button_pressed and not (ui._group_btns["estrutura"] as Button).button_pressed, "Active group highlighted")
	_assert(ui._tool_name_label.text == "Piso", "Active tool name shown in the strip")
	(ui._tool_btns[BuilderConstants.ToolMode.POOL] as Button).pressed.emit()
	await _frames()
	_assert(ctl.current_tool == BuilderConstants.ToolMode.POOL and (ui._tool_btns[BuilderConstants.ToolMode.POOL] as Button).button_pressed and not (ui._tool_btns[BuilderConstants.ToolMode.SURFACE] as Button).button_pressed, "Pool tool highlighted alone")
	_assert(ui._ctx_pool.visible and not ui._ctx_rotation.visible and ui._rotate_btn.disabled, "Pool shows depth controls only; Girar disabled")
	(ui._group_btns["estrutura"] as Button).pressed.emit()
	(ui._group_btns["superficies"] as Button).pressed.emit()
	await _frames()
	_assert(ctl.current_tool == BuilderConstants.ToolMode.POOL, "Group remembers its last tool")
	ctl.select_tool(BuilderConstants.ToolMode.OBJECT)
	await _frames()
	_assert(ui._ctx_rotation.visible and not ui._ctx_pool.visible and not ui._rotate_btn.disabled, "Object tool shows rotation context")
	_assert(ui.is_catalog_open() and ui._catalog_panel.visible, "Catalog opens for the Objeto tool")
	ctl.select_tool(BuilderConstants.ToolMode.WALL)
	await _frames()
	_assert(not ui._catalog_panel.visible, "Catalog stays closed for Parede (3D world first)")
	ui._catalog_btn.toggled.emit(true)
	_assert(ui._catalog_panel.visible, "Catalog button opens it on demand")
	ui._floor_btns[BuilderConstants.FloorViewMode.OVERVIEW].pressed.emit()
	await _frames()
	_assert(fm.view_mode == BuilderConstants.FloorViewMode.OVERVIEW and (ui._floor_btns[BuilderConstants.FloorViewMode.OVERVIEW] as Button).button_pressed and not (ui._floor_btns[BuilderConstants.FloorViewMode.FLOOR_0_ONLY] as Button).button_pressed, "Floor selector switches to Visão geral")
	ui._floor_btns[BuilderConstants.FloorViewMode.FLOOR_0_ONLY].pressed.emit()
	await _frames()

	# 3. Fading contextual hint; validation errors still shown.
	ctl.select_tool(BuilderConstants.ToolMode.SELECT)
	_assert(ui.is_hint_visible() and ui.get_status_text().begins_with("Mover"), "Tool hint shown when the tool changes")
	ui._hint_time_left = 0.05
	await create_timer(0.2).timeout
	_assert(not ui.is_hint_visible(), "Hint fades out (no permanent instruction line)")
	ui.set_live_status("Mover: clique sobre um objeto posicionado para selecionar")
	_assert(not ui.is_hint_visible(), "Routine live text does not bring the hint back")
	ui.set_live_status("Colisão com outro objeto", Color(1.0, 0.4, 0.4))
	_assert(ui.is_hint_visible() and ui.get_status_text() == "Colisão com outro objeto", "Validation error is shown")

	# 4. Catalog: search, category, subcategory, grid with thumbnails.
	var cp = ui.get_catalog_panel()
	ctl.select_tool(BuilderConstants.ToolMode.OBJECT)
	cp.set_category("")
	cp.search_edit.text = ""
	cp.refresh()
	var total: int = cp.tiles.size()
	_assert(total == ctl.catalog.get_all_items().size() and total >= 30, "Grid lists every catalog item (%d)" % total)
	_assert(cp.grid.columns >= 3, "Catalog is a grid (%d columns)" % cp.grid.columns)
	var first: Dictionary = cp.tiles[0]
	_assert((first["texture_rect"] as TextureRect).texture != null and bool(first["placeholder"]), "Tile without thumbnail gets a placeholder texture")
	cp.search_edit.text = "cerca"
	cp.refresh()
	_assert(cp.tiles.size() == 6, "Search 'cerca' finds the 6 hedge pieces (%d)" % cp.tiles.size())
	cp.search_edit.text = ""
	cp.set_category("cerca_viva")
	_assert(cp.tiles.size() == 6 and cp.sub_flow.visible, "Category filter + subcategory chips for Cerca viva")
	cp.set_subcategory("cantos")
	_assert(cp.tiles.size() == 2, "Subcategory 'cantos' keeps 2 corners (%d)" % cp.tiles.size())
	cp.set_category("")
	_assert(cp.tiles.size() == total, "Back to all categories")
	_assert(BuilderCatalogPanelHelper.label_for(cp, "cerca_viva") == "Cerca viva", "Category labels are readable")
	var errs: Array[String] = ctl.catalog.validate_item_metadata({"id": "x", "name": "X", "category": "mesas", "model_path": "res://x.glb", "subcategory": 3})
	_assert(not errs.is_empty(), "Validation rejects a non-string subcategory")
	errs = ctl.catalog.validate_item_metadata({"id": "x", "name": "X", "category": "mesas", "model_path": "res://x.glb", "subcategory": "jantar"})
	_assert(errs.is_empty(), "Validation accepts a string subcategory")

	# Store stock shown on the tile.
	ui.set_store_inventory({"items": [{"assetId": "table_round", "ownedQuantity": 3, "installedCount": 1}, {"assetId": "sofa_emerald", "ownedQuantity": 1, "installedCount": 1}]})
	var t_tbl: Dictionary = cp.get_tile("table_round")
	var t_sofa: Dictionary = cp.get_tile("sofa_emerald")
	var stock_tbl := (t_tbl["button"] as Button).find_child("Stock", true, false) as Label
	var stock_sofa := (t_sofa["button"] as Button).find_child("Stock", true, false) as Label
	_assert(stock_tbl != null and stock_tbl.text == "2 livres", "Tile shows free stock")
	_assert(stock_sofa != null and stock_sofa.text == "Loja", "Tile shows Loja when no unit is free")
	ui.set_store_inventory({})

	# Picking a tile selects the asset and highlights the tile.
	(cp.get_tile("table_round")["button"] as Button).pressed.emit()
	await _frames()
	_assert(ctl.selected_asset_id == "table_round" and ctl.current_tool == BuilderConstants.ToolMode.OBJECT, "Tile pick selects the asset in the controller")
	_assert((cp.get_tile("table_round")["button"] as Button).button_pressed and not (cp.get_tile("sofa_emerald")["button"] as Button).button_pressed, "Picked tile highlighted alone")

	# Door tool narrows the catalog to doors.
	ctl.select_tool(BuilderConstants.ToolMode.DOOR)
	_assert(cp.current_category == "portas" and cp.tiles.size() >= 1, "Porta tool shows the door category")
	ctl.select_tool(BuilderConstants.ToolMode.OBJECT)
	_assert(cp.current_category == "", "Objeto tool goes back to all categories")

	# Real thumbnail: explicit path, then the convention folder.
	var tmp_dir := "user://builder_thumb_fixture"
	DirAccess.make_dir_recursive_absolute(tmp_dir)
	var img := Image.create(8, 8, false, Image.FORMAT_RGBA8)
	img.fill(Color(0.8, 0.2, 0.2))
	img.save_png(tmp_dir.path_join("fixture_thumb.png"))
	img.save_png(tmp_dir.path_join("table_round.png"))
	var thumbs = CatalogThumbnails.new()
	var r1: Dictionary = thumbs.resolve_item({"id": "zz", "category": "mesas", "thumbnail_path": tmp_dir.path_join("fixture_thumb.png")})
	_assert(not bool(r1["placeholder"]) and (r1["texture"] as Texture2D).get_width() == 8, "Explicit thumbnail_path is loaded")
	var r2: Dictionary = thumbs.resolve_item({"id": "zz", "category": "mesas", "thumbnail_path": "res://missing.png"})
	_assert(bool(r2["placeholder"]) and r2["texture"] != null, "Missing thumbnail falls back to the placeholder")
	_assert(thumbs.resolve_item({"id": "a", "category": "mesas"})["texture"] == thumbs.resolve_item({"id": "b", "category": "armarios"})["texture"], "Placeholders are cached per glyph")
	cp.thumbnails.thumbnail_dir = tmp_dir
	cp.thumbnails.clear_cache()
	cp.refresh()
	var conv_tile: Dictionary = cp.get_tile("table_round")
	_assert(not bool(conv_tile["placeholder"]) and (conv_tile["texture_rect"] as TextureRect).texture.get_width() == 8, "Dropped-in <id>.png shows in the grid with no code change")
	cp.thumbnails.thumbnail_dir = CatalogThumbnails.THUMBNAIL_DIR
	cp.thumbnails.clear_cache()
	cp.refresh()

	# Surfaces in the same grid.
	ctl.select_tool(BuilderConstants.ToolMode.SURFACE)
	var fam_count := bw.surface_catalog.get_all_families().size()
	_assert(cp.surfaces_mode and cp.tiles.size() == fam_count and fam_count > 0, "Piso lists the surface families in the grid (%d)" % fam_count)
	var all_tex := true
	for t in cp.tiles:
		if (t["texture_rect"] as TextureRect).texture == null:
			all_tex = false
	_assert(all_tex, "Every surface tile has a swatch or placeholder")
	var fid := str(cp.tiles[0]["id"])
	(cp.tiles[0]["button"] as Button).pressed.emit()
	_assert(ctl.selected_surface_family == fid, "Surface tile picks the family")

	# 5. Inspector: shows on selection, hides on deselect, remove is undoable.
	ctl.select_tool(BuilderConstants.ToolMode.OBJECT)
	bw.clear_all()
	ctl.command_stack.clear()
	var place := BuilderCommandStack.PlaceObjectCommand.new({"asset_id": "table_round", "floor": 0, "position": [40.0, 0.0, 40.0], "rotation_deg": 0.0})
	ctl.command_stack.execute_command(place, bw)
	var insp = ui.get_inspector()
	_assert(not insp.visible, "Inspector hidden with nothing selected")
	ctl.select_tool(BuilderConstants.ToolMode.SELECT)
	ctl._handle_left_click(Vector3(40.2, 0.0, 40.1))
	await _frames()
	_assert(ctl.get_selected_object_id() != "" and insp.visible, "Inspector shows the selected object")
	_assert(insp.name_label.text == "Mesa Redonda" and insp.category_label.text.begins_with("Mesas"), "Inspector shows name and category (%s / %s)" % [insp.name_label.text, insp.category_label.text])
	_assert(insp.position.x + insp.size.x <= host.size.x and insp.position.x > ui._catalog_panel.position.x + ui._catalog_panel.size.x, "Inspector on the right, clear of the catalog")
	insp.rotate_btn.pressed.emit()
	await _frames()
	var oid := ctl.get_selected_object_id()
	_assert(is_equal_approx(float(bw.get_object_data(oid).get("rotation_deg", 0.0)), 90.0) and (insp._values["rotation"] as Label).text == "90°", "Girar from the panel rotates the object (command stack)")
	insp.deselect_requested.emit()
	await _frames()
	_assert(not insp.visible and ctl.get_selected_object_id() == "", "Deselect hides the inspector")
	ctl._handle_left_click(Vector3(40.0, 0.0, 40.0))
	await _frames()
	_assert(insp.visible, "Reselected")
	insp.remove_btn.pressed.emit()
	await _frames()
	_assert(bw.get_object_data(oid).is_empty() and not insp.visible, "Remover from the panel removes the object and hides the panel")
	ctl.undo()
	await _frames()
	_assert(not bw.get_object_data(oid).is_empty(), "Undo restores the removed object")
	ctl.redo()
	_assert(bw.get_object_data(oid).is_empty(), "Redo removes it again")
	ctl.undo()
	ctl._handle_left_click(Vector3(40.0, 0.0, 40.0))
	await _frames()
	insp.duplicate_btn.pressed.emit()
	await _frames()
	_assert(ctl.current_tool == BuilderConstants.ToolMode.OBJECT and ctl.selected_asset_id == "table_round" and is_equal_approx(ctl.current_rotation_deg, 90.0) and not insp.visible, "Duplicar arms placement of the same asset with its rotation")
	ctl.select_tool(BuilderConstants.ToolMode.SELECT)
	ctl._handle_left_click(Vector3(40.0, 0.0, 40.0))
	ctl.command_stack.undo(bw) # rotation
	ctl.command_stack.undo(bw) # placement: the table disappears from under the selection
	await _frames()
	_assert(not insp.visible and ctl.get_selected_object_id() == "", "Selection cleared when the object disappears (undo)")

	# 6. Leaving build mode hides everything.
	ctl.set_builder_active(false)
	_assert(not ui._toolbar.visible and not ui._tool_strip.visible and not ui._catalog_panel.visible and not insp.visible and not ui.is_hint_visible(), "Exit hides the build UI")

	ctl.free()
	print("BUILDER UI LAYOUT: %d failure(s)" % _failures.size())
	quit(0 if _failures.is_empty() else 1)


class BuilderCatalogPanelHelper:
	static func label_for(cp: Object, cat: String) -> String:
		return cp.call("category_label", cat)
