class_name BotNPCManager
extends Node

## Dynamic world bots: unifies active conversations (`activeSessions`) and
## organizational agent profiles (`officeRoster`) into SessionBotNPC actors.
##
## Sources (never invented locally):
## - `activeSessions` + `officeRoster` in BridgeSnapshot
## - WebSocket `session.state_changed` and `office.presence_updated`
## - Periodic reconcile via GET /v1/sessions/active while connected
##
## Supports user-controlled unlimited NPC roster spawn (`npcLimitMode = "unlimited"`)
## or priority-sorted custom limit (`npcLimitMode = "custom"` + `maxVisibleNpcs`),
## fixed workstation reservation, and direct Office HQ spawn.

signal bot_spawned(bot: SessionBotNPC)
signal bot_removed(session_id: String, bot: SessionBotNPC)
signal bot_interacted(session_id: String, character_id: String)
signal workstation_visual_changed(ws_id: String, mode: String)

const SessionBotScript := preload("res://scripts/bots/session_bot_npc.gd")
const OfficeHQPlanScript := preload("res://scripts/office/office_hq_plan.gd")
const OfficeDisplaysScript := preload("res://scripts/world/office_displays.gd")
const MIN_SPACING := 0.9
const POLL_INTERVAL_SEC := 15.0

## Fallback slots for non-organizational sessions when no free workstation exists.
const FALLBACK_SLOTS := [
	[6.4, 1, -6.4], [7.8, 1, -6.4], [9.2, 1, -6.4], [10.6, 1, -6.4],
	[12.2, 1, -8.6], [12.2, 1, -10.4], [6.4, 1, -11.4],
	[-12.6, -1, 10.0], [-11.0, -1, 10.0], [-9.4, -1, 10.0], [-7.8, -1, 10.0],
	[-4.4, -1, 10.0], [-2.8, -1, 10.0], [2.8, -1, 10.0], [4.4, -1, 10.0],
	[7.8, -1, 10.0], [9.4, -1, 10.0], [11.0, -1, 10.0], [12.6, -1, 10.0],
	[-12.0, -1, 20.0], [-10.0, -1, 20.0], [-8.0, -1, 20.0], [-6.0, -1, 20.0],
	[0.0, -1, 20.0], [2.0, -1, 20.0], [4.0, -1, 20.0], [6.0, -1, 20.0],
	[8.0, -1, 20.0], [10.0, -1, 20.0], [12.0, -1, 20.0],
]

var world_parent: Node3D = null
var workstation_provider: Callable = Callable()
var conversation_panel: Node = null
var office_displays: Node = null
var backend_online: bool = false
var poll_enabled: bool = true
var autonomous_life_enabled: bool = true

## User-controlled world simulation preferences (worldSimulation).
var npc_limit_mode: String = "unlimited"
var max_visible_npcs: int = 0
var show_idle_roster: bool = true

var bots: Dictionary = {} # bot_key -> SessionBotNPC
var fixed_npcs: Dictionary = {} # character_id -> Node3D
var fixed_bindings: Dictionary = {} # character_id -> ActiveSessionView
var _slots: Dictionary = {} # bot_key -> {"kind", "id", "position"}
var _client: Node = null
var _poll_timer: float = 0.0

var _last_sessions: Array = []
var _last_roster: Array = []
var _has_sessions_data: bool = false
var _has_roster_data: bool = false


func setup(parent: Node3D, provider: Callable = Callable()) -> void:
	world_parent = parent
	workstation_provider = provider


func bind_conversation_panel(panel: Node) -> void:
	conversation_panel = panel


func bind_office_displays(displays: Node) -> void:
	office_displays = displays
	if office_displays != null and office_displays.has_method("set_workstation_screen_mode"):
		for k in bots.keys():
			var bot := bots[k] as SessionBotNPC
			if is_instance_valid(bot) and bot._active_pc_ws_id != "":
				office_displays.call("set_workstation_screen_mode", bot._active_pc_ws_id, bot._active_pc_mode)


## Registers an existing NPC as the bot of the first active non-roster session of `character_id`.
func adopt_fixed_npc(character_id: String, npc: Node3D) -> void:
	if character_id != "" and npc != null:
		fixed_npcs[character_id] = npc


func bind_backend_client(client: Node) -> void:
	if _client == client or client == null:
		return
	_client = client
	if client.has_signal("snapshot_received"):
		client.snapshot_received.connect(_on_snapshot)
	if client.has_signal("session_state_changed"):
		client.session_state_changed.connect(apply_session_state)
	if client.has_signal("active_sessions_received"):
		client.active_sessions_received.connect(sync_sessions)
	if client.has_signal("office_presence_updated"):
		client.office_presence_updated.connect(_on_office_presence_updated)
	if client.has_signal("preferences_loaded"):
		client.preferences_loaded.connect(_on_preferences_loaded)
	if client.has_signal("backend_connection_changed"):
		client.backend_connection_changed.connect(_on_backend_connection_changed)
	backend_online = bool(client.get("is_backend_connected"))
	var snap: Variant = client.get("last_snapshot")
	if snap is Dictionary and not (snap as Dictionary).is_empty():
		_on_snapshot(snap)


func apply_world_simulation_prefs(prefs: Dictionary) -> void:
	if prefs.is_empty():
		return
	_apply_prefs_no_reconcile(prefs)
	if _has_sessions_data or _has_roster_data:
		_reconcile_entries()


func _apply_prefs_no_reconcile(prefs: Dictionary) -> void:
	if prefs.has("npcLimitMode"):
		var mode := str(prefs.get("npcLimitMode", "unlimited")).strip_edges().to_lower()
		npc_limit_mode = mode if mode in ["unlimited", "custom"] else "unlimited"
	if prefs.has("maxVisibleNpcs"):
		max_visible_npcs = maxi(0, int(prefs.get("maxVisibleNpcs", 0)))
	if prefs.has("showIdleRoster"):
		show_idle_roster = bool(prefs.get("showIdleRoster", true))


func _on_preferences_loaded(prefs: Dictionary) -> void:
	if prefs.has("worldSimulation") and prefs["worldSimulation"] is Dictionary:
		apply_world_simulation_prefs(prefs["worldSimulation"] as Dictionary)


func _process(delta: float) -> void:
	if not poll_enabled or _client == null or not backend_online:
		return
	_poll_timer += delta
	if _poll_timer >= POLL_INTERVAL_SEC:
		_poll_timer = 0.0
		if _client.has_method("fetch_active_sessions"):
			_client.call("fetch_active_sessions")


func _on_snapshot(snapshot: Dictionary) -> void:
	if snapshot.has("worldSimulation") and snapshot["worldSimulation"] is Dictionary:
		_apply_prefs_no_reconcile(snapshot["worldSimulation"] as Dictionary)
	var got_any := false
	if snapshot.has("activeSessions") and snapshot["activeSessions"] is Array:
		_last_sessions = (snapshot["activeSessions"] as Array).duplicate(true)
		_has_sessions_data = true
		got_any = true
	if snapshot.has("officeRoster") and snapshot["officeRoster"] is Array:
		_last_roster = (snapshot["officeRoster"] as Array).duplicate(true)
		_has_roster_data = true
		got_any = true
	if not got_any:
		return
	_reconcile_entries()


func _on_office_presence_updated(payload: Dictionary) -> void:
	if payload.is_empty():
		return
	if payload.has("worldSimulation") and payload["worldSimulation"] is Dictionary:
		_apply_prefs_no_reconcile(payload["worldSimulation"] as Dictionary)
	if payload.has("officeRoster") and payload["officeRoster"] is Array:
		_last_roster = (payload["officeRoster"] as Array).duplicate(true)
		_has_roster_data = true
		_reconcile_entries()
		_refresh_panel_profile()


func _refresh_panel_profile() -> void:
	if conversation_panel == null or not conversation_panel.has_method("update_profile_view"):
		return
	for key in bots.keys():
		var bot := bots[key] as SessionBotNPC
		if is_instance_valid(bot) and bot.profile_id != "":
			conversation_panel.call("update_profile_view", bot.session)


func _on_backend_connection_changed(connected: bool, _reason: String) -> void:
	backend_online = connected
	_poll_timer = 0.0
	for sid in bots.keys():
		var bot := bots[sid] as SessionBotNPC
		if is_instance_valid(bot):
			bot.set_backend_online(connected)


# ---------------------------------------------------------------------------
# Unified Session + Office Roster Reconciliation
# ---------------------------------------------------------------------------

func sync_sessions(sessions: Array) -> void:
	_last_sessions = sessions.duplicate(true)
	_has_sessions_data = true
	_reconcile_entries()


func sync_office_roster(roster: Array) -> void:
	_last_roster = roster.duplicate(true)
	_has_roster_data = true
	_reconcile_entries()


func _reconcile_entries() -> void:
	var merged: Array[Dictionary] = _build_merged_entries()

	# Priority-sorted limit only when user explicitly selected "custom" + positive cap.
	if npc_limit_mode == "custom" and max_visible_npcs > 0 and merged.size() > max_visible_npcs:
		var indexed: Array[Dictionary] = []
		for i in range(merged.size()):
			indexed.append({
				"idx": i,
				"prio": _entry_priority(merged[i]),
				"entry": merged[i],
			})
		indexed.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
			var pa := int(a["prio"])
			var pb := int(b["prio"])
			if pa != pb:
				return pa > pb
			return int(a["idx"]) < int(b["idx"])
		)
		merged.clear()
		for i in range(max_visible_npcs):
			merged.append(indexed[i]["entry"] as Dictionary)

	# Fixed NPC bindings (Hermes): first non-organizational session of that character.
	var new_bindings: Dictionary = {}
	for v in merged:
		var cid := _s(v, "characterId")
		if fixed_npcs.has(cid) and not new_bindings.has(cid) and not _is_organizational_entry(v):
			new_bindings[cid] = v.duplicate(true)
	fixed_bindings = new_bindings

	var wanted: Dictionary = {}
	var wanted_order: Array[String] = []
	for v in merged:
		if _is_fixed_bound(v):
			continue
		var key := _s(v, "_bot_key")
		if key == "":
			continue
		wanted[key] = v
		wanted_order.append(key)

	# Re-key existing bots if a roster item gained/changed sessionId or vice versa.
	_rekey_matching_bots(wanted)

	# Remove bots no longer present in wanted.
	for existing_key in bots.keys():
		if not wanted.has(existing_key):
			remove_bot(existing_key)

	# Reserve every agent's persisted workstationId before allocating slots.
	var reserved_ws: Dictionary = {} # normalized ws_id -> bot_key
	for key in wanted_order:
		var entry := wanted[key] as Dictionary
		var req_ws := OfficeDisplaysScript.normalize_ws_id(_s(entry, "workstationId"))
		if req_ws != "" and not reserved_ws.has(req_ws):
			reserved_ws[req_ws] = key

	var free_ws := _collect_workstations()
	for key in wanted_order:
		var entry := wanted[key] as Dictionary
		if bots.has(key):
			var bot := bots[key] as SessionBotNPC
			if is_instance_valid(bot):
				_apply_entry_to_bot(bot, entry)
		else:
			_spawn_bot(key, entry, free_ws, reserved_ws)


func _build_merged_entries() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	var seen_profiles: Dictionary = {}
	var seen_sessions: Dictionary = {}

	var sessions_by_id: Dictionary = {}
	var sessions_by_profile: Dictionary = {}
	for raw_s in _last_sessions:
		if not (raw_s is Dictionary):
			continue
		var sd := raw_s as Dictionary
		var sid := _s(sd, "sessionId")
		var pid := _s(sd, "agentProfileId", _s(sd, "profileId"))
		if sid != "" and not sessions_by_id.has(sid):
			sessions_by_id[sid] = sd
		if pid != "" and not sessions_by_profile.has(pid):
			sessions_by_profile[pid] = sd

	# 1. Organizational roster items first (source of truth for Office HQ presence).
	for idx in range(_last_roster.size()):
		var raw_r: Variant = _last_roster[idx]
		if not (raw_r is Dictionary):
			continue
		var entry := (raw_r as Dictionary).duplicate(true)
		var pid := _s(entry, "profileId", _s(entry, "agentProfileId"))
		var sid := _s(entry, "sessionId")

		if pid != "" and seen_profiles.has(pid):
			continue
		if sid != "" and seen_sessions.has(sid):
			continue

		var matched_sess: Dictionary = {}
		if sid != "" and sessions_by_id.has(sid):
			matched_sess = sessions_by_id[sid] as Dictionary
		elif pid != "" and sessions_by_profile.has(pid):
			matched_sess = sessions_by_profile[pid] as Dictionary
			if sid == "":
				sid = _s(matched_sess, "sessionId")
				if sid != "":
					entry["sessionId"] = sid

		if not matched_sess.is_empty():
			for sk in ["modelId", "title", "operationalStatus", "activeTool", "connected", "updatedAt", "providerId", "providerKind", "characterName", "characterId", "agentId"]:
				if (not entry.has(sk) or entry[sk] == null or str(entry[sk]) == "") and matched_sess.has(sk) and matched_sess[sk] != null:
					entry[sk] = matched_sess[sk]

		if not show_idle_roster and _is_idle_roster_entry(entry) and matched_sess.is_empty():
			continue

		if pid != "":
			seen_profiles[pid] = true
		if sid != "":
			seen_sessions[sid] = true

		var bot_key := sid if sid != "" else ("roster:%s" % pid if pid != "" else "roster:%d" % idx)
		entry["_bot_key"] = bot_key
		out.append(entry)

	# 2. Remaining standalone activeSessions (deduplicated against roster).
	for raw_s in _last_sessions:
		if not (raw_s is Dictionary):
			continue
		var s := (raw_s as Dictionary).duplicate(true)
		var sid := _s(s, "sessionId")
		var pid := _s(s, "agentProfileId", _s(s, "profileId"))
		if sid == "" or seen_sessions.has(sid):
			continue
		if pid != "" and seen_profiles.has(pid):
			continue
		seen_sessions[sid] = true
		if pid != "":
			seen_profiles[pid] = true
		s["_bot_key"] = sid
		out.append(s)

	return out


func _rekey_matching_bots(wanted: Dictionary) -> void:
	for w_key in wanted.keys():
		if bots.has(w_key):
			continue
		var entry := wanted[w_key] as Dictionary
		var pid := _s(entry, "profileId", _s(entry, "agentProfileId"))
		var sid := _s(entry, "sessionId")
		var old_key := ""
		for ek in bots.keys():
			if wanted.has(ek):
				continue
			var b := bots[ek] as SessionBotNPC
			if not is_instance_valid(b):
				continue
			if (pid != "" and b.profile_id == pid) or (sid != "" and b.session_id == sid):
				old_key = ek
				break
		if old_key != "":
			var bot := bots[old_key] as SessionBotNPC
			bots.erase(old_key)
			bots[w_key] = bot
			if _slots.has(old_key):
				_slots[w_key] = _slots[old_key]
				_slots.erase(old_key)


## One `session.state_changed` payload (full ActiveSessionView, replaces the bot).
func apply_session_state(view: Dictionary) -> void:
	var sid := _s(view, "sessionId")
	var pid := _s(view, "agentProfileId", _s(view, "profileId"))
	if sid == "" and pid == "":
		return
	var cid := _s(view, "characterId")
	if fixed_bindings.has(cid) and _s(fixed_bindings[cid] as Dictionary, "sessionId") == sid and not _is_organizational_entry(view):
		fixed_bindings[cid] = view.duplicate(true)
		return
	if fixed_npcs.has(cid) and not fixed_bindings.has(cid) and not bots.has(sid) and not _is_organizational_entry(view):
		fixed_bindings[cid] = view.duplicate(true)
		return

	var existing := get_bot(sid)
	if existing == null and pid != "":
		existing = get_bot_by_profile(pid)
	if existing != null:
		_apply_entry_to_bot(existing, view)
		return

	if npc_limit_mode == "custom" and max_visible_npcs > 0 and bots.size() >= max_visible_npcs:
		return

	var key := sid if sid != "" else "roster:%s" % pid
	var reserved_ws := {}
	var req_ws := OfficeDisplaysScript.normalize_ws_id(_s(view, "workstationId"))
	if req_ws != "":
		reserved_ws[req_ws] = key
	_spawn_bot(key, view, _collect_workstations(), reserved_ws)


func remove_bot(bot_key: String) -> void:
	if not bots.has(bot_key):
		return
	var bot := bots[bot_key] as SessionBotNPC
	bots.erase(bot_key)
	_slots.erase(bot_key)
	if is_instance_valid(bot):
		if bot._active_pc_ws_id != "":
			_on_bot_workstation_visual_changed(bot._active_pc_ws_id, "off")
		if bot.autonomous_life != null:
			bot.autonomous_life.yield_control()
		bot.remove_from_group("interactables")
		bot.remove_from_group("ai_agents")
		bot.remove_from_group("session_bots")
		bot_removed.emit(bot_key, bot)
		if bot.get_parent() != null:
			bot.get_parent().remove_child(bot)
		bot.queue_free()


func clear_bots() -> void:
	for sid in bots.keys():
		remove_bot(sid)
	_last_sessions.clear()
	_last_roster.clear()
	_has_sessions_data = false
	_has_roster_data = false


func set_autonomous_life_paused(paused: bool) -> void:
	autonomous_life_enabled = not paused
	for sid in bots.keys():
		var bot := bots[sid] as SessionBotNPC
		if is_instance_valid(bot):
			bot.autonomous_life_enabled = autonomous_life_enabled
			if bot.autonomous_life != null:
				bot.autonomous_life.enforce_priority()


func get_bot(session_or_key: String) -> SessionBotNPC:
	if bots.has(session_or_key):
		return bots[session_or_key] as SessionBotNPC
	for k in bots.keys():
		var bot := bots[k] as SessionBotNPC
		if is_instance_valid(bot) and (bot.session_id == session_or_key or bot.profile_id == session_or_key):
			return bot
	return null


func get_bot_by_profile(profile_id: String) -> SessionBotNPC:
	if profile_id == "":
		return null
	for k in bots.keys():
		var bot := bots[k] as SessionBotNPC
		if is_instance_valid(bot) and bot.profile_id == profile_id:
			return bot
	return null


func get_slot(session_or_key: String) -> Dictionary:
	if _slots.has(session_or_key):
		return _slots[session_or_key] as Dictionary
	var bot := get_bot(session_or_key)
	if bot != null:
		for k in _slots.keys():
			if bots.get(k, null) == bot:
				return _slots[k] as Dictionary
	return {}


## Session bound to a fixed NPC (e.g. Hermes), or "" when it has none.
func session_for_fixed(character_id: String) -> String:
	if not fixed_bindings.has(character_id):
		return ""
	return str((fixed_bindings[character_id] as Dictionary).get("sessionId", ""))


func _is_fixed_bound(view: Dictionary) -> bool:
	if _is_organizational_entry(view):
		return false
	var cid := _s(view, "characterId")
	if not fixed_bindings.has(cid):
		return false
	return str((fixed_bindings[cid] as Dictionary).get("sessionId", "")) == _s(view, "sessionId")


func _apply_entry_to_bot(bot: SessionBotNPC, entry: Dictionary) -> void:
	var req_ws := _s(entry, "workstationId")
	if req_ws != "":
		bot.workstation_id = req_ws
	if entry.has("worldActivity") and _s(entry, "worldActivity") != "":
		bot.apply_office_presence(entry)
	else:
		bot.apply_session(entry)


func _spawn_bot(bot_key: String, view: Dictionary, free_ws: Array, reserved_ws: Dictionary = {}) -> SessionBotNPC:
	if world_parent == null:
		return null
	var bot := SessionBotScript.new() as SessionBotNPC
	bot.setup(view)
	bot.backend_online = backend_online
	bot.autonomous_life_enabled = autonomous_life_enabled
	var slot := _allocate_slot(bot_key, _s(view, "characterId"), free_ws, view, reserved_ws)
	if _s(view, "workstationId") != "":
		bot.workstation_id = _s(view, "workstationId")
	elif str(slot.get("kind", "")) == "workstation":
		bot.workstation_id = str(slot.get("id", ""))
	else:
		bot.workstation_id = ""
	bot.position = _resolve_spawn_position(slot, bot.workstation_id)
	bot.workstation_visual_changed.connect(_on_bot_workstation_visual_changed)
	world_parent.add_child(bot)
	bot.bot_interacted.connect(_on_bot_interacted)
	bots[bot_key] = bot
	bot_spawned.emit(bot)
	return bot


func _resolve_spawn_position(slot: Dictionary, ws_id: String) -> Vector3:
	var fallback_pos: Vector3 = slot.get("position", Vector3.ZERO)
	if ws_id == "" or world_parent == null or not world_parent.is_inside_tree():
		return fallback_pos
	var tree := world_parent.get_tree()
	if tree == null:
		return fallback_pos
	var norm_ws := OfficeDisplaysScript.normalize_ws_id(ws_id)
	for raw_n in tree.get_nodes_in_group("office_workstations"):
		if not is_instance_valid(raw_n) or not (raw_n is Node3D):
			continue
		var n := raw_n as Node3D
		var wi := n.get_meta("workstation_info", {}) as Dictionary
		if str(wi.get("id", "")) != norm_ws:
			continue
		var sinfo := n.get_meta("seat_info", {}) as Dictionary
		var local_front: Vector3 = sinfo.get("local_front", Vector3(0.0, 0.0, 1.0))
		var local_app: Vector3 = sinfo.get("local_approach_offset", -local_front * 0.85)
		var app_w := n.global_transform * local_app
		app_w.y = n.global_position.y
		return app_w
	return fallback_pos


func _on_bot_workstation_visual_changed(ws_id: String, mode: String) -> void:
	workstation_visual_changed.emit(ws_id, mode)
	if office_displays != null and office_displays.has_method("set_workstation_screen_mode"):
		office_displays.call("set_workstation_screen_mode", ws_id, mode)


# ---------------------------------------------------------------------------
# Helpers & Priority
# ---------------------------------------------------------------------------

static func _s(d: Dictionary, key: String, fallback: String = "") -> String:
	if not d.has(key) or d[key] == null:
		return fallback
	return str(d[key]).strip_edges()


static func _is_organizational_entry(entry: Dictionary) -> bool:
	return (
		_s(entry, "profileId") != ""
		or _s(entry, "agentProfileId") != ""
		or _s(entry, "worldActivity") != ""
		or _s(entry, "targetZoneType") != ""
		or _s(entry, "channelId") != ""
		or bool(entry.get("isCeo", entry.get("isCEO", false)))
	)


static func _is_idle_roster_entry(entry: Dictionary) -> bool:
	var act := _s(entry, "worldActivity").to_lower()
	if act != "":
		return act in ["off_duty", "leisure_free"]
	var op := _s(entry, "operationalStatus").to_lower()
	return op in ["idle", "disconnected", "offline", ""]


static func _entry_priority(entry: Dictionary) -> int:
	var act := _s(entry, "worldActivity").to_lower()
	if act != "":
		match act:
			"blocked_error":
				return 100
			"waiting_master_approval":
				return 95
			"executing_at_desk", "deep_focus_work":
				return 90
			"reviewing_deliverable", "revising_work":
				return 85
			"waiting_briefing", "handoff_sync", "talking_to_master":
				return 80
			"project_standby":
				return 50
			"leisure_free":
				return 20
			"off_duty":
				return 10
	var op := _s(entry, "operationalStatus").to_lower()
	match op:
		"error":
			return 100
		"waiting_approval":
			return 95
		"working", "thinking", "researching", "waiting_response", "finalizing":
			return 90
		"idle":
			return 20
		_:
			return 10


# ---------------------------------------------------------------------------
# Workstation / slot allocation
# ---------------------------------------------------------------------------

func _collect_workstations() -> Array:
	if not workstation_provider.is_valid():
		return []
	var res: Variant = workstation_provider.call()
	return res if res is Array else []


func _taken_positions() -> Array[Vector3]:
	var out: Array[Vector3] = []
	for sid in _slots.keys():
		out.append((_slots[sid] as Dictionary).get("position", Vector3.ZERO))
	for cid in fixed_npcs.keys():
		var n := fixed_npcs[cid] as Node3D
		if is_instance_valid(n):
			out.append(n.position)
	return out


func _is_free(pos: Vector3, taken: Array[Vector3]) -> bool:
	for p in taken:
		if absf(p.y - pos.y) < 2.0 and Vector2(p.x - pos.x, p.z - pos.z).length() < MIN_SPACING:
			return false
	return true


func _ws_taken_by_bot(ws_id: String) -> bool:
	var norm := OfficeDisplaysScript.normalize_ws_id(ws_id)
	for sid in _slots.keys():
		var s := _slots[sid] as Dictionary
		if str(s.get("kind", "")) == "workstation" and OfficeDisplaysScript.normalize_ws_id(str(s.get("id", ""))) == norm:
			return true
	return false


static func _preferred_tiers_for(view: Dictionary, character_id: String) -> Array[String]:
	if bool(view.get("isCeo", view.get("isCEO", false))):
		return ["chief", "manager", "open_space", "focus", "reviewer", "reception"]
	var hints := ("%s %s %s %s" % [
		character_id,
		str(view.get("roleName", "")),
		str(view.get("roleCategory", "")),
		str(view.get("title", "")),
	]).to_lower()
	if hints.contains("chefe") or hints.contains("chief") or hints.contains("ceo") or hints.contains("supervisor") or hints.contains("orquestr") or character_id == "hermes":
		return ["chief", "manager", "open_space", "focus", "reviewer", "reception"]
	if hints.contains("gest") or hints.contains("manager") or hints.contains("diretor") or hints.contains("líder") or hints.contains("lider"):
		return ["manager", "open_space", "chief", "focus", "reviewer", "reception"]
	if hints.contains("revis") or hints.contains("qa") or hints.contains("review"):
		return ["reviewer", "open_space", "focus", "manager", "reception", "chief"]
	if hints.contains("pesquis") or hints.contains("research") or hints.contains("foco") or hints.contains("focus"):
		return ["focus", "open_space", "reviewer", "manager", "reception", "chief"]
	return ["open_space", "focus", "reviewer", "manager", "reception", "chief"]


static func _ws_tier(ws: Dictionary) -> String:
	var t := str(ws.get("tier", "")).strip_edges().to_lower()
	if t != "":
		return t
	var ws_id := str(ws.get("id", "")).to_lower()
	if ws_id.contains("ceo"):
		return "chief"
	if ws_id.contains("mgr"):
		return "manager"
	if ws_id.contains("qa"):
		return "reviewer"
	if ws_id.contains("focus"):
		return "focus"
	if ws_id.contains("reception"):
		return "reception"
	if ws_id.contains("office_ws"):
		return "open_space"
	return ""


func _try_pick_ws(
	ws: Dictionary,
	character_id: String,
	bot_key: String,
	taken: Array[Vector3],
	reserved_ws: Dictionary = {},
	ignore_assigned_char: bool = false
) -> Dictionary:
	var ws_id := str(ws.get("id", ""))
	if ws_id == "" or _ws_taken_by_bot(ws_id):
		return {}
	var norm_ws := OfficeDisplaysScript.normalize_ws_id(ws_id)
	if reserved_ws.has(norm_ws) and str(reserved_ws[norm_ws]) != bot_key:
		return {}
	if not bool(ws.get("available", true)):
		return {}
	if not ignore_assigned_char:
		var assigned: Variant = ws.get("assigned_character_id", null)
		if assigned != null and str(assigned) != "":
			if str(assigned) != character_id or fixed_npcs.has(str(assigned)):
				return {}
	var pd: Variant = ws.get("position", {})
	if not (pd is Dictionary):
		return {}
	var pos := Vector3(float(pd.get("x", 0.0)), float(pd.get("y", 0.0)), float(pd.get("z", 0.0)))
	if not _is_free(pos, taken):
		return {}
	var slot := {"kind": "workstation", "id": ws_id, "position": pos, "tier": _ws_tier(ws)}
	_slots[bot_key] = slot
	return slot


func _find_scene_workstation_slot(bot_key: String, req_ws_id: String, taken: Array[Vector3]) -> Dictionary:
	if world_parent == null or not world_parent.is_inside_tree() or req_ws_id == "":
		return {}
	var tree := world_parent.get_tree()
	if tree == null:
		return {}
	var norm_req := OfficeDisplaysScript.normalize_ws_id(req_ws_id)
	for raw_n in tree.get_nodes_in_group("office_workstations"):
		if not is_instance_valid(raw_n) or not (raw_n is Node3D):
			continue
		var n := raw_n as Node3D
		var wi := n.get_meta("workstation_info", {}) as Dictionary
		var wid := str(wi.get("id", ""))
		if wid != norm_req:
			continue
		var sinfo := n.get_meta("seat_info", {}) as Dictionary
		var app_local: Vector3 = sinfo.get("local_approach_offset", Vector3(0.0, 0.0, -0.85))
		var pos := n.global_transform * app_local
		pos.y = n.global_position.y
		if _is_free(pos, taken):
			var slot := {"kind": "workstation", "id": "Anchor_%s" % wid, "position": pos, "tier": str(wi.get("tier", ""))}
			_slots[bot_key] = slot
			return slot
	return {}


func _allocate_slot(
	bot_key: String,
	character_id: String,
	workstations: Array,
	view: Dictionary = {},
	reserved_ws: Dictionary = {}
) -> Dictionary:
	var taken := _taken_positions()
	var req_ws := OfficeDisplaysScript.normalize_ws_id(_s(view, "workstationId"))

	# 1. Persisted workstationId always gets priority for its owner.
	if req_ws != "":
		for raw in workstations:
			if not (raw is Dictionary):
				continue
			var ws := raw as Dictionary
			if OfficeDisplaysScript.normalize_ws_id(str(ws.get("id", ""))) == req_ws:
				var exact := _try_pick_ws(ws, character_id, bot_key, taken, reserved_ws, true)
				if not exact.is_empty():
					return exact
		var scene_exact := _find_scene_workstation_slot(bot_key, req_ws, taken)
		if not scene_exact.is_empty():
			return scene_exact

	# 2. Tier-matched free workstation (skipping desks reserved by other roster members).
	var preferred_tiers := _preferred_tiers_for(view, character_id)
	for tier in preferred_tiers:
		for raw in workstations:
			if not (raw is Dictionary):
				continue
			var ws := raw as Dictionary
			if _ws_tier(ws) != tier:
				continue
			var picked := _try_pick_ws(ws, character_id, bot_key, taken, reserved_ws)
			if not picked.is_empty():
				return picked

	for raw in workstations:
		if not (raw is Dictionary):
			continue
		var picked := _try_pick_ws(raw as Dictionary, character_id, bot_key, taken, reserved_ws)
		if not picked.is_empty():
			return picked

	# 3. Organizational agents spawn directly inside Office HQ (not Mansion garden!).
	if _is_organizational_entry(view):
		return _allocate_office_fallback_slot(bot_key, view, taken)

	# 4. Legacy fallback slots (Mansion / Garden).
	for i in range(FALLBACK_SLOTS.size()):
		var spec: Array = FALLBACK_SLOTS[i]
		var pos := _fallback_position(spec)
		if not _is_free(pos, taken):
			continue
		var slot := {"kind": "fallback", "id": "fallback_%d" % i, "position": pos}
		_slots[bot_key] = slot
		return slot

	var n := _slots.size()
	var pos_grid := Vector3.ZERO
	for _attempt in range(256):
		pos_grid = Vector3(-12.0 + float(n % 13) * 2.0, 0.0, 22.0 + floorf(float(n) / 13.0) * 1.6)
		n += 1
		if _is_free(pos_grid, taken):
			break
	var grid_slot := {"kind": "fallback", "id": "grid_%d" % n, "position": pos_grid}
	_slots[bot_key] = grid_slot
	return grid_slot


func _allocate_office_fallback_slot(bot_key: String, view: Dictionary, taken: Array[Vector3]) -> Dictionary:
	var y_off := WorldLevels.storey_elevation(0) + 0.02
	var candidates: Array[Vector3] = []

	var target_room := _s(view, "targetRoomHint", _s(view, "assignedRoomId"))
	var zone_type := _s(view, "targetZoneType").to_lower()
	if target_room == "":
		match zone_type:
			"ceo_office":
				target_room = "office_ceo_suite"
			"manager_office":
				target_room = "office_mgr_projects"
			"qa_review":
				target_room = "office_qa_room"
			"meeting_room":
				target_room = "office_war_room"
			"reception":
				target_room = "office_lobby"
			"coffee_lounge":
				target_room = "office_coffee_lounge"
			"focus_booth":
				target_room = "office_focus_1"
			_:
				target_room = "office_open_space"

	var rm := OfficeHQPlanScript.get_room(target_room)
	if not rm.is_empty():
		var b := OfficeHQPlanScript.room_bounds(rm)
		for gz in range(1, 5):
			for gx in range(1, 6):
				var px := lerpf(b.position.x + 0.9, b.end.x - 0.9, float(gx) / 6.0)
				var pz := lerpf(b.position.y + 0.9, b.end.y - 0.9, float(gz) / 5.0)
				candidates.append(Vector3(px, y_off, pz))

	# Open-aisle Office HQ positions across Open Space, Lobby, War Room, Coffee Lounge, Exec Corridor.
	for x in [93.2, 95.0, 102.0, 104.0, 110.8]:
		for z in [-17.2, -12.0, -6.8]:
			candidates.append(Vector3(x, y_off, z))
	for x in [99.5, 101.5, 103.5, 105.5, 107.0]:
		for z in [-5.0, -3.0, -1.5]:
			candidates.append(Vector3(x, y_off, z))
	for x in [90.0, 92.0, 94.0, 96.0]:
		for z in [-5.0, -1.2]:
			candidates.append(Vector3(x, y_off, z))
	for x in [109.0, 111.0, 113.0]:
		for z in [-4.5, -1.5]:
			candidates.append(Vector3(x, y_off, z))

	for i in range(candidates.size()):
		var pt := candidates[i]
		if _is_free(pt, taken):
			var slot := {"kind": "fallback", "id": "office_hq_%d" % i, "position": pt}
			_slots[bot_key] = slot
			return slot

	# Dense deterministic grid inside Office HQ Open Space + Lobby if > 60 bots.
	var n := _slots.size()
	var pos_grid := Vector3(102.0, y_off, -12.0)
	for _attempt in range(256):
		pos_grid = Vector3(92.8 + float(n % 18) * 1.05, y_off, -17.2 + floorf(float(n) / 18.0) * 1.05)
		if pos_grid.z > -1.0:
			pos_grid.z = -17.0 + fmod(pos_grid.z + 18.0, 15.5)
		n += 1
		if _is_free(pos_grid, taken):
			break
	var grid_slot := {"kind": "fallback", "id": "office_grid_%d" % n, "position": pos_grid}
	_slots[bot_key] = grid_slot
	return grid_slot


static func _fallback_position(spec: Array) -> Vector3:
	var storey := int(spec[1])
	var y := 0.0 if storey < 0 else WorldLevels.storey_elevation(storey) + 0.02
	return Vector3(float(spec[0]), y, float(spec[2]))


# ---------------------------------------------------------------------------
# Interaction
# ---------------------------------------------------------------------------

func _on_bot_interacted(bot: SessionBotNPC) -> void:
	var cid := _s(bot.session, "characterId")
	# An employee (organizational profile) may have no conversation yet: its profile id is not a
	# session id. The panel shows the employee and creates the session with the first message.
	if bot.profile_id != "" and conversation_panel != null and conversation_panel.has_method("open_for_profile"):
		conversation_panel.call("open_for_profile", bot.session, bot.session_id)
		bot_interacted.emit(bot.session_id, cid)
		return
	open_session(bot.session_id, cid, bot.get_title())


func open_session(session_id: String, character_id: String, title: String = "") -> void:
	if conversation_panel != null and conversation_panel.has_method("open_for_session"):
		conversation_panel.call("open_for_session", session_id, character_id, title)
	bot_interacted.emit(session_id, character_id)
