extends SceneTree

## PERF-001 / FPS-LIMIT — frame-rate cap, VSync interplay, persistence and the
## diagnostic overlay.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_fps_limiter.gd

const GraphicsSettingsScript := preload("res://scripts/settings/graphics_settings.gd")
const CFG := "user://test_fps_limiter_graphics.json"

var _failed := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		print("PASS: %s" % msg)
	else:
		push_error("FAIL: %s" % msg)
		_failed += 1


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	_test_settings_model()
	await _test_in_main_scene()
	if FileAccess.file_exists(CFG):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(CFG))
	Engine.max_fps = 0
	print("FPS_LIMITER failed=%d" % _failed)
	quit(1 if _failed > 0 else 0)


func _test_settings_model() -> void:
	var gs := GraphicsSettingsScript.new(CFG)
	_assert(gs.max_fps == 0 and not gs.perf_overlay_enabled, "defaults: unlimited, overlay off")
	_assert(GraphicsSettingsScript.FPS_LIMIT_OPTIONS == [30, 60, 120, 144, 240, 0], "six options: 30/60/120/144/240/unlimited")

	# VSync off: the limiter alone decides the cap.
	gs.vsync_enabled = false
	for v in [30, 60, 120, 144, 240]:
		gs.max_fps = v
		_assert(gs.resolve_engine_max_fps(240.0) == v, "VSync off: %d FPS -> Engine.max_fps=%d" % [v, v])
	gs.max_fps = 0
	_assert(gs.resolve_engine_max_fps(240.0) == 0, "VSync off: unlimited -> 0")

	# VSync on: caps below the refresh rate apply; at/above it VSync alone paces (no second limiter).
	gs.vsync_enabled = true
	gs.max_fps = 60
	_assert(gs.resolve_engine_max_fps(144.0) == 60, "VSync on 144 Hz: 60 FPS cap applies")
	gs.max_fps = 144
	_assert(gs.resolve_engine_max_fps(144.0) == 0, "VSync on 144 Hz: 144 cap left to VSync")
	gs.max_fps = 240
	_assert(gs.resolve_engine_max_fps(144.0) == 0, "VSync on 144 Hz: 240 cap cannot exceed the monitor, VSync paces")
	_assert(gs.resolve_engine_max_fps(239.76) == 0, "VSync on 239.76 Hz: 240 cap treated as the refresh rate")
	gs.max_fps = 120
	_assert(gs.resolve_engine_max_fps(240.0) == 120, "VSync on 240 Hz: 120 FPS cap applies")
	_assert(gs.resolve_engine_max_fps(-1.0) == 120, "unknown refresh rate: cap applied as chosen")

	# Persistence and sanitising.
	gs.max_fps = 144
	gs.perf_overlay_enabled = true
	_assert(gs.save_to_disk(), "settings saved")
	var gs2 := GraphicsSettingsScript.new(CFG)
	_assert(gs2.load_from_disk() and gs2.max_fps == 144 and gs2.perf_overlay_enabled, "max_fps and overlay restored from disk")
	var f := FileAccess.open(CFG, FileAccess.WRITE)
	f.store_string(JSON.stringify({"max_fps": 75, "perf_overlay_enabled": false}))
	f.close()
	var gs3 := GraphicsSettingsScript.new(CFG)
	gs3.load_from_disk()
	_assert(gs3.max_fps == 0, "unknown stored cap (75) falls back to unlimited")
	gs2.reset_defaults()
	_assert(gs2.max_fps == 0 and not gs2.perf_overlay_enabled, "reset restores unlimited and overlay off")
	_assert(GraphicsSettingsScript.fps_option_label(0) == "Ilimitado" and GraphicsSettingsScript.fps_option_label(144) == "144 FPS", "option labels")


func _test_in_main_scene() -> void:
	var main_node: Node = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main_node.set("_persist_state_enabled", false)
	main_node.set("_persist_graphics_enabled", false)
	root.add_child(main_node)
	for _i in range(6):
		await process_frame
	var gs = main_node.get("graphics_settings")
	var overlay = main_node.get("perf_overlay")
	var pause_menu = main_node.get("pause_menu")
	var gpanel = main_node.get("graphics_panel")
	_assert(overlay != null and not overlay.is_enabled(), "overlay exists and starts hidden")
	_assert(Engine.max_fps == 0, "default run: Engine.max_fps=0 (unlimited)")

	var ticks_before := Engine.physics_ticks_per_second
	# Every option through the pause menu signal path, applied at once (no restart).
	for v in GraphicsSettingsScript.FPS_LIMIT_OPTIONS:
		gs.vsync_enabled = false
		gs.max_fps = v
		pause_menu.graphics_frame_settings_changed.emit()
		await process_frame
		_assert(Engine.max_fps == v, "pause menu %s -> Engine.max_fps=%d" % [GraphicsSettingsScript.fps_option_label(v), Engine.max_fps])
	_assert(Engine.physics_ticks_per_second == ticks_before, "physics tick rate untouched by the limiter (%d Hz)" % ticks_before)
	_assert(Engine.time_scale == 1.0, "simulation speed untouched (time_scale 1.0)")

	# The G panel path and a full graphics apply keep the same cap.
	gs.max_fps = 60
	gpanel.frame_settings_changed.emit()
	await process_frame
	_assert(Engine.max_fps == 60, "graphics panel applies 60 FPS at once")
	main_node.call("apply_graphics_settings", false, false)
	_assert(Engine.max_fps == 60, "full graphics apply keeps the 60 FPS cap")

	# Overlay toggled from the settings.
	gs.perf_overlay_enabled = true
	pause_menu.graphics_frame_settings_changed.emit()
	for _i in range(40):
		await process_frame
	_assert(overlay.is_enabled() and overlay.visible, "overlay shown when enabled")
	gs.perf_overlay_enabled = false
	pause_menu.graphics_frame_settings_changed.emit()
	await process_frame
	_assert(not overlay.is_enabled(), "overlay hidden when disabled")

	# Opening and closing the menus does not change the cap.
	pause_menu.open_menu("main")
	await process_frame
	_assert(Engine.max_fps == 60, "cap kept with the pause menu open")
	pause_menu.close_menu()
	await process_frame
	_assert(Engine.max_fps == 60, "cap kept after closing the pause menu")

	gs.max_fps = 0
	pause_menu.graphics_frame_settings_changed.emit()
	await process_frame
	_assert(Engine.max_fps == 0, "back to unlimited")
	main_node.queue_free()
	await process_frame
