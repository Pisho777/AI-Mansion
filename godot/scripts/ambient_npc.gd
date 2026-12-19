class_name AmbientSimNPC
extends Character2DIn3D

## Local Ambient Simulation NPC (explicitly labeled [Simulação]).
## Uses NavigationAgent3D over NavigationRegion3D to stroll between Mansion rooms
## and use furniture states (reading, drinking, resting). Never represents real AI execution.

const MaidAutonomousLifeScript := preload("res://scripts/bots/maid_autonomous_life.gd")

@export var walk_speed: float = 2.0

var nav_agent: NavigationAgent3D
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
## Teleport fallback for waypoints that cannot be reached on foot.
const SEAT_STALL_SEC := 2.5
const SEAT_ARRIVE_DIST := 0.9
var _stall_timer: float = 0.0
var _last_progress_pos: Vector3 = Vector3.ZERO

func _ready() -> void:
	character_id = "clara_sim"
	display_name = "Clara [Simulação]"
	metadata_path = "res://assets/characters/hermes/hermes.json"
	floor_max_angle = deg_to_rad(46.0)
	floor_snap_length = 0.25
	super._ready()
	NpcMover.apply_collision_layers(self)
	add_to_group("ambient_npcs")
	add_to_group(WorldNameplates.GROUP)

	nav_agent = NavigationAgent3D.new()
	nav_agent.path_desired_distance = 0.45
	nav_agent.target_desired_distance = 0.45
	add_child(nav_agent)

	call_deferred("_start_next_waypoint")

func _exit_tree() -> void:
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
	nav_agent.target_position = wp["pos"] as Vector3
	_stall_timer = 0.0
	_last_progress_pos = global_position
	_moving = true

func _physics_process(delta: float) -> void:
	if not visible or process_mode == PROCESS_MODE_DISABLED:
		if _reserved_spot_id != "":
			MaidAutonomousLifeScript.release_owner_spots(character_id)
			_reserved_spot_id = ""
		return
	# Gravity: the first floor sits 0.5 m above the garden on the foundation.
	if not is_on_floor():
		velocity.y -= 18.0 * delta
	else:
		velocity.y = 0.0

	if not _moving:
		velocity.x = 0.0
		velocity.z = 0.0
		move_and_slide()
		_dwell_timer -= delta
		if _dwell_timer <= 0.0:
			_wp_index = (_wp_index + 1) % waypoints.size()
			_start_next_waypoint()
		return

	if nav_agent.is_navigation_finished():
		_moving = false
		_dwell_timer = 4.5
		var wp: Dictionary = waypoints[_wp_index]
		if _is_seat_waypoint(wp) and global_position.distance_to(wp["pos"] as Vector3) > SEAT_ARRIVE_DIST:
			# The path ended short of the chair (unreachable target).
			_teleport_to_waypoint(wp)
		var dir_str := str(wp.get("dir", "south"))
		facing = dir_str
		play_state_animation(str(wp.get("anim", "idle_south")))
		if chibi_visual != null:
			chibi_visual.face_world_vector(MaidAutonomousLifeScript._dir_string_to_vector(dir_str))
		return

	var next_pt := nav_agent.get_next_path_position()
	var dir := (next_pt - global_position)
	dir.y = 0.0
	if dir.length() > 0.05:
		var steer := NpcMover.avoidance(self, dir.normalized(), walk_speed, not NpcPathPlanner.stair_at(global_position).is_empty())
		dir = steer["dir"]
		velocity.x = dir.x * walk_speed * float(steer["speed"])
		velocity.z = dir.z * walk_speed * float(steer["speed"])
		facing = _dir_to_8way(Vector2(dir.x, dir.z))
		play_directional_animation(true)
		if chibi_visual != null:
			chibi_visual.face_world_vector(dir)
	else:
		velocity.x = 0.0
		velocity.z = 0.0
	move_and_slide()
	if global_position.distance_to(_last_progress_pos) >= 0.05:
		_last_progress_pos = global_position
		_stall_timer = 0.0
		return
	_stall_timer += delta
	if _stall_timer >= SEAT_STALL_SEC:
		_teleport_to_waypoint(waypoints[_wp_index])
		_stall_timer = 0.0

func _is_seat_waypoint(wp: Dictionary) -> bool:
	return str(wp.get("anim", "")).begins_with("sitting")

func _teleport_to_waypoint(wp: Dictionary) -> void:
	var pos := wp["pos"] as Vector3
	if _is_spot_physically_occupied(pos):
		return
	velocity = Vector3.ZERO
	global_position = pos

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

func _dir_to_8way(v: Vector2) -> String:
	var a := rad_to_deg(atan2(v.y, v.x))
	if a >= -22.5 and a < 22.5:
		return "east"
	if a >= 22.5 and a < 67.5:
		return "southeast"
	if a >= 67.5 and a < 112.5:
		return "south"
	if a >= 112.5 and a < 157.5:
		return "southwest"
	if a >= -67.5 and a < -22.5:
		return "northeast"
	if a >= -112.5 and a < -67.5:
		return "north"
	if a >= -157.5 and a < -112.5:
		return "northwest"
	return "west"
