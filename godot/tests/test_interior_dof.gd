extends SceneTree

## VIS-DOF-01: which building stays sharp, and the state inside the real scene.
## Run: Godot_v4.7-stable_win64_console.exe --headless --path godot -s res://tests/test_interior_dof.gd

var _failures: Array[String] = []


func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var parts: Array[Rect2] = [Rect2(-20, -12, 40, 24), Rect2(-12, -15, 4, 3), Rect2(46, -8, 28, 26)]
	var house := Vector3(0, 0.5, 0)
	var office := Vector3(60, 0.5, 5)
	var garden := Vector3(0, 0, 19)
	_assert(InteriorDof.building_in_focus(parts, house, house, false).size() == 2, "Camera and Master in the house: the whole house (block + annex) is sharp")
	_assert(InteriorDof.building_in_focus(parts, garden, house, true).is_empty(), "Camera outside, Master inside: nothing is blurred")
	_assert(InteriorDof.building_in_focus(parts, garden, garden, true).is_empty(), "Both outside: nothing is blurred")
	_assert(InteriorDof.building_in_focus(parts, house, garden, true).is_empty(), "Master outside: nothing is blurred")
	var in_office := InteriorDof.building_in_focus(parts, office, house, false)
	_assert(in_office.size() == 1 and in_office[0] == parts[2], "The sharp building is the camera's, not the Master's")
	var doorway := Vector3(0, 0.5, 12.1)
	_assert(InteriorDof.building_in_focus(parts, doorway, doorway, false).is_empty() and not InteriorDof.building_in_focus(parts, doorway, doorway, true).is_empty(), "A doorway keeps the current state (no flicker)")
	_assert(is_zero_approx(GraphicsSettings.interior_dof_for(GraphicsSettings.QUALITY_LOW)), "Off on Low")
	_assert(GraphicsSettings.interior_dof_for(GraphicsSettings.QUALITY_MEDIUM) > 0.0, "On from Medium")
	_assert(is_zero_approx(GraphicsSettings.interior_dof_for(GraphicsSettings.QUALITY_CUSTOM, false)), "Custom follows visual effects")

	var main := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	main.set("_persist_graphics_enabled", false)
	root.add_child(main)
	await process_frame
	main.graphics_settings.quality_preset = GraphicsSettings.QUALITY_HIGH
	main.apply_graphics_settings(false, false)
	var dof: InteriorDof = main.get("interior_dof")
	var rig: IsometricCameraRig = main.get("cam_rig")
	var master: CharacterBody3D = main.get("master")
	_assert(dof != null and rig.camera.compositor != null and rig.camera.compositor.compositor_effects.has(dof.effect), "The effect is on the game camera")
	main.set_process(false)

	rig.set_process(false)
	master.set_physics_process(false)
	master.global_position = Vector3(-16, 0.55, 9.5)
	rig.global_position = Vector3(-16, 1.2, 9.5)
	dof.update(0.1)
	_assert(dof.focus_amount > 0.0 and dof.focus_amount < 1.0, "The blur fades in instead of popping")
	dof.update(1.0)
	_assert(is_equal_approx(dof.focus_amount, 1.0) and dof.effect.enabled, "Indoors: outdoors fully blurred")
	rig.set_tilt_shift_strength(1.0)
	rig.set_ortho_size(20.0)
	rig._update_tilt_shift()
	_assert(rig._tilt_attrs == null or not rig._tilt_attrs.dof_blur_far_enabled, "Indoors the tilt-shift does not blur the house on a wide zoom")
	rig.global_position = Vector3(-16, 1.2, 19)
	dof.update(0.1)
	_assert(dof.effect.enabled and not dof.effect.rects.is_empty(), "Leaving: fades out around the same building")
	dof.update(1.0)
	_assert(is_zero_approx(dof.focus_amount) and not dof.effect.enabled, "Camera out, Master still in: everything sharp and no GPU cost")
	rig.global_position = Vector3(-16, 1.2, 9.5)
	dof.update(1.0, true)
	_assert(not dof.effect.enabled, "Builder open: the lot stays sharp")

	# A room the player built on the lawn counts as a building too.
	var bw: Node = main.get("builder_world")
	bw.set("_auto_rooms", {"r": {"bounds": {"min_x": -6.0, "min_z": 16.0, "width_m": 5.0, "depth_m": 5.0}}})
	master.global_position = Vector3(-4, 0.05, 18)
	rig.global_position = Vector3(-4, 0.7, 18)
	dof.update(1.1)
	_assert(dof.effect.enabled and dof.effect.rects.size() == 1, "A closed room built by the player blurs its outside")

	print("RESULT: %d failure(s)" % _failures.size())
	quit(1 if not _failures.is_empty() else 0)
