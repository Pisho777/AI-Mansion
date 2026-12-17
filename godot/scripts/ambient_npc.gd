class_name AmbientSimNPC
extends Character2DIn3D

## Local Ambient Simulation NPC (explicitly labeled [Simulação]).
## Uses NavigationAgent3D over NavigationRegion3D to stroll between Mansion rooms
## and use furniture states (reading, drinking, resting). Never represents real AI execution.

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

func _ready() -> void:
	character_id = "clara_sim"
	display_name = "Clara [Simulação]"
	metadata_path = "res://assets/characters/hermes/hermes.json"
	super._ready()
	add_to_group("ambient_npcs")
	add_to_group(WorldNameplates.GROUP)

	nav_agent = NavigationAgent3D.new()
	nav_agent.path_desired_distance = 0.45
	nav_agent.target_desired_distance = 0.45
	add_child(nav_agent)

	call_deferred("_start_next_waypoint")

func get_nameplate_info() -> Dictionary:
	var info := super.get_nameplate_info()
	info["name"] = "Clara"
	info["state"] = "simulated"
	info["subtitle"] = "personagem de ambiente"
	return info

func _start_next_waypoint() -> void:
	if not visible or waypoints.is_empty():
		return
	var wp: Dictionary = waypoints[_wp_index]
	nav_agent.target_position = wp["pos"] as Vector3
	_moving = true

func _physics_process(delta: float) -> void:
	if not visible or process_mode == PROCESS_MODE_DISABLED:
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
		facing = str(wp.get("dir", "south"))
		play_state_animation(str(wp.get("anim", "idle_south")))
		return

	var next_pt := nav_agent.get_next_path_position()
	var dir := (next_pt - global_position)
	dir.y = 0.0
	if dir.length() > 0.05:
		dir = dir.normalized()
		velocity.x = dir.x * walk_speed
		velocity.z = dir.z * walk_speed
		facing = _dir_to_8way(Vector2(dir.x, dir.z))
		play_directional_animation(true)
	else:
		velocity.x = 0.0
		velocity.z = 0.0
	move_and_slide()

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
