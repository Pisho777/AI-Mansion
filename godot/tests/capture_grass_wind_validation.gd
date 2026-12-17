extends SceneTree

## Graphical validation capture script for the refined grass, wind, flower,
## foliage, and character wake system (Agent D).
##
## Run:
## Godot_v4.7.2-stable_win64_console.exe --path "D:\Github\AI MANSION\godot" -s res://tests/capture_grass_wind_validation.gd -- --out-dir="D:\Github\AI MANSION\docs\Progress\grass-validation\showcase"

var out_dir := "D:/Github/AI MANSION/docs/Progress/grass-validation/showcase"
var _showcase: Node3D


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out-dir="):
			out_dir = arg.trim_prefix("--out-dir=")
		elif arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
	call_deferred("_run")


func _advance(seconds: float, tick_wind: bool = true, step_wake_active: bool = false) -> void:
	var start_ms := Time.get_ticks_msec()
	var target_ms := int(seconds * 1000.0)
	var frames := 0
	while Time.get_ticks_msec() - start_ms < target_ms or frames < 3:
		var t0 := Time.get_ticks_msec()
		await process_frame
		frames += 1
		var dt := clampf(float(Time.get_ticks_msec() - t0) / 1000.0, 0.008, 0.05)
		if tick_wind:
			WorldWind.tick(dt)
		if step_wake_active and _showcase != null:
			_showcase.step_wake(dt, true)


func _capture(filename: String) -> void:
	await process_frame
	await process_frame
	RenderingServer.force_draw(false)
	var img := root.get_texture().get_image()
	if img == null:
		push_error("CAPTURE FAILED (null image): " + filename)
		return
	var path := out_dir.path_join(filename)
	var err := img.save_png(path)
	if err != OK:
		push_error("SAVE FAILED (%d): %s" % [err, path])
	else:
		print("CAPTURE ", path, " ", img.get_size())


func _print_stats(label: String) -> void:
	var fps_sum := 0.0
	var samples := 12
	for _i in range(samples):
		await process_frame
		fps_sum += Engine.get_frames_per_second()
	var fps := fps_sum / float(samples)
	var draw_calls := RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME)
	var objects := RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_OBJECTS_IN_FRAME)
	var primitives := RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME)
	print("STATS label=%s fps=%.1f draw_calls=%d objects=%d primitives=%d" % [
		label, fps, draw_calls, objects, primitives
	])


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)

	var scene := load("res://scenes/grass_wind_showcase.tscn") as PackedScene
	if scene == null:
		push_error("Failed to load res://scenes/grass_wind_showcase.tscn")
		quit(1)
		return

	_showcase = scene.instantiate() as Node3D
	root.add_child(_showcase)
	await process_frame
	_showcase.set_hud_visible(false)
	_showcase.auto_walk = false
	_showcase.auto_tick_wind = false
	_showcase.set_lighting_preset("day")
	_showcase.set_camera_preset("iso")
	_showcase.set_character_pose(Vector3(-2.4, 0.0, 0.4), 0.35, false)
	_showcase.reset_wake()

	# 1. Static zero wind
	_showcase.set_wind_preset("zero")
	await _advance(0.25, true)
	await _capture("01-static-zero-wind.png")

	# 2. Continuous ambient breeze
	_showcase.set_wind_preset("breeze")
	await _advance(0.8, true)
	await _capture("02-continuous-breeze.png")
	await _print_stats("continuous_breeze_iso")

	# 3. Travelling gust wave advancing ~0.9s apart
	_showcase.set_wind_preset("strong")
	_showcase.set_camera_preset("iso")
	await _advance(0.35, true)
	await _capture("03a-gust-wave-t0.png")
	await _advance(0.90, true)
	await _capture("03b-gust-wave-t1.png")

	# 4. All 4 cardinal wind directions (N / E / S / W)
	_showcase.set_camera_preset("iso")
	_showcase.set_wind_preset("north")
	await _advance(0.45, true)
	await _capture("04a-wind-north.png")

	_showcase.set_wind_preset("east")
	await _advance(0.45, true)
	await _capture("04b-wind-east.png")

	_showcase.set_wind_preset("south")
	await _advance(0.45, true)
	await _capture("04c-wind-south.png")

	_showcase.set_wind_preset("west")
	await _advance(0.45, true)
	await _capture("04d-wind-west.png")

	# 5. Natural gradual direction shift
	_showcase.set_wind_preset("breeze")
	WorldWind.apply(1.45, 1.35, Vector2(0.85, 0.52))
	for _s in range(60):
		WorldWind.tick(0.06)
	await _advance(0.4, true)
	await _capture("05-gradual-direction-shift.png")

	# 6. Close-up roots & micro-variation (y=0 anchor, curved 3D blades, flower)
	_showcase.set_wind_preset("breeze")
	_showcase.set_camera_preset("closeup")
	await _advance(0.35, true)
	await _capture("06-closeup-roots-microvariation.png")

	# 7a. Character standing/pushing grass + 7b. Trailing damped wake recovery
	_showcase.set_wind_preset("zero")
	var push_pos := Vector3(-0.35, 0.0, -0.5)
	_showcase.set_character_pose(push_pos, 1.35, true)
	for _w in range(16):
		_showcase.step_wake(0.04, true)
	_showcase.set_camera_look(Vector3(2.9, 2.35, 2.6), Vector3(0.65, 0.25, -0.7), 42.0)
	await _advance(0.2, false)
	await _capture("07a-character-push.png")

	# Walk character forward ~2.2m away so both character and trailing wake are visible
	for step_i in range(16):
		var frac := float(step_i + 1) / 16.0
		var p := push_pos.lerp(Vector3(1.85, 0.0, -0.95), frac)
		_showcase.set_character_pose(p, 1.35, true)
		_showcase.step_wake(0.025, true)
	await _advance(0.15, false)
	await _capture("07b-character-wake-recovery.png")

	# Reset character back off center for wide & angle views
	_showcase.set_character_pose(Vector3(-2.4, 0.0, 0.4), 0.35, false)
	_showcase.reset_wake()

	# 8. Near and far field LOD coherence
	_showcase.set_wind_preset("breeze")
	_showcase.set_camera_preset("wide")
	await _advance(0.4, true)
	await _capture("08-near-and-far.png")
	await _print_stats("near_and_far_wide")

	# 9. Top-down and low ground-level angle
	_showcase.set_camera_preset("top_down")
	await _advance(0.3, true)
	await _capture("09a-top-down.png")

	_showcase.set_camera_preset("low_angle")
	await _advance(0.3, true)
	await _capture("09b-low-angle.png")

	# 10. Day, golden hour dusk, night lighting presets
	_showcase.set_camera_preset("iso")
	_showcase.set_lighting_preset("day")
	await _advance(0.3, true)
	await _capture("10a-lighting-day.png")

	_showcase.set_lighting_preset("dusk")
	await _advance(0.3, true)
	await _capture("10b-lighting-dusk.png")

	_showcase.set_lighting_preset("night")
	await _advance(0.3, true)
	await _capture("10c-lighting-night.png")

	print("VALIDATION_CAPTURES_COMPLETE out_dir=", out_dir)
	quit(0)
