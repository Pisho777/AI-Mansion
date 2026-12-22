class_name SessionBotNPC
extends Character2DIn3D

const InteractionPrompt := preload("res://scripts/ui/interaction_prompt.gd")

## One active conversation or organizational agent profile drawn as a bot in the world.
## Everything it shows comes from the backend's ActiveSessionView or officeRoster entry:
## it never invents activity. Pressing [F] near it asks the BotNPCManager to open the
## ConversationPanel on this exact session/profile.

signal bot_interacted(bot: SessionBotNPC)
signal workstation_visual_changed(ws_id: String, mode: String)

const DEFAULT_METADATA := "res://assets/characters/hermes/hermes.json"
const MaidAutonomousLifeScript := preload("res://scripts/bots/maid_autonomous_life.gd")
const OfficeHQPlanScript := preload("res://scripts/office/office_hq_plan.gd")
const OfficeDisplaysScript := preload("res://scripts/world/office_displays.gd")

const WORK_MOVE_SPEED := 2.0
## A bot that should be sitting but has no path to its chair is placed on it after this time.
const SEAT_RETRY_SEC := 2.5
const VISUAL_STATES := ["idle", "thinking", "working", "waiting_approval", "error"]
const STATE_LABELS := {
	"idle": "ocioso",
	"thinking": "pensando",
	"working": "trabalhando",
	"waiting_approval": "aguardando aprovação",
	"error": "erro",
}
const WORLD_ACTIVITY_LABELS := {
	"talking_to_master": "falando com Master",
	"executing_at_desk": "executando na estação",
	"deep_focus_work": "foco profundo",
	"reviewing_deliverable": "revisando entrega",
	"revising_work": "corrigindo entrega",
	"waiting_briefing": "aguardando briefing",
	"handoff_sync": "em alinhamento",
	"waiting_master_approval": "Aguardando Master",
	"blocked_error": "bloqueado (erro)",
	"project_standby": "em prontidão",
	"leisure_free": "em descanso",
	"off_duty": "fora de turno",
}

## Deterministic tint palette (picked from a hash of the sessionId/profileId).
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
var profile_id: String = ""
var session: Dictionary = {}
var visual_state: String = "idle"
var is_session_connected: bool = false
var backend_online: bool = true
var workstation_id: String = ""
var palette_index: int = 0
var tint: Color = Color.WHITE

var role_name: String = ""
var channel_id: String = ""
var channel_name: String = ""
var is_ceo: bool = false
var world_activity: String = ""
var target_zone_type: String = ""
var target_room_hint: String = ""
var waiting_reason: String = ""
var assigned_floor: int = 0

var nameplate: Label3D
var autonomous_life: MaidAutonomousLifeScript = null
var autonomous_life_enabled: bool = true
var is_user_interacting: bool = false

var _directed_mode: String = "" # "" | "workstation" | "qa_review" | "meeting" | "approval" | "standby"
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
var _mover := NpcMover.new() # desk and standing walks; autonomous_life has its own
var _seat_teleport_in: float = -1.0 # >= 0 while waiting to be teleported to the chair

var _stand_nav_active: bool = false
var _stand_arrived: bool = false
var _stand_target_pos: Vector3 = Vector3.ZERO
var _stand_face_dir: Vector3 = Vector3(0.0, 0.0, 1.0)
var _standby_dwell: float = 0.0

var _reserved_directed_spot: String = ""
var _active_pc_ws_id: String = ""
var _active_pc_mode: String = "off"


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


static func map_world_activity_to_visual_state(activity: String) -> String:
	var act := activity.strip_edges().to_lower()
	if act in ["executing_at_desk", "deep_focus_work", "reviewing_deliverable", "revising_work"]:
		return "working"
	if act == "waiting_master_approval":
		return "waiting_approval"
	if act == "blocked_error":
		return "error"
	return "idle"


static func palette_index_for(sid: String) -> int:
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


static func _safe_str_val(d: Dictionary, key: String, fallback: String = "") -> String:
	if not d.has(key) or d[key] == null:
		return fallback
	return str(d[key]).strip_edges()


static func _parse_floor_value(raw: Variant) -> int:
	if raw is int or raw is float:
		return int(raw)
	var s := str(raw).strip_edges().to_lower()
	if s.begins_with("floor_"):
		return int(s.trim_prefix("floor_"))
	if s.is_valid_int():
		return int(s)
	return 0


func setup(view: Dictionary) -> void:
	session_id = _safe_str_val(view, "sessionId")
	profile_id = _safe_str_val(view, "profileId", _safe_str_val(view, "agentProfileId"))
	var id_seed := session_id if session_id != "" else (profile_id if profile_id != "" else _safe_str_val(view, "characterId", "bot"))
	character_id = "bot_%s" % (session_id if session_id != "" else ("profile_%s" % profile_id if profile_id != "" else id_seed))
	palette_index = palette_index_for(id_seed)
	tint = PALETTE[palette_index]
	metadata_path = metadata_for_character(_safe_str_val(view, "characterId"))
	visual_character_id = _safe_str_val(view, "characterId")
	visual_agent_kind = _safe_str_val(view, "providerKind")
	visual_fallback_tint = tint
	name = "SessionBot_%s" % id_seed.validate_node_name()
	role_name = _safe_str_val(view, "roleName")
	channel_id = _safe_str_val(view, "channelId")
	channel_name = _safe_str_val(view, "channelName")
	is_ceo = bool(view.get("isCeo", view.get("isCEO", false)))
	world_activity = _safe_str_val(view, "worldActivity").to_lower()
	target_zone_type = _safe_str_val(view, "targetZoneType")
	target_room_hint = _safe_str_val(view, "targetRoomHint", _safe_str_val(view, "assignedRoomId"))
	waiting_reason = _safe_str_val(view, "waitingReason")
	assigned_floor = _parse_floor_value(view.get("assignedFloor", 0))
	if _safe_str_val(view, "workstationId") != "":
		workstation_id = _safe_str_val(view, "workstationId")
	session = view.duplicate(true)


## An agent of the organisation dresses on its own; a loose session wears what its character does.
func look_key() -> String:
	return look_key_for(profile_id, visual_character_id if visual_character_id != "" else visual_agent_kind)


static func look_key_for(agent_profile_id: String, character: String) -> String:
	return "agent:%s" % agent_profile_id if agent_profile_id != "" else character.strip_edges().to_lower()


func _ready() -> void:
	floor_max_angle = deg_to_rad(46.0)
	floor_snap_length = 0.25
	super._ready()
	NpcMover.apply_collision_layers(self)
	_mover.setup(self)
	add_to_group("interactables")
	add_to_group("ai_agents")
	add_to_group("session_bots")
	add_to_group(WorldNameplates.GROUP)
	if anim_sprite != null:
		anim_sprite.modulate = tint
	_build_nameplate()
	_setup_autonomous_life()
	if world_activity != "" or session.has("worldActivity"):
		apply_office_presence(session, true)
	else:
		apply_session(session, true)


func _setup_autonomous_life() -> void:
	if autonomous_life != null:
		return
	autonomous_life = MaidAutonomousLifeScript.new()
	autonomous_life.name = "MaidAutonomousLife"
	autonomous_life.setup(self)
	add_child(autonomous_life)


func _exit_tree() -> void:
	_mover.cancel()
	_clear_all_work_exceptions()
	_release_directed_spot()
	_update_pc_screen("", "off")


func set_user_interacting(active: bool) -> void:
	if is_user_interacting == active:
		return
	is_user_interacting = active
	if active and (_work_nav_active or _work_seated or _stand_nav_active):
		_leave_workstation()
	if autonomous_life != null:
		autonomous_life.enforce_priority()
		if active and has_live_connection() and visual_state == "idle":
			play_directional_animation(false)


func can_run_autonomous_life() -> bool:
	if not autonomous_life_enabled or not visible or process_mode == PROCESS_MODE_DISABLED:
		return false
	if is_user_interacting or not has_live_connection():
		return false
	if _work_nav_active or _work_seated or _stand_nav_active:
		return false
	if _directed_mode in ["workstation", "qa_review", "meeting", "approval"]:
		return false
	if world_activity == "project_standby":
		return autonomous_life != null and (autonomous_life.has_method("set_leisure_scope") or ("_office_only_standby" in autonomous_life))
	if world_activity in ["talking_to_master", "off_duty"]:
		return false
	return visual_state == "idle"


func _physics_process(delta: float) -> void:
	_tick_post_work_exceptions(delta)
	if not visible or process_mode == PROCESS_MODE_DISABLED:
		if autonomous_life != null:
			autonomous_life.enforce_priority()
		return
	if autonomous_life != null and autonomous_life.tick_pool_exit(delta):
		return
	if _tick_workstation_behavior(delta):
		return
	if _tick_stand_navigation(delta):
		return
	if _directed_mode == "standby" and world_activity == "project_standby" and not can_run_autonomous_life():
		_tick_local_standby(delta)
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
	nameplate.visible = false
	add_child(nameplate)


## Replaces the bot state with a full ActiveSessionView (contract §1.4: not a delta).
## Returns false when the view is older than what the bot already shows.
func apply_session(view: Dictionary, force: bool = false) -> bool:
	if view.is_empty():
		return false
	if view.has("worldActivity") and _safe_str_val(view, "worldActivity") != "":
		return apply_office_presence(view, force)
	var new_at := int(view.get("updatedAt", 0))
	var cur_at := int(session.get("updatedAt", 0))
	if not force and new_at > 0 and cur_at > 0 and new_at < cur_at:
		return false
	session = view.duplicate(true)
	if _safe_str_val(session, "sessionId") != "":
		session_id = _safe_str_val(session, "sessionId")
	if _safe_str_val(session, "profileId", _safe_str_val(session, "agentProfileId")) != "":
		profile_id = _safe_str_val(session, "profileId", _safe_str_val(session, "agentProfileId"))
	refresh_look_if_renamed()
	is_session_connected = bool(session.get("connected", false))
	var new_state := map_visual_state(str(session.get("operationalStatus", "")))
	var changed := new_state != visual_state or force
	visual_state = new_state
	if world_activity != "":
		world_activity = ""
		_directed_mode = ""
	if autonomous_life != null:
		if autonomous_life.has_method("set_leisure_scope"):
			autonomous_life.call("set_leisure_scope", false, channel_id)
		autonomous_life.enforce_priority()
	if _should_sit_at_workstation():
		_directed_mode = "workstation"
		if not _work_nav_active and not _work_seated:
			_begin_workstation_behavior()
		_update_pc_screen(workstation_id, OfficeDisplaysScript.mode_for_activity(visual_state))
	else:
		if _work_nav_active or _work_seated or _stand_nav_active:
			_leave_workstation()
		_directed_mode = ""
		var pc_mode := OfficeDisplaysScript.mode_for_activity(visual_state) if has_live_connection() else "off"
		_update_pc_screen(workstation_id, pc_mode)
	if changed:
		_play_state_animation()
	_refresh_nameplate()
	return true


## Applies rich Office HQ presence state (`officeRoster` item or enriched session).
func apply_office_presence(entry: Dictionary, force: bool = false) -> bool:
	if entry.is_empty():
		return false
	var new_at := int(entry.get("updatedAt", 0))
	var cur_at := int(session.get("updatedAt", 0))
	if not force and new_at > 0 and cur_at > 0 and new_at < cur_at:
		return false

	for k in entry.keys():
		session[k] = entry[k]

	if _safe_str_val(entry, "sessionId") != "":
		session_id = _safe_str_val(entry, "sessionId")
	var pid := _safe_str_val(entry, "profileId", _safe_str_val(entry, "agentProfileId"))
	if pid != "":
		profile_id = pid
	refresh_look_if_renamed()
	if _safe_str_val(entry, "roleName") != "":
		role_name = _safe_str_val(entry, "roleName")
	if _safe_str_val(entry, "channelId") != "":
		channel_id = _safe_str_val(entry, "channelId")
	if _safe_str_val(entry, "channelName") != "":
		channel_name = _safe_str_val(entry, "channelName")
	if entry.has("isCeo") or entry.has("isCEO"):
		is_ceo = bool(entry.get("isCeo", entry.get("isCEO", is_ceo)))
	var ws_in := _safe_str_val(entry, "workstationId")
	if ws_in != "":
		workstation_id = ws_in

	var next_act := _safe_str_val(entry, "worldActivity", world_activity).to_lower()
	target_zone_type = _safe_str_val(entry, "targetZoneType", target_zone_type)
	target_room_hint = _safe_str_val(entry, "targetRoomHint", _safe_str_val(entry, "assignedRoomId", target_room_hint))
	waiting_reason = _safe_str_val(entry, "waitingReason")
	if entry.has("assignedFloor"):
		assigned_floor = _parse_floor_value(entry.get("assignedFloor"))

	if entry.has("connected"):
		is_session_connected = bool(entry.get("connected", true))
	elif next_act != "":
		is_session_connected = next_act != "off_duty"

	var act_changed := next_act != world_activity or force
	world_activity = next_act

	var new_state := map_world_activity_to_visual_state(world_activity) if world_activity != "" else map_visual_state(str(session.get("operationalStatus", "")))
	var state_changed := new_state != visual_state or act_changed
	visual_state = new_state

	if autonomous_life != null:
		if autonomous_life.has_method("set_leisure_scope"):
			autonomous_life.call("set_leisure_scope", world_activity == "project_standby", channel_id)
		autonomous_life.enforce_priority()

	_apply_world_activity_routing(act_changed)

	if state_changed:
		_play_state_animation()
	_refresh_nameplate()
	return true


func _apply_world_activity_routing(act_changed: bool) -> void:
	if not backend_online or not has_live_connection() or is_user_interacting:
		if _work_nav_active or _work_seated or _stand_nav_active:
			_leave_workstation()
		_directed_mode = ""
		_update_pc_screen(workstation_id, "off")
		return

	match world_activity:
		"executing_at_desk", "deep_focus_work", "revising_work", "blocked_error":
			var target_ws := _find_assigned_workstation_node()
			var pc_mode := OfficeDisplaysScript.mode_for_activity(world_activity)
			if _directed_mode != "workstation" or (_work_seat_node != target_ws and target_ws != null) or (not _work_seated and not _work_nav_active):
				_leave_workstation()
				_directed_mode = "workstation"
				if target_ws != null:
					_begin_directed_seat_behavior(target_ws, "workstation", false)
			_update_pc_screen(workstation_id, pc_mode)

		"reviewing_deliverable":
			var qa_pick := _pick_qa_workstation_node()
			var qa_seat := qa_pick.get("node", null) as Node3D
			var qa_ws := str(qa_pick.get("ws_id", workstation_id))
			var needs_res := bool(qa_pick.get("reserve", false))
			var already_there := _directed_mode == "qa_review" and _work_seat_node == qa_seat and (_work_seated or _work_nav_active)
			if not already_there:
				_leave_workstation()
				_directed_mode = "qa_review"
				if qa_seat != null:
					_begin_directed_seat_behavior(qa_seat, "qa_review", needs_res)
			_update_pc_screen(qa_ws, "review")

		"waiting_briefing", "handoff_sync":
			_update_pc_screen(workstation_id, "off")
			var keep_meeting := _directed_mode == "meeting" and _work_seat_node != null and is_instance_valid(_work_seat_node) and (_work_seated or _work_nav_active) and not act_changed
			if not keep_meeting:
				if _directed_mode != "meeting" or (not _work_seated and not _work_nav_active):
					_leave_workstation()
					_directed_mode = "meeting"
					var meeting_seat := _pick_meeting_seat_node()
					if meeting_seat != null:
						_begin_directed_seat_behavior(meeting_seat, "meeting", true)

		"waiting_master_approval":
			if waiting_reason == "":
				waiting_reason = "Aguardando Master"
			_update_pc_screen(workstation_id, "review")
			if _directed_mode != "approval" or (not _stand_nav_active and not _stand_arrived):
				_leave_workstation()
				_directed_mode = "approval"
				_begin_approval_navigation()

		"project_standby":
			_update_pc_screen(workstation_id, "off")
			if autonomous_life != null and autonomous_life.has_method("set_leisure_scope"):
				if _work_nav_active or _work_seated or _stand_nav_active:
					_leave_workstation()
				_directed_mode = "standby"
				autonomous_life.call("set_leisure_scope", true, channel_id)
				autonomous_life.enforce_priority()
			else:
				if _directed_mode != "standby":
					_leave_workstation()
					_directed_mode = "standby"
					_begin_local_standby_step()

		"talking_to_master":
			_update_pc_screen(workstation_id, "off")
			if _work_nav_active or _work_seated or _stand_nav_active:
				_leave_workstation()
			_directed_mode = ""

		"leisure_free", "off_duty":
			_update_pc_screen(workstation_id, "off")
			if _work_nav_active or _work_seated or _stand_nav_active:
				_leave_workstation()
			_directed_mode = ""
			if autonomous_life != null:
				autonomous_life.enforce_priority()

		_:
			# Fallback when no explicit worldActivity is set
			if _should_sit_at_workstation():
				_directed_mode = "workstation"
				if not _work_nav_active and not _work_seated:
					_begin_workstation_behavior()
				_update_pc_screen(workstation_id, OfficeDisplaysScript.mode_for_activity(visual_state))
			else:
				if _work_nav_active or _work_seated or _stand_nav_active:
					_leave_workstation()
				_directed_mode = ""
				_update_pc_screen(workstation_id, "off")


func set_backend_online(online: bool) -> void:
	if backend_online == online:
		return
	backend_online = online
	if not online:
		if _work_nav_active or _work_seated or _stand_nav_active:
			_leave_workstation()
		_update_pc_screen("", "off")
	elif world_activity != "":
		_apply_world_activity_routing(true)
	if autonomous_life != null:
		autonomous_life.enforce_priority()
	_refresh_nameplate()


func has_live_connection() -> bool:
	if not backend_online or not is_session_connected:
		return false
	if world_activity == "off_duty":
		return false
	var op := str(session.get("operationalStatus", "")).to_lower()
	return not (op in ["disconnected", "offline", "initializing"])


func get_title() -> String:
	var t := _safe_str_val(session, "title").strip_edges()
	if t != "":
		return t
	if channel_name != "" and role_name != "":
		return "%s · %s" % [channel_name, role_name]
	if role_name != "":
		return role_name
	return "Conversa"


func get_character_name() -> String:
	var dn := str(session.get("displayName", "") if session.get("displayName", null) != null else "").strip_edges()
	var n := str(session.get("characterName", "") if session.get("characterName", null) != null else "").strip_edges()
	if dn != "":
		return dn
	if n != "":
		return n
	var cid := str(session.get("characterId", "") if session.get("characterId", null) != null else "").strip_edges()
	return cid if cid != "" else "?"


func get_model_label() -> String:
	var m := str(session.get("modelId", "")).strip_edges()
	return m if m != "" else "modelo padrão"


func get_state_label() -> String:
	if world_activity != "":
		if world_activity == "waiting_master_approval" and waiting_reason != "":
			return waiting_reason
		if WORLD_ACTIVITY_LABELS.has(world_activity):
			return str(WORLD_ACTIVITY_LABELS[world_activity])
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
	elif visual_state == "waiting_approval" or world_activity == "waiting_master_approval":
		base = Color(1.0, 0.86, 0.35)
	if not has_live_connection():
		base = base.darkened(0.35)
	nameplate.modulate = base


func _play_state_animation() -> void:
	if _work_seated:
		if _directed_mode in ["meeting", "standby"]:
			play_state_animation("sitting")
			return
		match visual_state:
			"thinking":
				play_named_animation("thinking")
			"working":
				var tool := str(session.get("activeTool", "")) if session.get("activeTool") != null else ""
				play_named_animation("using_tools" if tool != "" else "working")
			"error":
				play_named_animation("failure", true)
			_:
				play_state_animation("sitting")
		return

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
	return InteractionPrompt.format("Conversar com %s · %s" % [get_character_name(), get_title()])


## Status key for the HUD: backend down or session not connected win over the state.
func get_display_status() -> String:
	if not backend_online:
		return "offline"
	if not has_live_connection():
		return "disconnected"
	if world_activity == "waiting_master_approval":
		return "waiting_approval"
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
	var label := get_state_label() if world_activity != "" else AgentStatusText.label(st)
	var tool := str(session.get("activeTool", "")) if session.get("activeTool") != null else ""
	if st in ["working", "researching"] and tool != "":
		label += " (%s)" % tool
	info["state_label"] = label
	info["subtitle"] = get_title()
	var cid := _safe_str_val(session, "characterId")
	if world_activity == "waiting_master_approval":
		info["accent"] = Color(1.0, 0.86, 0.32)
	else:
		info["accent"] = AgentStatusText.accent_for(cid, tint.lerp(Color(0.8, 0.78, 0.95), 0.5))
	return info


func interact(_master: Node) -> void:
	if _master is Node3D:
		greet_master(_master as Node3D)
	bot_interacted.emit(self)


func set_level_visible(show: bool) -> void:
	super.set_level_visible(show)


func set_xray(enabled: bool) -> void:
	super.set_xray(enabled)
	if anim_sprite != null and not enabled:
		anim_sprite.modulate = tint


# ============================================================================
# Workstation, QA, War Room & Reception Directed Behavior
# ============================================================================

func _should_sit_at_workstation() -> bool:
	if not has_live_connection() or is_user_interacting:
		return false
	if world_activity != "":
		return world_activity in ["executing_at_desk", "deep_focus_work", "revising_work", "blocked_error", "reviewing_deliverable"]
	return (visual_state in ["working", "thinking"]) and workstation_id != ""


func _should_keep_directed_seat() -> bool:
	if not has_live_connection() or is_user_interacting:
		return false
	if _directed_mode == "meeting":
		return world_activity in ["waiting_briefing", "handoff_sync"]
	if _directed_mode == "qa_review":
		return world_activity == "reviewing_deliverable"
	if _directed_mode == "standby":
		return world_activity == "project_standby"
	if _directed_mode == "workstation":
		return _should_sit_at_workstation()
	return _should_sit_at_workstation()


func _reservation_owner_id() -> String:
	if character_id != "":
		return character_id
	if profile_id != "":
		return "bot_profile_%s" % profile_id
	return "bot_%d" % get_instance_id()


func _release_directed_spot() -> void:
	if _reserved_directed_spot != "":
		MaidAutonomousLifeScript.release_spot(_reserved_directed_spot, _reservation_owner_id())
		_reserved_directed_spot = ""
	MaidAutonomousLifeScript.release_owner_spots(_reservation_owner_id())


func _update_pc_screen(ws_id: String, mode: String) -> void:
	var norm_ws := OfficeDisplaysScript.normalize_ws_id(ws_id)
	if _active_pc_ws_id != "" and _active_pc_ws_id != norm_ws and _active_pc_mode != "off":
		workstation_visual_changed.emit(_active_pc_ws_id, "off")
	if norm_ws == "":
		_active_pc_ws_id = ""
		_active_pc_mode = "off"
		return
	if _active_pc_ws_id == norm_ws and _active_pc_mode == mode:
		return
	_active_pc_ws_id = norm_ws
	_active_pc_mode = mode
	workstation_visual_changed.emit(norm_ws, mode)


func _find_workstation_node_by_id(ws_id: String) -> Node3D:
	if not is_inside_tree() or ws_id == "":
		return null
	var tree := get_tree()
	if tree == null:
		return null
	var target_ws := ws_id.trim_prefix("Anchor_")
	for raw_n in tree.get_nodes_in_group("office_workstations"):
		if not is_instance_valid(raw_n) or not (raw_n is Node3D):
			continue
		var n := raw_n as Node3D
		if n.has_meta("workstation_info"):
			var wi := n.get_meta("workstation_info") as Dictionary
			if str(wi.get("id", "")) == target_ws:
				return n
	return null


func _find_assigned_workstation_node() -> Node3D:
	return _find_workstation_node_by_id(workstation_id)


func _is_qa_or_supervisor_ws(ws_id: String) -> bool:
	var n := ws_id.trim_prefix("Anchor_").to_lower()
	return n.begins_with("office_qa_") or n == "office_ceo_desk" or n.begins_with("office_mgr_")


func _pick_qa_workstation_node() -> Dictionary:
	if _is_qa_or_supervisor_ws(workstation_id) or is_ceo:
		var own_n := _find_assigned_workstation_node()
		if own_n != null:
			return {"node": own_n, "ws_id": workstation_id, "reserve": false}

	if is_inside_tree():
		var tree := get_tree()
		var oid := _reservation_owner_id()
		if tree != null:
			var qa_cands: Array[Dictionary] = []
			for raw_n in tree.get_nodes_in_group("office_workstations"):
				if not is_instance_valid(raw_n) or not (raw_n is Node3D):
					continue
				var n := raw_n as Node3D
				var wi := n.get_meta("workstation_info", {}) as Dictionary
				var wid := str(wi.get("id", ""))
				if not wid.begins_with("office_qa_"):
					continue
				var spot_id := "seat:Chair_%s" % wid
				if MaidAutonomousLifeScript.is_spot_reserved(spot_id, oid):
					continue
				if _is_seat_occupied_by_other(n):
					continue
				qa_cands.append({"node": n, "ws_id": wid, "dist": global_position.distance_squared_to(n.global_position)})
			qa_cands.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
				return float(a["dist"]) < float(b["dist"])
			)
			if not qa_cands.is_empty():
				return {"node": qa_cands[0]["node"], "ws_id": str(qa_cands[0]["ws_id"]), "reserve": true}

	var fallback_n := _find_assigned_workstation_node()
	return {"node": fallback_n, "ws_id": workstation_id, "reserve": false}


func _pick_meeting_seat_node() -> Node3D:
	if not is_inside_tree():
		return null
	var tree := get_tree()
	if tree == null:
		return null
	var oid := _reservation_owner_id()

	var prefer_visitor := target_room_hint.begins_with("office_mgr_") or target_zone_type == "manager_office"
	var mgr_prefix := ""
	if target_room_hint == "office_mgr_creative":
		mgr_prefix = "office_mgr_01_Visitor"
	elif target_room_hint == "office_mgr_tech":
		mgr_prefix = "office_mgr_02_Visitor"
	elif target_room_hint == "office_mgr_projects":
		mgr_prefix = "office_mgr_03_Visitor"

	var preferred: Array[Node3D] = []
	var war_seats: Array[Node3D] = []
	for raw_s in tree.get_nodes_in_group("mansion_seats"):
		if not is_instance_valid(raw_s) or not (raw_s is Node3D):
			continue
		var s := raw_s as Node3D
		if not s.has_meta("seat_info"):
			continue
		var sinfo := s.get_meta("seat_info") as Dictionary
		var sid := "seat:%s" % str(sinfo.get("id", s.name))
		if MaidAutonomousLifeScript.is_spot_reserved(sid, oid):
			continue
		if _is_seat_occupied_by_other(s):
			continue
		if prefer_visitor and ((mgr_prefix != "" and s.name.begins_with(mgr_prefix)) or (mgr_prefix == "" and s.name.contains("_Visitor"))):
			preferred.append(s)
		elif s.name.begins_with("WarRoom_Chair_"):
			war_seats.append(s)

	var pool := preferred if not preferred.is_empty() else war_seats
	if pool.is_empty():
		return null
	pool.sort_custom(func(a: Node3D, b: Node3D) -> bool:
		return global_position.distance_squared_to(a.global_position) < global_position.distance_squared_to(b.global_position)
	)
	return pool[0]


func _is_seat_occupied_by_other(seat: Node3D) -> bool:
	if not is_inside_tree() or seat == null or not is_instance_valid(seat):
		return false
	var tree := get_tree()
	if tree == null:
		return false
	var info := seat.get_meta("seat_info", {}) as Dictionary
	var seat_w := seat.global_transform * (info.get("local_seat_offset", Vector3(0.0, 0.16, 0.0)) as Vector3)
	for grp in ["master_player", "ai_agents", "session_bots", "ambient_npcs"]:
		for raw in tree.get_nodes_in_group(grp):
			if not is_instance_valid(raw) or raw == self or not (raw is Node3D):
				continue
			var n := raw as Node3D
			if not n.visible:
				continue
			if absf(n.global_position.y - seat_w.y) <= 1.0:
				if Vector2(n.global_position.x - seat_w.x, n.global_position.z - seat_w.z).length() <= 0.65:
					return true
	return false


func _begin_workstation_behavior() -> void:
	var seat := _find_assigned_workstation_node()
	if seat != null:
		_begin_directed_seat_behavior(seat, "workstation", false)


func _begin_directed_seat_behavior(seat: Node3D, mode: String, reserve_seat: bool) -> void:
	if autonomous_life == null or not is_inside_tree() or seat == null or not is_instance_valid(seat):
		return
	var info := seat.get_meta("seat_info", {}) as Dictionary
	var spot_id := "seat:%s" % str(info.get("id", seat.name))
	if reserve_seat:
		if not MaidAutonomousLifeScript.reserve_spot(spot_id, _reservation_owner_id()):
			return
		_reserved_directed_spot = spot_id

	var local_seat: Vector3 = info.get("local_seat_offset", Vector3(0.0, 0.16, 0.0))
	var local_front: Vector3 = info.get("local_front", Vector3(0.0, 0.0, 1.0))
	var kind := str(info.get("kind", "chair"))
	var default_app: Vector3 = (-local_front * 0.85) if kind == "chair" else (local_front * 0.85)
	var local_app: Vector3 = info.get("local_approach_offset", default_app)
	var seat_w := seat.global_transform * local_seat
	var pref_w := seat.global_transform * local_app
	var front_w := (seat.global_transform.basis * local_front)
	front_w.y = 0.0
	front_w = front_w.normalized() if front_w.length_squared() > 0.0001 else Vector3(0.0, 0.0, 1.0)

	var nav_map := get_world_3d().navigation_map if get_world_3d() != null else RID()
	var nav_region := autonomous_life._find_navigation_region()
	var nav_ready := nav_region != null and nav_region.navigation_mesh != null and nav_region.navigation_mesh.get_polygon_count() > 0 and nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0
	var resolved := autonomous_life.resolve_safe_seat_stand_point(seat_w, seat.global_position.y, front_w, kind, pref_w, nav_map, nav_ready, true)
	# No safe stand point: keep the preferred one and let the teleport fallback seat the bot.
	var reachable := bool(resolved.get("ok", false))
	var approach_w: Vector3 = resolved["pos"] if reachable else Vector3(pref_w.x, seat.global_position.y, pref_w.z)

	_directed_mode = mode
	_work_seat_node = seat
	_work_seat_world = seat_w
	_work_front_world = front_w
	_work_approach_world = approach_w
	_work_return_world = global_position
	_stand_nav_active = false
	_stand_arrived = false
	_seat_teleport_in = -1.0

	if reachable and Vector2(global_position.x - approach_w.x, global_position.z - approach_w.z).length() <= 0.65 and absf(global_position.y - approach_w.y) <= 0.8:
		_sit_at_workstation()
		return

	var wps: Array[Vector3] = []
	if reachable:
		wps = autonomous_life._build_waypoints(global_position, approach_w, nav_map, nav_ready)
	_work_waypoints = wps
	_work_wp_idx = 0
	_work_nav_active = true
	if wps.is_empty():
		_seat_teleport_in = SEAT_RETRY_SEC
		return
	_mover.start(_work_waypoints, WORK_MOVE_SPEED, 0.45)


## Fallback when the chair cannot be reached on foot. Never sits on top of someone else:
## while the seat is taken the bot waits and tries again.
func _teleport_to_seat() -> void:
	if _work_seat_node == null or not is_instance_valid(_work_seat_node):
		return
	if _is_seat_occupied_by_other(_work_seat_node):
		_seat_teleport_in = SEAT_RETRY_SEC
		return
	if not NpcMover.may_teleport(self, _work_approach_world):
		_retry_walk_to_seat()
		return
	_sit_at_workstation()
	# The spot where it got stuck is not a good place to stand up to.
	_work_return_world = _work_approach_world


## The desk is on another floor: look for a way on foot again, never appear there.
func _retry_walk_to_seat() -> void:
	_seat_teleport_in = SEAT_RETRY_SEC
	if autonomous_life == null:
		return
	autonomous_life._recover_from_walk_stall()
	var wps := NpcPathPlanner.plan(get_tree(), get_world_3d().navigation_map, global_position, _work_approach_world)
	if wps.is_empty():
		return
	_seat_teleport_in = -1.0
	_work_waypoints = wps
	_work_wp_idx = 0
	_mover.start(_work_waypoints, WORK_MOVE_SPEED, 0.45)


func _sit_at_workstation() -> void:
	_mover.cancel()
	_work_nav_active = false
	_seat_teleport_in = -1.0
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
	settle_at(_work_seat_world)
	sit_on(_work_seat_node, _work_seat_node.global_position, _work_front_world)
	facing = MaidAutonomousLifeScript._vector_to_8dir(Vector2(_work_front_world.x, _work_front_world.z))
	if chibi_visual != null:
		chibi_visual.face_world_vector(_work_front_world)
	_play_state_animation()


func _leave_workstation() -> void:
	_mover.cancel()
	_work_nav_active = false
	_seat_teleport_in = -1.0
	_work_waypoints.clear()
	_work_wp_idx = 0
	_stand_nav_active = false
	_stand_arrived = false
	_release_directed_spot()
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
		settle_at(exit_pos)
	stand_from_seat()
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
		if not _should_keep_directed_seat():
			_leave_workstation()
			return false
		velocity = Vector3.ZERO
		global_position = _work_seat_world
		if chibi_visual != null:
			chibi_visual.face_world_vector(_work_front_world)
		return true

	if not _work_nav_active:
		return false
	if not _should_keep_directed_seat() or _work_seat_node == null or not is_instance_valid(_work_seat_node):
		_leave_workstation()
		return false

	if _seat_teleport_in >= 0.0:
		velocity = Vector3.ZERO
		if not current_anim_id.begins_with("idle"):
			play_directional_animation(false)
		_seat_teleport_in -= delta
		if _seat_teleport_in < 0.0:
			_teleport_to_seat()
		return true

	var result := _mover.step(delta)
	_work_wp_idx = _mover.index
	if result == NpcMover.Result.ARRIVED:
		_sit_at_workstation()
	elif result == NpcMover.Result.STUCK:
		_teleport_to_seat()
	return true


# ---------------------------------------------------------------------------
# Standing Navigation (Master Approval in Lobby/War Room & Office Standby)
# ---------------------------------------------------------------------------

func _begin_approval_navigation() -> void:
	if autonomous_life == null or not is_inside_tree():
		return
	var use_war_room := target_room_hint == "office_war_room" or target_zone_type == "meeting_room"
	var y_off := WorldLevels.storey_elevation(0)
	var base := Vector3(95.5, y_off, -3.0) if use_war_room else Vector3(101.2, y_off, -2.8)
	var jitter_x := float((absi(hash(profile_id if profile_id != "" else session_id)) % 5) - 2) * 0.75
	var target := Vector3(base.x + jitter_x, y_off, base.z)
	var face := Vector3(0.0, 0.0, 1.0)
	_start_stand_navigation(target, face)


func _begin_local_standby_step() -> void:
	if autonomous_life == null or not is_inside_tree():
		return
	var lounge := _pick_standby_seat_node()
	if lounge != null:
		_begin_directed_seat_behavior(lounge, "standby", true)
		return
	var y_off := WorldLevels.storey_elevation(0)
	var room_ids: Array[String] = ["office_coffee_lounge", "office_war_room", "office_lobby"]
	var pick: String = room_ids[absi(hash(_reservation_owner_id() + str(Time.get_ticks_msec() / 4000))) % room_ids.size()]
	var r := OfficeHQPlanScript.get_room(pick)
	var c := OfficeHQPlanScript.room_center(r) if not r.is_empty() else Vector2(111.0, -3.0)
	_start_stand_navigation(Vector3(c.x, y_off, c.y), Vector3(0.0, 0.0, 1.0))


func _pick_standby_seat_node() -> Node3D:
	if not is_inside_tree():
		return null
	var tree := get_tree()
	if tree == null:
		return null
	var oid := _reservation_owner_id()
	var cands: Array[Node3D] = []
	for raw_s in tree.get_nodes_in_group("mansion_seats"):
		if not is_instance_valid(raw_s) or not (raw_s is Node3D):
			continue
		var s := raw_s as Node3D
		if not s.has_meta("seat_info"):
			continue
		if not (s.name.begins_with("CoffeeLounge_") or s.name.begins_with("Lobby_Sofa_") or s.name.begins_with("WarRoom_Chair_")):
			continue
		var sinfo := s.get_meta("seat_info") as Dictionary
		var sid := "seat:%s" % str(sinfo.get("id", s.name))
		if MaidAutonomousLifeScript.is_spot_reserved(sid, oid) or _is_seat_occupied_by_other(s):
			continue
		cands.append(s)
	if cands.is_empty():
		return null
	return cands[absi(hash(oid)) % cands.size()]


func _start_stand_navigation(target_pos: Vector3, face_dir: Vector3) -> void:
	if autonomous_life == null or not is_inside_tree():
		return
	var nav_map := get_world_3d().navigation_map if get_world_3d() != null else RID()
	var nav_region := autonomous_life._find_navigation_region()
	var nav_ready := nav_region != null and nav_region.navigation_mesh != null and nav_region.navigation_mesh.get_polygon_count() > 0 and nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0
	var dest := NavigationServer3D.map_get_closest_point(nav_map, target_pos) if nav_ready else target_pos
	_stand_target_pos = dest
	_stand_face_dir = face_dir
	_stand_arrived = false

	if Vector2(global_position.x - dest.x, global_position.z - dest.z).length() <= 0.55 and absf(global_position.y - dest.y) <= 0.8:
		_arrive_at_stand_target()
		return

	var wps := autonomous_life._build_waypoints(global_position, dest, nav_map, nav_ready)
	if wps.is_empty():
		_teleport_to_stand_target()
		return
	_work_waypoints = wps
	_work_wp_idx = 0
	_stand_nav_active = true
	_mover.start(_work_waypoints, WORK_MOVE_SPEED, 0.45)


## No way to walk there: appear beside the target instead of "arriving" far from it.
func _teleport_to_stand_target() -> void:
	NpcMover.teleport_near(self, _stand_target_pos, autonomous_life.is_free_to_stand)
	_arrive_at_stand_target()


func _arrive_at_stand_target() -> void:
	_mover.cancel()
	_stand_nav_active = false
	_stand_arrived = true
	_work_waypoints.clear()
	_work_wp_idx = 0
	velocity = Vector3.ZERO
	facing = MaidAutonomousLifeScript._vector_to_8dir(Vector2(_stand_face_dir.x, _stand_face_dir.z))
	if chibi_visual != null:
		chibi_visual.face_world_vector(_stand_face_dir)
	_standby_dwell = 6.0
	_play_state_animation()


func _tick_stand_navigation(delta: float) -> bool:
	if not _stand_nav_active:
		return false
	if not has_live_connection() or is_user_interacting or not (_directed_mode in ["approval", "standby"]):
		_stand_nav_active = false
		_mover.cancel()
		return false
	var result := _mover.step(delta)
	_work_wp_idx = _mover.index
	if result == NpcMover.Result.ARRIVED:
		_arrive_at_stand_target()
	elif result == NpcMover.Result.STUCK:
		_teleport_to_stand_target()
	return true


func _tick_local_standby(delta: float) -> void:
	velocity.x = 0.0
	velocity.z = 0.0
	_standby_dwell -= delta
	if _standby_dwell <= 0.0:
		_standby_dwell = 8.0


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
