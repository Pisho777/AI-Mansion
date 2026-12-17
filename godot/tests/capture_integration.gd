extends SceneTree

## Integration evidence: mansion from the floor plan (VIS-C/E), painted grass (VIS-GRASS)
## and the five 3D chibi characters (CHIBI-3D) in one real window.
## Run: Godot_v4.7.2-stable_win64_console.exe --path godot -s res://tests/capture_integration.gd -- --out=<dir>

const CharacterScript := preload("res://scripts/character_2d_in_3d.gd")

var out_dir := "user://integration_captures"


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
	call_deferred("_run")


func _wait(sec: float) -> void:
	await create_timer(sec).timeout


func _capture(name: String) -> void:
	await process_frame
	await process_frame
	var img := root.get_texture().get_image()
	var path := out_dir.path_join("%s.png" % name)
	img.save_png(path)
	print("CAPTURE ", path)


func _spawn(world: Node3D, id: String, pos: Vector3) -> Node3D:
	var ch := CharacterScript.new()
	ch.name = "Integration_" + id
	ch.character_id = id
	ch.visual_character_id = id
	ch.visual_agent_kind = id
	world.add_child(ch)
	ch.global_position = pos
	return ch


## A lawn spot with grass all around (radius r), searched in front of the house.
func _lawn_spot(grass: GrassField, r: float) -> Vector3:
	for z in range(20, 34):
		for x in range(-14, 15, 2):
			var ok := true
			for a in range(8):
				var p := Vector2(x, z) + Vector2.RIGHT.rotated(TAU * a / 8.0) * r
				if not grass.mask.allows_grass(p.x, p.y):
					ok = false
					break
			if ok and grass.mask.allows_grass(x, z):
				return Vector3(x, grass.mask.soil_at(x, z), z)
	return Vector3(0.0, 0.0, 22.0)


func _stats(label: String) -> void:
	var fps := 0.0
	for i in 20:
		await _wait(0.1)
		fps += Engine.get_frames_per_second()
	print("STATS view=%s fps=%.1f draw_calls=%d primitives=%d video_mem_mb=%.0f" % [label, fps / 20.0,
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED) / 1048576.0])


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	var main := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	main.load_environment("continuous_estate", Vector3(0.0, 0.0, 20.0), false)
	await process_frame
	main.set("day_night_cycle_enabled", false)
	main.set("time_of_day_hours", 15.0)
	main.call("_apply_day_night_lighting")
	await _wait(0.8)

	var grass := main.get("grass_field") as GrassField
	var master: Node3D = main.get("master")
	var hermes: Node3D = main.get("hermes")
	var cam_rig = main.get("cam_rig")
	var world := hermes.get_parent() as Node3D
	var base := _lawn_spot(grass, 2.4)
	print("INTEGRATION base=%s tufts=%d flowers=%d" % [str(base), grass.get_tuft_count(), grass.get_flower_count()])
	master.global_position = base
	hermes.global_position = base + Vector3(1.8, 0.0, 1.0)
	var claude := _spawn(world, "claude", base + Vector3(1.4, 0.0, -1.0))
	var antigravity := _spawn(world, "antigravity", base + Vector3(-1.2, 0.0, -1.2))
	var codex := _spawn(world, "codex", base + Vector3(-0.8, 0.0, 1.5))
	var cast := [master, hermes, claude, antigravity, codex]
	for ch in cast:
		ch.play_named_animation("idle_south", true)

	# Wide: mansion, garden and the group on the lawn.
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(base + Vector3(0.0, 0.0, -7.0), 20.0)
	await _wait(1.5)
	await _capture("int-01-mansao-grama-personagens")
	await _stats("wide")

	# Medium: the five characters standing in the grass.
	cam_rig.focus_world_point(base, 7.0)
	await _wait(1.0)
	await _capture("int-02-grupo-na-grama")

	# Close: grass parting around the characters, a few states.
	hermes.play_named_animation("working", true)
	claude.play_named_animation("thinking", true)
	antigravity.play_named_animation("using_tools", true)
	codex.play_named_animation("reading", true)
	master.play_named_animation("waving", true)
	cam_rig.focus_world_point(base, 4.0)
	await _wait(1.0)
	await _capture("int-03-perto-estados")

	# Golden hour and night with the same group.
	for h in [18.2, 21.5]:
		main.set("time_of_day_hours", h)
		main.call("_apply_day_night_lighting")
		cam_rig.focus_world_point(base + Vector3(0.0, 0.0, -4.0), 12.0)
		await _wait(1.2)
		await _capture("int-04-%sh" % str(h).replace(".", "_"))
	await _stats("night")
	quit(0)
