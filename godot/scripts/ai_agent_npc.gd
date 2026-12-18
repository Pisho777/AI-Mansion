class_name AIAgentNPC
extends Character2DIn3D

## AI Agent NPC in 3D Isometric Space (Hermes).
## Represents a real AI agent honestly: shows disconnected/offline when Hermes Gateway
## is unreachable, never invents operational activity, and separates optional demo mode.

const BackendClientScript := preload("res://scripts/backend_client.gd")
const EstateBuilderScript := preload("res://scripts/mansion_environment_builder.gd")
const MaidAutonomousLifeScript := preload("res://scripts/bots/maid_autonomous_life.gd")

signal agent_interacted(agent: AIAgentNPC)
signal operational_state_changed(status: String, source: String, demo: bool)
signal agent_activity_reacted(kind: String, payload: Dictionary)
signal world_action_finished(action_id: String, status: String, detail: Dictionary)

@export var agent_id: String = "hermes"
@export var endpoint_url: String = "backend://127.0.0.1"
@export var move_speed: float = 4.0

var click_enabled: bool = true

var operational_status: String = "disconnected" # "disconnected" | "offline" | "idle" | "thinking" | "working" | "researching" | "waiting_approval" | "error"
var status_source: String = "backend_bridge"
var is_demo_mode: bool = false
var is_backend_connected: bool = false
var is_agent_connected: bool = false
var is_busy: bool = false
## Individually paused by the Master (F12-CTL-005); new messages are refused by the backend.
var is_paused: bool = false
var active_tool: String = ""
var active_run_id: String = ""
var last_error: String = ""
var reliability: String = "inferred"
var current_room_id: String = "tech_study"
var current_floor: int = 1

var _name_label: Label3D
var _status_label: Label3D
var _backend_client: BackendClientScript = null
var _env_context: Node = null
var _nav_agent: NavigationAgent3D = null

var active_world_action: Dictionary = {}
var _waypoints: Array[Vector3] = []
var _waypoint_index: int = 0
var _is_navigating: bool = false
var _stall_timer: float = 0.0
var _last_progress_pos: Vector3 = Vector3.ZERO
var _last_block_normal: Vector3 = Vector3.ZERO
var _tangent_hold_timer: float = 0.0
var _tangent_escapes: int = 0
var _active_object_id: String = ""
var _target_room_id: String = ""
var _target_floor: int = 0
var autonomous_life: MaidAutonomousLifeScript = null
var autonomous_life_enabled: bool = true
var is_user_interacting: bool = false

func _ready() -> void:
	character_id = agent_id
	display_name = "Hermes"
	metadata_path = "res://assets/characters/hermes/hermes.json"
	floor_max_angle = deg_to_rad(46.0)
	floor_snap_length = 0.25
	super._ready()
	add_to_group("interactables")
	add_to_group("ai_agents")
	add_to_group(WorldNameplates.GROUP)
	_setup_nav_and_click()
	_setup_health_probe()
	_setup_autonomous_life()
	_sync_spatial_location()
	set_operational_state("disconnected", "inicialização", false)

func _setup_autonomous_life() -> void:
	if autonomous_life != null:
		return
	autonomous_life = MaidAutonomousLifeScript.new()
	autonomous_life.name = "MaidAutonomousLife"
	autonomous_life.setup(self)
	add_child(autonomous_life)

func set_user_interacting(active: bool) -> void:
	if is_user_interacting == active:
		return
	is_user_interacting = active
	if autonomous_life != null:
		autonomous_life.enforce_priority()
		if active and not _is_navigating and active_world_action.is_empty() and not is_busy and not is_paused and operational_status == "idle":
			play_directional_animation(false)

func can_run_autonomous_life() -> bool:
	if not autonomous_life_enabled or not visible or process_mode == PROCESS_MODE_DISABLED:
		return false
	if _is_navigating or not active_world_action.is_empty():
		return false
	if is_user_interacting or is_busy or is_paused:
		return false
	return operational_status == "idle" and (is_agent_connected or is_demo_mode)

func _setup_nav_and_click() -> void:
	var nav := NavigationAgent3D.new()
	nav.name = "NavigationAgent3D"
	nav.path_desired_distance = 0.40
	nav.target_desired_distance = 0.55
	nav.max_speed = move_speed
	add_child(nav)
	_nav_agent = nav

	var click_area := Area3D.new()
	click_area.name = "ClickArea"
	var col := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(0.8, 1.6, 0.8)
	col.shape = box
	col.position = Vector3(0.0, 0.8, 0.0)
	click_area.add_child(col)
	click_area.input_event.connect(_on_click_area_input)
	add_child(click_area)

func _setup_health_probe() -> void:
	# State comes from MansionBackendClient; Godot never connects directly to external agent ports.
	pass

func bind_backend_client(client: BackendClientScript) -> void:
	if _backend_client == client:
		return
	_backend_client = client
	endpoint_url = client.http_base_url if client.http_base_url != "" else "backend://127.0.0.1"
	client.snapshot_received.connect(_on_backend_snapshot)
	client.character_state_updated.connect(_on_character_snapshot)
	client.event_received.connect(_on_backend_event)
	client.backend_connection_changed.connect(_on_backend_connection_changed)
	if client.has_signal("world_action_requested"):
		client.world_action_requested.connect(_on_world_action_requested)
	is_backend_connected = client.is_backend_connected
	if not client.last_snapshot.is_empty():
		_on_backend_snapshot(client.last_snapshot)

func bind_environment_context(ctx: Node) -> void:
	_env_context = ctx
	_sync_spatial_location()

func probe_hermes_gateway() -> void:
	if is_demo_mode:
		return
	if _backend_client != null:
		_backend_client.reconnect_character(character_id)
	else:
		set_operational_state("disconnected", "backend_indisponível", false)

func _on_backend_connection_changed(connected: bool, _reason: String) -> void:
	is_backend_connected = connected
	if connected and _backend_client != null and _backend_client.http_base_url != "":
		endpoint_url = _backend_client.http_base_url
	elif not connected:
		is_agent_connected = false
		is_busy = false
		active_tool = ""
		active_run_id = ""
		if not is_demo_mode:
			set_operational_state("disconnected", "backend_desconectado", false)

func _on_backend_snapshot(snapshot: Dictionary) -> void:
	for raw_ch in BackendClientScript.safe_array(snapshot, "characters"):
		if raw_ch is Dictionary:
			_on_character_snapshot(raw_ch)

func _on_character_snapshot(ch: Dictionary) -> void:
	var cid := BackendClientScript.safe_str(ch, "id")
	var aid := BackendClientScript.safe_str(ch, "agentId")
	if cid != character_id and aid != agent_id:
		return
	is_backend_connected = true
	is_agent_connected = BackendClientScript.safe_bool(ch, "connected", false)
	is_busy = BackendClientScript.safe_bool(ch, "busy", false)
	active_tool = BackendClientScript.safe_str(ch, "activeTool", "")
	active_run_id = BackendClientScript.safe_str(ch, "activeRunId", "")
	last_error = BackendClientScript.safe_str(ch, "lastError", "")
	reliability = BackendClientScript.safe_str(ch, "reliability", "confirmed")
	is_paused = BackendClientScript.safe_bool(ch, "paused", false)
	var op := BackendClientScript.safe_str(ch, "operationalStatus", "disconnected")
	set_operational_state(op, "backend_bridge", false)

func _on_backend_event(env: Dictionary) -> void:
	var ev_char := BackendClientScript.safe_str(env, "character_id")
	var ev_agent := BackendClientScript.safe_str(env, "agent_id")
	if ev_char != character_id and ev_agent != agent_id:
		return
	var ev_type := BackendClientScript.safe_str(env, "event_type")
	var payload := BackendClientScript.safe_dict(env, "payload")
	reliability = BackendClientScript.safe_str(env, "reliability", reliability)
	is_backend_connected = true

	if ev_type == "agent.connected":
		is_agent_connected = true
		last_error = ""
		set_operational_state(BackendClientScript.safe_str(payload, "operationalStatus", "idle"), "backend_event", false)
	elif ev_type == "agent.disconnected":
		is_agent_connected = false
		is_busy = false
		active_tool = ""
		active_run_id = ""
		last_error = BackendClientScript.safe_str(payload, "reason", "")
		set_operational_state("disconnected", "backend_event", false)
	elif ev_type == "agent.status_changed":
		is_agent_connected = BackendClientScript.safe_bool(payload, "connected", true)
		is_busy = BackendClientScript.safe_bool(payload, "busy", false)
		active_tool = BackendClientScript.safe_str(payload, "activeTool", "")
		set_operational_state(BackendClientScript.safe_str(payload, "status", operational_status), "backend_event", false)
	elif ev_type == "character.paused":
		is_paused = true
		is_busy = false
		active_tool = ""
		if autonomous_life != null:
			autonomous_life.enforce_priority()
		play_named_animation("sleeping")
	elif ev_type == "character.resumed":
		is_paused = false
		set_operational_state(operational_status, "backend_event", false)
	elif ev_type == "message.sent":
		agent_activity_reacted.emit("message_received", payload)
		if not is_busy:
			play_named_animation("waving", true)
	elif ev_type == "run.started":
		is_busy = true
		active_run_id = BackendClientScript.safe_str(env, "run_id", "")
		last_error = ""
		set_operational_state(BackendClientScript.safe_str(payload, "operationalStatus", "thinking"), "backend_event", false)
	elif ev_type == "tool.started":
		is_busy = true
		active_tool = BackendClientScript.safe_str(payload, "toolName", "")
		set_operational_state(BackendClientScript.safe_str(payload, "operationalStatus", "working"), "backend_event", false)
	elif ev_type == "tool.completed":
		active_tool = ""
	elif ev_type == "approval.requested":
		is_busy = true
		set_operational_state("waiting_approval", "backend_event", false)
	elif ev_type == "approval.resolved":
		set_operational_state("working", "backend_event", false)
	elif ev_type == "run.completed" or ev_type == "message.completed":
		is_busy = false
		active_tool = ""
		active_run_id = ""
		set_operational_state("idle", "backend_event", false)
		play_named_animation("celebrating", true)
	elif ev_type == "run.cancelled":
		is_busy = false
		active_tool = ""
		active_run_id = ""
		set_operational_state("idle", "backend_event", false)
	elif ev_type == "run.failed":
		is_busy = false
		active_tool = ""
		active_run_id = ""
		last_error = BackendClientScript.safe_str(payload, "error", "Erro na execução")
		set_operational_state("error", "backend_event", false)

func set_operational_state(status: String, source: String, demo: bool) -> void:
	operational_status = status
	status_source = source
	is_demo_mode = demo
	is_busy = status in ["thinking", "working", "researching", "waiting_approval", "finalizing"]
	if status in ["disconnected", "offline"]:
		is_agent_connected = false
	elif not demo and is_backend_connected:
		is_agent_connected = true

	if autonomous_life != null:
		autonomous_life.enforce_priority()

	if _is_navigating:
		operational_state_changed.emit(status, source, demo)
		return

	if status == "disconnected" or status == "offline":
		play_named_animation("sleeping")
	elif status == "idle":
		play_state_animation("idle")
	elif status == "thinking":
		play_named_animation("thinking")
	elif status == "researching":
		play_named_animation("reading")
	elif status == "working" or status == "finalizing":
		play_named_animation("using_tools" if active_tool != "" else "working")
	elif status == "waiting_approval":
		play_named_animation("requesting_approval", true)
	elif status == "error":
		play_named_animation("failure", true)
	else:
		play_state_animation("idle")

	operational_state_changed.emit(status, source, demo)

func toggle_demo_work() -> void:
	if is_demo_mode and operational_status == "working":
		is_demo_mode = false
		set_operational_state("disconnected", "fim da demonstração", false)
		probe_hermes_gateway()
	else:
		set_operational_state("working", "demonstração_visual", true)

## Status key shown to the player: pausing wins over the backend state.
func get_display_status() -> String:
	return "paused" if is_paused else operational_status

func get_interact_prompt() -> String:
	return "[E] Falar com %s · %s" % [display_name, AgentStatusText.label(get_display_status())]

func get_nameplate_info() -> Dictionary:
	var info := super.get_nameplate_info()
	var st := get_display_status()
	info["state"] = st
	info["state_label"] = AgentStatusText.label(st) + (" · demo" if is_demo_mode else "")
	if active_tool != "" and st in ["working", "researching"]:
		info["state_label"] = "%s (%s)" % [info["state_label"], active_tool]
	return info

func interact(_master: Node) -> void:
	if _master is Node3D:
		greet_master(_master as Node3D)
	agent_interacted.emit(self)

func _on_click_area_input(_cam: Node, event: InputEvent, _pos: Vector3, _normal: Vector3, _idx: int) -> void:
	if not click_enabled:
		return
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT and mb.pressed:
			agent_interacted.emit(self)

# ============================================================================
# Validated 3D Navigation & Spatial World Action Execution
# ============================================================================

func _physics_process(delta: float) -> void:
	if not is_on_floor():
		velocity.y -= 18.0 * delta
	else:
		velocity.y = 0.0

	if not _is_navigating:
		if autonomous_life != null:
			autonomous_life.tick(delta)
		_sync_spatial_location()
		return

	if _waypoint_index >= _waypoints.size():
		_complete_navigation_action()
		return

	var wp := _waypoints[_waypoint_index]
	var xz_dist := Vector2(wp.x - global_position.x, wp.z - global_position.z).length()
	var y_dist := absf(wp.y - global_position.y)
	var is_last := (_waypoint_index == _waypoints.size() - 1)
	var arrive_radius := 0.55 if is_last else 0.22
	if xz_dist <= arrive_radius and y_dist <= 0.90:
		_waypoint_index += 1
		if _waypoint_index >= _waypoints.size():
			_complete_navigation_action()
			return
		wp = _waypoints[_waypoint_index]
		_stall_timer = 0.0
		_last_progress_pos = global_position
		_last_block_normal = Vector3.ZERO
		_tangent_hold_timer = 0.0
		_tangent_escapes = 0

	# Waypoints already contain NavigationServer3D map_get_path corners + explicit staircase segments,
	# so walking cleanly segment-to-segment respects doorways, furniture, and stair ramps deterministically.
	var next_pt := wp

	if _tangent_hold_timer > 0.0:
		_tangent_hold_timer = maxf(0.0, _tangent_hold_timer - delta)

	var delta_vec := next_pt - global_position
	var flat_dir := Vector3(delta_vec.x, 0.0, delta_vec.z)
	if flat_dir.length_squared() > 0.002:
		var dir := flat_dir.normalized()
		if _stall_timer >= 0.18 and _tangent_hold_timer <= 0.0 and _last_block_normal.length_squared() > 0.01 and _tangent_escapes < 4:
			_tangent_hold_timer = 0.30
			_tangent_escapes += 1
		if _tangent_hold_timer > 0.0 and _last_block_normal.length_squared() > 0.01:
			var tang := Vector3(-_last_block_normal.z, 0.0, _last_block_normal.x).normalized()
			if tang.dot(dir) < 0.0:
				tang = -tang
			dir = (dir * 0.25 + tang * 0.95).normalized()
		velocity.x = dir.x * move_speed
		velocity.z = dir.z * move_speed
		facing = _vector_to_8dir(Vector2(dir.x, dir.z))
		play_directional_animation(true)
	else:
		velocity.x = 0.0
		velocity.z = 0.0

	move_and_slide()
	for ci in range(get_slide_collision_count()):
		var col := get_slide_collision(ci)
		if col == null:
			continue
		var n := col.get_normal()
		if absf(n.y) < 0.5:
			var flat_n := Vector3(n.x, 0.0, n.z)
			if flat_n.length_squared() > 0.01:
				_last_block_normal = flat_n.normalized()
				break
	_sync_spatial_location()

	if global_position.distance_to(_last_progress_pos) >= 0.06:
		_last_progress_pos = global_position
		_stall_timer = 0.0
		if get_slide_collision_count() == 0:
			_last_block_normal = Vector3.ZERO
	else:
		_stall_timer += delta
		if _stall_timer >= 2.2:
			_fail_navigation_action("TARGET_UNREACHABLE", "Trajeto bloqueado fisicamente por obstáculo ou parede.")

func _on_world_action_requested(action: Dictionary) -> void:
	var cid := BackendClientScript.safe_str(action, "characterId")
	var aid := BackendClientScript.safe_str(action, "agentId")
	if cid != character_id and aid != agent_id:
		return
	execute_world_action(action)

func execute_world_action(action: Dictionary) -> Dictionary:
	var action_id := BackendClientScript.safe_str(action, "actionId", "local_%d" % Time.get_ticks_msec())
	var action_type := BackendClientScript.safe_str(action, "actionType")
	var target_id := BackendClientScript.safe_str(action, "targetId")
	var target_floor := BackendClientScript.safe_int(action, "targetFloor", -1)

	if operational_status in ["disconnected", "offline", "waiting_approval"] and not is_demo_mode:
		return _reject_world_action(action_id, "CHARACTER_UNAVAILABLE", "Personagem indisponível no estado '%s'." % operational_status)

	if _env_context == null or not _env_context.has_method("resolve_action_target"):
		return _reject_world_action(action_id, "ENVIRONMENT_UNAVAILABLE", "Contexto ambiental não inicializado no cliente.")

	var target: Dictionary = _env_context.call("resolve_action_target", action_type, target_id, target_floor, character_id)
	if not bool(target.get("found", false)):
		return _reject_world_action(
			action_id,
			str(target.get("code", "TARGET_NOT_FOUND")),
			str(target.get("reason", "Destino não encontrado."))
		)

	var kinds: Array = target.get("interaction_kinds", [])
	if action_type == "sit_on_object":
		var cat := str(target.get("category", ""))
		if not kinds.has("sit") and cat != "assentos":
			return _reject_world_action(action_id, "ACTION_INCOMPATIBLE", "Objeto '%s' não é um assento compatível." % target_id)
	elif action_type == "interact_with_object" and kinds.is_empty():
		return _reject_world_action(action_id, "ACTION_INCOMPATIBLE", "Objeto '%s' não possui interação compatível." % target_id)

	var occ := str(target.get("occupied_by", ""))
	if occ != "" and occ != character_id:
		return _reject_world_action(action_id, "TARGET_OCCUPIED", "Alvo '%s' já está ocupado por %s." % [target_id, occ])

	if not bool(target.get("accessible", true)):
		return _reject_world_action(action_id, "TARGET_UNREACHABLE", "Destino marcado como inacessível na malha atual.")

	var dest_pos: Vector3 = target.get("position", global_position)
	var dest_floor := int(target.get("floor", current_floor))
	var dest_room := str(target.get("room_id", ""))
	var dest_obj_id := str(target.get("object_id", ""))

	var reach: Dictionary = _env_context.call("check_reachability", global_position, dest_pos, current_floor, dest_floor)
	if not bool(reach.get("reachable", false)):
		return _reject_world_action(
			action_id,
			"FLOOR_UNREACHABLE" if dest_floor != current_floor else "TARGET_UNREACHABLE",
			str(reach.get("reason", "Sem caminho transitável até o destino."))
		)

	var raw_wps: Array = reach.get("waypoints", [])
	var wps: Array[Vector3] = []
	for pt in raw_wps:
		if pt is Vector3:
			wps.append(pt)
	if wps.is_empty():
		wps.append(dest_pos)

	active_world_action = action.duplicate(true)
	active_world_action["actionId"] = action_id
	active_world_action["actionType"] = action_type
	if autonomous_life != null:
		autonomous_life.enforce_priority()
	_active_object_id = dest_obj_id
	_target_room_id = dest_room
	_target_floor = dest_floor
	if _env_context.has_method("clear_entity_occupancy"):
		_env_context.call("clear_entity_occupancy", character_id)

	# Already standing at destination
	var last_wp := wps[wps.size() - 1]
	if Vector2(last_wp.x - global_position.x, last_wp.z - global_position.z).length() <= 0.75 and absf(last_wp.y - global_position.y) <= 0.85:
		_waypoints = wps
		_waypoint_index = wps.size()
		_complete_navigation_action()
		return {"accepted": true, "status": "completed", "code": "", "reason": ""}

	_waypoints = wps
	_waypoint_index = 0
	_is_navigating = true
	_stall_timer = 0.0
	_last_progress_pos = global_position
	_last_block_normal = Vector3.ZERO
	_tangent_hold_timer = 0.0
	_tangent_escapes = 0
	if _nav_agent != null:
		_nav_agent.target_position = _waypoints[0]
	play_directional_animation(true)
	_report_action_progress(action_id)
	return {"accepted": true, "status": "in_progress", "code": "", "reason": ""}

func _complete_navigation_action() -> void:
	_is_navigating = false
	_waypoints.clear()
	_waypoint_index = 0
	_last_block_normal = Vector3.ZERO
	_tangent_hold_timer = 0.0
	_tangent_escapes = 0
	velocity = Vector3.ZERO
	_sync_spatial_location()

	var action_id := BackendClientScript.safe_str(active_world_action, "actionId")
	var action_type := BackendClientScript.safe_str(active_world_action, "actionType")
	if _env_context != null and _active_object_id != "" and _env_context.has_method("mark_object_occupied"):
		_env_context.call("mark_object_occupied", _active_object_id, character_id)
	if _env_context != null and _env_context.has_method("refresh_and_publish"):
		_env_context.call("refresh_and_publish", false)

	if action_type == "sit_on_object":
		play_state_animation("seated")
	elif action_type == "use_workstation" or action_type == "return_to_workstation":
		play_state_animation("working")
	elif action_type == "interact_with_object":
		play_state_animation("interacting_with_object")
	else:
		play_directional_animation(false)

	var snap: Dictionary = {}
	if _env_context != null and _env_context.has_method("build_snapshot"):
		snap = _env_context.call("build_snapshot")

	var report := {
		"status": "completed",
		"finalPosition": {"x": global_position.x, "y": global_position.y, "z": global_position.z},
		"finalRoomId": current_room_id if current_room_id != "" else _target_room_id,
		"finalFloor": current_floor,
		"occupiedObjectId": _active_object_id if _active_object_id != "" else null,
	}
	if not snap.is_empty():
		report["snapshot"] = snap

	if _backend_client != null and action_id != "" and not action_id.begins_with("local_") and _backend_client.has_method("report_world_action_result"):
		_backend_client.call("report_world_action_result", action_id, report)

	active_world_action.clear()
	world_action_finished.emit(action_id, "completed", report)

func _fail_navigation_action(code: String, reason: String) -> void:
	_is_navigating = false
	_waypoints.clear()
	_waypoint_index = 0
	_last_block_normal = Vector3.ZERO
	_tangent_hold_timer = 0.0
	_tangent_escapes = 0
	velocity = Vector3.ZERO
	play_directional_animation(false)
	var action_id := BackendClientScript.safe_str(active_world_action, "actionId")
	_reject_world_action(action_id, code, reason)
	active_world_action.clear()

func _reject_world_action(action_id: String, code: String, reason: String) -> Dictionary:
	var report := {
		"status": "rejected",
		"code": code,
		"reason": reason,
		"finalPosition": {"x": global_position.x, "y": global_position.y, "z": global_position.z},
		"finalRoomId": current_room_id,
		"finalFloor": current_floor,
	}
	if _backend_client != null and action_id != "" and not action_id.begins_with("local_") and _backend_client.has_method("report_world_action_result"):
		_backend_client.call("report_world_action_result", action_id, report)
	world_action_finished.emit(action_id, "rejected", report)
	return {"accepted": false, "status": "rejected", "code": code, "reason": reason}

func _report_action_progress(action_id: String) -> void:
	if _backend_client == null or action_id == "" or action_id.begins_with("local_"):
		return
	if _backend_client.has_method("report_world_action_result"):
		_backend_client.call("report_world_action_result", action_id, {
			"status": "in_progress",
			"finalPosition": {"x": global_position.x, "y": global_position.y, "z": global_position.z},
			"finalRoomId": current_room_id,
			"finalFloor": current_floor,
		})

func _sync_spatial_location() -> void:
	current_room_id = EstateBuilderScript.get_room_id_for_position(global_position)
	current_floor = EstateBuilderScript.get_floor_index_for_position(global_position)

func _vector_to_8dir(v: Vector2) -> String:
	var a := atan2(v.y, v.x)
	var deg := rad_to_deg(a)
	if deg < 0.0:
		deg += 360.0
	if deg >= 337.5 or deg < 22.5:
		return "east"
	elif deg < 67.5:
		return "southeast"
	elif deg < 112.5:
		return "south"
	elif deg < 157.5:
		return "southwest"
	elif deg < 202.5:
		return "west"
	elif deg < 247.5:
		return "northwest"
	elif deg < 292.5:
		return "north"
	return "northeast"
