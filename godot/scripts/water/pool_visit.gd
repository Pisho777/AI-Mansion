class_name PoolVisit
extends RefCounted

## One AI's time in a pool (POOL-SWIM-01): down the stairs, a swim with pauses, up the stairs.
## The body is always moved by its CharacterMotor; this only decides where it goes. Whoever
## is in the water leaves the same way they came in, also when called away to work.

enum Phase { ENTER, SWIM, REST, LEAVE, DONE }

const MAX_SWIMMERS := 2
const WALK_IN_SPEED := 0.85
const SWIM_SPEED := 1.0
const WALL_ROOM := 0.60
const REACH := 0.30
const NO_PROGRESS_SEC := 4.0

static var _visits: Array[PoolVisit] = []

var pool: PoolStructure
var body: Character2DIn3D
var motor: CharacterMotor
var phase: int = Phase.ENTER
var distance_swum: float = 0.0
var _way: Dictionary
var _lane: Vector3 = Vector3.ZERO
var _path: Array[Vector3] = []
var _time_left: float = 45.0
var _rest_left: float = 0.0
var _best: float = INF
var _stall: float = 0.0
var _give_up: int = 0
var _rng := RandomNumberGenerator.new()


static func swimmers(p: PoolStructure) -> int:
	var n := 0
	for v in _visits:
		if v.pool == p and v.body != null and is_instance_valid(v.body):
			n += 1
	return n


## Stairs of every pool that has water deep enough to swim and room for one more.
static func open_ways(tree: SceneTree, who: Character2DIn3D) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	if who == null or not who.has_visual_animation("swimming"):
		return out
	for raw in tree.get_nodes_in_group(PoolStructure.GROUP):
		var p := raw as PoolStructure
		if p == null or p.is_queued_for_deletion() or swimmers(p) >= MAX_SWIMMERS:
			continue
		if p.water_y() - p.bottom_y() < who.visual_top_height() * CharacterMotor.SWIM_ENTER + 0.05:
			continue
		for w in p.stair_ways():
			w["pool"] = p
			out.append(w)
	return out


func start(p_body: Character2DIn3D, p_motor: CharacterMotor, way: Dictionary, seconds: float, p_seed: int = 0) -> void:
	body = p_body
	motor = p_motor
	pool = way["pool"]
	_way = way
	_time_left = seconds
	if p_seed != 0:
		_rng.seed = p_seed
	else:
		_rng.randomize()
	# Two people on the stairs keep to different sides.
	var side := (way["dir"] as Vector3).cross(Vector3.UP)
	_lane = side * (0.22 if swimmers(pool) % 2 == 0 else -0.22) * float(way["width"])
	_visits.append(self)
	# The guard keeps walkers out of the water. The stairs are the door in it.
	body.collision_mask &= ~PoolStructure.GUARD_LAYER
	phase = Phase.ENTER
	_set_path([way["dry"] + _lane, way["edge"] + way["dir"] * 0.3 + _lane, way["bottom"] + _lane])


func is_over() -> bool:
	return phase == Phase.DONE


## Time to go: swims back to the stairs from wherever it is.
func leave() -> void:
	if phase == Phase.LEAVE or phase == Phase.DONE:
		return
	phase = Phase.LEAVE
	var out: Array[Vector3] = []
	if pool != null and is_instance_valid(pool) and motor.swimming:
		out = water_route(pool, body.global_position, _way["bottom"] + _lane, body.visual_top_height())
	out.append_array([_way["bottom"] + _lane, _way["edge"] + _way["dir"] * 0.3 + _lane, _way["dry"] + _lane])
	_set_path(out)


func finish() -> void:
	phase = Phase.DONE
	_visits.erase(self)
	if body != null and is_instance_valid(body):
		body.collision_mask |= PoolStructure.GUARD_LAYER
		if body.chibi_visual != null:
			body.chibi_visual.steer_dir = Vector3.ZERO


## Stays afloat on the spot (the Master is talking to them).
func hold(delta: float) -> void:
	motor.move(delta, Vector3.ZERO)
	LocomotionAnimator.apply(body, motor, Vector3.ZERO)


func tick(delta: float) -> void:
	if phase == Phase.DONE:
		return
	if pool == null or not is_instance_valid(pool) or not pool.is_inside_tree() or pool.is_queued_for_deletion():
		finish() # the pool was rebuilt or removed under them
		return
	_time_left -= delta
	match phase:
		Phase.ENTER:
			if _follow(delta, WALK_IN_SPEED):
				_next_swim()
		Phase.SWIM:
			if _time_left <= 0.0:
				leave()
			elif _follow(delta, SWIM_SPEED):
				phase = Phase.REST
				_rest_left = _rng.randf_range(2.0, 6.0)
		Phase.REST:
			hold(delta)
			_rest_left -= delta
			if _time_left <= 0.0:
				leave()
			elif _rest_left <= 0.0:
				_next_swim()
		Phase.LEAVE:
			if _follow(delta, SWIM_SPEED if motor.swimming else WALK_IN_SPEED):
				finish()


func _next_swim() -> void:
	phase = Phase.SWIM
	var h := body.visual_top_height()
	var b := pool.bounds()
	for _i in range(24):
		var p := Vector3(_rng.randf_range(b.position.x, b.end.x), pool.water_y(), _rng.randf_range(b.position.y, b.end.y))
		if not _swimmable(pool, p.x, p.z, h) or Vector2(p.x - body.global_position.x, p.z - body.global_position.z).length() < 2.5:
			continue
		var r := water_route(pool, body.global_position, p, h)
		if not r.is_empty():
			_set_path(r)
			return
	phase = Phase.REST
	_rest_left = 2.0


func _set_path(points: Array) -> void:
	_path.assign(points)
	_best = INF
	_stall = 0.0


## Goes along the path; true at its end.
func _follow(delta: float, speed: float) -> bool:
	while not _path.is_empty():
		var to := _path[0] - body.global_position
		to.y = 0.0
		var left := to.length()
		if left <= (REACH if _path.size() > 1 else 0.18):
			_path.pop_front()
			_best = INF
			_stall = 0.0
			continue
		var dir := to / left
		var steer := NpcMover.avoidance(body, dir, speed, not motor.swimming)
		var from := body.global_position
		motor.move(delta, steer["dir"], CharacterMotor.Pace.WALK, false, minf(speed * float(steer["speed"]), maxf(0.35, left * 2.0)))
		LocomotionAnimator.apply(body, motor, steer["dir"])
		if motor.swimming:
			distance_swum += Vector2(body.global_position.x - from.x, body.global_position.z - from.z).length()
		if left < _best - 0.05:
			_best = left
			_stall = 0.0
		else:
			_stall += delta
			if _stall > NO_PROGRESS_SEC:
				_unblock()
		return false
	return true


## Somebody or something is in the way: another destination, another line to the stairs, or
## in the end out over the edge like a swimmer does. Never a jump to another place.
func _unblock() -> void:
	_stall = 0.0
	_best = INF
	_give_up += 1
	if phase == Phase.SWIM:
		_next_swim()
		return
	_lane = -_lane
	if phase == Phase.ENTER and not motor.is_in_water():
		phase = Phase.LEAVE
		_set_path([_way["dry"] + _lane])
	elif _give_up >= 3 and motor.swimming and motor.try_mantle(-(_way["dir"] as Vector3)):
		_set_path([_way["dry"] + _lane])
	else:
		phase = Phase.SWIM
		leave()


# ---------------------------------------------------------------- routes in the water

static func _swimmable(p: PoolStructure, x: float, z: float, h: float) -> bool:
	return p.is_clear_at(x, z, WALL_ROOM) and p.water_y() - p.floor_y_at(x, z) >= h * CharacterMotor.SWIM_ENTER + 0.02


## Points from one place in the pool to another round its corners, ledges and stairs.
static func water_route(p: PoolStructure, from: Vector3, to: Vector3, h: float) -> Array[Vector3]:
	var need := h * CharacterMotor.SWIM_ENTER + 0.02
	if p.is_swim_lane(from, to, 0.30, need):
		return [to]
	var b := p.bounds()
	var c0 := PoolShape.cell_of(b.position.x + 0.01, b.position.y + 0.01)
	var size := Vector2i(int(round(b.size.x / PoolShape.CELL)), int(round(b.size.y / PoolShape.CELL)))
	var grid := AStarGrid2D.new()
	grid.region = Rect2i(c0, size)
	grid.diagonal_mode = AStarGrid2D.DIAGONAL_MODE_ONLY_IF_NO_OBSTACLES
	grid.update()
	for iz in range(size.y):
		for ix in range(size.x):
			var c := c0 + Vector2i(ix, iz)
			var m := PoolShape.cell_rect(c).get_center()
			grid.set_point_solid(c, not (p.is_clear_at(m.x, m.y, 0.30) and p.water_y() - p.floor_y_at(m.x, m.y) >= need))
	var a := _nearest_open(grid, PoolShape.cell_of(from.x, from.z))
	var z := _nearest_open(grid, PoolShape.cell_of(to.x, to.z))
	if a == Vector2i.MAX or z == Vector2i.MAX:
		return []
	var cells := grid.get_id_path(a, z)
	if cells.is_empty():
		return []
	# Straight strokes instead of cell by cell.
	var out: Array[Vector3] = []
	var at := from
	var i := 0
	while i < cells.size():
		var far := i
		for k in range(cells.size() - 1, i, -1):
			if p.is_swim_lane(at, _cell_point(p, cells[k]), 0.30, need):
				far = k
				break
		at = _cell_point(p, cells[far])
		out.append(at)
		i = far + 1
	out.append(to)
	return out


static func _cell_point(p: PoolStructure, c: Vector2i) -> Vector3:
	var m := PoolShape.cell_rect(c).get_center()
	return Vector3(m.x, p.water_y(), m.y)


static func _nearest_open(grid: AStarGrid2D, c: Vector2i) -> Vector2i:
	var best := Vector2i.MAX
	var best_d := INF
	for dz in range(-4, 5):
		for dx in range(-4, 5):
			var q := c + Vector2i(dx, dz)
			if grid.is_in_boundsv(q) and not grid.is_point_solid(q) and Vector2(dx, dz).length() < best_d:
				best_d = Vector2(dx, dz).length()
				best = q
	return best
