extends SceneTree

## VIS-EXT-01 / VIS-RIVER-01: stone road, grass density option, stirred water and river map.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_exterior_and_river.gd

var _failed := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		print("PASS: " + msg)
	else:
		_failed += 1
		push_error("FAIL: " + msg)


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	# Grass density: only the offered values, and denser means fuller tufts.
	var gs := GraphicsSettings.new()
	_assert(is_equal_approx(gs.grass_density, 1.0), "Grass density starts at 100%")
	_assert(GraphicsSettings.GRASS_DENSITY_OPTIONS.max() >= 3.0, "Grass density goes up to 300%")
	var thin := GrassTuftMesh.get_full_tuft("short", 1).surface_get_array_len(0)
	var full := GrassTuftMesh.get_full_tuft("short", 3).surface_get_array_len(0)
	_assert(full >= thin * 2, "Fuller tufts have more blades (%d to %d vertices)" % [thin, full])

	# River: the course, the falls and the current.
	var map := (load("res://scenes/river_map.tscn") as PackedScene).instantiate() as RiverMap
	root.add_child(map)
	await process_frame
	var c := map.course
	_assert(c.reaches.size() == 4, "Three falls join four levels")
	var turns := 0
	var side := 0.0
	for b in c.bend:
		if absf(b) > 0.12 and signf(b) != side:
			side = signf(b)
			turns += 1
	_assert(turns >= 5, "The river winds (%d bends)" % turns)
	for n in 3:
		var y0: float = c.reaches[n]["level"]
		var y1: float = c.reaches[n + 1]["level"]
		var v: PackedVector3Array = map.ribbons[n]["verts"]
		_assert(y0 > y1 and v[v.size() - 1].y < y1, "Fall %d lands in the pool below" % (n + 1))
	var rock: Dictionary = c.rocks.filter(func(r: Dictionary) -> bool: return r["mid"])[4]
	var a := c.at(rock["s"])
	var near: Array[Dictionary] = [rock]
	var none: Array[Dictionary] = []
	var s: float = rock["s"]
	var t: float = rock["t"]
	var r: float = rock["r"]
	var up := c.flow(s - r * 1.2, t + r * 0.5, a["half"], 0.0, -1.0, near)
	var free := c.flow(s - r * 1.2, t + r * 0.5, a["half"], 0.0, -1.0, none)
	_assert(up.x > 0.05 and up.y < free.y, "Water slows down before a rock and turns away from it")
	_assert(up.w > 0.0 and up.z > free.z, "A wave and foam form in front of the rock")
	_assert(c.flow(s + r * 2.5, t, a["half"], 0.0, -1.0, near).z > free.z, "Broken water trails behind the rock")
	# Following the baked current stays in the water, bends included.
	var inside := true
	for i in 90:
		map._move_leaves(0.05)
	for f in map._floats:
		var p := (f["node"] as Node3D).position
		if c.shore(Vector2(p.x, p.z)).x > 0.1:
			inside = false
	_assert(inside, "Leaves carried by the current stay in the river")
	print("EXTERIOR_AND_RIVER failed=%d" % _failed)
	quit(_failed)
