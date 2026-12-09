class_name AmbientSimNPC
extends Character2DIn3D

## Local Ambient Simulation NPC (explicitly labeled [Simulação]).
## Uses NavigationAgent3D over NavigationRegion3D to stroll between Mansion rooms
## and use furniture states (reading, drinking, resting). Never represents real AI execution.

@export var walk_speed: float = 2.0

var nav_agent: NavigationAgent3D
var waypoints: Array[Dictionary] = [
	{"pos": Vector3(-7.0, 0.0, 0.5), "anim": "sitting_south", "dir": "south"},
	{"pos": Vector3(0.0, 0.0, 0.5), "anim": "idle_south", "dir": "south"},
	{"pos": Vector3(7.5, 0.0, -7.5), "anim": "drinking", "dir": "south"},
	{"pos": Vector3(7.5, 0.0, 1.5), "anim": "reading", "dir": "south"},
	{"pos": Vector3(0.0, 0.0, 8.2), "anim": "idle_south", "dir": "south"},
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

	nav_agent = NavigationAgent3D.new()
	nav_agent.path_desired_distance = 0.45
	nav_agent.target_desired_distance = 0.45
	add_child(nav_agent)

	call_deferred("_start_next_waypoint")

func _start_next_waypoint() -> void:
	if not visible or waypoints.is_empty():
		return
	var wp: Dictionary = waypoints[_wp_index]
	nav_agent.target_position = wp["pos"] as Vector3
	_moving = true

func _physics_process(delta: float) -> void:
	if not visible or process_mode == PROCESS_MODE_DISABLED:
		return

	if not _moving:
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
		velocity = Vector3.ZERO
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
