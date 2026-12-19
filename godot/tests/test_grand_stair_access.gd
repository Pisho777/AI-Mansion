extends SceneTree

## Regression (STAIR-ACCESS-01): the Master must reach the foot of the twin flights of the
## Salão walking like a player does (in from the Hall de Entrada or from the Salão), not
## only when the test drops him straight onto the first step.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_grand_stair_access.gd

var _failures: Array[String] = []
var _main: Node
var _master: MasterPlayer


func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)


func _init() -> void:
	call_deferred("_run_tests")


## Walks the Master through `waypoints` (XZ on the floor) at the player's walking speed,
## steering towards each one in turn. Returns the final position.
func _walk_path(start: Vector3, waypoints: Array, max_frames: int = 600) -> Vector3:
	_master.position = start
	_master.velocity = Vector3.ZERO
	await physics_frame
	var idx := 0
	var stuck := 0
	var last := _master.position
	for _i in range(max_frames):
		if idx >= waypoints.size():
			break
		var target: Vector2 = waypoints[idx]
		var here := Vector2(_master.position.x, _master.position.z)
		if here.distance_to(target) < 0.15:
			idx += 1
			continue
		var d := (target - here).normalized()
		_master.motor.move(1.0 / 60.0, Vector3(d.x, 0.0, d.y), CharacterMotor.Pace.RUN)
		await physics_frame
		if _master.position.distance_to(last) < 0.004:
			stuck += 1
			if stuck > 40:
				var by := _master.get_last_slide_collision()
				print("  stuck at %s heading to waypoint %d %s, against %s" % [str(_master.position), idx, str(target), str((by.get_collider() as Node).get_path()) if by != null else "-"])
				break
		else:
			stuck = 0
		last = _master.position
	return _master.position


func _run_tests() -> void:
	var scene := load("res://scenes/main.tscn") as PackedScene
	_main = scene.instantiate()
	_main.set("_persist_state_enabled", false)
	root.add_child(_main)
	await process_frame
	_main.call("load_environment", "continuous_estate", Vector3(0.0, 0.0, 19.0), false)
	await process_frame
	await physics_frame
	_master = _main.get_node("SubViewportContainer/SubViewport/World3D/MasterPlayer") as MasterPlayer
	_master.set_physics_process(false) # the test presses the keys

	for c in get_nodes_in_group("ambient_npcs"): # somebody may stroll across the way
		c.queue_free()

	var top_y := WorldLevels.storey_elevation(1) - 0.25
	# From the plan, so the test follows the stairs when the house is redrawn.
	for s in MansionPlan.STAIRS:
		if not str(s[0]).begins_with("GrandStair"):
			continue
		var name := str(s[0])
		var base: Vector3 = s[2]
		var x := base.x
		var foot := base.z + 1.0
		var top := base.z - float(s[4]) - 0.5
		var gallery := top - 0.3
		# From the Hall de Entrada: through the arch, along the foot of the flight, up.
		var p := await _walk_path(Vector3(0.0, 0.55, 8.0), [Vector2(0.0, 5.0), Vector2(0.0, 3.0), Vector2(x, 1.6), Vector2(x, foot), Vector2(x, gallery)])
		_assert(p.y > top_y, "%s: from the Hall de Entrada the Master climbs to the gallery (pos=%s)" % [name, str(p)])
		# Diagonal approach (the player rarely lines up with the flight first).
		p = await _walk_path(Vector3(x * 0.2, 0.55, 2.5), [Vector2(x * 0.75, 1.6), Vector2(x * 0.92, foot), Vector2(x, base.z - 0.6), Vector2(x, gallery)])
		_assert(p.y > top_y, "%s: walking in diagonally reaches the gallery (pos=%s)" % [name, str(p)])
		# And back down to the térreo.
		p = await _walk_path(Vector3(x, 4.55, gallery), [Vector2(x, foot), Vector2(x, 1.6), Vector2(0.0, 3.0), Vector2(0.0, 6.0)])
		_assert(p.y < 0.8 and p.z > 5.5, "%s: the Master walks back down into the Hall de Entrada (pos=%s)" % [name, str(p)])

	if _failures.size() > 0:
		print("GRAND STAIR ACCESS TESTS FAILED: ", _failures.size())
		quit(1)
	else:
		print("ALL GRAND STAIR ACCESS TESTS PASSED!")
		quit(0)
