extends SceneTree

## PERF-001 — micro-benchmark of MaidAutonomousLife.pick_next_activity() inside main.tscn.
## Headless is fine (navigation + physics queries run without a GPU):
##   Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/bench_maid_planning.gd

const ITER := 60


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var main_node: Node = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main_node.set("_persist_state_enabled", false)
	main_node.set("_persist_graphics_enabled", false)
	root.add_child(main_node)
	for _i in range(30):
		await physics_frame
	var hermes: AIAgentNPC = main_node.get("hermes")
	hermes.set("is_demo_mode", true)
	hermes.set("operational_status", "idle")
	var life: MaidAutonomousLife = hermes.get("autonomous_life")
	if life == null:
		push_error("FAIL: Hermes has no autonomous life")
		quit(1)
		return
	var times: PackedFloat64Array = []
	var ok := 0
	for i in range(ITER):
		life.yield_control()
		MaidAutonomousLife.clear_all_reservations()
		var t0 := Time.get_ticks_usec()
		if life.pick_next_activity():
			ok += 1
		times.append(float(Time.get_ticks_usec() - t0) / 1000.0)
		await physics_frame
	life.yield_control()
	times.sort()
	var s := 0.0
	for t in times:
		s += t
	print("MAID_PLAN iterations=%d picked=%d avg_ms=%.3f p50_ms=%.3f p95_ms=%.3f max_ms=%.3f" % [ITER, ok, s / ITER, times[ITER / 2], times[int(ITER * 0.95)], times[ITER - 1]])
	quit(0 if ok > ITER * 0.8 else 1)
