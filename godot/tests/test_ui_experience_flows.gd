extends SceneTree

## End-to-end automated verification for AI MANSION Godot 4.7 UI & UX Reformulation:
## - Clean Ambiente A HUD (no permanent dashboards/clutter)
## - Contextual [F] interactions, priority, and impossibility guards; F1 help card
## - Pause Menu (ESC) world pause without disconnecting backend
## - Real InputMap key remapping, conflict detection & persistence
## - Key-based Localization (pt-BR / en-US) & persistence
## - Real Graphics (VSync/shadows/custom) & AudioServer buses
## - Exit warning copy when active AI work exists
## - CommandCenterOverlay (TAB) + Builder Mover & Store inventory stock check

const PauseMenuPanelScript := preload("res://scripts/settings/pause_menu_panel.gd")
const InputSettingsScript := preload("res://scripts/settings/input_settings.gd")
const LocalizationScript := preload("res://scripts/i18n/localization_manager.gd")
const AudioSettingsScript := preload("res://scripts/settings/audio_settings.gd")
const GraphicsSettingsScript := preload("res://scripts/settings/graphics_settings.gd")
const CommandCenterOverlayScript := preload("res://scripts/command_center_overlay.gd")

var _passes := 0
var _fails := 0
var _backups: Dictionary = {}

func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: %s" % msg)

func _backup_file(path: String) -> void:
	if FileAccess.file_exists(path):
		var f := FileAccess.open(path, FileAccess.READ)
		_backups[path] = {"exists": true, "content": f.get_as_text() if f != null else ""}
		if f != null:
			f.close()
	else:
		_backups[path] = {"exists": false}

func _restore_files() -> void:
	for path in _backups.keys():
		var info := _backups[path] as Dictionary
		if bool(info.get("exists", false)):
			var f := FileAccess.open(path, FileAccess.WRITE)
			if f != null:
				f.store_string(str(info.get("content", "")))
				f.close()
		elif FileAccess.file_exists(path):
			DirAccess.remove_absolute(ProjectSettings.globalize_path(path))

func _init() -> void:
	_run_tests.call_deferred()

func _run_tests() -> void:
	var pref_paths := [
		"user://controls_settings.json",
		"user://locale_settings.json",
		"user://audio_settings.json",
		"user://graphics_settings.json",
		"user://godot_state.json",
		"user://ui_hints.json",
	]
	for p in pref_paths:
		_backup_file(p)
		if FileAccess.file_exists(p):
			DirAccess.remove_absolute(ProjectSettings.globalize_path(p))

	var main_scene := load("res://scenes/main.tscn") as PackedScene
	_assert(main_scene != null, "Load res://scenes/main.tscn")
	if main_scene == null:
		quit(1)
		return

	var main := main_scene.instantiate()
	root.add_child(main)
	await process_frame
	await process_frame

	# 1. Clean Ambiente A HUD checks
	var title_lbl := main.get_node("HUD/TopBar/TitleLabel") as Control
	var hermes_badge := main.get_node("HUD/TopBar/HermesBadge") as Control
	var env_lbl := main.get_node("HUD/TopBar/EnvLabel") as Control
	var cam_btn := main.get_node("HUD/BottomBar/CameraModeBtn") as Control
	var chat_btn := main.get_node_or_null("HUD/BottomBar/ChatHermesBtn") as Control
	var hint_lbl := main.get_node("HUD/BottomBar/ControlsHint") as Label

	_assert(not title_lbl.visible and not hermes_badge.visible, "Clean World hides permanent title & technical badge")
	_assert(env_lbl.visible, "Clean World preserves discrete location pill")
	_assert(not cam_btn.visible and (chat_btn == null or not chat_btn.visible), "Clean World hides permanent toolbar button clutter")
	# CTRL-01: no permanent controls ribbon; only a small "F1 Ajuda" note on first start.
	_assert(not hint_lbl.text.contains("[E]") and not hint_lbl.text.contains("Interagir") and not hint_lbl.text.contains("TAB"), "Permanent controls ribbon is gone (%s)" % hint_lbl.text)
	_assert(hint_lbl.visible and hint_lbl.text.contains("F1"), "First start shows the small F1 help hint (%s)" % hint_lbl.text)
	var help_card: Control = main.controls_help_card
	_assert(help_card != null and not help_card.visible, "Controls help card exists and starts closed")
	var ev_f1 := InputEventKey.new()
	ev_f1.keycode = KEY_F1
	ev_f1.pressed = true
	main._unhandled_input(ev_f1)
	_assert(help_card.visible, "F1 opens the controls help card")
	_assert(not main.is_help_hint_showing(), "Opening the help card dismisses the F1 hint")
	var help_keys: Array = []
	for row in help_card.row_data():
		help_keys.append_array(row["keys"])
	_assert("F" in help_keys and "Q" in help_keys and "E" in help_keys and "Tab" in help_keys and "P" in help_keys and "B" in help_keys, "Help card lists F, Q, E, Tab, B and P from InputSettings (%s)" % str(help_keys))
	var ev_esc := InputEventKey.new()
	ev_esc.keycode = KEY_ESCAPE
	ev_esc.pressed = true
	main._unhandled_input(ev_esc)
	_assert(not help_card.visible and not main.pause_menu.visible, "ESC closes the help card before opening the pause menu")
	var ev_h := InputEventKey.new()
	ev_h.keycode = KEY_H
	ev_h.pressed = true
	main._unhandled_input(ev_h)
	_assert(help_card.visible, "H (free key) also toggles the help card")
	main._unhandled_input(ev_h)
	_assert(not help_card.visible, "H again closes the help card")

	# 2. Contextual [F] Proximity, Priority & Impossibility guard
	var master: MasterPlayer = main.master
	var hermes: AIAgentNPC = main.hermes
	master.global_position = hermes.global_position + Vector3(0.4, 0.0, 0.2)
	master.call("_update_proximity")
	_assert(master._last_prompt.begins_with("[F] Falar com Hermes"), "Proximity near Hermes yields the contextual prompt [F] Falar com Hermes (%s)" % master._last_prompt)

	# Impossible interactable (light without linked_light) must be skipped cleanly
	var dummy_light := WorldInteractable.new()
	dummy_light.interact_kind = "light"
	dummy_light.title = "Luz Quebrada"
	main.env_root.add_child(dummy_light)
	dummy_light.global_position = master.global_position + Vector3(0.05, 0.0, 0.0)
	_assert(not dummy_light.is_interaction_possible(), "Broken light without Light3D reports impossible interaction")
	master.call("_update_proximity")
	_assert(master._nearby_target == hermes, "Proximity skips impossible interactable and keeps valid target")
	dummy_light.queue_free()

	var library_info := main._active_env_node.find_child("Info_LibraryArchive", true, false) as WorldInteractable
	_assert(library_info != null, "Library archive storage interactable spawned")
	if library_info != null:
		master.global_position = library_info.global_position + Vector3(0.3, 0.0, 0.0)
		# The library is on the second floor: refresh level visibility for the Master's
		# new level, since props on hidden levels are not interactable.
		main.cam_rig.set_mode_by_name("follow", false)
		main._update_smart_walls(true)
		master.call("_update_proximity")
		_assert(master._last_prompt == "[F] Consultar acervo da biblioteca", "Storage prop formats clean '[F] Consultar ...' prompt (got '%s')" % master._last_prompt)

	# 3. ConversationPanel focus lock (no Master movement leak when TextEdit loses focus)
	var conv: ConversationPanel = main.conversation_panel
	var cam: IsometricCameraRig = main.cam_rig
	conv.open_for_character("hermes")
	await process_frame
	_assert(not master.input_enabled and not cam.input_enabled, "ConversationPanel locks both Master and Camera inputs")
	var vp_rect := conv.get_viewport_rect()
	var frame_rect := conv._dialogue_frame.get_rect()
	_assert(frame_rect.position.x >= 0.0 and frame_rect.end.x <= vp_rect.size.x + 1.0, "VN dialogue frame fits horizontally inside viewport without right-edge overflow")
	_assert(frame_rect.end.y <= vp_rect.size.y + 1.0, "VN dialogue frame fits vertically inside viewport")
	_assert(conv.send_btn.get_global_rect().end.x <= conv._dialogue_frame.get_global_rect().end.x + 1.0, "Send button stays inside VN dialogue frame")
	_assert(conv.manage_ai_btn != null and conv.model_selector != null, "ConversationPanel exposes Gerenciar IAs and quick model selector")
	conv.manage_ai_btn.pressed.emit()
	await process_frame
	_assert(main.command_center_overlay.visible and not conv.visible, "Gerenciar IAs closes VN chat and opens CommandCenterOverlay")
	main.command_center_overlay.close_overlay(false)
	await process_frame
	conv.open_for_character("hermes")
	await process_frame
	conv.message_input.release_focus()
	await process_frame
	_assert(not master.input_enabled, "Releasing TextEdit focus keeps Master locked while ConversationPanel stays open")
	conv.close_panel()
	await process_frame
	_assert(master.input_enabled and cam.input_enabled, "Closing ConversationPanel restores Master & Camera input")

	# 4. Pause Menu (ESC) — world pause, Controls remap + conflict + persistence, i18n, Graphics, Audio, Quit check
	var pause_menu: PauseMenuPanelScript = main.pause_menu
	var clara: AmbientSimNPC = main.clara_sim
	var client: MansionBackendClient = main.backend_client
	pause_menu.open_menu("main")
	await process_frame
	_assert(pause_menu.visible, "PauseMenuPanel opens cleanly")
	_assert(not master.input_enabled and not cam.input_enabled, "Pause menu freezes Master & Camera controls")
	_assert(clara.process_mode == Node.PROCESS_MODE_DISABLED, "Pause menu pauses ambient Clara simulation")
	_assert(client.process_mode != Node.PROCESS_MODE_DISABLED, "Pause menu NEVER pauses backend client / agent streams")

	var inp: InputSettingsScript = main.input_settings
	var conflict_res: Dictionary = inp.set_binding("interact", KEY_W)
	_assert(not bool(conflict_res.get("ok", true)) and str(conflict_res.get("conflict", "")) == "move_up", "Conflict detection rejects binding W to interact")
	var e_conflict: Dictionary = inp.set_binding("interact", KEY_E)
	_assert(not bool(e_conflict.get("ok", true)) and str(e_conflict.get("conflict", "")) == "camera_rotate_right", "E is camera rotation: binding interact to E is a conflict")
	var ok_remap: Dictionary = inp.set_binding("interact", KEY_N)
	_assert(ok_remap.get("ok", false) and inp.get_keycode("interact") == KEY_N, "Remapping interact to N updates InputMap cleanly")
	master.global_position = hermes.global_position + Vector3(0.4, 0.0, 0.2)
	master.call("_update_proximity")
	_assert(master._last_prompt.begins_with("[N] Falar com Hermes"), "Remapped key shows in the prompt (%s)" % master._last_prompt)
	inp.save_to_disk()

	var i18n: LocalizationScript = main.localization
	_assert(i18n.set_locale("en-US", true), "Localization switches to en-US and saves")
	_assert(hint_lbl.text.contains("Help"), "HUD help hint immediately updates from i18n key bundle (%s)" % hint_lbl.text)

	var aud: AudioSettingsScript = main.audio_settings
	aud.master_volume = 0.45
	aud.ambient_volume = 0.55
	aud.sfx_volume = 0.65
	aud.apply()
	aud.save_to_disk()
	var m_idx := AudioServer.get_bus_index("Master")
	_assert(m_idx >= 0 and AudioServer.get_bus_index("Ambient") >= 0 and AudioServer.get_bus_index("SFX") >= 0, "Real AudioServer buses (Master, Ambient, SFX) configured")

	var gfx: GraphicsSettingsScript = main.graphics_settings
	gfx.vsync_enabled = false
	gfx.shadow_quality = "medium"
	gfx.quality_preset = GraphicsSettingsScript.QUALITY_CUSTOM
	main.apply_graphics_settings(false, true)
	_assert(gfx.save_to_disk(), "Extended graphics settings saved cleanly")

	pause_menu.update_shutdown_status({
		"safeToQuit": false,
		"activeTurnsCount": 1,
		"runningTasksCount": 2,
		"pendingApprovalsCount": 1,
	})
	_assert(pause_menu._quit_body.text.contains("2"), "Exit confirmation displays active backend tasks/turns/approvals warning")

	_assert(pause_menu.handle_escape_key(), "ESC closes Pause Menu cleanly")
	_assert(not pause_menu.visible and master.input_enabled, "Closing Pause Menu resumes Master controls")

	# 5. CommandCenterOverlay (TAB) open + window-only blur + ESC close hierarchy
	var overlay: CommandCenterOverlayScript = main.command_center_overlay
	overlay.open_overlay()
	await process_frame
	_assert(overlay.visible and not master.input_enabled, "TAB CommandCenterOverlay opens and blocks Master movement")
	overlay._on_central_state_changed({
		"open": true,
		"companionHostAvailable": true,
		"visible": true,
		"bounds": {"x": 160, "y": 90, "width": 960, "height": 540},
	})
	await process_frame
	_assert(overlay._backdrop.material == null and overlay._backdrop.color.a == 0.0, "Fullscreen backdrop stays transparent and unblurred when companion Central is open")
	_assert(not overlay._card.visible, "No fallback dialog card rendered when companion host is active")
	_assert(overlay._blur_panel.visible and overlay._blur_panel.material is ShaderMaterial, "Dedicated _blur_panel displays frosted blur shader behind companion window")
	var vp_size := overlay.get_viewport_rect().size
	_assert(is_equal_approx(overlay._blur_panel.position.x, 160.0) and is_equal_approx(overlay._blur_panel.position.y, 90.0), "Blur panel position aligns with companion window origin (got %s)" % str(overlay._blur_panel.position))
	_assert(overlay._blur_panel.size.x < vp_size.x and overlay._blur_panel.size.y < vp_size.y and is_equal_approx(overlay._blur_panel.size.x, 960.0) and is_equal_approx(overlay._blur_panel.size.y, 540.0), "Blur panel size clips strictly to companion window rect instead of full viewport")
	overlay._on_central_state_changed({
		"open": true,
		"companionHostAvailable": true,
		"visible": true,
		"bounds": {"x": 220, "y": 110, "width": 840, "height": 480},
	})
	await process_frame
	_assert(is_equal_approx(overlay._blur_panel.position.x, 220.0) and is_equal_approx(overlay._blur_panel.size.x, 840.0), "Blur panel updates dynamically when companion window moves/resizes")
	overlay._on_central_state_changed({
		"open": true,
		"companionHostAvailable": true,
		"visible": false,
		"bounds": null,
	})
	await process_frame
	_assert(not overlay._blur_panel.visible, "Minimizing/hiding companion window immediately hides _blur_panel")
	overlay.close_overlay(false)
	await process_frame
	_assert(not overlay.visible and not overlay._blur_panel.visible and not pause_menu.visible and master.input_enabled, "Closing CommandCenterOverlay cleanly hides blur and restores world control without Pause bleed")

	# 6. Restart persistence check for Controls & Language
	main.queue_free()
	await process_frame
	await process_frame

	var reloaded := main_scene.instantiate()
	root.add_child(reloaded)
	await process_frame
	await process_frame

	_assert(reloaded.input_settings.get_keycode("interact") == KEY_N, "Remapped control (N for interact) persisted across scene reload")
	_assert(not reloaded.is_help_hint_showing(), "F1 hint is shown only on the first start")
	_assert(reloaded.localization.current_locale == "en-US", "Selected language persisted across scene reload")
	_assert(reloaded.audio_settings.master_volume < 0.5, "Saved Audio volume persisted across scene reload")

	# Restore pt-BR & clean defaults + original user files
	reloaded.input_settings.reset_defaults(true)
	reloaded.input_settings.save_to_disk()
	reloaded.localization.set_locale("pt-BR", true)

	# 7. Builder Mover (SELECT) & Store Stock Gating check
	var bc: BuilderController = reloaded.builder_controller
	bc.set_builder_active(true)
	bc.bind_store_snapshot({
		"wallet": {"balanceCredits": 500},
		"items": [
			{"id": "sofa_emerald", "assetId": "sofa_emerald", "name": "Sofa Esmeralda", "ownedQuantity": 1, "installedCount": 0},
		],
	})
	bc.select_asset("sofa_emerald")
	_assert(bc._handle_left_click(Vector3(2.0, 0.0, 2.0)), "Builder places first owned Sofa Esmeralda cleanly")
	_assert(bc._world.get_placed_objects_on_floor(0).size() == 1, "Placed object count incremented to 1")
	_assert(not bc._has_available_store_stock("sofa_emerald"), "Store stock blocks second placement when ownedQuantity=1 already installed")
	bc.select_tool(BuilderConstants.ToolMode.SELECT)
	bc._handle_left_click(Vector3(2.0, 0.0, 2.0))
	_assert(bc._selected_object_id != "", "Builder Mover (SELECT) selects placed object cleanly")
	bc._handle_left_click(Vector3(4.0, 0.0, 2.0))
	_assert(bc._selected_object_id == "" and bc._world.get_placed_objects_on_floor(0)[0]["position"][0] > 3.5, "Builder Mover relocates selected object via MoveRotateObjectCommand")
	bc.set_builder_active(false)

	reloaded.queue_free()
	await process_frame
	_restore_files()

	if _fails > 0:
		push_error("UI EXPERIENCE FLOWS FAILED (%d failures, %d passes)" % [_fails, _passes])
		quit(1)
		return

	print("ALL UI EXPERIENCE FLOWS TESTS PASSED (%d/%d)!" % [_passes, _passes])
	quit(0)
