extends SceneTree

## Automated test suite for AI MANSION Builder — Phase 1: Modular Floors & Surfaces.
## Run: Godot_v4.7-stable_win64_console.exe --headless --path godot -s res://tests/test_surface_system.gd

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
	main.load_environment("continuous_estate", Vector3(-4.0, 0.0, 16.0), false)
	await process_frame

	var master := main.get_node("SubViewportContainer/SubViewport/World3D/MasterPlayer") as MasterPlayer
	var bworld: BuilderWorld = main.builder_world
	var bctrl: BuilderController = main.builder_controller
	var bui: BuilderUI = main.builder_ui
	var slayer: SurfaceLayer = bworld.surface_layer
	var scat: SurfaceCatalog = bworld.surface_catalog

	bworld.clear_all()

	# 1. Surface Catalog & Editable External Resources
	_assert(scat != null and scat.get_all_families().size() >= 5, "SurfaceCatalog auto-discovered >= 5 families (%d)" % scat.get_all_families().size())
	var grass_cfg := scat.get_family("grass")
	var marble_cfg := scat.get_family("marble")
	_assert(grass_cfg != null and grass_cfg.material_resource != null, "Grass family uses external Material resource")
	_assert(marble_cfg != null and marble_cfg.tile_size_meters == Vector2(2.0, 2.0), "Marble family configured as 2x2m multi-cell tile")
	_assert(grass_cfg.get_missing_variants().size() == 7, "Missing custom Blender variants explicitly reported")

	# 2. Grid alignment, multi-size occupancy & overlap prevention
	var g0 := SurfaceAutotiler.world_to_grid(Vector3(1.12, 0.0, -2.18))
	_assert(g0 == Vector2i(2, -4), "0.50m logical grid snapping accurate")

	var t_iso := slayer.place_tile("stone", 0, Vector2i(-20, 20), 90.0)
	_assert(t_iso != "", "Placed isolated 1x1m stone tile")
	_assert(slayer.get_tile_data(t_iso)["variant"] == "end_cap", "Isolated tile resolves to end_cap variant")
	_assert(is_equal_approx(float(slayer.get_tile_data(t_iso)["rotation_deg"]), 90.0), "90-degree rotation preserved on tile")

	# Attempt overlapping placement on same cells -> must fail
	var chk_overlap := slayer.can_place_at("wood", 0, SurfaceAutotiler.grid_to_world(Vector2i(-20, 20), Vector2i(2, 2), 0.0))
	_assert(not chk_overlap["ok"], "Overlap on occupied 0.50m cells prevented")

	# Place 2x2m marble tile (4x4 cells) and verify overlap inside its 4x4 footprint is prevented
	var t_marble := slayer.place_tile("marble", 0, Vector2i(-10, 20), 0.0)
	_assert(t_marble != "" and slayer.get_tile_data(t_marble)["span"] == Vector2i(4, 4), "Placed 2x2m marble tile occupying 4x4 grid cells")
	var chk_sub_overlap := slayer.can_place_at("wood", 0, SurfaceAutotiler.grid_to_world(Vector2i(-8, 22), Vector2i(2, 2), 0.0))
	_assert(not chk_sub_overlap["ok"], "Overlap inside 2x2m tile footprint prevented")

	# 3. Autotiling: 3x3 grid -> center, edge_straight, corner_outer, corner_inner, transition
	slayer.clear_all()
	var grid_ids: Dictionary = {}
	for ix in range(3):
		for iz in range(3):
			var c := Vector2i(ix * 2, 20 + iz * 2)
			grid_ids[Vector2i(ix, iz)] = slayer.place_tile("stone", 0, c)

	_assert(slayer.get_tile_data(grid_ids[Vector2i(1, 1)])["variant"] == "center", "3x3 center tile resolves to center")
	_assert(slayer.get_tile_data(grid_ids[Vector2i(1, 0)])["variant"] == "edge_straight", "3x3 top middle tile resolves to edge_straight")
	_assert(slayer.get_tile_data(grid_ids[Vector2i(0, 0)])["variant"] == "corner_outer", "3x3 top-left tile resolves to corner_outer")

	# Remove top-right corner (2, 0) -> center (1, 1) loses NE diagonal -> becomes corner_inner!
	slayer.remove_tile_by_id(grid_ids[Vector2i(2, 0)])
	_assert(slayer.get_tile_data(grid_ids[Vector2i(1, 1)])["variant"] == "corner_inner", "Missing NE diagonal turns center into corner_inner")

	# Compatible material transition: place grass cardinally next to (1,1) -> transition detected
	var t_grass := slayer.place_tile("grass", 0, Vector2i(4, 20))
	_assert(t_grass != "", "Placed compatible grass neighbor at (2,0)")
	var top_mid_res := SurfaceAutotiler.resolve_tile_variant(grid_ids[Vector2i(1, 0)], slayer._tiles, slayer._occupancy, scat)
	_assert(top_mid_res["has_transition"], "Compatible material transition detected on cardinal neighbor")

	# 4. Semantic query & walkable terrain separation (removing tile keeps ground walkable!)
	var q_before := slayer.get_surface_at(SurfaceAutotiler.grid_to_world(Vector2i(2, 22), Vector2i(2, 2), 0.0), 0)
	_assert(q_before["found"] and q_before["family_id"] == "stone", "Semantic query returns surface family & walkable state")
	slayer.remove_tile_by_id(grid_ids[Vector2i(1, 1)])
	var q_after := slayer.get_surface_at(SurfaceAutotiler.grid_to_world(Vector2i(2, 22), Vector2i(2, 2), 0.0), 0)
	_assert(not q_after["found"] and q_after["walkable"], "Removed visual tile leaves terrain walkable without collision holes")

	master.position = Vector3(-6.0, 0.05, 15.0)
	for _i in range(15):
		master.velocity = Vector3(0.0, -4.0, 2.0)
		master.move_and_slide()
		await physics_frame
	_assert(master.position.y >= -0.10 and master.is_on_floor(), "Master walks smoothly over terrain after surface removal")

	# 5. Builder UI, Continuous Drag Placement, Undo/Redo & Persistence
	bctrl.set_builder_active(true)
	bctrl.select_tool(BuilderConstants.ToolMode.SURFACE)
	bctrl.select_surface_family("wood")
	_assert(bui.is_builder_active and bctrl.current_tool == BuilderConstants.ToolMode.SURFACE, "Builder UI entered SURFACE mode")

	bctrl._place_surface_drag_to(Vector3(-6.0, 0.0, 14.0))
	bctrl._place_surface_drag_to(Vector3(-3.0, 0.0, 14.0))
	_assert(slayer.get_tile_count() >= 10, "Continuous drag-to-fill placed multiple adjacent wood tiles")

	var count_before_undo := slayer.get_tile_count()
	_assert(bctrl.command_stack.undo(bworld), "Undo surface placement succeeded")
	_assert(slayer.get_tile_count() == count_before_undo - 1, "Undo removed last placed surface tile")
	_assert(bctrl.command_stack.redo(bworld), "Redo restored surface tile")

	# Save & Reload persistence reconstructing connections
	var spath := "user://test_surface_layout.json"
	var sres := bctrl.save_construction(spath)
	_assert(sres.get("ok", false), "Saved surface layout to JSON")
	var expected_count := slayer.get_tile_count()
	bworld.clear_all()
	_assert(slayer.get_tile_count() == 0, "Cleared surfaces before reload")
	var lres := bctrl.load_construction(spath)
	_assert(lres.get("ok", false) and slayer.get_tile_count() == expected_count, "Reloaded surfaces reconstructed all tiles & autotile connections")

	bctrl.set_builder_active(false)
	_assert(not bctrl.is_active, "Exited Builder mode cleanly")

	if _failures.size() > 0:
		print("SURFACE TESTS FAILED: ", _failures.size())
		quit(1)
	else:
		print("ALL SURFACE SYSTEM TESTS PASSED!")
		quit(0)
