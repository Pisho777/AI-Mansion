extends SceneTree

## VIS-EXT-01 evidence: road, garden, grass density, hot tub, bath and fountain.
## Needs a real window (not --headless). Keep it off screen with a temporary
## godot/override.cfg (no_focus, borderless, far-away position) and delete it after.
## Run: Godot_v4.7-stable_win64_console.exe --path godot -s res://tests/capture_exterior.gd
##      -- --out=<dir> [--only=rua,hidro] [--preset=medium] [--grass=1.0] [--bench]

const SHOTS := {
	# name: [where the camera looks, storey (-9 = outdoors), zoom, hour]
	"rua-noite": [Vector3(3.0, 0.0, 32.0), -9, 13.0, 21.5],
	"rua-dia": [Vector3(3.0, 0.0, 32.0), -9, 15.0, 14.5],
	"alameda": [Vector3(37.0, 0.0, 29.0), -9, 14.0, 14.5],
	"canteiros": [Vector3(-13.0, 0.0, 15.0), -9, 8.0, 14.5],
	"canteiros-noite": [Vector3(-13.0, 0.0, 15.0), -9, 9.0, 21.5],
	"cerejeira": [Vector3(-16.5, 0.6, 18.8), -9, 6.0, 14.5],
	"parterre": [Vector3(-16.5, 0.0, 23.5), -9, 9.0, 14.5],
	"grama": [Vector3(-10.0, 0.0, 19.0), -9, 4.5, 14.5],
	"jardim": [Vector3(0.0, 0.0, 21.0), -9, 20.0, 14.5],
	"lotes": [Vector3(-12.0, 0.0, 44.0), -9, 14.0, 14.5],
	"fonte": [Vector3(0.0, 0.6, 21.5), -9, 5.0, 14.5],
	"fonte-noite": [Vector3(0.0, 0.6, 21.5), -9, 6.0, 21.5],
	"hidro": [Vector3(12.5, 0.3, -6.3), -1, 4.6, 14.5],
	"banheira": [Vector3(-15.0, 0.4, 10.0), 1, 3.6, 14.5],
	"estufa": [Vector3(-24.0, 0.1, -13.5), -9, 6.0, 14.5],
	"sede": [Vector3(52.0, 0.0, 22.0), -9, 11.0, 14.5],
}

var out_dir := ""
var only: PackedStringArray = []
var preset := "high"
var grass := -1.0
var bench := false
var _main: Node
var _rig: IsometricCameraRig


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
		elif arg.begins_with("--only="):
			only = arg.trim_prefix("--only=").split(",")
		elif arg.begins_with("--preset="):
			preset = arg.trim_prefix("--preset=")
		elif arg.begins_with("--grass="):
			grass = float(arg.trim_prefix("--grass="))
		elif arg == "--bench":
			bench = true
	call_deferred("_run")


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	_main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	_main.set("_persist_state_enabled", false)
	_main.set("_persist_graphics_enabled", false)
	root.add_child(_main)
	await process_frame
	DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
	DisplayServer.window_set_size(Vector2i(1600, 900))
	DisplayServer.window_set_position(Vector2i(-20000, -20000))
	_main.set("day_night_cycle_enabled", false)
	var gs: Object = _main.get("graphics_settings")
	gs.set("quality_preset", preset)
	if grass > 0.0 and "grass_density" in gs:
		gs.set("grass_density", grass)
	_main.call("apply_graphics_settings", false, false)
	_rig = _main.get("cam_rig")
	var master := _main.get("master") as CharacterBody3D
	await create_timer(1.5).timeout
	var field: GrassField = _main.get("grass_field")
	print("EXT_GRASS preset=%s tufts=%d rebuild_ms=%.0f" % [preset, field.get_tuft_count(), field.last_rebuild_ms])
	for key: String in SHOTS:
		if not only.is_empty() and not only.has(key):
			continue
		var s: Array = SHOTS[key]
		var at: Vector3 = s[0]
		var storey: int = s[1]
		if storey > -9:
			at.y += WorldLevels.storey_elevation(storey)
		_main.set("time_of_day_hours", float(s[3]))
		_main.call("_apply_day_night_lighting")
		# The Master stands just outside the frame, on the same floor, so the right storey shows.
		master.position = at + (Vector3(0.6, 0.1, 1.45 if storey > 0 else 2.7) if storey > -9 else Vector3(-1.5, 0.2, 1.0))
		master.velocity = Vector3.ZERO
		_rig.set_mode_by_name("free", false)
		_rig.set_ortho_size(float(s[2]))
		_rig.snap_to_target()
		_rig.global_position = at
		await create_timer(1.5).timeout
		await RenderingServer.frame_post_draw
		root.get_texture().get_image().save_png(out_dir.path_join(key + ".png"))
		print("EXT_SHOT ", key)
		if bench:
			await _bench(key)
	quit(0)


func _bench(key: String) -> void:
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	Engine.max_fps = 0
	var vp: RID = (_main.get("sub_viewport") as SubViewport).get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(vp, true)
	await create_timer(0.4).timeout
	var total := 0.0
	var frames := 0
	var t0 := Time.get_ticks_msec()
	while Time.get_ticks_msec() - t0 < 1500:
		await process_frame
		total += RenderingServer.viewport_get_measured_render_time_gpu(vp)
		frames += 1
	print("EXT_BENCH %s gpu_ms=%.2f fps=%.0f prims=%d" % [key, total / maxf(1.0, frames), frames / 1.5,
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME)])
