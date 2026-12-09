extends Node3D

## Interactive Lot & Expandable Terrain System built directly on `mapa.glb` (from `mapa.blend`).
## Automatically discovers the 16 10x10m lots in `mapa.blend`, maps them to
## TerrainRegion + TerrainChunk + BuildableArea, and lets the user click lots in 3D
## to preview, unlock, auto-level, build (direct or foundation on 0.5m grid), and save/load.

const MAPA_GLB := preload("res://assets/models/mapa.glb")

enum ToolMode { INSPECT_AND_EXPAND, BUILD_DIRECT, BUILD_FOUNDATION }

var property: TerrainProperty
var cam_rig: IsometricCameraRig
var mapa_instance: Node3D
var lot_nodes: Dictionary = {}  # region_id -> MeshInstance3D
var lot_overlays_root: Node3D
var structures_root: Node3D
var props_root: Node3D
var preview_root: Node3D
var placement_ghost: MeshInstance3D

var _selected_region_id: String = ""
var _selected_preview_id: String = ""
var _tool_mode: ToolMode = ToolMode.INSPECT_AND_EXPAND
var _structure_size: Vector2 = Vector2(3.0, 2.5)
var _hover_rect: Rect2 = Rect2()
var _hover_valid: bool = false
var _glb_cache: Dictionary = {}

var _info_label: Label
var _status_label: Label
var _unlock_btn: Button
var _level_btn: Button


func _ready() -> void:
	_setup_environment()
	_setup_camera()

	property = TerrainProperty.new()
	_load_mapa_and_build_lots()

	_build_hud()
	_refresh_lot_visuals()
	_refresh_ui()

	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--screenshot-mapa="):
			_run_screenshot_tour(arg.trim_prefix("--screenshot-mapa="))
			break


func _setup_environment() -> void:
	var we := WorldEnvironment.new()
	var env := Environment.new()
	var sky := Sky.new()
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.36, 0.60, 0.86)
	sky_mat.sky_horizon_color = Color(0.76, 0.85, 0.92)
	sky_mat.ground_bottom_color = Color(0.24, 0.27, 0.22)
	sky_mat.ground_horizon_color = Color(0.60, 0.66, 0.58)
	sky.sky_material = sky_mat
	env.sky = sky
	env.background_mode = Environment.BG_SKY
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = 0.68
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	we.environment = env
	add_child(we)

	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-48.0, 35.0, 0.0)
	sun.light_energy = 1.25
	sun.light_color = Color(1.0, 0.96, 0.89)
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 110.0
	add_child(sun)


func _setup_camera() -> void:
	cam_rig = IsometricCameraRig.new()
	cam_rig.name = "IsometricCameraRig"
	cam_rig.mode = IsometricCameraRig.Mode.FREE
	cam_rig.bounds_min = Vector2(-12.0, -52.0)
	cam_rig.bounds_max = Vector2(52.0, 12.0)
	cam_rig.max_ortho_size = 42.0
	add_child(cam_rig)
	# Focus near the starting lot (X=5..15, Z=-15..-5)
	cam_rig.focus_world_point(Vector3(12.0, 0.5, -12.0), 22.0)


func _load_mapa_and_build_lots() -> void:
	mapa_instance = MAPA_GLB.instantiate() as Node3D
	mapa_instance.name = "MapaBlendRoot"
	add_child(mapa_instance)

	lot_overlays_root = Node3D.new()
	lot_overlays_root.name = "LotOverlays"
	add_child(lot_overlays_root)

	props_root = Node3D.new()
	props_root.name = "LotProps"
	add_child(props_root)

	structures_root = Node3D.new()
	structures_root.name = "LotStructures"
	add_child(structures_root)

	preview_root = Node3D.new()
	preview_root.name = "LotPreview"
	add_child(preview_root)

	placement_ghost = MeshInstance3D.new()
	placement_ghost.name = "PlacementGhost"
	placement_ghost.visible = false
	add_child(placement_ghost)

	var meshes: Array[MeshInstance3D] = []
	_collect_meshes(mapa_instance, meshes)

	var backdrop_mat := StandardMaterial3D.new()
	backdrop_mat.albedo_color = Color(0.28, 0.45, 0.25)
	backdrop_mat.roughness = 0.92

	var cube_mat := StandardMaterial3D.new()
	cube_mat.albedo_color = Color(0.85, 0.72, 0.45)
	cube_mat.roughness = 0.75

	var lot_entries: Array[Dictionary] = []

	for mi in meshes:
		var aabb := mi.global_transform * mi.get_aabb()
		var sx := aabb.size.x
		var sz := aabb.size.z

		# Identify the 16 10x10m lot planes from mapa.blend
		if absf(sx - 10.0) < 0.6 and absf(sz - 10.0) < 0.6 and aabb.size.y < 0.5:
			var gx := int(roundf(aabb.position.x / 10.0))
			var gz := int(roundf((aabb.position.z + 40.0) / 10.0))
			lot_entries.append({
				"mesh": mi,
				"rect": Rect2(aabb.position.x, aabb.position.z, sx, sz),
				"grid": Vector2i(gx, gz),
				"y": aabb.position.y,
			})
		elif mi.name.begins_with("Cubo"):
			mi.material_override = cube_mat
		elif mi.name.begins_with("Plano_001") or mi.name.begins_with("Plano.001") or sx > 45.0:
			mi.material_override = backdrop_mat
			_ensure_trimesh_collision(mi)
		elif mi.name == "Plano" or (absf(sx - 40.0) < 1.0 and absf(sz - 40.0) < 1.0):
			# Hide the aggregate 40x40 GeometryNodes plane so individual 10x10 lot planes render cleanly
			mi.visible = false

	lot_entries.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var ga: Vector2i = a["grid"]
		var gb: Vector2i = b["grid"]
		return ga.y < gb.y if ga.y != gb.y else ga.x < gb.x
	)

	property.regions.clear()
	property.chunks.clear()
	property.structures.clear()

	for entry in lot_entries:
		var gx: int = entry["grid"].x
		var gz: int = entry["grid"].y
		var rect: Rect2 = entry["rect"]
		var mi: MeshInstance3D = entry["mesh"]
		var rid := "lot_%d_%d" % [gx, gz]
		# Start with the front-left corner lot (0, 3) unlocked where Cubo/Cubo.001 sit at X[0..1], Z[-1..0]
		var is_start := (gx == 0 and gz == 3)
		var region := TerrainRegion.new(
			rid,
			"Lote (%d, %d)" % [gx, gz],
			Vector2i(gx, gz),
			rect,
			is_start,
			"meadow_grove" if (gx + gz) % 2 == 0 else "rocky_terrace",
			400 + gx * 17 + gz * 31
		)
		var pad_rect := rect.grow(-1.0)  # 8x8m buildable lot inside 10x10m parcel
		region.buildable_areas.append(BuildableArea.new(
			"area_%s" % rid,
			rid,
			"Área Preparável %s" % region.display_name,
			pad_rect
		))
		property.regions[rid] = region
		lot_nodes[rid] = mi
		_ensure_lot_collision(mi, rid)

		if is_start:
			_selected_region_id = rid


func _collect_meshes(node: Node, out: Array[MeshInstance3D]) -> void:
	if node is MeshInstance3D:
		out.append(node as MeshInstance3D)
	for child in node.get_children():
		_collect_meshes(child, out)


func _ensure_trimesh_collision(mi: MeshInstance3D) -> void:
	if mi.mesh == null:
		return
	var sb := StaticBody3D.new()
	var cs := CollisionShape3D.new()
	cs.shape = mi.mesh.create_trimesh_shape()
	sb.add_child(cs)
	mi.add_child(sb)


func _ensure_lot_collision(mi: MeshInstance3D, region_id: String) -> void:
	if mi.mesh == null:
		return
	var sb := StaticBody3D.new()
	sb.name = "LotBody"
	sb.set_meta("lot_region_id", region_id)
	var cs := CollisionShape3D.new()
	cs.shape = mi.mesh.create_trimesh_shape()
	sb.add_child(cs)
	mi.add_child(sb)


func _refresh_lot_visuals() -> void:
	for child in lot_overlays_root.get_children():
		child.queue_free()
	for child in props_root.get_children():
		child.queue_free()

	var unlocked_mat := StandardMaterial3D.new()
	unlocked_mat.albedo_color = Color(0.32, 0.56, 0.27)
	unlocked_mat.roughness = 0.88

	var prepared_mat := StandardMaterial3D.new()
	prepared_mat.albedo_color = Color(0.42, 0.62, 0.32)
	prepared_mat.roughness = 0.85

	var locked_mat := StandardMaterial3D.new()
	locked_mat.albedo_color = Color(0.22, 0.26, 0.24, 0.55)
	locked_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	locked_mat.roughness = 0.95

	var avail_ids: Array[String] = []
	for avail in property.get_available_expansion_regions():
		avail_ids.append(avail.id)

	var avail_mat := StandardMaterial3D.new()
	avail_mat.albedo_color = Color(0.27, 0.38, 0.34, 0.72)
	avail_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	avail_mat.roughness = 0.90

	for rid in lot_nodes.keys():
		var mi := lot_nodes[rid] as MeshInstance3D
		var region := property.get_region(rid)
		if region == null:
			continue

		if region.unlocked:
			var is_prep := not region.buildable_areas.is_empty() and region.buildable_areas[0].is_prepared
			mi.material_override = prepared_mat if is_prep else unlocked_mat
			_add_lot_border(lot_overlays_root, region.world_bounds, 0.06, Color(0.45, 0.88, 0.45, 0.70) if is_prep else Color(0.92, 0.78, 0.34, 0.55), 0.03)
			_spawn_lot_props(region)
		elif avail_ids.has(rid):
			mi.material_override = avail_mat
			_add_lot_border(lot_overlays_root, region.world_bounds, 0.05, Color(0.42, 0.75, 0.88, 0.45), 0.02)
		else:
			mi.material_override = locked_mat

	_rebuild_structures()
	_show_region_preview(_selected_preview_id)


func _spawn_lot_props(region: TerrainRegion) -> void:
	if not region.buildable_areas.is_empty() and region.buildable_areas[0].is_prepared:
		return  # Prepared lots are cleared for building

	var rng := RandomNumberGenerator.new()
	rng.seed = region.props_seed
	var paths := [
		"res://assets/models/nature/trees/common_tree_2.glb",
		"res://assets/models/nature/bushes/bush_common_flowers.glb",
		"res://assets/models/nature/rocks/rock_medium_1.glb",
		"res://assets/models/nature/flowers/flower_3_group.glb",
	]
	var b := region.world_bounds.grow(-1.2)
	for i in range(4):
		var wx := rng.randf_range(b.position.x, b.end.x)
		var wz := rng.randf_range(b.position.y, b.end.y)
		if Vector2(wx, wz).distance_to(Vector2(0.5, -0.5)) < 1.8:
			continue  # Keep Cubo/Cubo.001 clear
		var packed := _load_glb(paths[i % paths.size()])
		if packed == null:
			continue
		var inst := packed.instantiate() as Node3D
		if inst != null:
			inst.position = Vector3(wx, 0.0, wz)
			inst.rotation.y = rng.randf_range(0.0, TAU)
			var sc := rng.randf_range(0.8, 1.1)
			inst.scale = Vector3(sc, sc, sc)
			props_root.add_child(inst)


func _load_glb(res_path: String) -> PackedScene:
	if _glb_cache.has(res_path):
		return _glb_cache[res_path] as PackedScene
	if not ResourceLoader.exists(res_path):
		return null
	var packed := ResourceLoader.load(res_path) as PackedScene
	if packed != null:
		_glb_cache[res_path] = packed
	return packed


func _show_region_preview(region_id: String) -> void:
	_selected_preview_id = region_id
	for child in preview_root.get_children():
		child.queue_free()
	if region_id.is_empty():
		return
	var region := property.get_region(region_id)
	if region == null or region.unlocked:
		_selected_preview_id = ""
		return

	_add_lot_border(preview_root, region.world_bounds, 0.14, Color(0.25, 0.90, 1.0, 0.95), 0.10)
	var center := region.world_bounds.get_center()
	var lbl := Label3D.new()
	lbl.text = "%s\n10m × 10m (Prévia)" % region.display_name
	lbl.position = Vector3(center.x, 2.2, center.y)
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.font_size = 44
	lbl.modulate = Color(0.85, 0.98, 1.0)
	lbl.outline_modulate = Color(0.05, 0.10, 0.15)
	lbl.outline_size = 8
	preview_root.add_child(lbl)


func _add_lot_border(parent: Node3D, rect: Rect2, thickness: float, color: Color, y: float) -> void:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.emission_enabled = true
	mat.emission = color
	mat.emission_energy_multiplier = 0.65
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA

	var segs := [
		{"pos": Vector2(rect.get_center().x, rect.position.y), "size": Vector2(rect.size.x, thickness)},
		{"pos": Vector2(rect.get_center().x, rect.end.y), "size": Vector2(rect.size.x, thickness)},
		{"pos": Vector2(rect.position.x, rect.get_center().y), "size": Vector2(thickness, rect.size.y)},
		{"pos": Vector2(rect.end.x, rect.get_center().y), "size": Vector2(thickness, rect.size.y)},
	]
	for seg in segs:
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(seg["size"].x, 0.06, seg["size"].y)
		mi.mesh = bm
		mi.material_override = mat
		mi.position = Vector3(seg["pos"].x, y, seg["pos"].y)
		parent.add_child(mi)


func _rebuild_structures() -> void:
	for child in structures_root.get_children():
		child.queue_free()

	var wood_mat := StandardMaterial3D.new()
	wood_mat.albedo_color = Color(0.56, 0.38, 0.22)
	var stone_mat := StandardMaterial3D.new()
	stone_mat.albedo_color = Color(0.50, 0.52, 0.56)
	var trim_mat := StandardMaterial3D.new()
	trim_mat.albedo_color = Color(0.30, 0.20, 0.13)

	for s_val in property.structures.values():
		var rec := s_val as Dictionary
		var r_arr: Array = rec.get("rect", [0.0, 0.0, 2.0, 2.0])
		var rect := Rect2(float(r_arr[0]), float(r_arr[1]), float(r_arr[2]), float(r_arr[3]))
		var use_found := bool(rec.get("use_foundation", false))
		var base_y := 0.45 if use_found else 0.0
		var cx := rect.get_center().x
		var cz := rect.get_center().y

		var holder := Node3D.new()
		structures_root.add_child(holder)

		if use_found:
			_add_box(holder, Vector3(cx, 0.22, cz), Vector3(rect.size.x - 0.12, 0.44, rect.size.y - 0.12), stone_mat)
			_add_box(holder, Vector3(cx, base_y + 0.07, cz), Vector3(rect.size.x, 0.14, rect.size.y), wood_mat)
		else:
			_add_box(holder, Vector3(cx, 0.06, cz), Vector3(rect.size.x, 0.12, rect.size.y), wood_mat)

		var top_y := base_y + (0.14 if use_found else 0.12)
		for px in [rect.position.x + 0.15, rect.end.x - 0.15]:
			for pz in [rect.position.y + 0.15, rect.end.y - 0.15]:
				_add_box(holder, Vector3(px, top_y + 0.65, pz), Vector3(0.16, 1.30, 0.16), trim_mat)


func _add_box(parent: Node3D, pos: Vector3, size: Vector3, mat: Material) -> void:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)


func _build_hud() -> void:
	var canvas := CanvasLayer.new()
	add_child(canvas)

	var panel := PanelContainer.new()
	panel.position = Vector2(16, 16)
	panel.custom_minimum_size = Vector2(325, 0)
	canvas.add_child(panel)

	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.09, 0.11, 0.14, 0.90)
	style.border_width_left = 2
	style.border_width_right = 2
	style.border_width_top = 2
	style.border_width_bottom = 2
	style.border_color = Color(0.35, 0.55, 0.45, 0.9)
	style.corner_radius_top_left = 8
	style.corner_radius_top_right = 8
	style.corner_radius_bottom_left = 8
	style.corner_radius_bottom_right = 8
	style.content_margin_left = 12
	style.content_margin_right = 12
	style.content_margin_top = 10
	style.content_margin_bottom = 10
	panel.add_theme_stylebox_override("panel", style)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 6)
	panel.add_child(vbox)

	var title := Label.new()
	title.text = "AI MANSION — Teste de Lotes (mapa.blend)"
	title.add_theme_font_size_override("font_size", 14)
	title.add_theme_color_override("font_color", Color(0.96, 0.90, 0.72))
	vbox.add_child(title)

	_info_label = Label.new()
	_info_label.add_theme_font_size_override("font_size", 12)
	vbox.add_child(_info_label)

	vbox.add_child(HSeparator.new())

	_unlock_btn = Button.new()
	_unlock_btn.text = "Confirmar Desbloqueio do Lote Selecionado"
	_unlock_btn.pressed.connect(_on_confirm_unlock)
	vbox.add_child(_unlock_btn)

	_level_btn = Button.new()
	_level_btn.text = "Preparar / Nivelar Lote Selecionado"
	_level_btn.pressed.connect(_on_level_selected)
	vbox.add_child(_level_btn)

	var mode_row := HBoxContainer.new()
	vbox.add_child(mode_row)
	var b_sel := Button.new()
	b_sel.text = "Selecionar Lote"
	b_sel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b_sel.pressed.connect(func() -> void: _set_tool_mode(ToolMode.INSPECT_AND_EXPAND))
	mode_row.add_child(b_sel)

	var b_dir := Button.new()
	b_dir.text = "Solo (0.5m)"
	b_dir.pressed.connect(func() -> void: _set_tool_mode(ToolMode.BUILD_DIRECT))
	mode_row.add_child(b_dir)

	var b_fnd := Button.new()
	b_fnd.text = "Fundação"
	b_fnd.pressed.connect(func() -> void: _set_tool_mode(ToolMode.BUILD_FOUNDATION))
	mode_row.add_child(b_fnd)

	var io_row := HBoxContainer.new()
	vbox.add_child(io_row)
	var b_save := Button.new()
	b_save.text = "Salvar"
	b_save.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b_save.pressed.connect(_on_save)
	io_row.add_child(b_save)

	var b_load := Button.new()
	b_load.text = "Carregar"
	b_load.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b_load.pressed.connect(_on_load)
	io_row.add_child(b_load)

	var b_clr := Button.new()
	b_clr.text = "Limpar Estruturas"
	b_clr.pressed.connect(_on_clear_structures)
	io_row.add_child(b_clr)

	_status_label = Label.new()
	_status_label.add_theme_font_size_override("font_size", 11)
	_status_label.add_theme_color_override("font_color", Color(0.78, 0.92, 0.80))
	_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_status_label.text = "Clique em qualquer lote adjacente no mapa 3D para pré-visualizar e desbloquear."
	vbox.add_child(_status_label)


func _refresh_ui() -> void:
	var unlocked := property.get_unlocked_regions().size()
	var total := property.regions.size()
	var prep := 0
	for a in property.get_all_buildable_areas(true):
		if a.is_prepared:
			prep += 1
	_info_label.text = (
		"Lotes desbloqueados: %d / %d (10m × 10m)\n"
		+ "Lotes preparados: %d | Estruturas: %d\n"
		+ "Lote ativo: %s"
	) % [unlocked, total, prep, property.structures.size(), _selected_region_id if not _selected_region_id.is_empty() else "nenhum"]

	_unlock_btn.disabled = _selected_preview_id.is_empty()
	var sel_reg := property.get_region(_selected_region_id)
	var can_level := sel_reg != null and sel_reg.unlocked and not sel_reg.buildable_areas.is_empty() and not sel_reg.buildable_areas[0].is_prepared
	_level_btn.disabled = not can_level


func _set_tool_mode(mode: ToolMode) -> void:
	_tool_mode = mode
	if mode == ToolMode.INSPECT_AND_EXPAND:
		placement_ghost.visible = false
		_status_label.text = "Clique em um lote para selecionar ou pré-visualizar expansão."
	elif mode == ToolMode.BUILD_DIRECT:
		_status_label.text = "Modo Solo Direto (0.5m): clique em um lote preparado."
	else:
		_status_label.text = "Modo Fundação (0.5m): clique em qualquer lote desbloqueado."


func _on_confirm_unlock() -> void:
	if _selected_preview_id.is_empty():
		return
	var res := property.unlock_region(_selected_preview_id)
	if bool(res.get("ok", false)):
		_selected_region_id = _selected_preview_id
		_selected_preview_id = ""
		_refresh_lot_visuals()
		_status_label.text = "Lote %s desbloqueado e conectado!" % _selected_region_id
	else:
		_status_label.text = str(res.get("error", ""))
	_refresh_ui()


func _on_level_selected() -> void:
	var reg := property.get_region(_selected_region_id)
	if reg == null or not reg.unlocked or reg.buildable_areas.is_empty():
		return
	var area := reg.buildable_areas[0]
	area.is_prepared = true
	area.reference_height = 0.0
	_refresh_lot_visuals()
	_status_label.text = "Lote %s preparado e nivelado para construção direta." % reg.display_name
	_refresh_ui()


func _on_clear_structures() -> void:
	for sid in property.structures.keys():
		property.remove_structure(str(sid))
	_refresh_lot_visuals()
	_status_label.text = "Estruturas removidas."
	_refresh_ui()


func _on_save() -> void:
	var res := TerrainPersistence.save_property(property, "user://mapa_lotes_state.json")
	_status_label.text = "Salvo em %s" % str(res.get("path", "")) if bool(res.get("ok", false)) else str(res.get("error", ""))


func _on_load() -> void:
	var res := TerrainPersistence.load_property(property, "user://mapa_lotes_state.json")
	if bool(res.get("ok", false)):
		_selected_preview_id = ""
		_refresh_lot_visuals()
		_status_label.text = "Estado dos lotes recarregado!"
	else:
		_status_label.text = str(res.get("error", ""))
	_refresh_ui()


func _unhandled_input(event: InputEvent) -> void:
	var cam := cam_rig.camera
	if cam == null:
		return

	if event is InputEventMouseMotion and _tool_mode != ToolMode.INSPECT_AND_EXPAND:
		_update_build_hover((event as InputEventMouseMotion).position)
	elif event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT and mb.pressed:
			if _tool_mode == ToolMode.INSPECT_AND_EXPAND:
				_pick_lot_at_screen_pos(mb.position)
			else:
				_update_build_hover(mb.position)
				if _hover_valid:
					var use_f := _tool_mode == ToolMode.BUILD_FOUNDATION
					var res := property.place_structure("lot_struct", _hover_rect.position, _hover_rect.size, use_f)
					if bool(res.get("ok", false)):
						_rebuild_structures()
						_status_label.text = "Estrutura posicionada (%s)." % ("Fundação" if use_f else "Solo Direto")
						_refresh_ui()
					else:
						_status_label.text = str(res.get("reason", ""))


func _pick_lot_at_screen_pos(screen_pos: Vector2) -> void:
	var cam := cam_rig.camera
	var origin := cam.project_ray_origin(screen_pos)
	var dir := cam.project_ray_normal(screen_pos)
	var plane := Plane(Vector3.UP, 0.0)
	var hit: Variant = plane.intersects_ray(origin, dir)
	if hit == null:
		return
	var p := hit as Vector3
	var reg := property.get_region_at(p.x, p.z)
	if reg == null:
		return

	if reg.unlocked:
		_selected_region_id = reg.id
		_selected_preview_id = ""
		_show_region_preview("")
		_status_label.text = "Lote selecionado: %s" % reg.display_name
	else:
		var avail := property.get_available_expansion_regions()
		if avail.has(reg):
			_selected_preview_id = reg.id
			_show_region_preview(reg.id)
			_status_label.text = "Prévia de expansão: %s. Clique em 'Confirmar Desbloqueio'." % reg.display_name
		else:
			_status_label.text = "%s está bloqueado e não é adjacente a um lote desbloqueado." % reg.display_name
	_refresh_ui()


func _update_build_hover(screen_pos: Vector2) -> void:
	var cam := cam_rig.camera
	var origin := cam.project_ray_origin(screen_pos)
	var dir := cam.project_ray_normal(screen_pos)
	var plane := Plane(Vector3.UP, 0.0)
	var hit: Variant = plane.intersects_ray(origin, dir)
	if hit == null:
		placement_ghost.visible = false
		_hover_valid = false
		return
	var p := hit as Vector3
	var pos_xz := TerrainConstants.snap_vec2(Vector2(p.x - _structure_size.x * 0.5, p.z - _structure_size.y * 0.5))
	_hover_rect = Rect2(pos_xz, _structure_size)
	var use_f := _tool_mode == ToolMode.BUILD_FOUNDATION
	var check := property.can_place_structure(_hover_rect, use_f)
	_hover_valid = bool(check.get("ok", false))

	placement_ghost.visible = true
	var bm := BoxMesh.new()
	bm.size = Vector3(_hover_rect.size.x, 0.45 if use_f else 0.20, _hover_rect.size.y)
	placement_ghost.mesh = bm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.25, 0.90, 0.42, 0.55) if _hover_valid else Color(0.92, 0.25, 0.25, 0.55)
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	placement_ghost.material_override = mat
	placement_ghost.position = Vector3(_hover_rect.get_center().x, 0.45 if use_f else 0.10, _hover_rect.get_center().y)


func _run_screenshot_tour(out_dir: String) -> void:
	var abs_dir := ProjectSettings.globalize_path(out_dir)
	DirAccess.make_dir_recursive_absolute(abs_dir)
	await get_tree().process_frame
	await get_tree().process_frame

	# 1. Overview of mapa.blend with 16 lots (1 unlocked, 15 locked)
	cam_rig.focus_world_point(Vector3(16.0, 0.5, -16.0), 30.0)
	await _save_shot(abs_dir.path_join("01_mapa_initial.png"))

	# 2. Preview adjacent lot (1, 3) & unlock it + prepare lot (0, 3)
	_selected_preview_id = "lot_1_3"
	_show_region_preview("lot_1_3")
	cam_rig.focus_world_point(Vector3(10.0, 0.5, -8.0), 22.0)
	await _save_shot(abs_dir.path_join("02_mapa_lot_preview.png"))

	_on_confirm_unlock()
	_selected_region_id = "lot_0_3"
	_on_level_selected()
	property.place_structure("lot_direct", Vector2(3.5, -6.5), Vector2(3.0, 2.5), false)
	property.place_structure("lot_foundation", Vector2(13.0, -6.5), Vector2(3.0, 2.5), true)
	_refresh_lot_visuals()
	await _save_shot(abs_dir.path_join("03_mapa_unlocked_and_built.png"))

	get_tree().quit()


func _save_shot(file_path: String) -> void:
	for _i in range(4):
		await get_tree().process_frame
	get_viewport().get_texture().get_image().save_png(file_path)
