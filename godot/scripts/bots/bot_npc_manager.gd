class_name BotNPCManager
extends Node

## Dynamic world bots: one SessionBotNPC per active conversation reported by the
## backend (docs/arquitetura/contrato-sessoes-workflows.md).
##
## Sources (never invented locally):
## - `activeSessions` in the bridge snapshot (welcome / GET /v1/snapshot): full list,
##   reconciles (spawns new bots, removes bots whose session left the list);
## - WebSocket `session.state_changed`: replaces one bot with `payload.session`;
## - GET /v1/sessions/active: periodic reconcile while connected.
##
## Fixed NPCs (Hermes) can be adopted: the first active session of that character is
## bound to the existing node instead of spawning a duplicate, so the Hermes
## character keeps its own navigation/world-action logic.
##
## Each bot gets a free workstation from the environment context when one exists,
## otherwise a spaced fallback slot. [E] on a bot opens the ConversationPanel on
## that exact session_id.

signal bot_spawned(bot: SessionBotNPC)
signal bot_removed(session_id: String, bot: SessionBotNPC)
signal bot_interacted(session_id: String, character_id: String)

const SessionBotScript := preload("res://scripts/bots/session_bot_npc.gd")
const ACTIVE_SESSIONS_LIMIT := 24
const MIN_SPACING := 0.9
const POLL_INTERVAL_SEC := 15.0

## Fallback slots when there is no free workstation: [x, storey, z].
## storey >= 0 is inside the mansion (floor elevation); -1 is the outdoor ground.
const FALLBACK_SLOTS := [
	# Escritório Tecnológico (2º pavimento), around Hermes' desk
	[6.4, 1, -6.4], [7.8, 1, -6.4], [9.2, 1, -6.4], [10.6, 1, -6.4],
	[12.2, 1, -8.6], [12.2, 1, -10.4], [6.4, 1, -11.4],
	# Jardim, row in front of the fountain
	[-12.6, -1, 10.0], [-11.0, -1, 10.0], [-9.4, -1, 10.0], [-7.8, -1, 10.0],
	[-4.4, -1, 10.0], [-2.8, -1, 10.0], [2.8, -1, 10.0], [4.4, -1, 10.0],
	[7.8, -1, 10.0], [9.4, -1, 10.0], [11.0, -1, 10.0], [12.6, -1, 10.0],
	# Jardim, back row
	[-12.0, -1, 20.0], [-10.0, -1, 20.0], [-8.0, -1, 20.0], [-6.0, -1, 20.0],
	[0.0, -1, 20.0], [2.0, -1, 20.0], [4.0, -1, 20.0], [6.0, -1, 20.0],
	[8.0, -1, 20.0], [10.0, -1, 20.0], [12.0, -1, 20.0],
]

var world_parent: Node3D = null
## Callable() -> Array of workstation dictionaries (environment context snapshot
## `workstations`: id, position {x,y,z}, available, assigned_character_id).
var workstation_provider: Callable = Callable()
var conversation_panel: Node = null
var backend_online: bool = false
var poll_enabled: bool = true
var autonomous_life_enabled: bool = true

var bots: Dictionary = {} # session_id -> SessionBotNPC
var fixed_npcs: Dictionary = {} # character_id -> Node3D
var fixed_bindings: Dictionary = {} # character_id -> ActiveSessionView
var _slots: Dictionary = {} # session_id -> {"kind", "id", "position"}
var _client: Node = null
var _poll_timer: float = 0.0


func setup(parent: Node3D, provider: Callable = Callable()) -> void:
	world_parent = parent
	workstation_provider = provider


func bind_conversation_panel(panel: Node) -> void:
	conversation_panel = panel


## Registers an existing NPC as the bot of the first active session of `character_id`.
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
	if client.has_signal("backend_connection_changed"):
		client.backend_connection_changed.connect(_on_backend_connection_changed)
	backend_online = bool(client.get("is_backend_connected"))
	var snap: Variant = client.get("last_snapshot")
	if snap is Dictionary and not (snap as Dictionary).is_empty():
		_on_snapshot(snap)


func _process(delta: float) -> void:
	if not poll_enabled or _client == null or not backend_online:
		return
	_poll_timer += delta
	if _poll_timer >= POLL_INTERVAL_SEC:
		_poll_timer = 0.0
		if _client.has_method("fetch_active_sessions"):
			_client.call("fetch_active_sessions")


func _on_snapshot(snapshot: Dictionary) -> void:
	# Older backends do not send the field: no list means "unknown", never "empty".
	if not snapshot.has("activeSessions") or not (snapshot["activeSessions"] is Array):
		return
	sync_sessions(snapshot["activeSessions"])


func _on_backend_connection_changed(connected: bool, _reason: String) -> void:
	backend_online = connected
	_poll_timer = 0.0
	for sid in bots.keys():
		var bot := bots[sid] as SessionBotNPC
		if is_instance_valid(bot):
			bot.set_backend_online(connected)


# ---------------------------------------------------------------------------
# Session list reconciliation
# ---------------------------------------------------------------------------

## Full list: spawns, updates and removes bots so the world matches `sessions`.
func sync_sessions(sessions: Array) -> void:
	var views: Array = []
	var seen: Dictionary = {}
	for raw in sessions:
		if not (raw is Dictionary):
			continue
		var sid := str((raw as Dictionary).get("sessionId", ""))
		if sid == "" or seen.has(sid):
			continue
		seen[sid] = true
		views.append(raw)
		if views.size() >= ACTIVE_SESSIONS_LIMIT:
			break

	# Fixed NPC bindings: first session (list order = running first, then recent).
	var new_bindings: Dictionary = {}
	for v in views:
		var cid := str((v as Dictionary).get("characterId", ""))
		if fixed_npcs.has(cid) and not new_bindings.has(cid):
			new_bindings[cid] = (v as Dictionary).duplicate(true)
	fixed_bindings = new_bindings

	var wanted: Dictionary = {}
	for v in views:
		var view := v as Dictionary
		if _is_fixed_bound(view):
			continue
		wanted[str(view.get("sessionId", ""))] = view

	for sid in bots.keys():
		if not wanted.has(sid):
			remove_bot(sid)

	var free_ws := _collect_workstations()
	for sid in wanted.keys():
		var view: Dictionary = wanted[sid]
		if bots.has(sid):
			(bots[sid] as SessionBotNPC).apply_session(view)
		else:
			_spawn_bot(view, free_ws)


## One `session.state_changed` payload (full ActiveSessionView, replaces the bot).
func apply_session_state(view: Dictionary) -> void:
	var sid := str(view.get("sessionId", ""))
	if sid == "":
		return
	var cid := str(view.get("characterId", ""))
	if fixed_bindings.has(cid) and str((fixed_bindings[cid] as Dictionary).get("sessionId", "")) == sid:
		fixed_bindings[cid] = view.duplicate(true)
		return
	if fixed_npcs.has(cid) and not fixed_bindings.has(cid) and not bots.has(sid):
		fixed_bindings[cid] = view.duplicate(true)
		return
	if bots.has(sid):
		(bots[sid] as SessionBotNPC).apply_session(view)
		return
	if bots.size() >= ACTIVE_SESSIONS_LIMIT:
		return
	_spawn_bot(view, _collect_workstations())


func remove_bot(session_id: String) -> void:
	if not bots.has(session_id):
		return
	var bot := bots[session_id] as SessionBotNPC
	bots.erase(session_id)
	_slots.erase(session_id)
	if is_instance_valid(bot):
		if bot.autonomous_life != null:
			bot.autonomous_life.yield_control()
		bot.remove_from_group("interactables")
		bot.remove_from_group("ai_agents")
		bot.remove_from_group("session_bots")
		bot_removed.emit(session_id, bot)
		if bot.get_parent() != null:
			bot.get_parent().remove_child(bot)
		bot.queue_free()


func clear_bots() -> void:
	for sid in bots.keys():
		remove_bot(sid)


func set_autonomous_life_paused(paused: bool) -> void:
	autonomous_life_enabled = not paused
	for sid in bots.keys():
		var bot := bots[sid] as SessionBotNPC
		if is_instance_valid(bot):
			bot.autonomous_life_enabled = autonomous_life_enabled
			if bot.autonomous_life != null:
				bot.autonomous_life.enforce_priority()


func get_bot(session_id: String) -> SessionBotNPC:
	return bots.get(session_id, null) as SessionBotNPC


func get_slot(session_id: String) -> Dictionary:
	return _slots.get(session_id, {})


## Session bound to a fixed NPC (e.g. Hermes), or "" when it has none.
func session_for_fixed(character_id: String) -> String:
	if not fixed_bindings.has(character_id):
		return ""
	return str((fixed_bindings[character_id] as Dictionary).get("sessionId", ""))


func _is_fixed_bound(view: Dictionary) -> bool:
	var cid := str(view.get("characterId", ""))
	if not fixed_bindings.has(cid):
		return false
	return str((fixed_bindings[cid] as Dictionary).get("sessionId", "")) == str(view.get("sessionId", ""))


func _spawn_bot(view: Dictionary, free_ws: Array) -> SessionBotNPC:
	if world_parent == null:
		return null
	var sid := str(view.get("sessionId", ""))
	var bot := SessionBotScript.new() as SessionBotNPC
	bot.setup(view)
	bot.backend_online = backend_online
	bot.autonomous_life_enabled = autonomous_life_enabled
	var slot := _allocate_slot(sid, str(view.get("characterId", "")), free_ws, view)
	bot.workstation_id = str(slot.get("id", "")) if str(slot.get("kind", "")) == "workstation" else ""
	bot.position = slot.get("position", Vector3.ZERO)
	world_parent.add_child(bot)
	bot.bot_interacted.connect(_on_bot_interacted)
	bots[sid] = bot
	bot_spawned.emit(bot)
	return bot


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
	for sid in _slots.keys():
		var s := _slots[sid] as Dictionary
		if str(s.get("kind", "")) == "workstation" and str(s.get("id", "")) == ws_id:
			return true
	return false


static func _preferred_tiers_for(view: Dictionary, character_id: String) -> Array[String]:
	var hints := ("%s %s %s %s" % [
		character_id,
		str(view.get("roleName", "")),
		str(view.get("roleCategory", "")),
		str(view.get("title", "")),
	]).to_lower()
	if hints.contains("chefe") or hints.contains("chief") or hints.contains("supervisor") or hints.contains("orquestr") or character_id == "hermes":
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


func _try_pick_ws(ws: Dictionary, character_id: String, session_id: String, taken: Array[Vector3]) -> Dictionary:
	var ws_id := str(ws.get("id", ""))
	if ws_id == "" or _ws_taken_by_bot(ws_id):
		return {}
	if not bool(ws.get("available", true)):
		return {}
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
	_slots[session_id] = slot
	return slot


func _allocate_slot(session_id: String, character_id: String, workstations: Array, view: Dictionary = {}) -> Dictionary:
	var taken := _taken_positions()
	var preferred_tiers := _preferred_tiers_for(view, character_id)
	for tier in preferred_tiers:
		for raw in workstations:
			if not (raw is Dictionary):
				continue
			var ws := raw as Dictionary
			if _ws_tier(ws) != tier:
				continue
			var picked := _try_pick_ws(ws, character_id, session_id, taken)
			if not picked.is_empty():
				return picked
	for raw in workstations:
		if not (raw is Dictionary):
			continue
		var picked := _try_pick_ws(raw as Dictionary, character_id, session_id, taken)
		if not picked.is_empty():
			return picked
	for i in range(FALLBACK_SLOTS.size()):
		var spec: Array = FALLBACK_SLOTS[i]
		var pos := _fallback_position(spec)
		if not _is_free(pos, taken):
			continue
		var slot := {"kind": "fallback", "id": "fallback_%d" % i, "position": pos}
		_slots[session_id] = slot
		return slot
	# Past the fixed slots: a spaced outdoor grid (only reached above the contract limit).
	var n := _slots.size()
	var pos_grid := Vector3.ZERO
	for _attempt in range(256):
		pos_grid = Vector3(-12.0 + float(n % 13) * 2.0, 0.0, 22.0 + floorf(float(n) / 13.0) * 1.6)
		n += 1
		if _is_free(pos_grid, taken):
			break
	var grid_slot := {"kind": "fallback", "id": "grid_%d" % n, "position": pos_grid}
	_slots[session_id] = grid_slot
	return grid_slot


static func _fallback_position(spec: Array) -> Vector3:
	var storey := int(spec[1])
	var y := 0.0 if storey < 0 else WorldLevels.storey_elevation(storey) + 0.02
	return Vector3(float(spec[0]), y, float(spec[2]))


# ---------------------------------------------------------------------------
# Interaction
# ---------------------------------------------------------------------------

func _on_bot_interacted(bot: SessionBotNPC) -> void:
	open_session(bot.session_id, str(bot.session.get("characterId", "")), bot.get_title())


func open_session(session_id: String, character_id: String, title: String = "") -> void:
	if conversation_panel != null and conversation_panel.has_method("open_for_session"):
		conversation_panel.call("open_for_session", session_id, character_id, title)
	bot_interacted.emit(session_id, character_id)
