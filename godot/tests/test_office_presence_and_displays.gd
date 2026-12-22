extends SceneTree

## Headless E2E & unit verification for:
## 1. Unlimited roster spawn (30 profiles) vs custom priority-sorted cap (maxVisibleNpcs = 6) + deduplication
## 2. Direct Office HQ spawn & persisted workstationId reservation
## 3. Full Canal A lifecycle on a bot team (CEO, War Room waiting_briefing -> executing_at_desk ->
##    QA reviewing_deliverable -> waiting_master_approval -> blocked_error -> leisure_free)
## 4. Live OfficeDisplays: 4-column Kanban, War Room pipeline chips/roster, reactive PC monitors
##    (off / active / review / error) and event-driven UPDATE_ONCE SubViewports
##
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_office_presence_and_displays.gd

const OfficeHQPlanScript := preload("res://scripts/office/office_hq_plan.gd")
const OfficeDisplaysScript := preload("res://scripts/world/office_displays.gd")

var _passes := 0
var _fails := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: " + msg)
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _roster_item(
	pid: String,
	cid: String,
	cname: String,
	role: String,
	ws_id: String,
	activity: String,
	sid: String = "",
	is_ceo: bool = false,
	channel_name: String = "Canal A"
) -> Dictionary:
	return {
		"profileId": pid,
		"sessionId": sid,
		"characterId": cid,
		"characterName": cname,
		"roleName": role,
		"channelId": "chan_a",
		"channelName": channel_name,
		"isCeo": is_ceo,
		"workstationId": ws_id,
		"worldActivity": activity,
		"targetZoneType": "",
		"targetRoomHint": "",
		"waitingReason": "Aguardando Master" if activity == "waiting_master_approval" else "",
		"assignedFloor": 0,
		"modelId": "claude-sonnet",
		"connected": activity != "off_duty",
		"updatedAt": 1000,
	}


func _step_physics(frames: int) -> void:
	for _i in range(frames):
		await physics_frame
		if _i % 20 == 0:
			await process_frame


func _wait_until(cond: Callable, max_frames: int = 480) -> bool:
	for i in range(max_frames):
		if bool(cond.call()):
			return true
		await physics_frame
		if i % 20 == 0:
			await process_frame
	return bool(cond.call())


func _find_pc_mesh(ws_id: String) -> MeshInstance3D:
	var norm := OfficeDisplaysScript.normalize_ws_id(ws_id)
	for raw in get_nodes_in_group("office_pc_screens"):
		if raw is MeshInstance3D:
			var m := raw as MeshInstance3D
			if OfficeDisplaysScript.normalize_ws_id(str(m.get_meta("workstation_id", ""))) == norm:
				return m
	return null


## Status line color the Monitor Crell screen shader shows for a workstation (WS-MON-01).
func _pc_status_color(ws_id: String) -> Color:
	var mesh := _find_pc_mesh(ws_id)
	if mesh == null:
		return Color(0, 0, 0, 0)
	var mat := mesh.get_surface_override_material(0) as ShaderMaterial
	if mat == null:
		return Color(0, 0, 0, 0)
	return mat.get_shader_parameter("status_color") as Color


func _run() -> void:
	# ------------------------------------------------------------------
	# 1. Boot real main.tscn & verify 3D display meshes + OfficeDisplays
	# ------------------------------------------------------------------
	var scene := load("res://scenes/main.tscn") as PackedScene
	_assert(scene != null, "Loaded res://scenes/main.tscn")
	if scene == null:
		quit(1)
		return

	var main_node := scene.instantiate()
	main_node.set("_persist_state_enabled", false)
	root.add_child(main_node)
	await process_frame
	main_node.call("load_environment", "continuous_estate", Vector3(102.0, 0.5, -12.0), false)
	await process_frame
	await physics_frame
	await physics_frame

	var estate := main_node.find_child("MansionEstate", true, false) as Node3D
	_assert(estate != null, "MansionEstate built in main.tscn")
	var nav := estate.get_node_or_null("NavigationRegion3D") as NavigationRegion3D
	var guard := 0
	while nav != null and nav.is_baking() and guard < 600:
		await process_frame
		guard += 1
	if nav != null:
		nav.bake_navigation_mesh(false)
		for _i in range(4):
			await physics_frame

	var client := main_node.get("backend_client") as MansionBackendClient
	var mgr := main_node.get("bot_manager") as BotNPCManager
	var displays := main_node.get("office_displays") as OfficeDisplaysScript
	_assert(client != null and mgr != null and displays != null, "Main wired backend_client, bot_manager, and office_displays")

	mgr.poll_enabled = false
	mgr.backend_online = true

	var kanban_nodes := get_nodes_in_group("office_kanban_boards")
	var war_nodes := get_nodes_in_group("office_war_screens")
	var pc_nodes := get_nodes_in_group("office_pc_screens")
	_assert(kanban_nodes.size() >= 1, "Kanban board mesh tagged in office_kanban_boards (%d)" % kanban_nodes.size())
	_assert(war_nodes.size() >= 1, "War Room screen mesh tagged in office_war_screens (%d)" % war_nodes.size())
	_assert(pc_nodes.size() == 26, "All 26 workstation PC screens tagged in office_pc_screens (%d)" % pc_nodes.size())

	# Empty activeProjects -> "Aguardando projeto ativo"
	displays.update_projects([])
	await process_frame
	var empty_k: Dictionary = displays.get_kanban_summary()
	_assert(bool(empty_k.get("empty", false)) and str(empty_k.get("header_text", "")) == "Aguardando projeto ativo", "Empty Kanban renders 'Aguardando projeto ativo'")

	# ------------------------------------------------------------------
	# 2. Unlimited roster spawn (30 profiles) vs custom cap (maxVisibleNpcs = 6) + deduplication
	# ------------------------------------------------------------------
	var roster_30: Array = []
	var activities_cycle := [
		"executing_at_desk",
		"deep_focus_work",
		"reviewing_deliverable",
		"waiting_briefing",
		"waiting_master_approval",
		"blocked_error",
		"project_standby",
		"leisure_free",
		"leisure_free",
		"off_duty",
	]
	for i in range(30):
		var act: String = activities_cycle[i % activities_cycle.size()]
		var ws_id := "office_ws_%02d" % ((i % 16) + 1) if i < 16 else ""
		var sid := "sess_r_%02d" % i if i < 10 else ""
		roster_30.append(_roster_item(
			"prof_%02d" % i,
			"claude" if i % 2 == 0 else "codex",
			"Agente %02d" % i,
			"Developer",
			ws_id,
			act,
			sid
		))
	# Add overlapping activeSessions for prof_00..prof_04 to verify zero duplicate spawns!
	var overlapping_sessions: Array = []
	for i in range(5):
		overlapping_sessions.append({
			"sessionId": "sess_r_%02d" % i,
			"agentProfileId": "prof_%02d" % i,
			"characterId": "claude" if i % 2 == 0 else "codex",
			"characterName": "Agente %02d" % i,
			"modelId": "claude-sonnet",
			"title": "Sessão %02d" % i,
			"operationalStatus": "working",
			"connected": true,
			"updatedAt": 1200,
		})

	client.snapshot_received.emit({
		"activeSessions": overlapping_sessions,
		"officeRoster": roster_30,
		"activeProjects": [],
		"worldSimulation": {"npcLimitMode": "unlimited", "maxVisibleNpcs": 6, "showIdleRoster": true},
	})
	await process_frame
	_assert(mgr.bots.size() == 30, "Unlimited mode spawns all 30 unique roster bots without session duplication (got %d)" % mgr.bots.size())

	var all_inside_office := true
	for bk in mgr.bots.keys():
		var b := mgr.bots[bk] as SessionBotNPC
		if not OfficeHQPlanScript.is_inside_office(b.global_position, 0.6):
			all_inside_office = false
			push_error("Bot %s spawned outside Office HQ at %s" % [bk, str(b.global_position)])
	_assert(all_inside_office, "All 30 organizational bots spawn directly inside Office HQ (never Mansion garden)")

	# Switch to custom cap = 6 via preferences_loaded
	client.preferences_loaded.emit({
		"worldSimulation": {"npcLimitMode": "custom", "maxVisibleNpcs": 6, "showIdleRoster": true},
	})
	await process_frame
	_assert(mgr.bots.size() == 6, "Custom mode maxVisibleNpcs=6 caps visible bots to 6 (got %d)" % mgr.bots.size())
	var custom_all_priority := true
	for bk in mgr.bots.keys():
		var b := mgr.bots[bk] as SessionBotNPC
		if b.world_activity in ["leisure_free", "off_duty", "project_standby"]:
			custom_all_priority = false
	_assert(custom_all_priority, "Custom cap prioritizes active working/reviewing/meeting/approval/error agents over standby/idle")

	# Clear before Canal A lifecycle test
	client.preferences_loaded.emit({
		"worldSimulation": {"npcLimitMode": "unlimited", "maxVisibleNpcs": 0, "showIdleRoster": true},
	})
	mgr.clear_bots()
	await process_frame

	# ------------------------------------------------------------------
	# 3. Persisted workstation reservation + Full Canal A Lifecycle
	# ------------------------------------------------------------------
	var canal_a_project := [{
		"id": "proj_a",
		"channelId": "chan_a",
		"channelName": "Canal A",
		"title": "Lançamento Sede 3D",
		"status": "running",
		"progressPct": 50,
		"tasks": [
			{"id": "t1", "title": "Spec Arquitetura", "status": "done", "assigneeName": "Victoria"},
			{"id": "t2", "title": "Implementar Painel", "status": "running", "assigneeName": "Lucas"},
			{"id": "t3", "title": "Auditoria QA", "status": "review", "assigneeName": "Iris"},
			{"id": "t4", "title": "Deploy Final", "status": "todo", "assigneeName": "Lucas"},
			{"id": "t5", "title": "Gate Seguranca", "status": "blocked", "assigneeName": "Iris"},
		],
	}]

	# Note: Executor A starts in War Room (waiting_briefing) WITH persisted office_ws_01,
	# while Executor B has NO workstationId so it must NOT steal office_ws_01!
	var team_step1 := [
		_roster_item("prof_ceo", "hermes", "Victoria", "CEO", "office_ceo_desk", "executing_at_desk", "s_ceo", true),
		_roster_item("prof_exec_b", "antigravity", "Mateus", "Developer", "", "executing_at_desk", "s_exec_b"),
		_roster_item("prof_exec_a", "codex", "Lucas", "Developer", "office_ws_01", "waiting_briefing", "s_exec_a"),
		_roster_item("prof_qa", "claude", "Iris", "QA Reviewer", "office_qa_01", "project_standby", "s_qa"),
	]
	client._dispatch_envelope({
		"event_type": "office.presence_updated",
		"payload": {
			"officeRoster": team_step1,
			"activeProjects": canal_a_project,
			"officeCapacities": [],
			"worldSimulation": {"npcLimitMode": "unlimited", "maxVisibleNpcs": 0, "showIdleRoster": true},
		},
	})
	await process_frame

	var ceo_bot := mgr.get_bot_by_profile("prof_ceo")
	var exec_a := mgr.get_bot_by_profile("prof_exec_a")
	var exec_b := mgr.get_bot_by_profile("prof_exec_b")
	var qa_bot := mgr.get_bot_by_profile("prof_qa")
	_assert(ceo_bot != null and exec_a != null and exec_b != null and qa_bot != null, "Canal A team spawned via office.presence_updated")
	_assert(exec_b.workstation_id.trim_prefix("Anchor_") != "office_ws_01", "Persisted workstation office_ws_01 reserved for Executor A (Executor B got %s)" % exec_b.workstation_id)

	# Simulate physics for bots to walk and sit in Step 1 (CEO at desk, Exec A to War Room)
	var war_room_rect: Rect2 = OfficeHQPlanScript.room_bounds(OfficeHQPlanScript.get_room("office_war_room"))
	await _wait_until(func() -> bool:
		return ceo_bot._work_seated and exec_a._work_seated and war_room_rect.grow(0.5).has_point(Vector2(exec_a.global_position.x, exec_a.global_position.z))
	, 480)
	_assert(ceo_bot._work_seated and ceo_bot.workstation_id.trim_prefix("Anchor_") == "office_ceo_desk", "CEO seated at office_ceo_desk")
	_assert(displays.get_workstation_screen_mode("office_ceo_desk") == "active", "CEO PC monitor lit 'active'")
	_assert(exec_a._work_seated and war_room_rect.grow(0.5).has_point(Vector2(exec_a.global_position.x, exec_a.global_position.z)), "Executor A in waiting_briefing walked to & seated in War Room (%s)" % str(exec_a.global_position))
	_assert(exec_a.visual_state == "idle", "Executor A in War Room keeps idle/listening state")
	_assert(displays.get_workstation_screen_mode("office_ws_01") == "off", "Executor A PC monitor stays 'off' while in War Room")

	# Verify Live Kanban & War Room displays in Step 1
	var k_sum: Dictionary = displays.get_kanban_summary()
	var k_cols := k_sum.get("columns", {}) as Dictionary
	_assert(
		str(k_sum.get("header_text", "")).contains("Canal A")
		and int(k_sum.get("progress_pct", 0)) == 50
		and (k_cols.get("Fila", []) as Array).size() == 1
		and (k_cols.get("Fazendo", []) as Array).size() == 1
		and (k_cols.get("Revisão", []) as Array).size() == 2
		and (k_cols.get("Feito", []) as Array).size() == 1,
		"Kanban 4-column summary matches activeProjects (50%%, Fila=1, Fazendo=1, Revisão=2, Feito=1)"
	)
	var w_sum: Dictionary = displays.get_war_screen_summary()
	_assert(
		str(w_sum.get("channel_name", "")).contains("CANAL A")
		and (w_sum.get("chips", []) as Array).size() == 5
		and (w_sum.get("executing", []) as Array).has("Victoria")
		and (w_sum.get("waiting", []) as Array).has("Lucas"),
		"War Room screen displays active Channel/Project, 5 pipeline chips, and executing/waiting staff"
	)

	# Step 2: Executor A -> executing_at_desk (leaves War Room -> sits at fixed office_ws_01 + monitor active),
	# QA Reviewer -> reviewing_deliverable (sits at office_qa_01 + monitor review)
	var team_step2 := [
		_roster_item("prof_ceo", "hermes", "Victoria", "CEO", "office_ceo_desk", "executing_at_desk", "s_ceo", true),
		_roster_item("prof_exec_b", "antigravity", "Mateus", "Developer", "", "executing_at_desk", "s_exec_b"),
		_roster_item("prof_exec_a", "codex", "Lucas", "Developer", "office_ws_01", "executing_at_desk", "s_exec_a"),
		_roster_item("prof_qa", "claude", "Iris", "QA Reviewer", "office_qa_01", "reviewing_deliverable", "s_qa"),
	]
	client._dispatch_envelope({
		"event_type": "office.presence_updated",
		"payload": {"officeRoster": team_step2, "activeProjects": canal_a_project},
	})
	var ws01_node := exec_a._find_assigned_workstation_node()
	var qa01_node := qa_bot._find_assigned_workstation_node()
	await _wait_until(func() -> bool:
		return exec_a._work_seated and qa_bot._work_seated
	, 480)
	_assert(exec_a._work_seated and ws01_node != null and exec_a.global_position.distance_to(ws01_node.global_position) < 0.7, "Executor A moved from War Room and sat at fixed office_ws_01")
	_assert(displays.get_workstation_screen_mode("office_ws_01") == "active", "Executor A PC monitor switched to 'active'")
	var pc01_col := _pc_status_color("office_ws_01")
	_assert(pc01_col.a > 0.5 and pc01_col.b > 0.7, "office_ws_01 Monitor Crell screen shows the cyan 'active' status line")

	_assert(qa_bot._work_seated and qa01_node != null and qa_bot.global_position.distance_to(qa01_node.global_position) < 0.7, "QA Reviewer seated at office_qa_01")
	_assert(displays.get_workstation_screen_mode("office_qa_01") == "review", "QA Reviewer PC monitor switched to 'review'")
	var pc_qa_col := _pc_status_color("office_qa_01")
	_assert(pc_qa_col.a > 0.5 and pc_qa_col.r > 0.7 and pc_qa_col.g > 0.5, "office_qa_01 Monitor Crell screen shows the amber 'review' status line")

	# Step 3: Executor A -> blocked_error (monitor 'error' crimson glow)
	var team_step3 := [
		_roster_item("prof_ceo", "hermes", "Victoria", "CEO", "office_ceo_desk", "executing_at_desk", "s_ceo", true),
		_roster_item("prof_exec_a", "codex", "Lucas", "Developer", "office_ws_01", "blocked_error", "s_exec_a"),
		_roster_item("prof_qa", "claude", "Iris", "QA Reviewer", "office_qa_01", "reviewing_deliverable", "s_qa"),
	]
	client._dispatch_envelope({
		"event_type": "office.presence_updated",
		"payload": {"officeRoster": team_step3, "activeProjects": canal_a_project},
	})
	await _step_physics(15)
	_assert(exec_a.visual_state == "error" and displays.get_workstation_screen_mode("office_ws_01") == "error", "blocked_error sets visual_state='error' and PC monitor='error'")
	pc01_col = _pc_status_color("office_ws_01")
	_assert(pc01_col.a > 0.5 and pc01_col.r > 0.7 and pc01_col.g < 0.45, "office_ws_01 Monitor Crell screen shows the crimson 'error' status line")

	# Step 4: Executor A -> waiting_master_approval (goes to Lobby/Reception with golden indicator)
	var team_step4 := [
		_roster_item("prof_ceo", "hermes", "Victoria", "CEO", "office_ceo_desk", "executing_at_desk", "s_ceo", true),
		_roster_item("prof_exec_a", "codex", "Lucas", "Developer", "office_ws_01", "waiting_master_approval", "s_exec_a"),
		_roster_item("prof_qa", "claude", "Iris", "QA Reviewer", "office_qa_01", "reviewing_deliverable", "s_qa"),
	]
	client._dispatch_envelope({
		"event_type": "office.presence_updated",
		"payload": {"officeRoster": team_step4, "activeProjects": canal_a_project},
	})
	var lobby_rect: Rect2 = OfficeHQPlanScript.room_bounds(OfficeHQPlanScript.get_room("office_lobby"))
	await _wait_until(func() -> bool:
		return not exec_a._work_seated and lobby_rect.grow(0.8).has_point(Vector2(exec_a.global_position.x, exec_a.global_position.z))
	, 480)
	_assert(not exec_a._work_seated and lobby_rect.grow(0.8).has_point(Vector2(exec_a.global_position.x, exec_a.global_position.z)), "waiting_master_approval walked Executor A to Reception/Lobby (%s)" % str(exec_a.global_position))
	_assert(exec_a.visual_state == "waiting_approval" and exec_a.get_nameplate_text().contains("Aguardando Master"), "waiting_master_approval shows 'Aguardando Master' indicator on nameplate")

	# Step 5: Executor A -> leisure_free (frees chair/approval hold, monitor off, autonomous life enabled)
	var team_step5 := [
		_roster_item("prof_ceo", "hermes", "Victoria", "CEO", "office_ceo_desk", "executing_at_desk", "s_ceo", true),
		_roster_item("prof_exec_a", "codex", "Lucas", "Developer", "office_ws_01", "leisure_free", "s_exec_a"),
		_roster_item("prof_qa", "claude", "Iris", "QA Reviewer", "office_qa_01", "leisure_free", "s_qa"),
	]
	client._dispatch_envelope({
		"event_type": "office.presence_updated",
		"payload": {"officeRoster": team_step5, "activeProjects": canal_a_project},
	})
	await _step_physics(10)
	_assert(not exec_a._work_seated and exec_a.visual_state == "idle" and exec_a.can_run_autonomous_life(), "leisure_free frees seat hold, sets visual_state='idle', and enables full autonomous wandering")
	_assert(displays.get_workstation_screen_mode("office_ws_01") == "off" and _pc_status_color("office_ws_01").a == 0.0, "leisure_free turns office_ws_01 PC monitor status 'off'")

	# Verify event-driven SubViewport behavior (zero per-frame continuous rendering)
	await process_frame
	await process_frame
	var k_vp := displays.get_node_or_null("KanbanDisplayViewport") as SubViewport
	var w_vp := displays.get_node_or_null("WarRoomDisplayViewport") as SubViewport
	_assert(
		k_vp != null and k_vp.render_target_update_mode != SubViewport.UPDATE_ALWAYS
		and w_vp != null and w_vp.render_target_update_mode != SubViewport.UPDATE_ALWAYS,
		"OfficeDisplays SubViewports never use UPDATE_ALWAYS (event-driven UPDATE_ONCE only)"
	)

	mgr.clear_bots()
	main_node.queue_free()
	await process_frame

	print("\n--- OFFICE PRESENCE & DISPLAYS TESTS SUMMARY: %d passed, %d failed ---" % [_passes, _fails])
	quit(_fails)
