extends SceneTree

const GraphicsSettingsScript := preload("res://scripts/settings/graphics_settings.gd")
const GraphicsSettingsPanelScript := preload("res://scripts/settings/graphics_settings_panel.gd")

## Comprehensive test suite for AI MANSION Resolution, Display Modes, Quality Presets,
## Native 1:1 Rendering (default) vs Optional Pixelated Mode, Raycasting, HUD Scaling,
## 2D-in-3D Character Crispness, and Settings Persistence.
## Run: Godot_v4.7-stable_win64_console.exe --headless --path godot -s res://tests/test_graphics_rendering.gd

var _failures: Array[String] = []
var _backup_exists: bool = false
var _backup_content: String = ""

func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		printerr("FAIL: " + msg)
	else:
		print("PASS: " + msg)

func _init() -> void:
	call_deferred("_run_tests")

func _backup_user_graphics_config() -> void:
	if FileAccess.file_exists(GraphicsSettingsScript.DEFAULT_SETTINGS_PATH):
		_backup_exists = true
		var f := FileAccess.open(GraphicsSettingsScript.DEFAULT_SETTINGS_PATH, FileAccess.READ)
		if f != null:
			_backup_content = f.get_as_text()
			f.close()
		DirAccess.remove_absolute(ProjectSettings.globalize_path(GraphicsSettingsScript.DEFAULT_SETTINGS_PATH))

func _restore_user_graphics_config() -> void:
	var abs_path := ProjectSettings.globalize_path(GraphicsSettingsScript.DEFAULT_SETTINGS_PATH)
	if _backup_exists:
		var f := FileAccess.open(GraphicsSettingsScript.DEFAULT_SETTINGS_PATH, FileAccess.WRITE)
		if f != null:
			f.store_string(_backup_content)
			f.close()
	elif FileAccess.file_exists(GraphicsSettingsScript.DEFAULT_SETTINGS_PATH):
		DirAccess.remove_absolute(abs_path)

func _run_tests() -> void:
	_backup_user_graphics_config()

	var main_scene := load("res://scenes/main.tscn") as PackedScene
	_assert(main_scene != null, "Load res://scenes/main.tscn")
	if main_scene == null:
		_restore_user_graphics_config()
		quit(1)
		return

	var main := main_scene.instantiate()
	root.add_child(main)
	await process_frame
	await process_frame

	var gfx: GraphicsSettingsScript = main.graphics_settings
	var gfx_panel: GraphicsSettingsPanelScript = main.graphics_panel
	var sub_vc: SubViewportContainer = main.sub_vc
	var sub_vp: SubViewport = main.sub_viewport
	var native_disp: TextureRect = main.native_display
	var cam_rig: IsometricCameraRig = main.cam_rig
	var master: MasterPlayer = main.master
	var hermes: AIAgentNPC = main.hermes
	var builder_ctrl: BuilderController = main.builder_controller
	var builder_ui: BuilderUI = main.builder_ui

	# 1. Default Native Mode Checks
	_assert(gfx != null and gfx.render_style == GraphicsSettingsScript.RENDER_STYLE_NATIVE, "Default render_style is native")
	_assert(gfx.resolution_preset == "native", "Default resolution_preset is native")
	_assert(gfx.quality_preset == GraphicsSettingsScript.QUALITY_HIGH, "Default quality_preset is high")
	_assert(not sub_vc.stretch and sub_vc.stretch_shrink == 1, "SubViewportContainer stretch disabled in native mode")
	_assert(sub_vc.self_modulate.a < 0.01, "SubViewportContainer hides redundant draw via self_modulate.a=0 in native")
	_assert(native_disp != null and native_disp.visible and native_disp.texture == sub_vp.get_texture(), "NativeViewportDisplay presents SubViewport 1:1 texture")
	_assert(sub_vp.size == root.size, "SubViewport matches physical Window size 1:1 (%s)" % str(sub_vp.size))
	_assert(is_equal_approx(sub_vp.scaling_3d_scale, 1.0), "Native mode does not apply artificial 3D scaling")

	# 2. 2D-in-3D Character sprite texture crispness preserved in Native mode
	_assert(master.anim_sprite != null and master.anim_sprite.texture_filter == BaseMaterial3D.TEXTURE_FILTER_NEAREST, "Master 2D sprite preserves NEAREST filter in native 3D world")
	_assert(hermes.anim_sprite != null and hermes.anim_sprite.texture_filter == BaseMaterial3D.TEXTURE_FILTER_NEAREST, "Hermes 2D sprite preserves NEAREST filter in native 3D world")

	# 3. Independence of Quality Presets (must never shrink native SubViewport resolution)
	gfx.render_style = GraphicsSettingsScript.RENDER_STYLE_NATIVE
	gfx.resolution_preset = "1920x1080"
	for q_case in [
		[GraphicsSettingsScript.QUALITY_LOW, Viewport.MSAA_DISABLED, false],
		[GraphicsSettingsScript.QUALITY_MEDIUM, Viewport.MSAA_2X, false],
		[GraphicsSettingsScript.QUALITY_HIGH, Viewport.MSAA_4X, true],
		[GraphicsSettingsScript.QUALITY_ULTRA, Viewport.MSAA_8X, true],
	]:
		gfx.quality_preset = q_case[0]
		main.apply_graphics_settings(true, false)
		await process_frame
		_assert(
			sub_vp.size == Vector2i(1920, 1080) and is_equal_approx(sub_vp.scaling_3d_scale, 1.0),
			"Quality=%s preserves full 1920x1080 native resolution" % str(q_case[0])
		)
		_assert(sub_vp.msaa_3d == int(q_case[1]), "Quality=%s sets expected MSAA (%s)" % [str(q_case[0]), str(sub_vp.msaa_3d)])
		_assert(main.world_env.environment.ssao_enabled == bool(q_case[2]), "Quality=%s sets expected SSAO state" % str(q_case[0]))

	# 4. Multiple Resolutions, Aspect Ratios (16:9, 16:10, 21:9, 4:3), Camera, HUD & Builder Raycast
	for res_case in [
		["1280x720", Vector2i(1280, 720)],
		["1920x1080", Vector2i(1920, 1080)],
		["1600x1000", Vector2i(1600, 1000)],
		["2560x1080", Vector2i(2560, 1080)],
		["1280x960", Vector2i(1280, 960)],
	]:
		gfx.render_style = GraphicsSettingsScript.RENDER_STYLE_NATIVE
		gfx.display_mode = GraphicsSettingsScript.DISPLAY_MODE_WINDOWED
		gfx.resolution_preset = str(res_case[0])
		main.apply_graphics_settings(true, false)
		await process_frame
		await process_frame

		var expected_sz: Vector2i = res_case[1]
		_assert(root.size == expected_sz and sub_vp.size == expected_sz, "Native %s sets physical window & 3D viewport to %s" % [str(res_case[0]), str(sub_vp.size)])
		_assert(cam_rig.camera.projection == Camera3D.PROJECTION_ORTHOGONAL, "Isometric ortho camera intact at %s" % str(res_case[0]))

		# Responsive UI checks
		var vis_rect := root.get_visible_rect().size
		_assert(builder_ui._toggle_btn.position.x + builder_ui._toggle_btn.size.x <= vis_rect.x + 1.0, "Builder toggle fits inside width at %s" % str(res_case[0]))
		_assert(builder_ui._toolbar.position.x + builder_ui._toolbar.size.x <= vis_rect.x + 1.0, "Builder toolbar fits inside width at %s" % str(res_case[0]))
		var bottom_bar := main.get_node("HUD/BottomBar") as Control
		_assert(bottom_bar.position.y + bottom_bar.size.y <= vis_rect.y + 2.0, "BottomBar fits inside height at %s" % str(res_case[0]))

		# Raycast center accuracy in BuilderController (focus inside the house: storey 0
		# rests on the foundation at Y=0.5, see Contrato-Espacial-Niveis)
		cam_rig.set_mode_by_name("free", false)
		cam_rig.focus_world_point(Vector3(2.0, 0.5, 3.0), 8.0)
		await process_frame
		# The native container is scaled to the canvas (VIS-UI-01), so the screen centre is
		# the canvas centre, not position + size / 2 of the container.
		var screen_center := main.get_viewport().get_visible_rect().size * 0.5
		var vp_center := builder_ctrl._screen_to_subviewport(screen_center)
		var hit := SnapAndValidator.raycast_floor_plane(cam_rig.camera, vp_center, 0)
		var hit_pt: Vector3 = hit.get("point", Vector3(999, 999, 999))
		_assert(hit.get("hit", false) and hit_pt.distance_to(Vector3(2.0, 0.5, 3.0)) < 0.08, "Center raycast exact at native %s (dist=%.4f)" % [str(res_case[0]), hit_pt.distance_to(Vector3(2.0, 0.5, 3.0))])

		# Floating label HUD projection stays centered on camera focus
		var hud_proj: Vector2 = main._project_to_hud(Vector3(2.0, 0.5, 3.0))
		_assert(hud_proj.distance_to(screen_center) < 2.0, "HUD projection matches screen center at native %s" % str(res_case[0]))

	# 5. Optional Pixelated Mode Behavior & Accuracy (2x, 3x, 4x)
	gfx.resolution_preset = "1280x720"
	gfx.render_style = GraphicsSettingsScript.RENDER_STYLE_PIXELATED
	for p_scale in [2, 3, 4]:
		gfx.pixel_scale = p_scale
		main.apply_graphics_settings(true, false)
		await process_frame
		await process_frame
		_assert(sub_vc.stretch and sub_vc.stretch_shrink == p_scale, "Pixelated mode sets stretch_shrink=%d" % p_scale)
		_assert(sub_vc.texture_filter == CanvasItem.TEXTURE_FILTER_NEAREST, "Pixelated mode uses NEAREST container filter (%dx)" % p_scale)
		_assert(not native_disp.visible, "NativeViewportDisplay hidden during pixelated mode (%dx)" % p_scale)
		var expected_low_w := int(floor(sub_vc.size.x / float(p_scale)))
		_assert(abs(sub_vp.size.x - expected_low_w) <= 2, "Pixelated %dx reduces internal SubViewport width cleanly (%s)" % [p_scale, str(sub_vp.size)])

		var screen_center_px := sub_vc.position + sub_vc.size * 0.5
		var vp_center_px := builder_ctrl._screen_to_subviewport(screen_center_px)
		var hit_px := SnapAndValidator.raycast_floor_plane(cam_rig.camera, vp_center_px, 0)
		var pt_px: Vector3 = hit_px.get("point", Vector3(999, 999, 999))
		_assert(hit_px.get("hit", false) and pt_px.distance_to(Vector3(2.0, 0.5, 3.0)) < 0.20, "Center raycast accurate in Pixelated %dx (dist=%.4f)" % [p_scale, pt_px.distance_to(Vector3(2.0, 0.5, 3.0))])

	# 6. Display modes (Windowed, Borderless, Fullscreen) & UI Panel apply + persistence
	gfx_panel.open_panel()
	_assert(gfx_panel.visible and not master.input_enabled, "GraphicsSettingsPanel opens cleanly and pauses Master movement")
	gfx_panel.close_panel()
	_assert(not gfx_panel.visible and master.input_enabled, "Closing GraphicsSettingsPanel restores Master input")

	for dm in [GraphicsSettingsScript.DISPLAY_MODE_WINDOWED, GraphicsSettingsScript.DISPLAY_MODE_BORDERLESS, GraphicsSettingsScript.DISPLAY_MODE_FULLSCREEN]:
		gfx.display_mode = dm
		main.apply_graphics_settings(true, false)
		await process_frame
		_assert(gfx.display_mode == dm, "Display mode '%s' applied without errors" % dm)

	# 7. Benchmark CPU frame budget comparison (Native vs Pixelated)
	gfx.render_style = GraphicsSettingsScript.RENDER_STYLE_NATIVE
	gfx.display_mode = GraphicsSettingsScript.DISPLAY_MODE_WINDOWED
	gfx.resolution_preset = "1920x1080"
	main.apply_graphics_settings(true, false)
	await process_frame
	var t0 := Time.get_ticks_usec()
	for _i in range(20):
		await process_frame
	var native_avg_ms := float(Time.get_ticks_usec() - t0) / 20000.0

	gfx.render_style = GraphicsSettingsScript.RENDER_STYLE_PIXELATED
	gfx.pixel_scale = 3
	main.apply_graphics_settings(false, false)
	await process_frame
	var t1 := Time.get_ticks_usec()
	for _i in range(20):
		await process_frame
	var pixel_avg_ms := float(Time.get_ticks_usec() - t1) / 20000.0
	print("INFO: Frame CPU budget headless 20f -> native=%.2f ms/f | pixelated=%.2f ms/f" % [native_avg_ms, pixel_avg_ms])
	_assert(native_avg_ms < 50.0, "Native mode per-frame CPU loop stays responsive (%.2f ms/f)" % native_avg_ms)

	# 8. Persistence across simulated restart (save from main -> free main -> load fresh main2)
	gfx.render_style = GraphicsSettingsScript.RENDER_STYLE_PIXELATED
	gfx.pixel_scale = 2
	gfx.display_mode = GraphicsSettingsScript.DISPLAY_MODE_BORDERLESS
	gfx.resolution_preset = "1600x900"
	gfx.quality_preset = GraphicsSettingsScript.QUALITY_MEDIUM
	gfx.msaa_override = "2x"
	_assert(gfx.save_to_disk(), "GraphicsSettings saved to user://graphics_settings.json")

	root.remove_child(main)
	main.free()
	await process_frame

	var main2 := main_scene.instantiate()
	root.add_child(main2)
	await process_frame
	await process_frame

	var gfx2: GraphicsSettings = main2.graphics_settings
	_assert(gfx2.render_style == GraphicsSettingsScript.RENDER_STYLE_PIXELATED, "Persisted render_style restored after restart")
	_assert(gfx2.pixel_scale == 2, "Persisted pixel_scale restored after restart")
	_assert(gfx2.display_mode == GraphicsSettingsScript.DISPLAY_MODE_BORDERLESS, "Persisted display_mode restored after restart")
	_assert(gfx2.resolution_preset == "1600x900", "Persisted resolution_preset restored after restart")
	_assert(gfx2.quality_preset == GraphicsSettingsScript.QUALITY_MEDIUM, "Persisted quality_preset restored after restart")
	_assert(main2.sub_vc.stretch and main2.sub_vc.stretch_shrink == 2, "Restored settings actually applied to viewport on startup")

	root.remove_child(main2)
	main2.free()
	_restore_user_graphics_config()

	if _failures.size() > 0:
		printerr("GRAPHICS RENDERING TESTS FAILED (%d failures)" % _failures.size())
		quit(1)
	else:
		print("ALL GRAPHICS & RENDERING TESTS PASSED!")
		quit(0)
