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
		# Hermes may walk past the chair just then: the bot gives it up and may try it again.
		if bot.autonomous_life.state == MaidAutonomousLifeScript.State.IDLE:
			bot.autonomous_life._last_spot_id = ""
		return bot.autonomous_life.state == MaidAutonomousLifeScript.State.SITTING
	, 360)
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
	var wp_up := nav_life._build_waypoints(Vector3(0.0, 0.5, 5.0), Vector3(-16.0, 4.5, -7.0), RID(), false)
	_assert(wp_up.size() >= 3 and wp_up[wp_up.size() - 1].y >= 4.4, "Multi-floor route 0->1 uses GrandStair waypoints (count=%d)" % wp_up.size())
	var wp_cellar := nav_life._build_waypoints(Vector3(-8.0, 0.5, 3.0), Vector3(-6.0, -3.5, 2.5), RID(), false)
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

	# ------------------------------------------------------------------
	# 7. Chair Collision Safety & Table/Wall Escape (Dining Room Reproduction)
	# ------------------------------------------------------------------
	var dining_world := Node3D.new()
	dining_world.name = "DiningSafetyWorld"
	world.add_child(dining_world)

	# Simulate DiningChair_N_1 at (9.5, 0.5, 6.45) facing South (+Z) into BanquetTable at (9.5, 0.5, 7.5),
	# flanked by neighboring DiningChair_N_0 (x=8.3) and DiningChair_N_2 (x=10.7), with legacy
	# local_approach_offset pointing INTO the table to verify fallback & stand-up safety.
	var add_box_col := func(p: Node3D, bname: String, pos: Vector3, sz: Vector3) -> StaticBody3D:
		var sb := StaticBody3D.new()
		sb.name = bname
		sb.position = pos
		var cs := CollisionShape3D.new()
		var bx := BoxShape3D.new()
		bx.size = sz
		cs.shape = bx
		sb.add_child(cs)
		p.add_child(sb)
		return sb

	add_box_col.call(dining_world, "MockBanquetTable", Vector3(9.5, 0.9, 7.5), Vector3(3.4, 0.8, 1.3))
	add_box_col.call(dining_world, "MockNeighborChair_W", Vector3(8.3, 1.0, 6.45), Vector3(0.5, 1.0, 0.5))
	add_box_col.call(dining_world, "MockNeighborChair_E", Vector3(10.7, 1.0, 6.45), Vector3(0.5, 1.0, 0.5))

	var dining_chair := Node3D.new()
	dining_chair.name = "DiningChair_Mock"
	dining_chair.position = Vector3(9.5, 0.5, 6.45)
	dining_chair.add_to_group(MaidAutonomousLifeScript.SEAT_GROUP)
	dining_chair.set_meta("seat_info", {
		"id": "DiningChair_Mock",
		"kind": "chair",
		"local_seat_offset": Vector3(0.0, 0.16, 0.0),
		"local_approach_offset": Vector3(0.0, 0.0, 0.75), # Intentionally inside table to prove safety!
		"local_front": Vector3(0.0, 0.0, 1.0),
	})
	dining_world.add_child(dining_chair)
	var dining_chair_col: StaticBody3D = add_box_col.call(dining_chair, "Col", Vector3(0.0, 0.5, 0.0), Vector3(0.5, 1.0, 0.5))

	await _step_physics(3)

	hermes.autonomous_life_enabled = true
	hermes.is_backend_connected = true
	hermes.is_agent_connected = true
	hermes.set_operational_state("idle", "test", false)
	hermes.autonomous_life.yield_control()
	hermes.global_position = Vector3(9.5, 0.5, 4.4)
	hermes.autonomous_life._last_spot_id = ""
	hermes.autonomous_life.allow_room_strolls = false
	hermes.autonomous_life.allow_pois = false
	hermes.autonomous_life.idle_min_sec = 0.04
	hermes.autonomous_life.idle_max_sec = 0.06
	hermes.autonomous_life.sit_min_sec = 0.20
	hermes.autonomous_life.sit_max_sec = 0.25
	hermes.autonomous_life.move_speed = 3.2
	hermes.autonomous_life._enter_idle_state(0.04)

	var dining_sat := await _wait_cond(func() -> bool:
		return hermes.autonomous_life.state == MaidAutonomousLifeScript.State.SITTING
	, 160)
	_assert(dining_sat, "Dining chair test: Maid avoids table collider and sits on DiningChair_Mock")
	_assert(hermes.autonomous_life._sit_approach_world.z < dining_chair.global_position.z - 0.5, "Dining chair test: chosen approach stands behind chair clear of table (z=%.2f)" % hermes.autonomous_life._sit_approach_world.z)
	_assert(hermes.autonomous_life.is_stand_point_physically_clear(hermes.autonomous_life._sit_approach_world), "Dining chair test: chosen approach is physically clear in 3D space")
	_assert(dining_chair_col in hermes.get_collision_exceptions(), "Dining chair test: chair collider exempted while seated")

	# Wait for Maid to stand up naturally and then walk cleanly away without snagging on chair
	var dining_stood := await _wait_cond(func() -> bool:
		return hermes.autonomous_life.state == MaidAutonomousLifeScript.State.IDLE and not hermes.autonomous_life.is_seated()
	, 120)
	_assert(dining_stood, "Dining chair test: Maid stands up after dwell")
	_assert(hermes.global_position.z < dining_chair.global_position.z - 0.5 and hermes.autonomous_life.is_stand_point_physically_clear(hermes.global_position), "Dining chair test: stand-up leaves Maid clear of chair & table colliders (pos=%s)" % str(hermes.global_position))

	# Simulate dynamic blocker placed on the original approach spot while Maid is seated
	hermes.autonomous_life._last_spot_id = ""
	hermes.autonomous_life.sit_min_sec = 0.6
	hermes.autonomous_life.sit_max_sec = 0.7
	hermes.autonomous_life._enter_idle_state(0.04)
	var dining_sat_2 := await _wait_cond(func() -> bool:
		return hermes.autonomous_life.state == MaidAutonomousLifeScript.State.SITTING
	, 160)
	_assert(dining_sat_2, "Dynamic blocker test: Maid sits cleanly on DiningChair_Mock")
	var blocked_approach := hermes.autonomous_life._sit_approach_world
	var blocker: StaticBody3D = add_box_col.call(dining_world, "DynamicBlocker", Vector3(blocked_approach.x, 1.0, blocked_approach.z), Vector3(1.1, 1.2, 0.9))
	await _step_physics(2)
	hermes.set_operational_state("working", "dynamic_block_interrupt", false)
	_assert(not hermes.autonomous_life.is_seated(), "Dynamic blocker test: Maid stands up cleanly on operational interrupt")
	_assert(hermes.global_position.distance_to(blocked_approach) > 0.35 and hermes.autonomous_life.is_stand_point_physically_clear(hermes.global_position), "Dynamic blocker test: stand-up chooses alternate clear exit instead of clipping blocker (pos=%s vs blocked=%s)" % [str(hermes.global_position), str(blocked_approach)])
	_assert(dining_chair_col in hermes.get_collision_exceptions(), "Dynamic blocker test: post-stand exception active briefly after standing up")
	# Physically walk >1.5m away using move_and_slide to verify no snagging and exception auto-cleanup
	hermes.set_operational_state("idle", "walk_away", false)
	for _f in range(45):
		hermes.velocity = Vector3(0.0, 0.0, -3.5)
		hermes.move_and_slide()
		await physics_frame
	_assert(hermes.global_position.distance_to(dining_chair.global_position) > 1.5, "Dynamic blocker test: Maid physically walks >1.5m clear of chair without getting stuck (dist=%.2f)" % hermes.global_position.distance_to(dining_chair.global_position))
	_assert(not (dining_chair_col in hermes.get_collision_exceptions()), "Dynamic blocker test: post-stand chair exception automatically clears after leaving radius")
	blocker.queue_free()

	# Boxed-in chair (walled on all 4 sides) must be skipped by _collect_seat_candidates
	var boxed_chair := Node3D.new()
	boxed_chair.name = "BoxedChair"
	boxed_chair.position = Vector3(3.0, 0.5, 4.0)
	boxed_chair.add_to_group(MaidAutonomousLifeScript.SEAT_GROUP)
	boxed_chair.set_meta("seat_info", {
		"id": "BoxedChair",
		"kind": "chair",
		"local_seat_offset": Vector3(0.0, 0.16, 0.0),
		"local_approach_offset": Vector3(0.0, 0.0, -0.85),
		"local_front": Vector3(0.0, 0.0, 1.0),
	})
	dining_world.add_child(boxed_chair)
	add_box_col.call(boxed_chair, "Col", Vector3(0.0, 0.5, 0.0), Vector3(0.5, 1.0, 0.5))
	add_box_col.call(dining_world, "BoxWallN", Vector3(3.0, 1.0, 3.0), Vector3(3.0, 1.2, 0.8))
	add_box_col.call(dining_world, "BoxWallS", Vector3(3.0, 1.0, 5.0), Vector3(3.0, 1.2, 0.8))
	add_box_col.call(dining_world, "BoxWallW", Vector3(2.0, 1.0, 4.0), Vector3(0.8, 1.2, 3.0))
	add_box_col.call(dining_world, "BoxWallE", Vector3(4.0, 1.0, 4.0), Vector3(0.8, 1.2, 3.0))
	await _step_physics(2)
	# PERF-001: seats are listed cheaply and resolved (stand point, escape path, clearance)
	# only when tried, so a boxed-in chair may be listed but must never be started.
	var boxed_life: MaidAutonomousLife = hermes.autonomous_life
	var boxed_cands := boxed_life._collect_seat_candidates()
	var boxed_started := false
	var boxed_nav := boxed_life._get_navigation_map()
	for bc in boxed_cands:
		if str((bc as Dictionary).get("spot_id", "")) == "seat:BoxedChair":
			boxed_life._seat_resolves_this_pass = 0
			# Same exclusion rule the eager collection used: the safe stand point fails.
			var bd := bc as Dictionary
			var boxed_res: Dictionary = boxed_life.resolve_safe_seat_stand_point(bd["seat_world"], float(bd["floor_y"]), bd["front_world"], str(bd["seat_kind"]), bd["preferred_approach"], boxed_nav, boxed_nav.is_valid(), false)
			_assert(not bool(boxed_res.get("ok", false)), "Boxed-in chair has no safe stand point")
			boxed_started = boxed_life._try_start_activity(bc, boxed_nav, boxed_nav.is_valid())
			boxed_life.yield_control()
	_assert(not boxed_started, "Completely boxed-in chair is never started as an autonomous seat")
	dining_world.queue_free()

	world.queue_free()
	MaidAutonomousLifeScript.clear_all_reservations()
	await _step_physics(2)

	# ------------------------------------------------------------------
	# 8. Real MansionEstate Audit: All Table Chairs Have Clear & Navigable Exits
	# ------------------------------------------------------------------
	var estate_root := Node3D.new()
	estate_root.name = "AuditEstateRoot"
	root.add_child(estate_root)
	var estate := MansionEnvironmentBuilder.build_continuous_estate(null)
	estate_root.add_child(estate)
	await process_frame
	await physics_frame
	await physics_frame
	var audit_nav := estate.get_node("NavigationRegion3D") as NavigationRegion3D
	var audit_guard := 0
	while audit_nav.is_baking() and audit_guard < 600:
		# Real time: the bake runs on a worker thread and headless frames take no time at all.
		OS.delay_msec(10)
		await process_frame
		audit_guard += 1
	audit_nav.bake_navigation_mesh(false)
	await _step_physics(4)
	var audit_nav_map := audit_nav.get_navigation_map()
	# The map picks up a new bake on a worker thread; until then every query answers (0, 0, 0).
	for _i in range(300):
		if NavigationServer3D.map_get_closest_point(audit_nav_map, Vector3(0.0, 0.5, 2.0)) != Vector3.ZERO:
			break
		OS.delay_msec(5)
		await physics_frame

	var audit_bot := AIAgentScript.new()
	audit_bot.agent_id = "audit"
	audit_bot.position = Vector3(0.0, 0.5, 2.0)
	estate_root.add_child(audit_bot)
	await _step_physics(2)

	var checked_chairs := 0
	for raw_s in get_nodes_in_group(MaidAutonomousLifeScript.SEAT_GROUP):
		if not (raw_s is Node3D):
			continue
		var s := raw_s as Node3D
		if not s.has_meta("seat_info"):
			continue
		var info := s.get_meta("seat_info") as Dictionary
		if str(info.get("kind", "")) != "chair":
			continue
		checked_chairs += 1
		var local_seat: Vector3 = info.get("local_seat_offset", Vector3(0.0, 0.16, 0.0))
		var local_front: Vector3 = info.get("local_front", Vector3(0.0, 0.0, 1.0))
		var local_app: Vector3 = info.get("local_approach_offset", -local_front * 0.85)
		var seat_w := s.global_transform * local_seat
		var pref_w := s.global_transform * local_app
		var front_w := (s.global_transform.basis * local_front)
		front_w.y = 0.0
		front_w = front_w.normalized() if front_w.length_squared() > 0.0001 else Vector3(0.0, 0.0, 1.0)
		var res := audit_bot.autonomous_life.resolve_safe_seat_stand_point(
			seat_w,
			s.global_position.y,
			front_w,
			"chair",
			pref_w,
			audit_nav_map,
			true,
			true
		)
		_assert(
			bool(res.get("ok", false)) and audit_bot.autonomous_life.is_stand_point_physically_clear(res["pos"]),
			"Real MansionEstate chair '%s' has verified physics+navmesh stand point (%s)" % [s.name, str(res.get("pos", "none"))]
		)
	_assert(checked_chairs >= 12, "Audited all table chairs in real MansionEstate (%d)" % checked_chairs)
	estate_root.queue_free()
	MaidAutonomousLifeScript.clear_all_reservations()
	await process_frame

	if _fails > 0:
		print("MAID AUTONOMOUS LIFE TESTS FAILED (%d failures, %d passes)" % [_fails, _passes])
		quit(1)
		return
	print("ALL MAID AUTONOMOUS LIFE TESTS PASSED (%d/%d)" % [_passes, _passes])
	quit(0)
