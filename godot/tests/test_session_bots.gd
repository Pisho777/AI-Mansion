extends SceneTree

## Headless checks for the dynamic session bots (contrato-sessoes-workflows.md):
## - bots created from a bridge snapshot `activeSessions`
## - state replaced from a `session.state_changed` payload (+ visual state mapping)
## - removal when the session leaves the list
## - workstation allocation without overlap (+ spaced fallback slots)
## - nameplate text (instance/character, model, real state, not-connected hint)
## - [E] opens the ConversationPanel on the exact session_id
## - interaction ring sits on the floor under props with an elevated pivot
## Simulated sessions exist ONLY here; the runtime never invents them.
## Run: Godot_v4.7-stable_win64_console.exe --headless --path godot -s res://tests/test_session_bots.gd

const BackendClientScript := preload("res://scripts/backend_client.gd")
const ConversationPanelScript := preload("res://scripts/conversation_panel.gd")

var _passes := 0
var _fails := 0
var _backups: Dictionary = {}


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: %s" % msg)
		print("FAIL: %s" % msg)


func _init() -> void:
	_run_tests.call_deferred()


func _view(sid: String, cid: String, cname: String, agent: String, model: String, status: String, connected: bool, title: String, updated_at: int = 1000) -> Dictionary:
	return {
		"sessionId": sid,
		"characterId": cid,
		"characterName": cname,
		"agentId": agent,
		"agentProfileId": null,
		"providerId": "prov_%s" % agent,
		"providerKind": agent,
		"modelId": model,
		"title": title,
		"operationalStatus": status,
		"activeTool": null,
		"connected": connected,
		"running": status != "idle",
		"lastError": null,
		"lastMessageAt": updated_at,
		"updatedAt": updated_at,
	}


func _backup_file(path: String) -> void:
	if FileAccess.file_exists(path):
		_backups[path] = {"exists": true, "content": FileAccess.get_file_as_string(path)}
	else:
		_backups[path] = {"exists": false}


func _restore_files() -> void:
	for path in _backups.keys():
		var info := _backups[path] as Dictionary
		if bool(info.get("exists", false)):
			var f := FileAccess.open(path, FileAccess.WRITE)
			if f != null:
				f.store_string(str(info.get("content", "")))
				f.close()
		elif FileAccess.file_exists(path):
			DirAccess.remove_absolute(ProjectSettings.globalize_path(path))


func _run_tests() -> void:
	# ------------------------------------------------------------------
	# 1. Pure mapping (contract §1.2)
	# ------------------------------------------------------------------
	var expected := {
		"idle": "idle", "thinking": "thinking", "working": "working",
		"researching": "working", "waiting_response": "working", "finalizing": "working",
		"waiting_approval": "waiting_approval", "error": "error",
		"disconnected": "idle", "offline": "idle", "initializing": "idle", "weird_value": "idle",
	}
	var map_ok := true
	for k in expected.keys():
		if SessionBotNPC.map_visual_state(k) != expected[k]:
			map_ok = false
			print("  mapping mismatch: %s -> %s" % [k, SessionBotNPC.map_visual_state(k)])
	_assert(map_ok, "operationalStatus maps to idle/thinking/working/waiting_approval/error")
	_assert(SessionBotNPC.palette_index_for("sess_a") == SessionBotNPC.palette_index_for("sess_a"), "palette index is deterministic per sessionId")

	# ------------------------------------------------------------------
	# 2. Manager wired to a (disconnected) backend client + panel
	# ------------------------------------------------------------------
	var world := Node3D.new()
	world.name = "TestWorld"
	root.add_child(world)
	var client := BackendClientScript.new()
	client.name = "TestBackendClient"
	client.auto_connect = false
	root.add_child(client)
	client.set_process(false)
	var hud := Control.new()
	root.add_child(hud)
	var panel := ConversationPanelScript.new()
	hud.add_child(panel)
	await process_frame

	var workstations := [
		{"id": "Anchor_TechDesk", "position": {"x": 9.5, "y": 4.5, "z": -9.4}, "available": true, "assigned_character_id": "hermes"},
		{"id": "Desk_A", "position": {"x": 2.0, "y": 0.5, "z": -1.0}, "available": true, "assigned_character_id": null},
		{"id": "Desk_B", "position": {"x": 2.4, "y": 0.5, "z": -1.0}, "available": true, "assigned_character_id": null},
		{"id": "Desk_Busy", "position": {"x": 6.0, "y": 0.5, "z": -1.0}, "available": false, "assigned_character_id": null},
	]
	var fixed_hermes := Node3D.new()
	fixed_hermes.name = "FakeHermes"
	world.add_child(fixed_hermes)
	fixed_hermes.position = Vector3(8.1, 4.5, -9.2)

	var mgr := BotNPCManager.new()
	mgr.poll_enabled = false
	root.add_child(mgr)
	mgr.setup(world, func() -> Array: return workstations)
	mgr.adopt_fixed_npc("hermes", fixed_hermes)
	mgr.bind_conversation_panel(panel)
	mgr.bind_backend_client(client)
	var spawned: Array = []
	var removed: Array = []
	mgr.bot_spawned.connect(func(b: SessionBotNPC) -> void: spawned.append(b.session_id))
	mgr.bot_removed.connect(func(sid: String, _b: SessionBotNPC) -> void: removed.append(sid))

	_assert(mgr.bots.is_empty(), "no bots without backend data (nothing invented)")
	client.snapshot_received.emit({"characters": []})
	_assert(mgr.bots.is_empty(), "snapshot without activeSessions does not create or clear bots")

	# Snapshot: 1 Hermes session (adopted by the fixed NPC) + 4 others.
	var snapshot := {
		"activeSessions": [
			_view("s_hermes", "hermes", "Hermes", "hermes", "nvidia/nemotron-3-nano", "thinking", true, "Planejamento"),
			_view("s_codex", "codex", "Codex", "codex", "gpt-5-codex", "working", true, "Refatorar API"),
			_view("s_claude", "claude", "Claude", "claude", "", "idle", false, "Revisão"),
			_view("s_hermes2", "hermes", "Hermes", "hermes", "nvidia/nemotron-3-nano", "idle", true, "Segunda conversa"),
			_view("s_ollama", "local", "Local", "ollama", "llama3", "researching", true, "Pesquisa"),
		],
	}
	mgr.backend_online = true
	client.snapshot_received.emit(snapshot)
	await process_frame
	_assert(mgr.bots.size() == 4, "4 bots spawned from snapshot activeSessions (got %d)" % mgr.bots.size())
	_assert(mgr.session_for_fixed("hermes") == "s_hermes", "first Hermes session is bound to the fixed Hermes NPC")
	_assert(not mgr.bots.has("s_hermes") and mgr.bots.has("s_hermes2"), "second Hermes session gets its own bot")
	_assert(spawned.size() == 4, "bot_spawned emitted once per new bot")
	var codex := mgr.get_bot("s_codex")
	_assert(codex != null and codex.is_inside_tree() and codex.is_in_group("interactables"), "bot is in the world and interactable")
	_assert(codex != null and codex.visual_state == "working", "codex bot starts in working")
	_assert(mgr.get_bot("s_ollama").visual_state == "working", "researching is drawn as working")

	# Workstations: TechDesk reserved for Hermes, Desk_B too close to Desk_A, Desk_Busy occupied.
	_assert(mgr.get_slot("s_codex").get("id", "") == "Desk_A", "first free workstation goes to the first bot")
	var ws_ids: Array = []
	for sid in mgr.bots.keys():
		var slot := mgr.get_slot(sid)
		if str(slot.get("kind", "")) == "workstation":
			ws_ids.append(str(slot.get("id", "")))
	_assert(not ws_ids.has("Anchor_TechDesk"), "reserved Hermes desk is not given to other bots")
	_assert(not ws_ids.has("Desk_Busy"), "occupied workstation is skipped")
	_assert(not ws_ids.has("Desk_B"), "workstation overlapping another bot is skipped")
	var positions: Array = []
	for sid in mgr.bots.keys():
		positions.append((mgr.bots[sid] as Node3D).position)
	positions.append(fixed_hermes.position)
	var overlap := false
	for i in range(positions.size()):
		for j in range(i + 1, positions.size()):
			var a: Vector3 = positions[i]
			var b: Vector3 = positions[j]
			if absf(a.y - b.y) < 2.0 and Vector2(a.x - b.x, a.z - b.z).length() < BotNPCManager.MIN_SPACING:
				overlap = true
	_assert(not overlap, "no two bots (or the fixed NPC) share a spot")
	_assert(str(mgr.get_slot("s_claude").get("kind", "")) == "fallback", "bots without a free workstation use spaced fallback slots")

	# ------------------------------------------------------------------
	# 3. Nameplate text
	# ------------------------------------------------------------------
	var codex_plate := codex.get_nameplate_text()
	_assert(codex.nameplate != null and codex.nameplate.text == codex_plate, "nameplate Label3D shows the bot text")
	_assert(codex_plate.contains("Refatorar API") and codex_plate.contains("Codex") and codex_plate.contains("gpt-5-codex") and codex_plate.contains("trabalhando"), "nameplate: title, character, model and real state (%s)" % codex_plate.replace("\n", " | "))
	var claude_plate := mgr.get_bot("s_claude").get_nameplate_text()
	_assert(claude_plate.contains("modelo padrão") and claude_plate.contains("ocioso") and claude_plate.contains("não conectado"), "nameplate: default model and not-connected hint (%s)" % claude_plate.replace("\n", " | "))
	var ollama_plate := mgr.get_bot("s_ollama").get_nameplate_text()
	_assert(ollama_plate.contains("Local · ollama"), "nameplate shows character and runtime instance (%s)" % ollama_plate.replace("\n", " | "))

	# ------------------------------------------------------------------
	# 4. session.state_changed (WebSocket envelope through the client)
	# ------------------------------------------------------------------
	var upd := _view("s_codex", "codex", "Codex", "codex", "gpt-5-codex", "waiting_approval", true, "Refatorar API", 2000)
	client._dispatch_envelope({"event_type": "session.state_changed", "session_id": "s_codex", "character_id": "codex", "agent_id": "codex", "payload": {"session": upd}})
	_assert(codex.visual_state == "waiting_approval", "session.state_changed replaces the bot state (waiting_approval)")
	_assert(codex.nameplate.text.contains("aguardando aprovação"), "nameplate follows the new state")
	var stale := _view("s_codex", "codex", "Codex", "codex", "gpt-5-codex", "idle", true, "Refatorar API", 1500)
	mgr.apply_session_state(stale)
	_assert(codex.visual_state == "waiting_approval", "older updatedAt does not overwrite a newer state")
	var err := _view("s_codex", "codex", "Codex", "codex", "gpt-5-codex", "error", true, "Refatorar API", 3000)
	err["lastError"] = "falhou"
	mgr.apply_session_state(err)
	_assert(codex.visual_state == "error" and codex.nameplate.text.contains("erro"), "error state shown")
	var disc := _view("s_codex", "codex", "Codex", "codex", "gpt-5-codex", "disconnected", false, "Refatorar API", 4000)
	mgr.apply_session_state(disc)
	_assert(codex.visual_state == "idle" and codex.nameplate.text.contains("não conectado"), "disconnected maps to idle with not-connected hint")
	var new_ev := _view("s_new", "codex", "Codex", "codex", "gpt-5-codex", "thinking", true, "Nova conversa", 5000)
	client._dispatch_envelope({"event_type": "session.state_changed", "payload": {"session": new_ev}})
	_assert(mgr.bots.has("s_new") and mgr.get_bot("s_new").visual_state == "thinking", "state_changed for an unknown session spawns its bot")
	var hermes_ev := _view("s_hermes", "hermes", "Hermes", "hermes", "nvidia/nemotron-3-nano", "working", true, "Planejamento", 6000)
	mgr.apply_session_state(hermes_ev)
	_assert(not mgr.bots.has("s_hermes") and mgr.session_for_fixed("hermes") == "s_hermes", "state of the adopted Hermes session never spawns a duplicate")

	# Backend offline: bots stay but say so (no invented state).
	client.backend_connection_changed.emit(false, "test")
	_assert(mgr.get_bot("s_ollama").nameplate.text.contains("backend offline"), "backend offline hint on nameplates")
	client.backend_connection_changed.emit(true, "test")
	_assert(not mgr.get_bot("s_ollama").nameplate.text.contains("backend offline"), "hint cleared when backend reconnects")

	# ------------------------------------------------------------------
	# 5. [E] opens the panel on the exact session
	# ------------------------------------------------------------------
	var opened: Array = []
	mgr.bot_interacted.connect(func(sid: String, _cid: String) -> void: opened.append(sid))
	var h2 := mgr.get_bot("s_hermes2")
	_assert(h2.get_interact_prompt().begins_with("[E]") and h2.get_interact_prompt().contains("Segunda conversa"), "bot [E] prompt names the conversation")
	h2.interact(null)
	await process_frame
	_assert(panel.visible, "[E] on a bot opens the ConversationPanel")
	_assert(panel.current_session_id == "s_hermes2" and panel.current_character_id == "hermes", "panel focused on the bot's session_id (%s)" % panel.current_session_id)
	_assert(opened == ["s_hermes2"], "bot_interacted carries the session_id")
	panel.close_panel()
	mgr.get_bot("s_ollama").interact(null)
	await process_frame
	_assert(panel.visible and panel.current_session_id == "s_ollama" and panel.current_character_id == "local", "another bot opens its own session")
	panel.close_panel()

	# 5b. An employee without a conversation: no "<null>", no profile id used as session id
	var employee := {
		"profileId": "prof_animador", "characterId": null, "characterName": "Hermes", "displayName": "Animador",
		"providerAdapterId": "hermes", "roleName": "Animador", "sessionId": null, "connected": true,
		"operationalStatus": "working", "worldActivity": "working_at_desk", "targetRoomHint": null, "updatedAt": 5,
	}
	var emp_bot := SessionBotNPC.new()
	emp_bot.setup(employee)
	root.add_child(emp_bot)
	mgr._on_bot_interacted(emp_bot)
	_assert(panel.visible and panel.current_session_id == "", "employee without conversation opens without a fake session")
	_assert(panel.current_character_id == "hermes" and panel.title_label.text.contains("Animador") and not panel.title_label.text.contains("null"), "employee header shows its own name (%s)" % panel.title_label.text)
	_assert(not panel.subtitle_label.text.contains("null") and panel.operational_status_label.text.contains("working"), "employee header shows its own state")
	panel._on_event_received({"event_type": "tool.started", "character_id": null, "session_id": "outra", "payload": {"toolName": "PowerShell"}})
	_assert(not panel.tool_activity_label.visible, "a workflow tool does not show in another conversation")
	panel._on_session_created({"id": "s_emp", "characterId": "hermes", "agentProfileId": "prof_animador", "title": "Animador"})
	_assert(panel.current_session_id == "s_emp", "the conversation created for the employee becomes current")
	panel.close_panel()
	emp_bot.free()

	# 5c. Approvals never open the panel by themselves
	panel._on_approval_requested({"id": "ap_1", "agentId": "claude", "characterId": null, "resource": "Bash"})
	_assert(not panel.visible, "an approval request does not open the conversation window")
	panel._on_approval_resolved({"approvalId": "ap_1"})

	# ------------------------------------------------------------------
	# 6. Removal when a session leaves the list (+ slot reuse)
	# ------------------------------------------------------------------
	var desk_a_owner := "s_codex"
	var old_codex := codex
	mgr.sync_sessions([
		_view("s_hermes", "hermes", "Hermes", "hermes", "nvidia/nemotron-3-nano", "idle", true, "Planejamento", 7000),
		_view("s_claude", "claude", "Claude", "claude", "", "idle", false, "Revisão", 7000),
		_view("s_new", "codex", "Codex", "codex", "gpt-5-codex", "idle", true, "Nova conversa", 7000),
	])
	await process_frame
	_assert(mgr.bots.size() == 2 and mgr.bots.has("s_claude") and mgr.bots.has("s_new"), "bots removed when their sessions leave the list (left %s)" % str(mgr.bots.keys()))
	_assert(removed.has(desk_a_owner) and removed.has("s_hermes2") and removed.has("s_ollama"), "bot_removed emitted for each removed session")
	_assert(not is_instance_valid(old_codex) or old_codex.is_queued_for_deletion() or not old_codex.is_inside_tree(), "removed bot node is freed")
	_assert(mgr.get_slot(desk_a_owner).is_empty(), "removed bot frees its workstation")
	mgr.apply_session_state(_view("s_late", "gemini", "Gemini", "antigravity", "gemini-2.5", "idle", true, "Chegou depois", 8000))
	_assert(mgr.get_slot("s_late").get("id", "") == "Desk_A", "freed workstation is reused by the next bot")
	mgr.sync_sessions([])
	_assert(mgr.bots.is_empty() and mgr.session_for_fixed("hermes") == "", "empty list removes every bot and unbinds Hermes")

	# ------------------------------------------------------------------
	# 7. Interaction ring on the floor under an elevated pivot
	# ------------------------------------------------------------------
	var prop := WorldInteractable.new()
	prop.name = "ElevatedProp"
	prop.title = "relógio de parede"
	world.add_child(prop)
	prop.global_position = Vector3(30.0, 1.6, 30.0) # outdoors, pivot 1.6 m up
	var ring := InteractionRing.new()
	world.add_child(ring)
	await process_frame
	ring.set_target(prop)
	await process_frame
	_assert(absf(ring.global_position.y - 0.04) < 0.01, "ring drops to the ground under an elevated pivot (y=%.2f)" % ring.global_position.y)
	_assert(absf(ring.global_position.x - 30.0) < 0.01 and absf(ring.global_position.z - 30.0) < 0.01, "ring stays centred under the object")
	WorldLevels.register_building_footprint(Rect2(40.0, 40.0, 6.0, 6.0))
	var upstairs := WorldLevels.storey_elevation(1)
	prop.global_position = Vector3(42.0, upstairs + 0.9, 42.0) # table-top pivot on the 2nd floor
	await process_frame
	_assert(absf(ring.global_position.y - (upstairs + 0.04)) < 0.01, "ring sits on the storey floor inside a building (y=%.2f)" % ring.global_position.y)
	var char_body := CharacterBody3D.new()
	world.add_child(char_body)
	char_body.global_position = Vector3(30.0, 0.52, 34.0)
	ring.set_target(char_body)
	await process_frame
	_assert(absf(ring.global_position.y - 0.56) < 0.01, "characters keep the ring at their feet")

	# ------------------------------------------------------------------
	# 8. Main scene wiring (Hermes stays, manager present, [E] on Hermes)
	# ------------------------------------------------------------------
	for p in ["user://godot_state.json", "user://pets.json", "user://graphics_settings.json"]:
		_backup_file(p)
	var main_scene := load("res://scenes/main.tscn") as PackedScene
	var main := main_scene.instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	await process_frame
	var bm: BotNPCManager = main.get("bot_manager")
	var hermes: AIAgentNPC = main.get("hermes")
	_assert(bm != null and hermes != null and main.get_node_or_null("SubViewportContainer/SubViewport/World3D/HermesAgent") == hermes, "main keeps HermesAgent and creates the BotNPCManager")
	var live_backend: bool = main.get("backend_client") != null and main.get("backend_client").is_backend_connected
	_assert(bm != null and (live_backend or bm.bots.is_empty()), "main spawns no bots while the backend is offline")
	if bm != null:
		bm.poll_enabled = false
		bm.backend_online = true
		bm.sync_sessions([
			_view("m_hermes", "hermes", "Hermes", "hermes", "nvidia/nemotron-3-nano", "idle", true, "Plano"),
			_view("m_codex", "codex", "Codex", "codex", "gpt-5-codex", "working", true, "Código"),
		])
		await process_frame
		var mb := bm.get_bot("m_codex")
		_assert(mb != null and mb.get_parent() == hermes.get_parent(), "main spawns session bots in World3D")
		var mslot := bm.get_slot("m_codex")
		_assert(str(mslot.get("kind", "")) == "workstation" and str(mslot.get("id", "")) != "Anchor_TechDesk", "main allocates a real environment workstation (%s)" % str(mslot.get("id", "")))
		hermes.interact(null)
		await process_frame
		var cp = main.get("conversation_panel")
		_assert(cp.visible and cp.current_session_id == "m_hermes", "[E] on Hermes opens its bound session")
		cp.close_panel()
		mb.interact(null)
		await process_frame
		_assert(cp.visible and cp.current_session_id == "m_codex", "[E] on a main-world bot opens its session")
		cp.close_panel()
		bm.sync_sessions([])
		await process_frame
		_assert(bm.bots.is_empty(), "main bots removed with the list")
	main.queue_free()
	await process_frame
	_restore_files()

	if _fails > 0:
		print("SESSION BOTS TESTS FAILED (%d failures, %d passes)" % [_fails, _passes])
		quit(1)
		return
	print("ALL SESSION BOTS TESTS PASSED (%d/%d)" % [_passes, _passes])
	quit(0)
