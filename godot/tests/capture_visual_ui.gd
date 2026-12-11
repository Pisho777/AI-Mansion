extends SceneTree

## VIS-UI evidence: the same framings before and after the visual/UI polish.
## Wide garden with the five characters at 15 h and 21.5 h, medium, close, a frame
## taken while the camera zooms and follows (floating label drift), the lot signs and
## the contextual interaction prompt.
## Run: Godot_v4.7.2-stable_win64_console.exe --path godot -s res://tests/capture_visual_ui.gd
##      -- --out=<dir> --graphics-config=<json with resolution_preset 1600x900>

var out_dir := "user://visual_ui_captures"


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
	call_deferred("_run")


func _wait(sec: float) -> void:
	await create_timer(sec).timeout


func _capture(name: String) -> void:
	await process_frame
	await process_frame
	var img := root.get_texture().get_image()
	var path := out_dir.path_join("%s.png" % name)
	img.save_png(path)
	print("CAPTURE ", path, " ", img.get_size())


func _view(sid: String, cid: String, cname: String, status: String) -> Dictionary:
	return {
		"sessionId": sid, "characterId": cid, "characterName": cname, "agentId": cid,
		"agentProfileId": null, "providerId": "prov_" + cid, "providerKind": cid,
		"modelId": "", "title": "Sessão de %s" % cname, "operationalStatus": status,
		"activeTool": null, "connected": true, "running": status != "idle",
		"lastError": null, "lastMessageAt": 1000, "updatedAt": 1000,
	}


## A lawn spot with grass all around (radius r), searched in front of the house.
func _lawn_spot(grass: GrassField, r: float) -> Vector3:
	for z in range(20, 34):
		for x in range(-14, 15, 2):
			var ok := true
			for a in range(8):
				var p := Vector2(x, z) + Vector2.RIGHT.rotated(TAU * a / 8.0) * r
				if not grass.mask.allows_grass(p.x, p.y):
					ok = false
					break
			if ok and grass.mask.allows_grass(x, z):
				return Vector3(x, grass.mask.soil_at(x, z), z)
	return Vector3(0.0, 0.0, 22.0)


func _stats(label: String) -> void:
	var fps := 0.0
	for i in 30:
		await _wait(0.1)
		fps += Engine.get_frames_per_second()
	print("STATS view=%s fps=%.1f draw_calls=%d primitives=%d" % [label, fps / 30.0,
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME)])


func _set_hour(main: Node, h: float) -> void:
	main.set("time_of_day_hours", h)
	main.call("_apply_day_night_lighting")


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	var main := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	main.load_environment("continuous_estate", Vector3(0.0, 0.0, 20.0), false)
	await process_frame
	main.set("day_night_cycle_enabled", false)
	_set_hour(main, 15.0)
	await _wait(0.8)

	var grass := main.get("grass_field") as GrassField
	var master: Node3D = main.get("master")
	var hermes: Node3D = main.get("hermes")
	var cam_rig = main.get("cam_rig")
	var bots = main.get("bot_manager")
	bots.set("poll_enabled", false)
	bots.call("sync_sessions", [
		_view("cap_claude", "claude", "Claude", "thinking"),
		_view("cap_antigravity", "antigravity", "Antigravity", "researching"),
		_view("cap_codex", "codex", "Codex", "idle"),
	])
	bots.call("_on_backend_connection_changed", true, "")
	await process_frame
	var base := _lawn_spot(grass, 2.4)
	master.global_position = base
	hermes.global_position = base + Vector3(1.8, 0.0, 1.0)
	var claude: Node3D = bots.call("get_bot", "cap_claude")
	var antigravity: Node3D = bots.call("get_bot", "cap_antigravity")
	var codex: Node3D = bots.call("get_bot", "cap_codex")
	claude.global_position = base + Vector3(1.4, 0.0, -1.0)
	antigravity.global_position = base + Vector3(-1.2, 0.0, -1.2)
	codex.global_position = base + Vector3(-0.8, 0.0, 1.5)
	for ch in [master, hermes, claude, antigravity, codex]:
		ch.set_physics_process(false)
		ch.play_named_animation("idle_south", true)
	print("VISUI base=%s" % str(base))

	# 1-2. Wide garden at 15 h and 21.5 h.
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(base + Vector3(0.0, 0.0, -7.0), 20.0)
	await _wait(1.5)
	await _capture("ui-01-amplo-15h")
	await _stats("wide_15h")
	_set_hour(main, 21.5)
	await _wait(1.2)
	await _capture("ui-02-amplo-21_5h")
	await _stats("wide_21_5h")

	# 3. Medium group at 15 h.
	_set_hour(main, 15.0)
	cam_rig.focus_world_point(base, 7.0)
	await _wait(1.0)
	await _capture("ui-03-medio-15h")

	# 4-5. Close with states, day and night.
	hermes.play_named_animation("working", true)
	claude.play_named_animation("thinking", true)
	antigravity.play_named_animation("using_tools", true)
	codex.play_named_animation("reading", true)
	master.play_named_animation("waving", true)
	cam_rig.focus_world_point(base, 4.5)
	await _wait(1.0)
	await _capture("ui-04-perto-15h")
	_set_hour(main, 21.5)
	await _wait(1.0)
	await _capture("ui-05-perto-21_5h")
	_set_hour(main, 15.0)

	# 6. Camera zooming out while following the Master: labels must stay on the heads.
	cam_rig.set_mode_by_name("follow", false)
	cam_rig.set_ortho_size(6.0)
	await _wait(0.8)
	cam_rig.set("_target_ortho_size", 16.0)
	master.global_position = base + Vector3(3.0, 0.0, 0.0)
	await process_frame
	await process_frame
	await process_frame
	await _capture("ui-06-zoom-em-movimento")
	master.global_position = base
	cam_rig.set_mode_by_name("free", false)

	# 7. Lot signs ("LOTE DISPONÍVEL") at the architectural zoom.
	var lot_sign := Vector3(-20.0, 0.0, 30.0)
	var best_d := INF
	for n in main.get_tree().get_nodes_in_group("interactables"):
		if n is EstateLotSign and (n as Node3D).is_visible_in_tree():
			var d := (n as Node3D).global_position.distance_to(base)
			if d < best_d:
				best_d = d
				lot_sign = (n as Node3D).global_position
	cam_rig.focus_world_point(lot_sign + Vector3(2.0, 0.0, -1.0), 11.0)
	await _wait(1.0)
	await _capture("ui-07-placas-lote")

	# 8. Contextual prompt next to Hermes.
	master.set_physics_process(true)
	master.global_position = hermes.global_position + Vector3(-0.9, 0.0, 0.0)
	cam_rig.focus_world_point(master.global_position, 5.5)
	await _wait(1.0)
	await _capture("ui-08-prompt-hermes")
	quit(0)
