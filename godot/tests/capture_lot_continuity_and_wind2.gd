extends SceneTree

## Graphical capture script for Grass Lot Continuity & WorldWind 2.0 validation.
##
## Run:
## Godot_v4.7.2-stable_win64_console.exe --path "D:\Github\AI MANSION\godot" -s res://tests/capture_lot_continuity_and_wind2.gd -- --out-dir="D:/Github/AI MANSION/docs/Progress/grass-continuity-validation"

var out_dir := "D:/Github/AI MANSION/docs/Progress/grass-continuity-validation"
var _showcase: Node3D


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out-dir="):
			out_dir = arg.trim_prefix("--out-dir=")
		elif arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
	call_deferred("_run")


func _advance(seconds: float, tick_wind: bool = true) -> void:
	var start_ms := Time.get_ticks_msec()
	var target_ms := int(seconds * 1000.0)
	var frames := 0
	while Time.get_ticks_msec() - start_ms < target_ms or frames < 4:
		var t0 := Time.get_ticks_msec()
		await process_frame
		frames += 1
		var dt := clampf(float(Time.get_ticks_msec() - t0) / 1000.0, 0.008, 0.05)
		if tick_wind:
			WorldWind.tick(dt)


func _advance_fixed(seconds: float, step_dt: float = 0.05) -> void:
	var steps := maxi(1, int(round(seconds / maxf(step_dt, 0.01))))
	for _i in range(steps):
		WorldWind.tick(step_dt)
		await process_frame


func _capture(rel_path: String) -> void:
	await process_frame
	await process_frame
	RenderingServer.force_draw(false)
	var img := root.get_texture().get_image()
	if img == null:
		push_error("CAPTURE FAILED (null image): " + rel_path)
		return
	var full_path := out_dir.path_join(rel_path)
	var err := img.save_png(full_path)
	if err != OK:
		push_error("SAVE FAILED (%d): %s" % [err, full_path])
	else:
		print("CAPTURE ", full_path, " ", img.get_size())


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
	DirAccess.make_dir_recursive_absolute(out_dir.path_join("after"))
	DirAccess.make_dir_recursive_absolute(out_dir.path_join("showcase-lots"))
	DirAccess.make_dir_recursive_absolute(out_dir.path_join("showcase-wind2"))

	await _capture_main_estate()
	await _capture_showcase()

	print("LOT_CONTINUITY_AND_WIND2_CAPTURES_COMPLETE out_dir=", out_dir)
	quit(0)


func _capture_main_estate() -> void:
	var main_scene := load("res://scenes/main.tscn") as PackedScene
	if main_scene == null:
		push_error("Failed to load res://scenes/main.tscn")
		return
	var main := main_scene.instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame

	main.load_environment("continuous_estate", Vector3(24.0, 0.0, 18.0), false)
	await process_frame
	main.set("day_night_cycle_enabled", false)
	main.set("time_of_day_hours", 15.0)
	main.call("_apply_day_night_lighting")
	await _advance(0.8, false)

	var cam_rig: IsometricCameraRig = main.get("cam_rig") as IsometricCameraRig
	if cam_rig != null:
		cam_rig.set_mode_by_name("free", false)
		cam_rig.focus_world_point(Vector3(24.0, 0.0, 18.0), 18.0)
	await _advance(0.5, false)
	await _capture("after/estate-lot-border.png")
	await _print_stats("estate_lot_border")

	if cam_rig != null:
		cam_rig.focus_world_point(Vector3(24.0, 0.0, 26.0), 24.0)
	await _advance(0.5, false)
	await _capture("after/estate-outer-wide.png")
	await _print_stats("estate_outer_wide")

	main.queue_free()
	await process_frame
	await process_frame
	await process_frame


func _capture_showcase() -> void:
	var scene := load("res://scenes/grass_lot_continuity_showcase.tscn") as PackedScene
	if scene == null:
		push_error("Failed to load res://scenes/grass_lot_continuity_showcase.tscn")
		quit(1)
		return

	_showcase = scene.instantiate() as Node3D
	root.add_child(_showcase)
	await process_frame
	_showcase.set_hud_visible(false)
	_showcase.set_auto_tick_wind(false)
	_showcase.set_lighting_preset("day")

	# ------------------------------------------------------------------
	# B. 4-Lot Continuity Showcase (showcase-lots/)
	# ------------------------------------------------------------------
	_showcase.configure_lots("identical")
	_showcase.set_camera_preset("high_seam")
	_showcase.set_wind_preset("breeze")
	await _advance(0.4, true)
	await _capture("showcase-lots/lot-01-identical-high.png")
	await _print_stats("lot_01_identical_high")

	_showcase.set_camera_preset("low_seam")
	await _advance(0.35, true)
	await _capture("showcase-lots/lot-02-identical-low.png")

	_showcase.configure_lots("different_densities")
	_showcase.set_camera_preset("high_seam")
	await _advance(0.35, true)
	await _capture("showcase-lots/lot-03-different-densities.png")

	_showcase.configure_lots("different_masks")
	_showcase.set_camera_preset("high_seam")
	await _advance(0.35, true)
	await _capture("showcase-lots/lot-04-different-masks.png")

	_showcase.configure_lots("identical")
	_showcase.set_camera_preset("high_seam")
	_showcase.set_wind_preset("strong_global")
	await _advance(0.3, true)
	await _capture("showcase-lots/lot-05-wind-active.png")

	_showcase.set_wind_preset("off")
	await _advance(0.2, false)
	await _capture("showcase-lots/lot-06-wind-off.png")

	_showcase.set_camera_preset("lod_far")
	_showcase.set_wind_preset("breeze")
	await _advance(0.35, true)
	await _capture("showcase-lots/lot-07-lod-near-far.png")
	await _print_stats("lot_07_lod_near_far")

	_showcase.configure_lots("identical")
	_showcase.configure_lots("runtime_change")
	_showcase.set_camera_preset("high_seam")
	_showcase.set_wind_preset("breeze")
	await _advance(0.35, true)
	await _capture("showcase-lots/lot-08-runtime-reconfig.png")

	# ------------------------------------------------------------------
	# C. WorldWind 2.0 Ocean-Foam Validation (showcase-wind2/)
	# ------------------------------------------------------------------
	_showcase.configure_lots("identical")
	_showcase.set_camera_preset("wind_overview")

	_showcase.set_wind_preset("breeze")
	await _advance_fixed(0.5, 0.05)
	await _capture("showcase-wind2/wind2-01-breeze-only.png")
	await _print_stats("wind2_01_breeze_only")

	_showcase.set_wind_preset("moderate_gust")
	await _capture("showcase-wind2/wind2-02a-moderate-gust-t0.png")
	await _advance_fixed(1.15, 0.05)
	await _capture("showcase-wind2/wind2-02b-moderate-gust-t1.png")

	_showcase.set_wind_preset("strong_global")
	await _capture("showcase-wind2/wind2-03-strong-global.png")

	_showcase.set_wind_preset("overlap")
	await _capture("showcase-wind2/wind2-04-overlap-mod-strong.png")

	_showcase.set_wind_preset("dir_north")
	await _capture("showcase-wind2/wind2-05-dir-north.png")

	_showcase.set_wind_preset("dir_west")
	await _capture("showcase-wind2/wind2-06-dir-west.png")

	_showcase.set_wind_preset("return_breeze")
	await _capture("showcase-wind2/wind2-07-return-to-breeze.png")
	await _print_stats("wind2_07_return_to_breeze")

	_showcase.queue_free()
	await process_frame
