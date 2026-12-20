extends SceneTree

## Verification tests for Agent A:
## - A1: 90-degree isometric camera rotation, SmartWallSystem cuts in all 4 orientations,
##       and ChibiModelVisual world/screen facing invariance.
## - A2: SmartWallSystem Auto/Manual floor switching (-1, 0, 1) and FloorSelectorHUD.
## - A3: GrassTuftMesh/GrassField 360-degree world-space orientation, WorldWind.tick(),
##       and grass_tuft.gdshader inverse(mat3(MODEL_MATRIX)).
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_camera_floors_grass.gd

const FloorSelectorHUDScript := preload("res://scripts/world/floor_selector_hud.gd")

var _failures: Array[String] = []
var _world: Node3D
var _env_node: Node3D
var _hud_layer: CanvasLayer
var _cam_rig: IsometricCameraRig
var _walls: SmartWallSystem
var _master: MasterPlayer
var _grass: GrassField


func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)


func _init() -> void:
	call_deferred("_run_tests")


func _wait(sec: float = 0.05) -> void:
	await create_timer(sec).timeout
	await process_frame


func _update_walls(force: bool = false) -> void:
	var focus_pos: Vector3 = _master.global_position if _cam_rig.mode == IsometricCameraRig.Mode.FOLLOW else _cam_rig.global_position
	var room_id := MansionEnvironmentBuilder.get_room_id_for_position(focus_pos)
	var floor_idx := MansionEnvironmentBuilder.get_floor_index_for_position(focus_pos)
	_walls.update_visibility(focus_pos, room_id, floor_idx, _cam_rig.ortho_size, force)


func _place(pos: Vector3) -> void:
	_master.position = pos
	_master.velocity = Vector3.ZERO
	await physics_frame
	_update_walls(true)
	await process_frame


func _run_tests() -> void:
	BuildingLevel.fade_enabled = false
	_world = Node3D.new()
	_world.name = "TestWorld"
	root.add_child(_world)

	_hud_layer = CanvasLayer.new()
	_hud_layer.name = "HUD"
	_world.add_child(_hud_layer)

	_cam_rig = IsometricCameraRig.new()
	_cam_rig.name = "IsometricCameraRig"
	_world.add_child(_cam_rig)

	_master = MasterPlayer.new()
	_master.name = "MasterPlayer"
	_master.position = Vector3(0.0, 0.0, 19.0)
	_world.add_child(_master)
	_cam_rig.target_node = _master
	_cam_rig.snap_to_target()

	_walls = SmartWallSystem.new()
	_walls.name = "SmartWallSystem"
	_world.add_child(_walls)
	_walls.bind_camera(_cam_rig)
	_walls.bind_focus_actor(_master)

	_env_node = MansionEnvironmentBuilder.build_continuous_estate(_walls)
	_world.add_child(_env_node)

	var lot_map := EstateLotMap.new()
	lot_map.setup_default()
	var lot_world := EstateLotWorld.new()
	_env_node.add_child(lot_world)
	lot_world.setup(lot_map, _env_node, _env_node.get_node_or_null("NavigationRegion3D") as NavigationRegion3D)

	_grass = GrassField.new()
	_env_node.add_child(_grass)
	_grass.setup(_env_node, null)
	_grass.rebuild()

	await _wait(0.1)
	_update_walls(true)
	_assert(_cam_rig != null and _walls != null and _master != null and _env_node != null, "Core systems ready")

	await _test_camera_rotation_and_walls()
	await _test_chibi_facing_invariance()
	await _test_floor_selector_and_modes()
	await _test_grass_and_wind()

	_finish()


func _test_camera_rotation_and_walls() -> void:
	_cam_rig.set_mode_by_name("follow", false)
	_cam_rig.set_yaw_step(0, true)
	_assert(_cam_rig.get_yaw_step() == 0 and is_equal_approx(_cam_rig.get_target_yaw_deg(), 45.0), "Initial camera yaw_step=0 (45 deg)")

	var signal_log: Array[Vector2] = []
	_cam_rig.camera_rotated.connect(func(step: int, deg: float) -> void:
		signal_log.append(Vector2(float(step), deg))
	)
	_cam_rig.rotate_cw()
	_cam_rig.rotate_cw()
	_cam_rig.rotate_cw()
	_cam_rig.rotate_cw()
	_assert(signal_log.size() == 4, "rotate_cw emitted 4 camera_rotated signals")
	_assert(signal_log[0] == Vector2(1.0, 135.0) and signal_log[1] == Vector2(2.0, 225.0) and signal_log[2] == Vector2(3.0, 315.0) and signal_log[3] == Vector2(0.0, 45.0), "rotate_cw cycles steps 0->1->2->3->0")

	_cam_rig.rotate_ccw()
	_assert(_cam_rig.get_yaw_step() == 3 and is_equal_approx(_cam_rig.get_target_yaw_deg(), 315.0), "rotate_ccw wraps 0->3 (315 deg)")
	_cam_rig.set_yaw_step(0, true)

	# Keybindings: Q / , / [ -> CCW; E / . / ] -> CW; Ctrl+Q / Ctrl+E ignored.
	_cam_rig.input_enabled = true
	var ev_period := InputEventKey.new()
	ev_period.keycode = KEY_PERIOD
	ev_period.pressed = true
	_cam_rig._unhandled_input(ev_period)
	_assert(_cam_rig.get_yaw_step() == 1, "KEY_PERIOD rotates CW to step 1")

	var ev_q := InputEventKey.new()
	ev_q.keycode = KEY_Q
	ev_q.pressed = true
	_cam_rig._unhandled_input(ev_q)
	_assert(_cam_rig.get_yaw_step() == 0, "KEY_Q rotates CCW back to step 0")

	var ev_ctrl_q := InputEventKey.new()
	ev_ctrl_q.keycode = KEY_Q
	ev_ctrl_q.ctrl_pressed = true
	ev_ctrl_q.pressed = true
	_cam_rig._unhandled_input(ev_ctrl_q)
	_assert(_cam_rig.get_yaw_step() == 0, "Ctrl+Q does not rotate camera")

	# E rotates the opposite way to Q (CTRL-01): CW 0 -> 1, then Q back to 0.
	var ev_e := InputEventKey.new()
	ev_e.keycode = KEY_E
	ev_e.pressed = true
	_cam_rig._unhandled_input(ev_e)
	_assert(_cam_rig.get_yaw_step() == 1, "KEY_E rotates CW to step 1 (opposite of Q)")
	var ev_ctrl_e := InputEventKey.new()
	ev_ctrl_e.keycode = KEY_E
	ev_ctrl_e.ctrl_pressed = true
	ev_ctrl_e.pressed = true
	_cam_rig._unhandled_input(ev_ctrl_e)
	_assert(_cam_rig.get_yaw_step() == 1, "Ctrl+E does not rotate camera")
	_cam_rig._unhandled_input(ev_q)
	_assert(_cam_rig.get_yaw_step() == 0, "KEY_Q after KEY_E returns to step 0")

	var ev_comma := InputEventKey.new()
	ev_comma.keycode = KEY_COMMA
	ev_comma.pressed = true
	_cam_rig._unhandled_input(ev_comma)
	_assert(_cam_rig.get_yaw_step() == 3, "KEY_COMMA rotates CCW to step 3")

	var ev_rbracket := InputEventKey.new()
	ev_rbracket.keycode = KEY_BRACKETRIGHT
	ev_rbracket.pressed = true
	_cam_rig._unhandled_input(ev_rbracket)
	_assert(_cam_rig.get_yaw_step() == 0, "KEY_BRACKETRIGHT rotates CW to step 0")

	var ev_lbracket := InputEventKey.new()
	ev_lbracket.keycode = KEY_BRACKETLEFT
	ev_lbracket.pressed = true
	_cam_rig._unhandled_input(ev_lbracket)
	_assert(_cam_rig.get_yaw_step() == 3, "KEY_BRACKETLEFT rotates CCW to step 3")

	# Smooth yaw interpolation & focus_y_override
	_cam_rig.set_yaw_step(0, true)
	_cam_rig.focus_y_override = 4.5
	_cam_rig.set_yaw_step(1, false)
	for _i in range(40):
		_cam_rig._process(0.03)
	_assert(absf(wrapf(_cam_rig.rotation_degrees.y - 135.0, -180.0, 180.0)) < 1.0, "Camera smoothly lerps yaw to 135 deg")
	_assert(absf(_cam_rig.global_position.y - 5.2) < 0.25, "focus_y_override drives FOLLOW target Y")
	_cam_rig.focus_y_override = NAN
	_cam_rig.set_yaw_step(0, true)

	# SmartWallSystem cuts front walls immediately on rotation for all 4 yaw steps.
	# Library bounds: X in [-20, -12], Z in [-6, 1]. Place Master at (-16.5, 0.5, -1.5).
	_walls.set_mode_by_name("smart")
	await _place(Vector3(-16.5, 0.5, -1.5))
	var f1_pieces := _walls.get_wall_pieces_on_level("floor_1")
	var expected := {
		0: {"north": false, "south": true, "west": false, "east": true},
		1: {"north": true, "south": false, "west": false, "east": true},
		2: {"north": true, "south": false, "west": true, "east": false},
		3: {"north": false, "south": true, "west": true, "east": false},
	}
	for step in [0, 1, 2, 3]:
		# Intentionally non-instant so we verify SmartWallSystem uses get_target_cam_back() immediately.
		_cam_rig.set_yaw_step(step, false)
		_update_walls(false)
		await process_frame
		var states := _library_wall_cut_states(f1_pieces)
		var exp: Dictionary = expected[step]
		_assert(
			states["north"] == exp["north"] and states["south"] == exp["south"] and states["west"] == exp["west"] and states["east"] == exp["east"],
			"SmartWallSystem SMART cuts front walls immediately at yaw_step=%d (got %s)" % [step, str(states)]
		)

	# CUTAWAY mode keeps back exterior walls up across all 4 yaw steps.
	_walls.set_mode_by_name("cutaway")
	for step in [0, 1, 2, 3]:
		_cam_rig.set_yaw_step(step, true)
		_update_walls(true)
		await process_frame
		var states := _library_wall_cut_states(f1_pieces)
		var exp: Dictionary = expected[step]
		_assert(states["north"] == exp["north"] and states["west"] == exp["west"], "SmartWallSystem CUTAWAY respects rotated exterior walls at step %d (%s)" % [step, str(states)])

	_walls.set_mode_by_name("smart")
	_cam_rig.set_yaw_step(0, true)


func _library_wall_cut_states(pieces: Array[Dictionary]) -> Dictionary:
	var out := {"north": false, "south": false, "west": false, "east": false}
	for pc in pieces:
		var bb := SmartWallSystem.piece_world_aabb(pc)
		var c := bb.get_center()
		var axis := str(pc.get("axis", ""))
		if axis == "x" and c.x > -19.5 and c.x < -12.5:
			if absf(c.z - (-6.0)) < 0.4:
				out["north"] = bool(pc["cut"])
			elif absf(c.z - 1.0) < 0.4:
				out["south"] = bool(pc["cut"])
		elif axis == "z" and c.z > -5.5 and c.z < 0.5:
			if absf(c.x - (-20.0)) < 0.4:
				out["west"] = bool(pc["cut"])
			elif absf(c.x - (-12.0)) < 0.4:
				out["east"] = bool(pc["cut"])
	return out


func _test_chibi_facing_invariance() -> void:
	var chibi := ChibiModelVisual.new()
	_world.add_child(chibi)
	for step in [0, 1, 2, 3]:
		_cam_rig.set_yaw_step(step, true)
		chibi.face_world_vector(Vector3(1.0, 0.0, 0.0))
		_assert(is_equal_approx(chibi.get_target_yaw(), deg_to_rad(90.0)), "Chibi face_world_vector(+X) stays 90 deg at camera step %d" % step)
		chibi.face_world_direction("north")
		_assert(is_equal_approx(chibi.get_target_yaw(), deg_to_rad(180.0)), "Chibi face_world_direction(north) stays 180 deg at camera step %d" % step)
		chibi.face_world_direction("west")
		_assert(is_equal_approx(chibi.get_target_yaw(), deg_to_rad(-90.0)), "Chibi face_world_direction(west) stays -90 deg at camera step %d" % step)
		chibi.face_screen_direction("south")
		var expected_screen := deg_to_rad(_cam_rig.get_target_yaw_deg())
		_assert(absf(angle_difference(chibi.get_target_yaw(), expected_screen)) < 0.001, "Chibi face_screen_direction(south) follows camera at step %d" % step)
	chibi.queue_free()
	_cam_rig.set_yaw_step(0, true)


func _test_floor_selector_and_modes() -> void:
	var hud := FloorSelectorHUDScript.new()
	_hud_layer.add_child(hud)
	hud.floor_step_requested.connect(func(d: int) -> void:
		_walls.step_manual_storey(d)
	)
	hud.auto_mode_toggled.connect(func(enabled: bool) -> void:
		_walls.set_floor_auto_mode(enabled)
	)
	hud.rotate_camera_requested.connect(func(d: int) -> void:
		if d >= 0:
			_cam_rig.rotate_cw()
		else:
			_cam_rig.rotate_ccw()
	)
	_walls.floor_mode_changed.connect(func(auto_m: bool, s: int) -> void:
		hud.sync_state(auto_m, s, _cam_rig.get_yaw_step(), true)
	)
	_cam_rig.camera_rotated.connect(func(step: int, _deg: float) -> void:
		hud.sync_state(_walls.is_floor_auto_mode(), _walls.get_displayed_storey(), step, true)
	)

	await _place(Vector3(6.0, 0.0, 20.0))
	_master.set_physics_process(false)
	var master_pos_before := _master.global_position
	hud.sync_state(_walls.is_floor_auto_mode(), _walls.get_displayed_storey(), _cam_rig.get_yaw_step(), true)
	_assert(_walls.is_floor_auto_mode(), "SmartWallSystem starts in Auto mode")
	_assert(_walls.get_displayed_storey() == WorldLevels.GROUND_STOREY, "In garden Auto mode shows Solo")
	_assert(hud.floor_label.text == "Solo" and hud.auto_button.button_pressed, "HUD shows Solo with Auto pressed")

	# Step up from Solo -> 2nd floor (1) in manual mode without moving Master
	hud.up_button.pressed.emit()
	await process_frame
	_assert(not _walls.is_floor_auto_mode() and _walls.get_displayed_storey() == 1, "Stepping up from Solo enters Manual storey 1")
	_assert(hud.floor_label.text == "2º" and hud.up_button.disabled and not hud.down_button.disabled and not hud.auto_button.button_pressed, "HUD updates to 2º with Up disabled")
	_assert(_walls.is_level_visible("floor_2") and _walls.is_level_visible("floor_1") and not _walls.is_level_visible("roof"), "Manual storey 1 shows floor_1 & floor_2 and hides roof")
	_assert(_master.global_position.is_equal_approx(master_pos_before), "Master did not move when switching to 2º")

	# Step down -> 1st floor (0)
	hud.down_button.pressed.emit()
	await process_frame
	_assert(_walls.get_displayed_storey() == 0 and hud.floor_label.text == "1º", "Stepping down switches to Manual storey 0 (1º)")
	_assert(_walls.is_level_visible("floor_1") and not _walls.is_level_visible("floor_2") and not _walls.is_level_visible("roof"), "Manual storey 0 hides floor_2 & roof")
	_assert(not hud.up_button.disabled and not hud.down_button.disabled, "At storey 0 both Up and Down buttons are enabled")
	_assert(_master.global_position.is_equal_approx(master_pos_before), "Master did not move when switching to 1º")

	# Step down -> Basement (-1)
	hud.down_button.pressed.emit()
	await process_frame
	_assert(_walls.get_displayed_storey() == -1 and hud.floor_label.text == "Sub", "Stepping down switches to Manual storey -1 (Sub)")
	_assert(_walls.is_level_visible("basement_1") and not _walls.is_level_visible("floor_1") and _walls.is_basement_view(), "Manual storey -1 shows basement view")
	_assert(hud.down_button.disabled and not hud.up_button.disabled, "At storey -1 Down is disabled and Up is enabled")
	_assert(_master.global_position.is_equal_approx(master_pos_before), "Master did not move when switching to Sub")

	# Clamp out-of-range storeys
	_walls.set_manual_storey(99)
	_assert(_walls.get_displayed_storey() == 1, "set_manual_storey clamps upper bound to 1")
	_walls.set_manual_storey(-99)
	_assert(_walls.get_displayed_storey() == -1, "set_manual_storey clamps lower bound to -1")

	# Toggle Auto back on -> returns to Solo (where Master stands)
	hud.auto_button.button_pressed = true
	await process_frame
	_assert(_walls.is_floor_auto_mode() and _walls.get_displayed_storey() == WorldLevels.GROUND_STOREY, "Re-enabling Auto restores Master's Solo view")
	_assert(hud.floor_label.text == "Solo" and _walls.is_level_visible("roof"), "Roof returns when back on Solo in Auto mode")

	# HUD camera buttons (tooltips name the live keys)
	_assert(hud.rotate_ccw_button.tooltip_text.contains("[Q]"), "HUD CCW tooltip names [Q] (%s)" % hud.rotate_ccw_button.tooltip_text)
	_assert(hud.rotate_cw_button.tooltip_text.contains("[E]"), "HUD CW tooltip names [E] (%s)" % hud.rotate_cw_button.tooltip_text)
	hud.rotate_cw_button.pressed.emit()
	_assert(_cam_rig.get_yaw_step() == 1, "HUD rotate CW button rotates camera to step 1")
	hud.rotate_ccw_button.pressed.emit()
	_assert(_cam_rig.get_yaw_step() == 0, "HUD rotate CCW button rotates camera back to step 0")
	_master.set_physics_process(true)
	hud.queue_free()


func _test_grass_and_wind() -> void:
	# 1. GrassTuftMesh: 360-degree fan (vertices spread across all 4 quadrants)
	var tuft_mesh := GrassTuftMesh.get_tuft("wild")
	var verts := tuft_mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX] as PackedVector3Array
	var q_counts := [0, 0, 0, 0]
	for v in verts:
		if v.y > 0.05:
			var qi := (0 if v.x >= 0.0 else 1) + (0 if v.z >= 0.0 else 2)
			q_counts[qi] += 1
	_assert(q_counts[0] > 0 and q_counts[1] > 0 and q_counts[2] > 0 and q_counts[3] > 0, "GrassTuftMesh blades fan across all 4 quadrants %s" % str(q_counts))

	# 2. GrassField: world-space 360 yaw, tilt, non-uniform scale, and camera independence
	var grass := _grass
	_assert(grass != null, "GrassField present")
	var pos_step0 := grass.get_tuft_positions()
	_cam_rig.set_yaw_step(2, true)
	grass.rebuild()
	var pos_step2 := grass.get_tuft_positions()
	_assert(pos_step0.size() == pos_step2.size() and pos_step0.size() > 1000, "GrassField tuft count/placement is independent of camera rotation (%d)" % pos_step0.size())
	_cam_rig.set_yaw_step(0, true)

	var yaw_quads := [0, 0, 0, 0]
	var tilted := 0
	var non_uniform := 0
	var samples := grass.get_sample_tuft_transforms()
	for xf in samples:
		var bs := xf.basis
		var sx := bs.x.length()
		var sy := bs.y.length()
		if absf(sx - sy) > 0.01:
			non_uniform += 1
		if absf(bs.y.normalized().y) < 0.9995:
			tilted += 1
		var fwd := Vector2(bs.x.x, bs.x.z)
		if fwd.length() > 0.001:
			var qi := (0 if fwd.x >= 0.0 else 1) + (0 if fwd.y >= 0.0 else 2)
			yaw_quads[qi] += 1
	_assert(samples.size() > 100 and yaw_quads[0] > 5 and yaw_quads[1] > 5 and yaw_quads[2] > 5 and yaw_quads[3] > 5, "GrassField tuft yaws span all 4 quadrants %s" % str(yaw_quads))
	_assert(tilted > 20 and non_uniform > 20, "GrassField tufts carry individual tilt (%d) and non-uniform scale (%d)" % [tilted, non_uniform])

	# 3. WorldWind.tick() organic drift (+/-28 deg) and gust intensity (0.72..1.32 * base_strength)
	WorldWind.apply(1.2, 1.0, Vector2(1.0, 0.0))
	var min_s := INF
	var max_s := -INF
	var max_angle_deg := 0.0
	for _i in range(40):
		WorldWind.tick(0.35)
		min_s = minf(min_s, WorldWind.current_strength)
		max_s = maxf(max_s, WorldWind.current_strength)
		var ang_deg := rad_to_deg(absf(WorldWind.base_direction.angle_to(WorldWind.current_direction)))
		max_angle_deg = maxf(max_angle_deg, ang_deg)
	_assert(max_angle_deg > 1.0 and max_angle_deg <= 28.05, "WorldWind.tick drifts direction smoothly within +/-28 deg (max=%.2f)" % max_angle_deg)
	_assert(min_s >= 0.72 * 1.2 - 0.001 and max_s <= 1.32 * 1.2 + 0.001 and (max_s - min_s) > 0.1, "WorldWind.tick varies gust strength in [0.72..1.32]*base (min=%.3f max=%.3f)" % [min_s, max_s])

	WorldWind.apply(0.0, 1.0, Vector2(1.0, 0.0))
	WorldWind.tick(1.0)
	_assert(is_equal_approx(WorldWind.current_strength, 0.0), "WorldWind.tick keeps strength 0 when base_strength is 0")
	WorldWind.apply(1.0, 1.0)

	# 4. grass_tuft.gdshader checks
	var shader_code := FileAccess.get_file_as_string("res://shaders/grass_tuft.gdshader")
	_assert(shader_code.contains("inverse(mat3(MODEL_MATRIX))") and shader_code.contains("cross_sway"), "grass_tuft.gdshader uses exact inverse(mat3(MODEL_MATRIX)) and cross-wind sway")


func _finish() -> void:
	if _failures.is_empty():
		print("ALL CAMERA FLOORS GRASS TESTS PASSED!")
		quit(0)
	else:
		print("CAMERA FLOORS GRASS TESTS FAILED: %d" % _failures.size())
		quit(1)
