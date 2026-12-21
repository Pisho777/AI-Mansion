class_name AmbientSimNPC
extends Character2DIn3D

## Local Ambient Simulation NPC (explicitly labeled [Simulação]).
## Walks with the same NpcMover as every other AI to stroll between Mansion rooms
## and use furniture states (reading, drinking, resting). Never represents real AI execution.

const MaidAutonomousLifeScript := preload("res://scripts/bots/maid_autonomous_life.gd")

@export var walk_speed: float = 1.7

var _mover := NpcMover.new()
var _route: Array[Vector3] = []
var waypoints: Array[Dictionary] = [
	# Interior waypoints stand on the first floor (foundation top, WorldLevels Y = 0.5).
	# VIS-C plan: reading room, Salão, kitchen, library, front garden.
	{"pos": Vector3(-7.0, 0.5, 0.2), "anim": "sitting_south", "dir": "south"},
	{"pos": Vector3(0.0, 0.5, 1.8), "anim": "idle_south", "dir": "south"},
	{"pos": Vector3(20.5, 0.5, 7.2), "anim": "drinking", "dir": "south"},
	{"pos": Vector3(-16.6, 0.5, -1.0), "anim": "reading", "dir": "south"},
	{"pos": Vector3(1.5, 0.0, 18.8), "anim": "idle_south", "dir": "south"},
]
var _wp_index: int = 0
var _dwell_timer: float = 3.0
var _moving: bool = false
var _reserved_spot_id: String = ""
const RETRY_SEC := 3.0

func _ready() -> void:
	character_id = "clara_sim"
	display_name = "Clara [Simulação]"
	metadata_path = "res://assets/characters/hermes/hermes.json"
	super._ready()
	NpcMover.apply_collision_layers(self)
	_mover.setup(self)
	add_to_group("ambient_npcs")
	add_to_group(WorldNameplates.GROUP)

	call_deferred("_start_next_waypoint")

func _exit_tree() -> void:
	_mover.cancel()
	MaidAutonomousLifeScript.release_owner_spots(character_id)

func get_nameplate_info() -> Dictionary:
	var info := super.get_nameplate_info()
	info["name"] = "Clara"
	info["state"] = "simulated"
	info["subtitle"] = "personagem de ambiente"
	return info

func _start_next_waypoint() -> void:
	if not visible or waypoints.is_empty():
		return
	stand_from_seat()
	MaidAutonomousLifeScript.release_owner_spots(character_id)
	_reserved_spot_id = ""
	var chosen := _wp_index
	for offset in range(waypoints.size()):
		var idx := (_wp_index + offset) % waypoints.size()
		var cand: Dictionary = waypoints[idx]
		var anim := str(cand.get("anim", ""))
		var pos := cand["pos"] as Vector3
		var spot_id := _resolve_waypoint_spot_id(idx, pos, anim)
		if spot_id != "" and (MaidAutonomousLifeScript.is_spot_reserved(spot_id, character_id) or _is_spot_physically_occupied(pos)):
			continue
		if spot_id != "" and not MaidAutonomousLifeScript.reserve_spot(spot_id, character_id):
			continue
		chosen = idx
		_reserved_spot_id = spot_id
		break
	_wp_index = chosen
	var wp: Dictionary = waypoints[_wp_index]
	_route = NpcPathPlanner.plan(get_tree(), get_world_3d().navigation_map, global_position, wp["pos"] as Vector3) if is_inside_tree() else ([] as Array[Vector3])
	_moving = not _route.is_empty()
	if _moving:
		_mover.start(_route, walk_speed, 0.45)
	else:
		# The mesh is still being built, or there is no way there now: try again soon.
		_retry_same = not _ever_walked
		_dwell_timer = RETRY_SEC

func _physics_process(delta: float) -> void:
	if not visible or process_mode == PROCESS_MODE_DISABLED:
		if _reserved_spot_id != "":
			MaidAutonomousLifeScript.release_owner_spots(character_id)
			_reserved_spot_id = ""
		return
	if not _moving:
		_mover.motor.move(delta, Vector3.ZERO)
		_dwell_timer -= delta
		if _dwell_timer <= 0.0:
			if not _retry_same:
				_wp_index = (_wp_index + 1) % waypoints.size()
			_retry_same = false
			_start_next_waypoint()
		return

	match _mover.step(delta):
		NpcMover.Result.ARRIVED:
			_ever_walked = true
			_moving = false
			_dwell_timer = 4.5
			var wp: Dictionary = waypoints[_wp_index]
			if _is_seat_waypoint(wp):
				_take_seat(wp)
			var dir_str := str(wp.get("dir", "south"))
			facing = dir_str
			play_state_animation(str(wp.get("anim", "idle_south")))
			if chibi_visual != null:
				chibi_visual.face_world_vector(MaidAutonomousLifeScript._dir_string_to_vector(dir_str))
		NpcMover.Result.STUCK:
			_moving = false
			_dwell_timer = RETRY_SEC
			play_directional_animation(false)

var _ever_walked: bool = false
var _retry_same: bool = false

func _is_seat_waypoint(wp: Dictionary) -> bool:
	return str(wp.get("anim", "")).begins_with("sitting")

## Beside the chair already: sit on it, unless somebody else did.
func _take_seat(wp: Dictionary) -> void:
	var pos := wp["pos"] as Vector3
	if not _is_spot_physically_occupied(pos) and global_position.distance_to(pos) <= SLIDE_MAX:
		velocity = Vector3.ZERO
		settle_at(pos)
		sit_on(SeatFit.find_seat(get_tree(), pos), pos, MaidAutonomousLifeScript._dir_string_to_vector(str(wp.get("dir", "south"))))

func _resolve_waypoint_spot_id(idx: int, pos: Vector3, anim: String) -> String:
	if not anim.begins_with("sitting"):
		return ""
	var tree := get_tree()
	if tree != null:
		for raw_s in tree.get_nodes_in_group(MaidAutonomousLifeScript.SEAT_GROUP):
			if raw_s is Node3D:
				var n := raw_s as Node3D
				if absf(n.global_position.y - pos.y) <= 1.0 and Vector2(n.global_position.x - pos.x, n.global_position.z - pos.z).length() <= 1.5:
					var info: Variant = n.get_meta("seat_info", {})
					if info is Dictionary:
						return "seat:%s" % str((info as Dictionary).get("id", n.name))
					return "seat:%s" % n.name
	return "seat:clara_wp_%d" % idx

func _is_spot_physically_occupied(pos: Vector3) -> bool:
	var tree := get_tree()
	if tree == null:
		return false
	for grp in ["master_player", "ai_agents", "session_bots"]:
		for raw in tree.get_nodes_in_group(grp):
			if not is_instance_valid(raw) or not (raw is Node3D):
				continue
			var n := raw as Node3D
			if not n.visible:
				continue
			if absf(n.global_position.y - pos.y) <= MaidAutonomousLifeScript.OCCUPANCY_RADIUS_Y:
				if Vector2(n.global_position.x - pos.x, n.global_position.z - pos.z).length() <= MaidAutonomousLifeScript.OCCUPANCY_RADIUS_XZ:
					return true
	return false
