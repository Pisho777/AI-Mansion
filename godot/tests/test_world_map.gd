extends SceneTree

## The main map in the game (WORLD-MAP-01): the baked land is up to date, every place can be
## reached on foot, somebody really walks there, the river stops who tries to enter it, and
## it is only possible to build in the yards of the houses.
## Run: godot --headless --path godot -s res://tests/test_world_map.gd

var _fails := 0
var main: Node
var nav: RID


func check(ok: bool, what: String) -> void:
	print(("PASS: " if ok else "FAIL: ") + what)
	if not ok:
		_fails += 1


func _init() -> void:
	_run.call_deferred()


func _route(a: Vector3, b: Vector3) -> Array[Vector3]:
	return NpcPathPlanner.plan(self, nav, a, b)


func _run() -> void:
	var data := WorldLandData.get_data()
	check(data != null and data.key == WorldLandMaker.signature(), "baked land matches its sources (else run tools/bake_world_land.gd)")

	main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	for i in 3:
		await process_frame
	var map: WorldMap = main.world_map
	check(map != null and WorldMap.active == map, "the game opens on the main map")
	var region := main._active_env_node.get_node("NavigationRegion3D") as NavigationRegion3D
	var t := Time.get_ticks_msec()
	while region.is_baking() or region.navigation_mesh.get_polygon_count() == 0:
		await process_frame
		OS.delay_msec(20)
		if Time.get_ticks_msec() - t > 60000:
			break
	print("routes baked after ", Time.get_ticks_msec() - t, " ms, ", region.navigation_mesh.get_polygon_count(), " polygons")
	for i in 4:
		await physics_frame
	nav = region.get_navigation_map()
	NavigationServer3D.map_force_update(nav)

	var hall := Vector3(0.0, 0.5, 1.8)
	var goals := {
		"south gate": Vector2(0, 33), "road": Vector2(-18, 77), "bridge": Vector2(57, 12), "lookout": Vector2(-20, -46),
		"river view": Vector2(45.8, -39.6), "falls": Vector2(76.2, -58.6), "office square": Vector2(103, 13), "kiosk": Vector2(84, 31.5),
		"pier": Vector2(75, 56), "west path": Vector2(-43, 16),
	}
	var up := {"bridge": 3.67, "lookout": 13.35, "kiosk": 0.75, "pier": 0.18}
	for n: String in goals:
		var p: Vector2 = goals[n]
		var to := Vector3(p.x, up.get(n, map.height(p)), p.y)
		var r := _route(hall, to)
		check(not r.is_empty() and r[-1].distance_to(to) < 1.3, "route from the hall to the %s (%d points, %.0f m)" % [n, r.size(), NpcPathPlanner.route_length(hall, r)])
		check(EstateLotMap.is_point_reachable(p.x, p.y), "the %s counts as reachable" % n)
	var desk := Vector3(103.0, 0.5, -12.0)
	check(not _route(hall, desk).is_empty(), "route from the hall to the office")
	check(not _route(Vector3(0, 4.5, -4.5), desk).is_empty(), "route from the second floor to the office")

	# Somebody walks: hall, bridge, office; then the lookout, up and down its steps.
	Engine.time_scale = 6.0
	Engine.physics_ticks_per_second = 360
	Engine.max_physics_steps_per_frame = 64
	var maid: Character2DIn3D = main.clara_sim
	maid.process_mode = Node.PROCESS_MODE_DISABLED
	var walker := (load("res://scripts/character_2d_in_3d.gd") as GDScript).new() as Character2DIn3D
	walker.character_id = "clara_sim"
	var cs := CollisionShape3D.new()
	cs.name = "CollisionShape3D"
	var cap := CapsuleShape3D.new()
	cap.radius = 0.26
	cap.height = 1.1
	cs.shape = cap
	cs.position.y = 0.55
	walker.add_child(cs)
	main.world_map.get_parent().add_child(walker)
	walker.set_process(false)
	walker.set_physics_process(false)
	NpcMover.apply_collision_layers(walker)
	for leg: Array in [["office", Vector3(24, 0, 2), desk], ["lookout", Vector3(33, 0, 3), Vector3(-20, 13.35, -46)], ["kiosk", Vector3(80, 0, 9), Vector3(84, 0.75, 31.5)], ["pier", Vector3(46, 0, 82.5), Vector3(75, 0.18, 56)]]:
		await _walk(walker, leg[0], leg[1], leg[2])

	# The river does not let anybody in, from the bank or from the pier.
	for c: Array in [["bank", Vector3(47.5, 0.6, 22.0), Vector3(1, 0, 0)], ["pier", Vector3(75, 0.4, 58), Vector3(1, 0, 0)], ["bridge", Vector3(57, 4.2, 12), Vector3(0.2, 0, 1)], ["lake", Vector3(75, 0.6, 72.5), Vector3(-0.2, 0, -1)]]:
		walker.global_position = c[1]
		walker.velocity = Vector3.ZERO
		for i in 500:
			walker.velocity = (c[2] as Vector3).normalized() * 3.0 + Vector3(0, walker.velocity.y - 0.05, 0)
			walker.move_and_slide()
			if i % 60 == 0:
				await physics_frame
		var p := walker.global_position
		check(p.y > -0.75 and (data.grid(data.past, Vector2(p.x, p.z)) > -0.3 or p.y > 0.0), "nobody walks into the water at the %s (stopped at %s)" % [c[0], p.snappedf(0.1)])

	# Out of the map and under the ground: the Master comes back.
	var master: CharacterBody3D = main.master
	Engine.time_scale = 1.0
	master.global_position = Vector3(60, -9, 30)
	map._watch = 9.0
	map.watch(master, 0.0)
	check(master.global_position.y > -1.0, "whoever falls under the ground is brought back")

	check(EstateLotMap.is_rect_buildable(Rect2(20, 10, 3, 3)) and EstateLotMap.is_rect_buildable(Rect2(90, -28, 3, 1.5)), "it is possible to build in both yards")
	check(not EstateLotMap.is_rect_buildable(Rect2(56, 10, 3, 3)) and not EstateLotMap.is_rect_buildable(Rect2(29, 10, 4, 3)), "it is not possible to build on the river nor across the edge of a yard")
	check(WorldMapLayout.clamp_point(Vector2(500, 0)) != Vector2(500, 0) and WorldMapLayout.is_walkable_area(WorldMapLayout.clamp_point(Vector2(500, 0)).lerp(Vector2(57, 12), 0.01)), "the camera stays inside the map")
	print("RESULT: ", "OK" if _fails == 0 else "%d FAILURES" % _fails)
	quit(1 if _fails > 0 else 0)


func _walk(who: Character2DIn3D, n: String, from: Vector3, to: Vector3) -> void:
	if from.y == 0.0:
		from.y = main.world_map.height(Vector2(from.x, from.z)) + 0.05
	who.global_position = from
	who.velocity = Vector3.ZERO
	await physics_frame
	var mover := NpcMover.new()
	mover.setup(who)
	var r := _route(from, to)
	if r.is_empty():
		check(false, "a maid walks to the %s: no route" % n)
		return
	mover.start(r, 3.0, 0.45)
	var ticks := 0
	var res := NpcMover.Result.MOVING
	while res == NpcMover.Result.MOVING and ticks < 360 * 25:
		await physics_frame
		ticks += 1
		res = mover.step(1.0 / 60.0) as NpcMover.Result
	check(res == NpcMover.Result.ARRIVED, "a maid walks to the %s in %.0f s (%d new routes, ended at %s)" % [n, ticks / 60.0, mover.replans, who.global_position.snappedf(0.1)])
