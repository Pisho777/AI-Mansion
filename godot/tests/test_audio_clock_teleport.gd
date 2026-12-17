extends SceneTree

## Unit & integration tests for Agent D (D1 Clock Sync, D2 FootstepController, D3 Chat Locate/Teleport).
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_audio_clock_teleport.gd

const FootstepController := preload("res://scripts/audio/footstep_controller.gd")

var _failures: Array[String] = []


func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)


func _init() -> void:
	call_deferred("_run_tests")


func _wait(seconds: float) -> void:
	var end := Time.get_ticks_msec() + int(seconds * 1000.0)
	while Time.get_ticks_msec() < end:
		await process_frame


func _room_pos(room_id: String, storey: int = 0) -> Vector3:
	var r := MansionPlan.get_room(room_id)
	var c := MansionPlan.room_center(r)
	return Vector3(c.x, WorldLevels.storey_elevation(storey), c.y)


func _run_tests() -> void:
	await _test_clock_sync_and_settings()
	await _test_footstep_controller()
	await _test_conversation_locate_and_backend()

	if _failures.is_empty():
		print("ALL AUDIO CLOCK TELEPORT TESTS PASSED!")
		quit(0)
	else:
		print("AUDIO CLOCK TELEPORT TESTS FAILED: %d" % _failures.size())
		quit(1)


func _test_clock_sync_and_settings() -> void:
	var clock := WorldClock.new()
	clock.configure("game", "normal", 16.5)
	_assert(absf(clock.hours - 16.5) < 0.001, "WorldClock starts at configured game hour (16.5)")

	clock.set_mode("realtime")
	_assert(clock.mode == WorldClock.MODE_REALTIME, "WorldClock.set_mode switches to realtime")
	_assert(absf(clock._saved_game_hours - 16.5) < 0.001, "WorldClock preserves _saved_game_hours across realtime switch")
	_assert(absf(clock.hours - WorldClock.system_hours()) < 0.02, "WorldClock tracks system clock in realtime mode")

	clock.tick(120.0)
	_assert(absf(clock._saved_game_hours - 16.5) < 0.001, "WorldClock._saved_game_hours untouched while ticking in realtime")

	clock.set_mode("game", "fast")
	_assert(clock.mode == WorldClock.MODE_GAME and clock.speed_preset == "fast", "WorldClock.set_mode switches back to game mode with new speed")
	_assert(absf(clock.hours - 16.5) < 0.001, "WorldClock restores saved game hour when returning from realtime")

	var cfg_path := "user://test_d1_graphics_settings.json"
	var gs := GraphicsSettings.new(cfg_path)
	gs.time_mode = "realtime"
	gs.time_speed = "fast"
	gs.save_to_disk()
	var gs2 := GraphicsSettings.new(cfg_path)
	_assert(gs2.load_from_disk(), "GraphicsSettings loads saved JSON from disk")
	_assert(gs2.time_mode == "realtime" and gs2.time_speed == "fast", "GraphicsSettings persists time_mode and time_speed")
	DirAccess.remove_absolute(ProjectSettings.globalize_path(cfg_path))

	# PauseMenuPanel controls
	var pause_panel := PauseMenuPanel.new()
	root.add_child(pause_panel)
	var i18n := LocalizationManager.new("user://test_d1_locale.json")
	var inp := InputSettings.new("user://test_d1_input.json")
	var aud := AudioSettings.new("user://test_d1_audio.json")
	var gs_panel := GraphicsSettings.new(cfg_path)
	pause_panel.bind_systems(i18n, inp, gs_panel, aud)

	var counts := {"apply": 0, "sync": 0}
	pause_panel.graphics_apply_requested.connect(func() -> void: counts["apply"] = int(counts["apply"]) + 1)
	pause_panel.preferences_sync_requested.connect(func() -> void: counts["sync"] = int(counts["sync"]) + 1)

	pause_panel._gfx_time_mode_opt.select(1) # realtime
	pause_panel._gfx_time_mode_opt.item_selected.emit(1)
	_assert(pause_panel._gfx_time_speed_opt.disabled, "PauseMenuPanel disables cycle speed when realtime is selected")
	_assert(gs_panel.time_mode == "realtime", "PauseMenuPanel updates GraphicsSettings.time_mode live")
	_assert(int(counts["apply"]) >= 1 and int(counts["sync"]) >= 1, "PauseMenuPanel emits graphics_apply_requested and preferences_sync_requested")

	pause_panel._gfx_time_mode_opt.select(0) # game
	pause_panel._gfx_time_mode_opt.item_selected.emit(0)
	_assert(not pause_panel._gfx_time_speed_opt.disabled, "PauseMenuPanel re-enables cycle speed when game mode is selected")

	# GraphicsSettingsPanel controls
	var gfx_panel := GraphicsSettingsPanel.new()
	root.add_child(gfx_panel)
	gfx_panel.bind_settings(gs_panel)
	gfx_panel._time_mode_opt.select(1)
	gfx_panel._time_mode_opt.item_selected.emit(1)
	_assert(gfx_panel._time_speed_opt.disabled, "GraphicsSettingsPanel disables _time_speed_opt when realtime is selected")
	_assert(gs_panel.time_mode == "realtime", "GraphicsSettingsPanel updates _settings.time_mode on change")

	pause_panel.queue_free()
	gfx_panel.queue_free()
	await process_frame


func _test_footstep_controller() -> void:
	# Indoor wood rooms
	_assert(FootstepController.detect_surface(_room_pos("reading_room", 0)) == "wood", "detect_surface returns wood in reading_room")
	_assert(FootstepController.detect_surface(_room_pos("library", 0)) == "wood", "detect_surface returns wood in library")
	_assert(FootstepController.detect_surface(_room_pos("music_room", 0)) == "wood", "detect_surface returns wood in music_room")

	# Indoor stone rooms
	_assert(FootstepController.detect_surface(_room_pos("grand_hall", 0)) == "stone", "detect_surface returns stone in grand_hall")
	_assert(FootstepController.detect_surface(_room_pos("entrance_hall", 0)) == "stone", "detect_surface returns stone in entrance_hall")
	_assert(FootstepController.detect_surface(_room_pos("cellar", -1)) == "stone", "detect_surface returns stone in cellar")

	# Outdoor garden paths & pavilions -> stone
	_assert(FootstepController.detect_surface(Vector3(0.0, 0.0, 15.5)) == "stone", "detect_surface returns stone on FrontPlaza")
	_assert(FootstepController.detect_surface(Vector3(0.0, 0.0, 22.0)) == "stone", "detect_surface returns stone on Path_Main / FountainPlaza_South")
	_assert(FootstepController.detect_surface(Vector3(-22.0, 0.0, -13.0)) == "stone", "detect_surface returns stone in conservatory pavilion")
	_assert(FootstepController.detect_surface(Vector3(0.0, 0.0, -8.0)) == "stone", "detect_surface returns stone on back_terrace")

	# GroundCoverMask path_rects override
	var mask := GroundCoverMask.new()
	mask.path_rects.append({"rect": Rect2(14.0, 22.0, 4.0, 4.0), "top": 0.01})
	_assert(FootstepController.detect_surface(Vector3(16.0, 0.0, 24.0), mask) == "stone", "detect_surface respects GroundCoverMask.path_rects")

	# Outdoor lawn -> grass
	_assert(FootstepController.detect_surface(Vector3(-12.0, 0.0, 23.0)) == "grass", "detect_surface returns grass on lawn")
	_assert(FootstepController.detect_surface(Vector3(12.0, 0.0, 24.0)) == "grass", "detect_surface returns grass on east lawn")

	# Audio playback, synthesis, pool, cooldown, pitch variation
	var fc := FootstepController.new()
	root.add_child(fc)
	await process_frame

	var pool := fc.get_pool_players()
	_assert(pool.size() == 4, "FootstepController initializes pool of 4 AudioStreamPlayer3D nodes")
	_assert(
		pool[0].attenuation_model == AudioStreamPlayer3D.ATTENUATION_INVERSE_DISTANCE and
		is_equal_approx(pool[0].unit_size, 4.5) and
		is_equal_approx(pool[0].max_distance, 14.0),
		"FootstepController configures inverse-distance 3D attenuation (unit=4.5, max=14.0)"
	)
	for surf in ["wood", "stone", "grass"]:
		var vars := fc.get_variants_for(surf)
		_assert(vars.size() == 3, "FootstepController provides 3 variants for %s" % surf)
		var wav := vars[0] as AudioStreamWAV
		_assert(wav != null and wav.format == AudioStreamWAV.FORMAT_16_BITS and wav.mix_rate == 22050 and wav.data.size() > 0,
			"FootstepController synthesizes 16-bit 22050Hz AudioStreamWAV for %s" % surf)

	var surf1 := fc.play_step(_room_pos("library", 0), "master", false)
	_assert(surf1 == "wood", "play_step returns wood inside library")
	var first_info := fc.last_played_info.duplicate(true)

	# Immediate second step must be blocked by 0.18s cooldown
	var blocked := fc.play_step(_room_pos("library", 0), "master", false)
	_assert(blocked == "", "play_step enforces 0.18s anti-overlap cooldown per actor")

	# Different actor is not blocked by master's cooldown
	var hermes_surf := fc.play_step(Vector3(-12.0, 0.0, 23.0), "hermes", false)
	_assert(hermes_surf == "grass", "play_step tracks cooldown independently per actor")

	await _wait(0.22)
	var surf2 := fc.play_step(_room_pos("library", 0), "master", true)
	_assert(surf2 == "wood", "play_step plays again after cooldown expires")
	var second_info := fc.last_played_info.duplicate(true)
	_assert(int(second_info.get("variant_idx", -1)) != int(first_info.get("variant_idx", -1)),
		"play_step avoids immediate repeat of same variant")
	_assert(bool(second_info.get("left_foot", false)) != bool(first_info.get("left_foot", false)),
		"play_step alternates left/right foot pitch nuance")
	_assert(float(second_info.get("pitch_scale", 0.0)) >= 0.85 and float(second_info.get("pitch_scale", 0.0)) <= 1.15,
		"play_step pitch_scale stays in natural variation bounds")

	fc.queue_free()
	await process_frame


func _test_conversation_locate_and_backend() -> void:
	var panel := ConversationPanel.new()
	root.add_child(panel)
	await process_frame

	panel.characters = [
		{
			"id": "hermes",
			"displayName": "Display Name Must Never Be Emitted",
			"role": "Maid-Chefe",
			"agentId": "hermes_default_adapter",
			"room": "Escritório Tecnológico",
			"connected": true,
			"operationalStatus": "idle",
		},
	]
	panel.sessions_by_character["hermes"] = [
		{
			"id": "sess_real_42",
			"characterId": "hermes",
			"agentProfileId": "prof_claude_99",
			"title": "Sessão de Auditoria",
			"messageCount": 2,
		},
	]
	panel.current_character_id = "hermes"
	panel.current_session_id = "sess_real_42"
	panel._rebuild_character_selector()
	panel.open_for_session("sess_real_42", "hermes", "Sessão de Auditoria")

	# Responsive stage check at 1270x655
	root.size = Vector2i(1270, 655)
	await process_frame
	panel.call("_layout_responsive_stage")
	var frame := panel.get_node_or_null("VNStage/VNDialogueFrame") as PanelContainer
	_assert(frame != null and frame.size.x <= 1270.0 and panel.locate_btn != null and panel.teleport_btn != null,
		"ConversationPanel renders locate & teleport buttons inside responsive frame at 1270x655")

	var emitted: Array[Dictionary] = []
	panel.locate_agent_requested.connect(func(p: Dictionary) -> void: emitted.append(p))

	panel.locate_btn.pressed.emit()
	panel.teleport_btn.pressed.emit()
	_assert(emitted.size() == 2, "ConversationPanel emits locate_agent_requested for focus and teleport")
	_assert(
		str(emitted[0].get("sessionId", "")) == "sess_real_42" and
		str(emitted[0].get("characterId", "")) == "hermes" and
		str(emitted[0].get("agentId", "")) == "prof_claude_99" and
		str(emitted[0].get("mode", "")) == "focus",
		"ConversationPanel focus payload uses real sessionId/characterId/agentId (never displayName)"
	)
	_assert(
		str(emitted[1].get("sessionId", "")) == "sess_real_42" and
		str(emitted[1].get("characterId", "")) == "hermes" and
		str(emitted[1].get("agentId", "")) == "prof_claude_99" and
		str(emitted[1].get("mode", "")) == "teleport",
		"ConversationPanel teleport payload uses real sessionId/characterId/agentId (never displayName)"
	)

	panel.show_locate_feedback(false, "Agente fora do mundo")
	_assert(panel.locate_feedback_label.visible and panel.locate_feedback_label.text == "Agente fora do mundo",
		"ConversationPanel.show_locate_feedback displays status text cleanly")

	# BackendClient WS dispatch check
	var client := MansionBackendClient.new()
	client.auto_connect = false
	root.add_child(client)
	var ws_locs: Array[Dictionary] = []
	client.agent_locate_requested.connect(func(p: Dictionary) -> void: ws_locs.append(p))
	client._dispatch_envelope({
		"event_type": "world.locate_agent",
		"character_id": "hermes",
		"session_id": "sess_real_42",
		"agent_id": "prof_claude_99",
		"payload": {"mode": "teleport"},
	})
	_assert(
		ws_locs.size() == 1 and
		str(ws_locs[0].get("mode", "")) == "teleport" and
		str(ws_locs[0].get("characterId", "")) == "hermes" and
		str(ws_locs[0].get("sessionId", "")) == "sess_real_42" and
		str(ws_locs[0].get("agentId", "")) == "prof_claude_99",
		"MansionBackendClient emits agent_locate_requested on world.locate_agent envelope"
	)

	panel.queue_free()
	client.queue_free()
	await process_frame
