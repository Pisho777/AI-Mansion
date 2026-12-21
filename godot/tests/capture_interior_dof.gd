extends SceneTree

## VIS-DOF-01 evidence and cost: outdoors blurred from inside, sharp when the camera is out.
## Needs a real window (not --headless). Keep it off screen with a temporary
## godot/override.cfg (no_focus, borderless, far-away position) and delete it after.
## Run: Godot_v4.7-stable_win64_console.exe --path godot -s res://tests/capture_interior_dof.gd
##      -- --out=<dir> [--preset=medium] [--bench]

var out_dir := OS.get_environment("TEMP").path_join("aim-interior-dof")
var preset := "medium"
var bench := false
var _main: Node
var _rig: IsometricCameraRig
var _master: CharacterBody3D


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
		elif arg.begins_with("--preset="):
			preset = arg.trim_prefix("--preset=")
		elif arg == "--bench":
			bench = true
	call_deferred("_run")


func _shot(shot_name: String, master_pos: Vector3, zoom: float, camera_at: Variant = null, hour: float = 15.0) -> void:
	_main.set("time_of_day_hours", hour)
	_main.call("_apply_day_night_lighting")
	_master.position = master_pos
	_master.velocity = Vector3.ZERO
	_rig.set_mode_by_name("follow" if camera_at == null else "free", false)
	_rig.set_ortho_size(zoom)
	_rig.snap_to_target()
	if camera_at != null:
		_rig.global_position = camera_at
	await create_timer(1.6).timeout
	await RenderingServer.frame_post_draw
	var dof: InteriorDof = _main.get("interior_dof")
	root.get_texture().get_image().save_png(out_dir.path_join(shot_name + ".png"))
	print("DOF_SHOT %s focus=%.2f on=%s" % [shot_name, dof.focus_amount, dof.effect.enabled])


func _gpu_ms(vp: RID, seconds: float) -> float:
	var total := 0.0
	var frames := 0
	var t0 := Time.get_ticks_msec()
	while Time.get_ticks_msec() - t0 < int(seconds * 1000.0):
		await process_frame
		total += RenderingServer.viewport_get_measured_render_time_gpu(vp)
		frames += 1
	return total / float(maxi(1, frames))


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	_main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	_main.set("_persist_state_enabled", false)
	_main.set("_persist_graphics_enabled", false)
	root.add_child(_main)
	await process_frame
	DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
	DisplayServer.window_set_size(Vector2i(1920, 1080))
	DisplayServer.window_set_position(Vector2i(-20000, -20000))
	_main.set("day_night_cycle_enabled", false)
	_main.graphics_settings.quality_preset = preset
	_main.apply_graphics_settings(false, false)
	_rig = _main.get("cam_rig")
	_master = _main.get("master")
	var e0 := WorldLevels.storey_elevation(0) + 0.05
	var e1 := WorldLevels.storey_elevation(1) + 0.05
	await _shot("01-dentro-ala-sul", Vector3(-16.0, e0, 9.5), 9.0)
	await _shot("02-dentro-zoom-aberto", Vector3(0.0, e0, 8.0), 18.0)
	await _shot("03-segundo-andar", Vector3(-15.5, e1, -1.0), 11.0)
	await _shot("04-dentro-noite", Vector3(16.0, e0, 9.5), 10.0, null, 21.5)
	await _shot("05-camera-livre-fora-personagem-dentro", Vector3(-16.0, e0, 9.5), 10.0, Vector3(-10.0, 1.2, 19.0))
	await _shot("06-camera-livre-dentro-personagem-dentro", Vector3(-16.0, e0, 9.5), 10.0, Vector3(14.0, 1.2, 9.0))
	await _shot("07-tudo-fora", Vector3(0.0, 0.05, 19.0), 10.0)
	await _shot("08-sede-dentro", Vector3(61.0, e0, 14.0), 12.0)
	if bench:
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
		Engine.max_fps = 0
		await _shot("09-bench", Vector3(-16.0, e0, 9.5), 14.0)
		var vp: RID = (_main.get("sub_viewport") as SubViewport).get_viewport_rid()
		RenderingServer.viewport_set_measure_render_time(vp, true)
		var dof: InteriorDof = _main.get("interior_dof")
		for i in 3:
			dof.strength = 0.0
			await create_timer(0.8).timeout
			var off := await _gpu_ms(vp, 2.0)
			dof.strength = 1.0
			await create_timer(0.8).timeout
			var on := await _gpu_ms(vp, 2.0)
			print("DOF_BENCH %s off=%.3f ms on=%.3f ms" % [preset, off, on])
	quit(0)
