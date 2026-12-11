extends SceneTree

var _failed: int = 0

func _assert(cond: bool, msg: String) -> void:
	if cond:
		print("PASS: %s" % msg)
	else:
		push_error("FAIL: %s" % msg)
		_failed += 1


func _init() -> void:
	call_deferred("_run_tests")


func _run_tests() -> void:
	# 1. Load Demo Scene & verify camera + native setup
	var packed := load("res://scenes/terrain_mvp_demo.tscn") as PackedScene
	_assert(packed != null, "Load res://scenes/terrain_mvp_demo.tscn")
	var demo := packed.instantiate()
	root.add_child(demo)
	await process_frame
	await process_frame

	var prop: TerrainProperty = demo.property
	var renderer: TerrainWorldRenderer = demo.renderer
	var cam_rig: IsometricCameraRig = demo.cam_rig

	_assert(cam_rig != null and cam_rig.camera.projection == Camera3D.PROJECTION_ORTHOGONAL, "Isometric orthographic camera active")
	_assert(prop.regions.size() == 3, "Property initializes 3 regions (1 unlocked, 2 locked)")
	_assert(prop.get_region("region_center").unlocked == true, "Initial region_center is unlocked")
	_assert(prop.get_region("region_east").unlocked == false and prop.get_region("region_south").unlocked == false, "Adjacent regions start locked")
	_assert(prop.get_region("region_center").chunk_ids.size() == 4, "Each 16x16m region has 4 chunks of 8x8m")

	# 2. Available expansion & visual preview
	var avail := prop.get_available_expansion_regions()
	_assert(avail.size() == 2, "2 adjacent regions available for expansion")

	renderer.show_region_preview("region_east")
	await process_frame
	_assert(renderer.preview_root.get_child_count() > 0, "Region expansion preview renders contour, label, and environment")
	_assert(prop.get_region("region_east").unlocked == false, "Preview does not unlock region prematurely")

	# 3. Seamless boundary height check before & after unlock
	var h_left := prop.get_height_at(8.0, 0.0)
	var unlock_res := prop.unlock_region("region_east")
	_assert(bool(unlock_res.get("ok", false)), "Unlock region_east succeeds")
	_assert(prop.get_region("region_center").connections.has("region_east") and prop.get_region("region_east").connections.has("region_center"), "Bidirectional region connections updated")
	var h_right := prop.get_height_at(8.0, 0.0)
	_assert(absf(h_left - h_right) < 0.001, "Seamless height continuity across region boundary X=8.0")

	# 4. Auto-leveling & non-destructive exterior preservation
	var exterior_before := prop.get_height_at(-6.0, 6.5)
	var lot := prop.get_buildable_area("area_center_lot")
	var level_res := prop.prepare_buildable_area("area_center_lot")
	_assert(bool(level_res.get("ok", false)) and lot.is_prepared, "Auto-leveling prepares area_center_lot")

	var ref_h := lot.reference_height
	var flat_ok := true
	for x in [2.0, 4.0, 6.0]:
		for z in [1.0, 3.0, 5.0]:
			if absf(prop.get_height_at(x, z) - ref_h) > 0.002:
				flat_ok = false
	_assert(flat_ok, "Prepared area is flat at reference_height (%.2fm)" % ref_h)

	var exterior_after := prop.get_height_at(-6.0, 6.5)
	_assert(absf(exterior_before - exterior_after) < 0.0001, "Exterior terrain outside blend skirt is preserved")

	var sample_chunk := prop.chunks[prop.get_region("region_center").chunk_ids[3]] as TerrainChunk
	_assert(sample_chunk.has_modified_heights(), "Modified current_heights differ from immutable base_heights")

	# 5. Collision mesh update verification via PhysicsRayQueryParameters3D
	renderer.rebuild_dirty_chunks()
	await physics_frame
	await physics_frame
	var space_state: PhysicsDirectSpaceState3D = (demo as Node3D).get_world_3d().direct_space_state
	var ray := PhysicsRayQueryParameters3D.create(Vector3(4.0, 10.0, 3.0), Vector3(4.0, -5.0, 3.0))
	var hit: Dictionary = space_state.intersect_ray(ray)
	_assert(not hit.is_empty() and absf((hit["position"] as Vector3).y - ref_h) < 0.03, "Physics collision updates to leveled terrain height")

	# 6. Experimental structures (direct vs foundation + 0.5m grid + removal preserves terrain)
	var direct_fail := prop.place_structure("pavilion_direct", Vector2(-5.5, 2.5), Vector2(2.5, 2.5), false)
	_assert(not bool(direct_fail.get("ok", false)), "Direct-on-ground placement rejected on unprepared terrain")

	var direct_ok := prop.place_structure("pavilion_direct", Vector2(2.5, 1.5), Vector2(3.0, 2.5), false)
	_assert(bool(direct_ok.get("ok", false)), "Direct-on-ground placement succeeds on prepared area (0.5m grid)")

	var found_ok := prop.place_structure("pavilion_foundation", Vector2(-5.5, 2.5), Vector2(3.0, 2.5), true)
	_assert(bool(found_ok.get("ok", false)) and float(found_ok["structure"]["foundation_height"]) > 0.0, "Foundation structure succeeds on sloped terrain")

	var struct_id := str(direct_ok["structure"]["id"])
	_assert(prop.remove_structure(struct_id), "Remove experimental structure succeeds")
	_assert(absf(prop.get_height_at(4.0, 2.5) - ref_h) < 0.002 and lot.is_prepared, "Removing structure preserves terrain and prepared area beneath")

	# Re-place direct structure for persistence test
	prop.place_structure("pavilion_direct", Vector2(2.5, 1.5), Vector2(3.0, 2.5), false)

	# 7. Persistence Save & Load reconstruction
	var save_path := "user://test_terrain_mvp_save.json"
	var save_res := TerrainPersistence.save_property(prop, save_path)
	_assert(bool(save_res.get("ok", false)), "Save property state to JSON")

	var reloaded_prop := TerrainProperty.new()
	reloaded_prop.setup_default_mvp_property()
	var load_res := TerrainPersistence.load_property(reloaded_prop, save_path)
	_assert(bool(load_res.get("ok", false)), "Load property state from JSON")
	_assert(reloaded_prop.get_region("region_east").unlocked == true, "Reloaded property preserves unlocked region_east")
	_assert(reloaded_prop.get_buildable_area("area_center_lot").is_prepared == true, "Reloaded property preserves prepared area state")
	_assert(absf(reloaded_prop.get_height_at(4.0, 2.5) - ref_h) < 0.002, "Reloaded property reconstructs leveled heights")
	_assert(reloaded_prop.structures.size() == 2, "Reloaded property reconstructs experimental structures")

	if _failed == 0:
		print("ALL TERRAIN MVP TESTS PASSED!")
	else:
		print("TERRAIN MVP TESTS FAILED: %d" % _failed)

	demo.queue_free()
	quit(_failed)
