class_name NpcMover
extends RefCounted

## Walks one NPC along a NpcPathPlanner route (NPC-NAV-01): steers around people and pets,
## rides the elevator, notices when it makes no progress, tries another route and finally
## reports STUCK so that the owner can teleport the NPC to its destination.

enum Result { MOVING, ARRIVED, STUCK }
enum Ride { NONE, WAIT, BOARD, RIDE, EXIT }

## NPC bodies live on their own physics layer: they collide with the world and with the
## Master, never with each other, so a group can not wedge itself in a doorway or a stair.
const NPC_LAYER := 1 << 5 # layer 6
const WORLD_LAYER := 1
## Pool edges stop who walks (NPCs, pets), never who swims (ANIM-LOCO).
const NPC_MASK := WORLD_LAYER | PoolStructure.GUARD_LAYER | PoolStructure.POOL_LAYER
## Braking before the end of the route (m/s²) and the pace it is reached with.
const BRAKE := 4.0
const ARRIVE_SPEED := 0.45

const AVOID_RADIUS := 1.25
const PERSONAL_SPACE := 0.38
const FOLLOW_DIST := 0.8
const SIDESTEP_AFTER := 0.45
const REPLAN_AFTER := 1.3
const STUCK_AFTER := 2.2
const MAX_REPLANS := 2
const MAX_DETOURS := 6
const DETOUR_FORWARD := 1.3
const TRAVEL_SLACK := 2.5
const TRAVEL_MARGIN_SEC := 10.0
const RIDE_WAIT_SEC := 30.0
const RIDE_STEP_SEC := 6.0
const RIDE_TRAVEL_SEC := 40.0

const WAIT_SPOTS := [
	Vector2(-0.8, 0.1), Vector2(0.8, 0.1), Vector2(-0.8, 0.8), Vector2(0.8, 0.8), Vector2(0.0, 0.9),
]
const CABIN_SLOTS := [
	Vector2(-0.6, -0.6), Vector2(0.6, -0.6), Vector2(-0.6, 0.25), Vector2(0.6, 0.25),
]

static var _actors: Array[Dictionary] = []
static var _actors_frame: int = -1

var body: Character2DIn3D = null
## Same legs as the Master: acceleration, steps, floor and water (LOCO-01).
var motor := CharacterMotor.new()
var waypoints: Array[Vector3] = []
var index: int = 0
var final_radius: float = 0.45
var replans: int = 0
var _detours: int = 0

var _speed: float = 1.75
var _seg_start: Vector3 = Vector3.ZERO
var _best_left: float = INF
var _stall: float = 0.0
var _time_left: float = INF
var _wall_normal: Vector3 = Vector3.ZERO
var _tangent_time: float = 0.0
var _tangent_sign: float = 1.0
var _avoiding: bool = false

var _ride: int = Ride.NONE
var _ride_time: float = 0.0
var _elevator: ElevatorSystem = null


func setup(p_body: Character2DIn3D) -> void:
	body = p_body
	if body != null:
		motor.setup(body, LocomotionProfile.for_npc())


static func apply_collision_layers(npc: CollisionObject3D) -> void:
	npc.collision_layer = NPC_LAYER
	npc.collision_mask = NPC_MASK
	if npc is CharacterBody3D:
		# Nothing carries an NPC but the elevator, which moves its passengers itself. Otherwise
		# an NPC and the Master overlapping could push each other up as moving platforms.
		(npc as CharacterBody3D).platform_floor_layers = 0


## `points` is kept by reference: clearing it ends the walk.
func start(points: Array[Vector3], speed: float, p_final_radius: float) -> void:
	cancel()
	waypoints = points
	index = 0
	final_radius = p_final_radius
	replans = 0
	_detours = 0
	_speed = maxf(speed, 0.1)
	_seg_start = body.global_position
	_time_left = travel_budget(points)
	_reset_progress()


func cancel() -> void:
	if _elevator != null and is_instance_valid(_elevator):
		_elevator.npc_cancel_ride(body)
	_elevator = null
	_ride = Ride.NONE
	_face_freely()


func _face_freely() -> void:
	if body != null and is_instance_valid(body) and body.chibi_visual != null:
		body.chibi_visual.steer_dir = Vector3.ZERO


func is_riding() -> bool:
	return _ride != Ride.NONE


func travel_budget(points: Array[Vector3]) -> float:
	return NpcPathPlanner.route_length(body.global_position, points) / _speed * TRAVEL_SLACK + TRAVEL_MARGIN_SEC


func time_left() -> float:
	return _time_left


func _reset_progress() -> void:
	_best_left = INF
	_stall = 0.0
	_tangent_time = 0.0
	_wall_normal = Vector3.ZERO


func step(delta: float) -> int:
	if _ride != Ride.NONE:
		return _step_ride(delta)
	_time_left -= delta
	if _time_left <= 0.0:
		_halt()
		return Result.STUCK

	while index < waypoints.size() and _reached(index):
		if index + 1 < waypoints.size() and NpcPathPlanner.is_elevator_segment(waypoints[index], waypoints[index + 1]):
			if _take_stairs_instead() or _begin_ride():
				return Result.MOVING
			return _replan(false)
		_seg_start = waypoints[index]
		index += 1
		_best_left = INF
		_stall = 0.0
	if index >= waypoints.size():
		_halt()
		return Result.ARRIVED

	_walk_towards(waypoints[index], delta, _on_stair_segment())

	var left := _flat(waypoints[index] - body.global_position).length()
	if left < _best_left - 0.08:
		_best_left = left
		_stall = 0.0
		return Result.MOVING
	_stall += delta
	if _stall >= SIDESTEP_AFTER and index == waypoints.size() - 1 and left <= 1.0 and _destination_taken():
		_halt()
		return Result.ARRIVED
	if _stall >= SIDESTEP_AFTER and _detours < MAX_DETOURS and _wall_normal != Vector3.ZERO and not _on_stair_segment() and _detour():
		_detours += 1
		return Result.MOVING
	if _stall >= REPLAN_AFTER and replans < MAX_REPLANS:
		replans += 1
		var pts := _route_to_end(true)
		if not pts.is_empty():
			_adopt(pts)
			return Result.MOVING
	if _stall >= STUCK_AFTER:
		_halt()
		return Result.STUCK
	return Result.MOVING


func _reached(i: int) -> bool:
	var wp := waypoints[i]
	var pos := body.global_position
	if absf(wp.y - pos.y) > 0.9:
		return false
	var off := _flat(wp - pos)
	var dist := off.length()
	if i == waypoints.size() - 1:
		return dist <= final_radius
	if NpcPathPlanner.is_elevator_segment(wp, waypoints[i + 1]):
		return dist <= 1.3
	if NpcPathPlanner.is_stair_segment(wp, waypoints[i + 1]):
		return dist <= 0.2
	if dist <= (0.55 if _avoiding else 0.22):
		return true
	# Pushed past the corner while walking around somebody.
	return dist <= 0.7 and off.dot(_flat(wp - _seg_start)) < 0.0


## Somebody already stands on the last point: stopping beside them is close enough.
func _destination_taken() -> bool:
	var dest := waypoints[waypoints.size() - 1]
	for a in actors(body.get_tree()):
		var rel: Vector3 = (a["pos"] as Vector3) - dest
		if int(a["id"]) != body.get_instance_id() and absf(rel.y) <= 0.9 and _flat(rel).length() <= 0.6:
			return true
	return false


func _on_stair_segment() -> bool:
	return index > 0 and NpcPathPlanner.is_stair_segment(_seg_start, waypoints[index])


# ---------------------------------------------------------------- walking

static func _flat(v: Vector3) -> Vector3:
	return Vector3(v.x, 0.0, v.z)


func _halt() -> void:
	body.velocity.x = 0.0
	body.velocity.z = 0.0
	_face_freely()


func _walk_towards(target: Vector3, delta: float, on_stair: bool) -> void:
	var to := _flat(target - body.global_position)
	if to.length_squared() <= 0.0004:
		motor.move(delta, Vector3.ZERO)
		return
	var want := to.normalized()
	var dir := want
	_tangent_time = maxf(0.0, _tangent_time - delta)
	if _stall >= SIDESTEP_AFTER and _tangent_time <= 0.0 and _wall_normal != Vector3.ZERO:
		# Blocked by an object: slide along it, then try the other side.
		var along := Vector3(-_wall_normal.z, 0.0, _wall_normal.x).dot(want)
		_tangent_sign = signf(along) if _stall < 0.8 and absf(along) > 0.05 else -_tangent_sign
		_tangent_time = 0.35
	if _tangent_time > 0.0 and _wall_normal != Vector3.ZERO:
		var tangent := Vector3(-_wall_normal.z, 0.0, _wall_normal.x) * _tangent_sign
		dir = (want * 0.25 + tangent).normalized()

	var steer := avoidance(body, dir, _speed, on_stair)
	_avoiding = bool(steer["avoiding"])
	dir = steer["dir"]
	var speed := _speed * float(steer["speed"])
	if index >= waypoints.size() - 1 or _ride != Ride.NONE:
		# Slows down for the end of the walk instead of stopping dead on it.
		var left := maxf(0.0, to.length() - (final_radius if _ride == Ride.NONE else 0.15))
		speed = minf(speed, maxf(ARRIVE_SPEED, sqrt(2.0 * BRAKE * left)))
	speed = minf(speed, to.length() / maxf(delta, 0.001))
	body.facing = MaidAutonomousLife._vector_to_8dir(Vector2(dir.x, dir.z))
	motor.move(delta, dir, CharacterMotor.Pace.WALK, false, speed)
	LocomotionAnimator.apply(body, motor, dir)
	for i in range(body.get_slide_collision_count()):
		var n := body.get_slide_collision(i).get_normal()
		if absf(n.y) < 0.5:
			_wall_normal = _flat(n).normalized()
			break


## Everybody who takes up floor space, sampled once per physics frame.
static func actors(tree: SceneTree) -> Array[Dictionary]:
	var frame := Engine.get_physics_frames()
	if frame == _actors_frame:
		return _actors
	_actors_frame = frame
	_actors = []
	for grp in ["master_player", "ai_agents", "ambient_npcs", "mansion_pets"]:
		for raw in tree.get_nodes_in_group(grp):
			var n := raw as Node3D
			if n == null or not n.is_visible_in_tree():
				continue
			var vel := (n as CharacterBody3D).velocity if n is CharacterBody3D else Vector3.ZERO
			_actors.append({"id": n.get_instance_id(), "pos": n.global_position, "vel": _flat(vel)})
	return _actors


## Adjusts a walking direction to go around people and pets: each one keeps to its right in
## a head-on meeting, follows at a distance, and on stairs only slows down (lanes do the rest).
static func avoidance(npc: CharacterBody3D, dir: Vector3, speed: float, on_stair: bool) -> Dictionary:
	var right := dir.cross(Vector3.UP)
	var push := Vector3.ZERO
	var factor := 1.0
	var avoiding := false
	var me := npc.get_instance_id()
	for a in actors(npc.get_tree()):
		if int(a["id"]) == me:
			continue
		var rel: Vector3 = (a["pos"] as Vector3) - npc.global_position
		if absf(rel.y) > 0.9:
			continue
		rel.y = 0.0
		var dist := rel.length()
		if dist >= AVOID_RADIUS:
			continue
		var ahead := rel.dot(dir)
		var side := rel.dot(right)
		var same_way := (a["vel"] as Vector3).dot(dir) > speed * 0.3
		if ahead > 0.1 and same_way:
			if absf(side) < 0.4 and dist < FOLLOW_DIST:
				factor = minf(factor, clampf(dist / FOLLOW_DIST, 0.4, 1.0))
				avoiding = true
		elif ahead > 0.0 and absf(side) < 0.65 and not on_stair:
			var turn := 1.0 if absf(side) < 0.15 else -signf(side)
			push += right * turn * (1.0 - dist / AVOID_RADIUS) * 1.4
			avoiding = true
		if dist < PERSONAL_SPACE and not on_stair:
			var away := -rel / dist if dist > 0.02 else right * (1.0 if me % 2 == 0 else -1.0)
			push += away * (1.0 - dist / PERSONAL_SPACE)
			avoiding = true
	var out := dir + push.limit_length(1.2)
	out = out.normalized() if out.length_squared() > 0.04 else right
	return {"dir": out, "speed": factor, "avoiding": avoiding}


# ---------------------------------------------------------------- other routes

## An object that the navigation mesh does not know about is in the way: adds two points that
## pass beside it, on the side that needs the smallest step.
func _detour() -> bool:
	var pos := body.global_position
	var want := _flat(waypoints[index] - pos).normalized()
	var right := want.cross(Vector3.UP)
	var from := body.global_transform.translated(Vector3(0.0, 0.1, 0.0))
	for d: float in [0.4, 0.7, 1.0, 1.4, 1.8, 2.3]:
		for s: float in [1.0, -1.0]:
			var aside := right * d * s
			var ahead := aside + want * DETOUR_FORWARD
			if body.test_move(from, aside) or body.test_move(from.translated(aside), want * DETOUR_FORWARD):
				continue
			if not _is_walkable(pos + aside) or not _is_walkable(pos + ahead):
				continue
			# Points beside the object are behind us once it is passed.
			var next := index
			while next < waypoints.size() - 1 and (waypoints[next] - pos).dot(want) < DETOUR_FORWARD \
					and _flat(waypoints[next] - pos).length() < 2.5 and absf(waypoints[next + 1].y - waypoints[next].y) < 1.5:
				next += 1
			var rest := waypoints.slice(next)
			var points: Array[Vector3] = [pos + aside, pos + ahead]
			points.append_array(rest)
			waypoints.assign(points)
			index = 0
			_seg_start = pos
			_reset_progress()
			return true
	return false


func _is_walkable(p: Vector3) -> bool:
	var q := NavigationServer3D.map_get_closest_point(body.get_world_3d().navigation_map, p)
	return _flat(q - p).length() <= 0.15 and absf(q.y - p.y) <= 0.6


func _route_to_end(allow_elevator: bool) -> Array[Vector3]:
	if waypoints.is_empty() or not body.is_inside_tree():
		return []
	return NpcPathPlanner.plan(body.get_tree(), body.get_world_3d().navigation_map, body.global_position, waypoints[waypoints.size() - 1], allow_elevator)


## Replaces the route in place, because the owner holds the same array.
func _adopt(pts: Array[Vector3]) -> void:
	waypoints.assign(pts)
	index = 0
	_seg_start = body.global_position
	_time_left = travel_budget(waypoints)
	_reset_progress()


func _replan(allow_elevator: bool) -> int:
	cancel()
	replans += 1
	var pts: Array[Vector3] = []
	if replans <= MAX_REPLANS + 1:
		pts = _route_to_end(allow_elevator)
	if pts.is_empty():
		_halt()
		return Result.STUCK
	_adopt(pts)
	return Result.MOVING


# ---------------------------------------------------------------- elevator

## More people waiting than fit in the cabin: walk, when there is a stair route.
func _take_stairs_instead() -> bool:
	var lift := NpcPathPlanner.elevator_near(body.get_tree(), waypoints[index])
	if lift == null or lift.npc_queue_size() < NpcPathPlanner.ELEVATOR_CROWD:
		return false
	var pts := _route_to_end(false)
	if pts.is_empty():
		return false
	_adopt(pts)
	return true


func _begin_ride() -> bool:
	var a := waypoints[index]
	var b := waypoints[index + 1]
	_elevator = NpcPathPlanner.elevator_near(body.get_tree(), a)
	if _elevator == null:
		return false
	if not _elevator.npc_request_ride(body, WorldLevels.storey_for_height(a.y), WorldLevels.storey_for_height(b.y)):
		_elevator = null
		return false
	_set_ride(Ride.WAIT)
	return true


func _set_ride(phase: int) -> void:
	_ride = phase
	_ride_time = 0.0
	_reset_progress()


func _stand(look: Vector3) -> void:
	_halt()
	if not body.current_anim_id.begins_with("idle"):
		body.play_directional_animation(false)
	if body.chibi_visual != null:
		body.chibi_visual.face_world_vector(look)


## Walks to a spot around the shaft; true once there.
func _go_to(spot: Vector3, delta: float) -> bool:
	if _flat(spot - body.global_position).length() <= 0.15:
		return true
	_walk_towards(spot, delta, true)
	return false


func _shaft_point(side: float, front: float) -> Vector3:
	var d := _elevator.door_dir
	var c := _elevator.shaft_center_xz
	return Vector3(c.x, body.global_position.y, c.y) + d.cross(Vector3.UP) * side + d * front


func _step_ride(delta: float) -> int:
	if _elevator == null or not is_instance_valid(_elevator):
		return _replan(false)
	_ride_time += delta
	var door := _elevator.door_dir
	var rel := body.global_position - _shaft_point(0.0, 0.0)
	var front := rel.dot(door)
	match _ride:
		Ride.WAIT:
			if _elevator.npc_try_board(body):
				_set_ride(Ride.BOARD)
				return Result.MOVING
			if _ride_time > RIDE_WAIT_SEC:
				return _replan(false)
			var spot: Vector2 = WAIT_SPOTS[_elevator.npc_wait_index(body) % WAIT_SPOTS.size()]
			if _go_to(_shaft_point(spot.x, spot.y + NpcPathPlanner.LANDING_DIST), delta):
				_stand(-door)
				motor.move(delta, Vector3.ZERO)
		Ride.BOARD:
			# Through the middle of the door first, then to the slot.
			var slot: Vector2 = CABIN_SLOTS[_elevator.npc_slot(body) % CABIN_SLOTS.size()]
			var goal := _shaft_point(slot.x, slot.y)
			if front > 2.0:
				goal = _shaft_point(0.0, 1.7)
			elif front > 0.9:
				goal = _shaft_point(0.0, 0.6)
			if _go_to(goal, delta) and front <= 0.9:
				_stand(door)
				_elevator.npc_boarded(body)
				_set_ride(Ride.RIDE)
			elif _ride_time > RIDE_STEP_SEC:
				return _replan(false)
		Ride.RIDE:
			_stand(door)
			body.velocity.y = 0.0
			if _elevator.npc_can_leave(body):
				_elevator.npc_leaving(body)
				_set_ride(Ride.EXIT)
			elif _ride_time > RIDE_TRAVEL_SEC:
				cancel()
				return Result.STUCK
		Ride.EXIT:
			if front > 2.0:
				cancel()
				index += 2
				_seg_start = body.global_position
				_time_left = travel_budget(waypoints.slice(index))
				_reset_progress()
				return Result.MOVING
			if _ride_time > RIDE_STEP_SEC:
				cancel()
				return Result.STUCK
			var centred := absf(rel.dot(door.cross(Vector3.UP))) <= 0.5
			_go_to(_shaft_point(0.0, 2.3 if centred or front > 1.0 else 0.7), delta)
	return Result.MOVING


# ---------------------------------------------------------------- teleport

## A placement may free somebody wedged behind furniture. It never stands in for a stair,
## the elevator or the way in and out of a pool: those are walked, or not done at all.
static func may_teleport(npc: CharacterBody3D, dest: Vector3) -> bool:
	if not dest.is_finite() or not npc.is_inside_tree():
		return false
	var pos := npc.global_position
	if absf(dest.y - pos.y) > 1.0 or not NpcPathPlanner.stair_at(pos).is_empty():
		return false
	return PoolStructure.pool_at(npc.get_tree(), pos) == null and PoolStructure.pool_at(npc.get_tree(), dest) == null


## Last resort: places the NPC at (or right beside) `dest`, on clear floor and not on top of
## somebody else. `is_free` is called with a floor position.
static func teleport_near(npc: CharacterBody3D, dest: Vector3, is_free: Callable) -> bool:
	if not may_teleport(npc, dest):
		return false
	var map := npc.get_world_3d().navigation_map
	var has_nav := map.is_valid() and NavigationServer3D.map_get_iteration_id(map) > 0
	var candidates: Array[Vector3] = [dest]
	for r: float in [0.6, 1.0, 1.5, 2.1, 2.8]:
		for k in range(8):
			candidates.append(dest + Vector3(r, 0.0, 0.0).rotated(Vector3.UP, TAU * float(k) / 8.0))
	for c in candidates:
		var p := c
		if has_nav:
			p = NavigationServer3D.map_get_closest_point(map, c)
			if _flat(p - c).length() > 0.5 or absf(p.y - dest.y) > 1.0:
				continue
		p = _drop_to_floor(npc, p)
		if not bool(is_free.call(p)):
			continue
		npc.velocity = Vector3.ZERO
		npc.global_position = p
		npc.reset_physics_interpolation()
		return true
	return false


static func _drop_to_floor(npc: CharacterBody3D, p: Vector3) -> Vector3:
	var q := PhysicsRayQueryParameters3D.create(p + Vector3(0.0, 0.5, 0.0), p - Vector3(0.0, 1.2, 0.0), NPC_MASK, [npc.get_rid()])
	var hit := npc.get_world_3d().direct_space_state.intersect_ray(q)
	return p if hit.is_empty() else Vector3(p.x, (hit["position"] as Vector3).y + 0.01, p.z)
