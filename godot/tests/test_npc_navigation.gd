extends SceneTree

## NPC-NAV-01: routes over stairs and elevator, crowds, obstacles and the teleport fallback.
##
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --fixed-fps 60 --path godot -s res://tests/test_npc_navigation.gd

const CROWD := 14
const LIMIT_SEC := 120

var _passes := 0
var _fails := 0
var _parent: Node
var _map: RID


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


func _spawn(pos: Vector3, index: int = 0) -> SessionBotNPC:
	var b := SessionBotNPC.new()
	b.setup({"sessionId": "nav%d" % index, "characterId": "codex", "connected": true, "operationalStatus": "idle", "worldActivity": "talking_to_master"})
	_parent.add_child(b)
	b.set_physics_process(false) # the test ticks the walk itself
	b.global_position = pos
	b.world_activity = "leisure_free"
	return b


func _walk(b: SessionBotNPC, dest: Vector3) -> bool:
	return b.autonomous_life._try_start_activity({"type": "stroll", "spot_id": "stroll:%s" % b.name, "target_pos": dest}, _map, true)


## Ticks every walk until all end. Returns arrived, teleports, rides and the longest time.
func _simulate(bots: Array, dest: Vector3) -> Dictionary:
	var last := {}
	var rode := {}
	var res := {"arrived": 0, "teleports": 0, "rides": 0, "sec": 0.0}
	for b in bots:
		last[b] = b.global_position
	for f in range(LIMIT_SEC * 60):
		var walking := 0
		for b in bots:
			var life: MaidAutonomousLife = b.autonomous_life
			if life.state != MaidAutonomousLife.State.WALKING:
				continue
			walking += 1
			life.tick(1.0 / 60.0)
			if life._mover.is_riding():
				rode[b] = true
			elif (b.global_position as Vector3).distance_to(last[b]) > 0.5:
				res["teleports"] += 1
				print("  teleport at %.1f s: %s -> %s" % [f / 60.0, str((last[b] as Vector3).snapped(Vector3.ONE * 0.1)), str((b.global_position as Vector3).snapped(Vector3.ONE * 0.1))])
			last[b] = b.global_position
		if walking == 0:
			break
		res["sec"] = f / 60.0
		await physics_frame
	for b in bots:
		if b.autonomous_life.state != MaidAutonomousLife.State.WALKING and b.global_position.distance_to(dest) < 2.0:
			res["arrived"] += 1
	res["rides"] = rode.size()
	return res


func _clear(nodes: Array) -> void:
	for n in nodes:
		n.queue_free()
	await physics_frame
	await physics_frame


func _wall(center: Vector3, size: Vector3) -> StaticBody3D:
	var body := StaticBody3D.new()
	var shape := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = size
	shape.shape = box
	body.add_child(shape)
	_parent.add_child(body)
	body.global_position = center
	return body


func _run() -> void:
	var main_node := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main_node.set("_persist_state_enabled", false)
	root.add_child(main_node)
	await process_frame
	main_node.call("load_environment", "continuous_estate", Vector3(102.0, 0.5, -12.0), false)
	await process_frame
	await physics_frame
	var estate := main_node.find_child("MansionEstate", true, false) as Node3D
	var nav := estate.get_node("NavigationRegion3D") as NavigationRegion3D
	_map = nav.get_navigation_map()
	_parent = main_node.get_node("SubViewportContainer/SubViewport/World3D")
	# Real time: the bake runs on a worker thread and headless frames take no time at all.
	var guard := 0
	while guard < 600 and (nav.is_baking() or NavigationServer3D.map_get_closest_point(_map, Vector3(0.0, 0.5, 2.0)) == Vector3.ZERO):
		OS.delay_msec(10)
		await physics_frame
		guard += 1
	for _i in range(30):
		OS.delay_msec(5)
		await physics_frame

	# Clara strolls through the Salão: a place where somebody stands is no destination.
	for c in get_nodes_in_group("ambient_npcs"):
		c.queue_free()
	var y0 := WorldLevels.storey_elevation(0)
	var yb := WorldLevels.storey_elevation(-1)
	var y1 := WorldLevels.storey_elevation(1)

	_test_planner(y0, yb, y1)
	_test_furniture_colliders(estate)

	var cases := [
		["ground -> basement", Vector3(-5.0, y0, 2.0), Vector3(-5.0, yb, 3.0)],
		["basement -> ground", Vector3(-5.0, yb, 3.0), Vector3(-5.0, y0, 2.0)],
		["ground -> upper", Vector3(0.0, y0, 2.0), Vector3(0.0, y1, 3.5)],
		["upper -> ground", Vector3(0.0, y1, 3.5), Vector3(0.0, y0, 2.0)],
		["basement -> upper", Vector3(14.0, yb, 3.0), Vector3(10.0, y1, 3.0)],
		["upper -> basement", Vector3(10.0, y1, 3.0), Vector3(14.0, yb, 3.0)],
		["office -> basement", Vector3(98.0, 0.5, -12.0), Vector3(-5.0, yb, 3.0)],
	]
	for n: int in [1, CROWD]:
		for c in cases:
			var bots: Array = []
			for i in range(n):
				# On the mesh, so that nobody starts inside a piece of furniture.
				var at := NavigationServer3D.map_get_closest_point(_map, (c[1] as Vector3) + Vector3(float(i % 4) * 0.7, 0.0, float(i / 4) * 0.6))
				bots.append(_spawn(Vector3(at.x, c[1].y, at.z), i))
			await physics_frame
			var started := 0
			for b in bots:
				started += int(_walk(b, c[2]))
			var r: Dictionary = await _simulate(bots, c[2])
			var info := "%s, %d NPC: %d started, %d arrived, %d teleports, %d by elevator, %.1f s" % [c[0], n, started, r["arrived"], r["teleports"], r["rides"], r["sec"]]
			_assert(started == n and int(r["arrived"]) == n and int(r["teleports"]) == 0, info)
			if n == 1 and c[0] == "basement -> upper":
				_assert(int(r["rides"]) == 1, "A trip beside the shaft uses the elevator")
			await _clear(bots)

	await _test_head_on(y0)
	await _test_obstacle(y0)
	await _test_cage(y0, yb)

	MaidAutonomousLife.clear_all_reservations()
	main_node.queue_free()
	await process_frame
	print("\n--- NPC NAVIGATION TESTS SUMMARY: %d passed, %d failed ---" % [_passes, _fails])
	quit(_fails)


func _test_planner(y0: float, yb: float, y1: float) -> void:
	for s in NpcPathPlanner.stairs():
		var lower: float = (s["foot"] as Vector3).y
		var hub := Vector3(0.0, lower, 2.0)
		var hub_up := Vector3(0.0, lower + WorldLevels.STOREY_HEIGHT, 2.5)
		var to_foot := NpcPathPlanner._query(_map, hub, NpcPathPlanner._landing(_map, s["foot"]), NpcPathPlanner.LAYER_FLOOR)
		var to_top := NpcPathPlanner._query(_map, hub_up, NpcPathPlanner._landing(_map, s["top"]), NpcPathPlanner.LAYER_FLOOR)
		_assert(not to_foot.is_empty() and not to_top.is_empty(), "%s is reachable at both ends" % s["name"])
	var t := Time.get_ticks_usec()
	var found := 0
	for _i in range(20):
		for pair in [[y0, yb], [yb, y0], [y0, y1], [y1, y0]]:
			found += int(not NpcPathPlanner.plan(self, _map, Vector3(-5.0, pair[0], 2.5), Vector3(0.0, pair[1], 2.5), false).is_empty())
	var ms := float(Time.get_ticks_usec() - t) / 80000.0
	_assert(found == 80, "Every storey is reachable without the elevator")
	print("plan between storeys: %.2f ms on average" % ms)


## Box colliders must lie along the furniture, not across it (invisible walls).
func _test_furniture_colliders(estate: Node3D) -> void:
	var wrong: Array[String] = []
	for raw in estate.find_children("*", "CollisionShape3D", true, false):
		var cs := raw as CollisionShape3D
		if not (cs.shape is BoxShape3D) or cs.get_parent().name != "Col":
			continue
		var holder := cs.get_parent().get_parent() as Node3D
		var bb := AABB()
		for m in holder.find_children("*", "MeshInstance3D", true, false):
			var b: AABB = (holder.global_transform.affine_inverse() * (m as Node3D).global_transform) * (m as MeshInstance3D).get_aabb()
			bb = b if bb.size == Vector3.ZERO else bb.merge(b)
		if bb.size == Vector3.ZERO:
			continue
		var c := (cs.shape as BoxShape3D).size
		var err := absf(c.x - bb.size.x) + absf(c.z - bb.size.z)
		if err > 0.7 and absf(c.z - bb.size.x) + absf(c.x - bb.size.z) < err * 0.4:
			wrong.append(str(holder.name))
	_assert(wrong.is_empty(), "No furniture collider lies across its model %s" % str(wrong))


func _test_head_on(y0: float) -> void:
	var a := Vector3(-3.0, y0, 2.0)
	var b := Vector3(3.0, y0, 2.0)
	var one := _spawn(a, 0)
	var two := _spawn(b, 1)
	await physics_frame
	var dest_one := b + Vector3(1.5, 0.0, 0.0)
	var dest_two := a - Vector3(1.5, 0.0, 0.0)
	var ok := _walk(one, dest_one) and _walk(two, dest_two)
	var closest := INF
	for _f in range(900):
		for n: SessionBotNPC in [one, two]:
			if n.autonomous_life.state == MaidAutonomousLife.State.WALKING:
				n.autonomous_life.tick(1.0 / 60.0)
		closest = minf(closest, one.global_position.distance_to(two.global_position))
		await physics_frame
	_assert(ok and one.global_position.distance_to(dest_one) < 1.0 and two.global_position.distance_to(dest_two) < 1.0, "Two NPCs meeting head-on both get past")
	_assert(closest > 0.3, "They go around each other (closest %.2f m)" % closest)
	await _clear([one, two])


## A box that is not in the navigation mesh.
func _test_obstacle(y0: float) -> void:
	var bot := _spawn(Vector3(-3.0, y0, 2.0))
	var dest := Vector3(3.0, y0, 2.0)
	var box := _wall(Vector3(0.0, y0 + 0.5, 2.0), Vector3(0.5, 1.0, 1.2))
	await physics_frame
	_walk(bot, dest)
	var r: Dictionary = await _simulate([bot], dest)
	_assert(int(r["arrived"]) == 1 and int(r["teleports"]) == 0, "Walks around an object left in the way (%.1f s)" % r["sec"])
	await _clear([bot, box])


func _test_cage(y0: float, yb: float) -> void:
	var start := Vector3(0.0, y0, 2.0)
	var bot := _spawn(start)
	var walls: Array = []
	for d: Vector3 in [Vector3(1, 0, 0), Vector3(-1, 0, 0), Vector3(0, 0, 1), Vector3(0, 0, -1)]:
		walls.append(_wall(start + d * 0.6 + Vector3(0.0, 1.0, 0.0), Vector3(0.2, 3.0, 1.6) if absf(d.x) > 0.5 else Vector3(1.6, 3.0, 0.2)))
	await physics_frame
	var below := Vector3(-5.0, yb, 3.0)
	_walk(bot, below)
	var r: Dictionary = await _simulate([bot], below)
	_assert(int(r["arrived"]) == 0 and int(r["teleports"]) == 0, "A trapped NPC never appears on another floor (stairs are not skipped)")
	bot.autonomous_life._last_spot_id = ""
	var dest := Vector3(5.0, y0, 2.0)
	_walk(bot, dest)
	r = await _simulate([bot], dest)
	_assert(int(r["arrived"]) == 1 and int(r["teleports"]) == 1, "As a last resort it is freed on its own floor")
	_assert(float(r["sec"]) < 10.0, "It does not stay trapped for long (%.1f s)" % r["sec"])
	await _clear(walls + [bot])
