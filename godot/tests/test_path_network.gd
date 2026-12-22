extends SceneTree
## Data, map and persistence of the procedural paths (PATH-PROC-01).

var fails := 0


func check(ok: bool, what: String) -> void:
	print(("ok   " if ok else "FAIL ") + what)
	if not ok:
		fails += 1


func _init() -> void:
	var t0 := Time.get_ticks_msec()
	var n := PathNetwork.new(Rect2(-40, -40, 80, 80))
	n.put("a", {"points": [[-30, 0], [30, 0]], "width": 4.0, "wobble": 0.0})
	n.update()
	check(absf(n.inside(Vector2(0, 0)) - 2.0) < 0.15, "centre of a 4 m path is 2 m inside")
	check(absf(n.inside(Vector2(0, 2))) < 0.05, "edge is at half the width")
	check(absf(n.inside(Vector2(0, 3)) + 1.0) < 0.05, "1 m outside is -1")
	check(n.inside(Vector2(0, 20)) < -5.0, "far away is grass")
	check(n.style_at(Vector2(5, 0)) == "flagstone" and n.style_at(Vector2(5, 9)) == "", "style under a point")
	check(absf(n.clearance(Vector2(0, 5)) - 99.0) < 0.01 or absf(n.clearance(Vector2(0, 5)) - 3.0) < 0.1, "clearance")
	check(n.clearance(Vector2(0, 1), ["a"]) > 90.0, "clearance leaves a path out")

	# Junction: no gap, rounded corner, and only the tiles around it are computed.
	n.put("b", {"points": [[0, 0], [0, 25]], "width": 3.0, "wobble": 0.0, "style": "road"})
	n.update()
	check(n.last_baked_tiles < 45, "a branch updates only its tiles (%d of 100)" % n.last_baked_tiles)
	var gap := false
	for i in 60:
		gap = gap or n.inside(Vector2(0, i * 0.4)) < 1.0
	check(not gap, "no gap along the branch")
	check(n.inside(Vector2(1.6, 2.1)) > 0.0, "inner corner of the junction is rounded")

	# Partial update must equal a map made from nothing.
	n.put("a", {"points": [[-30, 4], [0, -6], [30, 4]], "width": 3.0, "seed": 9})
	n.update()
	var copy := PathNetwork.from_dict(JSON.parse_string(JSON.stringify(n.to_dict(), "", false, true)))
	copy.update()
	check(copy._data == n._data, "saved, loaded and rebuilt map is identical")

	var t1 := Time.get_ticks_usec()
	n.put("b", {"points": [[0, 0], [2, 12], [0, 25]], "width": 3.4, "style": "road"})
	n.update()
	print("one edit: %.1f ms, %d tiles" % [(Time.get_ticks_usec() - t1) / 1000.0, n.last_baked_tiles])

	# Undo.
	var before := n._data.duplicate()
	var undo := n.put("a", {"points": [[-30, 20], [30, 20]]})
	n.update()
	check(n._data != before, "an edit changes the map")
	n.put("a", undo)
	n.update()
	check(n._data == before, "undo restores the map")
	n.remove("b")
	n.update()
	check(n.inside(Vector2(0, 20)) < 0.0, "a removed path leaves the grass clean")

	# Style edits are free and are saved.
	n.set_style("flagstone", PathStyle.preset("flagstone", {"softness": 0.8, "rotation": 30.0}))
	n.update()
	var file := "user://test_paths/paths.json"
	check(n.save(file) and n.save(file), "saves, also over an older file")
	var m := PathNetwork.load_from(file)
	check(m != null and m.styles["flagstone"]["softness"] == 0.8 and m.styles["flagstone"]["rotation"] == 30.0, "style survives the file")
	check(m != null and m.paths["a"]["seed"] == 9.0 and m.paths["a"]["width"] == 3.0, "path survives the file")
	check(PathNetwork.from_dict({"version": 99}) == null and PathNetwork.load_from("user://nope.json") == null, "refuses unknown files")

	# Areas.
	n.put("round", {"kind": "area", "points": [[20, -20]], "radius": 5.0})
	n.put("yard", {"kind": "area", "points": [[-30, -30], [-15, -30], [-15, -15], [-30, -15]], "radius": 0.5})
	n.update()
	check(absf(n.inside(Vector2(20, -20)) - 5.0) < 0.25, "round plaza")
	check(n.inside(Vector2(-22, -22)) > 7.0 and absf(n.inside(Vector2(-14, -22)) + 0.5) < 0.1, "polygon with a border")

	# Closed path has no seam in its width.
	n.put("ring", {"points": [[10, 25], [20, 15], [30, 25], [20, 35]], "closed": true, "width": 2.0, "wobble": 0.5})
	var l: Array = n._lines["ring"]
	check(absf(l[0][2] - l[l.size() - 1][3]) < 0.01, "ring closes with the same width")

	# Heights, steps and railings.
	var line := PathNetwork.spline([[0, 0], [30, 0]], false)
	var g := PathGrade.new(line, 3.0, [[0.0, 0.0], [0.3, 0.0], [0.7, 6.0], [1.0, 6.0]], func(_p: Vector2) -> float: return 2.0)
	check(g.flights.size() == 1, "a steep stretch becomes one flight")
	check(absf(g.carve(Vector2(4, 0), 2.0).x) < 0.05, "the ground comes down to the path")
	check(absf(g.carve(Vector2(4, 9), 2.0).x - 2.0) < 0.001, "and is left alone away from it")
	check(g.steps_mesh(null, null).get_surface_count() == 2, "steps and side walls")
	var whole: Array = g.rail_runs(1.0, func(_p: Vector2) -> float: return 99.0)
	var cut: Array = g.rail_runs(1.0, func(p: Vector2) -> float: return absf(p.x - 15.0) - 1.5)
	check(whole.size() == 1 and cut.size() == 2, "a railing opens where another path crosses")
	var blocked := false
	for r: PackedVector3Array in cut:
		for i in r.size() - 1:
			for k in 11:
				blocked = blocked or absf(r[i].lerp(r[i + 1], k / 10.0).x - 15.0) < 1.5
	check(not blocked, "no rail over the crossing path")
	print("%d ms, %d failures" % [Time.get_ticks_msec() - t0, fails])
	quit(1 if fails else 0)
