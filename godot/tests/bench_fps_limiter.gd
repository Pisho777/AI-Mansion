extends SceneTree
## PERF-001 / FPS-LIMIT — windowed check that each cap really limits the frame rate,
## with VSync off and on, and that physics ticks and the world clock keep the same pace.
## Run windowed (not headless):
##   godot --path godot -s res://tests/bench_fps_limiter.gd -- --fpsbench-seconds=3
## Prints one FPSBENCH line per (vsync, option) and a JSON file with --fpsbench-out=<dir>.

const GraphicsSettingsScript := preload("res://scripts/settings/graphics_settings.gd")

var _seconds := 3.0
var _out_dir := ""
var _physics_ticks := 0


func _init() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--fpsbench-seconds="):
			_seconds = float(a.get_slice("=", 1))
		elif a.begins_with("--fpsbench-out="):
			_out_dir = a.get_slice("=", 1)
	_run.call_deferred()


func _run() -> void:
	var main_node: Node = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main_node.set("_persist_state_enabled", false)
	main_node.set("_persist_graphics_enabled", false)
	root.add_child(main_node)
	physics_frame.connect(func() -> void: _physics_ticks += 1)
	for _i in range(30):
		await process_frame
	var gs = main_node.get("graphics_settings")
	var pause_menu = main_node.get("pause_menu")
	var clock = main_node.get("world_clock")
	var hz: float = gs.get_monitor_refresh_rate()
	print("FPSBENCH monitor_hz=%.2f physics_hz=%d" % [hz, Engine.physics_ticks_per_second])
	var rows: Array = []
	for vs in [false, true]:
		gs.vsync_enabled = vs
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_ENABLED if vs else DisplayServer.VSYNC_DISABLED)
		for v in GraphicsSettingsScript.FPS_LIMIT_OPTIONS:
			gs.max_fps = v
			pause_menu.graphics_frame_settings_changed.emit()
			await create_timer(0.8).timeout
			var frames := 0
			var worst := 0.0
			var ticks0 := _physics_ticks
			var clock0: float = float(clock.get("hours")) if clock != null and clock.get("hours") != null else -1.0
			var t0 := Time.get_ticks_usec()
			var last := t0
			while Time.get_ticks_usec() - t0 < int(_seconds * 1000000.0):
				await process_frame
				var now := Time.get_ticks_usec()
				worst = maxf(worst, float(now - last) / 1000.0)
				last = now
				frames += 1
			var secs := float(Time.get_ticks_usec() - t0) / 1000000.0
			var clock1: float = float(clock.get("hours")) if clock0 >= 0.0 else -1.0
			var row := {
				"vsync": vs,
				"option": GraphicsSettingsScript.fps_option_label(v),
				"engine_max_fps": Engine.max_fps,
				"fps": float(frames) / secs,
				"worst_ms": worst,
				"physics_hz": float(_physics_ticks - ticks0) / secs,
				"clock_hours_per_s": (clock1 - clock0) / secs if clock0 >= 0.0 else -1.0,
			}
			rows.append(row)
			print("FPSBENCH vsync=%s option=%s engine_max_fps=%d fps=%.1f worst_ms=%.2f physics_hz=%.1f clock_h_per_s=%.5f" % [
				"on" if vs else "off", row["option"], row["engine_max_fps"], row["fps"], row["worst_ms"], row["physics_hz"], row["clock_hours_per_s"]])
	gs.max_fps = 0
	gs.vsync_enabled = true
	pause_menu.graphics_frame_settings_changed.emit()
	if not _out_dir.is_empty():
		var f := FileAccess.open(_out_dir.path_join("fps_limiter.json"), FileAccess.WRITE)
		if f != null:
			f.store_string(JSON.stringify({"monitor_hz": hz, "rows": rows}, "  "))
	print("FPSBENCH DONE")
	quit(0)
