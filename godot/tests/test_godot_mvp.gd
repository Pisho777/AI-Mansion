extends SceneTree

## Automated headless verification suite for AI MANSION Godot 4.7 (Master Architectural Reconstruction).
## Run: Godot_v4.7-stable_win64_console.exe --headless --path godot -s res://tests/test_godot_mvp.gd

var _failures: Array[String] = []

func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)

func _init() -> void:
	call_deferred("_run_tests")

func _run_tests() -> void:
	var state_path := "user://godot_state.json"
	var state_existed := FileAccess.file_exists(state_path)
	var state_backup := ""
	if state_existed:
		var rf := FileAccess.open(state_path, FileAccess.READ)
		if rf != null:
			state_backup = rf.get_as_text()
			rf.close()
		DirAccess.remove_absolute(ProjectSettings.globalize_path(state_path))

	var main_scene := load("res://scenes/main.tscn") as PackedScene
	_assert(main_scene != null, "Load res://scenes/main.tscn")
	if main_scene == null:
		quit(1)
		return

	var main := main_scene.instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	main.load_environment("continuous_estate", Vector3(0.0, 0.0, -0.5), false)
	await process_frame

	var master := main.get_node("SubViewportContainer/SubViewport/World3D/MasterPlayer") as MasterPlayer
	var hermes := main.get_node("SubViewportContainer/SubViewport/World3D/HermesAgent") as AIAgentNPC
	var clara := main.get_node("SubViewportContainer/SubViewport/World3D/ClaraSimAgent") as AmbientSimNPC
	var cam_rig := main.get_node("SubViewportContainer/SubViewport/World3D/IsometricCameraRig") as IsometricCameraRig
	var smart_walls := main.get_node_or_null("SmartWallSystem") as SmartWallSystem
	var sub_vc := main.get_node("SubViewportContainer") as SubViewportContainer
	var sub_vp := main.get_node("SubViewportContainer/SubViewport") as SubViewport
	var native_disp := main.get_node_or_null("NativeViewportDisplay") as TextureRect

	_assert(main.graphics_settings != null and main.graphics_settings.render_style == "native", "Default rendering style is native")
	_assert(not sub_vc.stretch and sub_vc.stretch_shrink == 1, "SubViewportContainer disables artificial 3x shrink in native mode")
	_assert(sub_vp.size == root.size and is_equal_approx(sub_vp.scaling_3d_scale, 1.0), "Native SubViewport matches physical root size 1:1 (%s)" % str(sub_vp.size))
	_assert(native_disp != null and native_disp.visible, "NativeViewportDisplay active for 1:1 presentation")

	main.graphics_settings.render_style = "pixelated"
	main.graphics_settings.pixel_scale = 3
	main.apply_graphics_settings(false, false)
	await process_frame
	_assert(sub_vc.stretch and sub_vc.stretch_shrink == 3, "Optional pixelated mode restores 3x integer scaling")
	_assert(sub_vp.size.x <= 480 and sub_vp.size.y <= 480, "Optional pixelated SubViewport reduces internal resolution (%s)" % str(sub_vp.size))

	main.graphics_settings.render_style = "native"
	main.apply_graphics_settings(false, false)
	await process_frame
	_assert(not sub_vc.stretch and sub_vp.size == root.size, "Restoring native mode returns 1:1 physical resolution")
	_assert(cam_rig.camera.projection == Camera3D.PROJECTION_ORTHOGONAL, "Camera3D uses PROJECTION_ORTHOGONAL")
	_assert(master.anim_sprite != null and master.anim_sprite.sprite_frames != null, "Master SpriteFrames loaded from JSON")
	_assert(master.animations_meta.size() == 41, "Master metadata defines all 41 animations")
	_assert(master.anim_sprite.sprite_frames.has_animation("walk_northeast"), "Master has 8-way walk_northeast animation")
	_assert(master.anim_sprite.sprite_frames.has_animation("idle_southwest"), "Master has 8-way idle_southwest animation")
	_assert(not master.anim_sprite.flip_h, "No horizontal mirroring used")
	_assert(hermes.animations_meta.size() == 41 and hermes.anim_sprite.sprite_frames.has_animation("working"), "Hermes has 41 animations including working")
	_assert(hermes.operational_status == "disconnected", "Hermes starts honestly as disconnected without inventing activity")
	_assert(is_equal_approx(hermes.position.y, 0.5) and MansionEnvironmentBuilder.get_room_id_for_position(hermes.position) == "tech_study", "Hermes is stationed in the Tech Study on the first floor (VIS-C, y=%.2f)" % hermes.position.y)
	_assert(clara != null and clara.visible, "Ambient simulation NPC Clara is active in continuous world")

	var estate_root := main.get_node_or_null("SubViewportContainer/SubViewport/World3D/EnvironmentRoot/MansionEstate")
	_assert(estate_root != null, "Continuous MansionEstate root loaded")
	var nav_reg := main.get_node_or_null("SubViewportContainer/SubViewport/World3D/EnvironmentRoot/MansionEstate/NavigationRegion3D")
	_assert(nav_reg != null, "MansionEstate includes NavigationRegion3D")
	var stairs := main.get_node_or_null("SubViewportContainer/SubViewport/World3D/EnvironmentRoot/MansionEstate/NavigationRegion3D/Architecture/ImperialStaircase")
	_assert(stairs != null, "Architecture includes ImperialStaircase")

	# Test Sims-style camera zoom tiers
	cam_rig.set_ortho_size(22.0)
	_assert(cam_rig.get_zoom_tier() == "estate" and cam_rig.camera.size >= 20.0, "Camera supports distant estate overview zoom")
	cam_rig.set_ortho_size(12.0)
	_assert(cam_rig.get_zoom_tier() == "architectural", "Camera supports intermediate architectural zoom")
	cam_rig.set_ortho_size(6.0)
	_assert(cam_rig.get_zoom_tier() == "room", "Camera supports close room inspection zoom")

	# Test SmartWallSystem modes & floor visibility
	_assert(smart_walls != null, "SmartWallSystem is active in Main")
	var start_wall_mode := smart_walls.get_mode_name()
	_assert(start_wall_mode == "smart", "SmartWallSystem starts in smart mode")
	var cycled_mode := smart_walls.cycle_mode()
	_assert(cycled_mode == "room", "SmartWallSystem cycles modes cleanly")
	smart_walls.set_mode_by_name("smart")

	# Twin staircase of the Salão (VIS-C): from the First Floor (Y=0.5) the West and
	# East flights climb north to the gallery of the Second Floor (Y=4.5).
	var west: Vector3 = MansionPlan.STAIRS[0][2]
	var east: Vector3 = MansionPlan.STAIRS[1][2]
	master.set_physics_process(false) # the test presses the keys
	master.position = west + Vector3(0.0, 0.55, 0.6)
	for _i in range(90):
		master.motor.move(1.0 / 60.0, Vector3(0.0, 0.0, -1.0), CharacterMotor.Pace.RUN)
		await physics_frame
	_assert(master.position.y >= 2.25, "Master climbs the West flight past its middle (y=%.2f)" % master.position.y)

	master.position = east + Vector3(0.0, 0.55, 0.6)
	for _i in range(150):
		master.motor.move(1.0 / 60.0, Vector3(0.0, 0.0, -1.0), CharacterMotor.Pace.RUN)
		await physics_frame
	_assert(master.position.y >= 4.25, "Master climbs the East flight to the Upper Floor gallery (y=%.2f)" % master.position.y)

	# Test seamless Ground Hall -> Garden walk without unloading scene
	master.position = Vector3(0.0, 0.55, 3.2)
	for _i in range(45):
		master.motor.move(1.0 / 60.0, Vector3(0.0, 0.0, 1.0), CharacterMotor.Pace.RUN)
		await physics_frame
	_assert(master.position.z > 4.2 and hermes.visible and clara.visible, "Master walks seamlessly from Grand Hall to Garden in continuous world")
	master.set_physics_process(true)

	# Test furniture anchor usage (Master Suite canopy bed)
	master.position = Vector3(-11.0, 4.5, -0.4)
	master.enter_furniture_anchor(Vector3(-12.0, 4.86, -0.4), "east", "sleeping")
	_assert(master.is_using_anchor and master.current_anim_id == "sleeping", "Master uses Master Suite bed anchor cleanly")
	master.exit_furniture_anchor()
	_assert(not master.is_using_anchor, "Master exits furniture anchor cleanly")

	# Test camera mode toggle (Y) without resetting scene
	_assert(cam_rig.get_mode_name() == "follow", "Camera starts in follow mode")
	cam_rig.toggle_mode()
	_assert(cam_rig.get_mode_name() == "free", "Camera toggles to free mode")
	cam_rig.toggle_mode()
	_assert(cam_rig.get_mode_name() == "follow", "Camera toggles back to follow mode")

	# Test Master collision against North Exterior Wall (Z = -6.0, gallery of floor 2)
	master.position = Vector3(-3.0, 4.55, -5.1)
	for _i in range(30):
		master.motor.move(1.0 / 60.0, Vector3(0.0, 0.0, -1.0), CharacterMotor.Pace.RUN)
		await physics_frame
	_assert(master.position.z > -5.95, "Master collides with North exterior wall (z=%.2f)" % master.position.z)

	# Test day/night lighting update
	main.time_of_day_hours = 21.5
	main._apply_day_night_lighting()
	_assert(main.sun_light.light_energy < 0.4, "Night cycle dims directional sun light")

	if state_existed:
		var wf := FileAccess.open(state_path, FileAccess.WRITE)
		if wf != null:
			wf.store_string(state_backup)
			wf.close()
	elif FileAccess.file_exists(state_path):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(state_path))

	if _failures.size() > 0:
		print("TESTS FAILED: ", _failures.size())
		quit(1)
	else:
		print("ALL GODOT RECONSTRUCTION TESTS PASSED!")
		quit(0)
