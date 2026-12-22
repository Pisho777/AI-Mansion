extends SceneTree

## LOCO-01: the fourteen movement cases of the Master, driven by simulated keys on the real
## MasterPlayer in the real estate (front garden, porch ramp, office floor, pool).
##
## Run: godot --headless --fixed-fps 60 --path godot -s res://tests/test_player_locomotion.gd

var _passes := 0
var _fails := 0
var _main: Node
var _m: MasterPlayer
const LAWN := Vector3(14.0, 0.0, 20.0)


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _key(action: String, down: bool) -> void:
	var ev := InputMap.action_get_events(action)[0].duplicate() as InputEventKey
	ev.pressed = down
	Input.parse_input_event(ev)
	Input.flush_buffered_events()


func _release_all() -> void:
	for a in ["move_up", "move_down", "move_left", "move_right", "run", "slow_walk", "jump"]:
		_key(a, false)


func _hold(n: int, each: Callable = Callable()) -> void:
	for _i in range(n):
		await physics_frame
		if each.is_valid():
			each.call()


func _speed() -> float:
	return _m.motor.horizontal_speed()


func _place(pos: Vector3) -> void:
	_release_all()
	_m.global_position = pos
	_m.motor.reset()
	await _hold(40)


func _jump(hold_frames: int, total: int = 80) -> Dictionary:
	var base := _m.global_position.y
	var r := {"h": 0.0, "air": 0, "states": {}, "first": -1, "land_frame": -1}
	_key("jump", true)
	for i in range(total):
		if i == hold_frames:
			_key("jump", false)
		await physics_frame
		var h := _m.global_position.y - base
		r["h"] = maxf(r["h"], h)
		r["states"][_m.motor.state] = true
		if h > 0.01 and r["first"] < 0:
			r["first"] = i
		if not _m.motor.grounded:
			r["air"] += 1
		elif r["air"] > 0 and r["land_frame"] < 0:
			r["land_frame"] = i
	_key("jump", false)
	return r


func _run() -> void:
	_main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	_main.set("_persist_state_enabled", false)
	root.add_child(_main)
	await process_frame
	_main.call("load_environment", "continuous_estate", LAWN, false)
	for _i in range(30):
		OS.delay_msec(5)
		await physics_frame
	_m = get_first_node_in_group("master_player") as MasterPlayer
	_m.input_enabled = true
	var p := _m.motor.profile
	var S := CharacterMotor.State

	# 1. From rest
	await _place(LAWN)
	_assert(_speed() < 0.01 and _m.motor.state == S.IDLE, "1. At rest: idle, no speed")
	_key("move_right", true)
	var curve: Array[float] = []
	await _hold(40, func() -> void: curve.append(_speed()))
	_assert(curve[1] < 0.4 and curve[1] > 0.0, "1. The first step is slow (%.2f m/s after 2 ticks)" % curve[1])
	var rising := true
	for i in range(1, 12):
		rising = rising and curve[i] >= curve[i - 1] - 0.001
	_assert(rising and curve[8] < p.walk_speed, "1. Speed rises tick after tick (%.2f, %.2f, %.2f m/s at 5, 9, 13 ticks)" % [curve[4], curve[8], curve[12]])
	# 2. Sustained
	await _hold(30)
	_assert(absf(_speed() - p.walk_speed) < 0.05 and _m.motor.state == S.WALKING, "2. Sustained walk at %.2f m/s" % _speed())
	_assert(_m.chibi_visual.current_clip.ends_with("walk") and not _m.chibi_visual.current_clip.ends_with("slow_walk"), "2. Walk clip")
	_assert(absf(_m.chibi_visual.anim_player.speed_scale * 1.25 * 1.33 / 1.25 - _speed()) < 0.15, "2. Clip pace matches the ground speed (no sliding feet)")
	# 3. Shift
	_key("run", true)
	curve.clear()
	await _hold(90, func() -> void: curve.append(_speed()))
	_assert(curve[5] < p.walk_speed + 0.8, "3. Shift does not jump to the running speed (%.2f m/s after 6 ticks)" % curve[5])
	_assert(absf(_speed() - p.run_speed) < 0.05 and _m.motor.state == S.RUNNING, "3. Running at %.2f m/s" % _speed())
	_assert(_m.chibi_visual.current_clip.ends_with("run"), "3. Run clip")
	# priority
	_key("slow_walk", true)
	await _hold(30)
	_assert(_speed() > 3.5, "3. Shift and Alt together: running wins")
	# 4/5. Alt
	_key("run", false)
	curve.clear()
	await _hold(60, func() -> void: curve.append(_speed()))
	_assert(curve[3] > 3.0, "5. Run to slow walk is not a cut (%.2f m/s after 4 ticks)" % curve[3])
	_assert(absf(_speed() - p.slow_speed) < 0.05 and _m.motor.state == S.SLOW_WALKING, "4. Alt: slow walk at %.2f m/s" % _speed())
	_assert(_m.chibi_visual.current_clip.ends_with("slow_walk"), "4. Its own clip")
	_key("slow_walk", false)
	await _hold(40)
	_assert(absf(_speed() - p.walk_speed) < 0.05, "5. Back to the normal walk")
	# 6. Direction changes
	await _place(LAWN)
	_key("move_right", true)
	_key("run", true)
	await _hold(70)
	var before := _m.velocity
	_key("move_right", false)
	_key("move_left", true)
	await _hold(1)
	_assert(before.normalized().dot(_m.velocity.normalized()) > 0.9 and _m.velocity.length() > 3.0, "6. Turning back is not instant")
	var top := 0.0
	var reversed := -1
	for i in range(80):
		await physics_frame
		if reversed < 0 and _m.velocity.dot(before) < 0.0:
			reversed = i
	_assert(reversed > 5 and reversed < 45, "6. It turned round after %d ticks" % reversed)
	_key("move_up", true)
	for i in range(60):
		await physics_frame
		top = maxf(top, _speed())
	_assert(top < p.run_speed + 0.03, "6. Diagonal is not faster (%.2f m/s)" % top)
	# 7. Release
	curve.clear()
	_release_all()
	var from := _m.global_position
	await _hold(60, func() -> void: curve.append(_speed()))
	_assert(curve[3] > 2.5 and curve[59] < 0.01 and _m.motor.state == S.IDLE, "7. Progressive stop in %.2f m" % from.distance_to(_m.global_position))
	# 8-10. Jumps
	var tap: Dictionary = await _jump(2)
	_assert(tap["first"] >= 0 and tap["first"] <= 2, "8. The jump answers within %d ticks" % (tap["first"] + 1))
	await _hold(20)
	var mid: Dictionary = await _jump(10)
	await _hold(20)
	var high: Dictionary = await _jump(60)
	print("   heights: tap %.2f m, 10 ticks %.2f m, held %.2f m; air %d / %d / %d ticks" % [tap["h"], mid["h"], high["h"], tap["air"], mid["air"], high["air"]])
	_assert(tap["h"] < 0.55 and tap["h"] > 0.2, "8. Tap: low jump")
	_assert(absf(high["h"] - p.jump_height) < 0.06, "9. Held: up to the limit and no more")
	_assert(mid["h"] > tap["h"] + 0.1 and mid["h"] < high["h"] - 0.05, "10. Letting go on the way up cuts the rise")
	_assert(high["states"].has(S.JUMPING) and high["states"].has(S.FALLING) and high["states"].has(S.LANDING), "8. Rise, fall and landing are separate states")
	await _hold(20)
	# no air jump
	var base := _m.global_position.y
	_key("jump", true)
	await _hold(14)
	_key("jump", false)
	await _hold(2)
	var hmax := 0.0
	for i in range(60):
		if i % 6 == 0:
			_key("jump", i % 12 == 0)
		await physics_frame
		if not _m.motor.grounded:
			hmax = maxf(hmax, _m.global_position.y - base)
		if _m.motor.grounded:
			break
	_release_all()
	_assert(hmax <= p.jump_height + 0.03, "9. No second jump in the air (%.2f m)" % hmax)
	# 11/12. Jump while moving
	await _place(LAWN)
	for run in [true, false]:
		_key("move_right", true)
		_key("run", run)
		await _hold(70)
		var v0 := _speed()
		var j: Dictionary = await _jump(60, 50)
		_assert(j["h"] > 0.8 and _speed() > v0 - 0.4, "%s keeps its momentum (%.2f -> %.2f m/s)" % ["11. Running jump" if run else "12. Walking jump", v0, _speed()])
		_release_all()
		await _place(LAWN)
	# 13. Landing on another floor: off the porch height and on an office floor
	for spot in [Vector3(102.0, 0.5, -12.0), Vector3(0.0, 0.5, 3.0)]:
		await _place(spot)
		var y := _m.global_position.y
		var j: Dictionary = await _jump(60)
		_assert(j["land_frame"] > 0 and absf(_m.global_position.y - y) < 0.03 and _m.motor.state == S.IDLE, "13. Jump and landing on the floor at y %.2f" % y)
	# 14. Front porch, up and down, at every pace
	for pace in ["", "run", "slow_walk"]:
		await _place(Vector3(0.0, 0.0, 18.5))
		if pace != "":
			_key(pace, true)
		# camera looks from +X+Y+Z: up+right = -Z
		_key("move_up", true)
		_key("move_right", true)
		var sec: float = {"": 5.5, "run": 2.6, "slow_walk": 11.0}[pace]
		var falls := [0]
		await _hold(int(sec * 60.0), func() -> void: falls[0] += int(_m.motor.state == S.FALLING))
		_assert(_m.global_position.z < 13.5 and _m.global_position.y > 0.45 and falls[0] == 0, "14. Porch stairs climbed, pace '%s' (z %.1f, y %.2f)" % [pace, _m.global_position.z, _m.global_position.y])
		_key("move_up", false)
		_key("move_right", false)
		_key("move_down", true)
		_key("move_left", true)
		falls[0] = 0
		await _hold(int(sec * 60.0), func() -> void: falls[0] += int(_m.motor.state == S.FALLING))
		_assert(_m.global_position.y < 0.1 and falls[0] == 0, "14. and down again (z %.1f, y %.2f, falls %d)" % [_m.global_position.z, _m.global_position.y, falls[0]])
	# Seat: one press of Space only stands up
	await _place(LAWN)
	_m.enter_furniture_anchor(LAWN + Vector3(0.5, 0.2, 0), "south", "sitting_south")
	_key("jump", true)
	await _hold(10)
	_assert(not _m.is_using_anchor and _m.motor.state != S.JUMPING and _m.motor.state != S.FALLING, "Space on a seat stands up without jumping")
	_release_all()

	print("=== PLAYER LOCOMOTION: %d PASS, %d FAIL ===" % [_passes, _fails])
	quit(1 if _fails > 0 else 0)
