extends SceneTree

## Verification suite for Semantic Zoning, Builder Auto-Classification,
## Mansion/Resort/Office Auto-Discovery, Leisure Scope, and Idle Socializing:
## - SemanticZoneRegistry.classify_zone_name() & extract_channel_hint()
## - Real Mansion + OfficeHQ + Infinity Pool Deck + Pavilions discovery
## - Custom BuilderWorld room "Sala Escritório Canal B" on Floor 1 with desk+chair
## - MansionEnvironmentContext integration & apply_office_space_config() overrides
## - office_only_standby vs leisure_free scope & WorldClock time-of-day weighting
## - State.SOCIALIZING ("conversa de mentirinha"): pairing, facing, honest state,
##   and instantaneous breakup when a task or user interaction starts.
##
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_semantic_zones_and_socializing.gd

const SemanticZoneRegistryScript := preload("res://scripts/world/semantic_zone_registry.gd")
const BuilderWorldScript := preload("res://scripts/builder/builder_world.gd")
const BuildCatalogScript := preload("res://scripts/builder/build_catalog.gd")
const EnvironmentContextScript := preload("res://scripts/builder/environment_context.gd")
const AIAgentScript := preload("res://scripts/ai_agent_npc.gd")
const SessionBotScript := preload("res://scripts/bots/session_bot_npc.gd")
const MaidAutonomousLifeScript := preload("res://scripts/bots/maid_autonomous_life.gd")

var _passes := 0
var _fails := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: %s" % msg)
		print("FAIL: %s" % msg)


func _init() -> void:
	call_deferred("_run_tests")


func _step_physics(frames: int) -> void:
	for _i in range(frames):
		await physics_frame
		await process_frame


func _wait_cond(cond_fn: Callable, max_frames: int = 200) -> bool:
	for _i in range(max_frames):
		if cond_fn.call():
			return true
		await physics_frame
		await process_frame
	return cond_fn.call()


func _make_session_view(sid: String, cid: String, status: String, connected: bool, updated_at: int) -> Dictionary:
	return {
		"sessionId": sid,
		"characterId": cid,
		"characterName": cid.capitalize(),
		"agentId": cid,
		"providerKind": cid,
		"modelId": "test-model",
		"title": "Conversa %s" % sid,
		"operationalStatus": status,
		"activeTool": null,
		"connected": connected,
		"running": status != "idle",
		"updatedAt": updated_at,
	}


func _run_tests() -> void:
	MaidAutonomousLifeScript.clear_all_reservations()

	# ------------------------------------------------------------------
	# 1. SemanticZoneRegistry classification & channel hint extraction
	# ------------------------------------------------------------------
	_assert(SemanticZoneRegistryScript.classify_zone_name("Sala de Reuniões / War Room") == "meeting_room", "War Room -> meeting_room")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Sala do Chefe") == "ceo_office", "Chefe -> ceo_office")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Gestão 2 — Técnico") == "manager_office", "Gestão -> manager_office")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Área de IAs Conjuntas (Open Space)") == "open_office", "Open Space -> open_office")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Cabine de Foco 1") == "focus_booth", "Foco -> focus_booth")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Sala de Revisão / QA") == "qa_review", "QA -> qa_review")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Recepção & Lobby") == "reception", "Recepção -> reception")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Servidores / Infra") == "server_room", "Servidores -> server_room")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Coffee Lounge & Copa") == "coffee_lounge", "Coffee Lounge -> coffee_lounge")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Piscina Borda Infinita & Deck") == "pool_resort", "Piscina/Deck -> pool_resort")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Gazebo Lounge") == "pool_resort", "Gazebo -> pool_resort")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Pérgola Gourmet Externa") == "pool_resort", "Pergola -> pool_resort")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Lounge Lareira Externa") == "pool_resort", "Lareira -> pool_resort")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Academia & Wellness") == "gym", "Academia -> gym")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Spa Privativo & Sauna") == "spa", "Spa -> spa")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Cinema Privativo") == "cinema", "Cinema -> cinema")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Biblioteca & Escritório") == "library", "Biblioteca -> library")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Sala de Estar") == "living_lounge", "Estar -> living_lounge")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Conservatório de Vidro") == "garden_patio", "Conservatório -> garden_patio")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Cozinha Gourmet") == "dining_gourmet", "Cozinha -> dining_gourmet")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Suíte Master") == "bedroom", "Suíte -> bedroom")
	_assert(SemanticZoneRegistryScript.classify_zone_name("Hall do Elevador") == "corridor", "Hall -> corridor")

	_assert(SemanticZoneRegistryScript.is_corporate_zone("open_office"), "open_office is corporate")
	_assert(not SemanticZoneRegistryScript.is_corporate_zone("pool_resort"), "pool_resort is leisure")
	_assert(SemanticZoneRegistryScript.extract_channel_hint("Sala Escritório Canal B") == "canal_b", "extract_channel_hint('Sala Escritório Canal B') == 'canal_b'")
	_assert(SemanticZoneRegistryScript.extract_channel_hint("Estúdio Canal A - Corte") == "canal_a", "extract_channel_hint('Estúdio Canal A - Corte') == 'canal_a'")
	_assert(SemanticZoneRegistryScript.extract_channel_hint("Biblioteca Central") == "", "extract_channel_hint returns empty when no channel mentioned")

	_assert(SemanticZoneRegistryScript.detect_building_id(Rect2(-10.0, -10.0, 6.0, 6.0), "estate", 0) == "mansion", "Mansion bounds -> building_id 'mansion'")
	_assert(SemanticZoneRegistryScript.detect_building_id(Rect2(92.0, -16.0, 6.0, 6.0), "office_hq", 0) == "office_hq", "OfficeHQ bounds -> building_id 'office_hq'")
	_assert(SemanticZoneRegistryScript.detect_building_id(Rect2(126.0, 4.0, 6.0, 6.0), "builder", 1) == "custom_p1", "Outside both on floor 1 -> building_id 'custom_p1'")

	# ------------------------------------------------------------------
	# 2. Real Mansion + OfficeHQ + Custom BuilderWorld Room on Floor 1
	# ------------------------------------------------------------------
	var test_root := Node3D.new()
	test_root.name = "SemanticZonesTestRoot"
	root.add_child(test_root)

	var estate := MansionEnvironmentBuilder.build_continuous_estate(null)
	test_root.add_child(estate)

	var catalog := BuildCatalogScript.new()
	catalog.scan_catalog()

	var bworld := BuilderWorldScript.new()
	bworld.name = "BuilderWorld"
	bworld.catalog = catalog
	test_root.add_child(bworld)

	var env_ctx := EnvironmentContextScript.new()
	env_ctx.name = "MansionEnvironmentContext"
	test_root.add_child(env_ctx)
	env_ctx.bind_systems(estate, bworld, null, null, {}, "continuous_estate")

	await _step_physics(3)

	# Build custom room "Sala Escritório Canal B" on Floor 1 outside Mansion/Office footprints (X=126..132, Z=0..6)
	var custom_room_id := bworld.register_room_zone("custom_canal_b_f1", 1, Rect2(126.0, 0.0, 6.0, 6.0), "Sala Escritório Canal B", "custom")
	var f1_y := BuilderConstants.FLOOR_1_ELEVATION
	var desk_id := bworld.place_object_data({
		"asset_id": "tech_desk",
		"floor": 1,
		"position": [129.0, f1_y, 2.5],
		"rotation_deg": 0.0,
		"meta": catalog.get_item("tech_desk"),
	})
	var chair_id := bworld.place_object_data({
		"asset_id": "dining_chair",
		"floor": 1,
		"position": [129.0, f1_y, 3.6],
		"rotation_deg": 0.0,
		"meta": catalog.get_item("dining_chair"),
	})
	await _step_physics(2)

	var snap: Dictionary = env_ctx.build_snapshot()
	var reg := env_ctx.get_zone_registry()
	_assert(reg != null, "EnvironmentContext exposes SemanticZoneRegistry")

	# Verify Mansion + Resort + Pavilions
	for zspec in [
		["private_gym", "gym", "mansion"],
		["private_spa", "spa", "mansion"],
		["private_cinema", "cinema", "mansion"],
		["library", "library", "mansion"],
		["pool_deck_north", "pool_resort", "mansion"],
		["gazebo", "pool_resort", "mansion"],
		["gourmet_pergola", "pool_resort", "mansion"],
		["fire_pit", "pool_resort", "mansion"],
		["conservatory", "garden_patio", "mansion"],
		["office_war_room", "meeting_room", "office_hq"],
		["office_ceo_suite", "ceo_office", "office_hq"],
		["office_coffee_lounge", "coffee_lounge", "office_hq"],
		["office_qa_room", "qa_review", "office_hq"],
	]:
		var z := reg.get_zone(str(zspec[0]))
		_assert(
			not z.is_empty() and str(z.get("zone_type", "")) == str(zspec[1]) and str(z.get("building_id", "")) == str(zspec[2]),
			"Zone '%s' classified as '%s' in building '%s'" % [zspec[0], zspec[1], zspec[2]]
		)

	var pool_z := reg.get_zone("pool_deck_north")
	_assert((pool_z.get("seat_ids", []) as Array).size() >= 8, "Infinity Pool deck discovered all 8 loungers (%d)" % (pool_z.get("seat_ids", []) as Array).size())
	var spa_z := reg.get_zone("private_spa")
	_assert((spa_z.get("seat_ids", []) as Array).size() >= 4 and (spa_z.get("poi_ids", []) as Array).size() >= 1, "Spa discovered loungers & jacuzzi POI")
	var cinema_z := reg.get_zone("private_cinema")
	_assert((cinema_z.get("seat_ids", []) as Array).size() >= 8 and (cinema_z.get("poi_ids", []) as Array).size() >= 1, "Cinema discovered recliners & screen POI")

	# Verify custom Builder room "Sala Escritório Canal B" on Floor 1
	var custom_z := reg.get_zone(custom_room_id)
	_assert(
		str(custom_z.get("zone_type", "")) == "open_office"
		and str(custom_z.get("owner_channel_id", "")) == "canal_b"
		and str(custom_z.get("building_id", "")) == "custom_p1"
		and int(custom_z.get("floor", -1)) == 1,
		"Custom Floor 1 room auto-classified as open_office, owner_channel_id='canal_b', building_id='custom_p1'"
	)
	_assert((custom_z.get("workstation_ids", []) as Array).has(desk_id), "Custom room auto-discovered placed desk+chair workstation (%s)" % desk_id)
	_assert((custom_z.get("seat_ids", []) as Array).has(chair_id), "Custom room auto-discovered placed chair seat (%s)" % chair_id)

	var canal_b_zones := reg.get_zones_by_type("open_office", "canal_b", 1)
	_assert(canal_b_zones.size() == 1 and str(canal_b_zones[0].get("id", "")) == custom_room_id, "get_zones_by_type('open_office', 'canal_b', 1) finds custom room")

	var canal_b_ws := reg.get_workstations("", "canal_b", 1)
	_assert(canal_b_ws.size() == 1 and str(canal_b_ws[0].get("id", "")) == desk_id, "get_workstations('', 'canal_b', 1) finds placed desk+chair workstation")

	var snap_has_custom_ws := false
	for raw_w in (snap.get("workstations", []) as Array):
		var wd := raw_w as Dictionary
		if str(wd.get("id", "")) == desk_id and str(wd.get("owner_channel_id", "")) == "canal_b" and str(wd.get("zone_type", "")) == "open_office":
			snap_has_custom_ws = true
			break
	_assert(snap_has_custom_ws, "EnvironmentContext snapshot exposes enriched custom room workstation")

	# Verify BuilderWorld.set_room_zone_metadata + EnvironmentContext.apply_office_space_config overrides
	_assert(bworld.set_room_zone_metadata(custom_room_id, "Estúdio QA Canal A", "qa_review", "canal_a"), "BuilderWorld.set_room_zone_metadata updates custom room")
	env_ctx.apply_office_space_config({
		"roomOverrides": [
			{"roomId": "office_war_room", "zoneType": "meeting_room", "ownerChannelId": "canal_a", "customLabel": "War Room Canal A"}
		]
	})
	var war_ov := reg.get_zone("office_war_room")
	_assert(str(war_ov.get("owner_channel_id", "")) == "canal_a" and str(war_ov.get("name", "")) == "War Room Canal A", "apply_office_space_config applies roomOverrides")
	var retagged := reg.get_zone(custom_room_id)
	_assert(str(retagged.get("zone_type", "")) == "qa_review" and str(retagged.get("owner_channel_id", "")) == "canal_a", "Registry reflects BuilderWorld.set_room_zone_metadata")

	# ------------------------------------------------------------------
	# 3. Leisure Scope (office_only_standby vs leisure_free + WorldClock)
	# ------------------------------------------------------------------
	var standby_targets := reg.get_leisure_targets(14.0, true, "")
	_assert(not standby_targets.is_empty(), "office_only_standby returns Office HQ leisure targets (%d)" % standby_targets.size())
	var all_in_office := true
	for st in standby_targets:
		if str((st as Dictionary).get("building_id", "")) != "office_hq":
			all_in_office = false
			break
	_assert(all_in_office, "All office_only_standby targets stay strictly inside building_id == 'office_hq'")

	var free_afternoon := reg.get_leisure_targets(14.0, false, "")
	var free_night := reg.get_leisure_targets(22.0, false, "")
	var zone_types_seen: Dictionary = {}
	for ft in free_afternoon:
		zone_types_seen[str((ft as Dictionary).get("zone_type", ""))] = true
	_assert(
		zone_types_seen.has("pool_resort") and zone_types_seen.has("spa") and zone_types_seen.has("cinema") and zone_types_seen.has("gym") and zone_types_seen.has("coffee_lounge"),
		"leisure_free targets span pool_resort, spa, cinema, gym, coffee_lounge"
	)

	var pool_w_day := 0.0
	var cinema_w_day := 0.0
	var pool_w_night := 0.0
	var cinema_w_night := 0.0
	for t in free_afternoon:
		var td := t as Dictionary
		if str(td.get("zone_type", "")) == "pool_resort":
			pool_w_day = maxf(pool_w_day, float(td.get("weight", 0.0)))
		elif str(td.get("zone_type", "")) == "cinema":
			cinema_w_day = maxf(cinema_w_day, float(td.get("weight", 0.0)))
	for t in free_night:
		var td := t as Dictionary
		if str(td.get("zone_type", "")) == "pool_resort":
			pool_w_night = maxf(pool_w_night, float(td.get("weight", 0.0)))
		elif str(td.get("zone_type", "")) == "cinema":
			cinema_w_night = maxf(cinema_w_night, float(td.get("weight", 0.0)))
	_assert(pool_w_day > pool_w_night and cinema_w_night > cinema_w_day, "WorldClock hour modulates pool_resort (day=%.2f > night=%.2f) and cinema (night=%.2f > day=%.2f)" % [pool_w_day, pool_w_night, cinema_w_night, cinema_w_day])

	# Verify MaidAutonomousLife standby scope filters candidates strictly inside Office HQ
	var standby_bot := SessionBotScript.new()
	standby_bot.setup(_make_session_view("s_standby", "claude", "idle", true, 100))
	standby_bot.backend_online = true
	standby_bot.position = Vector3(112.0, 0.5, -3.0) # Inside office_coffee_lounge
	test_root.add_child(standby_bot)
	await _step_physics(2)
	standby_bot.autonomous_life.set_leisure_scope(true, "")
	var standby_seats := standby_bot.autonomous_life._collect_seat_candidates()
	var standby_pois := standby_bot.autonomous_life._collect_poi_candidates()
	var standby_strolls := standby_bot.autonomous_life._collect_stroll_candidates(reg, standby_targets)
	var standby_scoped_ok := not standby_seats.is_empty() and not standby_strolls.is_empty()
	for lst in [standby_seats, standby_pois, standby_strolls]:
		for item in lst:
			var pt: Vector3 = (item as Dictionary).get("target_pos", Vector3.ZERO)
			if not OfficeHQPlan.is_inside_office(pt, 0.5):
				standby_scoped_ok = false
				break
	_assert(standby_scoped_ok, "MaidAutonomousLife.set_leisure_scope(true) restricts seats, POIs, and strolls strictly to Office HQ")

	test_root.queue_free()
	MaidAutonomousLifeScript.clear_all_reservations()
	await _step_physics(2)

	# ------------------------------------------------------------------
	# 4. State.SOCIALIZING ("conversa de mentirinha"): Pair, Face, & Breakup
	# ------------------------------------------------------------------
	var soc_world := Node3D.new()
	soc_world.name = "SocializingWorld"
	root.add_child(soc_world)

	var floor_body := StaticBody3D.new()
	var floor_col := CollisionShape3D.new()
	var floor_box := BoxShape3D.new()
	floor_box.size = Vector3(30.0, 0.4, 30.0)
	floor_col.shape = floor_box
	floor_body.position = Vector3(112.0, 0.3, -3.0) # top at Y = 0.5 inside Office Coffee Lounge coords
	floor_body.add_child(floor_col)
	soc_world.add_child(floor_body)

	var npc_a := AIAgentScript.new()
	npc_a.agent_id = "hermes"
	npc_a.position = Vector3(110.2, 0.5, -3.5)
	soc_world.add_child(npc_a)

	var npc_b := SessionBotScript.new()
	npc_b.setup(_make_session_view("s_soc_b", "gemini", "idle", true, 100))
	npc_b.backend_online = true
	npc_b.position = Vector3(113.4, 0.5, -2.7)
	soc_world.add_child(npc_b)
	await _step_physics(2)

	npc_a.is_backend_connected = true
	npc_a.is_agent_connected = true
	npc_a.set_operational_state("idle", "test", false)

	for ctrl in [npc_a.autonomous_life, npc_b.autonomous_life]:
		ctrl.allow_room_strolls = true
		ctrl.allow_pois = false
		ctrl.allow_socializing = true
		ctrl.idle_min_sec = 0.05
		ctrl.idle_max_sec = 0.08
		ctrl.social_min_sec = 4.0
		ctrl.social_max_sec = 5.0
		ctrl.move_speed = 3.2
		ctrl.set_leisure_scope(true, "")

	npc_a.autonomous_life._enter_idle_state(0.05)
	npc_b.autonomous_life._enter_idle_state(0.50)

	var paired := npc_a.autonomous_life.try_start_socializing()
	_assert(paired, "Two idle NPCs in Office Coffee Lounge pair up for socializing")

	var both_socializing := await _wait_cond(func() -> bool:
		return npc_a.autonomous_life.is_socializing() and npc_b.autonomous_life.is_socializing()
	, 160)
	_assert(both_socializing, "Both NPCs walk to ~1.15m spacing and enter State.SOCIALIZING")

	var sep_xz := Vector2(
		npc_a.global_position.x - npc_b.global_position.x,
		npc_a.global_position.z - npc_b.global_position.z
	).length()
	_assert(sep_xz >= 0.85 and sep_xz <= 1.55, "Socializing partners stand ~1.15m apart (got %.2fm)" % sep_xz)

	var a_to_b := Vector2(npc_b.global_position.x - npc_a.global_position.x, npc_b.global_position.z - npc_a.global_position.z).normalized()
	var b_to_a := -a_to_b
	var expected_a_face := MaidAutonomousLifeScript._vector_to_8dir(a_to_b)
	var expected_b_face := MaidAutonomousLifeScript._vector_to_8dir(b_to_a)
	_assert(npc_a.facing == expected_a_face and npc_b.facing == expected_b_face, "Socializing partners face each other (%s / %s)" % [npc_a.facing, npc_b.facing])
	_assert(npc_a.autonomous_life.get_social_icon() == "☕" and npc_b.autonomous_life.get_social_icon() == "☕", "Coffee lounge socializing exposes '☕' badge")
	_assert(npc_a.operational_status == "idle" and not npc_a.is_busy, "AIAgentNPC operational_status stays honestly 'idle' while socializing")
	_assert(npc_b.visual_state == "idle", "SessionBotNPC visual_state stays honestly 'idle' while socializing")

	# Instant breakup when one partner receives a real task!
	npc_a.set_operational_state("working", "backend_task", false)
	_assert(npc_a.autonomous_life.state == MaidAutonomousLifeScript.State.YIELDED, "Task start immediately yields partner A")
	_assert(not npc_a.autonomous_life.is_socializing(), "Partner A exits SOCIALIZING immediately")
	_assert(not npc_b.autonomous_life.is_socializing(), "Partner B also breaks out of SOCIALIZING instantaneously")
	_assert(npc_a.autonomous_life.get_social_icon() == "" and npc_b.autonomous_life.get_social_icon() == "", "Social icons cleared on breakup")
	_assert(npc_a.current_anim_id == "working", "Partner A preserves real 'working' animation")

	soc_world.queue_free()
	MaidAutonomousLifeScript.clear_all_reservations()
	await _step_physics(2)

	if _fails > 0:
		print("SEMANTIC ZONES & SOCIALIZING TESTS FAILED (%d failures, %d passes)" % [_fails, _passes])
		quit(1)
		return
	print("ALL SEMANTIC ZONES & SOCIALIZING TESTS PASSED (%d/%d)" % [_passes, _passes])
	quit(0)
