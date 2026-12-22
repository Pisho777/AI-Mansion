extends SceneTree

## Evidence captures of the river test map (VIS-RIVER-01). Needs a real window; keep it off
## screen with a temporary override.cfg. Run:
##   Godot --path godot -s res://tests/capture_river.gd -- --out=<dir> [--only=geral,cascata] [--light=dia]
## Tour video: add --write-movie <file.avi> --fixed-fps 30 before "--" and --tour=<seconds> after it.

var out_dir := "user://river"
var only: PackedStringArray = []
var light := "dia"
var tour := 0.0


func _init() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="):
			out_dir = a.trim_prefix("--out=")
		elif a.begins_with("--only="):
			only = a.trim_prefix("--only=").split(",")
		elif a.begins_with("--light="):
			light = a.trim_prefix("--light=")
		elif a.begins_with("--tour="):
			tour = float(a.trim_prefix("--tour="))
	_run.call_deferred()


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	var t0 := Time.get_ticks_msec()
	var map := (load("res://scenes/river_map.tscn") as PackedScene).instantiate() as RiverMap
	root.add_child(map)
	print("RIVER built_ms=%d" % (Time.get_ticks_msec() - t0))
	map.hud.visible = false
	map.set_light(light)
	if tour > 0.0:
		map.set_view("nascente")
		map.start_tour()
		await create_timer(tour).timeout
		quit()
		return
	RenderingServer.viewport_set_measure_render_time(root.get_viewport_rid(), true)
	await create_timer(3.0).timeout
	for key: String in RiverMap.VIEWS:
		if not only.is_empty() and not only.has(key):
			continue
		map.set_view(key)
		await create_timer(0.7).timeout
		await RenderingServer.frame_post_draw
		root.get_texture().get_image().save_png(out_dir.path_join("rio-%s-%s.png" % [key, light]))
		print("RIVER %s gpu_ms=%.2f fps=%d" % [key, RenderingServer.viewport_get_measured_render_time_gpu(root.get_viewport_rid()), Engine.get_frames_per_second()])
	quit()
