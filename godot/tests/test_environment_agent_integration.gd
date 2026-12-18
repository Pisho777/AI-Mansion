extends SceneTree

## End-to-end integration test verifying:
## 1) MansionEnvironmentContext semantic representation (floors, rooms, doors, stairs, objects, workstations, occupancy)
## 2) Builder structural edits updating geometry -> collisions -> navmesh -> semantic context -> EventBus/Bridge events
## 3) Backend-validated agent world actions (move_to_room, sit_on_object) driving real 3D physical navigation
## 4) Rejection of incompatible targets and physically blocked paths after construction edits.

var _failures: Array[String] = []
var _main: Node = null

func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		printerr("FAIL: %s" % msg)
	else:
		print("PASS: %s" % msg)

func _init() -> void:
	call_deferred("_run_tests")

func _pump_frames(count: int = 4) -> void:
	for _i in range(count):
		await process_frame

func _wait_until(cond_fn: Callable, timeout_sec: float = 12.0) -> bool:
	var start := Time.get_ticks_msec()
	while (Time.get_ticks_msec() - start) / 1000.0 < timeout_sec:
		await physics_frame
		await process_frame
		if cond_fn.call():
			return true
	return false

func _http_call(client: Node, method: HTTPClient.Method, path: String, body: Dictionary = {}) -> Dictionary:
	var req := HTTPRequest.new()
	req.timeout = 10.0
	client.add_child(req)
	var token: String = str(client.get("_token"))
	var base_url: String = str(client.get("http_base_url"))
	var headers := PackedStringArray([
		"Authorization: Bearer %s" % token,
		"Content-Type: application/json",
	])
	var json_body := "" if method == HTTPClient.METHOD_GET else JSON.stringify(body)
	var holder := {"done": false, "status": 0, "data": {}}
	req.request_completed.connect(func(_res: int, code: int, _hdrs: PackedStringArray, raw: PackedByteArray) -> void:
		holder["status"] = code
		var txt := raw.get_string_from_utf8()
		var parsed: Variant = JSON.parse_string(txt)
		holder["data"] = parsed if parsed is Dictionary else {}
		holder["done"] = true
	, CONNECT_ONE_SHOT)
	req.request(base_url + path, headers, method, json_body)
	await _wait_until(func() -> bool:
		return bool(holder["done"])
	, 8.0)
	req.queue_free()
	return holder

func _run_tests() -> void:
	var scene := load("res://scenes/main.tscn") as PackedScene
	_assert(scene != null, "Loaded res://scenes/main.tscn")
	if scene == null:
		quit(1)
		return

	_main = scene.instantiate()
	_main.set("_persist_state_enabled", false)
	_main.set("_persist_graphics_enabled", false)
	root.add_child(_main)
	await _pump_frames(6)

	var client: Node = _main.backend_client
	var hermes: AIAgentNPC = _main.hermes
	var bworld: BuilderWorld = _main.builder_world
	var bctrl: BuilderController = _main.builder_controller
	var floor_mgr: FloorManager = _main.floor_manager
	var env_ctx: Node = _main.environment_context
	_assert(client != null and hermes != null and bworld != null and env_ctx != null, "All Builder + Backend + Environment systems instantiated")

	var connected_ok := await _wait_until(func() -> bool:
		return bool(client.is_backend_connected) and not client.last_snapshot.is_empty()
	, 10.0)
	_assert(connected_ok, "BackendClient connected via WebSocket to LocalBridgeServer")
	_assert(hermes.operational_status == "idle", "Hermes starts connected and idle")

	bworld.clear_all()
	await _pump_frames(3)
	hermes.move_speed = 6.0

	# 1. Bake initial navmesh synchronously and confirm semantic snapshot syncs to backend
	var emitted_events: Array[String] = []
	env_ctx.connect("environment_event_emitted", func(ev_type: String, _payload: Dictionary) -> void:
		emitted_events.append(ev_type)
	)
	env_ctx.call("force_refresh_and_rebake", true)
	await _wait_until(func() -> bool:
		return bool(env_ctx.call("is_nav_synced"))
	, 4.0)
	var snap0: Dictionary = env_ctx.call("build_snapshot")
	_assert(int(snap0.get("revision", 0)) >= 1, "Environment context revision initialized (%d)" % int(snap0.get("revision", 0)))
	_assert((snap0.get("rooms", []) as Array).size() >= 9, "Semantic snapshot includes all base Estate rooms")
	_assert((snap0.get("workstations", []) as Array).size() >= 1, "Semantic snapshot detects workstations (Anchor_TechDesk)")
	_assert(bool((snap0.get("navigation", {}) as Dictionary).get("map_ready", false)), "NavigationMesh bake marked map_ready")

	await _pump_frames(6)
	var env_get := await _http_call(client, HTTPClient.METHOD_GET, "/v1/environment")
	_assert(int(env_get["status"]) == 200 and bool((env_get["data"] as Dictionary).get("available", false)), "Backend GET /v1/environment synced over WebSocket")

	# 2. Construct new enclosed Builder room + door + dining_chair + void + switch floors
	bctrl.set_builder_active(true)
	floor_mgr.set_floor_view_mode(BuilderConstants.FloorViewMode.FLOOR_1_ONLY)
	floor_mgr.set_floor_view_mode(BuilderConstants.FloorViewMode.FLOOR_0_ONLY)

	# VIS-C: the builder room stands on the west lawn of the front garden.
	var w1 := BuilderCommandStack.AddWallCommand.new(0, Vector3(-16.0, 0.0, 16.0), Vector3(-12.0, 0.0, 16.0))
	var w2 := BuilderCommandStack.AddWallCommand.new(0, Vector3(-12.0, 0.0, 16.0), Vector3(-12.0, 0.0, 20.0))
	var w3 := BuilderCommandStack.AddWallCommand.new(0, Vector3(-12.0, 0.0, 20.0), Vector3(-16.0, 0.0, 20.0))
	var w4 := BuilderCommandStack.AddWallCommand.new(0, Vector3(-16.0, 0.0, 20.0), Vector3(-16.0, 0.0, 16.0))
	for cmd in [w1, w2, w3, w4]:
		bctrl.command_stack.execute_command(cmd, bworld)

	var door_cmd := BuilderCommandStack.AddOpeningCommand.new(w1.wall_id, {
		"kind": "door",
		"asset_id": "door_frame_classic",
		"offset": 2.0,
		"width": 1.4,
		"height": 2.2,
		"sill_y": 0.0,
	})
	bctrl.command_stack.execute_command(door_cmd, bworld)

	var chair_cmd := BuilderCommandStack.PlaceObjectCommand.new({
		"asset_id": "dining_chair",
		"floor": 0,
		"position": [-4.0, 0.0, 17.0],
		"rotation_deg": 0.0,
	})
	bctrl.command_stack.execute_command(chair_cmd, bworld)
	var chair_id: String = chair_cmd.object_id

	bctrl.set_builder_active(false)
	env_ctx.call("force_refresh_and_rebake", true)
	await _wait_until(func() -> bool:
		return bool(env_ctx.call("is_nav_synced"))
	, 4.0)
	var snap_after_build: Dictionary = env_ctx.call("build_snapshot")
	await _pump_frames(4)

	_assert(emitted_events.has("environment.wall.created"), "Emitted environment.wall.created event")
	_assert(emitted_events.has("environment.door.created"), "Emitted environment.door.created event")
	_assert(emitted_events.has("environment.room.created"), "Detected enclosed walls & emitted environment.room.created event")
	_assert(emitted_events.has("environment.object.placed"), "Emitted environment.object.placed event")
	_assert(emitted_events.has("environment.navigation.updated"), "Emitted environment.navigation.updated after rebake")

	var rooms_after: Array = snap_after_build.get("rooms", [])
	var has_builder_room := false
	for r in rooms_after:
		if str((r as Dictionary).get("source", "")) == "builder":
			has_builder_room = true
			break
	_assert(has_builder_room, "Semantic snapshot exposes newly constructed Builder room")

	var env_get2 := await _http_call(client, HTTPClient.METHOD_GET, "/v1/environment")
	var remote_ctx: Dictionary = (env_get2["data"] as Dictionary).get("context", {})
	_assert(int(remote_ctx.get("revision", 0)) == int(snap_after_build.get("revision", -1)), "Backend environment revision matches Godot post-build snapshot")

	# 3. Validated World Action A: move_to_room 'library' (cross-wing via stairs)
	hermes.global_position = Vector3(4.5, 0.5, 2.5)
	await _pump_frames(2)
	var act_lib_res := await _http_call(client, HTTPClient.METHOD_POST, "/v1/world/actions", {
		"characterId": "hermes",
		"actionType": "move_to_room",
		"targetId": "library",
		"requestedBy": "master",
		"reason": "Consultar biblioteca",
	})
	_assert(int(act_lib_res["status"]) == 202, "POST /v1/world/actions move_to_room library accepted (HTTP %d: %s)" % [int(act_lib_res["status"]), JSON.stringify(act_lib_res["data"])])
	var act_lib_id: String = str(((act_lib_res["data"] as Dictionary).get("action", {}) as Dictionary).get("actionId", ""))

	var lib_done := {"status": "", "reason": ""}
	var on_lib_finish := func(aid: String, st: String, det: Dictionary) -> void:
		if aid == act_lib_id:
			lib_done["status"] = st
			lib_done["reason"] = str(det.get("reason", ""))
	hermes.world_action_finished.connect(on_lib_finish)

	var arrived_lib := false
	if int(act_lib_res["status"]) == 202:
		arrived_lib = await _wait_until(func() -> bool:
			return lib_done["status"] != ""
		, 12.0)
	_assert(arrived_lib and lib_done["status"] == "completed", "Hermes physically navigated across wings to Library (%s / %s at %s)" % [lib_done["status"], lib_done["reason"], str(hermes.global_position)])
	_assert(hermes.current_room_id == "library" and hermes.global_position.x < -12.0, "Hermes physical 3D position verified inside Library")

	# 4. Validated World Action B: sit_on_object on Builder dining_chair (Floor 1 -> Floor 0 descent)
	var act_chair_res := await _http_call(client, HTTPClient.METHOD_POST, "/v1/world/actions", {
		"characterId": "hermes",
		"actionType": "sit_on_object",
		"targetId": chair_id,
		"requestedBy": "agent",
	})
	_assert(int(act_chair_res["status"]) == 202, "POST /v1/world/actions sit_on_object dining_chair accepted (HTTP %d: %s)" % [int(act_chair_res["status"]), JSON.stringify(act_chair_res["data"])])
	var act_chair_id: String = str(((act_chair_res["data"] as Dictionary).get("action", {}) as Dictionary).get("actionId", ""))

	var chair_done := {"status": "", "reason": ""}
	var on_chair_finish := func(aid: String, st: String, det: Dictionary) -> void:
		if aid == act_chair_id:
			chair_done["status"] = st
			chair_done["reason"] = str(det.get("reason", ""))
	hermes.world_action_finished.connect(on_chair_finish)

	var arrived_chair := false
	if int(act_chair_res["status"]) == 202:
		arrived_chair = await _wait_until(func() -> bool:
			return chair_done["status"] != ""
		, 14.0)
	_assert(arrived_chair and chair_done["status"] == "completed", "Hermes physically descended staircase and walked to Builder dining_chair (%s / %s at %s)" % [chair_done["status"], chair_done["reason"], str(hermes.global_position)])
	_assert(hermes.current_floor == 0 and hermes.global_position.distance_to(Vector3(-4.0, 0.0, 17.0)) < 1.5, "Hermes seated physically near Floor 0 dining_chair")
	_assert(str(env_ctx.call("get_object_occupant", chair_id)) == "hermes", "Environment occupancy records Hermes sitting on dining_chair")

	await _pump_frames(6)
	var actions_list := await _http_call(client, HTTPClient.METHOD_GET, "/v1/world/actions?characterId=hermes")
	var chair_rec_completed := false
	for raw_a in (actions_list["data"] as Dictionary).get("actions", []):
		var ad := raw_a as Dictionary
		if str(ad.get("actionId", "")) == act_chair_id and str(ad.get("status", "")) == "completed":
			chair_rec_completed = true
			break
	_assert(chair_rec_completed, "Backend persists completed status for dining_chair world action")

	# 5. Incompatible target validation
	var bad_sit_res := await _http_call(client, HTTPClient.METHOD_POST, "/v1/world/actions", {
		"characterId": "hermes",
		"actionType": "sit_on_object",
		"targetId": "Anchor_Piano",
	})
	_assert(int(bad_sit_res["status"]) == 400, "Backend rejects sit_on_object on non-seat Anchor_Piano (HTTP 400)")

	# 6. Physical blocking validation: seal both Nova Mansão Library openings
	# (archway to grand_hall at (-8.0, -7.0) and door to pet_lounge at (-16.0, -2.0)) -> rebake -> reject!
	bworld.create_wall_data("seal_library_wall", 0, Vector3(-17.4, 0.5, -2.0), Vector3(-14.6, 0.5, -2.0))
	bworld.create_wall_data("seal_library_arch", 0, Vector3(-8.0, 0.5, -8.6), Vector3(-8.0, 0.5, -5.4))
	for seal_id in ["seal_library_wall", "seal_library_arch"]:
		var wnode := bworld._wall_nodes.get(seal_id, null) as Node3D
		if wnode != null:
			wnode.position.y = 0.5
	await physics_frame
	await physics_frame
	env_ctx.call("force_refresh_and_rebake", true)
	await _wait_until(func() -> bool:
		return bool(env_ctx.call("is_nav_synced"))
	, 4.0)
	var sealed_rev: int = int(env_ctx.get("revision"))
	for _sync_try in range(15):
		await _pump_frames(3)
		var chk := await _http_call(client, HTTPClient.METHOD_GET, "/v1/environment")
		var c: Dictionary = (chk["data"] as Dictionary).get("context", {})
		if int(c.get("revision", -1)) >= sealed_rev:
			break

	var lib_room: Dictionary = env_ctx.call("get_room", "library")
	_assert(not bool(lib_room.get("accessible", true)), "Sealed Library detected as inaccessible after construction rebake")

	var blocked_http := await _http_call(client, HTTPClient.METHOD_POST, "/v1/world/actions", {
		"characterId": "hermes",
		"actionType": "move_to_room",
		"targetId": "library",
	})
	_assert(int(blocked_http["status"]) == 409, "Backend rejects move_to_room to sealed Library (HTTP %d: %s)" % [int(blocked_http["status"]), JSON.stringify(blocked_http["data"])])

	var direct_blocked: Dictionary = hermes.execute_world_action({
		"actionId": "local_sealed_check",
		"actionType": "move_to_room",
		"targetId": "library",
	})
	_assert(not bool(direct_blocked.get("accepted", true)) and str(direct_blocked.get("status", "")) == "rejected", "AIAgentNPC locally rejects move when path is physically blocked")

	bworld.clear_all()
	if _main != null:
		_main.queue_free()
	await _pump_frames(3)

	if _failures.size() > 0:
		printerr("ENVIRONMENT AGENT INTEGRATION TESTS FAILED (%d failures)" % _failures.size())
		quit(1)
	else:
		print("ALL ENVIRONMENT AGENT INTEGRATION TESTS PASSED!")
		quit(0)
