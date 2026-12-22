class_name MaidAutonomousLife
extends Node

## Autonomous everyday life controller for AI Maids (AIAgentNPC, SessionBotNPC)
## and shared spot-reservation registry with AmbientSimNPC.
##
## Design guarantees:
## - Strictly yields to explicit tasks/navigation, Master interaction, and any busy/
##   paused/disconnected operational state (owner.can_run_autonomous_life()).
## - Never invents AI work: uses only honest ambient animations (idle, walk, sitting,
##   reading, drinking) and never modifies operational_status or visual_state.
## - Uses shared static reservations + physical occupancy checks so two Maids (or
##   Master/Clara) never claim or sit on the same seat simultaneously.

enum State { YIELDED, IDLE, WALKING, SITTING, INTERACTING, SOCIALIZING, SWIMMING }

## A swim is an occasional choice of the free time, by day, never something done all the time.
const SWIM_WEIGHT := 0.08
const SWIM_HOURS := Vector2(9.0, 18.5)
const SWIM_SEC := Vector2(35.0, 75.0)
const SWIM_AGAIN_SEC := 420.0

const SemanticZoneRegistryScript := preload("res://scripts/world/semantic_zone_registry.gd")
const SEAT_GROUP := "mansion_seats"
const POI_GROUP := "mansion_pois"
const OCCUPANCY_RADIUS_XZ := 0.75
const OCCUPANCY_RADIUS_Y := 1.0
## Failed plans in a row before a Maid standing off the navigation mesh is put back on it.
const OFF_MESH_RETRIES := 3
const STAND_CLEAR_RADIUS := 0.27
const STAND_CLEAR_HEIGHT := 1.00
const STAND_CLEAR_CENTER_Y := 0.65
const POST_STAND_CLEAR_DIST := 0.85
const POST_STAND_CLEAR_TIMEOUT := 1.5
const SOCIAL_PAIR_DIST_M := 1.15
const SOCIAL_MAX_RANGE_M := 10.0

## Shared spot reservation table across all Maids & Clara: spot_id -> owner_id.
static var _reserved_spots: Dictionary = {}
## Shared social pairing table: owner_id -> partner_id.
static var _social_partners: Dictionary = {}
## Active MaidAutonomousLife instances by owner_id for instant pair breakup.
static var _active_controllers: Dictionary = {}

## PERF-001: activity planning used to cost ~10 ms in one physics tick (every seat resolved
## with nav queries + shape casts, and recursive whole-tree find_child lookups). These caches
## and the per-tick planning slot keep the same choices while bounding the cost per frame.
## Untyped on purpose: they may hold freed nodes, checked with is_instance_valid().
static var _estate_cache = null
static var _estate_poi_cache: Dictionary = {}
static var _estate_poi_cache_owner: int = 0
## Physics frame in which some Maid last planned an activity (one planner per tick).
static var _plan_physics_frame: int = -1
## Most seats whose stand point is resolved in one planning pass (each costs nav queries,
## shape casts and an escape path); the next idle tick tries other random seats.
const MAX_SEAT_RESOLVES_PER_PASS := 3
## Escape-path queries tried per seat while planning (standing up is not limited).
const MAX_ESCAPE_PATHS_WHEN_PLANNING := 4
## Soft time budget of one planning pass; past it the pass gives up and retries later.
const PLAN_BUDGET_USEC := 2500
var _plan_started_usec: int = 0
var _seat_resolves_this_pass: int = 0

## Actor positions captured once per planning pass (occupancy checks reuse it).
var _occupancy_snapshot: Array[Vector3] = []
var _occupancy_snapshot_active: bool = false

var owner_body: Character2DIn3D = null
var state: State = State.YIELDED

@export var move_speed: float = 1.75
@export var idle_min_sec: float = 2.5
@export var idle_max_sec: float = 6.0
@export var sit_min_sec: float = 8.0
@export var sit_max_sec: float = 20.0
@export var interact_min_sec: float = 5.0
@export var interact_max_sec: float = 11.0
@export var social_min_sec: float = 8.0
@export var social_max_sec: float = 16.0

## Optional flag for synthetic tests that want deterministic seat-only or custom selection.
var allow_room_strolls: bool = true
var allow_pois: bool = true
var allow_socializing: bool = true
var allow_swimming: bool = true
var _pool_visit: PoolVisit = null
var _swim_cooldown: float = 60.0

var _office_only_standby: bool = false
var _scope_channel_id: String = ""
var _zone_registry_override: SemanticZoneRegistryScript = null
var _local_zone_registry: SemanticZoneRegistryScript = null
var _local_registry_age: float = 999.0
var _world_clock_override: WorldClock = null

var _social_partner_id: String = ""
var _social_partner_pos: Vector3 = Vector3.ZERO
var _social_icon: String = ""
var _social_badge: Label3D = null
var _registered_owner_id: String = ""

var current_spot_id: String = ""
var _last_spot_id: String = ""
var _current_activity: Dictionary = {}
var _waypoints: Array[Vector3] = []
var _waypoint_index: int = 0
var _dwell_timer: float = 0.0
var _mover := NpcMover.new()
var _failed_plans: int = 0

var _is_seated: bool = false
var _sit_approach_world: Vector3 = Vector3.ZERO
var _sit_return_world: Vector3 = Vector3.ZERO
var _sit_seat_world: Vector3 = Vector3.ZERO
var _sit_front_world: Vector3 = Vector3(0.0, 0.0, 1.0)
var _sit_seat_node: Node3D = null
var _sit_seat_kind: String = "chair"
var _sit_floor_y: float = 0.0
var _sit_ignored_bodies: Array[PhysicsBody3D] = []
var _post_stand_ignored_bodies: Array[PhysicsBody3D] = []
var _post_stand_clear_origin: Vector3 = Vector3.ZERO
var _post_stand_timer: float = 0.0
var _clear_capsule_shape: CapsuleShape3D = null

var _rng := RandomNumberGenerator.new()


func _ready() -> void:
	_rng.randomize()
	set_physics_process(false)
	if owner_body == null and get_parent() is Character2DIn3D:
		owner_body = get_parent() as Character2DIn3D
	_mover.setup(owner_body)
	_register_controller()


func setup(p_owner: Character2DIn3D) -> void:
	owner_body = p_owner
	_mover.setup(p_owner)
	_register_controller()


func _exit_tree() -> void:
	_mover.cancel()
	if _pool_visit != null:
		_pool_visit.finish()
		_pool_visit = null
	_break_social_pair(true)
	_hide_social_badge()
	_unregister_controller()
	_clear_all_seat_collision_exceptions()
	release_owner_spots(get_owner_id())


func _physics_process(delta: float) -> void:
	if _post_stand_ignored_bodies.is_empty() or owner_body == null or not is_instance_valid(owner_body):
		_clear_post_stand_exceptions()
		return
	_post_stand_timer -= delta
	var xz_dist := Vector2(
		owner_body.global_position.x - _post_stand_clear_origin.x,
		owner_body.global_position.z - _post_stand_clear_origin.z
	).length()
	if xz_dist >= POST_STAND_CLEAR_DIST or _post_stand_timer <= 0.0:
		_clear_post_stand_exceptions()


# ============================================================================
# Shared Static Reservation Registry
# ============================================================================

static func reserve_spot(spot_id: String, owner_id: String) -> bool:
	if spot_id.is_empty() or owner_id.is_empty():
		return false
	if _reserved_spots.has(spot_id) and str(_reserved_spots[spot_id]) != owner_id:
		return false
	_reserved_spots[spot_id] = owner_id
	return true


static func release_spot(spot_id: String, owner_id: String = "") -> void:
	if spot_id.is_empty() or not _reserved_spots.has(spot_id):
		return
	if owner_id.is_empty() or str(_reserved_spots[spot_id]) == owner_id:
		_reserved_spots.erase(spot_id)


static func release_owner_spots(owner_id: String) -> void:
	if owner_id.is_empty():
		return
	for k in _reserved_spots.keys():
		if str(_reserved_spots[k]) == owner_id:
			_reserved_spots.erase(k)


static func is_spot_reserved(spot_id: String, ignore_owner_id: String = "") -> bool:
	if spot_id.is_empty() or not _reserved_spots.has(spot_id):
		return false
	if not ignore_owner_id.is_empty() and str(_reserved_spots[spot_id]) == ignore_owner_id:
		return false
	return true


static func clear_all_reservations() -> void:
	_reserved_spots.clear()
	_social_partners.clear()


func _register_controller() -> void:
	var oid := get_owner_id()
	if _registered_owner_id != "" and _registered_owner_id != oid:
		if _active_controllers.get(_registered_owner_id, null) == self:
			_active_controllers.erase(_registered_owner_id)
	_registered_owner_id = oid
	_active_controllers[oid] = self


func _unregister_controller() -> void:
	if _registered_owner_id != "" and _active_controllers.get(_registered_owner_id, null) == self:
		_active_controllers.erase(_registered_owner_id)
	var oid := get_owner_id()
	if _active_controllers.get(oid, null) == self:
		_active_controllers.erase(oid)
	_registered_owner_id = ""


func set_leisure_scope(office_only: bool, channel_id: String = "") -> void:
	var changed := (_office_only_standby != office_only) or (_scope_channel_id != channel_id)
	_office_only_standby = office_only
	_scope_channel_id = channel_id
	if changed and office_only and _pool_visit != null:
		_pool_visit.leave()
	if changed and office_only and owner_body != null and is_instance_valid(owner_body):
		if state in [State.WALKING, State.SITTING, State.INTERACTING, State.SOCIALIZING]:
			var in_office := OfficeHQPlan.is_inside_office(owner_body.global_position, 0.5)
			var target_pos: Vector3 = _current_activity.get("target_pos", owner_body.global_position)
			var target_in_office := OfficeHQPlan.is_inside_office(target_pos, 0.5)
			if not in_office or not target_in_office:
				if _is_seated:
					_stand_up_from_seat()
				_enter_idle_state(0.05)


func set_zone_registry(reg: SemanticZoneRegistryScript) -> void:
	_zone_registry_override = reg


func set_world_clock(clock: WorldClock) -> void:
	_world_clock_override = clock


func is_socializing() -> bool:
	return state == State.SOCIALIZING


func get_social_icon() -> String:
	return _social_icon if state == State.SOCIALIZING else ""


func get_social_partner_id() -> String:
	return _social_partner_id if state == State.SOCIALIZING else ""


func get_owner_id() -> String:
	if owner_body != null and is_instance_valid(owner_body):
		if not owner_body.character_id.is_empty():
			return owner_body.character_id
		return "maid_%d" % owner_body.get_instance_id()
	return "maid_%d" % get_instance_id()


func is_seated() -> bool:
	return _is_seated


# ============================================================================
# Priority Control & Tick Loop
# ============================================================================

func _can_run() -> bool:
	if owner_body == null or not is_instance_valid(owner_body) or not owner_body.is_inside_tree():
		return false
	if not owner_body.visible or owner_body.process_mode == Node.PROCESS_MODE_DISABLED:
		return false
	if owner_body.has_method("can_run_autonomous_life"):
		return bool(owner_body.call("can_run_autonomous_life"))
	return false


func enforce_priority() -> void:
	if not _can_run():
		yield_control()


## Immediately suspends autonomous activity without overriding the owner's operational animation.
func yield_control() -> void:
	_register_controller()
	_break_social_pair(true)
	_hide_social_badge()
	var oid := get_owner_id()
	if _is_seated and owner_body != null and is_instance_valid(owner_body):
		_stand_up_from_seat()
	elif owner_body != null and is_instance_valid(owner_body) and (state == State.WALKING or state == State.SOCIALIZING):
		owner_body.velocity.x = 0.0
		owner_body.velocity.z = 0.0
	_mover.cancel()
	_waypoints.clear()
	_waypoint_index = 0
	_dwell_timer = 0.0
	_current_activity.clear()
	current_spot_id = ""
	release_owner_spots(oid)
	state = State.YIELDED


func is_in_pool() -> bool:
	return _pool_visit != null


## Called first by the owner, whatever it has to do next: somebody in the water comes out by
## the stairs before anything else. True while this is moving the body.
func tick_pool_exit(delta: float) -> bool:
	if _pool_visit == null:
		return false
	if state == State.SWIMMING and _can_run():
		return false # still free time: tick() goes on with it
	if bool(owner_body.get("is_user_interacting")) and _pool_visit.phase != PoolVisit.Phase.ENTER and _pool_visit.motor.swimming:
		_pool_visit.hold(delta)
		return true
	_pool_visit.leave()
	_pool_visit.tick(delta)
	if _pool_visit.is_over():
		_pool_visit = null
	return true


func _tick_swimming(delta: float) -> void:
	if _pool_visit == null:
		_enter_idle_state()
		return
	_pool_visit.tick(delta)
	if _pool_visit.is_over():
		_pool_visit = null
		_swim_cooldown = SWIM_AGAIN_SEC
		_enter_idle_state()


func tick(delta: float) -> void:
	_register_controller()
	_swim_cooldown = maxf(0.0, _swim_cooldown - delta)
	_local_registry_age += delta
	if not _can_run():
		yield_control()
		return

	if state == State.YIELDED:
		_enter_idle_state()
		return

	match state:
		State.IDLE:
			_tick_idle(delta)
		State.WALKING:
			_tick_walking(delta)
		State.SITTING:
			_tick_sitting(delta)
		State.INTERACTING:
			_tick_interacting(delta)
		State.SOCIALIZING:
			_tick_socializing(delta)
		State.SWIMMING:
			_tick_swimming(delta)


func _enter_idle_state(dwell_override: float = -1.0) -> void:
	_break_social_pair(true)
	_hide_social_badge()
	state = State.IDLE
	_mover.cancel()
	_waypoints.clear()
	_waypoint_index = 0
	_current_activity.clear()
	current_spot_id = ""
	release_owner_spots(get_owner_id())
	if owner_body != null and is_instance_valid(owner_body):
		owner_body.velocity.x = 0.0
		owner_body.velocity.z = 0.0
		if owner_body.current_anim_type != "one_shot" and not owner_body._is_locked_transition:
			if not owner_body.current_anim_id.begins_with("idle"):
				owner_body.play_directional_animation(false)
	_dwell_timer = dwell_override if dwell_override >= 0.0 else _rng.randf_range(idle_min_sec, idle_max_sec)


func _tick_idle(delta: float) -> void:
	if owner_body.current_anim_type != "one_shot" and not owner_body._is_locked_transition:
		if not owner_body.current_anim_id.begins_with("idle"):
			owner_body.play_directional_animation(false)
	_dwell_timer -= delta
	if _dwell_timer <= 0.0:
		# One Maid plans per physics tick; the others retry on the next tick (~16 ms later),
		# so several dwell timers expiring together never stack into one long frame.
		var phys_frame := Engine.get_physics_frames()
		if _plan_physics_frame == phys_frame:
			return
		_plan_physics_frame = phys_frame
		if pick_next_activity():
			_failed_plans = 0
			return
		_dwell_timer = _rng.randf_range(1.0, 2.2)
		_failed_plans += 1
		if _failed_plans >= OFF_MESH_RETRIES:
			_failed_plans = 0
			_return_to_mesh()


func _tick_walking(delta: float) -> void:
	var result := _mover.step(delta)
	_waypoint_index = _mover.index
	match result:
		NpcMover.Result.ARRIVED:
			_on_arrived()
		NpcMover.Result.STUCK:
			_teleport_to_destination()


func _is_walking_to_seat() -> bool:
	return state == State.WALKING and str(_current_activity.get("type", "")) == "sit"


## The chair could not be reached on foot: sit on it directly. `_on_arrived` still refuses a
## chair that somebody else took meanwhile.
func _teleport_to_seat() -> void:
	var seat: Vector3 = _current_activity.get("approach_world", owner_body.global_position)
	if not NpcMover.may_teleport(owner_body, seat):
		# On another floor: give up this chair and choose something else from here.
		_recover_from_walk_stall()
		_enter_idle_state(_rng.randf_range(1.0, 2.0))
		return
	_on_arrived()
	if _is_seated:
		# The spot where she got stuck is not a good place to stand up to.
		_sit_return_world = _sit_approach_world
	else:
		_recover_from_walk_stall()


## Could not get there on foot: appear at the destination and carry on from there.
func _teleport_to_destination() -> void:
	if str(_current_activity.get("type", "")) == "swim":
		_recover_from_walk_stall()
		_enter_idle_state(_rng.randf_range(1.0, 2.0))
		return
	if _is_walking_to_seat():
		_teleport_to_seat()
		return
	var dest: Vector3 = _waypoints[_waypoints.size() - 1] if not _waypoints.is_empty() else owner_body.global_position
	if NpcMover.teleport_near(owner_body, dest, is_free_to_stand):
		_on_arrived()
	else:
		_recover_from_walk_stall()
		_enter_idle_state(_rng.randf_range(1.0, 2.0))


func is_free_to_stand(pos: Vector3) -> bool:
	return is_stand_point_physically_clear(pos) and not _is_position_occupied(pos)


## No activity could be planned several times: if she stands where no route starts (behind
## furniture, outside the mesh), put her back on the nearest walkable floor.
func _return_to_mesh() -> void:
	var map := _get_navigation_map()
	if not map.is_valid() or NavigationServer3D.map_get_iteration_id(map) == 0:
		return
	var pos := owner_body.global_position
	if not NpcPathPlanner.stair_at(pos).is_empty() or NpcPathPlanner.elevator_containing(owner_body.get_tree(), pos) != null:
		return
	var near := NavigationServer3D.map_get_closest_point(map, pos)
	if Vector2(near.x - pos.x, near.z - pos.z).length() > 0.6 or absf(near.y - pos.y) > 1.0:
		NpcMover.teleport_near(owner_body, near, is_free_to_stand)


func _begin_walk() -> void:
	_waypoint_index = 0
	var social := str(_current_activity.get("type", "")) == "socialize"
	_mover.start(_waypoints, move_speed, 0.16 if social else 0.45)
	state = State.WALKING


func _on_arrived() -> void:
	owner_body.velocity = Vector3.ZERO
	_waypoints.clear()
	_waypoint_index = 0
	var act_type := str(_current_activity.get("type", "stroll"))

	if act_type == "sit":
		var seat_world: Vector3 = _current_activity.get("seat_world", owner_body.global_position)
		var approach_world: Vector3 = _current_activity.get("approach_world", owner_body.global_position)
		var front_world: Vector3 = _current_activity.get("front_world", Vector3(0.0, 0.0, 1.0))
		var seat_node_v: Variant = _current_activity.get("seat_node", null)
		var seat_node := seat_node_v as Node3D if (seat_node_v is Node3D and is_instance_valid(seat_node_v)) else null
		if _is_position_occupied(seat_world):
			_enter_idle_state(_rng.randf_range(1.0, 2.0))
			return
		_is_seated = true
		_sit_approach_world = approach_world
		_sit_return_world = owner_body.global_position if (owner_body.global_position.is_finite() and is_stand_point_physically_clear(owner_body.global_position)) else approach_world
		_sit_seat_world = seat_world
		_sit_front_world = front_world
		_sit_seat_node = seat_node
		_sit_seat_kind = str(_current_activity.get("seat_kind", "chair"))
		_sit_floor_y = float(_current_activity.get("floor_y", approach_world.y))
		_clear_post_stand_exceptions()
		_sit_ignored_bodies = _find_seat_colliders(seat_node) if seat_node != null else ([] as Array[PhysicsBody3D])
		_apply_seat_collision_exceptions(_sit_ignored_bodies)
		owner_body.settle_at(seat_world)
		owner_body.sit_on(seat_node, Vector3(seat_world.x, _sit_floor_y, seat_world.z), front_world)
		owner_body.facing = _vector_to_8dir(Vector2(front_world.x, front_world.z))
		owner_body.play_state_animation("sitting")
		if owner_body.chibi_visual != null:
			owner_body.chibi_visual.face_world_vector(front_world)
		state = State.SITTING
		_dwell_timer = _rng.randf_range(sit_min_sec, sit_max_sec)
		return

	if act_type == "swim":
		var way: Dictionary = _current_activity["way"]
		if not is_instance_valid(way["pool"]) or PoolVisit.swimmers(way["pool"]) >= PoolVisit.MAX_SWIMMERS:
			_enter_idle_state()
			return
		_pool_visit = PoolVisit.new()
		_pool_visit.start(owner_body, _mover.motor, way, _rng.randf_range(SWIM_SEC.x, SWIM_SEC.y))
		state = State.SWIMMING
		return

	if act_type == "poi":
		var face_dir: Vector3 = _current_activity.get("face_dir", Vector3(0.0, 0.0, 1.0))
		var anim: String = str(_current_activity.get("anim", "idle"))
		if not (anim in ["reading", "drinking", "idle"]):
			anim = "idle"
		owner_body.facing = _vector_to_8dir(Vector2(face_dir.x, face_dir.z))
		if anim == "idle":
			owner_body.play_directional_animation(false)
		else:
			owner_body.play_state_animation(anim)
		if owner_body.chibi_visual != null:
			owner_body.chibi_visual.face_world_vector(face_dir)
		state = State.INTERACTING
		_dwell_timer = _rng.randf_range(interact_min_sec, interact_max_sec)
		return

	if act_type == "socialize":
		var oid := get_owner_id()
		var partner_id := str(_current_activity.get("partner_id", ""))
		if partner_id.is_empty() or str(_social_partners.get(oid, "")) != partner_id:
			_enter_idle_state()
			return
		var partner_ctrl := _active_controllers.get(partner_id, null) as MaidAutonomousLife
		if partner_ctrl == null or not is_instance_valid(partner_ctrl) or not partner_ctrl._can_run():
			_enter_idle_state()
			return
		_social_partner_id = partner_id
		_social_partner_pos = _current_activity.get("partner_pos", partner_ctrl.owner_body.global_position)
		if partner_ctrl.state == State.SOCIALIZING:
			_social_partner_pos = partner_ctrl.owner_body.global_position
		_social_icon = str(_current_activity.get("icon", "💬"))
		var face_dir := _social_partner_pos - owner_body.global_position
		face_dir.y = 0.0
		if face_dir.length_squared() < 0.0001:
			face_dir = Vector3(0.0, 0.0, 1.0)
		else:
			face_dir = face_dir.normalized()
		owner_body.facing = _vector_to_8dir(Vector2(face_dir.x, face_dir.z))
		owner_body.play_state_animation("talking")
		if owner_body.chibi_visual != null:
			owner_body.chibi_visual.face_world_vector(face_dir)
		_show_social_badge(_social_icon)
		state = State.SOCIALIZING
		_dwell_timer = float(_current_activity.get("duration", _rng.randf_range(social_min_sec, social_max_sec)))
		return

	# Room stroll arrival
	_enter_idle_state()


func _tick_sitting(delta: float) -> void:
	owner_body.velocity = Vector3.ZERO
	owner_body.global_position = _sit_seat_world
	if owner_body.chibi_visual != null:
		owner_body.chibi_visual.face_world_vector(_sit_front_world)
	_dwell_timer -= delta
	if _dwell_timer <= 0.0:
		_stand_up_from_seat()
		owner_body.facing = _vector_to_8dir(Vector2(_sit_front_world.x, _sit_front_world.z))
		owner_body.play_directional_animation(false)
		if owner_body.chibi_visual != null:
			owner_body.chibi_visual.face_world_vector(_sit_front_world)
		_enter_idle_state()


func _tick_interacting(delta: float) -> void:
	owner_body.velocity.x = 0.0
	owner_body.velocity.z = 0.0
	var face_dir: Vector3 = _current_activity.get("face_dir", Vector3(0.0, 0.0, 1.0))
	if owner_body.chibi_visual != null:
		owner_body.chibi_visual.face_world_vector(face_dir)
	_dwell_timer -= delta
	if _dwell_timer <= 0.0:
		_enter_idle_state()


func _tick_socializing(delta: float) -> void:
	owner_body.velocity.x = 0.0
	owner_body.velocity.z = 0.0
	var oid := get_owner_id()
	if _social_partner_id.is_empty() or str(_social_partners.get(oid, "")) != _social_partner_id:
		_enter_idle_state()
		return
	var partner_ctrl := _active_controllers.get(_social_partner_id, null) as MaidAutonomousLife
	if partner_ctrl == null or not is_instance_valid(partner_ctrl) or not partner_ctrl._can_run():
		_enter_idle_state()
		return
	if partner_ctrl.state != State.SOCIALIZING and str(partner_ctrl._current_activity.get("type", "")) != "socialize":
		_enter_idle_state()
		return

	var look_target := partner_ctrl.owner_body.global_position if partner_ctrl.state == State.SOCIALIZING else _social_partner_pos
	var face_dir := look_target - owner_body.global_position
	face_dir.y = 0.0
	if face_dir.length_squared() > 0.0001:
		face_dir = face_dir.normalized()
		owner_body.facing = _vector_to_8dir(Vector2(face_dir.x, face_dir.z))
		if owner_body.chibi_visual != null:
			owner_body.chibi_visual.face_world_vector(face_dir)
	if owner_body.current_anim_type != "one_shot" and not owner_body._is_locked_transition:
		if owner_body.behavioral_state != "talking":
			owner_body.play_state_animation("talking")

	_dwell_timer -= delta
	if _dwell_timer <= 0.0:
		_enter_idle_state()


# ============================================================================
# Activity Selection (Seats, POIs, Strolls, & Socializing via SemanticZoneRegistry)
# ============================================================================

func pick_next_activity() -> bool:
	if not _can_run():
		return false
	_capture_occupancy_snapshot()
	_plan_started_usec = Time.get_ticks_usec()
	_seat_resolves_this_pass = 0
	var picked := _pick_next_activity_impl()
	_occupancy_snapshot_active = false
	_occupancy_snapshot.clear()
	return picked


func _pick_next_activity_impl() -> bool:

	var nav_map := _get_navigation_map()
	var nav_region := _find_navigation_region()
	var has_nav_region := nav_region != null
	var nav_mesh_baked := has_nav_region and nav_region.navigation_mesh != null and nav_region.navigation_mesh.get_polygon_count() > 0
	var nav_ready := nav_mesh_baked and nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0
	if has_nav_region and not nav_ready:
		return false

	var reg: SemanticZoneRegistryScript = _get_zone_registry()
	var weight_by_spot: Dictionary = {}
	var weight_by_room: Dictionary = {}
	var registry_targets: Array[Dictionary] = []
	if reg != null:
		registry_targets = reg.get_leisure_targets(_get_world_hour(), _office_only_standby, _scope_channel_id)
		for rt in registry_targets:
			var sid := str(rt.get("spot_id", ""))
			var rid := str(rt.get("room_id", ""))
			var w := float(rt.get("weight", 1.0))
			if sid != "":
				weight_by_spot[sid] = w
			if rid != "":
				weight_by_room[rid] = maxf(float(weight_by_room.get(rid, 0.0)), w)

	var seats := _collect_seat_candidates(nav_map, nav_ready)
	var pois := _collect_poi_candidates() if allow_pois else []
	var strolls := _collect_stroll_candidates(reg, registry_targets) if allow_room_strolls else []

	var buckets: Array[Dictionary] = []
	if allow_room_strolls and allow_socializing:
		var has_partner := _has_available_social_partner()
		if has_partner:
			buckets.append({"weight": 0.25, "kind": "social", "items": []})
	if not seats.is_empty():
		buckets.append({"weight": 0.40, "kind": "list", "items": seats})
	if not pois.is_empty():
		buckets.append({"weight": 0.35, "kind": "list", "items": pois})
	if not strolls.is_empty():
		buckets.append({"weight": 0.20, "kind": "list", "items": strolls})

	var swims := _collect_swim_candidates()
	if not swims.is_empty():
		buckets.append({"weight": SWIM_WEIGHT, "kind": "list", "items": swims})

	if buckets.is_empty():
		return false

	# Try weighted bucket selection, falling back to remaining buckets if paths are blocked.
	var remaining := buckets.duplicate()
	while not remaining.is_empty():
		var total_w := 0.0
		for b in remaining:
			total_w += float(b["weight"])
		var roll := _rng.randf() * total_w
		var chosen_idx := remaining.size() - 1
		var acc := 0.0
		for i in range(remaining.size()):
			acc += float(remaining[i]["weight"])
			if roll <= acc:
				chosen_idx = i
				break

		var chosen_bucket := remaining[chosen_idx] as Dictionary
		remaining.remove_at(chosen_idx)
		if str(chosen_bucket.get("kind", "list")) == "social":
			if _try_start_socializing(nav_map, nav_ready):
				return true
			continue

		var items: Array = (chosen_bucket["items"] as Array).duplicate()
		_weighted_shuffle_candidates(items, weight_by_spot, weight_by_room)

		for cand in items:
			var act := cand as Dictionary
			if _try_start_activity(act, nav_map, nav_ready):
				return true
			if Time.get_ticks_usec() - _plan_started_usec > PLAN_BUDGET_USEC:
				return false

	return false


func _collect_swim_candidates() -> Array:
	var out: Array = []
	if not allow_swimming or _office_only_standby or _swim_cooldown > 0.0:
		return out
	var hour := _get_world_hour()
	if hour < SWIM_HOURS.x or hour > SWIM_HOURS.y:
		return out
	for way in PoolVisit.open_ways(owner_body.get_tree(), owner_body):
		out.append({"type": "swim", "spot_id": "swim:%s" % str((way["pool"] as Node).name), "target_pos": way["dry"], "way": way})
	return out


func try_start_socializing() -> bool:
	if not _can_run():
		return false
	var nav_map := _get_navigation_map()
	var nav_region := _find_navigation_region()
	var has_nav_region := nav_region != null
	var nav_mesh_baked := has_nav_region and nav_region.navigation_mesh != null and nav_region.navigation_mesh.get_polygon_count() > 0
	var nav_ready := nav_mesh_baked and nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0
	if has_nav_region and not nav_ready:
		return false
	return _try_start_socializing(nav_map, nav_ready)


func _try_start_activity(act: Dictionary, nav_map: RID, nav_ready: bool) -> bool:
	var spot_id := str(act.get("spot_id", ""))
	if spot_id.is_empty() or spot_id == _last_spot_id:
		return false

	var oid := get_owner_id()
	var needs_reservation := str(act.get("type", "")) in ["sit", "poi"]
	if needs_reservation and is_spot_reserved(spot_id, oid):
		return false
	# Seats are resolved lazily (stand point, nav escape path, shape clearance) only when tried.
	if bool(act.get("needs_resolve", false)):
		if _seat_resolves_this_pass >= MAX_SEAT_RESOLVES_PER_PASS:
			return false
		_seat_resolves_this_pass += 1
		var resolved := resolve_safe_seat_stand_point(
			act["seat_world"],
			float(act["floor_y"]),
			act["front_world"],
			str(act["seat_kind"]),
			act["preferred_approach"],
			nav_map,
			nav_ready,
			false,
			MAX_ESCAPE_PATHS_WHEN_PLANNING
		)
		if not bool(resolved.get("ok", false)):
			return false
		act["target_pos"] = resolved["pos"]
		act["approach_world"] = resolved["pos"]
		act.erase("needs_resolve")
		act.erase("preferred_approach")

	var target_pos: Vector3 = act.get("target_pos", owner_body.global_position)
	if nav_ready and str(act.get("type", "")) == "stroll":
		target_pos = NavigationServer3D.map_get_closest_point(nav_map, target_pos)
	if _is_position_occupied(target_pos):
		return false
	if str(act.get("type", "")) == "sit":
		var seat_world: Vector3 = act.get("seat_world", target_pos)
		if _is_position_occupied(seat_world):
			return false

	var wps := _build_waypoints(owner_body.global_position, target_pos, nav_map, nav_ready)
	if wps.is_empty():
		return false

	release_owner_spots(oid)
	if needs_reservation and not reserve_spot(spot_id, oid):
		return false

	current_spot_id = spot_id
	_last_spot_id = spot_id
	_current_activity = act.duplicate(true)
	_waypoints = wps
	_begin_walk()
	return true


func _collect_seat_candidates(nav_map: RID = RID(), nav_ready: bool = false) -> Array:
	var out: Array = []
	var tree := owner_body.get_tree()
	if tree == null:
		return out
	var oid := get_owner_id()

	var seat_nodes := tree.get_nodes_in_group(SEAT_GROUP)
	for raw_n in seat_nodes:
		if not is_instance_valid(raw_n) or not (raw_n is Node3D):
			continue
		var n := raw_n as Node3D
		if not n.has_meta("seat_info"):
			continue
		var info_v: Variant = n.get_meta("seat_info")
		if not (info_v is Dictionary):
			continue
		var info := info_v as Dictionary
		var sid := "seat:%s" % str(info.get("id", n.name))
		if sid == _last_spot_id or is_spot_reserved(sid, oid):
			continue
		if _office_only_standby:
			if not OfficeHQPlan.is_inside_office(n.global_position, 0.5):
				continue
			if n.is_in_group("office_workstations"):
				continue

		var kind: String = str(info.get("kind", "chair"))
		var local_seat: Vector3 = info.get("local_seat_offset", Vector3(0.0, 0.16, 0.0))
		var local_front: Vector3 = info.get("local_front", Vector3(0.0, 0.0, 1.0))
		var default_approach: Vector3 = (-local_front * 0.85) if kind == "chair" else (local_front * 0.85)
		var local_approach: Vector3 = info.get("local_approach_offset", default_approach)

		var seat_world := n.global_transform * local_seat
		var preferred_approach := n.global_transform * local_approach
		var front_world := n.global_transform.basis * local_front
		front_world.y = 0.0
		if front_world.length_squared() > 0.0001:
			front_world = front_world.normalized()
		else:
			front_world = Vector3(0.0, 0.0, 1.0)

		var floor_y := n.global_position.y
		if _is_position_occupied(seat_world):
			continue

		out.append({
			"type": "sit",
			"spot_id": sid,
			"target_pos": preferred_approach,
			"approach_world": preferred_approach,
			"preferred_approach": preferred_approach,
			"needs_resolve": true,
			"seat_world": seat_world,
			"front_world": front_world,
			"seat_node": n,
			"seat_kind": kind,
			"floor_y": floor_y,
		})

	if not seat_nodes.is_empty():
		return out

	# Fallback to WorldInteractable sitting anchors when mansion_seats is empty (e.g. synthetic tests).
	for raw_i in tree.get_nodes_in_group("interactables"):
		if not is_instance_valid(raw_i) or not (raw_i is WorldInteractable):
			continue
		var wi := raw_i as WorldInteractable
		if wi.interact_kind != "anchor":
			continue
		var anim := wi.anchor_animation.strip_edges().to_lower()
		if anim != "sitting" and not anim.begins_with("sitting_"):
			continue
		var sid := "seat:%s" % wi.name
		if sid == _last_spot_id or is_spot_reserved(sid, oid):
			continue
		if _office_only_standby and not OfficeHQPlan.is_inside_office(wi.global_position, 0.5):
			continue

		var seat_world := wi.global_transform * wi.anchor_local_offset
		var front_world := _dir_string_to_vector(wi.anchor_facing)
		var floor_y := seat_world.y - wi.anchor_local_offset.y
		var preferred_approach := Vector3(wi.global_position.x, floor_y, wi.global_position.z) + front_world * 0.75

		if _is_position_occupied(seat_world):
			continue

		out.append({
			"type": "sit",
			"spot_id": sid,
			"target_pos": preferred_approach,
			"approach_world": preferred_approach,
			"preferred_approach": preferred_approach,
			"needs_resolve": true,
			"seat_world": seat_world,
			"front_world": front_world,
			"seat_node": wi,
			"seat_kind": "chair",
			"floor_y": floor_y,
		})

	return out


func _collect_poi_candidates() -> Array:
	var out: Array = []
	var tree := owner_body.get_tree()
	if tree == null:
		return out
	var oid := get_owner_id()
	var seen: Dictionary = {}

	# Curated estate POIs verified against actual estate nodes when MansionEstate is present.
	var estate := _find_estate_root()
	if estate != null:
		var estate_pois := [
			{"node": "LibShelf_N1", "id": "poi_lib_shelf", "offset": Vector3(0.0, 0.0, 1.05), "face": Vector3(0.0, 0.0, -1.0), "anim": "reading"},
			{"node": "ReadingShelf_N", "id": "poi_reading_shelf", "offset": Vector3(0.0, 0.0, 1.05), "face": Vector3(0.0, 0.0, -1.0), "anim": "reading"},
			{"node": "LibGlobe", "id": "poi_lib_globe", "offset": Vector3(0.85, 0.0, 0.75), "face": Vector3(-0.7, 0.0, -0.7), "anim": "idle"},
			{"node": "LibFireplace", "id": "poi_lib_fireplace", "offset": Vector3(0.0, 0.0, -1.15), "face": Vector3(0.0, 0.0, 1.0), "anim": "idle"},
			{"node": "LivingFireplace", "id": "poi_living_fireplace", "offset": Vector3(1.35, 0.0, 0.0), "face": Vector3(-1.0, 0.0, 0.0), "anim": "idle"},
			{"node": "GrandPiano", "id": "poi_grand_piano", "offset": Vector3(-1.1, 0.0, 1.2), "face": Vector3(0.7, 0.0, -0.7), "anim": "idle"},
			{"node": "BistroTable", "id": "poi_pantry_tea", "offset": Vector3(0.0, 0.0, -1.1), "face": Vector3(0.0, 0.0, 1.0), "anim": "drinking"},
			{"node": "KitchenIsland_Main", "id": "poi_kitchen_refresh", "offset": Vector3(0.0, 0.0, -1.15), "face": Vector3(0.0, 0.0, 1.0), "anim": "drinking"},
			{"node": "BelvedereGlobe", "id": "poi_salon_globe", "offset": Vector3(-0.85, 0.0, -0.65), "face": Vector3(0.7, 0.0, 0.7), "anim": "idle"},
			{"node": "StudioGlobe", "id": "poi_studio_globe", "offset": Vector3(0.85, 0.0, 0.0), "face": Vector3(-1.0, 0.0, 0.0), "anim": "idle"},
			{"node": "GrandGardenFountain", "id": "poi_grand_fountain", "offset": Vector3(0.0, 0.0, -2.7), "face": Vector3(0.0, 0.0, 1.0), "anim": "idle"},
			{"node": "BackGardenFountain", "id": "poi_back_fountain", "offset": Vector3(0.0, 0.0, 2.1), "face": Vector3(0.0, 0.0, -1.0), "anim": "idle"},
			{"node": "IndoorFountain", "id": "poi_conservatory_fountain", "offset": Vector3(0.0, 0.0, 1.8), "face": Vector3(0.0, 0.0, -1.0), "anim": "idle"},
			{"node": "GardenBench_W", "id": "poi_garden_bench_w", "offset": Vector3(1.1, 0.0, 0.0), "face": Vector3(-1.0, 0.0, 0.0), "anim": "idle"},
			{"node": "WineRack_0", "id": "poi_cellar_rack", "offset": Vector3(0.0, 0.0, 1.1), "face": Vector3(0.0, 0.0, -1.0), "anim": "idle"},
		]
		for spec in estate_pois:
			var n := _estate_poi_node(estate, str(spec["node"]))
			if n == null:
				continue
			var sid := "poi:%s" % str(spec["id"])
			if seen.has(sid) or sid == _last_spot_id or is_spot_reserved(sid, oid):
				continue
			var target := n.global_position + (spec["offset"] as Vector3)
			if _office_only_standby and not OfficeHQPlan.is_inside_office(target, 0.5):
				continue
			if not WorldLevels.is_inside_building(target) and not EstateLotMap.is_point_reachable(target.x, target.z):
				continue
			if _is_position_occupied(target):
				continue
			seen[sid] = true
			out.append({
				"type": "poi",
				"spot_id": sid,
				"target_pos": target,
				"face_dir": (spec["face"] as Vector3).normalized(),
				"anim": str(spec["anim"]),
			})

	# Also discover any explicit mansion_pois group nodes or storage/info WorldInteractables.
	for raw_p in tree.get_nodes_in_group(POI_GROUP):
		if not is_instance_valid(raw_p) or not (raw_p is Node3D):
			continue
		var p := raw_p as Node3D
		var meta_v: Variant = p.get_meta("poi_info", {})
		var meta: Dictionary = meta_v if meta_v is Dictionary else {}
		var sid := "poi:%s" % str(meta.get("id", p.name))
		if seen.has(sid) or sid == _last_spot_id or is_spot_reserved(sid, oid):
			continue
		var local_off: Vector3 = meta.get("local_approach_offset", Vector3(0.0, 0.0, 0.9))
		var target := p.global_transform * local_off
		if _office_only_standby and not OfficeHQPlan.is_inside_office(target, 0.5):
			continue
		var face := (p.global_position - target)
		face.y = 0.0
		face = face.normalized() if face.length_squared() > 0.0001 else Vector3(0.0, 0.0, -1.0)
		var anim := str(meta.get("anim", "idle"))
		if not (anim in ["reading", "drinking", "idle"]):
			anim = "idle"
		if not WorldLevels.is_inside_building(target) and not EstateLotMap.is_point_reachable(target.x, target.z):
			continue
		if _is_position_occupied(target):
			continue
		seen[sid] = true
		out.append({
			"type": "poi",
			"spot_id": sid,
			"target_pos": target,
			"face_dir": face,
			"anim": anim,
		})

	for raw_w in tree.get_nodes_in_group("interactables"):
		if not is_instance_valid(raw_w) or not (raw_w is WorldInteractable):
			continue
		var wi := raw_w as WorldInteractable
		var is_office_coffee := wi.name.contains("OfficeCoffee") and wi.interact_kind == "anchor"
		if not (wi.interact_kind in ["info", "storage"]) and not is_office_coffee:
			continue
		var sid := "poi:%s" % wi.name
		if seen.has(sid) or sid == _last_spot_id or is_spot_reserved(sid, oid):
			continue
		var room_id := MansionEnvironmentBuilder.get_room_id_for_position(wi.global_position)
		var anim := "idle"
		var lower_name := wi.name.to_lower()
		if room_id in ["library", "reading_room"] or lower_name.contains("library") or lower_name.contains("book"):
			anim = "reading"
		elif room_id in ["pantry", "kitchen", "office_coffee_lounge"] or lower_name.contains("coffee"):
			anim = "drinking"
		var offset := Vector3(-0.85, 0.0, 0.0) if is_office_coffee else Vector3(0.0, 0.0, 0.95)
		var r_spec := MansionPlan.get_room(room_id)
		if not r_spec.is_empty():
			var rc2 := MansionPlan.room_center(r_spec)
			var to_center := Vector3(rc2.x - wi.global_position.x, 0.0, rc2.y - wi.global_position.z)
			if to_center.length_squared() > 0.05:
				offset = to_center.normalized() * 0.95
		var target := wi.global_position + offset
		if _office_only_standby and not OfficeHQPlan.is_inside_office(target, 0.5):
			continue
		var face := (wi.global_position - target)
		face.y = 0.0
		face = face.normalized() if face.length_squared() > 0.0001 else Vector3(0.0, 0.0, -1.0)
		if not WorldLevels.is_inside_building(target) and not EstateLotMap.is_point_reachable(target.x, target.z):
			continue
		if _is_position_occupied(target):
			continue
		seen[sid] = true
		out.append({
			"type": "poi",
			"spot_id": sid,
			"target_pos": target,
			"face_dir": face,
			"anim": anim,
		})

	return out


func _collect_stroll_candidates(reg: SemanticZoneRegistryScript = null, registry_targets: Array[Dictionary] = []) -> Array:
	var out: Array = []
	var seen_sids: Dictionary = {}

	if reg != null and not registry_targets.is_empty():
		for rt in registry_targets:
			if str(rt.get("kind", "")) != "stroll":
				continue
			var sid := str(rt.get("spot_id", ""))
			if sid.is_empty() or sid == _last_spot_id or seen_sids.has(sid):
				continue
			var pt: Vector3 = rt.get("target_pos", Vector3.ZERO)
			if _office_only_standby and not OfficeHQPlan.is_inside_office(pt, 0.5):
				continue
			if _is_position_occupied(pt):
				continue
			seen_sids[sid] = true
			out.append({
				"type": "stroll",
				"spot_id": sid,
				"room_id": str(rt.get("room_id", "")),
				"zone_type": str(rt.get("zone_type", "")),
				"target_pos": pt,
				"storey": int(rt.get("floor", 0)),
			})
		if not out.is_empty():
			return out

	if not _office_only_standby:
		for r in MansionPlan.ROOMS:
			var rid := str(r[0])
			var storey := int(r[2])
			var category := str(r[3])
			if category == "bath":
				continue
			var sid := "stroll:%s" % rid
			if sid == _last_spot_id:
				continue
			var c := MansionPlan.room_center(r)
			var target := Vector3(c.x, WorldLevels.storey_elevation(storey), c.y)
			if _is_position_occupied(target):
				continue
			out.append({
				"type": "stroll",
				"spot_id": sid,
				"room_id": rid,
				"target_pos": target,
				"storey": storey,
			})

		# Garden & pavilions on ground level
		var garden_spots := [
			["garden_front_plaza", Vector3(0.0, 0.0, 18.0)],
			["pool_terrace", Vector3(0.0, 0.0, -14.2)],
			["conservatory", Vector3(-24.0, 0.1, -15.0)],
			["gourmet_pergola", Vector3(17.0, 0.0, -15.2)],
			["fire_pit", Vector3(24.2, 0.0, -7.8)],
			["garden_west_lawn", Vector3(-24.5, 0.0, 12.0)],
			["garden_east_lawn", Vector3(24.5, 0.0, 12.0)],
			["bridge", Vector3(57.0, 3.6, 12.0)],
			["river_view", Vector3(45.8, 0.0, -39.6)],
			["lookout", Vector3(-20.0, 13.3, -46.0)],
			["kiosk", Vector3(84.0, 0.7, 31.5)],
			["office_plaza", Vector3(103.0, 0.0, 13.0)],
		]
		for gs in garden_spots:
			var g_id := "stroll:%s" % str(gs[0])
			if g_id == _last_spot_id:
				continue
			var pt: Vector3 = gs[1]
			if WorldMap.active == null and not WorldMapLayout.in_yard(Vector2(pt.x, pt.z)):
				continue
			if pt.y == 0.0 and WorldMap.active != null:
				pt.y = WorldMap.active.height(Vector2(pt.x, pt.z))
			if not EstateLotMap.is_point_reachable(pt.x, pt.z):
				continue
			if _is_position_occupied(pt):
				continue
			out.append({
				"type": "stroll",
				"spot_id": g_id,
				"room_id": str(gs[0]),
				"target_pos": pt,
				"storey": 0,
			})

	# Office HQ social / common stroll targets
	var office_ids := ["office_coffee_lounge", "office_lobby", "office_war_room"]
	if not _office_only_standby:
		office_ids.append("office_open_space")
	for or_id in office_ids:
		var r := OfficeHQPlan.get_room(or_id)
		if r.is_empty():
			continue
		var osid := "stroll:%s" % or_id
		if osid == _last_spot_id:
			continue
		var c := OfficeHQPlan.room_center(r)
		var pt := Vector3(c.x, WorldLevels.storey_elevation(0), c.y)
		if _is_position_occupied(pt):
			continue
		out.append({
			"type": "stroll",
			"spot_id": osid,
			"room_id": or_id,
			"target_pos": pt,
			"storey": 0,
		})

	return out


# ============================================================================
# Multi-Floor & NavigationServer3D Path Construction
# ============================================================================

func _classify_zone(pos: Vector3) -> String:
	if OfficeHQPlan.is_inside_office(pos):
		return "office_0"
	if not WorldLevels.is_inside_building(pos):
		return "ground"
	var s := clampi(WorldLevels.storey_for_height(pos.y), -1, 1)
	return "floor_%d" % s


func _build_waypoints(from_pos: Vector3, to_pos: Vector3, nav_map: RID, nav_ready: bool) -> Array[Vector3]:
	if nav_ready:
		return NpcPathPlanner.plan(owner_body.get_tree(), nav_map, from_pos, to_pos)
	# No navigation mesh yet: hand-written portals between the zones.
	var z0 := _classify_zone(from_pos)
	var z1 := _classify_zone(to_pos)

	if z0 == z1:
		return _nav_segment_or_direct(from_pos, to_pos, nav_map, nav_ready)

	# Office HQ <-> Ground: try direct NavMesh across entrance ramps first; fallback via Office portals
	if (z0 == "ground" and z1 == "office_0") or (z0 == "office_0" and z1 == "ground"):
		if nav_ready:
			var direct_off := _nav_segment_or_direct(from_pos, to_pos, nav_map, true)
			if not direct_off.is_empty():
				return direct_off
		return _route_ground_office0(from_pos, to_pos, z0 == "ground", nav_map, nav_ready)

	# Office HQ <-> Mansion (any floor): route through ground courtyard/Alameda
	if z0 == "office_0":
		var off_out := _nearest_office_outside(from_pos)
		var leg_off := _route_ground_office0(from_pos, off_out, false, nav_map, nav_ready)
		if leg_off.is_empty():
			return []
		var rest_m := _build_waypoints(off_out, to_pos, nav_map, nav_ready)
		if rest_m.is_empty():
			return []
		var ch0: Array[Vector3] = []
		ch0.append_array(leg_off)
		_append_dedup_waypoints(ch0, rest_m)
		return ch0

	if z1 == "office_0":
		var off_out2 := _nearest_office_outside(from_pos)
		var leg_to_ground := _build_waypoints(from_pos, off_out2, nav_map, nav_ready)
		if leg_to_ground.is_empty():
			return []
		var leg_into_off := _route_ground_office0(off_out2, to_pos, true, nav_map, nav_ready)
		if leg_into_off.is_empty():
			return []
		var ch1: Array[Vector3] = []
		ch1.append_array(leg_to_ground)
		_append_dedup_waypoints(ch1, leg_into_off)
		return ch1

	# Ground <-> Floor 0: try direct navmesh path across porch ramps first; fallback via porch portals.
	if (z0 == "ground" and z1 == "floor_0") or (z0 == "floor_0" and z1 == "ground"):
		if nav_ready:
			var direct := _nav_segment_or_direct(from_pos, to_pos, nav_map, true)
			if not direct.is_empty():
				return direct
		return _route_ground_floor0(from_pos, to_pos, z0 == "ground", nav_map, nav_ready)

	# Multi-step transitions chained through floor_0
	var chain: Array[Vector3] = []
	if z0 == "ground":
		var entry := _nearest_porch_inside(from_pos)
		var leg_g := _route_ground_floor0(from_pos, entry, true, nav_map, nav_ready)
		if leg_g.is_empty():
			return []
		chain.append_array(leg_g)
		var rest := _build_waypoints(entry, to_pos, nav_map, nav_ready)
		if rest.is_empty():
			return []
		_append_dedup_waypoints(chain, rest)
		return chain

	if z1 == "ground":
		var exit_in := _nearest_porch_inside(to_pos)
		var leg_in := _build_waypoints(from_pos, exit_in, nav_map, nav_ready)
		if leg_in.is_empty():
			return []
		var leg_out := _route_ground_floor0(exit_in, to_pos, false, nav_map, nav_ready)
		if leg_out.is_empty():
			return []
		chain.append_array(leg_in)
		_append_dedup_waypoints(chain, leg_out)
		return chain

	if z0 == "floor_1" and z1 == "floor_-1":
		var hub := Vector3(-11.2, WorldLevels.storey_elevation(0), 0.4)
		var l1 := _route_floor0_floor1(from_pos, hub, false, nav_map, nav_ready)
		var l2 := _route_floor0_cellar(hub, to_pos, true, nav_map, nav_ready)
		if l1.is_empty() or l2.is_empty():
			return []
		chain.append_array(l1)
		_append_dedup_waypoints(chain, l2)
		return chain

	if z0 == "floor_-1" and z1 == "floor_1":
		var hub := Vector3(-11.2, WorldLevels.storey_elevation(0), 0.4)
		var l1 := _route_floor0_cellar(from_pos, hub, false, nav_map, nav_ready)
		var l2 := _route_floor0_floor1(hub, to_pos, true, nav_map, nav_ready)
		if l1.is_empty() or l2.is_empty():
			return []
		chain.append_array(l1)
		_append_dedup_waypoints(chain, l2)
		return chain

	if (z0 == "floor_0" and z1 == "floor_1") or (z0 == "floor_1" and z1 == "floor_0"):
		return _route_floor0_floor1(from_pos, to_pos, z0 == "floor_0", nav_map, nav_ready)

	if (z0 == "floor_0" and z1 == "floor_-1") or (z0 == "floor_-1" and z1 == "floor_0"):
		return _route_floor0_cellar(from_pos, to_pos, z0 == "floor_0", nav_map, nav_ready)

	return []


func _route_floor0_floor1(from_pos: Vector3, to_pos: Vector3, going_up: bool, nav_map: RID, nav_ready: bool) -> Array[Vector3]:
	var f0_y := WorldLevels.storey_elevation(0)
	var f1_y := WorldLevels.storey_elevation(1)
	var mid_y := (f0_y + f1_y) * 0.5
	var stairs: Array = []
	for st in MansionPlan.STAIRS:
		if int(st[1]) != 0:
			continue
		var p0: Vector3 = st[2]
		var dir: Vector3 = (st[3] as Vector3).normalized()
		var run := float(st[4])
		var foot := Vector3(p0.x, f0_y, p0.z) - dir * 0.6
		var mid := Vector3(p0.x, mid_y, p0.z) + dir * (run * 0.5)
		var top := Vector3(p0.x, f1_y, p0.z) + dir * (run + 0.7)
		stairs.append({"foot": foot, "mid": mid, "top": top})

	stairs.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var pa: Vector3 = a["foot"] if going_up else a["top"]
		var pb: Vector3 = b["foot"] if going_up else b["top"]
		return from_pos.distance_squared_to(pa) < from_pos.distance_squared_to(pb)
	)

	for st in stairs:
		var enter_pt: Vector3 = st["foot"] if going_up else st["top"]
		var mid_pt: Vector3 = st["mid"]
		var exit_pt: Vector3 = st["top"] if going_up else st["foot"]
		var leg1 := _nav_segment_or_direct(from_pos, enter_pt, nav_map, nav_ready)
		var leg2 := _nav_segment_or_direct(exit_pt, to_pos, nav_map, nav_ready)
		if not leg1.is_empty() and not leg2.is_empty():
			var out: Array[Vector3] = []
			_append_dedup_waypoints(out, leg1)
			_append_dedup_waypoints(out, [mid_pt, exit_pt])
			_append_dedup_waypoints(out, leg2)
			return out
	return []


func _route_floor0_cellar(from_pos: Vector3, to_pos: Vector3, going_down: bool, nav_map: RID, nav_ready: bool) -> Array[Vector3]:
	var f0_y := WorldLevels.storey_elevation(0)
	var b1_y := WorldLevels.storey_elevation(-1)
	var mid_y := (f0_y + b1_y) * 0.5

	var cellar_spec: Array = []
	for st in MansionPlan.STAIRS:
		if str(st[0]) == "CellarStair" or int(st[1]) == -1:
			cellar_spec = st
			break
	if cellar_spec.is_empty():
		return []

	var p0: Vector3 = cellar_spec[2]
	var dir: Vector3 = (cellar_spec[3] as Vector3).normalized()
	var run := float(cellar_spec[4])
	# Bottom approach steps north onto the open 0.90m landing, east into stairwell_b1 aisle, and south into basement_hall.
	var bottom_step := Vector3(p0.x, b1_y, p0.z - 0.50)
	var turn_pt := Vector3(-8.8, b1_y, bottom_step.z)
	var bottom_approach := Vector3(-8.8, b1_y, 2.2)
	var mid := Vector3(p0.x, mid_y, p0.z) + dir * (run * 0.5)
	var top := Vector3(p0.x, f0_y, p0.z) + dir * (run + 0.45)

	var leg1 := _nav_segment_or_direct(from_pos, top if going_down else bottom_approach, nav_map, nav_ready)
	var leg2 := _nav_segment_or_direct(bottom_approach if going_down else top, to_pos, nav_map, nav_ready)
	if leg1.is_empty() or leg2.is_empty():
		return []

	var out: Array[Vector3] = []
	_append_dedup_waypoints(out, leg1)
	if going_down:
		_append_dedup_waypoints(out, [mid, bottom_step, turn_pt, bottom_approach])
	else:
		_append_dedup_waypoints(out, [turn_pt, bottom_step, mid, top])
	_append_dedup_waypoints(out, leg2)
	return out


func _route_ground_floor0(from_pos: Vector3, to_pos: Vector3, going_inside: bool, nav_map: RID, nav_ready: bool) -> Array[Vector3]:
	var f0_y := WorldLevels.storey_elevation(0)
	var portals := [
		{"in": Vector3(0.0, f0_y, 11.2), "out": Vector3(0.0, 0.0, 15.2)},
		{"in": Vector3(0.0, f0_y, -11.2), "out": Vector3(0.0, 0.0, -14.8)},
		{"in": Vector3(-19.0, f0_y, 0.0), "out": Vector3(-22.5, 0.0, 0.0)},
		{"in": Vector3(19.0, f0_y, 1.0), "out": Vector3(22.5, 0.0, 1.0)},
	]
	portals.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var pa: Vector3 = a["out"] if going_inside else a["in"]
		var pb: Vector3 = b["out"] if going_inside else b["in"]
		return from_pos.distance_squared_to(pa) < from_pos.distance_squared_to(pb)
	)
	for pr in portals:
		var enter_pt: Vector3 = pr["out"] if going_inside else pr["in"]
		var exit_pt: Vector3 = pr["in"] if going_inside else pr["out"]
		var leg1 := _nav_segment_or_direct(from_pos, enter_pt, nav_map, nav_ready)
		var leg2 := _nav_segment_or_direct(exit_pt, to_pos, nav_map, nav_ready)
		if not leg1.is_empty() and not leg2.is_empty():
			var out: Array[Vector3] = []
			_append_dedup_waypoints(out, leg1)
			_append_dedup_waypoints(out, [exit_pt])
			_append_dedup_waypoints(out, leg2)
			return out
	return []


func _route_ground_office0(from_pos: Vector3, to_pos: Vector3, going_inside: bool, nav_map: RID, nav_ready: bool) -> Array[Vector3]:
	var f0_y := WorldLevels.storey_elevation(0)
	var portals := [
		{"in": Vector3(89.2, f0_y, -7.5), "out": Vector3(84.5, 0.0, -7.5)},
		{"in": Vector3(103.0, f0_y, -1.2), "out": Vector3(103.0, 0.0, 2.8)},
	]
	portals.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var pa: Vector3 = a["out"] if going_inside else a["in"]
		var pb: Vector3 = b["out"] if going_inside else b["in"]
		return from_pos.distance_squared_to(pa) < from_pos.distance_squared_to(pb)
	)
	for pr in portals:
		var enter_pt: Vector3 = pr["out"] if going_inside else pr["in"]
		var exit_pt: Vector3 = pr["in"] if going_inside else pr["out"]
		var leg1 := _nav_segment_or_direct(from_pos, enter_pt, nav_map, nav_ready)
		var leg2 := _nav_segment_or_direct(exit_pt, to_pos, nav_map, nav_ready)
		if not leg1.is_empty() and not leg2.is_empty():
			var out: Array[Vector3] = []
			_append_dedup_waypoints(out, leg1)
			_append_dedup_waypoints(out, [exit_pt])
			_append_dedup_waypoints(out, leg2)
			return out
	return []


func _nearest_office_outside(pos: Vector3) -> Vector3:
	var candidates := [Vector3(84.5, 0.0, -7.5), Vector3(103.0, 0.0, 2.8)]
	return candidates[0] if pos.distance_squared_to(candidates[0]) <= pos.distance_squared_to(candidates[1]) else candidates[1]


func _nearest_porch_inside(pos: Vector3) -> Vector3:
	var f0_y := WorldLevels.storey_elevation(0)
	var candidates := [
		Vector3(0.0, f0_y, 11.2),
		Vector3(0.0, f0_y, -11.2),
		Vector3(-19.0, f0_y, 0.0),
		Vector3(19.0, f0_y, 1.0),
	]
	var best: Vector3 = candidates[0]
	var best_d := pos.distance_squared_to(best)
	for c: Vector3 in candidates:
		var d := pos.distance_squared_to(c)
		if d < best_d:
			best_d = d
			best = c
	return best


func _nav_segment_or_direct(from_pos: Vector3, to_pos: Vector3, nav_map: RID, nav_ready: bool) -> Array[Vector3]:
	if not nav_ready:
		return [to_pos]
	var p_from := NavigationServer3D.map_get_closest_point(nav_map, from_pos)
	var p_to := NavigationServer3D.map_get_closest_point(nav_map, to_pos)
	var snap_err := Vector2(p_to.x - to_pos.x, p_to.z - to_pos.z).length()
	if snap_err > 1.75 or absf(p_to.y - to_pos.y) > 1.25:
		return []
	var path := NavigationServer3D.map_get_path(nav_map, p_from, p_to, true)
	if path.is_empty():
		return []
	var last_pt := path[path.size() - 1]
	if Vector2(last_pt.x - p_to.x, last_pt.z - p_to.z).length() > 1.35 or absf(last_pt.y - p_to.y) > 1.2:
		return []
	var pts: Array[Vector3] = []
	for pt in path:
		if pts.is_empty() or pts[pts.size() - 1].distance_to(pt) > 0.15:
			pts.append(pt)
	if pts.is_empty():
		pts.append(p_to)
	else:
		# Ensure final exact point only when already right beside destination (never drag off NavMesh into colliders)
		var end_xz := Vector2(pts[pts.size() - 1].x - to_pos.x, pts[pts.size() - 1].z - to_pos.z).length()
		if end_xz <= 0.15 and absf(pts[pts.size() - 1].y - to_pos.y) <= 0.45:
			pts[pts.size() - 1] = Vector3(to_pos.x, p_to.y, to_pos.z)
	return pts


static func _append_dedup_waypoints(dst: Array[Vector3], src: Array) -> void:
	for p in src:
		if not (p is Vector3):
			continue
		var v := p as Vector3
		if dst.is_empty() or dst[dst.size() - 1].distance_to(v) > 0.15:
			dst.append(v)


# ============================================================================
# Seat Safety: Physics Clearance, NavMesh Escape & Seat Collision Exceptions
# ============================================================================

func _find_seat_colliders(seat_node: Node3D) -> Array[PhysicsBody3D]:
	var bodies: Array[PhysicsBody3D] = []
	if seat_node == null or not is_instance_valid(seat_node):
		return bodies
	var stack: Array[Node] = [seat_node]
	while not stack.is_empty():
		var cur: Node = stack.pop_back()
		if cur is PhysicsBody3D:
			bodies.append(cur as PhysicsBody3D)
		for child in cur.get_children():
			stack.append(child)
	return bodies


func _apply_seat_collision_exceptions(bodies: Array[PhysicsBody3D]) -> void:
	if owner_body == null or not is_instance_valid(owner_body):
		return
	for b in bodies:
		if is_instance_valid(b):
			owner_body.add_collision_exception_with(b)


func _clear_post_stand_exceptions() -> void:
	if owner_body != null and is_instance_valid(owner_body):
		for b in _post_stand_ignored_bodies:
			if is_instance_valid(b):
				owner_body.remove_collision_exception_with(b)
	_post_stand_ignored_bodies.clear()
	set_physics_process(false)


func _clear_all_seat_collision_exceptions() -> void:
	if owner_body != null and is_instance_valid(owner_body):
		for b in _sit_ignored_bodies:
			if is_instance_valid(b):
				owner_body.remove_collision_exception_with(b)
		for b in _post_stand_ignored_bodies:
			if is_instance_valid(b):
				owner_body.remove_collision_exception_with(b)
	_sit_ignored_bodies.clear()
	_post_stand_ignored_bodies.clear()
	set_physics_process(false)


func is_stand_point_physically_clear(world_pos: Vector3, extra_exclude_bodies: Array = []) -> bool:
	if owner_body == null or not is_instance_valid(owner_body) or not owner_body.is_inside_tree():
		return true
	var world_3d := owner_body.get_world_3d()
	if world_3d == null:
		return true
	var space := world_3d.direct_space_state
	if space == null:
		return true
	if _clear_capsule_shape == null:
		_clear_capsule_shape = CapsuleShape3D.new()
		_clear_capsule_shape.radius = STAND_CLEAR_RADIUS
		_clear_capsule_shape.height = STAND_CLEAR_HEIGHT
	var query := PhysicsShapeQueryParameters3D.new()
	query.shape = _clear_capsule_shape
	query.transform = Transform3D(Basis.IDENTITY, world_pos + Vector3(0.0, STAND_CLEAR_CENTER_Y, 0.0))
	query.collision_mask = owner_body.collision_mask
	query.collide_with_bodies = true
	query.collide_with_areas = false
	var exclude: Array[RID] = [owner_body.get_rid()]
	for raw_ex in extra_exclude_bodies:
		if raw_ex is PhysicsBody3D and is_instance_valid(raw_ex):
			exclude.append((raw_ex as PhysicsBody3D).get_rid())
	query.exclude = exclude
	return space.intersect_shape(query, 1).is_empty()


func _resolve_escape_hub(seat_world: Vector3, floor_y: float, front_xz: Vector3, nav_map: RID) -> Vector3:
	var candidates: Array[Vector3] = []
	if WorldLevels.is_inside_building(seat_world):
		var rid := MansionEnvironmentBuilder.get_room_id_for_position(seat_world)
		var r_spec := MansionPlan.get_room(rid)
		if r_spec.is_empty():
			r_spec = OfficeHQPlan.get_room(rid)
		if not r_spec.is_empty():
			var rc := OfficeHQPlan.room_center(r_spec) if rid.begins_with("office_") else MansionPlan.room_center(r_spec)
			var rect: Rect2 = OfficeHQPlan.room_bounds(r_spec) if rid.begins_with("office_") else MansionPlan.room_bounds(r_spec)
			candidates.append(Vector3(rc.x, floor_y, rc.y))
			candidates.append(Vector3(rect.position.x + 1.1, floor_y, rc.y))
			candidates.append(Vector3(rect.end.x - 1.1, floor_y, rc.y))
			candidates.append(Vector3(rc.x, floor_y, rect.position.y + 1.1))
			candidates.append(Vector3(rc.x, floor_y, rect.end.y - 1.1))
		if OfficeHQPlan.is_inside_office(seat_world):
			candidates.append(Vector3(102.0, floor_y, -12.0))
			candidates.append(Vector3(103.0, floor_y, -3.0))
		var storey := WorldLevels.storey_for_height(floor_y)
		if storey == -1:
			candidates.append(Vector3(-13.0, floor_y, -2.5))
		elif storey == 1:
			candidates.append(Vector3(0.0, floor_y, -1.5))
		else:
			candidates.append(Vector3(0.0, floor_y, 2.0))
	else:
		var out_pt := seat_world + front_xz * 2.5
		out_pt.y = floor_y
		candidates.append(out_pt)
		candidates.append(Vector3(0.0, 0.0, 17.5))

	for c in candidates:
		var snapped := NavigationServer3D.map_get_closest_point(nav_map, c)
		# Higher than this is the top of some object (a fire pit, a low table), not the floor.
		if absf(snapped.y - floor_y) <= 0.40:
			return snapped
	return NavigationServer3D.map_get_closest_point(nav_map, candidates[candidates.size() - 1])


func resolve_safe_seat_stand_point(
	seat_world: Vector3,
	floor_y: float,
	front_world: Vector3,
	kind: String,
	preferred_approach: Vector3,
	nav_map: RID,
	nav_ready: bool,
	ignore_occupancy: bool = false,
	max_path_checks: int = -1
) -> Dictionary:
	var front_xz := Vector3(front_world.x, 0.0, front_world.z)
	if front_xz.length_squared() > 0.0001:
		front_xz = front_xz.normalized()
	else:
		front_xz = Vector3(0.0, 0.0, 1.0)

	var candidates: Array[Vector3] = []
	if preferred_approach.is_finite():
		candidates.append(Vector3(preferred_approach.x, floor_y, preferred_approach.z))

	var angles: Array[float] = [0.0, 45.0, -45.0, 90.0, -90.0, 135.0, -135.0, 180.0]
	if kind == "chair":
		angles = [180.0, 135.0, -135.0, 90.0, -90.0, 45.0, -45.0, 0.0]
	var radii: Array[float] = [0.80, 1.00, 1.25]
	for r in radii:
		for ang in angles:
			var dir := front_xz.rotated(Vector3.UP, deg_to_rad(ang))
			candidates.append(Vector3(seat_world.x + dir.x * r, floor_y, seat_world.z + dir.z * r))

	var has_usable_nav := nav_ready and nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0
	var hub_nav := Vector3.ZERO
	if has_usable_nav:
		hub_nav = _resolve_escape_hub(seat_world, floor_y, front_xz, nav_map)

	for cand in candidates:
		if not WorldLevels.is_inside_building(cand) and not EstateLotMap.is_point_reachable(cand.x, cand.z):
			continue
		var test_pt := cand
		var nav_pt := cand
		if has_usable_nav:
			var p_nav := NavigationServer3D.map_get_closest_point(nav_map, cand)
			if Vector2(p_nav.x - cand.x, p_nav.z - cand.z).length() > 0.30 or absf(p_nav.y - floor_y) > 0.65:
				continue
			nav_pt = p_nav
			test_pt = Vector3(p_nav.x, floor_y, p_nav.z)
		if not ignore_occupancy and _is_position_occupied(test_pt):
			continue
		if not is_stand_point_physically_clear(test_pt):
			continue
		if has_usable_nav:
			# Planning caps the escape-path queries per seat (a seat whose room cannot reach
			# its hub used to run ~25 of them, ~12 ms); standing up keeps the full search.
			if max_path_checks >= 0:
				if max_path_checks == 0:
					break
				max_path_checks -= 1
			var esc_path := NavigationServer3D.map_get_path(nav_map, nav_pt, hub_nav, true)
			if esc_path.is_empty():
				continue
			var last_pt := esc_path[esc_path.size() - 1]
			if Vector2(last_pt.x - hub_nav.x, last_pt.z - hub_nav.z).length() > 1.35 or absf(last_pt.y - hub_nav.y) > 1.0:
				continue
		return {"ok": true, "pos": test_pt}

	return {"ok": false}


func _stand_up_from_seat() -> void:
	if not _is_seated or owner_body == null or not is_instance_valid(owner_body):
		_is_seated = false
		return

	var floor_y := _sit_seat_node.global_position.y if (_sit_seat_node != null and is_instance_valid(_sit_seat_node)) else _sit_floor_y
	var nav_map := _get_navigation_map()
	var nav_region := _find_navigation_region()
	var nav_ready := nav_region != null and nav_region.navigation_mesh != null and nav_region.navigation_mesh.get_polygon_count() > 0 and nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0

	var exit_pos := Vector3.ZERO
	var found_exit := false

	if _sit_approach_world.is_finite() and is_stand_point_physically_clear(_sit_approach_world) and not _is_position_occupied(_sit_approach_world):
		exit_pos = _sit_approach_world
		found_exit = true
	elif _sit_return_world.is_finite() and is_stand_point_physically_clear(_sit_return_world) and not _is_position_occupied(_sit_return_world):
		exit_pos = _sit_return_world
		found_exit = true

	if not found_exit:
		var res := resolve_safe_seat_stand_point(
			_sit_seat_world,
			floor_y,
			_sit_front_world,
			_sit_seat_kind,
			_sit_approach_world,
			nav_map,
			nav_ready,
			false
		)
		if bool(res.get("ok", false)):
			exit_pos = res["pos"]
			found_exit = true

	if not found_exit:
		var res_ignore_occ := resolve_safe_seat_stand_point(
			_sit_seat_world,
			floor_y,
			_sit_front_world,
			_sit_seat_kind,
			_sit_approach_world,
			nav_map,
			nav_ready,
			true
		)
		if bool(res_ignore_occ.get("ok", false)):
			exit_pos = res_ignore_occ["pos"]
			found_exit = true

	if not found_exit and nav_ready:
		var hub := _resolve_escape_hub(_sit_seat_world, floor_y, _sit_front_world, nav_map)
		if is_stand_point_physically_clear(hub):
			exit_pos = hub
			found_exit = true

	if not found_exit:
		if _sit_return_world.is_finite() and is_stand_point_physically_clear(_sit_return_world):
			exit_pos = _sit_return_world
		else:
			exit_pos = _sit_approach_world

	if exit_pos.is_finite():
		owner_body.settle_at(exit_pos)
	owner_body.stand_from_seat()
	owner_body.velocity = Vector3.ZERO
	_is_seated = false

	_clear_post_stand_exceptions()
	if not _sit_ignored_bodies.is_empty():
		_post_stand_ignored_bodies = _sit_ignored_bodies.duplicate()
		_sit_ignored_bodies.clear()
		_post_stand_clear_origin = _sit_seat_world
		_post_stand_timer = POST_STAND_CLEAR_TIMEOUT
		set_physics_process(true)
	_sit_seat_node = null


func _recover_from_walk_stall() -> void:
	if owner_body == null or not is_instance_valid(owner_body) or not owner_body.is_inside_tree():
		return
	if is_stand_point_physically_clear(owner_body.global_position):
		return
	var nav_map := _get_navigation_map()
	var nav_region := _find_navigation_region()
	var nav_ready := nav_region != null and nav_region.navigation_mesh != null and nav_region.navigation_mesh.get_polygon_count() > 0 and nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0
	if nav_ready:
		var p_nav := NavigationServer3D.map_get_closest_point(nav_map, owner_body.global_position)
		if p_nav.distance_to(owner_body.global_position) <= 1.2 and is_stand_point_physically_clear(p_nav):
			owner_body.global_position = p_nav


# ============================================================================
# Scene & Occupancy Helpers
# ============================================================================

func _get_navigation_map() -> RID:
	if owner_body == null or not owner_body.is_inside_tree():
		return RID()
	return owner_body.get_world_3d().navigation_map


func _find_navigation_region() -> NavigationRegion3D:
	var estate := _find_estate_root()
	if estate != null:
		var nr := estate.get_node_or_null("NavigationRegion3D") as NavigationRegion3D
		if nr != null:
			return nr
	if owner_body != null and owner_body.is_inside_tree():
		return owner_body.get_tree().root.find_child("NavigationRegion3D", true, false) as NavigationRegion3D
	return null


func _find_estate_root() -> Node3D:
	if owner_body == null or not owner_body.is_inside_tree():
		return null
	var tree := owner_body.get_tree()
	if tree == null or tree.root == null:
		return null
	# Cached: a recursive find_child over the whole world (thousands of nodes) on every call
	# was one of the main costs of activity planning.
	if is_instance_valid(_estate_cache):
		var cached := _estate_cache as Node3D
		if cached.is_inside_tree() and not cached.is_queued_for_deletion() and cached.get_tree() == tree:
			return cached
	var found := tree.root.find_child("MansionEstate", true, false) as Node3D
	_estate_cache = found
	return found


## Estate prop used as a point of interest, looked up once per estate instance.
static func _estate_poi_node(estate: Node3D, node_name: String) -> Node3D:
	if _estate_poi_cache_owner != estate.get_instance_id():
		_estate_poi_cache.clear()
		_estate_poi_cache_owner = estate.get_instance_id()
	if _estate_poi_cache.has(node_name):
		var cached = _estate_poi_cache[node_name]
		if cached == null:
			return null
		if is_instance_valid(cached) and (cached as Node).is_inside_tree():
			return cached as Node3D
	var found := estate.find_child(node_name, true, false) as Node3D
	_estate_poi_cache[node_name] = found
	return found


func _capture_occupancy_snapshot() -> void:
	_occupancy_snapshot.clear()
	_occupancy_snapshot_active = false
	if owner_body == null or not owner_body.is_inside_tree():
		return
	var tree := owner_body.get_tree()
	if tree == null:
		return
	for grp in ["master_player", "ai_agents", "session_bots", "ambient_npcs"]:
		for raw in tree.get_nodes_in_group(grp):
			if not is_instance_valid(raw) or raw == owner_body or not (raw is Node3D):
				continue
			var n := raw as Node3D
			if n.visible:
				_occupancy_snapshot.append(n.global_position)
	_occupancy_snapshot_active = true


func _is_position_occupied(pos: Vector3) -> bool:
	if owner_body == null or not owner_body.is_inside_tree():
		return false
	if _occupancy_snapshot_active:
		for ap in _occupancy_snapshot:
			if absf(ap.y - pos.y) <= OCCUPANCY_RADIUS_Y and Vector2(ap.x - pos.x, ap.z - pos.z).length() <= OCCUPANCY_RADIUS_XZ:
				return true
		return false
	var tree := owner_body.get_tree()
	if tree == null:
		return false
	for grp in ["master_player", "ai_agents", "session_bots", "ambient_npcs"]:
		for raw in tree.get_nodes_in_group(grp):
			if not is_instance_valid(raw) or raw == owner_body or not (raw is Node3D):
				continue
			var n := raw as Node3D
			if not n.visible:
				continue
			if absf(n.global_position.y - pos.y) <= OCCUPANCY_RADIUS_Y:
				if Vector2(n.global_position.x - pos.x, n.global_position.z - pos.z).length() <= OCCUPANCY_RADIUS_XZ:
					return true
	return false


func _shuffle_array(arr: Array) -> void:
	for i in range(arr.size() - 1, 0, -1):
		var j := _rng.randi_range(0, i)
		var tmp = arr[i]
		arr[i] = arr[j]
		arr[j] = tmp


func _weighted_shuffle_candidates(arr: Array, weight_by_spot: Dictionary, weight_by_room: Dictionary) -> void:
	if arr.size() <= 1:
		return
	if weight_by_spot.is_empty() and weight_by_room.is_empty():
		_shuffle_array(arr)
		return
	var scored: Array = []
	for item in arr:
		var d := item as Dictionary
		var sid := str(d.get("spot_id", ""))
		var rid := str(d.get("room_id", ""))
		var w := float(weight_by_spot.get(sid, weight_by_room.get(rid, 1.0)))
		# Efraimidis-Spirakis weighted random key: u^(1/w)
		var u := clampf(_rng.randf(), 0.0001, 0.9999)
		var key := pow(u, 1.0 / maxf(w, 0.05))
		scored.append({"item": d, "key": key})
	scored.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return float(a["key"]) > float(b["key"])
	)
	for i in range(scored.size()):
		arr[i] = scored[i]["item"]


# ============================================================================
# Socializing ("conversa de mentirinha" between 2 idle NPCs) & Registry Lookups
# ============================================================================

func _get_zone_registry() -> SemanticZoneRegistryScript:
	if _zone_registry_override != null:
		return _zone_registry_override
	if owner_body != null and owner_body.is_inside_tree():
		var tree := owner_body.get_tree()
		if tree != null and tree.root != null:
			var ctx := tree.root.find_child("MansionEnvironmentContext", true, false)
			if ctx != null and ctx.has_method("get_zone_registry"):
				var r: Variant = ctx.call("get_zone_registry")
				if r is SemanticZoneRegistryScript:
					return r as SemanticZoneRegistryScript
	var estate := _find_estate_root()
	var builder := _find_builder_world()
	if estate == null and builder == null:
		return null
	if _local_zone_registry == null or _local_registry_age >= 5.0:
		_local_zone_registry = SemanticZoneRegistryScript.new()
		_local_zone_registry.rebuild_from_world(estate, builder)
		_local_registry_age = 0.0
	return _local_zone_registry


func _find_builder_world() -> Node3D:
	if owner_body == null or not owner_body.is_inside_tree():
		return null
	var tree := owner_body.get_tree()
	if tree == null or tree.root == null:
		return null
	return tree.root.find_child("BuilderWorld", true, false) as Node3D


func _get_world_hour() -> float:
	if _world_clock_override != null:
		return _world_clock_override.hours
	if owner_body != null and owner_body.is_inside_tree():
		var tree := owner_body.get_tree()
		if tree != null and tree.root != null:
			for root_child in tree.root.get_children():
				var wc: Variant = root_child.get("world_clock")
				if wc is WorldClock:
					return (wc as WorldClock).hours
	return 14.0


func _is_partner_eligible(other: MaidAutonomousLife) -> bool:
	if other == null or other == self or not is_instance_valid(other):
		return false
	if not other.allow_socializing or not other._can_run():
		return false
	if not (other.state == State.IDLE or (other.state == State.WALKING and str(other._current_activity.get("type", "")) == "stroll")):
		return false
	var oid := get_owner_id()
	var other_oid := other.get_owner_id()
	if oid.is_empty() or other_oid.is_empty() or oid == other_oid:
		return false
	if _social_partners.has(oid) or _social_partners.has(other_oid):
		return false
	if absf(owner_body.global_position.y - other.owner_body.global_position.y) > 1.0:
		return false
	if _office_only_standby or other._office_only_standby:
		if not OfficeHQPlan.is_inside_office(owner_body.global_position, 0.5) or not OfficeHQPlan.is_inside_office(other.owner_body.global_position, 0.5):
			return false
	var xz_dist := Vector2(
		owner_body.global_position.x - other.owner_body.global_position.x,
		owner_body.global_position.z - other.owner_body.global_position.z
	).length()
	return xz_dist <= SOCIAL_MAX_RANGE_M


func _has_available_social_partner() -> bool:
	var oid := get_owner_id()
	if _social_partners.has(oid):
		return false
	for key in _active_controllers.keys():
		var other := _active_controllers[key] as MaidAutonomousLife
		if _is_partner_eligible(other):
			return true
	return false


func _try_start_socializing(nav_map: RID, nav_ready: bool) -> bool:
	var oid := get_owner_id()
	if _social_partners.has(oid) or not allow_socializing:
		return false

	var candidates: Array[MaidAutonomousLife] = []
	for key in _active_controllers.keys():
		var other := _active_controllers[key] as MaidAutonomousLife
		if _is_partner_eligible(other):
			candidates.append(other)
	if candidates.is_empty():
		return false
	_shuffle_array(candidates)

	var has_estate := _find_estate_root() != null
	var floor_y := owner_body.global_position.y
	for partner in candidates:
		var p_self_cur := owner_body.global_position
		var p_other_cur := partner.owner_body.global_position
		var mid := Vector3((p_self_cur.x + p_other_cur.x) * 0.5, floor_y, (p_self_cur.z + p_other_cur.z) * 0.5)
		var base_dir := Vector3(p_other_cur.x - p_self_cur.x, 0.0, p_other_cur.z - p_self_cur.z)
		if base_dir.length_squared() < 0.001:
			base_dir = Vector3(1.0, 0.0, 0.0)
		else:
			base_dir = base_dir.normalized()

		var half_sep := SOCIAL_PAIR_DIST_M * 0.5
		var angles := [0.0, 35.0, -35.0, 75.0, -75.0, 110.0, -110.0]
		var anchors: Array[Vector3] = [mid, Vector3(p_other_cur.x, floor_y, p_other_cur.z), Vector3(p_self_cur.x, floor_y, p_self_cur.z)]

		for anc: Vector3 in anchors:
			for ang in angles:
				var dir := base_dir.rotated(Vector3.UP, deg_to_rad(ang))
				var pt_a: Vector3 = anc - dir * half_sep
				var pt_b: Vector3 = anc + dir * half_sep
				if has_estate:
					if not (WorldLevels.is_inside_building(pt_a) or EstateLotMap.is_point_reachable(pt_a.x, pt_a.z)):
						continue
					if not (WorldLevels.is_inside_building(pt_b) or EstateLotMap.is_point_reachable(pt_b.x, pt_b.z)):
						continue
				if _office_only_standby or partner._office_only_standby:
					if not OfficeHQPlan.is_inside_office(pt_a, 0.5) or not OfficeHQPlan.is_inside_office(pt_b, 0.5):
						continue
				if nav_ready and nav_map.is_valid():
					var na := NavigationServer3D.map_get_closest_point(nav_map, pt_a)
					var nb := NavigationServer3D.map_get_closest_point(nav_map, pt_b)
					if Vector2(na.x - pt_a.x, na.z - pt_a.z).length() > 0.40 or absf(na.y - floor_y) > 0.65:
						continue
					if Vector2(nb.x - pt_b.x, nb.z - pt_b.z).length() > 0.40 or absf(nb.y - floor_y) > 0.65:
						continue
					pt_a = na
					pt_b = nb
				if not is_stand_point_physically_clear(pt_a) or not partner.is_stand_point_physically_clear(pt_b):
					continue
				var wps_a := _build_waypoints(p_self_cur, pt_a, nav_map, nav_ready)
				var wps_b := partner._build_waypoints(p_other_cur, pt_b, nav_map, nav_ready)
				if wps_a.is_empty() or wps_b.is_empty():
					continue

				var partner_oid := partner.get_owner_id()
				var icon := _pick_social_icon(anc)
				var dur := _rng.randf_range(social_min_sec, social_max_sec)

				release_owner_spots(oid)
				partner.release_owner_spots(partner_oid)
				_social_partners[oid] = partner_oid
				_social_partners[partner_oid] = oid

				_current_activity = {
					"type": "socialize",
					"spot_id": "social:%s" % partner_oid,
					"partner_id": partner_oid,
					"partner_pos": pt_b,
					"target_pos": pt_a,
					"duration": dur,
					"icon": icon,
				}
				current_spot_id = str(_current_activity["spot_id"])
				_waypoints = wps_a
				_begin_walk()

				partner._accept_social_invite(oid, pt_a, pt_b, wps_b, dur, icon)
				return true

	return false


func _accept_social_invite(
	partner_oid: String,
	partner_pos: Vector3,
	my_pos: Vector3,
	wps: Array[Vector3],
	dur: float,
	icon: String
) -> void:
	if _is_seated:
		_stand_up_from_seat()
	_current_activity = {
		"type": "socialize",
		"spot_id": "social:%s" % partner_oid,
		"partner_id": partner_oid,
		"partner_pos": partner_pos,
		"target_pos": my_pos,
		"duration": dur,
		"icon": icon,
	}
	current_spot_id = str(_current_activity["spot_id"])
	_waypoints = wps
	_begin_walk()


func _pick_social_icon(pos: Vector3) -> String:
	var reg: SemanticZoneRegistryScript = _get_zone_registry()
	if reg != null:
		var z: Dictionary = reg.get_zone_for_position(pos)
		if z.is_empty():
			var room_id := MansionEnvironmentBuilder.get_room_id_for_position(pos)
			z = reg.get_zone(room_id)
		var zt := str(z.get("zone_type", ""))
		if zt == "coffee_lounge":
			return "☕"
		if zt in ["pool_resort", "spa", "garden_patio"]:
			return "✨"
	if OfficeHQPlan.is_inside_office(pos):
		var or_id := OfficeHQPlan.room_at(pos.x, pos.z, 0)
		if or_id == "office_coffee_lounge":
			return "☕"
	return "💬"


func _break_social_pair(notify_partner: bool = true) -> void:
	var oid := get_owner_id()
	var partner_id := str(_social_partners.get(oid, _social_partner_id))
	if _social_partners.has(oid):
		_social_partners.erase(oid)
	if not partner_id.is_empty() and str(_social_partners.get(partner_id, "")) == oid:
		_social_partners.erase(partner_id)
	_social_partner_id = ""
	_social_icon = ""
	if owner_body != null and is_instance_valid(owner_body):
		if owner_body.has_meta("social_icon"):
			owner_body.remove_meta("social_icon")
		if owner_body.has_meta("social_partner_id"):
			owner_body.remove_meta("social_partner_id")
	if notify_partner and not partner_id.is_empty() and _active_controllers.has(partner_id):
		var partner_ctrl := _active_controllers[partner_id] as MaidAutonomousLife
		if partner_ctrl != null and is_instance_valid(partner_ctrl):
			if partner_ctrl.state == State.SOCIALIZING or str(partner_ctrl._current_activity.get("type", "")) == "socialize":
				partner_ctrl._on_social_partner_left()


func _on_social_partner_left() -> void:
	_social_partner_id = ""
	_social_icon = ""
	_hide_social_badge()
	if owner_body != null and is_instance_valid(owner_body):
		if owner_body.has_meta("social_icon"):
			owner_body.remove_meta("social_icon")
		if owner_body.has_meta("social_partner_id"):
			owner_body.remove_meta("social_partner_id")
	if state == State.SOCIALIZING or str(_current_activity.get("type", "")) == "socialize":
		if _can_run():
			_enter_idle_state(_rng.randf_range(0.6, 1.4))
		else:
			yield_control()


func _show_social_badge(icon: String) -> void:
	if owner_body == null or not is_instance_valid(owner_body):
		return
	owner_body.set_meta("social_icon", icon)
	owner_body.set_meta("social_partner_id", _social_partner_id)
	if _social_badge == null or not is_instance_valid(_social_badge):
		_social_badge = Label3D.new()
		_social_badge.name = "SocialBadge3D"
		_social_badge.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		_social_badge.no_depth_test = true
		_social_badge.pixel_size = 0.0055
		_social_badge.font_size = 36
		_social_badge.outline_size = 8
		_social_badge.outline_modulate = Color(0.06, 0.05, 0.12, 0.9)
		_social_badge.position = Vector3(0.0, owner_body.visual_top_height() + 0.35, 0.0)
		_social_badge.render_priority = 8
		owner_body.add_child(_social_badge)
	_social_badge.text = icon
	_social_badge.visible = not icon.is_empty()


func _hide_social_badge() -> void:
	if _social_badge != null and is_instance_valid(_social_badge):
		_social_badge.visible = false
	if owner_body != null and is_instance_valid(owner_body):
		if owner_body.has_meta("social_icon"):
			owner_body.remove_meta("social_icon")
		if owner_body.has_meta("social_partner_id"):
			owner_body.remove_meta("social_partner_id")


static func _dir_string_to_vector(dir_str: String) -> Vector3:
	match dir_str.strip_edges().to_lower():
		"north":
			return Vector3(0.0, 0.0, -1.0)
		"northeast":
			return Vector3(1.0, 0.0, -1.0).normalized()
		"east":
			return Vector3(1.0, 0.0, 0.0)
		"southeast":
			return Vector3(1.0, 0.0, 1.0).normalized()
		"south":
			return Vector3(0.0, 0.0, 1.0)
		"southwest":
			return Vector3(-1.0, 0.0, 1.0).normalized()
		"west":
			return Vector3(-1.0, 0.0, 0.0)
		"northwest":
			return Vector3(-1.0, 0.0, -1.0).normalized()
	return Vector3(0.0, 0.0, 1.0)


static func _vector_to_8dir(v: Vector2) -> String:
	if v.length_squared() < 0.0001:
		return "south"
	var a := rad_to_deg(atan2(v.y, v.x))
	if a < 0.0:
		a += 360.0
	if a >= 337.5 or a < 22.5:
		return "east"
	elif a < 67.5:
		return "southeast"
	elif a < 112.5:
		return "south"
	elif a < 157.5:
		return "southwest"
	elif a < 202.5:
		return "west"
	elif a < 247.5:
		return "northwest"
	elif a < 292.5:
		return "north"
	return "northeast"
