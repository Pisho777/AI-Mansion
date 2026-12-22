extends SceneTree

## Seat teleport fallback: whoever should be sitting but cannot walk to the chair (blocked,
## no route, or a walk that never ends) is placed on it, and never on top of somebody else.
##
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_seat_teleport_fallback.gd

const MaidLife := preload("res://scripts/bots/maid_autonomous_life.gd")

var _passes := 0
var _fails := 0
var _mgr: BotNPCManager
var _client: MansionBackendClient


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


func _wait_until(cond: Callable, max_frames: int) -> bool:
	for i in range(max_frames):
		if bool(cond.call()):
			return true
		await physics_frame
	return bool(cond.call())


## Four walls around a point: physically impossible to walk out of.
func _cage(center: Vector3) -> Node3D:
	var cage := Node3D.new()
	root.add_child(cage)
	for d: Vector3 in [Vector3(1, 0, 0), Vector3(-1, 0, 0), Vector3(0, 0, 1), Vector3(0, 0, -1)]:
		var body := StaticBody3D.new()
		var shape := CollisionShape3D.new()
		var box := BoxShape3D.new()
		box.size = Vector3(0.2, 3.0, 1.6) if absf(d.x) > 0.5 else Vector3(1.6, 3.0, 0.2)
		shape.shape = box
		body.add_child(shape)
		cage.add_child(body)
		body.global_position = center + d * 0.6 + Vector3(0.0, 1.0, 0.0)
	return cage


func _entry(activity: String) -> Dictionary:
	return {
		"profileId": "prof_a", "sessionId": "s_a", "characterId": "codex", "characterName": "Lucas",
		"roleName": "Editor", "channelId": "chan_a", "channelName": "Canal A", "isCeo": false,
		"workstationId": "office_ws_01", "worldActivity": activity, "targetZoneType": "",
		"targetRoomHint": "", "waitingReason": "", "assignedFloor": 0, "modelId": "m",
		"connected": true, "updatedAt": 1000,
	}


func _is_on_ws01(bot: SessionBotNPC) -> bool:
	var ws := bot._find_assigned_workstation_node()
	return bot._work_seated and ws != null and bot.global_position.distance_to(ws.global_position) < 0.7


func _run() -> void:
	var main_node := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main_node.set("_persist_state_enabled", false)
	root.add_child(main_node)
	await process_frame
	main_node.call("load_environment", "continuous_estate", Vector3(102.0, 0.5, -12.0), false)
	await process_frame
	await physics_frame
	var estate := main_node.find_child("MansionEstate", true, false) as Node3D
	var nav := estate.get_node_or_null("NavigationRegion3D") as NavigationRegion3D
	var guard := 0
	# Real time: the bake runs on a worker thread and headless frames take no time at all.
	while guard < 600 and (nav.is_baking() or NavigationServer3D.map_get_closest_point(nav.get_navigation_map(), Vector3(0.0, 0.5, 2.0)) == Vector3.ZERO):
		OS.delay_msec(10)
		await physics_frame
		guard += 1

	_client = main_node.get("backend_client") as MansionBackendClient
	_mgr = main_node.get("bot_manager") as BotNPCManager
	_mgr.poll_enabled = false
	_mgr.backend_online = true
	_client._dispatch_envelope({
		"event_type": "office.presence_updated",
		"payload": {"officeRoster": [_entry("talking_to_master")], "activeProjects": []},
	})
	await process_frame
	var bot := _mgr.get_bot_by_profile("prof_a")
	_assert(bot != null, "Bot spawned")
	if bot == null:
		quit(1)
		return

	# 1. Physically blocked
	var start := Vector3(102.0, 0.5, -3.0)
	bot.global_position = start
	var cage := _cage(start)
	await physics_frame
	bot.apply_office_presence(_entry("executing_at_desk"), true)
	_assert(not bot._work_seated, "Blocked bot tries to walk first")
	await _wait_until(func() -> bool: return bot._work_seated, 420)
	_assert(_is_on_ws01(bot), "Blocked bot is teleported to its own desk chair")
	bot.apply_office_presence(_entry("talking_to_master"), true)
	_assert(not bot._work_seated and bot.global_position.distance_to(start) > 1.0, "Standing up does not send it back to where it was stuck")
	cage.queue_free()
	await physics_frame

	# 2. No route at all
	bot.global_position = start
	bot.apply_office_presence(_entry("executing_at_desk"), true)
	bot._work_waypoints.clear()
	bot._seat_teleport_in = SessionBotNPC.SEAT_RETRY_SEC
	await _wait_until(func() -> bool: return bot._work_seated, 300)
	_assert(_is_on_ws01(bot), "Bot without a route is teleported to its chair")
	bot.apply_office_presence(_entry("talking_to_master"), true)

	# 3. Walk that never ends (keeps moving, never arrives)
	bot.global_position = start
	bot.apply_office_presence(_entry("executing_at_desk"), true)
	_assert(bot._mover.time_left() > 5.0 and bot._mover.time_left() < 120.0, "Walk gets a finite time budget (%.1f s)" % bot._mover.time_left())
	bot._mover._time_left = 0.05
	await _wait_until(func() -> bool: return bot._work_seated, 30)
	_assert(_is_on_ws01(bot), "Walk over its time budget ends on the chair")
	bot.apply_office_presence(_entry("talking_to_master"), true)

	# 4. Chair taken: wait, then sit once it is free
	var squatter := Node3D.new()
	root.add_child(squatter)
	squatter.add_to_group("ai_agents")
	squatter.global_position = bot._find_assigned_workstation_node().global_position
	bot.global_position = start
	cage = _cage(start)
	await physics_frame
	bot.apply_office_presence(_entry("executing_at_desk"), true)
	await _wait_until(func() -> bool: return bot._work_seated, 420)
	_assert(not bot._work_seated, "Never teleported onto an occupied chair")
	squatter.remove_from_group("ai_agents")
	squatter.queue_free()
	await _wait_until(func() -> bool: return bot._work_seated, 240)
	_assert(_is_on_ws01(bot), "Sits as soon as the chair is free")
	bot.apply_office_presence(_entry("leisure_free"), true)
	cage.queue_free()
	await physics_frame

	# 5. Maid walking to a chair on her own
	var life := bot.autonomous_life
	var seat := bot._find_workstation_node_by_id("office_ws_05")
	var seat_w := seat.global_transform * Vector3(0.0, 0.16, 0.0)
	bot.global_position = start
	cage = _cage(start)
	await physics_frame
	life._enter_idle_state(5.0)
	var started := life._try_start_activity({
		"type": "sit", "spot_id": "seat:test_ws_05", "seat_world": seat_w,
		"approach_world": seat_w + Vector3(0.0, 0.0, 0.85), "front_world": Vector3(0.0, 0.0, 1.0),
		"target_pos": seat_w + Vector3(0.0, 0.0, 0.85), "seat_node": seat, "seat_kind": "chair",
		"floor_y": seat.global_position.y,
	}, RID(), false)
	_assert(started, "Maid starts walking to a chair")
	await _wait_until(func() -> bool: return life.is_seated(), 600)
	_assert(life.is_seated() and bot.global_position.distance_to(seat_w) < 0.2, "Blocked Maid is teleported to the chair she chose")
	cage.queue_free()

	MaidLife.release_owner_spots(bot.character_id)
	_mgr.clear_bots()
	main_node.queue_free()
	await process_frame
	print("\n--- SEAT TELEPORT TESTS SUMMARY: %d passed, %d failed ---" % [_passes, _fails])
	quit(_fails)
