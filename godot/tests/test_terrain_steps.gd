extends SceneTree

## LOCO-01: steps, kerbs, ramps, walls and uneven floors for every body that walks.
## Part 1 builds obstacles of known heights; part 2 scans the whole estate for height
## differences and walks over each of them, the way it was before and with CharacterMotor.
##
## Run: godot --headless --fixed-fps 60 --path godot -s res://tests/test_terrain_steps.gd
## Options after `--`: --quick (no estate scan), --list (print what still blocks).

const DT := 1.0 / 60.0

var _passes := 0
var _fails := 0
var _world: Node3D


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _make_body(at: Vector3) -> CharacterBody3D:
	var b := CharacterBody3D.new()
	var cs := CollisionShape3D.new()
	cs.name = "CollisionShape3D"
	var shape := CapsuleShape3D.new()
	shape.radius = 0.26
	shape.height = 1.15
	cs.shape = shape
	cs.position.y = 0.58
	b.add_child(cs)
	b.collision_layer = NpcMover.NPC_LAYER
	b.collision_mask = NpcMover.WORLD_LAYER
	_world.add_child(b)
	b.global_position = at
	return b


func _box(center: Vector3, size: Vector3, pitch: float = 0.0) -> StaticBody3D:
	var s := StaticBody3D.new()
	var cs := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = size
	cs.shape = box
	s.add_child(cs)
	_world.add_child(s)
	s.global_position = center
	s.rotation.z = pitch
	return s


func _settle(b: CharacterBody3D, m: CharacterMotor) -> void:
	for _i in range(12):
		m.move(DT, Vector3.ZERO)


## Walks along +X for `sec`; returns {x, y, hang, max_jump}.
func _walk(b: CharacterBody3D, speed: float, sec: float, dir: Vector3 = Vector3.RIGHT, dt: float = DT) -> Dictionary:
	var m := CharacterMotor.new()
	m.setup(b, LocomotionProfile.for_npc())
	_settle(b, m)
	var falls := 0
	var max_jump := 0.0
	var t := 0.0
	while t < sec:
		var y := b.global_position.y
		m.move(dt, dir, CharacterMotor.Pace.WALK, false, speed)
		max_jump = maxf(max_jump, absf(b.global_position.y + m._visual_offset - y))
		falls += int(m.state == CharacterMotor.State.FALLING)
		t += dt
	return {"pos": b.global_position, "falls": falls, "steps": m.steps_climbed, "speed": m.horizontal_speed()}


func _test_built() -> void:
	_world.position = Vector3(0, 0, 0)
	_box(Vector3(0, -0.5, 0), Vector3(60, 1, 60))
	var z := -24.0
	for h: float in [0.04, 0.08, 0.12, 0.18, 0.24, 0.30]:
		_box(Vector3(4.0, h * 0.5, z), Vector3(4.0, h, 1.8))
		for speed: float in [0.75, 1.7, 4.0]:
			await physics_frame
			var b := _make_body(Vector3(0, 0.01, z))
			var r := _walk(b, speed, 8.0 / speed)
			var p: Vector3 = r["pos"]
			_assert(p.x > 6.6 and p.y < 0.05 and int(r["falls"]) == 0, "kerb of %.2f m at %.2f m/s, up and down (x %.2f, y %.2f, falls %d)" % [h, speed, p.x, p.y, r["falls"]])
			b.free()
		z += 2.2
	# Diagonal approach to a step.
	await physics_frame
	var bd := _make_body(Vector3(0.5, 0.01, -20.0))
	_box(Vector3(6.0, 0.1, -17.0), Vector3(8.0, 0.2, 8.0))
	await physics_frame
	var rd := _walk(bd, 1.7, 3.5, Vector3(1, 0, 0.45).normalized())
	bd.free()
	_assert((rd["pos"] as Vector3).y > 0.18, "a step met at an angle is climbed too (y %.2f)" % (rd["pos"] as Vector3).y)
	# Too high, a wall, a low ceiling over the step.
	_box(Vector3(4.0, 0.25, 2.0), Vector3(4.0, 0.5, 1.8))
	_box(Vector3(4.0, 1.5, 4.5), Vector3(0.2, 3.0, 1.8))
	_box(Vector3(4.0, 0.1, 7.0), Vector3(4.0, 0.2, 1.8))
	_box(Vector3(4.0, 1.4, 7.0), Vector3(4.0, 0.3, 1.8))
	_box(Vector3(4.0, 0.1, 9.5), Vector3(0.1, 0.2, 1.8))
	_box(Vector3(4.06, 1.5, 9.5), Vector3(0.1, 3.0, 1.8))
	await physics_frame
	for c in [[2.0, "an obstacle of 0.50 m still blocks"], [4.5, "a wall still blocks"], [7.0, "a step under a low ceiling is refused"], [9.5, "a skirting board is not a step"]]:
		for speed: float in [1.7, 4.0]:
			var b := _make_body(Vector3(0, 0.01, c[0]))
			var r := _walk(b, speed, 8.0 / speed)
			var p: Vector3 = r["pos"]
			_assert(p.x < 4.0 and p.y < 0.05, "%s at %.1f m/s (x %.2f, y %.2f)" % [c[1], speed, p.x, p.y])
			b.free()
	# A real staircase without any ramp: 10 treads of 0.17 x 0.30.
	for i in range(10):
		_box(Vector3(2.0 + 0.30 * i + 2.0, 0.085 * (i + 1), 12.5), Vector3(4.0, 0.17 * (i + 1), 1.8))
	_box(Vector3(9.0, 0.85, 12.5), Vector3(5.0, 1.70, 1.8))
	await physics_frame
	for speed: float in [0.75, 1.7, 4.0]:
		var b := _make_body(Vector3(0, 0.01, 12.5))
		var r := _walk(b, speed, 7.5 / speed)
		_assert((r["pos"] as Vector3).y > 1.68, "ten treads climbed at %.2f m/s (y %.2f, steps %d)" % [speed, (r["pos"] as Vector3).y, r["steps"]])
		var down := _walk(b, speed, 8.0 / speed, Vector3.LEFT)
		_assert((down["pos"] as Vector3).y < 0.05 and int(down["falls"]) == 0, "and walked down without falling (y %.2f, falls %d)" % [(down["pos"] as Vector3).y, down["falls"]])
		b.free()
	# Ramps: 30 degrees is walked at full pace, 60 is not.
	_box(Vector3(5.0, 0.0, 15.5), Vector3(8.0, 0.2, 1.8), deg_to_rad(30.0))
	_box(Vector3(5.0, 0.0, 18.0), Vector3(8.0, 0.2, 1.8), deg_to_rad(60.0))
	await physics_frame
	var b30 := _make_body(Vector3(1.0, 0.01, 15.5))
	var r30 := _walk(b30, 1.7, 3.6)
	_assert((r30["pos"] as Vector3).y > 0.8, "a ramp of 30 degrees is walked up (y %.2f)" % (r30["pos"] as Vector3).y)
	b30.free()
	var b60 := _make_body(Vector3(1.0, 0.01, 18.0))
	var r60 := _walk(b60, 1.7, 4.0)
	_assert((r60["pos"] as Vector3).y < 0.4, "a ramp of 60 degrees is not (y %.2f)" % (r60["pos"] as Vector3).y)
	b60.free()
	# Broken floor: random slabs up to 0.20 m.
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	for i in range(18):
		for k in range(4):
			var h := rng.randf_range(0.01, 0.20)
			_box(Vector3(2.0 + i * 0.45, h * 0.5, 20.6 + k * 0.45), Vector3(0.45, h, 0.45))
	await physics_frame
	for fps: float in [30.0, 60.0, 144.0]:
		Engine.physics_ticks_per_second = int(fps) # move_and_slide reads the real step
		await physics_frame
		await physics_frame
		var b := _make_body(Vector3(0, 0.01, 21.2))
		var r := _walk(b, 1.7, 8.0, Vector3.RIGHT, 1.0 / fps)
		_assert((r["pos"] as Vector3).x > 10.0, "uneven floor crossed at %d Hz (x %.2f)" % [int(fps), (r["pos"] as Vector3).x])
		b.free()
	Engine.physics_ticks_per_second = 60


# ------------------------------------------------------------------ estate

func _height_at(space: PhysicsDirectSpaceState3D, x: float, z: float, e: float) -> float:
	var q := PhysicsRayQueryParameters3D.create(Vector3(x, e + 1.1, z), Vector3(x, e - 0.65, z), 1)
	var hit := space.intersect_ray(q)
	return INF if hit.is_empty() or (hit["normal"] as Vector3).y < 0.98 else float((hit["position"] as Vector3).y)


func _old_walk(b: CharacterBody3D, dir: Vector3, sec: float) -> void:
	b.floor_snap_length = 0.25
	b.floor_constant_speed = false
	b.floor_max_angle = deg_to_rad(46.0)
	for _i in range(int(sec / DT)):
		b.velocity.y = 0.0 if b.is_on_floor() else b.velocity.y - 18.0 * DT
		b.velocity.x = dir.x * 1.7
		b.velocity.z = dir.z * 1.7
		b.move_and_slide()


func _scan_estate() -> void:
	var main_node := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main_node.set("_persist_state_enabled", false)
	root.add_child(main_node)
	await process_frame
	main_node.call("load_environment", "continuous_estate", Vector3(60.0, 0.5, 6.0), false)
	for _i in range(40):
		OS.delay_msec(5)
		await physics_frame
	for grp in ["master_player", "ai_agents", "ambient_npcs", "mansion_pets"]:
		for n in get_nodes_in_group(grp):
			(n as Node).process_mode = Node.PROCESS_MODE_DISABLED
			if n is CollisionObject3D:
				(n as CollisionObject3D).collision_layer = 0
	_world = main_node.get_node("SubViewportContainer/SubViewport/World3D")
	var space := _world.get_world_3d().direct_space_state
	var body := _make_body(Vector3(0, 50, 0))
	body.collision_layer = 0
	var b_ := PhysicsShapeQueryParameters3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.25
	cap.height = 1.1
	b_.shape = cap
	b_.collision_mask = 1
	var fits := func(p: Vector3) -> bool:
		b_.transform = Transform3D(Basis.IDENTITY, p + Vector3(0, 0.60, 0))
		return space.intersect_shape(b_, 1).is_empty()
	var total := 0
	var old_stuck := 0
	var new_stuck := 0
	var listing := OS.get_cmdline_user_args().has("--list")
	var left: Array[String] = []
	var worst := {}
	const G := 0.25
	for storey: int in [0, 1, -1]:
		var e := WorldLevels.storey_elevation(storey)
		var area := Rect2(-26, -34, 112, 62) if storey == 0 else Rect2(-21, -16, 42, 32)
		var nx := int(area.size.x / G)
		var nz := int(area.size.y / G)
		var hs := PackedFloat32Array()
		hs.resize(nx * nz)
		for iz in range(nz):
			for ix in range(nx):
				hs[iz * nx + ix] = _height_at(space, area.position.x + ix * G, area.position.y + iz * G, e)
		for iz in range(6, nz - 6, 2):
			for ix in range(6, nx - 6):
				for ax in range(2):
					var jx := ix + (1 if ax == 0 else 0)
					var jz := iz + (1 if ax == 1 else 0)
					var h0 := hs[iz * nx + ix]
					var h1 := hs[jz * nx + jx]
					if h0 == INF or h1 == INF or absf(h1 - h0) < 0.03 or absf(h1 - h0) > 0.32:
						continue
					if ax == 1 and ix % 2 == 1:
						continue
					var dir := Vector3(1, 0, 0) if ax == 0 else Vector3(0, 0, 1)
					if h1 < h0:
						dir = -dir
					var mid := Vector3(area.position.x + (ix + jx) * 0.5 * G, 0.0, area.position.y + (iz + jz) * 0.5 * G)
					var lo := mid - dir * 0.75
					var hi := mid + dir * 0.75
					lo.y = _height_at(space, lo.x, lo.z, e)
					hi.y = _height_at(space, hi.x, hi.z, e)
					if lo.y == INF or hi.y == INF or absf(lo.y - hi.y) > 0.40 or not fits.call(lo) or not fits.call(hi) or not fits.call(Vector3(mid.x, maxf(h0, h1) + 0.02, mid.z)):
						continue
					for way in range(2):
						var a := lo if way == 0 else hi
						var z := hi if way == 0 else lo
						var d := dir if way == 0 else -dir
						total += 1
						body.velocity = Vector3.ZERO
						body.global_position = a + Vector3(0, 0.02, 0)
						_old_walk(body, d, 1.3)
						if (z - body.global_position).dot(d) > 0.3:
							old_stuck += 1
						body.global_position = a + Vector3(0, 0.02, 0)
						var m := CharacterMotor.new()
						m.setup(body, LocomotionProfile.for_npc())
						for _i in range(90):
							m.move(DT, d)
						if (z - body.global_position).dot(d) > 0.3:
							new_stuck += 1
							var key := "%d,%d" % [int(mid.x / 2.0), int(mid.z / 2.0)]
							if not worst.has(key):
								worst[key] = true
								left.append("storey %d at (%.2f, %.2f) %.2f -> %.2f, stopped at %s" % [storey, mid.x, mid.z, a.y, z.y, str(body.global_position.snapped(Vector3.ONE * 0.01))])
	print("ESTATE: %d crossings of height differences between 3 and 32 cm; stuck before %d, now %d" % [total, old_stuck, new_stuck])
	if listing:
		for l in left:
			print("  ", l)
	_assert(total > 100, "The scan found height differences to cross")
	_assert(old_stuck == 0 or float(new_stuck) <= float(old_stuck) * 0.05, "Nearly every crossing that blocked is now free")


func _run() -> void:
	_world = Node3D.new()
	root.add_child(_world)
	await physics_frame
	await _test_built()
	_world.queue_free()
	await physics_frame
	if not OS.get_cmdline_user_args().has("--quick"):
		await _scan_estate()
	print("=== TERRAIN STEPS: %d PASS, %d FAIL ===" % [_passes, _fails])
	quit(1 if _fails > 0 else 0)
