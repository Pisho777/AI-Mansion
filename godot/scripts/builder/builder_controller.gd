class_name BuilderController
extends Node

## Central coordinator for AI MANSION Build Mode (Godot 4.7).
## Connects BuilderUI, BuildCatalog, BuilderWorld, FloorManager,
## BuilderCommandStack, BuilderPersistence, and SnapAndValidator.

const BuilderCatalogPanel := preload("res://scripts/ui/builder_catalog_panel.gd")

signal builder_mode_changed(active: bool)
signal store_installs_changed(installed_counts: Dictionary)

var is_active: bool = false
var modal_input_blocked: bool = false
var _input_settings: RefCounted = null
var _store_items_by_id: Dictionary = {}
var _store_synced: bool = false
var current_tool: int = BuilderConstants.ToolMode.WALL
var selected_asset_id: String = ""
var selected_surface_family: String = "stone"
var current_rotation_deg: float = 0.0
var use_sub_grid: bool = false
var _is_dragging_surface: bool = false
var _last_surface_cell: Variant = null

var catalog: BuildCatalog
var command_stack: BuilderCommandStack

var _world: BuilderWorld
var _floor_mgr: FloorManager
var _ui: BuilderUI
var _cam_rig: IsometricCameraRig
var _sub_vc: SubViewportContainer
var _sub_vp: SubViewport

var _wall_start_pt: Variant = null
var _void_start_pt: Variant = null
var _pool_start_pt: Variant = null
var _pool_erase_mod: bool = false
var _selected_object_id: String = ""
var _last_eval: Dictionary = {}
var _last_cursor_world := Vector3.ZERO

var _preview_root: Node3D
var _grid_mesh: MeshInstance3D
var _mat_valid: StandardMaterial3D
var _mat_snapped: StandardMaterial3D
var _mat_invalid: StandardMaterial3D

func setup(
	p_world: BuilderWorld,
	p_floor_mgr: FloorManager,
	p_ui: BuilderUI,
	p_cam_rig: IsometricCameraRig,
	p_sub_vc: SubViewportContainer,
	p_sub_vp: SubViewport
) -> void:
	_world = p_world
	_floor_mgr = p_floor_mgr
	_ui = p_ui
	_cam_rig = p_cam_rig
	_sub_vc = p_sub_vc
	_sub_vp = p_sub_vp

	catalog = BuildCatalog.new()
	catalog.scan_catalog()
	_world.catalog = catalog

	command_stack = BuilderCommandStack.new()
	command_stack.stack_changed.connect(func(u: bool, r: bool) -> void:
		_ui.set_undo_redo_state(u, r)
	)

	_init_preview_nodes()
	_ui.bind_catalog(catalog)
	_ui.bind_surface_catalog(_world.surface_catalog)
	_ui.set_active_tool(current_tool)
	_ui.set_floor_view_mode(_floor_mgr.view_mode)

	_ui.toggle_builder_requested.connect(toggle_builder)
	_ui.floor_view_requested.connect(func(vm: int) -> void:
		_floor_mgr.set_floor_view_mode(vm)
		_ui.set_floor_view_mode(vm)
		_update_grid_visual()
	)
	_ui.tool_selected.connect(select_tool)
	_ui.asset_selected.connect(select_asset)
	_ui.surface_family_selected.connect(select_surface_family)
	_ui.rotate_requested.connect(rotate_preview)
	_ui.undo_requested.connect(undo)
	_ui.redo_requested.connect(redo)
	_ui.save_requested.connect(save_construction)
	_ui.load_requested.connect(load_construction)
	_ui.cancel_requested.connect(cancel_current_action)
	_ui.subgrid_toggled.connect(func(on: bool) -> void:
		use_sub_grid = on
		_ui.set_status("Grade de precisão %s ativada" % ("0.25m" if on else "0.50m"))
	)
	_world.geometry_changed.connect(func() -> void:
		if _store_synced:
			store_installs_changed.emit(compute_installed_counts())
		_refresh_selection_ui()
	)
	# BUILD-UI: contextual controls (selected object, pool depth).
	_ui.pool_depth_step_requested.connect(func(step: float) -> void:
		change_pool_depth(_last_cursor_world, step)
	)
	_ui.selected_rotate_requested.connect(rotate_preview)
	_ui.selected_remove_requested.connect(remove_selected_object)
	_ui.selected_duplicate_requested.connect(duplicate_selected_object)
	_ui.selected_deselect_requested.connect(deselect_object)
	_ui.set_rotation_deg(current_rotation_deg)

func bind_input_settings(inp: RefCounted) -> void:
	_input_settings = inp

func bind_store_snapshot(store_snapshot: Dictionary) -> void:
	_store_items_by_id.clear()
	_store_synced = false
	var items_raw: Variant = store_snapshot.get("items", [])
	if items_raw is Array:
		for raw in (items_raw as Array):
			if raw is Dictionary:
				var d := raw as Dictionary
				var aid := str(d.get("assetId", d.get("id", "")))
				if aid != "":
					_store_items_by_id[aid] = d
		_store_synced = not _store_items_by_id.is_empty()
	if _ui != null:
		_ui.set_store_inventory(store_snapshot)

func compute_installed_counts() -> Dictionary:
	var counts: Dictionary = {}
	if _world == null:
		return counts
	for floor_idx in [0, 1]:
		for obj in _world.get_placed_objects_on_floor(floor_idx):
			if obj is Dictionary:
				var aid := str((obj as Dictionary).get("asset_id", ""))
				if aid != "":
					counts[aid] = int(counts.get(aid, 0)) + 1
	if _world.surface_layer != null:
		for t in _world.surface_layer.export_surfaces():
			if t is Dictionary:
				var fam := str((t as Dictionary).get("family_id", ""))
				if fam != "":
					var key := "surface_%s" % fam
					counts[key] = int(counts.get(key, 0)) + 1
	return counts

func _has_available_store_stock(item_id: String) -> bool:
	if not _store_synced or item_id == "" or not _store_items_by_id.has(item_id):
		return true
	var d := _store_items_by_id[item_id] as Dictionary
	var owned := int(d.get("ownedQuantity", 0))
	var installed := int(compute_installed_counts().get(item_id, 0))
	return owned > installed

func _init_preview_nodes() -> void:
	_mat_valid = StandardMaterial3D.new()
	_mat_valid.albedo_color = Color(0.20, 0.90, 0.42, 0.55)
	_mat_valid.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA

	_mat_snapped = StandardMaterial3D.new()
	_mat_snapped.albedo_color = Color(0.22, 0.85, 1.0, 0.65)
	_mat_snapped.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA

	_mat_invalid = StandardMaterial3D.new()
	_mat_invalid.albedo_color = Color(0.95, 0.22, 0.22, 0.60)
	_mat_invalid.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA

	_preview_root = Node3D.new()
	_preview_root.name = "BuilderPreview"
	_preview_root.visible = false
	_world.add_child(_preview_root)

	_grid_mesh = MeshInstance3D.new()
	_grid_mesh.name = "BuilderGridOverlay"
	_grid_mesh.visible = false
	_world.add_child(_grid_mesh)
	_build_grid_mesh()

func _build_grid_mesh() -> void:
	var imm := ImmediateMesh.new()
	imm.surface_begin(Mesh.PRIMITIVE_LINES)
	var half := 16.0
	var step := BuilderConstants.STRUCTURAL_GRID
	var x := -half
	while x <= half + 0.001:
		imm.surface_add_vertex(Vector3(x, 0.02, -half))
		imm.surface_add_vertex(Vector3(x, 0.02, half))
		x += step
	var z := -half
	while z <= half + 0.001:
		imm.surface_add_vertex(Vector3(-half, 0.02, z))
		imm.surface_add_vertex(Vector3(half, 0.02, z))
		z += step
	imm.surface_end()
	_grid_mesh.mesh = imm
	var gmat := StandardMaterial3D.new()
	gmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	gmat.albedo_color = Color(0.75, 0.85, 1.0, 0.16)
	gmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_grid_mesh.material_override = gmat

func _update_grid_visual() -> void:
	if _grid_mesh == null:
		return
	_grid_mesh.visible = is_active
	_grid_mesh.position.y = BuilderConstants.get_floor_elevation(_floor_mgr.active_floor)

func toggle_builder() -> void:
	set_builder_active(not is_active)

func set_builder_active(active: bool) -> void:
	is_active = active
	_ui.set_builder_active(active)
	_world.set_void_marker_visible(active)
	_update_grid_visual()
	if not active:
		cancel_current_action()
		_preview_root.visible = false
	else:
		_ui.set_floor_view_mode(_floor_mgr.view_mode)
	builder_mode_changed.emit(active)

func select_tool(mode: int) -> void:
	current_tool = mode
	_wall_start_pt = null
	_void_start_pt = null
	_pool_start_pt = null
	_set_selected_object("")
	_ui.set_active_tool(mode)
	_clear_preview()

func select_asset(asset_id: String) -> void:
	selected_asset_id = asset_id
	var meta := catalog.get_item(asset_id)
	var sup := str(meta.get("support_type", "floor"))
	if meta.get("category", "") == "portas":
		select_tool(BuilderConstants.ToolMode.DOOR)
	elif meta.get("category", "") == "janelas":
		select_tool(BuilderConstants.ToolMode.WINDOW)
	elif meta.get("category", "") == "escadas" or sup == "stair":
		select_tool(BuilderConstants.ToolMode.STAIR)
	else:
		select_tool(BuilderConstants.ToolMode.OBJECT)
	selected_asset_id = asset_id
	_ui.set_status("Selecionado: %s" % str(meta.get("name", asset_id)))

func select_surface_family(family_id: String) -> void:
	selected_surface_family = family_id
	if current_tool != BuilderConstants.ToolMode.SURFACE:
		select_tool(BuilderConstants.ToolMode.SURFACE)
	var cfg := _world.surface_catalog.get_family(family_id) if _world.surface_catalog != null else null
	if cfg != null:
		_ui.set_status("Piso selecionado: %s" % cfg.display_name)

func _place_surface_drag_to(world_pos: Vector3) -> void:
	if _world.surface_layer == null or _world.surface_catalog == null:
		return
	var floor_idx := _floor_mgr.active_floor
	var cfg := _world.surface_catalog.get_family(selected_surface_family)
	if cfg == null:
		return
	var span := cfg.get_grid_span(SurfaceAutotiler.GRID_STEP)
	var target_cell := SurfaceAutotiler.world_to_grid(world_pos)
	# Snap target_cell to span multiples when dragging to keep tiles flush
	target_cell = Vector2i(
		int(round(float(target_cell.x) / float(span.x))) * span.x,
		int(round(float(target_cell.y) / float(span.y))) * span.y
	)
	if _last_surface_cell == null:
		_try_place_surface_cell(floor_idx, target_cell)
		_last_surface_cell = target_cell
		return

	var prev: Vector2i = _last_surface_cell
	if prev == target_cell:
		return
	var steps := maxi(absi(target_cell.x - prev.x) / maxi(1, span.x), absi(target_cell.y - prev.y) / maxi(1, span.y))
	steps = clampi(steps, 1, 32)
	for i in range(1, steps + 1):
		var t := float(i) / float(steps)
		var cx := int(round(lerpf(float(prev.x), float(target_cell.x), t) / float(span.x))) * span.x
		var cz := int(round(lerpf(float(prev.y), float(target_cell.y), t) / float(span.y))) * span.y
		_try_place_surface_cell(floor_idx, Vector2i(cx, cz))
	_last_surface_cell = target_cell

func _try_place_surface_cell(floor_idx: int, cell: Vector2i) -> void:
	if not _has_available_store_stock("surface_%s" % selected_surface_family):
		_ui.set_status("Sem unidades livres de '%s' — adquira na Loja [TAB]" % selected_surface_family, Color(1.0, 0.72, 0.32))
		return
	var wpos := SurfaceAutotiler.grid_to_world(cell, Vector2i.ONE, 0.0)
	wpos.y = BuilderConstants.get_floor_elevation_at(floor_idx, wpos)
	var chk := _world.surface_layer.can_place_at(selected_surface_family, floor_idx, wpos)
	if not chk.get("ok", false):
		return
	var cmd := BuilderCommandStack.PlaceSurfaceTileCommand.new(selected_surface_family, floor_idx, cell, current_rotation_deg)
	command_stack.execute_command(cmd, _world)

func rotate_preview() -> void:
	current_rotation_deg = fmod(current_rotation_deg + 90.0, 360.0)
	if _ui != null:
		_ui.set_rotation_deg(current_rotation_deg)
	if _selected_object_id != "":
		var od := _world.get_object_data(_selected_object_id)
		if not od.is_empty():
			var pos_arr: Array = od.get("position", [0, 0, 0])
			var pos := Vector3(float(pos_arr[0]), float(pos_arr[1]), float(pos_arr[2]))
			var old_rot := float(od.get("rotation_deg", 0.0))
			var pid := str(od.get("parent_instance_id", ""))
			var conns: Array = od.get("connections", [])
			var cmd := BuilderCommandStack.MoveRotateObjectCommand.new(_selected_object_id, pos, old_rot, pos, current_rotation_deg, pid, pid, conns, conns)
			command_stack.execute_command(cmd, _world)
			_refresh_selection_ui()

func undo() -> void:
	if command_stack.undo(_world):
		_ui.set_status("Ação desfeita")
		_refresh_selection_ui()

func redo() -> void:
	if command_stack.redo(_world):
		_ui.set_status("Ação refeita")
		_refresh_selection_ui()

func save_construction(path: String = BuilderPersistence.DEFAULT_SAVE_PATH) -> Dictionary:
	var res := BuilderPersistence.save_layout(_world, path)
	if res.get("ok", false):
		_ui.set_status("Construção salva em %s" % path, Color(0.45, 0.95, 0.55))
	else:
		_ui.set_status("Erro ao salvar: %s" % str(res.get("error", "")), Color(1.0, 0.4, 0.4))
	return res

func load_construction(path: String = BuilderPersistence.DEFAULT_SAVE_PATH) -> Dictionary:
	var res := BuilderPersistence.load_layout(_world, path)
	if res.get("ok", false):
		command_stack.clear()
		var warns: Array = res.get("warnings", [])
		if warns.is_empty():
			_ui.set_status("Construção carregada com sucesso", Color(0.45, 0.95, 0.55))
		else:
			_ui.set_status("Carregado com %d aviso(s)" % warns.size(), Color(1.0, 0.85, 0.35))
	else:
		_ui.set_status("Erro ao carregar: %s" % str(res.get("error", "")), Color(1.0, 0.4, 0.4))
	return res

func cancel_current_action() -> void:
	_wall_start_pt = null
	_void_start_pt = null
	_pool_start_pt = null
	_set_selected_object("")
	_clear_preview()
	_ui.set_status("Operação cancelada")

func _screen_to_subviewport(screen_pos: Vector2) -> Vector2:
	if _sub_vc == null or _sub_vp == null:
		return screen_pos
	# Through the container's full transform: in the native style it is scaled down to
	# the canvas (GraphicsSettings.fit_native_container), so position alone is not enough.
	var local := _sub_vc.get_global_transform_with_canvas().affine_inverse() * screen_pos
	if _sub_vc.size.x <= 0.0 or _sub_vc.size.y <= 0.0:
		return local / float(maxi(1, _sub_vc.stretch_shrink))
	var ratio_x := float(_sub_vp.size.x) / _sub_vc.size.x
	var ratio_y := float(_sub_vp.size.y) / _sub_vc.size.y
	return Vector2(local.x * ratio_x, local.y * ratio_y)

func _get_cursor_world(screen_pos: Vector2) -> Vector3:
	if _cam_rig == null or _cam_rig.camera == null:
		return Vector3.ZERO
	var vp_pos := _screen_to_subviewport(screen_pos)
	var hit := SnapAndValidator.raycast_floor_plane(_cam_rig.camera, vp_pos, _floor_mgr.active_floor)
	if hit.get("hit", false):
		return hit["point"] as Vector3
	return Vector3.ZERO

func handle_input_event(event: InputEvent) -> bool:
	if modal_input_blocked:
		return false
	if event is InputEventKey:
		var k := event as InputEventKey
		if k.pressed and not k.echo:
			var is_toggle: bool = (
				bool(_input_settings.call("matches_key", "toggle_builder", k))
				if _input_settings != null and _input_settings.has_method("matches_key")
				else k.keycode == KEY_B
			)
			if is_toggle:
				toggle_builder()
				return true
			if not is_active:
				return false
			var is_rotate: bool = (
				bool(_input_settings.call("matches_key", "builder_rotate", k))
				if _input_settings != null and _input_settings.has_method("matches_key")
				else k.keycode == KEY_R
			)
			if is_rotate:
				rotate_preview()
				return true
			if k.keycode == KEY_ESCAPE:
				cancel_current_action()
				return true
			if k.ctrl_pressed and k.keycode == KEY_Z:
				undo()
				return true
			if k.ctrl_pressed and k.keycode == KEY_Y:
				redo()
				return true
			if current_tool in [BuilderConstants.ToolMode.POOL, BuilderConstants.ToolMode.POOL_STAIR]:
				if k.keycode in [KEY_EQUAL, KEY_KP_ADD, KEY_PAGEDOWN]:
					change_pool_depth(_last_cursor_world, BuilderConstants.POOL_DEPTH_STEP)
					return true
				if k.keycode in [KEY_MINUS, KEY_KP_SUBTRACT, KEY_PAGEUP]:
					change_pool_depth(_last_cursor_world, -BuilderConstants.POOL_DEPTH_STEP)
					return true

	if not is_active:
		return false

	if event is InputEventMouseMotion:
		var mm := event as InputEventMouseMotion
		var wpos := _get_cursor_world(mm.position)
		_last_cursor_world = wpos
		_update_preview_at(wpos)
		if _is_dragging_surface and current_tool == BuilderConstants.ToolMode.SURFACE:
			_place_surface_drag_to(wpos)
		return false

	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_RIGHT and mb.pressed:
			_is_dragging_surface = false
			_last_surface_cell = null
			cancel_current_action()
			return true
		if mb.button_index == MOUSE_BUTTON_LEFT:
			if not mb.pressed:
				_is_dragging_surface = false
				_last_surface_cell = null
				return false
			_pool_erase_mod = mb.shift_pressed
			return _handle_left_click(_get_cursor_world(mb.position))

	return false

func _update_preview_at(world_pos: Vector3) -> void:
	_clear_preview()
	var floor_idx := _floor_mgr.active_floor
	var snapped := SnapAndValidator.snap_position(world_pos, floor_idx, use_sub_grid)

	match current_tool:
		BuilderConstants.ToolMode.SELECT:
			if _selected_object_id != "":
				var od := _world.get_object_data(_selected_object_id)
				if not od.is_empty():
					var aid := str(od.get("asset_id", ""))
					var meta := catalog.get_item(aid)
					var ev := SnapAndValidator.evaluate_object_placement(meta, world_pos, current_rotation_deg, floor_idx, _world, use_sub_grid, _selected_object_id)
					var st: int = int(ev.get("state", BuilderConstants.PreviewState.VALID))
					var mat := _mat_valid if st == BuilderConstants.PreviewState.VALID else (_mat_snapped if st == BuilderConstants.PreviewState.SNAPPED else _mat_invalid)
					var dim: Dictionary = meta.get("dimensions", {"x": 0.8, "y": 0.8, "z": 0.8})
					var p: Vector3 = ev["position"]
					_show_box_preview(p + Vector3(0, float(dim.get("y", 0.8)) * 0.5, 0), Vector3(float(dim.get("x", 0.8)), float(dim.get("y", 0.8)), float(dim.get("z", 0.8))), float(ev["rotation_deg"]), mat)
					_ui.set_live_status("Mover '%s': %s" % [str(meta.get("name", aid)), str(ev.get("reason", ""))], Color(0.45, 0.95, 0.55) if ev["valid"] else Color(1.0, 0.4, 0.4))
			else:
				_ui.set_live_status("Mover: clique sobre um objeto posicionado para selecionar")

		BuilderConstants.ToolMode.WALL:
			if _wall_start_pt == null:
				_show_box_preview(snapped + Vector3(0, 1.5, 0), Vector3(0.3, 3.0, 0.3), 0.0, _mat_valid)
				_ui.set_live_status("Parede: clique para iniciar em (%.2f, %.2f)" % [snapped.x, snapped.z])
			else:
				var s: Vector3 = _wall_start_pt
				var v := SnapAndValidator.validate_wall_segment(s, snapped, floor_idx)
				var mid := (s + snapped) * 0.5
				var diff := snapped - s
				var len_w := maxf(0.25, Vector2(diff.x, diff.z).length())
				var yaw := rad_to_deg(atan2(-diff.z, diff.x))
				var h := BuilderConstants.get_floor_ceiling_height(floor_idx)
				_show_box_preview(mid + Vector3(0, h * 0.5, 0), Vector3(len_w, h, BuilderConstants.DEFAULT_WALL_THICKNESS), yaw, _mat_valid if v["valid"] else _mat_invalid)
				_ui.set_live_status("Parede: %.2f m (%s)" % [len_w, "Válida" if v["valid"] else str(v["reason"])])

		BuilderConstants.ToolMode.STAIR:
			var dir := Vector3.FORWARD.rotated(Vector3.UP, deg_to_rad(current_rotation_deg))
			var sv := SnapAndValidator.validate_stair_placement(snapped, dir, 6.0, 1.8, _world)
			_show_box_preview(snapped + dir * 3.0 + Vector3(0, 2.25, 0), Vector3(1.8, 4.5, 6.0), current_rotation_deg, _mat_valid if sv["valid"] else _mat_invalid)
			_ui.set_live_status("Escada 0→1: %s" % ("Válida" if sv["valid"] else str(sv["reason"])), Color(0.45, 0.95, 0.55) if sv["valid"] else Color(1.0, 0.4, 0.4))

		BuilderConstants.ToolMode.OBJECT:
			if selected_asset_id == "":
				return
			var meta := catalog.get_item(selected_asset_id)
			var ev := SnapAndValidator.evaluate_object_placement(meta, world_pos, current_rotation_deg, floor_idx, _world, use_sub_grid)
			_last_eval = ev
			var st: int = int(ev.get("state", BuilderConstants.PreviewState.VALID))
			var mat := _mat_valid if st == BuilderConstants.PreviewState.VALID else (_mat_snapped if st == BuilderConstants.PreviewState.SNAPPED else _mat_invalid)
			var dim: Dictionary = meta.get("dimensions", {"x": 0.8, "y": 0.8, "z": 0.8})
			var p: Vector3 = ev["position"]
			_show_box_preview(p + Vector3(0, float(dim.get("y", 0.8)) * 0.5, 0), Vector3(float(dim.get("x", 0.8)), float(dim.get("y", 0.8)), float(dim.get("z", 0.8))), float(ev["rotation_deg"]), mat)
			_ui.set_live_status(str(ev.get("reason", "")), Color(0.45, 0.95, 0.55) if ev["valid"] else Color(1.0, 0.4, 0.4))

		BuilderConstants.ToolMode.POOL:
			if floor_idx != 0:
				_ui.set_live_status("Piscinas só no térreo", Color(1.0, 0.4, 0.4))
				return
			var start: Vector3 = _pool_start_pt if _pool_start_pt != null else world_pos
			var rect := _pool_rect_from(start, world_pos)
			var erase := Input.is_key_pressed(KEY_SHIFT)
			var plan := plan_pool_rect(rect, erase)
			var ok := bool((plan["check"] as Dictionary)["ok"])
			_show_box_preview(Vector3(rect.get_center().x, 0.05, rect.get_center().y), Vector3(rect.size.x, 0.1, rect.size.y), 0.0, (_mat_snapped if erase else _mat_valid) if ok else _mat_invalid)
			var verb := "Apagar" if erase else "Piscina"
			if _pool_start_pt == null:
				_ui.set_live_status("%s: clique no primeiro canto ([Shift] apaga, [+]/[-] profundidade)" % verb)
			else:
				_ui.set_live_status("%s %.1f × %.1f m: %s" % [verb, rect.size.x, rect.size.y, str((plan["check"] as Dictionary)["reason"])], Color(0.45, 0.95, 0.55) if ok else Color(1.0, 0.4, 0.4))

		BuilderConstants.ToolMode.POOL_STAIR:
			var pid := _world.find_pool_at(world_pos, 0.8)
			if pid == "":
				_ui.set_live_status("Escada da piscina: aponte para a borda de uma piscina")
				return
			var pd := _world.get_pool_data(pid)
			var anchor := PoolShape.nearest_wall_anchor(pd, Vector2(world_pos.x, world_pos.z), 1.2)
			if anchor.is_empty():
				return
			anchor["width"] = 1.5
			var sv := PoolShape.stair_cells(pd, anchor)
			if bool(sv["ok"]):
				var r: Rect2 = sv["rect"]
				_show_box_preview(Vector3(r.get_center().x, float(pd["rim_y"]) - 0.3, r.get_center().y), Vector3(r.size.x, 0.6, r.size.y), 0.0, _mat_valid)
				_ui.set_live_status("Escada da piscina (%d degraus): clique para adicionar ou remover" % int(sv["steps"]), Color(0.45, 0.95, 0.55))
			else:
				_ui.set_live_status(str(sv["reason"]), Color(1.0, 0.4, 0.4))

		BuilderConstants.ToolMode.SURFACE:
			if _world.surface_layer == null or _world.surface_catalog == null:
				return
			var cfg := _world.surface_catalog.get_family(selected_surface_family)
			if cfg == null:
				return
			var chk := _world.surface_layer.can_place_at(selected_surface_family, floor_idx, world_pos)
			var cell := chk["cell"] as Vector2i
			var span := chk["span"] as Vector2i
			var pos := SurfaceAutotiler.grid_to_world(cell, span, 0.0)
			pos.y = BuilderConstants.get_floor_elevation_at(floor_idx, pos) + 0.03
			var ok := bool(chk.get("ok", false))
			_show_box_preview(pos, Vector3(cfg.tile_size_meters.x, 0.03, cfg.tile_size_meters.y), current_rotation_deg, _mat_valid if ok else _mat_invalid)
			_ui.set_live_status("%s: %s" % [cfg.display_name, str(chk.get("reason", ""))], Color(0.45, 0.95, 0.55) if ok else Color(1.0, 0.4, 0.4))

func _pool_rect_from(start: Vector3, cur: Vector3) -> Rect2:
	var c := PoolShape.CELL
	var x0 := floorf(minf(start.x, cur.x) / c) * c
	var z0 := floorf(minf(start.z, cur.z) / c) * c
	var x1 := (floorf(maxf(start.x, cur.x) / c) + 1.0) * c
	var z1 := (floorf(maxf(start.z, cur.z) / c) + 1.0) * c
	return Rect2(x0, z0, x1 - x0, z1 - z0)


## Pool data after adding (or, erase=true, cutting) `rect`. Adds to the pool the rect
## touches, or starts a new one. Returns {"id", "before", "after", "check"}.
func plan_pool_rect(rect: Rect2, erase: bool) -> Dictionary:
	var target := ""
	for p in _world.get_all_pools():
		var pd := p as Dictionary
		for r in PoolShape.ground_cutouts(pd):
			if r.intersects(rect.grow(0.01)):
				target = str(pd["id"])
				break
		if target != "":
			break
	if erase and target == "":
		return {"id": "", "check": {"ok": false, "reason": "Nenhuma piscina sob a área para apagar."}}
	var before: Dictionary = _world.get_pool_data(target) if target != "" else {}
	var after: Dictionary
	if before.is_empty():
		after = {
			"rects": [[rect.position.x, rect.position.y, rect.size.x, rect.size.y]],
			"rim_y": BuilderConstants.get_floor_elevation(0),
			"depth": PoolShape.DEFAULT_DEPTH,
		}
	else:
		after = before.duplicate(true)
		var cells := PoolShape.cells_of(before)
		for cc in PoolShape.cells_in_rect(rect):
			if erase:
				cells.erase(cc)
			else:
				cells[cc] = true
		after["rects"] = PoolShape.rects_from_cells(cells)
		# Stairs that no longer fit are dropped with the cells under them.
		var kept: Array = []
		for st in after.get("stairs", []):
			if bool(PoolShape.stair_cells(after, st as Dictionary, cells)["ok"]):
				kept.append(st)
		after["stairs"] = kept
	if erase and PoolShape.cells_of(after).is_empty():
		return {"id": target, "before": before, "after": {}, "check": {"ok": true, "reason": "Piscina removida."}}
	var check: Dictionary = _world.validate_pool(after, target)
	return {"id": target, "before": before, "after": after, "check": check}


func apply_pool_rect(rect: Rect2, erase: bool) -> Dictionary:
	var plan := plan_pool_rect(rect, erase)
	var check: Dictionary = plan["check"]
	if not bool(check["ok"]):
		return check
	var pid := str(plan["id"])
	if pid == "":
		pid = _world.reserve_id("pool")
	var cmd := BuilderCommandStack.SetPoolCommand.new(pid, plan["before"], plan["after"], "Pool Shape")
	command_stack.execute_command(cmd, _world)
	return {"ok": true, "reason": "Piscina atualizada.", "id": pid}


## Adds a stair on the pool wall nearest to `world_pos`, or removes the stair there.
func toggle_pool_stair(world_pos: Vector3) -> Dictionary:
	var pid := _world.find_pool_at(world_pos, 0.8)
	if pid == "":
		return {"ok": false, "reason": "Clique na borda de uma piscina."}
	var before := _world.get_pool_data(pid)
	var after := before.duplicate(true)
	var stairs: Array = after.get("stairs", [])
	var p2 := Vector2(world_pos.x, world_pos.z)
	for i in range(stairs.size()):
		var sv := PoolShape.stair_cells(before, stairs[i] as Dictionary)
		if bool(sv["ok"]) and (sv["rect"] as Rect2).grow(0.3).has_point(p2):
			stairs.remove_at(i)
			after["stairs"] = stairs
			command_stack.execute_command(BuilderCommandStack.SetPoolCommand.new(pid, before, after, "Pool Stair"), _world)
			return {"ok": true, "reason": "Escada da piscina removida."}
	var anchor := PoolShape.nearest_wall_anchor(before, p2, 1.2)
	if anchor.is_empty():
		return {"ok": false, "reason": "Clique perto de uma parede da piscina."}
	anchor["width"] = 1.5
	var sv2 := PoolShape.stair_cells(before, anchor)
	if not bool(sv2["ok"]):
		return {"ok": false, "reason": str(sv2["reason"])}
	stairs.append(anchor)
	after["stairs"] = stairs
	command_stack.execute_command(BuilderCommandStack.SetPoolCommand.new(pid, before, after, "Pool Stair"), _world)
	return {"ok": true, "reason": "Escada adicionada à piscina."}


## Deepens (step > 0) or raises the floor of the pool under `world_pos`.
func change_pool_depth(world_pos: Vector3, step: float) -> Dictionary:
	var pid := _world.find_pool_at(world_pos, 0.8)
	if pid == "":
		_ui.set_status("Aponte para uma piscina para mudar a profundidade", Color(1.0, 0.8, 0.3))
		return {"ok": false}
	var before := _world.get_pool_data(pid)
	var after := before.duplicate(true)
	var depth := clampf(float(before.get("depth", PoolShape.DEFAULT_DEPTH)) + step, PoolShape.MIN_DEPTH, PoolShape.MAX_DEPTH)
	if is_equal_approx(depth, float(before.get("depth", 0.0))):
		return {"ok": false}
	after["depth"] = depth
	command_stack.execute_command(BuilderCommandStack.SetPoolCommand.new(pid, before, after, "Pool Depth"), _world)
	_ui.set_status("Profundidade da piscina: %.1f m" % depth, Color(0.45, 0.95, 0.55))
	return {"ok": true, "depth": depth}


func _handle_left_click(world_pos: Vector3) -> bool:
	var floor_idx := _floor_mgr.active_floor
	var snapped := SnapAndValidator.snap_position(world_pos, floor_idx, use_sub_grid)

	match current_tool:
		BuilderConstants.ToolMode.SELECT:
			if _selected_object_id == "":
				for obj in _world.get_placed_objects_on_floor(floor_idx):
					var od := obj as Dictionary
					var pa: Array = od.get("position", [0, 0, 0])
					var op := Vector3(float(pa[0]), float(pa[1]), float(pa[2]))
					if op.distance_to(world_pos) <= 1.25:
						current_rotation_deg = float(od.get("rotation_deg", 0.0))
						_ui.set_rotation_deg(current_rotation_deg)
						_set_selected_object(str(od["id"]))
						_ui.set_status("%s selecionado · clique no destino para mover" % str(catalog.get_item(str(od.get("asset_id", ""))).get("name", od.get("asset_id", ""))), Color(0.45, 0.88, 1.0))
						return true
				_ui.set_status("Nenhum objeto próximo ao cursor neste pavimento")
				return true
			else:
				var od := _world.get_object_data(_selected_object_id)
				if od.is_empty():
					_set_selected_object("")
					return true
				var aid := str(od.get("asset_id", ""))
				var meta := catalog.get_item(aid)
				var ev := SnapAndValidator.evaluate_object_placement(meta, world_pos, current_rotation_deg, floor_idx, _world, use_sub_grid, _selected_object_id)
				if not ev.get("valid", false):
					_ui.set_status(str(ev.get("reason", "Destino inválido")), Color(1.0, 0.4, 0.4))
					return true
				var pos_arr: Array = od.get("position", [0, 0, 0])
				var old_pos := Vector3(float(pos_arr[0]), float(pos_arr[1]), float(pos_arr[2]))
				var new_pos: Vector3 = ev["position"]
				var old_rot := float(od.get("rotation_deg", 0.0))
				var old_parent := str(od.get("parent_instance_id", ""))
				var old_conns: Array = od.get("connections", [])
				var new_parent := str(ev.get("parent_instance_id", ""))
				var new_conns: Array = ev.get("connections", [])
				var cmd := BuilderCommandStack.MoveRotateObjectCommand.new(
					_selected_object_id,
					old_pos,
					old_rot,
					new_pos,
					float(ev["rotation_deg"]),
					old_parent,
					new_parent,
					old_conns,
					new_conns
				)
				command_stack.execute_command(cmd, _world)
				_set_selected_object("")
				_clear_preview()
				_ui.set_status("Objeto movido com sucesso", Color(0.45, 0.95, 0.55))
				return true

		BuilderConstants.ToolMode.WALL:
			if _wall_start_pt == null:
				_wall_start_pt = snapped
				return true
			var s: Vector3 = _wall_start_pt
			var v := SnapAndValidator.validate_wall_segment(s, snapped, floor_idx)
			if not v["valid"]:
				_ui.set_status(str(v["reason"]), Color(1.0, 0.4, 0.4))
				return true
			var cmd := BuilderCommandStack.AddWallCommand.new(floor_idx, s, snapped)
			command_stack.execute_command(cmd, _world)
			_wall_start_pt = null
			_clear_preview()
			_ui.set_status("Parede construída (%.2f m)" % float(v["length"]), Color(0.45, 0.95, 0.55))
			return true

		BuilderConstants.ToolMode.DOOR, BuilderConstants.ToolMode.WINDOW:
			var surf := _world.find_nearest_wall_surface(world_pos, floor_idx, 1.5)
			if not surf.get("found", false):
				_ui.set_status("Clique próximo a uma parede para inserir abertura", Color(1.0, 0.4, 0.4))
				return true
			var is_door := (current_tool == BuilderConstants.ToolMode.DOOR)
			var op_w := 1.2 if is_door else 1.3
			var op_h := 2.2 if is_door else 1.3
			var sill_y := 0.0 if is_door else 1.0
			var wd: Dictionary = surf["wall_data"]
			var val := SnapAndValidator.validate_opening_on_wall(wd, world_pos, op_w, op_h, sill_y)
			if not val.get("valid", false):
				_ui.set_status(str(val.get("reason", "Abertura inválida")), Color(1.0, 0.4, 0.4))
				return true
			var op_data := {
				"kind": "door" if is_door else "window",
				"asset_id": selected_asset_id if selected_asset_id != "" else ("door_classic" if is_door else "window_arched"),
				"offset": float(val["offset"]),
				"width": op_w,
				"height": op_h,
				"sill_y": sill_y,
			}
			var cmd := BuilderCommandStack.AddOpeningCommand.new(str(surf["wall_id"]), op_data)
			command_stack.execute_command(cmd, _world)
			_ui.set_status("Abertura inserida na parede", Color(0.45, 0.95, 0.55))
			return true

		BuilderConstants.ToolMode.STAIR:
			var dir := Vector3.FORWARD.rotated(Vector3.UP, deg_to_rad(current_rotation_deg))
			var sv := SnapAndValidator.validate_stair_placement(snapped, dir, 6.0, 1.8, _world)
			if not sv.get("valid", false):
				_ui.set_status(str(sv.get("reason", "Escada inválida")), Color(1.0, 0.4, 0.4))
				return true
			var sdata := {
				"from_floor": 0,
				"to_floor": 1,
				"start": [snapped.x, 0.0, snapped.z],
				"direction": [dir.x, 0.0, dir.z],
				"length": 6.0,
				"width": 1.8,
			}
			var cmd := BuilderCommandStack.AddStairCommand.new(sdata)
			command_stack.execute_command(cmd, _world)
			_ui.set_status("Escada conectando Térreo → 2º Andar construída", Color(0.45, 0.95, 0.55))
			return true

		BuilderConstants.ToolMode.OBJECT:
			if selected_asset_id == "":
				_ui.set_status("Selecione um objeto no catálogo", Color(1.0, 0.8, 0.3))
				return true
			if not _has_available_store_stock(selected_asset_id):
				_ui.set_status("Sem unidades livres no inventário — adquira na Loja [TAB]", Color(1.0, 0.72, 0.32))
				return true
			var meta := catalog.get_item(selected_asset_id)
			var ev := SnapAndValidator.evaluate_object_placement(meta, world_pos, current_rotation_deg, floor_idx, _world, use_sub_grid)
			if not ev.get("valid", false):
				_ui.set_status(str(ev.get("reason", "Posicionamento inválido")), Color(1.0, 0.4, 0.4))
				return true
			var p: Vector3 = ev["position"]
			var odata := {
				"asset_id": selected_asset_id,
				"floor": floor_idx,
				"position": [p.x, p.y, p.z],
				"rotation_deg": float(ev["rotation_deg"]),
				"parent_instance_id": str(ev.get("parent_instance_id", "")),
				"connections": ev.get("connections", []),
			}
			var cmd := BuilderCommandStack.PlaceObjectCommand.new(odata)
			command_stack.execute_command(cmd, _world)
			_ui.set_status("Objeto '%s' posicionado" % str(meta.get("name", selected_asset_id)), Color(0.45, 0.95, 0.55))
			return true

		BuilderConstants.ToolMode.VOID_ZONE:
			if _void_start_pt == null:
				_void_start_pt = snapped
				_ui.set_status("Vazio 2P: clique no canto oposto")
				return true
			var vs: Vector3 = _void_start_pt
			var rect := Rect2(minf(vs.x, snapped.x), minf(vs.z, snapped.z), maxf(1.0, absf(snapped.x - vs.x)), maxf(1.0, absf(snapped.z - vs.z)))
			var zid := "void_%d_%d" % [int(rect.position.x * 10), int(rect.position.y * 10)]
			var cmd := BuilderCommandStack.ToggleVoidZoneCommand.new(zid, rect, true)
			command_stack.execute_command(cmd, _world)
			_void_start_pt = null
			_ui.set_status("Área de pé-direito duplo registrada", Color(0.45, 0.95, 0.55))
			return true

		BuilderConstants.ToolMode.POOL:
			if floor_idx != 0:
				_ui.set_status("Piscinas só no térreo", Color(1.0, 0.4, 0.4))
				return true
			if _pool_start_pt == null:
				_pool_start_pt = world_pos
				_ui.set_status("Piscina: clique no canto oposto ([Shift] apaga)")
				return true
			var prect := _pool_rect_from(_pool_start_pt, world_pos)
			_pool_start_pt = null
			var res := apply_pool_rect(prect, _pool_erase_mod)
			_clear_preview()
			_ui.set_status(str(res["reason"]), Color(0.45, 0.95, 0.55) if bool(res["ok"]) else Color(1.0, 0.4, 0.4))
			return true

		BuilderConstants.ToolMode.POOL_STAIR:
			var sres := toggle_pool_stair(world_pos)
			_ui.set_status(str(sres["reason"]), Color(0.45, 0.95, 0.55) if bool(sres["ok"]) else Color(1.0, 0.4, 0.4))
			return true

		BuilderConstants.ToolMode.SURFACE:
			_is_dragging_surface = true
			_last_surface_cell = null
			_place_surface_drag_to(world_pos)
			return true

		BuilderConstants.ToolMode.REMOVE:
			# Remove nearest surface tile, object, or wall near cursor
			if _world.surface_layer != null:
				var sq := _world.surface_layer.get_surface_at(world_pos, floor_idx)
				if sq.get("found", false):
					var cmd_s := BuilderCommandStack.RemoveSurfaceTileCommand.new(str(sq["tile_id"]))
					command_stack.execute_command(cmd_s, _world)
					_ui.set_status("Piso modular removido", Color(0.95, 0.78, 0.35))
					return true
			for obj in _world.get_placed_objects_on_floor(floor_idx):
				var od := obj as Dictionary
				var pa: Array = od.get("position", [0, 0, 0])
				var op := Vector3(float(pa[0]), float(pa[1]), float(pa[2]))
				if op.distance_to(world_pos) < 1.1:
					var cmd := BuilderCommandStack.RemoveObjectCommand.new(str(od["id"]))
					command_stack.execute_command(cmd, _world)
					_ui.set_status("Objeto removido", Color(0.95, 0.78, 0.35))
					return true
			var surf := _world.find_nearest_wall_surface(world_pos, floor_idx, 1.0)
			if surf.get("found", false):
				var cmd := BuilderCommandStack.RemoveWallCommand.new(str(surf["wall_id"]))
				command_stack.execute_command(cmd, _world)
				_ui.set_status("Parede (e aberturas dependentes) removida", Color(0.95, 0.78, 0.35))
				return true
			if floor_idx == 0:
				var rpid := _world.find_pool_at(world_pos)
				if rpid != "":
					var cmd_p := BuilderCommandStack.SetPoolCommand.new(rpid, _world.get_pool_data(rpid), {}, "Remove Pool")
					command_stack.execute_command(cmd_p, _world)
					_ui.set_status("Piscina removida (fundo, paredes, escadas e água)", Color(0.95, 0.78, 0.35))
					return true
			return true

	return false

# --- Selected object (Mover) — BUILD-UI inspector ---------------------------------

func get_selected_object_id() -> String:
	return _selected_object_id


## Facts the inspector shows: what the builder really stores for the object.
func get_selected_object_info() -> Dictionary:
	if _selected_object_id == "" or _world == null:
		return {}
	var od := _world.get_object_data(_selected_object_id)
	if od.is_empty():
		return {}
	var aid := str(od.get("asset_id", ""))
	var meta: Dictionary = catalog.get_item(aid) if catalog != null else {}
	var pa: Array = od.get("position", [0, 0, 0])
	var cat := str(meta.get("category", ""))
	var cat_label := BuilderCatalogPanel.category_label(cat) if cat != "" else ""
	var sub := str(meta.get("subcategory", ""))
	if sub != "":
		cat_label += " · " + sub.capitalize()
	return {
		"id": _selected_object_id,
		"asset_id": aid,
		"asset": meta,
		"name": str(meta.get("name", aid)),
		"category": cat,
		"category_label": cat_label,
		"floor": int(od.get("floor", 0)),
		"position": Vector3(float(pa[0]), float(pa[1]), float(pa[2])),
		"rotation_deg": float(od.get("rotation_deg", 0.0)),
		"dimensions": meta.get("dimensions", {}),
		"support_type": str(meta.get("support_type", "floor")),
		"duplicate_blocked": not _has_available_store_stock(aid),
	}


func _set_selected_object(object_id: String) -> void:
	_selected_object_id = object_id
	_refresh_selection_ui()


func _refresh_selection_ui() -> void:
	if _ui == null:
		return
	if _selected_object_id != "" and _world != null and _world.get_object_data(_selected_object_id).is_empty():
		_selected_object_id = "" # removed by undo/redo or another command
	_ui.set_selected_object(get_selected_object_info())


func deselect_object() -> void:
	_set_selected_object("")
	_clear_preview()


## Removes the selected object through the command stack (undo restores it).
func remove_selected_object() -> bool:
	if _selected_object_id == "":
		return false
	var oid := _selected_object_id
	var name_txt := str(get_selected_object_info().get("name", ""))
	_set_selected_object("")
	_clear_preview()
	command_stack.execute_command(BuilderCommandStack.RemoveObjectCommand.new(oid), _world)
	_ui.set_status("'%s' removido — Ctrl+Z desfaz" % name_txt, Color(0.95, 0.78, 0.35))
	return true


## Starts placing another unit of the selected asset with the same rotation: the next
## click places it through PlaceObjectCommand (same validation and store stock checks).
func duplicate_selected_object() -> bool:
	var info := get_selected_object_info()
	if info.is_empty():
		return false
	var aid := str(info["asset_id"])
	var rot := float(info["rotation_deg"])
	select_asset(aid)
	if current_tool != BuilderConstants.ToolMode.OBJECT:
		select_tool(BuilderConstants.ToolMode.OBJECT)
		selected_asset_id = aid
	current_rotation_deg = rot
	_ui.set_rotation_deg(rot)
	_ui.set_status("Duplicar '%s': clique no destino" % str(info["name"]), MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	return true


func _clear_preview() -> void:
	if _preview_root == null:
		return
	for c in _preview_root.get_children():
		c.queue_free()
	_preview_root.visible = false

func _show_box_preview(center_pos: Vector3, size_vec: Vector3, yaw_deg: float, mat: Material) -> void:
	_preview_root.visible = true
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size_vec
	mi.mesh = bm
	mi.material_override = mat
	mi.position = center_pos
	mi.rotation_degrees.y = yaw_deg
	_preview_root.add_child(mi)
