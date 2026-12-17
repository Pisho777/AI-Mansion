extends SceneTree

## VIS-AFK: painterly time-of-day grade, visible roofs, level fade state and the name
## tag rule for agents hidden by the house.
## Run: Godot_v4.7-stable_win64_console.exe --headless --path godot -s res://tests/test_visual_polish.gd

var _failures: Array[String] = []
var _main: Node
var _master: MasterPlayer
var _walls: SmartWallSystem


func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)


func _init() -> void:
	call_deferred("_run_tests")


func _place(pos: Vector3) -> void:
	_master.position = pos
	_master.velocity = Vector3.ZERO
	await physics_frame
	_main.call("_update_smart_walls", true)
	await process_frame


func _run_tests() -> void:
	# ---------------------------------------------------------- grade (pure)
	var night := StylizedAtmosphere.sample(21.5)
	var noon := StylizedAtmosphere.sample(12.0)
	var golden := StylizedAtmosphere.sample(17.0)
	_assert(float(night["sun_energy"]) < 0.4, "Night keeps the sun dim (%.2f)" % float(night["sun_energy"]))
	_assert(float(noon["sun_energy"]) > 0.9, "Noon sun is bright (%.2f)" % float(noon["sun_energy"]))
	var gc: Color = golden["sun_color"]
	_assert(gc.r > gc.b + 0.25, "Late afternoon sun is warm (golden hour)")
	var amb: Color = noon["ambient_color"]
	_assert(amb.b > amb.r, "Day ambient is cool, so shade contrasts with the warm sun")
	var max_step := 0.0
	var prev := StylizedAtmosphere.sample(0.0)
	for i in range(1, 24 * 12 + 1):
		var cur := StylizedAtmosphere.sample(float(i) / 12.0)
		max_step = maxf(max_step, absf(float(cur["sun_energy"]) - float(prev["sun_energy"])))
		prev = cur
	_assert(max_step < 0.08, "Day/night cycle has no visible pops (max step per 5 min %.3f)" % max_step)
	_assert(is_equal_approx(float(StylizedAtmosphere.sample(0.0)["sun_energy"]), float(StylizedAtmosphere.sample(24.0)["sun_energy"])), "Cycle wraps at midnight")

	# ---------------------------------------------------------- scene
	var scene := load("res://scenes/main.tscn") as PackedScene
	_assert(scene != null, "Loaded res://scenes/main.tscn")
	if scene == null:
		quit(1)
		return
	_main = scene.instantiate()
	_main.set("_persist_state_enabled", false)
	root.add_child(_main)
	await process_frame
	_main.call("load_environment", "continuous_estate", Vector3(0.0, 0.0, 11.0), false)
	await process_frame
	await physics_frame
	_master = _main.get_node("SubViewportContainer/SubViewport/World3D/MasterPlayer") as MasterPlayer
	_walls = _main.get_node_or_null("SmartWallSystem") as SmartWallSystem
	_walls.set_mode_by_name("smart")
	(_main.get("cam_rig") as IsometricCameraRig).set_mode_by_name("follow", false)

	# Roofs: the slopes face up and out (they were back-face culled before).
	var roof_lv := _walls.get_levels().get("roof") as BuildingLevel
	var roof_mesh := roof_lv.find_child("Roof_Hall", true, false) as MeshInstance3D
	_assert(roof_mesh != null and roof_mesh.mesh != null, "Roof_Hall mesh exists")
	if roof_mesh != null and roof_mesh.mesh != null:
		var arrays := roof_mesh.mesh.surface_get_arrays(0)
		var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
		var center := Vector3.ZERO
		for v in verts:
			center += v
		center /= float(verts.size())
		var outward := 0
		var tris := verts.size() / 3
		for t in range(tris):
			var a := verts[t * 3]
			var b := verts[t * 3 + 1]
			var c := verts[t * 3 + 2]
			# Godot front faces are clockwise: their normal is (c - a) x (b - a).
			var n := (c - a).cross(b - a)
			var mid := (a + b + c) / 3.0
			if n.dot(mid - Vector3(center.x, center.y - 5.0, center.z)) > 0.0:
				outward += 1
		_assert(outward == tris, "All %d roof faces face outward (front faces visible from above): %d" % [tris, outward])

	# HUD skin applied.
	var env_label := _main.get("env_label") as Label
	_assert(env_label != null and env_label.get_theme_stylebox("normal") is StyleBoxFlat, "Location banner styled")
	_assert(_main.get_node_or_null("HUD/Vignette") != null, "Painted vignette present in the HUD")

	# Level state changes at once (the fade is only visual; off in headless).
	await _place(Vector3(6.0, 0.0, 20.0))
	_assert(roof_lv.is_shown() and roof_lv.visible, "From the garden the roof is shown")
	await _place(Vector3(0.0, 0.5, -1.5))
	_assert(not roof_lv.is_shown() and not roof_lv.visible and not roof_lv.is_fading(), "On floor 1 the roof is hidden immediately in headless runs")
	# With the fade on, the logical state flips at once and the node stays until the end.
	BuildingLevel.fade_enabled = true
	roof_lv.set_level_visible(true)
	_assert(roof_lv.is_shown() and roof_lv.visible, "Showing a level is immediate in state")
	for g in roof_lv.find_children("*", "GeometryInstance3D", true, false):
		_assert(is_zero_approx((g as GeometryInstance3D).transparency), "No leftover transparency after an instant switch")
		break

	# Name tags: an agent inside the house is not seen from the garden.
	await _place(Vector3(-2.0, 0.0, 19.0))
	var clara := _main.get("clara_sim") as Node3D
	clara.global_position = Vector3(-16.0, 0.5, -2.5)
	await physics_frame
	_assert(not _walls.is_actor_seen(clara), "Clara inside the house is hidden from the garden (no tag over the roof)")
	clara.global_position = Vector3(3.0, 0.0, 20.0)
	await physics_frame
	_assert(_walls.is_actor_seen(clara), "Clara in the garden is seen")
	var cam_rig := _main.get("cam_rig") as IsometricCameraRig
	cam_rig.focus_world_point(clara.global_position, 7.0)
	_main.call("_update_crisp_world_labels")
	var plates := _main.get("nameplates") as WorldNameplates
	var tag := plates.get_plate(clara)
	_assert(tag != null and tag.visible, "Clara's tag shows when she is in the open")

	# VIS-NAT-01: vegetation from assets/models/nature replaces the blocky trees.
	var props: Array[Node3D] = []
	var stack: Array[Node] = [_main]
	var old_blocky := 0
	while not stack.is_empty():
		var n: Node = stack.pop_back()
		if n is Node3D and n.has_meta("nature_prop"):
			props.append(n as Node3D)
		if n.name.begins_with("Tree_Oak") or n.name.begins_with("Tree_Blossom"):
			old_blocky += 1
		stack.append_array(n.get_children())
	_assert(props.size() >= 12, "Nature models placed on the map (%d)" % props.size())
	_assert(old_blocky == 0, "No blocky tree_garden / tree_blossom trees left in the main map")
	var inside := 0
	var trees_without_trunk := 0
	for pr in props:
		if WorldLevels.is_inside_building(pr.global_position, 0.5):
			inside += 1
		if str(pr.get_meta("nature_prop")).begins_with("trees/") and pr.name.begins_with("Tree_") and pr.get_node_or_null("TrunkCol") == null:
			trees_without_trunk += 1
	_assert(inside == 0, "No vegetation inside the mansion footprint (%d)" % inside)
	_assert(trees_without_trunk == 0, "Garden trees have trunk colliders")

	# VIS-UI-05: colour grade by hour and tilt-shift only on wide views of High/Ultra.
	var g_noon := StylizedAtmosphere.grade(12.0)
	var g_gold := StylizedAtmosphere.grade(17.6)
	var g_night := StylizedAtmosphere.grade(22.0)
	_assert(float(g_gold["saturation"]) > float(g_noon["saturation"]), "Golden hour is more saturated than noon")
	_assert(float(g_night["saturation"]) < float(g_noon["saturation"]), "Night is calmer (less saturated) than noon")
	_assert(is_zero_approx(IsometricCameraRig.tilt_shift_amount(6.0, 1.0)), "No tilt-shift at the room zoom")
	_assert(IsometricCameraRig.tilt_shift_amount(20.0, 1.0) > 0.9, "Tilt-shift on the wide view")
	_assert(is_zero_approx(GraphicsSettings.tilt_shift_for(GraphicsSettings.QUALITY_LOW)) and is_zero_approx(GraphicsSettings.tilt_shift_for(GraphicsSettings.QUALITY_MEDIUM)), "Low and Medium presets turn tilt-shift off")
	_assert(GraphicsSettings.tilt_shift_for(GraphicsSettings.QUALITY_ULTRA) > GraphicsSettings.tilt_shift_for(GraphicsSettings.QUALITY_HIGH), "Ultra tilt-shift a little stronger than High")

	# VIS-UI-06: parterre hedges use the painted foliage shader.
	var hedges := 0
	var painted := 0
	var hstack: Array[Node] = [_main]
	while not hstack.is_empty():
		var hn: Node = hstack.pop_back()
		if hn is MeshInstance3D and str(hn.name).begins_with("Parterre_") and not str(hn.name).ends_with("_Soil"):
			hedges += 1
			var hm := (hn as MeshInstance3D).material_override as ShaderMaterial
			if hm != null and hm.shader != null and hm.shader.resource_path.ends_with("painted_hedge.gdshader"):
				painted += 1
		hstack.append_array(hn.get_children())
	_assert(hedges > 0 and painted == hedges, "Parterre hedges use the painted hedge shader (%d of %d)" % [painted, hedges])

	if _failures.is_empty():
		print("ALL VISUAL POLISH TESTS PASSED!")
		quit(0)
	else:
		print("FAILED: %d" % _failures.size())
		quit(1)
