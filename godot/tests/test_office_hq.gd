extends SceneTree

## Headless E2E & unit verification for City Campus + AI MANSION Sede Corporativa (Escritório HQ — 1º Andar):
## 1. OfficeHQPlan 728 m² layout, 15 rooms, doors & expanded 15x11 EstateLotMap + legacy save preservation.
## 2. Real main.tscn runtime build: room labels, all 26 workstations + War Room + Lounge + Alameda seats.
## 3. Seat facing alignment, NavMesh + physics stand-up clearance for all Office HQ + Alameda seats.
## 4. Walkable NavMesh routes: Mansion <-> Alameda <-> Office HQ <-> Avenida Principal.
## 5. Grass exclusion across Office footprint, Alameda, and Avenida; SmartWalls floor_1 inside Office HQ.
## 6. Hierarchy-based workstation allocation & SessionBotNPC walk -> sit -> stand flow.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_office_hq.gd

const BackendClientScript := preload("res://scripts/backend_client.gd")
const ConversationPanelScript := preload("res://scripts/conversation_panel.gd")
const OfficeHQPlanScript := preload("res://scripts/office/office_hq_plan.gd")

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


func _view(sid: String, cid: String, cname: String, role: String, agent: String, status: String) -> Dictionary:
	return {
		"sessionId": sid,
		"characterId": cid,
		"characterName": cname,
		"roleName": role,
		"roleCategory": role,
		"departmentName": "Engineering",
		"agentId": agent,
		"agentProfileId": null,
		"providerId": "prov_%s" % agent,
		"providerKind": agent,
		"modelId": "claude-sonnet",
		"title": "%s session" % role,
		"operationalStatus": status,
		"activeTool": null,
		"connected": true,
		"running": status != "idle",
		"lastError": null,
		"lastMessageAt": 1000,
		"updatedAt": 1000,
	}


func _run() -> void:
	# ----------------------------------------------------------
	# 1. Plan & Expanded EstateLotMap unit checks
	# ----------------------------------------------------------
	_assert(OfficeHQPlanScript.FOOTPRINT == Rect2(46.0, -8.0, 28.0, 26.0), "OfficeHQPlan footprint is 28x26 m at X[46..74], Z[-8..18]")
	_assert(OfficeHQPlanScript.ROOMS.size() == 15, "OfficeHQPlan defines all 15 ground-floor rooms (%d)" % OfficeHQPlanScript.ROOMS.size())
	var total_area := 0.0
	for r_any in OfficeHQPlanScript.ROOMS:
		var r: Array = r_any
		for rect: Rect2 in (r[4] as Array):
			total_area += rect.size.x * rect.size.y
	_assert(is_equal_approx(total_area, 728.0), "15 Office HQ rooms tile exact 728.0 m² floorplate (%.1f)" % total_area)
	_assert(OfficeHQPlanScript.is_inside_office(Vector3(60.0, 0.5, 6.0)), "Center of Open Space is inside Office HQ")
	_assert(OfficeHQPlanScript.room_at(69.0, -4.0) == "office_ceo_suite", "Room lookup resolves Sala do Chefe")
	_assert(OfficeHQPlanScript.display_name("office_ceo_suite") == "Sala do Chefe", "Display name translates office_ceo_suite")

	var lot_map := EstateLotMap.new()
	lot_map.setup_default()
	_assert(lot_map.lots.size() == 165 and lot_map.count_unlocked() == 45, "City-ready EstateLotMap initializes 165 lots with 45 core lots")
	_assert(lot_map.is_point_unlocked(60.0, 6.0) and lot_map.is_point_unlocked(37.0, 5.0) and lot_map.is_point_unlocked(20.0, 35.0), "Office HQ, Alameda Central, and Avenida Principal start unlocked")
	# Legacy save migration must keep starter campus unlocked
	var legacy_saved := {
		"version": 1,
		"unlocked": {
			"lot_4_2": 123,
			"lot_8_2": 456,
		}
	}
	var migrated := EstateLotMap.new()
	migrated.setup_default()
	var imp_res := migrated.import_dict(legacy_saved)
	_assert(bool(imp_res.get("ok", false)) and migrated.get_lot("lot_5_1").unlocked and migrated.get_lot("lot_1_4").unlocked and migrated.get_lot("lot_8_2").unlocked, "Legacy save import preserves unlocked lots and unlocks starter City Campus lots automatically")

	# ----------------------------------------------------------
	# 2. Boot real main.tscn & inspect Office HQ environment
	# ----------------------------------------------------------
	var scene := load("res://scenes/main.tscn") as PackedScene
	_assert(scene != null, "Loaded res://scenes/main.tscn")
	if scene == null:
		quit(1)
		return

	var main_node := scene.instantiate()
	main_node.set("_persist_state_enabled", false)
	root.add_child(main_node)
	await process_frame
	main_node.call("load_environment", "continuous_estate", Vector3(38.0, 0.0, 5.0), false)
	await process_frame
	await physics_frame
	await physics_frame

	var estate := main_node.find_child("MansionEstate", true, false) as Node3D
	_assert(estate != null, "MansionEstate built in main.tscn")
	if estate == null:
		quit(1)
		return

	var nav := estate.get_node_or_null("NavigationRegion3D") as NavigationRegion3D
	_assert(nav != null, "NavigationRegion3D present in MansionEstate")
	var guard := 0
	while nav != null and nav.is_baking() and guard < 600:
		await process_frame
		guard += 1
	if nav != null:
		nav.bake_navigation_mesh(false)
		for _i in range(4):
			await physics_frame

	# Room labels
	_assert(MansionEnvironmentBuilder.get_room_label_for_position(Vector3(69.0, 0.5, -4.0)) == "Sede Corporativa — Sala do Chefe", "Room label identifies Sala do Chefe")
	_assert(MansionEnvironmentBuilder.get_room_label_for_position(Vector3(60.0, 0.5, 6.0)) == "Sede Corporativa — Área de IAs Conjuntas (Open Space)", "Room label identifies Open Space")
	_assert(MansionEnvironmentBuilder.get_room_label_for_position(Vector3(38.0, 0.0, 5.0)) == "Cidade — Alameda Central", "Room label identifies Alameda Central")
	_assert(MansionEnvironmentBuilder.get_room_label_for_position(Vector3(35.0, 0.0, 35.0)) == "Cidade — Avenida Principal", "Room label identifies Avenida Principal")

	# Workstations
	var ws_nodes := get_nodes_in_group("office_workstations")
	_assert(ws_nodes.size() == 26, "All 26 Office HQ workstations registered in office_workstations (%d)" % ws_nodes.size())
	var tier_counts := {}
	var ws_anchors_ok := true
	var ws_facing_ok := true
	for ws_any in ws_nodes:
		var ws_node := ws_any as Node3D
		if ws_node == null or not ws_node.has_meta("workstation_info"):
			ws_anchors_ok = false
			continue
		var info: Dictionary = ws_node.get_meta("workstation_info")
		var t := str(info.get("tier", ""))
		tier_counts[t] = int(tier_counts.get(t, 0)) + 1
		var anc := estate.find_child("Anchor_%s" % str(info.get("id", "")), true, false) as WorldInteractable
		if anc == null or not anc.has_meta("workstation_id"):
			ws_anchors_ok = false
		var desk_node := info.get("desk_node") as Node3D
		var sinfo := ws_node.get_meta("seat_info", {}) as Dictionary
		if desk_node == null or not sinfo.has("local_front"):
			ws_facing_ok = false
		else:
			var lf: Vector3 = sinfo["local_front"]
			var wf := (ws_node.global_transform.basis * lf)
			wf.y = 0.0
			wf = wf.normalized()
			var to_desk := desk_node.global_position - ws_node.global_position
			to_desk.y = 0.0
			to_desk = to_desk.normalized()
			if wf.dot(to_desk) <= 0.80:
				ws_facing_ok = false
				push_error("Workstation %s facing wrong way: dot=%.3f" % [ws_node.name, wf.dot(to_desk)])
	_assert(ws_anchors_ok, "Every Office workstation has valid metadata and WorldInteractable Anchor")
	_assert(ws_facing_ok, "Every Office workstation chair faces its desk/monitor (dot > 0.80)")
	_assert(
		int(tier_counts.get("chief", 0)) == 1
		and int(tier_counts.get("manager", 0)) == 3
		and int(tier_counts.get("open_space", 0)) == 16
		and int(tier_counts.get("focus", 0)) == 3
		and int(tier_counts.get("reviewer", 0)) == 2
		and int(tier_counts.get("reception", 0)) == 1,
		"Hierarchy workstation tiers match floorplan (1 chief, 3 mgr, 16 open, 3 focus, 2 QA, 1 reception)"
	)

	# ----------------------------------------------------------
	# 3. Seat alignment & NavMesh/Physics stand-up safety for Office HQ + Alameda seats
	# ----------------------------------------------------------
	var office_seats := 0
	var seat_safety_ok := true
	var nav_map := nav.get_navigation_map()
	NavigationServer3D.map_force_update(nav_map)
	var master := main_node.get_node("SubViewportContainer/SubViewport/World3D/MasterPlayer") as MasterPlayer
	var probe_life := MaidAutonomousLife.new()
	probe_life.owner_body = master

	for s_any in get_nodes_in_group("mansion_seats"):
		var seat := s_any as Node3D
		if seat == null or seat.global_position.x < 32.0:
			continue
		office_seats += 1
		if not seat.has_meta("seat_info"):
			seat_safety_ok = false
			push_error("Office seat missing seat_info: %s" % seat.name)
			continue
		var info: Dictionary = seat.get_meta("seat_info")
		var seat_w: Vector3 = seat.global_transform * (info["local_seat_offset"] as Vector3)
		var app_w: Vector3 = seat.global_transform * (info["local_approach_offset"] as Vector3)
		var front_w: Vector3 = (seat.global_transform.basis * (info["local_front"] as Vector3)).normalized()
		var res := probe_life.resolve_safe_seat_stand_point(
			seat_w,
			seat.global_position.y,
			front_w,
			str(info.get("kind", "chair")),
			app_w,
			nav_map,
			true,
			true
		)
		var seat_bodies := probe_life._find_seat_colliders(seat)
		var clear: bool = bool(res.get("ok", false)) and probe_life.is_stand_point_physically_clear(res["pos"], seat_bodies)
		if not clear:
			seat_safety_ok = false
			push_error("Office seat %s stand point blocked: %s" % [seat.name, str(res)])
	probe_life.free()
	_assert(office_seats >= 48, "Office HQ + Alameda contain >= 48 interactive seats (%d)" % office_seats)
	_assert(seat_safety_ok, "Every Office HQ + Alameda seat resolves a physically clear stand-up point")

	# ----------------------------------------------------------
	# 4. Walkable NavMesh routes across Mansion <-> Alameda <-> Office HQ <-> Avenida
	# ----------------------------------------------------------
	var route_alameda := NavigationServer3D.map_get_path(
		nav_map,
		Vector3(24.5, 0.5, 4.0),
		Vector3(67.5, 0.5, -4.0),
		true
	)
	_assert(
		route_alameda.size() > 2 and route_alameda[route_alameda.size() - 1].distance_to(Vector3(67.5, 0.5, -4.0)) < 1.2,
		"NavMesh connects Mansion East -> Alameda Central -> Office West Ramp -> Sala do Chefe (%d pts)" % route_alameda.size()
	)

	var route_avenue := NavigationServer3D.map_get_path(
		nav_map,
		Vector3(0.0, 0.0, 29.0),
		Vector3(52.5, 0.5, 13.0),
		true
	)
	_assert(
		route_avenue.size() > 2 and route_avenue[route_avenue.size() - 1].distance_to(Vector3(52.5, 0.5, 13.0)) < 1.2,
		"NavMesh connects Mansion South Gate -> Avenida Principal -> Office South Ramp -> War Room (%d pts)" % route_avenue.size()
	)

	# ----------------------------------------------------------
	# 5. Grass exclusion & SmartWall level detection
	# ----------------------------------------------------------
	var grass := main_node.find_child("GrassField", true, false) as GrassField
	var bad_grass := 0
	if grass != null:
		for gp in grass.get_tuft_positions():
			var p2 := Vector2(gp.x, gp.z)
			if OfficeHQPlanScript.FOOTPRINT.grow(-0.1).has_point(p2):
				bad_grass += 1
			elif Rect2(35.0, -10.5, 4.0, 40.5).has_point(p2):
				bad_grass += 1
			elif Rect2(39.0, 9.0, 5.6, 3.0).has_point(p2):
				bad_grass += 1
			elif Rect2(-30.0, 30.0, 108.0, 10.0).has_point(p2):
				bad_grass += 1
	_assert(grass != null and bad_grass == 0, "No grass tufts intrude into Office HQ floorplate, Alameda Spine, or City Avenue (%d bad)" % bad_grass)

	var walls := main_node.get_node("SmartWallSystem") as SmartWallSystem
	var rig := main_node.get("cam_rig") as IsometricCameraRig
	rig.set_mode_by_name("follow", false)
	master.global_position = Vector3(67.5, 0.5, -4.0)
	master.velocity = Vector3.ZERO
	await physics_frame
	main_node.call("_update_smart_walls", true)
	await process_frame
	_assert(walls.get_active_level_id() == "floor_1", "Standing in Sala do Chefe activates floor_1 (%s)" % walls.get_active_level_id())
	_assert(not walls.is_level_visible("roof"), "Standing inside Office HQ hides roof")

	# ----------------------------------------------------------
	# 6. EnvironmentContext + Hierarchy Workstation Allocation & Sit-at-Desk NPC behavior
	# ----------------------------------------------------------
	var env_ctx: Object = main_node.get("environment_context")
	var ctx_dict: Dictionary = env_ctx.call("build_snapshot")
	var ctx_ws := ctx_dict.get("workstations", []) as Array
	var has_coffee_ws := false
	var office_ctx_count := 0
	for entry_any in ctx_ws:
		var entry: Dictionary = entry_any
		var eid := str(entry.get("id", ""))
		if eid.findn("Coffee") != -1:
			has_coffee_ws = true
		if eid.begins_with("Anchor_office_") and str(entry.get("tier", "")) != "":
			office_ctx_count += 1
	_assert(not has_coffee_ws, "EnvironmentContext excludes Coffee anchors from workstations")
	_assert(office_ctx_count == 26, "EnvironmentContext exposes all 26 Office HQ workstations with hierarchy tier (%d)" % office_ctx_count)

	# Live BotNPCManager hierarchy allocation against the real 26 Office HQ workstations
	var bot_mgr := main_node.find_child("BotNPCManager", true, false) as BotNPCManager
	_assert(bot_mgr != null, "BotNPCManager present in main.tscn")
	bot_mgr.sync_sessions([
		_view("s_ceo", "maid_ceo", "Victoria", "Chief Orchestrator", "claude", "working"),
		_view("s_mgr", "maid_mgr", "Helena", "Manager", "codex", "working"),
		_view("s_qa", "maid_qa", "Iris", "QA Reviewer", "gemini", "working"),
		_view("s_dev", "maid_dev", "Clara", "Developer", "antigravity", "working"),
	])
	await process_frame
	var ceo_slot := bot_mgr.get_slot("s_ceo")
	var mgr_slot := bot_mgr.get_slot("s_mgr")
	var qa_slot := bot_mgr.get_slot("s_qa")
	var dev_slot := bot_mgr.get_slot("s_dev")
	_assert(str(ceo_slot.get("tier", "")) == "chief" and bot_mgr.get_bot("s_ceo").workstation_id == "Anchor_office_ceo_desk", "Chief role assigned to chief workstation (%s)" % bot_mgr.get_bot("s_ceo").workstation_id)
	_assert(str(mgr_slot.get("tier", "")) == "manager" and bot_mgr.get_bot("s_mgr").workstation_id.begins_with("Anchor_office_mgr_"), "Manager role assigned to manager workstation (%s)" % bot_mgr.get_bot("s_mgr").workstation_id)
	_assert(str(qa_slot.get("tier", "")) == "reviewer" and bot_mgr.get_bot("s_qa").workstation_id.begins_with("Anchor_office_qa_"), "QA Reviewer role assigned to reviewer workstation (%s)" % bot_mgr.get_bot("s_qa").workstation_id)
	_assert(str(dev_slot.get("tier", "")) == "open_space" and bot_mgr.get_bot("s_dev").workstation_id.begins_with("Anchor_office_ws_"), "Developer role assigned to open_space workstation (%s)" % bot_mgr.get_bot("s_dev").workstation_id)

	# Direct sit & stand test on assigned Open Space workstation
	var dev_bot := bot_mgr.get_bot("s_dev")
	var target_ws_id := dev_bot.workstation_id.trim_prefix("Anchor_")
	var ws01: Node3D = null
	for ws_any in ws_nodes:
		var wn := ws_any as Node3D
		if wn != null and str((wn.get_meta("workstation_info", {}) as Dictionary).get("id", "")) == target_ws_id:
			ws01 = wn
			break
	_assert(ws01 != null, "Located physical %s in Office HQ" % target_ws_id)
	if ws01 != null:
		var seat_info: Dictionary = ws01.get_meta("seat_info")
		var approach_world: Vector3 = ws01.global_transform * (seat_info["local_approach_offset"] as Vector3)
		dev_bot.global_position = approach_world
		dev_bot._begin_workstation_behavior()
		_assert(dev_bot._work_seated, "Working bot transitions to SEATED at assigned Office desk")
		_assert(dev_bot.global_position.distance_to(ws01.global_transform * (seat_info["local_seat_offset"] as Vector3)) < 0.2, "Bot sits squarely on Office workstation chair")
		bot_mgr.apply_session_state(_view("s_dev", "maid_dev", "Clara", "Developer", "antigravity", "idle"))
		await physics_frame
		_assert(not dev_bot._work_seated, "Returning to idle triggers safe stand-up from Office desk")
		var ws01_bodies := dev_bot.autonomous_life._find_seat_colliders(ws01)
		var stood_clear: bool = dev_bot.autonomous_life.is_stand_point_physically_clear(dev_bot.global_position, ws01_bodies)
		_assert(stood_clear, "Stand-up position from Office chair is physically clear (%s)" % str(dev_bot.global_position))

	bot_mgr.clear_bots()
	main_node.queue_free()
	await process_frame

	print("\n--- OFFICE HQ TESTS SUMMARY: %d passed, %d failed ---" % [_passes, _fails])
	quit(_fails)
