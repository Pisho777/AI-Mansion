extends SceneTree

## OWN-ASSETS evidence: the same furnished corners with the first models and with ours.
## Needs a real window (not --headless).
## Run: Godot_v4.7.2-stable_win64_console.exe --path godot -s res://tests/capture_furniture.gd
##      -- --out=<dir> [--only=name,name] [--hour=15] [--old-models] [--models=res://folder/]

## name: [focus point, camera distance, floor]
const SHOTS := {
	"entrada": [Vector3(0.0, 0.6, 8.2), 7.0, "floor_1"],
	"salao": [Vector3(0.0, 0.6, -3.8), 9.0, "floor_1"],
	"plantas": [Vector3(0.0, 0.6, -11.0), 4.5, "floor_1"],
	"estar": [Vector3(-15.5, 0.6, 7.0), 6.5, "floor_1"],
	"jantar": [Vector3(15.0, 0.6, 8.5), 6.5, "floor_1"],
	"cozinha": [Vector3(13.5, 0.6, -5.8), 7.0, "floor_1"],
	"biblioteca": [Vector3(-14.5, 0.6, -7.0), 7.5, "floor_1"],
	"escritorio": [Vector3(60.0, 0.6, 5.5), 9.0, "floor_1"],
	"gerentes": [Vector3(55.0, 0.6, -5.2), 6.5, "floor_1"],
	"ceo": [Vector3(69.5, 0.6, -4.0), 6.5, "floor_1"],
	"lobby": [Vector3(61.0, 0.6, 15.0), 7.5, "floor_1"],
	"cafe": [Vector3(70.0, 0.6, 15.2), 5.5, "floor_1"],
	"reuniao": [Vector3(50.0, 0.6, 15.0), 6.5, "floor_1"],
	"jardim": [Vector3(0.0, 0.6, 22.5), 11.0, "floor_1"],
	"suite": [Vector3(-14.0, 5.1, -6.5), 7.0, "floor_2"],
	"hospede": [Vector3(15.5, 5.1, -9.0), 6.5, "floor_2"],
	"salao_superior": [Vector3(0.0, 5.1, 8.0), 6.5, "floor_2"],
	"cinema": [Vector3(3.0, -2.9, 7.5), 7.0, "basement_1"],
	"adega": [Vector3(-14.0, -2.9, 8.2), 7.0, "basement_1"],
	"cozinha_fundo": [Vector3(12.0, 0.6, -9.3), 5.5, "floor_1"],
	"despensa": [Vector3(16.5, 0.6, 2.6), 6.0, "floor_1"],
	"hospede_2": [Vector3(9.0, 5.1, 8.5), 5.5, "floor_2"],
	"vestiario": [Vector3(-10.0, 0.6, -13.4), 4.0, "floor_1"],
	"mesa_trabalho": [Vector3(55.0, 1.2, 9.6), 2.6, "floor_1"],
	"servidores": [Vector3(72.0, 0.6, 8.5), 5.0, "floor_1"],
	"lavabo": [Vector3(8.0, 0.6, 9.5), 4.5, "floor_1"],
	"pet": [Vector3(-16.0, 0.6, -0.2), 5.0, "floor_1"],
	"piscina": [Vector3(-12.5, 0.6, -18.5), 8.0, "floor_1"],
	"gourmet": [Vector3(19.5, 0.6, -16.5), 8.0, "floor_1"],
	"banho": [Vector3(-14.5, 5.1, 7.5), 7.0, "floor_2"],
	"closet": [Vector3(-16.0, 5.1, 1.0), 6.0, "floor_2"],
	"maid": [Vector3(16.0, 5.1, 4.0), 6.0, "floor_2"],
	"estudio": [Vector3(-8.0, 5.1, 8.5), 5.0, "floor_2"],
	"galeria": [Vector3(-5.5, 5.1, -10.0), 5.5, "floor_2"],
	"academia": [Vector3(14.0, -2.9, 8.3), 7.0, "basement_1"],
	"lavanderia": [Vector3(1.0, -2.9, -6.0), 6.5, "basement_1"],
	"spa": [Vector3(13.0, -2.9, -5.0), 8.0, "basement_1"],
}

var out_dir := OS.get_environment("TEMP").path_join("aim-furniture-shots")
var only: PackedStringArray = []
var hour := 15.0


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
		elif arg.begins_with("--only="):
			only = arg.trim_prefix("--only=").split(",", false)
		elif arg.begins_with("--hour="):
			hour = float(arg.trim_prefix("--hour="))
		elif arg == "--old-models":
			ModelLibrary.enabled = false
		elif arg.begins_with("--models="):
			ModelLibrary.dir = arg.trim_prefix("--models=")
	call_deferred("_run")


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	var main := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	main.set("_persist_graphics_enabled", false)
	root.add_child(main)
	await process_frame
	main.load_environment("continuous_estate", Vector3(0.0, 0.0, 10.0), false)
	await process_frame
	main.set("day_night_cycle_enabled", false)
	main.set("time_of_day_hours", hour)
	main.call("_apply_day_night_lighting")
	var gfx = main.graphics_settings
	gfx.quality_preset = "high"
	gfx.display_mode = "windowed"
	gfx.resolution_preset = "1600x900"
	main.apply_graphics_settings(true, false)
	root.position = Vector2i(-6000, 0)  # off the screen, out of the way of whoever is using the PC
	main.get("bot_manager").set("poll_enabled", false)
	var cam_rig = main.get("cam_rig")
	var master: Node3D = main.get("master")
	master.set_physics_process(false)
	for shot: String in SHOTS:
		if not only.is_empty() and not (shot in only):
			continue
		var s: Array = SHOTS[shot]
		var focus: Vector3 = s[0]
		master.global_position = Vector3(focus.x, focus.y - 0.6, focus.z) + Vector3(0.0, 0.0, 1.6)
		cam_rig.set_yaw_step(0, true)
		cam_rig.set_mode_by_name("free", false)
		cam_rig.focus_world_point(focus, float(s[1]))
		await create_timer(1.6).timeout
		await RenderingServer.frame_post_draw
		var path := out_dir.path_join("%s.png" % shot)
		root.get_texture().get_image().save_png(path)
		print("CAPTURE ", path)
	print("CAPTURE_DONE vram_mb=%.0f" % (Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576.0))
	quit(0)
