extends Node3D

## Executable Demo Scene Controller for AI MANSION — MVP 01:
## Expandable Regions, Natural Terrain, Auto-Leveling Buildable Areas,
## Experimental Direct/Foundation Structures, and JSON Persistence.

enum BuildMode { NONE, DIRECT, FOUNDATION }

var property: TerrainProperty
var renderer: TerrainWorldRenderer
var cam_rig: IsometricCameraRig

var _selected_preview_region_id: String = ""
var _build_mode: BuildMode = BuildMode.NONE
var _structure_size: Vector2 = Vector2(2.5, 2.5)
var _hover_rect: Rect2 = Rect2()
var _hover_valid: bool = false

var _status_label: Label
var _info_label: Label
var _preview_east_btn: Button
var _preview_south_btn: Button
var _unlock_btn: Button
var _level_btn: Button
var _mode_direct_btn: Button
var _mode_foundation_btn: Button
var _mode_off_btn: Button


func _ready() -> void:
	_setup_environment()
	_setup_camera()

	property = TerrainProperty.new()
	property.setup_default_mvp_property()

	renderer = TerrainWorldRenderer.new()
	add_child(renderer)
	renderer.setup(property)

	_build_hud()
	_refresh_ui()
	_update_camera_bounds()

	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--screenshot-terrain="):
			_run_screenshot_tour(arg.trim_prefix("--screenshot-terrain="))
			break


func _setup_environment() -> void:
	var we := WorldEnvironment.new()
	var env := Environment.new()
	var sky := Sky.new()
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.38, 0.62, 0.88)
	sky_mat.sky_horizon_color = Color(0.75, 0.84, 0.92)
	sky_mat.ground_bottom_color = Color(0.24, 0.28, 0.22)
	sky_mat.ground_horizon_color = Color(0.62, 0.68, 0.60)
	sky.sky_material = sky_mat
	env.sky = sky
	env.background_mode = Environment.BG_SKY
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = 0.65
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	we.environment = env
	add_child(we)

	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-48.0, 32.0, 0.0)
	sun.light_energy = 1.25
	sun.light_color = Color(1.0, 0.96, 0.88)
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 75.0
	add_child(sun)


func _setup_camera() -> void:
	cam_rig = IsometricCameraRig.new()
	cam_rig.name = "IsometricCameraRig"
	cam_rig.mode = IsometricCameraRig.Mode.FREE
	cam_rig.ortho_size = 13.5
	add_child(cam_rig)
	cam_rig.focus_world_point(Vector3(0.0, 0.3, 0.0), 13.5)


func _update_camera_bounds() -> void:
	var min_x := -10.0
	var min_z := -10.0
	var max_x := 10.0
	var max_z := 10.0
	for region_val in property.regions.values():
		var r := region_val as TerrainRegion
		if r.unlocked or r.id == _selected_preview_region_id:
			min_x = minf(min_x, r.world_bounds.position.x - 2.0)
			min_z = minf(min_z, r.world_bounds.position.y - 2.0)
			max_x = maxf(max_x, r.world_bounds.end.x + 2.0)
			max_z = maxf(max_z, r.world_bounds.end.y + 2.0)
	cam_rig.bounds_min = Vector2(min_x, min_z)
	cam_rig.bounds_max = Vector2(max_x, max_z)


func _build_hud() -> void:
	var canvas := CanvasLayer.new()
	add_child(canvas)

	var panel := PanelContainer.new()
	panel.position = Vector2(16, 16)
	panel.custom_minimum_size = Vector2(315, 0)
	canvas.add_child(panel)

	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.09, 0.11, 0.14, 0.88)
	style.border_width_left = 2
	style.border_width_right = 2
	style.border_width_top = 2
	style.border_width_bottom = 2
	style.border_color = Color(0.32, 0.48, 0.42, 0.9)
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
	title.text = "AI MANSION — MVP 01 Terreno Expansível"
	title.add_theme_font_size_override("font_size", 14)
	title.add_theme_color_override("font_color", Color(0.95, 0.90, 0.72))
	vbox.add_child(title)

	_info_label = Label.new()
	_info_label.add_theme_font_size_override("font_size", 12)
	_info_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	vbox.add_child(_info_label)

	vbox.add_child(HSeparator.new())

	var exp_row := HBoxContainer.new()
	vbox.add_child(exp_row)
	_preview_east_btn = Button.new()
	_preview_east_btn.text = "Prévia Leste"
	_preview_east_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_preview_east_btn.pressed.connect(func() -> void: _on_preview_region("region_east"))
	exp_row.add_child(_preview_east_btn)

	_preview_south_btn = Button.new()
	_preview_south_btn.text = "Prévia Sul"
	_preview_south_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_preview_south_btn.pressed.connect(func() -> void: _on_preview_region("region_south"))
	exp_row.add_child(_preview_south_btn)

	_unlock_btn = Button.new()
	_unlock_btn.text = "Confirmar Desbloqueio da Prévia"
	_unlock_btn.pressed.connect(_on_confirm_unlock)
	vbox.add_child(_unlock_btn)

	_level_btn = Button.new()
	_level_btn.text = "Nivelar Área Preparável (Auto-Level)"
	_level_btn.pressed.connect(_on_level_next_area)
	vbox.add_child(_level_btn)

	vbox.add_child(HSeparator.new())

	var build_row := HBoxContainer.new()
	vbox.add_child(build_row)
	_mode_direct_btn = Button.new()
	_mode_direct_btn.text = "Solo (0.5m)"
	_mode_direct_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_mode_direct_btn.pressed.connect(func() -> void: _set_build_mode(BuildMode.DIRECT))
	build_row.add_child(_mode_direct_btn)

	_mode_foundation_btn = Button.new()
	_mode_foundation_btn.text = "Fundação"
	_mode_foundation_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_mode_foundation_btn.pressed.connect(func() -> void: _set_build_mode(BuildMode.FOUNDATION))
	build_row.add_child(_mode_foundation_btn)

	_mode_off_btn = Button.new()
	_mode_off_btn.text = "Navegar"
	_mode_off_btn.pressed.connect(func() -> void: _set_build_mode(BuildMode.NONE))
	build_row.add_child(_mode_off_btn)

	var struct_row := HBoxContainer.new()
	vbox.add_child(struct_row)
	var demo_struct_btn := Button.new()
	demo_struct_btn.text = "Demo Solo+Fundação"
	demo_struct_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	demo_struct_btn.pressed.connect(_on_place_demo_structures)
	struct_row.add_child(demo_struct_btn)

	var clear_struct_btn := Button.new()
	clear_struct_btn.text = "Remover Estruturas"
	clear_struct_btn.pressed.connect(_on_clear_structures)
	struct_row.add_child(clear_struct_btn)

	var io_row := HBoxContainer.new()
	vbox.add_child(io_row)
	var save_btn := Button.new()
	save_btn.text = "Salvar"
	save_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	save_btn.pressed.connect(_on_save)
	io_row.add_child(save_btn)

	var load_btn := Button.new()
	load_btn.text = "Carregar"
	load_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	load_btn.pressed.connect(_on_load)
	io_row.add_child(load_btn)

	var reset_btn := Button.new()
	reset_btn.text = "Reset"
	reset_btn.pressed.connect(_on_reset)
	io_row.add_child(reset_btn)

	_status_label = Label.new()
	_status_label.add_theme_font_size_override("font_size", 11)
	_status_label.add_theme_color_override("font_color", Color(0.75, 0.90, 0.78))
	_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_status_label.text = "Câmera: IJKL ou Botão Direito + Scroll. Clique no modo Solo/Fundação para posicionar."
	vbox.add_child(_status_label)


func _refresh_ui() -> void:
	var unlocked := property.get_unlocked_regions().size()
	var total := property.regions.size()
	var prepared_count := 0
	for area in property.get_all_buildable_areas(true):
		if area.is_prepared:
			prepared_count += 1
	var avail_areas := property.get_all_buildable_areas(true).size()

	_info_label.text = (
		"Regiões desbloqueadas: %d / %d\n"
		+ "Áreas preparadas: %d / %d disponíveis\n"
		+ "Estruturas experimentais: %d"
	) % [unlocked, total, prepared_count, avail_areas, property.structures.size()]

	var r_east := property.get_region("region_east")
	var r_south := property.get_region("region_south")
	_preview_east_btn.disabled = r_east == null or r_east.unlocked
	_preview_south_btn.disabled = r_south == null or r_south.unlocked
	_unlock_btn.disabled = _selected_preview_region_id.is_empty()

	var next_unprepared: BuildableArea = null
	for area in property.get_all_buildable_areas(true):
		if not area.is_prepared:
			next_unprepared = area
			break
	_level_btn.disabled = next_unprepared == null


func _on_preview_region(region_id: String) -> void:
	_selected_preview_region_id = region_id
	renderer.show_region_preview(region_id)
	_update_camera_bounds()
	var reg := property.get_region(region_id)
	if reg != null:
		var c := reg.world_bounds.get_center()
		cam_rig.focus_world_point(Vector3(c.x * 0.55, 0.3, c.y * 0.55), 18.0)
		_status_label.text = "Prévia: %s (16m × 16m). Clique em 'Confirmar Desbloqueio'." % reg.display_name
	_refresh_ui()


func _on_confirm_unlock() -> void:
	if _selected_preview_region_id.is_empty():
		return
	var res := property.unlock_region(_selected_preview_region_id)
	if bool(res.get("ok", false)):
		_selected_preview_region_id = ""
		renderer.show_region_preview("")
		renderer.rebuild_all()
		_update_camera_bounds()
		_status_label.text = "Região desbloqueada e conectada: %s" % str(res.get("region_id", ""))
	else:
		_status_label.text = str(res.get("error", "Erro ao desbloquear."))
	_refresh_ui()


func _on_level_next_area() -> void:
	for area in property.get_all_buildable_areas(true):
		if not area.is_prepared:
			var res := property.prepare_buildable_area(area.id)
			if bool(res.get("ok", false)):
				renderer.rebuild_dirty_chunks()
				_status_label.text = "Área '%s' nivelada (ref Y=%.2fm, desnível original=%.2fm)." % [
					area.label,
					float(res.get("reference_height", 0.0)),
					float(res.get("original_max_delta", 0.0)),
				]
			else:
				_status_label.text = str(res.get("error", "Erro ao nivelar."))
			_refresh_ui()
			return


func _set_build_mode(mode: BuildMode) -> void:
	_build_mode = mode
	if mode == BuildMode.NONE:
		renderer.hide_placement_preview()
		_status_label.text = "Modo navegação ativo."
	elif mode == BuildMode.DIRECT:
		_status_label.text = "Modo Solo Direto (0.5m): clique dentro de uma área preparável nivelada."
	else:
		_status_label.text = "Modo Fundação (0.5m): clique em terreno plano ou inclinado desbloqueado."


func _on_place_demo_structures() -> void:
	var lot := property.get_buildable_area("area_center_lot")
	if lot != null and not lot.is_prepared:
		property.prepare_buildable_area("area_center_lot")
		renderer.rebuild_dirty_chunks()

	var res1 := property.place_structure("pavilion_direct", Vector2(2.5, 1.5), Vector2(3.0, 2.5), false)
	var res2 := property.place_structure("pavilion_foundation", Vector2(-5.5, 2.5), Vector2(3.0, 2.5), true)
	renderer.rebuild_structures_only()
	_status_label.text = "Demo posicionada — Solo: %s | Fundação: %s" % [
		"OK" if bool(res1.get("ok", false)) else str(res1.get("reason", "")),
		"OK" if bool(res2.get("ok", false)) else str(res2.get("reason", "")),
	]
	_refresh_ui()


func _on_clear_structures() -> void:
	var ids := property.structures.keys()
	for sid in ids:
		property.remove_structure(str(sid))
	renderer.rebuild_structures_only()
	_status_label.text = "Estruturas removidas. O terreno abaixo permanece intacto."
	_refresh_ui()


func _on_save() -> void:
	var res := TerrainPersistence.save_property(property)
	_status_label.text = "Propriedade salva em %s" % str(res.get("path", "")) if bool(res.get("ok", false)) else str(res.get("error", ""))


func _on_load() -> void:
	var res := TerrainPersistence.load_property(property)
	if bool(res.get("ok", false)):
		_selected_preview_region_id = ""
		renderer.show_region_preview("")
		renderer.rebuild_all()
		_update_camera_bounds()
		_status_label.text = "Propriedade reconstruída a partir de %s" % str(res.get("path", ""))
	else:
		_status_label.text = str(res.get("error", ""))
	_refresh_ui()


func _on_reset() -> void:
	_selected_preview_region_id = ""
	property.setup_default_mvp_property()
	renderer.show_region_preview("")
	renderer.rebuild_all()
	_update_camera_bounds()
	cam_rig.focus_world_point(Vector3(0.0, 0.3, 0.0), 13.5)
	_status_label.text = "Propriedade resetada para o estado inicial."
	_refresh_ui()


func _unhandled_input(event: InputEvent) -> void:
	if _build_mode == BuildMode.NONE:
		return

	if event is InputEventMouseMotion:
		_update_hover_from_mouse((event as InputEventMouseMotion).position)
	elif event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT and mb.pressed:
			_update_hover_from_mouse(mb.position)
			if _hover_valid:
				var use_found := _build_mode == BuildMode.FOUNDATION
				var res := property.place_structure(
					"pavilion_foundation" if use_found else "pavilion_direct",
					_hover_rect.position,
					_hover_rect.size,
					use_found
				)
				if bool(res.get("ok", false)):
					renderer.rebuild_structures_only()
					_status_label.text = "Estrutura posicionada (%s)." % ("Fundação" if use_found else "Solo Direto")
					_refresh_ui()
				else:
					_status_label.text = str(res.get("reason", "Posição inválida."))


func _update_hover_from_mouse(screen_pos: Vector2) -> void:
	var cam := cam_rig.camera
	if cam == null:
		return
	var origin := cam.project_ray_origin(screen_pos)
	var dir := cam.project_ray_normal(screen_pos)
	var plane := Plane(Vector3.UP, 0.15)
	var hit: Variant = plane.intersects_ray(origin, dir)
	if hit == null:
		renderer.hide_placement_preview()
		_hover_valid = false
		return

	var hit_v := hit as Vector3
	var half := _structure_size * 0.5
	var pos_xz := TerrainConstants.snap_vec2(Vector2(hit_v.x - half.x, hit_v.z - half.y))
	_hover_rect = Rect2(pos_xz, _structure_size)
	var use_found := _build_mode == BuildMode.FOUNDATION
	var check := property.can_place_structure(_hover_rect, use_found)
	_hover_valid = bool(check.get("ok", false))
	renderer.update_placement_preview(_hover_rect, use_found, check)


func _run_screenshot_tour(out_dir: String) -> void:
	var abs_dir := ProjectSettings.globalize_path(out_dir)
	DirAccess.make_dir_recursive_absolute(abs_dir)

	await get_tree().process_frame
	await get_tree().process_frame
	await get_tree().process_frame

	# 1. Initial property
	cam_rig.focus_world_point(Vector3(-0.5, 0.3, 0.0), 13.5)
	await _save_shot(abs_dir.path_join("01_initial_property.png"))

	# 2. Preview East region
	_on_preview_region("region_east")
	cam_rig.focus_world_point(Vector3(6.0, 0.3, 0.0), 19.5)
	await _save_shot(abs_dir.path_join("02_region_preview.png"))

	# 3. Unlock East region + Auto-level center lot
	_on_confirm_unlock()
	_on_level_next_area()
	cam_rig.focus_world_point(Vector3(5.0, 0.3, 0.5), 17.5)
	await _save_shot(abs_dir.path_join("03_unlocked_and_leveled.png"))

	# 4. Experimental structures (direct on leveled ground + foundation on slope)
	_on_place_demo_structures()
	cam_rig.focus_world_point(Vector3(-1.5, 0.4, 2.0), 12.5)
	await _save_shot(abs_dir.path_join("04_experimental_structures.png"))

	# 5. Save & Reload from JSON persistence
	var test_save_path := abs_dir.path_join("terrain_tour_save.json")
	TerrainPersistence.save_property(property, test_save_path)
	property.setup_default_mvp_property()
	TerrainPersistence.load_property(property, test_save_path)
	renderer.rebuild_all()
	_refresh_ui()
	await _save_shot(abs_dir.path_join("05_reloaded_persistence.png"))

	get_tree().quit()


func _save_shot(file_path: String) -> void:
	for _i in range(4):
		await get_tree().process_frame
	var img := get_viewport().get_texture().get_image()
	img.save_png(file_path)
