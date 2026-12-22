extends SceneTree

## GODOT-LOTS-A: unlockable lots of the main map.
## Run: Godot --headless --path godot -s res://tests/test_estate_lots.gd

const SAVE := "user://test_estate_lots.json"

var _failed: int = 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		print("PASS: %s" % msg)
	else:
		push_error("FAIL: %s" % msg)
		_failed += 1


func _init() -> void:
	call_deferred("_run_tests")


func _ray_hits_ground(space: PhysicsDirectSpaceState3D, x: float, z: float) -> bool:
	var q := PhysicsRayQueryParameters3D.create(Vector3(x, 5.0, z), Vector3(x, -2.0, z))
	var hit := space.intersect_ray(q)
	return not hit.is_empty()


func _ray_blocked(space: PhysicsDirectSpaceState3D, from: Vector3, to: Vector3) -> bool:
	var q := PhysicsRayQueryParameters3D.create(from, to)
	return not space.intersect_ray(q).is_empty()


func _run_tests() -> void:
	if FileAccess.file_exists(SAVE):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(SAVE))

	# 1. Map initialization and grid
	var m := EstateLotMap.new()
	m.setup_default()
	_assert(m.lots.size() == 15 * 11, "Map has 15 x 11 = 165 lots")
	_assert(m.count_unlocked() == 54, "54 core lots (9 x 6) start unlocked")
	var core := m.get_unlocked_bounds()
	_assert(core == Rect2(-30.0, -30.0, 108.0, 72.0), "Core covers X[-30,78] Z[-30,42]")
	_assert(core.encloses(MansionPlan.ESTATE_BOUNDS), "Core contains the whole 60x54m mansion estate and its resort grounds")
	_assert(WorldMapLayout.OFFICE_YARD.grow(0.01).encloses(OfficeHQPlan.FOOTPRINT), "The yard of the main map holds the whole Office HQ")
	var all_on_grid := true
	for lot_v in m.lots.values():
		var r := (lot_v as EstateLot).world_bounds
		if not is_equal_approx(snappedf(r.position.x, 0.5), r.position.x) or not is_equal_approx(snappedf(r.position.y, 0.5), r.position.y):
			all_on_grid = false
	_assert(all_on_grid, "Every lot edge lies on the 0.5 m Builder grid")

	# 2. Lot identification
	_assert(m.get_lot_at(0.0, 0.0).id == "lot_1_1", "Origin belongs to lot_1_1")
	_assert(m.get_lot_at(-18.0, -18.0).id == "lot_0_0", "Lot corner is inclusive")
	_assert(m.get_lot_at(18.0, 0.0).id == "lot_3_1", "X = 18 belongs to the next lot east")
	_assert(m.get_lot_at(-18.01, 0.0).id == "lot_-1_1", "Negative coords map west")
	_assert(m.get_lot_at(500.0, 0.0) == null, "Outside the map -> no lot")
	_assert(m.is_point_unlocked(10.0, 20.0) and m.is_point_unlocked(60.0, 6.0) and not m.is_point_unlocked(85.0, 0.0), "Unlocked test by position")

	# 3. States
	_assert(m.get_state(m.get_lot("lot_8_1")) == EstateLot.State.AVAILABLE, "Neighbour east of campus core is available")
	_assert(m.get_state(m.get_lot("lot_9_1")) == EstateLot.State.LOCKED, "Second ring east is locked")
	_assert(m.get_lots_in_state(EstateLot.State.AVAILABLE).size() == 30, "30 lots available around the 9x6 core")
	var bad := m.unlock("lot_9_1")
	_assert(not bool(bad["ok"]), "Cannot unlock a non-adjacent lot")
	_assert(not bool(m.unlock("lot_1_1")["ok"]), "Cannot unlock an already unlocked lot")

	# 4. Unlock in four directions
	for id in ["lot_8_2", "lot_-2_1", "lot_1_-2", "lot_1_5"]:
		_assert(bool(m.unlock(id)["ok"]), "Unlock %s" % id)
	_assert(m.get_state(m.get_lot("lot_9_2")) == EstateLot.State.AVAILABLE, "Unlocking expands availability (lot_9_2)")
	_assert(m.get_lot("lot_8_2").connections.has("lot_7_2"), "Unlocked lot connects to its neighbour")
	_assert(m.get_unlocked_bounds() == Rect2(-42.0, -42.0, 132.0, 96.0), "Usable bounds grow in all directions")
	_assert(m.is_rect_unlocked(Rect2(77.0, 7.0, 2.0, 2.0)), "Footprint across core/new lot edge is buildable")
	_assert(not m.is_rect_unlocked(Rect2(77.0, -5.0, 2.0, 2.0)), "Footprint crossing into a locked lot is not")
	_assert(m.unlock("lot_9_2")["ok"] and m.unlock("lot_9_3")["ok"], "Chain unlock further east")

	# 5. Persistence across restart
	_assert(bool(m.save(SAVE)["ok"]), "Save lot state")
	var m2 := EstateLotMap.new()
	m2.setup_default()
	var lres := m2.load_from(SAVE)
	_assert(bool(lres["ok"]), "Load lot state")
	_assert(m2.count_unlocked() == m.count_unlocked(), "Same number of unlocked lots after reload (%d)" % m2.count_unlocked())
	_assert(m2.get_lot("lot_9_3").unlocked and m2.get_lot("lot_9_3").unlocked_at > 0, "Unlock time restored")
	_assert(m2.get_lot("lot_9_3").connections.has("lot_9_2"), "Connections rebuilt after reload")
	var tampered := m2.export_dict()
	tampered["lot_size"] = 10.0
	_assert(not bool(EstateLotMap.new().import_dict(tampered)["ok"]), "Save with a different grid is rejected")

	# 6. Builder integration
	EstateLotMap.active = null
	var meta := {"support_type": "floor"}
	_assert(bool(SnapAndValidator.evaluate_object_placement(meta, Vector3(30.0, 0.0, 30.0), 0.0, 0, null)["valid"]), "Without an active map the Builder is unrestricted")
	EstateLotMap.active = m2
	var ok_ev := SnapAndValidator.evaluate_object_placement(meta, Vector3(84.0, 0.0, 16.0), 0.0, 0, null)
	_assert(bool(ok_ev["valid"]), "Builder accepts an object on a new lot")
	var bad_ev := SnapAndValidator.evaluate_object_placement(meta, Vector3(84.0, 0.0, -10.0), 0.0, 0, null)
	_assert(not bool(bad_ev["valid"]) and str(bad_ev["reason"]) == "Fora dos lotes desbloqueados", "Builder rejects an object on a locked lot")
	_assert(bool(SnapAndValidator.validate_wall_segment(Vector3(76.0, 0, 8.0), Vector3(82.0, 0, 8.0), 0)["valid"]), "Wall from core into new lot is valid")
	_assert(not bool(SnapAndValidator.validate_wall_segment(Vector3(76.0, 0, -8.0), Vector3(82.0, 0, -8.0), 0)["valid"]), "Wall into locked lot is invalid")
	EstateLotMap.active = null

	# 7. Real estate scene: mansion unchanged, ground, borders, unlock without restart
	var world_root := Node3D.new()
	root.add_child(world_root)
	var estate := MansionEnvironmentBuilder.build_continuous_estate(null)
	world_root.add_child(estate)
	var nav := estate.get_node("NavigationRegion3D") as NavigationRegion3D
	var hall := estate.find_child("Floor_grand_hall", true, false) as Node3D
	var hall_pos_before := hall.global_position
	var m3 := EstateLotMap.new()
	m3.setup_default()
	var lw := EstateLotWorld.new()
	lw.persist_enabled = false
	estate.add_child(lw)
	lw.setup(m3, estate, nav)
	await process_frame
	await physics_frame
	await physics_frame

	_assert(estate.find_child("MansionPerimeter_*", true, false) != null and estate.find_child("GardenFence_*", true, false) == null, "New MansionPerimeter built and legacy GardenFence removed")
	_assert(hall.global_position == hall_pos_before, "Mansion geometry not moved")
	_assert(EstateLotMap.active == m3, "Lot world registers the active map")
	var space := (world_root.get_world_3d() as World3D).direct_space_state
	_assert(_ray_hits_ground(space, 0.0, 27.0), "Core lot south of the old fence has walkable ground")
	_assert(_ray_hits_ground(space, 60.0, 12.0), "Core lot under Office HQ has walkable ground")
	_assert(not _ray_hits_ground(space, 84.0, 12.0), "Available east lot has no walkable ground yet")
	_assert(_ray_blocked(space, Vector3(76.0, 0.6, 9.0), Vector3(80.0, 0.6, 9.0)), "Border blocks walking east of campus")
	var signs := estate.find_children("LotSign_lot_8_2", "", true, false)
	_assert(signs.size() == 1, "Available east lot has a sign")
	var sign := signs[0] as EstateLotSign
	_assert(sign.get_interact_prompt().begins_with("[F] Desbloquear"), "Sign prompt")

	sign.interact(null)  # same path as the player pressing F
	var guard := 0
	while (lw.get("_bake_queued") or nav.is_baking()) and guard < 600:
		OS.delay_msec(10)
		await process_frame
		await physics_frame
		guard += 1
	for _i in range(4):
		await physics_frame
	_assert(m3.get_lot("lot_8_2").unlocked, "Sign unlocks the lot in the running world")
	_assert(_ray_hits_ground(space, 84.0, 12.0), "New lot has walkable ground without restart")
	_assert(not _ray_blocked(space, Vector3(76.0, 0.6, 9.0), Vector3(84.0, 0.6, 9.0)), "Border between core and new lot is gone")
	_assert(_ray_blocked(space, Vector3(86.0, 0.6, 9.0), Vector3(92.0, 0.6, 9.0)), "New border at the far edge")
	_assert(estate.find_children("LotSign_lot_9_2", "", true, false).size() == 1, "Next lot east gets a sign")
	_assert(hall.global_position == hall_pos_before, "Mansion still in place after unlock")

	# Navigation reaches into the new lot (EstateLotWorld's own rebake completed above)
	nav.bake_navigation_mesh(false)
	# The bake and the map update run on worker threads, and headless frames take no time at all.
	for _i in range(40):
		OS.delay_msec(10)
		await physics_frame
	print("navmesh polygons: ", nav.navigation_mesh.get_polygon_count(), " map=", nav.get_navigation_map(), " world map=", world_root.get_world_3d().navigation_map)
	var nav_map := nav.get_navigation_map()
	NavigationServer3D.map_force_update(nav_map)
	var path := NavigationServer3D.map_get_path(nav_map, Vector3(8.0, 0.0, 34.0), Vector3(84.0, 0.0, 14.0), true)
	_assert(path.size() > 1 and path[path.size() - 1].distance_to(Vector3(84.0, 0.0, 14.0)) < 1.0, "Navigation path reaches the new lot (%s)" % str(path))
	var path_locked := NavigationServer3D.map_get_path(nav_map, Vector3(8.0, 0.0, 34.0), Vector3(84.0, 0.0, -10.0), true)
	_assert(path_locked.size() == 0 or path_locked[path_locked.size() - 1].distance_to(Vector3(84.0, 0.0, -10.0)) > 2.0, "Navigation does not enter a locked lot")

	world_root.queue_free()
	await process_frame
	if FileAccess.file_exists(SAVE):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(SAVE))

	if _failed == 0:
		print("ALL ESTATE LOT TESTS PASSED!")
	else:
		print("ESTATE LOT TESTS FAILED: %d" % _failed)
	quit(_failed)
