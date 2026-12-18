class_name SessionBotNPC
extends Character2DIn3D

## One active conversation drawn as a bot in the world
## (docs/arquitetura/contrato-sessoes-workflows.md, "cada conversa é um bot").
## Everything it shows comes from the backend's ActiveSessionView: it never
## invents activity. Pressing [E] near it asks the BotNPCManager to open the
## ConversationPanel on this exact session.

signal bot_interacted(bot: SessionBotNPC)

const DEFAULT_METADATA := "res://assets/characters/hermes/hermes.json"
const MaidAutonomousLifeScript := preload("res://scripts/bots/maid_autonomous_life.gd")
const WORK_MOVE_SPEED := 2.2
const VISUAL_STATES := ["idle", "thinking", "working", "waiting_approval", "error"]
const STATE_LABELS := {
	"idle": "ocioso",
	"thinking": "pensando",
	"working": "trabalhando",
	"waiting_approval": "aguardando aprovação",
	"error": "erro",
}
## Deterministic tint palette (picked from a hash of the sessionId).
const PALETTE := [
	Color(1.00, 1.00, 1.00),
	Color(0.78, 0.90, 1.00),
	Color(1.00, 0.84, 0.74),
	Color(0.82, 1.00, 0.82),
	Color(1.00, 0.80, 0.92),
	Color(0.90, 0.84, 1.00),
	Color(1.00, 0.95, 0.70),
	Color(0.74, 0.98, 0.96),
]

var session_id: String = ""
var session: Dictionary = {}
var visual_state: String = "idle"
var is_session_connected: bool = false
var backend_online: bool = true
var workstation_id: String = ""
var palette_index: int = 0
var tint: Color = Color.WHITE

var nameplate: Label3D
var autonomous_life: MaidAutonomousLifeScript = null
var autonomous_life_enabled: bool = true
var is_user_interacting: bool = false

var _work_nav_active: bool = false
var _work_waypoints: Array[Vector3] = []
var _work_wp_idx: int = 0
var _work_seated: bool = false
var _work_seat_node: Node3D = null
var _work_seat_world: Vector3 = Vector3.ZERO
var _work_front_world: Vector3 = Vector3(0.0, 0.0, 1.0)
var _work_approach_world: Vector3 = Vector3.ZERO
var _work_return_world: Vector3 = Vector3.ZERO
var _work_ignored_bodies: Array[PhysicsBody3D] = []
var _work_post_bodies: Array[PhysicsBody3D] = []
var _work_post_origin: Vector3 = Vector3.ZERO
var _work_post_timer: float = 0.0
var _work_stall_timer: float = 0.0
var _work_last_pos: Vector3 = Vector3.ZERO


## Maps the backend operationalStatus to the five states the world draws.
static func map_visual_state(op_status: String) -> String:
	var op := op_status.strip_edges().to_lower()
	if op in ["researching", "waiting_response", "finalizing", "working"]:
		return "working"
	if op in ["disconnected", "offline", "initializing", ""]:
		return "idle"
	if op in VISUAL_STATES:
		return op
	return "idle"


static func palette_index_for(sid: String) -> int:
	# hash() is stable for the same string across runs (djb2-based in Godot).
	return absi(hash(sid)) % PALETTE.size()


## Sprite sheet for a character: its own sheet when the project has one,
## otherwise the default bot sheet (variation then comes from the palette).
static func metadata_for_character(character_id: String) -> String:
	var cid := character_id.strip_edges().to_lower()
	if cid != "" and cid.is_valid_filename():
		var p := "res://assets/characters/%s/%s.json" % [cid, cid]
		if cid != "master" and FileAccess.file_exists(p):
			return p
	return DEFAULT_METADATA


func setup(view: Dictionary) -> void:
	session_id = str(view.get("sessionId", ""))
	character_id = "bot_%s" % session_id
	palette_index = palette_index_for(session_id)
	tint = PALETTE[palette_index]
	metadata_path = metadata_for_character(str(view.get("characterId", "")))
	# 3D chibi lookup: the conversation's character first, then its provider kind;
	# unknown ones fall back to a tinted generic model (never passes for a real agent).
	visual_character_id = str(view.get("characterId", ""))
	visual_agent_kind = str(view.get("providerKind", "")) if view.get("providerKind") != null else ""
	visual_fallback_tint = tint
	name = "SessionBot_%s" % session_id.validate_node_name()
	session = view.duplicate(true)


func _ready() -> void:
	floor_max_angle = deg_to_rad(46.0)
	floor_snap_length = 0.25
	super._ready()
	add_to_group("interactables")
	add_to_group("ai_agents")
	add_to_group("session_bots")
	add_to_group(WorldNameplates.GROUP)
	if anim_sprite != null:
		anim_sprite.modulate = tint
	_build_nameplate()
	_setup_autonomous_life()
	apply_session(session, true)


func _setup_autonomous_life() -> void:
	if autonomous_life != null:
		return
	autonomous_life = MaidAutonomousLifeScript.new()
	autonomous_life.name = "MaidAutonomousLife"
	autonomous_life.setup(self)
	add_child(autonomous_life)


func _exit_tree() -> void:
	_clear_all_work_exceptions()


func set_user_interacting(active: bool) -> void:
	if is_user_interacting == active:
		return
	is_user_interacting = active
	if active and (_work_nav_active or _work_seated):
		_leave_workstation()
	if autonomous_life != null:
		autonomous_life.enforce_priority()
		if active and has_live_connection() and visual_state == "idle":
			play_directional_animation(false)


func can_run_autonomous_life() -> bool:
	return autonomous_life_enabled and visible and process_mode != PROCESS_MODE_DISABLED and not is_user_interacting and has_live_connection() and visual_state == "idle" and not _work_nav_active and not _work_seated


func _physics_process(delta: float) -> void:
	_tick_post_work_exceptions(delta)
	if not visible or process_mode == PROCESS_MODE_DISABLED:
		if autonomous_life != null:
			autonomous_life.enforce_priority()
		return
	if _tick_workstation_behavior(delta):
		return
	if autonomous_life == null:
		return
	if not autonomous_life_enabled:
		autonomous_life.enforce_priority()
		return
	autonomous_life.tick(delta)


func _build_nameplate() -> void:
	nameplate = Label3D.new()
	nameplate.name = "Nameplate"
	nameplate.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	nameplate.no_depth_test = true
	nameplate.fixed_size = false
	nameplate.pixel_size = 0.0042
	nameplate.font_size = 30
	nameplate.outline_size = 10
	nameplate.outline_modulate = Color(0.05, 0.04, 0.08, 0.9)
	nameplate.modulate = tint.lerp(Color.WHITE, 0.4)
	nameplate.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	nameplate.vertical_alignment = VERTICAL_ALIGNMENT_BOTTOM
	nameplate.position = Vector3(0.0, visual_top_height() + (0.14 if visual_mode == "chibi3d" else 0.0), 0.0)
	nameplate.render_priority = 5
	# The HUD plate (WorldNameplates) draws the name; this one only keeps the text.
	nameplate.visible = false
	add_child(nameplate)


## Replaces the bot state with a full ActiveSessionView (contract §1.4: not a delta).
## Returns false when the view is older than what the bot already shows.
func apply_session(view: Dictionary, force: bool = false) -> bool:
	if view.is_empty():
		return false
	var new_at := int(view.get("updatedAt", 0))
	var cur_at := int(session.get("updatedAt", 0))
	if not force and new_at > 0 and cur_at > 0 and new_at < cur_at:
		return false
	session = view.duplicate(true)
	is_session_connected = bool(session.get("connected", false))
	var new_state := map_visual_state(str(session.get("operationalStatus", "")))
	var changed := new_state != visual_state or force
	visual_state = new_state
	if autonomous_life != null:
		autonomous_life.enforce_priority()
	if _should_sit_at_workstation():
		if not _work_nav_active and not _work_seated:
			_begin_workstation_behavior()
	elif _work_nav_active or _work_seated:
		_leave_workstation()
	if changed:
		_play_state_animation()
	_refresh_nameplate()
	return true


func set_backend_online(online: bool) -> void:
	if backend_online == online:
		return
	backend_online = online
	if not online and (_work_nav_active or _work_seated):
		_leave_workstation()
	if autonomous_life != null:
		autonomous_life.enforce_priority()
	_refresh_nameplate()


func has_live_connection() -> bool:
	if not backend_online or not is_session_connected:
		return false
	var op := str(session.get("operationalStatus", "")).to_lower()
	return not (op in ["disconnected", "offline", "initializing"])


func get_title() -> String:
	var t := str(session.get("title", "")).strip_edges()
	return t if t != "" else "Conversa"


func get_character_name() -> String:
	var n := str(session.get("characterName", "")).strip_edges()
	return n if n != "" else str(session.get("characterId", "?"))


func get_model_label() -> String:
	var m := str(session.get("modelId", "")).strip_edges()
	return m if m != "" else "modelo padrão"


func get_state_label() -> String:
	return str(STATE_LABELS.get(visual_state, visual_state))


func get_nameplate_text() -> String:
	var instance := str(session.get("agentId", "")).strip_edges()
	var who := get_character_name()
	if instance != "" and instance != who.to_lower():
		who = "%s · %s" % [who, instance]
	var state_line := get_state_label()
	var tool := str(session.get("activeTool", "")) if session.get("activeTool") != null else ""
	if visual_state == "working" and tool != "":
		state_line += " (%s)" % tool
	if not backend_online:
		state_line += " — backend offline"
	elif not has_live_connection():
		state_line += " — não conectado"
	return "%s\n%s\n%s · %s" % [get_title(), who, get_model_label(), state_line]


func _refresh_nameplate() -> void:
	if nameplate == null:
		return
	nameplate.text = get_nameplate_text()
	var base := tint.lerp(Color.WHITE, 0.4)
	if visual_state == "error":
		base = Color(1.0, 0.55, 0.5)
	elif visual_state == "waiting_approval":
		base = Color(1.0, 0.86, 0.45)
	if not has_live_connection():
		base = base.darkened(0.35)
	nameplate.modulate = base


func _play_state_animation() -> void:
	match visual_state:
		"thinking":
			play_named_animation("thinking")
		"working":
			var tool := str(session.get("activeTool", "")) if session.get("activeTool") != null else ""
			play_named_animation("using_tools" if tool != "" else "working")
		"waiting_approval":
			play_named_animation("requesting_approval", true)
		"error":
			play_named_animation("failure", true)
		_:
			play_state_animation("idle")


func get_interact_prompt() -> String:
	return "[E] Conversar com %s · %s" % [get_character_name(), get_title()]


## Status key for the HUD: backend down or session not connected win over the state.
func get_display_status() -> String:
	if not backend_online:
		return "offline"
	if not has_live_connection():
		return "disconnected"
	var op := str(session.get("operationalStatus", "")).strip_edges().to_lower()
	return op if AgentStatusText.is_known(op) else visual_state


func get_nameplate_info() -> Dictionary:
	var info := super.get_nameplate_info()
	var who := get_character_name()
	var instance := str(session.get("agentId", "")).strip_edges()
	if instance != "" and instance != who.to_lower():
		who = "%s · %s" % [who, instance]
	info["name"] = who
	var st := get_display_status()
	info["state"] = st
	var label := AgentStatusText.label(st)
	var tool := str(session.get("activeTool", "")) if session.get("activeTool") != null else ""
	if st in ["working", "researching"] and tool != "":
		label += " (%s)" % tool
	info["state_label"] = label
	info["subtitle"] = get_title()
	var cid := str(session.get("characterId", ""))
	info["accent"] = AgentStatusText.accent_for(cid, tint.lerp(Color(0.8, 0.78, 0.95), 0.5))
	return info


func interact(_master: Node) -> void:
	if _master is Node3D:
		greet_master(_master as Node3D)
	bot_interacted.emit(self)


func set_level_visible(show: bool) -> void:
	super.set_level_visible(show)
	# The HUD plate follows is_level_visible; the Label3D stays hidden (VIS-UI-02).


func set_xray(enabled: bool) -> void:
	super.set_xray(enabled)
	if anim_sprite != null and not enabled:
		anim_sprite.modulate = tint


# ============================================================================
# Workstation Desk Behavior (Navigate to Assigned Seat & Sit While Working)
# ============================================================================

func _should_sit_at_workstation() -> bool:
	return has_live_connection() and not is_user_interacting and (visual_state in ["working", "thinking"]) and workstation_id != ""


func _find_assigned_workstation_node() -> Node3D:
	if not is_inside_tree() or workstation_id == "":
		return null
	var tree := get_tree()
	if tree == null:
		return null
	var target_ws := workstation_id.trim_prefix("Anchor_")
	for raw_n in tree.get_nodes_in_group("office_workstations"):
		if not is_instance_valid(raw_n) or not (raw_n is Node3D):
			continue
		var n := raw_n as Node3D
		if n.has_meta("workstation_info"):
			var wi := n.get_meta("workstation_info") as Dictionary
			if str(wi.get("id", "")) == target_ws:
				return n
	return null


func _begin_workstation_behavior() -> void:
	if autonomous_life == null or not is_inside_tree():
		return
	var seat := _find_assigned_workstation_node()
	if seat == null:
		return
	var info := seat.get_meta("seat_info", {}) as Dictionary
	var local_seat: Vector3 = info.get("local_seat_offset", Vector3(0.0, 0.16, 0.0))
	var local_front: Vector3 = info.get("local_front", Vector3(0.0, 0.0, 1.0))
	var local_app: Vector3 = info.get("local_approach_offset", -local_front * 0.85)
	var seat_w := seat.global_transform * local_seat
	var pref_w := seat.global_transform * local_app
	var front_w := (seat.global_transform.basis * local_front)
	front_w.y = 0.0
	front_w = front_w.normalized() if front_w.length_squared() > 0.0001 else Vector3(0.0, 0.0, 1.0)

	var nav_map := get_world_3d().navigation_map if get_world_3d() != null else RID()
	var nav_region := autonomous_life._find_navigation_region()
	var nav_ready := nav_region != null and nav_region.navigation_mesh != null and nav_region.navigation_mesh.get_polygon_count() > 0 and nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0
	var resolved := autonomous_life.resolve_safe_seat_stand_point(seat_w, seat.global_position.y, front_w, "chair", pref_w, nav_map, nav_ready, true)
	if not bool(resolved.get("ok", false)):
		return
	var approach_w: Vector3 = resolved["pos"]

	_work_seat_node = seat
	_work_seat_world = seat_w
	_work_front_world = front_w
	_work_approach_world = approach_w
	_work_return_world = global_position

	# Already standing beside the desk: sit immediately
	if Vector2(global_position.x - approach_w.x, global_position.z - approach_w.z).length() <= 0.65 and absf(global_position.y - approach_w.y) <= 0.8:
		_sit_at_workstation()
		return

	var wps := autonomous_life._build_waypoints(global_position, approach_w, nav_map, nav_ready)
	if wps.is_empty():
		return
	_work_waypoints = wps
	_work_wp_idx = 0
	_work_nav_active = true
	_work_stall_timer = 0.0
	_work_last_pos = global_position


func _sit_at_workstation() -> void:
	_work_nav_active = false
	_work_waypoints.clear()
	_work_wp_idx = 0
	if _work_seat_node == null or not is_instance_valid(_work_seat_node):
		return
	_clear_work_post_exceptions()
	if autonomous_life != null:
		_work_ignored_bodies = autonomous_life._find_seat_colliders(_work_seat_node)
		for b in _work_ignored_bodies:
			if is_instance_valid(b):
				add_collision_exception_with(b)
	_work_return_world = global_position if (autonomous_life == null or autonomous_life.is_stand_point_physically_clear(global_position)) else _work_approach_world
	_work_seated = true
	velocity = Vector3.ZERO
	global_position = _work_seat_world
	facing = MaidAutonomousLifeScript._vector_to_8dir(Vector2(_work_front_world.x, _work_front_world.z))
	if chibi_visual != null:
		chibi_visual.face_world_vector(_work_front_world)
	_play_state_animation()


func _leave_workstation() -> void:
	_work_nav_active = false
	_work_waypoints.clear()
	_work_wp_idx = 0
	if not _work_seated:
		_work_seat_node = null
		return
	var exit_pos := _work_approach_world
	if autonomous_life != null and is_inside_tree():
		var floor_y := _work_seat_node.global_position.y if (_work_seat_node != null and is_instance_valid(_work_seat_node)) else _work_approach_world.y
		if _work_approach_world.is_finite() and autonomous_life.is_stand_point_physically_clear(_work_approach_world):
			exit_pos = _work_approach_world
		elif _work_return_world.is_finite() and autonomous_life.is_stand_point_physically_clear(_work_return_world):
			exit_pos = _work_return_world
		else:
			var nav_map := get_world_3d().navigation_map if get_world_3d() != null else RID()
			var nav_region := autonomous_life._find_navigation_region()
			var nav_ready := nav_region != null and nav_region.navigation_mesh != null and nav_region.navigation_mesh.get_polygon_count() > 0 and nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0
			var res := autonomous_life.resolve_safe_seat_stand_point(_work_seat_world, floor_y, _work_front_world, "chair", _work_approach_world, nav_map, nav_ready, true)
			if bool(res.get("ok", false)):
				exit_pos = res["pos"]
	if exit_pos.is_finite():
		global_position = exit_pos
	velocity = Vector3.ZERO
	_work_seated = false
	_clear_work_post_exceptions()
	if not _work_ignored_bodies.is_empty():
		_work_post_bodies = _work_ignored_bodies.duplicate()
		_work_ignored_bodies.clear()
		_work_post_origin = _work_seat_world
		_work_post_timer = MaidAutonomousLifeScript.POST_STAND_CLEAR_TIMEOUT
	_work_seat_node = null
	_play_state_animation()


func _tick_workstation_behavior(delta: float) -> bool:
	if _work_seated:
		if not _should_sit_at_workstation():
			_leave_workstation()
			return false
		velocity = Vector3.ZERO
		global_position = _work_seat_world
		if chibi_visual != null:
			chibi_visual.face_world_vector(_work_front_world)
		return true

	if not _work_nav_active:
		return false
	if not _should_sit_at_workstation() or _work_seat_node == null or not is_instance_valid(_work_seat_node):
		_leave_workstation()
		return false

	if _work_wp_idx >= _work_waypoints.size():
		_sit_at_workstation()
		return true

	if not is_on_floor():
		velocity.y -= 18.0 * delta
	else:
		velocity.y = 0.0

	var wp := _work_waypoints[_work_wp_idx]
	var xz_dist := Vector2(wp.x - global_position.x, wp.z - global_position.z).length()
	var y_dist := absf(wp.y - global_position.y)
	var arrive_r := 0.45 if _work_wp_idx == _work_waypoints.size() - 1 else 0.35
	while xz_dist <= arrive_r and y_dist <= 0.9:
		_work_wp_idx += 1
		if _work_wp_idx >= _work_waypoints.size():
			_sit_at_workstation()
			return true
		wp = _work_waypoints[_work_wp_idx]
		xz_dist = Vector2(wp.x - global_position.x, wp.z - global_position.z).length()
		y_dist = absf(wp.y - global_position.y)
		arrive_r = 0.45 if _work_wp_idx == _work_waypoints.size() - 1 else 0.35
		_work_stall_timer = 0.0
		_work_last_pos = global_position

	var flat := Vector3(wp.x - global_position.x, 0.0, wp.z - global_position.z)
	if flat.length_squared() > 0.002:
		var dir := flat.normalized()
		velocity.x = dir.x * WORK_MOVE_SPEED
		velocity.z = dir.z * WORK_MOVE_SPEED
		facing = MaidAutonomousLifeScript._vector_to_8dir(Vector2(dir.x, dir.z))
		play_directional_animation(true)
		if chibi_visual != null:
			chibi_visual.face_world_vector(dir)
	else:
		velocity.x = 0.0
		velocity.z = 0.0

	move_and_slide()
	if global_position.distance_to(_work_last_pos) >= 0.05:
		_work_last_pos = global_position
		_work_stall_timer = 0.0
	else:
		_work_stall_timer += delta
		if _work_stall_timer >= 2.5:
			_work_nav_active = false
			_play_state_animation()
			return false
	return true


func _tick_post_work_exceptions(delta: float) -> void:
	if _work_post_bodies.is_empty():
		return
	_work_post_timer -= delta
	var dist := Vector2(global_position.x - _work_post_origin.x, global_position.z - _work_post_origin.z).length()
	if dist >= MaidAutonomousLifeScript.POST_STAND_CLEAR_DIST or _work_post_timer <= 0.0:
		_clear_work_post_exceptions()


func _clear_work_post_exceptions() -> void:
	for b in _work_post_bodies:
		if is_instance_valid(b):
			remove_collision_exception_with(b)
	_work_post_bodies.clear()


func _clear_all_work_exceptions() -> void:
	for b in _work_ignored_bodies:
		if is_instance_valid(b):
			remove_collision_exception_with(b)
	_work_ignored_bodies.clear()
	_clear_work_post_exceptions()
