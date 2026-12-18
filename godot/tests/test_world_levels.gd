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
	_assert(is_equal_approx(WorldLevels.build_elevation(0, Vector3(0.0, 0.0, -4.0)), 0.5) and is_equal_approx(WorldLevels.build_elevation(0, Vector3(0.0, 0.0, 12.0)), 0.0), "Builder storey 0 uses foundation inside / Solo outside")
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
	_main.call("load_environment", "continuous_estate", Vector3(0.0, 0.0, 19.0), false)
	await process_frame
	await physics_frame
	_master = _main.get_node("SubViewportContainer/SubViewport/World3D/MasterPlayer") as MasterPlayer
	_walls = _main.get_node_or_null("SmartWallSystem") as SmartWallSystem
	_assert(_walls != null, "SmartWallSystem present")
	_walls.set_mode_by_name("smart")
	# Visibility follows the Master in follow mode (the free camera uses its own pivot).
	(_main.get("cam_rig") as IsometricCameraRig).set_mode_by_name("follow", false)

	var levels := _walls.get_levels()
	for id in ["basement_1", "ground", "foundation", "floor_1", "floor_2", "roof"]:
		_assert(levels.has(id), "Official level registered: %s" % id)
	# VIS-C: the belvedere (3rd storey) was removed with the Master's approval.
	_assert(not levels.has("floor_3"), "No 3rd storey: the belvedere was removed (VIS-C decision 3)")

	# B5-1: garden, house closed with roof.
	await _place(Vector3(6.0, 0.0, 20.0))
	_assert(_walls.get_active_level_id() == "ground", "Garden resolves to level Solo")
	_assert(_walls.get_cut_wall_names().is_empty(), "From the garden no wall is cut (house stays closed)")
	_assert(_walls.is_level_visible("roof") and _walls.is_level_visible("floor_2"), "From the garden roof and upper floor are visible")

	# B5-2: first floor, upper floors and roof hidden, localized cut.
	await _place(Vector3(-15.0, 0.5, -7.0))
	_assert(_walls.get_active_level_id() == "floor_1", "Library resolves to Primeiro andar")
	_assert(not _walls.is_level_visible("roof") and not _walls.is_level_visible("floor_2"), "On floor 1 the upper floor and roof are hidden")
	_assert(_walls.is_level_visible("foundation") and _walls.is_level_visible("ground"), "On floor 1 the foundation and Solo stay visible")
	var cut_f1 := _walls.get_cut_wall_names()
	var total_f1 := _walls.get_wall_pieces_on_level("floor_1").size()
	_assert(cut_f1.size() > 0 and cut_f1.size() < total_f1 * 2 / 3, "Wall cut stays around the character's view (%d of %d pieces)" % [cut_f1.size(), total_f1])
	# VIS-LVL-02: a wall run is lowered as a whole (no lone pier/window left standing),
	# and the back (north/west) walls of the character's room stay up.
	var mixed_runs: Array[String] = []
	var run_state := {}
	for pc in _walls.get_wall_pieces_on_level("floor_1"):
		var run := str(pc.get("run", ""))
		if run == "":
			continue
		var c := bool(pc["cut"])
		if run_state.has(run) and bool(run_state[run]) != c and not mixed_runs.has(run):
			mixed_runs.append(run)
		run_state[run] = c
	_assert(mixed_runs.is_empty(), "Every wall run is either fully up or fully down %s" % str(mixed_runs))
	var back_up := true
	for pc in _walls.get_wall_pieces_on_level("floor_1"):
		var bb := SmartWallSystem.piece_world_aabb(pc)
		var cz := bb.get_center().z
		if str(pc.get("axis", "")) == "x" and cz < -11.5 and cz > -12.5 and bb.position.x < -15.0 and bb.end.x > -15.0 and bool(pc["cut"]):
			back_up = false
	_assert(back_up, "The wall behind the character (north of the library) stays up")
	# VIS-C: walls come from the plan, with real doors between the rooms.
	_assert(total_f1 > 100, "The térreo is built from the plan's wall segments (%d pieces)" % total_f1)

	# B5-3: second floor, lower floor is shown closed (no cut on floor_1).
	await _place(Vector3(-15.0, 4.5, -7.0))
	_assert(_walls.get_active_level_id() == "floor_2", "Master suite resolves to Segundo andar")
	_assert(not _walls.is_level_visible("roof"), "On floor 2 the roof is hidden")
	var lower_cut := false
	for p: Dictionary in _walls.get_wall_pieces_on_level("floor_1"):
		if bool(p["cut"]):
			lower_cut = true
	_assert(not lower_cut, "On floor 2 no wall of floor 1 is cut open")

	# B5-4: the gallery over the double-height Salão.
	await _place(Vector3(0.0, 4.5, -9.5))
	_assert(_walls.get_active_level_id() == "floor_2", "Gallery over the Salão resolves to Segundo andar")
	_assert(_walls.is_level_visible("floor_1") and not _walls.is_level_visible("roof"), "From the gallery the hall below stays visible, roof hidden")

	# B5-5: basement.
	await _place(Vector3(-6.0, -3.5, 2.5))
	_assert(_walls.get_active_level_id() == "basement_1", "Basement hall resolves to Subterrâneo")
	_assert(not _walls.is_level_visible("floor_1") and not _walls.is_level_visible("foundation"), "In the basement the floors above are hidden")
	_assert(_walls.is_basement_view(), "Basement view swaps the soil fill for the ground cut plane")
	var arch := _main.find_child("Architecture", true, false)
	var soil_fill := arch.find_child("SoilFill_0", true, false) as Node3D if arch != null else null
	var soil_cut := arch.find_child("SoilCut_0", true, false) as Node3D if arch != null else null
	_assert(soil_fill != null and soil_cut != null and not soil_fill.visible and soil_cut.visible, "Soil fill no longer covers the cellar")
	await _place(Vector3(6.0, 0.0, 20.0))
	_assert(soil_fill != null and soil_fill.visible and not soil_cut.visible, "Back on Solo the ground is whole again")

	# Exterior silhouette behind the house.
	await _place(Vector3(-6.0, 0.0, -13.0))
	_assert(_walls.get_active_level_id() == "ground" and _walls.is_focus_occluded(), "Behind the house the Master is drawn as a silhouette, house stays closed")

	# ---------------------------------------------------------- collisions between floors
	_assert(await _fall(Vector3(-15.0, 4.7, -7.0)) > 4.35, "Floor 2 slab holds the character")
	_assert(await _fall(Vector3(-15.0, 0.7, -7.0)) > 0.35, "Foundation deck over the cellar holds the character")
	_assert(await _fall(Vector3(-6.0, -3.3, 2.5)) > -3.65, "Cellar floor holds the character")
	_assert(await _fall(Vector3(0.0, 4.7, -3.0), 40) < 1.0, "The Salão is open to the gallery (no floor over the double height)")

	# ---------------------------------------------------------- stairs
	var y_cellar := await _walk(Vector3(-10.55, -3.45, -1.15), Vector3(0.0, -4.0, 4.0), 180)
	_assert(y_cellar > 0.3, "Cellar stair leads from Subterrâneo up to floor 1 (y=%.2f pos=%s)" % [y_cellar, str(_master.position)])
	var y_imp := await _walk(Vector3(4.3, 0.55, -1.8), Vector3(0.0, -4.0, -4.0), 180)
	_assert(y_imp > 4.25, "Twin staircase of the Salão climbs to the gallery (y=%.2f pos=%s)" % [y_imp, str(_master.position)])
	var y_imp_w := await _walk(Vector3(-4.3, 0.55, -1.8), Vector3(0.0, -4.0, -4.0), 180)
	_assert(y_imp_w > 4.25, "West flight climbs to the gallery too (y=%.2f)" % y_imp_w)

	# Level transition: walking up the cellar stair switches the active level.
	await _place(Vector3(-6.0, -3.5, 2.5))
	_assert(_walls.get_active_level_id() == "basement_1", "Transition test starts in the basement")
	await _place(Vector3(-10.55, 0.5, 3.8))
	_assert(_walls.get_active_level_id() == "floor_1", "Arriving at the top of the cellar stair switches to floor 1")

	# VIS-LVL-01 regression: near the main door the level never drops to the basement.
	_assert(WorldLevels.storey_for_position(Vector3(0.0, 0.0, 11.6)) == 0 and WorldLevels.storey_for_position(Vector3(0.0, 0.2, 11.9), 0) == 0, "Doorway at Solo height inside the footprint is the first floor, not the basement")
	_assert(WorldLevels.storey_for_position(Vector3(-6.0, -2.0, 2.5)) == -1 and WorldLevels.storey_for_position(Vector3(-6.0, -3.5, 2.5), 0) == -1, "Deep in the cellar is still the basement")
	_assert(WorldLevels.storey_for_height_stable(-0.6, -1) == -1 and WorldLevels.storey_for_height_stable(-0.2, -1) == 0, "Cellar stair keeps hysteresis around the new boundary")
	# Free camera: pivot left at garden height, panned over the hall, Master inside.
	var rig := _main.get("cam_rig") as IsometricCameraRig
	await _place(Vector3(0.0, 0.5, 2.0))
	rig.set_mode_by_name("free", false)
	rig.global_position = Vector3(0.0, 0.7, 10.5)
	_main.call("_update_smart_walls", true)
	_assert(_walls.get_active_level_id() == "floor_1", "Free camera at garden height over the front door shows the first floor (was stuck in the basement)")
	rig.global_position = Vector3(-3.0, 0.7, -2.0)
	_main.call("_update_smart_walls", true)
	_assert(_walls.get_active_level_id() == "floor_1", "Free camera panned into the hall follows the Master's floor")
	await _place(Vector3(-15.5, 4.5, -1.0))
	rig.global_position = Vector3(-12.0, 0.7, -3.0)
	_main.call("_update_smart_walls", true)
	_assert(_walls.get_active_level_id() == "floor_2", "Free camera over the house with the Master upstairs shows the Master's floor")
	rig.global_position = Vector3(0.0, 0.7, 20.0)
	_main.call("_update_smart_walls", true)
	_assert(_walls.get_active_level_id() == "ground", "Free camera over the garden shows Solo")
	rig.set_mode_by_name("follow", false)

	if _failures.size() > 0:
		print("WORLD LEVEL TESTS FAILED: ", _failures.size())
		quit(1)
	else:
		print("ALL WORLD LEVEL TESTS PASSED!")
		quit(0)
