extends SceneTree
## Off-screen look at the real game on the main map. Args: out dir, then name:x,z,size[,yaw step[,hour]]
func _init() -> void:
	_run.call_deferred()

func _run() -> void:
	var a := OS.get_cmdline_user_args()
	var t := Time.get_ticks_msec()
	var m := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	m.set("_persist_state_enabled", false)
	m.set("_persist_graphics_enabled", false)
	root.add_child(m)
	print("game up in ", Time.get_ticks_msec() - t, " ms, map ", m.world_map.build_ms)
	await process_frame
	DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
	DisplayServer.window_set_size(Vector2i(1600, 900))
	DisplayServer.window_set_position(Vector2i(-20000, -20000))
	m.day_night_cycle_enabled = false
	m.time_of_day_hours = 15.0
	m._apply_day_night_lighting()
	await create_timer(1.5).timeout
	var cam: IsometricCameraRig = m.cam_rig
	for i in range(1, a.size()):
		var f := a[i].split(":")[1].split_floats(",")
		cam.set_mode_by_name("follow", false)
		var p := Vector2(f[0], f[1])
		m.master.global_position = Vector3(p.x, m.world_map.height(p) + 0.3 if f.size() < 6 else f[5], p.y)
		m.master.velocity = Vector3.ZERO
		cam.set_ortho_size(f[2])
		cam.set_yaw_step(int(f[3]) if f.size() > 3 else 0, true)
		m.time_of_day_hours = f[4] if f.size() > 4 else 15.0
		m._apply_day_night_lighting()
		cam.snap_to_target()
		await create_timer(1.6).timeout
		await RenderingServer.frame_post_draw
		root.get_texture().get_image().save_png(a[0] + "/g_" + a[i].split(":")[0] + ".png")
		print(a[i], " -> ", m.master.global_position, " ", m.env_label.text, " fps ", Engine.get_frames_per_second())
	quit()
