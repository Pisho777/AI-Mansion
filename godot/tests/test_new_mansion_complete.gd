extends SceneTree

## End-to-end verification for Nova Mansão Principal (3 floors + Luxury Grounds +
## Panoramic 3-Floor Elevator w/ Auto-HUD + 3 AutoGates for Player & NPCs).
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot --script res://tests/test_new_mansion_complete.gd

const ElevatorSystemScript := preload("res://scripts/world/elevator_system.gd")
const ElevatorHUDScript := preload("res://scripts/world/elevator_hud.gd")
const AutoGateScript := preload("res://scripts/world/auto_gate.gd")

var _passes := 0
var _fails := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: " + msg)
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _step_frames(n: int = 4) -> void:
	for _i in range(n):
		await physics_frame
		await process_frame


func _walk_body(body: CharacterBody3D, start: Vector3, vel: Vector3, frames: int) -> Vector3:
	body.global_position = start
	body.velocity = Vector3.ZERO
	await physics_frame
	for _i in range(frames):
		body.velocity = vel
		body.move_and_slide()
		await physics_frame
	return body.global_position


func _walk_to_xz(body: CharacterBody3D, start: Vector3, target_xz: Vector2, speed: float = 4.0, max_frames: int = 240) -> Vector3:
	body.global_position = start
	body.velocity = Vector3.ZERO
	await physics_frame
	for _i in range(max_frames):
		var here_xz := Vector2(body.global_position.x, body.global_position.z)
		var delta := target_xz - here_xz
		if delta.length() < 0.25:
			break
		var vxz := delta.normalized() * speed
		body.velocity = Vector3(vxz.x, -4.0, vxz.y)
		body.move_and_slide()
		await physics_frame
	return body.global_position


func _run() -> void:
	# ----------------------------------------------------------
	# 1. Plan integrity & zero marble_checker
	# ----------------------------------------------------------
	var checker_rooms := 0
	for r in MansionPlan.ROOMS:
		if str(r[5]) == "marble_checker":
			checker_rooms += 1
	_assert(checker_rooms == 0, "Zero Mansion rooms use marble_checker (%d)" % checker_rooms)
	_assert(MansionPlan.ESTATE_BOUNDS == Rect2(-30.0, -24.0, 60.0, 54.0), "Mansion estate bounds expanded to 60x54m")

	# ----------------------------------------------------------
	# 2. Boot main.tscn & inspect live world
	# ----------------------------------------------------------
	var scene := load("res://scenes/main.tscn") as PackedScene
	_assert(scene != null, "Loaded res://scenes/main.tscn")
	var main_node := scene.instantiate()
	main_node.set("_persist_state_enabled", false)
	main_node.set("_persist_graphics_enabled", false)
	root.add_child(main_node)
	await _step_frames(6)

	var estate := main_node.find_child("MansionEstate", true, false) as Node3D
	var master := main_node.get("master") as MasterPlayer
	var smart_walls := main_node.get("smart_walls") as SmartWallSystem
	var elevator_hud := main_node.get("elevator_hud") as ElevatorHUDScript
	var nav := estate.get_node("NavigationRegion3D") as NavigationRegion3D
	_assert(estate != null and master != null and smart_walls != null and nav != null, "Core world & actors mounted")
	_assert(elevator_hud != null and not elevator_hud.visible, "ElevatorHUD mounted and hidden initially")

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

	# ----------------------------------------------------------
	# 3. Physical climb test on ALL 4 staircases
	# ----------------------------------------------------------
	var prev_input := master.input_enabled
	master.input_enabled = false

	var p_gw := await _walk_body(master, Vector3(-4.3, 0.55, -1.7), Vector3(0.0, -4.0, -4.0), 180)
	_assert(p_gw.y > 4.25, "MasterPlayer climbs GrandStair_W cleanly (y=%.2f)" % p_gw.y)

	var p_ge := await _walk_body(master, Vector3(4.3, 0.55, -1.7), Vector3(0.0, -4.0, -4.0), 180)
	_assert(p_ge.y > 4.25, "MasterPlayer climbs GrandStair_E cleanly (y=%.2f)" % p_ge.y)

	var p_wu := await _walk_body(master, Vector3(-8.85, 0.55, 3.50), Vector3(0.0, -4.0, -4.0), 180)
	_assert(p_wu.y > 4.25, "MasterPlayer climbs WestStair_Up from Floor 1 to Floor 2 cleanly (y=%.2f)" % p_wu.y)

	# Exit WestStair_Up landing on Floor 2 toward master_closet and master_office
	var p_f2_w := await _walk_body(master, Vector3(-8.85, 4.55, -1.45), Vector3(-4.0, -4.0, 0.0), 45)
	_assert(p_f2_w.x < -10.3 and p_f2_w.y > 4.25, "MasterPlayer exits WestStair_Up landing cleanly past UpperStairRail_W (pos=%s)" % p_f2_w)
	var p_f2_s := await _walk_to_xz(master, p_f2_w, Vector2(-10.8, 1.0), 4.0, 120)
	_assert(p_f2_s.z > 0.7 and p_f2_s.y > 4.25, "MasterPlayer walks South through stairwell_f2 hall (pos=%s)" % p_f2_s)
	var p_f2_closet := await _walk_body(master, p_f2_s, Vector3(-4.0, -4.0, 0.0), 40)
	_assert(p_f2_closet.x < -11.8 and p_f2_closet.y > 4.25, "MasterPlayer exits stairwell_f2 into master_closet (pos=%s)" % p_f2_closet)
	var p_f2_pre_off := await _walk_body(master, Vector3(-10.55, 4.55, 3.25), Vector3(4.0, -4.0, 0.0), 24)
	var p_f2_office := await _walk_body(master, p_f2_pre_off, Vector3(0.0, -4.0, 4.0), 40)
	_assert(p_f2_office.z > 4.2 and p_f2_office.y > 4.25, "MasterPlayer exits stairwell_f2 South landing into master_office (pos=%s)" % p_f2_office)

	var p_cs := await _walk_body(master, Vector3(-10.55, -3.45, -1.15), Vector3(0.0, -4.0, 4.0), 180)
	_assert(p_cs.y > 0.30, "MasterPlayer climbs CellarStair from Subsolo to Floor 1 cleanly (y=%.2f)" % p_cs.y)

	# Office HQ & Mansion entrance porch stair climbs (smooth from lot ground -0.06 m)
	var p_off_s := await _walk_body(master, Vector3(61.0, 0.0, 22.5), Vector3(0.0, -4.0, -4.0), 90)
	_assert(p_off_s.y > 0.40 and p_off_s.z < 17.5, "MasterPlayer climbs OfficeMainSouth entrance stairs into Lobby (pos=%s)" % p_off_s)
	var p_off_w := await _walk_body(master, Vector3(41.5, 0.0, 10.5), Vector3(4.0, -4.0, 0.0), 100)
	_assert(p_off_w.y > 0.40 and p_off_w.x > 46.5, "MasterPlayer climbs OfficeAlamedaWest entrance stairs into Alameda Entry (pos=%s)" % p_off_w)
	var p_plaza := await _walk_to_xz(master, Vector3(-12.0, 0.0, 16.5), Vector2(0.0, 16.5), 4.0, 220)
	_assert(p_plaza.x > -1.0, "MasterPlayer crosses South Lawn onto FrontPlaza without curb block (pos=%s)" % p_plaza)
	var p_mansion_in := await _walk_body(master, p_plaza, Vector3(0.0, -4.0, -4.0), 120)
	_assert(p_mansion_in.y > 0.40 and p_mansion_in.z < 11.5, "MasterPlayer climbs Mansion Front entrance stairs into Entrance Hall (pos=%s)" % p_mansion_in)

	# ----------------------------------------------------------
	# 4. Integrated 3-Floor Elevator + Auto-HUD + Locking Doors + [E] Call
	# ----------------------------------------------------------
	var elev := get_first_node_in_group("elevators") as ElevatorSystemScript
	_assert(elev != null, "MansionElevator registered in 'elevators' group")
	if elev != null:
		# Reset master onto Floor 1 landing (9.5, 0.5, 2.35) -> landing & cabin doors auto-open
		master.global_position = Vector3(9.5, 0.5, 2.35)
		master.velocity = Vector3.ZERO
		for _f in range(55):
			await physics_frame
			await process_frame
		_assert(elev.current_storey == 0 and elev.get("_open_amount") > 0.75, "Elevator doors auto-open on Master approach at Floor 1 (open=%.2f)" % float(elev.get("_open_amount")))

		# Step inside cabin (9.5, 0.5, 0.0) -> ElevatorHUD opens automatically (NO [E] needed!)
		master.global_position = Vector3(9.5, 0.5, 0.0)
		await _step_frames(6)
		_assert(elev.is_player_inside() and elevator_hud.visible, "ElevatorHUD opens automatically upon stepping inside cabin")

		# Request Subsolo (-1) -> doors lock & travel down carrying Master to -3.5m
		elev.request_floor(-1)
		await _step_frames(4)
		_assert(elev.doors_locked and elev.state != ElevatorSystemScript.State.IDLE, "Elevator locks doors while closing/moving")
		var wait_f := 0
		while elev.state != ElevatorSystemScript.State.IDLE and wait_f < 420:
			await physics_frame
			await process_frame
			wait_f += 1
		await _step_frames(8)
		_assert(elev.current_storey == -1 and absf(master.global_position.y - (-3.5)) < 0.25, "Elevator carried Master smoothly to Subsolo (y=%.2f)" % master.global_position.y)
		_assert(smart_walls.get_active_level_id() == "basement_1", "SmartWallSystem synced to basement_1 via cabin_moved (%s)" % smart_walls.get_active_level_id())
		_assert(not elev.doors_locked and float(elev.get("_open_amount")) > 0.75, "Doors unlocked and opened automatically on arrival at Subsolo")

		# Step out onto Subsolo hall -> ElevatorHUD hides automatically
		master.global_position = Vector3(13.0, -3.5, 2.5)
		await _step_frames(8)
		_assert(not elev.is_player_inside() and not elevator_hud.visible, "ElevatorHUD closes automatically after leaving cabin")

		# Call from Floor 2 panel [E] while elevator is at Subsolo (-1)
		var call_f2: Node = null
		for item in get_nodes_in_group("interactables"):
			if item is ElevatorSystemScript.ElevatorCallInteractable and int(item.get("floor_storey")) == 1:
				call_f2 = item
				break
		_assert(call_f2 != null and call_f2.call("is_interaction_possible"), "Floor 2 [E] call button enabled while cabin is at Subsolo")
		if call_f2 != null:
			call_f2.call("interact", master)
			var w2 := 0
			while elev.state != ElevatorSystemScript.State.IDLE and w2 < 500:
				await physics_frame
				await process_frame
				w2 += 1
			_assert(elev.current_storey == 1 and not call_f2.call("is_interaction_possible"), "Floor 2 [E] call brought cabin to Floor 2 and disabled redundant [E] prompt")

	# ----------------------------------------------------------
	# 5. All 3 AutoGates (South, East, West) for Player AND NPC/Maid + NavMesh
	# ----------------------------------------------------------
	var gates := get_nodes_in_group("auto_gates")
	_assert(gates.size() == 3, "All 3 perimeter AutoGates registered (%d)" % gates.size())
	var gate_by_name := {}
	for g_any in gates:
		var g := g_any as AutoGateScript
		gate_by_name[g.gate_id] = g
		g.close_gate(true)
	await _step_frames(2)

	# Player proximity opens South Gate
	master.global_position = Vector3(0.0, 0.05, 28.0)
	for _f in range(45):
		await physics_frame
	var g_south := gate_by_name.get("AutoGate_South") as AutoGateScript
	_assert(g_south != null and g_south.is_gate_open(), "AutoGate_South opens automatically on MasterPlayer proximity")

	# NPC/Maid proximity opens East Gate toward Alameda -> Office HQ
	var npc_probe := CharacterBody3D.new()
	var npc_col := CollisionShape3D.new()
	var npc_cap := CapsuleShape3D.new()
	npc_cap.radius = 0.25
	npc_cap.height = 1.2
	npc_col.shape = npc_cap
	npc_col.position = Vector3(0.0, 0.6, 0.0)
	npc_probe.add_child(npc_col)
	root.add_child(npc_probe)
	npc_probe.global_position = Vector3(28.2, 0.05, 2.5)
	for _f in range(45):
		await physics_frame
	var g_east := gate_by_name.get("AutoGate_East") as AutoGateScript
	_assert(g_east != null and g_east.is_gate_open(), "AutoGate_East opens automatically on NPC/Maid proximity")

	# Player proximity opens West Gate
	master.global_position = Vector3(-28.0, 0.05, 0.0)
	for _f in range(45):
		await physics_frame
	var g_west := gate_by_name.get("AutoGate_West") as AutoGateScript
	_assert(g_west != null and g_west.is_gate_open(), "AutoGate_West opens automatically on proximity")

	# NavMesh passes straight through South Gate, East Gate -> Office HQ, and West Gate
	var path_east_hq := NavigationServer3D.map_get_path(nav_map, Vector3(0.0, 0.5, 2.0), Vector3(61.0, 0.5, 6.0), true)
	_assert(
		path_east_hq.size() > 2 and path_east_hq[path_east_hq.size() - 1].distance_to(Vector3(61.0, 0.5, 6.0)) < 1.5,
		"NavMesh connects New Mansion Grand Hall -> AutoGate_East -> Alameda -> Office HQ (%d pts)" % path_east_hq.size()
	)
	var path_south_ave := NavigationServer3D.map_get_path(nav_map, Vector3(0.0, 0.5, 8.0), Vector3(0.0, 0.0, 35.0), true)
	_assert(
		path_south_ave.size() > 2 and path_south_ave[path_south_ave.size() - 1].distance_to(Vector3(0.0, 0.0, 35.0)) < 1.5,
		"NavMesh connects Entrance Hall -> AutoGate_South -> Avenida Principal (%d pts)" % path_south_ave.size()
	)
	var path_west_garden := NavigationServer3D.map_get_path(nav_map, Vector3(-15.0, 0.5, 0.0), Vector3(-27.0, 0.0, -5.0), true)
	_assert(
		path_west_garden.size() > 2 and path_west_garden[path_west_garden.size() - 1].distance_to(Vector3(-27.0, 0.0, -5.0)) < 1.5,
		"NavMesh connects Pet Lounge -> West Porch -> West Garden (%d pts)" % path_west_garden.size()
	)

	# ----------------------------------------------------------
	# 6. Grass exclusion across Infinity Pool, Pool Deck, House & South Court
	# ----------------------------------------------------------
	var grass := main_node.find_child("GrassField", true, false) as GrassField
	var bad_grass := 0
	if grass != null:
		for gp in grass.get_tuft_positions():
			var p2 := Vector2(gp.x, gp.z)
			if Rect2(-19.5, -11.5, 39.0, 23.0).has_point(p2):
				bad_grass += 1
			elif Rect2(-17.5, -23.0, 35.0, 10.5).has_point(p2):
				bad_grass += 1
			elif Rect2(-4.0, 14.5, 8.0, 14.5).has_point(p2):
				bad_grass += 1
	_assert(grass != null and bad_grass == 0, "Zero grass tufts inside Mansion floorplate, Infinity Pool Deck, or South Fountain Court (%d bad)" % bad_grass)

	# ----------------------------------------------------------
	# 7. Seat stand-up physics + NavMesh safety across all Mansion seats
	# ----------------------------------------------------------
	var probe_life := MaidAutonomousLife.new()
	probe_life.owner_body = master
	var mansion_seats := 0
	var bad_seats := 0
	for s_any in get_nodes_in_group("mansion_seats"):
		var s := s_any as Node3D
		if s == null or s.global_position.x > 31.0:
			continue
		mansion_seats += 1
		var info: Dictionary = s.get_meta("seat_info", {})
		var sw: Vector3 = s.global_transform * (info["local_seat_offset"] as Vector3)
		var aw: Vector3 = s.global_transform * (info["local_approach_offset"] as Vector3)
		var fw: Vector3 = (s.global_transform.basis * (info["local_front"] as Vector3)).normalized()
		var res := probe_life.resolve_safe_seat_stand_point(sw, s.global_position.y, fw, str(info.get("kind", "chair")), aw, nav_map, true, true)
		var cols := probe_life._find_seat_colliders(s)
		if not bool(res.get("ok", false)) or not probe_life.is_stand_point_physically_clear(res["pos"], cols):
			bad_seats += 1
			push_error("Seat failed clearance: %s pos=%s res=%s" % [s.name, str(s.global_position), str(res)])
	probe_life.free()
	_assert(mansion_seats >= 115 and bad_seats == 0, "All %d Mansion seats (Subsolo + 1º + 2º + Resort) pass NavMesh+physics clearance (%d failed)" % [mansion_seats, bad_seats])

	master.input_enabled = prev_input
	npc_probe.queue_free()
	main_node.queue_free()
	await _step_frames(2)

	print("\n--- NEW MANSION COMPLETE TESTS SUMMARY: %d passed, %d failed ---" % [_passes, _fails])
	quit(_fails)
