class_name SwimMotion
extends RefCounted

## Moves one character inside a constructible pool (ANIM-LOCO): floats where the water is
## deep, walks on ledges and stairs where it is shallow, stays inside the pool outline and
## climbs back out. Shared by the Master (keyboard) and by the AIs (free time).
##
## Pools have no colliders under the water, so the body is moved directly here; the owner
## must not call move_and_slide() while `active` or `climbing`.

const GRAVITY := 18.0
const WALL_MARGIN := 0.30
const CLIMB_SEC := 0.85
const CLIMB_REACH := 1.5
const CLIMB_CLEAR := 0.10
const FLOAT_PULL := 38.0
const FLOAT_DRAG := 7.0
const RIPPLE_SEC := 0.55

signal splashed(world_pos: Vector3, strength: float)

var body: Character2DIn3D = null
var pool: PoolStructure = null
var active: bool = false
var climbing: bool = false
var deep: bool = false
## True when the last step was stopped by the pool wall.
var blocked: bool = false

var _vy: float = 0.0
var _in_air: bool = false
var _last_pos: Vector3 = Vector3.ZERO
var _climb_from: Vector3 = Vector3.ZERO
var _climb_to: Vector3 = Vector3.ZERO
var _climb_t: float = 0.0
var _ripple_t: float = 0.0


func setup(p_body: Character2DIn3D) -> void:
	body = p_body


func body_height() -> float:
	return body.visual_top_height()


static func setting(key: String, fallback: float) -> float:
	return float(CharacterVisualCatalog.setting(key, fallback))


## Depth of the feet under the surface for the current pose.
func _float_depth(moving: bool) -> float:
	return body_height() * (setting("swim_depth", 0.36) if moving else setting("tread_depth", 0.56))


## The body is over a pool and low enough to be in its water (not jumping above it).
static func pool_to_enter(node: Node3D) -> PoolStructure:
	var p := PoolStructure.pool_at(node.get_tree(), node.global_position)
	if p == null:
		return null
	var y := node.global_position.y
	return p if y <= p.water_y() + 0.02 and y >= p.bottom_y() - 0.5 else null


func enter(p_pool: PoolStructure, vertical_speed: float) -> void:
	pool = p_pool
	active = true
	climbing = false
	blocked = false
	_vy = clampf(vertical_speed, -5.0, 0.0)
	_in_air = true
	_ripple_t = 0.0
	var pos := body.global_position
	deep = _water_over_floor(pos) > body_height() * 0.60
	_last_pos = pos


func leave() -> void:
	active = false
	climbing = false
	blocked = false
	pool = null


## False when the pool was removed or somebody else moved the body (teleport, new lot).
func still_valid() -> bool:
	if not (active or climbing):
		return false
	if pool == null or not is_instance_valid(pool) or not pool.is_inside_tree():
		return false
	if body.global_position.distance_to(_last_pos) > 0.35:
		return false
	return climbing or pool.has_cell_at(body.global_position.x, body.global_position.z)


func _water_over_floor(pos: Vector3) -> float:
	return pool.water_y() - pool.floor_y_at(pos.x, pos.z)


## One physics step. `wish` is the wanted horizontal velocity (m/s).
func step(delta: float, wish: Vector3) -> void:
	var from := body.global_position
	var pos := from
	var water := pool.water_y()
	blocked = false

	# Horizontal: water is heavy, and the walls are the pool outline itself.
	var flat := Vector3(body.velocity.x, 0.0, body.velocity.z).move_toward(wish, (5.0 if deep else 12.0) * delta)
	var next := pos + flat * delta
	if pool.is_clear_at(next.x, next.z, WALL_MARGIN) or not pool.is_clear_at(pos.x, pos.z, WALL_MARGIN):
		if pool.has_cell_at(next.x, next.z):
			pos.x = next.x
			pos.z = next.z
		else:
			blocked = true
	elif pool.is_clear_at(next.x, pos.z, WALL_MARGIN):
		pos.x = next.x
		blocked = absf(flat.z) > absf(flat.x)
	elif pool.is_clear_at(pos.x, next.z, WALL_MARGIN):
		pos.z = next.z
		blocked = absf(flat.x) > absf(flat.z)
	else:
		blocked = true

	# Vertical: float where it is deep, stand on the floor where it is not.
	var bottom := pool.floor_y_at(pos.x, pos.z)
	var depth := water - bottom
	deep = depth > body_height() * (0.56 if deep else 0.62)
	var moving := wish.length() > 0.2
	if pos.y > water:
		_vy -= GRAVITY * delta
		pos.y += _vy * delta
	elif deep:
		var target := maxf(water - _float_depth(moving), bottom)
		_vy += ((target - pos.y) * FLOAT_PULL - _vy * FLOAT_DRAG) * delta
		pos.y += _vy * delta
	else:
		_vy = 0.0
		pos.y = move_toward(pos.y, bottom, 3.2 * delta)
	if pos.y < bottom:
		pos.y = move_toward(pos.y, bottom, 3.2 * delta) if from.y < bottom else bottom
		_vy = maxf(_vy, 0.0)
	if _in_air and pos.y <= water:
		_in_air = false
		splash(clampf(0.35 - _vy * 0.16, 0.35, 1.0) if deep else 0.4)
	elif pos.y > water + 0.05:
		_in_air = true

	body.velocity = Vector3(pos.x - from.x, 0.0, pos.z - from.z) / maxf(delta, 0.0001)
	body.global_position = pos
	_last_pos = pos
	_animate(moving)
	_ripples(delta)


func _animate(moving: bool) -> void:
	if _in_air:
		body.play_named_animation("falling")
	elif deep:
		_play_or("swimming" if moving else "swimming_idle", moving)
	else:
		body.play_directional_animation(moving)


## Models built before ANIM-LOCO have no water clips: they keep walking or standing.
func _play_or(anim: String, moving: bool) -> void:
	if body.has_visual_animation(anim):
		body.play_named_animation(anim)
	else:
		body.play_directional_animation(moving)


## Pushes up out of the water for a moment.
func hop() -> void:
	if active and deep and not _in_air:
		_vy = 2.6


# ------------------------------------------------------------------ climbing out

## Looks for dry ground just beyond the pool edge, first towards `dir`, then all around.
## Returns Vector3.INF when there is none within reach.
func find_exit(dir: Vector3, only_forward: bool = false) -> Vector3:
	var base := Vector3(dir.x, 0.0, dir.z)
	if base.length_squared() < 0.0001:
		base = Vector3(0.0, 0.0, 1.0)
	base = base.normalized()
	for deg: float in ([0.0, 25.0, -25.0] if only_forward else [0.0, 45.0, -45.0, 90.0, -90.0, 135.0, -135.0, 180.0]):
		var d := base.rotated(Vector3.UP, deg_to_rad(deg))
		var r := 0.2
		while r <= CLIMB_REACH:
			var p := body.global_position + d * r
			if pool.is_dry_at(p.x, p.z, CLIMB_CLEAR):
				var spot := Vector3(p.x, pool.rim_y() + 0.04, p.z)
				if _is_free(spot):
					return spot
				break
			r += 0.1
	return Vector3.INF


func _is_free(spot: Vector3) -> bool:
	var shape := CapsuleShape3D.new()
	shape.radius = 0.24
	shape.height = 1.0
	var q := PhysicsShapeQueryParameters3D.new()
	q.shape = shape
	q.transform = Transform3D(Basis.IDENTITY, spot + Vector3(0.0, 0.66, 0.0))
	q.collision_mask = NpcMover.WORLD_LAYER
	q.exclude = [body.get_rid()]
	return body.get_world_3d().direct_space_state.intersect_shape(q, 1).is_empty()


func begin_climb(to: Vector3) -> void:
	climbing = true
	active = false
	_climb_from = body.global_position
	_climb_to = to
	_climb_t = 0.0
	_last_pos = _climb_from
	var dir := Vector3(to.x - _climb_from.x, 0.0, to.z - _climb_from.z)
	body.velocity = Vector3.ZERO
	if body.chibi_visual != null:
		body.chibi_visual.face_world_vector(dir)
	if body.has_visual_animation("climbing_out"):
		body.play_named_animation("climbing_out", true)
	splash(0.35)


## Returns true when the body stands on the edge.
func step_climb(delta: float) -> bool:
	_climb_t = minf(1.0, _climb_t + delta / CLIMB_SEC)
	# Up first, then over the rim.
	var up := smoothstep(0.08, 0.62, _climb_t)
	var over := smoothstep(0.34, 0.92, _climb_t)
	var p := _climb_from.lerp(_climb_to, over)
	p.y = lerpf(_climb_from.y, _climb_to.y, up)
	body.velocity = Vector3.ZERO
	body.global_position = p
	_last_pos = p
	if _climb_t < 1.0:
		return false
	leave()
	return true


# ------------------------------------------------------------------ water marks

func splash(strength: float) -> void:
	if pool == null or not is_instance_valid(pool):
		return
	var p := Vector3(body.global_position.x, pool.water_y(), body.global_position.z)
	if body.is_level_visible:
		SplashFX.splash(pool, p, strength)
	splashed.emit(p, strength)


func _ripples(delta: float) -> void:
	if _in_air or not body.is_level_visible:
		return
	var speed := Vector2(body.velocity.x, body.velocity.z).length()
	_ripple_t -= delta * (1.0 + speed)
	if _ripple_t <= 0.0:
		_ripple_t = RIPPLE_SEC * 2.0
		SplashFX.ripple(pool, Vector3(body.global_position.x, pool.water_y(), body.global_position.z), 0.55 + 0.25 * speed)
