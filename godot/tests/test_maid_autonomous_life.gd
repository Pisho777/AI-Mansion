extends SceneTree

## Verification suite for MaidAutonomousLife (B1/B2/B3):
## - Shared reservation table & physical occupancy check
## - AIAgentNPC & SessionBotNPC autonomous wandering, POI interaction, and sitting
## - Exact seat_info approach/seat/front transform handling & clean stand-up
## - Multi-maid conflict prevention (never share/reserve the same seat)
## - Strict priority interruption (working/thinking/world_action/user_interacting -> YIELDED) & resume on idle
## - Honest operational status (never invents working/thinking during autonomous life)
##
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_maid_autonomous_life.gd

const AIAgentScript := preload("res://scripts/ai_agent_npc.gd")
const SessionBotScript := preload("res://scripts/bots/session_bot_npc.gd")
const BotManagerScript := preload("res://scripts/bots/bot_npc_manager.gd")
const MaidAutonomousLifeScript := preload("res://scripts/bots/maid_autonomous_life.gd")
const MasterPlayerScript := preload("res://scripts/master_player.gd")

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


func _step_physics(frames: int, dt: float = 0.05) -> void:
	for _i in range(frames):
		await physics_frame
		await process_frame


func _wait_cond(cond_fn: Callable, max_frames: int = 180) -> bool:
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


func _make_seat_node(parent: Node3D, node_name: String, pos: Vector3, yaw_deg: float, local_front: Vector3) -> Node3D:
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = pos
	holder.rotation_degrees.y = yaw_deg
	holder.add_to_group(MaidAutonomousLifeScript.SEAT_GROUP)
	holder.set_meta("seat_info", {
		"id": node_name,
		"kind": "chair",
		"local_seat_offset": Vector3(0.0, 0.16, 0.0),
		"local_approach_offset": local_front * 0.75,
		"local_front": local_front,
	})
	parent.add_child(holder)
	return holder


func _run_tests() -> void:
	MaidAutonomousLifeScript.clear_all_reservations()

	# ------------------------------------------------------------------
	# 1. Shared reservation registry contract
	# ------------------------------------------------------------------
	_assert(MaidAutonomousLifeScript.reserve_spot("seat:c1", "maid_a"), "reserve_spot succeeds for free seat")
	_assert(not MaidAutonomousLifeScript.reserve_spot("seat:c1", "maid_b"), "reserve_spot rejects second owner for same seat")
	_assert(MaidAutonomousLifeScript.is_spot_reserved("seat:c1", "maid_b"), "is_spot_reserved true for other owner")
	_assert(not MaidAutonomousLifeScript.is_spot_reserved("seat:c1", "maid_a"), "is_spot_reserved ignores current owner")
	MaidAutonomousLifeScript.release_owner_spots("maid_a")
	_assert(not MaidAutonomousLifeScript.is_spot_reserved("seat:c1"), "release_owner_spots frees spot")

	# ------------------------------------------------------------------
	# 2. Synthetic world: floor collider, seats, occupied seat, Master, AI Maid & Bot
	# ------------------------------------------------------------------
	var world := Node3D.new()
	world.name = "TestAutonomousWorld"
	root.add_child(world)

	var floor_body := StaticBody3D.new()
	floor_body.name = "TestFloor"
	var floor_col := CollisionShape3D.new()
	var floor_box := BoxShape3D.new()
	floor_box.size = Vector3(60.0, 0.4, 60.0)
	floor_col.shape = floor_box
	floor_body.position = Vector3(0.0, 0.3, 0.0) # top surface at Y = 0.5
	floor_body.add_child(floor_col)
	world.add_child(floor_body)

	# Seat A: rotated +90 deg around Y with local_front = (0,0,1) -> world front = (+1,0,0) east
	var seat_free := _make_seat_node(world, "Chair_Free", Vector3(-1.5, 0.5, 0.0), 90.0, Vector3(0.0, 0.0, 1.0))
	var seat_occ := _make_seat_node(world, "Chair_Occupied", Vector3(2.5, 0.5, 0.0), 0.0, Vector3(0.0, 0.0, 1.0))

	# Occupy Chair_Occupied physically with MasterPlayer
	var master := MasterPlayerScript.new()
	master.input_enabled = false
	master.position = Vector3(2.5, 0.5, 0.0)
	world.add_child(master)

	var hermes := AIAgentScript.new()
	hermes.agent_id = "hermes"
	hermes.position = Vector3(0.0, 0.5, 0.0)
	world.add_child(hermes)
	await _step_physics(2)

	# Disconnected Hermes must stay YIELDED and never wander
	_assert(not hermes.can_run_autonomous_life(), "Disconnected AIAgentNPC cannot run autonomous life")
	_assert(hermes.autonomous_life.state == MaidAutonomousLifeScript.State.YIELDED, "Disconnected AIAgentNPC stays YIELDED")

	# Connect & set idle
	hermes.is_backend_connected = true
	hermes.is_agent_connected = true
	hermes.set_operational_state("idle", "test", false)
	hermes.autonomous_life.allow_room_strolls = false
	hermes.autonomous_life.allow_pois = false
	hermes.autonomous_life.idle_min_sec = 0.04
	hermes.autonomous_life.idle_max_sec = 0.06
	hermes.autonomous_life.sit_min_sec = 0.25
	hermes.autonomous_life.sit_max_sec = 0.30
	hermes.autonomous_life.move_speed = 3.5

	_assert(hermes.can_run_autonomous_life(), "Connected idle AIAgentNPC can run autonomous life")

	var started_walk := await _wait_cond(func() -> bool:
		return hermes.autonomous_life.state == MaidAutonomousLifeScript.State.WALKING
	, 90)
	_assert(started_walk, "Idle AIAgentNPC transitions to WALKING")
	_assert(hermes.autonomous_life.current_spot_id == "seat:Chair_Free", "AIAgentNPC skipped occupied Chair_Occupied and chose Chair_Free (got %s)" % hermes.autonomous_life.current_spot_id)
	_assert(MaidAutonomousLifeScript.is_spot_reserved("seat:Chair_Free", "other"), "Chosen seat is reserved while walking")
	_assert(hermes.operational_status == "idle" and not hermes.is_busy, "AIAgentNPC operational_status stays honestly idle while walking")

	var started_sit := await _wait_cond(func() -> bool:
		return hermes.autonomous_life.state == MaidAutonomousLifeScript.State.SITTING
	, 160)
	_assert(started_sit, "AIAgentNPC reaches Chair_Free and transitions to SITTING")

	var expected_seat_pos := seat_free.global_transform * Vector3(0.0, 0.16, 0.0)
	var expected_approach_pos := seat_free.global_transform * Vector3(0.0, 0.0, 0.75)
	_assert(hermes.global_position.distance_to(expected_seat_pos) < 0.05, "Sitting places AIAgentNPC at exact transformed seat_world (%s vs %s)" % [str(hermes.global_position), str(expected_seat_pos)])
	_assert(hermes.autonomous_life.is_seated(), "is_seated() is true while sitting")
	_assert(hermes.facing == "east", "Sitting aligns facing with rotated seat front_world (got %s)" % hermes.facing)
	_assert(hermes.behavioral_state == "sitting", "Sitting plays sitting behavioral animation")
	_assert(hermes.operational_status == "idle" and not hermes.is_busy, "Sitting never fakes operational_status or is_busy")

	# Wait until sitting dwell completes -> should return to approach_world and release reservation
	var stood_up := await _wait_cond(func() -> bool:
		return hermes.autonomous_life.state == MaidAutonomousLifeScript.State.IDLE and not hermes.autonomous_life.is_seated()
	, 120)
	_assert(stood_up, "AIAgentNPC finishes sitting dwell and returns to IDLE")
	_assert(hermes.global_position.distance_to(expected_approach_pos) < 0.10, "Standing up restores position cleanly to approach_world (%s vs %s)" % [str(hermes.global_position), str(expected_approach_pos)])
	_assert(not MaidAutonomousLifeScript.is_spot_reserved("seat:Chair_Free"), "Seat reservation released after standing up")

	# ------------------------------------------------------------------
	# 3. Priority Interruption: working / user_interacting / world_action
	# ------------------------------------------------------------------
	# Wait until Hermes walks and sits again (add second free chair so she doesn't fail the no-repeat check)
	var seat_free_2 := _make_seat_node(world, "Chair_Free_2", Vector3(-1.5, 0.5, 3.0), 180.0, Vector3(0.0, 0.0, 1.0))
	var sat_again := await _wait_cond(func() -> bool:
		return hermes.autonomous_life.state == MaidAutonomousLifeScript.State.SITTING
	, 180)
	_assert(sat_again, "AIAgentNPC sits on Chair_Free_2")
	var chair2_approach := seat_free_2.global_transform * Vector3(0.0, 0.0, 0.75)

	# Interrupt with real operational state "working"
	hermes.set_operational_state("working", "backend_event", false)
	_assert(hermes.autonomous_life.state == MaidAutonomousLifeScript.State.YIELDED, "set_operational_state('working') immediately yields autonomy")
	_assert(not hermes.autonomous_life.is_seated(), "Yielding stands Maid up from chair immediately")
	_assert(hermes.global_position.distance_to(chair2_approach) < 0.10, "Yielding from chair restores standing approach_world")
	_assert(not MaidAutonomousLifeScript.is_spot_reserved("seat:Chair_Free_2"), "Yielding releases chair reservation")
	_assert(hermes.current_anim_id == "working", "Yielding preserves real 'working' animation (%s)" % hermes.current_anim_id)

	await _step_physics(10)
	_assert(hermes.autonomous_life.state == MaidAutonomousLifeScript.State.YIELDED and hermes.current_anim_id == "working", "Autonomy stays yielded while working")

	# Return to idle -> resumes autonomy
	hermes.set_operational_state("idle", "backend_event", false)
	var resumed := await _wait_cond(func() -> bool:
		return hermes.autonomous_life.state != MaidAutonomousLifeScript.State.YIELDED
	, 30)
	_assert(resumed, "Returning to idle resumes autonomous life")

	# User interaction priority
	hermes.set_user_interacting(true)
	_assert(hermes.autonomous_life.state == MaidAutonomousLifeScript.State.YIELDED, "set_user_interacting(true) immediately yields autonomy")
	hermes.set_user_interacting(false)
	await _step_physics(2)
	_assert(hermes.can_run_autonomous_life(), "set_user_interacting(false) re-enables autonomy eligibility")

	# World action priority
	hermes.active_world_action = {"actionId": "act_1", "actionType": "move_to_room"}
	hermes.autonomous_life.enforce_priority()
	_assert(hermes.autonomous_life.state == MaidAutonomousLifeScript.State.YIELDED, "active_world_action immediately yields autonomy")
	hermes.active_world_action.clear()

	# ------------------------------------------------------------------
	# 4. Multi-maid conflict prevention + SessionBotNPC integration
	# ------------------------------------------------------------------
	# Clear Chair_Free_2 so only Chair_Free is available? No, test BOTH with 2 seats AND with 1 seat!
	var bot := SessionBotScript.new()
	bot.setup(_make_session_view("s_bot1", "claude", "idle", true, 100))
	bot.backend_online = true
	bot.position = Vector3(0.5, 0.5, 1.5)
	world.add_child(bot)
	await _step_physics(2)

	bot.autonomous_life.allow_room_strolls = false
	bot.autonomous_life.allow_pois = false
	bot.autonomous_life.idle_min_sec = 0.04
	bot.autonomous_life.idle_max_sec = 0.06
	bot.autonomous_life.sit_min_sec = 0.5
	bot.autonomous_life.sit_max_sec = 0.6
	bot.autonomous_life.move_speed = 3.5

	# Reset Hermes away from both seats so both Maids compete cleanly
	hermes.autonomous_life.yield_control()
	hermes.position = Vector3(0.0, 0.5, -2.5)
	hermes.autonomous_life._last_spot_id = ""
	bot.autonomous_life._last_spot_id = ""
	bot.autonomous_life._enter_idle_state(0.04)

	var both_active := await _wait_cond(func() -> bool:
		return hermes.autonomous_life.current_spot_id != "" and bot.autonomous_life.current_spot_id != ""
	, 120)
	_assert(both_active, "Both AIAgentNPC and SessionBotNPC pick autonomous spots")
	_assert(hermes.autonomous_life.current_spot_id != bot.autonomous_life.current_spot_id, "Two Maids never reserve the same seat simultaneously (%s vs %s)" % [hermes.autonomous_life.current_spot_id, bot.autonomous_life.current_spot_id])

	# Wait for bot to sit, then interrupt via SessionBotNPC apply_session('thinking')
	var bot_sat := await _wait_cond(func() -> bool:
		return bot.autonomous_life.state == MaidAutonomousLifeScript.State.SITTING
	, 180)
	_assert(bot_sat, "SessionBotNPC reaches seat and sits")
	_assert(bot.visual_state == "idle", "SessionBotNPC visual_state stays honestly 'idle' while sitting")

	bot.apply_session(_make_session_view("s_bot1", "claude", "thinking", true, 200))
	_assert(bot.autonomous_life.state == MaidAutonomousLifeScript.State.YIELDED, "SessionBotNPC apply_session('thinking') immediately yields autonomy")
	_assert(not bot.autonomous_life.is_seated(), "SessionBotNPC stands up cleanly when interrupted by thinking")
	_assert(bot.visual_state == "thinking" and bot.current_anim_id == "thinking", "SessionBotNPC plays real 'thinking' animation")

	# Disconnected SessionBotNPC stays yielded
	bot.apply_session(_make_session_view("s_bot1", "claude", "disconnected", false, 300))
	await _step_physics(6)
	_assert(bot.autonomous_life.state == MaidAutonomousLifeScript.State.YIELDED, "Disconnected SessionBotNPC stays YIELDED")

	# ------------------------------------------------------------------
	# 5. Honest POI interactions (reading/drinking/idle) & BotNPCManager pause
	# ------------------------------------------------------------------
	seat_free.queue_free()
	seat_free_2.queue_free()
	seat_occ.queue_free()
	hermes.autonomous_life_enabled = false
	hermes.autonomous_life.enforce_priority()
	await process_frame

	var poi_shelf := WorldInteractable.new()
	poi_shelf.name = "Info_LibraryArchive"
	poi_shelf.interact_kind = "storage"
	poi_shelf.position = Vector3(-16.0, 0.5, -2.0) # inside MansionPlan library
	world.add_child(poi_shelf)

	var bot2 := SessionBotScript.new()
	bot2.setup(_make_session_view("s_bot2", "codex", "idle", true, 100))
	bot2.backend_online = true
	bot2.position = Vector3(-15.5, 0.5, -0.5)
	world.add_child(bot2)
	await _step_physics(2)

	bot2.autonomous_life.allow_room_strolls = false
	bot2.autonomous_life.allow_pois = true
	bot2.autonomous_life.idle_min_sec = 0.04
	bot2.autonomous_life.idle_max_sec = 0.06
	bot2.autonomous_life.interact_min_sec = 0.3
	bot2.autonomous_life.interact_max_sec = 0.4
	bot2.autonomous_life.move_speed = 4.0
	bot2.autonomous_life._enter_idle_state(0.04)

	var poi_interacted := await _wait_cond(func() -> bool:
		return bot2.autonomous_life.state == MaidAutonomousLifeScript.State.INTERACTING
	, 160)
	_assert(poi_interacted, "SessionBotNPC walks to library POI and enters INTERACTING")
	_assert(bot2.behavioral_state == "reading", "Library POI triggers honest 'reading' animation (got %s)" % bot2.behavioral_state)
	_assert(bot2.visual_state == "idle", "POI interaction never fakes visual_state (got %s)" % bot2.visual_state)

	# WorldInteractable sitting anchor fallback when mansion_seats is empty
	poi_shelf.queue_free()
	await process_frame
	var anchor_chair := WorldInteractable.new()
	anchor_chair.name = "Anchor_TestFallbackChair"
	anchor_chair.interact_kind = "anchor"
	anchor_chair.anchor_animation = "sitting"
	anchor_chair.anchor_facing = "south"
	anchor_chair.anchor_local_offset = Vector3(0.0, 0.16, 0.0)
	anchor_chair.position = Vector3(-14.0, 0.5, -0.5)
	world.add_child(anchor_chair)
	await process_frame

	bot2.autonomous_life.allow_pois = false
	bot2.autonomous_life.sit_min_sec = 0.2
	bot2.autonomous_life.sit_max_sec = 0.3
	bot2.autonomous_life._last_spot_id = ""
	bot2.autonomous_life._enter_idle_state(0.04)

	var fallback_sat := await _wait_cond(func() -> bool:
		return bot2.autonomous_life.state == MaidAutonomousLifeScript.State.SITTING
	, 160)
	_assert(fallback_sat, "Fallback WorldInteractable sitting anchor works when mansion_seats is empty")

	# BotNPCManager.set_autonomous_life_paused
	var mgr := BotManagerScript.new()
	mgr.poll_enabled = false
	mgr.backend_online = true
	root.add_child(mgr)
	mgr.setup(world)
	mgr.sync_sessions([_make_session_view("s_mgr_bot", "antigravity", "idle", true, 500)])
	await _step_physics(2)
	var mbot := mgr.get_bot("s_mgr_bot")
	_assert(mbot != null and mbot.autonomous_life_enabled, "BotNPCManager spawns bot with autonomous_life_enabled=true")
	mgr.set_autonomous_life_paused(true)
	_assert(not mbot.autonomous_life_enabled and mbot.autonomous_life.state == MaidAutonomousLifeScript.State.YIELDED, "BotNPCManager.set_autonomous_life_paused(true) pauses and yields bots")
	mgr.set_autonomous_life_paused(false)
	_assert(mbot.autonomous_life_enabled, "BotNPCManager.set_autonomous_life_paused(false) re-enables bots")
	mgr.clear_bots()
	mgr.queue_free()

	# ------------------------------------------------------------------
	# 6. Multi-floor waypoint routing (MansionPlan.STAIRS & porches) + Clara reservation sharing
	# ------------------------------------------------------------------
	var nav_life := MaidAutonomousLifeScript.new()
	var wp_up := nav_life._build_waypoints(Vector3(0.0, 0.5, 5.0), Vector3(-16.0, 4.5, -2.5), RID(), false)
	_assert(wp_up.size() >= 3 and wp_up[wp_up.size() - 1].y >= 4.4, "Multi-floor route 0->1 uses GrandStair waypoints (count=%d)" % wp_up.size())
	var wp_cellar := nav_life._build_waypoints(Vector3(-8.0, 0.5, -2.0), Vector3(-15.0, -3.5, -2.0), RID(), false)
	_assert(wp_cellar.size() >= 4 and wp_cellar[wp_cellar.size() - 1].y <= -3.4, "Multi-floor route 0->-1 uses CellarStair waypoints (count=%d)" % wp_cellar.size())
	var wp_garden := nav_life._build_waypoints(Vector3(0.0, 0.0, 18.0), Vector3(0.0, 0.5, 7.5), RID(), false)
	_assert(wp_garden.size() >= 2 and is_equal_approx(wp_garden[wp_garden.size() - 1].y, 0.5), "Ground->Floor 0 route crosses porch transition cleanly (count=%d)" % wp_garden.size())
	nav_life.free()

	# Clara (AmbientSimNPC) respects shared seat reservations
	var clara_seat := _make_seat_node(world, "Clara_SharedChair", Vector3(-7.0, 0.5, 0.2), 0.0, Vector3(0.0, 0.0, 1.0))
	MaidAutonomousLifeScript.reserve_spot("seat:Clara_SharedChair", "other_maid")
	var clara := AmbientSimNPC.new()
	clara.position = Vector3(0.0, 0.5, 1.8)
	world.add_child(clara)
	await _step_physics(2)
	_assert(MaidAutonomousLifeScript.is_spot_reserved("seat:Clara_SharedChair", "clara_sim") and clara._wp_index != 0, "Clara skips seat already reserved by AI Maid (wp_index=%d)" % clara._wp_index)
	MaidAutonomousLifeScript.release_owner_spots("other_maid")
	clara.queue_free()
	clara_seat.queue_free()

	world.queue_free()
	MaidAutonomousLifeScript.clear_all_reservations()
	await process_frame

	if _fails > 0:
		print("MAID AUTONOMOUS LIFE TESTS FAILED (%d failures, %d passes)" % [_fails, _passes])
		quit(1)
		return
	print("ALL MAID AUTONOMOUS LIFE TESTS PASSED (%d/%d)" % [_passes, _passes])
	quit(0)
