extends SceneTree

## Visual evidence for the 3D chibi characters in the real Godot world (not headless).
## Run: Godot_v4.7.2-stable_win64_console.exe --path godot -s res://tests/capture_chibi_lineup.gd -- --out=<dir> [--sprites]
## Saves screenshots of the five characters together and in their states, and prints
## FPS / draw calls / primitives so 3D models and the legacy sprites can be compared.

const CharacterScript := preload("res://scripts/character_2d_in_3d.gd")

var out_dir := "user://chibi_captures"
var tag := "chibi3d"


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
		elif arg == "--sprites":
			tag = "sprites"
	call_deferred("_run")


func _wait(sec: float) -> void:
	await create_timer(sec).timeout


func _capture(name: String) -> void:
	await process_frame
	await process_frame
	var img := root.get_texture().get_image()
	var path := out_dir.path_join("%s-%s.png" % [tag, name])
	img.save_png(path)
	print("CAPTURE ", path)


func _spawn(world: Node3D, id: String, pos: Vector3) -> Node3D:
	var ch := CharacterScript.new()
	ch.name = "Lineup_" + id
	ch.character_id = id
	ch.visual_character_id = id
	ch.visual_agent_kind = id
	world.add_child(ch)
	ch.global_position = pos
	return ch


func _stats(label: String) -> void:
	var fps_samples: Array[float] = []
	for i in 20:
		await _wait(0.1)
		fps_samples.append(Engine.get_frames_per_second())
	var fps := 0.0
	for f in fps_samples:
		fps += f
	fps /= fps_samples.size()
	var vp_rid := root.get_viewport_rid()
	var draws := RenderingServer.viewport_get_render_info(vp_rid, RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE, RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME)
	var prims := RenderingServer.viewport_get_render_info(vp_rid, RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE, RenderingServer.VIEWPORT_RENDER_INFO_PRIMITIVES_IN_FRAME)
	var sub := _find_subviewport()
	if sub != null:
		var srid := sub.get_viewport_rid()
		draws += RenderingServer.viewport_get_render_info(srid, RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE, RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME)
		prims += RenderingServer.viewport_get_render_info(srid, RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE, RenderingServer.VIEWPORT_RENDER_INFO_PRIMITIVES_IN_FRAME)
	print("STATS mode=%s view=%s fps=%.1f draw_calls=%d primitives=%d video_mem_mb=%.0f" % [
		tag, label, fps, draws, prims,
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED) / 1048576.0])


var _sub: SubViewport = null

func _find_subviewport() -> SubViewport:
	if _sub == null:
		_sub = root.find_child("SubViewport", true, false) as SubViewport
	return _sub


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	if tag == "sprites":
		CharacterScript.force_sprites = true
	var main_scene := load("res://scenes/main.tscn") as PackedScene
	var main := main_scene.instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	main.load_environment("continuous_estate", Vector3(0.0, 0.0, -0.5), false)
	await process_frame
	main.set("day_night_cycle_enabled", false)
	main.set("time_of_day_hours", 10.5)
	if main.has_method("_apply_day_night_lighting"):
		main.call("_apply_day_night_lighting")

	var master: Node3D = main.get("master")
	var hermes: Node3D = main.get("hermes")
	var cam_rig = main.get("cam_rig")
	var world := hermes.get_parent() as Node3D

	# garden lawn in front of the facade: open ground, no walls in the way
	var base := Vector3(1.5, 0.0, 11.5)
	master.global_position = base
	hermes.global_position = base + Vector3(2.0, 0.0, 1.3)
	var claude := _spawn(world, "claude", base + Vector3(1.6, 0.0, -0.9))
	var antigravity := _spawn(world, "antigravity", base + Vector3(-0.9, 0.0, -1.5))
	var codex := _spawn(world, "codex", base + Vector3(0.9, 0.0, 1.6))
	cam_rig.set_mode_by_name("follow", false)
	cam_rig.set_ortho_size(5.0)
	cam_rig.snap_to_target()
	for ch in [master, hermes, claude, antigravity, codex]:
		ch.play_named_animation("idle_south", true)
	await _wait(1.5)
	print("HERMES pos=%s visible=%s level_visible=%s mode=%s" % [hermes.global_position, hermes.visible, hermes.get("is_level_visible"), hermes.get("visual_mode")])
	await _capture("01-lineup-idle")
	await _stats("lineup-idle")

	# operational states, each on its own character
	hermes.play_named_animation("working", true)
	claude.play_named_animation("thinking", true)
	antigravity.play_named_animation("using_tools", true)
	codex.play_named_animation("reading", true)
	master.play_named_animation("waving", true)
	await _wait(0.9)
	await _capture("02-lineup-states")

	hermes.play_named_animation("requesting_approval", true)
	claude.play_named_animation("celebrating", true)
	antigravity.play_named_animation("failure", true)
	codex.play_named_animation("sleeping", true)
	master.play_named_animation("seated", true)
	await _wait(1.0)
	await _capture("03-lineup-states-b")

	# close-up on one character
	cam_rig.set_ortho_size(2.4)
	cam_rig.snap_to_target()
	master.play_named_animation("idle_south", true)
	await _wait(0.8)
	await _capture("04-master-closeup")

	# walking: master crosses the lawn, the camera follows
	cam_rig.set_ortho_size(5.0)
	for ch in [hermes, claude, antigravity, codex]:
		ch.play_named_animation("idle_south", true)
	if master.has_method("move_to"):
		master.call("move_to", base + Vector3(3.0, 0.0, 3.0))
	else:
		master.set("velocity", Vector3(2.0, 0.0, 2.0))
	await _wait(0.5)
	await _capture("05-master-walking")

	# indoors with the default camera distance used in play
	master.global_position = Vector3(-9.5, 0.0, 0.2)
	cam_rig.set_ortho_size(6.2)
	cam_rig.snap_to_target()
	await _wait(1.0)
	await _capture("06-indoor-default-zoom")
	await _stats("indoor-default")

	quit(0)
