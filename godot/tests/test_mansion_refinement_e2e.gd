extends SceneTree

## End-to-end integration test for AI MANSION Refinement (A1-D3) inside main.tscn.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_mansion_refinement_e2e.gd

const FloorSelectorHUD := preload("res://scripts/world/floor_selector_hud.gd")
const FootstepController := preload("res://scripts/audio/footstep_controller.gd")

var _failed: int = 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		print("PASS: %s" % msg)
	else:
		push_error("FAIL: %s" % msg)
		_failed += 1


func _init() -> void:
	call_deferred("_run_tests")


func _run_tests() -> void:
	var packed := load("res://scenes/main.tscn") as PackedScene
	var main_node := packed.instantiate()
	main_node.set("_persist_state_enabled", false)
	main_node.set("_persist_graphics_enabled", false)
	root.add_child(main_node)
	for _i in range(6):
		await physics_frame
		await process_frame

	var cam_rig: IsometricCameraRig = main_node.get("cam_rig")
	var smart_walls: SmartWallSystem = main_node.get("smart_walls")
	var floor_hud: FloorSelectorHUD = main_node.get("floor_selector_hud")
	var footstep_ctrl: FootstepController = main_node.get("footstep_controller")
	var bot_mgr: BotNPCManager = main_node.get("bot_manager")
	var master: MasterPlayer = main_node.get("master")
	var hermes: AIAgentNPC = main_node.get("hermes")
	var conv_panel: ConversationPanel = main_node.get("conversation_panel")
	var lot_world: EstateLotWorld = main_node.get("lot_world")

	_assert(floor_hud != null and floor_hud.visible, "main.tscn mounts visible FloorSelectorHUD")
	_assert(footstep_ctrl != null, "main.tscn initializes FootstepController")
	_assert(lot_world != null and lot_world.builder_world != null, "EstateLotWorld receives builder_world obstacle source")

	# 1. Floor selector Auto/Manual without moving Master
	master.global_position = Vector3(0.0, WorldLevels.storey_elevation(0), 2.0)
	master.velocity = Vector3.ZERO
	cam_rig.snap_to_target()
	main_node.call("_update_smart_walls", true)
	await process_frame
	var master_pos_before: Vector3 = master.global_position
	floor_hud.floor_step_requested.emit(1)
	await process_frame
	_assert(not smart_walls.is_floor_auto_mode() and smart_walls.get_displayed_storey() == 1, "Floor HUD switches to 2nd floor manual mode")
	_assert(master.global_position.distance_to(master_pos_before) < 0.05, "Manual floor switch never moves Master physically")
	floor_hud.floor_step_requested.emit(-2)
	await process_frame
	_assert(smart_walls.get_displayed_storey() == -1, "Floor HUD steps down to basement (-1) manual mode")
	_assert(master.global_position.distance_to(master_pos_before) < 0.05, "Basement manual switch never moves Master physically")
	floor_hud.auto_mode_toggled.emit(true)
	await process_frame
	_assert(smart_walls.is_floor_auto_mode() and smart_walls.get_displayed_storey() == 0, "Floor HUD returns cleanly to Auto mode and tracks Master floor")

	# 2. Camera rotation 4x90 deg in main.tscn
	var initial_yaw := cam_rig.get_yaw_step()
	floor_hud.rotate_camera_requested.emit(1)
	_assert(cam_rig.get_yaw_step() == posmod(initial_yaw + 1, 4), "Floor HUD rotates camera +90 deg")
	cam_rig.set_yaw_step(0, true)

	# 3. Footstep surface resolution triggered through master signal
	var wood_pos := Vector3(-15.0, WorldLevels.storey_elevation(0), -7.0) # Library walnut_parquet
	var stone_pos := Vector3(0.0, WorldLevels.storey_elevation(0), 2.0)   # Grand Hall calacatta_oro
	var grass_pos := Vector3(-18.0, 0.0, 18.0)                            # West South Lawn
	var mask: GroundCoverMask = main_node.get("grass_field").mask
	_assert(FootstepController.detect_surface(wood_pos, mask) == "wood", "Library floor detects wood footsteps")
	_assert(FootstepController.detect_surface(stone_pos, mask) == "stone", "Grand Hall floor detects stone footsteps")
	_assert(FootstepController.detect_surface(grass_pos, mask) == "grass", "Outer lawn detects grass footsteps")
	master.footstep_triggered.emit(wood_pos, false)
	_assert(str(footstep_ctrl.last_played_info.get("surface", "")) == "wood", "master.footstep_triggered plays surface-aware audio")

	# 4. World clock live preference sync (Electron -> Godot)
	main_node.call("_on_backend_preferences_loaded", {
		"worldTime": {"mode": "realtime", "speed": "fast"}
	})
	var wc: WorldClock = main_node.get("world_clock")
	_assert(wc.mode == WorldClock.MODE_REALTIME, "Preferences live-switch WorldClock to realtime")
	main_node.call("_on_backend_preferences_loaded", {
		"worldTime": {"mode": "game", "speed": "normal"}
	})
	_assert(wc.mode == WorldClock.MODE_GAME, "Preferences live-switch WorldClock back to game mode without restart")

	# 5. Locate & Teleport by real sessionId / agentId (even with shared character model!)
	bot_mgr.poll_enabled = false
	bot_mgr.sync_sessions([
		{
			"sessionId": "sess_alpha",
			"characterId": "claude",
			"characterName": "SharedMaid",
			"agentId": "agent_alpha",
			"agentProfileId": "agent_alpha",
			"providerKind": "claude_code",
			"operationalStatus": "idle",
			"connected": true,
			"updatedAt": 100,
		},
		{
			"sessionId": "sess_beta",
			"characterId": "claude",
			"characterName": "SharedMaid",
			"agentId": "agent_beta",
			"agentProfileId": "agent_beta",
			"providerKind": "claude_code",
			"operationalStatus": "idle",
			"connected": true,
			"updatedAt": 101,
		},
	])
	await process_frame
	var bot_alpha := bot_mgr.get_bot("sess_alpha")
	var bot_beta := bot_mgr.get_bot("sess_beta")
	_assert(bot_alpha != null and bot_beta != null, "Both same-model agents spawned cleanly")
	bot_alpha.global_position = Vector3(-9.0, WorldLevels.storey_elevation(0), -4.0)
	bot_beta.global_position = Vector3(15.0, WorldLevels.storey_elevation(1), -8.5)
	await physics_frame

	# Focus by agentId on Beta (2nd floor)
	var focus_res: Dictionary = main_node.call("locate_agent_in_world", {
		"sessionId": "sess_beta",
		"characterId": "claude",
		"agentId": "agent_beta",
		"mode": "focus",
	})
	_assert(bool(focus_res.get("ok", false)) and focus_res.get("target_name", "") == bot_beta.name, "Focus resolves exact bot by sessionId/agentId despite shared model")
	_assert(smart_walls.get_displayed_storey() == 1, "Focus automatically shows target's 2nd floor")

	# Teleport Master to Alpha (1st floor)
	var tp_res: Dictionary = main_node.call("locate_agent_in_world", {
		"sessionId": "sess_alpha",
		"characterId": "claude",
		"agentId": "agent_alpha",
		"mode": "teleport",
	})
	_assert(bool(tp_res.get("ok", false)), "Teleport resolves safe free position beside Alpha")
	var dist_to_alpha := Vector2(
		master.global_position.x - bot_alpha.global_position.x,
		master.global_position.z - bot_alpha.global_position.z
	).length()
	_assert(dist_to_alpha >= 0.70 and dist_to_alpha <= 2.8 and absf(master.global_position.y - bot_alpha.global_position.y) < 0.85, "Master lands safely near Alpha on same floor (d=%.2fm)" % dist_to_alpha)
	_assert(cam_rig.get_mode_name() == "follow" and smart_walls.is_floor_auto_mode(), "Teleport restores follow camera + auto floor tracking")

	# Unavailable / unknown session fails gracefully without false match
	var miss_res: Dictionary = main_node.call("locate_agent_in_world", {
		"sessionId": "sess_missing_999",
		"characterId": "claude",
		"mode": "teleport",
	})
	_assert(not bool(miss_res.get("ok", true)), "Locate refuses unknown sessionId instead of picking wrong same-model agent")

	# 6. Chat interaction pauses Maid autonomy cleanly
	hermes.set_operational_state("idle", "e2e", false)
	conv_panel.open_for_character("hermes")
	await process_frame
	_assert(hermes.is_user_interacting, "Opening ConversationPanel marks Hermes as interacting with user")
	conv_panel.close_panel()
	await process_frame
	_assert(not hermes.is_user_interacting, "Closing ConversationPanel releases Hermes user-interaction lock")

	main_node.queue_free()
	await process_frame
	if _failed == 0:
		print("ALL MANSION REFINEMENT E2E TESTS PASSED!")
	else:
		print("MANSION REFINEMENT E2E TESTS FAILED: %d" % _failed)
	quit(_failed)
