extends SceneTree
## Frame rate of the real game on the main map, off screen, without a cap.
## Args: name:x,z,size[,y] ... ; "maids:40" adds characters walking the paths from there on.
var main: Node
var walkers: Array = [] # [visual, path, metres, direction, length]


func _init() -> void:
	_run.call_deferred()


func _run() -> void:
	var t := Time.get_ticks_msec()
	main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	main.set("_persist_graphics_enabled", false)
	root.add_child(main)
	print("BENCH start ms ", Time.get_ticks_msec() - t)
	await process_frame
	DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
	DisplayServer.window_set_size(Vector2i(1920, 1080))
	DisplayServer.window_set_position(Vector2i(-20000, -20000))
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	main.day_night_cycle_enabled = false
	main.time_of_day_hours = 15.0
	main._apply_day_night_lighting()
	main.set("_frame_limit_hz", 0.0)
	RenderingServer.viewport_set_measure_render_time(root.get_viewport_rid(), true)
	var region := main._active_env_node.get_node("NavigationRegion3D") as NavigationRegion3D
	while region.is_baking():
		await process_frame
	print("BENCH routes ready ms ", Time.get_ticks_msec() - t)
	await create_timer(1.0).timeout
	for arg in OS.get_cmdline_user_args():
		var n := arg.get_slice(":", 0)
		var f := arg.get_slice(":", 1).split_floats(",")
		if n == "maids":
			_add(int(f[0]))
			await create_timer(0.5).timeout
			continue
		var cam: IsometricCameraRig = main.cam_rig
		cam.set_mode_by_name("follow", false)
		main.master.global_position = Vector3(f[0], f[3] if f.size() > 3 else (main.world_map.height(Vector2(f[0], f[1])) + 0.1), f[1])
		main.master.velocity = Vector3.ZERO
		cam.set_ortho_size(f[2])
		cam.snap_to_target()
		await create_timer(1.2).timeout
		Engine.max_fps = 0
		var ms: PackedFloat32Array = []
		var gpu := 0.0
		var cpu := 0.0
		var last := Time.get_ticks_usec()
		var from := last
		while last - from < 2500000:
			await process_frame
			var now := Time.get_ticks_usec()
			ms.append((now - last) / 1000.0)
			last = now
			gpu += RenderingServer.viewport_get_measured_render_time_gpu(root.get_viewport_rid())
			cpu += RenderingServer.viewport_get_measured_render_time_cpu(root.get_viewport_rid())
		var frames := ms.size()
		ms.sort()
		print("BENCH %-10s size %4.1f  %5.0f fps  1%% worst %5.1f ms  gpu %4.1f  render cpu %4.1f  process %4.1f  draws %d  maids %d" % [n, f[2], frames / 2.5, ms[int(frames * 0.99)], gpu / frames, cpu / frames, Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME), walkers.size()])
	quit()


func _add(n: int) -> void:
	var looks := ModuleLibrary.presets_in("maid")
	var g: Dictionary = main.world_map.land.maker.grades
	var roads: Array = ["frente", "portao_leste", "muro_leste", "sede_frente", "lago", "passeio"]
	var rng := RandomNumberGenerator.new()
	rng.seed = 40
	for i in n:
		var v := ChibiModelVisual.new()
		var look := CharacterLook.preset(looks[i % looks.size()])
		v.setup("modular", {"look": look, "height_m": look.height_m}, null)
		main.world_map.add_child(v)
		v.play("walk", true)
		var road: PathGrade = g[roads[i % roads.size()]]
		var total: float = road.run[road.run.size() - 1]
		walkers.append([v, road, rng.randf() * total, 1.0 if rng.randf() < 0.5 else -1.0, total])


func _process(delta: float) -> bool:
	for m: Array in walkers:
		m[2] += m[3] * delta * 1.1
		if m[2] <= 0.0 or m[2] >= m[4]:
			m[3] = -m[3]
			m[2] = clampf(m[2], 0.0, m[4])
		var a: Array = (m[1] as PathGrade).at(m[2])
		var p: Vector2 = a[0]
		m[0].position = Vector3(p.x, a[2] + 0.02, p.y)
		m[0].face_world_vector(Vector3(a[1].y * m[3], 0, -a[1].x * m[3]))
	return false
