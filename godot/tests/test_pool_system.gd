extends SceneTree

## Headless tests for ENV-POOL (constructible pools) and ENV-WIND-WATER (WorldWind 3).
##
## Run:
## Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_pool_system.gd

var _passed := 0
var _failures: Array[String] = []


func _assert(cond: bool, label: String) -> void:
	if cond:
		_passed += 1
		print("PASS ", label)
	else:
		_failures.append(label)
		push_error("FAIL " + label)


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	_test_shape_rules()
	_test_outline_and_corners()
	_test_stairs_and_ledges()
	await _test_structure_geometry()
	await _test_builder_world_integration()
	await _test_builder_tool()
	_test_lot_ground_cutouts()
	_test_world_wind_fronts()
	_test_shader_sources()
	print("RESULT passed=%d failed=%d" % [_passed, _failures.size()])
	if _failures.is_empty():
		print("ALL POOL / WIND 3 TESTS PASSED")
		quit(0)
	else:
		push_error("FAILED (%d): %s" % [_failures.size(), ", ".join(_failures)])
		quit(1)


func _l_pool() -> Dictionary:
	return {"id": "pool_l", "rects": [[0.0, 0.0, 4.0, 2.0], [0.0, 2.0, 2.0, 2.0]], "rim_y": 0.0, "depth": 1.4}


# ------------------------------------------------------------------ PoolShape

func _test_shape_rules() -> void:
	print("--- PoolShape rules ---")
	var r := PoolShape.to_rect([0.12, 0.26, 3.9, 2.1])
	_assert(is_equal_approx(r.position.x, 0.0) and is_equal_approx(r.position.y, 0.5) and is_equal_approx(r.end.x, 4.0), "Rects snap to the 0.5 m grid (%s)" % str(r))
	var cells := PoolShape.cells_of({"rects": [[0.0, 0.0, 4.0, 2.0]]})
	_assert(cells.size() == 32, "4 x 2 m pool = 32 cells (%d)" % cells.size())
	var l_cells := PoolShape.cells_of(_l_pool())
	_assert(l_cells.size() == 48, "L pool = 48 cells (%d)" % l_cells.size())
	var gr := PoolShape.greedy_rects(l_cells)
	var area := 0
	for g in gr:
		area += g.get_area()
	_assert(area == 48 and gr.size() <= 3, "Greedy rects cover the L exactly once (%d rects)" % gr.size())
	var back := PoolShape.cells_of({"rects": PoolShape.rects_from_cells(l_cells)})
	_assert(back.size() == l_cells.size(), "rects_from_cells round-trips the cell set")
	_assert(not bool(PoolShape.validate({"rects": [[0.0, 0.0, 1.0, 1.0]]})["ok"]), "Pools under 2 m² are rejected")
	var diag := {"rects": [[0.0, 0.0, 2.0, 2.0], [2.0, 2.0, 2.0, 2.0]]}
	_assert(not bool(PoolShape.validate(diag)["ok"]), "Cells touching only by a corner are rejected")
	_assert(bool(PoolShape.validate(_l_pool())["ok"]), "L pool is valid")
	var blocked := PoolShape.validate(_l_pool(), [Rect2(3.0, 1.0, 2.0, 2.0)])
	_assert(not bool(blocked["ok"]), "Pool overlapping a blocker is rejected")
	var n := PoolShape.normalized({"rects": [[0, 0, 4, 2]], "depth": 9.0})
	_assert(is_equal_approx(float(n["depth"]), PoolShape.MAX_DEPTH), "Depth is clamped to MAX_DEPTH")


func _test_outline_and_corners() -> void:
	print("--- Outline runs ---")
	var rect_runs := PoolShape.outline_runs(PoolShape.cells_of({"rects": [[0.0, 0.0, 4.0, 2.0]]}))
	_assert(rect_runs.size() == 4, "Rectangle outline = 4 merged runs (%d)" % rect_runs.size())
	var perim := 0.0
	for run in rect_runs:
		perim += (run["a"] as Vector2).distance_to(run["b"] as Vector2)
	_assert(is_equal_approx(perim, 12.0), "Rectangle perimeter 12 m (%.2f)" % perim)
	var cells := PoolShape.cells_of(_l_pool())
	var runs := PoolShape.outline_runs(cells)
	_assert(runs.size() == 6, "L outline = 6 runs (%d)" % runs.size())
	var convex := 0
	var concave := 0
	for run in runs:
		for at_b in [false, true]:
			if PoolShape.is_convex_end(cells, run, at_b):
				convex += 1
			else:
				concave += 1
	# 5 convex corners and 1 concave corner, each counted by its two runs.
	_assert(convex == 10 and concave == 2, "L corners: 5 convex + 1 concave (ends %d/%d)" % [convex, concave])


func _test_stairs_and_ledges() -> void:
	print("--- Stairs and ledges ---")
	var pool := {"rects": [[0.0, 0.0, 6.0, 4.0]], "rim_y": 0.0, "depth": 1.4, "water_drop": 0.12}
	var ok := PoolShape.stair_cells(pool, {"x": 3.0, "z": 4.0, "side": "south", "width": 1.5})
	_assert(bool(ok["ok"]), "Stair against the south wall fits")
	_assert((ok["dir"] as Vector2).is_equal_approx(Vector2(0, -1)), "South stair descends north, into the pool")
	var steps_14 := PoolShape.step_count(pool)
	var deep := pool.duplicate(true)
	deep["depth"] = 2.4
	_assert(PoolShape.step_count(deep) > steps_14, "Deeper pool gets more steps (%d > %d)" % [PoolShape.step_count(deep), steps_14])
	var floating := PoolShape.stair_cells(pool, {"x": 3.0, "z": 2.0, "side": "south", "width": 1.5})
	_assert(not bool(floating["ok"]), "Stair not touching a wall is rejected")
	var outside := PoolShape.stair_cells(pool, {"x": 0.25, "z": 4.0, "side": "south", "width": 1.5})
	_assert(not bool(outside["ok"]), "Stair sticking out of the pool is rejected")
	var anchor := PoolShape.nearest_wall_anchor(pool, Vector2(4.1, 4.2))
	_assert(str(anchor.get("side", "")) == "south" and is_equal_approx(float(anchor["z"]), 4.0), "Click near the south wall anchors a south stair")
	pool["ledges"] = [{"rect": [0.0, 0.0, 1.0, 4.0], "depth": 0.4}]
	var lc := PoolShape.ledge_cells(pool)
	_assert(lc.size() == 16 and is_equal_approx(float(lc.values()[0]), 0.4), "Ledge cells carry their depth (%d)" % lc.size())


# ------------------------------------------------------------------ PoolStructure

func _mesh_points(mi: MeshInstance3D) -> PackedVector3Array:
	var out := PackedVector3Array()
	if mi == null or mi.mesh == null:
		return out
	for si in mi.mesh.get_surface_count():
		var arr := mi.mesh.surface_get_arrays(si)
		var verts: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
		out.append_array(verts)
	return out


func _test_structure_geometry() -> void:
	print("--- PoolStructure geometry ---")
	var root := Node3D.new()
	get_root().add_child(root)
	var data := _l_pool()
	data["stairs"] = [{"x": 1.0, "z": 4.0, "side": "south", "width": 1.5}]
	var pool := PoolStructure.new()
	root.add_child(pool)
	pool.setup(data)
	await process_frame
	for part in ["Lining", "Coping", "Water", "Guards", "GroundCover"]:
		_assert(pool.get_node_or_null(part) != null, "Pool builds its %s" % part)
	var cells := PoolShape.cells_of(pool.data)
	var water := pool.get_node("Water") as MeshInstance3D
	var wpts := _mesh_points(water)
	var leak := 0
	var y_water := float(pool.data["rim_y"]) - float(pool.data["water_drop"])
	for p in wpts:
		var c := PoolShape.cell_of(p.x - signf(p.x - 1.0) * 0.001, p.z - signf(p.z - 1.0) * 0.001)
		var inside := false
		for k in cells.keys():
			if PoolShape.cell_rect(k as Vector2i).grow(0.001).has_point(Vector2(p.x, p.z)):
				inside = true
				break
		if not inside or absf(p.y - y_water) > 0.001:
			leak += 1
	_assert(wpts.size() > 0 and leak == 0, "Water surface never leaves the pool cells (%d verts, %d outside)" % [wpts.size(), leak])
	var lining := pool.get_node("Lining") as MeshInstance3D
	var lpts := _mesh_points(lining)
	var min_y := INF
	var max_y := -INF
	for p in lpts:
		min_y = minf(min_y, p.y)
		max_y = maxf(max_y, p.y)
	_assert(is_equal_approx(min_y, -1.4) and is_equal_approx(max_y, 0.0), "Lining spans floor (-1.4) to rim (0.0): %.2f..%.2f" % [min_y, max_y])
	var b := PoolShape.bounds_of(cells)
	var out_of_bounds := 0
	for p in lpts:
		if p.x < b.position.x - 0.001 or p.x > b.end.x + 0.001 or p.z < b.position.y - 0.001 or p.z > b.end.y + 0.001:
			out_of_bounds += 1
	_assert(out_of_bounds == 0, "Floor, walls and stairs stay inside the outline")
	var guards := pool.get_node("Guards") as StaticBody3D
	_assert(guards.get_child_count() == 6, "One guard collider per outline run (%d)" % guards.get_child_count())
	_assert(str(water.get_meta(GroundCoverMask.TAG, "")) == "ignore", "Pool meshes are ignored by the grass mask")
	var markers := pool.get_node("GroundCover").get_children()
	_assert(markers.size() >= 2 and str(markers[0].get_meta(GroundCoverMask.TAG, "")) == "floor", "Exact grass blockers per pool rectangle (%d)" % markers.size())
	_assert(water.material_override == WaterBody.material("pool"), "Water uses the shared WaterBody material")
	# Depth change regenerates walls to the new floor.
	var deeper := pool.data.duplicate(true)
	deeper["depth"] = 2.0
	pool.setup(deeper)
	await process_frame
	var lpts2 := _mesh_points(pool.get_node("Lining") as MeshInstance3D)
	var min2 := INF
	for p in lpts2:
		min2 = minf(min2, p.y)
	_assert(is_equal_approx(min2, -2.0), "Deeper pool: walls and floor follow (%.2f)" % min2)
	root.queue_free()
	await process_frame


# ------------------------------------------------------------------ BuilderWorld

func _test_builder_world_integration() -> void:
	print("--- BuilderWorld integration ---")
	var bw := BuilderWorld.new()
	get_root().add_child(bw)
	await process_frame
	var defaults := MansionArchitecture.default_pools()
	bw.seed_default_pools(defaults)
	_assert(bw.get_all_pools().size() == 1 and bw.get_pool_node("pool_resort") != null, "Mansion pool is seeded as a Builder pool")
	var resort := bw.get_pool_node("pool_resort")
	_assert(resort.get_node_or_null("Deck") != null and resort.get_node_or_null("InfinityWeir") != null, "Resort pool builds its deck and infinity weir")
	var cut := bw.get_ground_cutouts()
	_assert(cut.size() >= 1 and cut[0].has_point(Vector2(0.0, -18.5)), "Pool exposes its ground hole")
	var events := []
	bw.geometry_changed.connect(func() -> void: events.append(1))
	var id := bw.create_pool_data({"rects": [[30.0, 30.0, 4.0, 3.0]], "rim_y": 0.0})
	_assert(id != "" and bw.get_all_pools().size() == 2 and events.size() >= 1, "New pool created and geometry_changed emitted")
	_assert(bw.find_pool_at(Vector3(31.0, 0.0, 31.0)) == id, "find_pool_at finds the pool under a point")
	var exported := bw.export_layout_dict()
	_assert(exported.has("pools") and (exported["pools"] as Array).size() == 2, "Layout export carries the pools")
	bw.import_layout_dict(exported)
	_assert(bw.get_all_pools().size() == 2, "Layout import restores the pools")
	var legacy := exported.duplicate(true)
	legacy.erase("pools")
	bw.import_layout_dict(legacy)
	_assert(bw.get_all_pools().size() == 1 and bw.get_pool_data("pool_resort").size() > 0, "Old layout without pools keeps the default mansion pool")
	var empty := exported.duplicate(true)
	empty["pools"] = []
	bw.import_layout_dict(empty)
	_assert(bw.get_all_pools().is_empty(), "Layout with an empty pool list removes the pools")
	# Undo/redo through the command.
	var stack := BuilderCommandStack.new()
	var before := {}
	var after := {"rects": [[30.0, 30.0, 3.0, 3.0]], "rim_y": 0.0}
	stack.execute_command(BuilderCommandStack.SetPoolCommand.new("pool_99", before, after), bw)
	_assert(bw.get_pool_data("pool_99").size() > 0, "SetPoolCommand creates the pool")
	stack.undo(bw)
	_assert(bw.get_pool_data("pool_99").is_empty() and bw.get_pool_node("pool_99") == null, "Undo removes pool and its structure")
	stack.redo(bw)
	_assert(bw.get_pool_data("pool_99").size() > 0, "Redo rebuilds it")
	var removed := bw.remove_pool_by_id("pool_99")
	_assert(not removed.is_empty() and bw.get_ground_cutouts().is_empty(), "Removing the pool closes the ground hole")
	bw.queue_free()
	await process_frame


func _test_builder_tool() -> void:
	print("--- Builder pool tool ---")
	var bw := BuilderWorld.new()
	get_root().add_child(bw)
	await process_frame
	var ctl := BuilderController.new()
	ctl._world = bw
	ctl.command_stack = BuilderCommandStack.new()
	var r1 := ctl.apply_pool_rect(Rect2(40.0, 40.0, 4.0, 3.0), false)
	_assert(bool(r1["ok"]), "Tool: drag a 4 x 3 m pool (%s)" % str(r1["reason"]))
	var pid := str(r1.get("id", ""))
	var r2 := ctl.apply_pool_rect(Rect2(44.0, 40.0, 2.0, 5.0), false)
	_assert(bool(r2["ok"]) and str(r2.get("id", "")) == pid and bw.get_all_pools().size() == 1, "Tool: a touching rectangle extends the same pool")
	_assert(PoolShape.cells_of(bw.get_pool_data(pid)).size() == 48 + 40 - 0, "Tool: extended outline has 88 cells (%d)" % PoolShape.cells_of(bw.get_pool_data(pid)).size())
	var node := bw.get_pool_node(pid)
	_assert((node.get_node("Guards") as Node).get_child_count() == 6, "Tool: walls follow the new L outline (6 runs)")
	var r3 := ctl.apply_pool_rect(Rect2(40.0, 40.0, 1.0, 1.0), true)
	_assert(bool(r3["ok"]) and PoolShape.cells_of(bw.get_pool_data(pid)).size() == 84, "Tool: [Shift] erases cells")
	var st := ctl.toggle_pool_stair(Vector3(41.75, 0.0, 43.05))
	_assert(bool(st["ok"]) and (bw.get_pool_data(pid)["stairs"] as Array).size() == 1, "Tool: click on a wall adds a pool stair (%s)" % str(st["reason"]))
	var before_depth := float(bw.get_pool_data(pid)["depth"])
	bw.set_pool_data(pid, _with(bw.get_pool_data(pid), "depth", before_depth + 0.5))
	_assert(is_equal_approx(float(bw.get_pool_data(pid)["depth"]), before_depth + 0.5), "Depth edit is stored")
	ctl.command_stack.undo(bw)
	_assert((bw.get_pool_data(pid)["stairs"] as Array).is_empty(), "Tool: undo removes the stair again")
	ctl.command_stack.undo(bw)
	_assert(PoolShape.cells_of(bw.get_pool_data(pid)).size() == 88, "Tool: undo restores the erased cells")
	var bad := ctl.apply_pool_rect(Rect2(-4.0, -4.0, 6.0, 6.0), false)
	_assert(not bool(bad["ok"]), "Tool: a pool cannot be dug inside the mansion footprint (%s)" % str(bad["reason"]))
	var gone := ctl.apply_pool_rect(Rect2(38.0, 38.0, 12.0, 10.0), true)
	_assert(bool(gone["ok"]) and bw.get_pool_data(pid).is_empty(), "Tool: erasing every cell removes the pool")
	ctl.free()
	bw.queue_free()
	await process_frame


func _with(d: Dictionary, k: String, v: Variant) -> Dictionary:
	var o := d.duplicate(true)
	o[k] = v
	return o


func _test_lot_ground_cutouts() -> void:
	print("--- Lot ground hole ---")
	# Far from the mansion so no building footprint interferes.
	var lot := Rect2(96.0, 96.0, 12.0, 12.0)
	var holes: Array[Rect2] = [Rect2(100.0, 101.0, 4.0, 2.0).grow(0.28)]
	var pieces := EstateLotWorld._subtract_footprints(lot, holes)
	var overlap := 0.0
	var area := 0.0
	for p in pieces:
		overlap += p.intersection(holes[0]).get_area()
		area += p.get_area()
	_assert(overlap < 0.0001, "Lot ground pieces avoid the pool hole")
	_assert(absf(area - (lot.get_area() - holes[0].get_area())) < 0.01, "Lot ground keeps the rest of the lot (%.2f m²)" % area)


# ------------------------------------------------------------------ WorldWind 3

func _test_world_wind_fronts() -> void:
	print("--- WorldWind 3 fronts ---")
	for g in ["wind_gust_front", "wind_strong_front", "wind_front_dirs", "wind_event_params", "wind_base_direction", "water_quality"]:
		_assert(ProjectSettings.has_setting("shader_globals/" + g), "Global shader uniform %s registered" % g)
	WorldWind.set_seed(7)
	WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)
	WorldWind.focus = Vector2(10.0, -18.0)
	# Run 20 minutes so the old bug (arm = whole travelled distance) would be large.
	for _i in range(4800):
		WorldWind.tick(0.25)
	WorldWind.trigger_moderate_gust(6.0, 1.0)
	var dir0 := WorldWind.gust_dir
	var origin0 := WorldWind.gust_origin
	var max_dir_change := 0.0
	var head_prev := WorldWind.gust_head
	var monotonic := true
	var cur_dir_change := 0.0
	var cur0 := WorldWind.current_direction
	for _i in range(24):
		WorldWind.tick(0.25)
		max_dir_change = maxf(max_dir_change, absf(WorldWind.gust_dir.angle_to(dir0)))
		cur_dir_change = maxf(cur_dir_change, absf(WorldWind.current_direction.angle_to(cur0)))
		if WorldWind.gust_head < head_prev:
			monotonic = false
		head_prev = WorldWind.gust_head
	_assert(max_dir_change < 0.0001, "A gust front keeps the direction it was born with")
	_assert(monotonic and head_prev > 40.0, "Gust head travels steadily (%.1f m in 6 s)" % head_prev)
	_assert(origin0.distance_to(WorldWind.focus) < 60.0, "Gust is born near the camera focus (%.1f m)" % origin0.distance_to(WorldWind.focus))
	# Arm of the front pattern = distance from its origin, not the distance travelled.
	var arm := origin0.distance_to(WorldWind.focus) + head_prev
	var old_arm := 4.4 * 1200.0
	_assert(arm < old_arm * 0.05, "Front pattern arm %.0f m vs %.0f m before (no whip after 20 min)" % [arm, old_arm])
	_assert(WorldWind.gust_scroll.length() < 60.0, "Gust scroll is rebased per event (%.1f m)" % WorldWind.gust_scroll.length())
	# Strong period: rarer and longer.
	WorldWind.set_seed(11)
	WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)
	var starts: Array[float] = []
	var durs: Array[float] = []
	var active := false
	var t_start := 0.0
	var max_step := 0.0
	var prev := 0.0
	for step in range(int(420.0 / 0.25)):
		var t := float(step) * 0.25
		WorldWind.tick(0.25)
		var s := WorldWind.strong_strength
		max_step = maxf(max_step, absf(s - prev))
		prev = s
		if not active and s > 0.05:
			active = true
			t_start = t
			starts.append(t)
		elif active and s <= 0.02:
			active = false
			durs.append(t - t_start)
	_assert(starts.size() >= 2 and starts[0] >= 69.5 and starts[0] <= 150.5, "Period 3 first front in [70, 150] s (t=%s)" % str(starts.slice(0, 1)))
	var dur_ok := not durs.is_empty()
	for dd in durs:
		if dd < 12.5 or dd > 24.5:
			dur_ok = false
	_assert(dur_ok, "Period 3 lasts 14-24 s (%s)" % str(durs))
	_assert(max_step < 0.12, "Period 3 enters and leaves gradually (max step %.3f / 0.25 s)" % max_step)
	WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)


func _test_shader_sources() -> void:
	print("--- Shader sources ---")
	var wf := FileAccess.get_file_as_string("res://shaders/wind_field.gdshaderinc")
	_assert(wf.contains("wf_event_front") and wf.contains("wind_gust_front") and wf.contains("wind_front_dirs"), "wind_field.gdshaderinc defines the shared fronts")
	_assert(not wf.contains("wind_gust_scroll + wind_gust_offset"), "Fronts no longer sample (p - scroll) with the drifting direction")
	for path in ["res://shaders/painted_lawn.gdshaderinc", "res://shaders/foliage_wind.gdshader", "res://shaders/water_common.gdshaderinc"]:
		var src := FileAccess.get_file_as_string(path)
		_assert(src.contains("wind_field.gdshaderinc"), "%s reads the shared WorldWind field" % path.get_file())
	var grass := FileAccess.get_file_as_string("res://shaders/grass_tuft.gdshader")
	_assert(not grass.contains("* freq"), "Grass: one sway frequency for all tufts (no drifting per-tuft frequency)")
	_assert(grass.contains("wf_phase"), "Grass: spatially coherent sway phase")
	var water := FileAccess.get_file_as_string("res://shaders/water_common.gdshaderinc")
	_assert(water.contains("wf_gust_front") and water.contains("wf_strong_front"), "Water consumes the same gust and strong fronts")
	_assert(water.contains("wb_caustics") and water.contains("exp(-depth"), "Caustics fade with depth")
	var full := FileAccess.get_file_as_string("res://shaders/water_body.gdshader")
	_assert(full.contains("hint_depth_texture") and full.contains("hint_screen_texture"), "Full water reads depth and screen for transparency/refraction")
	var lite := FileAccess.get_file_as_string("res://shaders/water_body_lite.gdshader")
	_assert(not lite.contains("hint_screen_texture"), "Lite water has no screen copy")
