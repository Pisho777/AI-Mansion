class_name CharacterMotor
extends RefCounted

## The one way a character body moves on its own feet (LOCO-01): the Master drives it with
## the keyboard, NpcMover with a route. It owns velocity, steps, jump and water, and says in
## `state` what the body is doing; animation and footsteps only read it.
##
## Seats, beds and the elevator place the body themselves; the owner does not call move()
## meanwhile and calls reset() when it takes over again.

enum State { IDLE, SLOW_WALKING, WALKING, RUNNING, JUMPING, FALLING, LANDING, CLIMBING, SWIMMING, FLOATING }
enum Pace { SLOW, WALK, RUN }

signal landed(speed: float)
signal jumped
signal state_changed(previous: int, current: int)

const FLOOR_ANGLE_DEG := 46.0
## Going down, the floor is followed this far. A little more than a step up.
const SNAP := 0.34
const MIN_STEP := 0.02
const STEP_CLEARANCE := 0.02
## Leaving the ground for less than this is a kerb, not a fall.
const FALL_AFTER := 0.17
const LAND_SEC := 0.22
const MOVING := 0.12
## Drawn height follows the body at this rate (1/s), so a step is climbed, not jumped.
const VISUAL_FOLLOW := 14.0
const VISUAL_MAX := 0.40

const SWIM_ENTER := 0.62
const SWIM_LEAVE := 0.56
const FLOAT_PULL := 34.0
const FLOAT_DRAG := 8.5
const MANTLE_SEC := 0.95
const MANTLE_REACH := 1.1
const RIPPLE_SEC := 1.1

var body: CharacterBody3D
var profile: LocomotionProfile
var state: int = State.IDLE
var grounded: bool = true
## Pool the body is in, null on land.
var pool: PoolStructure = null
var swimming: bool = false
## 0 = dry, 1 = water at swimming depth.
var submersion: float = 0.0
## Wall in front of a swimmer: upright instead of stretched out.
var against_wall: bool = false
var steps_climbed: int = 0

var _air_time: float = 0.0
var _land_left: float = 0.0
var _jumping: bool = false
var _jump_age: float = 0.0
var _jump_buffer: float = 0.0
var _cut: bool = false
var _was_pressed: bool = false
var _step_left: float = 0.0
var _step_y: float = 0.0
var _visual_offset: float = 0.0
var _radius: float = 0.26
var _slow: bool = false
var _restart: bool = false
var _last_pos: Vector3 = Vector3.INF
var _mantle_t: float = -1.0
var _mantle_from: Vector3
var _mantle_to: Vector3
var _ripple: float = 0.0


func setup(p_body: CharacterBody3D, p_profile: LocomotionProfile) -> void:
	body = p_body
	profile = p_profile
	body.floor_max_angle = deg_to_rad(FLOOR_ANGLE_DEG)
	body.floor_snap_length = SNAP
	body.floor_stop_on_slope = true
	# Same pace up and down a ramp: a stair is not a brake.
	body.floor_constant_speed = true
	var cs := body.get_node_or_null("CollisionShape3D") as CollisionShape3D
	if cs != null and cs.shape is CapsuleShape3D:
		_radius = (cs.shape as CapsuleShape3D).radius


## True once after each jump.
func take_restart() -> bool:
	var r := _restart
	_restart = false
	return r


## The body was placed by somebody else (seat, lot change, elevator).
func reset() -> void:
	body.velocity = Vector3.ZERO
	pool = null
	swimming = false
	submersion = 0.0
	against_wall = false
	grounded = true
	_jumping = false
	_mantle_t = -1.0
	_air_time = 0.0
	_land_left = 0.0
	_jump_buffer = 0.0
	_step_left = 0.0
	_set_visual_offset(0.0)
	_set_state(State.IDLE)


func horizontal_speed() -> float:
	return Vector2(body.velocity.x, body.velocity.z).length()


func is_in_water() -> bool:
	return pool != null


func is_airborne() -> bool:
	return state == State.JUMPING or state == State.FALLING


## One physics step. `wish` is the wanted horizontal direction; its length (0..1) scales the
## pace. `speed_override` replaces the pace speed (routes have their own). `jump` is the
## state of the key, not an event: the motor finds the press and the release.
func move(delta: float, wish: Vector3, pace: int = Pace.WALK, jump: bool = false, speed_override: float = -1.0) -> void:
	var pressed := jump and not _was_pressed
	_was_pressed = jump
	wish.y = 0.0
	wish = wish.limit_length(1.0)
	if _last_pos != Vector3.INF and body.global_position.distance_to(_last_pos) > 0.6:
		reset()
	if _mantle_t >= 0.0:
		_step_mantle(delta)
	else:
		_slow = pace == Pace.SLOW if speed_override < 0.0 else speed_override < (profile.slow_speed + profile.walk_speed) * 0.5
		_step(delta, wish, pace, jump, pressed, speed_override)
	_last_pos = body.global_position


func _step(delta: float, wish: Vector3, pace: int, jump: bool, pressed: bool, speed_override: float) -> void:
	_update_water()
	_jump_buffer = profile.jump_buffer if pressed else maxf(0.0, _jump_buffer - delta)
	_land_left = maxf(0.0, _land_left - delta)
	if swimming:
		_swim(delta, wish, pace, speed_override)
		return
	_ground_or_air(delta, wish, pace, jump, speed_override)


# ---------------------------------------------------------------- land

func _ground_or_air(delta: float, wish: Vector3, pace: int, jump: bool, speed_override: float) -> void:
	var top := speed_override if speed_override >= 0.0 else profile.speed_for(pace)
	top *= lerpf(1.0, profile.wade_factor, submersion)
	var flat := approach(Vector3(body.velocity.x, 0.0, body.velocity.z), wish * top, delta, grounded, profile)

	if profile.can_jump and _jump_buffer > 0.0 and not _jumping and (grounded or _air_time <= profile.coyote_time) and submersion < 0.7:
		_jump_buffer = 0.0
		_jumping = true
		_jump_age = 0.0
		_cut = false
		_step_left = 0.0
		grounded = false
		body.velocity.y = sqrt(2.0 * profile.gravity_up * profile.jump_height)
		_restart = true
		jumped.emit()

	var vy := body.velocity.y
	if _jumping:
		_jump_age += delta
		# Letting go cuts the rise: the height is the time the key is held, up to the limit.
		if not jump and not _cut and vy > profile.jump_cut_speed and _jump_age >= profile.jump_min_hold:
			vy = profile.jump_cut_speed
			_cut = true
	if grounded and not _jumping:
		vy = 0.0
	else:
		# Half of the gravity before and half after the move: same height at any frame rate.
		vy = maxf(vy - _gravity(vy) * delta * 0.5, -profile.max_fall_speed)

	var stepping := _step_left > 0.0 and flat.length_squared() > 0.0025
	if not stepping:
		_step_left = 0.0
	body.floor_snap_length = 0.0 if _jumping or stepping else SNAP
	body.velocity = Vector3(flat.x, 0.0 if stepping else vy, flat.z)
	var from := body.global_position
	var fall_speed := -vy
	body.move_and_slide()

	var on_floor := body.is_on_floor()
	if _blocked_by_step(flat) and not _jumping and (grounded or stepping) and _step_up(flat, delta):
		stepping = true
		on_floor = true
	elif stepping:
		_step_left -= Vector2(body.global_position.x - from.x, body.global_position.z - from.z).length()
		if on_floor and body.global_position.y >= _step_y - 0.03:
			_step_left = 0.0
		elif _step_left <= 0.0:
			_step_left = 0.0
		on_floor = true
	elif not on_floor and grounded and not _jumping:
		on_floor = _follow_floor_down()

	if on_floor and (not _jumping or body.velocity.y <= 0.01):
		if not grounded and (_jumping or _air_time > FALL_AFTER):
			_land_left = LAND_SEC if fall_speed > 2.0 else 0.0
			landed.emit(fall_speed)
		grounded = true
		_jumping = false
		_air_time = 0.0
		if not stepping:
			body.velocity.y = 0.0
	else:
		grounded = false
		_air_time += delta
		if not stepping:
			body.velocity.y = maxf(body.velocity.y - _gravity(body.velocity.y) * delta * 0.5, -profile.max_fall_speed)

	# Steps up and kerbs down move the body at once; the drawn figure follows.
	var rose := body.global_position.y - from.y
	var ramp := flat.length() * delta * 1.1 + 0.005
	if grounded and absf(rose) > ramp:
		_visual_offset -= rose
	_set_visual_offset(lerpf(_visual_offset, 0.0, 1.0 - exp(-VISUAL_FOLLOW * delta)))
	_set_state(_land_state())


func _gravity(vy: float) -> float:
	return profile.gravity_up if vy > 0.0 else profile.gravity_down


## Velocity after `delta`, going from `current` towards `target`. Along the wanted direction
## it accelerates or slows down; across it the old speed dies by `turn_grip`.
static func approach(current: Vector3, target: Vector3, delta: float, on_ground: bool, p: LocomotionProfile) -> Vector3:
	var want := target.length()
	if want < 0.001:
		return current.move_toward(Vector3.ZERO, (p.ground_decel if on_ground else p.air_decel) * delta)
	var dir := target / want
	var along := current.dot(dir)
	var across := current - dir * along
	if not on_ground:
		# In the air the old momentum stays: the keys only bend it.
		return current.move_toward(target, p.air_accel * delta)
	var before := current.length()
	if along < 0.0:
		along = minf(0.0, along + p.ground_decel * delta) if along < -0.001 else 0.0
	elif along < want:
		var rate := p.ground_accel if along < p.walk_speed else p.run_accel
		along = minf(want, along + rate * delta)
	else:
		along = maxf(want, along - p.pace_decel * delta)
	across = across.move_toward(Vector3.ZERO, p.turn_grip * delta)
	# Turning never makes the body faster than it was or than it wants to be.
	return (dir * along + across).limit_length(maxf(want, before))


func _land_state() -> int:
	if not grounded:
		if _jumping and body.velocity.y > 0.0:
			return State.JUMPING
		if _jumping or _air_time > FALL_AFTER:
			return State.FALLING
	var spd := horizontal_speed()
	if _land_left > 0.0 and spd < profile.walk_speed * 0.6:
		return State.LANDING
	if spd < MOVING:
		return State.IDLE
	if _slow and spd < (profile.slow_speed + profile.walk_speed) * 0.5:
		return State.SLOW_WALKING
	if spd < (profile.walk_speed + profile.run_speed) * 0.5:
		return State.WALKING
	return State.RUNNING


func _set_state(s: int) -> void:
	if s == state:
		return
	var prev := state
	state = s
	state_changed.emit(prev, s)


# ---------------------------------------------------------------- steps

## Something steep stopped the body in the direction it was going.
func _blocked_by_step(flat: Vector3) -> bool:
	if flat.length_squared() < 0.0025 or not body.is_on_wall():
		return false
	var dir := flat.normalized()
	for i in range(body.get_slide_collision_count()):
		var n := body.get_slide_collision(i).get_normal()
		if n.y < cos(body.floor_max_angle) and Vector3(n.x, 0.0, n.z).normalized().dot(dir) < -0.35:
			return true
	return false


## Lifts the body onto a low obstacle: only when there is a flat top within `step_height`,
## room for the whole capsule above and on it, and it is really in the way.
func _step_up(flat: Vector3, delta: float) -> bool:
	var dir := flat.normalized()
	var from := body.global_transform
	var feet := from.origin.y
	# The top, looked for just behind what the body touched, then past its front.
	var top := -INF
	for i in range(body.get_slide_collision_count()):
		var c := body.get_slide_collision(i)
		var n := c.get_normal()
		if n.y >= cos(body.floor_max_angle) or n.dot(dir) > -0.2:
			continue
		var p := c.get_position() - Vector3(n.x, 0.0, n.z).normalized() * 0.03
		top = maxf(top, _floor_under(Vector3(p.x, feet, p.z)))
	if top - feet < MIN_STEP:
		top = _floor_under(from.origin + dir * (_radius + 0.06))
	var rise := top - feet
	if rise < MIN_STEP or rise > profile.step_height:
		return false
	var lift := Vector3.UP * (rise + STEP_CLEARANCE)
	if body.test_move(from, lift):
		return false
	var above := from.translated(lift)
	# The capsule must fit with its centre over the top, not only its nose. Its round bottom
	# reaches a low edge later than a high one.
	var to_edge := sqrt(maxf(0.0, _radius * _radius - pow(maxf(0.0, _radius - rise), 2.0)))
	if body.test_move(above, dir * (to_edge + 0.03)):
		return false
	var ahead := flat * delta
	body.global_position = above.origin + ahead
	body.velocity = Vector3(flat.x, 0.0, flat.z)
	_step_y = top
	_step_left = to_edge + 0.08
	steps_climbed += 1
	return true


## Running down a stair: the round bottom touches only the edge of the tread, too steep to
## count as floor, but there is a floor right under the feet. Stay on it instead of flying.
func _follow_floor_down() -> bool:
	var p := body.global_position
	var q := PhysicsRayQueryParameters3D.create(p + Vector3.UP * 0.10, p + Vector3.DOWN * SNAP, body.collision_mask, [body.get_rid()])
	var hit := body.get_world_3d().direct_space_state.intersect_ray(q)
	if hit.is_empty() or (hit["normal"] as Vector3).y < cos(body.floor_max_angle):
		return false
	var gap := p.y - (hit["position"] as Vector3).y
	if gap > 0.001:
		body.move_and_collide(Vector3.DOWN * gap)
	return true


## Height of a walkable floor at `p` no higher than one step above it, or -INF.
func _floor_under(p: Vector3) -> float:
	var q := PhysicsRayQueryParameters3D.create(
		p + Vector3.UP * (profile.step_height + 0.06), p + Vector3.DOWN * 0.05, body.collision_mask, [body.get_rid()])
	var hit := body.get_world_3d().direct_space_state.intersect_ray(q)
	if hit.is_empty() or (hit["normal"] as Vector3).y < cos(body.floor_max_angle) or hit["collider"] is CharacterBody3D:
		return -INF
	return (hit["position"] as Vector3).y


func _set_visual_offset(v: float) -> void:
	_visual_offset = clampf(v, -VISUAL_MAX, VISUAL_MAX)
	if absf(_visual_offset) < 0.002:
		_visual_offset = 0.0
	if body is Character2DIn3D:
		(body as Character2DIn3D).set_visual_lift(_visual_offset)


# ---------------------------------------------------------------- water

func _height() -> float:
	return (body as Character2DIn3D).visual_top_height() if body is Character2DIn3D else 1.25


## Feet this deep under the surface, in the pose of the moment.
func float_depth(stretched: bool) -> float:
	return _height() * float(CharacterVisualCatalog.setting("swim_depth" if stretched else "tread_depth", 0.36 if stretched else 0.56))


func _update_water() -> void:
	var pos := body.global_position
	var was := pool
	if pool == null or not is_instance_valid(pool) or not pool.is_inside_tree() or not pool.has_cell_at(pos.x, pos.z):
		pool = PoolStructure.pool_at(body.get_tree(), pos)
	if pool != null and (pos.y > pool.water_y() + 0.02 or pos.y < pool.bottom_y() - 0.5):
		pool = null
	if pool == null:
		swimming = false
		submersion = 0.0
		against_wall = false
		return
	var h := _height()
	var deep := pool.water_y() - pool.floor_y_at(pos.x, pos.z)
	submersion = clampf((pool.water_y() - pos.y) / (h * SWIM_ENTER), 0.0, 1.0)
	if was == null and pos.y < pool.water_y() - 0.02:
		_splash(clampf(0.30 - body.velocity.y * 0.14, 0.2, 1.0))
	var before := swimming
	swimming = deep > h * (SWIM_LEAVE if swimming else SWIM_ENTER) and (swimming or pool.water_y() - pos.y > h * 0.30)
	if swimming and not before:
		_jumping = false
		_step_left = 0.0


func _swim(delta: float, wish: Vector3, pace: int, speed_override: float) -> void:
	var water := pool.water_y()
	if _jump_buffer > 0.0 and profile.can_jump and try_mantle(wish):
		_jump_buffer = 0.0
		return
	var top := speed_override if speed_override >= 0.0 else profile.swim_speed_for(pace)
	var flat := Vector3(body.velocity.x, 0.0, body.velocity.z)
	var target := wish * top
	# Water: slow to start, glides when one stops kicking.
	flat = flat.move_toward(target, (profile.swim_accel if target.length_squared() > 0.0001 else profile.swim_drag) * delta)
	var pos := body.global_position
	var heading := flat.normalized() if flat.length() > 0.2 else Vector3.ZERO
	var nose := pos + heading * (_height() * 0.5)
	against_wall = heading != Vector3.ZERO and not pool.has_cell_at(nose.x, nose.z)
	var stretched := flat.length() > 0.25 and not against_wall
	var goal := maxf(water - float_depth(stretched), pool.floor_y_at(pos.x, pos.z) + 0.01)
	var vy := body.velocity.y
	vy += ((goal - pos.y) * FLOAT_PULL - vy * FLOAT_DRAG) * delta
	body.floor_snap_length = 0.0
	body.velocity = Vector3(flat.x, clampf(vy, -4.0, 3.0), flat.z)
	body.move_and_slide()
	# The underwater stair is found by the feet like any other.
	if _blocked_by_step(flat):
		_step_up(flat, delta)
		_step_left = 0.0
	grounded = true
	_air_time = 0.0
	_set_visual_offset(lerpf(_visual_offset, 0.0, 1.0 - exp(-VISUAL_FOLLOW * delta)))
	_ripples(delta)
	_set_state(State.SWIMMING if stretched else State.FLOATING)


## Pulls the body out over the edge in front of it. False when there is no dry, free place.
func try_mantle(wish: Vector3) -> bool:
	if pool == null or not swimming:
		return false
	var base := wish if wish.length_squared() > 0.01 else Vector3(body.velocity.x, 0.0, body.velocity.z)
	if base.length_squared() < 0.01 and body is Character2DIn3D and (body as Character2DIn3D).chibi_visual != null:
		var yaw := (body as Character2DIn3D).chibi_visual.get_target_yaw()
		base = Vector3(sin(yaw), 0.0, cos(yaw))
	if base.length_squared() < 0.0001:
		return false
	base = base.normalized()
	for deg: float in [0.0, 30.0, -30.0]:
		var d := base.rotated(Vector3.UP, deg_to_rad(deg))
		var r := 0.3
		while r <= MANTLE_REACH:
			var p := body.global_position + d * r
			r += 0.1
			if pool.has_cell_at(p.x, p.z) or pool.has_cell_at(p.x - d.x * 0.2, p.z - d.z * 0.2):
				continue
			var spot := _dry_spot(p)
			if spot != Vector3.INF:
				_mantle_from = body.global_position
				_mantle_to = spot
				_mantle_t = 0.0
				body.velocity = Vector3.ZERO
				if body is Character2DIn3D and (body as Character2DIn3D).chibi_visual != null:
					(body as Character2DIn3D).chibi_visual.face_world_vector(d)
				_set_state(State.CLIMBING)
				_splash(0.3)
				return true
			break
	return false


## Floor at the height of the rim with room for the body, or INF.
func _dry_spot(p: Vector3) -> Vector3:
	var rim := pool.rim_y()
	var q := PhysicsRayQueryParameters3D.create(Vector3(p.x, rim + 0.6, p.z), Vector3(p.x, rim - 0.2, p.z), body.collision_mask, [body.get_rid()])
	var space := body.get_world_3d().direct_space_state
	var hit := space.intersect_ray(q)
	if hit.is_empty() or (hit["normal"] as Vector3).y < 0.7 or (hit["position"] as Vector3).y > rim + 0.15:
		return Vector3.INF
	var spot: Vector3 = hit["position"] + Vector3(0.0, 0.03, 0.0)
	var at := Transform3D(body.global_basis, spot + Vector3(0.0, 0.05, 0.0))
	return Vector3.INF if body.test_move(at, Vector3(0.0, 0.01, 0.0)) else spot


## A pull-up that takes its time: first up along the wall, then over it.
func _step_mantle(delta: float) -> void:
	_mantle_t = minf(1.0, _mantle_t + delta / MANTLE_SEC)
	var up := smoothstep(0.08, 0.62, _mantle_t)
	var over := smoothstep(0.36, 0.94, _mantle_t)
	var p := _mantle_from.lerp(_mantle_to, over)
	p.y = lerpf(_mantle_from.y, _mantle_to.y, up)
	body.global_position = p
	body.velocity = Vector3.ZERO
	if _mantle_t >= 1.0:
		_mantle_t = -1.0
		pool = null
		swimming = false
		submersion = 0.0
		grounded = true
		_set_state(State.IDLE)


func _seen() -> bool:
	return not (body is Character2DIn3D) or (body as Character2DIn3D).is_level_visible


func _splash(strength: float) -> void:
	if pool != null and _seen():
		SplashFX.splash(pool, Vector3(body.global_position.x, pool.water_y(), body.global_position.z), strength)


func _ripples(delta: float) -> void:
	if not _seen():
		return
	var spd := horizontal_speed()
	_ripple -= delta * (1.0 + spd)
	if _ripple <= 0.0:
		_ripple = RIPPLE_SEC
		SplashFX.ripple(pool, Vector3(body.global_position.x, pool.water_y(), body.global_position.z), 0.55 + 0.25 * spd)
