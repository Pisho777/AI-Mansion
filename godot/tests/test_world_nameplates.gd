extends SceneTree

## VIS-UI-01/02/03: floating nameplates sit on the heads in the frame being drawn,
## through the real screen <-> SubViewport mapping, with Portuguese states, zoom tiers,
## no overlaps, readable lot signs and contextual [F] prompts.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_world_nameplates.gd

var _failures: Array[String] = []
var _passes := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: " + msg)
	else:
		_failures.append(msg)
		push_error("FAIL: " + msg)


func _init() -> void:
	call_deferred("_run")


func _view(sid: String, cid: String, cname: String, status: String, connected: bool = true) -> Dictionary:
	return {
		"sessionId": sid, "characterId": cid, "characterName": cname, "agentId": cid,
		"agentProfileId": null, "providerId": "prov_" + cid, "providerKind": cid,
		"modelId": "", "title": "Sessão de %s" % cname, "operationalStatus": status,
		"activeTool": null, "connected": connected, "running": status != "idle",
		"lastError": null, "lastMessageAt": 1000, "updatedAt": 1000,
	}


func _anchor(plate: Control) -> Vector2:
	return plate.position + Vector2(plate.size.x * 0.5, plate.size.y + 4.0)


func _head(actor: Node3D) -> Vector3:
	return actor.global_position + Vector3(0.0, float(actor.call("visual_top_height")) + 0.05, 0.0)


func _run() -> void:
	# ------------------------------------------------------------ pure helpers
	_assert(AgentStatusText.label("disconnected") == "desconectado", "disconnected -> desconectado")
	_assert(AgentStatusText.label("waiting_approval") == "aguardando aprovação", "waiting_approval in Portuguese")
	_assert(AgentStatusText.label("researching") == "pesquisando", "researching -> pesquisando")
	_assert(AgentStatusText.color("error") != AgentStatusText.color("idle"), "error and idle dots differ")
	_assert(WorldNameplates.zoom_tier(5.0) == "detail" and WorldNameplates.zoom_tier(8.0) == "full", "close zoom shows the state")
	_assert(WorldNameplates.zoom_tier(14.0) == "name" and WorldNameplates.zoom_tier(23.0) == "hidden", "far zoom: name only, then nothing")
	_assert(WorldNameplates.zoom_alpha(20.0) > 0.0 and WorldNameplates.zoom_alpha(20.0) < 1.0, "names fade out between 18 and 22.5")
	var sp: Dictionary = load("res://scripts/main.gd").split_prompt("[F] Falar com Hermes · ocioso")
	_assert(sp["key"] == "F" and sp["text"] == "Falar com Hermes · ocioso", "prompt split into keycap and text")
	var sp2: Dictionary = load("res://scripts/main.gd").split_prompt("[F] / WASD: Levantar")
	_assert(sp2["key"] == "F" and str(sp2["text"]).begins_with("Levantar"), "stand-up prompt reads 'Levantar (ou WASD)'")

	# ------------------------------------------------------------ scene
	var main := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	main.load_environment("continuous_estate", Vector3(0.0, 0.0, 20.0), false)
	await process_frame
	main.set("day_night_cycle_enabled", false)
	var cam_rig := main.get("cam_rig") as IsometricCameraRig
	var master := main.get("master") as MasterPlayer
	var hermes := main.get("hermes") as AIAgentNPC
	var sub_vc := main.get("sub_vc") as SubViewportContainer
	var sub_vp := main.get("sub_viewport") as SubViewport
	var plates := main.get("nameplates") as WorldNameplates
	_assert(plates != null and plates.process_priority > cam_rig.process_priority, "Nameplates run after the camera rig")

	# A physical viewport bigger than the canvas (1600x900 window in the 1280x720 design):
	# the case where every tag drifted away from the screen centre.
	var canvas := sub_vc.get_parent_area_size()
	sub_vp.size = Vector2i(int(canvas.x * 1.25), int(canvas.y * 1.25))
	GraphicsSettings.fit_native_container(sub_vc, sub_vp)
	await process_frame
	var vc_rect := sub_vc.get_global_transform_with_canvas() * Rect2(Vector2.ZERO, sub_vc.size)
	_assert(vc_rect.position.distance_to(Vector2.ZERO) < 1.0 and vc_rect.size.distance_to(canvas) < 1.5,
		"Native container covers exactly the screen (%s for canvas %s)" % [str(vc_rect), str(canvas)])

	master.global_position = Vector3(2.0, 0.0, 26.0)
	hermes.global_position = Vector3(6.0, 0.0, 27.5)
	master.set_physics_process(false)
	hermes.set_physics_process(false)
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(0.0, 0.0, 24.0), 7.0)
	await process_frame
	await process_frame
	var cam := cam_rig.camera
	var off_center := _head(hermes)
	var vp_px := cam.unproject_position(off_center)
	var expected := vp_px * canvas / Vector2(sub_vp.size)
	var got := main.call("_project_to_hud", off_center) as Vector2
	_assert(got.distance_to(expected) < 1.0, "Off-centre head maps by canvas/viewport, not 1:1 (%s vs %s)" % [str(got), str(expected)])
	var builder_ctrl = main.get("builder_controller")
	if builder_ctrl != null:
		var back: Vector2 = builder_ctrl.call("_screen_to_subviewport", got)
		_assert(back.distance_to(vp_px) < 1.0, "Builder cursor mapping is the inverse of the label mapping")
	var hp := plates.get_plate(hermes)
	_assert(hp != null and hp.visible and _anchor(hp).distance_to(got) < 1.5, "Hermes plate sits on Hermes' head off-centre")
	var mp := plates.get_plate(master)
	_assert(mp != null and mp.visible and _anchor(mp).distance_to(main.call("_project_to_hud", _head(master))) < 1.5, "Master plate on the Master")

	# Zoom and follow in motion: every frame the plate matches this frame's camera.
	cam_rig.set_mode_by_name("follow", false)
	cam_rig.target_node = master
	cam_rig.set("_target_ortho_size", 15.0)
	var worst := 0.0
	for i in 8:
		master.global_position += Vector3(0.35, 0.0, 0.0)
		await process_frame
		var want := main.call("_project_to_hud", _head(master)) as Vector2
		if mp.visible:
			worst = maxf(worst, _anchor(mp).distance_to(want))
	_assert(cam_rig.ortho_size > 8.0, "The camera really zoomed during the check (%.2f)" % cam_rig.ortho_size)
	_assert(worst < 1.5, "While zooming and following, the plate uses the same frame's camera (worst %.2f px)" % worst)
	cam_rig.set_mode_by_name("free", false)

	# Portuguese states on Hermes (no more "Hermes (disconnected)").
	cam_rig.set_ortho_size(5.5)
	cam_rig.focus_world_point(hermes.global_position, 5.5)
	await process_frame
	var hinfo := hermes.get_nameplate_info()
	_assert(str(hinfo["name"]) == "Hermes" and str(hinfo["state_label"]) == "desconectado", "Hermes plate: name + 'desconectado' (%s)" % str(hinfo))
	_assert(hp.call("get_state_text") == "desconectado", "Hermes state line is drawn at close zoom")
	_assert(not str(hp.call("get_name_text")).contains("disconnected"), "No English state in the plate")

	# Session bots get the same plate (their Label3D is hidden).
	var bots = main.get("bot_manager")
	bots.set("poll_enabled", false)
	bots.call("sync_sessions", [_view("t_claude", "claude", "Claude", "thinking"), _view("t_codex", "codex", "Codex", "waiting_approval")])
	await process_frame
	var claude := bots.call("get_bot", "t_claude") as SessionBotNPC
	var codex := bots.call("get_bot", "t_codex") as SessionBotNPC
	_assert(claude != null and codex != null, "Two session bots spawned")
	claude.set_physics_process(false)
	codex.set_physics_process(false)
	bots.call("_on_backend_connection_changed", true, "")
	claude.global_position = hermes.global_position + Vector3(0.25, 0.0, 0.0)
	codex.global_position = hermes.global_position + Vector3(-0.25, 0.0, 0.1)
	await process_frame
	await process_frame
	_assert(not claude.nameplate.visible, "Session bot Label3D is hidden (the HUD plate replaces it)")
	var cp := plates.get_plate(claude)
	_assert(cp != null and cp.visible, "Session bot has a HUD plate")
	_assert(str(claude.get_nameplate_info()["state_label"]) == "pensando", "Bot plate state in Portuguese (%s)" % str(claude.get_nameplate_info()))
	_assert(str(codex.get_nameplate_info()["state_label"]) == "aguardando aprovação", "Waiting approval shown as 'aguardando aprovação'")
	var rects: Array[Rect2] = []
	for a in [hermes, claude, codex]:
		var p := plates.get_plate(a)
		if p != null and p.visible:
			rects.append(Rect2(p.position, p.size))
	var overlaps := 0
	for i in rects.size():
		for j in range(i + 1, rects.size()):
			if rects[i].intersects(rects[j]):
				overlaps += 1
	_assert(rects.size() == 3 and overlaps == 0, "Three agents on the same spot: plates stacked without overlap (%d plates, %d overlaps)" % [rects.size(), overlaps])

	# Zoom tiers on the real plates.
	cam_rig.set_ortho_size(14.0)
	await process_frame
	await process_frame
	_assert(hp.visible and hp.call("get_state_text") == "", "Mid zoom: name only")
	cam_rig.set_ortho_size(24.0)
	await process_frame
	await process_frame
	_assert(not hp.visible, "Very far: agent plates hidden")

	# Lot signs: HUD plate instead of the tiny Label3D.
	# The main map has no lots for sale (WORLD-MAP-01): put a sign up for this.
	var lots := main.get("lot_world") as EstateLotWorld
	lots.set("_preview_root", main.world_map)
	lots.call("_build_sign", main.lot_map.get_lot("lot_8_2"), {"a": Vector2(18, 20), "b": Vector2(24, 20), "outward": Vector2(0, 1)})
	var sign: EstateLotSign = null
	for n in get_nodes_in_group("interactables"):
		if n is EstateLotSign and (n as Node3D).is_visible_in_tree():
			sign = n
			break
	_assert(sign != null, "An available lot sign exists")
	if sign != null:
		var label3d := 0
		for c in sign.get_children():
			if c is Label3D:
				label3d += 1
		_assert(label3d == 0, "Lot sign has no Label3D anymore")
		cam_rig.focus_world_point(sign.global_position, 10.0)
		await process_frame
		await process_frame
		var spl := plates.get_plate(sign)
		_assert(spl != null and spl.visible and spl.call("get_state_text") == "LOTE DISPONÍVEL", "Lot sign plate reads LOTE DISPONÍVEL at mid zoom")
		_assert(spl != null and spl.get_combined_minimum_size().y >= 30.0, "Lot sign plate is readable (%.0f px tall)" % (spl.get_combined_minimum_size().y if spl != null else 0.0))

	# Contextual prompt fallback names the object.
	var dummy := StaticBody3D.new()
	dummy.name = "Anchor_GardenSwing2"
	_assert(MasterPlayer.interact_prompt_for(dummy) == "[F] Interagir com Garden Swing", "Fallback prompt names the object (%s)" % MasterPlayer.interact_prompt_for(dummy))
	dummy.free()
	_assert(claude.get_interact_prompt().begins_with("[F] Conversar com Claude"), "Bot prompt: Conversar com <nome>")

	# Prompt pill: keycap never covers the text, and the pill shrinks back for a shorter prompt.
	main._on_prompt_changed("[F] Conversar com Antigravity · pesquisando · Sessão de Antigravity")
	await process_frame
	var long_w: float = main.prompt_label.size.x
	main._on_prompt_changed("[F] Falar com Hermes · ocioso")
	await process_frame
	await process_frame
	var pl: Label = main.prompt_label
	var key: Label = main._prompt_keycap
	var text_left: float = pl.get_theme_stylebox("normal").content_margin_left
	_assert(key.visible and key.position.x + key.size.x + 4.0 <= text_left, "Keycap sits left of the prompt text (key ends %.0f, text starts %.0f)" % [key.position.x + key.size.x, text_left])
	_assert(pl.size.x < long_w and absf(pl.size.x - pl.get_minimum_size().x) < 1.0, "Prompt pill hugs the shorter text (%.0f -> %.0f)" % [long_w, pl.size.x])
	_assert(absf(pl.offset_left + pl.offset_right) < 1.0, "Prompt pill stays centered")
	_assert(pl.horizontal_alignment == HORIZONTAL_ALIGNMENT_LEFT, "Prompt text starts after the keycap padding (left-aligned in a hugging pill)")
	main._on_prompt_changed("")

	print("NAMEPLATES: %d passed, %d failed" % [_passes, _failures.size()])
	if _failures.is_empty():
		print("ALL WORLD NAMEPLATE TESTS PASSED!")
		quit(0)
	else:
		quit(1)
