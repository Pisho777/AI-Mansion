extends SceneTree

## GODOT-LOTS-A: lot unlocks survive a real process restart.
## Run twice, in two separate processes:
##   Godot --headless --path godot -s res://tests/test_estate_lots_restart.gd -- --phase=write
##   Godot --headless --path godot -s res://tests/test_estate_lots_restart.gd -- --phase=read

const SAVE := "user://test_estate_lots_restart.json"
const LOTS := ["lot_3_2", "lot_-1_1", "lot_1_-1", "lot_1_4", "lot_4_2"]


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var phase := "write"
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--phase="):
			phase = a.trim_prefix("--phase=")
	var failed := 0

	var world_root := Node3D.new()
	root.add_child(world_root)
	var estate := MansionEnvironmentBuilder.build_continuous_estate(null)
	world_root.add_child(estate)
	var m := EstateLotMap.new()
	m.setup_default()

	if phase == "write":
		if FileAccess.file_exists(SAVE):
			DirAccess.remove_absolute(ProjectSettings.globalize_path(SAVE))
		var lw := EstateLotWorld.new()
		lw.save_path = SAVE
		estate.add_child(lw)
		lw.setup(m, estate, estate.get_node("NavigationRegion3D") as NavigationRegion3D)
		for id in LOTS:
			if not bool(lw.request_unlock(id).get("ok", false)):
				push_error("FAIL: unlock %s" % id)
				failed += 1
		print("WRITE: %d lots unlocked, saved to %s" % [m.count_unlocked(), ProjectSettings.globalize_path(SAVE)])
	else:
		var res := m.load_from(SAVE)
		var lw := EstateLotWorld.new()
		lw.persist_enabled = false
		estate.add_child(lw)
		lw.setup(m, estate, estate.get_node("NavigationRegion3D") as NavigationRegion3D)
		await physics_frame
		await physics_frame
		if not bool(res.get("ok", false)):
			push_error("FAIL: load %s" % str(res))
			failed += 1
		for id in LOTS:
			if not m.get_lot(id).unlocked:
				push_error("FAIL: %s not unlocked after restart" % id)
				failed += 1
		if m.count_unlocked() != 12 + LOTS.size():
			push_error("FAIL: unlocked count %d" % m.count_unlocked())
			failed += 1
		var space := world_root.get_world_3d().direct_space_state
		var hit := space.intersect_ray(PhysicsRayQueryParameters3D.create(Vector3(36.0, 5.0, 12.0), Vector3(36.0, -2.0, 12.0)))
		if hit.is_empty():
			push_error("FAIL: lot_4_2 has no walkable ground after restart")
			failed += 1
		print("READ: %d lots unlocked after restart (%s)" % [m.count_unlocked(), ", ".join(LOTS)])
		DirAccess.remove_absolute(ProjectSettings.globalize_path(SAVE))

	print("RESTART TEST %s: %s" % [phase.to_upper(), "PASSED" if failed == 0 else "FAILED (%d)" % failed])
	quit(failed)
