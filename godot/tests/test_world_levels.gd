extends SceneTree

## Trabalho B: level hierarchy, rule-based visibility and vertical circulation.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_world_levels.gd
## Contract: docs/Planejamento/Contrato-Espacial-Niveis.md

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


func _walk(start: Vector3, vel: Vector3, frames: int) -> float:
	_master.position = start
	for _i in range(frames):
		_master.velocity = vel
		_master.move_and_slide()
		await physics_frame
	return _master.position.y


func _fall(start: Vector3, frames: int = 30) -> float:
	return await _walk(start, Vector3(0.0, -6.0, 0.0), frames)


func _run_tests() -> void:
	# ---------------------------------------------------------- pure contract
	_assert(is_equal_approx(WorldLevels.storey_elevation(0), 0.5), "Primeiro andar rests on the foundation (Y=0.5)")
	_assert(is_equal_approx(WorldLevels.storey_elevation(1), 4.5), "Segundo andar at Y=4.5")
	_assert(is_equal_approx(WorldLevels.storey_elevation(-1), -3.5), "Subterrâneo at Y=-3.5")
	_assert(is_equal_approx(WorldLevels.storey_elevation(5), 20.5) and WorldLevels.storey_level_id(5) == "floor_6", "Additional floors follow the generic formula (floor_6 at Y=20.5)")
	_assert(WorldLevels.storey_from_level_id("floor_6") == 5 and WorldLevels.storey_from_level_id("basement_1") == -1, "Level ids round-trip to storey indices")
	_assert(WorldLevels.storey_for_height(0.5) == 0 and WorldLevels.storey_for_height(4.5) == 1 and WorldLevels.storey_for_height(-3.5) == -1 and WorldLevels.storey_for_height(8.5) == 2, "Storey resolved from standing height")
	_assert(WorldLevels.storey_for_position(Vector3(0.0, 0.5, 12.0)) == WorldLevels.GROUND_STOREY, "Outside the footprint the level is Solo")
	_assert(WorldLevels.storey_for_height_stable(4.3, 1) == 1 and WorldLevels.storey_for_height_stable(4.3, 0) == 0, "Level hysteresis avoids flicker at stair tops")
	_assert(is_equal_approx(WorldLevels.build_elevation(0, Vector3(0.0, 0.0, -6.0)), 0.5) and is_equal_approx(WorldLevels.build_elevation(0, Vector3(0.0, 0.0, 12.0)), 0.0), "Builder storey 0 uses foundation inside / Solo outside")
	_assert(is_equal_approx(WorldLevels.repair_legacy_height(Vector3(0.0, 0.0, -6.0)).y, 0.52), "Legacy saves inside the house are lifted onto the foundation")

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
	_assert(_walls != null, "SmartWallSystem present")
	_walls.set_mode_by_name("smart")
	# Visibility follows the Master in follow mode (the free camera uses its own pivot).
	(_main.get("cam_rig") as IsometricCameraRig).set_mode_by_name("follow", false)

	var levels := _walls.get_levels()
	for id in ["basement_1", "ground", "foundation", "floor_1", "floor_2", "floor_3", "roof"]:
		_assert(levels.has(id), "Official level registered: %s" % id)

	# B5-1: garden, house closed with roof.
	await _place(Vector3(4.0, 0.0, 9.5))
	_assert(_walls.get_active_level_id() == "ground", "Garden resolves to level Solo")
	_assert(_walls.get_cut_wall_names().is_empty(), "From the garden no wall is cut (house stays closed)")
	_assert(_walls.is_level_visible("roof") and _walls.is_level_visible("floor_2") and _walls.is_level_visible("floor_3"), "From the garden roof and upper floors are visible")

	# B5-2: first floor, upper floors and roof hidden, localized cut.
	await _place(Vector3(-9.0, 0.5, -1.0))
	_assert(_walls.get_active_level_id() == "floor_1", "Living room resolves to Primeiro andar")
	_assert(not _walls.is_level_visible("roof") and not _walls.is_level_visible("floor_2") and not _walls.is_level_visible("floor_3"), "On floor 1 the upper floors and roof are hidden")
	_assert(_walls.is_level_visible("foundation") and _walls.is_level_visible("ground"), "On floor 1 the foundation and Solo stay visible")
	var cut_f1 := _walls.get_cut_wall_names()
	var total_f1 := _walls.get_wall_pieces_on_level("floor_1").size()
	_assert(cut_f1.size() > 0 and cut_f1.size() < total_f1 / 3, "Wall cut is localized around the character (%d of %d pieces)" % [cut_f1.size(), total_f1])

	# B5-3: second floor, lower floor is shown closed (no cut on floor_1).
	await _place(Vector3(-9.5, 4.5, -0.5))
	_assert(_walls.get_active_level_id() == "floor_2", "Suite resolves to Segundo andar")
	_assert(not _walls.is_level_visible("roof") and not _walls.is_level_visible("floor_3"), "On floor 2 the floor above and roof are hidden")
	var lower_cut := false
	for p: Dictionary in _walls.get_wall_pieces_on_level("floor_1"):
		if bool(p["cut"]):
			lower_cut = true
	_assert(not lower_cut, "On floor 2 no wall of floor 1 is cut open")

	# B5-4: additional floor (belvedere).
	await _place(Vector3(-9.0, 8.5, -8.6))
	_assert(_walls.get_active_level_id() == "floor_3", "Belvedere resolves to 3º andar")
	_assert(_walls.is_level_visible("floor_2") and not _walls.is_level_visible("roof"), "On floor 3 lower floors visible, roof hidden")

	# B5-5: basement.
	await _place(Vector3(-8.0, -3.5, -9.8))
	_assert(_walls.get_active_level_id() == "basement_1", "Cellar resolves to Subterrâneo")
	_assert(not _walls.is_level_visible("floor_1") and not _walls.is_level_visible("foundation"), "In the basement the floors above are hidden")
	_assert(_walls.is_basement_view(), "Basement view swaps the soil fill for the ground cut plane")
	var arch := _main.find_child("Architecture", true, false)
	var soil_fill := arch.find_child("SoilFill_East", true, false) as Node3D if arch != null else null
	var soil_cut := arch.find_child("SoilCut_East", true, false) as Node3D if arch != null else null
	_assert(soil_fill != null and soil_cut != null and not soil_fill.visible and soil_cut.visible, "Soil fill no longer covers the cellar")
	await _place(Vector3(4.0, 0.0, 9.5))
	_assert(soil_fill != null and soil_fill.visible and not soil_cut.visible, "Back on Solo the ground is whole again")

	# Exterior silhouette behind the house.
	await _place(Vector3(-6.0, 0.0, -15.6))
	_assert(_walls.get_active_level_id() == "ground" and _walls.is_focus_occluded(), "Behind the house the Master is drawn as a silhouette, house stays closed")

	# ---------------------------------------------------------- collisions between floors
	_assert(await _fall(Vector3(-9.5, 4.7, -0.5)) > 4.35, "Floor 2 slab holds the character")
	_assert(await _fall(Vector3(-9.0, 0.7, -9.0)) > 0.35, "Foundation deck over the cellar holds the character")
	_assert(await _fall(Vector3(-9.0, -3.3, -9.0)) > -3.65, "Cellar floor holds the character")

	# ---------------------------------------------------------- stairs
	var y_cellar := await _walk(Vector3(-13.05, -3.45, -11.8), Vector3(0.0, -4.0, 4.0), 150)
	_assert(y_cellar > 0.3, "Cellar stair leads from Subterrâneo up to floor 1 (y=%.2f pos=%s)" % [y_cellar, str(_master.position)])
	var y_belv := await _walk(Vector3(-13.1, 4.55, -4.9), Vector3(0.0, -4.0, -4.0), 150)
	_assert(y_belv > 8.25, "Belvedere stair leads from floor 2 to floor 3 (y=%.2f pos=%s)" % [y_belv, str(_master.position)])
	var y_imp := await _walk(Vector3(0.0, 0.55, -6.1), Vector3(0.0, -4.0, -4.2), 70)
	_assert(y_imp > 2.25, "Imperial staircase climbs to the mid landing (y=%.2f)" % y_imp)

	# Level transition: walking up the cellar stair switches the active level.
	await _place(Vector3(-8.0, -3.5, -9.8))
	_assert(_walls.get_active_level_id() == "basement_1", "Transition test starts in the basement")
	await _place(Vector3(-13.05, 0.5, -4.8))
	_assert(_walls.get_active_level_id() == "floor_1", "Arriving at the top of the cellar stair switches to floor 1")

	if _failures.size() > 0:
		print("WORLD LEVEL TESTS FAILED: ", _failures.size())
		quit(1)
	else:
		print("ALL WORLD LEVEL TESTS PASSED!")
		quit(0)
