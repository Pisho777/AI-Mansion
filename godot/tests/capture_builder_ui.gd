extends SceneTree

## BUILD-UI evidence: screenshots of build mode (top bar, catalog grid, selected object
## inspector, floors / overview, surface and pool tools) at several resolutions.
## Needs a real window (not --headless). Keep it off screen with a temporary
## godot/override.cfg (no_focus, borderless, far-away position) and delete it after.
## Run: Godot_v4.7.2-stable_win64_console.exe --path godot -s res://tests/capture_builder_ui.gd
##      -- --out=<dir> [--res=1280x720,1920x1080]

const GraphicsSettingsScript := preload("res://scripts/settings/graphics_settings.gd")

var out_dir := "user://builder_ui_captures"
var resolutions: PackedStringArray = ["1280x720", "1920x1080"]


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
	var img := root.get_texture().get_image()
	var path := out_dir.path_join("%s.png" % name)
	img.save_png(path)
	print("CAPTURE ", path, " ", img.get_size())


func _offscreen() -> void:
	if DisplayServer.get_name() != "headless":
		DisplayServer.window_set_position(Vector2i(-20000, -20000))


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
	var bctrl: BuilderController = main.builder_controller
	var bui: BuilderUI = main.builder_ui
	var bworld: BuilderWorld = main.builder_world
	var cam_rig: IsometricCameraRig = main.cam_rig

	# One object to select (a table in front of the house, ground floor).
	var tbl_meta := bctrl.catalog.get_item("table_round")
	var ev := SnapAndValidator.evaluate_object_placement(tbl_meta, Vector3(-2.0, 0.0, 12.0), 0.0, 0, bworld)
	var tpos: Vector3 = ev["position"]
	bctrl.command_stack.execute_command(BuilderCommandStack.PlaceObjectCommand.new({
		"asset_id": "table_round", "floor": 0, "position": [tpos.x, tpos.y, tpos.z], "rotation_deg": 0.0,
	}), bworld)

	for res in resolutions:
		gfx.render_style = GraphicsSettingsScript.RENDER_STYLE_NATIVE
		gfx.display_mode = GraphicsSettingsScript.DISPLAY_MODE_WINDOWED
		gfx.resolution_preset = res
		main.apply_graphics_settings(true, false)
		_offscreen()
		await _wait(0.6)

		bctrl.set_builder_active(true)
		bui.floor_view_requested.emit(BuilderConstants.FloorViewMode.FLOOR_0_ONLY)
		cam_rig.set_mode_by_name("free", false)
		cam_rig.focus_world_point(tpos, 12.0)
		bui.tool_selected.emit(BuilderConstants.ToolMode.WALL)
		await _wait(0.8)
		await _capture("%s-01-builder-parede" % res)

		bui.tool_selected.emit(BuilderConstants.ToolMode.OBJECT)
		await _wait(0.4)
		await _capture("%s-02-catalogo-grade" % res)

		bui.tool_selected.emit(BuilderConstants.ToolMode.SELECT)
		bctrl._handle_left_click(tpos)
		await _wait(0.4)
		await _capture("%s-03-objeto-selecionado" % res)
		bctrl.cancel_current_action()

		bui.tool_selected.emit(BuilderConstants.ToolMode.SURFACE)
		await _wait(0.4)
		await _capture("%s-04-pisos" % res)

		bui.tool_selected.emit(BuilderConstants.ToolMode.POOL)
		await _wait(0.4)
		await _capture("%s-05-piscina" % res)

		bui.floor_view_requested.emit(BuilderConstants.FloorViewMode.FLOOR_1_ONLY)
		bui.tool_selected.emit(BuilderConstants.ToolMode.WALL)
		await _wait(0.6)
		await _capture("%s-06-segundo-andar" % res)

		bui.floor_view_requested.emit(BuilderConstants.FloorViewMode.OVERVIEW)
		cam_rig.focus_world_point(Vector3(0.0, 0.0, 0.0), 22.0)
		await _wait(0.8)
		await _capture("%s-07-visao-geral" % res)

		# After a few seconds the tool hint fades out: only the world and the panels stay.
		await _wait(5.0)
		await _capture("%s-08-sem-dica" % res)
		bui.floor_view_requested.emit(BuilderConstants.FloorViewMode.FLOOR_0_ONLY)
		bctrl.set_builder_active(false)
	quit(0)
