extends SceneTree

## POOL-SWIM-01: the Master and the AIs in the real Mansion pool: down the stairs, swim in
## every direction, stay inside, come out by the stairs or over the edge, walk on.
##
## Run: godot --headless --fixed-fps 60 --path godot -s res://tests/test_pool_swimming.gd

var _passes := 0
var _fails := 0
var _main: Node
var _m: MasterPlayer
var _pool: PoolStructure
var _jump_max := 0.0
var _last := Vector3.INF


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


## Moves the Master's motor in a world direction, the way the keys do.
func _drive(dir: Vector3, sec: float, pace: int = CharacterMotor.Pace.WALK, jump: bool = false, until: Callable = Callable()) -> void:
	for _i in range(int(sec * 60.0)):
		_m.motor.move(1.0 / 60.0, dir, pace, jump)
		LocomotionAnimator.apply(_m, _m.motor, dir)
		_track(_m)
		await physics_frame
		if until.is_valid() and bool(until.call()):
			return


## Biggest move of a body in one tick: a teleport would show here.
func _track(b: Node3D) -> void:
	if _last != Vector3.INF:
		_jump_max = maxf(_jump_max, b.global_position.distance_to(_last))
	_last = b.global_position


func _put(pos: Vector3) -> void:
	_m.global_position = pos
	_m.motor.reset()
	_last = Vector3.INF


func _inside(b: Node3D) -> bool:
	return _pool.has_cell_at(b.global_position.x, b.global_position.z)


func _run() -> void:
	_main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	_main.set("_persist_state_enabled", false)
	root.add_child(_main)
	await process_frame
	_main.call("load_environment", "continuous_estate", Vector3(60.0, 0.5, 6.0), false)
	var nav := (_main.find_child("MansionEstate", true, false) as Node3D).get_node("NavigationRegion3D") as NavigationRegion3D
	var map := nav.get_navigation_map()
	var guard := 0
	await physics_frame
	while guard < 800 and (nav.is_baking() or NavigationServer3D.map_get_closest_point(map, Vector3(0.0, 0.5, 2.0)) == Vector3.ZERO):
		OS.delay_msec(10)
		await physics_frame
		guard += 1
	for _i in range(30):
		OS.delay_msec(5)
		await physics_frame
	_m = get_first_node_in_group("master_player") as MasterPlayer
	_m.set_physics_process(false)
	for p in get_nodes_in_group(PoolStructure.GROUP):
		if not (p as PoolStructure).stair_ways().is_empty():
			_pool = p
	_assert(_pool != null, "The Mansion pool has stairs")
	var way: Dictionary = _pool.stair_ways()[0]
	var into: Vector3 = way["dir"]
	var h := _m.visual_top_height()
	print("   pool %s, water y %.2f, floor y %.2f, stairs at %s" % [str(_pool.bounds()), _pool.water_y(), _pool.bottom_y(), str(way["edge"])])

	# --- The Master walks in
	_put((way["dry"] as Vector3) - into * 1.0 + Vector3(0, 0.05, 0))
	await _drive(Vector3.ZERO, 0.3)
	_jump_max = 0.0
	var seen := {}
	var lowest_dry := INF
	var ys: Array[float] = []
	for _i in range(60 * 7):
		await _drive(into, 1.0 / 60.0)
		seen[_m.motor.state] = true
		ys.append(_m.global_position.y)
		if _m.motor.swimming:
			break
		lowest_dry = minf(lowest_dry, _m.global_position.y)
	_assert(_m.motor.swimming, "Master went down the stairs into the water and swims (feet %.2f m under)" % (_pool.water_y() - _m.global_position.y))
	_assert(lowest_dry < _pool.water_y() - 0.4 and not seen.has(CharacterMotor.State.FALLING), "treads were walked, not jumped over (last foothold %.2f m under water)" % (_pool.water_y() - lowest_dry))
	_assert(_jump_max < 0.30, "No teleport: biggest move in one tick %.3f m" % _jump_max)
	# --- Float, swim in 8 directions
	await _drive(into, 1.5)
	await _drive(Vector3.ZERO, 3.0)
	var feet := _pool.water_y() - _m.global_position.y
	_assert(_m.motor.state == CharacterMotor.State.FLOATING and absf(feet - _m.motor.float_depth(false)) < 0.05, "Without keys it floats upright, head out (%.2f m of %.2f m under)" % [feet, h])
	_assert(_m.current_anim_id == "swimming_idle", "Floating clip (%s)" % _m.current_anim_id)
	_assert(_m.motor.horizontal_speed() < 0.05, "and glides to a stop")
	var b := _pool.bounds()
	var mid := Vector3(b.get_center().x, _pool.water_y() - _m.motor.float_depth(false), b.get_center().y)
	for k in range(8):
		_put(mid)
		_m.motor._update_water()
		await _drive(Vector3.ZERO, 0.5)
		var d := Vector3.RIGHT.rotated(Vector3.UP, TAU * k / 8.0)
		await _drive(d, 1.2)
		var gone := _m.global_position - mid
		gone.y = 0.0
		if k == 0:
			_assert(_m.motor.horizontal_speed() > 0.9 and _m.motor.horizontal_speed() < 1.2, "Swimming pace %.2f m/s, slower than walking" % _m.motor.horizontal_speed())
			_assert(_m.current_anim_id == "swimming", "Swimming clip")
		if gone.normalized().dot(d) < 0.98 or not _m.motor.swimming:
			_assert(false, "Swims towards %d degrees (%s)" % [k * 45, str(gone)])
	_assert(true, "Swims in the eight directions")
	var v0 := _m.motor.horizontal_speed()
	await _drive(Vector3.ZERO, 0.25)
	_assert(_m.motor.horizontal_speed() > v0 * 0.4, "Water resistance: no dead stop")
	await _drive(Vector3.RIGHT, 1.5, CharacterMotor.Pace.RUN)
	_assert(_m.motor.horizontal_speed() > 1.3, "Shift swims faster (%.2f m/s)" % _m.motor.horizontal_speed())
	# --- Walls
	var out := false
	for d: Vector3 in [Vector3.RIGHT, Vector3.BACK, Vector3.LEFT, Vector3.FORWARD, Vector3(1, 0, 1).normalized()]:
		_put(mid)
		await _drive(d, 14.0, CharacterMotor.Pace.RUN)
		if not _inside(_m) and _m.global_position.y < _pool.water_y() - 0.2:
			out = true
		print("   pushed %s for 14 s: ends at %s, %s" % [str(d.snapped(Vector3.ONE * 0.1)), str(_m.global_position.snapped(Vector3.ONE * 0.01)), CharacterMotor.State.keys()[_m.motor.state]])
	_assert(not out, "The walls hold")
	# --- Out by the stairs
	_put((way["bottom"] as Vector3) + into * 1.5 - Vector3(0, _m.motor.float_depth(false), 0))
	await _drive(Vector3.ZERO, 0.6)
	_jump_max = 0.0
	_last = Vector3.INF
	await _drive(-into, 9.0, CharacterMotor.Pace.WALK, false, func() -> bool: return not _inside(_m) and _m.global_position.distance_to(way["edge"]) > 1.2)
	_assert(not _inside(_m) and _m.global_position.y > _pool.rim_y() - 0.05 and _m.motor.state == CharacterMotor.State.WALKING, "Out by the stairs and walking again (y %.2f)" % _m.global_position.y)
	_assert(_jump_max < 0.30, "No teleport on the way out (%.3f m)" % _jump_max)
	# --- Over the edge with Space: takes its time
	var edge_pos := Vector3(b.end.x - 0.6, _pool.water_y() - 0.7, b.get_center().y)
	_put(edge_pos)
	await _drive(Vector3.RIGHT, 1.0)
	_jump_max = 0.0
	_last = Vector3.INF
	await _drive(Vector3.RIGHT, 0.1, CharacterMotor.Pace.WALK, true)
	_assert(_m.motor.state == CharacterMotor.State.CLIMBING, "Space at the edge: climbs out")
	await _drive(Vector3.ZERO, 1.2)
	_assert(not _inside(_m) and _m.global_position.y > _pool.rim_y() - 0.05 and _jump_max < 0.12, "stands on the deck after a pull-up, without a jump (%.3f m)" % _jump_max)
	# --- Jump in from the deck
	_put(Vector3(b.end.x + 0.9, _pool.rim_y() + 0.05, b.get_center().y))
	await _drive(Vector3.ZERO, 0.3)
	await _drive(Vector3.LEFT, 0.6)
	await _drive(Vector3.LEFT, 1.2, CharacterMotor.Pace.WALK, true)
	await _drive(Vector3.ZERO, 1.5)
	_assert(_m.motor.swimming and _inside(_m), "Jumping in from the edge ends swimming")
	_put(Vector3(60, 0.5, 6))

	# --- An AI in its free time
	var parent := _main.get_node("SubViewportContainer/SubViewport/World3D")
	var bots: Array[SessionBotNPC] = []
	for i in range(3):
		var bot := SessionBotNPC.new()
		bot.setup({"sessionId": "sw%d" % i, "characterId": ["codex", "claude", "hermes"][i], "connected": true, "operationalStatus": "idle", "worldActivity": "talking_to_master"})
		parent.add_child(bot)
		bot.set_physics_process(false)
		var at := NavigationServer3D.map_get_closest_point(map, (way["dry"] as Vector3) + Vector3(-4.0 + i * 1.2, 0, 2.0))
		bot.global_position = at
		bot.world_activity = "leisure_free"
		bots.append(bot)
	var clock := WorldClock.new()
	clock.hours = 13.0
	var life: MaidAutonomousLife = bots[0].autonomous_life
	life.set_world_clock(clock)
	life._swim_cooldown = 0.0
	var options := life._collect_swim_candidates()
	_assert(options.size() == 1, "By day, in free time, the pool is one of the choices")
	clock.hours = 23.0
	_assert(life._collect_swim_candidates().is_empty(), "Not at night")
	clock.hours = 13.0
	life.set_leisure_scope(true)
	_assert(life._collect_swim_candidates().is_empty(), "Not while on standby at the office")
	life.set_leisure_scope(false)
	_assert(life._try_start_activity(options[0], map, true), "Finds the stairs through the navigation mesh")
	_jump_max = 0.0
	_last = Vector3.INF
	var phases := {}
	var anims := {}
	var walked := false
	var escaped := false
	var frames := 0
	for f in range(60 * 160):
		life.tick(1.0 / 60.0)
		_track(bots[0])
		await physics_frame
		frames = f
		walked = walked or life.state == MaidAutonomousLife.State.WALKING
		if life._pool_visit != null:
			phases[life._pool_visit.phase] = true
			anims[bots[0].current_anim_id] = true
			if bots[0].global_position.y < _pool.water_y() - 0.15 and not _inside(bots[0]):
				escaped = true
			if f > 60 * 20 and life._pool_visit._time_left > 20.0:
				life._pool_visit._time_left = 12.0
		elif walked and life.state == MaidAutonomousLife.State.IDLE:
			break
	_assert(phases.has(PoolVisit.Phase.SWIM) and phases.has(PoolVisit.Phase.LEAVE) and life._pool_visit == null, "AI walked to the stairs, swam and left, in %.0f s" % (frames / 60.0))
	_assert(anims.has("swimming") and anims.has("swimming_idle"), "AI uses the swimming and floating clips")
	_assert(not _inside(bots[0]) and absf(bots[0].global_position.y - _pool.rim_y()) < 0.1, "AI stands on the deck again")
	_assert(not escaped and _jump_max < 0.30, "AI stayed inside the pool and never teleported (%.3f m in one tick)" % _jump_max)
	_assert(bots[0].collision_mask & PoolStructure.GUARD_LAYER != 0, "The pool edge stops it again when it walks")
	_assert(life._collect_swim_candidates().is_empty(), "It does not go straight back in")
	var wps := NpcPathPlanner.plan(self, map, bots[0].global_position, Vector3(0.0, 0.5, 2.0))
	_assert(not wps.is_empty(), "and it can walk on into the house")

	# --- Called to work in the middle of a swim; two at once, a third waits
	for i in [0, 1]:
		var l: MaidAutonomousLife = bots[i].autonomous_life
		l.set_world_clock(clock)
		l._swim_cooldown = 0.0
		l._last_spot_id = ""
		l._current_activity = {"type": "swim", "way": _pool.stair_ways()[0].merged({"pool": _pool})}
		bots[i].global_position = (way["dry"] as Vector3) + Vector3(-0.4 + 0.9 * i, 0.02, 0.3)
		l.state = MaidAutonomousLife.State.WALKING
		l._on_arrived()
	bots[2].autonomous_life.set_world_clock(clock)
	bots[2].autonomous_life._swim_cooldown = 0.0
	_assert(PoolVisit.swimmers(_pool) == 2 and bots[2].autonomous_life._collect_swim_candidates().is_empty(), "Two swimmers: the pool is full for a third")
	for f in range(60 * 22):
		for i in [0, 1]:
			bots[i].autonomous_life.tick(1.0 / 60.0)
		await physics_frame
	_assert(bots[0].autonomous_life._mover.motor.swimming and bots[1].autonomous_life._mover.motor.swimming, "Both swim at the same time")
	var bot := bots[0]
	bot.world_activity = "talking_to_master" # free time is over
	bot.set_physics_process(true)
	_jump_max = 0.0
	_last = Vector3.INF
	var sec := 0.0
	while sec < 60.0 and bot.autonomous_life.is_in_pool():
		await physics_frame
		_track(bot)
		sec += 1.0 / 60.0
	_assert(not bot.autonomous_life.is_in_pool() and not _inside(bot) and _jump_max < 0.30, "Called away, it leaves by the stairs first (%.0f s, %.3f m per tick)" % [sec, _jump_max])
	print("=== POOL SWIMMING: %d PASS, %d FAIL ===" % [_passes, _fails])
	quit(1 if _fails > 0 else 0)
