extends SceneTree

## Pictures for the movement / pool / water mission, taken in a real window from the running
## game. The Master is driven with the real key actions.
##
## Run: godot --path godot --position 4000,200 -s res://tests/capture_movement_pool.gd -- --out=<dir> [--only=water|move|pool|npc] [--old-water]

var out_dir := "user://movement_captures"
var only := ""
var _main: Node
var _m: MasterPlayer
var _rig: IsometricCameraRig
var _clock: WorldClock


func _init() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="):
			out_dir = a.trim_prefix("--out=")
		elif a.begins_with("--only="):
			only = a.trim_prefix("--only=")
	_run.call_deferred()


func _grab() -> Image:
	await RenderingServer.frame_post_draw
	return root.get_texture().get_image()


func _save(img: Image, name: String) -> void:
	img.save_png(out_dir.path_join(name + ".png"))
	print("CAPTURE ", name)


## `n` frames every `gap` ticks, cropped round the body and set side by side.
func _strip(name: String, n: int, gap: int, half: int = 150, who: Node3D = null) -> void:
	var out: Image = null
	var info := []
	for k in range(n):
		var img := await _grab()
		var b: Node3D = who if who != null else _m
		var cam := b.get_viewport().get_camera_3d()
		var vp := b.get_viewport().get_visible_rect().size
		var c := cam.unproject_position(b.global_position + Vector3(0, 0.6, 0)) * Vector2(img.get_size()) / vp
		var r := Rect2i(Vector2i(c) - Vector2i(half, half), Vector2i(half, half) * 2)
		r.position = r.position.clamp(Vector2i.ZERO, img.get_size() - r.size)
		if out == null:
			out = Image.create(half * 2 * n, half * 2, false, img.get_format())
		out.blit_rect(img, r, Vector2i(half * 2 * k, 0))
		info.append("%s y%.2f" % [(b as Character2DIn3D).current_anim_id, b.global_position.y])
		for _i in range(gap):
			await physics_frame
	_save(out, name)
	print("   ", info)


func _keys(list: Array) -> void:
	for a in ["move_up", "move_down", "move_left", "move_right", "run", "slow_walk", "jump"]:
		if InputMap.has_action(a):
			if a in list:
				Input.action_press(a)
			else:
				Input.action_release(a)


## The keys that walk towards a world direction as the camera stands now.
func _steer(dir: Vector3, extra: Array = []) -> void:
	var cam := _m.get_viewport().get_camera_3d().global_transform.basis
	var x := dir.dot(Vector3(cam.x.x, 0, cam.x.z).normalized())
	var y := dir.dot(Vector3(cam.z.x, 0, cam.z.z).normalized())
	var list := extra.duplicate()
	if absf(x) > 0.38:
		list.append("move_right" if x > 0.0 else "move_left")
	if absf(y) > 0.38:
		list.append("move_down" if y > 0.0 else "move_up")
	_keys(list)


func _ticks(n: int) -> void:
	for _i in range(n):
		await physics_frame


func _place(pos: Vector3, size: float, yaw: int = 0) -> void:
	_keys([])
	_rig.set_yaw_step(yaw, true)
	_m.global_position = pos
	_m.velocity = Vector3.ZERO
	_m.motor.reset()
	_rig.set_ortho_size(size)
	_rig.snap_to_target()
	_main.call("_update_smart_walls", true)
	await _ticks(40)


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	root.size = Vector2i(1600, 900)
	_main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	_main.set("_persist_state_enabled", false)
	root.add_child(_main)
	await process_frame
	_main.call("load_environment", "continuous_estate", Vector3(0.0, 0.0, 20.0), false)
	await process_frame
	_main.set("day_night_cycle_enabled", false)
	_main.set("time_of_day_hours", 14.0)
	_main.call("_apply_day_night_lighting")
	for c in _main.get_children():
		if c is CanvasLayer:
			(c as CanvasLayer).visible = false
	_m = get_first_node_in_group("master_player") as MasterPlayer
	_rig = _main.get("cam_rig") as IsometricCameraRig
	_rig.set_mode_by_name("follow", false)
	await _ticks(200)
	if only in ["", "water"]:
		await _water()
	if only in ["", "move"]:
		await _move()
	if only in ["", "pool"]:
		await _pool()
	if only in ["", "npc"]:
		await _npc()
	_keys([])
	quit(0)


func _pool_node() -> PoolStructure:
	for p in get_nodes_in_group(PoolStructure.GROUP):
		if not (p as PoolStructure).stair_ways().is_empty():
			return p
	return null


## Two pictures 1/6 s apart in a gust: how much the caustics change is the "whip".
func _water() -> void:
	await _place(Vector3(0, 0.2, -14.9), 6.0, 2)
	_m.visible = false
	for t in [30.0, 1800.0, 14400.0]:
		WorldWind.set_seed(5)
		WorldWind.apply(1.0, 1.0)
		for _k in range(int(t * 4.0)):
			WorldWind.tick(0.25)
		WorldWind.wind_phase = 1.35 * t
		for gust in [false, true]:
			WorldWind.reset_to_breeze()
			WorldWind._mod_cooldown = 999.0
			WorldWind._strong_cooldown = 999.0
			if gust:
				WorldWind.trigger_strong_wind(14.0, 1.1)
			await _ticks(240)
			var a := await _grab()
			var total := 0.0
			var worst := 0.0
			for _j in range(12):
				await _ticks(2)
				var b := await _grab()
				var d := _difference(a, b)
				total += d
				worst = maxf(worst, d)
				a = b
			_save(a, "water_%05ds_%s" % [int(t), "gust" if gust else "breeze"])
			print("   %d s %s: change between pictures mean %.4f worst %.4f" % [int(t), "gust" if gust else "breeze", total / 12.0, worst])
	_m.visible = true


static func _difference(a: Image, b: Image) -> float:
	var s := 0.0
	var n := 0
	for y in range(250, 650, 6):
		for x in range(500, 1100, 6):
			s += absf(a.get_pixel(x, y).get_luminance() - b.get_pixel(x, y).get_luminance())
			n += 1
	return s / n


func _move() -> void:
	var at := Vector3(-3.0, 0.05, 15.0)
	for c in [["slow", ["slow_walk"], 8], ["walk", [], 5], ["run", ["run"], 4]]:
		await _place(at, 4.6)
		_steer(Vector3(0.7, 0, 0.7), c[1])
		await _ticks(50)
		await _strip("move_%s" % c[0], 7, c[2])
	_keys([])
	await _strip("move_stop", 7, 3)
	await _place(at, 4.6)
	_steer(Vector3(0.7, 0, 0.7))
	await _ticks(40)
	_steer(Vector3(0.7, 0, 0.7), ["jump"])
	await _strip("move_jump", 9, 5)
	await _place((MansionPlan.STAIRS[0][2] as Vector3) + Vector3(0, 0.55, 0.8), 5.0)
	_steer(Vector3.FORWARD)
	await _ticks(50)
	await _strip("move_stairs", 7, 9)


func _pool() -> void:
	var way: Dictionary = _pool_node().stair_ways()[0]
	await _place((way["dry"] as Vector3) + Vector3(0, 0.05, 0.6), 5.0, 2)
	_steer(Vector3.FORWARD)
	await _strip("pool_enter", 8, 24)
	await _ticks(40)
	await _strip("pool_swim", 8, 8)
	_keys([])
	await _ticks(110)
	await _strip("pool_float", 4, 20)
	_save(await _grab(), "pool_float_full")
	_steer(Vector3.BACK)
	await _ticks(100)
	await _strip("pool_leave", 9, 26)
	var b := _pool_node().bounds()
	await _place(Vector3(b.end.x - 1.2, _pool_node().water_y() - 0.6, b.get_center().y), 5.0, 2)
	_steer(Vector3.RIGHT)
	await _ticks(50)
	_steer(Vector3.RIGHT, ["jump"])
	await _strip("pool_climb_out", 8, 8)


func _npc() -> void:
	var pool := _pool_node()
	var way: Dictionary = pool.stair_ways()[0]
	await _place(way["dry"] + Vector3(2.2, 0.05, 0.0), 6.5, 2)
	var bot := SessionBotNPC.new()
	bot.setup({"sessionId": "cap", "characterId": "codex", "connected": true, "operationalStatus": "idle", "worldActivity": "leisure_free"})
	_m.get_parent().add_child(bot)
	bot.global_position = way["dry"] + Vector3(-1.0, 0.05, 0.4)
	var clock := WorldClock.new()
	clock.hours = 13.0
	bot.autonomous_life.set_world_clock(clock)
	bot.autonomous_life._current_activity = {"type": "swim", "way": way.merged({"pool": pool})}
	bot.autonomous_life.state = MaidAutonomousLife.State.WALKING
	bot.autonomous_life._on_arrived()
	await _strip("npc_enter", 8, 30, 130, bot)
	await _ticks(60)
	await _strip("npc_swim", 8, 12, 130, bot)
	_save(await _grab(), "npc_full")
	if bot.autonomous_life._pool_visit != null:
		bot.autonomous_life._pool_visit._time_left = 0.0
	var guard := 0
	while guard < 2400 and bot.autonomous_life._pool_visit != null and bot.autonomous_life._mover.motor.swimming:
		await physics_frame
		guard += 1
	await _strip("npc_leave", 8, 22, 130, bot)
