extends SceneTree

## Comprehensive automated headless test suite for AI MANSION Build Mode & Construction System.
## Run: Godot_v4.7-stable_win64_console.exe --headless --path godot -s res://tests/test_builder_system.gd

var _failures: Array[String] = []

func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)

func _init() -> void:
	call_deferred("_run_tests")

func _run_tests() -> void:
	var main_scene := load("res://scenes/main.tscn") as PackedScene
	_assert(main_scene != null, "Load res://scenes/main.tscn")
	if main_scene == null:
		quit(1)
		return

	var main := main_scene.instantiate()
	root.add_child(main)
	await process_frame
	main.load_environment("continuous_estate", Vector3(0.0, 0.0, 10.0), false)
	await process_frame

	var master := main.get_node("SubViewportContainer/SubViewport/World3D/MasterPlayer") as MasterPlayer
	master.set_physics_process(false) # the test presses the keys
	var hermes := main.get_node("SubViewportContainer/SubViewport/World3D/HermesAgent") as AIAgentNPC
	var clara := main.get_node("SubViewportContainer/SubViewport/World3D/ClaraSimAgent") as AmbientSimNPC
	var cam_rig := main.get_node("SubViewportContainer/SubViewport/World3D/IsometricCameraRig") as IsometricCameraRig
	var floor_mgr: FloorManager = main.floor_manager
	var bworld: BuilderWorld = main.builder_world
	var bctrl: BuilderController = main.builder_controller
	var bui: BuilderUI = main.builder_ui

	bworld.clear_all()

	# 1. Fixed metric constants & floor elevations
	_assert(is_equal_approx(BuilderConstants.STRUCTURAL_GRID, 0.50), "Structural grid is 0.50 m")
	_assert(is_equal_approx(BuilderConstants.SUB_GRID, 0.25), "Sub-grid is 0.25 m")
	_assert(is_equal_approx(BuilderConstants.FLOOR_0_ELEVATION, 0.00), "Ground floor elevation is Y=0.00 m")
	_assert(is_equal_approx(BuilderConstants.FLOOR_1_ELEVATION, 4.50), "Second floor elevation is Y=4.50 m")

	# 2. Enter & exit Builder Mode (suspends Master/Clara, leaves Hermes untouched)
	bctrl.set_builder_active(true)
	_assert(bctrl.is_active and bui.is_builder_active, "Enter Builder Mode cleanly")
	_assert(not master.input_enabled, "MasterPlayer movement suspended during Builder Mode")
	_assert(clara.process_mode == Node.PROCESS_MODE_DISABLED, "AmbientSimNPC Clara suspended during Builder Mode")
	_assert(hermes.process_mode != Node.PROCESS_MODE_DISABLED, "AIAgentNPC Hermes remains uninterrupted during Builder Mode")

	# 3. Floor transition without reloading scene
	floor_mgr.set_floor_view_mode(BuilderConstants.FloorViewMode.FLOOR_1_ONLY)
	_assert(floor_mgr.active_floor == 1, "Switched to 2nd Floor (active_floor=1)")
	floor_mgr.set_floor_view_mode(BuilderConstants.FloorViewMode.OVERVIEW)
	_assert(floor_mgr.view_mode == BuilderConstants.FloorViewMode.OVERVIEW, "Switched to Overview mode")
	floor_mgr.set_floor_view_mode(BuilderConstants.FloorViewMode.FLOOR_0_ONLY)
	_assert(floor_mgr.active_floor == 0, "Switched back to Ground Floor (active_floor=0)")

	# 4. Catalog scan & validation across 14 categories
	_assert(bctrl.catalog.get_all_items().size() >= 14, "Catalog loaded >=14 metadata items (%d)" % bctrl.catalog.get_all_items().size())
	_assert(bctrl.catalog.has_item("bookshelf_tall") and bctrl.catalog.has_item("table_round") and bctrl.catalog.has_item("poste_jardim_1"), "Catalog contains modular snap test assets + poste_jardim_1")
	_assert(bctrl.catalog.has_item("hedge_straight") and bctrl.catalog.has_item("hedge_corner_square") and bctrl.catalog.has_item("hedge_corner_round") and bctrl.catalog.has_item("hedge_end_cap") and bctrl.catalog.has_item("hedge_t_junction") and bctrl.catalog.has_item("hedge_cross"), "Catalog contains all 6 modular hedge pieces")

	# 5. Camera-independent raycast & grid snapping
	var ray_res := SnapAndValidator.raycast_floor_plane(cam_rig.camera, Vector2(213, 120), 0)
	_assert(ray_res.get("hit", false), "Camera raycast intersects Floor 0 plane")
	var snapped_s := SnapAndValidator.snap_position(Vector3(1.37, 0.0, -2.18), 0, false)
	_assert(is_equal_approx(snapped_s.x, 1.50) and is_equal_approx(snapped_s.z, -2.00), "0.50m structural grid snap accurate")
	var snapped_sub := SnapAndValidator.snap_position(Vector3(1.37, 0.0, -2.18), 0, true)
	_assert(is_equal_approx(snapped_sub.x, 1.25) and is_equal_approx(snapped_sub.z, -2.25), "0.25m sub-grid snap accurate")

	# 6. Build wall + insert door opening + verify Master walks through door opening!
	var wall_cmd := BuilderCommandStack.AddWallCommand.new(0, Vector3(-3.0, 0.0, 9.0), Vector3(3.0, 0.0, 9.0))
	bctrl.command_stack.execute_command(wall_cmd, bworld)
	_assert(bworld.get_all_walls(0).size() == 1, "Built grid-aligned wall on Floor 0")

	var open_cmd := BuilderCommandStack.AddOpeningCommand.new(wall_cmd.wall_id, {
		"kind": "door",
		"asset_id": "door_frame_classic",
		"offset": 3.0,
		"width": 1.4,
		"height": 2.2,
		"sill_y": 0.0,
	})
	bctrl.command_stack.execute_command(open_cmd, bworld)
	var wd := bworld.get_wall_data(wall_cmd.wall_id)
	_assert((wd.get("openings", []) as Array).size() == 1, "Inserted door opening into wall")

	# Verify solid wall blocks Master at x=-2.0 while door opening at x=0.0 lets Master pass!
	master.position = Vector3(-2.0, 0.55, 8.2)
	for _i in range(40):
		master.motor.move(1.0 / 60.0, Vector3(0.0, 0.0, 1.0), CharacterMotor.Pace.RUN)
		await physics_frame
	_assert(master.position.z < 8.95, "Solid wall pier blocks Master (z=%.2f)" % master.position.z)

	master.position = Vector3(0.0, 0.55, 8.2)
	for _i in range(40):
		master.motor.move(1.0 / 60.0, Vector3(0.0, 0.0, 1.0), CharacterMotor.Pace.RUN)
		await physics_frame
	_assert(master.position.z > 9.3, "Master walks cleanly through door opening (z=%.2f)" % master.position.z)

	# 7. Modular Snap & Placement Validation
	var table_meta := bctrl.catalog.get_item("table_round")
	var ev_table := SnapAndValidator.evaluate_object_placement(table_meta, Vector3(-2.0, 0.0, 12.0), 0.0, 0, bworld)
	_assert(ev_table["valid"], "Table placement valid on clear floor")
	var place_tbl := BuilderCommandStack.PlaceObjectCommand.new({
		"asset_id": "table_round",
		"floor": 0,
		"position": [ev_table["position"].x, ev_table["position"].y, ev_table["position"].z],
		"rotation_deg": 0.0,
	})
	bctrl.command_stack.execute_command(place_tbl, bworld)

	# Surface snap: globe on table vs floating
	var globe_meta := bctrl.catalog.get_item("globe_stand")
	var ev_globe_bad := SnapAndValidator.evaluate_object_placement(globe_meta, Vector3(4.0, 0.0, 14.0), 0.0, 0, bworld)
	_assert(not ev_globe_bad["valid"] and ev_globe_bad["state"] == BuilderConstants.PreviewState.INVALID_CONNECTION, "Surface item rejected when no compatible table surface nearby")
	var ev_globe_ok := SnapAndValidator.evaluate_object_placement(globe_meta, Vector3(-2.0, 0.0, 12.0), 0.0, 0, bworld)
	_assert(ev_globe_ok["valid"] and ev_globe_ok["state"] == BuilderConstants.PreviewState.SNAPPED, "Surface item snaps onto table_top connection point")

	# Wall snap: painting on wall vs mid-air
	var paint_meta := bctrl.catalog.get_item("painting_ornate")
	var ev_paint_bad := SnapAndValidator.evaluate_object_placement(paint_meta, Vector3(0.0, 0.0, 16.0), 0.0, 0, bworld)
	_assert(not ev_paint_bad["valid"], "Wall-mounted painting rejected in mid-air")
	var ev_paint_ok := SnapAndValidator.evaluate_object_placement(paint_meta, Vector3(-1.8, 0.0, 9.2), 0.0, 0, bworld)
	_assert(ev_paint_ok["valid"] and ev_paint_ok["state"] == BuilderConstants.PreviewState.SNAPPED, "Wall-mounted painting snaps to wall surface")

	# Lateral modular snap: two tall bookshelves
	var shelf_meta := bctrl.catalog.get_item("bookshelf_tall")
	var place_s1 := BuilderCommandStack.PlaceObjectCommand.new({"asset_id": "bookshelf_tall", "floor": 0, "position": [1.0, 0.0, 11.5], "rotation_deg": 0.0})
	bctrl.command_stack.execute_command(place_s1, bworld)
	var ev_s2 := SnapAndValidator.evaluate_object_placement(shelf_meta, Vector3(2.2, 0.0, 11.5), 0.0, 0, bworld)
	_assert(ev_s2["valid"] and ev_s2["state"] == BuilderConstants.PreviewState.SNAPPED, "Second cabinet snaps laterally to first cabinet connection point")

	# Collision rejection: placing table directly overlapping existing table
	var ev_overlap := SnapAndValidator.evaluate_object_placement(table_meta, Vector3(-2.0, 0.0, 12.0), 0.0, 0, bworld)
	_assert(not ev_overlap["valid"] and ev_overlap["state"] == BuilderConstants.PreviewState.INVALID_COLLISION, "Overlapping object placement rejected as INVALID_COLLISION")

	# 8. Double-height void & Stair validation + climbing
	var void_cmd := BuilderCommandStack.ToggleVoidZoneCommand.new("void_test", Rect2(4.0, 6.0, 3.0, 3.0), true)
	bctrl.command_stack.execute_command(void_cmd, bworld)
	var ev_in_void := SnapAndValidator.evaluate_object_placement(table_meta, Vector3(5.5, 4.5, 7.5), 0.0, 1, bworld)
	_assert(not ev_in_void["valid"] and ev_in_void["state"] == BuilderConstants.PreviewState.INVALID_FLOOR, "Floor 1 placement over double-height void rejected")

	# Stair ending in void should fail; stair clear of void should succeed & be climbable to Y=4.50!
	var stair_bad := SnapAndValidator.validate_stair_placement(Vector3(5.5, 0.0, 13.0), Vector3(0.0, 0.0, -1.0), 6.0, 1.8, bworld)
	_assert(not stair_bad["valid"], "Stair arriving inside double-height void rejected")

	var stair_ok := SnapAndValidator.validate_stair_placement(Vector3(-10.0, 0.0, 19.0), Vector3(0.0, 0.0, -1.0), 6.0, 1.8, bworld)
	_assert(stair_ok["valid"], "Clear 2-floor stair placement validated")
	var stair_cmd := BuilderCommandStack.AddStairCommand.new({"from_floor": 0, "to_floor": 1, "start": [-10.0, 0.0, 19.0], "direction": [0.0, 0.0, -1.0], "length": 6.0, "width": 1.8})
	bctrl.command_stack.execute_command(stair_cmd, bworld)

	master.position = Vector3(-10.0, 0.05, 19.0)
	for _i in range(200):
		master.motor.move(1.0 / 60.0, Vector3(0.0, 0.0, -1.0), CharacterMotor.Pace.RUN)
		await physics_frame
		if master.position.y >= 4.45:
			break
	_assert(master.position.y >= 4.20, "Master physically climbs built stair to Floor 1 (y=%.2f)" % master.position.y)

	# 9. Undo / Redo reliability (including wall removal restoring openings!)
	var rm_wall := BuilderCommandStack.RemoveWallCommand.new(wall_cmd.wall_id)
	bctrl.command_stack.execute_command(rm_wall, bworld)
	_assert(bworld.get_all_walls(0).size() == 0, "Wall removed cleanly")
	_assert(bctrl.command_stack.undo(bworld), "Undo wall removal succeeded")
	var restored_wd := bworld.get_wall_data(wall_cmd.wall_id)
	_assert(bworld.get_all_walls(0).size() == 1 and (restored_wd.get("openings", []) as Array).size() == 1, "Undo restored wall AND its door opening")
	_assert(bctrl.command_stack.redo(bworld), "Redo wall removal succeeded")
	_assert(bctrl.command_stack.undo(bworld), "Undo again restored wall for persistence test")

	# 10. Save, Clear, Reload Persistence + Missing Asset Resilience
	var test_save_path := "user://test_builder_layout.json"
	var save_res := bctrl.save_construction(test_save_path)
	_assert(save_res.get("ok", false), "Saved construction to JSON")

	bworld.clear_all()
	_assert(bworld.get_all_walls(0).is_empty(), "Cleared BuilderWorld before reload")

	var load_res := bctrl.load_construction(test_save_path)
	_assert(load_res.get("ok", false) and bworld.get_all_walls(0).size() == 1, "Reloaded construction reconstructed walls & objects")

	# Missing asset resilience test
	var corrupt_test := bworld.export_layout_dict()
	(corrupt_test["objects"] as Array).append({"id": "ghost_obj", "asset_id": "non_existent_glb_asset", "floor": 0, "position": [0, 0, 14], "rotation_deg": 0.0})
	var imp_res := bworld.import_layout_dict(corrupt_test)
	_assert((imp_res.get("missing_assets", []) as Array).has("non_existent_glb_asset") and bworld.get_all_walls(0).size() == 1, "Missing catalog asset handled gracefully without losing construction")

	# Exit Builder Mode restores gameplay
	bctrl.set_builder_active(false)
	_assert(not bctrl.is_active and master.input_enabled and clara.process_mode == Node.PROCESS_MODE_INHERIT, "Exiting Builder Mode restores Master & Clara cleanly")

	if _failures.size() > 0:
		print("BUILDER TESTS FAILED: ", _failures.size())
		quit(1)
	else:
		print("ALL BUILDER SYSTEM TESTS PASSED!")
		quit(0)
