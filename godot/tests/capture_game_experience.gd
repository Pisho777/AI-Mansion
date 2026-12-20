extends SceneTree

## GAME-EXP evidence: the world with the new controls and HUD, at several resolutions.
## World with no menus, NPCs working (one with a tool), the [F] proximity prompt next to
## an agent and next to an object, camera after Q and after E, the F1 help card and the
## upper floor. Session bots are fed directly (no bridge), as in capture_visual_ui.gd.
## Needs a real window (not --headless). Keep it off screen with a temporary
## godot/override.cfg (no_focus, borderless, far-away position) and delete it after.
## Run: Godot_v4.7.2-stable_win64_console.exe --path godot -s res://tests/capture_game_experience.gd
##      -- --out=<dir> [--res=1280x720,1920x1080]

const GraphicsSettingsScript := preload("res://scripts/settings/graphics_settings.gd")

var out_dir := OS.get_environment("TEMP").path_join("aim-game-exp-shots")
var resolutions: PackedStringArray = ["1280x720", "1600x900", "1920x1080", "2560x1440"]


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
		elif arg.begins_with("--res="):
			resolutions = arg.trim_prefix("--res=").split(",", false)
	call_deferred("_run")


func _wait(sec: float) -> void:
	await create_timer(sec).timeout


func _capture(name: String) -> void:
	await process_frame
	await process_frame
	await RenderingServer.frame_post_draw
	var img := root.get_texture().get_image()
	var path := out_dir.path_join("%s.png" % name)
	img.save_png(path)
	print("CAPTURE ", path, " ", img.get_size())


func _offscreen() -> void:
	if DisplayServer.get_name() != "headless":
		DisplayServer.window_set_position(Vector2i(-20000, -20000))


func _key(keycode: int) -> InputEventKey:
	var ev := InputEventKey.new()
	ev.keycode = keycode as Key
	ev.physical_keycode = keycode as Key
	ev.pressed = true
	return ev


func _view(sid: String, cid: String, cname: String, status: String, tool: Variant = null) -> Dictionary:
	return {
		"sessionId": sid, "characterId": cid, "characterName": cname, "agentId": cid,
		"agentProfileId": null, "providerId": "prov_" + cid, "providerKind": cid,
		"modelId": "", "title": "Sessão de %s" % cname, "operationalStatus": status,
		"activeTool": tool, "connected": true, "running": status != "idle",
		"lastError": null, "lastMessageAt": 1000, "updatedAt": 1000,
	}


func _nearest_object(main: Node, from: Vector3) -> Node3D:
	var best: Node3D = null
	var best_d := INF
	for n in main.get_tree().get_nodes_in_group("interactables"):
		if not (n is Node3D) or not (n as Node3D).is_visible_in_tree():
			continue
		if n.has_method("is_ai_agent") and n.call("is_ai_agent"):
			continue
		if n is CharacterBody3D:
			continue
		if absf((n as Node3D).global_position.y - from.y) > 1.2:
			continue
		if n.has_method("is_interaction_possible") and not n.call("is_interaction_possible"):
			continue
		var d := (n as Node3D).global_position.distance_to(from)
		if d < best_d:
			best_d = d
			best = n
	return best


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	var main := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	_offscreen()
	main.load_environment("continuous_estate", Vector3(0.0, 0.0, 10.0), false)
	await process_frame
	main.set("day_night_cycle_enabled", false)
	main.set("time_of_day_hours", 15.0)
	main.call("_apply_day_night_lighting")

	var gfx: GraphicsSettingsScript = main.graphics_settings
	var master: Node3D = main.get("master")
	var hermes: Node3D = main.get("hermes")
	var cam_rig = main.get("cam_rig")
	var bots = main.get("bot_manager")
	bots.set("poll_enabled", false)
	bots.call("sync_sessions", [
		_view("cap_claude", "claude", "Claude", "working", "Write"),
		_view("cap_codex", "codex", "Codex", "thinking"),
	])
	bots.call("_on_backend_connection_changed", true, "")
	await process_frame
	var base := Vector3(0.0, 0.0, 14.0)
	var claude: Node3D = bots.call("get_bot", "cap_claude")
	var codex: Node3D = bots.call("get_bot", "cap_codex")

	for res in resolutions:
		gfx.render_style = GraphicsSettingsScript.RENDER_STYLE_NATIVE
		gfx.display_mode = GraphicsSettingsScript.DISPLAY_MODE_WINDOWED
		gfx.resolution_preset = res
		main.apply_graphics_settings(true, false)
		_offscreen()
		await _wait(0.6)

		master.set_physics_process(true)
		master.global_position = base
		hermes.global_position = base + Vector3(3.2, 0.0, 1.2)
		if claude != null:
			claude.global_position = base + Vector3(1.6, 0.0, 2.6)
			claude.set_physics_process(false)
		if codex != null:
			codex.global_position = base + Vector3(-1.8, 0.0, 2.2)
			codex.set_physics_process(false)
		cam_rig.set_yaw_step(0, true)
		cam_rig.set_mode_by_name("free", false)
		cam_rig.focus_world_point(base + Vector3(0.0, 0.0, -2.0), 9.0)
		await _wait(1.2)
		await _capture("%s-01-mundo-sem-menus" % res)

		# NPCs working: close on Claude (tool) and Codex (thinking).
		if claude != null:
			cam_rig.focus_world_point(claude.global_position, 4.5)
			await _wait(0.9)
			await _capture("%s-02-npc-trabalhando-ferramenta" % res)

		# [F] next to an agent.
		master.global_position = hermes.global_position + Vector3(-1.0, 0.0, 0.2)
		cam_rig.focus_world_point(master.global_position, 5.5)
		await _wait(1.0)
		await _capture("%s-07-indicador-F-agente" % res)

		# [F] next to an object.
		var obj := _nearest_object(main, base)
		if obj != null:
			var to_obj := obj.global_position - base
			to_obj.y = 0.0
			var off := (-to_obj.normalized() * 0.9) if to_obj.length() > 0.01 else Vector3(0.9, 0.0, 0.0)
			master.global_position = Vector3(obj.global_position.x, master.global_position.y, obj.global_position.z) + off
			cam_rig.focus_world_point(master.global_position, 5.5)
			await _wait(1.0)
			print("OBJECT ", obj.name, " at ", obj.global_position)
			await _capture("%s-08-indicador-F-objeto" % res)

		# Camera after Q and after E (same framing, opposite steps).
		master.global_position = base
		cam_rig.input_enabled = true
		cam_rig.set_yaw_step(0, true)
		cam_rig.focus_world_point(base + Vector3(0.0, 0.0, -2.0), 9.0)
		await _wait(0.6)
		cam_rig._unhandled_input(_key(KEY_Q))
		await _wait(1.2)
		await _capture("%s-09-camera-Q" % res)
		cam_rig.set_yaw_step(0, true)
		await _wait(0.4)
		cam_rig._unhandled_input(_key(KEY_E))
		await _wait(1.2)
		await _capture("%s-10-camera-E" % res)
		cam_rig.set_yaw_step(0, true)

		# F1 help card.
		main.call("toggle_controls_help")
		await _wait(0.5)
		await _capture("%s-16-ajuda-F1" % res)
		main.call("toggle_controls_help")

		# Upper floor (manual storey through the floor selector path).
		var walls = main.get("smart_walls")
		if walls != null:
			walls.set_floor_auto_mode(false)
			walls.step_manual_storey(1)
			main.call("_sync_camera_focus_y_for_floor_mode")
			main.call("_sync_floor_selector_hud")
			cam_rig.focus_world_point(Vector3(0.0, 4.0, 0.0), 12.0)
			await _wait(1.2)
			await _capture("%s-14-outro-andar" % res)
			walls.step_manual_storey(-1)
			walls.set_floor_auto_mode(true)
			main.call("_sync_floor_selector_hud")
	quit(0)
