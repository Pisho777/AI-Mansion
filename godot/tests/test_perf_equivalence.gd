extends SceneTree

## PERF-001 — the optimised paths must take exactly the same decisions as before.
## 1. SmartWallSystem: cached SMART runs vs the generic per-update path, over a grid of
##    focus points, all four camera yaws and three storeys (same cut set every time).
## 2. MaidAutonomousLife: planning still picks activities and stays cheap.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_perf_equivalence.gd

var _failed := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		print("PASS: %s" % msg)
	else:
		push_error("FAIL: %s" % msg)
		_failed += 1


func _init() -> void:
	call_deferred("_run")


func _cut_signature(sw: SmartWallSystem) -> String:
	var names := sw.get_cut_wall_names()
	names.sort()
	return ",".join(names)


func _run() -> void:
	var main_node: Node = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main_node.set("_persist_state_enabled", false)
	main_node.set("_persist_graphics_enabled", false)
	root.add_child(main_node)
	for _i in range(20):
		await process_frame
	var sw: SmartWallSystem = main_node.get("smart_walls")
	var cam: IsometricCameraRig = main_node.get("cam_rig")

	# --- 1. Wall cuts: cached vs generic -------------------------------------------
	var checked := 0
	var mismatches := 0
	var total_cuts := 0
	for storey in [-1, 0, 1]:
		sw.set_floor_auto_mode(false)
		sw.manual_storey = storey
		for yaw in range(4):
			cam.set_yaw_step(yaw, true)
			var cb: Vector3 = sw._camera_back()
			var back_xz := Vector3(cb.x, 0.0, cb.z).normalized()
			for x in range(-20, 24, 4):
				for z in range(-8, 14, 3):
					var focus := Vector3(float(x), WorldLevels.storey_elevation(storey), float(z))
					sw._active_storey = storey
					sw._apply_wall_cuts(focus, "", 9.0, cb)
					var fast := _cut_signature(sw)
					# Same pass through the generic (uncached) code on a fresh copy of the state.
					var entry: Dictionary = sw._storey_entry(storey)
					var runs: Array = entry["runs"]
					entry["runs"] = []
					# Generic pass on the state the cached pass produced: must keep it unchanged.
					sw._apply_wall_cuts(focus, "", 9.0, cb)
					var generic := _cut_signature(sw)
					entry["runs"] = runs
					checked += 1
					total_cuts += generic.count(",") + (1 if generic != "" else 0)
					if fast != generic:
						mismatches += 1
						if mismatches <= 3:
							push_error("cut mismatch storey=%d yaw=%d focus=%s" % [storey, yaw, str(focus)])
	_assert(checked > 300, "wall-cut equivalence checked on %d focus/yaw/storey cases" % checked)
	_assert(total_cuts > 0, "the grid exercises real cuts (%d cut pieces summed)" % total_cuts)
	_assert(mismatches == 0, "cached SMART runs == generic path (%d mismatches)" % mismatches)
	sw.set_floor_auto_mode(true)
	cam.set_yaw_step(0, true)

	# Line of sight (grouped by level) vs a plain scan over every piece.
	var los_checked := 0
	var los_bad := 0
	var cb0: Vector3 = sw._camera_back()
	for x in range(-20, 24, 5):
		for z in range(-8, 14, 4):
			var pt := Vector3(float(x), 0.9 + WorldLevels.storey_elevation(0), float(z))
			var grouped := sw._line_of_sight_blocked(pt, cb0)
			var plain := false
			var b := pt + cb0 * 60.0
			for p in sw._pieces:
				var node: Node3D = p["node"]
				if not is_instance_valid(node) or p["cut"] or not node.is_visible_in_tree():
					continue
				var plv: BuildingLevel = p["level"]
				if plv != null and is_instance_valid(plv) and not plv.is_shown():
					continue
				if SmartWallSystem.piece_world_aabb(p).intersects_segment(pt, b):
					plain = true
					break
			if not plain:
				for o in sw._occluders:
					var lv: BuildingLevel = o["level"]
					if lv != null and lv.is_shown() and (o["aabb"] as AABB).intersects_segment(pt, b):
						plain = true
						break
			los_checked += 1
			if grouped != plain:
				los_bad += 1
	_assert(los_bad == 0, "line-of-sight grouped == plain scan on %d points" % los_checked)

	# Cost of one full wall update (was ~2 ms before PERF-001).
	var fp: Vector3 = (main_node.get("master") as Node3D).global_position
	var t0 := Time.get_ticks_usec()
	for _i in range(40):
		sw.update_visibility(fp, "", 0, 9.0, true)
	var us := float(Time.get_ticks_usec() - t0) / 40.0
	print("PERF wall_update_us=%.1f" % us)
	_assert(us < 1000.0, "full wall update under 1 ms (%.0f us)" % us)

	# --- 2. Maid planning ------------------------------------------------------------
	var hermes: AIAgentNPC = main_node.get("hermes")
	hermes.set("is_demo_mode", true)
	hermes.set("operational_status", "idle")
	var life: MaidAutonomousLife = hermes.get("autonomous_life")
	var picked := 0
	var worst := 0.0
	var seats := 0
	var times: Array[float] = []
	var unresolved_seats := 0
	for i in range(30):
		life.yield_control()
		MaidAutonomousLife.clear_all_reservations()
		var t1 := Time.get_ticks_usec()
		var okp := life.pick_next_activity()
		# Timestamp before any assert: print() on a Windows console costs ~13 ms by itself.
		var ms := float(Time.get_ticks_usec() - t1) / 1000.0
		if okp:
			picked += 1
			if str(life._current_activity.get("type", "")) == "sit":
				seats += 1
				if life._current_activity.has("needs_resolve"):
					unresolved_seats += 1
		if i == 0:
			# First pass fills the one-time caches (estate root, POI nodes): reported apart.
			print("PERF maid_plan first_pass_ms=%.2f" % ms)
		else:
			worst = maxf(worst, ms)
			times.append(ms)
		await physics_frame
	life.yield_control()
	times.sort()
	var p50 := times[times.size() / 2]
	var p90 := times[int(times.size() * 0.9)]
	print("PERF maid_plan picked=%d seats=%d p50_ms=%.2f p90_ms=%.2f worst_ms=%.2f" % [picked, seats, p50, p90, worst])
	_assert(unresolved_seats == 0, "seat activities resolved before walking (%d unresolved)" % unresolved_seats)
	_assert(picked >= 27, "planning still picks activities (%d/30)" % picked)
	_assert(worst < 5.0, "worst planning pass under 5 ms (%.2f ms; was ~10 ms every pass)" % worst)

	print("PERF_EQUIVALENCE failed=%d" % _failed)
	quit(1 if _failed > 0 else 0)
