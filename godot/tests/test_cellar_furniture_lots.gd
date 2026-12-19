extends SceneTree

## Verification suite for C1 (Cellar Staircase), C2 (Furniture Seat Orientations),
## and C3 (4-Side Lot Expansion + Individual Obstacle Checks + South Gate).
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_cellar_furniture_lots.gd

var _failed: int = 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		print("PASS: %s" % msg)
	else:
		_failed += 1
		push_error("FAIL: %s" % msg)


func _init() -> void:
	call_deferred("_run_tests")


func _make_test_capsule() -> CharacterBody3D:
	var body := CharacterBody3D.new()
	body.floor_max_angle = deg_to_rad(46.0)
	body.floor_snap_length = 0.25
	var col := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.26
	cap.height = 1.15
	col.shape = cap
	col.position = Vector3(0.0, 0.575, 0.0)
	body.add_child(col)
	return body


func _walk_waypoints(body: CharacterBody3D, start: Vector3, waypoints: Array, speed: float = 4.0, max_frames: int = 420) -> Vector3:
	body.position = start
	body.velocity = Vector3.ZERO
	await physics_frame
	var idx := 0
	for _f in range(max_frames):
		if idx >= waypoints.size():
			break
		var target: Vector3 = waypoints[idx]
		var here_xz := Vector2(body.position.x, body.position.z)
		var targ_xz := Vector2(target.x, target.z)
		if here_xz.distance_to(targ_xz) < 0.22:
			idx += 1
			continue
		var dir_xz := (targ_xz - here_xz).normalized() * speed
		var vy := 0.0 if body.is_on_floor() else body.velocity.y - 18.0 / 60.0
		body.velocity = Vector3(dir_xz.x, vy, dir_xz.y)
		body.move_and_slide()
		await physics_frame
	return body.position


func _run_tests() -> void:
	var world_root := Node3D.new()
	root.add_child(world_root)
	var estate := MansionEnvironmentBuilder.build_continuous_estate(null)
	world_root.add_child(estate)
	var nav := estate.get_node("NavigationRegion3D") as NavigationRegion3D
	await process_frame
	await physics_frame
	await physics_frame

	# ---------------------------------------------------------- C1: Cellar Staircase
	var arch := estate.find_child("Architecture", true, false)
	var finishes := estate.find_child("Finishes", true, false)
	_assert(finishes != null, "Floor 1 Finishes node exists")
	_assert(finishes.find_child("Floor_grand_hall", true, false) != null, "Primary Floor_grand_hall node preserved")

	var inner_hole := MansionPlan.CELLAR_OPENING.grow(-0.05)
	var finish_overlap := false
	for child in finishes.get_children():
		if child is MeshInstance3D:
			var mi := child as MeshInstance3D
			var aabb := mi.get_aabb()
			var r := Rect2(mi.position.x + aabb.position.x, mi.position.z + aabb.position.z, aabb.size.x, aabb.size.z)
			if r.intersects(inner_hole):
				finish_overlap = true
	_assert(not finish_overlap, "No Floor 1 finish mesh overlaps CELLAR_OPENING")

	var deck_overlap := false
	var foundation_struct := arch.find_child("Level_foundation", true, false).get_node("Structure")
	for child in foundation_struct.get_children():
		if child is MeshInstance3D and str(child.name).begins_with("Deck_"):
			var mi := child as MeshInstance3D
			var aabb := mi.get_aabb()
			var r := Rect2(mi.position.x + aabb.position.x, mi.position.z + aabb.position.z, aabb.size.x, aabb.size.z)
			if r.intersects(inner_hole):
				deck_overlap = true
	_assert(not deck_overlap, "No foundation Deck slab overlaps CELLAR_OPENING")

	var player := _make_test_capsule()
	world_root.add_child(player)

	# Walk from Floor 1 south arch landing down CellarStair into Subsolo North landing (-1.50) -> East aisle (-8.8) -> basement_hall.
	var p_down := await _walk_waypoints(
		player,
		Vector3(-10.55, 0.52, 3.65),
		[Vector3(-10.55, 0.5, 3.35), Vector3(-10.55, -3.5, -1.48), Vector3(-8.8, -3.5, -1.48), Vector3(-8.8, -3.5, 2.5), Vector3(-6.0, -3.5, 2.5)],
		4.0,
		600
	)
	_assert(p_down.y < -3.3 and p_down.z > 2.0, "Capsule walks from Floor 1 down CellarStair into basement_hall (pos=%s)" % str(p_down))

	# Walk back north along stairwell aisle, turn West onto North landing and climb CellarStair into Floor 1.
	var p_up := await _walk_waypoints(
		player,
		Vector3(-6.0, -3.48, 2.5),
		[Vector3(-8.8, -3.5, 2.5), Vector3(-8.8, -3.5, -1.48), Vector3(-10.55, -3.5, -1.48), Vector3(-10.55, 0.5, 3.65)],
		4.0,
		600
	)
	_assert(p_up.y > 0.35 and p_up.z > 3.2, "Capsule climbs from basement_hall back up CellarStair into Floor 1 (pos=%s)" % str(p_up))

	# Navigation connectivity between Floor 1 stairwell/grand_hall and basement_hall.
	var guard := 0
	while nav.is_baking() and guard < 600:
		OS.delay_msec(10)
		await process_frame
		guard += 1
	nav.bake_navigation_mesh(false)
	# The bake and the map update run on worker threads, and headless frames take no time at all.
	for _i in range(40):
		OS.delay_msec(10)
		await physics_frame
	var nav_map := nav.get_navigation_map()
	NavigationServer3D.map_force_update(nav_map)
	var cellar_path := NavigationServer3D.map_get_path(nav_map, Vector3(-6.0, 0.5, 0.0), Vector3(-6.0, -3.5, 2.5), true)
	_assert(
		cellar_path.size() > 2 and cellar_path[cellar_path.size() - 1].distance_to(Vector3(-6.0, -3.5, 2.5)) < 1.2,
		"NavigationServer3D path connects Floor 1 <-> Subsolo basement_hall (pts=%d end=%s)" % [
			cellar_path.size(),
			str(cellar_path[cellar_path.size() - 1]) if not cellar_path.is_empty() else "empty",
		]
	)

	# ---------------------------------------------------------- C2: Furniture Seat Orientations
	var seats := get_nodes_in_group("mansion_seats")
	_assert(seats.size() >= 160, "All new Mansion seats + Office HQ seats registered in mansion_seats (%d)" % seats.size())

	var all_seats_ok := true
	for seat_node in seats:
		var seat := seat_node as Node3D
		var ok_meta := seat.has_meta("seat_info")
		if not ok_meta:
			all_seats_ok = false
			push_error("Missing seat_info on %s" % seat.name)
			continue
		var info: Dictionary = seat.get_meta("seat_info")
		for k in ["id", "kind", "local_seat_offset", "local_approach_offset", "local_front"]:
			if not info.has(k):
				all_seats_ok = false
				push_error("Missing key %s on %s" % [k, seat.name])
	_assert(all_seats_ok, "Every seat in Mansion + Office HQ has complete valid seat_info metadata")

	var anchor_checks := {
		"Anchor_LibraryRead": "LibArmchair_1",
		"Anchor_TechDesk": "TechChair",
		"Anchor_LivingSofa": "SofaEmerald_Main",
		"Anchor_Piano": "PianoBench",
		"Anchor_Dining": "DiningChair_S_2",
		"Anchor_Bistro": "BistroChair_W",
		"Anchor_Belvedere": "BelvedereArmchair",
		"Anchor_Cellar": "TastingChair_N_1",
		"Anchor_GardenBench": "GardenBench_W",
	}
	var anchors_ok := true
	for anchor_name in anchor_checks.keys():
		var anchor := estate.find_child(anchor_name, true, false) as WorldInteractable
		var seat := estate.find_child(anchor_checks[anchor_name], true, false) as Node3D
		if anchor == null or seat == null:
			anchors_ok = false
			continue
		var lf: Vector3 = (seat.get_meta("seat_info") as Dictionary)["local_front"]
		var expected_8dir := MansionRooms.world_dir_to_8dir(seat.global_transform.basis * lf)
		if anchor.anchor_facing != expected_8dir:
			anchors_ok = false
			push_error("Anchor %s facing '%s' != seat 8dir '%s'" % [anchor_name, anchor.anchor_facing, expected_8dir])
	_assert(anchors_ok, "All companion sitting anchors match their seat front 8-dir")

	# ---------------------------------------------------------- C3: 4-Side Lots & Obstacles
	var lot_map := EstateLotMap.new()
	lot_map.setup_default()
	var lw := EstateLotWorld.new()
	lw.persist_enabled = false
	estate.add_child(lw)
	lw.setup(lot_map, estate, nav)

	var bw := BuilderWorld.new()
	world_root.add_child(bw)
	lw.set_obstacle_source(bw)
	await process_frame
	await physics_frame

	var all_sides := lot_map.evaluate_all_expansion_sides()
	_assert(
		all_sides.has("north") and all_sides.has("south") and all_sides.has("east") and all_sides.has("west"),
		"evaluate_all_expansion_sides reports all 4 cardinal directions"
	)
	_assert(
		not (all_sides["north"] as Array).is_empty() and not (all_sides["south"] as Array).is_empty() and not (all_sides["east"] as Array).is_empty() and not (all_sides["west"] as Array).is_empty(),
		"All 4 cardinal sides have available expansion candidates initially"
	)

	# Register obstacle blocking ONLY the south campus expansion lot_1_5 (Z = 42.0 border).
	lot_map.register_obstacle("test_south_blocker", Rect2(-1.0, 41.6, 2.0, 0.8), "Avenida bloqueada por teste.")
	var south_eval := lot_map.evaluate_expansion_sides(Vector2i(1, 4))["south"] as Dictionary
	_assert(bool(south_eval["blocked"]) and not bool(south_eval["available"]), "Obstacle on south border blocks south side individually")
	_assert(not bool(lot_map.unlock("lot_1_5")["ok"]), "Blocked south lot cannot be unlocked")
	# Other 3 sides remain available and unlockable (North neighbor of 9x6 core is j = -2).
	_assert(bool(lot_map.unlock("lot_1_-2")["ok"]), "North side unlocks while south is blocked")
	_assert(bool(lot_map.unlock("lot_8_1")["ok"]), "East side unlocks while south is blocked")
	_assert(bool(lot_map.unlock("lot_-2_1")["ok"]), "West side unlocks while south is blocked")
	_assert(lot_map.get_lot("lot_1_-2").connections.has("lot_1_-1") and lot_map.get_lot("lot_1_-1").connections.has("lot_1_-2"), "North connection updated continuously")
	_assert(lot_map.get_lot("lot_8_1").connections.has("lot_7_1") and lot_map.get_lot("lot_7_1").connections.has("lot_8_1"), "East connection updated continuously")
	_assert(lot_map.get_lot("lot_-2_1").connections.has("lot_-1_1") and lot_map.get_lot("lot_-1_1").connections.has("lot_-2_1"), "West connection updated continuously")

	lot_map.unregister_obstacle("test_south_blocker")
	lw.rebuild()
	await process_frame

	# BuilderWorld obstacle check: wall inside lot_8_2 blocks east lot_8_2 only.
	var wall_id := bw.create_wall_data("", 0, Vector3(80.0, 0.0, 8.0), Vector3(84.0, 0.0, 8.0))
	await process_frame
	_assert(not bool(lot_map.unlock("lot_8_2")["ok"]), "Builder wall inside lot_8_2 blocks lot_8_2")
	_assert(lot_map.get_state(lot_map.get_lot("lot_8_2")) == EstateLot.State.LOCKED, "Blocked lot reports LOCKED state")
	bw.remove_wall_by_id(wall_id)
	await process_frame
	_assert(lot_map.get_state(lot_map.get_lot("lot_8_2")) == EstateLot.State.AVAILABLE, "Removing Builder wall restores lot_8_2 availability")

	# AutoGate_South proximity check: approaching south gate opens leaves for capsule walking onto Avenida & lot_1_5.
	var south_gate := estate.find_child("AutoGate_South", true, false) as AutoGate
	_assert(south_gate != null, "AutoGate_South exists at South entrance")
	var south_sign := estate.find_child("LotSign_lot_1_5", true, false) as EstateLotSign
	_assert(south_sign != null, "LotSign_lot_1_5 placed on south campus perimeter")
	south_sign.interact(null)
	await process_frame
	await physics_frame
	await physics_frame
	_assert(lot_map.get_lot("lot_1_5").unlocked, "South lot_1_5 unlocks via sign")

	var p_south := await _walk_waypoints(player, Vector3(0.0, 0.05, 25.0), [Vector3(0.0, 0.0, 29.4), Vector3(0.0, 0.0, 35.0), Vector3(0.0, 0.0, 44.5)], 4.0, 500)
	_assert(p_south.z > 42.5, "Capsule triggers AutoGate_South automatically and walks through Avenida into lot_1_5 (pos=%s)" % str(p_south))

	# TerrainProperty 4-side checks.
	var tprop := TerrainProperty.new()
	tprop.setup_four_way_property()
	var t_sides := tprop.evaluate_expansion_sides("region_center")
	_assert(
		bool(t_sides["north"]["available"]) and bool(t_sides["south"]["available"]) and bool(t_sides["east"]["available"]) and bool(t_sides["west"]["available"]),
		"TerrainProperty four-way setup has all 4 cardinal sides available"
	)
	tprop.register_obstacle("obs_west", Rect2(-12.0, -2.0, 3.0, 4.0), "Obstáculo oeste.")
	var t_sides_blocked := tprop.evaluate_expansion_sides("region_center")
	_assert(bool(t_sides_blocked["west"]["blocked"]) and not bool(t_sides_blocked["west"]["available"]), "TerrainProperty obstacle blocks west side only")
	_assert(not bool(tprop.unlock_region("region_west")["ok"]), "Blocked region_west cannot unlock")
	_assert(bool(tprop.unlock_region("region_north")["ok"]) and bool(tprop.unlock_region("region_south")["ok"]) and bool(tprop.unlock_region("region_east")["ok"]), "Other 3 TerrainProperty sides unlock cleanly")
	_assert(tprop.get_region("region_center").connections.has("region_north"), "TerrainProperty updates north connection")

	world_root.queue_free()
	await process_frame

	if _failed == 0:
		print("ALL CELLAR, FURNITURE & LOTS TESTS PASSED!")
	else:
		print("CELLAR, FURNITURE & LOTS TESTS FAILED: %d" % _failed)
	quit(_failed)
