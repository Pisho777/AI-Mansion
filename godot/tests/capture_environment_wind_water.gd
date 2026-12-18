extends SceneTree

## ENV-WIND-WATER: graphical before/after captures for wind, water and pools.
##
## Works on both the current project and an older copy (no new class names are
## referenced directly), so the same script produces the "before" and "after" sets:
##   Godot_v4.7.2-stable_win64_console.exe --path godot -s res://tests/capture_environment_wind_water.gd -- --out-dir=<dir> [--tag=after]
##
## Besides the screenshots it prints:
##   JITTER label=... d1=... d2=...  mean |frame(t+1)-frame(t)| and the second difference
##       |f(t+1) - 2 f(t) + f(t-1)| over a lawn crop. d2 isolates high-frequency trembling:
##       smooth sway moves the pixels (d1) but keeps d2 low.
##   BENCH label=... avg_fps=... (VSync off, 2 s)

var out_dir := ""
var tag := "after"
var main: Node
var cam_rig: Node

const LAWN := Vector3(-6.0, 0.0, 15.0)
const POOL_CENTER := Vector3(0.0, 0.0, -18.5)
const POOL_STAIRS := Vector3(5.5, -0.4, -16.0)


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out-dir="):
			out_dir = arg.trim_prefix("--out-dir=")
		elif arg.begins_with("--tag="):
			tag = arg.trim_prefix("--tag=")
	call_deferred("_run")


func _wait(seconds: float) -> void:
	var t0 := Time.get_ticks_msec()
	while Time.get_ticks_msec() - t0 < int(seconds * 1000.0):
		await process_frame


func _grab() -> Image:
	await RenderingServer.frame_post_draw
	return root.get_texture().get_image()


func _shot(name: String) -> void:
	await process_frame
	var img := await _grab()
	if img == null:
		push_error("CAPTURE FAILED " + name)
		return
	var path := out_dir.path_join("%s-%s.png" % [tag, name])
	img.save_png(path)
	print("CAPTURE ", path)


func _focus(p: Vector3, zoom: float, settle: float = 0.8) -> void:
	cam_rig.call("focus_world_point", p, zoom)
	await _wait(settle)


## Mean absolute luminance change between consecutive frames (d1) and its second
## difference (d2), on a centred crop, downsampled for speed.
func _jitter(label: String, frames: int = 40) -> void:
	var lum: Array = []
	for _i in frames:
		var img := await _grab()
		var w := img.get_width()
		var h := img.get_height()
		var crop := img.get_region(Rect2i(int(w * 0.2), int(h * 0.25), int(w * 0.6), int(h * 0.5)))
		crop.resize(240, 135, Image.INTERPOLATE_BILINEAR)
		var px := PackedFloat32Array()
		px.resize(240 * 135)
		for y in 135:
			for x in 240:
				var c := crop.get_pixel(x, y)
				px[y * 240 + x] = c.r * 0.299 + c.g * 0.587 + c.b * 0.114
		lum.append(px)
	var d1 := 0.0
	var d2 := 0.0
	var n := 240 * 135
	for i in range(1, lum.size()):
		var a: PackedFloat32Array = lum[i - 1]
		var b: PackedFloat32Array = lum[i]
		var s := 0.0
		for k in n:
			s += absf(b[k] - a[k])
		d1 += s / n
	for i in range(1, lum.size() - 1):
		var a: PackedFloat32Array = lum[i - 1]
		var b: PackedFloat32Array = lum[i]
		var c2: PackedFloat32Array = lum[i + 1]
		var s := 0.0
		for k in n:
			s += absf(c2[k] - 2.0 * b[k] + a[k])
		d2 += s / n
	d1 /= float(lum.size() - 1)
	d2 /= float(lum.size() - 2)
	print("JITTER tag=%s label=%s d1=%.5f d2=%.5f ratio=%.3f" % [tag, label, d1 * 255.0, d2 * 255.0, d2 / maxf(d1, 0.000001)])


func _bench(label: String) -> void:
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	Engine.max_fps = 0
	await _wait(0.6)
	var t0 := Time.get_ticks_usec()
	var frames := 0
	while Time.get_ticks_usec() - t0 < 2000000:
		await process_frame
		frames += 1
	var fps := float(frames) / (float(Time.get_ticks_usec() - t0) / 1000000.0)
	print("BENCH tag=%s label=%s avg_fps=%.1f draw_calls=%d primitives=%d" % [tag, label, fps,
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME)])
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	Engine.max_fps = 60


## Simulates `minutes` of wind history without rendering (the old fronts degraded with it).
func _age_wind(minutes: float) -> void:
	var steps := int(minutes * 60.0 / 0.05)
	for _i in steps:
		WorldWind.tick(0.05)


func _calm() -> void:
	WorldWind.reset_to_breeze()
	WorldWind.tick(0.0)


func _run() -> void:
	if out_dir == "":
		push_error("--out-dir is required")
		quit(1)
		return
	DirAccess.make_dir_recursive_absolute(out_dir)
	root.size = Vector2i(1600, 900)
	DisplayServer.window_set_size(Vector2i(1600, 900))
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	Engine.max_fps = 60

	var scene := load("res://scenes/main.tscn") as PackedScene
	main = scene.instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	main.call("load_environment", "continuous_estate", LAWN, false)
	await process_frame
	main.set("day_night_cycle_enabled", false)
	main.set("time_of_day_hours", 14.5)
	main.call("_apply_day_night_lighting")
	cam_rig = main.get("cam_rig")
	cam_rig.call("set_mode_by_name", "free", false)
	WorldWind.set_seed(7)
	await _wait(1.0)

	var has_pools: bool = main.get("builder_world") != null and (main.get("builder_world") as Object).has_method("set_pool_data")
	print("ENV_CAPTURE tag=%s builder_pools=%s" % [tag, str(has_pools)])

	# --- 1. Lawn: the three periods --------------------------------------------
	_calm()
	await _focus(LAWN, 5.0)
	await _shot("01-grama-perto-brisa")
	await _focus(LAWN + Vector3(0, 0, -2), 12.0)
	await _shot("02-grama-medio-brisa")
	WorldWind.trigger_moderate_gust(6.0, 1.0)
	await _wait(2.2)
	await _shot("03-grama-medio-rajada")
	_calm()
	WorldWind.trigger_strong_wind(16.0, 1.0)
	await _wait(6.0)
	await _shot("04-grama-medio-vento-forte")
	_calm()

	# --- 2. Trees, bushes and flowers ------------------------------------------
	await _focus(Vector3(-2.0, 0.0, 10.0), 18.0)
	await _shot("05-arvores-brisa")
	WorldWind.trigger_strong_wind(16.0, 1.0)
	await _wait(6.0)
	await _shot("06-arvores-vento-forte")
	_calm()

	# --- 3. Trembling after a long session --------------------------------------
	await _focus(LAWN, 6.0, 1.0)
	_calm()
	await _jitter("lawn-fresh-breeze")
	WorldWind.trigger_moderate_gust(8.0, 1.0)
	await _wait(1.5)
	await _jitter("lawn-fresh-gust")
	_calm()
	_age_wind(25.0)
	_calm()
	await _wait(0.5)
	await _jitter("lawn-25min-breeze")
	WorldWind.trigger_moderate_gust(8.0, 1.0)
	await _wait(1.5)
	await _jitter("lawn-25min-gust")
	await _shot("07-grama-25min-rajada")
	_calm()

	# --- 4. The mansion pool ---------------------------------------------------
	await _focus(POOL_CENTER, 16.0, 1.2)
	await _shot("10-piscina-brisa")
	await _focus(POOL_STAIRS, 5.5, 1.0)
	await _shot("11-piscina-escada-perto")
	await _focus(POOL_CENTER + Vector3(-4.0, 0.0, 0.0), 7.0, 1.0)
	await _shot("12-piscina-fundo-perto")
	await _focus(POOL_CENTER, 16.0, 0.6)
	WorldWind.trigger_moderate_gust(8.0, 1.0)
	await _wait(2.4)
	await _shot("13-piscina-rajada")
	_calm()
	WorldWind.trigger_strong_wind(18.0, 1.0)
	await _wait(7.0)
	await _shot("14-piscina-vento-forte")
	_calm()
	main.set("time_of_day_hours", 21.0)
	main.call("_apply_day_night_lighting")
	await _wait(0.8)
	await _shot("15-piscina-noite")
	main.set("time_of_day_hours", 14.5)
	main.call("_apply_day_night_lighting")
	await _wait(0.5)

	# --- 5. Performance ----------------------------------------------------------
	await _focus(POOL_CENTER, 16.0, 0.5)
	await _bench("pool-view")
	await _focus(LAWN + Vector3(0, 0, -2), 12.0, 0.5)
	await _bench("lawn-view")
	await _focus(Vector3(0.0, 0.0, -2.0), 34.0, 0.5)
	await _bench("estate-wide")

	# --- 6. Builder pools (only in the new version) -------------------------------
	if has_pools:
		await _builder_pools()

	print("ENV_CAPTURE_COMPLETE tag=", tag)
	quit(0)


func _builder_pools() -> void:
	var bw: Object = main.get("builder_world")
	var candidates := [
		{"rects": [[-18.0, 20.0, 6.0, 3.0], [-18.0, 23.0, 3.0, 3.0]], "rim_y": 0.0, "depth": 1.6,
			"stairs": [{"x": -15.5, "z": 20.0, "side": "north", "width": 1.5}]},
		{"rects": [[-20.0, 26.0, 6.0, 3.0], [-17.0, 29.0, 3.0, 2.5]], "rim_y": 0.0, "depth": 1.6,
			"stairs": [{"x": -18.5, "z": 26.0, "side": "north", "width": 1.5}]},
		{"rects": [[10.0, 22.0, 6.0, 3.0], [13.0, 25.0, 3.0, 3.0]], "rim_y": 0.0, "depth": 1.6,
			"stairs": [{"x": 11.0, "z": 22.0, "side": "north", "width": 1.5}]},
	]
	var placed := ""
	var where := Vector3.ZERO
	for c in candidates:
		var v: Dictionary = bw.call("validate_pool", c, "")
		print("POOL_TRY rects=%s ok=%s reason=%s" % [str(c["rects"]), str(v.get("ok")), str(v.get("reason", ""))])
		if bool(v.get("ok", false)):
			placed = str(bw.call("create_pool_data", c))
			var r: Array = c["rects"][0]
			where = Vector3(float(r[0]) + 3.0, 0.0, float(r[1]) + 3.0)
			break
	if placed == "":
		print("POOL_CUSTOM none placed")
		return
	await _focus(where, 9.0, 1.2)
	await _shot("20-piscina-construida-L")
	var data: Dictionary = bw.call("get_pool_data", placed)
	data["depth"] = 2.6
	bw.call("set_pool_data", placed, data)
	await _wait(0.6)
	await _shot("21-piscina-construida-funda")
	var water := load("res://scripts/water/water_body.gd")
	water.call("set_quality", "low")
	await _wait(0.6)
	await _shot("22-piscina-construida-qualidade-baixa")
	await _focus(POOL_CENTER, 16.0, 0.6)
	await _shot("23-piscina-mansao-qualidade-baixa")
	await _bench("pool-view-low")
	water.call("set_quality", "high")
	bw.call("set_pool_data", placed, {})
	await _focus(where, 9.0, 1.0)
	await _shot("24-piscina-removida")
